// The meeting recorder in the browser: the microphone (and, for an online
// meeting, the call's audio from a tab or the computer mixed in), cut into
// slices that go straight to the private `recordings` bucket through one-time
// signed URLs, then "Stop" hands the recording to the server to transcribe.
//
// Every decision (when to arm, the countdown, the tab lock, slice addresses,
// when to stop by itself) is a pure function in shared/recorder.ts; this file
// only wires them to the microphone, the timers and /api/documents. The
// screens read `useRecorder` and call the exported actions.
//
// What is kept: nothing on the device but the list of meetings the counselor
// chose not to record and the tab lock. Audio lives in memory only until its
// slice is uploaded. Nothing here logs.

import { create } from 'zustand'
import {
  ARM_CHECK_MS,
  AUDIO_BITS_PER_SECOND,
  COUNTDOWN_SECONDS,
  LOCK_RENEW_MS,
  PARTS_MAX,
  QUEUE_WARN,
  SILENCE_LEVEL,
  SLICE_MS,
  CALL_AUDIO_HELP,
  autoStop,
  callAudioOptions,
  callAudioPossible,
  callAudioShared,
  captureForCallAudio,
  countdownLeft,
  leaseFor,
  lockState,
  meetingWindow,
  partFull,
  partsSummary,
  readLease,
  rms,
  shouldArm,
  storedAudioType,
  type CallAudioShared,
} from '../../shared/recorder'
import { RECORDINGS_BUCKET, type TranscriptCapture } from '../../shared/transcripts'
import { supabase } from '../lib/supabase'
import { notify } from '../lib/notify'
import { scopedKey } from '../lib/deviceData'
import { useStore } from '../store/store'
import type { Meeting, Student } from '../types'
import { callDocuments, FileFailure } from './files'
import { meetingsWithTranscript, refreshTranscripts } from './transcripts'
import { runDrafting } from './transcriptDrafts'

// ── The server's switch and the counselor's own ─────────────────────────────

export interface RecordingStatus {
  on: boolean
  autoRecord: boolean
  /** MEET_RECORDINGS: show the "Meet recording" guidance on meetings with a Meet link. */
  meet?: boolean
}

export type RecPhase = 'idle' | 'countdown' | 'starting' | 'recording' | 'paused' | 'stopping' | 'lost' | 'blocked'

export interface RecorderState {
  /** Undefined until the server has answered. */
  status?: RecordingStatus
  phase: RecPhase
  meetingId?: string
  studentName?: string
  /** When the countdown began (ms). */
  countdownFrom?: number
  /** Recorded time, pauses left out. */
  elapsedMs: number
  capture: TranscriptCapture
  /** The meeting has a video link and this browser can share a tab's or the computer's audio. */
  tabAudioOffered: boolean
  /** The meeting has a video link but this browser's share picker gives no audio (Safari, Firefox). */
  callAudioUnsupported: boolean
  /** What the last share gave back (undefined until "Add the call's audio" was answered with a share). */
  callAudio?: CallAudioShared
  /** The banner was answered (shared, skipped, or nothing was shared). */
  tabAudioAnswered: boolean
  silenceWarning: boolean
  /** Slices are waiting to be sent, more than a few: the counselor is told. */
  notSaving: boolean
  /** A sentence about the last thing that went wrong. */
  message?: string
  /** Meetings not recorded on this device: 'cancel' (Cancel in its countdown) or 'never' ("Don't record this meeting"). */
  declined: Record<string, 'cancel' | 'never'>
}

/** The meetings this person chose not to record here, under their firm and person (lib/deviceData.ts). */
const declinedKey = () => scopedKey('platinum.recorder.declined.')
const LOCK_KEY = 'platinum.recorder.lock'

function readDeclined(): Record<string, 'cancel' | 'never'> {
  const key = declinedKey()
  if (!key) return {}
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(v).filter(([, k]) => k === 'cancel' || k === 'never')) as Record<string, 'cancel' | 'never'>
  } catch {
    return {}
  }
}

