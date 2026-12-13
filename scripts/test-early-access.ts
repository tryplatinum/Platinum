// Offline checks for the landing page's early access form: the contract
// (shared/earlyAccess.ts), the server's branches (server/earlyAccess.ts and
// the early_access action in api/student.ts), the browser service
// (src/services/earlyAccess.ts) and the promises the code makes about itself.
// No network, no keys, no database: every dependency is a fake, and no email
// is sent. Only invented people. The table's own rules are checked in
// scripts/test-early-access-db.ts.
//
//   node --import tsx scripts/test-early-access.ts      (also run by npm run test:notes)

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// The real console.log, kept before the log capture below replaces it.
const say = console.log.bind(console)
let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) say(`PASS  ${name}`)
  else {
    failed++
    say(`FAIL  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
  }
}

// No Supabase, no platform: the rate limit counts in memory, nothing is reached.
for (const name of ['SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'VERCEL', 'NODE_ENV']) delete process.env[name]
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL) => {
  throw new Error(`An offline test tried to reach ${String(input instanceof Request ? input.url : input)}`)
}) as typeof fetch

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

const shared = await import('../shared/earlyAccess.js')
const { EarlyAccessBody, EarlyAccessSaved, EARLY_ACCESS_LIMITS, EARLY_ACCESS_MAX_BYTES, EARLY_ACCESS_ACTION, EARLY_ACCESS_NOT_OPEN } = shared
const server = await import('../server/earlyAccess.js')
const { earlyAccess, earlyAccessBody, earlyAccessSeam, liveDeps, oneLine, tableMissing, EARLY_ACCESS_SUBJECT, EARLY_ACCESS_MARK_FAILED } = server
const student = await import('../api/student.js')
const service = await import('../src/services/earlyAccess.js')

// Invented.
const GOOD = { action: EARLY_ACCESS_ACTION, name: 'Dana Whitfield', email: 'dana@example.test', practice: 'Whitfield College Counseling', counselors: '2 to 5', website: '' }
const TO = 'founders@example.test'
const SENDER = '33333333-3333-4333-8333-333333333333'

// ── 1. The schema ────────────────────────────────────────────────────────────
{
  const parsed = EarlyAccessBody.safeParse({ ...GOOD, name: '  Dana Whitfield  ', email: ' dana@example.test ', practice: ' Whitfield College Counseling ' })
  check('a good request is accepted and trimmed', parsed.success && parsed.data.name === 'Dana Whitfield' && parsed.data.email === 'dana@example.test' && parsed.data.practice === 'Whitfield College Counseling', parsed)
  const bad = (patch: Record<string, unknown>) => !EarlyAccessBody.safeParse({ ...GOOD, ...patch }).success
  for (const email of ['', 'dana', 'dana@', '@example.test', 'dana@example', 'dana example@x.test', 'a@b@c.test', 'dana@exa mple.test']) check(`a bad email is refused: ${JSON.stringify(email)}`, bad({ email }))
  for (const email of ['a\u0000@b.co', 'a@b\u0000.co', 'a@b.c\u0000o', 'a\u0001@b.co', 'a@b.c\u007fo', 'a\u0085@b.co', 'a	b@c.test', 'a@b.co\u0000']) check(`an email with a control character is refused: ${JSON.stringify(email)}`, bad({ email }))
  for (const email of ['dana@example.test', 'dana.whitfield+nov@mail.example.test', "o'brien@example.test", 'dana@sub.example.test', 'zoe.chen@例子.test']) check(`an ordinary address is accepted: ${email}`, !bad({ email }))
  for (const field of ['name', 'practice']) {
    for (const value of ['Dana\u0000', '\u0000Dana', 'Da\u0000na', '\u0000']) check(`a ${field} with NUL is refused: ${JSON.stringify(value)}`, bad({ [field]: value }))
    check(`a ${field} with another control character (the server's oneLine handles it) is still accepted`, !bad({ [field]: 'Dana\u0007\u001bx' }))
  }
  check('an empty name is refused', bad({ name: '' }))
  check('a blank name is refused', bad({ name: '   ' }))
  check('an empty practice is refused', bad({ practice: '' }))
  check('a blank practice is refused', bad({ practice: '  ' }))
  check('an unknown counselors value is refused', bad({ counselors: '11 to 20' }))
  check('a missing counselors value is refused', bad({ counselors: undefined }))
  for (const value of shared.EARLY_ACCESS_COUNSELORS) check(`counselors "${value}" is accepted`, !bad({ counselors: value }))
  // The schema strips an unknown key; the front door refuses a body that has one (checked through the route below).
  const stripped = EarlyAccessBody.safeParse({ ...GOOD, to: 'someone@example.test', cc: 'x@example.test' })
  check('an unknown extra key (to, cc) never reaches the parsed request', stripped.success && !('to' in stripped.data) && !('cc' in stripped.data), stripped)
  check('a wrong action is refused', bad({ action: 'something_else' }))
  check('a missing website field is refused (the form always sends it)', bad({ website: undefined }))
  const addr = (n: number) => `${'a'.repeat(n - '@example.test'.length)}@example.test`
  check('name at its limit is accepted, one over is refused', !bad({ name: 'n'.repeat(EARLY_ACCESS_LIMITS.name) }) && bad({ name: 'n'.repeat(EARLY_ACCESS_LIMITS.name + 1) }))
  check('email at its limit is accepted, one over is refused', !bad({ email: addr(EARLY_ACCESS_LIMITS.email) }) && bad({ email: addr(EARLY_ACCESS_LIMITS.email + 1) }))
  check('practice at its limit is accepted, one over is refused', !bad({ practice: 'p'.repeat(EARLY_ACCESS_LIMITS.practice) }) && bad({ practice: 'p'.repeat(EARLY_ACCESS_LIMITS.practice + 1) }))
  check('website at its limit is accepted, one over is refused', !bad({ website: 'w'.repeat(EARLY_ACCESS_LIMITS.website) }) && bad({ website: 'w'.repeat(EARLY_ACCESS_LIMITS.website + 1) }))
  check('the saved answer shape is exactly { ok: true, saved: true }', EarlyAccessSaved.safeParse({ ok: true, saved: true }).success && !EarlyAccessSaved.safeParse({ ok: true }).success && !EarlyAccessSaved.safeParse({ ok: true, saved: false }).success)
}

// ── Fakes for the server's branches ──────────────────────────────────────────
type Deps = import('../server/earlyAccess.js').EarlyAccessDeps
type Sent = { to: string; subject: string; body: string; senderUserId: string }
interface Fakes {
  inserted: unknown[]
  sent: Sent[]
  marked: { id: string; at: string }[]
  logged: string[]
  deps: Deps
}
const NOW = new Date('2026-12-14T15:30:00.000Z')
function fakes(over: { insert?: 'ok' | 'missing' | 'failed' | 'throws'; send?: 'ok' | 'throws'; mark?: 'ok' | 'false' | 'throws'; sender?: string; to?: string; allowed?: boolean } = {}): Fakes {
  const f: Fakes = { inserted: [], sent: [], marked: [], logged: [], deps: undefined as never }
  const sender = over.sender ?? SENDER
  const to = over.to ?? TO
  f.deps = {
    insert: async (row) => {
      f.inserted.push(row)
      if (over.insert === 'throws') throw new Error('database exploded')
      if (over.insert === 'missing') return { ok: false, reason: 'missing' }
      if (over.insert === 'failed') return { ok: false, reason: 'failed' }
      return { ok: true, id: 'row-1' }
    },
    markEmailed: async (id, at) => {
      f.marked.push({ id, at })
      if (over.mark === 'throws') throw new Error('mark exploded')
      return over.mark !== 'false'
    },
    send: async (email) => {
      f.sent.push(email)
      if (over.send === 'throws') throw new Error('gmail said no to dana@example.test')
    },
    settings: () => ({ senderUserId: sender, to, onAllowlist: (a) => (over.allowed ?? true) && a === to }),
    log: (o) => void f.logged.push(o),
    now: () => NOW,
  }
  return f
}
const fields = { name: GOOD.name, email: GOOD.email, practice: GOOD.practice, counselors: '2 to 5' as const }

// ── 3, 5-8 (unit): the branches of earlyAccess() ────────────────────────────
{
  const f = fakes()
  const r = await earlyAccess({ ...fields, website: 'https://spam.example' }, f.deps)
  check('hidden field filled: answered saved, outcome dropped_hidden', r.answer === 'saved' && r.outcome === 'dropped_hidden', r)
  check('hidden field filled: no insert and no send and no mark', f.inserted.length === 0 && f.sent.length === 0 && f.marked.length === 0)
  check('hidden field filled: logs only dropped_hidden', f.logged.join() === 'dropped_hidden', f.logged)
  const blank = fakes()
  const r2 = await earlyAccess({ ...fields, website: '   ' }, blank.deps)
  check('hidden field of only spaces counts as empty: saved and emailed', r2.outcome === 'saved_emailed' && blank.sent.length === 1)

  const ok = fakes()
  const r3 = await earlyAccess({ ...fields, website: '' }, ok.deps)
  check('a good request: saved_emailed, answered saved', r3.outcome === 'saved_emailed' && r3.answer === 'saved', r3)
  check('a good request: the row holds exactly the four fields (no website)', JSON.stringify(ok.inserted[0]) === JSON.stringify(fields), ok.inserted)
  check('a good request: one send, to exactly the setting, with the fixed subject and the sender setting', ok.sent.length === 1 && ok.sent[0].to === TO && ok.sent[0].subject === 'Early access request' && ok.sent[0].subject === EARLY_ACCESS_SUBJECT && ok.sent[0].senderUserId === SENDER, ok.sent)
  check("a successful send marks the row with the insert's id", ok.marked.length === 1 && ok.marked[0].id === 'row-1' && ok.marked[0].at === NOW.toISOString(), ok.marked)
  check('a good request logs exactly one outcome', ok.logged.join() === 'saved_emailed', ok.logged)

  const off = fakes({ allowed: false })
  const r4 = await earlyAccess({ ...fields, website: '' }, off.deps)
  check('recipient off the allowlist: saved, not sent, saved_off_allowlist', r4.answer === 'saved' && r4.outcome === 'saved_off_allowlist' && off.inserted.length === 1 && off.sent.length === 0 && off.marked.length === 0, r4)
  check('off the allowlist logs one outcome', off.logged.join() === 'saved_off_allowlist', off.logged)

  for (const sender of ['', 'not-a-uuid', '33333333-3333-4333-8333-33333333333', ' 33333333-3333-4333-8333-333333333333', '33333333-3333-4333-8333-333333333333x']) {
    const f2 = fakes({ sender })
    const r5 = await earlyAccess({ ...fields, website: '' }, f2.deps)
    check(`sender setting ${JSON.stringify(sender)}: saved, not sent, saved_no_sender`, r5.answer === 'saved' && r5.outcome === 'saved_no_sender' && f2.inserted.length === 1 && f2.sent.length === 0 && f2.logged.join() === 'saved_no_sender', r5)
  }
  const noTo = fakes({ to: '' })
  const r6 = await earlyAccess({ ...fields, website: '' }, noTo.deps)
  check('no recipient setting: saved, not sent, saved_no_recipient', r6.answer === 'saved' && r6.outcome === 'saved_no_recipient' && noTo.inserted.length === 1 && noTo.sent.length === 0 && noTo.logged.join() === 'saved_no_recipient', r6)

  const failedSave = fakes({ insert: 'failed' })
  const r7 = await earlyAccess({ ...fields, website: '' }, failedSave.deps)
  check('a failed save answers failed (save_failed) and sends nothing', r7.answer === 'failed' && r7.outcome === 'save_failed' && failedSave.sent.length === 0 && failedSave.logged.join() === 'save_failed', r7)
  const thrown = fakes({ insert: 'throws' })
  const r8 = await earlyAccess({ ...fields, website: '' }, thrown.deps)
  check('an insert that throws answers failed and sends nothing', r8.answer === 'failed' && r8.outcome === 'save_failed' && thrown.sent.length === 0, r8)
  const missing = fakes({ insert: 'missing' })
  const r9 = await earlyAccess({ ...fields, website: '' }, missing.deps)
  check('a missing table answers not_open and sends nothing', r9.answer === 'not_open' && r9.outcome === 'not_open' && missing.sent.length === 0 && missing.logged.join() === 'not_open', r9)

  const sendFails = fakes({ send: 'throws' })
  const r10 = await earlyAccess({ ...fields, website: '' }, sendFails.deps)
  check('a send that throws: still saved, saved_email_failed, row not marked', r10.answer === 'saved' && r10.outcome === 'saved_email_failed' && sendFails.marked.length === 0 && sendFails.logged.join() === 'saved_email_failed', r10)

  for (const mark of ['false', 'throws'] as const) {
    const m = fakes({ mark })
    const r11 = await earlyAccess({ ...fields, website: '' }, m.deps)
    check(`a failed mark (${mark}) logs mark_failed, outcome stays saved_emailed, answer saved`, r11.answer === 'saved' && r11.outcome === 'saved_emailed' && m.logged.join() === `${EARLY_ACCESS_MARK_FAILED},saved_emailed`, m.logged)
  }

  for (const code of ['PGRST205', '42P01']) check(`tableMissing recognises ${code}`, tableMissing({ code }))
  check('tableMissing: a message naming the table and "does not exist" counts', tableMissing({ message: 'relation "early_access_requests" does not exist' }))
  check('tableMissing: other errors and nothing do not count', !tableMissing({ code: '23505' }) && !tableMissing(null) && !tableMissing(undefined) && !tableMissing({ code: '42501', message: 'permission denied' }))
}

// ── 4. The notice: recipient and body ───────────────────────────────────────
{
  const hostile = [
    { name: 'Dana\r\nBcc: someone@example.test', practice: 'Whitfield', email: 'dana@example.test' },
    { name: 'Dana\nBcc: someone@example.test', practice: 'Whitfield', email: 'dana@example.test' },
    { name: 'Dana Bcc: someone@example.test', practice: 'Whitfield', email: 'dana@example.test' },
    { name: 'Dana Bcc: someone@example.test', practice: 'Whitfield', email: 'dana@example.test' },
    { name: 'Dana', practice: 'Whitfield\r\nSubject: Hello\r\n\r\nbody', email: 'dana@example.test' },
    { name: 'Dana\u0000\u0007\u001b[31m\u0085x\u000bx\u000cx\tx', practice: 'Whitfield', email: 'dana@example.test' },
    { name: 'Dana', practice: 'Whitfield', email: 'dana\u0001@example.test' },
  ]
  for (const h of hostile) {
    const f = fakes()
    await earlyAccess({ ...h, counselors: '2 to 5', website: '' }, f.deps)
    const body = f.sent[0]?.body ?? ''
    const lines = body.split('\n')
    const onlyOwnLines = lines.length === 5 && /^Name: /.test(lines[0]) && /^Work email: /.test(lines[1]) && /^Practice: /.test(lines[2]) && /^Counselors: /.test(lines[3]) && /^Received: /.test(lines[4])
    check(`a typed line break or control character cannot add a line: ${JSON.stringify(`${h.name}|${h.practice}`).slice(0, 60)}`, onlyOwnLines && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(body.replace(/\n/g, '')) && f.sent[0]?.to === TO && f.sent[0]?.subject === EARLY_ACCESS_SUBJECT, lines)
  }
  const crlf = earlyAccessBody({ ...fields, name: 'Dana\r\nBcc: someone@example.test' }, NOW).split('\n')
  check('a name of "Dana\\r\\nBcc: ..." stays on the Name: line', crlf[0] === 'Name: Dana Bcc: someone@example.test' && crlf.length === 5, crlf)
  check('the body is exactly the five lines', earlyAccessBody(fields, NOW) === ['Name: Dana Whitfield', 'Work email: dana@example.test', 'Practice: Whitfield College Counseling', 'Counselors: 2 to 5', 'Received: 2026-12-14T15:30:00.000Z'].join('\n'))
  check('oneLine turns every line break and control character into a space and trims', oneLine('  a\r\nb\nc d e\u0000f\tg  ') === 'a b c d e f g')

  const typedTo = fakes()
  await earlyAccess({ ...fields, email: 'attacker@example.test', website: '', ...({ to: 'attacker@example.test' } as object) } as never, typedTo.deps)
  check('whatever the request holds, send goes to exactly the setting', typedTo.sent.length === 1 && typedTo.sent[0].to === TO)
  const asked: string[] = []
  const other = fakes()
  other.deps.settings = () => ({ senderUserId: SENDER, to: 'other-founder@example.test', onAllowlist: (a) => (asked.push(a), true) })
  await earlyAccess({ ...fields, website: '' }, other.deps)
  check('the allowlist is asked about the setting, never the typed address, and the setting is the recipient', asked.join() === 'other-founder@example.test' && other.sent[0]?.to === 'other-founder@example.test', asked)
  check('the notice has only to, subject, body and the sender (no Reply-To or other header)', Object.keys(typedTo.sent[0]).sort().join() === 'body,senderUserId,subject,to')
}

// ── The route, driven with fakes through the front door ─────────────────────
const printed: string[] = []
const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error }
for (const method of ['log', 'info', 'warn', 'error'] as const) console[method] = (...args: unknown[]) => void printed.push(args.map(String).join(' '))
const restoreConsole = () => {
  for (const method of ['log', 'info', 'warn', 'error'] as const) console[method] = saved[method]
}

