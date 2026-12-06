// What the database keeps whole: the rules the app already holds, the indexes
// its reads need, and what is left when a student, a parent, a task, a member
// or a firm goes. Offline: the whole migration chain runs in PGlite.
//
//   node --import tsx scripts/test-integrity.ts      (also run by npm run test:notes)

import { createHash, randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal, type Db } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000010_integrity.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
const as = (userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query(sql, params))
const hash = () => createHash('sha256').update(randomUUID()).digest('hex')
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}

// ── The rules ────────────────────────────────────────────────────────────────

{
  const added = (await db.query<{ t: string; n: string; v: boolean }>(
    `select conrelid::regclass::text t, conname n, convalidated v from pg_constraint
      where connamespace = 'public'::regnamespace and conname in (
        'students_names_present', 'students_grad_year_range', 'parents_name_present', 'tasks_title_present',
        'colleges_name_present', 'meetings_title_present', 'outbox_parent_matches_recipient', 'outbox_body_present', 'outbox_recipient_present')`,
  )).rows
  check('nine rules are added', added.length === 9, added.map((r) => r.n).join(', '))
  check('…each "not valid": no stored row is looked at, so the migration cannot fail on an old one', added.every((r) => !r.v))
}

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])

{
  const blank = await refusal(() => as(owner, `insert into public.students (firm_id, first_name, last_name, grad_year) values ($1, '  ', 'Chen', 2027)`, [firm]))
  check('a student with a blank first name is refused', blank?.code === '23514', blank?.message)
  const year = await refusal(() => as(owner, `insert into public.students (firm_id, first_name, last_name, grad_year) values ($1, 'Emily', 'Chen', 27)`, [firm]))
  check('a graduation year that is not a year is refused', year?.code === '23514', year?.message)
  const good = await refusal(() => as(owner, `insert into public.students (firm_id, first_name, last_name, grad_year) values ($1, 'Emily', 'Chen', 2027)`, [firm]))
  check('a student the forms would save is saved', good === undefined, good?.message)
}

// An old row from before the rule: it is still there, and the migration applied over it.
{
  const old = await chain('20261215000008_student_links.sql')
  const o = await asUser(old.db, (await old.db.query<{ id: string }>(`insert into auth.users (email) values ('old@northgate.example') returning id`)).rows[0].id, async (tx) => (await tx.query<{ id: string }>(`select public.create_firm('Old Firm', 'Old Owner') as id`)).rows[0].id)
  await asService(old.db, (tx) => tx.query(`insert into public.students (firm_id, first_name, last_name, grad_year) values ($1, '', 'Blank', 1999)`, [o]))
  let ok = true
  for (const file of ['20261215000009', '20261215000010'].flatMap((p) => applied.filter((f) => f.startsWith(p)))) {
    try {
      await old.db.exec((await import('node:fs')).readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))
    } catch (e) {
      ok = false
      console.log(`  ${file}: ${(e as Error).message}`)
    }
  }
  check('the migration applies over a stored row that breaks a new rule, and leaves the row as it was', ok && (await old.db.query(`select 1 from public.students where last_name = 'Blank'`)).rows.length === 1)
  await old.db.close()
}

// ── Indexes for the reads the app makes ──────────────────────────────────────

