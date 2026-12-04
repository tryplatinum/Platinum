// What the database itself enforces about the firm's daily AI allowance and
// about who a pending assistant draft may be addressed to
// (migration 20261215000012_ai_budget). Offline: the whole migration chain
// runs in PGlite (scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-ai-budget-db.ts      (also run by npm run test:notes)
//
// PGlite is one connection, so 50 calls "at once" are run with Promise.all and
// served in turn. What is checked is that the count stops exactly at the limit;
// on the real database the per-firm lock in take_ai_budget makes the same true
// when calls truly overlap.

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
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000012_ai_budget.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const service = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query<T>(sql, params))

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const soloOwner = await person('owner@solo.example')
const otherOwner = await person('owner@elsewhere.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const solo = (await asUser(db, soloOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Solo Advising', 'Rowan Hale') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Kit Lee') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])

const take = async (f: string, who: string, opts: { assistant?: boolean; firmLimit?: number; share?: number; assistantLimit?: number } = {}) =>
  ((await service<{ ok: boolean }>(`select public.take_ai_budget($1, $2, 1, $3, $4, $5, $6) as ok`, [f, who, opts.assistant ?? false, opts.firmLimit ?? 10, opts.share ?? 60, opts.assistantLimit ?? 1000])).rows[0] as { ok: boolean }).ok

// ── The allowance ────────────────────────────────────────────────────────────
{
  // A firm alone: 50 calls at once against a day of 10 let exactly 10 through.
  const results = await Promise.all(Array.from({ length: 50 }, () => take(solo, soloOwner)))
  check('50 calls at once against a day of 10: exactly 10 are taken', results.filter(Boolean).length === 10, `${results.filter(Boolean).length}`)
  const used = (await service<{ units: number }>(`select coalesce(sum(units), 0)::int as units from public.ai_usage where firm_id = $1`, [solo])).rows[0]
  check('…and the ledger holds 10: a refused call takes nothing', used.units === 10, `${used.units}`)
  check('a person alone in a firm has the whole day, not a share of it', results.filter(Boolean).length === 10)

  // Two members: one person may take 60% of 10 = 6; the other still has the rest.
  const mine = await Promise.all(Array.from({ length: 20 }, () => take(firm, owner)))
  check('in a firm of two, one person takes at most their share (6 of 10)', mine.filter(Boolean).length === 6, `${mine.filter(Boolean).length}`)
  const theirs = await Promise.all(Array.from({ length: 20 }, () => take(firm, counselor)))
  check('…and the teammate can still take the rest of the day (4)', theirs.filter(Boolean).length === 4, `${theirs.filter(Boolean).length}`)
  check('…after which nobody can take more today', !(await take(firm, owner)) && !(await take(firm, counselor)) && !(await take(firm, 'student-link')))
  check('another firm’s day is untouched by all of that', await take(otherFirm, otherOwner))

  // The assistant keeps its own daily number as well (AGENT_DAILY_LIMIT).
  const asked = await Promise.all(Array.from({ length: 8 }, () => take(otherFirm, otherOwner, { assistant: true, firmLimit: 100, assistantLimit: 3 })))
  check('the assistant stops at its own number even with units left (3 of 8)', asked.filter(Boolean).length === 3, `${asked.filter(Boolean).length}`)
  check('…while other features can still use the firm’s units', await take(otherFirm, otherOwner, { firmLimit: 100 }))

  // Only the service role may take units or read the ledger.
  const byMember = await refusal(() => asUser(db, owner, (tx) => tx.query(`select public.take_ai_budget($1, $2, 1, false, 10, 60, 10)`, [firm, owner])))
  check('a member cannot call take_ai_budget', byMember !== undefined, byMember?.message)
  const read = await asUser(db, owner, (tx) => tx.query(`select * from public.ai_usage`)).then((r) => r.rows.length, () => -1)
  check('a member cannot read the ledger', read === -1 || read === 0, `${read}`)
  const bad = await refusal(() => service(`select public.take_ai_budget($1, $2, 0, false, 10, 60, 10)`, [firm, owner]))
  check('nonsense amounts are refused', bad?.code === '22023', bad?.message)
}

