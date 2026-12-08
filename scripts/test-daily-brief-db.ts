// What the database itself enforces about the morning summary (migration
// 20261215000029_daily_briefs.sql, docs/daily-brief/PLAN.md section 6): a
// member reads only their own rows, another member of the same firm (the owner
// included) and another firm read none, no signed-in person writes, changes or
// removes a row (only the service role does), one row a member a day, the
// limits on a row, and that rows go with the member and the firm. Also that the
// file applies with or without either 026 before it.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
// Only invented people.
//
//   node --import tsx scripts/test-daily-brief-db.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MIGRATIONS, asService, asUser, chain, migrationFiles, refusal, type Db } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const FILE = '20261215000029_daily_briefs.sql'
const SQL = readFileSync(join(MIGRATIONS, FILE), 'utf8')
check(`${FILE} is in the chain`, migrationFiles().includes(FILE))

// ── It applies with or without either 026 (and 025) before it ────────────────
{
  check('the file names nothing made in 025 or 026', !/meeting_promises|transcript_speakers|document_library|drive_state/.test(SQL))
  // 028 (essay_templates) only replaces templates_kind_check; 029 shares no object with it.
  const code = SQL.replace(/--.*$/gm, '')
  check('the file names nothing 028 (essay_templates) touches', !/\btemplates\b|templates_kind_check/i.test(code))
  {
    const { db: before28 } = await chain('20261215000026_documents_unified.sql')
    const ran = await refusal(() => before28.exec(SQL))
    check('it applies on the chain up to 20261215000026 (no 028 before it)', ran === undefined, ran?.message ?? '')
    await before28.close()
  }
  for (const upTo of ['20261215000024_billing.sql', '20261215000025_meeting_promises.sql']) {
    const { db: early } = await chain(upTo)
    const ran = await refusal(() => early.exec(SQL))
    check(`it applies on the chain up to ${upTo.slice(0, 14)} (no 026 before it)`, ran === undefined, ran?.message ?? '')
    await early.close()
  }
}

const { db, applied } = await chain()
check('it applies on the whole chain', applied.includes(FILE))
check('on the whole chain it runs after 028 (essay_templates)', applied.indexOf('20261215000028_essay_templates.sql') !== -1 && applied.indexOf('20261215000028_essay_templates.sql') < applied.indexOf(FILE))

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
const second = await person('second@northgate.example')
const otherOwner = await person('owner@elsewhere.example')
const studentUser = await person('emily@family.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock'), ($1, $3, 'counselor', 'Jordan Ellis')`, [firm, counselor, second])
const student = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027)`, [student, firm])
await service(`insert into public.student_accounts (user_id, firm_id, student_id) values ($1, $2, $3)`, [studentUser, firm, student]).catch(() => undefined)

const LINE = { text: 'Kevin at 3:30, not prepped yet', to: 'meeting', ref: 'm1', href: '/app/meetings?student=x' }
const brief = (firmId: string, userId: string, day: string, extra = '') =>
  service(`insert into public.daily_briefs (firm_id, user_id, day, state, lines, model, writes, written_at) values ($1, $2, $3, 'ready', $4::jsonb, 'fast-model', 1, now()) ${extra}`, [firmId, userId, day, JSON.stringify([LINE])])

// ── Only the server writes ───────────────────────────────────────────────────
{
  await brief(firm, counselor, '2026-12-07')
  await brief(firm, owner, '2026-12-07')
  await brief(firm, second, '2026-12-07')
  await brief(otherFirm, otherOwner, '2026-12-07')
  check('the service role writes a row for a member', (await n(`select count(*)::int n from public.daily_briefs`)) === 4)

  const add = await refused(counselor, `insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-08')`, [firm, counselor])
  check('a member cannot add a row, not even their own', add !== undefined, add?.code ?? '')
  const change = await refused(counselor, `update public.daily_briefs set lines = '[]'::jsonb, writes = 0 where user_id = $1`, [counselor])
  check('…cannot change their own row (no Write again past the limit from the browser)', change !== undefined, change?.code ?? '')
  const remove = await refused(counselor, `delete from public.daily_briefs where user_id = $1`, [counselor])
  check('…cannot remove their own row', remove !== undefined, remove?.code ?? '')
  const ownerChange = await refused(owner, `update public.daily_briefs set state = 'failed' where user_id = $1`, [counselor])
  check('an owner cannot change a counselor’s row', ownerChange !== undefined, ownerChange?.code ?? '')
  const ownerAdd = await refused(owner, `insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-08')`, [firm, counselor])
  check('…nor add one in their name', ownerAdd !== undefined, ownerAdd?.code ?? '')
  check('every row is still there', (await n(`select count(*)::int n from public.daily_briefs where writes = 1 and jsonb_array_length(lines) = 1`)) === 4)
}

