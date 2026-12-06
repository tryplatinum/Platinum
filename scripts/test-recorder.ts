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
const meeting: import('../shared/recorder.js').ArmMeeting = { id: 'm1', date: '2026-12-07', time: '16:00', durationMin: 45, status: 'scheduled' }
const start = R.meetingWindow(meeting)!.start
const base = { now: start + 30_000, serverOn: true, autoRecord: true, meeting, consent, hasTranscript: false, declined: false, busy: false, otherTab: false }
const why = (patch: Partial<typeof base>) => {
  const r = R.shouldArm({ ...base, ...patch })
  return r.arm ? 'arm' : r.reason
}
check('arms at the start of a consented meeting', why({}) === 'arm')
check('…and up to 10 minutes after it', why({ now: start + R.ARM_WINDOW_MS }) === 'arm' && why({ now: start + R.ARM_WINDOW_MS + 1 }) === 'not_now')
check('…not before it starts', why({ now: start - 1 }) === 'not_now')
check('the server switch off: never', why({ serverOn: false }) === 'off')
check('the counselor’s switch off: never by itself', why({ autoRecord: false }) === 'auto_off')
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
db.table('meetings').push({ id: F.meeting, firm_id: F.firm, student_id: F.student }, { id: F.bare, firm_id: F.firm, student_id: F.noConsent }, { id: F.theirs, firm_id: F.other, student_id: F.student })
const service = serviceClient()
const me = { ok: true as const, userId: F.me, firmId: F.firm, role: 'counselor' as const, client: service }
const colleague = { ...me, userId: F.colleague }
const owner = { ...me, userId: 'dddddddd-0000-4000-8000-0000000000a9', role: 'owner' as const }
const refused = (status: number, code?: string) => (e: unknown) => e instanceof S.RecorderError && e.status === status && (!code || e.code === code)

check('start: refused without the family’s consent', await throwsLike(() => S.recStart(me, { meetingId: F.bare, capture: 'mic' }), refused(403, 'consent')))
check('start: another firm’s meeting is not found', await throwsLike(() => S.recStart(me, { meetingId: F.theirs, capture: 'mic' }), refused(404)))
const { transcriptId } = await S.recStart(me, { meetingId: F.meeting, capture: 'mic' })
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

// The switch off: nothing runs.
process.env.RECORDING = 'off'
check('off: start is refused', await throwsLike(() => S.recStart(me, { meetingId: F.meeting, capture: 'mic' }), refused(409, 'recording_off')))
check('off: a chunk is refused', await throwsLike(() => S.recChunk(me, { transcriptId, part: 0, slice: 0, size: 10 }), refused(409, 'recording_off')))
check('off: transcribe is refused', await throwsLike(() => S.transcribeOne(me, { transcriptId }), refused(409, 'recording_off')))
check('off: the switch cannot be turned on', await throwsLike(() => S.recAuto(me, true), refused(409, 'recording_off')))
check('off: status says off; the sweep does nothing', JSON.stringify(await S.recStatus(me)) === '{"on":false,"autoRecord":false,"meet":false}' && JSON.stringify(await S.transcriptsSweep(me)) === '{"on":false,"waiting":[]}')
process.env.RECORDING = 'on'

check('no log line holds a path, a name or a token', !lines.some((l) => l.includes(F.meeting) || /Kevin|Ardent|chunk-|fake-upload-token/.test(l)), lines.find((l) => /Kevin|chunk-|token/.test(l)) ?? '')

print(failed === 0 ? `\nAll ${count} recorder checks passed.` : `\n${failed} of ${count} recorder checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
