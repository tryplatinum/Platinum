// Offline checks for "Add a recording or transcript": the shared rules
// (shared/uploads.ts: what a file is, how audio goes up, WAV parts) and the
// server's upload actions (server/transcribe/upload.ts) against the in-memory
// stand-in for Supabase. No browser, no keys, no network. Every person here is
// invented.
//
//   node --import tsx scripts/test-uploads.ts     (also part of npm run test:notes)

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
process.env.DRAFTS_SINCE = '2026-12-01'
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

const U = await import('../shared/uploads.js')
const S = await import('../server/transcribe/upload.js')
const { RecorderError, recStatus, transcriptsSweep } = await import('../server/transcribe/recorder.js')
const M = await import('../shared/meetRecording.js')
const { serviceClient } = await import('../server/supabase.js')

const throwsLike = async (fn: () => Promise<unknown> | unknown, test: (e: unknown) => boolean) => {
  try {
    await fn()
    return false
  } catch (error) {
    return test(error)
  }
}
const enc = (s: string) => new TextEncoder().encode(s)
const head = (...bytes: number[]) => new Uint8Array([...bytes, ...new Array(16).fill(0)])

// ── What a file is ──────────────────────────────────────────────────────────

check('audio by first bytes, whatever its name: M4A, MP3, WAV, WebM, Ogg', U.uploadKind('a.m4a', head(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70))?.kind === 'audio' && U.uploadKind('memo', head(0x49, 0x44, 0x33))?.kind === 'audio' && U.uploadKind('x.wav', head(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))?.kind === 'audio' && U.uploadKind('x.webm', head(0x1a, 0x45, 0xdf, 0xa3))?.kind === 'audio' && U.uploadKind('x.ogg', head(0x4f, 0x67, 0x67, 0x53))?.kind === 'audio')
check('a Meet MP4 (ftyp) is audio', JSON.stringify(U.uploadKind('meeting.mp4', head(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d))) === '{"kind":"audio","mime":"audio/mp4"}')
check('transcripts by name and bytes: .txt, .vtt, .srt, .docx (a zip)', U.uploadKind('a.txt', enc('Hello'))?.kind === 'text' && U.uploadKind('a.vtt', enc('WEBVTT'))?.kind === 'text' && U.uploadKind('a.srt', enc('1\n00'))?.kind === 'text' && JSON.stringify(U.uploadKind('a.docx', head(0x50, 0x4b, 0x03, 0x04))) === '{"kind":"text","file":"docx"}')
check('a PDF, a renamed PDF and a zip named .txt are refused', U.uploadKind('a.pdf', enc('%PDF-1.7')) === undefined && U.uploadKind('a.mp3', enc('%PDF-1.7')) === undefined && U.uploadKind('a.txt', head(0x50, 0x4b, 0x03, 0x04)) === undefined)
check('a transcript file is stored as one of the bucket’s types', U.TRANSCRIPT_FILE_MIME.srt === 'application/x-subrip' && U.TRANSCRIPT_FILE_MIME.vtt === 'text/vtt')

// ── How audio goes up ───────────────────────────────────────────────────────

const MB = 1024 * 1024
check('small and short: as it is', U.planAudio({ bytes: 10 * MB, seconds: 600 }).plan === 'as_is')
check('small but long, or length unknown: decoded into WAV parts', U.planAudio({ bytes: 10 * MB, seconds: 1800 }).plan === 'decode' && U.planAudio({ bytes: 10 * MB, seconds: undefined }).plan === 'decode' && U.planAudio({ bytes: 10 * MB, seconds: Infinity }).plan === 'decode')
check('over 24 MB: decoded', U.planAudio({ bytes: 30 * MB, seconds: 600 }).plan === 'decode')
check('over 1 GB, over 2 hours, or empty: refused', JSON.stringify(U.planAudio({ bytes: 1025 * MB, seconds: 60 })) === '{"plan":"refuse","reason":"too_large"}' && JSON.stringify(U.planAudio({ bytes: MB, seconds: 7201 })) === '{"plan":"refuse","reason":"too_long"}' && JSON.stringify(U.planAudio({ bytes: 0, seconds: 1 })) === '{"plan":"refuse","reason":"empty"}')
const ranges = U.partRanges(25 * 60 * U.WAV_RATE)
check('parts of 10 minutes: 25 minutes is 10 + 10 + 5', ranges.length === 3 && ranges[0].to === 600 * U.WAV_RATE && ranges[2].to - ranges[2].from === 300 * U.WAV_RATE)
check('2 hours is at most 12 parts', U.UPLOAD_PARTS_MAX === 12 && U.partRanges(U.UPLOAD_AUDIO_SECONDS_MAX * U.WAV_RATE).length === 12)
check('a 10-minute WAV part is under Groq’s 24 MB', 44 + U.UPLOAD_PART_SECONDS * U.WAV_RATE * 2 < U.AS_IS_BYTES_MAX)

