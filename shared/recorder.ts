// The meeting recorder's decisions, as pure functions: when it arms, the
// countdown, which tab may record, where each slice of audio goes, and when it
// stops by itself. The browser engine (src/services/recorder.ts) only asks
// these; nothing here touches a microphone, the network or the clock.
//
// Plan: docs/transcripts/PLAN.md section 5. Audio is cut into parts of at most
// 10 minutes (one MediaRecorder each, so each part is one valid file) and each
// part into slices of about 60 seconds, uploaded as they come, so a closed tab
// loses at most a minute. A slice's path is chunk-PPP-NNN (part, slice).

import { recordingAllowed, type RecordingConsent } from './transcripts.js'

export const COUNTDOWN_SECONDS = 5
/** A meeting arms from its start until this long after it. */
export const ARM_WINDOW_MS = 10 * 60_000
/** One slice of audio, uploaded on its own. */
export const SLICE_MS = 60_000
/** One part: one recorder, one file, one Groq request. */
export const PART_MS = 10 * 60_000
/** Slices one part may hold (the server refuses a higher number). */
export const SLICES_PER_PART_MAX = 30
/** Parts one recording may hold. */
export const PARTS_MAX = 100
/** The recording stops by itself this long after the meeting's end. */
export const STOP_AFTER_END_MS = 15 * 60_000
/** Silence this long stops the recording; a warning comes a minute before. */
export const SILENCE_STOP_MS = 10 * 60_000
export const SILENCE_WARN_MS = 9 * 60_000
/** Below this level (RMS of the samples, 0 to 1) the room counts as silent. */
export const SILENCE_LEVEL = 0.01
/** The tab lock: renewed this often by the tab that holds it, and free once it is this old. */
export const LOCK_RENEW_MS = 5_000
export const LOCK_TTL_MS = 15_000
/** How often a tab looks for a meeting to arm for. */
export const ARM_CHECK_MS = 15_000
/** Slices kept in memory while they cannot be sent; past this, the counselor is warned. */
export const QUEUE_WARN = 5
/** The server finishes a recording whose tab went quiet this long ago (closed tab). */
export const ABANDONED_MS = 15 * 60_000
/** Microphone audio, small enough that a 10-minute part is about 2.4 MB. */
export const AUDIO_BITS_PER_SECOND = 32_000

// ── When it arms ────────────────────────────────────────────────────────────

export interface ArmMeeting {
  id: string
  /** "2026-12-05" */
  date: string
  /** 24h local time, "16:00" */
  time: string
  durationMin: number
  status: 'scheduled' | 'completed'
  /** The member who scheduled it. A meeting with none never arms by itself. */
  counselorId?: string
}

/** A meeting's start and end, in the device's own time (the app reads meeting times as local). */
export function meetingWindow(m: Pick<ArmMeeting, 'date' | 'time' | 'durationMin'>): { start: number; end: number } | undefined {
  const start = new Date(`${m.date}T${(m.time || '00:00').slice(0, 5)}:00`).getTime()
  if (Number.isNaN(start)) return undefined
  return { start, end: start + Math.max(1, m.durationMin || 0) * 60_000 }
}

export type NoArm = 'off' | 'auto_off' | 'not_mine' | 'held' | 'not_now' | 'no_consent' | 'live' | 'declined' | 'busy' | 'other_tab'

export interface ArmInput {
  now: number
  /** RECORDING=on on the server. */
  serverOn: boolean
  /** The counselor's own "Start recording automatically". */
  autoRecord: boolean
  /** The signed-in member. Only the meeting's own counselor arms for it. */
  me: string
  meeting: ArmMeeting
  consent: RecordingConsent | undefined
  /** A transcript of this meeting is already recording or ready. */
  hasTranscript: boolean
  /** "Don't record this meeting", or Cancel during its countdown, on this device. */
  declined: boolean
  /** This tab is already counting down or recording. */
  busy: boolean
  /** The lock is held by another tab. */
  otherTab: boolean
}

/** Whether this tab should start the countdown for this meeting, and if not, why. */
export function shouldArm(input: ArmInput): { arm: true } | { arm: false; reason: NoArm } {
  if (!input.serverOn) return { arm: false, reason: 'off' }
  if (!input.autoRecord) return { arm: false, reason: 'auto_off' }
  if (!input.meeting.counselorId || input.meeting.counselorId !== input.me) return { arm: false, reason: 'not_mine' }
  if (input.meeting.status !== 'scheduled') return { arm: false, reason: 'held' }
  const span = meetingWindow(input.meeting)
  if (!span || input.now < span.start || input.now > span.start + ARM_WINDOW_MS || input.now > span.end) return { arm: false, reason: 'not_now' }
  if (!recordingAllowed(input.consent)) return { arm: false, reason: 'no_consent' }
  if (input.hasTranscript) return { arm: false, reason: 'live' }
  if (input.declined) return { arm: false, reason: 'declined' }
  if (input.busy) return { arm: false, reason: 'busy' }
  if (input.otherTab) return { arm: false, reason: 'other_tab' }
  return { arm: true }
}

