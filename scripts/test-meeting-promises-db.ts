// What the database itself enforces about meeting promises and claiming a
// meeting (migration 20261215000025_meeting_promises.sql, docs/meetings/PLAN.md
// section 1): the backfill, the decision rule (the same answers as
// isDecision in shared/meetingPromises.ts), promises made and replaced by
// save_transcript_drafts, claim_meeting, set_promise_status, link_promise,
// unlink_promise, the Activity lines they write, who reads what, and what deleting a task, parent,
// transcript, meeting, student or firm does to a promise.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
// Only invented people.
//
//   node --import tsx scripts/test-meeting-promises-db.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROMISE_COLUMNS, autoLinks, isDecision, promiseState, promisesFromRows } from '../shared/meetingPromises'
import { MIGRATIONS, asService, asUser, chain, migrationFiles, refusal, type Db } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const FILE = '20261215000025_meeting_promises.sql'
const before = migrationFiles().filter((f) => f < FILE).at(-1)
check(`${FILE} is in the chain, after ${before}`, migrationFiles().includes(FILE) && Boolean(before))

// The chain up to the file before, so the backfill has agreements to work from.
const { db } = await chain(before)

async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const as = <T>(userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query<T>(sql, params))
const refused = (userId: string, sql: string, params: unknown[] = []) => refusal(() => as(userId, sql, params))
const service = <T>(sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query<T>(sql, params))
const serviceRefused = (sql: string, params: unknown[] = []) => refusal(() => service(sql, params))
const n = async (sql: string, params: unknown[] = []) => Number(((await service<{ n: number }>(sql, params)).rows[0] as { n: number }).n)
const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const otherOwner = await person('owner@elsewhere.example')
const studentUser = await person('emily@family.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])

const student = randomUUID()
const sibling = randomUUID()
const otherStudent = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $2, 'Ava', 'Chen', 2028), ($4, $5, 'Leo', 'Park', 2027)`, [student, firm, sibling, otherStudent, otherFirm])
await service(`insert into public.student_accounts (user_id, firm_id, student_id) values ($1, $2, $3)`, [studentUser, firm, student]).catch(() => undefined)
const mother = randomUUID()
const father = randomUUID()
await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, phone) values ($1, $3, $4, 'Helen Chen', 'Mother', 'en', 'text', '+15551230001'), ($2, $3, $4, 'Martin Chen', 'Father', 'zh-Hant', 'text', '+15551230003')`, [mother, father, firm, student])

async function meeting(studentId = student, firmId = firm, counselorId: string | null = null): Promise<string> {
  const id = randomUUID()
  await service(`insert into public.meetings (id, firm_id, student_id, title, date, time, status, counselor_id) values ($1, $2, $3, 'Check-in', '2026-12-01', '16:00', 'completed', $4)`, [id, firmId, studentId, counselorId])
  return id
}
async function transcript(meetingId: string, agreements: unknown[] | null, studentId = student, firmId = firm, status = 'ready'): Promise<string> {
  const id = randomUUID()
  await service(
    `insert into public.meeting_transcripts (id, firm_id, student_id, meeting_id, source, status, body, ready_at, created_by, agreements, draft_status, drafted_at) values ($1, $2, $3, $4, 'paste', $5, 'Notes.', now(), $6, $7::jsonb, $8, $9)`,
    [id, firmId, studentId, meetingId, status, owner, agreements === null ? null : JSON.stringify(agreements), agreements === null ? null : 'ready', agreements === null ? null : new Date().toISOString()],
  )
  return id
}
const agreed = (what: string, extra: Record<string, unknown> = {}) => ({ who: 'student', name: 'Emily', what, due: null, decided: false, at_seconds: 30, quote: 'We said so.', ...extra })

// ── The backfill ─────────────────────────────────────────────────────────────
const oldMeeting = await meeting()
const oldReady = await transcript(oldMeeting, [
  agreed('Send the essay draft by Friday', { due: '2026-12-11', decided: true }),
  agreed('Apply early decision to Brookfield', { decided: true }),
  agreed('Book the campus visit', { who: 'parent', name: 'Helen', decided: false }),
  agreed('Look at summer programs', { who: 'counselor', name: null }),
])
const replacedMeeting = await meeting()
await transcript(replacedMeeting, [agreed('Old line')], student, firm, 'replaced')
await db.exec(readFileSync(join(MIGRATIONS, FILE), 'utf8'))
check('the migration applies on top of the chain, with transcripts already there', true)
{
  const made = (await service<{ agreement_index: number; who: string; status: string; due: string | null; parent_id: string | null; name: string | null; done_at: string | null; created_by: string | null; task_id: string | null }>(`select agreement_index, who, status, due::text, parent_id, name, done_at, created_by, task_id from public.meeting_promises where transcript_id = $1 order by agreement_index`, [oldReady])).rows
  check('the backfill makes one promise per agreement of a ready transcript', made.length === 4, String(made.length))
  check('…a decided line with no date that starts with a decision word is done (with its time)', made[1]?.status === 'done' && made[1]?.done_at !== null)
  check('…a line with a date is open even when decided', made[0]?.status === 'open' && made[0]?.due === '2026-12-11' && made[0]?.done_at === null)
  check('…an undecided line is open', made[2]?.status === 'open' && made[3]?.status === 'open')
  check('…a parent named by first name is that parent', made[2]?.who === 'parent' && made[2]?.parent_id === mother && made[2]?.name === 'Helen')
  check('…made by nobody (the database) and linked to no task', made.every((m) => m.created_by === null && m.task_id === null))
  check('…a replaced transcript gives no promise', (await n(`select count(*)::int n from public.meeting_promises where meeting_id = $1`, [replacedMeeting])) === 0)
}

