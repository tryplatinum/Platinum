// What the database itself enforces about queuing a reminder once, the
// dispatcher's claim, and who may turn a reminder rule to automatic.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-outbox-db.ts      (also run by npm run test:notes)
//
// PGlite is one connection, so two requests cannot truly race here. What is
// checked is that the second of two writes is refused (the index), and that
// the claim statement the dispatcher runs takes a row only while it is queued.

import { randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal, type Db } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000003_outbox_once.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const rpc = (userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query(sql, params))
const refused = (userId: string, sql: string, params: unknown[] = []) => refusal(() => rpc(userId, sql, params))
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const otherOwner = await person('owner@elsewhere.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
const student = randomUUID()
const task = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027)`, [student, firm])
await service(`insert into public.tasks (id, firm_id, student_id, title, category, due_date, owner, status, source) values ($1, $2, $3, 'Send the activities list', 'planning', current_date + 1, 'student', 'todo', 'counselor')`, [task, firm, student])

// ── A reminder is never in flight twice ─────────────────────────────────────
{
  const key = `rule-1:${task}:student`
  const payload = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ studentId: student, toKind: 'student', toName: 'Emily', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hi Emily, a reminder.', trigger: 'automatic', taskId: task, dedupeKey: key, ...extra })
  const queue = (who: string, extra: Record<string, unknown> = {}) => refused(who, `select public.queue_message($1::jsonb)`, [payload(extra)])
  const first = await queue(owner)
  check('the first reminder with a key is queued', first === undefined, first?.message)
  const second = await queue(owner)
  check('a second one with the same key is refused while the first is queued', second?.code === '23505', second?.message)
  check('…and the refusal names the index, so the browser can tell it from any other error', /outbox_dedupe_in_flight/.test(second?.message ?? ''), second?.message)
  const fromCounselor = await queue(counselor)
  check('…from a teammate’s browser too', fromCounselor?.code === '23505', fromCounselor?.message)
  const live = await service(`select count(*)::int as n from public.outbox where dedupe_key = $1`, [key])
  check('only one row was stored, and no Activity line for the refused ones', live.rows[0] && (live.rows[0] as { n: number }).n === 1 && (await service(`select count(*)::int as n from public.activity where text like 'Approved a reminder%'`)).rows.length === 1 && ((await service(`select count(*)::int as n from public.activity where text like 'Approved a reminder%'`)).rows[0] as { n: number }).n === 1)

  await service(`update public.outbox set status = 'sending' where dedupe_key = $1`, [key])
  const whileSending = await queue(owner)
  check('…and while it is being sent', whileSending?.code === '23505', whileSending?.message)

  await service(`update public.outbox set status = 'cancelled' where dedupe_key = $1`, [key])
  const afterCancel = await queue(owner)
  check('after Undo (cancelled) the same reminder can be queued again', afterCancel === undefined, afterCancel?.message)
  await service(`update public.outbox set status = 'failed' where dedupe_key = $1 and status = 'queued'`, [key])
  const afterFailure = await queue(owner)
  check('after a failed send it can be queued again', afterFailure === undefined, afterFailure?.message)
  await service(`update public.outbox set status = 'sent', sent_at = now() where dedupe_key = $1 and status = 'queued'`, [key])
  const afterSent = await queue(owner)
  check('a sent one does not block the next (reminders repeat after their window, which the browser decides)', afterSent === undefined, afterSent?.message)

  const noKey = async () => refused(owner, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: student, toKind: 'student', toName: 'Emily', channel: 'email', language: 'en', kind: 'meeting_recap', body: 'Thanks for today.' })])
  const a = await noKey()
  const b = await noKey()
  check('messages with no key are untouched: two identical ones are both queued', a === undefined && b === undefined, a?.message ?? b?.message)

  const otherStudent = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Nia', 'Okafor', 2027)`, [otherStudent, otherFirm])
  const elsewhere = await refused(otherOwner, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: otherStudent, toKind: 'student', toName: 'Nia', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hi Nia.', dedupeKey: key })])
  check('the same key in another firm is its own reminder', elsewhere === undefined, elsewhere?.message)
}

// ── The dispatcher's claim takes a row once ─────────────────────────────────
// server/dispatch.ts claims with: update outbox set status = 'sending' where id = $1 and status = 'queued' returning id.
{
  const row = randomUUID()
  await service(`insert into public.outbox (id, firm_id, student_id, to_kind, to_name, channel, language, kind, body, trigger, status, send_after) values ($1, $2, $3, 'student', 'Emily', 'email', 'en', 'meeting_recap', 'Hello.', 'approved', 'queued', now())`, [row, firm, student])
  const claim = () => service(`update public.outbox set status = 'sending' where id = $1 and status = 'queued' returning id`, [row])
  const first = await claim()
  const second = await claim()
  check('the first claim takes the row', first.rows.length === 1)
  check('a second claim of the same row takes nothing', second.rows.length === 0)
}

console.log(failed === 0 ? `\nAll ${count} outbox database checks passed.` : `\n${failed} of ${count} outbox database checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
