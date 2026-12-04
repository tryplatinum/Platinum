// What the database enforces about the firm's Activity log: members add to it
// and never rewrite it, and the lines about who can reach the firm's data are
// written by the database from who is signed in.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-audit-trail.ts      (also run by npm run test:notes)

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { asService, asUser, chain, refusal, type Db } from './pgliteChain'
import { activityLine } from '../src/lib/activityLine'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000009_audit_trail.sql'))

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

interface Line { id: string; kind: string | null; actor: string; actor_user: string | null; student_id: string | null; text: string }
const lines = async (firm: string, kind?: string) =>
  (await service(`select id, kind, actor, actor_user, student_id, text from public.activity where firm_id = $1 ${kind ? 'and kind = $2' : ''} order by seq`, kind ? [firm, kind] : [firm])).rows as unknown as Line[]
/** Runs `work`, then gives the lines of `kind` it added. */
async function added(firm: string, kind: string, work: () => Promise<unknown>): Promise<Line[]> {
  const before = new Set((await lines(firm, kind)).map((l) => l.id))
  await work()
  return (await lines(firm, kind)).filter((l) => !before.has(l.id))
}

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])

const otherOwner = await person('owner@elsewhere.example')
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Counseling', 'Rowan Hale') as id`))).id

const emily = randomUUID()
const leo = randomUUID()
const mia = randomUUID()
await service(
  `insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $2, 'Leo', 'Marsh', 2028), ($4, $2, 'Mia', 'Lin', 2028)`,
  [emily, firm, leo, mia],
)

// ── Members add to the log and never rewrite it ─────────────────────────────
const mine = randomUUID()
{
  await as(counselor, `insert into public.activity (id, firm_id, student_id, actor, actor_user, text) values ($1, $2, $3, 'counselor', $4, 'Dana added a task.')`, [mine, firm, emily, counselor])
  check('a member still adds their own counselor line', (await lines(firm)).some((l) => l.id === mine))

  for (const [who, name] of [[counselor, 'a counselor'], [owner, 'the owner']] as const) {
    const edit = await refused(who, `update public.activity set text = 'Something else.' where id = $1`, [mine])
    const after = (await lines(firm)).find((l) => l.id === mine)
    check(`${name} cannot change a line`, after?.text === 'Dana added a task.', edit?.message ?? 'no refusal, but nothing changed?')
    await refusal(() => as(who, `delete from public.activity where id = $1`, [mine]))
    check(`${name} cannot delete a line`, (await lines(firm)).some((l) => l.id === mine))
  }
  const edit = await refused(counselor, `update public.activity set text = 'Something else.' where id = $1`, [mine])
  check('…and changing your own line is refused outright, not quietly ignored', edit?.code === '42501', edit?.message)

  const at = ((await service(`select at from public.activity where id = $1`, [mine])).rows[0] as { at: Date }).at.toISOString()
  const sameAgain = await refusal(() =>
    as(counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { activity: [{ id: mine, student_id: emily, actor: 'counselor', actor_user: counselor, text: 'Dana added a task.', at }] } })]),
  )
  check('a batch of edits that sends a saved line back unchanged (as the browser holds it, to the millisecond) still saves', !sameAgain, sameAgain?.message)
  const rewritten = await refusal(() =>
    as(counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { activity: [{ id: mine, student_id: emily, actor: 'counselor', actor_user: counselor, text: 'Rewritten.' }] } })]),
  )
  check('a batch that would rewrite a saved line is refused, and the line is as it was', Boolean(rewritten) && (await lines(firm)).find((l) => l.id === mine)?.text === 'Dana added a task.', rewritten?.message)

  for (const [who, name] of [[counselor, 'a counselor'], [owner, 'the owner']] as const) {
    const system = await refused(who, `insert into public.activity (firm_id, actor, actor_user, text) values ($1, 'system', $2, 'Avery removed Dana from the firm.')`, [firm, who])
    check(`${name} cannot write a line as the database`, Boolean(system), system?.message)
    const kinded = await refused(who, `insert into public.activity (firm_id, actor, actor_user, kind, text) values ($1, 'counselor', $2, 'member_invited', 'Avery invited a counselor.')`, [firm, who])
    check(`${name} cannot give their own line a kind the database writes`, Boolean(kinded), kinded?.message)
    const other = who === owner ? counselor : owner
    const asOther = await refused(who, `insert into public.activity (firm_id, actor, actor_user, text) values ($1, 'counselor', $2, 'Approved a task.')`, [firm, other])
    check(`${name} cannot write a line as someone else`, Boolean(asOther), asOther?.message)
    const viaBatch = await refusal(() =>
      as(who, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { activity: [{ firm_id: firm, actor: 'system', actor_user: who, kind: 'data_exported', text: 'Avery downloaded the firm’s data.' }] } })]),
    )
    check(`…not through a batch of edits either`, Boolean(viaBatch), viaBatch?.message)
  }
  const elsewhere = await refused(otherOwner, `insert into public.activity (firm_id, actor, actor_user, text) values ($1, 'counselor', $2, 'Hello.')`, [firm, otherOwner])
  check('a member of another firm cannot add to this firm’s log', Boolean(elsewhere), elsewhere?.message)
}

