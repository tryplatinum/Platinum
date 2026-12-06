// Offline checks for the transcription service (server/transcribe/). No keys
// and no network: Groq is a stand-in fetch (or the invented transcriber in
// server/transcribe/fake.ts), and Supabase is the in-memory stand-in. Any
// request to a real address fails the run. Every person here is invented.
//
//   node --import tsx scripts/test-transcribe.ts     (also part of npm run test:notes)

import { deflateRawSync } from 'node:zlib'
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
process.env.GROQ_API_KEY = 'gsk_test_not_a_key'
for (const name of ['GROQ_FAKE', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV', 'PLATINUM_DEV_SERVER']) delete process.env[name]

// Every log line, kept to check what it holds.
const lines: string[] = []
const print = console.log.bind(console)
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

const { whisperPrompt, promptScript, promptTokens, PROMPT_TOKENS, SENTENCE } = await import('../server/transcribe/prompt.js')
const { fromAudio, fromPaste, fromTranscriptFile, cuesToSegments, NormalizeError, SHORTENED_MARK } = await import('../server/transcribe/normalize.js')
const { transcribe, sniffAudio, TranscribeError, GROQ_REQUEST_BYTES, GROQ_MODEL, groqFakeMode } = await import('../server/transcribe/groq.js')
const { FAKE_LINES } = await import('../server/transcribe/fake.js')
const { transcribeNextPart, cancelTranscript, TranscriptJobError, vocabularyFor } = await import('../server/transcribe/job.js')
const { sweepRecordings, removeFirmRecordings, chunkPath, FAILED_AUDIO_KEEP_MS } = await import('../server/transcribe/audio.js')
const { MissingSetting } = await import('../server/env.js')
const { serviceClient } = await import('../server/supabase.js')
const { TRANSCRIPT_BODY_MAX } = await import('../shared/transcripts.js')

const throwsLike = async (fn: () => Promise<unknown> | unknown, test: (e: unknown) => boolean) => {
  try {
    await fn()
    return false
  } catch (error) {
    return test(error)
  }
}

// ── The prompt ──────────────────────────────────────────────────────────────

const vocab = {
  studentLanguage: 'en' as const,
  parentLanguages: ['zh-Hant' as const],
  studentNames: ['Kevin Lau', '劉凱文'],
  parentNames: ['Grace Lau', '劉美華'],
  counselorName: 'Dana Whitfield',
  school: 'Fernhill Academy',
  colleges: ['Northgate College', 'Lakemont University'],
}
const prompt = whisperPrompt(vocab)
check('the prompt opens with the Traditional sentence for an English student and a zh-Hant parent', prompt.startsWith(SENTENCE.hant), prompt)
check('…and lists the student in both scripts, the parent, the counselor, the school and the colleges', ['Kevin Lau', '劉凱文', 'Grace Lau', '劉美華', 'Dana Whitfield', 'Fernhill Academy', 'Northgate College', 'Lakemont University'].every((t) => prompt.includes(t)), prompt)
check('Simplified when the student reads Simplified', promptScript('zh-Hans', ['zh-Hant']) === 'hans')
check('Simplified when every Chinese-reading parent reads Simplified', promptScript('en', ['en', 'zh-Hans']) === 'hans')
check('Traditional when the parents are mixed, or none reads Chinese', promptScript('en', ['zh-Hans', 'zh-Hant']) === 'hant' && promptScript('en', ['en']) === 'hant' && promptScript('en', []) === 'hant')
check('Traditional for a zh-Hant student even with zh-Hans parents', promptScript('zh-Hant', ['zh-Hans']) === 'hant')
const long = whisperPrompt({ ...vocab, colleges: Array.from({ length: 200 }, (_, i) => `Invented College Number ${i}`) })
check('a long list is cut to the token budget, from the end, keeping the sentence', promptTokens(long) <= PROMPT_TOKENS && long.startsWith(SENTENCE.hant) && long.includes('Kevin Lau') && !long.includes('Number 199'), promptTokens(long))
const many = whisperPrompt({ ...vocab, studentNames: Array.from({ length: 80 }, (_, i) => `劉凱文${i}`) })
check('Chinese names count three tokens a character and still fit', promptTokens(many) <= PROMPT_TOKENS, promptTokens(many))
const odd = whisperPrompt({ ...vocab, studentNames: ['Kevin\nLau', 'see https://example.test/x', 'x'.repeat(80)], colleges: ['Kevin Lau'] })
check('a term is one line, links and over-long terms are dropped, repeats once', odd.includes('Kevin Lau') && !odd.includes('http') && !odd.includes('x'.repeat(80)) && odd.split('Kevin Lau').length === 2, odd)

// ── Normalize ──────────────────────────────────────────────────────────────

const enc = (text: string) => new TextEncoder().encode(text)
const vtt = fromTranscriptFile('meeting.vtt', enc('WEBVTT\n\n00:00:01.000 --> 00:00:04.500\n<v Dana Whitfield>Hello Kevin.</v>\n\n00:01:02.250 --> 00:01:05.000\nKevin: Hi, <b>thanks</b>.\n'))
check('.vtt: cues become segments with their times', vtt.segments.length === 2 && vtt.segments[0].start === 1 && vtt.segments[0].end === 4.5 && vtt.segments[1].start === 62.25, vtt.segments)
check('…speakers from a voice tag and a "Name:" prefix, tags dropped', vtt.segments[0].speaker === 'Dana Whitfield' && vtt.segments[1].speaker === 'Kevin' && vtt.segments[1].text === 'Hi, thanks.', vtt.segments)
check('…text is one line a segment with the speaker, seconds the last end', vtt.text === 'Dana Whitfield: Hello Kevin.\nKevin: Hi, thanks.' && vtt.seconds === 65, vtt)
const srt = fromTranscriptFile('m.srt', enc('1\r\n00:00:00,500 --> 00:00:02,000\r\nFirst line\r\nsecond line\r\n\r\n2\r\n01:00:00,000 --> 01:00:03,000\r\nLater.\r\n'))
check('.srt: comma times, numbers not text, lines joined', srt.segments.length === 2 && srt.segments[0].start === 0.5 && srt.segments[0].text === 'First line second line' && srt.segments[1].start === 3600, srt.segments)
const txt = fromTranscriptFile('notes.txt', enc('Line one\u0007\r\nLine two\u0001x'))
check('.txt: as is, without control characters, no segments', txt.text === 'Line one\nLine twox' && txt.segments.length === 0 && txt.seconds === null, txt)
check('…and a .txt with a NUL byte (not text) is refused', await throwsLike(() => fromTranscriptFile('a.txt', enc('a\u0000b')), (e) => e instanceof NormalizeError))

function storedZip(name: string, data: Uint8Array, method: 0 | 8 = 8): Uint8Array {
  const body = method === 8 ? deflateRawSync(data) : Buffer.from(data)
  const n = Buffer.from(name)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(method, 8)
  local.writeUInt32LE(body.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(n.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(method, 10)
  central.writeUInt32LE(body.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(n.length, 28)
  central.writeUInt32LE(0, 42)
  const centralAt = 30 + n.length + body.length
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(46 + n.length, 12)
  end.writeUInt32LE(centralAt, 16)
  return new Uint8Array(Buffer.concat([local, n, body, central, n, end]))
}
const longParagraph = 'Essay timeline. '.repeat(600)
const docx = fromTranscriptFile('meeting.docx', storedZip('word/document.xml', enc(`<w:document><w:body><w:p><w:r><w:t>Dana: Welcome &amp; hello.</w:t></w:r></w:p><w:p><w:r><w:t>${longParagraph}</w:t></w:r></w:p></w:body></w:document>`)))
check('.docx: the whole text, a paragraph a line (past the 4,000 characters sorting reads)', docx.text.startsWith('Dana: Welcome & hello.\n') && docx.text.length > 9_000, docx.text.length)
check('a zip named .txt, a text file named .docx, and other names are refused', (await throwsLike(() => fromTranscriptFile('a.txt', storedZip('x', enc('x'))), (e) => e instanceof NormalizeError)) && (await throwsLike(() => fromTranscriptFile('a.docx', enc('hello')), (e) => e instanceof NormalizeError)) && (await throwsLike(() => fromTranscriptFile('a.pdf', enc('%PDF')), (e) => e instanceof NormalizeError)))
check('a .vtt with no timed cues is refused', await throwsLike(() => fromTranscriptFile('a.vtt', enc('WEBVTT\n\nno times')), (e) => e instanceof NormalizeError && e.code === 'unreadable'))
check('a transcript file over 2 MB is refused', await throwsLike(() => fromTranscriptFile('a.txt', new Uint8Array(2 * 1024 * 1024 + 1).fill(65)), (e) => e instanceof NormalizeError && e.code === 'too_large'))
const capped = fromPaste('a'.repeat(TRANSCRIPT_BODY_MAX + 50))
check('text over 400,000 characters is cut, ending with the mark', capped.text.length === TRANSCRIPT_BODY_MAX && capped.text.endsWith(SHORTENED_MARK.trim()))
check('a paste is text only, NFC', fromPaste('Café notes').text === 'Café notes' && fromPaste('x').segments.length === 0)
check('cues without an arrow line are skipped', cuesToSegments('1\nno times here').length === 0)
const heard = fromAudio({ text: 'ignored', segments: [{ start: 3, end: 1, speaker: null, text: '  spaced   out ' }, { start: 4, end: 5, speaker: null, text: '   ' }], language: 'EN', seconds: null })
check('audio: segments cleaned (end never before start, empty dropped), language lower case, seconds from the last end', heard.segments.length === 1 && heard.segments[0].end === 3 && heard.text === 'spaced out' && heard.language === 'en' && heard.seconds === 3, heard)

// ── The audio's type ────────────────────────────────────────────────────────

const WEBM = [0x1a, 0x45, 0xdf, 0xa3]
const head = (...bytes: number[]) => new Uint8Array([...bytes, ...new Array(16).fill(0)])
check('first bytes: WebM, Ogg, MP4/M4A, WAV, MP3 (ID3 and frame sync)', sniffAudio(head(...WEBM)) === 'audio/webm' && sniffAudio(head(0x4f, 0x67, 0x67, 0x53)) === 'audio/ogg' && sniffAudio(head(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70)) === 'audio/mp4' && sniffAudio(head(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45)) === 'audio/wav' && sniffAudio(head(0x49, 0x44, 0x33)) === 'audio/mpeg' && sniffAudio(head(0xff, 0xfb)) === 'audio/mpeg')
check('…and a PDF or text is not audio', sniffAudio(enc('%PDF-1.7')) === undefined && sniffAudio(enc('hello world')) === undefined)

// ── Groq ───────────────────────────────────────────────────────────────────

interface Sent { url: string; form: FormData; auth: string | null }
function groqStub(answers: (Response | (() => Response))[]): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = []
  return {
    sent,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), form: init?.body as FormData, auth: new Headers(init?.headers).get('authorization') })
      const next = answers.shift()
      if (!next) throw new Error('no more answers')
      return typeof next === 'function' ? next() : next
    }) as typeof fetch,
  }
}
const answer = (text: string, segments: [number, number, string][], extra: Record<string, unknown> = {}) => new Response(JSON.stringify({ text, language: 'english', duration: segments.at(-1)?.[1] ?? 0, segments: segments.map(([start, end, t], id) => ({ id, start, end, text: t })), ...extra }), { status: 200 })
const audio = (size = 1000) => {
  const bytes = new Uint8Array(size)
  bytes.set(WEBM)
  return bytes
}
const waits: number[] = []
const sleep = async (ms: number) => void waits.push(ms)

