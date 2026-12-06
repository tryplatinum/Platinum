// What a counselor sees of a meeting's transcript, as pure decisions the
// screens and the checks share: which transcript a meeting shows, its state in
// words, who may retry or delete it, which ready ones wait in the Inbox, the
// compact form "Draft follow-ups" reads, times, and search inside it.
//
// Nothing here reads or writes anything. Activity, Inbox and Today lines made
// from these never hold transcript text: only a first name and a count.

import { MAX_TEXT_CHARS } from './constants.js'
import type { MeetingTranscript, TranscriptCapture, TranscriptSegment, TranscriptSource } from './transcripts.js'

/** What the meeting card says. `none`: nothing to show beyond "Add a recording or transcript". */
export type TranscriptState = 'none' | 'recording' | 'uploading' | 'transcribing' | 'ready' | 'failed'

/** The fields of a transcript these decisions read (the list leaves body and segments out). */
export type TranscriptSummary = Omit<MeetingTranscript, 'body' | 'segments'>

/** How long a failed transcript's audio is kept for a retry (server/transcribe/audio.ts). */
export const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000
/** A ready transcript waits in the Inbox this long at most. */
export const INBOX_DAYS = 14

/** Failures that are durable answers, not errors: Zoom's own row says them, and Retry cannot help. */
const ZOOM_SAYS = new Set(['consent', 'too_large'])
const LIVE = new Set(['recording', 'uploading', 'transcribing'])

/**
 * The one transcript a meeting shows, of all its rows: one under way first,
 * then the ready one, then the newest failure. Cancelled and replaced rows,
 * and a Zoom recording not fetched for a reason the Zoom row explains, are
 * never shown here.
 */
export function shownTranscript<T extends TranscriptSummary>(rows: readonly T[]): T | undefined {
  const newest = (xs: T[]) => xs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const live = newest(rows.filter((r) => LIVE.has(r.status)))
  if (live) return live
  const ready = newest(rows.filter((r) => r.status === 'ready'))
  if (ready) return ready
  return newest(rows.filter((r) => r.status === 'failed' && !(r.source === 'zoom_cloud' && r.errorCode && ZOOM_SAYS.has(r.errorCode))))
}

/** One shown transcript a meeting, keyed by meeting. */
export function byMeeting<T extends TranscriptSummary>(rows: readonly T[]): Record<string, T> {
  const groups = new Map<string, T[]>()
  for (const r of rows) groups.set(r.meetingId, [...(groups.get(r.meetingId) ?? []), r])
  const out: Record<string, T> = {}
  for (const [meetingId, list] of groups) {
    const shown = shownTranscript(list)
    if (shown) out[meetingId] = shown
  }
  return out
}

export function transcriptState(t: Pick<TranscriptSummary, 'status'> | undefined): TranscriptState {
  if (!t) return 'none'
  if (t.status === 'recording' || t.status === 'uploading' || t.status === 'transcribing' || t.status === 'ready' || t.status === 'failed') return t.status
  return 'none'
}

export const STATE_LABEL: Record<Exclude<TranscriptState, 'none'>, string> = {
  recording: 'Recording',
  uploading: 'Uploading',
  transcribing: 'Transcribing',
  ready: 'Ready',
  failed: 'Failed',
}

export const SOURCE_LABEL: Record<TranscriptSource, string> = {
  recorder: 'Recorded in Platinum',
  upload_audio: 'Uploaded recording',
  upload_text: 'Uploaded transcript',
  zoom_cloud: 'Zoom cloud recording',
  meet_drive: 'Google Meet recording',
  paste: 'Pasted notes',
}

export const CAPTURE_LABEL: Record<TranscriptCapture, string> = {
  mic: 'Counselor’s side only',
  mic_and_tab: 'Microphone and the call’s audio',
}

/** "Counselor's side only" on a transcript made from the microphone alone during an online meeting. */
export const sideOnly = (t: Pick<TranscriptSummary, 'capture' | 'source'>): boolean => t.source === 'recorder' && t.capture === 'mic'

const FAILED_LINE: Record<string, string> = {
  groq_failed: 'Transcription failed.',
  too_large: 'The recording was too large to transcribe.',
  no_audio: 'No speech was heard in the recording.',
  unreadable: 'The recording could not be read.',
  expired: 'The recording expired before it was transcribed.',
  consent: 'Not transcribed: this family’s recording consent is not on record.',
}

/** The line under "Failed". */
export const failedLine = (t: Pick<TranscriptSummary, 'errorCode'>): string => FAILED_LINE[t.errorCode ?? ''] ?? 'Transcription failed.'

/** The person asking, as the browser knows them. */
export interface Viewer {
  userId?: string
  role?: 'owner' | 'counselor'
}

/** The firm's owner or the counselor who made it: the only ones who may retry or delete it. */
export const ownerOrMaker = (t: Pick<TranscriptSummary, 'createdBy'>, who: Viewer): boolean => who.role === 'owner' || (Boolean(who.userId) && t.createdBy === who.userId)

/**
 * Retry on a failed transcript: only while its audio can still be there (24
 * hours), only for a failure a second try can fix, and only for the owner or
 * the maker (the server checks all of it again).
 */