export const useRecorder = create<RecorderState>(() => ({
  phase: 'idle',
  elapsedMs: 0,
  capture: 'mic',
  tabAudioOffered: false,
  callAudioUnsupported: false,
  tabAudioAnswered: false,
  silenceWarning: false,
  notSaving: false,
  declined: {},
}))

const set = (patch: Partial<RecorderState>) => useRecorder.setState(patch)
const get = () => useRecorder.getState()

let statusAsked: Promise<RecordingStatus> | undefined

/** Asks the server once per load whether recording is on, and the counselor's own switch. */
export function loadRecordingStatus(force = false): Promise<RecordingStatus> {
  if (!statusAsked || force) {
    statusAsked = callDocuments<RecordingStatus>('rec_status').then(
      (s) => ({ on: s.on === true, autoRecord: s.autoRecord === true, meet: s.on === true && s.meet === true }),
      () => ({ on: false, autoRecord: false }),
    )
    void statusAsked.then((status) => set({ status }))
  }
  return statusAsked
}

/** The counselor's "Start recording automatically when a meeting starts". */
export async function setAutoRecord(on: boolean): Promise<void> {
  await callDocuments('rec_auto', { on })
  set({ status: { on: true, autoRecord: on, meet: get().status?.meet === true } })
}

function decline(meetingId: string, kind: 'cancel' | 'never' | undefined): void {
  const next = { ...get().declined }
  if (kind) next[meetingId] = kind
  else delete next[meetingId]
  // Only the latest few are worth keeping.
  const kept = Object.fromEntries(Object.entries(next).slice(-50))
  try {
    const key = declinedKey()
    if (key) localStorage.setItem(key, JSON.stringify(kept))
  } catch {
    // Storage is full or off: this tab still remembers.
  }
  set({ declined: kept })
}

// ── The tab lock ────────────────────────────────────────────────────────────

const TAB = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random())
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('platinum-recorder')
let leaseTimer: ReturnType<typeof setInterval> | undefined

const lockNow = () => lockState(readLease(localStorage.getItem(LOCK_KEY)), TAB, Date.now())

/** Takes the lock for this tab, or false when another live tab holds it. Two tabs at once: the last writer wins, and the other sees it. */
async function takeLock(): Promise<boolean> {
  try {
    if (lockNow() === 'taken') return false
    localStorage.setItem(LOCK_KEY, JSON.stringify(leaseFor(TAB, Date.now())))
    await new Promise((done) => setTimeout(done, 120))
    if (lockNow() !== 'mine') return false
  } catch {
    // No storage: this tab records on its own.
  }
  channel?.postMessage({ type: 'taken', tab: TAB })
  clearInterval(leaseTimer)
  leaseTimer = setInterval(() => {
    try {
      if (lockNow() !== 'taken') localStorage.setItem(LOCK_KEY, JSON.stringify(leaseFor(TAB, Date.now())))
    } catch {
      // As above.
    }
  }, LOCK_RENEW_MS)
  return true
}

function releaseLock(): void {
  clearInterval(leaseTimer)
  leaseTimer = undefined
  try {
    if (lockNow() === 'mine') localStorage.removeItem(LOCK_KEY)
  } catch {
    // As above.
  }
}

// Another tab took the lock: a countdown here stops (it would record the same meeting twice).
channel?.addEventListener('message', (e: MessageEvent<{ type?: string; tab?: string }>) => {
  if (e.data?.type === 'taken' && e.data.tab !== TAB && get().phase === 'countdown') resetToIdle()
})

// ── The audio ───────────────────────────────────────────────────────────────

interface Slice {
  part: number
  slice: number
  blob: Blob
  tries: number
}

let mic: MediaStream | undefined
let tab: MediaStream | undefined
let ctx: AudioContext | undefined
let analyser: AnalyserNode | undefined
let micSource: MediaStreamAudioSourceNode | undefined
let mixed: MediaStreamAudioDestinationNode | undefined
let recorder: MediaRecorder | undefined
let mime = ''
let transcriptId: string | undefined
let meetingEnd: number | undefined
/** Each part's recorded ms (pauses left out) and slices made. */
let parts: { ms: number; slices: number }[] = []
let lastTick = 0
let silentMs = 0
let ticker: ReturnType<typeof setInterval> | undefined
let countdownTimer: ReturnType<typeof setInterval> | undefined
const queue: Slice[] = []
let sending = false
/** Resolved when the current recorder has written its last slice. */
let recorderDone: Promise<void> = Promise.resolve()

