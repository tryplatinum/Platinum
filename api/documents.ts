// POST /api/documents with { action, ... }: stored files, for signed-in members
// of a firm. This file is only the HTTP handler: who is asking, how often, and
// which action. What each action does lives in server/documentSorting.ts.
//
// Who may call it: the same check as /api/ai. The request must carry
//   Authorization: Bearer <Supabase access token>
// which is verified with Supabase on every call. Everything is then done as
// that person, so row level security applies.
//
// Each action's body is checked against its own schema before anything runs:
// an unknown action or an unknown key is refused.
//
// The essay workspace's actions are here too (an essay is a document): what
// each does lives in server/essays/. They read as the caller and write with
// the service role only after that read has shown the caller may.
//
// File contents never pass through here on upload: the browser sends a file
// straight to storage. Nothing here logs file contents, signed URLs or keys.

import { z } from 'zod'
import {
  FileError,
  deleteStoredFiles,
  fileDocument,
  finishCounselorUpload,
  openDocument,
  renameDocument,
  settleFiles,
  startCounselorUpload,
  suggestForCounselor,
  type DeleteScope,
} from '../server/documentSorting.js'
import { HttpError, failure, member, ok, route, type Member } from '../server/http.js'
import { EDIT_REQUESTS_MAX, EssayDocError, editRequest, essayDocMake, essayDocsCheck, essayDocRead, essayDocShare, essayDocWrite } from '../server/essays/doc.js'
import { LinkError, addLink, linksFor, removeLink } from '../server/essays/links.js'
import { WORKSPACE_BODIES, WORKSPACE_RUN, workspaceFailure } from '../server/essays/workspaceActions.js'
import { serviceClient } from '../server/supabase.js'
import { LINK_KINDS, LINK_RELATIONS, type DocsRequest } from '../shared/essayWorkspace.js'

export const config = { maxDuration: 60 }

/**
 * Requests per person per five minutes. An open essay kept as a Google Doc asks whether the doc moved every
 * five seconds (60 in the window) and writes at most every three (100): the limit leaves room for two open at once.
 */
const MAX_PER_USER = 400
/** Requests per address per five minutes, counted before sign-in is checked. Counted for this route alone, so an office of counselors with essays open does not use up what the other routes, or a student on the same network, may ask. */
const MAX_PER_ADDRESS = 1600
/** A person's change to an essay travels as write requests: a long paste is the largest. */
const MAX_BODY_BYTES = 400_000

const id = z.uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const title = z.string().max(400)
const end = z.object({ kind: z.enum(LINK_KINDS), id })

const BODIES = {
  /** Makes the row a file is uploaded against. The browser then sends the file straight to storage. */
  start: z.object({ action: z.literal('start'), filename: z.string().min(1).max(400), size: z.number().int().min(0), type: z.string().max(200), studentId: id.nullish(), today: day.optional() }),
  /** After the upload: checks the real file, records its hash. */
  finish: z.object({ action: z.literal('finish'), documentId: id }),
  /** Asks the AI where the file belongs. The file then waits for the counselor. */
  suggest: z.object({ action: z.literal('suggest'), documentId: id }),
  /** A person files it: "Yes, put it there", Save, or a later change of folder. */
  file: z.object({ action: z.literal('file'), documentId: id, typeId: id.nullish(), title, studentId: id.nullish(), schoolYear: z.string().max(40).nullish() }),
  rename: z.object({ action: z.literal('rename'), documentId: id, title }),
  /** A signed URL to view or download, valid for 60 seconds. */
  open: z.object({ action: z.literal('open'), documentId: id, mode: z.enum(['view', 'download', 'export']).optional() }),
  /** Removes stored files, objects first: one document, one student's, or the whole firm's. */
  delete: z.object({ action: z.literal('delete'), documentId: id.optional(), studentId: id.optional(), firm: z.literal(true).optional() }),
  /** Finishes files whose background sorting was cut off, and returns the rows asked about. */
  settle: z.object({ action: z.literal('settle'), ids: z.array(id).max(500).optional() }),
  /** Everything linked to an essay or a story, in both directions, in named groups. */
  links: z.object({ action: z.literal('links'), kind: z.enum(LINK_KINDS), id }),
  /** Links two of one student's documents. */
  link_add: z.object({ action: z.literal('link_add'), from: end, to: end, relation: z.enum(LINK_RELATIONS) }),
  link_remove: z.object({ action: z.literal('link_remove'), linkId: id }),
  /** Where an essay is kept and what it says now. With `version` it is the watch: the doc is read only when it moved. */
  essay_doc_read: z.object({ action: z.literal('essay_doc_read'), documentId: id, version: z.string().max(40).optional() }),
  /** The caller's own change, as the smallest write requests, against the revision they were made from. */
  essay_doc_write: z.object({ action: z.literal('essay_doc_write'), documentId: id, revision: z.string().min(1).max(400), requests: z.array(editRequest).min(1).max(EDIT_REQUESTS_MAX) }),
  /** Makes the essay's Google Doc in the caller's own Drive. */
  essay_doc_make: z.object({ action: z.literal('essay_doc_make'), documentId: id }),
  // Today's check: the caller's own Google Doc essays, the ones looked at longest ago, copied when their text changed.
  essay_docs_check: z.object({ action: z.literal('essay_docs_check') }),
  /** Shares the doc with one address, or stops. Google sends no email. */
  essay_doc_share: z.object({ action: z.literal('essay_doc_share'), documentId: id, address: z.string().max(320), share: z.boolean() }),
  // Stories and the plan page: each body is in server/essays/workspaceActions.ts, and each action is named here so this list is the whole route.
  stories_list: WORKSPACE_BODIES.stories_list,
  story_get: WORKSPACE_BODIES.story_get,
  story_add: WORKSPACE_BODIES.story_add,
  story_edit: WORKSPACE_BODIES.story_edit,
  story_keep: WORKSPACE_BODIES.story_keep,
  story_drop: WORKSPACE_BODIES.story_drop,
  story_show: WORKSPACE_BODIES.story_show,
  plan_get: WORKSPACE_BODIES.plan_get,
  plan_save: WORKSPACE_BODIES.plan_save,
  plan_build: WORKSPACE_BODIES.plan_build,
  plan_refresh: WORKSPACE_BODIES.plan_refresh,
  point_add: WORKSPACE_BODIES.point_add,
  point_edit: WORKSPACE_BODIES.point_edit,
  point_remove: WORKSPACE_BODIES.point_remove,
  point_order: WORKSPACE_BODIES.point_order,
  step_set: WORKSPACE_BODIES.step_set,
  step_done: WORKSPACE_BODIES.step_done,
  reviews_get: WORKSPACE_BODIES.reviews_get,
  review_send: WORKSPACE_BODIES.review_send,
  review_settle: WORKSPACE_BODIES.review_settle,
  essay_facts: WORKSPACE_BODIES.essay_facts,
  essay_queue: WORKSPACE_BODIES.essay_queue,
  essay_details: WORKSPACE_BODIES.essay_details,
}
type Action = keyof typeof BODIES

