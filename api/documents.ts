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
// The rec_* and transcript actions do the same for meeting audio: each slice
// goes from the browser to the private `recordings` bucket with a one-time
// signed URL (server/transcribe/recorder.ts). The upload_* actions do the same
// for "Add a recording or transcript" (server/transcribe/upload.ts); only
// transcript_paste carries text, the pasted notes, so only it may use the
// larger body cap.

import { z } from 'zod'
import {
  FileError,
  deleteStoredFiles,
  fileDocument,
  fileLink,
  moveDocument,
  setLibrary,
  giveCopy,
  finishCounselorUpload,
  openDocument,
  renameDocument,
  settleFiles,
  startCounselorUpload,
  type DeleteScope,
} from '../server/documentSorting.js'
import { suggestFor } from '../server/google/driveFiles.js'
import { HttpError, failure, limit, member, ok, route, type Member } from '../server/http.js'
import { EDIT_REQUESTS_MAX, EssayDocError, editRequest, essayDocMake, essayDocsCheck, essayDocRead, essayDocShare, essayDocWrite } from '../server/essays/doc.js'
import { LinkError, addLink, linksFor, removeLink } from '../server/essays/links.js'
import { WORKSPACE_BODIES, WORKSPACE_RUN, workspaceFailure } from '../server/essays/workspaceActions.js'
import { serviceClient } from '../server/supabase.js'
import { LINK_KINDS, LINK_RELATIONS, type DocsRequest } from '../shared/essayWorkspace.js'
import { RecorderError, recAuto, recCancel, recChunk, recFinish, recStart, recStatus, transcribeOne, transcriptDelete, transcriptRetry, transcriptsSweep } from '../server/transcribe/recorder.js'
import { TranscriptJobError } from '../server/transcribe/job.js'
import { transcriptPaste, uploadChunk, uploadFinish, uploadStart } from '../server/transcribe/upload.js'
import { MAX_TEXT_CHARS } from '../shared/constants.js'
import { PARTS_MAX, SLICES_PER_PART_MAX } from '../shared/recorder.js'
import { RECORDING_OBJECT_BYTES, TRANSCRIPT_CAPTURES } from '../shared/transcripts.js'
import { AS_IS_BYTES_MAX, UPLOAD_PARTS_MAX } from '../shared/uploads.js'

export const config = { maxDuration: 60 }

/**
 * Requests per person per five minutes. An open essay kept as a Google Doc asks whether the doc moved every
 * five seconds (60 in the window) and writes at most every three (100): the limit leaves room for two open at once.
 * The recording and upload actions are held further by ACTION_LIMITS below.
 */