const wav = U.wavBytes([new Float32Array([0, 1, -1, 0.5]), new Float32Array([0, 1, -1, -0.5])], 1, 4)
const view = new DataView(wav.buffer)
check('WAV: a RIFF/WAVE header that sniffs as audio', U.sniffAudio(wav) === 'audio/wav' && new TextDecoder().decode(wav.subarray(36, 40)) === 'data')
check('WAV: 16 kHz mono 16-bit, sizes right', view.getUint32(24, true) === 16_000 && view.getUint16(22, true) === 1 && view.getUint16(34, true) === 16 && view.getUint32(40, true) === 6 && wav.byteLength === 50)
check('WAV: channels averaged and clipped', view.getInt16(44, true) === 32767 && view.getInt16(46, true) === -32768 && view.getInt16(48, true) === 0)
const down = U.mixdown([new Float32Array([0, 0.25, 0.5, 0.75, 1, 1])], 32_000, 0, 3, 16_000)
check('mixdown: another rate is read by interpolation', down.length === 3 && down[0] === 0 && down[1] === 0.5 && down[2] === 1, [...down])
const hour = U.decodeMemoryBytes(400 * MB, 3600, 2)
check('memory for an hour of stereo from a 400 MB file is about 0.9 GB', hour > 850 * MB && hour < 900 * MB, hour / MB)
check('the day a file was made, in local time', U.fileDay(new Date(2026, 11, 3, 15, 0).getTime()) === '2026-12-03' && U.fileDay(0) === undefined)
{
  const day = '2026-12-03'
  const list = [
    { id: 'colleague-early', date: day, time: '09:00', counselorId: 'counselor-omar' },
    { id: 'mine-late', date: day, time: '17:00', counselorId: 'counselor-dana' },
    { id: 'nobody', date: day, time: '08:00' },
    { id: 'mine-early', date: day, time: '11:00', counselorId: 'counselor-dana' },
    { id: 'other-day', date: '2026-12-04', time: '10:00', counselorId: 'counselor-dana' },
  ]
  const order = U.meetingsOfDay(list, day, 'counselor-dana').map((m) => m.id).join(',')
  check('a dropped file offers that day’s meetings, the counselor’s own first, each in time order', order === 'mine-early,mine-late,nobody,colleague-early', order)
  check('…and with nobody signed in, simply by time', U.meetingsOfDay(list, day, undefined).map((m) => m.id).join(',') === 'nobody,colleague-early,mine-early,mine-late')
}

// ── The server's actions ────────────────────────────────────────────────────

const F = { firm: 'eeeeeeee-0000-4000-8000-000000000001', other: 'eeeeeeee-0000-4000-8000-000000000002', me: 'eeeeeeee-0000-4000-8000-0000000000a1', colleague: 'eeeeeeee-0000-4000-8000-0000000000a2', student: 'eeeeeeee-0000-4000-8000-0000000000b1', noConsent: 'eeeeeeee-0000-4000-8000-0000000000b2', optedOut: 'eeeeeeee-0000-4000-8000-0000000000b3', meeting: 'eeeeeeee-0000-4000-8000-0000000000c1', bare: 'eeeeeeee-0000-4000-8000-0000000000c2', theirs: 'eeeeeeee-0000-4000-8000-0000000000c3', out: 'eeeeeeee-0000-4000-8000-0000000000c4', pasted: 'eeeeeeee-0000-4000-8000-0000000000c5' }
db.table('students').push(
  { id: F.student, firm_id: F.firm, first_name: 'Nora', last_name: 'Pellwood', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'written', recording_opt_out: false },
  { id: F.noConsent, firm_id: F.firm, first_name: 'Owen', last_name: 'Thistle', recording_consent_at: null, recording_consent_method: null, recording_opt_out: false },
  { id: F.optedOut, firm_id: F.firm, first_name: 'Pia', last_name: 'Vantor', recording_consent_at: null, recording_consent_method: null, recording_opt_out: true },
)
db.table('meetings').push(
  { id: F.meeting, firm_id: F.firm, student_id: F.student },
  { id: F.bare, firm_id: F.firm, student_id: F.noConsent },
  { id: F.theirs, firm_id: F.other, student_id: F.student },
  { id: F.out, firm_id: F.firm, student_id: F.optedOut },
  { id: F.pasted, firm_id: F.firm, student_id: F.noConsent },
)
db.rpc('ready_transcript', (args) => {
  const row = db.table('meeting_transcripts').find((r) => r.id === args.p_transcript)
  if (!row) throw { code: 'P0002', message: 'That transcript is not there.' }
  for (const other of db.table('meeting_transcripts')) if (other.firm_id === row.firm_id && other.meeting_id === row.meeting_id && other.status === 'ready' && other.id !== row.id) other.status = 'replaced'
  Object.assign(row, { status: 'ready', body: args.p_body, segments: args.p_segments, language: args.p_language, audio_seconds: args.p_seconds, ready_at: new Date().toISOString() })
  return row.ready_at
})
const service = serviceClient()
const me = { ok: true as const, userId: F.me, firmId: F.firm, role: 'counselor' as const, client: service }
const colleague = { ...me, userId: F.colleague }
const refused = (status: number, code?: string) => (e: unknown) => e instanceof RecorderError && e.status === status && (!code || e.code === code)
const rowOf = (id: string) => db.table('meeting_transcripts').find((r) => r.id === id)!
const objectsOf = (id: string) => [...db.objects.keys()].filter((k) => k.includes(id))