const RUN: { [K in Action]: (caller: Member, body: z.infer<(typeof BODIES)[K]>) => Promise<unknown> } = {
  start: (caller, body) => startCounselorUpload(caller, body),
  finish: (caller, body) => finishCounselorUpload(caller, body.documentId),
  suggest: (caller, body) => suggestForCounselor(caller, body.documentId),
  file: (caller, body) => fileDocument(caller, body),
  rename: (caller, body) => renameDocument(caller, body),
  open: (caller, body) => openDocument(caller, body),
  delete: (caller, body) => deleteStoredFiles(caller, deleteScope(body)),
  settle: (caller, body) => settleFiles(caller, body),
  links: (caller, body) => linksFor({ kind: 'member', firmId: caller.firmId, client: caller.client }, body.kind, body.id),
  link_add: (caller, body) => addLink({ firmId: caller.firmId, userId: caller.userId, client: caller.client, service: serviceClient() }, body),
  essay_doc_read: (caller, body) => essayDocRead(caller, serviceClient(), body),
  essay_doc_write: (caller, body) => essayDocWrite(caller, serviceClient(), { documentId: body.documentId, revision: body.revision, requests: body.requests as DocsRequest[] }),
  essay_doc_make: (caller, body) => essayDocMake(caller, serviceClient(), body),
  essay_docs_check: (caller) => essayDocsCheck(caller, serviceClient()),
  essay_doc_share: (caller, body) => essayDocShare(caller, serviceClient(), body),
  link_remove: async (caller, body) => {
    await removeLink({ firmId: caller.firmId, client: caller.client, service: serviceClient() }, body.linkId)
    return { removed: true }
  },
  ...WORKSPACE_RUN,
}

function deleteScope(body: { documentId?: string; studentId?: string; firm?: true }): DeleteScope {
  if (body.documentId) return { documentId: body.documentId }
  if (body.studentId) return { studentId: body.studentId }
  if (body.firm === true) return { firm: true }
  throw new FileError('Say what to delete.')
}

export const POST = route(
  {
    name: 'documents',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    limit: { address: MAX_PER_ADDRESS },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => {
      if (error instanceof FileError) return failure(error.status, 'refused', error.message)
      if (error instanceof EssayDocError) return failure(error.status, error.code === 'database' ? 'server_error' : error.code, error.message)
      if (error instanceof LinkError) return failure(error.code === 'not_found' ? 404 : error.code === 'refused' ? 400 : 500, error.code === 'database' ? 'server_error' : error.code, error.message)
      return workspaceFailure(error)
    },
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'documents', unauthorized: 'Sign in again to work with files.' })
    const name = (ctx.raw as { action?: unknown } | null)?.action
    // Only the actions listed: never a property every object has ("constructor", "valueOf").
    if (typeof name !== 'string' || !Object.hasOwn(BODIES, name)) throw new HttpError(400, 'bad_request', 'Unknown action.')
    const action = name as Action
    const body: unknown = ctx.body(BODIES[action] as z.ZodType<unknown>, { invalid: ['refused', 'That request was not understood.'] })
    const run = RUN[action] as (caller: Member, body: unknown) => Promise<unknown>
    return ok({ ok: true, data: await run(caller, body) })
  },
)