/** The first meeting this tab should arm for, if any. */
export function meetingToArm(meetings: readonly ArmMeeting[], check: (m: ArmMeeting) => ArmInput): ArmMeeting | undefined {
  return meetings.find((m) => shouldArm(check(m)).arm)
}

/** Why a meeting cannot be recorded at all, for the meeting card. Undefined when it can. */
export function whyNoRecording(serverOn: boolean, consent: RecordingConsent | undefined): 'off' | 'opt_out' | 'no_consent' | undefined {
  if (!serverOn) return 'off'
  if (consent?.optOut) return 'opt_out'
  if (!recordingAllowed(consent)) return 'no_consent'
  return undefined
}

// ── The countdown ───────────────────────────────────────────────────────────

/** Whole seconds left in a countdown that began at `startedAt`; 0 means start now. */
export function countdownLeft(startedAt: number, now: number, seconds = COUNTDOWN_SECONDS): number {
  return Math.max(0, Math.ceil((startedAt + seconds * 1000 - now) / 1000))
}

// ── The tab lock ────────────────────────────────────────────────────────────

export interface Lease {
  tab: string
  until: number
}

/** Reads a stored lease; anything malformed is no lease. */
export function readLease(raw: string | null): Lease | undefined {
  if (!raw) return undefined
  try {
    const v = JSON.parse(raw) as Partial<Lease>
    return typeof v.tab === 'string' && typeof v.until === 'number' ? { tab: v.tab, until: v.until } : undefined
  } catch {
    return undefined
  }
}

/** Who has the recorder: this tab, another live tab, or nobody. */
export function lockState(lease: Lease | undefined, me: string, now: number): 'mine' | 'taken' | 'free' {
  if (!lease || lease.until <= now) return 'free'
  return lease.tab === me ? 'mine' : 'taken'
}

/** The lease this tab writes when it takes or renews the lock. */
export const leaseFor = (me: string, now: number): Lease => ({ tab: me, until: now + LOCK_TTL_MS })

// ── Parts and slices ────────────────────────────────────────────────────────

export interface SliceAt {
  part: number
  slice: number
}

/** The address of the slice after this one: the next slice, or slice 0 of a new part. Undefined past the limits. */
export function nextSlice(at: SliceAt, newPart: boolean): SliceAt | undefined {
  const next = newPart ? { part: at.part + 1, slice: 0 } : { part: at.part, slice: at.slice + 1 }
  if (next.part >= PARTS_MAX || next.slice >= SLICES_PER_PART_MAX) return undefined
  return next
}

/** Whether the part that has recorded `partMs` (not counting pauses) should end now and a new one begin. */
export const partFull = (partMs: number): boolean => partMs >= PART_MS

/** A slice's file name in the bucket. */
export const sliceName = (at: SliceAt): string => `chunk-${String(at.part).padStart(3, '0')}-${String(at.slice).padStart(3, '0')}`

/** Reads chunk-PPP-NNN back; undefined for any other name. */
export function parseSliceName(name: string): SliceAt | undefined {
  const m = /^chunk-(\d{3})-(\d{3})$/.exec(name)
  return m ? { part: Number(m[1]), slice: Number(m[2]) } : undefined
}

/** What the server is told on Stop: each part's measured seconds and how many slices it has. */
export function partsSummary(parts: readonly { ms: number; slices: number }[]): { seconds: number; chunks: number }[] {
  return parts.filter((p) => p.slices > 0).map((p) => ({ seconds: Math.min(900, Math.round(p.ms / 1000)), chunks: Math.min(SLICES_PER_PART_MAX, p.slices) }))
}

/**
 * The parts of a recording whose tab closed, read from the slices that reached
 * the bucket: each part's slice count (to the first gap) and no measured seconds
 * (the server then uses Groq's own duration).
 */
export function partsFromNames(names: readonly string[]): { seconds: number; chunks: number; done: boolean }[] {
  const byPart = new Map<number, Set<number>>()
  for (const name of names) {
    const at = parseSliceName(name.split('/').pop() ?? '')
    if (!at || at.part >= PARTS_MAX || at.slice >= SLICES_PER_PART_MAX) continue
    if (!byPart.has(at.part)) byPart.set(at.part, new Set())
    byPart.get(at.part)!.add(at.slice)
  }
  const out: { seconds: number; chunks: number; done: boolean }[] = []
  for (let part = 0; byPart.has(part); part++) {
    const slices = byPart.get(part)!
    let chunks = 0
    while (slices.has(chunks)) chunks++
    if (chunks === 0) break
    out.push({ seconds: 0, chunks, done: false })
  }
  return out
}

// ── Stopping by itself ──────────────────────────────────────────────────────

export type AutoStop = { stop: 'end' | 'silence' } | { warn: 'silence' } | undefined

/**
 * Whether the recording should stop now: 15 minutes past the meeting's end, or
 * 10 minutes of silence (a warning at 9). `silentMs` is how long the room has
 * been below the silence level while recording (pauses do not count); undefined
 * when the level cannot be read, which never stops anything.
 */
