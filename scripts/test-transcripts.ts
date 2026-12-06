// Offline checks for meeting transcripts through the front door (phase 9 of
// transcripts, part 1). The pieces each have their own script:
//   scripts/test-transcribe.ts        Groq client and fake, prompt, normalize, job, audio cleanup, sweep
//   scripts/test-recorder.ts          recorder decisions, rec_* actions, delete, Activity line, the views
//   scripts/test-uploads.ts           upload_* and paste, file kinds and sizes, WAV parts, Meet guidance
//   scripts/test-zoom-recordings.ts   Zoom cloud recordings
//   scripts/test-export.ts, test-integrity.ts, test-consent-db.ts, test-access.ts,
//   test-isolation-offline.ts         export, deletion, row level security, isolation
// This one drives every transcript action through POST /api/documents itself
// (sign-in, the strict schemas, the body caps, RECORDING off), runs a whole
// recording from start to ready transcript through the route, and checks from
// the source that the assistant, the student side and the senders do not reach
// transcripts. No keys and no network: Supabase is the in-memory stand-in,
// Groq the invented one in server/transcribe/fake.ts. Every person is invented.
//
//   node --import tsx scripts/test-transcripts.ts     (also part of npm run test:notes)

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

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
process.env.PLATINUM_DEV_SERVER = '1'
process.env.GROQ_FAKE = '1'
for (const name of ['VERCEL', 'VERCEL_ENV', 'NODE_ENV', 'GROQ_API_KEY', 'ZOOM_RECORDINGS', 'MEET_RECORDINGS']) delete process.env[name]

const print = console.log.bind(console)
const lines: string[] = []
for (const method of ['info', 'warn', 'error', 'debug'] as const) console[method] = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
console.log = (...args: unknown[]) => {
  const text = args.map(String).join(' ')
  if (text.startsWith('{')) lines.push(text)
  else print(text)
}

const db = fakeSupabase()
const outside: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  const origin = new URL(input instanceof Request ? input.url : String(input)).origin
  outside.push(origin)
  throw new Error(`An offline test tried to reach ${origin}`)
}) as typeof fetch

const { POST } = await import('../api/documents.js')
const { FAKE_LINES } = await import('../server/transcribe/fake.js')
const { MAX_TEXT_CHARS } = await import('../shared/constants.js')
const { limiter } = await import('../server/rateLimit.js')

// ── The firm, invented ──────────────────────────────────────────────────────

