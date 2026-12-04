// What the database itself enforces about consent to texts, the stop list, the
// firm's time zone, what leaving a firm removes, and deleting a firm.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-consent-db.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal, type Db } from './pgliteChain'
import { AGED, cutoff, projectRef } from './retention-report'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000011_consent.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const as = <T>(userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query<T>(sql, params))
const refused = (userId: string, sql: string, params: unknown[] = []) => refusal(() => as(userId, sql, params))
const service = <T>(sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query<T>(sql, params))
const n = async (sql: string, params: unknown[] = []) => Number(((await service<{ n: number }>(sql, params)).rows[0] as { n: number }).n)

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const otherOwner = await person('owner@elsewhere.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
const student = randomUUID()
const parent = randomUUID()
const otherStudent = randomUUID()
const otherParent = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $4, 'Leo', 'Park', 2027)`, [student, firm, otherStudent, otherFirm])
await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, phone) values ($1, $2, $3, 'Helen Chen', 'Mother', 'en', 'text', '+15551230001'), ($4, $5, $6, 'Mina Park', 'Mother', 'en', 'text', '+15551230002')`, [parent, firm, student, otherParent, otherFirm, otherStudent])

const consent = (extra: Record<string, unknown> = {}) => {
  const row = { firm_id: firm, student_id: student, contact_kind: 'parent', parent_id: parent, agreed_by: 'self', agreed_on: '2026-12-01', wording_version: 'texts-2026-12-04', ...extra }
  const cols = Object.keys(row)
  return { sql: `insert into public.contact_consents (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id, recorded_by`, params: Object.values(row) }
}

// ── Consent ─────────────────────────────────────────────────────────────────
{
  const c = consent({ recorded_by: owner })
  const made = await as<{ id: string; recorded_by: string }>(counselor, c.sql, c.params)
  const row = made.rows[0]
  check('a member records a parent’s consent', Boolean(row?.id))
  check('…and who recorded it is the signed-in person, whatever the row said', row?.recorded_by === counselor)

  const other = consent({ firm_id: otherFirm, student_id: otherStudent, parent_id: otherParent })
  check('a member cannot record consent in another firm', (await refused(counselor, other.sql, other.params)) !== undefined)
  const crossed = consent({ parent_id: otherParent })
  check('…nor point a consent at another firm’s parent', (await refused(counselor, crossed.sql, crossed.params)) !== undefined)
  const sibling = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Ava', 'Chen', 2028)`, [sibling, firm])
  const wrongChild = consent({ student_id: sibling })
  check('…nor tie a parent to a student who is not theirs', (await refused(counselor, wrongChild.sql, wrongChild.params))?.code === '23514')
  const guardianForParent = consent({ agreed_by: 'guardian' })
  check('a guardian agrees only for a student, never for a parent', (await refused(counselor, guardianForParent.sql, guardianForParent.params)) !== undefined)

  const seenByOther = await as(otherOwner, `select id from public.contact_consents`)
  check('another firm reads none of it', seenByOther.rows.length === 0)

  const changed = await refused(counselor, `update public.contact_consents set agreed_on = '2020-01-01' where id = $1`, [row.id])
  check('a recorded consent cannot be rewritten', changed?.code === '42501')
  const withdrawn = await as<{ withdrawn_at: string; withdrawn_by: string }>(owner, `update public.contact_consents set withdrawn_at = '2000-01-01', withdrawn_by = $2 where id = $1 returning withdrawn_at, withdrawn_by`, [row.id, counselor])
  check('it can be withdrawn, stamped now and by the signed-in person', withdrawn.rows[0]?.withdrawn_by === owner && new Date(withdrawn.rows[0].withdrawn_at).getFullYear() >= 2026)
  const again = await refused(counselor, `update public.contact_consents set withdrawn_at = null where id = $1`, [row.id])
  check('…and once withdrawn it cannot be brought back', again?.code === '42501')
  const deleted = await refused(owner, `delete from public.contact_consents where id = $1 returning id`, [row.id])
  check('a consent is never deleted by a member, not even the owner', deleted !== undefined && (await n(`select count(*)::int as n from public.contact_consents where id = $1`, [row.id])) === 1)

  const s = consent({ contact_kind: 'student', parent_id: null, agreed_by: 'guardian' })
  check('a guardian’s consent for a student is its own row', (await refused(owner, s.sql, s.params)) === undefined)
}

// ── Stop list ───────────────────────────────────────────────────────────────
{
  const add = (who: string, f: string, channel: string, value: string) => refused(who, `insert into public.contact_stops (firm_id, channel, value, added_by) values ($1, $2, $3, $4)`, [f, channel, value, otherOwner])
  check('a member adds a number', (await add(counselor, firm, 'text', '+15551230001')) === undefined)
  check('…kept as it is compared: +digits only', (await add(counselor, firm, 'text', '(555) 123-0001')) !== undefined)
  check('an address is kept in lower case only', (await add(counselor, firm, 'email', 'Mom@Example.com')) !== undefined && (await add(counselor, firm, 'email', 'mom@example.com')) === undefined)
  check('the same number twice is one row', (await add(owner, firm, 'text', '+15551230001'))?.code === '23505')
  check('who added it is the signed-in person', (await n(`select count(*)::int as n from public.contact_stops where firm_id = $1 and added_by = $2`, [firm, counselor])) === 2)
  check('another firm cannot add to this firm’s list', (await add(otherOwner, firm, 'text', '+15559990000')) !== undefined)
  check('…nor read it', (await as(otherOwner, `select id from public.contact_stops where firm_id = $1`, [firm])).rows.length === 0)
  const removed = await as(counselor, `delete from public.contact_stops where firm_id = $1 and channel = 'email' returning id`, [firm])
  check('a member can take an address off the list', removed.rows.length === 1)
  const foreign = await as(otherOwner, `delete from public.contact_stops where firm_id = $1 returning id`, [firm])
  check('…another firm cannot', foreign.rows.length === 0)
}

