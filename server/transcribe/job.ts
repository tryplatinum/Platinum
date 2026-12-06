// Turning a meeting's stored audio into its transcript, one part per call.
//
// A row in `transcribing` has `parts`: [{ seconds, chunks, done }], one entry a
// part of at most 10 minutes. Each call takes the first part not done, joins
// its slices in order from the recordings bucket (one recorder's output, so one
// valid file), checks what it is by its first bytes, sends it to Groq with the
// meeting's prompt, and keeps its segments, moved on by the seconds of the
// parts before it. A part done twice (two callers at once) replaces its own
// segments rather than adding them again.
//
// After the last part the standard transcript is made (normalize.ts), the row
// is made ready through ready_transcript() (which marks an older ready one
// 'replaced'), and the audio is removed at once.
//
// A final failure marks the row failed with failed_at and an error code; its
// audio is kept 24 hours for a retry and then swept (audio.ts). Groq being busy
// (429 after the retries) is not a failure: the row stays transcribing and the
// next call tries again. Audio of a student without recording consent is never
// sent: the row fails with `consent` and the audio is removed at once.
//
// Service role only, after the caller's firm has been checked. Every read and
// write is filtered by firm. Nothing here logs a transcript, a prompt, a name
// or a path.

import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { RECORDINGS_BUCKET, TRANSCRIPT_PARTS_MAX, TRANSCRIPT_SECONDS_MAX, recordingAllowed, transcriptSegment, type TranscriptSegment, type TranscriptStatus } from '../../shared/transcripts.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { env } from '../env.js'
import { log } from '../log.js'
import { announceReady } from './announce.js'
import { queueDrafting } from '../transcriptDrafts/queue.js'
import { chunkPath, removeTranscriptAudio } from './audio.js'
import { GROQ_REQUEST_BYTES, TranscribeError, sniffAudio, transcribe, type TranscribeOptions } from './groq.js'
import { NORMALIZE_BY_SOURCE, fromAudio } from './normalize.js'
import { whisperPrompt, type Language, type PromptVocabulary } from './prompt.js'

type Db = SupabaseClient<Database>

// A part is at most 10 minutes from the recorder or an upload (they cap it at 900 themselves); a
// Zoom cloud recording is one part of the whole meeting (at most 24 MB), so the schema allows up to 4 hours.
export const partEntry = z.strictObject({ seconds: z.number().min(0).max(TRANSCRIPT_SECONDS_MAX), chunks: z.number().int().min(0).max(30), done: z.boolean() })
export type PartEntry = z.infer<typeof partEntry>
const partsList = z.array(partEntry).max(TRANSCRIPT_PARTS_MAX)

export type JobErrorCode = 'groq_failed' | 'too_large' | 'no_audio' | 'consent' | 'unreadable'

export class TranscriptJobError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export interface JobResult {
  status: TranscriptStatus
  /** Parts done, of all. */
  done: number
  total: number
  /** When Groq was busy: seconds it asked to wait, when it said. */
  retryAfter?: number
  errorCode?: JobErrorCode
}

const ROW = 'id, firm_id, student_id, meeting_id, source, status, parts, segments, language, created_by'

const asLanguage = (value: string | null | undefined): Language => (value === 'zh-Hans' || value === 'zh-Hant' ? value : 'en')