const MAX_PER_USER = 400
/** Requests per address per five minutes, counted before sign-in is checked. Counted for this route alone, so an office of counselors with essays open does not use up what the other routes, or a student on the same network, may ask. */
const MAX_PER_ADDRESS = 1600
/** The largest body of a file, recording or upload action. */
const MAX_BODY_BYTES = 20_000
/** transcript_paste carries the pasted notes (at most MAX_TEXT_CHARS, up to 3 bytes each in JSON, or 6 escaped). */
const PASTE_BODY_BYTES = 160_000
/** A person's change to an essay travels as write requests: a long paste is the largest. The essay workspace's actions may use this much. */
const ESSAY_BODY_BYTES = 400_000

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
  file: z.object({ action: z.literal('file'), documentId: id, typeId: id.nullish(), title, studentId: id.nullish(), schoolYear: z.string().max(40).nullish(), library: z.enum(['mine', 'firm']).nullish() }),
  /** A Google file kept in Drive is filed: into a student's folder, My files or Firm files. */
  file_link: z.object({ action: z.literal('file_link'), documentId: id, typeId: id, title, studentId: id.nullish(), library: z.enum(['mine', 'firm']).nullish() }),
  /** Drag to a folder, or Move to…, for anything already filed. */
  move: z.object({ action: z.literal('move'), documentId: id, typeId: id }),
  /** Share with the firm, or Make it only mine. */
  library: z.object({ action: z.literal('library'), documentId: id, library: z.enum(['mine', 'firm']) }),
  /** "Give a copy to a student": a My files or Firm files document becomes a new, independent document of that student. */
  give_copy: z.object({ action: z.literal('give_copy'), documentId: id, studentId: id, typeId: id, today: day.optional() }),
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
  // ── Meeting recordings (server/transcribe/recorder.ts). Refused while RECORDING is not on. ──
  /** Whether recording is on here, and the caller's own "Start recording automatically". */
  rec_status: z.object({ action: z.literal('rec_status') }),
  rec_auto: z.object({ action: z.literal('rec_auto'), on: z.boolean() }),
  /** A recording row for a meeting of the firm, only with the family's consent on record. */
  rec_start: z.object({ action: z.literal('rec_start'), meetingId: id, capture: z.enum(TRANSCRIPT_CAPTURES) }),
  /** A one-time signed URL to upload one slice of that recording, straight to the private bucket. */
  rec_chunk: z.object({ action: z.literal('rec_chunk'), transcriptId: id, part: z.number().int().min(0).max(PARTS_MAX - 1), slice: z.number().int().min(0).max(SLICES_PER_PART_MAX - 1), size: z.number().int().min(1).max(RECORDING_OBJECT_BYTES) }),
  rec_finish: z.object({ action: z.literal('rec_finish'), transcriptId: id, parts: z.array(z.object({ seconds: z.number().min(0).max(900), chunks: z.number().int().min(0).max(SLICES_PER_PART_MAX) })).max(PARTS_MAX), capture: z.enum(TRANSCRIPT_CAPTURES).optional() }),
  rec_cancel: z.object({ action: z.literal('rec_cancel'), transcriptId: id }),
  /** The next part of a waiting transcript, through Groq. */
  transcribe: z.object({ action: z.literal('transcribe'), transcriptId: id }),
  transcript_retry: z.object({ action: z.literal('transcript_retry'), transcriptId: id }),
  /** Deletes a transcript and any audio it has: the firm's owner or the person who made it. Allowed with RECORDING off. */
  transcript_delete: z.object({ action: z.literal('transcript_delete'), transcriptId: id }),
  /** Finishes recordings whose tab closed; lists the transcripts still waiting. */
  transcripts_sweep: z.object({ action: z.literal('transcripts_sweep') }),
  // ── "Add a recording or transcript" (server/transcribe/upload.ts). Refused while RECORDING is not on. ──
  /** An upload row for a meeting: audio needs consent on record; a transcript file, consent or the tick. */
  upload_start: z.object({ action: z.literal('upload_start'), meetingId: id, kind: z.enum(['audio', 'text']), consentTicked: z.boolean().optional() }),
  /** A one-time signed URL for one part of the audio (at most 24 MB) or the transcript file (part 0, at most 2 MB). */
  upload_chunk: z.object({ action: z.literal('upload_chunk'), transcriptId: id, part: z.number().int().min(0).max(UPLOAD_PARTS_MAX - 1), size: z.number().int().min(1).max(AS_IS_BYTES_MAX) }),
  /** Audio: each part's seconds, then transcribing. A transcript file: read and saved ready. */
  upload_finish: z.object({ action: z.literal('upload_finish'), transcriptId: id, parts: z.array(z.object({ seconds: z.number().min(0).max(900) })).min(1).max(UPLOAD_PARTS_MAX).optional(), filename: z.string().min(1).max(400).optional() }),
  /** Notes pasted on "Log a meeting", also kept as the meeting's transcript when it has none. */
  transcript_paste: z.object({ action: z.literal('transcript_paste'), meetingId: id, text: z.string().min(1).max(MAX_TEXT_CHARS), draft: z.boolean().optional() }),
}
type Action = keyof typeof BODIES

