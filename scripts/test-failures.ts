// Failure on purpose, on the server (item 4.4). Each other service is made to
// fail the ways it really does, and each check asks three things:
//
//   * the person reads one clear sentence (no setting name, no upstream text);
//   * nothing they typed is lost;
//   * nothing is left half-written in the database.
//
// The model times out, answers in the wrong shape, or refuses, for every
// feature that asks it. Google answers 401, 403 and 429. Storage fails after a
// row is written. The phone never confirms.
//
// Offline: Supabase is the in-memory stand-in (scripts/fakeSupabase.ts), the
// model is a stand-in that fails as told, and Google is a stand-in fetch.
// The browser's side (a write that fails halfway, the network dropping during
// Approve, a session ending mid-save) is in scripts/test-failures-browser.ts.
//
//   node --import tsx scripts/test-failures.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) console.log(`PASS  ${name}`)
  else {
    failed++
    console.log(`FAIL  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
  }
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.ANTHROPIC_API_KEY = 'test-key-never-used'
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.VERCEL
delete process.env.NODE_ENV

const db = fakeSupabase()
const realFetch = globalThis.fetch
const googleAsked: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  const url = new URL(input instanceof Request ? input.url : String(input))
  throw new Error(`An offline test tried to reach ${url.origin}`)
}) as typeof fetch
const print = console.log.bind(console)
for (const method of ['warn', 'error', 'debug', 'info'] as const) console[method] = () => undefined
// The server's own JSON log lines are not part of this output.
console.log = (...args: unknown[]) => (typeof args[0] === 'string' && args[0].startsWith('{') ? undefined : print(...args))

/** A sentence a person can read: a capital at the start, a stop at the end, no setting, code or upstream text in it. */
function plain(message: unknown): boolean {
  if (typeof message !== 'string') return false
  const text = message.trim()
  if (text.length < 8 || text.length > 320) return false
  if (!/^[A-Z“"]/.test(text) || !/[.!?”")]$/.test(text)) return false
  return !/ANTHROPIC_|GOOGLE_|SUPABASE|api key|stack|undefined|\bnull\b|Error:|TypeError|\bECONN[A-Z]+|fetch failed|\bat [\w.]+ \(|\{"|status code|\b[45]\d\d\b|invalid_grant|PGRST|JWT/i.test(text)
}
/** Every table's rows, to compare before and after. Counting tables the server keeps for itself is left out. */
const snapshot = () => JSON.stringify([...db.tables].filter(([name, rows]) => rows.length > 0 && !['rate_limits', 'ai_usage'].includes(name)).sort(([a], [b]) => a.localeCompare(b)))

// ── People and a firm ───────────────────────────────────────────────────────
const FIRM = randomUUID()
const OWNER = randomUUID()
const STUDENT = randomUUID()
const PARENT = randomUUID()
db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling', sort_files_automatically: true })
db.table('firm_members').push({ id: randomUUID(), firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00.000Z' })
db.table('students').push({ id: STUDENT, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', grad_year: 2027, archived: false, onboarded_on: '2026-09-01' })
db.table('parents').push({ id: PARENT, firm_id: FIRM, student_id: STUDENT, name: 'Helen Chen', relationship: 'Mother', language: 'en', channel: 'email', email: 'helen@example.com', is_primary: true })
db.users.set('owner-token', OWNER)
db.people.set(OWNER, { email: 'avery@northgate.example', confirmed: true })
db.rpc('take_ai_budget', () => true)
db.rpc('reserve_agent_call', () => true)

// ── The model, failing as told ──────────────────────────────────────────────
type Fault = 'timeout' | 'malformed' | 'refusal'
let fault: Fault = 'timeout'
let asked = 0
const message = (rest: Record<string, unknown>) => ({ id: 'msg_stand_in', type: 'message', role: 'assistant', model: 'stand-in', usage: { input_tokens: 1, output_tokens: 1 }, ...rest })
function answer(kind: 'parse' | 'create') {
  asked++
  if (fault === 'timeout') throw new Anthropic.APIConnectionTimeoutError()
  if (fault === 'refusal') return message({ stop_reason: 'refusal', content: [], parsed_output: null })
  // The wrong shape: a structured call gets nothing it can read; a plain call gets a tool nobody offered, with nonsense in it.
  return kind === 'parse'
    ? message({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"half": ' }], parsed_output: null })
    : message({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `toolu_${asked}`, name: 'no_such_tool', input: { nonsense: true } }] })
}
const model = {
  messages: { parse: async () => answer('parse'), create: async () => answer('create') },
  beta: { messages: { parse: async () => answer('parse') } },
} as unknown as Anthropic
const { setAnthropicClientForChecks } = await import('../server/anthropicClient.js')
setAnthropicClientForChecks(model)
const FAULTS: Fault[] = ['timeout', 'malformed', 'refusal']

type Handler = (request: Request) => Promise<Response>
let next = 0
async function send(handler: Handler, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const request = new Request('http://localhost/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token', 'x-forwarded-for': `10.7.0.${next++ % 250}` },
    body: JSON.stringify(body),
  })
  const response = await handler(request)
  const text = await response.text()
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
}

let inputs_reminder: unknown
// ── 1. Every drafting feature on /api/ai, the promise check among them ──────
{
  const inputs = (JSON.parse(readFileSync(new URL('./fixtures/prompts-before-pr55/inputs.json', import.meta.url), 'utf8')) as { features: Record<string, unknown> }).features
  const features: [string, unknown][] = [
    ['draftFromMeeting', inputs.draftFromMeeting],
    ['readNotes', inputs.readNotes],
    ['preMeetingBrief', inputs.preMeetingBrief],
    ['parentReport', inputs.parentReport],
    ['reminderDraft', inputs.reminderDraft],
    ['weeklyText', inputs.weeklyText],
    ['essayFeedback', inputs.essayFeedback],
    ['promises', { notes: 'I will send Emily the scholarship list by Friday. We agreed on two safety schools.' }],
  ]
  const ai = await import('../api/ai.js')
  inputs_reminder = inputs.reminderDraft
  for (const [feature, input] of features) {
    for (const f of FAULTS) {
      fault = f
      asked = 0
      const before = snapshot()
      const a = await send(ai.POST, { feature, input })
      check(`/api/ai ${feature}, the model ${f === 'timeout' ? 'times out' : f === 'malformed' ? 'answers in the wrong shape' : 'refuses'}: a refusal with a sentence to read`, a.status >= 400 && a.body.ok === false && plain(a.body.message), a)
      check(`…${feature} (${f}): the model was asked, and nothing was written`, asked > 0 && snapshot() === before)
    }
  }
}

// The model's settings are wrong on the server: the key is refused, or the model is not there.
// The counselor reads that drafting is not working, never a setting's name.
{
  const ai = await import('../api/ai.js')
  const list = await import('../server/collegeListDrafts.js')
  const pool = { student: { id: STUDENT, firmId: FIRM, gradYear: 2027, majors: [], interests: [], activities: [] }, preferences: { mix: { Reach: 1, Target: 0, Likely: 0 }, majors: [], programs: [], states: [], regions: [], control: [], sizes: [], mustInclude: [] }, candidates: [{ unitid: 1, name: 'Harrow University', fit: 'Reach', basis: 'full', programs: [], undergradSize: 5000 }], matched: 1 } as never
  const headers = new Headers()
  for (const [name, wrong] of [['the key is refused', new Anthropic.AuthenticationError(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 'invalid x-api-key', headers)], ['the model is not found', new Anthropic.NotFoundError(404, { error: { type: 'not_found_error', message: 'model: claude-x' } }, 'model: claude-x', headers)]] as const) {
    const saved = [model.messages.parse, model.beta.messages.parse]
    const fail = async () => {
      throw wrong
    }
    ;(model.messages as unknown as Record<string, unknown>).parse = fail
    ;(model.beta.messages as unknown as Record<string, unknown>).parse = fail
    const a = await send(ai.POST, { feature: 'reminderDraft', input: inputs_reminder })
    const explained = await list.explainCandidates(pool, [], async () => true)
    ;(model.messages as unknown as Record<string, unknown>).parse = saved[0]
    ;(model.beta.messages as unknown as Record<string, unknown>).parse = saved[1]
    check(`/api/ai when ${name}: no setting's name in what is said`, a.status >= 400 && (a.body.code === 'no_key' || plain(a.body.message)) && !/ANTHROPIC_|api key/i.test(String(a.body.message)), a.body)
    check(`…the college list when ${name}: the counselor is told without a setting's name`, plain((explained.source as { reason?: string }).reason), (explained.source as { reason?: string }).reason)
  }
}