const F = {
  firm: 'aaaaaaaa-0000-4000-8000-000000000001',
  other: 'aaaaaaaa-0000-4000-8000-000000000002',
  owner: 'aaaaaaaa-0000-4000-8000-0000000000a1',
  counselor: 'aaaaaaaa-0000-4000-8000-0000000000a2',
  theirOwner: 'aaaaaaaa-0000-4000-8000-0000000000a3',
  studentUser: 'aaaaaaaa-0000-4000-8000-0000000000a4',
  consented: 'aaaaaaaa-0000-4000-8000-0000000000b1',
  noConsent: 'aaaaaaaa-0000-4000-8000-0000000000b2',
  optedOut: 'aaaaaaaa-0000-4000-8000-0000000000b3',
  theirStudent: 'aaaaaaaa-0000-4000-8000-0000000000b4',
  meeting: 'aaaaaaaa-0000-4000-8000-0000000000c1',
  bare: 'aaaaaaaa-0000-4000-8000-0000000000c2',
  out: 'aaaaaaaa-0000-4000-8000-0000000000c3',
  theirs: 'aaaaaaaa-0000-4000-8000-0000000000c4',
  unknown: 'aaaaaaaa-0000-4000-8000-0000000000f9',
}
db.table('firms').push({ id: F.firm, name: 'Larkspur College Advising', time_zone: 'UTC' }, { id: F.other, name: 'Elsewhere Advising', time_zone: 'UTC' })
db.table('firm_members').push(
  { firm_id: F.firm, user_id: F.owner, role: 'owner', display_name: 'Wren Ashdown' },
  { firm_id: F.firm, user_id: F.counselor, role: 'counselor', display_name: 'Julian Merrow' },
  { firm_id: F.other, user_id: F.theirOwner, role: 'owner', display_name: 'Odile Fenwick' },
)
db.users.set('owner-token', F.owner)
db.users.set('counselor-token', F.counselor)
db.users.set('their-token', F.theirOwner)
// A signed-in student (the student platform): a user of no firm.
db.users.set('student-token', F.studentUser)
db.table('students').push(
  { id: F.consented, firm_id: F.firm, first_name: 'Kestrel', last_name: 'Vanterpool', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'verbal', recording_opt_out: false },
  { id: F.noConsent, firm_id: F.firm, first_name: 'Bram', last_name: 'Ellery', recording_consent_at: null, recording_consent_method: null, recording_opt_out: false },
  { id: F.optedOut, firm_id: F.firm, first_name: 'Sable', last_name: 'Quenby', recording_consent_at: null, recording_consent_method: null, recording_opt_out: true },
  { id: F.theirStudent, firm_id: F.other, first_name: 'Tamsin', last_name: 'Holloway', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'written', recording_opt_out: false },
)
db.table('meetings').push(
  { id: F.meeting, firm_id: F.firm, student_id: F.consented, title: 'Essay review', date: '2026-12-04', time: '16:00', duration_min: 45, status: 'scheduled' },
  { id: F.bare, firm_id: F.firm, student_id: F.noConsent, title: 'Check-in', date: '2026-12-04', time: '17:00', duration_min: 30, status: 'scheduled' },
  { id: F.out, firm_id: F.firm, student_id: F.optedOut, title: 'Check-in', date: '2026-12-04', time: '18:00', duration_min: 30, status: 'scheduled' },
  { id: F.theirs, firm_id: F.other, student_id: F.theirStudent, title: 'Essay review', date: '2026-12-04', time: '16:00', duration_min: 45, status: 'scheduled' },
)
db.rpc('ready_transcript', (args) => {
  const row = db.table('meeting_transcripts').find((r) => r.id === args.p_transcript)
  if (!row) throw { code: 'P0002', message: 'That transcript is not there.' }
  for (const other of db.table('meeting_transcripts')) if (other.firm_id === row.firm_id && other.meeting_id === row.meeting_id && other.status === 'ready' && other.id !== row.id) other.status = 'replaced'
  Object.assign(row, { status: 'ready', body: args.p_body, segments: args.p_segments, language: args.p_language, audio_seconds: args.p_seconds, ready_at: new Date().toISOString() })
  return row.ready_at
})

let posts = 1
type Answer = { status: number; json: { ok?: boolean; code?: string; message?: string; data?: Record<string, unknown> } }
async function send(body: string, token: string | null = 'counselor-token', method = 'POST'): Promise<Answer> {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-forwarded-for': `10.7.${Math.floor(posts / 250)}.${posts++ % 250}` }
  if (token) headers.authorization = `Bearer ${token}`
  const response = await POST(new Request('http://localhost/api/documents', { method, headers, body: method === 'GET' ? undefined : body }))
  return { status: response.status, json: (await response.json().catch(() => ({}))) as Answer['json'] }
}
// The per-person limits are checked by test-front-door.ts; here each section starts afresh.
const post = (action: string, extra: Record<string, unknown> = {}, token: string | null = 'counselor-token') => send(JSON.stringify({ action, ...extra }), token)
const rowOf = (id: string) => db.table('meeting_transcripts').find((r) => r.id === id)
const objectsOf = (id: string) => [...db.objects.keys()].filter((k) => k.includes(id))