{
  const stub = groqStub([answer('one', [[0, 4, ' Part one.']]), answer('two', [[0, 3, ' Part two.'], [3, 7, ' 下週見。']])])
  const merged = await transcribe([{ bytes: audio(), mime: 'audio/webm', seconds: 600 }, { bytes: audio(), mime: 'audio/webm', seconds: 300 }], { prompt: 'Mixed', fetch: stub.fetch, sleep })
  check('two parts are two requests, merged in order', stub.sent.length === 2 && merged.segments.length === 3 && merged.text === 'Part one.\nPart two.\n下週見。', merged)
  check('…the second part’s times move on by the first part’s measured seconds', merged.segments[1].start === 600 && merged.segments[2].end === 607 && merged.seconds === 900, merged.segments)
  check('…language as a short code', merged.language === 'en', merged.language)
  const form = stub.sent[0].form
  check('each request: the model, verbose_json, segment times, temperature 0, the prompt and the key', stub.sent[0].url.endsWith('/openai/v1/audio/transcriptions') && form.get('model') === GROQ_MODEL && form.get('response_format') === 'verbose_json' && form.get('timestamp_granularities[]') === 'segment' && form.get('temperature') === '0' && form.get('prompt') === 'Mixed' && stub.sent[0].auth === 'Bearer gsk_test_not_a_key' && form.get('file') instanceof Blob)
  check('…no language is sent unless asked (a mixed meeting is not forced into one)', form.get('language') === null)
}
{
  const stub = groqStub([answer('x', [[0, 2, ' A.']]), answer('y', [[0, 2, ' B.']])])
  const merged = await transcribe([{ bytes: audio(), mime: 'audio/webm' }, { bytes: audio(), mime: 'audio/webm' }], { fetch: stub.fetch, sleep })
  check('without measured seconds, Groq’s duration moves the next part on', merged.segments[1].start === 2, merged.segments)
}
{
  waits.length = 0
  const stub = groqStub([new Response('{}', { status: 429, headers: { 'retry-after': '2' } }), new Response('{}', { status: 503 }), answer('ok', [[0, 1, ' Fine.']])])
  const ok = await transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: stub.fetch, sleep })
  check('a 429 and a 5xx are tried again (two retries), honouring retry-after', ok.text === 'Fine.' && stub.sent.length === 3 && waits[0] === 2000 && waits[1] === 3000, waits)
}
{
  const stub = groqStub([new Response('{}', { status: 429 }), new Response('{}', { status: 429 }), new Response('{}', { status: 429, headers: { 'retry-after': '30' } })])
  check('three 429s end as rate_limited (kept for later), with the wait', await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: stub.fetch, sleep }), (e) => e instanceof TranscribeError && e.code === 'rate_limited' && e.retryAfter === 30))
  const longWait = groqStub([new Response('{}', { status: 429, headers: { 'retry-after': '120' } })])
  check('a retry-after longer than the route can wait is not waited for', (await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: longWait.fetch, sleep }), (e) => e instanceof TranscribeError && e.code === 'rate_limited')) && longWait.sent.length === 1)
  const broken = groqStub([new Response('{}', { status: 500 }), new Response('{}', { status: 502 }), new Response('{}', { status: 500 })])
  check('three 5xx end as groq_failed', await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: broken.fetch, sleep }), (e) => e instanceof TranscribeError && e.code === 'groq_failed'))
  const refused = groqStub([new Response('{"error":{"message":"bad"}}', { status: 400 })])
  check('a 400 is not tried again', (await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: refused.fetch, sleep }), (e) => e instanceof TranscribeError && e.code === 'groq_failed')) && refused.sent.length === 1)
  const timeout = groqStub([() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }) }])
  check('a timed-out call is not tried again', (await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: timeout.fetch, sleep }), (e) => e instanceof TranscribeError && e.code === 'timeout')) && timeout.sent.length === 1)
  const none = groqStub([])
  check('a part over 24 MB is refused before anything is sent', (await throwsLike(() => transcribe({ bytes: new Uint8Array(GROQ_REQUEST_BYTES + 1), mime: 'audio/webm' }, { fetch: none.fetch }), (e) => e instanceof TranscribeError && e.code === 'too_large')) && none.sent.length === 0)
  check('no parts, or an empty part, is no_audio', (await throwsLike(() => transcribe([], { fetch: none.fetch }), (e) => e instanceof TranscribeError && e.code === 'no_audio')) && (await throwsLike(() => transcribe({ bytes: new Uint8Array(0), mime: 'audio/webm' }, { fetch: none.fetch }), (e) => e instanceof TranscribeError && e.code === 'no_audio')))
  delete process.env.GROQ_API_KEY
  check('without GROQ_API_KEY the server says which setting is missing', await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }, { fetch: none.fetch }), (e) => e instanceof MissingSetting && e.names.includes('GROQ_API_KEY')))
  process.env.GROQ_FAKE = '1'
  check('GROQ_FAKE=1 outside the dev server refuses to run', await throwsLike(() => transcribe({ bytes: audio(), mime: 'audio/webm' }), () => true))
  process.env.PLATINUM_DEV_SERVER = '1'
  const fake = await transcribe({ bytes: audio(40_000), mime: 'audio/webm' })
  check('under npm run dev the invented transcriber answers like Groq, with no key', groqFakeMode() && fake.text.includes(FAKE_LINES[0]) && fake.segments.length === 2 && fake.seconds === 10, fake)
  delete process.env.GROQ_FAKE
  delete process.env.PLATINUM_DEV_SERVER
  process.env.GROQ_API_KEY = 'gsk_test_not_a_key'
}