// ── 2. Translation for the counselor ────────────────────────────────────────
{
  const translate = await import('../api/translate.js')
  for (const f of FAULTS) {
    fault = f
    const proposal = randomUUID()
    const payload = { body: '王女士您好，Emily 下周要交文书初稿。', language: 'zh-Hans', toName: '王女士' }
    db.table('agent_proposals').push({ id: proposal, firm_id: FIRM, student_id: STUDENT, thread_id: randomUUID(), kind: 'message', status: 'pending', payload: { ...payload }, rationale: '', sources: [] })
    const a = await send(translate.POST, { proposalId: proposal })
    const row = db.table('agent_proposals').find((r) => r.id === proposal)
    check(`/api/translate, the model ${f}: a refusal with a sentence to read`, a.status >= 400 && plain(a.body.message), a)
    check(`…(${f}) the draft is exactly as it was: no empty English saved beside it`, JSON.stringify(row?.payload) === JSON.stringify(payload) && row?.status === 'pending', row?.payload)
  }
}

// ── 3. File sorting: a student's drop, and a counselor's upload ─────────────
{
  const sorting = await import('../server/documentSorting.js')
  const OTHER = randomUUID()
  db.table('document_types').push({ id: randomUUID(), firm_id: FIRM, name: 'Transcripts', description: 'School transcripts', sensitivity: 'standard', archived_at: null, position: 1, is_catch_all: false })
  db.table('document_types').push({ id: OTHER, firm_id: FIRM, name: 'Other', description: 'Anything else', sensitivity: 'standard', archived_at: null, position: 99, is_catch_all: true })
  for (const f of FAULTS) {
    fault = f
    const doc = randomUUID()
    const path = `${FIRM}/${STUDENT}/${doc}/transcript.txt`
    db.objects.set(`documents/${path}`, new TextEncoder().encode('Official transcript, grades 9 to 11.'))
    db.table('documents').push({ id: doc, firm_id: FIRM, student_id: STUDENT, name: 'transcript.txt', original_filename: 'transcript.txt', mime_type: 'text/plain', size_bytes: 36, uploaded_by_kind: 'student_link', uploaded_by_user: null, drive_file_id: null, storage_path: path, file_status: 'sorting', title: 'transcript' })
    // It runs after the student's answer, inside inBackground, which catches and logs what it throws (a failed retry).
    sorting.inBackground(sorting.sortStudentDrop(FIRM, doc))
    await sorting.backgroundIdle()
    const row = db.table('documents').find((r) => r.id === doc)
    check(`a student's file, the model ${f}: filed under the catch-all folder, marked for the counselor to check`, row?.file_status === 'filed' && row?.needs_check === true && row?.type_id === OTHER, { status: row?.file_status, needs_check: row?.needs_check })
    check(`…(${f}) never left on "sorting", and the file itself is kept`, row?.file_status !== 'sorting' && db.objects.has(`documents/${path}`))
  }
}