// One valid body for every transcript action (ids need not exist: the front door comes first).
const VALID: Record<string, Record<string, unknown>> = {
  rec_status: {},
  rec_auto: { on: false },
  rec_start: { meetingId: F.meeting, capture: 'mic' },
  rec_chunk: { transcriptId: F.unknown, part: 0, slice: 0, size: 10 },
  rec_finish: { transcriptId: F.unknown, parts: [{ seconds: 60, chunks: 1 }] },
  rec_cancel: { transcriptId: F.unknown },
  transcribe: { transcriptId: F.unknown },
  transcript_retry: { transcriptId: F.unknown },
  transcript_delete: { transcriptId: F.unknown },
  transcripts_sweep: {},
  upload_start: { meetingId: F.meeting, kind: 'audio' },
  upload_chunk: { transcriptId: F.unknown, part: 0, size: 10 },
  upload_finish: { transcriptId: F.unknown, parts: [{ seconds: 60 }] },
  transcript_paste: { meetingId: F.meeting, text: 'Notes' },
}
const ACTIONS = Object.keys(VALID)

// ── The front door, for every transcript action ─────────────────────────────

{
  const noSignIn = await Promise.all(ACTIONS.map((a) => post(a, VALID[a], null)))
  check('every transcript action needs a sign-in', noSignIn.every((r) => r.status === 401), noSignIn.map((r) => r.status))
  const student = await Promise.all(ACTIONS.map((a) => post(a, VALID[a], 'student-token')))
  check('…and a signed-in student (no firm) gets none of them', student.every((r) => r.status === 401 || r.status === 403), student.map((r) => r.status))
  const extra = await Promise.all(ACTIONS.map((a) => post(a, { ...VALID[a], firmId: F.other })))
  check('an unknown field is refused on every action (a firm id cannot be slipped in)', extra.every((r) => r.status === 400), extra.map((r) => r.status))
  const wrongId = await Promise.all(ACTIONS.filter((a) => 'transcriptId' in VALID[a] || 'meetingId' in VALID[a]).map((a) => post(a, { ...VALID[a], ...('transcriptId' in VALID[a] ? { transcriptId: 'x' } : { meetingId: '1 or 1=1' }) })))
  check('an id that is not a uuid is refused', wrongId.every((r) => r.status === 400), wrongId.map((r) => r.status))
  check('wrong types and out-of-range numbers are refused', (await post('rec_chunk', { ...VALID.rec_chunk, part: 100 })).status === 400 && (await post('rec_chunk', { ...VALID.rec_chunk, size: 26 * 1024 * 1024 })).status === 400 && (await post('upload_chunk', { ...VALID.upload_chunk, part: 12 })).status === 400 && (await post('rec_finish', { transcriptId: F.unknown, parts: [{ seconds: 901, chunks: 1 }] })).status === 400 && (await post('rec_start', { meetingId: F.meeting, capture: 'tab' })).status === 400 && (await post('rec_auto', { on: 'yes' })).status === 400)
  check('an unknown action, or one every object has, is refused', (await post('transcribe_all')).status === 400 && (await post('constructor')).status === 400)
  const big = await Promise.all(ACTIONS.filter((a) => a !== 'transcript_paste').map((a) => post(a, { ...VALID[a], pad: 'x'.repeat(21_000) })))
  check('a body over 20 KB is refused on every action but the paste', big.every((r) => r.status === 413), big.map((r) => r.status))
  const longChinese = '我們今天討論了申請時間表。'.repeat(Math.floor(MAX_TEXT_CHARS / 13))
  const paste = await post('transcript_paste', { meetingId: F.bare, text: longChinese })
  check('…a paste of the notes limit in Chinese (about 3 bytes a character) gets through the door', paste.status === 200, paste)
  check('…and a paste past the notes limit is refused', (await post('transcript_paste', { meetingId: F.bare, text: 'x'.repeat(MAX_TEXT_CHARS + 1) })).status === 400)
  // Automatic drafting (part 2): the kept paste is queued for drafting, once.
  const pasted = db.table('meeting_transcripts').filter((r) => r.meeting_id === F.bare && r.status === 'ready')
  check('…the kept paste is queued for automatic drafting, once', pasted.length === 1 && pasted[0].draft_status === 'queued' && paste.json.data?.transcriptId === pasted[0].id, pasted.map((r) => r.draft_status))
  // That paste was kept for Bram's meeting (consent not needed for pasted notes); clear it for what follows.
  for (const r of db.table('meeting_transcripts').filter((r) => r.meeting_id === F.bare)) r.status = 'cancelled'
}