const RUN: { [K in Action]: (caller: Member, body: z.infer<(typeof BODIES)[K]>) => Promise<unknown> } = {
  start: (caller, body) => startCounselorUpload(caller, body),
  finish: (caller, body) => finishCounselorUpload(caller, body.documentId),
  suggest: (caller, body) => suggestFor(caller, body.documentId),
  file: (caller, body) => fileDocument(caller, body),
  file_link: (caller, body) => fileLink(caller, body),
  move: (caller, body) => moveDocument(caller, body),
  library: (caller, body) => setLibrary(caller, body),
  give_copy: (caller, body) => giveCopy(caller, body),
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
  rec_status: (caller) => recStatus(caller),
  rec_auto: (caller, body) => recAuto(caller, body.on),
  rec_start: (caller, body) => recStart(caller, body),
  rec_chunk: (caller, body) => recChunk(caller, body),
  rec_finish: (caller, body) => recFinish(caller, body),
  rec_cancel: (caller, body) => recCancel(caller, body),
  transcribe: (caller, body) => transcribeOne(caller, body),
  transcript_retry: (caller, body) => transcriptRetry(caller, body),
  transcript_delete: (caller, body) => transcriptDelete(caller, body),
  transcripts_sweep: (caller) => transcriptsSweep(caller),
  upload_start: (caller, body) => uploadStart(caller, body),
  upload_chunk: (caller, body) => uploadChunk(caller, body),
  upload_finish: (caller, body) => uploadFinish(caller, body),
  transcript_paste: (caller, body) => transcriptPaste(caller, body),
}

/** Further limits per person for the recording actions: [count, window in seconds]. */
const ACTION_LIMITS: Partial<Record<Action, [number, number]>> = {
  rec_start: [20, 3600],
  rec_chunk: [200, 3600],
  rec_finish: [40, 3600],
  transcribe: [120, 3600],
  transcript_retry: [20, 3600],
  transcript_delete: [30, 3600],
  transcripts_sweep: [30, 300],
  upload_start: [20, 3600],
  upload_chunk: [100, 3600],
  upload_finish: [20, 3600],
  transcript_paste: [40, 3600],
}

/** The essay workspace's actions: links, the Google Doc, and everything in server/essays/workspaceActions.ts. */
const ESSAY_ACTIONS = new Set<string>(['links', 'link_add', 'link_remove', 'essay_doc_read', 'essay_doc_write', 'essay_doc_make', 'essay_docs_check', 'essay_doc_share', ...Object.keys(WORKSPACE_BODIES)])

/** The largest body an action may send. */
function bodyCap(action: Action): number {
  if (action === 'transcript_paste') return PASTE_BODY_BYTES
  return ESSAY_ACTIONS.has(action) ? ESSAY_BODY_BYTES : MAX_BODY_BYTES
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
    // The essay workspace's actions and transcript_paste carry text. Every other body is held to MAX_BODY_BYTES below.
    maxBytes: ESSAY_BODY_BYTES,
    plainMaxBytes: MAX_BODY_BYTES,
    limit: { address: MAX_PER_ADDRESS },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => {
      if (error instanceof FileError || error instanceof TranscriptJobError) return failure(error.status, 'refused', error.message)
      if (error instanceof RecorderError) return failure(error.status, error.code, error.message)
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
    if (Buffer.byteLength(ctx.text) > bodyCap(action)) throw new HttpError(413, ...ctx.messages.tooLarge)
    const body: unknown = ctx.body(BODIES[action] as z.ZodType<unknown>, { invalid: ['refused', 'That request was not understood.'] })
    const extra = ACTION_LIMITS[action]
    if (extra) await limit(ctx, `documents-${action}:${caller.userId}`, extra[0], extra[1])
    const run = RUN[action] as (caller: Member, body: unknown) => Promise<unknown>
    return ok({ ok: true, data: await run(caller, body) })
  },
)