// ── The decision rule, the same in SQL and in TS ─────────────────────────────
{
  const lines: Array<{ what: string; decided: boolean; due: string | null }> = [
    { what: 'Apply early decision to Brookfield', decided: true, due: null },
    { what: 'We will apply to six schools', decided: true, due: null },
    { what: 'Focus on the personal statement first', decided: true, due: null },
    { what: 'Keep the SAT score as it is', decided: true, due: null },
    { what: 'Stick with biology as the major', decided: true, due: null },
    { what: 'Skip the ACT', decided: true, due: null },
    { what: 'Not retaking the SAT', decided: true, due: null },
    { what: 'Don’t send the extra letter', decided: true, due: null },
    { what: 'Go with the Common App essay prompt 2', decided: true, due: null },
    { what: 'To prioritise the scholarship essays', decided: true, due: null },
    { what: 'Send the essay draft by Friday', decided: true, due: null },
    { what: 'Write to the admissions office', decided: true, due: null },
    { what: 'Book the campus visit', decided: false, due: null },
    { what: 'Apply early decision to Brookfield', decided: false, due: null },
    { what: 'Apply early decision to Brookfield', decided: true, due: '2026-11-01' },
    { what: '申请早申', decided: true, due: null },
    { what: '不考SAT了', decided: true, due: null },
    { what: 'Nothing changes for now', decided: true, due: null },
    { what: 'User research for the robotics club', decided: true, due: null },
    { what: 'Applying to Northfield in the spring', decided: true, due: null },
  ]
  // As the database itself (the rule is internal: no role may call it).
  const sql = await db.query<{ v: boolean }>(`select public.meeting_promise_is_decision_(x) v from jsonb_array_elements($1::jsonb) with ordinality e(x, o) order by o`, [JSON.stringify(lines)])
  const differ = lines.map((l, i) => ({ l, ts: isDecision(l), sql: sql.rows[i]?.v })).filter((x) => x.ts !== x.sql)
  check('twenty invented lines: the database and isDecision give the same answer for each', differ.length === 0, differ.map((d) => `${d.l.what}: ts ${d.ts}, sql ${d.sql}`).join('; '))
  const decisions = lines.filter((l) => isDecision(l)).length
  check('…eleven are decisions and nine are to-dos (Chinese, dates, actions, open lines and look-alike words are to-dos)', decisions === 11, String(decisions))
}

// ── Who reads and writes ─────────────────────────────────────────────────────
const promiseOf = async (transcriptId: string, index: number) => ((await service<{ id: string }>(`select id from public.meeting_promises where transcript_id = $1 and agreement_index = $2`, [transcriptId, index])).rows[0] as { id: string }).id
{
  const p = await promiseOf(oldReady, 0)
  check('a member (counselor) of the firm reads its promises', (await as(counselor, `select id from public.meeting_promises where id = $1`, [p])).rows.length === 1)
  check('…another firm reads none', (await as(otherOwner, `select id from public.meeting_promises`)).rows.length === 0)
  check('…a student’s own sign-in reads none, not even about themselves', (await as(studentUser, `select id from public.meeting_promises`)).rows.length === 0)
  check('…someone not signed in cannot read the table', (await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(`select id from public.meeting_promises`) }))) !== undefined)
  check('a member cannot insert, update or delete a promise directly', (await refused(owner, `insert into public.meeting_promises (firm_id, student_id, meeting_id, who, what) values ($1, $2, $3, 'student', 'x')`, [firm, student, oldMeeting]))?.code === '42501' && (await refused(owner, `update public.meeting_promises set status = 'done' where id = $1`, [p]))?.code === '42501' && (await refused(owner, `delete from public.meeting_promises where id = $1`, [p]))?.code === '42501')
  const internal = ['meeting_promises_written_', 'meeting_promise_is_decision_', 'meeting_promises_from_transcript_']
  const callable = await service<{ f: string }>(`select p.proname f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1) and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`, [internal])
  check('the trigger, the decision rule and the sync are not callable by anyone signed in or not', callable.rows.length === 0, callable.rows.map((r) => r.f).join(', '))
  check('a member cannot run the sync to remake promises', (await refused(owner, `select public.meeting_promises_from_transcript_($1)`, [oldReady]))?.code === '42501')
  check('nor finish a drafting run', (await refused(owner, `select public.save_transcript_drafts($1, null, null, null, '[]'::jsonb, false)`, [oldReady]))?.code === '42501')
}