{
  const want = [
    'students_firm_seq_idx', 'parents_firm_seq_idx', 'tasks_firm_seq_idx', 'meetings_firm_seq_idx', 'colleges_firm_seq_idx', 'documents_firm_seq_idx',
    'reports_firm_seq_idx', 'outbox_firm_seq_idx', 'activity_firm_seq_idx', 'weekly_texts_firm_seq_idx', 'personal_notes_firm_seq_idx', 'college_list_drafts_firm_seq_idx',
    'outbox_due_idx', 'outbox_dedupe_key_idx', 'outbox_sent_email_idx', 'outbox_student_sent_idx', 'tasks_student_idx', 'meetings_student_date_idx',
    'activity_student_seq_idx', 'inbound_messages_firm_received_idx', 'agent_proposals_thread_idx', 'phone_send_jobs_lease_idx', 'phone_send_jobs_expiry_idx',
  ]
  const have = new Set((await db.query<{ i: string }>(`select indexname i from pg_indexes where schemaname = 'public'`)).rows.map((r) => r.i))
  const missing = want.filter((i) => !have.has(i))
  check('every index for a read the app makes is there', missing.length === 0, missing.join(', '))
  // Every table the caseload pages through in seq order has an index that serves it.
  const paged = ['students', 'parents', 'tasks', 'meetings', 'colleges', 'documents', 'reports', 'outbox', 'activity', 'weekly_texts', 'personal_notes', 'college_list_drafts']
  const defs = (await db.query<{ t: string; d: string }>(`select tablename t, indexdef d from pg_indexes where schemaname = 'public'`)).rows
  const unserved = paged.filter((t) => !defs.some((r) => r.t === t && /\(firm_id, seq\)/.test(r.d)))
  check('each table the caseload reads a page at a time has a (firm_id, seq) index', unserved.length === 0, unserved.join(', '))
}

// ── What goes when a student goes ────────────────────────────────────────────

/** Every row in public that still holds `value` in any column, as "table.column". */
async function holding(value: string): Promise<string[]> {
  const cols = (await db.query<{ t: string; c: string }>(
    `select c.table_name t, c.column_name c from information_schema.columns c join pg_class r on r.relname = c.table_name and r.relnamespace = 'public'::regnamespace and r.relkind = 'r'
      where c.table_schema = 'public' and c.data_type in ('uuid', 'text', 'jsonb', 'ARRAY')`,
  )).rows
  const out: string[] = []
  for (const { t, c } of cols) {
    const n = (await service(`select count(*)::int n from public."${t}" where "${c}"::text like '%' || $1 || '%'`, [value])).rows[0] as { n: number }
    if (n.n > 0) out.push(`${t}.${c}`)
  }
  return out
}

