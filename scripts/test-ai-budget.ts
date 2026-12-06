// Every feature that calls the model, once the firm's daily AI allowance is
// spent: the route answers the one calm sentence, and the model is never
// asked. And while the migration is not applied, everything works as before.
// Offline: Supabase is the in-memory stand-in and the model is a stand-in that
// only counts. The database function itself is checked in
// scripts/test-ai-budget-db.ts.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import type Anthropic from '@anthropic-ai/sdk'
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
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
for (const method of ['warn', 'error', 'debug'] as const) console[method] = () => undefined

const { AI_BUDGET_MESSAGE } = await import('../shared/contract.js')
const { setAnthropicClientForChecks } = await import('../server/anthropicClient.js')
const { aiBudget } = await import('../server/aiBudget.js')

// The model: counts every request and answers nothing useful.
let asked = 0
const standIn = {
  messages: {
    create: async () => {
      asked++
      throw new Error('stand-in model')
    },
    parse: async () => {
      asked++
      throw new Error('stand-in model')
    },
  },
  beta: { messages: { parse: async () => { asked++; throw new Error('stand-in model') } } },
} as unknown as Anthropic
setAnthropicClientForChecks(standIn)

const FIRM = randomUUID()
const OWNER = randomUUID()
const STUDENT = randomUUID()
db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' })
db.table('firm_members').push({ id: randomUUID(), firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00.000Z' })
db.table('students').push({ id: STUDENT, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', grad_year: 2027, archived: false })
db.users.set('owner-token', OWNER)
db.people.set(OWNER, { email: 'avery@northgate.example', confirmed: true })

// The allowance: spent until a check says otherwise.
let allowance: 'spent' | 'open' = 'spent'
const takes: Record<string, unknown>[] = []
db.rpc('take_ai_budget', (args) => {
  takes.push(args)
  return allowance === 'open'
})
db.rpc('reserve_agent_call', () => true)

type Handler = (request: Request) => Promise<Response>
const api = { ai: await import('../api/ai.js'), translate: await import('../api/translate.js') }
let next = 0
async function send(handler: Handler, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const request = new Request('http://localhost/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token', 'x-forwarded-for': `10.9.0.${next++}` },
    body: JSON.stringify(body),
  })
  const response = await handler(request)
  const text = await response.text()
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
}
const calm = (a: { status: number; body: Record<string, unknown> }) => a.status === 429 && a.body.code === 'rate_limited' && a.body.message === AI_BUDGET_MESSAGE

// ── /api/ai: every drafting feature, the promise check among them ───────────
const promise = { feature: 'promises', input: { notes: 'I will send Emily the scholarship list by Friday.' } }
{
  asked = 0
  const a = await send(api.ai.POST, promise)
  check('/api/ai over the allowance: 429 with the one calm sentence', calm(a), a)
  check('…and the model is never asked', asked === 0, asked)
  const taken = takes.at(-1) ?? {}
  check('…the unit is asked for as this person, in their own firm, with the settings’ limits', taken.firm === FIRM && taken.who === OWNER && taken.units === 1 && taken.assistant === false && taken.firm_limit === 600 && taken.share_percent === 60)
}

// ── /api/translate ──────────────────────────────────────────────────────────
{
  const proposal = randomUUID()
  db.table('agent_proposals').push({ id: proposal, firm_id: FIRM, student_id: STUDENT, thread_id: randomUUID(), kind: 'message', status: 'pending', payload: { body: '王女士您好。', language: 'zh-Hans', toName: '王女士' }, rationale: '', sources: [] })
  asked = 0
  const a = await send(api.translate.POST, { proposalId: proposal })
  check('/api/translate over the allowance: 429 with the one calm sentence', calm(a), a)
  check('…and the model is never asked', asked === 0, asked)
}

// ── File sorting ────────────────────────────────────────────────────────────
{
  const sorting = await import('../server/documentSorting.js')
  let sorted = 0
  const before = sorting.sorter.classify
  sorting.sorter.classify = (async () => {
    sorted++
    throw new Error('not reached')
  }) as typeof sorting.sorter.classify
  const doc = randomUUID()
  db.table('document_types').push({ id: randomUUID(), firm_id: FIRM, name: 'Transcripts', description: 'School transcripts', sensitivity: 'standard', archived_at: null, position: 1 })
  const service = createClient(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false, autoRefreshToken: false } })
  const row = { id: doc, firm_id: FIRM, student_id: STUDENT, name: 'transcript.txt', original_filename: 'transcript.txt', mime_type: 'text/plain', uploaded_by_kind: 'student_link', uploaded_by_user: null, drive_file_id: null, storage_path: `${FIRM}/${STUDENT}/${doc}/transcript.txt` }
  let error: unknown
  try {
    await sorting.classifyDocument(service as never, row as never, new TextEncoder().encode('Official transcript, grades 9 to 11.'))
  } catch (e) {
    error = e
  }
  check('file sorting over the allowance stops with the one calm sentence', error instanceof Error && error.message === AI_BUDGET_MESSAGE, error instanceof Error ? error.message : error)
  check('…and the model is never asked', sorted === 0)
  check('…a file from the student link takes the student link’s share, not a member’s', takes.at(-1)?.who === 'student-link')
  check('…one from a Drive sync takes the sync’s share, one a counselor uploaded takes theirs', sorting.sortedFor({ uploaded_by_kind: 'counselor', uploaded_by_user: null, drive_file_id: 'd1' }) === 'drive' && sorting.sortedFor({ uploaded_by_kind: 'counselor', uploaded_by_user: OWNER, drive_file_id: null }) === OWNER)
  sorting.sorter.classify = before
}

