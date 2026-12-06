// The browser recorder's actions on /api/documents (api/documents.ts):
//
//   rec_status         whether RECORDING is on, and the caller's auto_record
//   rec_auto           the caller's own "Start recording automatically"
//   rec_start          a `recording` row for a meeting; refused without consent
//   rec_chunk          a one-time signed upload URL for chunk-PPP-NNN of that row
//   rec_finish         the row's parts (seconds, slices) and status transcribing
//   rec_cancel         the row cancelled and its audio removed
//   transcribe         the next part transcribed (job.ts), any member of the firm
//   transcript_retry   a failed row back to transcribing while its audio is kept
//   transcript_delete  a transcript and any audio removed: owner or maker
//   transcripts_sweep  recordings whose tab closed (no slice for 15 minutes)
//                      finished as transcribing, uploads left half-way
//                      cancelled; returns what is still waiting
//
// The upload actions ("Add a recording or transcript") are in upload.ts.
//
// Every action but rec_status, transcripts_sweep and transcript_delete is
// refused while RECORDING is not exactly 'on'; the first two answer "off" and
// do nothing, and a transcript can always be deleted. The caller's firm
// comes from the verified token; every row read and written is filtered by it.
// Writes use the service role (members have no write grant on transcripts).
// Audio never passes through here: the browser sends each slice straight to the
// private bucket with the signed URL. Nothing here logs a path, a name or text.

import type { SupabaseClient } from '@supabase/supabase-js'
import { ABANDONED_MS, PARTS_MAX, SLICES_PER_PART_MAX, partsFromNames, sliceName } from '../../shared/recorder.js'
import { FIRM_RECORDINGS_BYTES, RECORDINGS_BUCKET, RECORDING_OBJECT_BYTES, TRANSCRIPT_SECONDS_MAX, recordingAllowed, type RecordingConsentMethod, type TranscriptCapture } from '../../shared/transcripts.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { env } from '../env.js'
import { log } from '../log.js'
import { serviceClient, serviceConfigured, type Caller } from '../supabase.js'
import { removeRecordingsLeftBehind, removeTranscriptAudio, transcriptPrefix } from './audio.js'
import { cancelTranscript, transcribeNextPart, type JobResult } from './job.js'
import { queueMissed } from '../transcriptDrafts/queue.js'

type Db = SupabaseClient<Database>
type Member = Extract<Caller, { ok: true }>

/** A refusal with a sentence fit to show, and its HTTP status. */
export class RecorderError extends Error {
  readonly status: number
  readonly code: string
  constructor(message: string, status = 400, code = 'refused') {
    super(message)
    this.status = status
    this.code = code
  }
}

const OFF = 'Recording is off on this server.'
export const MISSING_TABLE = ['PGRST205', '42P01', '42703', 'PGRST204']
/** Recording rows one sweep looks at. */
const SWEEP_ROWS = 20

export function needOn(): void {
  // 409, not 403: the person may do this; the server has it switched off.
  if (!env.recording()) throw new RecorderError(OFF, 409, 'recording_off')
}

export function db(): Db {
  if (!serviceConfigured()) throw new RecorderError('The server has no database settings for recording.', 503, 'not_configured')
  return serviceClient()
}

export const consentOf = (s: { recording_consent_at: string | null; recording_consent_method: string | null; recording_opt_out: boolean } | null) =>
  s ? { at: s.recording_consent_at ?? undefined, method: (s.recording_consent_method ?? undefined) as RecordingConsentMethod | undefined, optOut: s.recording_opt_out } : undefined

/** A transcript row of the caller's firm, with what the actions check. */
export async function rowOf(d: Db, caller: Member, transcriptId: string) {
  const { data, error } = await d.from('meeting_transcripts').select('id, firm_id, meeting_id, student_id, source, status, parts, created_by, created_at').eq('firm_id', caller.firmId).eq('id', transcriptId).maybeSingle()
  if (error) throw new Error(`reading the transcript failed: ${error.message}`)
  if (!data) throw new RecorderError('That recording was not found.', 404, 'not_found')
  return data
}

export function mustBeMaker(row: { created_by: string | null }, caller: Member): void {
  if (row.created_by !== caller.userId) throw new RecorderError('Only the person recording can do that.', 403, 'forbidden')
}

// ── Status and the counselor's switch ───────────────────────────────────────