async function aStudentWithEverything(first: string): Promise<Record<string, string>> {
  const ids: Record<string, string> = { student: randomUUID(), parent: randomUUID(), task: randomUUID(), meeting: randomUUID(), doc: randomUUID(), report: randomUUID(), college: randomUUID(), note: randomUUID(), rule: '' }
  await as(owner, `insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, $3, 'Vale', 2027)`, [ids.student, firm, first])
  await as(owner, `insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email) values ($1, $2, $3, 'Helen Vale', 'Mother', 'en', 'email', 'helen@example.com')`, [ids.parent, firm, ids.student])
  await as(owner, `insert into public.tasks (id, firm_id, student_id, title, category, owner, due_date, status, source) values ($1, $2, $3, $4, 'essay', 'student', '2026-12-10', 'todo', 'counselor')`, [ids.task, firm, ids.student, `Draft ${first}'s essay`])
  await as(owner, `insert into public.meetings (id, firm_id, student_id, title, date, time, status, transcript) values ($1, $2, $3, 'Check-in', '2026-12-03', '10:00', 'completed', $4)`, [ids.meeting, firm, ids.student, `Talked with ${first} about the essay`])
  // A transcript of that meeting (written by the server only), whose text names the student.
  await service(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status, body, ready_at, created_by) values ($1, $2, $3, 'paste', 'ready', $4, now(), $5)`, [firm, ids.student, ids.meeting, `Talked with ${first} about the essay`, owner])
  await as(owner, `insert into public.colleges (id, firm_id, student_id, name, status, fit) values ($1, $2, $3, $4, 'considering', 'Target')`, [ids.college, firm, ids.student, `${first} State College`])
  await as(owner, `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by) values ($1, $2, $3, 'Personal statement', 'essay', 'application', 'counselor')`, [ids.doc, firm, ids.student])
  await as(owner, `insert into public.reports (id, firm_id, student_id, parent_id, status, language, channel, subject, body_en) values ($1, $2, $3, $4, 'draft', 'en', 'email', 'Update', 'Hello Helen')`, [ids.report, firm, ids.student, ids.parent])
  await as(owner, `insert into public.personal_notes (id, firm_id, student_id, text, source, approval) values ($1, $2, $3, $4, 'counselor', '{"by":"Avery","at":"2026-12-03"}')`, [ids.note, firm, ids.student, `${first} plays violin`])
  await as(owner, `insert into public.document_events (firm_id, document_id, actor_kind, actor_user, action) values ($1, $2, 'counselor', $3, 'renamed')`, [firm, ids.doc, owner])
  ids.rule = (await service(`select id from public.reminder_rules where firm_id = $1 limit 1`, [firm])).rows[0] ? ((await service(`select id from public.reminder_rules where firm_id = $1 limit 1`, [firm])).rows[0] as { id: string }).id : randomUUID()
  await as(owner, `insert into public.reminder_edits (firm_id, reminder_key, body, rule_text_hash) values ($1, $2, '{"body":"Hi Helen, Nora''s essay is due"}', 'abc'), ($1, $3, '{"body":"Hi Nora, your essay is due"}', 'abc')`, [firm, `${ids.rule}:${ids.task}:${ids.parent}`, `${ids.rule}:${ids.task}:student`])
  await asUser(db, owner, (tx) => tx.query(`select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: ids.student, toKind: 'parent', toName: 'Helen Vale', parentId: ids.parent, channel: 'email', language: 'en', kind: 'parent_report', body: 'Hello Helen' })]))
  await service(`update public.outbox set status = 'sent' where student_id = $1`, [ids.student])
  await as(owner, `insert into public.student_links (firm_id, student_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '7 days')`, [firm, ids.student, hash()])
  await service(`insert into public.counselor_touches (firm_id, user_id, student_id, day, kind) values ($1, $2, $3, current_date, 'opened')`, [firm, counselor, ids.student])
  await service(`insert into public.observations (firm_id, user_id, student_id, kind, key) values ($1, $2, $3, 'rhythm', $4)`, [firm, counselor, ids.student, `rhythm:${ids.student}`])
  const thread = randomUUID()
  await service(`insert into public.agent_threads (id, firm_id, counselor_id, student_id, title) values ($1, $2, $3, $4, 'About Nora')`, [thread, firm, counselor, ids.student])
  await service(`insert into public.agent_messages (thread_id, firm_id, role, content) values ($1, $2, 'user', '{"text":"How is Nora"}')`, [thread, firm])
  return ids
}

{
  const s = await aStudentWithEverything('Nora')
  // A parent going takes the reworded reminder written to them; the student's own stays.
  await asUser(db, owner, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: {}, delete: { reports: [s.report] } })]))
  await asUser(db, owner, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: {}, delete: { parents: [s.parent] } })]))
  const edits = (await service(`select reminder_key from public.reminder_edits where firm_id = $1`, [firm])).rows as { reminder_key: string }[]
  check('a parent who goes takes the reworded reminder written to them', !edits.some((e) => e.reminder_key.endsWith(s.parent)))
  check('…and the student’s own reworded reminder stays', edits.some((e) => e.reminder_key.endsWith(':student')))
  await asUser(db, owner, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: {}, delete: { tasks: [s.task] } })]))
  check('a task that goes takes every reworded reminder about it', (await service(`select 1 from public.reminder_edits where reminder_key like '%' || $1 || '%'`, [s.task])).rows.length === 0)
}