// ── Own rows only ────────────────────────────────────────────────────────────
{
  const mine = (await as<{ user_id: string; firm_id: string }>(counselor, `select user_id, firm_id from public.daily_briefs`)).rows
  check('a counselor reads their own row and nothing else', mine.length === 1 && mine[0]?.user_id === counselor && mine[0]?.firm_id === firm, String(mine.length))
  const ownerRows = (await as<{ user_id: string }>(owner, `select user_id from public.daily_briefs`)).rows
  check('the owner reads their own row, not a counselor’s', ownerRows.length === 1 && ownerRows[0]?.user_id === owner, String(ownerRows.length))
  check('another counselor of the same firm reads only their own', (await as<{ user_id: string }>(second, `select user_id from public.daily_briefs where user_id <> $1`, [second])).rows.length === 0)
  const other = (await as<{ firm_id: string }>(otherOwner, `select firm_id from public.daily_briefs`)).rows
  check('another firm reads only its own member’s row, none of this firm’s', other.length === 1 && other[0]?.firm_id === otherFirm)
  check('a student’s own sign-in reads none', (await as(studentUser, `select 1 from public.daily_briefs`)).rows.length === 0)
  const anon = await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(`select 1 from public.daily_briefs`) }))
  check('someone not signed in cannot read the table', anon !== undefined)
  // A row in another firm under the reader's own user id (as if they were once a member there): not read.
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [otherFirm, counselor]).catch(() => undefined)
  const twoFirms = await n(`select count(*)::int n from public.firm_members where user_id = $1`, [counselor])
  if (twoFirms === 2) {
    await brief(otherFirm, counselor, '2026-12-07')
    await db.query(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [otherFirm, counselor])
    check('a row in a firm the member no longer belongs to goes with that membership', (await n(`select count(*)::int n from public.daily_briefs where firm_id = $1 and user_id = $2`, [otherFirm, counselor])) === 0)
  } else {
    check('a member belongs to one firm (so a row of another firm under their id cannot exist)', twoFirms === 1)
  }
}

