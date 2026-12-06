// The Zoom connection, as the browser and the server both speak of it.
// No token is in here. Meeting creation is a later branch.

import { z } from 'zod'

/** User-level granular scopes for the counselor's own meetings. Never the :admin forms. */
export const ZOOM_SCOPES = ['meeting:write:meeting', 'meeting:update:meeting', 'meeting:delete:meeting'] as const

export type ZoomScope = (typeof ZOOM_SCOPES)[number]

/**
 * The one extra scope for "Fetch my Zoom cloud recordings": read the recording
 * files of the counselor's own meetings (user level; never :admin). Asked for
 * only when the counselor turns that on. docs/transcripts/PLAN.md 1.3.
 */
export const ZOOM_RECORDING_SCOPE = 'cloud_recording:read:list_recording_files'

/** Whether Platinum fetches this counselor's cloud recordings: off, on, or on but Zoom no longer allows it. */
export type ZoomRecordings = 'off' | 'on' | 'reconnect'

/** What Settings → You is told. `zoomLinks` is false unless the server has turned the feature on and can run it. */
export interface ZoomStatus {
  zoomLinks: boolean
  connected: boolean
  reconnect: boolean
  /** When this connection was made. Present only while a row exists. */
  connectedAt?: string
  /** The server fetches cloud recordings at all (ZOOM_RECORDINGS and RECORDING on). */
  recordingsAvailable?: boolean
  /** This counselor's "Fetch my Zoom cloud recordings". */
  recordings?: ZoomRecordings
}

export const ZOOM_ENDPOINT = '/api/zoom'

/** What a meeting call answers. `link` is a participant join URL. The host's start URL is never included. */
export interface ZoomMeetingAnswer {
  status: 'made' | 'failed'
  link?: string
  meetingId?: string
  reason?: 'reconnect' | 'gone' | 'limited' | 'zoom' | 'refused'
}

/** A participant join link: https, and a zoom.us host (including a cluster such as us02web.zoom.us). */
export function isZoomJoinUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()
    return url.protocol === 'https:' && (host === 'zoom.us' || host.endsWith('.zoom.us'))
  } catch {
    return false
  }
}

/** Zoom's token answer. Unknown fields (including api_url) are dropped. */
export const zoomTokenReply = z.object({
  access_token: z.string().min(1).max(8192),
  refresh_token: z.string().min(1).max(8192).optional(),
  expires_in: z.number().int().positive().max(86_400),
  scope: z.string().max(2000).optional(),
  token_type: z.string().max(40).optional(),
})

/** Zoom's refusal. The reason is never shown or logged; only `error` is read. */
export const zoomTokenFailure = z.object({
  error: z.string().max(80).optional(),
})

// ── Cloud recordings (ZOOM_RECORDINGS) ──────────────────────────────────────

/** How long after a meeting's scheduled end Platinum looks for its recording. Zoom says most arrive within about twice the meeting's length, some take a day or more. */
export const ZOOM_RECORDING_LOOK_HOURS = 48
/** A meeting is asked about at most this often, per counselor. */
export const ZOOM_RECORDING_EVERY_MINUTES = 10
/** The largest audio-only file fetched: what one Groq request takes. Larger ones are "too large", with steps to add it by hand. */
export const ZOOM_AUDIO_BYTES_MAX = 24 * 1024 * 1024
/** How long after the look ends a meeting still shows "no recording arrived", so the counselor knows Platinum stopped. */
export const ZOOM_RECORDING_SHOW_GAVE_UP_HOURS = 72

/**
 * Where one meeting's Zoom recording stands, as the card shows it:
 *   looking     ended, no recording yet (Platinum looks again within 10 minutes)
 *   fetched     downloaded; the transcript's own status says the rest
 *   too_large   the audio is over 24 MB: download it from Zoom and add it by hand
 *   consent     a recording is there but this family's recording consent is not on record
 *   opt_out     a recording is there but this family asked not to be recorded
 *   gave_up     nothing arrived within 48 hours
 */