{
  const s = await aStudentWithEverything('Maya')
  // The document's history: a member reads it while the document is there.
  const before = (await as(counselor, `select count(*)::int n from public.document_events where document_id = $1`, [s.doc])).rows[0] as { n: number }
  check('a member reads a document’s history while the document is there', before.n === 1)
  // Deleted the way the app deletes a student: apply_changes, as the owner.
  await asUser(db, owner, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: {}, delete: { students: [s.student] } })]))
  const left = await holding(s.student)
  // What is left on purpose:
  //   stored_files_to_remove.path     a server-only list of stored objects to remove (none here: no stored file)
  //   counselor_profiles.learned      relearned from the records each day; holds dates, not names (none here)
  //   student_account_consents        the record of who agreed to what outlives the student, by design (none here)
  //   recordings_to_remove.prefix     a server-only list of audio to remove: firm, meeting and transcript ids, never the student's
  const DELIBERATE = new Set(['stored_files_to_remove.path', 'counselor_profiles.learned', 'student_account_consents.student_id', 'recordings_to_remove.prefix'])
  const unexplained = left.filter((x) => !DELIBERATE.has(x))
  check('deleting a student leaves no row anywhere that names them, but the deliberate ones', unexplained.length === 0, unexplained.join(', '))
  const history = (await as(counselor, `select count(*)::int n from public.document_events where document_id = $1`, [s.doc])).rows[0] as { n: number }
  check('…and a member can no longer read the history of their documents', history.n === 0)
  const kept = (await service(`select count(*)::int n from public.document_events where document_id = $1`, [s.doc])).rows[0] as { n: number }
  check('…while the server still holds it', kept.n === 1)
  for (const name of ['Maya', "Draft Maya's essay", 'Maya State College', 'Maya plays violin', 'Talked with Maya about the essay']) {
    const anywhere = (await holding(name)).filter((x) => !x.startsWith('activity.') || name !== 'Maya')
    check(`…and no row still holds "${name}"`, anywhere.length === 0, anywhere.join(', '))
  }
}

// ── One press, one transaction (save_changes) ────────────────────────────────

{
  const s = await aStudentWithEverything('Iris')
  const parent = randomUUID()
  await as(owner, `insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email) values ($1, $2, $3, 'Ruth Park', 'Mother', 'en', 'email', 'ruth@example.com')`, [parent, firm, s.student])
  const message = (id: string, extra: Record<string, unknown> = {}) => ({ id, studentId: s.student, toKind: 'parent', toName: 'Ruth Park', parentId: parent, channel: 'email', language: 'en', kind: 'parent_report', body: 'Hello Ruth', ...extra })
  const approve = (title: string) => ({ upsert: { tasks: [{ id: s.task, student_id: s.student, title, category: 'essay', owner: 'student', due_date: '2026-12-10', status: 'todo', source: 'counselor' }] }, delete: {} })
  const title = async () => ((await service(`select title from public.tasks where id = $1`, [s.task])).rows[0] as { title: string } | undefined)?.title
  const inOutbox = async (id: string) => (await service(`select 1 from public.outbox where id = $1`, [id])).rows.length === 1

  const first = randomUUID()
  const answer = (await asUser(db, owner, (tx) => one<{ r: { queued: unknown[]; already: unknown[] } }>(tx, `select public.save_changes($1, $2::jsonb, $3::jsonb) r`, [firm, JSON.stringify(approve('Draft the essay, approved')), JSON.stringify([message(first)])]))).r
  check('one call saves the edits and queues the message', (await title()) === 'Draft the essay, approved' && (await inOutbox(first)) && answer.queued.length === 1 && answer.already.length === 0)

  // A message the database refuses (to a parent of another student) takes the press's edits with it.
  const second = randomUUID()
  const bad = await refusal(() => asUser(db, owner, (tx) => tx.query(`select public.save_changes($1, $2::jsonb, $3::jsonb)`, [firm, JSON.stringify(approve('Changed by a press that failed')), JSON.stringify([message(randomUUID()), message(second, { parentId: randomUUID() })])])))
  check('a message refused halfway undoes the whole press: no edit, no message', bad !== undefined && (await title()) === 'Draft the essay, approved' && !(await inOutbox(second)), bad?.message)

  // An edit the database refuses takes the press's messages with it.
  const third = randomUUID()
  const badEdit = await refusal(() => asUser(db, owner, (tx) => tx.query(`select public.save_changes($1, $2::jsonb, $3::jsonb)`, [firm, JSON.stringify({ upsert: { tasks: [{ id: s.task, student_id: s.student, title: '   ', category: 'essay', owner: 'student', due_date: '2026-12-10', status: 'todo', source: 'counselor' }] }, delete: {} }), JSON.stringify([message(third)])])))
  check('an edit refused undoes the whole press: the message is not queued', badEdit !== undefined && !(await inOutbox(third)), badEdit?.message)

  // The same reminder already on its way is not a failure: it is named, and the rest is saved.
  const key = `rule:${s.task}:student`
  const live = randomUUID()
  await asUser(db, owner, (tx) => tx.query(`select public.queue_message($1::jsonb)`, [JSON.stringify({ ...message(live), toKind: 'student', toName: 'Iris', parentId: null, kind: 'reminder_upcoming', dedupeKey: key })]))
  const again = randomUUID()
  const other = randomUUID()
  const both = (await asUser(db, owner, (tx) => one<{ r: { queued: unknown[]; already: string[] } }>(tx, `select public.save_changes($1, $2::jsonb, $3::jsonb) r`, [firm, JSON.stringify(approve('Saved beside a reminder already going')), JSON.stringify([{ ...message(again), toKind: 'student', toName: 'Iris', parentId: null, kind: 'reminder_upcoming', dedupeKey: key }, message(other)])]))).r
  check('the same reminder already on its way is named, and the rest of the press is saved', both.already.length === 1 && both.already[0] === again && both.queued.length === 1 && (await inOutbox(other)) && (await title()) === 'Saved beside a reminder already going')

  const outsider = await person('owner@elsewhere.example')
  await asUser(db, outsider, (tx) => tx.query(`select public.create_firm('Elsewhere Counseling', 'Pat Doe')`))
  const foreign = await refusal(() => asUser(db, outsider, (tx) => tx.query(`select public.save_changes($1, $2::jsonb, '[]'::jsonb)`, [firm, JSON.stringify(approve('From another firm'))])))
  check('someone from another firm is refused, and nothing changes', foreign?.code === '42501' && (await title()) === 'Saved beside a reminder already going', foreign?.message)
  const anon = await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query(`select public.save_changes($1, '{}'::jsonb, '[]'::jsonb)`, [firm]) }))
  check('someone not signed in cannot call it', anon !== undefined)
}

