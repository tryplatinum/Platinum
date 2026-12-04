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
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000003_outbox_once.sql') && applied.includes('20261215000004_reminder_owner.sql'))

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
  const fromCounselor = await queue(counselor, { trigger: 'approved' })
  check('…from a teammate approving the same reminder by hand too', fromCounselor?.code === '23505', fromCounselor?.message)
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

// ── Only an owner's run may queue a message as automatic ────────────────────
// queue_message (unchanged) stores trigger = 'automatic' from the payload; the outbox's own trigger judges the row.
{
  const auto = (who: string, extra: Record<string, unknown> = {}) =>
    refused(who, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: student, toKind: 'student', toName: 'Emily', channel: 'email', language: 'en', kind: 'reminder_late', body: 'Hi Emily, this is late.', trigger: 'automatic', taskId: task, ...extra })])
  const byOwner = await auto(owner, { dedupeKey: `rule-2:${task}:student` })
  check('the owner’s run queues a reminder marked automatic', byOwner === undefined, byOwner?.message)
  const before = ((await service(`select count(*)::int as n from public.outbox where trigger = 'automatic'`)).rows[0] as { n: number }).n
  const byCounselor = await auto(counselor, { dedupeKey: `rule-3:${task}:student` })
  check('a counselor cannot queue a message marked automatic', byCounselor?.code === '42501', byCounselor?.message)
  const after = ((await service(`select count(*)::int as n from public.outbox where trigger = 'automatic'`)).rows[0] as { n: number }).n
  check('…nothing was stored for it', after === before)
  const byHand = await auto(counselor, { trigger: 'approved', dedupeKey: `rule-3:${task}:student` })
  check('…the same counselor approving it by hand is queued as usual', byHand === undefined, byHand?.message)
  const elsewhere = await auto(otherOwner)
  check('an owner of another firm cannot queue one for this firm', elsewhere?.code === '42501', elsewhere?.message)
  const direct = await refused(counselor, `insert into public.outbox (firm_id, student_id, to_kind, to_name, channel, language, kind, body, trigger, status, send_after) values ($1, $2, 'student', 'Emily', 'email', 'en', 'reminder_late', 'x', 'automatic', 'queued', now())`, [firm, student])
  check('…and no member writes the outbox directly', direct !== undefined, direct?.message)
  const server = await refusal(() => service(`insert into public.outbox (firm_id, student_id, to_kind, to_name, channel, language, kind, body, trigger, status, send_after) values ($1, $2, 'student', 'Emily', 'email', 'en', 'reminder_late', 'x', 'automatic', 'queued', now())`, [firm, student]))
  check('the server’s own writes are not affected', server === undefined, server?.message)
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