// ── Each operation writes exactly one line, as who did it ───────────────────
const expectOne = (name: string, got: Line[], who: string | null, text: RegExp, student: string | null = null) =>
  check(
    name,
    got.length === 1 && got[0].actor === 'system' && got[0].actor_user === who && text.test(got[0].text) && got[0].student_id === student,
    JSON.stringify(got.map((l) => [l.actor_user === who, l.student_id, l.text])),
  )

{
  const got = await added(firm, 'member_invited', () => as(owner, `select public.invite_counselor('lee@northgate.example', $1)`, [hash()]))
  expectOne('inviting a counselor writes one line, as the owner', got, owner, /^Avery Stone invited a counselor to join the firm\.$/)
}
{
  const got = await added(firm, 'student_invited', () => as(counselor, `select public.invite_student($1, 'emily.chen@example.com', $2, 'guardian-test-1')`, [emily, hash()]))
  expectOne('inviting a student to make a sign-in writes one line, as the counselor, on the student', got, counselor, /^Dana Whitlock invited Emily to make a sign-in\.$/, emily)
}
{
  const id = randomUUID()
  const made = await added(firm, 'student_link_made', () =>
    as(counselor, `insert into public.student_links (id, firm_id, student_id, token_hash, expires_at) values ($1, $2, $3, $4, now() + interval '30 days')`, [id, firm, emily, hash()]),
  )
  expectOne('making a student link writes one line, as who made it', made, counselor, /^Dana Whitlock made a student link for Emily\.$/, emily)
  const revoked = await added(firm, 'student_link_revoked', () => as(owner, `update public.student_links set revoked_at = now() where id = $1`, [id]))
  expectOne('revoking it writes one line, as who revoked it', revoked, owner, /^Avery Stone revoked Emily’s student link\.$/, emily)
}
{
  const got = await added(firm, 'google_connected', () =>
    service(`insert into public.google_connections (user_id, firm_id, google_address, refresh_token_encrypted) values ($1, $2, 'dana@example.com', 'x')`, [counselor, firm]),
  )
  expectOne('connecting Google (the server writes the row for the signed-in person) writes one line, as them', got, counselor, /^Dana Whitlock connected Google\.$/)
  const again = await added(firm, 'google_connected', () => service(`update public.google_connections set connected_at = now() + interval '1 minute' where user_id = $1`, [counselor]))
  expectOne('connecting it again (more access) writes one more line', again, counselor, /connected Google\.$/)
  const quiet = await added(firm, 'google_connected', () => service(`update public.google_connections set last_error = 'reconnect' where user_id = $1`, [counselor]))
  check('…and a routine update to the row writes nothing', quiet.length === 0)
  const gone = await added(firm, 'google_disconnected', () => service(`delete from public.google_connections where user_id = $1`, [counselor]))
  expectOne('disconnecting it writes one line', gone, counselor, /^Dana Whitlock disconnected Google\.$/)
}
const phone = randomUUID()
{
  const got = await added(firm, 'phone_paired', () =>
    service(`insert into public.phone_devices (id, firm_id, counselor_id, label, key_hash, wake_email, key_expires_at) values ($1, $2, $3, 'iPhone', $4, 'dana@example.com', now() + interval '90 days')`, [phone, firm, counselor, hash()]),
  )
  expectOne('pairing a phone writes one line, as the counselor', got, counselor, /^Dana Whitlock paired a phone to send texts\.$/)
  const seen = await added(firm, 'phone_disconnected', () => service(`update public.phone_devices set last_seen_at = now() where id = $1`, [phone]))
  check('…the phone checking in writes nothing', seen.length === 0)
  const off = await added(firm, 'phone_disconnected', () => service(`update public.phone_devices set revoked_at = now() where id = $1`, [phone]))
  expectOne('disconnecting it writes one line', off, counselor, /^Dana Whitlock disconnected their phone\.$/)
}
{
  const rules = (mode: string) => ({ upsert: { reminder_rules: ['student_upcoming', 'parent_upcoming', 'student_late'].map((rule) => ({ rule, days: 2, mode })) } })
  await as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify(rules('needs_approval'))])
  const on = await added(firm, 'reminders_automatic', () => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify(rules('automatic'))]))
  expectOne('turning on Send reminders automatically writes one line for the save, as the owner', on, owner, /^Avery Stone set 3 reminder rules to send automatically\.$/)
  const same = await added(firm, 'reminders_automatic', () => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify(rules('automatic'))]))
  check('…saving them unchanged writes nothing', same.length === 0)
  const off = await added(firm, 'reminders_waiting', () => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify(rules('needs_approval'))]))
  expectOne('turning it off writes one line', off, owner, /^Avery Stone set 3 reminder rules to wait for approval\.$/)
  const counselorTry = await added(firm, 'reminders_automatic', () => refusal(() => as(counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify(rules('automatic'))])))
  check('a counselor’s refused attempt writes nothing', counselorTry.length === 0)
}
{
  const got = await added(firm, 'data_exported', () => as(counselor, `select public.record_export()`))
  expectOne('downloading the firm’s data writes one line, as who downloaded it', got, counselor, /^Dana Whitlock downloaded the firm’s data\.$/)
  const one_ = await added(firm, 'data_exported', () => as(owner, `select public.record_export($1)`, [mia]))
  expectOne('downloading one student’s data writes one line on that student', one_, owner, /^Avery Stone downloaded Mia’s data\.$/, mia)
  const elsewhere = await refused(otherOwner, `select public.record_export($1)`, [mia])
  check('another firm cannot record a download of this firm’s student', elsewhere?.code === '42501', elsewhere?.message)
  const anon = await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query('select public.record_export()') }))
  check('someone not signed in cannot record a download', Boolean(anon), anon?.message)
}
{
  await as(counselor, `insert into public.activity (firm_id, student_id, actor, actor_user, text) values ($1, $2, 'counselor', $3, 'Dana added a college.')`, [firm, leo, counselor])
  const got = await added(firm, 'students_deleted', () => as(owner, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { students: [leo, mia] } })]))
  expectOne('deleting two students writes one line about the firm, as the owner, with a count and no names', got, owner, /^Avery Stone deleted 2 students\.$/)
  const left = await lines(firm)
  check('…the deleted students’ own lines go with them, and the firm’s line stays', !left.some((l) => l.student_id === leo || l.student_id === mia) && got.every((l) => left.some((k) => k.id === l.id)))
  const refusedDelete = await added(firm, 'students_deleted', () => refusal(() => as(counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { students: [emily] } })])))
  check('a counselor’s refused delete writes nothing', refusedDelete.length === 0)
}
{
  const before = (await lines(firm)).filter((l) => l.actor === 'system' && !l.kind).length
  await as(owner, `select public.set_member_role($1, 'owner')`, [counselor])
  await as(counselor, `select public.set_member_role($1, 'counselor')`, [counselor])
  const after = (await lines(firm)).filter((l) => l.actor === 'system' && !l.kind)
  const [up, down] = after.slice(-2)
  check(
    'a role change still writes one line each time, as who changed it (written by the database before this change)',
    after.length === before + 2 && up?.actor_user === owner && down?.actor_user === counselor,
    after.slice(-2).map((l) => l.text).join(' | '),
  )
}