// ── Two people editing one record ────────────────────────────────────────────

{
  const s = await aStudentWithEverything('Juno')
  const pause = () => new Promise((r) => setTimeout(r, 15))
  const version = async () => ((await service(`select updated_at::text v from public.tasks where id = $1`, [s.task])).rows[0] as { v: string } | undefined)?.v
  const readAs = async () => ((await service(`select to_jsonb(updated_at) #>> '{}' v from public.tasks where id = $1`, [s.task])).rows[0] as { v: string }).v
  const row = (title: string) => ({ id: s.task, student_id: s.student, title, category: 'essay', owner: 'student', due_date: '2026-12-10', status: 'todo', source: 'counselor' })
  const saveAs = (who: string, title: string, expect?: string) =>
    asUser(db, who, (tx) => one<{ r: { versions: Record<string, Record<string, string>> } }>(tx, `select public.save_changes($1, $2::jsonb, '[]'::jsonb) r`, [firm, JSON.stringify({ upsert: { tasks: [row(title)] }, delete: {}, ...(expect ? { expect: { tasks: { [s.task]: expect } } } : {}) })]))
  const title = async () => ((await service(`select title from public.tasks where id = $1`, [s.task])).rows[0] as { title: string }).title

  // Both read the task as it is now.
  const read = await readAs()
  await pause()
  const first = await saveAs(owner, 'Owner’s change', read)
  check('a save of the version that was read goes through, and answers with the row’s new version', (await title()) === 'Owner’s change' && first.r.versions.tasks?.[s.task] !== undefined && first.r.versions.tasks[s.task] !== read)
  await pause()
  const late = await refusal(() => saveAs(counselor, 'Counselor’s change, from the old version', read))
  check('a later save of the version someone else has since changed is refused, as a conflict', late?.code === 'PT409', late?.message)
  check('…and the earlier change is kept, not erased', (await title()) === 'Owner’s change')
  await pause()
  const again = await saveAs(counselor, 'Counselor’s change, knowingly over it', first.r.versions.tasks[s.task])
  check('with the version that is there now, the save goes through', (await title()) === 'Counselor’s change, knowingly over it' && again.r.versions.tasks[s.task] !== first.r.versions.tasks[s.task])
  await pause()
  const plain = await refusal(() => saveAs(owner, 'Saved with nothing expected'))
  check('a save that names no version is saved as before', plain === undefined && (await title()) === 'Saved with nothing expected')
  const stale = await version()
  await asUser(db, owner, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: {}, delete: { tasks: [s.task] } })]))
  const gone = await refusal(() => saveAs(counselor, 'Brought back by a stale page', stale ?? read))
  check('a save of a record someone else has deleted is refused, not brought back', gone?.code === 'PT409' && (await service(`select 1 from public.tasks where id = $1`, [s.task])).rows.length === 0, gone?.message)
}

