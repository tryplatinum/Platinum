// "Add a recording or transcript", and a pasted transcript, on /api/documents
// (api/documents.ts):
//
//   upload_start       an `uploading` row for a meeting: upload_audio (consent
//                      on record) or upload_text (consent on record, or the
//                      counselor's tick "I have the family's consent")
//   upload_chunk       a one-time signed upload URL for part PPP of that row
//                      (chunk-PPP-000): an audio part of at most 24 MB, or the
//                      one transcript file of at most 2 MB
//   upload_finish      audio: the parts' seconds, first bytes checked, then
//                      `transcribing` (the browser drives `transcribe`)
//                      text: the file read through normalize, saved ready, and
//                      the file removed at once
//   transcript_paste   notes pasted on "Log a meeting" kept as a `paste`
//                      transcript, unless the meeting already has a transcript
//
// Every action is refused while RECORDING is not exactly 'on'. The caller's
// firm comes from the verified token; every read and write is filtered by it;
// writes use the service role. A file never passes through here on upload: the
// browser sends it straight to the private bucket with the signed URL. Audio is
// read here only to check its first bytes. Nothing here logs a name, a file
// name, a path or text.

import { AS_IS_BYTES_MAX, TRANSCRIPT_FILE_BYTES, UPLOAD_PARTS_MAX, sniffAudio } from '../../shared/uploads.js'
import { MAX_TEXT_CHARS } from '../../shared/constants.js'
import { FIRM_RECORDINGS_BYTES, RECORDINGS_BUCKET, TRANSCRIPT_SECONDS_MAX, recordingAllowed } from '../../shared/transcripts.js'
import type { Json } from '../../src/lib/database.types.js'
import { log } from '../log.js'
import type { Caller } from '../supabase.js'
import { announceReady } from './announce.js'
import { queueDrafting } from '../transcriptDrafts/queue.js'
import { chunkPath, removeTranscriptAudio } from './audio.js'
import { cancelTranscript } from './job.js'
import { NormalizeError, fromPaste, fromTranscriptFile } from './normalize.js'
import { RecorderError, consentOf, db, firmRecordingBytes, mustBeMaker, needOn, rowOf } from './recorder.js'

type Member = Extract<Caller, { ok: true }>
type Db = ReturnType<typeof db>

export type UploadFileKind = 'audio' | 'text'

/** The meeting of the caller's firm, and its student's recording consent. */
async function meetingAndConsent(d: Db, caller: Member, meetingId: string) {
  const meeting = await d.from('meetings').select('id, student_id').eq('firm_id', caller.firmId).eq('id', meetingId).maybeSingle()
  if (meeting.error) throw new Error(`reading the meeting failed: ${meeting.error.message}`)
  if (!meeting.data) throw new RecorderError('That meeting was not found.', 404, 'not_found')
  const student = await d.from('students').select('recording_consent_at, recording_consent_method, recording_opt_out').eq('firm_id', caller.firmId).eq('id', meeting.data.student_id).maybeSingle()
  if (student.error) throw new Error(`reading recording consent failed: ${student.error.message}`)
  return { meeting: meeting.data, consent: consentOf(student.data) }
}

/**
 * The row an upload goes into. Audio needs the family's consent on record. A
 * transcript file needs it too, or the counselor's tick that they have it; a
 * family that asked not to be recorded gets neither.
 */
