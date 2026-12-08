// The parent's invoice link, offline: no keys, no network.
//
//   1. The database (the whole migration chain in PGlite): invoice_page answers
//      one invoice of one family, cut to the contract, with `low` as isLow
//      reads it, the recent hours only while the firm shows them, and never a
//      note; an unknown, revoked, expired, draft or void link answers null;
//      only the service role may call it. No billing message writes an
//      Activity line. A reply to an invoice email is read only by
//      someone who may read the email, and a skipped billing note is an
//      owner's alone.
//   2. The route (POST /api/student, action invoice_page) with the database
//      call stubbed: the body's schema and the front door's refusals, the hash
//      (never the secret) sent to the database, the answer cut to
//      ParentInvoicePage, every link that opens nothing (a malformed secret
//      too) the same 404, counted as a miss, its limits and misses kept apart
//      from a student link's, no student token read, and no secret, hash, name
//      or amount in a log line.
//
//   node --import tsx scripts/test-billing-link.ts      (part of npm run test:notes)

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { isLow, ParentInvoicePage } from '../shared/billing'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'
import { chain, type Db } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail?: unknown): void {
  count++
  if (!pass) failed++
  // Written straight out: console.* is captured below, to read the log lines.
  if (!pass || process.env.VERBOSE) process.stdout.write(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}\n`)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** The same value with every object's keys in order, so two answers compare by what they hold, not how the keys were listed. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v
const sha = (secret: string) => createHash('sha256').update(secret).digest('hex')
const newSecret = () => randomBytes(32).toString('base64url')

// ════════════════════════════════════════════════════════════════════════════
// 1. The database
// ════════════════════════════════════════════════════════════════════════════

type Row = Record<string, unknown>
type Answer = { ok: true; rows: Row[] } | { ok: false; code?: string; message: string }
const { db } = await chain()
const ROLLBACK = 'link-check-rollback'

/** One statement as a signed-in person (their id), 'anon', or 'service'. With `keep` false it is rolled back whatever happens. */
async function run(who: string, sql: string, params: unknown[] = [], keep = true): Promise<Answer> {
  let answer: Answer | undefined
  try {
    await db.transaction(async (tx: Db) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'anon' || who === 'service' ? '' : who])
      await tx.exec(`set local role ${who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`)
      answer = { ok: true, rows: (await tx.query<Row>(sql, params)).rows }
      if (!keep) throw new Error(ROLLBACK)
    })
  } catch (error) {
    const e = error as { code?: string; message?: string }
    if (e.message !== ROLLBACK) answer = { ok: false, code: e.code, message: e.message ?? String(error) }
  }
  return answer as Answer
}
async function must(who: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  const a = await run(who, sql, params)
  if (!a.ok) throw new Error(`${sql.slice(0, 80)}: ${a.code} ${a.message}`)
  return a.rows
}
const v1 = async <T = unknown>(who: string, sql: string, params: unknown[] = []): Promise<T> => (await must(who, sql, params))[0]?.v as T
const svc = (sql: string, params: unknown[] = []) => must('service', sql, params)
const page = (hash: string) => v1<Row | null>('service', 'select public.invoice_page($1) v', [hash])

async function person(): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, `${id.slice(0, 8)}@people.example`])
  return id
}

const owner = await person()
const counselor = await person()
const firm = await v1<string>(owner, 'select public.create_firm($1, $2) v', ['Juniper Hollow Counseling', 'Rowan Hale'])
await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Jules Park')`, [firm, counselor])
const overview = await v1<{ today: string; services: { id: string; key?: string }[] }>(owner, 'select public.billing_overview() v')
const today = overview.today
const meetingService = overview.services.find((s) => s.key === 'meeting')!.id
const daysAgo = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

interface Family {
  student: string
  parent: string
  plan: string
}
async function family(first: string, last: string, parentName: string, included: number): Promise<Family> {
  const student = randomUUID()
  const parent = randomUUID()
  const plan = randomUUID()
  await svc('insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, $3, $4, 2027)', [student, firm, first, last])
  await svc(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email, is_primary) values ($1, $2, $3, $4, 'Mother', 'en', 'email', $5, true)`, [parent, firm, student, parentName, `${last.toLowerCase()}@family.example`])
  await must(owner, `insert into public.student_plans (id, firm_id, student_id, kind, name, period_start, included_minutes, payer_parent_id) values ($1, $2, $3, 'hours_package', '10-hour package', $4, $5, $6)`, [plan, firm, student, daysAgo(30), included, parent])
  await must(owner, `insert into public.student_plan_terms (plan_id, firm_id, price_cents, rate_cents) values ($1, $2, 195000, 20000)`, [plan, firm])
  return { student, parent, plan }
}
const logTime = (studentId: string, minutes: number, note: string, ago = 3) => must(owner, 'select public.log_time($1::jsonb) v', [JSON.stringify({ studentId, serviceId: meetingService, date: daysAgo(ago), minutes, note })])
const INVOICE_BODY = 'Invoice {number} is ready: {{invoice_link}}'
/** The dispatcher's step as it sends an invoice's email: the row claimed, a new hash kept. Answers what invoice_link_for_send answered. */
async function linkForSend(outboxId: string, hash: string): Promise<unknown> {
  await svc(`update public.outbox set status = 'sending' where id = $1`, [outboxId])
  return (await svc('select public.invoice_link_for_send($1, $2) v', [outboxId, hash]))[0].v
}
/** Approved, then the dispatcher's link step, with the row put back on 'queued' so its Undo still works for the checks below. */
async function approve(invoiceId: string, toName: string): Promise<{ hash: string; outboxId: string; secret: string }> {
  const secret = newSecret()
  const at = (await must(owner, 'select updated_at from public.invoices where id = $1', [invoiceId]))[0].updated_at
  const r = await v1<{ outboxId: string }>(owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [invoiceId, JSON.stringify({ channel: 'email', language: 'en', body: INVOICE_BODY, approvedBy: 'Rowan Hale', toName }), at])
  if ((await linkForSend(r.outboxId, sha(secret))) !== true) throw new Error('invoice_link_for_send refused')
  await svc(`update public.outbox set status = 'queued' where id = $1`, [r.outboxId])
  return { hash: sha(secret), outboxId: r.outboxId, secret }
}
const setting = (column: string, value: unknown) => must(owner, `update public.billing_settings set ${column} = $1 where firm_id = $2`, [value, firm])

const NOTE = 'Talked about the scholarship letter'
const wren = await family('Tessa', 'Wren', 'Mara Wren', 600)
const vale = await family('Ollie', 'Vale', 'Petra Vale', 600)
await logTime(wren.student, 450, NOTE)
await logTime(vale.student, 60, 'Planning')
const wrenInvoice = await v1<string>(owner, 'select public.draft_invoice($1, $2) v', [wren.plan, 'package'])
const valeInvoice = await v1<string>(owner, 'select public.draft_invoice($1, $2) v', [vale.plan, 'package'])
const draftHash = sha(newSecret())

// ── What a good link answers ───────────────────────────────────────────────
const first = await approve(wrenInvoice, 'Mara Wren')
const good = await page(first.hash)
const parsed = ParentInvoicePage.safeParse(good)
check('a good link answers a page that fits ParentInvoicePage', parsed.success, parsed.success ? undefined : parsed.error.message)
check('…with nothing beyond the contract: parsing it drops no key', parsed.success && same(sorted(parsed.data), sorted(good)), { db: good, parsed: parsed.success && parsed.data })
const text = JSON.stringify(good)
check('…the firm’s name, the student’s first name and the counselor who approved it', good?.firmName === 'Juniper Hollow Counseling' && good?.studentFirstName === 'Tessa' && good?.counselorName === 'Rowan Hale')
check('…never an entry’s note', !text.includes(NOTE))
check('…and the student by first name only: no full name on the invoice', !text.includes('Tessa Wren') && !('studentName' in ((good?.invoice ?? {}) as Row)))
check('…nothing of another family', !text.includes('Vale') && !text.includes('Ollie') && !text.includes('Petra'))
check('…no rate table and no frozen rate', !/rate/i.test(text))
check('…the invoice’s lines and total', parsed.success && parsed.data.invoice.totalCents === 195000 && parsed.data.invoice.lines.length === 1 && parsed.data.invoice.lines[0].label === '10-hour package')
check('…and what was paid on it, in whole cents: nothing yet', parsed.success && parsed.data.invoice.paidCents === 0)
const hours = parsed.success ? parsed.data.hours : undefined
check('…the package’s hours: 150 of 600 minutes left', hours?.leftMinutes === 150 && hours?.includedMinutes === 600 && hours?.usedMinutes === 450 && hours?.perMonth === false)
const planRow = { id: wren.plan, studentId: wren.student, kind: 'hours_package' as const, name: 'p', includedMinutes: 600, periodStart: daysAgo(30), active: true }
const lowFor = (level: '2h' | '3h' | '20pct', left: number) => isLow(planRow, left, { lowLevel: level } as Parameters<typeof isLow>[2])
check('…low at the firm’s default level (3 hours), as isLow reads it', hours?.low === true && lowFor('3h', 150))
await setting('low_level', '2h')
check('…not low at "2 hours left", as isLow reads it', ((await page(first.hash))!.hours as Row).low === false && !lowFor('2h', 150))
await setting('low_level', '20pct')
check('…not low at "20% left" (150 × 5 > 600), as isLow reads it', ((await page(first.hash))!.hours as Row).low === false && !lowFor('20pct', 150))
await setting('low_level', '3h')
check('…the recent hours while “Parents see the hours behind an invoice” is on: day, service and minutes only', Array.isArray(good?.recent) && same(Object.keys((good!.recent as Row[])[0]).sort(), ['date', 'minutes', 'service']))
await setting('parents_see_hours', false)
check('…and none while it is off', (await page(first.hash))?.recent === undefined)
await setting('parents_see_hours', true)

// ── Only the server may ask ────────────────────────────────────────────────
check('invoice_page is refused to a signed-in owner', !(await run(owner, 'select public.invoice_page($1) v', [first.hash], false)).ok)
check('…to a counselor', !(await run(counselor, 'select public.invoice_page($1) v', [first.hash], false)).ok)
check('…and to someone not signed in', !(await run('anon', 'select public.invoice_page($1) v', [first.hash], false)).ok)
check('a counselor cannot read invoice_links', !(await run(counselor, 'select * from public.invoice_links', [], false)).ok)

// ── A reply to an invoice email follows the email ──────────────────────────
const reply = async (outboxId: string, student: string) => {
  const id = randomUUID()
  await svc(`insert into public.inbound_messages (id, firm_id, student_id, outbox_id, from_address, body, received_at, gmail_message_id) values ($1, $2, $3, $4, 'mara@family.example', 'Paid $1,950 today.', now(), $5)`, [id, firm, student, outboxId, randomBytes(6).toString('hex')])
  return id
}
const invoiceReply = await reply(first.outboxId, wren.student)
const plainMessage = (await v1<{ message: { id: string } }>(counselor, 'select public.queue_message($1::jsonb) v', [JSON.stringify({ studentId: wren.student, toKind: 'parent', toName: 'Mara Wren', parentId: wren.parent, channel: 'email', language: 'en', kind: 'parent_report', body: 'A good week.' })])).message.id
const plainReply = await reply(plainMessage, wren.student)
const sees = async (who: string, id: string) => (await must(who, 'select id from public.inbound_messages where id = $1', [id])).length === 1
check('an owner reads a reply to an invoice email', await sees(owner, invoiceReply))
check('a counselor does not', !(await sees(counselor, invoiceReply)))
check('…and still reads a reply to any other email', await sees(counselor, plainReply))
await setting('counselors_see_amounts', true)
check('…and reads the reply to an invoice while the firm shows prices, as the outbox allows', await sees(counselor, invoiceReply))
await setting('counselors_see_amounts', false)

// ── A skipped billing note is the owner's ──────────────────────────────────
const billingKey = `billing:overdue:${wrenInvoice}`
check('a counselor cannot skip a billing note', !(await run(counselor, 'insert into public.reminder_skips (firm_id, dedupe_key) values ($1, $2)', [firm, billingKey], false)).ok)
await must(owner, 'insert into public.reminder_skips (firm_id, dedupe_key) values ($1, $2)', [firm, billingKey])
check('an owner can, and reads it back', (await must(owner, 'select id from public.reminder_skips where dedupe_key = $1', [billingKey])).length === 1)
check('a counselor does not read it', (await must(counselor, 'select id from public.reminder_skips where dedupe_key = $1', [billingKey])).length === 0)
await must(counselor, 'delete from public.reminder_skips where dedupe_key = $1', [billingKey])
check('…and cannot remove it', (await must(owner, 'select id from public.reminder_skips where dedupe_key = $1', [billingKey])).length === 1)
const taskKey = `student_late:${randomUUID()}:student`
check('a counselor still skips a reminder as before', (await run(counselor, 'insert into public.reminder_skips (firm_id, dedupe_key) values ($1, $2)', [firm, taskKey], false)).ok)

// ── An edited billing note is the owner's ──────────────────────────────────
const editSql = 'insert into public.reminder_edits (firm_id, reminder_key, body, rule_text_hash) values ($1, $2, $3::jsonb, $4)'
const editBody = JSON.stringify({ base: 'Invoice INV-0001 ($1,950) was due Dec 1.', body: 'Invoice INV-0001 ($1,950) was due Dec 1. Thank you!' })
const editOf = async () => (await must(owner, 'select body from public.reminder_edits where reminder_key = $1', [billingKey]))[0]?.body
check('a counselor cannot save an edit of a billing note', !(await run(counselor, editSql, [firm, billingKey, editBody, 'h'], false)).ok)
await must(owner, editSql, [firm, billingKey, editBody, 'h'])
check('an owner can, and reads it back', JSON.stringify(await editOf()).includes('Thank you!'))
check('a counselor does not read it, even by asking for every billing key', (await must(counselor, `select body from public.reminder_edits where reminder_key like 'billing:%'`)).length === 0)
await must(counselor, `update public.reminder_edits set body = '{"body": "Mine"}'::jsonb where reminder_key = $1`, [billingKey])
check('…cannot change it', !JSON.stringify(await editOf()).includes('Mine'))
await must(counselor, 'delete from public.reminder_edits where reminder_key = $1', [billingKey])
check('…and cannot remove it', (await editOf()) !== undefined)
const lowNoteKey = `billing:low:${wren.plan}:${daysAgo(30)}`
check('…nor take a low-hours key first, with words of their own', !(await run(counselor, editSql, [firm, lowNoteKey, JSON.stringify({ base: 'x', body: 'Pay now.' }), 'h'], false)).ok)
check('a counselor still edits a rule’s reminder as before', (await run(counselor, editSql, [firm, taskKey, JSON.stringify({ base: 'a', body: 'b' }), 'h'], false)).ok)

// ── queue_message: a billing message only on an owner's Approve, a billing key only on a billing note ──
const noteMessage = (over: Row = {}) => JSON.stringify({ studentId: wren.student, toKind: 'parent', toName: 'Mara Wren', parentId: wren.parent, channel: 'email', language: 'en', kind: 'billing_note', body: 'A note.', dedupeKey: lowNoteKey, ...over })
const automatic = await run(owner, 'select public.queue_message($1::jsonb) v', [noteMessage({ trigger: 'automatic' })], false)
check('an owner cannot queue a billing note marked automatic', !automatic.ok && automatic.code === '22023', automatic)
check('…but queues one they approve', (await run(owner, 'select public.queue_message($1::jsonb) v', [noteMessage({ trigger: 'approved' })], false)).ok)
const squat = await run(counselor, 'select public.queue_message($1::jsonb) v', [noteMessage({ kind: 'parent_report' })], false)
check('a counselor cannot hold a billing note’s key with an ordinary message', !squat.ok && squat.code === '22023', squat)
check('…nor can an owner', !(await run(owner, 'select public.queue_message($1::jsonb) v', [noteMessage({ kind: 'parent_report' })], false)).ok)
check('…and an ordinary message keeps any other key', (await run(counselor, 'select public.queue_message($1::jsonb) v', [noteMessage({ kind: 'parent_report', dedupeKey: taskKey })], false)).ok)

// ── No billing message writes an Activity line: every member reads Activity ──
{
  const note = await v1<{ message: { id: string }; activity: unknown }>(owner, 'select public.queue_message($1::jsonb) v', [noteMessage({ trigger: 'approved', dedupeKey: undefined })])
  check('queue_message answers no activity for a billing note', note.activity === null, note)
  const undone = await v1<{ message: { status: string }; activity: unknown }>(owner, 'select public.cancel_message($1) v', [note.message.id])
  check('…and cancel_message none either', undone.message.status === 'cancelled' && undone.activity === null, undone)
  const plain = await v1<{ message: { id: string }; activity: { text: string } | null }>(counselor, 'select public.queue_message($1::jsonb) v', [noteMessage({ kind: 'parent_report', dedupeKey: undefined })])
  const plainUndone = await v1<{ activity: { text: string } | null }>(counselor, 'select public.cancel_message($1) v', [plain.message.id])
  check('…while any other kind keeps its lines, as before', plain.activity?.text === 'Approved a parent report to Mara Wren.' && plainUndone.activity?.text === 'Cancelled a parent report to Mara Wren.', [plain.activity, plainUndone.activity])
}

// ── Every link that opens nothing answers null ─────────────────────────────
const answers = new Map<string, Row | null>()
answers.set(first.hash, good)
// Draft again: the email was undone inside its 10 seconds.
await must(owner, 'select public.cancel_message($1)', [first.outboxId])
const draftAgain = await page(first.hash)
// Approved again: the first link is replaced.
const second = await approve(wrenInvoice, 'Mara Wren')
const replaced = await page(first.hash)
const live = await page(second.hash)
// Void.
await must(owner, 'select public.void_invoice($1)', [wrenInvoice])
const voided = await page(second.hash)
// Revoked: the other family's link is turned off.
const third = await approve(valeInvoice, 'Petra Vale')
// The student's plan as it is now: a package renewed after the invoice.
await must(owner, 'update public.student_plans set active = false where id = $1', [vale.plan])
await must(owner, `insert into public.student_plans (firm_id, student_id, kind, name, period_start, included_minutes, payer_parent_id) values ($1, $2, 'hours_package', '20-hour package', $3, 1200, $4)`, [firm, vale.student, today, vale.parent])
const renewed = await page(third.hash)
await must(owner, 'select public.revoke_invoice_link($1)', [valeInvoice])
const revoked = await page(third.hash)
const unknown = await page(sha(newSecret()))
check('a draft again (its email undone) answers null', draftAgain === null)
check('a link replaced by a second approval answers null, and the new one answers', replaced === null && live !== null)
check('a void invoice answers null', voided === null)
check('a revoked link answers null', revoked === null)
check('an unknown secret answers null', unknown === null)
check('a hash that is not hex answers null', (await page('not-a-hash')) === null)
check('an older invoice’s link shows the hours of the student’s plan as it is now', (renewed?.hours as Row | undefined)?.includedMinutes === 1200)
const billingLines = await svc(`select text from public.activity where firm_id = $1 and (text ilike '%invoice%' or text ilike '%billing note%')`, [firm])
check('approving, undoing, voiding and revoking invoices wrote no Activity line', billingLines.length === 0, billingLines)
answers.set(draftHash, draftAgain).set(sha('replaced'), replaced).set(second.hash, voided).set(third.hash, revoked).set(sha('unknown'), unknown)
/** What an expired link answered, set below. */
let expired: Row | null | undefined

// ── The link is made when the email is sent, never before ──────────────────
{
  const fam = await family('Ivy', 'Thorne', 'Nell Thorne', 600)
  await logTime(fam.student, 120, 'Planning')
  const inv = await v1<string>(owner, 'select public.draft_invoice($1, $2) v', [fam.plan, 'package'])
  const at = async () => (await must(owner, 'select updated_at from public.invoices where id = $1', [inv]))[0].updated_at
  const msg = (body: string, bodyEn?: string) => JSON.stringify({ channel: 'email', language: 'zh-Hans', body, ...(bodyEn !== undefined ? { bodyEn } : {}), toName: 'Nell Thorne' })
  const noPlaceholder = await run(owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [inv, msg('Invoice {number}: https://app.example/invoice#abc'), await at()], false)
  check('approve_invoice refuses an email with no {{invoice_link}}, so no link is ever stored in a body', !noPlaceholder.ok && noPlaceholder.code === '22023', noPlaceholder)
  check('…or whose English beside it has none', !(await run(owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [inv, msg('账单 {{invoice_link}}', 'Invoice, no link'), await at()], false)).ok)
  check('the old approve_invoice that took a hash is gone', !(await run(owner, 'select public.approve_invoice($1, $2, $3::jsonb, now()) v', [inv, sha(newSecret()), msg('{{invoice_link}}')], false)).ok)
  const r = await v1<{ outboxId: string }>(owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [inv, msg('账单 {number}：{{invoice_link}}', 'Invoice {number}: {{invoice_link}}'), await at()])
  const [row] = await svc('select body, body_en from public.outbox where id = $1', [r.outboxId])
  check('the outbox keeps the placeholder in both texts, and no secret', String(row.body).endsWith('{{invoice_link}}') && String(row.body_en).endsWith('{{invoice_link}}') && !/invoice#/.test(`${row.body}${row.body_en}`))
  const links = async () => svc('select secret_hash, revoked_at from public.invoice_links where invoice_id = $1 order by created_at, id', [inv])
  check('…and approving makes no link', (await links()).length === 0)
  const early = sha(newSecret())
  check('invoice_link_for_send refuses a row still waiting out its 10 seconds', (await svc('select public.invoice_link_for_send($1, $2) v', [r.outboxId, early]))[0].v === false && (await links()).length === 0)
  for (const [who, name] of [[owner, 'an owner'], [counselor, 'a counselor'], ['anon', 'someone not signed in']]) {
    check(`…and is refused to ${name}`, !(await run(who, 'select public.invoice_link_for_send($1, $2) v', [r.outboxId, early], false)).ok)
  }
  check('…and refuses another kind of message', (await linkForSend(plainMessage, sha(newSecret()))) === false)
  check('…and a hash that is not hex', (await linkForSend(r.outboxId, 'not-a-hash')) === false)
  const h1 = sha(newSecret())
  check('while the row is being sent it keeps the new hash', (await linkForSend(r.outboxId, h1)) === true && same((await links()).map((l) => [l.secret_hash, l.revoked_at === null]), [[h1, true]]))
  const h2 = sha(newSecret())
  // Both links can be made in the same PGlite millisecond, so their row order is not the order they were made: compare by hash.
  const byHash = (rows: unknown[][]) => [...rows].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  check('…a second send (a retry) revokes the earlier link and keeps the new one', (await linkForSend(r.outboxId, h2)) === true && same(byHash((await links()).map((l) => [l.secret_hash, l.revoked_at === null])), byHash([[h1, false], [h2, true]])))
  check('…and the page opens for the new hash only', (await page(h2)) !== null && (await page(h1)) === null)
  const [kept] = await svc(`select expires_at > now() + interval '89 days 23 hours' and expires_at < now() + interval '90 days 1 hour' ninety from public.invoice_links where secret_hash = $1`, [h2])
  check('…which expires 90 days after the send', kept?.ninety === true, kept)
  const linkState = async () => (await v1<{ invoices?: { id: string; linkRevoked?: boolean }[] }>(owner, 'select public.billing_overview() v')).invoices?.find((x) => x.id === inv)?.linkRevoked
  const before = await linkState()
  await svc(`update public.invoice_links set expires_at = now() - interval '1 second' where secret_hash = $1`, [h2])
  expired = await page(h2)
  check('an expired link answers null, as a revoked one does', expired === null)
  check('…and the owner’s invoice shows the link as off once it has expired', before === false && (await linkState()) === true, [before])
  await svc(`update public.outbox set status = 'sent' where id = $1`, [r.outboxId])
  await must(owner, 'select public.void_invoice($1)', [inv])
  await svc(`update public.outbox set status = 'sending' where id = $1`, [r.outboxId])
  check('…and refuses a void invoice', (await svc('select public.invoice_link_for_send($1, $2) v', [r.outboxId, sha(newSecret())]))[0].v === false && (await links()).every((l) => l.revoked_at !== null))
  await svc(`update public.outbox set status = 'sent' where id = $1`, [r.outboxId])
}

// ════════════════════════════════════════════════════════════════════════════
// 2. The route
// ════════════════════════════════════════════════════════════════════════════

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
for (const name of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VERCEL', 'NODE_ENV']) delete process.env[name]

const fake = fakeSupabase()
const asked: Row[] = []
// The stand-in answers what PGlite answered for the same hash; anything else is unknown.
let stub: (hash: string) => unknown = (hash) => answers.get(hash) ?? null
fake.rpc('invoice_page', (args) => {
  asked.push(args)
  return stub(String(args.p_secret_hash))
})
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch
const logged: string[] = []
for (const method of ['log', 'info', 'warn', 'error'] as const) console[method] = ((...args: unknown[]) => logged.push(args.map(String).join(' '))) as never
const say = (line: string) => process.stdout.write(`${line}\n`)

// The parent's page is an action of the student link's function: a deployment holds only twelve functions.
const { GET, POST } = await import('../api/student.js')
const ACTION = 'invoice_page'
/** A POST to the parent's page: `body` with the action added, unless `raw` is the whole body. */
const invoiceRequest = (body: Row, address: string, extra: Record<string, string> = {}) =>
  new Request('http://localhost/api/student', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': address, ...extra }, body: JSON.stringify({ action: ACTION, ...body }) })
let n = 0
async function send(body: Row | undefined, options: { type?: string; raw?: string; headers?: Record<string, string> } = {}): Promise<{ status: number; body: Row; cache: string | null }> {
  const request = new Request('http://localhost/api/student', {
    method: 'POST',
    headers: { 'content-type': options.type ?? 'application/json', 'x-forwarded-for': `10.9.${Math.floor(n / 250)}.${n++ % 250}`, ...options.headers },
    body: options.raw ?? JSON.stringify({ action: ACTION, ...body }),
  })
  const response = await POST(request)
  return { status: response.status, body: (await response.json()) as Row, cache: response.headers.get('cache-control') }
}
const withoutId = (b: Row) => {
  const { requestId: _requestId, ...rest } = b
  return rest
}

// ── What it answers ────────────────────────────────────────────────────────
const opened = await send({ secret: first.secret })
check('a good secret answers 200 { ok: true, data } with the page', opened.status === 200 && opened.body.ok === true && same(opened.body.data, ParentInvoicePage.parse(good)))
check('…and the database was asked with the SHA-256 of the secret, never the secret', same(asked.at(-1), { p_secret_hash: first.hash }) && !JSON.stringify(asked).includes(first.secret))
check('…and the answer is not cached', opened.cache === 'no-store')
{
  // GET is the student's page: it opens no invoice, whatever it is sent.
  const got = await GET(new Request(`http://localhost/api/student?secret=${first.secret}`, { headers: { 'x-forwarded-for': '10.9.255.1' } }))
  const said = await got.text()
  check('a GET opens no invoice', got.status !== 200 && !said.includes('INV') && asked.length === 1, { status: got.status })
}

// Whatever the database adds is cut to the contract.
const extra = { ...ParentInvoicePage.parse(good), note: NOTE, rates: { byCounselor: { x: 18500 } }, invoice: { ...ParentInvoicePage.parse(good).invoice, payments: [{ cents: 1 }], studentId: wren.student }, hours: { ...(good!.hours as Row), rateCents: 20000 }, recent: (good!.recent as Row[]).map((r) => ({ ...r, note: NOTE })) }
stub = () => extra
const cut = await send({ secret: newSecret() })
check('anything beyond the contract that the database might add is dropped', cut.status === 200 && !JSON.stringify(cut.body).includes(NOTE) && !JSON.stringify(cut.body).includes('rate') && !JSON.stringify(cut.body).includes('payments') && !JSON.stringify(cut.body).includes(wren.student))
stub = () => ({ firmName: 'X' })
const broken = await send({ secret: newSecret() })
check('an answer that does not fit the contract is a 500 with the one error shape, never a page', broken.status === 500 && broken.body.ok === false && broken.body.code === 'server' && !('data' in broken.body))
stub = (hash) => answers.get(hash) ?? null

// ── Every link that opens nothing is the same 404 ──────────────────────────
answers.set(sha('expired'), expired ?? null)
const nothing = [draftHash, sha('replaced'), second.hash, third.hash, sha('unknown'), sha('expired')]
const refusals: Row[] = []
for (const hash of nothing) {
  // The secret behind each hash is not kept; the stand-in is told which hash to answer for this request.
  stub = () => answers.get(hash) ?? null
  const r = await send({ secret: newSecret() })
  refusals.push({ status: r.status, ...withoutId(r.body) })
}
stub = (hash) => answers.get(hash) ?? null
const wrong = await send({ secret: newSecret() })
refusals.push({ status: wrong.status, ...withoutId(wrong.body) })
// A secret that is not well formed is a link that opens nothing too, as a malformed student token is (api/student.ts).
for (const malformed of [{ secret: 'short' }, { secret: `${newSecret().slice(0, 42)}+` }, {}, { secret: 42 } as Row]) {
  const r = await send(malformed)
  refusals.push({ status: r.status, ...withoutId(r.body) })
}
check('a draft, a replaced link, a void invoice, a revoked link, an expired link, an unknown hash, a wrong secret and a malformed one all answer 404 not_found, word for word alike', refusals.length === 11 && refusals.every((r) => same(r, refusals[0])) && refusals[0].status === 404 && refusals[0].code === 'not_found' && refusals[0].ok === false, refusals)
check('…and the refusal says nothing about the invoice', !JSON.stringify(refusals[0]).includes('INV') && !JSON.stringify(refusals[0]).includes('Wren'))

// ── The front door ─────────────────────────────────────────────────────────
const shapes: [string, Promise<{ status: number; body: Row; cache: string | null }>, number, string, string?][] = [
  ['a key the request does not take', send({ secret: newSecret(), invoiceId: wrenInvoice }), 400, 'bad_request', 'The request was not understood.'],
  ['a student token in the body', send({ secret: newSecret(), token: 'a'.repeat(43) }), 400, 'bad_request', 'The request was not understood.'],
  ['a body that is not JSON', send(undefined, { raw: '{secret' }), 400, 'bad_request'],
  ['a body not sent as JSON', send(undefined, { type: 'text/plain', raw: JSON.stringify({ action: ACTION, secret: newSecret() }) }), 415, 'bad_request'],
  ['a body over 1 KB', send({ secret: newSecret(), pad: 'x'.repeat(2_000) }), 413, 'too_large', 'That request is too large.'],
]
for (const [what, pending, status, code, words] of shapes) {
  const r = await pending
  check(`${what}: ${status} ${code}, with a request id`, r.status === status && r.body.ok === false && r.body.code === code && typeof r.body.requestId === 'string' && (words === undefined || r.body.message === words), { status: r.status, code: r.body.code, message: r.body.message })
}
const before = asked.length
await send({ secret: 'short' })
check('a malformed secret never reaches the database', asked.length === before)

// ── Guessing is slowed ─────────────────────────────────────────────────────
{
  let last = 0
  for (let i = 0; i < 25; i++) {
    last = (await POST(invoiceRequest({ secret: newSecret() }, '10.99.0.1'))).status
  }
  check('more than 20 links that open nothing from one address answer 429', last === 429)
  let malformed = 0
  for (let i = 0; i < 25; i++) {
    malformed = (await POST(invoiceRequest({ secret: `bad-${i}` }, '10.99.0.2'))).status
  }
  check('…and more than 20 malformed secrets from one address answer 429 too: each is counted as a miss', malformed === 429)
  const secret = newSecret()
  let again = 0
  for (let i = 0; i < 35; i++) {
    again = (await POST(invoiceRequest({ secret }, `10.98.0.${i}`))).status
  }
  check('one secret asked for more than 30 times, from any address, answers 429', again === 429)
  // Every secret opens a page here, so no miss is counted: only the limit per address can answer 429.
  stub = () => good
  const statuses: number[] = []
  for (let i = 0; i < 61; i++) statuses.push((await POST(invoiceRequest({ secret: newSecret() }, '10.97.0.1'))).status)
  stub = (hash) => answers.get(hash) ?? null
  check('more than 60 requests from one address answer 429', statuses.slice(0, 60).every((s) => s === 200) && statuses[60] === 429, statuses.slice(58))
}

// ── Kept apart from a student link ─────────────────────────────────────────
{
  // A student link that opens nothing: a token that is not well formed, which never reaches the database.
  const studentMiss = async (address: string, method: 'GET' | 'POST') =>
    method === 'GET'
      ? GET(new Request('http://localhost/api/student', { headers: { 'x-forwarded-for': address, 'x-student-token': 'not-a-token' } }))
      : POST(new Request('http://localhost/api/student', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': address, 'x-student-token': 'not-a-token' }, body: JSON.stringify({ action: 'complete_task', taskId: randomUUID() }) }))
  // 10.99.0.1 is past its invoice misses (above).
  const afterInvoiceMisses = [(await studentMiss('10.99.0.1', 'GET')).status, (await studentMiss('10.99.0.1', 'POST')).status]
  check('an address past its invoice misses still gets a student link’s own answer (404, not 429)', afterInvoiceMisses.every((s) => s === 404), afterInvoiceMisses)
  let studentLast = 0
  for (let i = 0; i < 25; i++) studentLast = (await studentMiss('10.96.0.1', 'GET')).status
  check('…and an address past its student-link misses (429) still opens an invoice', studentLast === 429 && (await POST(invoiceRequest({ secret: first.secret }, '10.96.0.1'))).status === 200)
  const stillMissing = await POST(invoiceRequest({ secret: newSecret() }, '10.96.0.1'))
  check('…and an invoice link that opens nothing there is the invoice’s 404, not the student link’s 429', stillMissing.status === 404)
  const notFoundWords = (await stillMissing.json()) as Row
  check('…in the invoice’s own words', notFoundWords.message === 'This link does not work. Ask the firm for a new one.')
}

// ── No student token or sign-in is read ────────────────────────────────────
{
  const withToken = await send({ secret: first.secret }, { headers: { 'x-student-token': 'a'.repeat(43) } })
  const withSignIn = await send({ secret: first.secret }, { headers: { authorization: 'Bearer some-token' } })
  check('a student token or a sign-in sent along changes nothing: the page opens as without one', withToken.status === 200 && withSignIn.status === 200 && same(withToken.body.data, opened.body.data) && same(withSignIn.body.data, opened.body.data))
  const noSecret = await send({}, { headers: { 'x-student-token': 'a'.repeat(43) } })
  check('…and a student token is no way in without a secret: the same 404', noSecret.status === 404 && noSecret.body.message === 'This link does not work. Ask the firm for a new one.')
}

// ── What is logged ─────────────────────────────────────────────────────────
stub = () => {
  throw { code: 'XX000', message: `boom ${first.hash}` }
}
const down = await send({ secret: first.secret })
check('a database that fails answers 500 server, with no word from the database', down.status === 500 && down.body.code === 'server' && !JSON.stringify(down.body).includes('boom'))
const all = logged.join('\n')
const secrets = [first.secret, second.secret, third.secret]
const hashes = [first.hash, second.hash, third.hash]
check('no log line holds a secret', secrets.every((s) => !all.includes(s)))
check('…or a hash of one', hashes.every((h) => !all.includes(h)))
check('…or a name, a note or an amount from a page', !/Wren|Tessa|Juniper|scholarship|1,950|195000/.test(all))
check('…and the requests were logged, one line each, by route and action', logged.filter((l) => l.includes('"route":"student"') && l.includes('"action":"invoice_page"') && l.includes('"event":"request"')).length >= 10)

await db.close()
say(failed === 0 ? `\nAll ${count} invoice link checks passed.` : `\n${failed} of ${count} invoice link checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