export function canRetry(t: TranscriptSummary, who: Viewer, now = Date.now()): boolean {
  if (t.status !== 'failed' || !ownerOrMaker(t, who)) return false
  if (t.source === 'upload_text' || t.source === 'paste') return false
  if (t.errorCode === 'consent' || t.errorCode === 'too_large' || t.errorCode === 'no_audio' || t.errorCode === 'expired') return false
  const failed = Date.parse(t.failedAt ?? '')
  return Number.isFinite(failed) && now - failed < RETRY_WINDOW_MS
}

export const canDelete = (t: Pick<TranscriptSummary, 'createdBy'>, who: Viewer): boolean => ownerOrMaker(t, who)

/** What the Inbox needs to know about a meeting. */
export interface MeetingForInbox {
  id: string
  studentId: string
  /** Drafts exist already (or are being written): the transcript has been used. */
  drafted: boolean
}

/**
 * Ready transcripts that wait in the Inbox with "Draft follow-ups": not pasted
 * notes (their meeting was drafted from them already), ready in the last 14
 * days, of a meeting still here with no drafts, and not put aside on this
 * device. Newest first.
 */
export function transcriptsWaiting<T extends TranscriptSummary>(shown: Record<string, T>, meetings: readonly MeetingForInbox[], dismissed: ReadonlySet<string>, now = Date.now()): T[] {
  const byId = new Map(meetings.map((m) => [m.id, m]))
  return Object.values(shown)
    .filter((t) => {
      if (t.status !== 'ready' || t.source === 'paste' || dismissed.has(t.id)) return false
      const meeting = byId.get(t.meetingId)
      if (!meeting || meeting.drafted) return false
      const at = Date.parse(t.readyAt ?? t.createdAt)
      return Number.isFinite(at) && now - at < INBOX_DAYS * 86_400_000
    })
    .sort((a, b) => (b.readyAt ?? b.createdAt).localeCompare(a.readyAt ?? a.createdAt))
}

/** The Activity line and the notice: a first name, never a word of the transcript. */
export const readyLine = (firstName: string | undefined): string => (firstName ? `Transcript ready for ${firstName}’s meeting` : 'Transcript ready for a meeting')

/** Today's briefing line. */
export const readyCountLine = (n: number): string => `${n} ${n === 1 ? 'transcript' : 'transcripts'} ready for follow-ups`

// ── Times ───────────────────────────────────────────────────────────────────

/** "4:05", or "1:02:09" past an hour. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "42 min", "1 h 5 min", or "under a minute". */
export function lengthText(seconds: number | undefined): string | undefined {
  if (seconds === undefined || seconds <= 0) return undefined
  const min = Math.round(seconds / 60)
  if (min < 1) return 'under a minute'
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}

// ── Search inside a transcript ──────────────────────────────────────────────

const fold = (s: string) => s.normalize('NFKC').toLowerCase()

/** The segments that hold every word typed, in any order (case and width ignored). Empty words: every segment. */
export function searchSegments(segments: readonly TranscriptSegment[], query: string): number[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const out: number[] = []
  segments.forEach((s, i) => {
    const hay = fold(`${s.speaker ?? ''} ${s.text}`)
    if (words.every((w) => hay.includes(w))) out.push(i)
  })
  return out
}

/** The text cut at each place the query occurs, for marking it: [before, match, between, match, …, after]. Case and width ignored. */
export function markMatches(text: string, query: string): { text: string; match: boolean }[] {
  const q = fold(query.trim())
  // Folding can change lengths (rare characters): then nothing is marked rather than marking the wrong place.
  if (!q || fold(text).length !== text.length) return [{ text, match: false }]
  const hay = fold(text)
  const out: { text: string; match: boolean }[] = []
  let at = 0
  for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) {
    if (i > at) out.push({ text: text.slice(at, i), match: false })
    out.push({ text: text.slice(i, i + q.length), match: true })
    at = i + q.length
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false })
  return out.length ? out : [{ text, match: false }]
}

// ── The compact form "Draft follow-ups" reads ───────────────────────────────

export const SHORTENED_MARK = '\n\n[… the middle of the transcript is left out here …]\n\n'

/**
 * The transcript as the drafting call reads it: segments without times, a run
 * of one speaker joined into one paragraph ("Speaker: …"), else the body. Kept
 * under the notes limit (24,000 characters) by leaving out the middle, so the
 * start and the end, where plans are usually made, are kept.
 */
export function compactTranscript(t: { body?: string; segments: readonly TranscriptSegment[] }, limit = MAX_TEXT_CHARS): string {
  let text: string
  if (t.segments.length > 0) {
    const paras: { speaker: string | null; text: string }[] = []
    for (const s of t.segments) {
      const words = s.text.replace(/\s+/g, ' ').trim()
      if (!words) continue
      const last = paras[paras.length - 1]
      if (last && last.speaker === s.speaker) last.text += ` ${words}`
      else paras.push({ speaker: s.speaker, text: words })
    }
    text = paras.map((p) => (p.speaker ? `${p.speaker}: ${p.text}` : p.text)).join('\n')
  } else text = (t.body ?? '').trim()
  if (text.length <= limit) return text
  const keep = limit - SHORTENED_MARK.length
  const head = Math.ceil(keep / 2)
  return `${text.slice(0, head)}${SHORTENED_MARK}${text.slice(text.length - (keep - head))}`
}