// ── What goes when a member goes ─────────────────────────────────────────────

{
  await aStudentWithEverything('Leo')
  await asUser(db, owner, (tx) => tx.query(`select public.remove_member($1)`, [counselor]))
  const left = await holding(counselor)
  // What stays on purpose:
  //   agent_threads.counselor_id   the thread row, title cleared, so the drafts it proposed stay in the Inbox
  //   activity.actor_user          who did what stays in the firm's history
  //   phone_* and outbox ids       revoked and cancelled records of what their phone was asked to do
  const DELIBERATE = new Set(['agent_threads.counselor_id', 'activity.actor_user', 'phone_devices.counselor_id', 'phone_setup_codes.counselor_id', 'outbox.approved_by', 'outbox.approval', 'documents.uploaded_by_user', 'reminder_edits.edited_by', 'personal_notes.approval'])
  const unexplained = left.filter((x) => !DELIBERATE.has(x))
  check('removing a member leaves no row of theirs, but the deliberate ones', unexplained.length === 0, unexplained.join(', '))
  const said = (await service(`select count(*)::int n from public.agent_messages m join public.agent_threads t on t.id = m.thread_id where t.counselor_id = $1`, [counselor])).rows[0] as { n: number }
  check('…their assistant conversations’ text is gone (nobody could read it any more)', said.n === 0)
  const titled = (await service(`select count(*)::int n from public.agent_threads where counselor_id = $1 and title is not null`, [counselor])).rows[0] as { n: number }
  check('…and the threads keep no title', titled.n === 0)
  for (const t of ['counselor_profiles', 'counselor_touches', 'observations']) {
    const n = (await service(`select count(*)::int n from public.${t} where user_id = $1`, [counselor])).rows[0] as { n: number }
    check(`…their ${t.replace(/_/g, ' ')} are gone`, n.n === 0)
  }
}

// ── What goes when a firm goes ───────────────────────────────────────────────

{
  const firmTables = (await db.query<{ t: string }>(
    `select table_name t from information_schema.columns where table_schema = 'public' and column_name = 'firm_id'
       and table_name in (select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r')`,
  )).rows.map((r) => r.t)
  const before = (await service(`select count(*)::int n from public.students where firm_id = $1`, [firm])).rows[0] as { n: number }
  check('the firm holds students before it is deleted', before.n > 0)
  await service(`delete from public.firms where id = $1`, [firm])
  const left: string[] = []
  // The server-only lists of stored objects to remove outlive the firm's rows on purpose: the server empties them.
  const NOTES = new Set(['stored_files_to_remove', 'recordings_to_remove'])
  for (const t of firmTables) {
    const n = (await service(`select count(*)::int n from public."${t}" where firm_id = $1`, [firm])).rows[0] as { n: number }
    if (n.n > 0 && !NOTES.has(t)) left.push(`${t}: ${n.n}`)
  }
  check('deleting a firm leaves no row of it in any table', left.length === 0, left.join(', '))
  const notes = (await service(`select count(*)::int n from public.recordings_to_remove where firm_id = $1`, [firm])).rows[0] as { n: number }
  check('…and every transcript it had is noted for its audio to be removed', notes.n > 0)
}

await db.close()
console.log(failed === 0 ? `\nAll ${count} integrity checks passed.` : `\n${failed} of ${count} integrity checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