/** The first container this browser can record: WebM/Opus (Chrome, Edge, Firefox), else MP4/AAC (Safari). */
function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) if (MediaRecorder.isTypeSupported(type)) return type
  return ''
}

/** Whether this browser's share picker can give the call's audio (shared/recorder.ts callAudioPossible). */
export const tabAudioPossible = (): boolean => typeof navigator !== 'undefined' && callAudioPossible(navigator.mediaDevices)

/** A phone or tablet: locking the screen or leaving the page stops the recording. */
export const onPhone = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Starts one part: one recorder over `stream`, cutting a slice every 60 seconds. */
function startPart(stream: MediaStream): void {
  const part = parts.length
  if (part >= PARTS_MAX) {
    void stopRecording()
    return
  }
  parts.push({ ms: 0, slices: 0 })
  const r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
  mime ||= r.mimeType
  let slice = 0
  recorderDone = new Promise((done) => {
    r.addEventListener('stop', () => done(), { once: true })
  })
  r.addEventListener('dataavailable', (e: BlobEvent) => {
    if (!e.data || e.data.size === 0) return
    queue.push({ part, slice, blob: e.data, tries: 0 })
    slice++
    parts[part].slices = slice
    void sendQueue()
  })
  r.start(SLICE_MS)
  recorder = r
}

