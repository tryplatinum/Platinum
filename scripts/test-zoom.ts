// Offline checks for a counselor's Zoom connection. No keys and no network:
// Zoom is the invented account in server/zoom/fake.ts, and Supabase is the
// in-memory stand-in. Any request to a real address fails the run.
//
//   node --import tsx scripts/test-zoom.ts     (also part of npm run test:notes)

import { readdirSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { ZOOM_SCOPES } from '../shared/zoom.js'
import { GET, POST } from '../api/zoom.js'
import { leaveFirm, removeMember } from '../server/account.js'
import type { Caller } from '../server/supabase.js'
import type { Database } from '../src/lib/database.types.js'
import { zoom } from '../server/zoom/config.js'
import { STATE_COOKIE, ZoomError, accessTokenFor, connectionStatus, disconnect, forgetAccessTokens, startConnect } from '../server/zoom/connection.js'
import { decryptToken, newNonce, signState } from '../server/zoom/secrets.js'
import { resetFakeZoom } from '../server/zoom/fake.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
function check(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.ZOOM_LINKS = 'on'
process.env.ZOOM_FAKE = '1'
process.env.ZOOM_TOKEN_KEY = Buffer.alloc(32, 9).toString('base64')
process.env.PLATINUM_DEV_SERVER = '1'
delete process.env.ZOOM_FAKE_STATE
delete process.env.ZOOM_CLIENT_ID
delete process.env.ZOOM_CLIENT_SECRET
delete process.env.ZOOM_REDIRECT_URI
delete process.env.NODE_ENV
delete process.env.VERCEL
delete process.env.GOOGLE_CLIENT_ID
delete process.env.GOOGLE_CLIENT_SECRET
delete process.env.GOOGLE_TOKEN_KEY
delete process.env.GOOGLE_FAKE

const lines: string[] = []
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  console[method] = (...args: unknown[]) => {
    const text = args.map(String).join(' ')
    lines.push(text)
    if (method === 'log') process.stdout.write(`${text}\n`)
  }
}

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch

const calls: string[] = []
let rowsAtRevoke: number
const original = zoom.fetch
zoom.fetch = (url, init) => {
  const path = new URL(url).pathname
  calls.push(path)
  if (path === '/oauth/revoke') rowsAtRevoke = db.table('zoom_connections').length
  return original(url, init)
}

const FIRM = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const OTHER = '33333333-3333-4333-8333-333333333333'
const COUNSELOR = '44444444-4444-4444-8444-444444444444'
db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' })
db.table('firm_members').push(
  { firm_id: FIRM, user_id: USER, role: 'owner', display_name: 'Avery Stone' },
  { firm_id: FIRM, user_id: OTHER, role: 'owner', display_name: 'Jo Reyes' },
  { firm_id: FIRM, user_id: COUNSELOR, role: 'counselor', display_name: 'Dana Cho' },
)
db.users.set('owner-token', USER)
db.users.set('counselor-token', COUNSELOR)
db.rpc('remove_member', () => ({ google: false, phone: false, cancelled: 0 }))
db.rpc('leave_firm', () => ({}))

type SignedIn = Extract<Caller, { ok: true }>
const callerFor = (userId: string, role: 'owner' | 'counselor'): SignedIn => ({
  ok: true,
  userId,
  firmId: FIRM,
  role,
  client: createClient<Database>(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false, autoRefreshToken: false } }),
})
const owner = callerFor(USER, 'owner')
const counselor = callerFor(COUNSELOR, 'counselor')
const KEY = process.env.ZOOM_TOKEN_KEY
const cookieOf = (setCookie: string) => setCookie.split(';')[0]

