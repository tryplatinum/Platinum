// What the database enforces about a member's writes to a student link.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-student-links-db.ts      (also run by npm run test:notes)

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
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000008_student_links.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const as = (userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query(sql, params))
const refused = (userId: string, sql: string, params: unknown[] = []) => refusal(() => as(userId, sql, params))
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
const hash = () => createHash('sha256').update(randomUUID()).digest('hex')

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
const emily = randomUUID()
const leo = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $2, 'Leo', 'Marsh', 2028)`, [emily, firm, leo])

const row = async (id: string) =>
  (await service(`select created_by, expires_at, revoked_at, student_id, token_hash from public.student_links where id = $1`, [id])).rows[0] as
    | { created_by: string | null; expires_at: string; revoked_at: string | null; student_id: string; token_hash: string }
    | undefined

async function make(who: string, extra = ''): Promise<string> {
  const id = randomUUID()
  await as(who, `insert into public.student_links (id, firm_id, student_id, token_hash, created_by, expires_at) values ($1, $2, $3, $4, $5, now() + interval '30 days' ${extra})`, [id, firm, emily, hash(), owner])
  return id
}

// ── Making a link ────────────────────────────────────────────────────────────
{
  const id = await make(counselor)
  check('a counselor can make a link that lasts 30 days', Boolean(await row(id)))
  check('…and it is recorded as theirs, whoever the row named', (await row(id))?.created_by === counselor)
  const long = await refused(counselor, `insert into public.student_links (firm_id, student_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '90 days')`, [firm, emily, hash()])
  check('a link that lasts longer than 30 days is refused', long?.code === '22023', long?.message)
  const server = randomUUID()
  await service(`insert into public.student_links (id, firm_id, student_id, token_hash, expires_at) values ($1, $2, $3, $4, now() + interval '30 days')`, [server, firm, emily, hash()])
  check('the server’s own link (no one signed in) is made as before, with no maker', (await row(server))?.created_by === null)
}

// ── Revoking, and staying revoked ───────────────────────────────────────────
{
  const id = await make(owner)
  await as(counselor, `update public.student_links set revoked_at = now() + interval '5 years' where id = $1`, [id])
  const revoked = await row(id)
  check('a counselor can revoke a link, and the time is the time it happened', Boolean(revoked?.revoked_at) && Date.parse(revoked!.revoked_at!) <= Date.now() + 60_000, revoked?.revoked_at ?? '')
  const back = await refused(owner, `update public.student_links set revoked_at = null where id = $1`, [id])
  check('a revoked link cannot be brought back, even by the owner', back?.code === '42501', back?.message)
  const rotate = await refused(owner, `update public.student_links set token_hash = $2, expires_at = now() + interval '30 days' where id = $1`, [id, hash()])
  check('…or given a new token', rotate?.code === '42501', rotate?.message)
  const later = await refused(owner, `update public.student_links set expires_at = expires_at + interval '1 day' where id = $1`, [id])
  check('…or a later expiry', later?.code === '42501', later?.message)
  check('…and it is still revoked', Boolean((await row(id))?.revoked_at))
  // No screen deletes a link; it stays as the record of who made it (migration 20261215000013).
  const erased = await refused(owner, `delete from public.student_links where id = $1`, [id])
  check('a revoked link is kept: a member cannot delete it', erased?.code === '42501' && Boolean(await row(id)), erased?.message)
}

// ── Expiry ──────────────────────────────────────────────────────────────────
{
  const id = await make(owner)
  const before = await row(id)
  const pushed = await refused(counselor, `update public.student_links set expires_at = expires_at + interval '10 days' where id = $1`, [id])
  check('a member cannot push the expiry later without replacing the link', pushed?.code === '22023', pushed?.message)
  await as(counselor, `update public.student_links set expires_at = now() + interval '1 day' where id = $1`, [id])
  check('a member can make it end sooner', Date.parse((await row(id))!.expires_at) < Date.parse(before!.expires_at))
  const newHash = hash()
  await as(counselor, `update public.student_links set token_hash = $2, expires_at = now() + interval '30 days' where id = $1`, [id, newHash])
  const replaced = await row(id)
  check('replacing the link (a new token) starts a new 30 days', replaced?.token_hash === newHash && Date.parse(replaced!.expires_at) > Date.now() + 29 * 86_400_000)
  const tooLong = await refused(counselor, `update public.student_links set token_hash = $2, expires_at = now() + interval '1 year' where id = $1`, [id, hash()])
  check('…but not more than 30 days', tooLong?.code === '22023', tooLong?.message)
}

// ── What never changes ──────────────────────────────────────────────────────
{
  const id = await make(owner)
  const moved = await refused(owner, `update public.student_links set student_id = $2 where id = $1`, [id, leo])
  check('a link cannot be moved to another student', moved?.code === '42501', moved?.message)
  const maker = await refused(counselor, `update public.student_links set created_by = $2 where id = $1`, [id, counselor])
  check('its maker cannot be rewritten', maker?.code === '42501', maker?.message)
  await service(`update public.student_links set expires_at = now() + interval '200 days', revoked_at = null where id = $1`, [id])
  check('the server’s own writes are not judged', Date.parse((await row(id))!.expires_at) > Date.now() + 100 * 86_400_000)
}

console.log(failed === 0 ? `\nAll ${count} student link database checks passed.` : `\n${failed} of ${count} student link database checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