// ── A draft names only people on the record ─────────────────────────────────
{
  const student = randomUUID()
  const sibling = randomUUID()
  const parent = randomUUID()
  const siblingParent = randomUUID()
  const otherStudent = randomUUID()
  const otherParent = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $2, 'Leo', 'Chen', 2028)`, [student, firm, sibling])
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Mara', 'Quinn', 2027)`, [otherStudent, otherFirm])
  await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel) values ($1, $2, $3, 'Wei Chen', 'Mother', 'en', 'email'), ($4, $2, $5, 'Jun Chen', 'Father', 'en', 'email')`, [parent, firm, student, siblingParent, sibling])
  await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel) values ($1, $2, $3, 'Ana Quinn', 'Mother', 'en', 'email')`, [otherParent, otherFirm, otherStudent])

  const thread = randomUUID()
  await service(`insert into public.agent_threads (id, firm_id, counselor_id, student_id) values ($1, $2, $3, $4)`, [thread, firm, owner, student])
  const insert = (payload: Record<string, unknown>, kind = 'message', s = student) =>
    refusal(() => service(`insert into public.agent_proposals (firm_id, student_id, thread_id, kind, payload, rationale, sources, status) values ($1, $2, $5, $3, $4::jsonb, '', '[]', 'pending')`, [firm, s, kind, JSON.stringify(payload), thread]))
  const good = { recipientKind: 'parent', parentId: parent, toName: 'Wei Chen', channel: 'email', language: 'en', body: 'Hello Wei.' }
  check('a draft to a parent of its own student is written', (await insert(good)) === undefined)
  check('a draft naming another student’s parent is refused', (await insert({ ...good, parentId: siblingParent }))?.code === '22023')
  check('a draft naming another firm’s parent is refused', (await insert({ ...good, parentId: otherParent }))?.code === '22023')
  check('a draft naming a parent id that is not a uuid is refused', (await insert({ ...good, parentId: 'x' }))?.code === '22023')
  for (const key of ['email', 'phone', 'toAddress', 'toEmail', 'toPhone', 'lineId', 'wechatId']) {
    check(`a draft carrying its own "${key}" is refused`, (await insert({ ...good, [key]: 'attacker@example.com' }))?.code === '22023')
  }
  check('a message draft whose "to" holds an address is refused', (await insert({ ...good, to: 'attacker@example.com' }))?.code === '22023')
  check('a template draft whose "to" says which kind of person is written', (await insert({ templateKind: 'message', templateId: randomUUID(), templateName: 'Welcome', to: 'parent' }, 'apply_template')) === undefined)
  check('a task for a parent of its own student is written', (await insert({ title: 'Send the transcript', owner: 'parent', ownerParentId: parent, dueDate: '2026-12-20' }, 'task')) === undefined)
  check('a task for another student’s parent is refused', (await insert({ title: 'Send the transcript', owner: 'parent', ownerParentId: siblingParent, dueDate: '2026-12-20' }, 'task'))?.code === '22023')
  check('a task change handing a task to another student’s parent is refused', (await insert({ taskId: randomUUID(), before: {}, patch: { owner: 'parent', ownerParentId: siblingParent }, markDone: false }, 'task_change'))?.code === '22023')

  // A member edits a pending draft through edit_agent_proposal (the Inbox's edit, and /api/translate).
  const id = (await service<{ id: string }>(`select id from public.agent_proposals where kind = 'message' and payload ->> 'parentId' = $1 limit 1`, [parent])).rows[0].id
  const edit = (who: string, payload: Record<string, unknown>) => refusal(() => asUser(db, who, (tx) => tx.query(`select public.edit_agent_proposal($1, $2::jsonb)`, [id, JSON.stringify(payload)])))
  check('a member may edit the words of a pending draft', (await edit(counselor, { ...good, body: 'Hello Wei, a short note.' })) === undefined)
  check('…but not point it at another student’s parent', (await edit(counselor, { ...good, parentId: siblingParent }))?.code === '22023')
  check('…nor give it an address of its own', (await edit(owner, { ...good, email: 'attacker@example.com' }))?.code === '22023')
  const after = (await service<{ payload: Record<string, unknown> }>(`select payload from public.agent_proposals where id = $1`, [id])).rows[0].payload
  check('…and the refused edits left the draft as it was', after.parentId === parent && !('email' in after) && after.body === 'Hello Wei, a short note.')
  const moved = await refusal(() => service(`update public.agent_proposals set student_id = $2 where id = $1`, [id, sibling]))
  check('a draft cannot be moved to another student, even by the server', moved?.code === '42501', moved?.message)
}

console.log(failed === 0 ? `\nAll ${count} AI allowance and draft checks passed.` : `\n${failed} of ${count} AI allowance and draft checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