export async function recStatus(caller: Member): Promise<{ on: boolean; autoRecord: boolean; meet: boolean }> {
  const on = env.recording()
  if (!on) return { on: false, autoRecord: false, meet: false }
  const { data, error } = await caller.client.from('counselor_profiles').select('auto_record').eq('firm_id', caller.firmId).eq('user_id', caller.userId).maybeSingle()
  if (error && !MISSING_TABLE.includes(error.code ?? '')) throw new Error(`reading auto_record failed: ${error.message}`)
  // MEET_RECORDINGS: the meeting view shows where a Meet recording is and how to add its audio. Nothing is fetched.
  return { on, autoRecord: Boolean(data?.auto_record), meet: env.meetRecordings() }
}

/** The caller's own switch, written as the caller (the row is private to them). */
export async function recAuto(caller: Member, on: boolean): Promise<{ autoRecord: boolean }> {
  needOn()
  const { error } = await caller.client.from('counselor_profiles').upsert({ firm_id: caller.firmId, user_id: caller.userId, auto_record: on }, { onConflict: 'firm_id,user_id' })
  if (error) throw new Error(`saving auto_record failed: ${error.message}`)
  return { autoRecord: on }
}

// ── Recording ───────────────────────────────────────────────────────────────

export async function recStart(caller: Member, input: { meetingId: string; capture: TranscriptCapture }): Promise<{ transcriptId: string }> {
  needOn()
  const d = db()
  const meeting = await d.from('meetings').select('id, student_id').eq('firm_id', caller.firmId).eq('id', input.meetingId).maybeSingle()
  if (meeting.error) throw new Error(`reading the meeting failed: ${meeting.error.message}`)
  if (!meeting.data) throw new RecorderError('That meeting was not found.', 404, 'not_found')
  const student = await d.from('students').select('recording_consent_at, recording_consent_method, recording_opt_out').eq('firm_id', caller.firmId).eq('id', meeting.data.student_id).maybeSingle()
  if (student.error) throw new Error(`reading recording consent failed: ${student.error.message}`)
  if (!recordingAllowed(consentOf(student.data))) throw new RecorderError('This family’s consent to recording is not on record.', 403, 'consent')
  const made = await d
    .from('meeting_transcripts')
    .insert({ firm_id: caller.firmId, student_id: meeting.data.student_id, meeting_id: meeting.data.id, source: 'recorder', status: 'recording', capture: input.capture, parts: [] as unknown as Json, created_by: caller.userId })
    .select('id')
    .single()
  if (made.error) {
    // The partial unique index: one recording per meeting at a time.
    if (made.error.code === '23505') throw new RecorderError('This meeting is already being recorded.', 409, 'already_recording')
    throw new Error(`starting the recording failed: ${made.error.message}`)
  }
  log.info('recording started', { kind: input.capture })
  return { transcriptId: made.data.id }
}

/** The bytes the firm's waiting audio takes now, from storage's own listing. */
export async function firmRecordingBytes(d: Db, firmId: string): Promise<number> {
  let total = 0
  let objects = 0
  const folders = [firmId]
  while (folders.length && objects < 5_000) {
    const folder = folders.shift()!
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await d.storage.from(RECORDINGS_BUCKET).list(folder, { limit: 1000, offset })
      if (error) throw new Error(`listing recordings failed: ${error.message}`)
      for (const item of data) {
        if (item.id === null) folders.push(`${folder}/${item.name}`)
        else {
          objects++
          total += Number((item.metadata as { size?: number } | null)?.size ?? 0)
        }
      }
      if (data.length < 1000) break
    }
  }
  return total
}

export async function recChunk(caller: Member, input: { transcriptId: string; part: number; slice: number; size: number }): Promise<{ path: string; token: string }> {
  needOn()
  if (input.part >= PARTS_MAX || input.slice >= SLICES_PER_PART_MAX) throw new RecorderError('This recording is longer than Platinum keeps.', 400, 'too_long')
  if (input.size <= 0 || input.size > RECORDING_OBJECT_BYTES) throw new RecorderError('That piece of audio is too large.', 400, 'too_large')
  const d = db()
  const row = await rowOf(d, caller, input.transcriptId)
  mustBeMaker(row, caller)
  if (row.status !== 'recording') throw new RecorderError('This recording has already ended.', 409, 'ended')
  if ((await firmRecordingBytes(d, caller.firmId)) + input.size > FIRM_RECORDINGS_BYTES) throw new RecorderError('The firm’s recordings waiting to be transcribed are full (500 MB). Try again after they are done.', 409, 'firm_full')
  const path = `${transcriptPrefix(row)}${sliceName({ part: input.part, slice: input.slice })}`
  // upsert: a slice sent again after a dropped answer replaces itself.
  const { data, error } = await d.storage.from(RECORDINGS_BUCKET).createSignedUploadUrl(path, { upsert: true })
  if (error || !data) throw new Error(`making the upload URL failed: ${error?.message ?? 'no answer'}`)
  return { path: data.path, token: data.token }
}