// ── The college list ────────────────────────────────────────────────────────
{
  const list = await import('../server/collegeListDrafts.js')
  let ran = 0
  const before = list.listModel.run
  list.listModel.run = (async () => {
    ran++
    throw new Error('not reached')
  }) as typeof list.listModel.run
  const pool = { student: { id: STUDENT, firmId: FIRM }, preferences: { mix: { Reach: 0, Target: 0, Likely: 0 } }, candidates: [], matched: 0 } as never
  const explained = await list.explainCandidates(pool, [], async () => false)
  check('the college list over the allowance falls back to picking by hand, and says why in the calm sentence', !explained.byModel && (explained.source as { reason?: string }).reason === AI_BUDGET_MESSAGE, explained.source)
  check('…and the model is never asked', ran === 0)
  list.listModel.run = before
}

// ── The assistant, and the two tools that ask the model themselves ──────────
{
  const { runAgent, AgentHttpError } = await import('../server/agent/run.js')
  const { runTool } = await import('../server/agent/tools.js')
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const user = createClient(FAKE_SUPABASE_URL, 'anon', { ...options, global: { headers: { authorization: 'Bearer owner-token' } } })
  const service = createClient(FAKE_SUPABASE_URL, 'service', options)
  let modelRounds = 0
  const model = { messages: { create: async () => { modelRounds++; throw new Error('not reached') } } } as unknown as Pick<Anthropic, 'messages'>
  let error: unknown
  try {
    await runAgent({ user: user as never, service: service as never, firmId: FIRM, counselorId: OWNER, studentId: null, message: 'Who needs a parent update?', anthropic: model })
  } catch (e) {
    error = e
  }
  check('the assistant over the allowance: 429 with the one calm sentence', error instanceof AgentHttpError && error.status === 429 && error.message === AI_BUDGET_MESSAGE, error instanceof Error ? error.message : error)
  check('…and the model is never asked', modelRounds === 0)
  check('…its call is asked for as the assistant, so AGENT_DAILY_LIMIT still counts', takes.at(-1)?.assistant === true && takes.at(-1)?.assistant_limit === 200)

  const ctx = { firmId: FIRM, counselorId: OWNER, counselorName: 'Avery Stone', counselorFirstName: 'Avery', firmName: 'Northgate', studentId: STUDENT, studentName: 'Emily Chen', threadId: randomUUID(), user, service, createdProposals: [] } as never
  asked = 0
  const brainstorm = await runTool(ctx, 'essay_brainstorm', { prompt: 'Describe a challenge.' })
  check('the brainstorm tool over the allowance says the calm sentence, and the model is not asked', !brainstorm.ok && brainstorm.error === AI_BUDGET_MESSAGE && asked === 0, brainstorm)
  const meeting = randomUUID()
  db.table('meetings').push({ id: meeting, firm_id: FIRM, student_id: STUDENT, title: 'Check-in', date: '2026-12-10', status: 'scheduled' })
  const brief = await runTool(ctx, 'prepare_meeting_brief', { meetingId: meeting })
  check('the brief tool over the allowance says the calm sentence, and the model is not asked', !brief.ok && brief.error === AI_BUDGET_MESSAGE && asked === 0, brief)
}

// ── Before the migration: everything works as it did ────────────────────────
{
  allowance = 'open'
  aiBudget.reset()
  const { takeAi } = await import('../server/aiBudget.js')
  check('with the allowance open, a unit is taken', await takeAi(FIRM, OWNER))
  // Unregister the function: the fake answers PGRST202, as PostgREST does for a function that is not there.
  db.rpc('take_ai_budget', () => {
    throw { code: 'PGRST202', message: 'Could not find the function public.take_ai_budget' }
  })
  aiBudget.reset()
  let legacy = 0
  db.rpc('reserve_agent_call', () => {
    legacy++
    return true
  })
  check('with the function not in the database yet, a feature goes ahead as before', await takeAi(FIRM, OWNER))
  check('…and the assistant counts against reserve_agent_call alone, as before', (await takeAi(FIRM, OWNER, { assistant: true })) && legacy === 1)
  asked = 0
  const a = await send(api.ai.POST, promise)
  check('…so /api/ai asks the model again', asked > 0 && a.status !== 429, a)
}

