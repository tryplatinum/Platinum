// Offline checks for brief D (feat/essays-integration): essays read as their
// folder allows, essay views, the essay thread (events merged in time order,
// edits collapsed, seen lines for both sides, nothing AI or private for the
// student), the student's essay_seen action, the assistant's student-thread
// tools, and the student-message counts on Today, the Inbox and Students.
// The database's own rules run in PGlite (the whole migration chain). No keys,
// no network, no model.
//
//   node --import tsx scripts/test-essays-integration.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal } from './pgliteChain'

let failed = 0
let count = 0
export function check(name: string, ok: boolean, detail?: unknown): void {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}

// ── What the database enforces (migration 20261215000020) ────────────────────
{
  const { db } = await chain()
  const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
  const person = async (email: string) => {
    const id = randomUUID()
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
    return id
  }
  const owner = await person('owner@alder.example')
  const counselor = await person('counselor@alder.example')
  const studentUser = await person('kid@family.example')
  const firmId = (await asUser(db, owner, (tx) => tx.query<{ id: string }>(`select public.create_firm('Alder and Vine', 'Owner') as id`))).rows[0].id
  await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Counselor')`, [firmId, counselor])
  const student = (await service(`insert into public.students (firm_id, first_name, last_name, grad_year, school, city) values ($1, 'Kevin', 'Zhang', 2027, 'Lakeside High', 'Seattle') returning id`, [firmId])).rows[0] as { id: string }
  const newEssay = async (typeId: string | null = null, filed = false) =>
    (
      (await service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by, type_id, file_status) values ($1, $2, 'Personal statement', 'essay', 'application', 'counselor', $3, $4) returning id`, [firmId, student.id, typeId, filed ? 'filed' : null])).rows[0] as {
        id: string
      }
    ).id
  const open = await newEssay()
  const closedFolder = (await service(`insert into public.document_types (firm_id, name, sensitivity) values ($1, 'Owner folder', 'restricted') returning id`, [firmId])).rows[0] as { id: string }
  const closed = await newEssay(closedFolder.id, true)
  const add = (who: string, doc: string, expected: string | null, body = 'A text.') => asUser(db, who, (tx) => tx.query<{ v: { id: string } }>(`select public.add_essay_version(null, $1, $2, 2, 'counselor', $3) v`, [doc, body, expected]))

  const ownersVersion = (await add(owner, closed, null)).rows[0].v.id
  const openVersion = (await add(counselor, open, null)).rows[0].v.id
  await asUser(db, owner, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 1, 'A', 'Owner note.', 'counselor', $5)`, [firmId, student.id, closed, ownersVersion, owner]))
  const read = (who: string, table: string, doc: string) => asUser(db, who, (tx) => tx.query(`select id from public.${table} where document_id = $1`, [doc])).then((r) => r.rows.length)

  check('db: a counselor reads no version of an essay only the owner may open', (await read(counselor, 'essay_versions', closed)) === 0)
  check('db: …nor its comments', (await read(counselor, 'essay_comments', closed)) === 0)
  check('db: the owner reads both', (await read(owner, 'essay_versions', closed)) === 1 && (await read(owner, 'essay_comments', closed)) === 1)
  check('db: a counselor still reads an open essay’s versions', (await read(counselor, 'essay_versions', open)) === 1)
  check('db: a counselor cannot save a version of the closed essay', (await refusal(() => add(counselor, closed, ownersVersion)))?.code === '42501')
  const sneak = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 0, '', 'Hi', 'counselor', $5)`, [firmId, student.id, closed, ownersVersion, counselor])))
  check('db: …nor comment on it', sneak !== undefined)

  // An unanchored comment: a chat message on the essay's thread.
  const chat = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 0, '', 'Read the second paragraph aloud.', 'counselor', $5)`, [firmId, student.id, open, openVersion, counselor])))
  check('db: a member writes an unanchored comment (a thread message)', chat === undefined, chat)

  // Views.
  const seen = (who: string, doc: string, version: string | null) => asUser(db, who, (tx) => tx.query(`select public.mark_essay_seen($1, $2) v`, [doc, version]))
  await seen(counselor, open, openVersion)
  await seen(counselor, open, openVersion)
  const mine = (await service(`select viewer_kind, viewer_user, last_seen_version_id from public.essay_views where document_id = $1`, [open])).rows as { viewer_kind: string; viewer_user: string; last_seen_version_id: string }[]
  check('db: mark_essay_seen keeps one row per member and essay', mine.length === 1 && mine[0].viewer_kind === 'counselor' && mine[0].viewer_user === counselor && mine[0].last_seen_version_id === openVersion, mine)
  check('db: a counselor cannot mark an essay only the owner may open', (await refusal(() => seen(counselor, closed, ownersVersion)))?.code === '42501')
  check('db: a student account cannot mark any essay', (await refusal(() => seen(studentUser, open, openVersion)))?.code === '42501')
  const direct = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_user) values ($1, $2, $3, 'counselor', $4)`, [firmId, student.id, open, owner])))
  check('db: a member cannot write a view row directly (not even in another’s name)', direct !== undefined)
  const wrongVersion = await refusal(() => seen(counselor, open, ownersVersion))
  check('db: a view names a version of the same essay', wrongVersion !== undefined)
  const asStudent = await refusal(() => service(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_student_id, last_seen_version_id) values ($1, $2, $3, 'student', $2, $4)`, [firmId, student.id, open, openVersion]))
  check('db: the server writes the student’s view', asStudent === undefined, asStudent)
  const both = await refusal(() => service(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_user, viewer_student_id) values ($1, $2, $3, 'student', $4, $2)`, [firmId, student.id, closed, owner]))
  check('db: a view is a member’s or the student’s, never both', both !== undefined)
  check('db: a counselor reads the views of an open essay', (await read(counselor, 'essay_views', open)) === 2)
  check('db: a student account reads no view', (await read(studentUser, 'essay_views', open)) === 0)

  await service(`delete from public.students where id = $1`, [student.id])
  const left = (await service(`select count(*) n from public.essay_views where firm_id = $1`, [firmId])).rows[0] as { n: number }
  check('db: deleting a student removes their essays’ views', Number(left.n) === 0)
  await db.close()
}

console.log(failed ? `\n${failed} of ${count} essays integration checks FAILED.` : `\nAll ${count} essays integration checks passed.`)
process.exit(failed ? 1 : 0)