export function autoStop(input: { now: number; meetingEnd: number | undefined; silentMs: number | undefined }): AutoStop {
  if (input.meetingEnd !== undefined && input.now >= input.meetingEnd + STOP_AFTER_END_MS) return { stop: 'end' }
  if (input.silentMs !== undefined && input.silentMs >= SILENCE_STOP_MS) return { stop: 'silence' }
  if (input.silentMs !== undefined && input.silentMs >= SILENCE_WARN_MS) return { warn: 'silence' }
  return undefined
}

/** The root mean square of a block of samples (-1 to 1). */
export function rms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

/** The container type a recorder wrote, as storage and the server know it (no codecs). */
export function storedAudioType(mime: string): 'audio/webm' | 'audio/mp4' | 'audio/ogg' {
  const base = mime.split(';')[0].trim().toLowerCase()
  if (base.endsWith('/mp4') || base.endsWith('/m4a') || base.endsWith('/x-m4a') || base.endsWith('/aac')) return 'audio/mp4'
  if (base.endsWith('/ogg')) return 'audio/ogg'
  return 'audio/webm'
}

/** "12:05", or "1:02:05" past an hour. */
export function elapsedText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

// ── The call's audio ────────────────────────────────────────────────────────
// "Add the call's audio" asks the browser's share picker for a tab (its audio),
// or a window or the entire screen with system audio (the Zoom desktop app plays
// through the computer, not a tab). Only the audio is kept: the video track is
// read for what was shared, then stopped. Tab and system both store
// capture 'mic_and_tab'; nothing shared with sound keeps 'mic'.

/** What the share gave back: no audio, a tab's audio, or the computer's (system) audio. */
export type CallAudioShared = 'none' | 'tab' | 'system'

/** The banner and help line. */
export const CALL_AUDIO_HELP = 'Share the call’s tab, or your entire screen with system audio (needed for the Zoom app)'
/** Where the share picker cannot give audio (Safari, Firefox). */
export const CALL_AUDIO_UNSUPPORTED = 'Use Chrome or Edge to record the call’s audio'
/** Under the indicator when the share came back without sound. */
export const CALL_AUDIO_NOT_SHARED = 'The call’s audio wasn’t shared: the transcript will have your side only.'

/** The live indicator's words for each outcome. */
export const CALL_AUDIO_INDICATOR: Record<CallAudioShared, string> = {
  none: 'Mic',
  tab: 'Mic + tab audio',
  system: 'Mic + computer audio',
}

/** The stored capture for each outcome: the existing two values, no new one. */
export const captureForCallAudio = (shared: CallAudioShared): 'mic' | 'mic_and_tab' => (shared === 'none' ? 'mic' : 'mic_and_tab')

/**
 * The options for getDisplayMedia, typed here because the DOM types may lack
 * some keys (windowAudio). `windowAudio` only where the browser says it knows it.
 */
export interface CallAudioOptions {
  video: true
  audio: true
  systemAudio: 'include'
  windowAudio?: 'system'
  selfBrowserSurface: 'exclude'
}

/** The parts of navigator.mediaDevices the gate and the options read. */
export interface DisplayMediaLike {
  getDisplayMedia?: unknown
  getSupportedConstraints?: () => object
}

function supportedOf(media: DisplayMediaLike | undefined): Record<string, unknown> {
  if (!media || typeof media.getSupportedConstraints !== 'function') return {}
  try {
    return { ...media.getSupportedConstraints() } as Record<string, unknown>
  } catch {
    return {}
  }
}

export function callAudioOptions(media: DisplayMediaLike | undefined): CallAudioOptions {
  const options: CallAudioOptions = { video: true, audio: true, systemAudio: 'include', selfBrowserSurface: 'exclude' }
  if (supportedOf(media).windowAudio === true) options.windowAudio = 'system'
  return options
}

/**
 * Whether to offer "Add the call's audio": getDisplayMedia exists and the
 * browser reports systemAudio or suppressLocalAudioPlayback (Chrome, Edge,
 * Brave and other Chromium). No browser-name sniffing.
 */
export function callAudioPossible(media: DisplayMediaLike | undefined): boolean {
  if (!media || typeof media.getDisplayMedia !== 'function') return false
  const s = supportedOf(media)
  return s.systemAudio === true || s.suppressLocalAudioPlayback === true
}

/**
 * What was captured: none without an audio track; else the video track's
 * displaySurface (read before it is stopped) decides, browser = tab, monitor or
 * window = system; without it, an audio label naming "system" is system, else tab.
 */
export function callAudioShared(input: { audioTracks: number; displaySurface?: string; audioLabel?: string }): CallAudioShared {
  if (input.audioTracks < 1) return 'none'
  if (input.displaySurface === 'browser') return 'tab'
  if (input.displaySurface === 'monitor' || input.displaySurface === 'window') return 'system'
  return /system/i.test(input.audioLabel ?? '') ? 'system' : 'tab'
}