const post = (action: string, token = 'owner-token') =>
  POST(new Request('http://localhost/api/zoom', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-forwarded-for': `10.8.0.${posts++}` }, body: JSON.stringify({ action }) }))
let posts = 1

async function bodyOf(response: Response): Promise<{ status: number; code?: string; message?: string; data?: { url?: string; zoomLinks?: boolean; connected?: boolean; reconnect?: boolean } }> {
  const status = response.status
  const body = (await response.json()) as { code?: string; message?: string; data?: { url?: string; zoomLinks?: boolean; connected?: boolean; reconnect?: boolean } }
  return { status, ...body }
}

// ── The switch off ──────────────────────────────────────────────────────────

delete process.env.ZOOM_LINKS
{
  const answers = await Promise.all([post('status'), post('connect'), post('disconnect'), GET(new Request('http://localhost/api/zoom?code=zoom-code-SECRET&state=abc'))])
  const parsed = await Promise.all(answers.map(bodyOf))
  const same = parsed.every((a) => a.status === parsed[0].status && a.code === parsed[0].code && a.message === parsed[0].message)
  check('the switch off refuses every action with one error', same && parsed[0].code === 'zoom_off' && parsed[0].status === 404, parsed.map((a) => a.code).join(','))
  const stranger = await post('status', '')
  check('…and someone not signed in is refused too', stranger.status === 401)
}
process.env.ZOOM_LINKS = 'on'

// ── Consent asks only for the three meeting scopes ─────────────────────────

{
  process.env.ZOOM_FAKE = ''
  process.env.ZOOM_CLIENT_ID = 'zoom-client-id'
  process.env.ZOOM_CLIENT_SECRET = 'zoom-client-secret-value'
  const { url } = startConnect(owner, new Request('https://app.example/api/zoom'))
  const scope = new URL(url).searchParams.get('scope')?.split(' ') ?? []
  const host = new URL(url)
  check(
    'consent asks only for the three meeting scopes',
    host.hostname === 'zoom.us' && host.pathname === '/oauth/authorize' && scope.join(' ') === ZOOM_SCOPES.join(' ') && !url.includes('admin') && !url.includes('user:read') && !url.includes('optional_scope') && !url.includes('include_granted_scopes') && !url.includes('zoom-client-secret-value'),
  )
  process.env.ZOOM_FAKE = '1'
  delete process.env.ZOOM_CLIENT_ID
  delete process.env.ZOOM_CLIENT_SECRET
}

// ── State ───────────────────────────────────────────────────────────────────

const page = (path: string, cookie?: string) => GET(new Request(`http://localhost${path}`, { headers: { ...(cookie ? { cookie } : {}), 'x-forwarded-for': `10.8.1.${gets++}` } }))
let gets = 1
const landed = async (response: Response) => new URL(response.headers.get('location') ?? 'http://localhost/missing', 'http://localhost').searchParams.get('zoom')

{
  const nonce = newNonce()
  const state = signState({ userId: USER, firmId: FIRM, gmail: false }, nonce, KEY, Date.now() - 700_000)
  const expired = await page(`/api/zoom?code=fake-code&state=${encodeURIComponent(state)}`, `${STATE_COOKIE}=${nonce}`)
  check('an expired state is refused', (await landed(expired)) === 'failed' && db.table('zoom_connections').length === 0)

  const fresh = newNonce()
  const good = signState({ userId: USER, firmId: FIRM, gmail: false }, fresh, KEY)
  const flipped = `${good.slice(0, -2)}${good.endsWith('a') ? 'b' : 'a'}`
  const bad = await page(`/api/zoom?code=zoom-code-SECRET&state=${encodeURIComponent(flipped)}`, `${STATE_COOKIE}=${fresh}`)
  check('a bad state is refused', (await landed(bad)) === 'failed' && db.table('zoom_connections').length === 0)

  const missing = await page(`/api/zoom?code=zoom-code-SECRET&state=${encodeURIComponent(good)}`)
  check('a missing cookie is refused', (await landed(missing)) === 'failed' && db.table('zoom_connections').length === 0)

  const before = calls.length
  const strangerNonce = newNonce()
  const strangerState = signState({ userId: '55555555-5555-4555-8555-555555555555', firmId: FIRM, gmail: false }, strangerNonce, KEY)
  const stranger = await page(`/api/zoom?code=fake-code&state=${encodeURIComponent(strangerState)}`, `${STATE_COOKIE}=${strangerNonce}`)
  check('a non-member is refused at the redirect, before any token exchange', (await landed(stranger)) === 'failed' && calls.length === before && db.table('zoom_connections').length === 0)
}

// ── Connect, store, rotate ──────────────────────────────────────────────────

async function connect(who: SignedIn): Promise<boolean> {
  const started = startConnect(who, new Request('http://localhost/api/zoom'))
  const response = await page(new URL(started.url).pathname + new URL(started.url).search, cookieOf(started.setCookie))
  return (await landed(response)) === 'connected'
}

{
  check('a refused code stores nothing', !(await (async () => {
    process.env.ZOOM_FAKE_STATE = 'refused'
    const ok = await connect(owner)
    delete process.env.ZOOM_FAKE_STATE
    return ok
  })()) && db.table('zoom_connections').length === 0)

  resetFakeZoom()
  check('connecting stores the connection', await connect(owner))
  const row = db.table('zoom_connections').find((r) => r.user_id === USER)
  const stored = String(row?.refresh_token_encrypted ?? '')
  const plain = stored.startsWith('v1.') ? decryptToken(stored, USER, KEY) : ''
  check('the refresh token is stored encrypted, never in plain text', stored.startsWith('v1.') && plain.startsWith('fake-zoom-refresh-') && !stored.includes(plain) && !stored.includes('fake-zoom'))
  check('the granted scopes are the three meeting scopes', JSON.stringify(row?.scopes) === JSON.stringify([...ZOOM_SCOPES]))

  forgetAccessTokens()
  const token = await accessTokenFor({ userId: USER, firmId: FIRM })
  const rotated = decryptToken(String(db.table('zoom_connections')[0].refresh_token_encrypted), USER, KEY)
  check('a refresh returns an access token and saves the rotated refresh token', token.startsWith('fake-zoom-access-') && rotated !== plain && rotated.startsWith('fake-zoom-refresh-'))

  const before = calls.length
  rowsAtRevoke = -1
  const status = await disconnect(owner)
  check('disconnect revokes and then deletes', calls.slice(before).includes('/oauth/revoke') && rowsAtRevoke === 1 && db.table('zoom_connections').length === 0 && status.connected === false)
}

// ── A failed refresh ────────────────────────────────────────────────────────

{
  resetFakeZoom()
  forgetAccessTokens()
  check('connected again', await connect(owner))
  process.env.ZOOM_FAKE_STATE = '500'
  forgetAccessTokens()
  let code = ''
  try {
    await accessTokenFor({ userId: USER, firmId: FIRM })
  } catch (error) {
    code = error instanceof ZoomError ? error.code : 'throw'
  }
  const row = db.table('zoom_connections')[0]
  check('a 500 from Zoom does not mark the connection reconnect', code === 'zoom' && row?.last_error == null)

  process.env.ZOOM_FAKE_STATE = 'expired'
  forgetAccessTokens()
  code = ''
  try {
    await accessTokenFor({ userId: USER, firmId: FIRM })
  } catch (error) {
    code = error instanceof ZoomError ? error.code : 'throw'
  }
  const after = await connectionStatus(owner)
  check('a failed refresh leads to reconnect', code === 'reconnect' && after.reconnect === true && db.table('zoom_connections')[0]?.last_error === 'reconnect')
  delete process.env.ZOOM_FAKE_STATE
}

// ── Removing and leaving ────────────────────────────────────────────────────

{
  resetFakeZoom()
  db.table('zoom_connections').splice(0)
  forgetAccessTokens()
  check('the counselor can connect', await connect(counselor))
  const before = calls.length
  rowsAtRevoke = -1
  const removed = await removeMember(owner, COUNSELOR)
  check('removing a member revokes and deletes', removed.cancelled === 0 && calls.slice(before).includes('/oauth/revoke') && rowsAtRevoke === 1 && !db.table('zoom_connections').some((r) => r.user_id === COUNSELOR))

  resetFakeZoom()
  check('the owner can connect', await connect(owner))
  const leaveBefore = calls.length
  rowsAtRevoke = -1
  await leaveFirm(owner)
  check('leaving revokes and deletes', calls.slice(leaveBefore).includes('/oauth/revoke') && rowsAtRevoke === 1 && !db.table('zoom_connections').some((r) => r.user_id === USER))
}

// ── Where the stored token can go ──────────────────────────────────────────

{
  const files = (dir: string): string[] =>
    readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []))
  const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const serverFiles = [...files('server'), ...files('api'), ...files('shared')]
  const naming = serverFiles.filter((f) => source(f).includes('zoom_connections') && source(f).includes('refresh_token_encrypted'))
  check('only the Zoom connection module reads or writes the stored token', naming.length === 1 && naming[0] === 'server/zoom/connection.ts', naming.join(', '))
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url)).map((f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')).join('\n')
  check('no migration gives the signed-in or anonymous roles any right on the Zoom table', !/grant[^;]*on\s+(table\s+)?(public\.)?zoom_connections[^;]*to[^;]*(authenticated|anon|public)\b/i.test(migrations))
}

// ── Logs ────────────────────────────────────────────────────────────────────

{
  const leaked = lines.filter((line) => /fake-code|fake-zoom-|zoom-code-SECRET|counselor@zoom\.example|zoom-client-secret/.test(line))
  check('no token, code or email appears in any log line', leaked.length === 0, leaked.length ? `${leaked.length} line(s)` : '')
}

console.log(failed === 0 ? `\nAll Zoom checks passed.` : `\n${failed} Zoom checks FAILED.`)
if (failed) process.exit(1)