/** `capture` is the call's audio added during the recording (mic_and_tab), when it was. */
export async function recFinish(caller: Member, input: { transcriptId: string; parts: { seconds: number; chunks: number }[]; capture?: TranscriptCapture }): Promise<{ status: string }> {
  needOn()
  const d = db()
  const row = await rowOf(d, caller, input.transcriptId)
  mustBeMaker(row, caller)
  if (row.status !== 'recording') return { status: row.status }
  const parts = input.parts.filter((p) => p.chunks > 0).map((p) => ({ seconds: Math.min(900, Math.max(0, p.seconds)), chunks: p.chunks, done: false }))
  if (parts.length === 0) {
    await cancelTranscript(d, caller.firmId, row.id)
    return { status: 'cancelled' }
  }
  const seconds = Math.min(TRANSCRIPT_SECONDS_MAX, Math.round(parts.reduce((sum, p) => sum + p.seconds, 0)))
  const { data, error } = await d
    .from('meeting_transcripts')
    .update({ status: 'transcribing', parts: parts as unknown as Json, audio_seconds: seconds || null, ...(input.capture ? { capture: input.capture } : {}) })
    .eq('id', row.id)
    .eq('firm_id', caller.firmId)
    .eq('status', 'recording')
    .select('status')
  if (error) throw new Error(`finishing the recording failed: ${error.message}`)
  return { status: data[0]?.status ?? (await rowOf(d, caller, row.id)).status }
}

export async function recCancel(caller: Member, input: { transcriptId: string }): Promise<{ status: 'cancelled' }> {
  needOn()
  const d = db()
  const row = await rowOf(d, caller, input.transcriptId)
  mustBeMaker(row, caller)
  await cancelTranscript(d, caller.firmId, row.id)
  return { status: 'cancelled' }
}

// ── Transcribing ────────────────────────────────────────────────────────────

/** One part a call. Any member of the firm, so a colleague's open app can finish it. */
export async function transcribeOne(caller: Member, input: { transcriptId: string }): Promise<JobResult> {
  needOn()
  return transcribeNextPart(db(), caller.firmId, input.transcriptId)
}

/** A failed transcript tried again, while its audio is still kept. The firm's owner or the person who made it. */
export async function transcriptRetry(caller: Member, input: { transcriptId: string }): Promise<{ status: string }> {
  needOn()
  const d = db()
  const row = await rowOf(d, caller, input.transcriptId)
  if (caller.role !== 'owner' && row.created_by !== caller.userId) throw new RecorderError('Only the firm’s owner or the person who made it can retry this.', 403, 'forbidden')
  if (row.status !== 'failed') return { status: row.status }
  if (row.parts === null) throw new RecorderError('The audio is gone (it is kept 24 hours after a failure), so this cannot be tried again.', 409, 'expired')
  const { error } = await d.from('meeting_transcripts').update({ status: 'transcribing', failed_at: null, error_code: null }).eq('id', row.id).eq('firm_id', caller.firmId).eq('status', 'failed')
  if (error) throw new Error(`retrying the transcript failed: ${error.message}`)
  return { status: 'transcribing' }
}

/**
 * Deletes a transcript of the caller's firm, and any audio it still has: the
 * firm's owner or the person who made it. Allowed with RECORDING off too, so a
 * firm that turned recording off can still remove what it kept. The database
 * notes the audio prefix when the row goes (recordings_to_remove); the audio is
 * removed here at once and the note drained.
 */
export async function transcriptDelete(caller: Member, input: { transcriptId: string }): Promise<{ deleted: true }> {
  const d = db()
  const row = await rowOf(d, caller, input.transcriptId)
  if (caller.role !== 'owner' && row.created_by !== caller.userId) throw new RecorderError('Only the firm’s owner or the person who made it can delete this transcript.', 403, 'forbidden')
  const { error } = await d.from('meeting_transcripts').delete().eq('id', row.id).eq('firm_id', caller.firmId)
  if (error) throw new Error(`deleting the transcript failed: ${error.message}`)
  log.info('transcript deleted', { kind: row.source })
  await removeTranscriptAudio(d, row).catch((e: unknown) => log.error('recordings not removed', {}, e))
  await removeRecordingsLeftBehind(d, caller.firmId).catch((e: unknown) => log.error('recordings not removed', {}, e))
  return { deleted: true }
}

// ── A closed tab ────────────────────────────────────────────────────────────

