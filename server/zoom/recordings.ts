// Zoom cloud recordings: after a Zoom meeting Platinum made has ended, its
// audio-only recording is looked for, downloaded with the counselor's own
// token, and handed to the transcription job (server/transcribe/job.ts) as a
// `zoom_cloud` transcript. The audio waits in the private recordings bucket
// only until its transcript is saved, like every other source.
//
// Only GET is ever sent to Zoom here: nothing in the counselor's Zoom is
// changed or deleted. Only an audio-only M4A of at most 24 MB is fetched;
// larger becomes a `too_large` row (the card says how to add it by hand).
// Without the family's recording consent nothing is downloaded: a `consent`
// row says a recording is there and why it was not fetched.
//
// When: on app load, on opening Today or Meetings (recordings_check on
// /api/zoom), and on dispatcher runs; each meeting at most every 10 minutes per
// counselor (the shared rate-limit count), from its scheduled end for 48 hours.
//
// Behind ZOOM_RECORDINGS=on and RECORDING=on, and the counselor's own
// "Fetch my Zoom cloud recordings" (the recordings scope on their connection).
// Nothing here logs a URL, a token, a Zoom id, a name or a file name.

import type { SupabaseClient } from '@supabase/supabase-js'
import { sniffAudio } from '../../shared/uploads.js'
import { FIRM_RECORDINGS_BYTES, RECORDINGS_BUCKET, TRANSCRIPT_SECONDS_MAX, recordingAllowed } from '../../shared/transcripts.js'
import {
  ZOOM_AUDIO_BYTES_MAX,
  ZOOM_RECORDING_EVERY_MINUTES,
  ZOOM_RECORDING_SCOPE,
  isZoomDownloadUrl,
  meetingEnd,
  pickZoomAudio,
  zoomRecordingWindow,
  type ZoomRecordingMeeting,
  type ZoomRecordings,
  type ZoomRecordingsAnswer,
} from '../../shared/zoom.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { firmTimeZone } from '../firmTime.js'
import { log } from '../log.js'
import { limited } from '../rateLimit.js'
import { chunkPath } from '../transcribe/audio.js'
import { cancelTranscript } from '../transcribe/job.js'
import { consentOf, firmRecordingBytes } from '../transcribe/recorder.js'
import { zoom } from './config.js'
import { RECORDINGS_OFF, ZoomError, accessTokenFor, forgetAccessTokens, recordingsOn, recordingsState, zoomAvailable, type Who } from './connection.js'

type Db = SupabaseClient<Database>

const API = 'https://api.zoom.us/v2'

/** Meetings Zoom is asked about in one call, at most. */
export const ASKS_PER_CALL = 3
/** Recordings downloaded in one call, at most. */
export const DOWNLOADS_PER_CALL = 1
/**
 * A download starts only this soon after the call began, so the download (one
 * Zoom call's limit, 25 s) and the copy into storage (25 s) fit the 60-second
 * route even after a token refresh and a listing.
 */
export const DOWNLOAD_START_MS = 8_000
/** How many checks one person's browser may ask Zoom for in 10 minutes; past this, the answer comes from Platinum only. */
export const CHECKS_PER_PERSON = 20

const ZOOM_ID = /^\d{1,20}$/
const DAY_MS = 24 * 60 * 60 * 1000
const LIVE = ['recording', 'uploading', 'transcribing', 'ready']
/** A ready transcript of the counselor's microphone only (no call audio): a Zoom cloud recording may replace it. */
export const micOnlyReady = (r: { source: string; status: string; capture?: string | null }): boolean => r.source === 'recorder' && r.capture === 'mic' && r.status === 'ready'

const off = () => new ZoomError(RECORDINGS_OFF.code, RECORDINGS_OFF.message, RECORDINGS_OFF.status)

/** Refused with one fixed error while ZOOM_RECORDINGS or RECORDING is not on. */
export function requireRecordingsOn(): void {
  if (!recordingsOn()) throw off()
}

/** A GET to Zoom with this person's token, redirects not followed. A 401 gets one fresh token and one more try. */
async function zoomGet(who: Who, url: string): Promise<Response> {
  const send = async () => zoom.fetch(url, { method: 'GET', headers: { authorization: `Bearer ${await accessTokenFor(who)}` }, redirect: 'manual' })
  const res = await send()
  if (res.status !== 401) return res
  forgetAccessTokens()
  return send()
}