let next = 0
const nextAddress = () => `10.77.${Math.floor(next / 250)}.${next++ % 250}`
type Answer = { status: number; body: Record<string, unknown>; headers: Headers }
async function post(body: unknown, init: { from?: string; raw?: string } = {}): Promise<Answer> {
  const headers: Record<string, string> = { 'x-forwarded-for': init.from ?? nextAddress(), 'content-type': 'application/json' }
  const res = await student.POST(new Request('http://localhost/api/student', { method: 'POST', headers, body: init.raw ?? JSON.stringify(body) }))
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed, headers: res.headers }
}
/** Runs the route with the seam replaced; returns the log lines the real log.ts wrote during it. */
async function via(f: Fakes, run: () => Promise<Answer>, realLog = true): Promise<{ answer: Answer; lines: Record<string, unknown>[]; raw: string }> {
  const before = printed.length
  const original = earlyAccessSeam.deps
  const live = liveDeps()
  earlyAccessSeam.deps = () => ({ ...f.deps, log: realLog ? live.log : f.deps.log })
  try {
    const answer = await run()
    const mine = printed.slice(before)
    const lines = mine.flatMap((t) => {
      try {
        return [JSON.parse(t) as Record<string, unknown>]
      } catch {
        return []
      }
    })
    return { answer, lines, raw: mine.join('\n') }
  } finally {
    earlyAccessSeam.deps = original
  }
}
const shaped = (a: Answer) => a.body.ok === false && typeof a.body.code === 'string' && typeof a.body.message === 'string' && a.body.requestId === a.headers.get('x-request-id') && /^[0-9a-f-]{36}$/.test(a.headers.get('x-request-id') ?? '')
const outcomeLines = (lines: Record<string, unknown>[]) => lines.filter((l) => l.event === 'early access request')

