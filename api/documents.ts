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
// File contents never pass through here on upload: the browser sends a file
// straight to storage. Nothing here logs file contents, signed URLs or keys.
// The rec_* and transcript actions do the same for meeting audio: each slice
// goes from the browser to the private `recordings` bucket with a one-time
// signed URL (server/transcribe/recorder.ts).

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
import { HttpError, failure, limit, member, ok, route, type Member } from '../server/http.js'
import { RecorderError, recAuto, recCancel, recChunk, recFinish, recStart, recStatus, transcribeOne, transcriptRetry, transcriptsSweep } from '../server/transcribe/recorder.js'
import { TranscriptJobError } from '../server/transcribe/job.js'
import { PARTS_MAX, SLICES_PER_PART_MAX } from '../shared/recorder.js'
import { RECORDING_OBJECT_BYTES, TRANSCRIPT_CAPTURES } from '../shared/transcripts.js'

export const config = { maxDuration: 60 }

/** Requests per person per five minutes. */
const MAX_PER_USER = 120
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 240
const MAX_BODY_BYTES = 20_000

const id = z.uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const title = z.string().max(400)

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
  /** Finishes recordings whose tab closed; lists the transcripts still waiting. */
  transcripts_sweep: z.object({ action: z.literal('transcripts_sweep') }),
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
  rec_status: (caller) => recStatus(caller),
  rec_auto: (caller, body) => recAuto(caller, body.on),
  rec_start: (caller, body) => recStart(caller, body),
  rec_chunk: (caller, body) => recChunk(caller, body),
  rec_finish: (caller, body) => recFinish(caller, body),
  rec_cancel: (caller, body) => recCancel(caller, body),
  transcribe: (caller, body) => transcribeOne(caller, body),
  transcript_retry: (caller, body) => transcriptRetry(caller, body),
  transcripts_sweep: (caller) => transcriptsSweep(caller),
}

/** Further limits per person for the recording actions: [count, window in seconds]. */
const ACTION_LIMITS: Partial<Record<Action, [number, number]>> = {
  rec_start: [20, 3600],
  rec_chunk: [200, 3600],
  rec_finish: [40, 3600],
  transcribe: [120, 3600],
  transcript_retry: [20, 3600],
  transcripts_sweep: [30, 300],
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
    errors: (error) =>
      error instanceof FileError || error instanceof TranscriptJobError
        ? failure(error.status, 'refused', error.message)
        : error instanceof RecorderError
          ? failure(error.status, error.code, error.message)
          : undefined,
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'documents', unauthorized: 'Sign in again to work with files.' })
    const name = (ctx.raw as { action?: unknown } | null)?.action
    // Only the actions listed: never a property every object has ("constructor", "valueOf").
    if (typeof name !== 'string' || !Object.hasOwn(BODIES, name)) throw new HttpError(400, 'bad_request', 'Unknown action.')
    const action = name as Action
    const body: unknown = ctx.body(BODIES[action] as z.ZodType<unknown>, { invalid: ['refused', 'That request was not understood.'] })
    const extra = ACTION_LIMITS[action]
    if (extra) await limit(ctx, `documents-${action}:${caller.userId}`, extra[0], extra[1])
    const run = RUN[action] as (caller: Member, body: unknown) => Promise<unknown>
    return ok({ ok: true, data: await run(caller, body) })
  },
)