// ── The job ─────────────────────────────────────────────────────────────────

const FIRM = '11111111-1111-4111-8111-111111111111'
const OTHER_FIRM = '99999999-9999-4999-8999-999999999999'
const STUDENT = '22222222-2222-4222-8222-222222222222'
const MEETING = '33333333-3333-4333-8333-333333333333'
const COUNSELOR = '44444444-4444-4444-8444-444444444444'
const service = serviceClient()

db.table('students').push({ id: STUDENT, firm_id: FIRM, first_name: 'Kevin', last_name: 'Lau', local_name: '劉凱文', language: 'en', school: 'Fernhill Academy', counselor_notes: 'PRIVATE NOTE never in a prompt', recording_consent_at: '2026-12-01T00:00:00Z', recording_consent_method: 'written', recording_opt_out: false })
db.table('parents').push({ id: 'p1', firm_id: FIRM, student_id: STUDENT, name: 'Grace Lau', local_name: '劉美華', language: 'zh-Hant', note: 'PRIVATE PARENT NOTE' })
db.table('colleges').push({ id: 'c1', firm_id: FIRM, student_id: STUDENT, name: 'Northgate College', seq: 1, note: 'PRIVATE COLLEGE NOTE' })
db.table('firm_members').push({ id: 'm1', firm_id: FIRM, user_id: COUNSELOR, display_name: 'Dana Whitfield', role: 'owner' })