// ── 4. The college list ─────────────────────────────────────────────────────
{
  const list = await import('../server/collegeListDrafts.js')
  const candidate = (unitid: number, name: string, fit: 'Reach' | 'Target' | 'Likely') => ({ unitid, name, fit, basis: 'full', programs: [] as string[], undergradSize: 5000 })
  const pool = {
    student: { id: STUDENT, firmId: FIRM, gradYear: 2027, majors: [], interests: [], activities: [] },
    preferences: { mix: { Reach: 1, Target: 1, Likely: 1 }, majors: [], programs: [], states: [], regions: [], control: [], sizes: [], mustInclude: [] },
    candidates: [candidate(1, 'Harrow University', 'Reach'), candidate(2, 'Linden College', 'Target'), candidate(3, 'Fairmont State', 'Likely')],
    matched: 3,
  } as never
  for (const f of FAULTS) {
    fault = f
    const explained = await list.explainCandidates(pool, [], async () => true)
    const reason = (explained.source as { reason?: string }).reason
    check(`the college list, the model ${f}: the counselor picks by hand from the banded colleges, and is told why`, !explained.byModel && explained.rows.length === 3 && plain(reason), { byModel: explained.byModel, rows: explained.rows.length, reason })
  }
}

// ── 5. The assistant ────────────────────────────────────────────────────────
{
  const { runAgent, AgentHttpError } = await import('../server/agent/run.js')
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const user = createClient(FAKE_SUPABASE_URL, 'anon', { ...options, global: { headers: { authorization: 'Bearer owner-token' } } })
  const service = createClient(FAKE_SUPABASE_URL, 'service', options)
  for (const f of FAULTS) {
    fault = f
    const proposalsBefore = db.table('agent_proposals').length
    let result: { reply: string; proposals: unknown[] } | undefined
    let error: unknown
    try {
      result = await runAgent({ user: user as never, service: service as never, firmId: FIRM, counselorId: OWNER, studentId: STUDENT, message: 'Draft a reminder to Emily’s mother about the essay.', anthropic: model })
    } catch (e) {
      error = e
    }
    const said = error instanceof AgentHttpError ? error.message : result?.reply
    check(`the assistant, the model ${f}: the counselor reads a sentence that says what happened`, plain(said) && !/^I have nothing further to add/.test(String(said)), { said, error: error instanceof Error && !(error instanceof AgentHttpError) ? error.message : undefined })
    check(`…(${f}) nothing was drafted or proposed`, db.table('agent_proposals').length === proposalsBefore && (result?.proposals.length ?? 0) === 0)
    const thread = db.table('agent_messages').filter((m) => (m.content as { type: string; text?: string }[] | undefined)?.some?.((b) => b.text === 'Draft a reminder to Emily’s mother about the essay.'))
    check(`…(${f}) what the counselor asked is kept in the conversation`, thread.length > 0)
  }
}

