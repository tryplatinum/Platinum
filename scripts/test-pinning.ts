// Offline checks that every route which reaches the database with the service
// role, or with the caller's own client, stays inside the caller's firm when a
// request names another firm's rows. Two firms, A and B. Every request below is
// made by a member of firm A with firm B's ids in it. Each must be refused, or
// answer nothing of firm B's, and leave every row and stored file of firm B
// exactly as it was.
//
// Supabase is the in-memory stand-in with its firm scope on: a signed-in
// person's own client reaches only their firm's rows, the service role reaches
// everything. So a read that went round the person's client to the service role
// without a firm filter would show here. Row level security and the database
// functions themselves are checked in PGlite (scripts/test-isolation-offline.ts).

import { createHash } from 'node:crypto'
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
// Google on, so the folder and calendar actions get as far as their own checks. Nothing here reaches Google.
process.env.GOOGLE_CLIENT_ID = 'pinning-client'
process.env.GOOGLE_CLIENT_SECRET = 'pinning-secret'
process.env.GOOGLE_TOKEN_KEY = 'ab'.repeat(32)
process.env.TRANSPORT = 'log'
process.env.ALLOW_LOG_TRANSPORT = 'true'
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.VERCEL
delete process.env.NODE_ENV
delete process.env.GOOGLE_FAKE
delete process.env.SEND_ALLOWLIST