const v = await vocabularyFor(service, FIRM, STUDENT, COUNSELOR)
const meetingPrompt = whisperPrompt(v)
check('the meeting’s prompt holds its names, school and colleges, and no note of any kind', ['Kevin Lau', '劉凱文', 'Grace Lau', '劉美華', 'Dana Whitfield', 'Fernhill Academy', 'Northgate College'].every((t) => meetingPrompt.includes(t)) && !meetingPrompt.includes('PRIVATE'), meetingPrompt)

let readyCalls = 0
db.rpc('ready_transcript', (args) => {
  readyCalls++
  const row = db.table('meeting_transcripts').find((r) => r.id === args.p_transcript)
  if (!row) throw { code: 'P0002', message: 'That transcript is not there.' }
  for (const other of db.table('meeting_transcripts')) if (other.firm_id === row.firm_id && other.meeting_id === row.meeting_id && other.status === 'ready' && other.id !== row.id) other.status = 'replaced'
  Object.assign(row, { status: 'ready', body: args.p_body, segments: args.p_segments, language: args.p_language, audio_seconds: args.p_seconds, ready_at: new Date().toISOString(), failed_at: null, error_code: null })
  return row.ready_at
})

let n = 0
function makeRow(parts: { seconds: number; chunks: number; done: boolean }[], extra: Record<string, unknown> = {}): { id: string; firm_id: string; meeting_id: string } {
  const id = `55555555-5555-4555-8555-${String(++n).padStart(12, '0')}`
  const row = { id, firm_id: FIRM, student_id: STUDENT, meeting_id: MEETING, source: 'recorder', status: 'transcribing', capture: 'mic', parts, segments: null, language: null, created_by: COUNSELOR, failed_at: null, error_code: null, ...extra }
  db.table('meeting_transcripts').push(row)
  for (const [p, part] of parts.entries()) for (let s = 0; s < part.chunks; s++) db.objects.set(`recordings/${chunkPath(row, p, s)}`, s === 0 ? audio(500) : new Uint8Array(500).fill(7))
  return row
}
const rowOf = (id: string) => db.table('meeting_transcripts').find((r) => r.id === id)!
const audioOf = (row: { id: string }) => [...db.objects.keys()].filter((k) => k.includes(`/${row.id}/`))