setAnthropicClientForChecks(undefined)

// ── 6. Google answers 401, 403 and 429 ──────────────────────────────────────
// A connection is stored as the app stores it. Google's token address answers
// with a fresh access token; every other Google address answers the status set
// for the check. (The replies check meets 401, 403 and 429 in scripts/test-replies.ts.)
{
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com'
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
  process.env.GOOGLE_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
  const { encryptToken } = await import('../server/google/secrets.js')
  const { forgetAccessTokens, GoogleError } = await import('../server/google/connection.js')
  const { DRIVE_SCOPE, GMAIL_SEND_SCOPE } = await import('../shared/google.js')
  const { CALENDAR_SCOPE } = await import('../shared/calendar.js')
  db.table('google_connections').push({ user_id: OWNER, firm_id: FIRM, google_address: 'avery.stone@northgate.example', refresh_token_encrypted: encryptToken('refresh-token', OWNER, process.env.GOOGLE_TOKEN_KEY), scopes: [DRIVE_SCOPE, CALENDAR_SCOPE, GMAIL_SEND_SCOPE], connected_at: '2026-11-01T00:00:00.000Z', last_error: null })

  let status = 401
  const before = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname === 'oauth2.googleapis.com') return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600, scope: `${DRIVE_SCOPE} ${CALENDAR_SCOPE} ${GMAIL_SEND_SCOPE}`, token_type: 'Bearer' }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (/googleapis\.com$/.test(url.hostname)) {
      googleAsked.push(`${init?.method ?? 'GET'} ${url.pathname}`)
      return new Response(JSON.stringify({ error: { code: status, message: 'stand-in Google error with details that must not be shown', status: 'STAND_IN' } }), { status, headers: { 'content-type': 'application/json' } })
    }
    return before(input, init)
  }) as typeof fetch

  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const caller = { client: createClient(FAKE_SUPABASE_URL, 'anon', { ...options, global: { headers: { authorization: 'Bearer owner-token' } } }), firmId: FIRM, userId: OWNER, role: 'owner', email: 'avery@northgate.example' } as never
  const { importDriveFile, syncFolder } = await import('../server/google/driveFiles.js')
  const { putEvent } = await import('../server/google/calendar.js')
  const { GmailTransport } = await import('../server/transport/gmail.js')
  const caught = async (work: () => Promise<unknown>) => {
    try {
      await work()
      return undefined
    } catch (error) {
      return error
    }
  }
  const MEETING = randomUUID()
  db.table('meetings').push({ id: MEETING, firm_id: FIRM, student_id: STUDENT, title: 'Check-in', date: '2026-12-10', time: '16:00', duration_min: 45, location: null, google_event_id: null, status: 'scheduled' })
  const FOLDER = randomUUID()
  db.table('student_drive_folders').push({ id: FOLDER, firm_id: FIRM, student_id: STUDENT, linked_by: OWNER, drive_folder_id: 'driveFolderNorthgate01', folder_name: 'Emily’s Drive', created_at: '2026-10-01T00:00:00.000Z', status: 'idle', progress_done: 0, progress_total: 0, skipped: [], missing_file_ids: [], removed_here_count: 0, sync_state: {}, lease_until: null, last_synced_at: null, last_error: null, drive_url: null })

  for (const s of [401, 403, 429]) {
    status = s
    forgetAccessTokens()
    // A 401 marks the connection for a reconnect; put it back for the next status.
    for (const c of db.table('google_connections')) c.last_error = null

    // The Picker: one file chosen from Drive.
    const docsBefore = db.table('documents').length
    const picked = await caught(() => importDriveFile(caller, { fileId: 'driveFileNorthgate01', studentId: STUDENT }))
    check(`Drive ${s}, importing a picked file: a sentence to read (${s === 401 ? 'reconnect' : s === 403 ? 'not allowed' : 'busy'})`, picked instanceof GoogleError && plain(picked.message) && (s === 401 ? picked.code === 'reconnect' : true), picked instanceof Error ? picked.message : picked)
    check(`…Drive ${s}: no half-made document is left`, db.table('documents').length === docsBefore)

    // A linked folder's sync.
    for (const c of db.table('google_connections')) c.last_error = null
    forgetAccessTokens()
    const synced = await caught(() => syncFolder(caller, { id: FOLDER }))
    const folder = db.table('student_drive_folders').find((f) => f.id === FOLDER)
    check(`Drive ${s}, a folder sync: it stops with the reason on the folder, and does not throw at the person`, !synced && plain(folder?.last_error) && folder?.status !== 'syncing', { threw: synced instanceof Error ? synced.message : synced, status: folder?.status, last_error: folder?.last_error })
    check(`…Drive ${s}: the sync's hold on the folder is let go, so "Sync now" works again`, folder?.lease_until === null)

    // The calendar: making the event for a meeting.
    for (const c of db.table('google_connections')) c.last_error = null
    forgetAccessTokens()
    const request = new Request('https://platinum.example/api/google')
    const event = await caught(() => putEvent(caller, request, MEETING))
    const meeting = db.table('meetings').find((m) => m.id === MEETING)
    check(`Calendar ${s}, adding a meeting: a sentence to read`, event instanceof GoogleError && plain(event.message), event instanceof Error ? event.message : event)
    check(`…Calendar ${s}: the meeting keeps no event id, so "Retry" stays offered`, meeting?.google_event_id === null)

    // Gmail: one approved message.
    for (const c of db.table('google_connections')) c.last_error = null
    forgetAccessTokens()
    googleAsked.length = 0
    const sent = await caught(() => new GmailTransport().send({ channel: 'email', to: 'helen@example.com', body: 'Hello Helen, Emily has a draft due Friday.', subject: 'A note about Emily', senderUserId: OWNER } as never))
    const posts = googleAsked.filter((c) => c.startsWith('POST') && c.includes('/gmail/')).length
    check(`Gmail ${s}, sending: it fails with a reason the counselor reads in Messages`, sent instanceof Error && /Gmail/.test(sent.message) && !/stand-in|STAND_IN|details/.test(sent.message), sent instanceof Error ? sent.message : sent)
    check(`…Gmail ${s}: ${s === 401 ? 'one fresh token is asked for, then it stops' : 'it is sent once, never tried again'}`, posts === (s === 401 ? 2 : 1), posts)
  }
  globalThis.fetch = before
}