export async function uploadStart(caller: Member, input: { meetingId: string; kind: UploadFileKind; consentTicked?: boolean }): Promise<{ transcriptId: string }> {
  needOn()
  const d = db()
  const { meeting, consent } = await meetingAndConsent(d, caller, input.meetingId)
  const onRecord = recordingAllowed(consent)
  if (consent?.optOut) throw new RecorderError('This family asked not to be recorded, so no recording or transcript is kept for them.', 403, 'opt_out')
  if (input.kind === 'audio' && !onRecord) throw new RecorderError('This family’s consent to recording is not on record, so this audio cannot be transcribed.', 403, 'consent')
  if (input.kind === 'text' && !onRecord && input.consentTicked !== true) throw new RecorderError('Tick “I have the family’s consent to keep this transcript” first.', 403, 'consent_tick')
  const made = await d
    .from('meeting_transcripts')
    .insert({
      firm_id: caller.firmId,
      student_id: meeting.student_id,
      meeting_id: meeting.id,
      source: input.kind === 'audio' ? 'upload_audio' : 'upload_text',
      status: 'uploading',
      // It may hold a file from now on: the sweep looks only at rows with parts set.
      parts: [] as unknown as Json,
      consent_ticked: input.kind === 'text' && !onRecord,
      created_by: caller.userId,
    })
    .select('id')
    .single()
  if (made.error) throw new Error(`starting the upload failed: ${made.error.message}`)
  log.info('upload started', { kind: input.kind })
  return { transcriptId: made.data.id }
}

/** An upload row of the caller's own, still uploading. */
async function ownUpload(d: Db, caller: Member, transcriptId: string) {
  const row = await rowOf(d, caller, transcriptId)
  if (row.source !== 'upload_audio' && row.source !== 'upload_text') throw new RecorderError('That is not an upload.', 400, 'refused')
  mustBeMaker(row, caller)
  if (row.status !== 'uploading') throw new RecorderError('This upload has already ended.', 409, 'ended')
  return row
}

/** A one-time signed URL for one part (audio) or the file (a transcript: part 0 only). */
export async function uploadChunk(caller: Member, input: { transcriptId: string; part: number; size: number }): Promise<{ path: string; token: string }> {
  needOn()
  const d = db()
  const row = await ownUpload(d, caller, input.transcriptId)
  const audio = row.source === 'upload_audio'
  if (audio ? input.part >= UPLOAD_PARTS_MAX : input.part !== 0) throw new RecorderError(audio ? 'This recording is longer than 2 hours.' : 'A transcript is one file.', 400, 'too_long')
  if (input.size <= 0 || input.size > (audio ? AS_IS_BYTES_MAX : TRANSCRIPT_FILE_BYTES)) throw new RecorderError(audio ? 'That part of the audio is too large.' : 'That transcript file is larger than 2 MB.', 400, 'too_large')
  if ((await firmRecordingBytes(d, caller.firmId)) + input.size > FIRM_RECORDINGS_BYTES) throw new RecorderError('The firm’s recordings waiting to be transcribed are full (500 MB). Try again after they are done.', 409, 'firm_full')
  const { data, error } = await d.storage.from(RECORDINGS_BUCKET).createSignedUploadUrl(chunkPath(row, input.part, 0), { upsert: true })
  if (error || !data) throw new Error(`making the upload URL failed: ${error?.message ?? 'no answer'}`)
  return { path: data.path, token: data.token }
}

/** A stored object's bytes, or undefined when it is not there. */
async function stored(d: Db, path: string): Promise<Uint8Array | undefined> {
  const { data, error } = await d.storage.from(RECORDINGS_BUCKET).download(path)
  if (error || !data) return undefined
  return new Uint8Array(await data.arrayBuffer())
}

/**
 * The upload is all there. Audio: its first part's first bytes are checked and
 * the row goes on to `transcribing`. A transcript file: read through normalize,
 * saved ready (an older ready transcript of the meeting becomes `replaced`),
 * and the file removed. A file that is not what it should be cancels the row
 * and removes what was sent.
 */