check('start: audio without consent on record is refused', await throwsLike(() => S.uploadStart(me, { meetingId: F.bare, kind: 'audio' }), refused(403, 'consent')))
check('start: even with the tick, audio needs consent on record', await throwsLike(() => S.uploadStart(me, { meetingId: F.bare, kind: 'audio', consentTicked: true }), refused(403, 'consent')))
check('start: a transcript file without consent needs the tick', await throwsLike(() => S.uploadStart(me, { meetingId: F.bare, kind: 'text' }), refused(403, 'consent_tick')))
check('start: a family that opted out gets neither, tick or not', (await throwsLike(() => S.uploadStart(me, { meetingId: F.out, kind: 'text', consentTicked: true }), refused(403, 'opt_out'))) && (await throwsLike(() => S.uploadStart(me, { meetingId: F.out, kind: 'audio' }), refused(403, 'opt_out'))))
check('start: another firm’s meeting is not found', await throwsLike(() => S.uploadStart(me, { meetingId: F.theirs, kind: 'audio' }), refused(404)))

// A transcript file, ticked.
const text = await S.uploadStart(me, { meetingId: F.bare, kind: 'text', consentTicked: true })
check('start: an uploading upload_text row, parts [], the tick kept', rowOf(text.transcriptId).status === 'uploading' && rowOf(text.transcriptId).source === 'upload_text' && rowOf(text.transcriptId).consent_ticked === true && Array.isArray(rowOf(text.transcriptId).parts))
check('chunk: a transcript is one file (part 0) of at most 2 MB', (await throwsLike(() => S.uploadChunk(me, { transcriptId: text.transcriptId, part: 1, size: 10 }), refused(400))) && (await throwsLike(() => S.uploadChunk(me, { transcriptId: text.transcriptId, part: 0, size: 2 * MB + 1 }), refused(400, 'too_large'))))
check('chunk: someone else’s upload is refused', await throwsLike(() => S.uploadChunk(colleague, { transcriptId: text.transcriptId, part: 0, size: 10 }), refused(403)))
const ticket = await S.uploadChunk(me, { transcriptId: text.transcriptId, part: 0, size: 100 })
check('chunk: a signed upload for firm/meeting/transcript/chunk-000-000', ticket.path === `${F.firm}/${F.bare}/${text.transcriptId}/chunk-000-000` && ticket.token === 'fake-upload-token')
db.objects.set(`recordings/${ticket.path}`, enc('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Mara Quill>Welcome, Owen.\n'))
const done = await S.uploadFinish(me, { transcriptId: text.transcriptId, filename: 'call.vtt' })
check('finish: a .vtt is read, saved ready with its times and speaker', done.status === 'ready' && rowOf(text.transcriptId).status === 'ready' && rowOf(text.transcriptId).body === 'Mara Quill: Welcome, Owen.' && (rowOf(text.transcriptId).segments as { start: number }[])[0].start === 1)
check('finish: …and its automatic drafting is queued, once (part 2)', rowOf(text.transcriptId).draft_status === 'queued')
check('finish: the file is removed at once and parts cleared', objectsOf(text.transcriptId).length === 0 && rowOf(text.transcriptId).parts === null)