limiter.forget()
// ── RECORDING not exactly on: nothing runs ──────────────────────────────────

for (const value of [undefined, 'off', 'ON', '1', 'true']) {
  limiter.forget()
  if (value === undefined) delete process.env.RECORDING
  else process.env.RECORDING = value
  const before = db.table('meeting_transcripts').length
  const answers = await Promise.all(ACTIONS.filter((a) => !['rec_status', 'transcripts_sweep', 'transcript_delete'].includes(a)).map(async (a) => [a, await post(a, VALID[a])] as const))
  const status = await post('rec_status')
  const sweep = await post('transcripts_sweep')
  const remove = await post('transcript_delete', VALID.transcript_delete)
  check(`RECORDING ${value === undefined ? 'unset' : JSON.stringify(value)}: every action is refused with recording_off, nothing written`, answers.every(([, r]) => r.status === 409 && r.json.code === 'recording_off') && db.table('meeting_transcripts').length === before, answers.filter(([, r]) => r.json.code !== 'recording_off').map(([a, r]) => [a, r.status]))
  check('…the status and the sweep say off', status.json.data?.on === false && status.json.data?.autoRecord === false && sweep.json.data?.on === false)
  check('…but a transcript can still be deleted (not refused as off)', remove.status === 404, remove)
}
process.env.RECORDING = 'on'

limiter.forget()
// ── Consent and the firm, through the route ─────────────────────────────────

check('start: no consent on record is refused, for recording and audio upload', (await post('rec_start', { meetingId: F.bare, capture: 'mic' })).json.code === 'consent' && (await post('upload_start', { meetingId: F.bare, kind: 'audio', consentTicked: true })).json.code === 'consent')
check('start: an opted-out family is refused everything', (await post('rec_start', { meetingId: F.out, capture: 'mic' })).status === 403 && (await post('upload_start', { meetingId: F.out, kind: 'text', consentTicked: true })).json.code === 'opt_out')
check('start: another firm’s meeting is not found', (await post('rec_start', { meetingId: F.theirs, capture: 'mic' })).status === 404 && (await post('upload_start', { meetingId: F.theirs, kind: 'text', consentTicked: true })).status === 404 && (await post('transcript_paste', { meetingId: F.theirs, text: 'Notes' })).status === 404)
check('…and none of those wrote a row', db.table('meeting_transcripts').every((r) => r.meeting_id !== F.theirs && r.meeting_id !== F.out && !(r.meeting_id === F.bare && r.source !== 'paste')))

limiter.forget()
// ── A whole recording, start to ready, through the route ────────────────────