/** The meeting's vocabulary: names, school and colleges only. */
export async function vocabularyFor(db: Db, firmId: string, studentId: string, counselorId: string | null): Promise<PromptVocabulary> {
  const [student, parents, colleges, counselor] = await Promise.all([
    db.from('students').select('first_name, last_name, local_name, language, school').eq('firm_id', firmId).eq('id', studentId).maybeSingle(),
    db.from('parents').select('name, local_name, language').eq('firm_id', firmId).eq('student_id', studentId).limit(6),
    db.from('colleges').select('name').eq('firm_id', firmId).eq('student_id', studentId).order('seq').limit(30),
    counselorId ? db.from('firm_members').select('display_name').eq('firm_id', firmId).eq('user_id', counselorId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  for (const read of [student, parents, colleges, counselor]) if (read.error) throw new Error(`reading the meeting's names failed: ${read.error.message}`)
  const s = student.data
  return {
    studentLanguage: asLanguage(s?.language),
    parentLanguages: (parents.data ?? []).map((p) => asLanguage(p.language)),
    studentNames: s ? [`${s.first_name} ${s.last_name}`.trim(), s.local_name ?? ''] : [],
    parentNames: (parents.data ?? []).flatMap((p) => [p.name, p.local_name ?? '']),
    counselorName: counselor.data?.display_name ?? undefined,
    school: s?.school || undefined,
    colleges: (colleges.data ?? []).map((c) => c.name),
  }
}

async function readRow(db: Db, firmId: string, transcriptId: string) {
  const { data, error } = await db.from('meeting_transcripts').select(ROW).eq('firm_id', firmId).eq('id', transcriptId).maybeSingle()
  if (error) throw new Error(`reading the transcript failed: ${error.message}`)
  if (!data) throw new TranscriptJobError('That transcript was not found.', 404)
  return data
}

type Row = Awaited<ReturnType<typeof readRow>>

/** Marks the row failed for good. Audio is kept 24 hours, except without consent, where it goes at once. */
async function fail(db: Db, row: Row, code: JobErrorCode, total: number, done: number): Promise<JobResult> {
  const { error } = await db
    .from('meeting_transcripts')
    .update({ status: 'failed', failed_at: new Date().toISOString(), error_code: code })
    .eq('id', row.id)
    .eq('firm_id', row.firm_id)
    .eq('status', 'transcribing')
  if (error) throw new Error(`marking the transcript failed: ${error.message}`)
  log.warn('transcript failed', { code, kind: row.source })
  if (code === 'consent') await removeTranscriptAudio(db, row).catch((e: unknown) => log.error('recordings not removed', { code }, e))
  return { status: 'failed', done, total, errorCode: code }
}

/** One part's slices, joined in order. Stops at the first slice that is not there. */
async function partAudio(db: Db, row: Row, part: number, chunks: number): Promise<Uint8Array> {
  const pieces: Uint8Array[] = []
  let size = 0
  for (let slice = 0; slice < chunks; slice++) {
    const { data, error } = await db.storage.from(RECORDINGS_BUCKET).download(chunkPath(row, part, slice))
    if (error || !data) break
    const bytes = new Uint8Array(await data.arrayBuffer())
    size += bytes.byteLength
    // Over the limit: stop reading, the caller refuses it.
    if (size > GROQ_REQUEST_BYTES) return new Uint8Array(size)
    pieces.push(bytes)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    out.set(piece, at)
    at += piece.byteLength
  }
  return out
}

/**
 * Transcribes the next part of one transcript and, after the last, makes it
 * ready and removes its audio. One part a call, so each call fits a 60-second
 * route. Refused while RECORDING is not on.
 */
export async function transcribeNextPart(db: Db, firmId: string, transcriptId: string, options: TranscribeOptions = {}): Promise<JobResult> {
  if (!env.recording()) throw new TranscriptJobError('Recording is off on this server.', 403)
  const row = await readRow(db, firmId, transcriptId)
  const parsedParts = partsList.safeParse(row.parts ?? [])
  const parts = parsedParts.success ? parsedParts.data : []
  const total = parts.length
  const doneCount = parts.filter((p) => p.done).length
  if (row.status !== 'transcribing') return { status: row.status as TranscriptStatus, done: doneCount, total }
  if (NORMALIZE_BY_SOURCE[row.source as keyof typeof NORMALIZE_BY_SOURCE] !== 'audio') throw new TranscriptJobError('That transcript has no audio to transcribe.')
  if (!parsedParts.success || total === 0) return fail(db, row, 'no_audio', total, doneCount)

  const consent = await db.from('students').select('recording_consent_at, recording_consent_method, recording_opt_out').eq('firm_id', firmId).eq('id', row.student_id).maybeSingle()
  if (consent.error) throw new Error(`reading recording consent failed: ${consent.error.message}`)
  const allowed = recordingAllowed(consent.data ? { at: consent.data.recording_consent_at ?? undefined, method: (consent.data.recording_consent_method ?? undefined) as never, optOut: consent.data.recording_opt_out } : undefined)
  if (!allowed) return fail(db, row, 'consent', total, doneCount)

  const kept = z.array(transcriptSegment).safeParse(row.segments ?? [])
  let segments: TranscriptSegment[] = kept.success ? kept.data : []
  let language = row.language

  const index = parts.findIndex((p) => !p.done)
  if (index >= 0) {
    const part = parts[index]
    const offset = parts.slice(0, index).reduce((sum, p) => sum + p.seconds, 0)
    const bytes = await partAudio(db, row, index, part.chunks)
    let heard: TranscriptSegment[] = []
    if (bytes.byteLength > GROQ_REQUEST_BYTES) return fail(db, row, 'too_large', total, doneCount)
    if (bytes.byteLength > 0) {
      const mime = sniffAudio(bytes)
      if (!mime) return fail(db, row, 'unreadable', total, doneCount)
      const prompt = options.prompt ?? whisperPrompt(await vocabularyFor(db, firmId, row.student_id, row.created_by))
      try {
        const answer = await transcribe({ bytes, mime, seconds: part.seconds || null }, { ...options, prompt }, offset)
        heard = answer.segments
        if (part.seconds <= 0) part.seconds = Math.min(row.source === 'zoom_cloud' ? TRANSCRIPT_SECONDS_MAX : 900, answer.partSeconds[0] ?? 0)
        language ??= answer.language
      } catch (error) {
        if (error instanceof TranscribeError) {
          if (error.code === 'rate_limited') return { status: 'transcribing', done: doneCount, total, retryAfter: error.retryAfter }
          return fail(db, row, error.code === 'too_large' ? 'too_large' : error.code === 'no_audio' ? 'no_audio' : 'groq_failed', total, doneCount)
        }
        throw error
      }
    }
    // This part's segments replace any it had (a second caller doing the same part).
    const end = offset + (part.seconds || Infinity)
    segments = [...segments.filter((s) => s.start < offset || s.start >= end), ...heard].sort((a, b) => a.start - b.start)
    part.done = true
    const saved = await db
      .from('meeting_transcripts')
      .update({ parts: parts as unknown as Json, segments: segments as unknown as Json, language })
      .eq('id', row.id)
      .eq('firm_id', firmId)
      .eq('status', 'transcribing')
      .select('id')
    if (saved.error) throw new Error(`saving the transcript part failed: ${saved.error.message}`)
    if (!saved.data.length) return { status: (await readRow(db, firmId, transcriptId)).status as TranscriptStatus, done: doneCount, total }
    if (parts.some((p) => !p.done)) return { status: 'transcribing', done: doneCount + 1, total }
  }

  // Every part is done: the standard transcript, ready, and the audio gone.
  const seconds = parts.reduce((sum, p) => sum + p.seconds, 0)
  const standard = fromAudio({ text: '', segments, language, seconds })
  if (!standard.text) return fail(db, row, 'no_audio', total, total)
  const ready = await db.rpc('ready_transcript', { p_transcript: row.id, p_body: standard.text, p_segments: standard.segments as unknown as Json, p_language: standard.language, p_seconds: standard.seconds })
  if (ready.error) throw new Error(`saving the transcript failed: ${ready.error.message}`)
  log.info('transcript ready', { kind: row.source, count: standard.segments.length })
  await removeTranscriptAudio(db, row).catch((error: unknown) => log.error('recordings not removed', {}, error))
  await announceReady(db, row)
  // Automatic drafting, queued once (transcripts part 2): the browser that drives this, or the next to look, runs it.
  await queueDrafting(db, firmId, row.id)
  return { status: 'ready', done: total, total }
}

/** Stops the work: the row cancelled and its audio removed. For the person who made it (checked by the caller). */
export async function cancelTranscript(db: Db, firmId: string, transcriptId: string): Promise<void> {
  const row = await readRow(db, firmId, transcriptId)
  if (['ready', 'replaced', 'cancelled'].includes(row.status)) return
  const { error } = await db.from('meeting_transcripts').update({ status: 'cancelled' }).eq('id', row.id).eq('firm_id', firmId).in('status', ['recording', 'uploading', 'transcribing', 'failed'])
  if (error) throw new Error(`cancelling the transcript failed: ${error.message}`)
  await removeTranscriptAudio(db, row)
}