// 2. Size
{
  const f = fakes()
  const big = JSON.stringify({ ...GOOD, practice: 'p'.repeat(EARLY_ACCESS_MAX_BYTES) })
  const r = await via(f, () => post(null, { raw: big }))
  check('a body over EARLY_ACCESS_MAX_BYTES is refused with 413 in the one error shape with a request id', r.answer.status === 413 && shaped(r.answer), r.answer)
  check('  and nothing is saved or sent', f.inserted.length === 0 && f.sent.length === 0)
  const worst = JSON.stringify({ ...GOOD, name: '字'.repeat(EARLY_ACCESS_LIMITS.name), practice: '字'.repeat(EARLY_ACCESS_LIMITS.practice), email: `${'a'.repeat(EARLY_ACCESS_LIMITS.email - 13)}@example.test`, website: 'w'.repeat(EARLY_ACCESS_LIMITS.website) })
  check('every field at its limit, in Chinese, fits under the cap', Buffer.byteLength(worst) <= EARLY_ACCESS_MAX_BYTES, Buffer.byteLength(worst))
  const f2 = fakes()
  const r2 = await via(f2, () => post(null, { raw: worst }))
  check('  and the route accepts it', r2.answer.status === 200, r2.answer.body)
}

// Bad requests through the route
{
  for (const [label, body] of [
    ['an extra key (to)', { ...GOOD, to: 'someone@example.test' }],
    ['a bad email', { ...GOOD, email: 'dana' }],
    ['an unknown counselors value', { ...GOOD, counselors: 'lots' }],
    ['an empty name', { ...GOOD, name: '' }],
  ] as const) {
    const f = fakes()
    const r = await via(f, () => post(body))
    check(`the route refuses ${label} with 400 in the one error shape, saving and sending nothing`, r.answer.status === 400 && shaped(r.answer) && f.inserted.length === 0 && f.sent.length === 0, r.answer)
  }
  const f = fakes()
  const r = await via(f, () => post(null, { raw: '{"action":' }))
  check('malformed JSON is a 400 in the one shape', r.answer.status === 400 && shaped(r.answer))
}