const webm = (bytes: number) => {
  const b = new Uint8Array(bytes)
  b.set([0x1a, 0x45, 0xdf, 0xa3])
  return b
}
const started = await post('rec_start', { meetingId: F.meeting, capture: 'mic' })
const tid = String(started.json.data?.transcriptId ?? '')
check('rec_start: a recording row for the counselor', started.status === 200 && rowOf(tid)?.status === 'recording' && rowOf(tid)?.created_by === F.counselor && rowOf(tid)?.firm_id === F.firm)
// A second start for the same meeting ("already being recorded") rests on the partial unique index: test-consent-db.ts.
for (const [part, slice] of [[0, 0], [0, 1], [1, 0]] as const) {
  const ticket = await post('rec_chunk', { transcriptId: tid, part, slice, size: 8_000 })
  db.objects.set(`recordings/${String(ticket.json.data?.path)}`, webm(8_000))
}
check('rec_chunk: the slices wait in the private bucket under the firm’s folder', objectsOf(tid).length === 3 && objectsOf(tid).every((k) => k.startsWith(`recordings/${F.firm}/${F.meeting}/${tid}/chunk-`)))
check('rec_chunk: a colleague, or another firm, cannot add to it', (await post('rec_chunk', { transcriptId: tid, part: 1, slice: 1, size: 10 }, 'owner-token')).status === 403 && (await post('rec_chunk', { transcriptId: tid, part: 1, slice: 1, size: 10 }, 'their-token')).status === 404)
check('…nor finish, cancel or transcribe it from another firm', (await post('rec_finish', { transcriptId: tid, parts: [] }, 'their-token')).status === 404 && (await post('rec_cancel', { transcriptId: tid }, 'their-token')).status === 404 && (await post('transcribe', { transcriptId: tid }, 'their-token')).status === 404)
const finished = await post('rec_finish', { transcriptId: tid, parts: [{ seconds: 120, chunks: 2 }, { seconds: 60, chunks: 1 }] })
check('rec_finish: transcribing', finished.json.data?.status === 'transcribing' && rowOf(tid)?.status === 'transcribing')
let last: Answer | undefined
for (let i = 0; i < 4 && rowOf(tid)?.status !== 'ready'; i++) last = await post('transcribe', { transcriptId: tid })
const ready = rowOf(tid)!
check('transcribe: ready after one call a part, the invented words in order', ready.status === 'ready' && String(ready.body).includes(FAKE_LINES[0]) && String(ready.body).indexOf(FAKE_LINES[0]) < String(ready.body).lastIndexOf(FAKE_LINES[1]), last)
check('…times run on across the parts (the second part starts at 120 s)', ((ready.segments as { start: number }[]) ?? []).some((s) => s.start >= 120))
check('…the audio is deleted once the transcript is saved', objectsOf(tid).length === 0 && ready.parts === null)
check('…and its drafting is queued (part 2), once', ready.draft_status === 'queued')
ready.draft_status = 'drafting'
await post('transcribe', { transcriptId: tid })
check('…another transcribe call on the ready transcript queues nothing again', rowOf(tid)?.draft_status === 'drafting')
ready.draft_status = 'queued'
check('…the answer to the browser holds no transcript text', !JSON.stringify(last ?? {}).includes(FAKE_LINES[0]))
const activity = db.table('activity').filter((a) => a.firm_id === F.firm)
check('…an Activity line names the student’s first name, never the words', activity.length === 1 && activity[0].text === 'Transcript ready for Kestrel’s meeting' && !String(activity[0].text).includes('essay'))
check('nothing outside Platinum was reached (Groq is the invented one)', outside.length === 0, outside)

limiter.forget()
// ── Deletion through the route ──────────────────────────────────────────────

check('delete: a colleague who did not make it is refused, another firm does not find it', (await post('transcript_delete', { transcriptId: tid }, 'their-token')).status === 404 && rowOf(tid) !== undefined)
const otherMade = await post('upload_start', { meetingId: F.meeting, kind: 'text' }, 'owner-token')
const ownersRow = String(otherMade.json.data?.transcriptId ?? '')
check('…the counselor cannot delete the owner’s', (await post('transcript_delete', { transcriptId: ownersRow })).status === 403 && rowOf(ownersRow) !== undefined)
const mine = await post('transcript_delete', { transcriptId: tid })
check('…the maker may delete their own', mine.status === 200 && rowOf(tid) === undefined, mine)
check('…the owner may delete anyone’s in the firm', (await post('transcript_delete', { transcriptId: ownersRow }, 'owner-token')).status === 200 && rowOf(ownersRow) === undefined)

