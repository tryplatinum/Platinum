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
import { LinkError, addLink, linksFor, removeLink } from '../server/essays/links.js'
import { serviceClient } from '../server/supabase.js'
import { LINK_KINDS, LINK_RELATIONS } from '../shared/essayWorkspace.js'

export const config = { maxDuration: 60 }

/** Requests per person per five minutes. */
const MAX_PER_USER = 120
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 240
const MAX_BODY_BYTES = 20_000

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
  link_remove: async (caller, body) => {
    await removeLink({ firmId: caller.firmId, client: caller.client, service: serviceClient() }, body.linkId)
    return { removed: true }
  },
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
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => {
      if (error instanceof FileError) return failure(error.status, 'refused', error.message)
      if (error instanceof LinkError) return failure(error.code === 'not_found' ? 404 : error.code === 'refused' ? 400 : 500, error.code === 'database' ? 'server_error' : error.code, error.message)
      return undefined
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