// ── The table's own rules ────────────────────────────────────────────────────
{
  const p = await promiseOf(oldReady, 0)
  const other = await meeting()
  check('a promise never moves to another meeting, even by the server', (await serviceRefused(`update public.meeting_promises set meeting_id = $1 where id = $2`, [other, p]))?.code === '42501')
  check('…nor takes another place in the list once it has one', (await serviceRefused(`update public.meeting_promises set agreement_index = 3 where id = $1`, [p]))?.code === '42501')
  check('a promise comes from a transcript of its own meeting', (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, transcript_id, agreement_index, who, what) values ($1, $2, $3, $4, 9, 'student', 'Elsewhere')`, [firm, student, other, oldReady]))?.code === '23514')
  check('…of the same student (a meeting of a sibling is refused)', (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, who, what) values ($1, $2, $3, 'student', 'Crossed')`, [firm, sibling, oldMeeting]))?.code === '23503')
  check('what is 1 to 300 characters; a reason at most 200; dropped carries no task', (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, who, what) values ($1, $2, $3, 'student', '  ')`, [firm, student, oldMeeting]))?.code === '23514' && (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, who, what) values ($1, $2, $3, 'student', repeat('a', 301))`, [firm, student, oldMeeting]))?.code === '23514')
  check('only a parent’s promise names a parent', (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, who, parent_id, what) values ($1, $2, $3, 'student', $4, 'Mixed')`, [firm, student, oldMeeting, mother]))?.code === '23514')
  check('one promise per item of a transcript’s list', (await serviceRefused(`insert into public.meeting_promises (firm_id, student_id, meeting_id, transcript_id, agreement_index, who, what) values ($1, $2, $3, $4, 0, 'student', 'Twice')`, [firm, student, oldMeeting, oldReady]))?.code === '23505')
}

// ── claim_meeting ────────────────────────────────────────────────────────────
{
  const unclaimed = await meeting()
  const claimed = (await as<{ v: { counselor_id: string; updated_at: string } }>(counselor, `select public.claim_meeting($1) v`, [unclaimed])).rows[0]?.v
  check('a member claims a meeting with no counselor', claimed?.counselor_id === counselor && (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id = $2`, [unclaimed, counselor])) === 1)
  check('…a second press answers the same', (await as<{ v: { counselor_id: string } }>(counselor, `select public.claim_meeting($1) v`, [unclaimed])).rows[0]?.v.counselor_id === counselor)
  check('…another member cannot take it then (PT409)', (await refused(owner, `select public.claim_meeting($1)`, [unclaimed]))?.code === 'PT409' && (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id = $2`, [unclaimed, counselor])) === 1)
  const theirs = await meeting(otherStudent, otherFirm)
  check('a member of another firm cannot claim this firm’s meeting, nor this firm theirs', (await refused(otherOwner, `select public.claim_meeting($1)`, [await meeting()]))?.code === '42501' && (await refused(owner, `select public.claim_meeting($1)`, [theirs]))?.code === '42501' && (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id is null`, [theirs])) === 1)
  check('…nor a student’s own sign-in', (await refused(studentUser, `select public.claim_meeting($1)`, [await meeting()]))?.code === '42501')
  check('…a meeting that is not there is refused with the same words', (await refused(owner, `select public.claim_meeting($1)`, [randomUUID()]))?.message === 'That meeting is not in your firm.')
  check('a browser save still cannot move a claimed meeting to another member', (await refused(owner, `update public.meetings set counselor_id = $1 where id = $2`, [owner, unclaimed]))?.code === '42501')
}