// Answers and logs for every branch
const typed = { name: 'Dana Whitfield', email: 'dana@example.test', practice: 'Whitfield College Counseling', counselors: '2 to 5' }
const secrets = [typed.name, 'Dana', 'Whitfield', typed.email, typed.practice, typed.counselors, TO, 'someone@example.test', 'Early access request', 'Work email', 'spam.example']
const branches: { label: string; over: Parameters<typeof fakes>[0]; website?: string; status: number; code?: string; outcome: string; logs: number; sent: number; inserted: number }[] = [
  { label: 'emailed', over: {}, status: 200, outcome: 'saved_emailed', logs: 1, sent: 1, inserted: 1 },
  { label: 'hidden field', over: {}, website: 'https://spam.example', status: 200, outcome: 'dropped_hidden', logs: 1, sent: 0, inserted: 0 },
  { label: 'off the allowlist', over: { allowed: false }, status: 200, outcome: 'saved_off_allowlist', logs: 1, sent: 0, inserted: 1 },
  { label: 'no sender', over: { sender: '' }, status: 200, outcome: 'saved_no_sender', logs: 1, sent: 0, inserted: 1 },
  { label: 'sender not a UUID', over: { sender: 'dana-the-founder' }, status: 200, outcome: 'saved_no_sender', logs: 1, sent: 0, inserted: 1 },
  { label: 'no recipient', over: { to: '' }, status: 200, outcome: 'saved_no_recipient', logs: 1, sent: 0, inserted: 1 },
  { label: 'save failed', over: { insert: 'failed' }, status: 500, code: 'save_failed', outcome: 'save_failed', logs: 1, sent: 0, inserted: 1 },
  { label: 'insert throws', over: { insert: 'throws' }, status: 500, code: 'save_failed', outcome: 'save_failed', logs: 1, sent: 0, inserted: 1 },
  { label: 'table missing', over: { insert: 'missing' }, status: 503, code: EARLY_ACCESS_NOT_OPEN, outcome: 'not_open', logs: 1, sent: 0, inserted: 1 },
  { label: 'send throws', over: { send: 'throws' }, status: 200, outcome: 'saved_email_failed', logs: 1, sent: 1, inserted: 1 },
  { label: 'mark fails', over: { mark: 'false' }, status: 200, outcome: 'saved_emailed', logs: 2, sent: 1, inserted: 1 },
]
for (const b of branches) {
  const f = fakes(b.over)
  const r = await via(f, () => post({ ...GOOD, ...typed, website: b.website ?? '' }))
  const a = r.answer
  const okShape = b.status === 200 ? a.body.ok === true && a.body.saved === true && Object.keys(a.body).sort().join() === 'ok,saved' : shaped(a) && a.body.code === b.code
  check(`route, ${b.label}: ${b.status}${b.code ? ` ${b.code}` : ' { ok: true, saved: true }'}`, a.status === b.status && okShape, a)
  check(`route, ${b.label}: ${b.inserted} insert, ${b.sent} send`, f.inserted.length === b.inserted && f.sent.length === b.sent, { inserted: f.inserted.length, sent: f.sent.length })
  const lines = outcomeLines(r.lines)
  check(`route, ${b.label}: the real log writes ${b.logs} outcome line(s) including ${b.outcome}`, lines.length === b.logs && lines.some((l) => l.outcome === b.outcome) && (b.logs === 1 || lines.some((l) => l.outcome === EARLY_ACCESS_MARK_FAILED)), lines)
  const leaked = secrets.filter((s) => r.raw.includes(s))
  check(`route, ${b.label}: no log line holds a typed value, the recipient or the body`, leaked.length === 0, leaked)
}
{
  const before = printed.length
  const live = liveDeps()
  const all = ['saved_emailed', 'saved_no_sender', 'saved_no_recipient', 'saved_off_allowlist', 'saved_email_failed', 'dropped_hidden', 'not_open', 'save_failed', EARLY_ACCESS_MARK_FAILED] as const
  for (const o of all) live.log(o)
  const lines = printed.slice(before).map((t) => JSON.parse(t) as Record<string, string>)
  check('liveDeps().log writes one JSON line each, holding the outcome code and nothing typed', lines.length === all.length && lines.every((j, i) => j.event === 'early access request' && j.outcome === all[i]), lines[0])
  const level = (o: string) => lines[all.indexOf(o as (typeof all)[number])].level
  check('log levels: info for emailed and dropped, error for save and email failures, warn for the rest', level('saved_emailed') === 'info' && level('dropped_hidden') === 'info' && level('save_failed') === 'error' && level('saved_email_failed') === 'error' && level('not_open') === 'warn' && level('saved_no_sender') === 'warn' && level('saved_off_allowlist') === 'warn', lines.map((l) => l.level))
}
{
  const f = fakes({ send: 'throws' })
  const r = await via(f, () => post({ ...GOOD }))
  check('a send error that names an address does not reach any log line', !r.raw.includes('dana@example.test') && !r.raw.includes('gmail said'), r.raw.slice(0, 200))
}

