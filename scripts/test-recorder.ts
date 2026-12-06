// Offline checks for the meeting recorder: its pure decisions
// (shared/recorder.ts), the meeting notice's recording line, and the server's
// recording actions (server/transcribe/recorder.ts) against the in-memory
// stand-in for Supabase. No microphone, no keys, no network. Every person here
// is invented.
//
//   node --import tsx scripts/test-recorder.ts     (also part of npm run test:notes)

import { fakeSupabase, FAKE_SUPABASE_URL } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail: unknown = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== '' ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.RECORDING = 'on'
for (const name of ['GROQ_FAKE', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV', 'PLATINUM_DEV_SERVER', 'GROQ_API_KEY']) delete process.env[name]

const print = console.log.bind(console)
const lines: string[] = []
for (const method of ['info', 'warn', 'error', 'debug'] as const) console[method] = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
console.log = (...args: unknown[]) => {
  const text = args.map(String).join(' ')
  if (text.startsWith('{')) lines.push(text)
  else print(text)
}

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch

const R = await import('../shared/recorder.js')
const { noticeText, RECORDED_LINE } = await import('../shared/meetingNotice.js')
const S = await import('../server/transcribe/recorder.js')
const { serviceClient } = await import('../server/supabase.js')

const throwsLike = async (fn: () => Promise<unknown>, test: (e: unknown) => boolean) => {
  try {
    await fn()
    return false
  } catch (error) {
    return test(error)
  }
}

// ── Arming ──────────────────────────────────────────────────────────────────

const consent = { at: '2026-11-01T12:00:00.000Z', method: 'written' as const, optOut: false }
const meeting: import('../shared/recorder.js').ArmMeeting = { id: 'm1', date: '2026-12-07', time: '16:00', durationMin: 45, status: 'scheduled', counselorId: 'counselor-dana' }
const start = R.meetingWindow(meeting)!.start
const base = { now: start + 30_000, serverOn: true, autoRecord: true, me: 'counselor-dana', meeting, consent, hasTranscript: false, declined: false, busy: false, otherTab: false }
const why = (patch: Partial<typeof base>) => {
  const r = R.shouldArm({ ...base, ...patch })
  return r.arm ? 'arm' : r.reason
}
check('arms at the start of a consented meeting', why({}) === 'arm')
check('…and up to 10 minutes after it', why({ now: start + R.ARM_WINDOW_MS }) === 'arm' && why({ now: start + R.ARM_WINDOW_MS + 1 }) === 'not_now')
check('…not before it starts', why({ now: start - 1 }) === 'not_now')
check('the server switch off: never', why({ serverOn: false }) === 'off')
check('the counselor’s switch off: never by itself', why({ autoRecord: false }) === 'auto_off')
check('the meeting’s own counselor arms for it', why({}) === 'arm' && why({ me: 'counselor-dana' }) === 'arm')
check('a colleague with automatic recording on does not arm for someone else’s meeting', why({ me: 'counselor-omar', autoRecord: true }) === 'not_mine')
check('a meeting with no counselor never arms by itself', why({ meeting: { ...meeting, counselorId: undefined } }) === 'not_mine')
check('…not even for a member with no id yet', why({ me: '', meeting: { ...meeting, counselorId: undefined } }) === 'not_mine')
check('a colleague’s browser passes over their meeting and arms for its own', R.meetingToArm([meeting, { ...meeting, id: 'm2', counselorId: 'counselor-omar' }], (m) => ({ ...base, me: 'counselor-omar', meeting: m }))?.id === 'm2')
check('…and finds nothing when none is theirs', R.meetingToArm([meeting], (m) => ({ ...base, me: 'counselor-omar', meeting: m })) === undefined)
check('no consent on record: never', why({ consent: undefined }) === 'no_consent')
check('consent without a method: never', why({ consent: { at: consent.at, optOut: false } as never }) === 'no_consent')
check('an opt-out wins over consent', why({ consent: { ...consent, optOut: true } }) === 'no_consent')
check('a held meeting: never', why({ meeting: { ...meeting, status: 'completed' } }) === 'held')
check('already recording or ready: never twice', why({ hasTranscript: true }) === 'live')
check('declined on this device: not again', why({ declined: true }) === 'declined')
check('another tab holds the lock: not here', why({ otherTab: true }) === 'other_tab')
check('this tab is busy: not again', why({ busy: true }) === 'busy')
check('a short meeting stops arming at its end', why({ meeting: { ...meeting, durationMin: 5 }, now: start + 6 * 60_000 }) === 'not_now')
check('meetingToArm picks the first that arms', R.meetingToArm([{ ...meeting, id: 'old', status: 'completed' }, meeting], (m) => ({ ...base, meeting: m }))?.id === 'm1')
check('whyNoRecording: off, opt-out, no consent, or nothing', R.whyNoRecording(false, consent) === 'off' && R.whyNoRecording(true, { ...consent, optOut: true }) === 'opt_out' && R.whyNoRecording(true, undefined) === 'no_consent' && R.whyNoRecording(true, consent) === undefined)

// ── The countdown ───────────────────────────────────────────────────────────

check('countdown: 5 at first, then down to 0', R.countdownLeft(1000, 1000) === 5 && R.countdownLeft(1000, 1001) === 5 && R.countdownLeft(1000, 2001) === 4 && R.countdownLeft(1000, 6000) === 0 && R.countdownLeft(1000, 9000) === 0)

// ── The tab lock ────────────────────────────────────────────────────────────

check('lock: none is free', R.lockState(undefined, 'a', 0) === 'free')
check('lock: a live lease of another tab is taken', R.lockState({ tab: 'b', until: 10_000 }, 'a', 5_000) === 'taken')
check('lock: a lapsed lease is free', R.lockState({ tab: 'b', until: 10_000 }, 'a', 10_000) === 'free')
check('lock: this tab’s own lease is mine', R.lockState({ tab: 'a', until: 10_000 }, 'a', 5_000) === 'mine')
check('lock: a lease lasts 15 seconds and is renewed every 5', R.leaseFor('a', 1000).until === 1000 + R.LOCK_TTL_MS && R.LOCK_RENEW_MS * 3 === R.LOCK_TTL_MS)
check('lock: a malformed lease is none', R.readLease('{') === undefined && R.readLease('{"tab":1}') === undefined && R.readLease(JSON.stringify({ tab: 'x', until: 5 }))?.tab === 'x')

// ── Parts and slices ────────────────────────────────────────────────────────

check('slices: the next one, or slice 0 of a new part', JSON.stringify(R.nextSlice({ part: 0, slice: 3 }, false)) === '{"part":0,"slice":4}' && JSON.stringify(R.nextSlice({ part: 0, slice: 9 }, true)) === '{"part":1,"slice":0}')
check('slices: none past the limits', R.nextSlice({ part: 0, slice: R.SLICES_PER_PART_MAX - 1 }, false) === undefined && R.nextSlice({ part: R.PARTS_MAX - 1, slice: 0 }, true) === undefined)
check('a part is full at 10 minutes', !R.partFull(R.PART_MS - 1) && R.partFull(R.PART_MS))
check('a 10-minute part of 60-second slices stays under the slice limit', R.PART_MS / R.SLICE_MS + 1 <= R.SLICES_PER_PART_MAX)
check('slice names are chunk-PPP-NNN and read back', R.sliceName({ part: 2, slice: 7 }) === 'chunk-002-007' && JSON.stringify(R.parseSliceName('chunk-002-007')) === '{"part":2,"slice":7}' && R.parseSliceName('chunk-2-7') === undefined)
check('parts summary: seconds rounded and capped, empty parts left out', JSON.stringify(R.partsSummary([{ ms: 600_400, slices: 11 }, { ms: 0, slices: 0 }, { ms: 61_000, slices: 2 }])) === '[{"seconds":600,"chunks":11},{"seconds":61,"chunks":2}]')
check('parts from a closed tab’s slices: counted to the first gap', JSON.stringify(R.partsFromNames(['chunk-000-000', 'chunk-000-001', 'chunk-000-003', 'chunk-001-000', 'notes.txt'])) === '[{"seconds":0,"chunks":2,"done":false},{"seconds":0,"chunks":1,"done":false}]')
check('parts from slices: a part with no first slice ends the list', R.partsFromNames(['chunk-000-001']).length === 0)

// ── The call's audio ────────────────────────────────────────────────────────

{
  const fn = () => undefined
  const media = (supported: Record<string, boolean>, share = true): import('../shared/recorder.js').DisplayMediaLike => ({ ...(share ? { getDisplayMedia: fn } : {}), getSupportedConstraints: () => supported })
  const chrome = media({ suppressLocalAudioPlayback: true, systemAudio: true, deviceId: true })
  check('options: video and audio, system and window audio included, this tab left out of the picker, switching the shared surface allowed', JSON.stringify(R.callAudioOptions()) === '{"video":true,"audio":true,"systemAudio":"include","windowAudio":"system","selfBrowserSurface":"exclude","surfaceSwitching":"include"}')
  check('options: the same object every time, with no capability check (windowAudio always "system")', JSON.stringify(R.callAudioOptions()) === JSON.stringify(R.callAudioOptions()) && R.callAudioOptions().windowAudio === 'system' && !/supportedOf|getSupportedConstraints/.test(R.callAudioOptions.toString()))
  check('gate: getDisplayMedia and systemAudio or suppressLocalAudioPlayback (Chrome, Edge, Brave)', R.callAudioPossible(chrome) && R.callAudioPossible(media({ systemAudio: true })) && R.callAudioPossible(media({ suppressLocalAudioPlayback: true })))
  check('gate: neither key reported (Safari, Firefox) is hidden', !R.callAudioPossible(media({ deviceId: true, displaySurface: true })) && !R.callAudioPossible(media({ systemAudio: false, suppressLocalAudioPlayback: false })))
  check('gate: no getDisplayMedia (a phone), no getSupportedConstraints or no mediaDevices is hidden', !R.callAudioPossible(media({ systemAudio: true }, false)) && !R.callAudioPossible({ getDisplayMedia: fn }) && !R.callAudioPossible(undefined))
  check('gate: getSupportedConstraints throwing is hidden', !R.callAudioPossible({ getDisplayMedia: fn, getSupportedConstraints: () => { throw new Error('no') } }))
  const outcome = (input: Parameters<typeof R.callAudioShared>[0]) => { const o = R.callAudioShared(input); return `${o}|${R.CALL_AUDIO_INDICATOR[o]}|${R.captureForCallAudio(o)}` }
  check('outcome: no audio track is none: "Mic", stored mic', outcome({ audioTracks: 0, displaySurface: 'monitor' }) === 'none|Mic|mic' && outcome({ audioTracks: 0, displaySurface: 'browser' }) === 'none|Mic|mic')
  check('outcome: a tab (displaySurface browser) is "Mic + tab audio", stored mic_and_tab', outcome({ audioTracks: 1, displaySurface: 'browser', audioLabel: 'System Audio' }) === 'tab|Mic + tab audio|mic_and_tab')
  check('outcome: the entire screen or a window is "Mic + computer audio", stored mic_and_tab', outcome({ audioTracks: 1, displaySurface: 'monitor' }) === 'system|Mic + computer audio|mic_and_tab' && outcome({ audioTracks: 1, displaySurface: 'window' }) === 'system|Mic + computer audio|mic_and_tab')
  check('outcome: without a surface, the audio label decides (system, else tab)', outcome({ audioTracks: 1, audioLabel: 'System Audio' }) === 'system|Mic + computer audio|mic_and_tab' && outcome({ audioTracks: 1, audioLabel: 'Tab audio' }) === 'tab|Mic + tab audio|mic_and_tab' && outcome({ audioTracks: 1 }) === 'tab|Mic + tab audio|mic_and_tab')
  check('the banner and the unsupported line say what to share and where', R.CALL_AUDIO_HELP === 'Share the call’s tab, or your entire screen with system audio (needed for the Zoom app)' && R.CALL_AUDIO_UNSUPPORTED === 'Use Chrome or Edge to record the call’s audio')
  const { readFileSync } = await import('node:fs')
  const engine = readFileSync(new URL('../src/services/recorder.ts', import.meta.url), 'utf8')
  check('the browser engine asks getDisplayMedia with these options and sniffs no browser name', engine.includes('getDisplayMedia(callAudioOptions())') && engine.includes('callAudioPossible(navigator.mediaDevices)') && !/userAgent/.test(engine))
  const V = await import('../shared/transcriptView.js')
  check('the transcript says "Microphone and the call’s audio" for mic_and_tab', V.CAPTURE_LABEL.mic_and_tab === 'Microphone and the call’s audio')
}

// ── Stopping by itself ──────────────────────────────────────────────────────

const end = start + 45 * 60_000
check('auto-stop: 15 minutes after the meeting’s end', JSON.stringify(R.autoStop({ now: end + R.STOP_AFTER_END_MS, meetingEnd: end, silentMs: 0 })) === '{"stop":"end"}' && R.autoStop({ now: end + R.STOP_AFTER_END_MS - 1, meetingEnd: end, silentMs: 0 }) === undefined)
check('auto-stop: a warning at 9 minutes of silence, a stop at 10', JSON.stringify(R.autoStop({ now: 0, meetingEnd: undefined, silentMs: R.SILENCE_WARN_MS })) === '{"warn":"silence"}' && JSON.stringify(R.autoStop({ now: 0, meetingEnd: undefined, silentMs: R.SILENCE_STOP_MS })) === '{"stop":"silence"}')
check('auto-stop: an unknown level never stops it', R.autoStop({ now: 0, meetingEnd: undefined, silentMs: undefined }) === undefined)
check('rms: silence is 0, a full square wave is 1', R.rms(new Float32Array(64)) === 0 && Math.abs(R.rms([1, -1, 1, -1]) - 1) < 1e-9 && R.rms([]) === 0)
check('stored type: no codecs, Safari’s MP4 as audio/mp4', R.storedAudioType('audio/webm;codecs=opus') === 'audio/webm' && R.storedAudioType('audio/mp4;codecs=mp4a.40.2') === 'audio/mp4' && R.storedAudioType('') === 'audio/webm')
check('elapsed time reads as m:ss, then h:mm:ss', R.elapsedText(65_000) === '1:05' && R.elapsedText(3_725_000) === '1:02:05')

// ── The meeting notice ──────────────────────────────────────────────────────

const notice = (language: 'en' | 'zh-Hans' | 'zh-Hant', recorded: boolean, kind: 'scheduled' | 'cancelled' = 'scheduled') =>
  noticeText({ kind, recipient: 'parent', language, counselorName: 'Mara Quill', studentFirstName: 'Kevin', date: '2026-12-07', time: '16:00', timeZoneName: 'Pacific Time', durationMinutes: 45, recorded })
check('notice: one recording line in each language when it will be recorded', (['en', 'zh-Hans', 'zh-Hant'] as const).every((l) => notice(l, true).includes(RECORDED_LINE[l]) && !notice(l, false).includes(RECORDED_LINE[l])))
check('notice: the English line reads as asked', RECORDED_LINE.en === 'This meeting is recorded for notes.')
check('notice: a cancellation never says it', !notice('en', true, 'cancelled').includes(RECORDED_LINE.en))
check('notice: Simplified and Traditional lines use their own script', RECORDED_LINE['zh-Hans'].includes('录音') && RECORDED_LINE['zh-Hant'].includes('錄音'))

// ── The server's actions ────────────────────────────────────────────────────

const F = { firm: 'dddddddd-0000-4000-8000-000000000001', other: 'dddddddd-0000-4000-8000-000000000002', me: 'dddddddd-0000-4000-8000-0000000000a1', colleague: 'dddddddd-0000-4000-8000-0000000000a2', student: 'dddddddd-0000-4000-8000-0000000000b1', noConsent: 'dddddddd-0000-4000-8000-0000000000b2', meeting: 'dddddddd-0000-4000-8000-0000000000c1', bare: 'dddddddd-0000-4000-8000-0000000000c2', theirs: 'dddddddd-0000-4000-8000-0000000000c3' }
db.table('students').push(
  { id: F.student, firm_id: F.firm, first_name: 'Kevin', last_name: 'Ardent', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'verbal', recording_opt_out: false },
  { id: F.noConsent, firm_id: F.firm, first_name: 'Ivy', last_name: 'Lark', recording_consent_at: null, recording_consent_method: null, recording_opt_out: false },
)
// F.meeting was scheduled by a colleague: the Record button (rec_start) works for any member of the firm.
db.table('meetings').push({ id: F.meeting, firm_id: F.firm, student_id: F.student, counselor_id: 'eeeeeeee-0000-4000-8000-00000000c0de' }, { id: F.bare, firm_id: F.firm, student_id: F.noConsent }, { id: F.theirs, firm_id: F.other, student_id: F.student })
const service = serviceClient()
const me = { ok: true as const, userId: F.me, firmId: F.firm, role: 'counselor' as const, client: service }
const colleague = { ...me, userId: F.colleague }
const owner = { ...me, userId: 'dddddddd-0000-4000-8000-0000000000a9', role: 'owner' as const }
const refused = (status: number, code?: string) => (e: unknown) => e instanceof S.RecorderError && e.status === status && (!code || e.code === code)

check('start: refused without the family’s consent', await throwsLike(() => S.recStart(me, { meetingId: F.bare, capture: 'mic' }), refused(403, 'consent')))
check('start: another firm’s meeting is not found', await throwsLike(() => S.recStart(me, { meetingId: F.theirs, capture: 'mic' }), refused(404)))
const { transcriptId } = await S.recStart(me, { meetingId: F.meeting, capture: 'mic' })
check('start: the Record button records a colleague’s meeting too', typeof transcriptId === 'string' && transcriptId.length > 0)
const row = () => db.table('meeting_transcripts').find((r) => r.id === transcriptId)!
check('start: a recording row, parts [] (it may hold audio), made by the caller', row().status === 'recording' && Array.isArray(row().parts) && (row().parts as unknown[]).length === 0 && row().created_by === F.me && row().source === 'recorder')

const ticket = await S.recChunk(me, { transcriptId, part: 0, slice: 0, size: 1000 })
check('chunk: a signed upload for firm/meeting/transcript/chunk-000-000', ticket.path === `${F.firm}/${F.meeting}/${transcriptId}/chunk-000-000` && ticket.token === 'fake-upload-token')
check('chunk: someone else’s recording is refused', await throwsLike(() => S.recChunk(colleague, { transcriptId, part: 0, slice: 1, size: 1000 }), refused(403)))
check('chunk: past the slice limit is refused', await throwsLike(() => S.recChunk(me, { transcriptId, part: 0, slice: R.SLICES_PER_PART_MAX, size: 1000 }), refused(400)))
check('chunk: over 25 MB is refused', await throwsLike(() => S.recChunk(me, { transcriptId, part: 0, slice: 1, size: 26 * 1024 * 1024 }), refused(400)))
db.objects.set(`recordings/${F.firm}/x/y/chunk-000-000`, new Uint8Array(500 * 1024 * 1024 - 10))
check('chunk: refused once the firm’s waiting audio would pass 500 MB', await throwsLike(() => S.recChunk(me, { transcriptId, part: 0, slice: 1, size: 1000 }), refused(409, 'firm_full')))
db.objects.delete(`recordings/${F.firm}/x/y/chunk-000-000`)

check('finish: someone else cannot', await throwsLike(() => S.recFinish(colleague, { transcriptId, parts: [{ seconds: 60, chunks: 1 }] }), refused(403)))
const finished = await S.recFinish(me, { transcriptId, parts: [{ seconds: 600, chunks: 10 }, { seconds: 42, chunks: 1 }], capture: 'mic_and_tab' })
check('finish: transcribing, with each part’s seconds and slices, and the call’s audio noted', finished.status === 'transcribing' && JSON.stringify(row().parts) === '[{"seconds":600,"chunks":10,"done":false},{"seconds":42,"chunks":1,"done":false}]' && row().capture === 'mic_and_tab' && row().audio_seconds === 642)
check('chunk: refused once the recording has ended', await throwsLike(() => S.recChunk(me, { transcriptId, part: 1, slice: 1, size: 1000 }), refused(409, 'ended')))

// Retry: the owner or the maker, while audio is kept.
row().status = 'failed'
check('retry: a colleague who did not make it is refused', await throwsLike(() => S.transcriptRetry(colleague, { transcriptId }), refused(403)))
check('retry: the owner may', (await S.transcriptRetry(owner, { transcriptId })).status === 'transcribing' && row().failed_at === null)
row().status = 'failed'
row().parts = null
check('retry: refused once the audio is gone', await throwsLike(() => S.transcriptRetry(me, { transcriptId }), refused(409, 'expired')))

// A closed tab: no slice for 15 minutes.
const old = new Date(Date.now() - 20 * 60_000).toISOString()
db.table('meeting_transcripts').push({ id: 'dddddddd-0000-4000-8000-0000000000e1', firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'recorder', status: 'recording', parts: [], created_by: F.me, created_at: old })
db.table('meeting_transcripts').push({ id: 'dddddddd-0000-4000-8000-0000000000e2', firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'recorder', status: 'recording', parts: [], created_by: F.me, created_at: old })
db.table('meeting_transcripts').push({ id: 'dddddddd-0000-4000-8000-0000000000e3', firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'recorder', status: 'recording', parts: [], created_by: F.me, created_at: new Date().toISOString() })
for (const name of ['chunk-000-000', 'chunk-000-001']) db.objects.set(`recordings/${F.firm}/${F.meeting}/dddddddd-0000-4000-8000-0000000000e1/${name}`, new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))
const swept = await S.transcriptsSweep(me)
const status = (id: string) => db.table('meeting_transcripts').find((r) => r.id === id)?.status
check('sweep: a quiet recording with slices goes on to be transcribed', status('dddddddd-0000-4000-8000-0000000000e1') === 'transcribing' && JSON.stringify(db.table('meeting_transcripts').find((r) => r.id === 'dddddddd-0000-4000-8000-0000000000e1')?.parts) === '[{"seconds":0,"chunks":2,"done":false}]')
check('sweep: a quiet recording with no slice is cancelled', status('dddddddd-0000-4000-8000-0000000000e2') === 'cancelled')
check('sweep: a recording started just now is left alone', status('dddddddd-0000-4000-8000-0000000000e3') === 'recording')
check('sweep: it lists what still waits for the server', swept.on && swept.waiting.includes('dddddddd-0000-4000-8000-0000000000e1'))

// Cancel: the maker only; the row cancelled and its audio gone.
const second = await S.recStart(me, { meetingId: F.meeting, capture: 'mic' }).catch(() => undefined)
if (second) {
  db.objects.set(`recordings/${F.firm}/${F.meeting}/${second.transcriptId}/chunk-000-000`, new Uint8Array([1]))
  check('cancel: someone else cannot', await throwsLike(() => S.recCancel(colleague, { transcriptId: second.transcriptId }), refused(403)))
  await S.recCancel(me, { transcriptId: second.transcriptId })
  check('cancel: cancelled and its audio removed', status(second.transcriptId) === 'cancelled' && ![...db.objects.keys()].some((k) => k.includes(second.transcriptId)))
}

// ── Phase 8: deleting a transcript, the Activity line, what the screens decide ──

{
  const del = 'dddddddd-0000-4000-8000-0000000000f1'
  db.table('meeting_transcripts').push({ id: del, firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'upload_audio', status: 'failed', parts: [], created_by: F.me, created_at: new Date().toISOString() })
  db.objects.set(`recordings/${F.firm}/${F.meeting}/${del}/chunk-000-000`, new Uint8Array([1]))
  check('delete: a colleague who did not make it is refused', await throwsLike(() => S.transcriptDelete(colleague, { transcriptId: del }), refused(403, 'forbidden')))
  check('delete: another firm cannot find it', await throwsLike(() => S.transcriptDelete({ ...owner, firmId: F.other }, { transcriptId: del }), refused(404)))
  process.env.RECORDING = 'off'
  const gone = await S.transcriptDelete(me, { transcriptId: del }).catch(() => undefined)
  process.env.RECORDING = 'on'
  check('delete: the maker may, even with recording off; the row and its audio go', gone?.deleted === true && !db.table('meeting_transcripts').some((r) => r.id === del) && ![...db.objects.keys()].some((k) => k.includes(del)))
  const byOwner = 'dddddddd-0000-4000-8000-0000000000f2'
  db.table('meeting_transcripts').push({ id: byOwner, firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'recorder', status: 'ready', parts: null, body: 'Kevin said the essay is nearly done.', created_by: F.colleague, created_at: new Date().toISOString() })
  check('delete: the firm’s owner may delete a colleague’s', (await S.transcriptDelete(owner, { transcriptId: byOwner })).deleted === true && !db.table('meeting_transcripts').some((r) => r.id === byOwner))

  const { announceReady } = await import('../server/transcribe/announce.js')
  const before = db.table('activity').length
  await announceReady(service, { firm_id: F.firm, student_id: F.student, source: 'recorder' })
  const line = db.table('activity')[db.table('activity').length - 1] as { text?: string; actor?: string; firm_id?: string } | undefined
  check('activity: “Transcript ready for Kevin’s meeting”, written by the system, no transcript text', db.table('activity').length === before + 1 && line?.text === 'Transcript ready for Kevin’s meeting' && line.actor === 'system' && line.firm_id === F.firm)
  await announceReady(service, { firm_id: F.firm, student_id: F.student, source: 'paste' })
  check('activity: pasted notes get no line (logging the meeting has its own)', db.table('activity').length === before + 1)
  const { readFileSync } = await import('node:fs')
  const job = readFileSync(new URL('../server/transcribe/job.ts', import.meta.url), 'utf8')
  const upload = readFileSync(new URL('../server/transcribe/upload.ts', import.meta.url), 'utf8')
  check('activity: written after the last part and after a transcript file, never with the body', /announceReady\(db, row\)/.test(job) && /announceReady\(d, row\)/.test(upload) && !/announceReady\([^)]*(body|standard|text)/.test(job + upload))
}

{
  const V = await import('../shared/transcriptView.js')
  const t = (over: Partial<import('../shared/transcriptView.js').TranscriptSummary>): import('../shared/transcriptView.js').TranscriptSummary => ({
    id: 'x',
    studentId: 's',
    meetingId: 'm',
    source: 'recorder',
    status: 'ready',
    consentTicked: false,
    createdAt: '2026-12-05T10:00:00.000Z',
    createdBy: 'maker',
    ...over,
  })
  const now = Date.parse('2026-12-05T12:00:00.000Z')
  check('shown: one under way before a ready one, a ready one before a failure', V.shownTranscript([t({ id: 'a' }), t({ id: 'b', status: 'transcribing' }), t({ id: 'c', status: 'failed' })])?.id === 'b' && V.shownTranscript([t({ id: 'a' }), t({ id: 'c', status: 'failed', createdAt: '2026-12-05T11:00:00.000Z' })])?.id === 'a')
  check('shown: a Zoom recording not fetched for consent or size is left to the Zoom row', V.shownTranscript([t({ source: 'zoom_cloud', status: 'failed', errorCode: 'consent' })]) === undefined && V.shownTranscript([t({ source: 'zoom_cloud', status: 'failed', errorCode: 'too_large' })]) === undefined && V.shownTranscript([t({ source: 'zoom_cloud', status: 'failed', errorCode: 'groq_failed' })]) !== undefined)
  check('shown: cancelled and replaced are never shown', V.shownTranscript([t({ status: 'cancelled' }), t({ status: 'replaced' })]) === undefined)
  check('state words: Recording, Uploading, Transcribing, Ready, Failed', ['recording', 'uploading', 'transcribing', 'ready', 'failed'].map((s) => V.STATE_LABEL[V.transcriptState(t({ status: s as 'ready' })) as 'ready']).join() === 'Recording,Uploading,Transcribing,Ready,Failed')
  check('“Counselor’s side only” for a microphone-only recording', V.sideOnly(t({ capture: 'mic' })) && !V.sideOnly(t({ capture: 'mic_and_tab' })) && !V.sideOnly(t({ source: 'upload_audio', capture: 'mic' })) && V.CAPTURE_LABEL.mic === 'Counselor’s side only')
  const failed = t({ status: 'failed', errorCode: 'groq_failed', failedAt: '2026-12-05T11:00:00.000Z' })
  check('retry: the maker or the owner, within 24 hours', V.canRetry(failed, { userId: 'maker', role: 'counselor' }, now) && V.canRetry(failed, { userId: 'o', role: 'owner' }, now) && !V.canRetry(failed, { userId: 'other', role: 'counselor' }, now) && !V.canRetry(failed, { userId: 'maker' }, now + V.RETRY_WINDOW_MS))
  check('retry: never for consent, size, silence or a transcript file', ['consent', 'too_large', 'no_audio'].every((code) => !V.canRetry({ ...failed, errorCode: code as 'consent' }, { role: 'owner' }, now)) && !V.canRetry({ ...failed, source: 'upload_text' }, { role: 'owner' }, now))
  check('delete: the owner or the maker only', V.canDelete(t({}), { role: 'owner' }) && V.canDelete(t({}), { userId: 'maker', role: 'counselor' }) && !V.canDelete(t({}), { userId: 'other', role: 'counselor' }) && !V.canDelete(t({ createdBy: undefined }), {}))
  const shown = { m1: t({ id: 't1', meetingId: 'm1', readyAt: '2026-12-05T11:00:00.000Z' }), m2: t({ id: 't2', meetingId: 'm2', source: 'paste' }), m3: t({ id: 't3', meetingId: 'm3' }), m4: t({ id: 't4', meetingId: 'm4', readyAt: '2026-11-01T11:00:00.000Z' }), m5: t({ id: 't5', meetingId: 'm5' }), m6: t({ id: 't6', meetingId: 'gone' }), m7: t({ id: 't7', meetingId: 'm7', status: 'transcribing' }) }
  const meetings = ['m1', 'm2', 'm3', 'm4', 'm5', 'm7'].map((id) => ({ id, studentId: 's', drafted: id === 'm3' }))
  const waiting = V.transcriptsWaiting(shown, meetings, new Set(['t5']), now)
  check('Inbox: a ready transcript with no drafts waits; pasted, drafted, old, put aside, gone and unfinished ones do not', waiting.map((w) => w.id).join() === 't1', waiting.map((w) => w.id))
  check('Activity, Inbox and Today lines hold a first name or a count, never transcript text', V.readyLine('Kevin') === 'Transcript ready for Kevin’s meeting' && V.readyLine(undefined) === 'Transcript ready for a meeting' && V.readyCountLine(1) === '1 transcript ready for follow-ups' && V.readyCountLine(3) === '3 transcripts ready for follow-ups')
  check('times read m:ss, then h:mm:ss; lengths in minutes', V.clockText(65.7) === '1:05' && V.clockText(3725) === '1:02:05' && V.lengthText(2520) === '42 min' && V.lengthText(3900) === '1 h 5 min' && V.lengthText(20) === 'under a minute' && V.lengthText(undefined) === undefined)
  const segs = [
    { start: 0, end: 4, speaker: 'Mara', text: 'Let us look at the Common essay draft.' },
    { start: 4, end: 9, speaker: null, text: '我們下週再看申請文書。' },
    { start: 9, end: 12, speaker: 'Kevin', text: 'The ESSAY is nearly done.' },
  ]
  check('search: every word, any order, case and width ignored, speaker counted', JSON.stringify(V.searchSegments(segs, 'essay')) === '[0,2]' && JSON.stringify(V.searchSegments(segs, 'done kevin')) === '[2]' && JSON.stringify(V.searchSegments(segs, '申請')) === '[1]' && JSON.stringify(V.searchSegments(segs, 'ＥＳＳＡＹ')) === '[0,2]' && V.searchSegments(segs, '').length === 3)
  check('search: the matches are marked in place', JSON.stringify(V.markMatches('The ESSAY is an essay', 'essay').filter((p) => p.match).map((p) => p.text)) === '["ESSAY","essay"]' && V.markMatches('abc', '').length === 1)
  const compact = V.compactTranscript({ segments: [...segs, { start: 12, end: 14, speaker: 'Kevin', text: 'Then the list.' }] })
  check('compact: no times, a speaker’s run joined into one line', compact === 'Mara: Let us look at the Common essay draft.\n我們下週再看申請文書。\nKevin: The ESSAY is nearly done. Then the list.' && !/\d:\d\d/.test(compact))
  const long = V.compactTranscript({ body: 'a'.repeat(30_000) + 'END', segments: [] })
  check('compact: under the notes limit (24,000), the start and the end kept, the middle marked', long.length <= 24_000 && long.startsWith('aaa') && long.endsWith('END') && long.includes(V.SHORTENED_MARK.trim()))
}

// The switch off: nothing runs.
process.env.RECORDING = 'off'
check('off: start is refused', await throwsLike(() => S.recStart(me, { meetingId: F.meeting, capture: 'mic' }), refused(409, 'recording_off')))
check('off: a chunk is refused', await throwsLike(() => S.recChunk(me, { transcriptId, part: 0, slice: 0, size: 10 }), refused(409, 'recording_off')))
check('off: transcribe is refused', await throwsLike(() => S.transcribeOne(me, { transcriptId }), refused(409, 'recording_off')))
check('off: the switch cannot be turned on', await throwsLike(() => S.recAuto(me, true), refused(409, 'recording_off')))
check('off: status says off; the sweep does nothing', JSON.stringify(await S.recStatus(me)) === '{"on":false,"autoRecord":false,"meet":false}' && JSON.stringify(await S.transcriptsSweep(me)) === '{"on":false,"waiting":[]}')
process.env.RECORDING = 'on'

// ── Who agreed to recording ─────────────────────────────────────────────────

{
  const T = await import('../shared/transcripts.js')
  check('a guardian on file agrees as a guardian; a mother or father as a parent', T.consentPartyOf('Guardian') === 'guardian' && T.consentPartyOf('Mother') === 'parent' && T.consentPartyOf('Father') === 'parent')
  check('the parties are a parent, a guardian, or the student at 18 or over', JSON.stringify(T.RECORDING_CONSENT_PARTIES) === '["parent","guardian","student_adult"]')
}

check('no log line holds a path, a name or a token', !lines.some((l) => l.includes(F.meeting) || /Kevin|Ardent|chunk-|fake-upload-token/.test(l)), lines.find((l) => /Kevin|chunk-|token/.test(l)) ?? '')

print(failed === 0 ? `\nAll ${count} recorder checks passed.` : `\n${failed} of ${count} recorder checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