/** Ends the current part and starts the next over `stream` (a full part, or the call's audio added). */
function nextPart(stream: MediaStream): void {
  const old = recorder
  if (old && old.state !== 'inactive') old.stop()
  startPart(stream)
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Sends waiting slices one by one, retrying with a growing pause. */
async function sendQueue(): Promise<void> {
  if (sending) return
  sending = true
  try {
    while (queue.length && transcriptId) {
      const item = queue[0]
      try {
        const ticket = await callDocuments<{ path: string; token: string }>('rec_chunk', { transcriptId, part: item.part, slice: item.slice, size: item.blob.size })
        const { error } = await supabase.storage.from(RECORDINGS_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, item.blob, { contentType: storedAudioType(mime), upsert: true })
        if (error) throw new FileFailure('The upload failed.')
        queue.shift()
        set({ notSaving: false })
      } catch (error) {
        // The server ended this recording (it stopped hearing from this tab): nothing more can be added.
        if (error instanceof FileFailure && error.status === 409) {
          queue.length = 0
          set({ message: error.message })
          if (get().phase === 'recording' || get().phase === 'paused') void stopRecording(true)
          break
        }
        item.tries++
        set({ notSaving: queue.length > QUEUE_WARN || item.tries >= 3 })
        await wait(Math.min(30_000, 2_000 * item.tries))
      }
    }
  } finally {
    sending = false
  }
}

/** Waits for every slice to be sent, at most `ms`. True when none is left. */
async function drain(ms: number): Promise<boolean> {
  const until = Date.now() + ms
  void sendQueue()
  while (queue.length && Date.now() < until) await wait(250)
  return queue.length === 0
}

function stopTracks(): void {
  for (const stream of [mic, tab]) stream?.getTracks().forEach((t) => t.stop())
  mic = undefined
  tab = undefined
  void ctx?.close().catch(() => undefined)
  ctx = analyser = micSource = mixed = undefined
}

function resetToIdle(patch: Partial<RecorderState> = {}): void {
  clearInterval(ticker)
  clearInterval(countdownTimer)
  ticker = countdownTimer = undefined
  releaseLock()
  set({ phase: 'idle', meetingId: undefined, studentName: undefined, countdownFrom: undefined, elapsedMs: 0, capture: 'mic', tabAudioOffered: false, callAudioUnsupported: false, callAudio: undefined, tabAudioAnswered: false, silenceWarning: false, notSaving: false, ...patch })
}

// ── Each second while recording ─────────────────────────────────────────────

const samples = new Float32Array(2048)

function tick(): void {
  const now = Date.now()
  const delta = Math.min(5_000, Math.max(0, now - lastTick))
  lastTick = now
  const phase = get().phase
  if (phase !== 'recording') return
  const current = parts[parts.length - 1]
  if (current) current.ms += delta
  // The level, only while the audio graph runs (it may wait for a first click when recording began by itself).
  let silence: number | undefined
  if (analyser && ctx?.state === 'running') {
    analyser.getFloatTimeDomainData(samples)
    silentMs = rms(samples) < SILENCE_LEVEL ? silentMs + delta : 0
    silence = silentMs
  }
  const decision = autoStop({ now, meetingEnd, silentMs: silence })
  if (decision && 'stop' in decision) {
    notify(decision.stop === 'end' ? 'Recording stopped: the meeting ended 15 minutes ago.' : 'Recording stopped after 10 minutes of silence.')
    void stopRecording()
    return
  }
  set({ elapsedMs: parts.reduce((sum, p) => sum + p.ms, 0), silenceWarning: Boolean(decision && 'warn' in decision) })
  if (current && partFull(current.ms) && recorder) nextPart(recorder.stream)
}

/** A click anywhere lets a suspended audio graph run (browsers start it only after one). */
function resumeOnClick(): void {
  const wake = () => void ctx?.resume().catch(() => undefined)
  addEventListener('pointerdown', wake, { once: true, capture: true })
  addEventListener('keydown', wake, { once: true, capture: true })
}

// ── The actions the screens call ────────────────────────────────────────────

interface Target {
  meeting: Pick<Meeting, 'id' | 'date' | 'time' | 'durationMin' | 'videoLink'>
  studentName: string
}

/** Starts the 5-second countdown for a meeting. The caller has checked shouldArm and holds the lock. */
function startCountdown(target: Target): void {
  set({ phase: 'countdown', meetingId: target.meeting.id, studentName: target.studentName, countdownFrom: Date.now(), message: undefined })
  clearInterval(countdownTimer)
  countdownTimer = setInterval(() => {
    const s = get()
    if (s.phase !== 'countdown' || s.countdownFrom === undefined) return clearInterval(countdownTimer)
    if (countdownLeft(s.countdownFrom, Date.now()) === 0) {
      clearInterval(countdownTimer)
      void startRecording(target, true)
    }
  }, 250)
}

/** Cancel in the countdown: not this time ("Record" stays on the meeting). `never`: "Don't record this meeting". */
export function cancelCountdown(never = false): void {
  const id = get().meetingId
  if (id) decline(id, never ? 'never' : 'cancel')
  resetToIdle()
  notify(never ? 'This meeting won’t be recorded on this device.' : 'Not recording. Record is on the meeting if you change your mind.')
}

/** "Record anyway" after "Don't record this meeting". */
export const forgetDeclined = (meetingId: string) => decline(meetingId, undefined)

/**
 * Starts recording a meeting: the lock, the microphone, the server's row, then
 * the first part. From the countdown (`auto`) or the Record button (a click, so
 * the browser may ask for the microphone and the audio graph can run).
 */
export async function startRecording(target: Target, auto = false): Promise<void> {
  const phase = get().phase
  if (phase !== 'idle' && phase !== 'countdown' && phase !== 'blocked') return
  set({ phase: 'starting', meetingId: target.meeting.id, studentName: target.studentName, message: undefined })
  if (!auto && !(await takeLock())) return resetToIdle({ phase: 'blocked', meetingId: target.meeting.id, message: 'Platinum is recording in another tab. Stop it there first.' })
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    return resetToIdle({ phase: 'blocked', meetingId: target.meeting.id, message: 'This browser cannot record audio. Use Chrome, Edge or Safari.' })
  }
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch {
    return resetToIdle({ phase: 'blocked', meetingId: target.meeting.id, message: 'Platinum could not use the microphone. Allow it for this site in the browser, then press Record.' })
  }
  try {
    const made = await callDocuments<{ transcriptId: string }>('rec_start', { meetingId: target.meeting.id, capture: 'mic' })
    transcriptId = made.transcriptId
    void refreshTranscripts()
  } catch (error) {
    stopTracks()
    return resetToIdle({ phase: 'blocked', meetingId: target.meeting.id, message: error instanceof Error ? error.message : 'The recording could not start.' })
  }
  mime = pickMime()
  parts = []
  queue.length = 0
  silentMs = 0
  meetingEnd = meetingWindow(target.meeting)?.end
  try {
    ctx = new AudioContext()
    analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    micSource = ctx.createMediaStreamSource(mic)
    micSource.connect(analyser)
    if (ctx.state !== 'running') resumeOnClick()
  } catch {
    // No level meter: silence never stops the recording.
    ctx = analyser = undefined
  }
  for (const track of mic.getAudioTracks()) track.addEventListener('ended', () => (get().phase === 'recording' || get().phase === 'paused') && lost())
  startPart(mic)
  lastTick = Date.now()
  clearInterval(ticker)
  ticker = setInterval(tick, 1_000)
  const online = Boolean(target.meeting.videoLink)
  const possible = tabAudioPossible()
  set({ phase: 'recording', elapsedMs: 0, capture: 'mic', tabAudioOffered: online && possible, callAudioUnsupported: online && !possible, callAudio: undefined, tabAudioAnswered: false, silenceWarning: false, notSaving: false })
}