// 10. The rate limit
{
  const address = '10.88.0.1'
  const f = fakes()
  let last: Answer | undefined
  await via(f, async () => {
    for (let i = 0; i < 5; i++) last = await post({ ...GOOD }, { from: address })
    return last as Answer
  })
  check('five requests an hour from one address are answered', last?.status === 200 && f.inserted.length === 5, f.inserted.length)
  const sixth = await via(f, () => post({ ...GOOD }, { from: address }))
  check('the sixth from the same address is 429 in the one shape and saves nothing', sixth.answer.status === 429 && shaped(sixth.answer) && f.inserted.length === 5, sixth.answer)
  const oversize = await via(f, () => post(null, { from: address, raw: JSON.stringify({ ...GOOD, practice: 'p'.repeat(EARLY_ACCESS_MAX_BYTES) }) }))
  check('the limit is checked before the size cap (over both: 429, not 413)', oversize.answer.status === 429, oversize.answer.status)
  const invalid = await via(f, () => post({ ...GOOD, email: 'nope' }, { from: address }))
  check('the limit is checked before the schema (over the limit with a bad body: 429, not 400)', invalid.answer.status === 429, invalid.answer.status)
  const other = await via(f, () => post({ ...GOOD }, { from: '10.88.0.2' }))
  check('another address is not limited by the first', other.answer.status === 200)
  const src = read('api/student.ts')
  const fn = src.slice(src.indexOf('async function openEarlyAccess'), src.indexOf('const MESSAGES'))
  check('the action asks for its own key early-access-addr:<address>, 5 an hour', /limit\(ctx, `early-access-addr:\$\{ctx\.address\}`, EARLY_ACCESS_MAX_PER_HOUR, HOUR_SECONDS/.test(fn) && /EARLY_ACCESS_MAX_PER_HOUR = 5\b/.test(src) && /HOUR_SECONDS = 60 \* 60\b/.test(src))
  check('in the source the limit line comes before the size line and the schema line', fn.indexOf('limit(ctx') >= 0 && fn.indexOf('limit(ctx') < fn.indexOf('byteLength') && fn.indexOf('byteLength') < fn.indexOf('ctx.body('))
  const route = src.slice(src.indexOf('export const POST'))
  check('the action is routed before any student link is opened', route.indexOf('EARLY_ACCESS_ACTION') > 0 && route.indexOf('EARLY_ACCESS_ACTION') < route.indexOf('await open(ctx)'))
}
restoreConsole()

// ── 12. The browser service ─────────────────────────────────────────────────
{
  let seen: { url: string; init: RequestInit } | undefined
  const answerWith = (status: number, body: unknown, raw?: string) => {
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      seen = { url: String(url), init: init ?? {} }
      return new Response(raw ?? JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
  }
  const req = { name: GOOD.name, email: GOOD.email, practice: GOOD.practice, counselors: '2 to 5' as const, website: '' }
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  answerWith(200, { ok: true, saved: true })
  const sentR = await service.requestEarlyAccess(req)
  check('200 { ok: true, saved: true } is { sent: true }', same(sentR, { sent: true }), sentR)
  check('it posts to /api/student as JSON with credentials omitted', seen?.url === '/api/student' && seen.init.method === 'POST' && seen.init.credentials === 'omit' && (seen.init.headers as Record<string, string>)['content-type'] === 'application/json')
  const body = JSON.parse(String(seen?.init.body)) as Record<string, unknown>
  check('it sends exactly the contract keys', Object.keys(body).sort().join() === 'action,counselors,email,name,practice,website' && body.action === EARLY_ACCESS_ACTION, Object.keys(body))
  check("what it sends passes the server's own schema", EarlyAccessBody.safeParse(body).success)
  check('it sends no authorization header or cookie', !Object.keys((seen?.init.headers as Record<string, string>) ?? {}).some((h) => /authorization|cookie/i.test(h)))
  answerWith(200, { ok: true, saved: true })
  await service.requestEarlyAccess({ ...req, website: 'w'.repeat(500) })
  check('a long hidden field is cut to the contract limit before it is sent', (JSON.parse(String(seen?.init.body)) as { website: string }).website.length === EARLY_ACCESS_LIMITS.website)

  const failedLike = { sent: false, reason: 'failed' }
  const cases: [string, number, unknown, unknown, string?][] = [
    ['503 not_open', 503, { ok: false, code: 'not_open', message: 'x' }, { sent: false, reason: 'not_open' }],
    ['503 with another code', 503, { ok: false, code: 'unavailable' }, failedLike],
    ['200 with another body', 200, { ok: true }, failedLike],
    ['200 { ok: true, saved: false }', 200, { ok: true, saved: false }, failedLike],
    ['200 { ok: false, saved: true }', 200, { ok: false, saved: true }, failedLike],
    ['200 carrying the not_open code', 200, { code: 'not_open' }, failedLike],
    ['500 save_failed', 500, { ok: false, code: 'save_failed' }, failedLike],
    ['500 with a saved body', 500, { ok: true, saved: true }, failedLike],
    ['429', 429, { ok: false, code: 'rate_limited' }, failedLike],
    ['400', 400, { ok: false, code: 'bad_request' }, failedLike],
    ['invalid JSON', 200, null, failedLike, 'not json {'],
    ['an empty body', 200, null, failedLike, ''],
    ['a JSON null', 200, null, failedLike, 'null'],
  ]
  for (const [label, status, b, expected, raw] of cases) {
    answerWith(status, b, raw)
    const r = await service.requestEarlyAccess(req).catch((e: unknown) => `threw ${String(e)}`)
    check(`requestEarlyAccess: ${label} -> ${JSON.stringify(expected)}`, same(r, expected), r)
  }
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  check('requestEarlyAccess: a network error is failed and does not throw', same(await service.requestEarlyAccess(req).catch(() => 'threw'), failedLike))
  globalThis.fetch = (async () => {
    throw new DOMException('aborted', 'AbortError')
  }) as typeof fetch
  check('requestEarlyAccess: an abort is failed and does not throw', same(await service.requestEarlyAccess(req).catch(() => 'threw'), failedLike))
  // A fetch that never answers: the timer aborts it. The timer is shortened for this one call.
  const realSetTimeout = globalThis.setTimeout
  let waited = 0
  globalThis.setTimeout = ((fn: () => void, ms?: number) => {
    waited = ms ?? 0
    return realSetTimeout(fn, 1)
  }) as typeof setTimeout
  let signalSeen = false
  globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      signalSeen = Boolean(init?.signal)
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })) as typeof fetch
  const timedOut = await service.requestEarlyAccess(req).catch(() => 'threw')
  globalThis.setTimeout = realSetTimeout
  check('requestEarlyAccess: a request that never answers is aborted by its timer and is failed', same(timedOut, failedLike) && signalSeen && waited === service.EARLY_ACCESS_TIMEOUT_MS, { timedOut, waited })
  globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => { throw new Error('boom') } }) as unknown as Response) as typeof fetch
  check('requestEarlyAccess: an answer whose body cannot be read is failed', same(await service.requestEarlyAccess(req).catch(() => 'threw'), failedLike))
  globalThis.fetch = realFetch

  const addr = (n: number) => `${'a'.repeat(n - '@example.test'.length)}@example.test`
  const inputs: Record<string, unknown>[] = [
    {},
    { name: '  Dana Whitfield  ', email: ' dana@example.test ' },
    { email: 'dana' }, { email: 'dana@' }, { email: '@example.test' }, { email: 'dana@example' }, { email: 'a@b@c.test' }, { email: '' },
    { name: '' }, { name: '   ' }, { practice: '' }, { practice: '  ' },
    { counselors: '11 to 20' }, { counselors: '6 to 10' }, { counselors: 'Just me' }, { counselors: 'More than 10' },
    { name: 'n'.repeat(120) }, { name: 'n'.repeat(121) },
    { email: addr(254) }, { email: addr(255) },
    { practice: 'p'.repeat(160) }, { practice: 'p'.repeat(161) },
    { name: ` ${'n'.repeat(120)} ` }, { practice: ` ${'p'.repeat(161)} ` },
    { email: 'a\u0000@b.co' }, { email: 'a\u0001@b.co' }, { name: 'Dana\u0000' }, { practice: 'Whit\u0000field' }, { name: 'Dana\u0007' },
  ]
  const disagreements: unknown[] = []
  for (const patch of inputs) {
    const request = { ...req, ...patch } as typeof req
    const mine = Object.keys(service.checkEarlyAccess(request)).length === 0
    const theirs = EarlyAccessBody.safeParse({ action: EARLY_ACCESS_ACTION, ...request }).success
    if (mine !== theirs) disagreements.push({ patch, browser: mine, server: theirs })
  }
  check(`checkEarlyAccess agrees with the schema on ${inputs.length} good and bad inputs`, disagreements.length === 0, disagreements)
  const problems = service.checkEarlyAccess({ ...req, name: '', email: 'x', practice: '', counselors: 'no' as never })
  check('checkEarlyAccess names each bad field, and only those', Object.keys(problems).sort().join() === 'counselors,email,name,practice' && Object.keys(service.checkEarlyAccess(req)).length === 0)
}

