// Offline checks for the student's link at /api/student, and for where its
// secret may appear. No keys, no network: Supabase is the in-memory stand-in
// in scripts/fakeSupabase.ts. What the database enforces about a member's
// writes to a link is scripts/test-student-links-db.ts.
//
//   node --import tsx scripts/test-student-links.ts      (also run by npm run test:notes)

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { STUDENT_TOKEN_HEADER } from '../shared/constants.js'
import { studentLinkUrl } from '../shared/dispatch.js'
import { GET as studentGet } from '../api/student.js'
import { limiter } from '../server/rateLimit.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
// Nothing here may print a token.
const printed: string[] = []
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const real = console[method].bind(console)
  console[method] = (...args: unknown[]) => {
    printed.push(args.map(String).join(' '))
    if (method === 'log') real(...args)
  }
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const FIRM = '11111111-1111-4111-8111-111111111111'
const EMILY = '22222222-2222-4222-8222-222222222222'
const MAYA = '33333333-3333-4333-8333-333333333333'
const day = new Date().toISOString().slice(0, 10)
db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' })
db.table('firm_members').push({ firm_id: FIRM, user_id: '44444444-4444-4444-8444-444444444444', role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00Z' })
db.table('students').push(
  { id: EMILY, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', grad_year: 2027, archived: false, onboarded_on: day },
  { id: MAYA, firm_id: FIRM, first_name: 'Maya', last_name: 'Ruiz', grad_year: 2027, archived: true, onboarded_on: day },
)
const live = new Date(Date.now() + 86_400_000).toISOString()
const tokenOf = (letter: string) => letter.repeat(43)
const link = (token: string, student: string, extra: Record<string, unknown> = {}) =>
  db.table('student_links').push({ id: `link-${token.slice(0, 3)}-${student.slice(0, 4)}`, firm_id: FIRM, student_id: student, token_hash: sha(token), revoked_at: null, expires_at: live, ...extra })
link(tokenOf('E'), EMILY)
link(tokenOf('M'), MAYA)
link(tokenOf('R'), EMILY, { revoked_at: new Date().toISOString() })
link(tokenOf('X'), EMILY, { expires_at: new Date(Date.now() - 1000).toISOString() })

let from = 0
const get = async (token: string, address = `10.20.0.${from++ % 250}`) => {
  const answer = await studentGet(new Request('http://localhost/api/student', { headers: { 'x-forwarded-for': address, [STUDENT_TOKEN_HEADER]: token } }))
  return { status: answer.status, text: await answer.text() }
}

// ── Which links open ────────────────────────────────────────────────────────
{
  const emily = await get(tokenOf('E'))
  check('a live link opens the student’s page', emily.status === 200 && emily.text.includes('Emily'), String(emily.status))
  const unknown = await get('U'.repeat(43))
  const archived = await get(tokenOf('M'))
  const revoked = await get(tokenOf('R'))
  const expired = await get(tokenOf('X'))
  check('an archived student’s link opens nothing', archived.status === 404 && !archived.text.includes('Maya'), archived.text)
  check('…and it is the same answer, word for word, as an unknown, revoked or expired link', [archived, revoked, expired].every((a) => a.status === unknown.status && a.text.replace(/"requestId":"[^"]*"/, '') === unknown.text.replace(/"requestId":"[^"]*"/, '')), `${archived.status} ${revoked.status} ${expired.status} ${unknown.status}`)
}

// ── Guessing is limited ─────────────────────────────────────────────────────
{
  limiter.forget()
  // Tokens that share their first characters, sent from many addresses, as a guesser spreading out would.
  const prefix = 'Gq7Zp1aB'
  let refusedAt = 0
  for (let i = 0; i < 200 && !refusedAt; i++) {
    const guess = (prefix + i.toString(36).padStart(35, '0')).slice(0, 43)
    if ((await get(guess, `10.30.${i % 250}.${i}`)).status === 429) refusedAt = i + 1
  }
  check('guesses that share a beginning are limited, however many addresses they come from', refusedAt > 0 && refusedAt <= 61, String(refusedAt))

  limiter.forget()
  let missesUntil = 0
  for (let i = 0; i < 100 && !missesUntil; i++) {
    const guess = `${i.toString(36).padStart(8, 'k')}${'0'.repeat(35)}`.slice(0, 43)
    if ((await get(guess, '10.40.0.1')).status === 429) missesUntil = i + 1
  }
  check('one address that keeps sending links that do not open is stopped well before the general limit', missesUntil > 0 && missesUntil <= 21, String(missesUntil))
  limiter.forget()
  let ownStopped = false
  for (let i = 0; i < 50; i++) if ((await get(tokenOf('E'), '10.40.0.2')).status !== 200) ownStopped = true
  check('a student who reloads their own page fifty times is not stopped', !ownStopped)
}

// ── The secret never goes in a path, a log, or a referrer ───────────────────
{
  const address = studentLinkUrl('https://app.example', tokenOf('E'))
  check('a link the app makes carries the secret after #, which a browser never sends to a server', address === `https://app.example/s#${tokenOf('E')}`)
  check('nothing printed while answering held a secret or its hash', printed.every((line) => !line.includes(tokenOf('E')) && !line.includes(sha(tokenOf('E'))) && !line.includes(tokenOf('M'))), printed.find((line) => line.includes(tokenOf('E'))) ?? '')
  const routes = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  check('the app no longer opens a link with the secret in the path (/s/<secret>)', !/path="\/s\/:token"[^>]*element=\{<StudentLinkLayout/.test(routes) && /path="\/s\/\*"/.test(routes))
  const layout = readFileSync(new URL('../src/screens/student/StudentLinkLayout.tsx', import.meta.url), 'utf8')
  check('the page reads the secret from the fragment only', !/useParams/.test(layout) && /location\.hash/.test(layout))
  check('…and tells the browser to send no referrer from it', /no-referrer/.test(layout))
  const server = readFileSync(new URL('../api/student.ts', import.meta.url), 'utf8')
  check('the server takes the secret from a header only, never from the address', /STUDENT_TOKEN_HEADER/.test(server) && !/url\.pathname|searchParams\.get\(['"]token/.test(server))
}

console.log(failed === 0 ? `\nAll ${count} student link checks passed.` : `\n${failed} of ${count} student link checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