// ── The firm going takes its lines, and writes none ─────────────────────────
{
  const goneFirm = await refusal(() => service(`delete from public.firms where id = $1`, [otherFirm]))
  check('deleting a whole firm still works, with no line left behind', !goneFirm && (await lines(otherFirm)).length === 0, goneFirm?.message)
}

// ── Each new line reads as a sentence on the Activity screen ────────────────
{
  const ctx = { counselorName: 'Avery Stone', counselorFirstName: 'Avery', outbox: [] }
  const written = (await lines(firm)).filter((l) => l.kind)
  const kinds = new Set(written.map((l) => l.kind))
  check('every kind the database writes was seen in this run', kinds.size === 12, [...kinds].join(', '))
  const odd = written.filter((l) => {
    const shown = activityLine({ actor: l.actor as 'system', text: l.text, studentId: l.student_id ?? '', at: new Date().toISOString() }, ctx)
    return shown !== l.text || !/^[A-Z][^]*[.]$/.test(shown) || /\b(\w+) \1\b/.test(shown)
  })
  check('…and each is shown as the sentence it was stored as, naming the person once', odd.length === 0, odd.map((l) => l.text).join(' | '))
}

// ── The browser records a download, and the download never waits for it ────
{
  const exporter = readFileSync(new URL('../src/screens/counselor/Settings.tsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/data/repo.ts', import.meta.url), 'utf8')
  check('the download records itself through record_export', /rpc\('record_export'/.test(exporter))
  const repo = readFileSync(new URL('../src/data/repo.ts', import.meta.url), 'utf8')
  const fn = /export async function recordExport[\s\S]*?\n}/.exec(repo)?.[0] ?? ''
  check('…and recording it never throws, so a missing function or a lost connection never stops the download', fn.length > 0 && !/\bthrow\b|fail\(/.test(fn))
  const store = readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8')
  check('the import’s line is about the firm, so undoing the import keeps it', /logImport: \(_studentId, count\) =>[\s\S]{0,200}logActivity\(data, '', 'counselor'/.test(store))
}

console.log(failed === 0 ? `\nAll ${count} audit trail checks passed.` : `\n${failed} of ${count} audit trail checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
