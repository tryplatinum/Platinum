// Offline checks for GET /api/health: what an uptime check may learn, and
// nothing more. Supabase is the in-memory stand-in; no network, no keys.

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

const SECRETS = {
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-value-never-shown',
  ANTHROPIC_API_KEY: 'anthropic-value-never-shown',
  GOOGLE_CLIENT_ID: 'client-id-value-never-shown',
  GOOGLE_CLIENT_SECRET: 'client-secret-value-never-shown',
  GOOGLE_TOKEN_KEY: 'token-key-value-never-shown',
}
process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
for (const [name, value] of Object.entries(SECRETS)) process.env[name] = value
process.env.TRANSPORT_EMAIL = 'gmail'
delete process.env.TRANSPORT_TEXT
delete process.env.RECORDING
delete process.env.DRAFTS_SINCE
process.env.VERCEL_GIT_COMMIT_SHA = 'abcdef0123456789abcdef0123456789abcdef01'
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.VERCEL
delete process.env.NODE_ENV

const db = fakeSupabase()
let reachable = true
const realFetch = globalThis.fetch
const asked: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  asked.push(`${url.pathname}${url.search} auth=${new Headers(init?.headers).get('authorization') ?? ''}`)
  if (!reachable) throw new TypeError('fetch failed')
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${url.origin}`)
}) as typeof fetch
for (const method of ['warn', 'error'] as const) console[method] = () => undefined

const { GET } = await import('../api/health.js')
let next = 0
async function get(init: { method?: string; from?: string; token?: string } = {}) {
  const headers: Record<string, string> = { 'x-forwarded-for': init.from ?? `10.77.0.${next++}` }
  if (init.token) headers.authorization = `Bearer ${init.token}`
  const response = await GET(new Request('http://localhost/api/health', { method: init.method ?? 'GET', headers }))
  const text = await response.text()
  return { status: response.status, text, body: JSON.parse(text) as Record<string, unknown>, headers: response.headers }
}

{
  const up = await get()
  check('with no sign-in, a reachable database answers 200', up.status === 200 && up.body.ok === true && up.body.database === true, up.text)
  check('the settings are true or false by group, and nothing else', JSON.stringify(up.body.settings) === JSON.stringify({ database: true, ai: true, google: true, email: true, text: false, transcriptDrafts: false }), up.body.settings)
  check('the answer has only ok, database, settings and commit', JSON.stringify(Object.keys(up.body).sort()) === JSON.stringify(['commit', 'database', 'ok', 'settings']), Object.keys(up.body))
  check('the commit is seven characters', up.body.commit === 'abcdef0', up.body.commit)
  check('no setting value is in the answer', Object.values(SECRETS).every((value) => !up.text.includes(value)))
  check('no setting name is in the answer', Object.keys(SECRETS).every((name) => !up.text.includes(name)) && !up.text.includes('SUPABASE'))
  check('cache-control is no-store and a request id is set', up.headers.get('cache-control') === 'no-store' && Boolean(up.headers.get('x-request-id')))
  const read = asked.find((line) => line.includes('/rest/v1/firms'))
  check('the database is read with the public key only, never the service role', Boolean(read) && !read!.includes(SECRETS.SUPABASE_SERVICE_ROLE_KEY), asked)
}

{
  // Drafting from transcripts: RECORDING on and DRAFTS_SINCE a real YYYY-MM-DD day. The day is never shown.
  const drafts = async () => {
    const answer = await get()
    return { on: (answer.body.settings as Record<string, unknown>).transcriptDrafts, text: answer.text }
  }
  process.env.RECORDING = 'on'
  delete process.env.DRAFTS_SINCE
  check('with RECORDING on and DRAFTS_SINCE unset, transcript drafting shows as not set', (await drafts()).on === false)
  for (const odd of ['2026-13-40', 'yesterday', '2026-02-30', '2026-12-07T00:00:00Z', '20261207']) {
    process.env.DRAFTS_SINCE = odd
    const answer = await drafts()
    check(`…and with DRAFTS_SINCE "${odd}" (not a real day) as not set, the value never repeated`, answer.on === false && !answer.text.includes(odd))
  }
  process.env.DRAFTS_SINCE = '2026-12-07'
  const set = await drafts()
  check('with a real day it shows as set, true and nothing more, the day never shown', set.on === true && !set.text.includes('2026-12-07') && !set.text.includes('DRAFTS_SINCE'))
  process.env.RECORDING = 'off'
  check('…and with RECORDING off it shows false whatever the day', (await drafts()).on === false)
  delete process.env.RECORDING
  delete process.env.DRAFTS_SINCE
}

{
  reachable = false
  const down = await get()
  check('an unreachable database answers 503 with database false', down.status === 503 && down.body.ok === false && down.body.database === false, down.text)
  reachable = true
}

{
  delete process.env.VERCEL_GIT_COMMIT_SHA
  const noCommit = await get()
  check('with no commit from the platform, commit is null', noCommit.body.commit === null)
  process.env.VERCEL_GIT_COMMIT_SHA = 'not a commit'
  const odd = await get()
  check('a commit that is not hexadecimal is not repeated', odd.body.commit === null && !odd.text.includes('not a commit'))
}

{
  const post = await get({ method: 'POST' })
  check('another method is refused with 405', post.status === 405)
  const statuses: number[] = []
  for (let i = 0; i < 61; i++) statuses.push((await get({ from: '10.88.0.1' })).status)
  check('one address is limited to 60 in the window', statuses.slice(0, 60).every((s) => s !== 429) && statuses[60] === 429, statuses.slice(-2))
}

globalThis.fetch = realFetch
console.log(failed === 0 ? `\nAll ${count} health checks passed.` : `\n${failed} of ${count} health checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