const bad = await S.uploadStart(me, { meetingId: F.bare, kind: 'text', consentTicked: true })
db.objects.set(`recordings/${F.firm}/${F.bare}/${bad.transcriptId}/chunk-000-000`, enc('%PDF-1.7'))
check('finish: a file that is not a transcript is refused, the row cancelled, the file removed', (await throwsLike(() => S.uploadFinish(me, { transcriptId: bad.transcriptId, filename: 'notes.pdf' }), refused(400))) && rowOf(bad.transcriptId).status === 'cancelled' && objectsOf(bad.transcriptId).length === 0)

// Audio.
const audio = await S.uploadStart(me, { meetingId: F.meeting, kind: 'audio' })
check('start: an uploading upload_audio row, no tick', rowOf(audio.transcriptId).source === 'upload_audio' && rowOf(audio.transcriptId).consent_ticked === false)
check('chunk: at most 12 parts of at most 24 MB', (await throwsLike(() => S.uploadChunk(me, { transcriptId: audio.transcriptId, part: 12, size: 10 }), refused(400, 'too_long'))) && (await throwsLike(() => S.uploadChunk(me, { transcriptId: audio.transcriptId, part: 0, size: 24 * MB + 1 }), refused(400, 'too_large'))))
db.objects.set(`recordings/${F.firm}/x/y/chunk-000-000`, new Uint8Array(500 * MB - 10))
check('chunk: refused once the firm’s waiting audio would pass 500 MB', await throwsLike(() => S.uploadChunk(me, { transcriptId: audio.transcriptId, part: 0, size: 1000 }), refused(409, 'firm_full')))
db.objects.delete(`recordings/${F.firm}/x/y/chunk-000-000`)
for (const part of [0, 1]) {
  const t = await S.uploadChunk(me, { transcriptId: audio.transcriptId, part, size: 64 })
  db.objects.set(`recordings/${t.path}`, U.wavBytes([new Float32Array(10)], 0, 10))
}
const handed = await S.uploadFinish(me, { transcriptId: audio.transcriptId, parts: [{ seconds: 600 }, { seconds: 120 }] })
check('finish: audio goes on to transcribing, one slice a part, seconds kept', handed.status === 'transcribing' && JSON.stringify(rowOf(audio.transcriptId).parts) === '[{"seconds":600,"chunks":1,"done":false},{"seconds":120,"chunks":1,"done":false}]' && rowOf(audio.transcriptId).audio_seconds === 720)
check('chunk: refused once the upload has ended', await throwsLike(() => S.uploadChunk(me, { transcriptId: audio.transcriptId, part: 2, size: 10 }), refused(409, 'ended')))

const notAudio = await S.uploadStart(me, { meetingId: F.meeting, kind: 'audio' })
db.objects.set(`recordings/${F.firm}/${F.meeting}/${notAudio.transcriptId}/chunk-000-000`, enc('just some text, not audio'))
check('finish: audio whose first bytes are not audio is refused and removed', (await throwsLike(() => S.uploadFinish(me, { transcriptId: notAudio.transcriptId, parts: [{ seconds: 10 }] }), refused(400, 'unreadable'))) && rowOf(notAudio.transcriptId).status === 'cancelled' && objectsOf(notAudio.transcriptId).length === 0)

// A closed tab half-way through an upload.
const old = new Date(Date.now() - 20 * 60_000).toISOString()
db.table('meeting_transcripts').push({ id: 'eeeeeeee-0000-4000-8000-0000000000e1', firm_id: F.firm, student_id: F.student, meeting_id: F.meeting, source: 'upload_audio', status: 'uploading', parts: [], created_by: F.me, created_at: old })
db.objects.set(`recordings/${F.firm}/${F.meeting}/eeeeeeee-0000-4000-8000-0000000000e1/chunk-000-000`, new Uint8Array(4))
await transcriptsSweep(me)
check('sweep: an upload left half-way is cancelled and what arrived removed', rowOf('eeeeeeee-0000-4000-8000-0000000000e1').status === 'cancelled' && objectsOf('eeeeeeee-0000-4000-8000-0000000000e1').length === 0)

