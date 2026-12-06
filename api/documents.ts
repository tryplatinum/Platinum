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
// signed URL (server/transcribe/recorder.ts). The upload_* actions do the same
// for "Add a recording or transcript" (server/transcribe/upload.ts); only
// transcript_paste carries text, the pasted notes, so only it may use the
// larger body cap.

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
import { RecorderError, recAuto, recCancel, recChunk, recFinish, recStart, recStatus, transcribeOne, transcriptDelete, transcriptRetry, transcriptsSweep } from '../server/transcribe/recorder.js'
import { TranscriptJobError } from '../server/transcribe/job.js'
import { transcriptPaste, uploadChunk, uploadFinish, uploadStart } from '../server/transcribe/upload.js'
import { MAX_TEXT_CHARS } from '../shared/constants.js'
import { PARTS_MAX, SLICES_PER_PART_MAX } from '../shared/recorder.js'
import { RECORDING_OBJECT_BYTES, TRANSCRIPT_CAPTURES } from '../shared/transcripts.js'
import { AS_IS_BYTES_MAX, UPLOAD_PARTS_MAX } from '../shared/uploads.js'

export const config = { maxDuration: 60 }

/** Requests per person per five minutes. */
const MAX_PER_USER = 120
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 240
const MAX_BODY_BYTES = 20_000
/** transcript_paste carries the pasted notes (at most MAX_TEXT_CHARS, up to 3 bytes each in JSON, or 6 escaped). */
const PASTE_BODY_BYTES = 160_000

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
    // transcript_paste carries the pasted notes. Every other body is held to MAX_BODY_BYTES below.
    maxBytes: PASTE_BODY_BYTES,
    plainMaxBytes: MAX_BODY_BYTES,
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
    if (action !== 'transcript_paste' && Buffer.byteLength(ctx.text) > MAX_BODY_BYTES) throw new HttpError(413, ...ctx.messages.tooLarge)
    const body: unknown = ctx.body(BODIES[action] as z.ZodType<unknown>, { invalid: ['refused', 'That request was not understood.'] })
    const extra = ACTION_LIMITS[action]
    if (extra) await limit(ctx, `documents-${action}:${caller.userId}`, extra[0], extra[1])
    const run = RUN[action] as (caller: Member, body: unknown) => Promise<unknown>
    return ok({ ok: true, data: await run(caller, body) })
  },
)