/** The microphone stopped by itself (a phone locked, the device unplugged). The slices so far are kept. */
function lost(): void {
  if (recorder && recorder.state !== 'inactive') recorder.stop()
  set({ phase: 'lost', message: 'The microphone stopped. Resume to go on recording, or Stop to finish.' })
}

/** Resume after the microphone was lost: a new part on a fresh microphone stream. */
export async function resumeLost(): Promise<void> {
  if (get().phase !== 'lost') return
  try {
    mic?.getTracks().forEach((t) => t.stop())
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch {
    set({ message: 'Platinum could not use the microphone. Allow it, then press Resume.' })
    return
  }
  for (const track of mic.getAudioTracks()) track.addEventListener('ended', () => get().phase === 'recording' && lost())
  if (ctx && analyser) {
    micSource?.disconnect()
    micSource = ctx.createMediaStreamSource(mic)
    micSource.connect(analyser)
    if (mixed) micSource.connect(mixed)
  }
  lastTick = Date.now()
  startPart(mixed ? mixed.stream : mic)
  set({ phase: 'recording', message: undefined })
}

export function pauseRecording(): void {
  if (get().phase !== 'recording' || !recorder) return
  if (recorder.state === 'recording') recorder.pause()
  set({ phase: 'paused' })
}

export function resumeRecording(): void {
  if (get().phase !== 'paused' || !recorder) return
  if (recorder.state === 'paused') recorder.resume()
  lastTick = Date.now()
  silentMs = 0
  set({ phase: 'recording' })
}

/**
 * "Add the call's audio": the browser's share picker (a click is needed), offering
 * a tab (its audio), a window or the entire screen (system audio, for the Zoom
 * app). The video track is read for what was shared, then stopped; the audio is
 * mixed with the microphone, and a new part starts from here on. Nothing shared,
 * or a share without its audio, keeps the microphone alone.
 */
export async function addTabAudio(): Promise<void> {
  if ((get().phase !== 'recording' && get().phase !== 'paused') || !mic) return
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(callAudioOptions(navigator.mediaDevices))
  } catch {
    set({ tabAudioAnswered: true })
    notify('No call audio was added. The transcript will have your side only.')
    return
  }
  const audio = stream.getAudioTracks()
  const shared = callAudioShared({ audioTracks: audio.length, displaySurface: stream.getVideoTracks()[0]?.getSettings().displaySurface, audioLabel: audio[0]?.label })
  stream.getVideoTracks().forEach((t) => {
    t.stop()
    stream.removeTrack(t)
  })
  if (shared === 'none' || !ctx || !analyser || !micSource) {
    stream.getTracks().forEach((t) => t.stop())
    set({ tabAudioAnswered: true, callAudio: 'none' })
    notify(`That share had no sound. ${CALL_AUDIO_HELP}.`)
    return
  }
  tab = stream
  try {
    await ctx.resume()
    mixed = ctx.createMediaStreamDestination()
    micSource.connect(mixed)
    const tabSource = ctx.createMediaStreamSource(tab)
    tabSource.connect(mixed)
    tabSource.connect(analyser)
  } catch {
    tab.getTracks().forEach((t) => t.stop())
    tab = undefined
    set({ tabAudioAnswered: true })
    notify('The call’s audio could not be added. The transcript will have your side only.')
    return
  }
  nextPart(mixed.stream)
  if (get().phase === 'paused') recorder?.pause()
  set({ capture: captureForCallAudio(shared), callAudio: shared, tabAudioAnswered: true })
  notify(shared === 'system' ? 'The computer’s audio is being recorded with your microphone.' : 'The call’s audio is being recorded with your microphone.')
}