// A paste.
const paste = await S.transcriptPaste(me, { meetingId: F.pasted, text: 'Owen wants to visit Northgate in March.\u0007' })
const pasteRow = db.table('meeting_transcripts').find((r) => r.meeting_id === F.pasted && r.source === 'paste')
check('paste: kept as a ready paste transcript, cleaned, no segments', paste.status === 'ready' && pasteRow?.status === 'ready' && pasteRow.body === 'Owen wants to visit Northgate in March.' && pasteRow.parts == null)
check('paste: queued for automatic drafting (part 2)', pasteRow?.draft_status === 'queued')
check('paste: a second paste never replaces the meeting’s transcript', (await S.transcriptPaste(me, { meetingId: F.pasted, text: 'Later notes.' })).status === 'skipped' && db.table('meeting_transcripts').filter((r) => r.meeting_id === F.pasted && r.status === 'ready').length === 1)
check('paste: none for a family that opted out, or empty text', (await S.transcriptPaste(me, { meetingId: F.out, text: 'Notes' })).status === 'skipped' && (await S.transcriptPaste(me, { meetingId: F.bare, text: ' \u0000 ' })).status === 'skipped')
check('paste: another firm’s meeting is not found', await throwsLike(() => S.transcriptPaste(me, { meetingId: F.theirs, text: 'Notes' }), refused(404)))

// The switch off: nothing runs.
process.env.RECORDING = 'off'
check('off: start, chunk, finish and paste are refused', (await throwsLike(() => S.uploadStart(me, { meetingId: F.meeting, kind: 'audio' }), refused(409, 'recording_off'))) && (await throwsLike(() => S.uploadChunk(me, { transcriptId: audio.transcriptId, part: 0, size: 1 }), refused(409, 'recording_off'))) && (await throwsLike(() => S.uploadFinish(me, { transcriptId: audio.transcriptId }), refused(409, 'recording_off'))) && (await throwsLike(() => S.transcriptPaste(me, { meetingId: F.meeting, text: 'x' }), refused(409, 'recording_off'))))
process.env.RECORDING = 'on'

// ── Google Meet recordings (MEET_RECORDINGS): guidance only, nothing fetched ─

{
  const at = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime()
  const meet = { date: '2026-12-10', time: '16:00', durationMin: 45, videoLink: 'https://meet.google.com/abc-defg-hij', videoProvider: 'google_meet' }
  check('Meet: no row before the meeting starts', M.meetRecordingStage(meet, at('2026-12-10', '15:59'), true) === 'none')
  check('Meet: during the meeting, the row says it is saved after it ends', M.meetRecordingStage(meet, at('2026-12-10', '16:10'), true) === 'during')
  check('Meet: after it ends, "Get the Meet recording"', M.meetRecordingStage(meet, at('2026-12-10', '16:46'), true) === 'after' && M.meetRecordingStage(meet, at('2027-01-20', '09:00'), true) === 'after')
  check('Meet: a pasted Meet link counts; a Zoom or other link does not; no link does not', M.heldOnMeet({ videoLink: 'https://meet.google.com/abc-defg-hij', videoProvider: 'manual' }) && !M.heldOnMeet({ videoLink: 'https://example.zoom.us/j/123', videoProvider: 'zoom' }) && !M.heldOnMeet({ videoLink: 'https://meet.google.com.example.org/x' }) && !M.heldOnMeet({}))
  check('Meet: the switch off shows nothing', M.meetRecordingStage(meet, at('2026-12-10', '17:00'), false) === 'none')
  check('Meet: the steps send the counselor to Drive and to Add a recording, and say the video stays on the computer', M.MEET_RECORDING_STEPS.some((s) => s.includes('organizer')) && M.MEET_RECORDING_STEPS.some((s) => s.includes('Add the recording') && s.includes('never leaves your computer')) && M.MEET_DRIVE_URL.startsWith('https://drive.google.com/'))

  const saved = { recording: process.env.RECORDING, meet: process.env.MEET_RECORDINGS }
  delete process.env.MEET_RECORDINGS
  const off = await recStatus(me)
  process.env.MEET_RECORDINGS = 'on'
  const on = await recStatus(me)
  process.env.RECORDING = 'off'
  const recordingOff = await recStatus(me)
  process.env.RECORDING = saved.recording
  if (saved.meet === undefined) delete process.env.MEET_RECORDINGS
  else process.env.MEET_RECORDINGS = saved.meet
  check('MEET_RECORDINGS: off by default; on only with RECORDING on too', off.meet === false && on.meet === true && recordingOff.meet === false && recordingOff.on === false)
}

check('no log line holds a name, a file name, a path, text or a token', !lines.some((l) => /Nora|Owen|Pellwood|Thistle|Northgate|call\.vtt|chunk-|fake-upload-token|Welcome/.test(l) || l.includes(F.meeting)), lines.find((l) => /Owen|chunk-|vtt|token/.test(l)) ?? '')

print(failed === 0 ? `\nAll ${count} upload checks passed.` : `\n${failed} of ${count} upload checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