// ── The same sentence on every screen ───────────────────────────────────────
{
  const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  check('the assistant’s own fallback for a 429 is the same sentence', src('src/services/agentClient.ts').includes('if (status === 429) return AI_BUDGET_MESSAGE'))
  check('the old assistant-only sentence is gone from the server and the screens', !/Daily assistant limit reached/.test(src('server/agent/run.ts') + src('src/services/agentClient.ts') + src('src/services/agentClient.mock.ts')))
  const callers = ['api/ai.ts', 'api/translate.ts', 'server/documentSorting.ts', 'server/collegeListDrafts.ts', 'server/agent/run.ts', 'server/agent/brief.ts', 'server/agent/tools.ts', 'server/transcriptDrafts/condense.ts', 'server/transcriptDrafts/run.ts']
  check('every place that asks the model takes a unit first', callers.every((f) => /spendAi|takeAi/.test(src(f))), callers.filter((f) => !/spendAi|takeAi/.test(src(f))))
  const clients = ['server/claude.ts', 'server/agent/essay.ts', 'server/agent/translate.ts', 'server/agent/run.ts']
  check('no model client is made anywhere but server/anthropicClient.ts', clients.every((f) => !src(f).includes('new Anthropic(')), clients.filter((f) => src(f).includes('new Anthropic(')))
  const { ANTHROPIC_TIMEOUT_MS, ANTHROPIC_MAX_RETRIES } = await import('../server/anthropicClient.js')
  // The shared client's default fits the 120-second routes (server/timeouts.ts); the two calls made
  // inside 60-second routes, translation and reading a file to sort it, pass their own shorter limit.
  check('a model request has a time limit and at most one retry, inside the 120-second routes', ANTHROPIC_TIMEOUT_MS * (1 + ANTHROPIC_MAX_RETRIES) < 120_000 && ANTHROPIC_MAX_RETRIES <= 1)
  check('the calls inside 60-second routes pass their own shorter limit', /\}, MODEL_TRANSLATE\)/.test(src('server/agent/translate.ts')) && /\{ timeout: FILE_TIMEOUT_MS, maxRetries: 0 \}/.test(src('server/claude.ts')))
}

// ── The other caps a firm meets ─────────────────────────────────────────────
{
  const { FIRM_STORAGE_BYTES, FIRM_FULL_MESSAGE } = await import('../shared/files.js')
  const sorting = await import('../server/documentSorting.js')
  const service = createClient(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false, autoRefreshToken: false } })
  const FULL = randomUUID()
  db.table('firms').push({ id: FULL, name: 'Full Firm' })
  db.table('documents').push({ id: randomUUID(), firm_id: FULL, student_id: null, name: 'big', size_bytes: FIRM_STORAGE_BYTES - 1_000, storage_path: `${FULL}/_/x/big.pdf` })
  check('a firm with room left takes a small file', await sorting.firmHasRoom(service as never, FULL, 500))
  check('a file that would pass the firm’s 10 GB is refused', !(await sorting.firmHasRoom(service as never, FULL, 2_000)))
  check('…another firm’s files do not count toward it', await sorting.firmHasRoom(service as never, FIRM, 2_000))
  let refused: unknown
  try {
    await sorting.assertFirmHasRoom(service as never, FULL, 2_000)
  } catch (e) {
    refused = e
  }
  check('…and the refusal is a 413 with the sentence the counselor reads', refused instanceof sorting.FileError && refused.status === 413 && refused.message === FIRM_FULL_MESSAGE)
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  check('the total is checked on every way a file comes in: a counselor’s upload, the student link, a Drive import and a Drive sync', /assertFirmHasRoom\(/.test(read('server/documentSorting.ts').slice(read('server/documentSorting.ts').indexOf('export async function startCounselorUpload'))) && read('server/studentLink.ts').includes('firmHasRoom(db, link.firmId') && (read('server/google/driveFiles.ts').match(/FirmHasRoom\(|firmHasRoom\(/g) ?? []).length >= 2)

  const { env } = await import('../server/env.js')
  delete process.env.GOOGLE_SYNC_BATCH
  const unset = env.googleSyncBatch()
  process.env.GOOGLE_SYNC_BATCH = '100000'
  const huge = env.googleSyncBatch()
  delete process.env.GOOGLE_SYNC_BATCH
  check('a Drive sync takes 50 files a call by default, and never more than 200', unset === 50 && huge === 200, { unset, huge })
  const { MAX_ROWS, MAX_BYTES } = await import('../src/lib/importStudents.js')
  check('a spreadsheet import takes at most 500 rows and 2 MB', MAX_ROWS === 500 && MAX_BYTES === 2 * 1024 * 1024)
  check('the lists a route returns are capped: the student page, invitations, members, the roster of sign-ins, Drive folders', /\.limit\(LIST_MAX\)/.test(read('server/studentLink.ts')) && (read('server/studentLink.ts').match(/\.limit\(LIST_MAX\)/g) ?? []).length === 3 && (read('server/account.ts').match(/\.limit\((LIST_MAX|ROSTER_MAX)\)/g) ?? []).length === 4 && read('server/google/driveFiles.ts').includes(".order('created_at').limit(100)"))
}

setAnthropicClientForChecks(undefined)
globalThis.fetch = realFetch
console.log(failed === 0 ? `\nAll ${count} AI allowance route checks passed.` : `\n${failed} of ${count} AI allowance route checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
