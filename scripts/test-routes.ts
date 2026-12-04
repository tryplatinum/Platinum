// Offline checks for every route through the front door (server/http.ts).
// No network and no keys: Supabase is the in-memory stand-in.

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
// What a failure prints is read by the checks below; nothing is shown.
const printed: string[] = []
for (const method of ['warn', 'error'] as const) {
  console[method] = (...args: unknown[]) => {
    printed.push(args.map(String).join(' '))
  }
}

const FIRM = '11111111-1111-4111-8111-111111111111'
const OWNER = '22222222-2222-4222-8222-222222222222'
db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' })
db.table('firm_members').push({ id: 'm1', firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00.000Z' })
db.users.set('owner-token', OWNER)
db.people.set(OWNER, { email: 'avery@northgate.example', confirmed: true })

type Handler = (request: Request) => Promise<Response>
const api = {
  account: await import('../api/account.js'),
  agent: await import('../api/agent.js'),
  ai: await import('../api/ai.js'),
  colleges: await import('../api/colleges.js'),
  dispatch: await import('../api/dispatch.js'),
  documents: await import('../api/documents.js'),
  google: await import('../api/google.js'),
  phone: await import('../api/phone.js'),
  student: await import('../api/student.js'),
  translate: await import('../api/translate.js'),
}
const { limiter } = await import('../server/rateLimit.js')
const { personMessage } = await import('../server/http.js')

let next = 0
const nextAddress = () => `10.42.${Math.floor(next / 250)}.${next++ % 250}`
type Answer = { status: number; body: Record<string, unknown>; headers: Headers; text: string }
interface Send {
  method?: string
  body?: BodyInit | null
  type?: string | null
  token?: string
  url?: string
  from?: string
}
async function send(handler: Handler, init: Send = {}): Promise<Answer> {
  const headers: Record<string, string> = { 'x-forwarded-for': init.from ?? nextAddress() }
  if (init.type !== null) headers['content-type'] = init.type ?? 'application/json'
  if (init.token) headers.authorization = `Bearer ${init.token}`
  const request = new Request(init.url ?? 'http://localhost/api/test', { method: init.method ?? 'POST', headers, body: init.body ?? null, duplex: 'half' } as RequestInit)
  const response = await handler(request)
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    // Not JSON.
  }
  return { status: response.status, body, headers: response.headers, text }
}
const json = (value: unknown) => JSON.stringify(value)
const shaped = (a: Answer) => a.body.ok === false && typeof a.body.code === 'string' && typeof a.body.message === 'string' && a.body.requestId === a.headers.get('x-request-id')
const posts = Object.entries(api).map(([name, mod]) => [name, (mod as { POST: Handler }).POST] as const)

// ── The one front door ──────────────────────────────────────────────────────
{
  const wrongMethod = await Promise.all(posts.map(async ([name, post]) => [name, await send(post, { method: 'PUT', body: '{}' })] as const))
  check('every route answers another method with 405 in the one error shape', wrongMethod.every(([, a]) => a.status === 405 && shaped(a) && a.headers.get('allow') === 'POST'), wrongMethod.filter(([, a]) => a.status !== 405).map(([n]) => n))
  check('every answer carries a request id and cache-control: no-store', wrongMethod.every(([, a]) => /^[0-9a-f-]{36}$/.test(a.headers.get('x-request-id') ?? '') && a.headers.get('cache-control') === 'no-store'))

  // A body over the cap is refused while it arrives, even with no content-length.
  const streamed = () =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 30; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(1_000)))
        controller.close()
      },
    })
  const capped = ['account', 'colleges', 'documents', 'google', 'phone', 'student', 'translate', 'agent', 'dispatch'] as const
  const oversized = await Promise.all(capped.map(async (name) => [name, await send(api[name].POST, { body: streamed(), token: 'owner-token' })] as const))
  check('a body over the cap is refused with 413, counted as it arrives, with no content-length', oversized.every(([, a]) => a.status === 413 && shaped(a)), oversized.map(([n, a]) => `${n}:${a.status}`))

  const jsonRoutes = ['account', 'colleges', 'documents', 'google', 'translate', 'agent', 'ai', 'student'] as const
  const notJson = await Promise.all(jsonRoutes.map(async (name) => [name, await send(api[name].POST, { body: '{}', type: 'text/plain', token: 'owner-token' })] as const))
  check('a JSON route refuses another content type with 415', notJson.every(([, a]) => a.status === 415 && shaped(a)), notJson.map(([n, a]) => `${n}:${a.status}`))

  const malformed = await send(api.documents.POST, { body: '{"action":', token: 'owner-token' })
  check('malformed JSON is a 400 in the one shape', malformed.status === 400 && shaped(malformed))

  // An action must be one of the route's own, never a property every object has.
  for (const name of ['colleges', 'documents', 'google', 'phone'] as const) {
    const proto = await Promise.all(['constructor', 'valueOf', 'toString', '__proto__', 'hasOwnProperty'].map((action) => send(api[name].POST, { body: json({ action }), token: 'owner-token' })))
    check(`${name}: "constructor", "valueOf" and the like are unknown actions, not a 500 or an empty 200`, proto.every((a) => a.status === 400 && shaped(a)), proto.map((a) => a.status))
  }

  const extra = await Promise.all([
    send(api.documents.POST, { body: json({ action: 'open', documentId: OWNER, mode: 'view', firmId: FIRM }), token: 'owner-token' }),
    send(api.colleges.POST, { body: json({ action: 'band', studentId: OWNER, unitids: [1], firmId: FIRM }), token: 'owner-token' }),
    send(api.google.POST, { body: json({ action: 'status', userId: OWNER }), token: 'owner-token' }),
    send(api.phone.POST, { body: json({ action: 'status', userId: OWNER }), token: 'owner-token' }),
    send(api.translate.POST, { body: json({ proposalId: OWNER, firmId: FIRM }), token: 'owner-token' }),
    send(api.agent.POST, { body: json({ studentId: null, message: 'hi', firmId: FIRM }), token: 'owner-token' }),
    send(api.account.POST, { body: json({ action: 'firm', firmId: FIRM }), token: 'owner-token' }),
    send(api.ai.POST, { body: json({ feature: 'readNotes', input: {}, model: 'other' }), token: 'owner-token' }),
  ])
  check('a key a request does not take is refused with 400, never ignored', extra.every((a) => a.status === 400 && shaped(a)), extra.map((a) => a.status))

  const badIds = await Promise.all([
    send(api.documents.POST, { body: json({ action: 'open', documentId: 'not-a-uuid' }), token: 'owner-token' }),
    send(api.translate.POST, { body: json({ proposalId: "1' or 1=1" }), token: 'owner-token' }),
    send(api.google.POST, { body: json({ action: 'unlink', id: '../../etc' }), token: 'owner-token' }),
    send(api.agent.GET, { method: 'GET', type: null, url: 'http://localhost/api/agent?progress=not-a-uuid', token: 'owner-token' }),
  ])
  check('an id that is not a uuid is refused with 400 before anything is read', badIds.every((a) => a.status === 400 && shaped(a)), badIds.map((a) => a.status))

  const unknownQuery = await send(api.agent.GET, { method: 'GET', type: null, url: 'http://localhost/api/agent?studentId=null&firm=x', token: 'owner-token' })
  check('an unknown query key is refused', unknownQuery.status === 400 && shaped(unknownQuery))

  // A database failure reaches the caller as a fixed sentence, never the database's words.
  db.missing.add('agent_proposals')
  const dbFail = await send(api.translate.POST, { body: json({ proposalId: OWNER }), token: 'owner-token' })
  db.missing.delete('agent_proposals')
  check('a database error is a 500 in the one shape with none of the database’s words', dbFail.status === 500 && shaped(dbFail) && !/schema cache|agent_proposals|PGRST/i.test(dbFail.text), dbFail.text)
  check('the server’s log line names the request', printed.some((line) => line.includes(String(dbFail.body.requestId))))
  check('a database sentence written for a person is passed on', personMessage('Choose a student first.', 'x') === 'Choose a student first.')
  check('Postgres’s own words are not', ['permission denied for table students', 'new row violates row-level security policy for table "x"', 'Relation "students" does not exist.', 'duplicate key value violates unique constraint "x"'].every((m) => personMessage(m, 'fallback') === 'fallback'))

  // A missing setting is a 503 that names it and never a value.
  const savedKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  delete process.env.SUPABASE_SERVICE_ROLE_KEY
  const noService = await send(api.dispatch.POST, { type: null, token: 'owner-token' })
  process.env.SUPABASE_SERVICE_ROLE_KEY = savedKey
  check('a missing setting is a 503 that names it', noService.status === 503 && shaped(noService) && String(noService.body.message).includes('SUPABASE_SERVICE_ROLE_KEY') && !noService.text.includes(String(savedKey)), noService.text)

  // GET /api/ai tells nobody but a member whether drafts are real or which model runs.
  const anonymous = await send(api.ai.GET, { method: 'GET', type: null })
  const member = await send(api.ai.GET, { method: 'GET', type: null, token: 'owner-token' })
  check('GET /api/ai says nothing about the key or the model to someone not signed in', anonymous.status === 401 && !('hasKey' in anonymous.body) && !('model' in anonymous.body), anonymous.text)
  check('…and tells a member', member.status === 200 && member.body.hasKey === true)

  // The phone's Shortcut keeps working: its request is read whatever its content type, and its answer stays flat.
  const shortcut = await send(api.phone.POST, { body: json({ action: 'claim' }), type: 'text/plain', token: 'not-a-device-key' })
  check('the Shortcut’s claim is read whatever its content type, and still gets a flat answer', shortcut.status === 401 && 'next' in shortcut.body, shortcut.text)
}