// ── 7. Storage fails after the row is written ───────────────────────────────
// The browser makes the row, then uploads to storage; here the upload never
// lands. Finishing must say so, and must not leave a row that names no file.
{
  const sorting = await import('../server/documentSorting.js')
  const { finishStudentUpload, StudentLinkError } = await import('../server/studentLink.js')
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const caller = { client: createClient(FAKE_SUPABASE_URL, 'anon', { ...options, global: { headers: { authorization: 'Bearer owner-token' } } }), firmId: FIRM, userId: OWNER, role: 'owner', email: 'avery@northgate.example' } as never
  const pdf = { filename: 'transcript.pdf', size: 1200, type: 'application/pdf' }

  const row = await sorting.startCounselorUpload(caller, { ...pdf, studentId: STUDENT, today: '2026-12-04' })
  let error: unknown
  try {
    await sorting.finishCounselorUpload(caller, row.id)
  } catch (e) {
    error = e
  }
  check('a counselor’s upload whose file never reached storage: "The file did not arrive. Please add it again."', error instanceof sorting.FileError && plain(error.message) && /did not arrive/.test(error.message), error instanceof Error ? error.message : error)
  check('…and its row is gone, so nothing in the list names a missing file', !db.table('documents').some((d) => d.id === row.id))

  const link = { firmId: FIRM, studentId: STUDENT }
  // The row startStudentUpload writes (the stand-in cannot sign an upload address, so it is written the same way here).
  const made = { ...sorting.uploadingRow({ firmId: FIRM, studentId: STUDENT, filename: pdf.filename, size: pdf.size, mime: pdf.type, by: 'student_link', today: '2026-12-04' }), created_at: new Date().toISOString() }
  db.table('documents').push(made as never)
  const started = { documentId: made.id as string }
  error = undefined
  try {
    await finishStudentUpload(link, started.documentId)
  } catch (e) {
    error = e
  }
  check('a student’s upload whose file never reached storage: the student reads a sentence and can add it again', error instanceof StudentLinkError && plain(error.message), error instanceof Error ? error.message : error)
  check('…and its row is gone too', !db.table('documents').some((d) => d.id === started.documentId))
}