export async function uploadFinish(caller: Member, input: { transcriptId: string; parts?: { seconds: number }[]; filename?: string }): Promise<{ status: string }> {
  needOn()
  const d = db()
  const row = await ownUpload(d, caller, input.transcriptId)
  const refuse = async (message: string, code: string): Promise<never> => {
    await cancelTranscript(d, caller.firmId, row.id)
    throw new RecorderError(message, 400, code)
  }

  if (row.source === 'upload_audio') {
    const parts = (input.parts ?? []).map((p) => ({ seconds: Math.min(900, Math.max(0, p.seconds)), chunks: 1, done: false }))
    if (parts.length === 0 || parts.length > UPLOAD_PARTS_MAX) return refuse('No audio arrived.', 'no_audio')
    const head = await stored(d, chunkPath(row, 0, 0))
    if (!head || !sniffAudio(head.subarray(0, 16))) return refuse('That file is not audio Platinum can transcribe (M4A, MP3, WAV, WebM, MP4 or Ogg).', 'unreadable')
    const seconds = Math.min(TRANSCRIPT_SECONDS_MAX, Math.round(parts.reduce((sum, p) => sum + p.seconds, 0)))
    const { error } = await d
      .from('meeting_transcripts')
      .update({ status: 'transcribing', parts: parts as unknown as Json, audio_seconds: seconds || null })
      .eq('id', row.id)
      .eq('firm_id', caller.firmId)
      .eq('status', 'uploading')
    if (error) throw new Error(`finishing the upload failed: ${error.message}`)
    return { status: 'transcribing' }
  }

  const bytes = await stored(d, chunkPath(row, 0, 0))
  if (!bytes) return refuse('The transcript file did not arrive. Try again.', 'no_file')
  let standard
  try {
    standard = fromTranscriptFile(input.filename ?? '', bytes)
  } catch (error) {
    if (error instanceof NormalizeError) return refuse(error.message, error.code)
    throw error
  }
  if (!standard.text) return refuse('That transcript file is empty.', 'empty')
  const ready = await d.rpc('ready_transcript', { p_transcript: row.id, p_body: standard.text, p_segments: standard.segments as unknown as Json, p_language: standard.language, p_seconds: standard.seconds })
  if (ready.error) throw new Error(`saving the transcript failed: ${ready.error.message}`)
  log.info('transcript ready', { kind: row.source, count: standard.segments.length })
  await removeTranscriptAudio(d, row).catch((error: unknown) => log.error('transcript file not removed', {}, error))
  await announceReady(d, row)
  await queueDrafting(d, caller.firmId, row.id)
  return { status: 'ready' }
}

/**
 * Notes pasted on "Log a meeting", kept as the meeting's `paste` transcript as
 * well as on the meeting (as today). Left alone when the meeting already has a
 * transcript (recording, on its way or ready: a paste never replaces one) or
 * the family asked not to be recorded. No consent tick: the text is the
 * counselor's own notes, already kept on the meeting. Queued for automatic
 * drafting (transcripts part 2) unless `draft` is false ("Tasks only").
 */
export async function transcriptPaste(caller: Member, input: { meetingId: string; text: string; draft?: boolean }): Promise<{ status: 'ready' | 'skipped'; transcriptId?: string }> {
  needOn()
  const d = db()
  const { meeting, consent } = await meetingAndConsent(d, caller, input.meetingId)
  if (consent?.optOut) return { status: 'skipped' }
  const standard = fromPaste(input.text.slice(0, MAX_TEXT_CHARS))
  if (!standard.text) return { status: 'skipped' }
  const live = await d.from('meeting_transcripts').select('id').eq('firm_id', caller.firmId).eq('meeting_id', meeting.id).in('status', ['recording', 'uploading', 'transcribing', 'ready']).limit(1)
  if (live.error) throw new Error(`reading transcripts failed: ${live.error.message}`)
  if (live.data.length) return { status: 'skipped' }
  const made = await d
    .from('meeting_transcripts')
    .insert({ firm_id: caller.firmId, student_id: meeting.student_id, meeting_id: meeting.id, source: 'paste', status: 'uploading', created_by: caller.userId })
    .select('id')
    .single()
  if (made.error) throw new Error(`saving the pasted transcript failed: ${made.error.message}`)
  const ready = await d.rpc('ready_transcript', { p_transcript: made.data.id, p_body: standard.text, p_segments: [] as unknown as Json, p_language: null, p_seconds: null })
  if (ready.error) throw new Error(`saving the pasted transcript failed: ${ready.error.message}`)
  log.info('transcript ready', { kind: 'paste' })
  // Queued for automatic drafting unless the page asked for tasks only (it drafts those itself).
  if (input.draft !== false) await queueDrafting(d, caller.firmId, made.data.id)
  return { status: 'ready', transcriptId: made.data.id }
}