// ── set_promise_status, link_promise, unlink_promise ─────────────────────────
const task = randomUUID()
const siblingTask = randomUUID()
const otherTask = randomUUID()
await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, 'Send the essay draft', 'essay', 'student', '2026-12-11', 'todo', 'counselor'), ($4, $2, $5, 'Sibling task', 'planning', 'student', '2026-12-11', 'todo', 'counselor')`, [task, firm, student, siblingTask, sibling])
await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, 'Their task', 'planning', 'student', '2026-12-11', 'todo', 'counselor')`, [otherTask, otherFirm, otherStudent])
type Row = { status: string; task_id: string | null; link_kind: string | null; dropped_reason: string | null; touched_at: string | null; done_at: string | null }
const rowOf = async (id: string) => (await service<Row>(`select status, task_id, link_kind, dropped_reason, touched_at, done_at from public.meeting_promises where id = $1`, [id])).rows[0] as Row
{
  const p = await promiseOf(oldReady, 3)
  check('a status other than open, done or dropped is refused', (await refused(counselor, `select public.set_promise_status($1, 'overdue')`, [p]))?.code === '22023')
  const done = (await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'done') v`, [p])).rows[0]?.v
  check('a member marks an unlinked promise done: done_at and touched_at set, answered as the row', done?.status === 'done' && done.done_at !== null && done.touched_at !== null)
  const reopened = await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'open') v`, [p])
  check('…and reopens it: done_at cleared', reopened.rows[0]?.v.status === 'open' && reopened.rows[0]?.v.done_at === null)

  check('link_promise refuses a task of another student of the firm', (await refused(counselor, `select public.link_promise($1, $2, 'manual')`, [p, siblingTask]))?.message === 'Choose a task of this student.')
  check('…and a task of another firm', (await refused(counselor, `select public.link_promise($1, $2, 'manual')`, [p, otherTask]))?.code === '22023')
  check('…and a kind it does not know', (await refused(counselor, `select public.link_promise($1, $2, 'guess')`, [p, task]))?.code === '22023')
  const fresh = await promiseOf(oldReady, 0)
  const auto = (await as<{ v: Row }>(counselor, `select public.link_promise($1, $2, 'auto') v`, [fresh, task])).rows[0]?.v
  check('an automatic link does not count as the counselor’s touch', auto?.task_id === task && auto.link_kind === 'auto' && auto.touched_at === null)
  const linked = (await as<{ v: Row }>(counselor, `select public.link_promise($1, $2, 'manual') v`, [p, task])).rows[0]?.v
  check('a manual link does, and a task may carry several promises', linked?.task_id === task && linked.link_kind === 'manual' && linked.touched_at !== null && (await n(`select count(*)::int n from public.meeting_promises where task_id = $1`, [task])) === 2)
  check('done on a linked promise is refused: its task is what gets marked done', (await refused(counselor, `select public.set_promise_status($1, 'done')`, [p]))?.message === 'Mark its task done.')
  check('a reason over 200 characters is refused', (await refused(counselor, `select public.set_promise_status($1, 'dropped', repeat('x', 201))`, [p]))?.code === '22023')
  const dropped = (await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'dropped', '  The family chose another school. ') v`, [p])).rows[0]?.v
  check('dropping unlinks it and keeps the reason, trimmed', dropped?.status === 'dropped' && dropped.task_id === null && dropped.link_kind === null && dropped.dropped_reason === 'The family chose another school.')
  check('a dropped promise is not linked until reopened', (await refused(counselor, `select public.link_promise($1, $2, 'manual')`, [p, task]))?.message === 'Reopen this promise first.')
  const back = (await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'open', 'ignored') v`, [p])).rows[0]?.v
  check('reopening clears the reason', back?.status === 'open' && back.dropped_reason === null)
  const blank = (await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'dropped', '   ') v`, [p])).rows[0]?.v
  check('an empty reason is kept as none', blank?.status === 'dropped' && blank.dropped_reason === null)
  await as(counselor, `select public.set_promise_status($1, 'open')`, [p])
  await as(counselor, `select public.link_promise($1, $2, 'confirmed')`, [p, task])
  const unlinked = (await as<{ v: Row }>(owner, `select public.unlink_promise($1) v`, [p])).rows[0]?.v
  check('unlink_promise takes it off its task, still open', unlinked?.task_id === null && unlinked.link_kind === null && unlinked.status === 'open')
  for (const [name, sql, params] of [
    ['set_promise_status', `select public.set_promise_status($1, 'done')`, [p]],
    ['link_promise', `select public.link_promise($1, $2, 'manual')`, [p, task]],
    ['unlink_promise', `select public.unlink_promise($1)`, [p]],
  ] as const) {
    const outsider = await refused(otherOwner, sql, [...params])
    const kid = await refused(studentUser, sql, [...params])
    check(`${name} refuses another firm and a student’s own sign-in, in the words used for a promise that is not there`, outsider?.code === '42501' && outsider.message === 'That promise is not in your firm.' && kid?.code === '42501')
  }
  check('…and nothing changed', (await rowOf(p)).status === 'open' && (await rowOf(p)).task_id === null)
}

// ── Promises made and replaced by save_transcript_drafts ─────────────────────
{
  const m = await meeting()
  const t1 = await transcript(m, null)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t1])
  const save = (t: string, agreements: unknown[] | null) =>
    serviceRefused(`select public.save_transcript_drafts($1, null, null, null, $2::jsonb, false)`, [t, agreements === null ? null : JSON.stringify(agreements)])
  const first = [agreed('Send the essay draft', { due: '2026-12-11' }), agreed('Book the campus visit', { who: 'parent', name: 'Martin Chen' }), agreed('Choose three safety schools'), agreed('Ask Ms. Ortiz for a letter', { who: 'parent', name: 'Chen' })]
  check('a drafting run’s agreements make the meeting’s promises in the same save', (await save(t1, first)) === undefined && (await n(`select count(*)::int n from public.meeting_promises where transcript_id = $1`, [t1])) === 4)
  check('…a parent named in full is that parent; a surname alone (neither parent’s whole name nor first word) names no one, the name said kept', (await n(`select count(*)::int n from public.meeting_promises where transcript_id = $1 and agreement_index = 1 and parent_id = $2`, [t1, father])) === 1 && (await n(`select count(*)::int n from public.meeting_promises where transcript_id = $1 and agreement_index = 3 and parent_id is null and name = 'Chen'`, [t1])) === 1)
  check('a run that keeps the agreements (none given) leaves the promises as they are', (await save(t1, null)) === undefined && (await n(`select count(*)::int n from public.meeting_promises where transcript_id = $1`, [t1])) === 4)

  const touched = await promiseOf(t1, 0)
  await as(counselor, `select public.set_promise_status($1, 'done')`, [touched])
  const autoLinked = await promiseOf(t1, 1)
  await as(counselor, `select public.link_promise($1, $2, 'auto')`, [autoLinked, task])
  const untouched = await promiseOf(t1, 2)
  // "Draft again": the same transcript, a new list. The first line said again in other spacing, a new line.
  const second = [agreed('Book the campus visit', { who: 'parent', name: 'Martin Chen' }), agreed('Send  the essay draft.', { due: '2026-12-11' }), agreed('Finish the activities list')]
  check('drafting again saves', (await save(t1, second)) === undefined)
  const rows = (await service<{ id: string; agreement_index: number | null; what: string; status: string }>(`select id, agreement_index, what, status from public.meeting_promises where meeting_id = $1 order by agreement_index nulls last, what`, [m])).rows
  check('…promises nobody touched are replaced', !rows.some((r) => r.id === untouched) && rows.some((r) => r.what === 'Finish the activities list' && r.agreement_index === 2))
  check('…one the counselor marked done is kept, done, and takes its line’s new place (same words, other spacing)', rows.some((r) => r.id === touched && r.status === 'done' && r.agreement_index === 1))
  check('…one linked automatically is kept, linked, at its new place', rows.some((r) => r.id === autoLinked && r.agreement_index === 0) && (await rowOf(autoLinked)).task_id === task)
  check('…and no line is doubled', rows.length === 3, rows.map((r) => `${r.agreement_index}:${r.what}`).join(' | '))

  // A replacing transcript: T1 becomes replaced, T2's agreements are saved.
  const t2 = randomUUID()
  await service(`insert into public.meeting_transcripts (id, firm_id, student_id, meeting_id, source, status, created_by) values ($1, $2, $3, $4, 'paste', 'uploading', $5)`, [t2, firm, student, m, owner])
  await service(`select public.ready_transcript($1, 'Newer notes.', null, 'en', null)`, [t2])
  check('a newer transcript replaces the older one', (await n(`select count(*)::int n from public.meeting_transcripts where id = $1 and status = 'replaced'`, [t1])) === 1)
  check('…its promises stay until the newer one’s agreements are saved', (await n(`select count(*)::int n from public.meeting_promises where meeting_id = $1`, [m])) === 3)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t2])
  check('…then saving them replaces the older transcript’s untouched promises', (await save(t2, [agreed('Send the essay draft', { due: '2026-12-11' }), agreed('Visit Brookfield in March', { who: 'counselor', name: null })])) === undefined && (await n(`select count(*)::int n from public.meeting_promises where meeting_id = $1 and transcript_id = $2 and what = 'Finish the activities list'`, [m, t1])) === 0)
  check('…keeps the touched ones of the older transcript, out of its list (no place), standing for the same line', (await n(`select count(*)::int n from public.meeting_promises where id in ($1, $2) and transcript_id = $3 and agreement_index is null`, [touched, autoLinked, t1])) === 2 && (await n(`select count(*)::int n from public.meeting_promises where transcript_id = $1`, [t2])) === 1)
  check('a replaced transcript is never saved over', (await save(t1, [agreed('Late line')]))?.code === '22023')
}

// ── From a drafting run to an automatic link, and status both ways (Phase 3) ─
{
  const m = await meeting()
  const t = await transcript(m, null)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t])
  await service(`select public.save_transcript_drafts($1, null, null, null, $2::jsonb, false)`, [t, JSON.stringify([agreed('Send the essay draft to Ms. Ortiz', { due: '2026-11-20', at_seconds: 120 }), agreed('Book the campus visit', { who: 'parent', name: 'Helen', at_seconds: 400 })])])
  // As the browser reads them: the same columns, as JSON (dates and times as text).
  const read = async () => promisesFromRows((await as<{ v: unknown }>(counselor, `select to_jsonb(p) v from (select ${PROMISE_COLUMNS} from public.meeting_promises where meeting_id = $1) p`, [m])).rows.map((r) => r.v))
  // The counselor approves the essay draft: the store makes the task (as reviewDraftTask does) and saves it.
  const approved = randomUUID()
  await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source, meeting_id) values ($1, $2, $3, 'Send essay draft to Ms. Ortiz', 'essay', 'student', '2026-11-20', 'todo', 'ai_meeting', $4)`, [approved, firm, student, m])
  const meetings = [{ id: m, ai: { auto: { transcriptId: t }, draftTasks: [
    { id: 'd1', title: 'Send essay draft to Ms. Ortiz', owner: 'student', dueDate: '2026-11-20', dueDateBasis: 'stated' as const, at: 118, review: 'approved' },
    { id: 'd2', title: 'Book the campus visit', owner: 'parent', dueDate: '2026-12-20', dueDateBasis: 'unsaid' as const, at: 400, review: 'pending' },
  ] } }]
  const tasks = [{ id: approved, studentId: student, title: 'Send essay draft to Ms. Ortiz', owner: 'student', status: 'todo', dueDate: '2026-11-20', meetingId: m, source: 'ai_meeting' }]
  const links = autoLinks(await read(), meetings, tasks)
  check('the promises a drafting run made pair with the approved drafted task of the same moment, and only it', links.length === 1 && links[0]?.taskId === approved, JSON.stringify(links))
  for (const l of links) await as(counselor, `select public.link_promise($1, $2, 'auto')`, [l.promiseId, l.taskId])
  const after = await read()
  const essay = after.find((p) => p.what.startsWith('Send'))
  check('…linked automatically (not a touch), and asking again makes nothing new', essay?.taskId === approved && essay.linkKind === 'auto' && !essay.touchedAt && autoLinks(after, meetings, tasks).length === 0)
  await service(`update public.tasks set status = 'done', completed_on = '2026-12-02' where id = $1`, [approved])
  check('the task marked done: the promise shows done (its stored status untouched)', essay?.status === 'open' && promiseState(essay, { id: approved, status: 'done' }, '2026-12-06') === 'done')
  await service(`update public.tasks set status = 'todo', completed_on = null where id = $1`, [approved])
  check('the task reopened after its date: the promise shows overdue', essay !== undefined && promiseState(essay, { id: approved, status: 'todo', dueDate: '2026-11-20' }, '2026-12-06') === 'overdue')
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t])
  await service(`select public.save_transcript_drafts($1, null, null, null, $2::jsonb, false)`, [t, JSON.stringify([agreed('Book the campus visit', { who: 'parent', name: 'Helen', at_seconds: 400 })])])
  const redrafted = await read()
  check('drafting again keeps the automatically linked promise (it has a task) and replaces the untouched one', redrafted.length === 2 && redrafted.some((p) => p.id === essay?.id && p.taskId === approved) && !after.some((p) => p.what.startsWith('Book') && redrafted.some((q) => q.id === p.id)))
  const dropped = (await as<{ v: Row }>(counselor, `select public.set_promise_status($1, 'dropped', 'Not needed now.') v`, [essay?.id])).rows[0]?.v
  check('dropping the linked promise unlinks it; its task stays as it was', dropped?.task_id === null && dropped.status === 'dropped' && (await n(`select count(*)::int n from public.tasks where id = $1 and status = 'todo'`, [approved])) === 1)
}