// ── From the source: who can reach transcripts at all ───────────────────────

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}
const TOUCH = /meeting_transcripts|transcribe\/|transcriptDrafts\/|RECORDINGS_BUCKET|['"]recordings['"]|services\/transcripts|transcriptView/
// Narrowed in part 2, not dropped: api/ai.ts may reach transcripts through one import only, automatic drafting on
// the server (server/transcriptDrafts/run.js, which reads the transcript with the service role and writes pending
// drafts). Nothing else in it, and nothing in the assistant, server/claude.ts or server/prompts.ts, touches them.
// Phase 5: the assistant's prepare_meeting_brief reads the previous meeting's "what was agreed" through one import,
// readAgreements (server/transcriptDrafts/agreements.js), which reads only the agreements column, as the counselor.
const ALLOWED: Record<string, RegExp> = {
  'api/ai.ts': /^import \{ transcriptDraftFamily, transcriptDraftRetry, transcriptDraftRun \} from '\.\.\/server\/transcriptDrafts\/run\.js'$/m,
  'server/agent/brief.ts': /^import \{ readAgreements \} from '\.\.\/transcriptDrafts\/agreements\.js'$/m,
}
// Phase 6: the assistant's transcript tools live in exactly one file, server/agent/transcriptTools.ts (search_transcripts,
// get_transcript_excerpt, list_meeting_agreements and the 12-word copy check). It is the only assistant file that may
// touch transcripts, and it may only read them, as the counselor, inside the firm. tools.ts and toolDefinitions.ts reach
// it through one import each, which names nothing of the transcripts themselves.
const TRANSCRIPT_TOOLS_FILE = join('server', 'agent', 'transcriptTools.ts')
const sourceOf = (f: string) => readFileSync(f, 'utf8').replace(ALLOWED[f] ?? /$^/, '')
const assistant = [...files('server/agent').filter((f) => f !== TRANSCRIPT_TOOLS_FILE), 'api/agent.ts', 'api/ai.ts', 'server/claude.ts', 'server/prompts.ts', ...files('server/essays')]
{
  const own = readFileSync(TRANSCRIPT_TOOLS_FILE, 'utf8')
  const code = own.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  check('server/agent/transcriptTools.ts is the one assistant file that reads transcripts, and it exists', /\.from\('meeting_transcripts'\)/.test(code))
  check('…it reads only: no insert, update, upsert, delete, database function or storage', !/\.(insert|update|upsert|delete|rpc)\(|\.storage\b/.test(code))
  check('…only with the counselor’s own client, always inside the firm', !/ctx\.service|serviceClient|service_role/.test(code) && (code.match(/\.from\('meeting_transcripts'\)/g) ?? []).length === (code.match(/\.from\('meeting_transcripts'\)[\s\S]{0,120}?\.eq\('firm_id', ctx\.firmId\)/g) ?? []).length)
  check('…never the condensed notes, the audio or the recordings bucket, and never a transport, the outbox or a send', !/condensed|RECORDINGS_BUCKET|['"]recordings['"]|transcribe\/|transcriptDrafts\/|transport|outbox|dispatch|queue_message|sendMessage/i.test(code))
  check('…and it logs nothing itself', !/\blog\.|console\./.test(code))
  const importers = files('server').concat(files('api')).filter((f) => f !== TRANSCRIPT_TOOLS_FILE && /from '[^']*transcriptTools\.js'/.test(readFileSync(f, 'utf8')))
  check('…reached only from server/agent/tools.ts and server/agent/toolDefinitions.ts', importers.sort().join() === [join('server', 'agent', 'toolDefinitions.ts'), join('server', 'agent', 'tools.ts')].sort().join(), importers)
}
check('the assistant’s tools, prompts and routes do not read transcripts (api/ai.ts only through automatic drafting; the assistant only through transcriptTools.ts)', assistant.every((f) => !TOUCH.test(sourceOf(f))), assistant.filter((f) => TOUCH.test(sourceOf(f))))
check('…and brief.ts reaches only "what was agreed", through that one import, and that read takes the agreements column alone', ALLOWED['server/agent/brief.ts'].test(readFileSync('server/agent/brief.ts', 'utf8')) && (readFileSync('server/agent/brief.ts', 'utf8').match(/transcriptDrafts\//g) ?? []).length === 1 && /\.from\('meeting_transcripts'\)\.select\('agreements'\)/.test(readFileSync('server/transcriptDrafts/agreements.ts', 'utf8')) && (readFileSync('server/transcriptDrafts/agreements.ts', 'utf8').match(/\.from\(/g) ?? []).length === 1)
check('…and api/ai.ts does reach automatic drafting through that one import', ALLOWED['api/ai.ts'].test(readFileSync('api/ai.ts', 'utf8')) && (readFileSync('api/ai.ts', 'utf8').match(/transcriptDrafts\//g) ?? []).length === 1)
const draftFiles = files('server/transcriptDrafts')
check('nothing in automatic drafting reaches a transport, the outbox, the dispatcher or a send', draftFiles.every((f) => !/transport|outbox|dispatch|queue_message|sendMessage/i.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))), draftFiles.filter((f) => /transport|outbox|dispatch|queue_message|sendMessage/i.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))))
const studentSide = ['api/student.ts', 'server/studentLink.ts', ...files('server/student')]
check('the student side (link page and student platform) does not read transcripts, audio or what was agreed', studentSide.every((f) => !TOUCH.test(readFileSync(f, 'utf8')) && !/agreement/i.test(readFileSync(f, 'utf8'))), studentSide.filter((f) => TOUCH.test(readFileSync(f, 'utf8')) || /agreement/i.test(readFileSync(f, 'utf8'))))
// Meeting promises are counselors' records too (docs/meetings/PLAN.md section 9): the student side never names the
// table or the module. The bare word "promise" is left alone; the student side may use it in its own sense.
const PROMISE_TOUCH = /meeting_promises|meetingPromises|claim_meeting|set_promise_status|link_promise/
check('…nor meeting promises', studentSide.every((f) => !PROMISE_TOUCH.test(readFileSync(f, 'utf8'))), studentSide.filter((f) => PROMISE_TOUCH.test(readFileSync(f, 'utf8'))))
const transcribeFiles = files('server/transcribe')
check('nothing in the transcription service reaches a transport, the outbox or the dispatcher', transcribeFiles.every((f) => !/transport|outbox|dispatch/i.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))))
check('…and its only outside address is Groq’s', transcribeFiles.flatMap((f) => readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '').match(/https:\/\/[^\s'"`)]+/g) ?? []).every((u) => u === 'https://api.groq.com/openai/v1/audio/transcriptions'))
const browser = files('src').filter((f) => /recordings['"]?\)|RECORDINGS_BUCKET/.test(readFileSync(f, 'utf8')))
check('the browser touches the recordings bucket only to upload with a signed ticket', browser.length > 0 && browser.every((f) => { const s = readFileSync(f, 'utf8'); return !/\.from\(RECORDINGS_BUCKET\)\.(download|list|remove|createSignedUrl\b)/.test(s) && /uploadToSignedUrl/.test(s) }), browser)

// ── Logs ────────────────────────────────────────────────────────────────────

const words = [...FAKE_LINES.map((l) => l.slice(0, 20)), '我們今天', 'Kestrel', 'Vanterpool', 'Bram', 'Sable', 'Tamsin', 'Wren Ashdown', 'Julian', 'chunk-', 'fake-upload-token', 'owner-token', 'counselor-token', F.meeting]
check('no log line holds transcript words, a name, a path or a token', lines.length > 0 && !lines.some((l) => words.some((w) => l.includes(w))), lines.find((l) => words.some((w) => l.includes(w))) ?? (lines.length === 0 ? 'no log lines at all' : ''))

print(failed === 0 ? `\nAll ${count} transcript checks passed.` : `\n${failed} of ${count} transcript checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