/** When the newest slice of a recording reached the bucket, and the slices' names. */
async function slicesOf(d: Db, row: { firm_id: string; meeting_id: string; id: string }): Promise<{ names: string[]; newest: number | undefined }> {
  const { data, error } = await d.storage.from(RECORDINGS_BUCKET).list(transcriptPrefix(row).replace(/\/$/, ''), { limit: 1000 })
  if (error) throw new Error(`listing a recording failed: ${error.message}`)
  let newest: number | undefined
  const names: string[] = []
  for (const item of data) {
    if (item.id === null) continue
    names.push(item.name)
    const at = Date.parse(item.updated_at ?? item.created_at ?? '')
    if (!Number.isNaN(at)) newest = Math.max(newest ?? 0, at)
  }
  return { names, newest }
}

/**
 * Recordings whose tab stopped sending: no new slice for 15 minutes (or none
 * at all, 15 minutes after the row was made). Each becomes `transcribing` with
 * its parts read from the slices that arrived, or `cancelled` when none did.
 * Returns how many were finished. Never throws for a missing table.
 */
export async function finishAbandoned(d: Db, firmId: string, now = Date.now()): Promise<number> {
  const cutoff = new Date(now - ABANDONED_MS).toISOString()
  const rows = await d.from('meeting_transcripts').select('id, firm_id, meeting_id, created_at').eq('firm_id', firmId).eq('status', 'recording').lt('created_at', cutoff).limit(SWEEP_ROWS)
  if (rows.error) {
    if (MISSING_TABLE.includes(rows.error.code ?? '')) return 0
    throw new Error(`reading recordings failed: ${rows.error.message}`)
  }
  let finished = 0
  for (const row of rows.data) {
    try {
      const { names, newest } = await slicesOf(d, row)
      if (newest !== undefined && newest > now - ABANDONED_MS) continue
      const parts = partsFromNames(names)
      if (parts.length === 0) await cancelTranscript(d, firmId, row.id)
      else {
        const { error } = await d.from('meeting_transcripts').update({ status: 'transcribing', parts: parts as unknown as Json }).eq('id', row.id).eq('firm_id', firmId).eq('status', 'recording')
        if (error) throw new Error(error.message)
      }
      finished++
    } catch (error) {
      log.error('recording not finished', {}, error)
    }
  }
  if (finished) log.info('recordings finished after their tab closed', { count: finished })
  return finished + (await cancelAbandonedUploads(d, firmId, now))
}

/**
 * Uploads ("Add a recording or transcript") whose tab closed: nothing new for
 * 15 minutes. An upload is whole or useless, so each is cancelled and what
 * arrived removed. Returns how many.
 */
export async function cancelAbandonedUploads(d: Db, firmId: string, now = Date.now()): Promise<number> {
  const cutoff = new Date(now - ABANDONED_MS).toISOString()
  const rows = await d.from('meeting_transcripts').select('id, firm_id, meeting_id, created_at').eq('firm_id', firmId).eq('status', 'uploading').lt('created_at', cutoff).limit(SWEEP_ROWS)
  if (rows.error) {
    if (MISSING_TABLE.includes(rows.error.code ?? '')) return 0
    throw new Error(`reading uploads failed: ${rows.error.message}`)
  }
  let cancelled = 0
  for (const row of rows.data) {
    try {
      const { newest } = await slicesOf(d, row)
      if (newest !== undefined && newest > now - ABANDONED_MS) continue
      await cancelTranscript(d, firmId, row.id)
      cancelled++
    } catch (error) {
      log.error('upload not cancelled', {}, error)
    }
  }
  if (cancelled) log.info('uploads cancelled after their tab closed', { count: cancelled })
  return cancelled
}

/** On app load: finish recordings whose tab closed, and say which transcripts still wait for the server. */
export async function transcriptsSweep(caller: Member): Promise<{ on: boolean; waiting: string[] }> {
  if (!env.recording() || !serviceConfigured()) return { on: false, waiting: [] }
  const d = serviceClient()
  await finishAbandoned(d, caller.firmId)
  // Ready transcripts whose drafting was never queued (a lost request): queued now, once.
  await queueMissed(d, caller.firmId)
  const waiting = await d.from('meeting_transcripts').select('id').eq('firm_id', caller.firmId).eq('status', 'transcribing').order('created_at').limit(10)
  if (waiting.error) {
    if (MISSING_TABLE.includes(waiting.error.code ?? '')) return { on: true, waiting: [] }
    throw new Error(`reading transcripts failed: ${waiting.error.message}`)
  }
  return { on: true, waiting: waiting.data.map((r) => r.id) }
}