// ── 13. Static promises ─────────────────────────────────────────────────────
{
  const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const ea = code('server/earlyAccess.ts')
  check('server/earlyAccess.ts never reads process.env (settings go through server/env.ts)', !/process\.env/.test(ea) && /from '\.\/env\.js'/.test(ea))
  const imports = [...ea.matchAll(/from '([^']+)'/g)].map((m) => m[1])
  const sendPaths = imports.filter((i) => /dispatch|transport|phoneGateway|outbox/i.test(i))
  check('it imports no dispatcher or other transport, only the Gmail transport (and the shared allowlist helpers)', sendPaths.sort().join() === '../shared/dispatch.js,./transport/gmail.js', imports)
  check('the recipient is read only from env.earlyAccessTo()', /env\.earlyAccessTo\(\)/.test(ea) && !/to: (request|fields|body)/.test(ea))
  check('the subject is a constant, not built from the request', /EARLY_ACCESS_SUBJECT = 'Early access request'/.test(ea) && /subject: EARLY_ACCESS_SUBJECT/.test(ea))
  check('the only send is through GmailTransport', /new GmailTransport\(\)\.send\(/.test(ea))
  const agents = read('AGENTS.md')
  check('AGENTS.md names server/earlyAccess.ts as an exception beside server/phoneGateway/wake.ts', agents.split('\n').some((l) => l.includes('`server/phoneGateway/wake.ts`') && l.includes('`server/earlyAccess.ts`')))

  const files = (dir: string): string[] =>
    readdirSync(join(root, dir)).flatMap((name) => {
      const p = join(dir, name)
      return statSync(join(root, p)).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : []
    })
  const landing = files('src/landing')
  check('src/landing has files to check', landing.length > 10, landing.length)
  const bad: string[] = []
  const odd: string[] = []
  for (const file of landing) {
    for (const m of read(file).matchAll(/(?:from|import)\s+'([^']+)'/g)) {
      const spec = m[1]
      if (/\/store|lib\/supabase|react-router|supabase/.test(spec)) bad.push(`${file}: ${spec}`)
      if (spec.startsWith('.')) {
        const target = relative(root, resolve(root, dirname(file), spec)).split(sep).join('/')
        const inside = target.startsWith('src/landing/') || target === 'src/brand' || target.startsWith('src/brand/') || target === 'src/services/earlyAccess' || target.startsWith('shared/')
        if (!inside) odd.push(`${file}: ${spec}`)
      } else if (!['react', 'react-dom/client', 'react-dom', 'react/jsx-runtime'].includes(spec) && !/^@fontsource(-variable)?\//.test(spec)) odd.push(`${file}: ${spec}`)
    }
  }
  check('src/landing imports nothing from src/store, src/lib/supabase*, react-router', bad.length === 0, bad)
  check('src/landing imports only itself, ../brand, ../services/earlyAccess, shared/ and react', odd.length === 0, odd)
  const svc = code('src/services/earlyAccess.ts')
  check('src/services/earlyAccess.ts imports only shared/earlyAccess', [...svc.matchAll(/from '([^']+)'/g)].every((m) => m[1] === '../../shared/earlyAccess'))

  const close = code('src/landing/scenes/close/Close.tsx')
  const story = read('src/landing/story.ts')
  const start = story.indexOf('says: {', story.indexOf('export const CLOSE'))
  const says = story.slice(start, story.indexOf('} as const', start))
  check('CLOSE.says has the five states and only "sent" says it was sent', ['idle', 'sending', 'sent', 'not_open', 'failed'].every((k) => new RegExp(`\\b${k}:`).test(says)) && (says.match(/\brequest was sent\b/g) ?? []).length === 1 && /sent: 'Your request was sent/.test(says))
  check('the "not_open" line says nothing was saved and the details were not stored, and the "failed" line says it was not sent', /not_open: 'Nothing was saved\. [^']*were not stored\./.test(says) && !/not_open: '[^']*(not sent|sent or stored)/.test(says) && /failed: '[^']*was not sent/.test(says))
  check('the line under the button is CLOSE.says[state]', /\{CLOSE\.says\[state\]\}/.test(close))
  check('the state is set to "sent" only inside the sent branch of the answer', (close.match(/setState\('sent'\)/g) ?? []).length === 1 && /if \(result\.sent\) \{[^}]*setState\('sent'\)/.test(close))
  check('a rejected promise is failed, and a not-sent answer shows its own reason', /\(\) => \{[^}]*setState\('failed'\)/.test(close) && /else setState\(result\.reason\)/.test(close))
  check('the sent wording is read nowhere else', !landing.some((f) => /says\.sent/.test(read(f))))
  check('the fields are cleared only on sent', /if \(result\.sent\) \{\s*setForm\(EMPTY\)/.test(close) && (close.match(/setForm\(EMPTY\)/g) ?? []).length === 1)
}

say(`\n${count - failed}/${count} checks passed`)
process.exit(failed ? 1 : 0)