/**
 * The recording file. Zoom's download address may redirect to a signed file
 * address; that one is followed without the counselor's token, so the token
 * only ever goes to zoom.us.
 */
async function download(who: Who, url: string): Promise<Response> {
  const res = await zoomGet(who, url)
  if (res.status < 300 || res.status >= 400) return res
  const next = res.headers.get('location')
  await res.body?.cancel().catch(() => undefined)
  if (!next) throw new Error('zoom download redirected nowhere')
  const target = new URL(next, url)
  if (target.protocol !== 'https:') throw new Error('zoom download redirected off https')
  return zoom.fetch(target.toString(), { method: 'GET', redirect: 'follow' })
}

/** Zoom says the grant has no recordings scope (400 with code 4711), or refuses it (401 after a fresh token, 403). */
async function scopeRefused(res: Response): Promise<boolean> {
  if (res.status === 401 || res.status === 403) return true
  if (res.status !== 400) return false
  const body = (await res.clone().json().catch(() => undefined)) as { code?: unknown } | undefined
  return body?.code === 4711
}

/** The body, read up to `max` bytes; undefined past it (the rest is not read). */
async function readCapped(res: Response, max: number): Promise<Uint8Array | undefined> {
  const declared = Number(res.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined)
    return undefined
  }
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const reader = res.body.getReader()
  const pieces: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      return undefined
    }
    pieces.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    out.set(piece, at)
    at += piece.byteLength
  }
  return out
}

/** A row that says a recording is there but was not fetched (no consent, or too large). No audio, ever. */
async function noteRow(d: Db, who: Who, meeting: { id: string; student_id: string }, code: 'consent' | 'too_large'): Promise<string> {
  const now = new Date().toISOString()
  const made = await d
    .from('meeting_transcripts')
    .insert({ firm_id: who.firmId, student_id: meeting.student_id, meeting_id: meeting.id, source: 'zoom_cloud', status: 'failed', failed_at: now, error_code: code, created_by: who.userId })
    .select('id')
    .single()
  if (made.error) throw new Error(`noting the Zoom recording failed: ${made.error.message}`)
  log.info('zoom recording not fetched', { code })
  return made.data.id
}

/**
 * Downloads the audio with the counselor's token into the recordings bucket and
 * marks the row `transcribing` (one part). Answers the transcript id, or
 * undefined when it did not work this time (the row is cancelled and its
 * audio removed; the meeting is looked at again later).
 */
async function fetchAudio(d: Db, who: Who, meeting: { id: string; student_id: string }, audio: { url: string; bytes: number; seconds?: number }): Promise<string | undefined> {
  if (!isZoomDownloadUrl(audio.url)) return undefined
  if ((await firmRecordingBytes(d, who.firmId)) + Math.max(audio.bytes, 1) > FIRM_RECORDINGS_BYTES) {
    log.warn('zoom recording waits: the firm’s recordings are full')
    return undefined
  }
  const made = await d
    .from('meeting_transcripts')
    // parts [] from the start: a row that may hold audio is one the sweep looks at.
    .insert({ firm_id: who.firmId, student_id: meeting.student_id, meeting_id: meeting.id, source: 'zoom_cloud', status: 'uploading', parts: [] as unknown as Json, created_by: who.userId })
    .select('id, firm_id, meeting_id')
    .single()
  if (made.error) throw new Error(`starting the Zoom recording failed: ${made.error.message}`)
  const row = made.data
  try {
    const res = await download(who, audio.url)
    if (!res.ok) throw new Error(`zoom download answered ${res.status}`)
    const bytes = await readCapped(res, ZOOM_AUDIO_BYTES_MAX)
    if (!bytes || bytes.byteLength === 0) throw new Error('zoom download empty or too large')
    if (!sniffAudio(bytes.subarray(0, 16))) throw new Error('zoom download is not audio')
    const { error: stored } = await d.storage.from(RECORDINGS_BUCKET).upload(chunkPath(row, 0, 0), bytes, { contentType: 'audio/mp4', upsert: true })
    if (stored) throw new Error(`storing the Zoom recording failed: ${stored.message}`)
    const seconds = Math.min(TRANSCRIPT_SECONDS_MAX, Math.max(0, audio.seconds ?? 0))
    const { error } = await d
      .from('meeting_transcripts')
      .update({ status: 'transcribing', parts: [{ seconds, chunks: 1, done: false }] as unknown as Json, audio_seconds: seconds || null })
      .eq('id', row.id)
      .eq('firm_id', who.firmId)
      .eq('status', 'uploading')
    if (error) throw new Error(`handing over the Zoom recording failed: ${error.message}`)
    log.info('zoom recording fetched', { kind: 'zoom_cloud' })
    return row.id
  } catch (error) {
    log.error('zoom recording not fetched', {}, error)
    await cancelTranscript(d, who.firmId, row.id).catch(() => undefined)
    return undefined
  }
}

