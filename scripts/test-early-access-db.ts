// What the database itself enforces about the early access form's table
// (migration 20261215000030_early_access_requests.sql): row level security is
// on, no policy exists, no browser role (anon, authenticated) can read or
// write it, only the service role can, and the table's own checks refuse an
// over-long name and an unknown counselors value.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
// Only invented people.
//
//   node --import tsx scripts/test-early-access-db.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { asService, asUser, chain, migrationFiles, refusal } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const FILE = '20261215000030_early_access_requests.sql'
check(`${FILE} is in the chain`, migrationFiles().includes(FILE))

const { db, applied } = await chain()
check('it applies on the whole chain', applied.includes(FILE))

const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.early_access_requests'::regclass`)
check('row level security is enabled on early_access_requests', rls.rows[0]?.relrowsecurity === true)
const policies = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'early_access_requests'`)
check('there are zero policies on it', policies.rows[0]?.n === 0, String(policies.rows[0]?.n))

const ROW = ['Dana Whitfield', 'dana@example.test', 'Whitfield College Counseling', '2 to 5']
const INSERT = 'insert into public.early_access_requests (name, email, practice, counselors) values ($1, $2, $3, $4)'

// Rows to try to reach: put one in as the service role.
const made = await asService(db, (tx) => tx.query<{ id: string }>(`${INSERT} returning id`, ROW))
const id = made.rows[0]?.id
check('the service role can insert a row', typeof id === 'string')
const upd = await refusal(() => asService(db, (tx) => tx.query('update public.early_access_requests set emailed_at = now() where id = $1', [id])))
check('the service role can update a row (mark it emailed)', upd === undefined, upd?.message)
const read = await asService(db, (tx) => tx.query<{ emailed_at: string | null }>('select emailed_at from public.early_access_requests where id = $1', [id]))
check('the service role reads back the mark', read.rows[0]?.emailed_at != null)

const person = randomUUID()
await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [person, 'member@example.test'])
const asAnon = <T>(work: (tx: typeof db) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', '', true)`)
    await tx.exec('set local role anon')
    return work(tx)
  })
const asAuth = <T>(work: (tx: typeof db) => Promise<T>) => asUser(db, person, work)

const statements: [string, string, unknown[]][] = [
  ['select', 'select * from public.early_access_requests', []],
  ['insert', INSERT, ROW],
  ['update', 'update public.early_access_requests set name = $1', ['Someone Else']],
  ['delete', 'delete from public.early_access_requests', []],
]
for (const [role, run] of [
  ['anon', asAnon],
  ['authenticated', asAuth],
] as const) {
  for (const [verb, sql, params] of statements) {
    const refused = await refusal(() => run((tx) => tx.query(sql, params)))
    check(`${role} is refused ${verb}`, refused !== undefined && refused.code === '42501', refused ? `${refused.code}: ${refused.message}` : 'it ran')
  }
}
const grants = await db.query<{ grantee: string }>(`select grantee from information_schema.role_table_grants where table_schema = 'public' and table_name = 'early_access_requests' and grantee in ('anon', 'authenticated', 'PUBLIC')`)
check('no privilege on the table is granted to anon, authenticated or public', grants.rows.length === 0, grants.rows.map((r) => r.grantee).join())
const still = await asService(db, (tx) => tx.query<{ n: number }>('select count(*)::int as n from public.early_access_requests'))
check('after all of that, the one row is still the only row', still.rows[0]?.n === 1, String(still.rows[0]?.n))

// The table's own checks (as the service role, which skips row level security but not checks).
const bad = async (row: string[]) => refusal(() => asService(db, (tx) => tx.query(INSERT, row)))
const longName = await bad(['n'.repeat(121), ROW[1], ROW[2], ROW[3]])
check('an over-long name is refused by the table (23514)', longName?.code === '23514', longName?.message)
check('a name at its limit is accepted', (await bad(['n'.repeat(120), ROW[1], ROW[2], ROW[3]])) === undefined)
const emptyName = await bad(['', ROW[1], ROW[2], ROW[3]])
check('an empty name is refused (23514)', emptyName?.code === '23514', emptyName?.message)
const longPractice = await bad([ROW[0], ROW[1], 'p'.repeat(161), ROW[3]])
check('an over-long practice is refused (23514)', longPractice?.code === '23514', longPractice?.message)
const unknown = await bad([ROW[0], ROW[1], ROW[2], '11 to 20'])
check('an unknown counselors value is refused (23514)', unknown?.code === '23514', unknown?.message)
const noAt = await bad([ROW[0], 'dana.example.test', ROW[2], ROW[3]])
check('an email without an @ is refused (23514)', noAt?.code === '23514', noAt?.message)
for (const value of ['Just me', '2 to 5', '6 to 10', 'More than 10']) check(`counselors "${value}" is accepted`, (await bad([ROW[0], ROW[1], ROW[2], value])) === undefined)

await db.close()
console.log(`\n${count - failed}/${count} checks passed`)
process.exit(failed ? 1 : 0)
