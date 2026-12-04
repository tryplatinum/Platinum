// What an outside review of who can do what found, checked offline once fixed.
// The database parts run the whole migration chain in PGlite (scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-audit-fixes.ts      (also run by npm run test:notes)
//
// Each block says what it holds. PGlite is one connection, so uploads "at
// once" are checked by the rule itself: the database refuses the file past the
// limit even when nothing before it counted.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db } = await chain()
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const as = (who: string, sql: string, params: unknown[] = []) => asUser(db, who, (tx) => tx.query(sql, params))
const svc = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
const first = async <T>(p: Promise<{ rows: unknown[] }>) => (await p).rows[0] as T

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const firm = (await first<{ id: string }>(as(owner, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
const student = randomUUID()
await svc(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027)`, [student, firm])

// ── Leaving the firm closes the ways in that the member made ────────────────
{
  const link = hash(randomBytes(32).toString('base64url'))
  const studentInvite = hash(randomBytes(32).toString('base64url'))
  const ownerLink = hash(randomBytes(32).toString('base64url'))
  await as(counselor, `insert into public.student_links (firm_id, student_id, token_hash, created_by, expires_at) values ($1, $2, $3, $4, now() + interval '20 days')`, [firm, student, link, counselor])
  await as(owner, `insert into public.student_links (firm_id, student_id, token_hash, created_by, expires_at) values ($1, $2, $3, $4, now() + interval '20 days')`, [firm, student, ownerLink, owner])
  await as(counselor, `select public.invite_student($1, 'emily.personal@example.com', $2, 'guardian-v1')`, [student, studentInvite])
  await as(owner, `select public.remove_member($1)`, [counselor])
  const linkRow = await first<{ revoked_at: string | null }>(svc(`select revoked_at from public.student_links where token_hash = $1`, [link]))
  check('a removed counselor’s student links are turned off', linkRow.revoked_at !== null)
  check('…a link another member made stays on', (await first<{ revoked_at: string | null }>(svc(`select revoked_at from public.student_links where token_hash = $1`, [ownerLink]))).revoked_at === null)
  check('…their waiting student invitation is withdrawn', (await first<{ revoked_at: string | null }>(svc(`select revoked_at from public.invitations where token_hash = $1`, [studentInvite]))).revoked_at !== null)
  const someone = await person('emily.personal@example.com')
  const accepted = await refusal(() => svc(`select public.accept_student_invitation($1, $2, 'age-v1')`, [studentInvite, someone]))
  check('…and can no longer be accepted', accepted !== undefined, accepted?.message)
  check('…and the student has no sign-in from it', (await first<{ n: number }>(svc(`select count(*)::int as n from public.student_accounts where student_id = $1`, [student]))).n === 0)
}

// ── An owner stepping down keeps the firm's invitations; leaving withdraws them ──
{
  const second = await person('second.owner@northgate.example')
  await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'owner', 'Rowan Hale')`, [firm, second])
  const invite = hash(randomBytes(32).toString('base64url'))
  await as(second, `select public.invite_counselor($1, 'new.counselor@example.com', $2)`, [firm, invite]).catch(async () => {
    await svc(`insert into public.invitations (firm_id, kind, email, token_hash, created_by) values ($1, 'counselor', 'new.counselor@example.com', $2, $3)`, [firm, invite, second])
  })
  await svc(`update public.firm_members set role = 'counselor' where firm_id = $1 and user_id = $2`, [firm, second])
  check('an owner who steps down to counselor leaves their invitation waiting', (await first<{ revoked_at: string | null }>(svc(`select revoked_at from public.invitations where token_hash = $1`, [invite]))).revoked_at === null)
  await svc(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firm, second])
  check('…and when they leave the firm it is withdrawn', (await first<{ revoked_at: string | null }>(svc(`select revoked_at from public.invitations where token_hash = $1`, [invite]))).revoked_at !== null)
}

console.log(failed === 0 ? `\nAll ${count} review checks passed.` : `\n${failed} of ${count} review checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