// ── Only an owner turns a rule to automatic ─────────────────────────────────
{
  const rules = async (f: string) => (await service(`select rule, mode from public.reminder_rules where firm_id = $1 order by rule`, [f])).rows as { rule: string; mode: string }[]
  const hasRules = (await rules(firm)).length > 0
  if (!hasRules) await service(`insert into public.reminder_rules (firm_id, rule, days, mode) values ($1, 'student_upcoming', 2, 'needs_approval'), ($1, 'parent_late', 1, 'off')`, [firm])
  const setMode = (who: string, rule: string, mode: string) => refused(who, `update public.reminder_rules set mode = $3 where firm_id = $1 and rule = $2`, [firm, rule, mode])
  const modeOf = async (rule: string) => (await rules(firm)).find((r) => r.rule === rule)?.mode

  const byCounselor = await setMode(counselor, 'student_upcoming', 'automatic')
  check('a counselor cannot make a rule automatic', byCounselor?.code === '42501', byCounselor?.message)
  check('…and the refusal is the sentence the screen shows', byCounselor?.message === 'Only the firm’s owner can change this.', byCounselor?.message)
  check('…and the rule is unchanged', (await modeOf('student_upcoming')) === 'needs_approval')

  const upsert = await refused(counselor, `insert into public.reminder_rules (firm_id, rule, days, mode) values ($1, 'student_upcoming', 2, 'automatic') on conflict (firm_id, rule) do update set mode = excluded.mode, days = excluded.days`, [firm])
  check('…not by an upsert either', upsert?.code === '42501', upsert?.message)

  const byOwner = await setMode(owner, 'student_upcoming', 'automatic')
  check('the owner can', byOwner === undefined && (await modeOf('student_upcoming')) === 'automatic', byOwner?.message)

  const days = await refused(counselor, `update public.reminder_rules set days = 3 where firm_id = $1 and rule = 'student_upcoming'`, [firm])
  check('a counselor may change the days of a rule the owner already made automatic', days === undefined, days?.message)
  const daysUpsert = await refused(counselor, `insert into public.reminder_rules (firm_id, rule, days, mode) values ($1, 'student_upcoming', 4, 'automatic') on conflict (firm_id, rule) do update set days = excluded.days, mode = excluded.mode`, [firm])
  check('…also when the change comes as an upsert, as apply_changes writes it', daysUpsert === undefined, daysUpsert?.message)

  const off = await setMode(counselor, 'student_upcoming', 'off')
  check('a counselor may turn a rule off', off === undefined && (await modeOf('student_upcoming')) === 'off', off?.message)
  const back = await setMode(counselor, 'student_upcoming', 'automatic')
  check('…but not back to automatic', back?.code === '42501', back?.message)
  const ask = await setMode(counselor, 'student_upcoming', 'needs_approval')
  check('…and may set it to wait for approval', ask === undefined && (await modeOf('student_upcoming')) === 'needs_approval', ask?.message)

  const foreign = await rpc(otherOwner, `update public.reminder_rules set mode = 'automatic' where firm_id = $1 returning id`, [firm])
  check('an owner of another firm changes nothing here', foreign.rows.length === 0 && (await modeOf('student_upcoming')) === 'needs_approval')
  const foreignInsert = await refused(otherOwner, `insert into public.reminder_rules (firm_id, rule, days, mode) values ($1, 'parent_escalation', 1, 'automatic')`, [firm])
  check('…and cannot add an automatic rule to it', foreignInsert !== undefined, foreignInsert?.message)

  // Through apply_changes, the way the browser saves: it must see the real caller.
  const viaSave = (who: string, mode: string) => refused(who, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { reminder_rules: [{ rule: 'parent_upcoming', days: 2, mode }] } })])
  const counselorSave = await viaSave(counselor, 'automatic')
  check('through apply_changes, a counselor’s automatic rule is refused', counselorSave?.code === '42501' && counselorSave.message === 'Only the firm’s owner can change this.', counselorSave?.message)
  const counselorAsk = await viaSave(counselor, 'needs_approval')
  check('…a counselor’s rule that waits for approval is saved', counselorAsk === undefined && (await modeOf('parent_upcoming')) === 'needs_approval', counselorAsk?.message)
  const ownerSave = await viaSave(owner, 'automatic')
  check('…and the owner’s automatic rule is saved', ownerSave === undefined && (await modeOf('parent_upcoming')) === 'automatic', ownerSave?.message)
  const server = await refusal(() => service(`update public.reminder_rules set mode = 'automatic' where firm_id = $1 and rule = 'parent_late'`, [firm]))
  check('the server’s own writes are not affected', server === undefined, server?.message)
}