const db = fakeSupabase()
db.firmScope.on = true
const realFetch = globalThis.fetch
const outside: string[] = []
/** What the assistant sent the model, to check nothing of firm B's went into it. The model's answer is a fixed one. */
const toModel: string[] = []
/** Every read of phone jobs, to check it names the caller's own phones in the query itself. */
const jobReads: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const asked = input instanceof Request ? input.url : String(input)
  if (asked.includes('/rest/v1/phone_send_jobs') && (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() === 'GET') jobReads.push(decodeURIComponent(asked))
  const answer = await db.fetch(input, init)
  if (answer) return answer
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.origin === 'https://api.anthropic.com') {
    toModel.push(input instanceof Request ? await input.text() : String(init?.body ?? ''))
    return new Response(JSON.stringify({ id: 'msg_pinning', type: 'message', role: 'assistant', model: 'stand-in', content: [{ type: 'text', text: 'Noted.' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'content-type': 'application/json' } })
  }
  outside.push(new URL(input instanceof Request ? input.url : String(input)).origin)
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch
for (const method of ['warn', 'error', 'info'] as const) console[method] = () => undefined

// ── Two firms ────────────────────────────────────────────────────────────────
const A = { firm: 'aaaaaaaa-0000-4000-8000-000000000001', owner: 'aaaaaaaa-0000-4000-8000-0000000000a1', counselor: 'aaaaaaaa-0000-4000-8000-0000000000a2', student: 'aaaaaaaa-0000-4000-8000-0000000000a3', task: 'aaaaaaaa-0000-4000-8000-0000000000a4' }
const B = {
  firm: 'bbbbbbbb-0000-4000-8000-000000000001',
  owner: 'bbbbbbbb-0000-4000-8000-0000000000b1',
  student: 'bbbbbbbb-0000-4000-8000-0000000000b3',
  task: 'bbbbbbbb-0000-4000-8000-0000000000b4',
  meeting: 'bbbbbbbb-0000-4000-8000-0000000000b5',
  filed: 'bbbbbbbb-0000-4000-8000-0000000000d1',
  uploading: 'bbbbbbbb-0000-4000-8000-0000000000d2',
  sorting: 'bbbbbbbb-0000-4000-8000-0000000000d3',
  folder: 'bbbbbbbb-0000-4000-8000-0000000000f1',
  invitation: 'bbbbbbbb-0000-4000-8000-0000000000e1',
  outbox: 'bbbbbbbb-0000-4000-8000-0000000000c1',
  device: 'bbbbbbbb-0000-4000-8000-0000000000c2',
  job: 'bbbbbbbb-0000-4000-8000-0000000000c3',
  thread: 'bbbbbbbb-0000-4000-8000-0000000000c4',
  proposal: 'bbbbbbbb-0000-4000-8000-0000000000c5',
  type: 'bbbbbbbb-0000-4000-8000-0000000000c6',
  account: 'bbbbbbbb-0000-4000-8000-0000000000c7',
}
const longAgo = new Date(Date.now() - 6 * 3_600_000).toISOString()
const path = (id: string) => `${B.firm}/${B.student}/${id}/notes.pdf`

const seed: [string, Record<string, unknown>][] = [
  ['firms', { id: A.firm, name: 'Harbor Light College Advising' }],
  ['firms', { id: B.firm, name: 'Quillmore Admissions Studio' }],
  ['firm_members', { id: 'ma1', firm_id: A.firm, user_id: A.owner, role: 'owner', display_name: 'Rowan Ashby', created_at: '2026-09-01T00:00:00.000Z' }],
  ['firm_members', { id: 'ma2', firm_id: A.firm, user_id: A.counselor, role: 'counselor', display_name: 'Jules Marlow', created_at: '2026-09-02T00:00:00.000Z' }],
  ['firm_members', { id: 'mb1', firm_id: B.firm, user_id: B.owner, role: 'owner', display_name: 'Quinn Delacroix', created_at: '2026-09-01T00:00:00.000Z' }],
  ['students', { id: A.student, firm_id: A.firm, first_name: 'Tessa', last_name: 'Wren', grad_year: 2027, archived: false, seq: 1 }],
  ['students', { id: B.student, firm_id: B.firm, first_name: 'Orrin', last_name: 'Vale', grad_year: 2027, archived: false, seq: 1 }],
  ['tasks', { id: A.task, firm_id: A.firm, student_id: A.student, title: 'Draft the activities list', owner: 'student', status: 'todo', category: 'application', attachments: [] }],
  ['tasks', { id: B.task, firm_id: B.firm, student_id: B.student, title: 'Quillmore secret task', owner: 'student', status: 'todo', category: 'application', attachments: [] }],
  ['meetings', { id: B.meeting, firm_id: B.firm, student_id: B.student, title: 'Quillmore meeting', date: '2026-12-10', time: '15:00', duration_min: 45, status: 'scheduled' }],
  ['document_types', { id: B.type, firm_id: B.firm, name: 'Quillmore folder', description: '', sensitivity: 'standard', archived_at: null, position: 1 }],
  ['documents', { id: B.filed, firm_id: B.firm, student_id: B.student, storage_path: path(B.filed), file_status: 'filed', type_id: B.type, title: 'Quillmore transcript', name: 'Quillmore transcript', original_filename: 'notes.pdf', uploaded_by_kind: 'counselor', seq: 1 }],
  ['documents', { id: B.uploading, firm_id: B.firm, student_id: B.student, storage_path: path(B.uploading), file_status: 'uploading', title: 'Quillmore upload', name: 'Quillmore upload', uploaded_by_kind: 'counselor', seq: 2, updated_at: longAgo }],
  ['documents', { id: B.sorting, firm_id: B.firm, student_id: B.student, storage_path: path(B.sorting), file_status: 'sorting', title: 'Quillmore sorting', name: 'Quillmore sorting', uploaded_by_kind: 'student_link', seq: 3, updated_at: longAgo }],
  ['student_drive_folders', { id: B.folder, firm_id: B.firm, student_id: B.student, linked_by: B.owner, drive_folder_id: 'quillmoreDriveFolder01', folder_name: 'Quillmore Drive', created_at: '2026-10-01T00:00:00.000Z' }],
  ['invitations', { id: B.invitation, firm_id: B.firm, kind: 'counselor', email: 'new.colleague@quillmore.example', student_id: null, token_hash: 'x'.repeat(64), created_at: '2026-11-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', accepted_at: null, revoked_at: null }],
  ['student_accounts', { user_id: B.account, firm_id: B.firm, student_id: B.student, invitation_id: null, disabled_at: null }],
  ['outbox', { id: B.outbox, firm_id: B.firm, student_id: B.student, parent_id: null, to_kind: 'student', to_name: 'Orrin Vale', channel: 'text', kind: 'reminder_upcoming', body: 'Quillmore message text', status: 'queued', send_after: longAgo, approved_by: B.owner, trigger: 'manual' }],
  ['phone_devices', { id: B.device, firm_id: B.firm, counselor_id: B.owner, key_hash: 'k'.repeat(64), wake_email: 'quinn@quillmore.example' }],
  ['phone_send_jobs', { id: B.job, outbox_id: B.outbox, device_id: B.device, to_phone: '+15555550101', body: 'Quillmore message text', status: 'unknown' }],
  ['agent_threads', { id: B.thread, firm_id: B.firm, counselor_id: B.owner, student_id: B.student, title: null, updated_at: '2026-11-20T00:00:00.000Z' }],
  ['agent_messages', { id: 'bbbbbbbb-0000-4000-8000-0000000000c8', firm_id: B.firm, thread_id: B.thread, role: 'assistant', content: 'Quillmore assistant reply', created_at: '2026-11-20T00:00:00.000Z' }],
  ['agent_proposals', { id: B.proposal, firm_id: B.firm, student_id: B.student, thread_id: B.thread, kind: 'message_draft', payload: { body: 'Quillmore draft' }, rationale: 'Quillmore', sources: [], status: 'pending', created_at: '2026-11-20T00:00:00.000Z' }],
  ['google_connections', { user_id: B.owner, firm_id: B.firm, google_address: 'quinn@quillmore.example', scopes: ['https://www.googleapis.com/auth/drive.file'], refresh_token: 'sealed', last_error: null }],
  ['observations', { id: 'bbbbbbbb-0000-4000-8000-0000000000ca', firm_id: B.firm, user_id: B.owner, student_id: B.student, kind: 'rhythm', fact: { studentId: B.student, lastMeetingOn: '2026-10-01', daysSince: 60, usualGapDays: 14, meetings: 5 }, key: 'rhythm:quillmore', status: 'new', snooze_until: null }],
  ['activity', { id: 'bbbbbbbb-0000-4000-8000-0000000000c9', firm_id: B.firm, student_id: B.student, actor: 'counselor', text: 'Quillmore activity line' }],
]
for (const [table, row] of seed) db.table(table).push({ seq: 1, created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z', ...row })
for (const id of [B.filed, B.uploading, B.sorting]) db.objects.set(`documents/${path(id)}`, new TextEncoder().encode(`object ${id}`))
db.users.set('a-owner', A.owner)
db.users.set('a-counselor', A.counselor)
db.users.set('b-owner', B.owner)
db.people.set(A.owner, { email: 'rowan@harborlight.example', confirmed: true })
db.people.set(A.counselor, { email: 'jules@harborlight.example', confirmed: true })
db.people.set(B.owner, { email: 'quinn@quillmore.example', confirmed: true })
db.people.set(B.account, { email: 'orrin@students.quillmore.example', confirmed: true })
// The assistant's daily allowance: always yes here, so a request gets as far as its own checks.
db.rpc('reserve_agent_call', () => true)

// A link of firm A's student, so the student route can be tried with firm B's ids.
const LINK_TOKEN = 'PinningLinkTokenForFirmA_0123456789abcdefgh'
db.table('student_links').push({ id: 'aaaaaaaa-0000-4000-8000-0000000000a9', firm_id: A.firm, student_id: A.student, token_hash: createHash('sha256').update(LINK_TOKEN).digest('hex'), expires_at: '2099-01-01T00:00:00.000Z', revoked_at: null, created_at: '2026-11-01T00:00:00.000Z' })

/** Every row and stored file of firm B, as text, to compare before and after. */
function firmB(): string {
  const rows: string[] = []
  for (const [name, list] of db.tables) {
    for (const row of list) {
      const of = name === 'firms' ? row.id : row.firm_id
      if (of !== B.firm && !(name === 'phone_send_jobs' && row.device_id === B.device)) continue
      const { updated_at: _u, ...rest } = row
      rows.push(`${name}:${JSON.stringify(rest)}`)
    }
  }
  for (const [key, bytes] of db.objects) if (key.includes(B.firm)) rows.push(`object:${key}:${bytes.length}`)
  return rows.sort().join('\n')
}
/** Words that only firm B's rows hold: none may appear in an answer to firm A. */
const B_WORDS = ['Quillmore', 'Orrin', 'quinn@', B.student, B.task, B.meeting, B.filed, B.folder, B.invitation, B.thread, B.proposal, B.outbox, B.job]

const api = {
  account: await import('../api/account.js'),
  agent: await import('../api/agent.js'),
  colleges: await import('../api/colleges.js'),
  dispatch: await import('../api/dispatch.js'),
  documents: await import('../api/documents.js'),
  google: await import('../api/google.js'),
  phone: await import('../api/phone.js'),
  student: await import('../api/student.js'),
  translate: await import('../api/translate.js'),
}
const { limiter } = await import('../server/rateLimit.js')

type Handler = (request: Request) => Promise<Response>
let next = 0
async function send(handler: Handler, init: { method?: string; body?: unknown; token?: string; url?: string; headers?: Record<string, string> }) {
  limiter.forget()
  const headers: Record<string, string> = { 'x-forwarded-for': `10.77.${Math.floor(next / 250)}.${next++ % 250}`, ...(init.headers ?? {}) }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  if (init.token) headers.authorization = `Bearer ${init.token}`
  const response = await handler(new Request(init.url ?? 'http://localhost/api/x', { method: init.method ?? 'POST', headers, body: init.body === undefined ? null : JSON.stringify(init.body) }))
  return { status: response.status, text: await response.text() }
}

/**
 * One request from firm A that names firm B's rows. It must be refused or answer
 * nothing of firm B's, and leave firm B as it was.
 */
async function across(name: string, handler: Handler, init: Parameters<typeof send>[1], expect: 'refused' | 'empty' | 'either' = 'either') {
  const before = firmB()
  const answer = await send(handler, init)
  const after = firmB()
  // Settle answers the ids it was asked about and could not find (`missing`): those are the request's own words, echoed.
  // Anything else of firm B's in the answer is a leak.
  const answered = answer.text.replace(/"missing":\[[^\]]*\]/, '"missing":[]')
  const leaked = B_WORDS.filter((word) => answered.includes(word))
  const refused = answer.status >= 400 && answer.status < 500
  const shapeOk = expect === 'refused' ? refused : expect === 'empty' ? answer.status === 200 : refused || answer.status === 200
  check(`${name}: ${expect === 'refused' ? 'refused' : expect === 'empty' ? 'answers nothing of the other firm' : 'refused or empty'}, and the other firm's rows and files are untouched`, shapeOk && leaked.length === 0 && before === after, { status: answer.status, leaked, changed: before !== after, text: answer.text.slice(0, 200) })
  return answer
}

const A_OWNER = { token: 'a-owner' }
const A_COUNSELOR = { token: 'a-counselor' }

// ── The stand-in itself: a person's own client stays in their firm ──────────
{
  const { createClient } = await import('@supabase/supabase-js')
  const mine = createClient(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer a-owner' } } })
  const service = createClient(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false } })
  const asPerson = await mine.from('documents').select('id')
  const asService = await service.from('documents').select('id')
  check('the stand-in: a person reads only their own firm’s rows, the service role reads every firm’s', asPerson.data?.length === 0 && (asService.data?.length ?? 0) === 3, { person: asPerson.data?.length, service: asService.data?.length })
  const write = await mine.from('documents').insert({ firm_id: B.firm, title: 'x' })
  check('the stand-in: a person cannot write a row into another firm', write.error?.code === '42501')
}

// ── Files (server/documentSorting.ts) ───────────────────────────────────────
for (const [who, as] of [['owner', A_OWNER], ['counselor', A_COUNSELOR]] as const) {
  for (const action of ['finish', 'suggest', 'open', 'rename'] as const) {
    await across(`documents ${action} as firm A’s ${who}, with firm B’s document`, api.documents.POST, { ...as, body: action === 'rename' ? { action, documentId: B.filed, title: 'renamed' } : { action, documentId: B.filed } }, 'refused')
  }
  await across(`documents file as firm A’s ${who}, with firm B’s document and folder`, api.documents.POST, { ...as, body: { action: 'file', documentId: B.filed, typeId: B.type, title: 'x', studentId: B.student } }, 'refused')
  await across(`documents delete one as firm A’s ${who}, with firm B’s document`, api.documents.POST, { ...as, body: { action: 'delete', documentId: B.filed } }, 'refused')
  await across(`documents settle as firm A’s ${who}, asking for firm B’s documents (also: B’s abandoned and stuck files are left alone)`, api.documents.POST, { ...as, body: { action: 'settle', ids: [B.filed, B.uploading, B.sorting] } }, 'empty')
}
await across('documents delete a student’s files as firm A’s owner, naming firm B’s student', api.documents.POST, { ...A_OWNER, body: { action: 'delete', studentId: B.student } })
{
  const before = firmB()
  const answer = await send(api.documents.POST, { ...A_OWNER, body: { action: 'delete', firm: true } })
  check('documents delete the whole firm’s files as firm A’s owner removes nothing of firm B’s', answer.status === 200 && firmB() === before, answer.text.slice(0, 200))
}

// ── Google folders and calendar (server/google/driveFiles.ts, calendar.ts) ──
for (const [who, as] of [['owner', A_OWNER], ['counselor', A_COUNSELOR]] as const) {
  await across(`google folders as firm A’s ${who}, for firm B’s student`, api.google.POST, { ...as, body: { action: 'folders', studentId: B.student } }, 'either')
  await across(`google link as firm A’s ${who}, to firm B’s student`, api.google.POST, { ...as, body: { action: 'link', folderId: 'someDriveFolder123', studentId: B.student } }, 'refused')
  await across(`google unlink as firm A’s ${who}, firm B’s folder`, api.google.POST, { ...as, body: { action: 'unlink', id: B.folder } }, 'refused')
  await across(`google sync as firm A’s ${who}, firm B’s folder (which would use firm B’s grant)`, api.google.POST, { ...as, body: { action: 'sync', id: B.folder } }, 'refused')
  await across(`google import_removed as firm A’s ${who}, firm B’s folder`, api.google.POST, { ...as, body: { action: 'import_removed', id: B.folder } }, 'refused')
  await across(`google calendar_put as firm A’s ${who}, firm B’s meeting`, api.google.POST, { ...as, body: { action: 'calendar_put', meetingId: B.meeting } }, 'refused')
  await across(`google status as firm A’s ${who} does not answer with firm B’s connection`, api.google.POST, { ...as, body: { action: 'status' } }, 'either')
}

// ── The phone (server/phoneGateway/counselor.ts) ────────────────────────────
// Firm A's owner has a phone of their own, so the job lookup is made, not skipped.
db.table('phone_devices').push({ id: 'aaaaaaaa-0000-4000-8000-0000000000c2', firm_id: A.firm, counselor_id: A.owner, key_hash: 'a'.repeat(64), wake_email: 'rowan@harborlight.example', platform: 'ios_shortcut', revoked_at: null, created_at: '2026-11-01T00:00:00.000Z' })
jobReads.length = 0
for (const [who, as] of [['owner', A_OWNER], ['counselor', A_COUNSELOR]] as const) {
  await across(`phone cancel as firm A’s ${who}, firm B’s waiting text`, api.phone.POST, { ...as, body: { action: 'cancel', outboxId: B.outbox } }, 'refused')
  await across(`phone resolve by job as firm A’s ${who}, firm B’s job`, api.phone.POST, { ...as, body: { action: 'resolve', jobId: B.job, sent: true } }, 'refused')
  await across(`phone resolve by message as firm A’s ${who}, firm B’s message`, api.phone.POST, { ...as, body: { action: 'resolve', outboxId: B.outbox, sent: false } }, 'refused')
  await across(`phone status as firm A’s ${who} shows nothing of firm B’s phone`, api.phone.POST, { ...as, body: { action: 'status' } }, 'either')
}

// The lookups by job or by message (the sweep of expired jobs and the status list read differently, by design).
const byId = jobReads.filter((url) => /[?&](id|outbox_id)=eq\./.test(url))
check('a counselor’s job lookup asks only about their own phones, in the query itself', byId.length > 0 && byId.every((url) => url.includes('device_id=in.(aaaaaaaa-0000-4000-8000-0000000000c2)')), byId)

// ── The dispatcher (server/dispatch.ts) ─────────────────────────────────────
await across('dispatch as firm A’s owner leaves firm B’s due message queued', api.dispatch.POST, { ...A_OWNER }, 'empty')
check('…and firm B’s message is still queued, never handed to a transport', db.table('outbox').find((r) => r.id === B.outbox)?.status === 'queued')

// ── The assistant (api/agent.ts, server/agent/*) ────────────────────────────
for (const [who, as] of [['owner', A_OWNER], ['counselor', A_COUNSELOR]] as const) {
  const threads = db.table('agent_threads').length
  await across(`agent POST as firm A’s ${who}, about firm B’s student`, api.agent.POST, { ...as, body: { studentId: B.student, message: 'What is due?' } }, 'refused')
  check(`…no thread was made for firm B’s student`, db.table('agent_threads').length === threads && !db.table('agent_threads').some((t) => t.firm_id === A.firm && t.student_id === B.student))
  await across(`agent GET as firm A’s ${who}, firm B’s student’s thread`, api.agent.GET, { ...as, method: 'GET', url: `http://localhost/api/agent?studentId=${B.student}` }, 'empty')
  await across(`agent GET as firm A’s ${who}, the general thread`, api.agent.GET, { ...as, method: 'GET', url: 'http://localhost/api/agent' }, 'empty')
  toModel.length = 0
  await across(`agent POST as firm A’s ${who} with firm B’s observation ids`, api.agent.POST, { ...as, body: { studentId: null, message: 'hi', noticed: ['bbbbbbbb-0000-4000-8000-0000000000ca'] } }, 'empty')
  check(`…the model was asked, and nothing of firm B’s observation went into what it was sent`, toModel.length > 0 && toModel.every((body) => !body.includes('Orrin') && !body.includes('rhythm:quillmore') && !body.includes(B.student)), toModel.length)
}

// ── Translation of a proposal (api/translate.ts) ────────────────────────────
await across('translate as firm A’s owner, firm B’s proposal', api.translate.POST, { ...A_OWNER, body: { proposalId: B.proposal } }, 'refused')

// ── Colleges (api/colleges.ts) ──────────────────────────────────────────────
await across('colleges band as firm A’s owner, firm B’s student', api.colleges.POST, { ...A_OWNER, body: { action: 'band', studentId: B.student, unitids: [110635] } }, 'refused')
await across('colleges draft as firm A’s owner, firm B’s student', api.colleges.POST, { ...A_OWNER, body: { action: 'draft', studentId: B.student, preferences: {} } }, 'refused')

// ── The firm page (server/account.ts) ───────────────────────────────────────
await across('account new_link as firm A’s owner, firm B’s invitation', api.account.POST, { ...A_OWNER, body: { action: 'new_link', invitationId: B.invitation } }, 'refused')
await across('account student_signin as firm A’s owner, firm B’s student', api.account.POST, { ...A_OWNER, body: { action: 'student_signin', studentId: B.student } }, 'refused')
await across('account student_signin as firm A’s counselor, firm B’s student', api.account.POST, { ...A_COUNSELOR, body: { action: 'student_signin', studentId: B.student } }, 'refused')
{
  const answer = await across('account firm as firm A’s owner lists only firm A’s people and addresses', api.account.POST, { ...A_OWNER, body: { action: 'firm' } }, 'empty')
  check('…and does list firm A’s own', answer.text.includes('rowan@harborlight.example') && answer.text.includes('jules@harborlight.example'))
}
await across('account delete_my_signin as firm A’s owner is refused and deletes nothing', api.account.POST, { ...A_OWNER, body: { action: 'delete_my_signin' } }, 'refused')

// ── The student link (server/studentLink.ts) ────────────────────────────────
const asLink = { headers: { 'x-student-token': LINK_TOKEN } }
await across('student link of firm A: a write to firm B’s task', api.student.POST, { ...asLink, body: { action: 'progress', taskId: B.task, status: 'done', today: new Date().toISOString().slice(0, 10) } }, 'refused')
await across('student link of firm A: a link attached to firm B’s task', api.student.POST, { ...asLink, body: { action: 'attach_link', taskId: B.task, name: 'x', url: 'https://example.com/x', today: new Date().toISOString().slice(0, 10) } }, 'refused')
await across('student link of firm A: finishing firm B’s upload', api.student.POST, { ...asLink, body: { action: 'finish_upload', documentId: B.uploading } }, 'refused')
await across('student link of firm A: its page holds nothing of firm B’s', api.student.GET, { ...asLink, method: 'GET' }, 'empty')

check('nothing tried to reach anything outside the stand-in', outside.length === 0, outside)

globalThis.fetch = realFetch
console.log(failed === 0 ? `\nAll ${count} pinning checks passed.` : `\n${failed} of ${count} pinning checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