// ── Time zone ───────────────────────────────────────────────────────────────
{
  const zone = (await service<{ time_zone: string }>(`select time_zone from public.firms where id = $1`, [firm])).rows[0]?.time_zone
  check('every firm starts in Pacific time', zone === 'America/Los_Angeles')
  check('the owner changes it to another US zone', (await refused(owner, `update public.firms set time_zone = 'America/New_York' where id = $1`, [firm])) === undefined && (await n(`select count(*)::int as n from public.firms where id = $1 and time_zone = 'America/New_York'`, [firm])) === 1)
  check('…but not to a zone outside the list', (await refused(owner, `update public.firms set time_zone = 'Europe/London' where id = $1`, [firm]))?.code === '23514')
  const byCounselor = await as(counselor, `update public.firms set time_zone = 'America/Chicago' where id = $1 returning id`, [firm])
  check('a counselor cannot change it', byCounselor.rows.length === 0)
}

// ── Leaving takes the member's conversation with it ────────────────────────
{
  const thread = randomUUID()
  await service(`insert into public.agent_threads (id, firm_id, counselor_id, student_id, title) values ($1, $2, $3, $4, 'About Emily')`, [thread, firm, counselor, student])
  await service(`insert into public.agent_messages (thread_id, firm_id, role, content) values ($1, $2, 'user', '[{"type":"text","text":"How is Emily doing?"}]'::jsonb)`, [thread, firm])
  const proposal = randomUUID()
  await service(`insert into public.agent_proposals (id, firm_id, student_id, thread_id, kind, payload, status) values ($1, $2, $3, $4, 'message', '{}'::jsonb, 'pending')`, [proposal, firm, student, thread])
  const left = await refused(counselor, `select public.leave_firm()`)
  check('the counselor leaves the firm', left === undefined, left?.message)
  check('…their assistant conversation’s messages are gone', (await n(`select count(*)::int as n from public.agent_messages where thread_id = $1`, [thread])) === 0)
  check('…and its title', (await n(`select count(*)::int as n from public.agent_threads where id = $1 and title is null`, [thread])) === 1)
  check('…while a draft it left in the firm’s Inbox stays', (await n(`select count(*)::int as n from public.agent_proposals where id = $1`, [proposal])) === 1)
  check('…and no profile, count or observation of theirs is left in the firm', (await n(`select (select count(*) from public.counselor_profiles where user_id = $1) + (select count(*) from public.counselor_touches where user_id = $1) + (select count(*) from public.observations where user_id = $1) as n`, [counselor])) === 0)
}

// ── Deleting a firm ─────────────────────────────────────────────────────────
{
  const helper = await person('second@northgate.example')
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Kai Moreno')`, [firm, helper])
  check('a counselor cannot delete the firm', (await refused(helper, `select public.delete_firm('Northgate College Counseling')`))?.code === '42501')
  check('the owner cannot while another member remains', (await refused(owner, `select public.delete_firm('Northgate College Counseling')`))?.code === 'PI011')
  await service(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firm, helper])
  check('…nor with the name typed wrong', (await refused(owner, `select public.delete_firm('Northgate')`))?.code === '22023')
  check('nobody signed in cannot call it', (await refusal(() => db.query(`set role anon; select public.delete_firm('x')`).finally(() => db.query('reset role')))) !== undefined)

  const tables = (await service<{ t: string }>(`select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'firm_id' and not a.attisdropped`)).rows.map((r) => r.t)
  const countAll = async (f: string) => {
    const out: Record<string, number> = {}
    for (const t of tables) out[t] = await n(`select count(*)::int as n from public.${t} where firm_id = $1`, [f])
    return out
  }
  const otherBefore = await countAll(otherFirm)
  const before = await countAll(firm)
  check('the firm holds rows before (students, parents, consents, stops, members)', before.students > 0 && before.parents > 0 && before.contact_consents > 0 && before.firm_members === 1)
  const gone = await refused(owner, `select public.delete_firm('  Northgate College Counseling ')`)
  check('the last member, an owner, deletes it with the name typed', gone === undefined, gone?.message)
  const after = await countAll(firm)
  const left = Object.entries(after).filter(([, v]) => v > 0)
  check(`no row of the firm is left in any of ${tables.length} tables`, left.length === 0, left.map(([t, v]) => `${t}:${v}`).join(', '))
  check('the firm row itself is gone', (await n(`select count(*)::int as n from public.firms where id = $1`, [firm])) === 0)
  const otherAfter = await countAll(otherFirm)
  check('another firm is untouched, table by table', JSON.stringify(otherAfter) === JSON.stringify(otherBefore))
  check('the owner’s sign-in is kept (deleting the account is its own step)', (await n(`select count(*)::int as n from auth.users where id = $1`, [owner])) === 1)
}

// ── The retention report reads columns that exist ──────────────────────────
{
  const missing: string[] = []
  for (const { table, column } of AGED) {
    const found = await n(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2`, [table, column])
    if (found !== 1) missing.push(`${table}.${column}`)
  }
  check('every table and column the retention report counts exists', missing.length === 0, missing.join(', '))
  check('its cut-off is the stated age before now', cutoff(730, new Date('2026-12-04T00:00:00Z')) === '2024-12-04T00:00:00.000Z')
  check('it names the project by its ref only', projectRef('https://abcdefgh.supabase.co') === 'abcdefgh' && projectRef('nonsense') === 'unknown')
}

console.log(failed === 0 ? `\nAll ${count} consent and deletion checks passed.` : `\n${failed} of ${count} consent and deletion checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