// ── A queued message carries a fingerprint of the address it was approved for ───────
{
  const { createHash } = await import('node:crypto')
  const print = (address: string) => createHash('sha256').update(address.trim().toLowerCase(), 'utf8').digest('hex')
  const parent = randomUUID()
  await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email, phone) values ($1, $2, $3, 'Mia Chen', 'Mother', 'en', 'email', ' Mia.Chen@Example.com ', '+15550100')`, [parent, firm, student])
  const queued = await rpc(owner, `select public.queue_message($1::jsonb) as r`, [JSON.stringify({ studentId: student, toKind: 'parent', parentId: parent, toName: 'Mia Chen', channel: 'email', language: 'en', kind: 'parent_report', body: 'An update about Emily.' })])
  const id = (queued.rows[0] as { r: { message: { id: string } } }).r.message.id
  const pinned = (await service(`select to_address_hash from public.outbox where id = $1`, [id])).rows[0] as { to_address_hash: string | null }
  check('a message to a parent by email carries the fingerprint of their email at the moment it was queued', pinned.to_address_hash === print('mia.chen@example.com'), pinned.to_address_hash ?? 'none')
  const texted = await rpc(owner, `select public.queue_message($1::jsonb) as r`, [JSON.stringify({ studentId: student, toKind: 'parent', parentId: parent, toName: 'Mia Chen', channel: 'text', language: 'en', kind: 'parent_report', body: 'An update about Emily.' })])
  const textId = (texted.rows[0] as { r: { message: { id: string } } }).r.message.id
  check('…and a text, of their phone', ((await service(`select to_address_hash from public.outbox where id = $1`, [textId])).rows[0] as { to_address_hash: string }).to_address_hash === print('+15550100'))
  await rpc(counselor, `update public.parents set email = 'someone.else@example.com' where id = $1`, [parent])
  check('a later change to the address does not move the fingerprint', ((await service(`select to_address_hash from public.outbox where id = $1`, [id])).rows[0] as { to_address_hash: string }).to_address_hash === print('mia.chen@example.com'))
  const forged = await refusal(() => service(`insert into public.outbox (firm_id, student_id, to_kind, to_name, parent_id, channel, language, kind, body, status, trigger, send_after, to_address_hash) values ($1, $2, 'parent', 'Mia Chen', $3, 'email', 'en', 'parent_report', 'A forged fingerprint.', 'queued', 'approved', now(), 'forged') returning to_address_hash`, [firm, student, parent]))
  const stored = (await service(`select to_address_hash from public.outbox where body = 'A forged fingerprint.'`)).rows[0] as { to_address_hash: string } | undefined
  check('a fingerprint written in the insert is replaced by the database’s own', forged === undefined && stored?.to_address_hash === print('someone.else@example.com'), forged?.message ?? JSON.stringify(stored))
}

// ── A meeting notice names its own student's meeting ────────────────────────
{
  check('the chain ends with the meeting notices migration', applied.includes('20261215000015_meeting_notices.sql'), applied.at(-1))
  const meeting = randomUUID()
  const sibling = randomUUID()
  const siblingMeeting = randomUUID()
  const otherStudent = randomUUID()
  const otherMeeting = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Ava', 'Chen', 2028), ($3, $4, 'Nia', 'Okafor', 2027)`, [sibling, firm, otherStudent, otherFirm])
  await service(
    `insert into public.meetings (id, firm_id, student_id, title, date, time, status) values ($1, $2, $3, 'Essay review', current_date + 3, '16:00', 'scheduled'), ($4, $2, $5, 'Check-in', current_date + 4, '16:00', 'scheduled'), ($6, $7, $8, 'Check-in', current_date + 4, '16:00', 'scheduled')`,
    [meeting, firm, student, siblingMeeting, sibling, otherMeeting, otherFirm, otherStudent],
  )
  const notice = (extra: Record<string, unknown> = {}) => JSON.stringify({ studentId: student, toKind: 'student', toName: 'Emily', channel: 'email', language: 'en', kind: 'meeting_notice', body: 'Hi Emily, you have a meeting on Friday.', ...extra })
  const queueNotice = (who: string, meetingId: string | null, extra: Record<string, unknown> = {}) => refused(who, `select public.queue_message($1::jsonb, $2::uuid)`, [notice(extra), meetingId])
  const before = Date.now()
  const queued = (await rpc(counselor, `select public.queue_message($1::jsonb, $2::uuid) as r`, [notice(), meeting])).rows[0] as { r: { message: { id: string; meeting_id: string; send_after: string; approved_by: string; kind: string } } }
  const row = queued.r.message
  check('a meeting notice for this student’s meeting is queued, with its meeting', row.kind === 'meeting_notice' && row.meeting_id === meeting && row.approved_by === counselor)
  const hold = (Date.parse(row.send_after) - before) / 1000
  check('…held for 10 seconds, as every message is', hold > 9 && hold <= 11, `${hold.toFixed(1)}s`)
  const line = (await service(`select text from public.activity where student_id = $1 and text like 'Approved a meeting notice%'`, [student])).rows[0] as { text: string } | undefined
  check('…and Activity says who approved it', line?.text === 'Approved a meeting notice to Emily.', line?.text)
  const otherFirmsMeeting = await queueNotice(owner, otherMeeting)
  check('another firm’s meeting is refused', otherFirmsMeeting?.code === '22023' && otherFirmsMeeting.message === 'The meeting notice needs a meeting of this student.', otherFirmsMeeting?.message)
  const siblingsMeeting = await queueNotice(owner, siblingMeeting)
  check('a meeting of another student of the same firm is refused', siblingsMeeting?.code === '22023', siblingsMeeting?.message)
  const noMeeting = await queueNotice(owner, null)
  check('a meeting notice without a meeting is refused', noMeeting?.code === '22023', noMeeting?.message)
  const oneParameter = await refused(owner, `select public.queue_message($1::jsonb)`, [notice()])
  check('…also when the meeting is left out of the call altogether', oneParameter?.code === '22023', oneParameter?.message)
  const otherKind = await refused(owner, `select public.queue_message($1::jsonb, $2::uuid)`, [notice({ kind: 'meeting_recap' }), meeting])
  check('any other kind that names a meeting is refused', otherKind?.code === '22023' && otherKind.message === 'Only a meeting notice names a meeting.', otherKind?.message)
  const stranger = await queueNotice(otherOwner, meeting)
  check('a member of another firm cannot queue a notice about this firm’s meeting', stranger?.code === '42501', stranger?.message)
  const direct = await refused(owner, `insert into public.outbox (firm_id, student_id, to_kind, to_name, channel, language, kind, body, trigger, status, send_after, meeting_id) values ($1, $2, 'student', 'Emily', 'email', 'en', 'meeting_notice', 'x', 'approved', 'queued', now(), $3)`, [firm, student, meeting])
  check('direct inserts are still refused', direct !== undefined, direct?.message)
  const crossFirm = await refusal(() => service(`insert into public.outbox (firm_id, student_id, to_kind, to_name, channel, language, kind, body, trigger, status, send_after, meeting_id) values ($1, $2, 'student', 'Emily', 'email', 'en', 'meeting_notice', 'x', 'approved', 'queued', now(), $3)`, [firm, student, otherMeeting]))
  check('even the server cannot store a notice that points at another firm’s meeting', crossFirm !== undefined, crossFirm?.message)
  const functions = (await service(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'queue_message'`)).rows[0] as { n: number }
  check('there is one queue_message, with the meeting as its last parameter', functions.n === 1)
  const grants = (await service(`select has_function_privilege('anon', 'public.queue_message(jsonb, uuid)', 'execute') as anon, has_function_privilege('authenticated', 'public.queue_message(jsonb, uuid)', 'execute') as member`)).rows[0] as { anon: boolean; member: boolean }
  check('…which a signed-in member may call and someone not signed in may not', grants.member && !grants.anon)
  const cancelled = await refused(counselor, `select public.cancel_message($1)`, [row.id])
  check('Undo cancels a meeting notice', cancelled === undefined, cancelled?.message)
  const cancelling = (await rpc(owner, `select public.queue_message($1::jsonb, $2::uuid) as r`, [notice({ body: 'Hi Emily, Friday’s meeting is cancelled.' }), meeting])).rows[0] as { r: { message: { id: string } } }
  const gone = await refused(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { meetings: [meeting] } })])
  const kept = (await service(`select meeting_id, status from public.outbox where id = $1`, [cancelling.r.message.id])).rows[0] as { meeting_id: string | null; status: string }
  check('a meeting deleted inside its cancellation notice’s hold is deleted, and the notice stays queued with no meeting', gone === undefined && kept.status === 'queued' && kept.meeting_id === null, gone?.message ?? JSON.stringify(kept))
}

// ── Deleting a meeting keeps its notices, whatever became of them ───────────
// The key is (firm_id, meeting_id), and outbox.firm_id is not null: the delete
// must clear meeting_id alone, or every delete of a meeting with a notice fails.
{
  type Snapshot = Record<string, unknown> & { firm_id: string; meeting_id: string | null; status: string }
  const snapshot = async (id: string) => (await service(`select to_jsonb(o) as row from public.outbox o where id = $1`, [id])).rows[0] as { row: Snapshot } | undefined
  // updated_at moves with any update, the cleared meeting_id included.
  const withoutMeeting = (row: Snapshot | undefined) => JSON.stringify({ ...row, meeting_id: undefined, updated_at: undefined })
  const cases = [
    { label: 'a sent notice', settle: (id: string) => service(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [id]) },
    { label: 'a cancelled notice', settle: (id: string) => rpc(counselor, `select public.cancel_message($1)`, [id]) },
    { label: 'a notice still in its hold', settle: async () => undefined },
  ]
  for (const { label, settle } of cases) {
    const meeting = randomUUID()
    await service(`insert into public.meetings (id, firm_id, student_id, title, date, time, status) values ($1, $2, $3, 'College list', current_date + 6, '15:00', 'scheduled')`, [meeting, firm, student])
    const queued = (await rpc(counselor, `select public.queue_message($1::jsonb, $2::uuid) as r`, [JSON.stringify({ studentId: student, toKind: 'student', toName: 'Emily', channel: 'email', language: 'en', kind: 'meeting_notice', body: 'Hi Emily, you have a meeting next week.' }), meeting])).rows[0] as { r: { message: { id: string } } }
    const id = queued.r.message.id
    await settle(id)
    const before = (await snapshot(id))?.row
    const gone = await refused(counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { meetings: [meeting] } })])
    const left = (await service(`select count(*)::int as n from public.meetings where id = $1`, [meeting])).rows[0] as { n: number }
    check(`deleting a meeting with ${label}: the meeting is gone`, gone === undefined && left.n === 0, gone?.message ?? `${left.n} left`)
    const after = (await snapshot(id))?.row
    check(`…the notice stays, with no meeting and its firm unchanged`, after !== undefined && after.meeting_id === null && after.firm_id === firm && after.status === before?.status, JSON.stringify(after && { firm_id: after.firm_id, meeting_id: after.meeting_id, status: after.status }))
    check(`…and nothing else about it changed`, withoutMeeting(after) === withoutMeeting(before))
    const update = await refused(counselor, `update public.outbox set meeting_id = null, status = 'queued', body = 'Changed.' where id = $1`, [id])
    const remove = await refused(counselor, `delete from public.outbox where id = $1`, [id])
    check(`…and a counselor still cannot update or delete it directly`, update !== undefined && remove !== undefined && withoutMeeting((await snapshot(id))?.row) === withoutMeeting(after), update?.message ?? remove?.message ?? 'a direct write went through')
  }
}

console.log(failed === 0 ? `\nAll ${count} outbox database checks passed.` : `\n${failed} of ${count} outbox database checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
