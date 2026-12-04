// What an outside review of who can do what found, checked offline once fixed.
// The database parts run the whole migration chain in PGlite (scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-audit-fixes.ts      (also run by npm run test:notes)
//
// Each block says what it holds. PGlite is one connection, so uploads "at
// once" are checked by the rule itself: the database refuses the file past the
// limit even when nothing before it counted.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { MEMORY_KEYS, rateLimited } from '../server/rateLimit.js'
import { STUDENT_FILES_PER_DAY, STUDENT_TOTAL_BYTES } from '../shared/files.js'
import { asService, asUser, chain, refusal } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── The memory rate limit cannot be emptied by a flood of other keys ────────
{
  const victim = `test:${randomUUID()}`
  for (let i = 0; i < 3; i++) rateLimited(victim, 3)
  check('a key at its limit is refused', rateLimited(victim, 3))
  for (let i = 0; i < MEMORY_KEYS + 1_000; i++) rateLimited(`junk:${i}`, 3)
  check('…and is still refused after more junk keys than the memory keeps', rateLimited(victim, 3))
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

// ── A new file record cannot take over a deleted one's stored file ──────────
{
  const closed = (await first<{ id: string }>(as(owner, `insert into public.document_types (firm_id, name, sensitivity) values ($1, 'Owner eyes only', 'firm_only') returning id`, [firm]))).id
  const doc = randomUUID()
  const path = `${firm}/${student}/${doc}/medical.pdf`
  await svc(`insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, storage_path, file_status, type_id, mime_type, title) values ('counselor', $1, $2, $3, 'medical.pdf', 'other', 'other', $4, 'filed', $5, 'application/pdf', 'Medical')`, [doc, firm, student, path, closed])
  await svc(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [path])
  const colleague = await person('colleague@northgate.example')
  await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Sam Okafor')`, [firm, colleague])
  check('a counselor cannot read the owner-only stored file', (await as(colleague, `select name from storage.objects where name = $1`, [path])).rows.length === 0)
  await as(owner, `delete from public.documents where id = $1`, [doc])
  const taken = await refusal(() => as(colleague, `insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, storage_path, file_status, mime_type, uploaded_by_kind) values ('counselor', $1, $2, $3, 'x.pdf', 'other', 'other', $4, 'uploading', 'application/pdf', 'counselor')`, [doc, firm, student, `${firm}/${student}/${doc}/x.pdf`]))
  check('a member cannot write a new row with a deleted file’s id while its file is still stored', taken?.code === '42501', taken?.message ?? 'accepted')
  check('…so the stored owner-only file stays out of reach', (await as(colleague, `select name from storage.objects where name = $1`, [path])).rows.length === 0)
  const other = randomUUID()
  await as(colleague, `insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, storage_path, file_status, mime_type, uploaded_by_kind) values ('counselor', $1, $2, $3, 'y.pdf', 'other', 'other', $4, 'uploading', 'application/pdf', 'counselor')`, [other, firm, student, `${firm}/${student}/${other}/y.pdf`])
  const moved = await refusal(() => as(colleague, `update public.documents set id = $1, storage_path = $2 where id = $3`, [doc, `${firm}/${student}/${doc}/y.pdf`, other]))
  check('…nor take that id by changing another row’s', moved?.code === '42501', moved?.message ?? 'accepted')
  const server = await refusal(() => svc(`insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, storage_path, file_status, type_id, mime_type, title) values ('counselor', $1, $2, $3, 'medical.pdf', 'other', 'other', $4, 'filed', $5, 'application/pdf', 'Re-imported') returning id`, [doc, firm, student, path, closed]))
  check('the server’s own write (a Drive file stored before its row) still goes through', server === undefined, server?.message)
  const saved = await refusal(() => as(owner, `update public.documents set title = 'Medical form, 2026' where id = $1`, [doc]))
  check('…saving an existing row is not affected', saved === undefined, saved?.message)
  const upsert = await refusal(() => as(owner, `insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, storage_path, file_status, type_id, mime_type, title) values ('counselor', $1, $2, $3, 'medical.pdf', 'other', 'other', $4, 'filed', $5, 'application/pdf', 'Medical, again') on conflict (id) do update set title = excluded.title`, [doc, firm, student, path, closed]))
  check('…nor an upsert of that row, as the app saves edits', upsert === undefined, upsert?.message)
}

// ── Who approved a draft list, and who skipped a reminder, is whoever did it ──
{
  const draft = randomUUID()
  const writer = await person('writer@northgate.example')
  await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Priya Raman')`, [firm, writer])
  await as(writer, `insert into public.college_list_drafts (id, firm_id, student_id, status, approved_by, approved_by_name, approved_at) values ($1, $2, $3, 'approved', $4, 'Avery Stone', now())`, [draft, firm, student, owner])
  const row = await first<{ approved_by: string; approved_by_name: string }>(svc(`select approved_by, approved_by_name from public.college_list_drafts where id = $1`, [draft]))
  check('a draft list approved in someone else’s name is recorded as approved by the writer', row.approved_by === writer && row.approved_by_name === 'Priya Raman', JSON.stringify(row))
  await as(owner, `update public.college_list_drafts set status = status where id = $1`, [draft])
  check('…and saving it back unchanged keeps who approved it', (await first<{ approved_by: string }>(svc(`select approved_by from public.college_list_drafts where id = $1`, [draft]))).approved_by === writer)
  await as(writer, `insert into public.reminder_skips (firm_id, dedupe_key, skipped_by) values ($1, 'rule-1:task:student', $2)`, [firm, owner])
  check('a reminder skipped in someone else’s name is recorded as skipped by the writer', (await first<{ skipped_by: string }>(svc(`select skipped_by from public.reminder_skips where dedupe_key = 'rule-1:task:student' and firm_id = $1`, [firm]))).skipped_by === writer)
}

// ── A student link is turned off, never erased ──────────────────────────────
{
  const token = hash(randomBytes(32).toString('base64url'))
  await as(owner, `insert into public.student_links (firm_id, student_id, token_hash, created_by, expires_at) values ($1, $2, $3, $4, now() + interval '20 days')`, [firm, student, token, owner])
  const linkId = (await first<{ id: string }>(svc(`select id from public.student_links where token_hash = $1`, [token]))).id
  const erased = await refusal(() => as(owner, `delete from public.student_links where id = $1`, [linkId]))
  const left = (await first<{ n: number }>(svc(`select count(*)::int as n from public.student_links where id = $1`, [linkId]))).n
  check('a member cannot delete a student link', erased?.code === '42501' && left === 1, erased?.message ?? `deleted, ${left} left`)
  const off = await refusal(() => as(owner, `update public.student_links set revoked_at = now() where id = $1`, [linkId]))
  check('…but can still turn it off', off === undefined, off?.message)
}

// ── A student's daily file limit holds in the database ──────────────────────
{
  const learner = randomUUID()
  await svc(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Leo', 'Park', 2027)`, [learner, firm])
  const upload = (size: number) =>
    refusal(() => {
      const id = randomUUID()
      return svc(`insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, title, storage_path, file_status, mime_type, uploaded_by_kind, size_bytes) values ('student', $1, $2, $3, 'file.pdf', 'other', 'other', 'A file', $4, 'uploading', 'application/pdf', 'student_link', $5)`, [id, firm, learner, `${firm}/${learner}/${id}/file.pdf`, size])
    })
  const results = []
  for (let i = 0; i < STUDENT_FILES_PER_DAY + 3; i++) results.push(await upload(1000))
  const passed = results.filter((r) => r === undefined).length
  if (passed === 0) console.log('first refusal:', results[0]?.message)
  check(`the database lets ${STUDENT_FILES_PER_DAY} student files a day in, and no more, even when nothing counted first`, passed === STUDENT_FILES_PER_DAY, String(passed))
  check('…and refuses the next with the limit’s own code', results.slice(STUDENT_FILES_PER_DAY).every((r) => r?.code === 'PL429'))
  const roomy = randomUUID()
  await svc(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Ana', 'Ruiz', 2027)`, [roomy, firm])
  // The room is full from files a counselor added (25 MB each, the most one file may be), so a small student file does not fit.
  for (let i = 0; i < 8; i++) {
    const id = randomUUID()
    await svc(`insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, title, storage_path, file_status, mime_type, uploaded_by_kind, size_bytes) values ('counselor', $1, $2, $3, 'scan.pdf', 'other', 'other', 'A scan', $4, 'uploading', 'application/pdf', 'counselor', 26214400)`, [id, firm, roomy, `${firm}/${roomy}/${id}/scan.pdf`])
  }
  const big = await refusal(() => {
    const id = randomUUID()
    return svc(`insert into public.documents (added_by, id, firm_id, student_id, name, kind, category, title, storage_path, file_status, mime_type, uploaded_by_kind, size_bytes) values ('student', $1, $2, $3, 'note.pdf', 'other', 'other', 'One more', $4, 'uploading', 'application/pdf', 'student_link', 1000000)`, [id, firm, roomy, `${firm}/${roomy}/${id}/note.pdf`])
  })
  check('…and a file past the student’s room is refused with its own code', big?.code === 'PL413', big?.message)
  const migration = readFileSync(new URL('../supabase/migrations/20261215000013_audit_fixes.sql', import.meta.url), 'utf8')
  check('the database’s numbers are the app’s', migration.includes(`files_per_day constant integer := ${STUDENT_FILES_PER_DAY};`) && STUDENT_TOTAL_BYTES === 200 * 1024 * 1024 && migration.includes('total_bytes constant bigint := 200 * 1024 * 1024;'))
  const server = readFileSync(new URL('../server/studentLink.ts', import.meta.url), 'utf8')
  check('the student page turns the database’s refusal into the same sentence it gives itself', server.includes("made.error?.code === 'PL429'") && server.includes("made.error?.code === 'PL413'"))
}

// ── An assistant draft has a size limit ─────────────────────────────────────
{
  const thread = (await first<{ id: string }>(svc(`insert into public.agent_threads (firm_id, counselor_id, student_id, title) values ($1, $2, $3, 'Planning') returning id`, [firm, owner, student]))).id
  const proposal = (await first<{ id: string }>(svc(`insert into public.agent_proposals (firm_id, student_id, thread_id, kind, payload) values ($1, $2, $3, 'task', $4::jsonb) returning id`, [firm, student, thread, JSON.stringify({ title: 'Send the activities list' })]))).id
  const huge = await refusal(() => svc(`update public.agent_proposals set payload = $1::jsonb where id = $2`, [JSON.stringify({ title: 'Send the activities list', detail: 'x'.repeat(50_000) }), proposal]))
  check('a draft cannot be made larger than the limit', huge?.code === '23514', huge?.message ?? 'accepted')
  const fine = await refusal(() => svc(`update public.agent_proposals set payload = $1::jsonb where id = $2`, [JSON.stringify({ title: 'Send the activities list', detail: '你好。'.repeat(2_000) + 'Hello. '.repeat(1_000) }), proposal]))
  check('…while a long two-language draft fits', fine === undefined, fine?.message)
}

// ── Someone not signed in has no use of the sequences ───────────────────────
{
  // A hosted project grants these by default; the offline database does not, so grant them here
  // first, as such a project would have them, then run the migration's own statements again.
  await db.query(`grant usage, select on all sequences in schema public to anon`)
  await db.query(`alter default privileges in schema public grant usage, select on sequences to anon`)
  const migration = readFileSync(new URL('../supabase/migrations/20261215000013_audit_fixes.sql', import.meta.url), 'utf8')
  const part = migration.slice(migration.indexOf('-- 8. Someone not signed in'))
  const statements = part.split('\n').filter((line) => !line.startsWith('--') && line.trim()).join('\n')
  const authedBefore = (await db.query<{ n: number }>(`with s as materialized (select oid from pg_class where relnamespace = 'public'::regnamespace and relkind = 'S') select count(*)::int as n from s where has_sequence_privilege('authenticated', s.oid, 'USAGE')`)).rows[0]
  await db.exec(statements)
  const anonUse = await db.query(`with s as materialized (select oid, relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'S') select relname from s where has_sequence_privilege('anon', s.oid, 'USAGE') or has_sequence_privilege('anon', s.oid, 'SELECT') or has_sequence_privilege('anon', s.oid, 'UPDATE')`)
  check('no sequence in public may be used by someone not signed in', anonUse.rows.length === 0, JSON.stringify(anonUse.rows))
  await db.query(`create sequence public.later_made_seq`)
  const later = (await db.query<{ ok: boolean }>(`select has_sequence_privilege('anon', 'public.later_made_seq', 'USAGE') as ok`)).rows[0]
  check('…nor one made later', later?.ok === false)
  await db.query(`drop sequence public.later_made_seq`)
  const authed = (await db.query<{ n: number }>(`with s as materialized (select oid from pg_class where relnamespace = 'public'::regnamespace and relkind = 'S') select count(*)::int as n from s where has_sequence_privilege('authenticated', s.oid, 'USAGE')`)).rows[0]
  check('…while signed-in members keep what they had on the sequences', authed?.n === authedBefore?.n, `${authedBefore?.n} before, ${authed?.n} after`)
}

console.log(failed === 0 ? `\nAll ${count} review checks passed.` : `\n${failed} of ${count} review checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