// ── One a member a day, and the limits on a row ──────────────────────────────
{
  const twice = await serviceRefused(`insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-07')`, [firm, counselor])
  check('one row a member a day: a second for the same day is refused', twice?.code === '23505', twice?.code ?? 'added')
  const claim = await service(`insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-07') on conflict do nothing returning day`, [firm, counselor])
  check('…and “on conflict do nothing” (the two-tab claim) adds nothing', claim.rows.length === 0)
  const fresh = (await service<{ state: string; lines: unknown[]; writes: number; model: string; written_at: string | null }>(`insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-08') returning state, lines, writes, model, written_at`, [firm, counselor])).rows[0]
  check('a claimed row starts writing, with no lines, no writes, no model and no time', fresh?.state === 'writing' && Array.isArray(fresh.lines) && fresh.lines.length === 0 && fresh.writes === 0 && fresh.model === '' && fresh.written_at === null)
  check('another member’s row for the same day is their own', (await n(`select count(*)::int n from public.daily_briefs where firm_id = $1 and day = '2026-12-07'`, [firm])) === 3)

  const six = JSON.stringify(Array.from({ length: 6 }, () => LINE))
  check('more than 5 lines are refused', (await serviceRefused(`update public.daily_briefs set lines = $3::jsonb where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor, six])) !== undefined)
  check('lines that are not a list are refused', (await serviceRefused(`update public.daily_briefs set lines = '{"text":"x"}'::jsonb where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])) !== undefined)
  const big = JSON.stringify([{ ...LINE, text: 'x'.repeat(9000) }])
  check('lines over 8 KB are refused', (await serviceRefused(`update public.daily_briefs set lines = $3::jsonb where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor, big])) !== undefined)
  check('a fourth write is refused (3 in all)', (await serviceRefused(`update public.daily_briefs set writes = 4 where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])) !== undefined)
  check('an unknown state is refused', (await serviceRefused(`update public.daily_briefs set state = 'sent' where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])) !== undefined)
  check('a ready summary with no time written is refused', (await serviceRefused(`update public.daily_briefs set state = 'ready' where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])) !== undefined)
  check('a model name over 80 characters is refused', (await serviceRefused(`update public.daily_briefs set model = $3 where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor, 'm'.repeat(81)])) !== undefined)
  for (const state of ['no_facts', 'allowance', 'failed']) {
    const set = await serviceRefused(`update public.daily_briefs set state = $3, lines = '[]'::jsonb where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor, state])
    check(`state ${state} is stored`, set === undefined, set?.message ?? '')
  }
  const before = (await service<{ updated_at: string }>(`select updated_at::text from public.daily_briefs where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])).rows[0]?.updated_at
  await new Promise((r) => setTimeout(r, 5))
  await db.query(`update public.daily_briefs set writes = 2 where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])
  const after = (await service<{ updated_at: string }>(`select updated_at::text from public.daily_briefs where firm_id = $1 and user_id = $2 and day = '2026-12-08'`, [firm, counselor])).rows[0]?.updated_at
  check('updated_at is kept by the trigger', Boolean(before && after && after > before))
  const stranger = await serviceRefused(`insert into public.daily_briefs (firm_id, user_id, day) values ($1, $2, '2026-12-07')`, [firm, otherOwner])
  check('a row for someone who is not a member of the firm is refused', stranger?.code === '23503', stranger?.code ?? 'added')
}

// ── The 14-day cleanup the server runs ───────────────────────────────────────
{
  await brief(firm, counselor, '2026-11-20')
  const gone = await service(`delete from public.daily_briefs where day < $1::date - 14`, ['2026-12-07'])
  check('the server’s cleanup removes rows more than 14 days back and keeps the rest', gone.affectedRows === 1 && (await n(`select count(*)::int n from public.daily_briefs where user_id = $1`, [counselor])) === 2)
  const indexed = await n(`select count(*)::int n from pg_indexes where tablename = 'daily_briefs' and indexdef like '%(day)%'`)
  check('…on an index by day', indexed === 1)
}

// ── Rows go with the member and the firm ─────────────────────────────────────
{
  await asUser(db, owner, (tx) => tx.query(`select public.remove_member($1)`, [counselor]))
  check('removing a member removes their rows', (await n(`select count(*)::int n from public.daily_briefs where user_id = $1`, [counselor])) === 0)
  check('…and only theirs', (await n(`select count(*)::int n from public.daily_briefs where firm_id = $1`, [firm])) === 2)
  await asUser(db, second, (tx) => tx.query(`select public.leave_firm()`))
  check('leaving the firm removes the member’s rows', (await n(`select count(*)::int n from public.daily_briefs where user_id = $1`, [second])) === 0)
  await asUser(db, owner, (tx) => tx.query(`select public.delete_firm('Northgate College Counseling')`))
  check('deleting the firm removes its rows', (await n(`select count(*)::int n from public.daily_briefs where firm_id = $1`, [firm])) === 0)
  check('…and not another firm’s', (await n(`select count(*)::int n from public.daily_briefs where firm_id = $1`, [otherFirm])) === 1)
}

// ── Grants ───────────────────────────────────────────────────────────────────
{
  const grants = (await db.query<{ grantee: string; privilege_type: string }>(`select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'daily_briefs' and grantee in ('anon', 'authenticated', 'public')`)).rows
  check('a signed-in person is granted select and nothing else; anon nothing', grants.length === 1 && grants[0]?.grantee === 'authenticated' && grants[0]?.privilege_type === 'SELECT', grants.map((g) => `${g.grantee}:${g.privilege_type}`).join(', '))
  const policies = (await db.query<{ cmd: string }>(`select cmd from pg_policies where tablename = 'daily_briefs'`)).rows
  check('one policy, for select', policies.length === 1 && policies[0]?.cmd === 'SELECT')
}

await db.close()
console.log(`\n${count - failed}/${count} passed`)
if (failed) process.exit(1)