export type ZoomRecordingState = 'looking' | 'fetched' | 'too_large' | 'consent' | 'opt_out' | 'gave_up'

export interface ZoomRecordingMeeting {
  meetingId: string
  state: ZoomRecordingState
  /** The zoom_cloud transcript, once fetched. */
  transcriptId?: string
}

/** What recordings_check answers. Never a URL, a token, a file name or a Zoom id. */
export interface ZoomRecordingsAnswer {
  recordings: ZoomRecordings
  meetings: ZoomRecordingMeeting[]
  /** Transcripts fetched by this call, for the browser to carry on transcribing. */
  fetched: string[]
}

/** The UTC instant of a wall-clock date and time in a time zone ("2026-12-04", "16:00", "America/Los_Angeles"). */
export function zonedInstant(date: string, time: string, zone: string): number {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = (time || '00:00').slice(0, 5).split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, d, h || 0, mi || 0)
  const offsetAt = (at: number) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at))
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
    return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - at
  }
  let at = wall - offsetAt(wall)
  at = wall - offsetAt(at)
  return at
}

/** A meeting's scheduled end, as an instant. */
export const meetingEnd = (m: { date: string; time: string; durationMin: number }, zone: string): number => zonedInstant(m.date, m.time, zone) + Math.max(0, m.durationMin) * 60_000

/** Whether to look for a meeting's recording now: not before its scheduled end, and for 48 hours after. */
export function zoomRecordingWindow(end: number, now: number): 'not_ended' | 'looking' | 'gave_up' | 'past' {
  if (now < end) return 'not_ended'
  const hours = (now - end) / 3_600_000
  if (hours <= ZOOM_RECORDING_LOOK_HOURS) return 'looking'
  return hours <= ZOOM_RECORDING_SHOW_GAVE_UP_HOURS ? 'gave_up' : 'past'
}

/** One file of Zoom's "Get meeting recordings" answer. Unknown fields are dropped. */
const recordingFile = z.looseObject({
  recording_type: z.string().max(80).optional(),
  file_type: z.string().max(20).optional(),
  file_extension: z.string().max(20).optional(),
  file_size: z.number().nonnegative().optional(),
  download_url: z.string().max(4096).optional(),
  status: z.string().max(40).optional(),
  recording_start: z.string().max(40).optional(),
  recording_end: z.string().max(40).optional(),
})
export const zoomRecordingsReply = z.looseObject({ recording_files: z.array(recordingFile).max(100).optional() })

/** A download address Platinum will send the counselor's token to: https on zoom.us only. */
export const isZoomDownloadUrl = isZoomJoinUrl

/**
 * The audio-only M4A in Zoom's answer, if there is one, and whether it fits.
 * A file still processing, or a download address not on zoom.us, counts as none.
 */
export function pickZoomAudio(body: unknown): { kind: 'none' } | { kind: 'too_large'; bytes: number } | { kind: 'audio'; url: string; bytes: number; seconds?: number } {
  const parsed = zoomRecordingsReply.safeParse(body)
  if (!parsed.success) return { kind: 'none' }
  const file = (parsed.data.recording_files ?? []).find(
    (f) => f.recording_type === 'audio_only' && (f.file_type ?? f.file_extension ?? '').toUpperCase() === 'M4A' && (f.status === undefined || f.status === 'completed') && typeof f.download_url === 'string' && isZoomDownloadUrl(f.download_url),
  )
  if (!file?.download_url) return { kind: 'none' }
  const bytes = file.file_size ?? 0
  if (bytes > ZOOM_AUDIO_BYTES_MAX) return { kind: 'too_large', bytes }
  const start = Date.parse(file.recording_start ?? '')
  const end = Date.parse(file.recording_end ?? '')
  const seconds = Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 1000) : undefined
  return { kind: 'audio', url: file.download_url, bytes, ...(seconds ? { seconds } : {}) }
}