export interface CheckOptions {
  now?: number
  /** When the call began, for the download's time budget. */
  started?: number
  /** False: answer from Platinum's own rows only, asking Zoom nothing. */
  ask?: boolean
}

/**
 * Looks for this counselor's recordings of their own Zoom meetings (those
 * whose counselor_id is theirs) that ended in the last 48 hours, and fetches at most one. Answers where each of those
 * meetings stands. `d` is the service-role client; every read and write is
 * filtered by the firm.
 */
export async function checkRecordings(d: Db, who: Who, options: CheckOptions = {}): Promise<ZoomRecordingsAnswer> {
  requireRecordingsOn()
  const now = options.now ?? Date.now()
  const started = options.started ?? now
  let recordings: ZoomRecordings = await recordingsState(who)
  const answer: ZoomRecordingsAnswer = { recordings, meetings: [], fetched: [] }
  if (recordings === 'off') return answer

  const zone = await firmTimeZone(who.firmId)
  const day = (at: number) => new Date(at).toISOString().slice(0, 10)
  const read = await d
    .from('meetings')
    .select('id, student_id, date, time, duration_min, video_provider, video_external_id')
    .eq('firm_id', who.firmId)
    // Only the caller's own meetings: Zoom is asked with their connection, about meetings they scheduled.
    .eq('counselor_id', who.userId)
    .eq('video_provider', 'zoom')
    .gte('date', day(now - 4 * DAY_MS))
    .lte('date', day(now + DAY_MS))
  if (read.error) throw new Error(`reading meetings failed: ${read.error.message}`)
  const meetings = read.data
    .filter((m) => m.video_external_id && ZOOM_ID.test(m.video_external_id))
    .map((m) => ({ ...m, end: meetingEnd({ date: m.date, time: m.time, durationMin: m.duration_min }, zone) }))
    .map((m) => ({ ...m, window: zoomRecordingWindow(m.end, now) }))
    .filter((m) => m.window === 'looking' || m.window === 'gave_up')
    .sort((a, b) => b.end - a.end)
  if (meetings.length === 0) return answer

  const ids = meetings.map((m) => m.id)
  const [rowsRead, studentsRead] = await Promise.all([
    d.from('meeting_transcripts').select('id, meeting_id, source, status, capture, error_code, created_at').eq('firm_id', who.firmId).in('meeting_id', ids).order('created_at', { ascending: false }),
    d.from('students').select('id, recording_consent_at, recording_consent_method, recording_opt_out').eq('firm_id', who.firmId).in('id', [...new Set(meetings.map((m) => m.student_id))]),
  ])
  if (rowsRead.error) throw new Error(`reading transcripts failed: ${rowsRead.error.message}`)
  if (studentsRead.error) throw new Error(`reading recording consent failed: ${studentsRead.error.message}`)
  const consent = new Map(studentsRead.data.map((s) => [s.id, consentOf(s)]))

  let asks = 0
  let downloads = 0
  for (const meeting of meetings) {
    const rows = rowsRead.data.filter((r) => r.meeting_id === meeting.id)
    // A transcript from another source (the recorder with the call's audio, an upload, a paste) is the meeting's: Zoom is not
    // fetched as well. The one exception is a ready recording of the counselor's microphone alone: Zoom's recording hears
    // both sides, so it is fetched and, once ready, replaces it (ready_transcript marks the older one replaced).
    if (rows.some((r) => r.source !== 'zoom_cloud' && LIVE.includes(r.status) && !micOnlyReady(r))) continue
    const own = rows.find((r) => r.source === 'zoom_cloud')
    const family = consent.get(meeting.student_id)
    const allowed = recordingAllowed(family)
    const put = (state: ZoomRecordingMeeting['state'], transcriptId?: string) => answer.meetings.push({ meetingId: meeting.id, state, ...(transcriptId ? { transcriptId } : {}) })

    if (own && !(own.status === 'failed' && own.error_code === 'consent')) {
      put(own.status === 'failed' && own.error_code === 'too_large' ? 'too_large' : 'fetched', own.id)
      continue
    }
    // A recording found before consent was on record is looked at again once it is.
    if (own && !(allowed && meeting.window === 'looking')) {
      put(allowed ? 'gave_up' : family?.optOut ? 'opt_out' : 'consent', own.id)
      continue
    }
    if (meeting.window === 'gave_up') {
      put('gave_up')
      continue
    }
    if (options.ask === false || recordings !== 'on' || asks >= ASKS_PER_CALL || (await limited(`zoomrec:${who.firmId}:${meeting.id}:${who.userId}`, 1, ZOOM_RECORDING_EVERY_MINUTES * 60))) {
      put('looking')
      continue
    }
    asks++

    let res: Response
    try {
      res = await zoomGet(who, `${API}/meetings/${meeting.video_external_id}/recordings`)
    } catch (error) {
      if (error instanceof ZoomError && error.code === 'reconnect') {
        recordings = 'reconnect'
        put('looking')
        continue
      }
      log.warn('zoom recordings not read', { code: error instanceof ZoomError ? error.code : 'zoom' })
      put('looking')
      continue
    }
    if (await scopeRefused(res)) {
      // Zoom no longer allows this connection to read recordings: the counselor reconnects. Nothing is marked; the meeting is looked at again then.
      recordings = 'reconnect'
      put('looking')
      continue
    }
    if (!res.ok) {
      if (res.status !== 404) log.warn('zoom recordings not read', { status: res.status })
      put('looking')
      continue
    }
    const found = pickZoomAudio(await res.json().catch(() => undefined))
    if (found.kind === 'none') {
      put('looking')
      continue
    }
    if (!allowed) {
      put(family?.optOut ? 'opt_out' : 'consent', own?.id ?? (await noteRow(d, who, meeting, 'consent')))
      continue
    }
    if (found.kind === 'too_large') {
      if (own) await cancelTranscript(d, who.firmId, own.id)
      put('too_large', await noteRow(d, who, meeting, 'too_large'))
      continue
    }
    if (downloads >= DOWNLOADS_PER_CALL || Date.now() - started > DOWNLOAD_START_MS) {
      put('looking')
      continue
    }
    downloads++
    // The earlier "not fetched: no consent" note gives way to the real transcript.
    if (own) await cancelTranscript(d, who.firmId, own.id)
    const id = await fetchAudio(d, who, meeting, found)
    if (id) {
      answer.fetched.push(id)
      put('fetched', id)
    } else put('looking')
  }
  answer.recordings = recordings
  return answer
}

/**
 * The dispatcher's run: every counselor of the firm who turned on "Fetch my
 * Zoom cloud recordings". A download only while the run is young. Never throws.
 */
export async function checkFirmRecordings(d: Db, firmId: string, started = Date.now()): Promise<number> {
  if (!recordingsOn() || !zoomAvailable()) return 0
  let fetched = 0
  try {
    const { data, error } = await d.from('zoom_connections').select('user_id, scopes').eq('firm_id', firmId)
    if (error) return 0
    for (const row of data) {
      if (!row.scopes.includes(ZOOM_RECORDING_SCOPE)) continue
      try {
        fetched += (await checkRecordings(d, { userId: row.user_id, firmId }, { started })).fetched.length
      } catch (error) {
        log.warn('zoom recordings not checked', { code: error instanceof ZoomError ? error.code : 'error' })
      }
    }
  } catch (error) {
    log.error('zoom recordings sweep', {}, error)
  }
  return fetched
}