// ── Limits on the routes that had none, or only some ────────────────────────
{
  limiter.forget()
  const translateBurst: number[] = []
  for (let i = 0; i < 31; i++) translateBurst.push((await send(api.translate.POST, { body: json({ proposalId: OWNER }), token: 'owner-token', from: `10.50.0.${i}` })).status)
  check('translate is limited per person, whatever the address', translateBurst.slice(0, 30).every((s) => s !== 429) && translateBurst[30] === 429, translateBurst.slice(-3))

  limiter.forget()
  const dispatchBurst: number[] = []
  for (let i = 0; i < 121; i++) dispatchBurst.push((await send(api.dispatch.POST, { type: null, token: 'owner-token', from: `10.51.${Math.floor(i / 250)}.${i % 250}` })).status)
  check('dispatch is limited per person, and answers as before below the limit', dispatchBurst.slice(0, 120).every((s) => s === 200) && dispatchBurst[120] === 429, dispatchBurst.slice(-2))

  limiter.forget()
  const reads: number[] = []
  for (let i = 0; i < 601; i++) reads.push((await send(api.agent.GET, { method: 'GET', type: null, url: `http://localhost/api/agent?progress=${OWNER}`, token: 'owner-token', from: `10.52.${Math.floor(i / 250)}.${i % 250}` })).status)
  check('the assistant’s GET is limited per person', reads.slice(0, 600).every((s) => s === 200) && reads[600] === 429, reads.slice(-2))

  limiter.forget()
  const pairs: number[] = []
  for (let i = 0; i < 11; i++) pairs.push((await send(api.phone.POST, { body: json({ action: 'pair', code: 'ZZZZ99' }), from: '10.53.0.1' })).status)
  check('setup codes are limited to 10 tries per address', pairs.slice(0, 10).every((s) => s !== 429) && pairs[10] === 429, pairs.slice(-2))

  limiter.forget()
  const ai: number[] = []
  for (let i = 0; i < 31; i++) ai.push((await send(api.ai.POST, { body: json({ feature: 'nope', input: {} }), token: 'owner-token', from: `10.54.0.${i}` })).status)
  check('AI requests are limited per person', ai.slice(0, 30).every((s) => s === 400) && ai[30] === 429, ai.slice(-2))
}

globalThis.fetch = realFetch
console.log(failed === 0 ? `\nAll ${count} route checks passed.` : `\n${failed} of ${count} route checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