{
  const row = makeRow([{ seconds: 600, chunks: 2, done: false }, { seconds: 300, chunks: 1, done: false }])
  const sizes: number[] = []
  const prompts: unknown[] = []
  const stub = groqStub([answer('a', [[0, 5, ' Welcome back.']]), answer('b', [[1, 4, ' See you next week.']])])
  const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const file = (init?.body as FormData).get('file') as Blob
    sizes.push(file.size)
    prompts.push((init?.body as FormData).get('prompt'))
    return stub.fetch(input, init)
  }) as typeof fetch
  const first = await transcribeNextPart(service, FIRM, row.id, { fetch: spy, sleep })
  check('the first call does one part (its slices joined into one request) and stays transcribing', first.status === 'transcribing' && first.done === 1 && first.total === 2 && sizes[0] === 1000 && rowOf(row.id).status === 'transcribing', first)
  check('…with the meeting’s prompt', typeof prompts[0] === 'string' && (prompts[0] as string).includes('Kevin Lau'))
  check('…and keeps the audio until the transcript is saved', audioOf(row).length === 3)
  const second = await transcribeNextPart(service, FIRM, row.id, { fetch: spy, sleep })
  const saved = rowOf(row.id)
  const segs = saved.segments as { start: number; text: string }[]
  check('the last part makes it ready through ready_transcript, times merged across parts', second.status === 'ready' && saved.status === 'ready' && readyCalls === 1 && segs.length === 2 && segs[1].start === 601 && saved.body === 'Welcome back.\nSee you next week.' && saved.audio_seconds === 900, saved)
  check('…and its audio is removed at once, the row marked as holding none', audioOf(row).length === 0 && saved.parts === null)
  const again = await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([]).fetch })
  check('a call on a ready transcript sends nothing', again.status === 'ready')
}
{
  // Another caller already saved this part's segments, then this call does the same part again.
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }, { seconds: 600, chunks: 1, done: false }], { segments: [{ start: 1, end: 2, speaker: null, text: 'Draft.' }] })
  await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([answer('a', [[0, 5, ' First.']])]).fetch, sleep })
  const segs = rowOf(row.id).segments as { text: string }[]
  check('a part done twice replaces its own segments rather than adding them again', segs.length === 1 && segs[0].text === 'First.', segs)
}
{
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }])
  check('another firm cannot reach the transcript', await throwsLike(() => transcribeNextPart(service, OTHER_FIRM, row.id, { fetch: groqStub([]).fetch }), (e) => e instanceof TranscriptJobError && e.status === 404))
  process.env.RECORDING = 'off'
  check('with RECORDING not exactly on, nothing runs', await throwsLike(() => transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([]).fetch }), (e) => e instanceof TranscriptJobError && e.status === 403))
  process.env.RECORDING = 'on'
}
{
  const student = db.table('students')[0]
  student.recording_opt_out = true
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }])
  const stub = groqStub([])
  const result = await transcribeNextPart(service, FIRM, row.id, { fetch: stub.fetch })
  check('without consent (an opt-out) nothing is sent; the row fails with consent and the audio goes at once', result.status === 'failed' && rowOf(row.id).error_code === 'consent' && stub.sent.length === 0 && audioOf(row).length === 0, result)
  student.recording_opt_out = false
}
let failedRow: { id: string; firm_id: string; meeting_id: string }
{
  failedRow = makeRow([{ seconds: 600, chunks: 1, done: false }])
  const result = await transcribeNextPart(service, FIRM, failedRow.id, { fetch: groqStub([new Response('{}', { status: 500 }), new Response('{}', { status: 500 }), new Response('{}', { status: 500 })]).fetch, sleep })
  const saved = rowOf(failedRow.id)
  check('a final failure marks it failed with failed_at and groq_failed, and keeps the audio for a retry', result.status === 'failed' && saved.status === 'failed' && typeof saved.failed_at === 'string' && saved.error_code === 'groq_failed' && audioOf(failedRow).length === 1, saved)
}
{
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }])
  const result = await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([new Response('{}', { status: 429, headers: { 'retry-after': '60' } })]).fetch, sleep })
  check('Groq busy is not a failure: the row stays transcribing with the wait', result.status === 'transcribing' && result.retryAfter === 60 && rowOf(row.id).status === 'transcribing' && audioOf(row).length === 1, result)
  await cancelTranscript(service, FIRM, row.id)
  check('cancelling marks it cancelled and removes its audio', rowOf(row.id).status === 'cancelled' && audioOf(row).length === 0 && rowOf(row.id).parts === null)
}
{
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }])
  db.objects.set(`recordings/${chunkPath(row, 0, 0)}`, enc('%PDF-1.7 not audio'))
  const result = await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([]).fetch })
  check('a part that is not audio by its first bytes fails unreadable, nothing sent', result.status === 'failed' && rowOf(row.id).error_code === 'unreadable', result)
}
{
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }])
  db.objects.delete(`recordings/${chunkPath(row, 0, 0)}`)
  const result = await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([]).fetch })
  check('a transcript whose audio never arrived fails no_audio', result.status === 'failed' && rowOf(row.id).error_code === 'no_audio', result)
}
{
  const row = makeRow([{ seconds: 600, chunks: 1, done: false }], { source: 'upload_text' })
  check('a text source is not sent to Groq', await throwsLike(() => transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([]).fetch }), (e) => e instanceof TranscriptJobError))
}
{
  // An older ready transcript of the same meeting is marked replaced.
  const older = makeRow([], { status: 'ready', body: 'old', parts: null })
  const row = makeRow([{ seconds: 60, chunks: 1, done: false }])
  await transcribeNextPart(service, FIRM, row.id, { fetch: groqStub([answer('n', [[0, 2, ' New.']])]).fetch, sleep })
  check('a newer ready transcript marks the older one replaced', rowOf(older.id).status === 'replaced' && rowOf(row.id).status === 'ready')
}

