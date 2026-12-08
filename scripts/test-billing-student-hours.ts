// Offline checks for the one thing of billing a student may see: their hours
// left, and only while the firm has "Students see hours left" on. The database
// function student_hours_left() in the whole migration chain (PGlite), against
// minutesLeft() in shared/billing.ts; then GET /api/student with the in-memory
// Supabase stand-in, by link and by sign-in, cut to the contract. No keys, no
// network.
//
//   node --import tsx scripts/test-billing-student-hours.ts      (part of npm run test:notes)

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { BillingOverview, addDays, minutesLeft } from '../shared/billing'
import { STUDENT_TOKEN_HEADER } from '../shared/constants.js'
import type { StudentHomeCounts } from '../shared/studentApi'
import { GET as studentGet } from '../api/student.js'
import { readHome } from '../src/services/studentHome'
import { chain, type Db } from './pgliteChain'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b)

// ── The database ────────────────────────────────────────────────────────────

const { db } = await chain()
type Answer = { ok: true; rows: Record<string, unknown>[] } | { ok: false; message: string }
const ROLLBACK = 'student-hours-rollback'

/** One statement as a signed-in person (their user id), 'anon', or 'service'. With `keep` false it is rolled back. */
async function run(who: string, sql: string, params: unknown[] = [], keep = true): Promise<Answer> {
  let answer: Answer | undefined
  try {
    await db.transaction(async (tx: Db) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'anon' || who === 'service' ? '' : who])
      await tx.exec(`set local role ${who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`)
      answer = { ok: true, rows: (await tx.query<Record<string, unknown>>(sql, params)).rows }
      if (!keep) throw new Error(ROLLBACK)
    })
  } catch (error) {
    const message = (error as { message?: string }).message ?? String(error)
    if (message !== ROLLBACK) answer = { ok: false, message }
  }
  return answer!
}
async function v1<T = unknown>(who: string, sql: string, params: unknown[] = []): Promise<T> {
  const a = await run(who, sql, params)
  if (!a.ok) throw new Error(`${sql.slice(0, 80)}: ${a.message}`)
  return a.rows[0]?.v as T
}
const svc = (sql: string, params: unknown[] = []) => v1('service', sql, params)
const hoursLeft = (firm: string, student: string) => v1<Record<string, unknown> | null>('service', 'select public.student_hours_left($1, $2) v', [firm, student])

async function person(): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, `${id.slice(0, 8)}@people.example`])
  return id
}