globalThis.fetch = realFetch
// A missing key reads as drafting not working, never as the setting's name, on both AI routes.
{
  const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  check('a missing key is not named to the counselor on /api/ai or the assistant', !/ANTHROPIC_API_KEY is not set/.test(src('api/ai.ts') + src('server/agent/run.ts')))
}

// The model's API refuses the request itself (400 invalid_request_error), on the fallback try and on the plain one.
// The log says which part (type, parameter path, words from a fixed list, request id), never the message's text.
{
  const { runFeature, requestHint } = await import('../server/claude.js')
  // The stand-in client: no request from this block may leave the machine.
  setAnthropicClientForChecks(model)
  const said = 'Kevin Arden said “I will send the Ohio list by Friday” at 12:04'
  const refusal = (apiMessage: string, details: unknown = null) =>
    new Anthropic.BadRequestError(400, { type: 'error', error: { type: 'invalid_request_error', message: apiMessage, ...(details ? { details } : {}) } }, undefined, new Headers({ 'request-id': 'req_011TestRejected' }))
  const schemaRefusal = refusal(`output_config.format.schema: For 'string' type, property 'minLength' is not supported (near "${said}")`)
  const saved = [model.messages.parse, model.beta.messages.parse]
  const printed: string[] = []
  const savedConsole = { log: console.log, error: console.error, info: console.info, warn: console.warn }
  let thrown: unknown
  let tries = 0
  const fail = async () => {
    tries++
    throw schemaRefusal
  }
  ;(model.messages as unknown as Record<string, unknown>).parse = fail
  ;(model.beta.messages as unknown as Record<string, unknown>).parse = fail
  console.log = console.error = console.info = console.warn = (text: unknown) => void printed.push(String(text))
  try {
    await runFeature('meetingAgreements', { meeting: { title: 'Check-in', date: '2026-12-01' }, condensed: false, source: said } as never)
  } catch (e) {
    thrown = e
  } finally {
    Object.assign(console, savedConsole)
    ;(model.messages as unknown as Record<string, unknown>).parse = saved[0]
    ;(model.beta.messages as unknown as Record<string, unknown>).parse = saved[1]
    setAnthropicClientForChecks(undefined)
  }
  const lines = printed.map((p) => {
    try {
      return JSON.parse(p) as Record<string, unknown>
    } catch {
      return { raw: p }
    }
  })
  const rejected = lines.find((l) => l.event === 'claude request rejected')
  check('a refused request is turned into the usual error for the counselor', thrown instanceof Error && plain((thrown as Error).message) && !/minLength|schema/.test((thrown as Error).message), thrown instanceof Error ? thrown.message : thrown)
  check('…the log names the error type, the parameter path, the feature and the request id', rejected?.errorType === 'invalid_request_error' && rejected?.param === 'output_config.format.schema' && rejected?.kind === 'meetingAgreements' && rejected?.requestRef === 'req_011TestRejected' && rejected?.status === 400, rejected)
  check('…and which schema keyword was refused, from a fixed list', Array.isArray(rejected?.hint) && (rejected.hint as string[]).includes('minLength') && (rejected.hint as string[]).includes('not_supported'), rejected?.hint)
  check('…the fallback try that was refused first is logged the same way, at info', tries === 2 && lines.some((l) => l.event === 'claude fallback request rejected' && l.param === 'output_config.format.schema' && l.level === 'info'), lines.map((l) => l.event))
  check('…and no line holds the transcript, the name or the quote', !printed.some((p) => /Kevin|Arden|Ohio|Friday|12:04/.test(p)), printed)

  const content = requestHint(refusal(`messages.0.content.0.text: no low surrogate in string: line 1 column 900 "${said}"`))
  check('requestHint: a content path and a surrogate are named, nothing else of the message', content.param === 'messages.0.content.0.text' && content.hint?.includes('surrogate') === true && !JSON.stringify(content).includes('Kevin'), content)
  const stated = requestHint(refusal('The schema is too complex: too many union types', { param: 'output_config.format.$defs[0]' }))
  check('requestHint: details.param is used when the API gives it, cleaned to a plain token, and the size words are named', stated.param === 'output_config.format.defs0' && stated.hint?.includes('too_complex') === true && stated.hint?.includes('union') === true, stated)
  const tokens = requestHint(refusal(`max_tokens: 16000 > 8192, the maximum allowed for ${said}`))
  check('requestHint: a parameter refused by value is named by its name only', tokens.param === 'max_tokens' && tokens.hint?.includes('max_tokens') === true && !JSON.stringify(tokens).includes('16000'), tokens)
  const grammar = requestHint(refusal('The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.'))
  check('requestHint: the Dec 2026 refusal (transcriptDraft\'s schema) reads as grammar and too_large', grammar.hint?.includes('grammar') === true && grammar.hint?.includes('too_large') === true && grammar.param === undefined, grammar)
  const loose = requestHint(refusal(`${said}: something about the request`))
  check('requestHint: text before a colon that is not a parameter path is never taken as one', loose.param === undefined, loose)
  check('requestHint: anything that is not an API error says nothing', JSON.stringify(requestHint(new Error(said))) === '{}')
}

console.log(failed === 0 ? `\nAll ${count} failure checks passed.` : `\n${failed} of ${count} failure checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