// ── The sweep ───────────────────────────────────────────────────────────────

{
  check('the sweep keeps a failure’s audio for 24 hours', (await sweepRecordings(service, FIRM)) >= 0 && audioOf(failedRow).length === 1)
  const later = new Date(Date.now() + FAILED_AUDIO_KEEP_MS + 60_000)
  await sweepRecordings(service, FIRM, later)
  check('…and removes it after, marking the row as holding none', audioOf(failedRow).length === 0 && rowOf(failedRow.id).parts === null)

  // A ready row whose audio removal failed earlier still holds audio: the sweep finishes it.
  const leftover = makeRow([{ seconds: 60, chunks: 1, done: true }], { status: 'ready', body: 'x' })
  // A row deleted with its student: the database left a note.
  const gone = { id: '66666666-6666-4666-8666-666666666666', firm_id: FIRM, meeting_id: MEETING }
  db.objects.set(`recordings/${chunkPath(gone, 0, 0)}`, audio())
  db.objects.set(`recordings/${chunkPath(gone, 1, 4)}`, audio())
  db.table('recordings_to_remove').push({ id: 1, firm_id: FIRM, prefix: `${FIRM}/${MEETING}/${gone.id}/` })
  // Another firm's note, and its audio: never this firm's sweep.
  const theirs = { id: '77777777-7777-4777-8777-777777777777', firm_id: OTHER_FIRM, meeting_id: MEETING }
  db.objects.set(`recordings/${chunkPath(theirs, 0, 0)}`, audio())
  db.table('recordings_to_remove').push({ id: 2, firm_id: OTHER_FIRM, prefix: `${OTHER_FIRM}/${MEETING}/${theirs.id}/` })
  // A note whose row is still there (a live recording) is forgotten, its audio kept.
  const live = makeRow([], { status: 'recording', parts: [] })
  db.objects.set(`recordings/${chunkPath(live, 0, 0)}`, audio())
  db.table('recordings_to_remove').push({ id: 3, firm_id: FIRM, prefix: `${FIRM}/${MEETING}/${live.id}/` })

  await sweepRecordings(service, FIRM)
  check('the sweep removes audio of a ready row that still held some', audioOf(leftover).length === 0 && rowOf(leftover.id).parts === null)
  check('…and audio whose row is gone (every part), forgetting the note', audioOf(gone).length === 0 && !db.table('recordings_to_remove').some((r) => r.id === 1))
  check('…never another firm’s', audioOf(theirs).length === 1 && db.table('recordings_to_remove').some((r) => r.id === 2))
  check('…and never audio of a row still there and recording', audioOf(live).length === 1 && !db.table('recordings_to_remove').some((r) => r.id === 3))

  const removed = await removeFirmRecordings(service, FIRM)
  check('deleting the firm removes its whole recordings folder, and only its own', removed >= 1 && [...db.objects.keys()].filter((k) => k.startsWith(`recordings/${FIRM}/`)).length === 0 && audioOf(theirs).length === 1)
}

{
  check('chunk paths are firm/meeting/transcript/chunk-PPP-NNN', chunkPath({ firm_id: 'f', meeting_id: 'm', id: 't' }, 2, 7) === 'f/m/t/chunk-002-007' && (await throwsLike(() => chunkPath({ firm_id: 'f', meeting_id: 'm', id: 't' }, -1, 0), () => true)))
}

// ── What the log holds ──────────────────────────────────────────────────────

const logged = lines.join('\n')
const secrets = ['Kevin', 'Lau', '劉', 'Grace', 'Dana', 'Fernhill', 'Northgate', 'Welcome back', 'See you next week', 'Mixed English', 'gsk_test', 'chunk-', MEETING]
check('no log line holds a name, transcript words, the prompt, the key or a path', secrets.every((s) => !logged.includes(s)), secrets.filter((s) => logged.includes(s)))
check('…and the work did log (a refusal, a retry, a ready transcript)', logged.includes('transcript ready') && logged.includes('transcription will be tried again'))

print(failed === 0 ? `\nAll ${count} transcription checks passed.` : `\n${failed} of ${count} transcription checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