/** Closes the line saying why recording could not start. */
export const dismissBlocked = () => get().phase === 'blocked' && resetToIdle()

/** "Not now" on the banner: the microphone alone. */
export const skipTabAudio = () => set({ tabAudioAnswered: true })

/**
 * Stop: the last slice written and sent, then the server is told the parts and
 * transcribes them. `quiet` when the server already ended the recording.
 */
export async function stopRecording(quiet = false): Promise<void> {
  const phase = get().phase
  if (phase !== 'recording' && phase !== 'paused' && phase !== 'lost') return
  set({ phase: 'stopping', silenceWarning: false })
  clearInterval(ticker)
  ticker = undefined
  if (recorder && recorder.state !== 'inactive') recorder.stop()
  await Promise.race([recorderDone, wait(3_000)])
  stopTracks()
  const id = transcriptId
  const name = get().studentName
  const capture = get().capture
  if (quiet || !id) {
    transcriptId = undefined
    return resetToIdle()
  }
  const sent = await drain(30_000)
  try {
    const answer = await callDocuments<{ status: string }>('rec_finish', { transcriptId: id, parts: partsSummary(parts), capture })
    transcriptId = undefined
    resetToIdle()
    if (answer.status === 'transcribing') {
      notify(sent ? 'Recording saved. Transcribing it now.' : 'Recording saved, but the last minute could not be sent. Transcribing the rest.')
      void driveTranscription(id, name)
    } else if (answer.status === 'cancelled') notify('Nothing was recorded, so there is nothing to transcribe.')
  } catch (error) {
    transcriptId = undefined
    resetToIdle({ message: error instanceof Error ? error.message : 'The recording could not be finished.' })
    notify('The recording was not handed over. Platinum will finish it within 15 minutes.')
  }
}

// ── Transcribing ────────────────────────────────────────────────────────────

const driving = new Set<string>()

/** Asks the server for each part in turn until the transcript is ready, failed, or waits on Groq. */
export async function driveTranscription(id: string, studentName?: string): Promise<void> {
  if (driving.has(id)) return
  driving.add(id)
  try {
    for (let round = 0; round < 200; round++) {
      let answer: { status: string; retryAfter?: number }
      try {
        answer = await callDocuments<{ status: string; retryAfter?: number }>('transcribe', { transcriptId: id }, 70_000)
      } catch {
        return
      }
      if (answer.status === 'ready') {
        // Its follow-ups are drafted by themselves (transcripts part 2): this page asks the server to start.
        void refreshTranscripts().then(() => runDrafting(id))
        return notify(studentName ? `Transcript ready for ${studentName}’s meeting. Drafting its follow-ups.` : 'A meeting transcript is ready.')
      }
      if (answer.status === 'failed') return notify(studentName ? `The transcript of ${studentName}’s meeting failed. The audio is kept 24 hours for a retry.` : 'A meeting transcript failed.')
      if (answer.status !== 'transcribing') return
      if (answer.retryAfter) await wait(Math.min(60, Math.max(5, answer.retryAfter)) * 1000)
    }
  } finally {
    driving.delete(id)
    // The meeting's card, the Inbox and Today read the new state.
    void refreshTranscripts()
  }
}