// ── Activity lines ───────────────────────────────────────────────────────────
{
  type Line = { actor: string; actor_user: string | null; student_id: string; text: string; kind: string | null }
  const lines = async () => (await service<Line>(`select actor, actor_user, student_id, text, kind from public.activity where student_id = $1 order by seq`, [sibling])).rows
  const last = async () => (await lines()).at(-1)
  const m = await meeting(sibling)
  const claim = (await as<{ v: { activity?: { text: string } } }>(counselor, `select public.claim_meeting($1) v`, [m])).rows[0]?.v
  const claimed = await last()
  check('claiming a meeting writes a counselor line naming who and the student, as the caller', claimed?.text === 'Dana claimed the meeting with Ava Chen on Dec 1, 2026.' && claimed.actor === 'counselor' && claimed.actor_user === counselor && claimed.kind === null && claim?.activity?.text === claimed.text, JSON.stringify(claimed))
  const count = (await lines()).length
  await as(counselor, `select public.claim_meeting($1)`, [m])
  check('claiming it again (already theirs) writes nothing', (await lines()).length === count)

  const long = 'Write the second supplemental essay about the robotics team and send it by Friday evening'
  const t = await transcript(m, [agreed('Send the essay draft', { name: 'Ava' }), agreed(long, { name: 'Ava' })], sibling)
  await db.query(`select public.meeting_promises_from_transcript_($1)`, [t])
  const a = await promiseOf(t, 0)
  const b = await promiseOf(t, 1)
  const quoted = `“${long.slice(0, 60).trimEnd()}…”`

  const done = (await as<{ v: { status: string; activity?: { text: string } } }>(counselor, `select public.set_promise_status($1, 'done') v`, [b])).rows[0]?.v
  const doneLine = await last()
  check('marking a promise done writes a line: who, the student, the promise’s first 60 characters', doneLine?.text === `Dana marked a promise done for Ava Chen: ${quoted}.` && doneLine.actor_user === counselor && done?.status === 'done' && done.activity?.text === doneLine.text, doneLine?.text)
  check('…never more of the promise than its first 60 characters', !doneLine?.text.includes(long.slice(61)))
  await as(owner, `select public.set_promise_status($1, 'open') v`, [b])
  check('reopening it writes a line as the one who did it', (await last())?.text === `Avery reopened a promise for Ava Chen: ${quoted}.` && (await last())?.actor_user === owner)
  await as(counselor, `select public.set_promise_status($1, 'dropped', 'A private reason the family must not read.')`, [b])
  const dropLine = await last()
  check('dropping it writes a line without the reason', dropLine?.text === `Dana dropped a promise for Ava Chen: ${quoted}.` && !dropLine.text.includes('private reason'), dropLine?.text)
  const before = (await lines()).length
  await as(counselor, `select public.set_promise_status($1, 'dropped', 'Another reason.')`, [b])
  check('the same status again (a new reason) writes nothing', (await lines()).length === before)

  const k = randomUUID()
  await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, 'Send the essay draft to Ms. Rivera', 'essay', 'student', '2026-12-11', 'todo', 'counselor')`, [k, firm, sibling])
  const auto = (await as<{ v: { activity?: unknown } }>(counselor, `select public.link_promise($1, $2, 'auto') v`, [a, k])).rows[0]?.v
  check('an automatic link writes no line', (await lines()).length === before && auto?.activity === undefined)
  await as(counselor, `select public.unlink_promise($1)`, [a])
  const unlinkLine = await last()
  check('unlinking writes a line', unlinkLine?.text === 'Dana unlinked a promise for Ava Chen from its task: “Send the essay draft”.', unlinkLine?.text)
  const linked = (await as<{ v: { activity?: { text: string } } }>(counselor, `select public.link_promise($1, $2, 'manual') v`, [a, k])).rows[0]?.v
  const linkLine = await last()
  check('linking by hand writes a line naming the task', linkLine?.text === 'Dana linked a promise for Ava Chen to the task “Send the essay draft to Ms. Rivera”: “Send the essay draft”.' && linked?.activity?.text === linkLine.text, linkLine?.text)
  const n1 = (await lines()).length
  await as(counselor, `select public.link_promise($1, $2, 'confirmed')`, [a, k])
  check('linking to the task it already has writes nothing', (await lines()).length === n1)
  await as(counselor, `select public.unlink_promise($1)`, [a])
  const n2 = (await lines()).length
  await as(counselor, `select public.unlink_promise($1)`, [a])
  check('unlinking one that has no task writes nothing', (await lines()).length === n2)
  const refusedLine = await refused(counselor, `select public.set_promise_status($1, 'overdue')`, [a])
  check('a refused change writes nothing', refusedLine?.code === '22023' && (await lines()).length === n2)
  check('every line is a counselor’s, with no kind, about the student', (await lines()).every((l) => l.actor === 'counselor' && l.kind === null && l.student_id === sibling))
  check('a student reads none of these lines', (await as(studentUser, `select id from public.activity where student_id = $1`, [sibling])).rows.length === 0)
}

// ── What deleting does ───────────────────────────────────────────────────────
{
  const m = await meeting()
  const t = await transcript(m, null)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t])
  await service(`select public.save_transcript_drafts($1, null, null, null, $2::jsonb, false)`, [t, JSON.stringify([agreed('Send the essay draft'), agreed('Book the campus visit', { who: 'parent', name: 'Helen' }), agreed('Draft the activities list'), agreed('Ask for the second letter'), agreed('Visit the library')])])
  const linkedTask = randomUUID()
  await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, 'Send the essay draft', 'essay', 'student', '2026-12-11', 'todo', 'counselor')`, [linkedTask, firm, student])
  const p = await promiseOf(t, 0)
  await as(owner, `select public.link_promise($1, $2, 'manual')`, [p, linkedTask])
  const deleted = await refusal(() => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { tasks: [linkedTask] } })]))
  const left = await rowOf(p)
  check('deleting a task leaves its promise open and unlinked', deleted === undefined && left.status === 'open' && left.task_id === null && left.link_kind === null, deleted?.message)
  const parentPromise = await promiseOf(t, 1)
  check('a parent’s promise names the parent', (await n(`select count(*)::int n from public.meeting_promises where id = $1 and parent_id = $2`, [parentPromise, mother])) === 1)
  await service(`delete from public.parents where id = $1`, [mother])
  check('deleting the parent keeps the promise without them (the name said stays)', (await n(`select count(*)::int n from public.meeting_promises where id = $1 and parent_id is null and who = 'parent' and name = 'Helen'`, [parentPromise])) === 1)
  // Before the transcript goes: one promise marked done by hand, one unlinked by hand, one linked automatically (not a touch), one left alone.
  const doneByHand = await promiseOf(t, 2)
  await as(counselor, `select public.set_promise_status($1, 'done')`, [doneByHand])
  const autoTask = randomUUID()
  await service(`insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, 'Ask for the second letter', 'planning', 'student', '2026-12-11', 'todo', 'counselor')`, [autoTask, firm, student])
  const autoLinked = await promiseOf(t, 3)
  await as(counselor, `select public.link_promise($1, $2, 'auto')`, [autoLinked, autoTask])
  const untouched = await promiseOf(t, 4)
  await service(`delete from public.meeting_transcripts where id = $1`, [t])
  const stayed = (await service<{ id: string; transcript_id: string | null; agreement_index: number | null; status: string }>(`select id, transcript_id, agreement_index, status from public.meeting_promises where meeting_id = $1 order by id`, [m])).rows
  const ids = new Set(stayed.map((r) => r.id))
  check('deleting the transcript keeps the promises a counselor touched (linked then left unlinked by the task’s deletion, marked done by hand)', ids.has(p) && ids.has(doneByHand) && stayed.find((r) => r.id === doneByHand)?.status === 'done', JSON.stringify(stayed))
  check('…with no transcript and no place in its agreements', stayed.length > 0 && stayed.every((r) => r.transcript_id === null && r.agreement_index === null))
  check('…and deletes its untouched ones: never handled, and linked only automatically (its task stays)', !ids.has(parentPromise) && !ids.has(untouched) && !ids.has(autoLinked) && stayed.length === 2 && (await n(`select count(*)::int n from public.tasks where id = $1`, [autoTask])) === 1)
  const t3 = await transcript(m, [agreed('Send the résumé')])
  await db.query(`select public.meeting_promises_from_transcript_($1)`, [t3])
  const hand = await promiseOf(t3, 0)
  await as(counselor, `select public.link_promise($1, $2, 'manual')`, [hand, autoTask])
  await as(counselor, `select public.unlink_promise($1)`, [hand])
  await service(`delete from public.meeting_transcripts where id = $1`, [t3])
  check('a promise unlinked by hand stays when its transcript is deleted', (await n(`select count(*)::int n from public.meeting_promises where id = $1 and transcript_id is null and task_id is null`, [hand])) === 1)
  check('a kept promise is still the counselor’s to change: drop it', (await refused(counselor, `select public.set_promise_status($1, 'dropped')`, [hand])) === undefined)

  const m2 = await meeting()
  const t2 = await transcript(m2, null)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now() where id = $1`, [t2])
  await service(`select public.save_transcript_drafts($1, null, null, null, $2::jsonb, false)`, [t2, JSON.stringify([agreed('Send the essay draft')])])
  await as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { meetings: [m2] } })])
  check('deleting the meeting deletes its promises', (await n(`select count(*)::int n from public.meeting_promises where meeting_id = $1`, [m2])) === 0)

  const before = await n(`select count(*)::int n from public.meeting_promises where student_id = $1`, [student])
  const kept = await promiseOf(oldReady, 0)
  await as(owner, `select public.link_promise($1, $2, 'manual')`, [kept, task]).catch(() => undefined)
  const gone = await refusal(() => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { students: [student] } })]))
  check('deleting the student (with linked tasks and parents) deletes every promise of theirs', gone === undefined && before > 0 && (await n(`select count(*)::int n from public.meeting_promises where student_id = $1`, [student])) === 0, gone?.message)
}
{
  const m = await meeting(otherStudent, otherFirm)
  await transcript(m, [agreed('Their line')], otherStudent, otherFirm)
  await db.query(`select public.meeting_promises_from_transcript_(id) from public.meeting_transcripts where meeting_id = $1`, [m])
  const s = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Maya', 'Ruiz', 2027)`, [s, firm])
  const mm = await meeting(s)
  await transcript(mm, [agreed('Our line')], s)
  await db.query(`select public.meeting_promises_from_transcript_(id) from public.meeting_transcripts where meeting_id = $1`, [mm])
  const theirs = await n(`select count(*)::int n from public.meeting_promises where firm_id = $1`, [otherFirm])
  check('both firms hold promises before the firm is deleted', theirs === 1 && (await n(`select count(*)::int n from public.meeting_promises where firm_id = $1`, [firm])) >= 1)
  await service(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firm, counselor])
  const deleted = await refused(owner, `select public.delete_firm('Northgate College Counseling')`)
  check('deleting the firm deletes its promises; another firm’s stay', deleted === undefined && (await n(`select count(*)::int n from public.meeting_promises where firm_id = $1`, [firm])) === 0 && (await n(`select count(*)::int n from public.meeting_promises where firm_id = $1`, [otherFirm])) === theirs, deleted?.message)
}

await db.close()
console.log(failed === 0 ? `\nAll ${count} meeting promise database checks passed.` : `\n${failed} of ${count} meeting promise database checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