interface Firm {
  id: string
  owner: string
  counselor: string
  today: string
  meeting: string
}
async function makeFirm(name: string): Promise<Firm> {
  const owner = await person()
  const counselor = await person()
  const id = await v1<string>(owner, 'select public.create_firm($1, $2) v', [name, 'Avery Stone'])
  await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [id, counselor])
  const o = BillingOverview.parse(await v1(owner, 'select public.billing_overview() v'))
  return { id, owner, counselor, today: o.today, meeting: o.services.find((s) => s.name === 'Meeting')!.id }
}
async function addStudent(f: Firm, first: string): Promise<string> {
  const id = randomUUID()
  await svc(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, $3, 'Example', 2027)`, [id, f.id, first])
  return id
}
async function addPlan(f: Firm, student: string, kind: string, start: string, included?: number): Promise<void> {
  await v1(f.owner, `insert into public.student_plans (firm_id, student_id, kind, name, period_start, included_minutes) values ($1, $2, $3, 'A plan', $4, $5)`, [f.id, student, kind, start, included ?? null])
}
async function logTime(f: Firm, student: string, date: string, minutes: number): Promise<void> {
  await v1(f.counselor, 'select public.log_time($1::jsonb) v', [JSON.stringify({ studentId: student, serviceId: f.meeting, date, minutes, note: 'Private note.' })])
}
const turn = (f: Firm, on: boolean) => svc('update public.billing_settings set students_see_hours = $2 where firm_id = $1', [f.id, on])

const A = await makeFirm('Firm A')
const B = await makeFirm('Firm B')
const month = A.today.slice(0, 7)
const lastMonth = addDays(`${month}-01`, -1)

// Firm A: a package (part used, one entry before it started), a retainer (last month's and this month's hours), one over its package, an hourly, a fixed, and one with no plan.
const pkg = await addStudent(A, 'Uma')
const ret = await addStudent(A, 'Ravi')
const over = await addStudent(A, 'Olu')
const hourly = await addStudent(A, 'Hana')
const fixed = await addStudent(A, 'Faye')
const none = await addStudent(A, 'Nell')
await addPlan(A, pkg, 'hours_package', addDays(A.today, -60), 600)
await addPlan(A, ret, 'retainer', addDays(A.today, -200), 240)
await addPlan(A, over, 'hours_package', addDays(A.today, -30), 120)
await addPlan(A, hourly, 'hourly', addDays(A.today, -30))
await addPlan(A, fixed, 'fixed', addDays(A.today, -30))
await logTime(A, pkg, addDays(A.today, -90), 60)
await logTime(A, pkg, addDays(A.today, -10), 45)
await logTime(A, pkg, A.today, 90)
await logTime(A, ret, lastMonth, 120)
await logTime(A, ret, `${month}-01`, 75)
await logTime(A, over, addDays(A.today, -3), 150)
await logTime(A, hourly, A.today, 60)
await logTime(A, fixed, A.today, 60)
await logTime(A, none, A.today, 60)
// Firm B: a package of its own, with its own hours.
const bee = await addStudent(B, 'Bea')
await addPlan(B, bee, 'hours_package', addDays(B.today, -30), 300)
await logTime(B, bee, B.today, 30)

{
  for (const s of [pkg, ret, over, hourly, fixed, none]) check(`off (the default): nothing for ${s === pkg ? 'a package' : s === ret ? 'a retainer' : 'a student'}`, (await hoursLeft(A.id, s)) === null)

  await turn(A, true)
  await turn(B, true)
  const o = BillingOverview.parse(await v1(A.owner, 'select public.billing_overview() v'))
  const want = (student: string) => minutesLeft(o.plans.find((p) => p.studentId === student && p.active)!, o.entries, o.today)
  const p = await hoursLeft(A.id, pkg)
  const r = await hoursLeft(A.id, ret)
  const x = await hoursLeft(A.id, over)
  check('on, a package: minutes left are minutesLeft()', same(p, { leftMinutes: want(pkg), perMonth: false }) && want(pkg) === 600 - 45 - 90, JSON.stringify(p))
  check('on, a retainer: this month’s minutes left are minutesLeft()', same(r, { leftMinutes: want(ret), perMonth: true }) && want(ret) === 240 - 75, JSON.stringify(r))
  check('on, over a package: below zero, as minutesLeft()', same(x, { leftMinutes: want(over), perMonth: false }) && want(over) === -30, JSON.stringify(x))
  for (const answer of [p, r, x]) check('the answer has exactly leftMinutes and perMonth', same(Object.keys(answer ?? {}).sort(), ['leftMinutes', 'perMonth']), JSON.stringify(answer))
  check('on, an hourly plan: nothing', (await hoursLeft(A.id, hourly)) === null)
  check('on, a fixed plan: nothing', (await hoursLeft(A.id, fixed)) === null)
  check('on, no plan: nothing', (await hoursLeft(A.id, none)) === null)

  // Another firm's, another student's.
  check('firm A’s id with firm B’s student: nothing', (await hoursLeft(A.id, bee)) === null)
  check('firm B’s id with firm A’s student: nothing', (await hoursLeft(B.id, pkg)) === null)
  check('firm B’s own student: their own hours only', same(await hoursLeft(B.id, bee), { leftMinutes: 270, perMonth: false }))
  await turn(B, false)
  check('firm B turning it off changes nothing of firm A’s', same(await hoursLeft(A.id, pkg), p) && (await hoursLeft(B.id, bee)) === null)

  // Only the server's service role may call it.
  const studentUser = await person()
  await svc(`insert into public.student_accounts (user_id, firm_id, student_id) values ($1, $2, $3)`, [studentUser, A.id, pkg])
  for (const [label, who] of [['an owner', A.owner], ['a counselor', A.counselor], ['a student’s own sign-in', studentUser], ['someone not signed in', 'anon']] as const) {
    const a = await run(who, 'select public.student_hours_left($1, $2) v', [A.id, pkg], false)
    check(`${label} cannot call student_hours_left`, !a.ok && /permission denied/.test(a.message), a.ok ? JSON.stringify(a.rows) : a.message)
  }
  await turn(A, false)
  check('turned off again: nothing', (await hoursLeft(A.id, pkg)) === null)
}
await db.close()

// ── GET /api/student ────────────────────────────────────────────────────────

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
const fake = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
const printed: string[] = []
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const real = console[method].bind(console)
  console[method] = (...args: unknown[]) => {
    printed.push(args.map(String).join(' '))
    if (method === 'log') real(...args)
  }
}

const FIRM = '11111111-1111-4111-8111-111111111111'
const KEVIN = '22222222-2222-4222-8222-222222222222'
const KEVIN_USER = '33333333-3333-4333-8333-333333333333'
const day = new Date().toISOString().slice(0, 10)
fake.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' })
fake.table('firm_members').push({ firm_id: FIRM, user_id: '44444444-4444-4444-8444-444444444444', role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00Z' })
fake.table('students').push({ id: KEVIN, firm_id: FIRM, first_name: 'Kevin', last_name: 'Example', grad_year: 2027, archived: false, onboarded_on: day })
const token = randomBytes(32).toString('base64url')
fake.table('student_links').push({ id: 'link-k', firm_id: FIRM, student_id: KEVIN, token_hash: createHash('sha256').update(token).digest('hex'), revoked_at: null, expires_at: new Date(Date.now() + 86_400_000).toISOString() })
fake.table('student_accounts').push({ user_id: KEVIN_USER, firm_id: FIRM, student_id: KEVIN, disabled_at: null })
fake.users.set('kevin-token', KEVIN_USER)

let answerWith: () => unknown = () => null
const asked: Record<string, unknown>[] = []
fake.rpc('student_hours_left', (args) => {
  asked.push(args)
  return answerWith()
})
let from = 0
async function page(who: 'link' | 'signin'): Promise<{ status: number; home?: StudentHomeCounts; text: string }> {
  const headers: Record<string, string> = who === 'link' ? { [STUDENT_TOKEN_HEADER]: token } : { authorization: 'Bearer kevin-token' }
  const response = await studentGet(new Request('http://localhost/api/student', { headers: { 'x-forwarded-for': `10.40.0.${from++ % 250}`, ...headers } }))
  const text = await response.text()
  return { status: response.status, home: (JSON.parse(text) as { home?: StudentHomeCounts }).home, text }
}

{
  for (const who of ['link', 'signin'] as const) {
    answerWith = () => null
    const off = await page(who)
    check(`${who}: off, the page has no hoursLeft`, off.status === 200 && off.home !== undefined && !('hoursLeft' in off.home) && !off.text.includes('hoursLeft'), off.text.slice(0, 160))
    answerWith = () => ({ leftMinutes: 195, perMonth: true })
    const on = await page(who)
    check(`${who}: on, home carries hoursLeft as the database said`, on.status === 200 && same(on.home?.hoursLeft, { leftMinutes: 195, perMonth: true }), JSON.stringify(on.home))
    answerWith = () => ({ leftMinutes: 195, perMonth: false, includedMinutes: 600, priceCents: 380000, name: '20-hour package' })
    const extra = await page(who)
    check(`${who}: an answer with anything more is left out whole`, extra.status === 200 && !extra.text.includes('hoursLeft') && !extra.text.includes('380000') && !extra.text.includes('includedMinutes'), extra.text.slice(0, 160))
    answerWith = () => ({ leftMinutes: '195', perMonth: false })
    check(`${who}: an answer of the wrong shape is left out`, !(await page(who)).text.includes('hoursLeft'))
    answerWith = () => {
      throw { code: 'XX000', message: 'boom' }
    }
    const broken = await page(who)
    check(`${who}: a failed read leaves it out, and the page still opens`, broken.status === 200 && broken.home !== undefined && !broken.text.includes('hoursLeft') && broken.text.includes('Kevin'), String(broken.status))
  }
  check('the route asks for the link’s or the sign-in’s own firm and student, and nothing else', asked.length === 10 && asked.every((a) => same(a, { p_firm: FIRM, p_student: KEVIN })), JSON.stringify(asked.find((a) => !same(a, { p_firm: FIRM, p_student: KEVIN }))))
  // The server's log lines (JSON), not this file's own PASS lines.
  const logged = printed.filter((line) => line.startsWith('{'))
  // Every line carries a random request id (a UUID) and a time in ms, which can hold "195" by chance: those are masked
  // first, and 195 is matched as a whole number. Anything the server could have taken from the answer is still looked at.
  const quiet = (line: string) => line.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>').replace(/"(ms|[A-Za-z]+Ms)":\d+/g, '"$1":0')
  const aboutHours = (line: string) => /hours|leftMinutes|(?<![0-9A-Za-z])195(?![0-9A-Za-z])/.test(quiet(line))
  check('…the log check: a request id or a time with 195 in it is not hours', !aboutHours('{"level":"info","requestId":"535837aa-195b-4c1e-8195-74f4aa13f195","ms":195,"modelMs":1950}'))
  check('…the log check still sees a 195, a leftMinutes or an hours that is', aboutHours('{"level":"info","requestId":"535837aa-195b-4c1e-8195-74f4aa13f195","count":195}') && aboutHours('{"kind":"leftMinutes"}') && aboutHours('{"error":"hoursLeft x"}') && aboutHours('{"error":"left 195 minutes"}'))
  check('nothing about hours reaches a log line', logged.length > 0 && !logged.some(aboutHours), logged.find(aboutHours))
}

// ── The browser's read ──────────────────────────────────────────────────────

{
  const counts = { essaysWithNewComments: 0, unreadMessages: 1, filesRequested: 0 }
  check('readHome keeps hoursLeft when it is the contract’s', same(readHome({ home: { ...counts, hoursLeft: { leftMinutes: -30, perMonth: false } } })?.hoursLeft, { leftMinutes: -30, perMonth: false }))
  check('readHome drops hoursLeft with anything more in it', readHome({ home: { ...counts, hoursLeft: { leftMinutes: 30, perMonth: false, priceCents: 1 } } })?.hoursLeft === undefined)
  check('readHome has no hoursLeft when none came', !('hoursLeft' in (readHome({ home: counts }) ?? {})))
}

// ── A signed-in student (/me) sees the same line as a link (/s) ───────────

{
  const src = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const view = src('src/screens/student/StudentView.tsx')
  // The line shows in the student's mode, which a link and a sign-in share; nothing of billing but minutes left and "this month".
  check('the hours line shows in student mode, for a link and a sign-in alike', /const onLink = useStore\(\(s\) => s\.mode === 'student_link'\)/.test(view) && view.includes('{onLink && hoursLeft && <p') && !/linkToken/.test(view))
  check('a student sign-in is that mode, and its page is read from GET /api/student (which brings home.hoursLeft)', /const base = \{ mode: 'student_link' as const/.test(src('src/store/session.ts')) && /const data = await studentLinkLoad\(\)/.test(src('src/store/session.ts')) && /if \(!write\) homeCounts\.set\(readHome\(raw\)\)/.test(src('src/services/studentLink.ts')))
  check('the hours line reads only leftMinutes and perMonth', /const hoursLeftText = \(\{ leftMinutes, perMonth \}: StudentHoursLeft\)/.test(view))
  // The preview set a signed-in student's page straight into the store and never asked /api/student, so the line never came.
  check('the preview’s signed-in student reads the page through /api/student, as the product does', /if \(who === 'student'\) void refreshStudentAccount\(\)/.test(src('preview.tsx')))
}

console.log(failed === 0 ? `\nAll ${count} student hours checks passed.` : `\n${failed} of ${count} student hours checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