/**
 * Retry on a failed transcript: back to transcribing on the server (the
 * firm's owner or its maker, while the audio is kept), then driven from here.
 * Throws a sentence fit to show.
 */
export async function retryTranscript(id: string, studentName?: string): Promise<void> {
  const answer = await callDocuments<{ status: string }>('transcript_retry', { transcriptId: id })
  await refreshTranscripts()
  if (answer.status === 'transcribing') void driveTranscription(id, studentName)
}

// ── Arming, every 15 seconds in any Platinum page ───────────────────────────

const firstName = (s: Student | undefined) => s?.firstName ?? 'the student'

/** One look for a meeting to arm for. Returns quietly when there is nothing to do. */
export async function armCheck(): Promise<void> {
  const r = get()
  const status = r.status
  if (!status?.on || !status.autoRecord || r.phase !== 'idle') return
  const store = useStore.getState()
  if (store.account.status !== 'ready' || store.mode !== 'firm') return
  const now = Date.now()
  const students = new Map(store.data.students.map((s) => [s.id, s]))
  const base = (m: Meeting) => ({
    now,
    serverOn: true,
    autoRecord: true,
    me: store.account.status === 'ready' ? store.account.userId : '',
    meeting: m,
    consent: students.get(m.studentId)?.recordingConsent,
    hasTranscript: false,
    declined: Boolean(get().declined[m.id]),
    busy: false,
    otherTab: false,
  })
  const candidates = store.data.meetings.filter((m) => shouldArm(base(m)).arm)
  if (candidates.length === 0) return
  const live = await meetingsWithTranscript(store.account.firmId, candidates.map((m) => m.id))
  const otherTab = lockNow() === 'taken'
  const meeting = candidates.find((m) => shouldArm({ ...base(m), hasTranscript: live.has(m.id), busy: get().phase !== 'idle', otherTab }).arm)
  if (!meeting || !(await takeLock())) return
  if (get().phase !== 'idle') return
  startCountdown({ meeting, studentName: firstName(students.get(meeting.studentId)) })
}

let armTimer: ReturnType<typeof setInterval> | undefined
let swept = false

/** Starts the arming checks for this tab, and on the first call finishes transcripts left waiting. Returns the stop. */
export function startArming(): () => void {
  set({ declined: readDeclined() })
  void loadRecordingStatus().then((status) => {
    if (!status.on || swept) return
    swept = true
    // Recordings whose tab closed are finished by the server; any transcript still waiting is carried on from here.
    void callDocuments<{ waiting: string[] }>('transcripts_sweep').then(
      async (answer) => {
        for (const id of answer.waiting ?? []) await driveTranscription(id)
      },
      () => undefined,
    )
  })
  const look = () => void armCheck()
  armTimer = setInterval(look, ARM_CHECK_MS)
  addEventListener('focus', look)
  document.addEventListener('visibilitychange', look)
  // Leaving the page: the slice in progress is written and sent if the browser allows the time.
  const leaving = () => {
    if (recorder && recorder.state === 'recording') recorder.requestData()
    void sendQueue()
    releaseLock()
  }
  const warn = (e: BeforeUnloadEvent) => {
    if (get().phase === 'recording' || get().phase === 'paused') e.preventDefault()
  }
  addEventListener('pagehide', leaving)
  addEventListener('beforeunload', warn)
  return () => {
    clearInterval(armTimer)
    removeEventListener('focus', look)
    document.removeEventListener('visibilitychange', look)
    removeEventListener('pagehide', leaving)
    removeEventListener('beforeunload', warn)
  }
}

/** Seconds left in the countdown on screen. */
export const countdownSecondsLeft = (from: number | undefined, now = Date.now()) => (from === undefined ? COUNTDOWN_SECONDS : countdownLeft(from, now))
