// Who may do what, checked against docs/access.json, cell by cell (item 3.3).
// docs/ACCESS.md is the same table in words; this keeps the two and the code
// from drifting apart:
//
//   * every table and every function the migrations make, and every route
//     action in api/, must be in the table, and everything in the table must
//     still exist;
//   * every table cell is tried in PGlite (the whole migration chain), as an
//     owner, a counselor, a student's own sign-in, and someone not signed in
//     (a student link holds nothing more than that: it reaches the database
//     only through the server);
//   * every function cell is called in PGlite as each of them;
//   * every route cell is sent to the route itself, with the Supabase stand-in
//     answering, as each of the five;
//   * every owner-only thing a screen offers names the rule that refuses a
//     counselor, and that rule is checked here;
//   * a member who has been removed, still holding a valid sign-in, is refused
//     by every route and every table at once.
//
//   node --import tsx scripts/test-access.ts      (part of npm run test:notes)

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { INVOICE_ACTION } from '../shared/billing.js'
import { EARLY_ACCESS_ACTION } from '../shared/earlyAccess.js'
import { asService, chain, type Db } from './pgliteChain'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'
import { renderAccess, type Access as Written } from './access-doc.js'
import { SOFT_REFS, insertRow, seedOrder, valueFor as seedValue, type Column, type Fk } from './seedAll.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  if (!pass || process.env.VERBOSE) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

type Role = 'owner' | 'counselor' | 'student_account' | 'student_link' | 'anonymous'
type Cells = Record<Role, string>
type Access = {
  roles: Role[]
  values: Record<string, string>
  tables: Record<string, Record<'select' | 'insert' | 'update' | 'delete', Cells> & { note: string }>
  functions: Record<string, Cells & { note: string; rule?: string }>
  routes: Record<string, Cells & { note: string; then?: string }>
  screen: Record<string, { what: string; proof: string }>
}
const access = JSON.parse(readFileSync(new URL('../docs/access.json', import.meta.url), 'utf8')) as Access
const ROLES = access.roles
const CMDS = ['select', 'insert', 'update', 'delete'] as const
const words = readFileSync(new URL('../docs/ACCESS.md', import.meta.url), 'utf8')

// ── The document is well formed ──────────────────────────────────────────────
{
  const used = new Set<string>()
  for (const t of Object.values(access.tables)) for (const c of CMDS) for (const r of ROLES) used.add(t[c][r])
  for (const f of Object.values(access.functions)) for (const r of ROLES) used.add(f[r])
  for (const x of Object.values(access.routes)) for (const r of ROLES) used.add(x[r])
  const unknown = [...used].filter((v) => !access.values[v])
  check('every cell is one of the values the table defines', unknown.length === 0, unknown.join(', '))
  check('the five roles are owner, counselor, a student’s own sign-in, a student link, and someone not signed in', ROLES.join() === 'owner,counselor,student_account,student_link,anonymous')
  check('docs/ACCESS.md is written from docs/access.json as it is now (npm run docs:access)', words === renderAccess(access as unknown as Written))
}

// ════════════════════════════════════════════════════════════════════════════
// The database
// ════════════════════════════════════════════════════════════════════════════

const { db } = await chain()
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))

type Who = { role: Role; name: string; user?: string }
class Rollback extends Error {}
type Outcome<T> = { ok: true; value: T } | { ok: false; code?: string; message: string }

/** Runs `prep` as the database's own superuser, then `work` as `who`, and rolls everything back. */
async function act<T>(who: Who, work: (tx: Db) => Promise<T>, prep?: (tx: Db) => Promise<unknown>): Promise<Outcome<T>> {
  let value: T | undefined
  try {
    await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who.user ?? ''])
      if (prep) await prep(tx)
      await tx.exec(who.user ? 'set local role authenticated' : 'set local role anon')
      value = await work(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (error instanceof Rollback) return { ok: true, value: value as T }
    const e = error as { code?: string; message?: string }
    return { ok: false, code: e.code, message: e.message ?? String(error) }
  }
  return { ok: true, value: value as T }
}
const touched = (r: { rows: unknown[]; affectedRows?: number }) => Math.max(r.rows.length, r.affectedRows ?? 0)
const went = (o: Outcome<{ rows: unknown[]; affectedRows?: number }>) => o.ok && touched(o.value) > 0
const why = (o: Outcome<{ rows: unknown[]; affectedRows?: number }>) => (o.ok ? `${touched(o.value)} rows` : `${o.code} ${o.message}`.slice(0, 160))

// ── The catalog ──────────────────────────────────────────────────────────────

const tables = (await rows<{ t: string }>(`select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by 1`)).map((r) => r.t)
const functions = [...new Set((await rows<{ f: string }>(`select proname f from pg_proc where pronamespace = 'public'::regnamespace order by 1`)).map((r) => r.f))]
const columns: Record<string, Column[]> = {}
for (const r of await rows<{ t: string; c: string; udt: string; nn: boolean; def: boolean }>(
  `select table_name t, column_name c, udt_name udt, is_nullable = 'NO' nn, column_default is not null def from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
)) (columns[r.t] ??= []).push({ name: r.c, udt: r.udt, notnull: r.nn, hasDefault: r.def })
const pk: Record<string, string[]> = {}
for (const r of await rows<{ t: string; cols: string[] }>(
  `select c.conrelid::regclass::text t, array(select a.attname::text from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o) cols
   from pg_constraint c where c.contype = 'p' and c.connamespace = 'public'::regnamespace`,
)) pk[r.t] = r.cols
const fks: Fk[] = (await rows<{ t: string; cols: string[]; rs: string; rt: string; rcols: string[] }>(
  `select c.conrelid::regclass::text t, r.relnamespace::regnamespace::text rs, r.relname::text rt,
     array(select a.attname::text from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o) cols,
     array(select a.attname::text from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.o) rcols
   from pg_constraint c join pg_class r on r.oid = c.confrelid where c.contype = 'f' and c.connamespace = 'public'::regnamespace`,
)).map((r) => ({ table: r.t, cols: r.cols, refSchema: r.rs, refTable: r.rt, refCols: r.rcols }))
const checksOf: Record<string, string[]> = {}
for (const r of await rows<{ t: string; d: string }>(`select conrelid::regclass::text t, pg_get_constraintdef(oid) d from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`)) (checksOf[r.t] ??= []).push(r.d)
const has = (t: string, c: string) => (columns[t] ?? []).some((x) => x.name === c)

{
  const inDoc = new Set(Object.keys(access.tables))
  const notInDoc = tables.filter((t) => !inDoc.has(t))
  const gone = [...inDoc].filter((t) => !tables.includes(t))
  check('every table the migrations make is in docs/access.json', notInDoc.length === 0, notInDoc.join(', '))
  check('…and every table in docs/access.json still exists', gone.length === 0, gone.join(', '))
  const fnDoc = new Set(Object.keys(access.functions))
  const fnMissing = functions.filter((f) => !fnDoc.has(f))
  const fnGone = [...fnDoc].filter((f) => !functions.includes(f))
  check('every function in public is in docs/access.json', fnMissing.length === 0, fnMissing.join(', '))
  check('…and every function in docs/access.json still exists', fnGone.length === 0, fnGone.join(', '))
}

// ── One firm, with a second for what must stay outside it ───────────────────

const hex64 = () => randomBytes(32).toString('hex')
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const owner = await person('owner-a@firm.example')
const counselor = await person('counselor-a@firm.example')
const studentUser = await person('student-a@family.example')
const firm = await db.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [owner])
  await tx.exec('set local role authenticated')
  return (await tx.query<{ id: string }>(`select public.create_firm('Firm A', 'Owner A') as id`)).rows[0].id
})
await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Counselor A')`, [firm, counselor])

const W: Record<Role, Who> = {
  owner: { role: 'owner', name: 'the owner', user: owner },
  counselor: { role: 'counselor', name: 'a counselor', user: counselor },
  student_account: { role: 'student_account', name: 'a student’s own sign-in', user: studentUser },
  // A link's holder reaches the database only through the server; on their own they are nobody.
  student_link: { role: 'student_link', name: 'a student link’s holder', user: undefined },
  anonymous: { role: 'anonymous', name: 'someone not signed in', user: undefined },
}

const GLOBAL = new Set(['college_directory', 'college_programs'])
const seeded: Record<string, Record<string, unknown>> = {}
const valueFor = (table: string, col: Column) => seedValue(checksOf[table], table, col, 'A')
const OVERRIDES: Record<string, () => Record<string, unknown>> = {
  personal_notes: () => ({ approval: { by: 'Owner', at: new Date().toISOString() } }),
  message_drafts: () => ({ to_kind: 'parent' }),
  invitations: () => ({ kind: 'student' }),
  documents: () => ({ kind: 'essay', storage_path: null }),
  student_accounts: () => ({ user_id: studentUser }),
  agent_threads: () => ({ counselor_id: owner }),
  phone_devices: () => ({ counselor_id: owner }),
  phone_setup_codes: () => ({ counselor_id: owner }),
  google_connections: () => ({ user_id: owner }),
  zoom_connections: () => ({ user_id: owner, refresh_token_encrypted: 'sealed' }),
  student_drive_folders: () => ({ drive_folder_id: 'folder-a' }),
  college_programs: () => ({ cip_code: '1107', credential_level: 3 }),
  student_account_consents: () => ({ wording_version: 'guardian-v1' }),
  activity: () => ({ actor: 'counselor', actor_user: owner }),
  document_events: () => ({ actor_kind: 'counselor', actor_user: owner }),
  counselor_profiles: () => ({ user_id: owner }),
  counselor_touches: () => ({ user_id: owner }),
  // The morning summary (20261215000029): the owner's own row; only the server writes it.
  daily_briefs: () => ({ user_id: owner }),
  observations: () => ({ user_id: owner }),
  reminder_rules: () => ({ mode: 'needs_approval' }),
  // A message to a parent names that parent (parent_id is filled from the firm's parent row).
  outbox: () => ({ to_kind: 'parent', status: 'queued', trigger: 'approved', send_after: new Date(Date.now() + 3_600_000).toISOString() }),
  agent_proposals: () => ({ status: 'pending' }),
  // The path must begin with the row's own firm.
  // A consent to a parent's texts names that parent, and a parent agrees for themselves.
  contact_consents: () => ({ contact_kind: 'parent', agreed_by: 'self' }),
  // A member writes only as a counselor.
  student_messages: () => ({ author_kind: 'counselor', proposal_id: null }),
  stored_files_to_remove: () => ({ path: `${firm}/_/${randomUUID()}/file.pdf` }),
  // A rate is by counselor or by service, never both.
  billing_rates: () => ({ service_id: null }),
  // The essay workspace (20261215000023). A link is an essay that uses a story; a held comment has no Google id.
  workspace_links: () => ({ from_kind: 'essay', to_kind: 'story', relation: 'uses' }),
  essay_review_items: () => ({ kind: 'comment', comment: 'Be specific.', replacement: null, place: 'held', google_id: null }),
  essay_comments: () => ({ review_id: null }),
  student_stories: () => ({ source: 'counselor', meeting_id: null }),
  saved_comments: () => ({ user_id: owner }),
  recordings_to_remove: () => ({ prefix: `${firm}/${randomUUID()}/${randomUUID()}/` }),
  // A transcript being recorded holds no text yet.
  meeting_transcripts: () => ({ source: 'recorder', status: 'recording', capture: 'mic', body: null, ready_at: null, failed_at: null, error_code: null }),
  // A parent's promise (parent_id from the firm's parent row), linked by hand to the firm's task (20261215000025).
  meeting_promises: () => ({ who: 'parent', status: 'open', link_kind: 'manual', agreement_index: null, dropped_reason: null, done_at: null }),
}
function referenced(fk: Fk): Record<string, unknown> | undefined {
  if (fk.refSchema === 'auth') return { id: owner }
  if (fk.refTable === 'firms') return { id: firm }
  return seeded[fk.refTable]
}
const insertSql = (t: string, row: Record<string, unknown>) => insertRow(t, row, columns[t] ?? [])
async function seed(table: string): Promise<Record<string, unknown>> {
  const values: Record<string, unknown> = {}
  for (const fk of fks.filter((x) => x.table === table)) {
    const target = referenced(fk)
    if (!target) continue
    fk.cols.forEach((c, i) => (values[c] ??= target[fk.refCols[i]]))
  }
  for (const soft of SOFT_REFS.filter((s) => s.table === table)) values[soft.col] ??= seeded[soft.refTable]?.id
  if (has(table, 'firm_id') && !GLOBAL.has(table)) values.firm_id = firm
  Object.assign(values, OVERRIDES[table]?.() ?? {})
  for (const col of columns[table]) if (!(col.name in values) && col.notnull && !col.hasDefault) values[col.name] = valueFor(table, col)
  const ins = insertSql(table, values)
  return (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
}
const order = seedOrder(tables, fks)
const unseeded: string[] = []
for (const t of order) {
  if (t === 'firms') { seeded.firms = (await service(`select * from public.firms where id = $1`, [firm])).rows[0] as Record<string, unknown>; continue }
  if (t === 'firm_members') { seeded.firm_members = (await service(`select * from public.firm_members where firm_id = $1 and user_id = $2`, [firm, owner])).rows[0] as Record<string, unknown>; continue }
  try {
    seeded[t] = await seed(t)
  } catch (e) {
    const existing = has(t, 'firm_id') ? (await service(`select * from public.${t} where firm_id = $1 limit 1`, [firm])).rows[0] : undefined
    if (existing) seeded[t] = existing as Record<string, unknown>
    else unseeded.push(`${t}: ${(e as Error).message}`)
  }
}
check('every table has a seeded row to try each cell on', unseeded.length === 0, unseeded.join(' | '))

// A second row of each personal table, the counselor's own, and a file in a folder only the owner may open.
const USER_COL: Record<string, string> = { counselor_profiles: 'user_id', counselor_touches: 'user_id', observations: 'user_id', agent_threads: 'counselor_id', saved_comments: 'user_id', daily_briefs: 'user_id' }
const mine: Record<string, Record<string, unknown>> = {}
function copyOf(t: string, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row }
  for (const c of ['seq', 'created_at', 'updated_at']) delete out[c]
  if (pk[t]?.length === 1 && pk[t][0] === 'id' && columns[t].find((c) => c.name === 'id')?.udt === 'uuid') out.id = randomUUID()
  for (const col of columns[t]) if ((checksOf[t] ?? []).some((d) => d.includes(col.name) && d.includes('{64}'))) out[col.name] = hex64()
  for (const col of columns[t]) if ((checksOf[t] ?? []).some((d) => d.includes(col.name) && d.includes('{1,32}'))) out[col.name] = randomBytes(8).toString('hex')
  if (t === 'observations') out.key = `key-${randomUUID()}`
  // A numbered key is the database's to give.
  if (t === 'stored_files_to_remove' || t === 'recordings_to_remove') delete out.id
  // A name unique in the firm (a folder, a template) gets one of its own.
  if ((t === 'document_types' || t === 'templates') && typeof out.name === 'string') out.name = `${out.name} ${randomUUID().slice(0, 8)}`
  return out
}
for (const [t, col] of Object.entries(USER_COL)) {
  const row = copyOf(t, seeded[t])
  row[col] = counselor
  if (t === 'counselor_profiles') delete row.id
  const ins = insertSql(t, row)
  mine[t] = (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
}
{
  const thread = copyOf('agent_messages', seeded.agent_messages)
  thread.thread_id = mine.agent_threads.id
  const ins = insertSql('agent_messages', thread)
  mine.agent_messages = (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
}
const closedFolder = (await service(`insert into public.document_types (firm_id, name, sensitivity) values ($1, 'Owner only', 'firm_only') returning id`, [firm])).rows[0] as { id: string }
const closedFile = await (async () => {
  const row = { ...copyOf('documents', seeded.documents), title: 'A closed file', file_status: 'filed', type_id: closedFolder.id }
  const ins = insertSql('documents', row)
  return (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
})()
const closedEvent = await (async () => {
  const row = { ...copyOf('document_events', seeded.document_events), document_id: closedFile.id }
  const ins = insertSql('document_events', row)
  return (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
})()

// An essay in that folder, with a version, a comment and a view: read as the essay may be read (20261215000020).
const closedEssayRows: Record<string, Record<string, unknown>> = {}
{
  const version = { ...copyOf('essay_versions', seeded.essay_versions), document_id: closedFile.id }
  const v = insertSql('essay_versions', version)
  closedEssayRows.essay_versions = (await service(v.sql, v.params)).rows[0] as Record<string, unknown>
  for (const t of ['essay_comments', 'essay_views', 'essay_plans', 'essay_points', 'essay_reviews', 'essay_review_items'] as const) {
    if (!seeded[t]) continue
    const own: Record<string, unknown> =
      t === 'essay_comments' ? { version_id: closedEssayRows.essay_versions.id, start_offset: 0, end_offset: 0, quote: '' }
      : t === 'essay_views' ? { last_seen_version_id: closedEssayRows.essay_versions.id, viewer_user: owner }
      : t === 'essay_plans' || t === 'essay_points' ? { checked_version_id: null }
      : t === 'essay_review_items' ? { review_id: null }
      : {}
    const row = { ...copyOf(t, seeded[t]), document_id: closedFile.id, ...own }
    const ins = insertSql(t, row)
    closedEssayRows[t] = (await service(ins.sql, ins.params)).rows[0] as Record<string, unknown>
  }
}

const ident = (t: string, row: Record<string, unknown>) => ({ where: pk[t].map((c, i) => `"${c}" = $${i + 1}`).join(' and '), params: pk[t].map((c) => row[c]) })
const firstCol = (t: string) => columns[t].find((c) => !pk[t].includes(c.name) && !['seq', 'created_at', 'updated_at'].includes(c.name))!.name

/** The row a role's own cell is tried on: the caller's own where the table is personal, else the firm's. */
const rowFor = (t: string, who: Who) => (who.user === counselor && mine[t] ? mine[t] : seeded[t])
/** For "own" and "as-self": a row that is someone else's in the same firm. */
const othersRow = (t: string, who: Who): Record<string, unknown> | undefined => {
  if (USER_COL[t] || t === 'agent_messages') return who.user === counselor ? seeded[t] : mine[t]
  return undefined
}

async function tryCell(t: string, cmd: (typeof CMDS)[number], who: Who, row: Record<string, unknown>): Promise<Outcome<{ rows: unknown[]; affectedRows?: number }>> {
  const id = ident(t, row)
  if (cmd === 'select') return act(who, (tx) => tx.query(`select 1 from public.${t} where ${id.where}`, id.params))
  if (cmd === 'update') {
    // An Activity line sent back unchanged is accepted and changes nothing, so the probe changes it.
    if (t === 'activity') return act(who, (tx) => tx.query(`update public.activity set text = text || ' (changed)' where ${id.where}`, id.params))
    const c = firstCol(t)
    return act(who, (tx) => tx.query(`update public.${t} set "${c}" = "${c}" where ${id.where}`, id.params))
  }
  if (cmd === 'delete') {
    // A fresh copy with nothing pointing at it, so a foreign key cannot be what refuses the delete.
    const fresh = copyOf(t, row)
    const ins = insertSql(t, fresh)
    const freshId = ident(t, fresh)
    const tried = await act(who, (tx) => tx.query(`delete from public.${t} where ${freshId.where}`, freshId.params), (tx) => tx.query(ins.sql, ins.params))
    if (tried.ok || (tried.code !== '23505' && tried.code !== '23503')) return tried
    return act(who, (tx) => tx.query(`delete from public.${t} where ${id.where}`, id.params))
  }
  // insert: a copy with a fresh key. When a unique key other than the primary one is in the way, the original goes
  // first (in the rolled-back transaction), so the unique key cannot be what refuses the copy.
  const copy = copyOf(t, row)
  const ins = insertSql(t, copy)
  const sql = ins.sql.replace(/ returning \*$/, '')
  const first = await act(who, (tx) => tx.query(sql, ins.params))
  if (first.ok || first.code !== '23505') return first
  return act(who, (tx) => tx.query(sql, ins.params), (tx) => tx.query(`delete from public.${t} where ${id.where}`, id.params))
}

for (const t of tables) {
  const entry = access.tables[t]
  if (!entry) continue
  for (const cmd of CMDS) {
    for (const role of ROLES) {
      const want = entry[cmd][role]
      const who = W[role]
      const row = rowFor(t, who)
      if (!row) {
        check(`${t}: a row to try ${cmd} on`, false)
        continue
      }
      const label = `${t} ${cmd} as ${who.name}: ${want}`
      if (want === 'none') {
        const o = await tryCell(t, cmd, who, row)
        check(label, !went(o), why(o))
      } else if (want === 'firm' || want === 'public') {
        const o = await tryCell(t, cmd, who, row)
        check(label, went(o), why(o))
      } else if (want === 'own') {
        const target = t === 'student_accounts' ? seeded.student_accounts : row
        const o = await tryCell(t, cmd, who, target)
        check(label, went(o), why(o))
        const other = othersRow(t, who)
        if (other) {
          const o2 = await tryCell(t, cmd, who, other)
          check(`${label}, and not on another member’s`, !went(o2), why(o2))
        }
      } else if (want === 'firm-open') {
        const o = await tryCell(t, cmd, who, row)
        check(label, went(o), why(o))
        const closed = t === 'documents' ? closedFile : t === 'document_events' ? closedEvent : closedEssayRows[t]
        if (closed && cmd !== 'insert') {
          const o2 = await tryCell(t, cmd, who, closed)
          check(`${label}, and not in a folder only the owner may open`, !went(o2), why(o2))
        }
      } else if (want === 'as-self') {
        const userCol = t === 'activity' || t === 'document_events' ? 'actor_user' : 'user_id'
        const asMe = { ...row, [userCol]: who.user }
        const asOther = { ...row, [userCol]: who.user === owner ? counselor : owner }
        if (cmd === 'insert') {
          const o = await tryCell(t, cmd, who, asMe)
          check(label, went(o), why(o))
          const o2 = await tryCell(t, cmd, who, asOther)
          check(`${label}, and not in another member’s name`, !went(o2), why(o2))
        } else {
          const id = ident(t, row)
          const c = firstCol(t)
          const own = await act(who, (tx) => tx.query(`update public.${t} set "${c}" = "${c}" where ${id.where}`, id.params), (tx) => tx.query(`update public.${t} set "${userCol}" = $${id.params.length + 1} where ${id.where}`, [...id.params, who.user]))
          check(label, went(own), why(own))
          const theirs = await act(who, (tx) => tx.query(`update public.${t} set "${c}" = "${c}" where ${id.where}`, id.params), (tx) => tx.query(`update public.${t} set "${userCol}" = $${id.params.length + 1} where ${id.where}`, [...id.params, asOther[userCol]]))
          check(`${label}, and not another member’s line`, !went(theirs), why(theirs))
        }
      } else {
        check(`${label}: a value this check knows`, false)
      }
    }
  }
}

// ── Functions ────────────────────────────────────────────────────────────────

const privilege = async (role: string, f: string) => (await rows<{ ok: boolean }>(`select bool_or(has_function_privilege($1, p.oid, 'execute')) ok from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $2`, [role, f]))[0].ok
const today = new Date().toISOString().slice(0, 10)
const LIVE_ROW = randomUUID()
const LIBRARY_ROW = randomUUID()
const q1 = <T>(who: Who, sql: string, params: unknown[] = [], prep?: (tx: Db) => Promise<unknown>) => act(who, async (tx) => (await tx.query<T>(sql, params)).rows[0], prep)

/** A call that does what the function is for, on the firm's own rows, as `who`. */
const CALL: Record<string, (who: Who) => Promise<Outcome<unknown>>> = {
  add_essay_version: (w) => q1(w, `select public.add_essay_version(null, $1, 'A new text.', 3, 'counselor', $2) v`, [seeded.documents.id, seeded.documents.current_version_id ?? null]),
  add_draft_to_college_list: (w) => q1(w, `select public.add_draft_to_college_list($1)`, [seeded.college_list_drafts.id]),
  apply_changes: (w) => q1(w, `select public.apply_changes($1, '{}'::jsonb)`, [firm]),
  cancel_message: (w) => q1(w, `select public.cancel_message($1)`, [seeded.outbox.id]),
  create_firm: (w) => q1(w, `select public.create_firm('Another firm', 'Someone')`),
  decide_agent_proposal: (w) => q1(w, `select public.decide_agent_proposal($1, 'discarded') v`, [seeded.agent_proposals.id]),
  // Rolled back like every call here, so the firm the other checks use is never really deleted.
  delete_firm: (w) => q1(w, `select public.delete_firm('Firm A')`),
  document_is_owner_only: (w) => q1(w, `select public.document_is_owner_only('filed', null, 'essay', null) v`),
  document_is_readable: (w) => q1(w, `select public.document_is_readable($1) v`, [seeded.documents.id]),
  document_type_is_open: (w) => q1(w, `select public.document_type_is_open($1) v`, [seeded.document_types.id]),
  edit_agent_proposal: (w) => q1(w, `select public.edit_agent_proposal($1, '{"body": "Edited."}'::jsonb) v`, [seeded.agent_proposals.id]),
  // One document system (20261215000026).
  move_document: (w) => q1(w, `select public.move_document($1, (select t.id from public.document_types t where t.firm_id = $2 and t.scope = 'student' and t.archived_at is null and t.sensitivity = 'standard' and t.id is distinct from (select d.type_id from public.documents d where d.id = $1) order by t.position limit 1))`, [seeded.documents.id, firm]),
  document_is_others_mine: (w) => q1(w, `select public.document_is_others_mine('firm', null) v`),
  file_link: (w) => q1(w, `select public.file_link($1, (select t.id from public.document_types t where t.firm_id = $2 and t.scope = 'student' and t.archived_at is null order by t.position limit 1), 'A Google file')`, [LIVE_ROW, firm], (tx) =>
    tx.query(`insert into public.documents (id, firm_id, student_id, name, kind, category, added_by, source, drive_file_id, drive_url, mime_type, file_status, uploaded_by_kind) values ($1, $2, $3, 'A Google file', 'other', 'other', 'counselor', 'google_drive', 'g-access', 'https://docs.google.com/document/d/g-access', 'application/vnd.google-apps.document', 'suggested', 'counselor')`, [LIVE_ROW, firm, seeded.students.id]),
  ),
  set_document_library: (w) => q1(w, `select public.set_document_library($1, 'firm')`, [LIBRARY_ROW], (tx) =>
    tx.query(`insert into public.documents (id, firm_id, name, kind, category, added_by, url, library, uploaded_by_user) values ($1, $2, 'A link of my own', 'other', 'other', 'counselor', 'https://example.com', 'mine', $3)`, [LIBRARY_ROW, firm, w.user ?? null]),
  ),
  file_document: (w) => q1(w, `select public.file_document($1, $2, 'A title', $3, null, 'approved')`, [seeded.documents.id, seeded.document_types.id, seeded.students.id], (tx) => tx.query(`update public.documents set storage_path = $1 || '/' || $2 || '/' || id || '/file.pdf', file_status = 'suggested' where id = $3`, [firm, seeded.students.id, seeded.documents.id])),
  invite_counselor: (w) => q1(w, `select public.invite_counselor('new-colleague@firm.example', $1, null)`, [hex64()]),
  invite_student: (w) => q1(w, `select public.invite_student($1, 'kid-a@family.example', $2, 'guardian-v1', null)`, [seeded.students.id, hex64()], async (tx) => {
    await tx.query(`delete from public.student_accounts where firm_id = $1`, [firm])
    await tx.query(`delete from public.invitations where firm_id = $1`, [firm])
  }),
  is_firm_member: (w) => q1(w, `select public.is_firm_member($1) v`, [firm]),
  is_firm_owner: (w) => q1(w, `select public.is_firm_owner($1) v`, [firm]),
  leave_firm: (w) => q1(w, `select public.leave_firm()`),
  log_meeting_drafts_ready: (w) => q1(w, `select public.log_meeting_drafts_ready($1)`, [seeded.meetings.id]),
  mark_reply_seen: (w) => q1(w, `select public.mark_reply_seen($1)`, [seeded.inbound_messages.id]),
  member_removal_summary: (w) => q1(w, `select public.member_removal_summary($1)`, [counselor]),
  owner_only_file_count: (w) => q1(w, `select public.owner_only_file_count($1) v`, [firm]),
  path_uuid: (w) => q1(w, `select public.path_uuid('a/b', 1) v`),
  queue_message: (w) => q1(w, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: seeded.students.id, toKind: 'student', toName: 'Someone', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hello.' })]),
  record_export: (w) => q1(w, `select public.record_export(null)`),
  record_touches: (w) => q1(w, `select public.record_touches($1::jsonb) v`, [JSON.stringify([{ student_id: seeded.students.id, day: today, kind: 'opened' }])]),
  remove_member: (w) => q1(w, `select public.remove_member($1)`, [counselor]),
  rename_self: (w) => q1(w, `select public.rename_self('A new name')`),
  revoke_invitation: (w) => q1(w, `select public.revoke_invitation($1)`, [seeded.invitations.id]),
  save_changes: (w) => q1(w, `select public.save_changes($1, '{}'::jsonb, '[]'::jsonb) v`, [firm]),
  add_essay_version_rich: (w) => q1(w, `select public.add_essay_version_rich(null, $1, 'A new text.', '{"blocks":[]}'::jsonb, 3, 'counselor', (select current_version_id from public.documents where id = $1)) v`, [seeded.documents.id]),
  name_essay_version: (w) => q1(w, `select coalesce(public.name_essay_version($1, 'Sent to the counselor'), 'named') v`, [seeded.essay_versions.id]),
  mark_essay_seen: (w) => q1(w, `select public.mark_essay_seen($1, null) v`, [seeded.documents.id]),
  mark_student_messages_read: (w) => q1(w, `select public.mark_student_messages_read($1) v`, [seeded.students.id]),
  set_document_shared: (w) => q1(w, `select public.set_document_shared($1, true) v`, [seeded.documents.id]),
  set_essay_comment_resolved: (w) => q1(w, `select public.set_essay_comment_resolved($1, true) v`, [seeded.essay_comments.id]),
  set_member_role: (w) => q1(w, `select public.set_member_role($1, 'owner')`, [counselor]),
  set_recording_consent: (w) => q1(w, `select public.set_recording_consent($1, 'written', null, false, 'student_adult', null) v`, [seeded.students.id]),
  set_student_account_disabled: (w) => q1(w, `select public.set_student_account_disabled($1, true)`, [seeded.students.id]),
  stored_file_is_readable: (w) => q1(w, `select public.stored_file_is_readable($1, $2) v`, [firm, seeded.documents.id]),
  student_grade: (w) => q1(w, `select public.student_grade(2027, current_date) v`),
  // Billing (20261215000024). Each call is set up so it does what it is for; a counselor's entry is their own.
  sync_meeting_entries: (w) => q1(w, `select public.sync_meeting_entries() v`),
  // Yesterday wherever the firm is, so the event is inside the last 14 days.
  suggest_calendar_entries: (w) => q1(w, `select public.suggest_calendar_entries(jsonb_build_array(jsonb_build_object('eventId', 'access-event', 'studentId', $1::text, 'parent', false, 'date', ((now() at time zone 'America/Los_Angeles')::date - 1)::text, 'startTime', '10:00', 'minutes', 30))) v`, [seeded.students.id]),
  billing_overview: (w) => q1(w, `select public.billing_overview() v`),
  confirm_time_entries: (w) => q1(w, `select public.confirm_time_entries($1::jsonb) v`, [JSON.stringify([{ id: seeded.time_entries.id, minutes: 30 }])], (tx) => tx.query(`update public.time_entries set counselor_id = coalesce($1::uuid, counselor_id), state = 'to_confirm' where id = $2`, [w.user ?? null, seeded.time_entries.id])),
  confirm_meeting_entry: (w) => q1(w, `select public.confirm_meeting_entry($1, 45) v`, [seeded.meetings.id]),
  skip_time_entry: (w) => q1(w, `select public.skip_time_entry($1) v`, [seeded.time_entries.id], (tx) => tx.query(`update public.time_entries set counselor_id = coalesce($1::uuid, counselor_id), state = 'to_confirm' where id = $2`, [w.user ?? null, seeded.time_entries.id])),
  // A day that has come wherever the firm is.
  log_time: (w) => q1(w, `select public.log_time($1::jsonb) v`, [JSON.stringify({ studentId: seeded.students.id, serviceId: seeded.billing_services.id, date: '2026-01-05', minutes: 30, note: 'Logged.' })]),
  billing_template_payments_ok_: (w) => q1(w, `select public.billing_template_payments_ok_('[{"on": "start", "cents": 100}]'::jsonb) v`),
  billing_plan_payments_ok_: (w) => q1(w, `select public.billing_plan_payments_ok_('[{"due": "2026-12-15", "cents": 100}]'::jsonb) v`),
  save_student_plan: (w) => q1(w, `select public.save_student_plan($1::jsonb) v`, [JSON.stringify({ studentId: seeded.students.id, kind: 'fixed', name: 'A plan', periodStart: '2026-01-05', priceCents: 300000, payments: [{ due: '2026-02-01', cents: 300000 }] })]),
  edit_time_entry: (w) => q1(w, `select public.edit_time_entry($1, '{"note": "Changed."}'::jsonb, '2999-01-01') v`, [seeded.time_entries.id], (tx) => tx.query(`update public.time_entries set counselor_id = coalesce($1::uuid, counselor_id), state = 'confirmed' where id = $2`, [w.user ?? null, seeded.time_entries.id])),
  draft_invoice: (w) => q1(w, `select public.draft_invoice($1, 'hours:' || to_char(date_trunc('month', (now() at time zone 'America/Los_Angeles')) - interval '1 day', 'YYYY-MM')) v`, [seeded.student_plans.id], async (tx) => {
    await tx.query(`delete from public.invoice_lines where time_entry_id = $1`, [seeded.time_entries.id])
    await tx.query(`update public.student_plans set kind = 'hourly', active = true, period_start = '2000-01-01', student_id = $2 where id = $1`, [seeded.student_plans.id, seeded.time_entries.student_id])
    await tx.query(`update public.time_entries set state = 'confirmed', billable = true, date = date_trunc('month', (now() at time zone 'America/Los_Angeles'))::date - 1 where id = $1`, [seeded.time_entries.id])
    await tx.query(`update public.time_entry_amounts set rate_cents = 18000 where entry_id = $1`, [seeded.time_entries.id])
  }),
  save_invoice_draft: (w) => q1(w, `select public.save_invoice_draft($1, '[{"label": "A line", "cents": 100}]'::jsonb, null, '2999-01-01') v`, [seeded.invoices.id], async (tx) => {
    // A draft with no payment on it.
    await tx.query(`delete from public.payments where invoice_id = $1`, [seeded.invoices.id])
    await tx.query(`update public.invoices set status = 'draft' where id = $1`, [seeded.invoices.id])
  }),
  delete_invoice_draft: (w) => q1(w, `select public.delete_invoice_draft($1) v`, [seeded.invoices.id], async (tx) => {
    // A draft with no payment on it.
    await tx.query(`delete from public.payments where invoice_id = $1`, [seeded.invoices.id])
    await tx.query(`update public.invoices set status = 'draft' where id = $1`, [seeded.invoices.id])
  }),
  approve_invoice: (w) => q1(w, `select public.approve_invoice($1, $2::jsonb, '2999-01-01') v`, [seeded.invoices.id, JSON.stringify({ toName: 'A parent', channel: 'email', language: 'en', body: 'Invoice {number}: {{invoice_link}}' })], async (tx) => {
    await tx.query(`update public.invoices set status = 'draft', payer_parent_id = $2 where id = $1`, [seeded.invoices.id, seeded.parents.id])
    // An invoice goes by email only, so the payer has an address.
    await tx.query(`update public.parents set email = 'payer-a@family.example' where id = $1`, [seeded.parents.id])
  }),
  void_invoice: (w) => q1(w, `select public.void_invoice($1) v`, [seeded.invoices.id], async (tx) => {
    await tx.query(`delete from public.payments where invoice_id = $1`, [seeded.invoices.id])
    await tx.query(`update public.invoices set status = 'approved', number = 'INV-0001' where id = $1`, [seeded.invoices.id])
  }),
  record_payment: (w) => q1(w, `select public.record_payment($1, $2::jsonb) v`, [seeded.invoices.id, JSON.stringify({ cents: 1, paidOn: today, method: 'zelle' })], async (tx) => {
    await tx.query(`delete from public.payments where invoice_id = $1`, [seeded.invoices.id])
    await tx.query(`update public.invoices set status = 'approved', number = 'INV-0001' where id = $1`, [seeded.invoices.id])
    // Its email has gone.
    await tx.query(`update public.outbox set status = 'sent' where id = $1`, [seeded.invoices.outbox_id])
  }),
  revoke_invoice_link: (w) => q1(w, `select public.revoke_invoice_link($1) v`, [seeded.invoices.id]),
  transcript_ai_units_week: (w) => q1(w, `select public.transcript_ai_units_week($1) v`, [firm]),
  // Meeting history and promises (20261215000025). A meeting with no counselor yet; an unlinked promise to mark done.
  claim_meeting: (w) => q1(w, `select public.claim_meeting($1) v`, [seeded.meetings.id], (tx) => tx.query(`update public.meetings set counselor_id = null where id = $1`, [seeded.meetings.id])),
  set_promise_status: (w) => q1(w, `select public.set_promise_status($1, 'done') v`, [seeded.meeting_promises.id], (tx) => tx.query(`update public.meeting_promises set task_id = null where id = $1`, [seeded.meeting_promises.id])),
  link_promise: (w) => q1(w, `select public.link_promise($1, $2, 'confirmed') v`, [seeded.meeting_promises.id, seeded.tasks.id]),
  unlink_promise: (w) => q1(w, `select public.unlink_promise($1) v`, [seeded.meeting_promises.id]),
}
/** "refused" also covers a call that runs and changes nothing (answers false, or no row). */
const nothing = (o: Outcome<unknown>) => !o.ok || o.value === undefined || o.value === null || (typeof o.value === 'object' && Object.values(o.value as object).every((v) => v === false || v === null || v === 0))

for (const f of functions) {
  const entry = access.functions[f]
  if (!entry) continue
  const exec = { authenticated: await privilege('authenticated', f), anon: await privilege('anon', f), service: await privilege('service_role', f) }
  if (entry.owner === 'server') {
    check(`${f}: only the server may call it`, exec.service && !exec.authenticated && !exec.anon, JSON.stringify(exec))
    continue
  }
  if (entry.owner === 'internal') {
    check(`${f}: only the database calls it`, !exec.authenticated && !exec.anon, JSON.stringify(exec))
    continue
  }
  check(`${f}: someone not signed in cannot call it`, !exec.anon)
  const call = CALL[f]
  if (!call) {
    check(`${f}: has a call to try each cell with`, false)
    continue
  }
  for (const role of ROLES) {
    const want = entry[role]
    const who = W[role]
    if (want === 'conditional') continue // below, with its rule
    const o = await call(who)
    const label = `${f} as ${who.name}: ${want}`
    if (want === 'allowed') check(label, o.ok, o.ok ? '' : `${o.code} ${o.message}`.slice(0, 160))
    else if (want === 'harmless') check(label, o.ok, o.ok ? '' : `${o.code} ${o.message}`.slice(0, 160))
    else if (want === 'refused' || want === 'none') check(label, nothing(o), o.ok ? JSON.stringify(o.value).slice(0, 120) : '')
    else check(`${label}: a value this check knows`, false)
  }
  // Harmless answers say nothing about a firm the caller is not in.
  if (['is_firm_member', 'is_firm_owner', 'document_is_readable', 'document_type_is_open', 'stored_file_is_readable'].includes(f)) {
    const o = await call(W.student_account)
    check(`${f} answers false for a student’s own sign-in`, o.ok && Object.values((o.value ?? {}) as object)[0] === false, o.ok ? JSON.stringify(o.value) : o.message)
  }
}

// ── The conditional cells and the owner-only rules ──────────────────────────

const RULES: Record<string, () => Promise<{ name: string; pass: boolean; detail?: string }[]>> = {
  last_owner_cannot_leave: async () => {
    const alone = await q1(W.owner, `select public.leave_firm()`)
    const second = await person(`second-owner-${randomUUID()}@firm.example`)
    const withAnother = await q1(W.owner, `select public.leave_firm()`, [], (tx) => tx.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'owner', 'Second owner')`, [firm, second]))
    return [
      { name: 'leave_firm: the only owner cannot leave', pass: !alone.ok },
      { name: 'leave_firm: an owner may leave while another owner remains', pass: withAnother.ok, detail: withAnother.ok ? '' : withAnother.message },
    ]
  },
  comment_resolved_by_author_or_owner: async () => {
    // The seeded comment is the owner's.
    const others = await q1(W.counselor, `select public.set_essay_comment_resolved($1, true) v`, [seeded.essay_comments.id])
    const own = await q1(W.counselor, `select public.set_essay_comment_resolved($1, true) v`, [seeded.essay_comments.id], (tx) => tx.query(`update public.essay_comments set author_user = $1 where id = $2`, [counselor, seeded.essay_comments.id]))
    const students = await q1(W.counselor, `select public.set_essay_comment_resolved($1, true) v`, [seeded.essay_comments.id], (tx) => tx.query(`update public.essay_comments set author_user = null, kind = 'student', author_student_id = student_id where id = $1`, [seeded.essay_comments.id]))
    return [
      { name: 'set_essay_comment_resolved: a counselor may not resolve another member’s comment', pass: !others.ok },
      { name: 'set_essay_comment_resolved: a counselor may resolve their own', pass: own.ok, detail: own.ok ? '' : own.message },
      { name: 'set_essay_comment_resolved: a counselor may resolve a student’s', pass: students.ok, detail: students.ok ? '' : students.message },
    ]
  },
  counselor_revokes_student_invitations_only: async () => {
    const studentInvite = await q1(W.counselor, `select public.revoke_invitation($1)`, [seeded.invitations.id])
    const counselorInvite = await q1(W.counselor, `select public.revoke_invitation($1)`, [seeded.invitations.id], (tx) => tx.query(`update public.invitations set kind = 'counselor', student_id = null where id = $1`, [seeded.invitations.id]))
    return [
      { name: 'revoke_invitation: a counselor may revoke a student’s invitation', pass: studentInvite.ok, detail: studentInvite.ok ? '' : studentInvite.message },
      { name: 'revoke_invitation: a counselor may not revoke a counselor’s', pass: !counselorInvite.ok },
    ]
  },
  clear_caseload_owner_only: async () => {
    const byOwner = await q1(W.owner, `select public.apply_changes($1, '{"clear": true}'::jsonb)`, [firm])
    const byCounselor = await q1(W.counselor, `select public.apply_changes($1, '{"clear": true}'::jsonb)`, [firm])
    const deleteByCounselor = await q1(W.counselor, `select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ delete: { students: [seeded.students.id] } })])
    return [
      { name: 'clearing the caseload: an owner may', pass: byOwner.ok, detail: byOwner.ok ? '' : byOwner.message },
      { name: 'clearing the caseload: a counselor is refused by the database', pass: !byCounselor.ok },
      { name: 'deleting a student through apply_changes: a counselor is refused by the database', pass: !deleteByCounselor.ok },
    ]
  },
  automatic_rule_owner_only: async () => {
    const id = seeded.reminder_rules
    const pkw = ident('reminder_rules', id)
    const byOwner = await act(W.owner, (tx) => tx.query(`update public.reminder_rules set mode = 'automatic' where ${pkw.where}`, pkw.params))
    const byCounselor = await act(W.counselor, (tx) => tx.query(`update public.reminder_rules set mode = 'automatic' where ${pkw.where}`, pkw.params))
    return [
      { name: 'a rule stored as automatic: an owner may', pass: went(byOwner), detail: why(byOwner) },
      { name: 'a rule stored as automatic: a counselor is refused by the database', pass: !went(byCounselor), detail: why(byCounselor) },
    ]
  },
  automatic_outbox_owner_only: async () => {
    const payload = JSON.stringify({ studentId: seeded.students.id, toKind: 'student', toName: 'Someone', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hello.', trigger: 'automatic', dedupeKey: `key-${randomUUID()}` })
    const byOwner = await q1(W.owner, `select public.queue_message($1::jsonb)`, [payload])
    const byCounselor = await q1(W.counselor, `select public.queue_message($1::jsonb)`, [payload])
    return [
      { name: 'a message queued as automatic: an owner may', pass: byOwner.ok, detail: byOwner.ok ? '' : byOwner.message },
      { name: 'a message queued as automatic: a counselor is refused by the database', pass: !byCounselor.ok },
    ]
  },
}
RULES.delete_firm_last_member_only = async () => {
  // A firm of one, made and deleted inside a transaction that is rolled back.
  const lone = await person(`lone-owner-${randomUUID()}@firm.example`)
  const sole: Who = { role: 'owner', name: 'the owner and only member of a firm', user: lone }
  const makeFirm = (tx: Db) => tx.query(`select public.create_firm('Lone firm', 'Lone owner')`)
  const deleted = await act(sole, async (tx) => (await tx.query(`select public.delete_firm('Lone firm')`)).rows, makeFirm)
  const wrongName = await act(sole, async (tx) => (await tx.query(`select public.delete_firm('Another name')`)).rows, makeFirm)
  const withOthers = await q1(W.owner, `select public.delete_firm('Firm A')`)
  return [
    { name: 'delete_firm: an owner who is the firm’s last member may, after typing its name', pass: deleted.ok, detail: deleted.ok ? '' : deleted.message },
    { name: 'delete_firm: the wrong name is refused', pass: !wrongName.ok },
    { name: 'delete_firm: an owner whose firm has other members is refused', pass: !withOthers.ok },
  ]
}
const passedRules = new Set<string>()
for (const [name, rule] of Object.entries(RULES)) {
  const results = await rule()
  for (const r of results) check(r.name, r.pass, r.detail)
  if (results.every((r) => r.pass)) passedRules.add(name)
}
for (const [f, entry] of Object.entries(access.functions)) {
  if (ROLES.some((r) => entry[r] === 'conditional')) check(`${f}: its conditional cell names a rule this check runs`, Boolean(entry.rule && RULES[entry.rule]), entry.rule ?? 'no rule')
}

// ── A member who has been removed ───────────────────────────────────────────

{
  // The counselor is removed; their sign-in is still valid. Nothing of the firm is theirs any more.
  const removedReads: string[] = []
  const firmTables = tables.filter((t) => has(t, 'firm_id') && !GLOBAL.has(t))
  for (const t of firmTables) {
    const o = await act(W.counselor, (tx) => tx.query(`select 1 from public.${t} where firm_id = $1`, [firm]), (tx) => tx.query(`select public.end_membership_($1, $2, $3)`, [firm, counselor, owner]))
    if (o.ok && o.value.rows.length > 0) removedReads.push(t)
  }
  check('a removed member, still signed in, reads nothing of the firm from any table', removedReads.length === 0, removedReads.join(', '))
  const member = await q1<{ v: boolean }>(W.counselor, `select public.is_firm_member($1) v`, [firm], (tx) => tx.query(`select public.end_membership_($1, $2, $3)`, [firm, counselor, owner]))
  check('…and is no longer a member the moment they are removed', member.ok && member.value?.v === false)
  const write = await act(W.counselor, (tx) => tx.query(`update public.students set city = 'Elsewhere' where id = $1`, [seeded.students.id]), (tx) => tx.query(`select public.end_membership_($1, $2, $3)`, [firm, counselor, owner]))
  check('…and can change nothing', !went(write), why(write))
  const queue = await q1(W.counselor, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: seeded.students.id, toKind: 'student', toName: 'Someone', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hello.' })], (tx) => tx.query(`select public.end_membership_($1, $2, $3)`, [firm, counselor, owner]))
  check('…and can queue no message', !queue.ok)
}

// ── Invitations ─────────────────────────────────────────────────────────────

{
  const cols = (columns.invitations ?? []).map((c) => c.name)
  check('an invitation keeps only the hash of its secret, never the secret', cols.includes('token_hash') && !cols.some((c) => /^(token|secret|code)$/.test(c)))
  const hidden = await act(W.owner, (tx) => tx.query(`select token_hash from public.invitations`))
  check('…and no member can read that hash', !hidden.ok)
  // The rest (expiry, single use, bound to the confirmed address, useless to anyone else) is checked in scripts/test-accounts-db.ts.
  const accountsDb = readFileSync(new URL('./test-accounts-db.ts', import.meta.url), 'utf8')
  for (const rule of ['an invitation expires in 7 days', 'a person with another address is refused', 'an unconfirmed address is refused', 'the second of two accepts is refused: an invitation is used once', 'unknown, expired, revoked and used give one answer', 'a signed-in person cannot call the accept function themselves', 'a person who already belongs to a firm cannot join another']) {
    check(`invitations: "${rule}" is checked in test-accounts-db.ts`, accountsDb.includes(rule))
  }
}

await db.close()

// ════════════════════════════════════════════════════════════════════════════
// The routes
// ════════════════════════════════════════════════════════════════════════════

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.ANTHROPIC_API_KEY = 'test-key-never-used'
process.env.GOOGLE_CLIENT_ID = 'access-client'
process.env.GOOGLE_CLIENT_SECRET = 'access-secret'
process.env.GOOGLE_TOKEN_KEY = 'ab'.repeat(32)
process.env.TRANSPORT = 'log'
process.env.ALLOW_LOG_TRANSPORT = 'true'
for (const name of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VERCEL', 'NODE_ENV', 'GOOGLE_FAKE', 'SEND_ALLOWLIST']) delete process.env[name]

const fake = fakeSupabase()
fake.firmScope.on = true
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch
for (const method of ['warn', 'error', 'info', 'log'] as const) {
  if (method === 'log') continue
  console[method] = () => undefined
}

const F = { firm: 'cccccccc-0000-4000-8000-000000000001', owner: 'cccccccc-0000-4000-8000-0000000000a1', counselor: 'cccccccc-0000-4000-8000-0000000000a2', studentUser: 'cccccccc-0000-4000-8000-0000000000a3', student: 'cccccccc-0000-4000-8000-0000000000a4', task: 'cccccccc-0000-4000-8000-0000000000a5', doc: 'cccccccc-0000-4000-8000-0000000000a6', invitation: 'cccccccc-0000-4000-8000-0000000000a7', proposal: 'cccccccc-0000-4000-8000-0000000000a8' }
const linkToken = randomBytes(32).toString('base64url')
const seedRows: [string, Record<string, unknown>][] = [
  ['firms', { id: F.firm, name: 'Lantern Row Counseling' }],
  ['firm_members', { id: 'm1', firm_id: F.firm, user_id: F.owner, role: 'owner', display_name: 'Rowan Hale', created_at: '2026-09-01T00:00:00.000Z' }],
  ['firm_members', { id: 'm2', firm_id: F.firm, user_id: F.counselor, role: 'counselor', display_name: 'Jules Park', created_at: '2026-09-02T00:00:00.000Z' }],
  ['students', { id: F.student, firm_id: F.firm, first_name: 'Tessa', last_name: 'Wren', grad_year: 2027, archived: false, seq: 1 }],
  ['tasks', { id: F.task, firm_id: F.firm, student_id: F.student, title: 'Draft the activities list', owner: 'student', status: 'todo', category: 'application', attachments: [] }],
  ['student_accounts', { user_id: F.studentUser, firm_id: F.firm, student_id: F.student, invitation_id: null, disabled_at: null }],
  ['student_links', { id: 'cccccccc-0000-4000-8000-0000000000b1', firm_id: F.firm, student_id: F.student, token_hash: createHash('sha256').update(linkToken).digest('hex'), revoked_at: null, expires_at: '2099-01-01T00:00:00.000Z' }],
  ['invitations', { id: F.invitation, firm_id: F.firm, kind: 'student', email: 'tessa.wren@family.example', student_id: F.student, token_hash: 'x'.repeat(64), created_at: '2026-11-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', accepted_at: null, revoked_at: null }],
]
// The student platform's rows: an essay shared with the student, with a version and a counselor's comment, and a shared file.
const P = { version: 'cccccccc-0000-4000-8000-0000000000c1', comment: 'cccccccc-0000-4000-8000-0000000000c2', file: 'cccccccc-0000-4000-8000-0000000000c3', story: 'cccccccc-0000-4000-8000-0000000000c4', ownStory: 'cccccccc-0000-4000-8000-0000000000c5' }
const sharedPath = `${F.firm}/${F.student}/${P.file}/plan.pdf`
fake.objects.set(`documents/${sharedPath}`, new Uint8Array([37, 80, 68, 70]))
seedRows.push(
  ['documents', { id: F.doc, firm_id: F.firm, student_id: F.student, kind: 'essay', name: 'Personal statement', category: 'essay', added_by: 'counselor', added_on: '2026-11-01', type_id: null, current_version_id: P.version, shared_with_student: true, storage_path: null }],
  ['essay_versions', { id: P.version, firm_id: F.firm, student_id: F.student, document_id: F.doc, body: 'The first line.', word_count: 3, source: 'counselor', author_user: F.owner, author_student_id: null }],
  ['essay_comments', { id: P.comment, firm_id: F.firm, student_id: F.student, document_id: F.doc, version_id: P.version, start_offset: 0, end_offset: 3, quote: 'The', body: 'Why this?', kind: 'counselor', author_user: F.counselor, author_student_id: null, resolved_at: null }],
  ['documents', { id: P.file, firm_id: F.firm, student_id: F.student, kind: 'file', name: 'plan.pdf', title: 'Plan', original_filename: 'plan.pdf', category: 'application', added_by: 'counselor', added_on: '2026-11-01', type_id: null, storage_path: sharedPath, mime_type: 'application/pdf', file_status: 'filed', uploaded_by_kind: 'counselor', shared_with_student: true }],
)
seedRows.push(
  ['student_stories', { id: P.story, firm_id: F.firm, student_id: F.student, title: 'The repair stall', body: 'Saturdays, mostly sweeping.', body_rich: null, source: 'counselor', meeting_id: null, status: 'kept', student_can_see: true, author_user: F.counselor, author_student_id: null }],
  ['student_stories', { id: P.ownStory, firm_id: F.firm, student_id: F.student, title: 'The first radio', body: 'It was not mine.', body_rich: null, source: 'student', meeting_id: null, status: 'kept', student_can_see: true, author_user: null, author_student_id: F.student }],
)
for (const [table, row] of seedRows) fake.table(table).push({ seq: 1, created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z', ...row })
/** The three sign-ins, put back before every request: a request that is let through may change them (a student deleting their own sign-in). */
function reseat(): void {
  fake.users.set('owner-token', F.owner)
  fake.users.set('counselor-token', F.counselor)
  fake.users.set('student-token', F.studentUser)
  fake.people.set(F.owner, { email: 'rowan@lantern.example', confirmed: true })
  fake.people.set(F.counselor, { email: 'jules@lantern.example', confirmed: true })
  fake.people.set(F.studentUser, { email: 'tessa@family.example', confirmed: true })
  if (!fake.table('student_accounts').some((r) => r.user_id === F.studentUser)) fake.table('student_accounts').push({ user_id: F.studentUser, firm_id: F.firm, student_id: F.student, invitation_id: null, disabled_at: null })
}
reseat()

const api: Record<string, Record<string, (r: Request) => Promise<Response>>> = {}
const apiFiles = readdirSync(new URL('../api/', import.meta.url)).filter((f) => f.endsWith('.ts'))
for (const f of apiFiles) api[f.replace(/\.ts$/, '')] = (await import(`../api/${f.replace(/\.ts$/, '.js')}`)) as Record<string, (r: Request) => Promise<Response>>

// ── Every route action in the code is in the table, and the other way ───────

/** The actions a route file answers, read from its source. */
function actionsOf(file: string): string[] {
  const src = readFileSync(new URL(`../api/${file}.ts`, import.meta.url), 'utf8')
  const methods = [...src.matchAll(/export const (GET|POST)\b/g)].map((m) => m[1])
  const block = (name: string) => {
    const start = src.search(new RegExp(`const ${name}\\b[^\\n]*= \\{\\s*$`, 'm'))
    if (start < 0) return []
    const body = src.slice(start, src.indexOf('\n}', start))
    return [...body.matchAll(/^ {2}([a-z_]+): /gm)].map((m) => m[1])
  }
  const out: string[] = []
  for (const method of methods) {
    if (file === 'account' && method === 'POST') {
      const shared = readFileSync(new URL('../shared/account.ts', import.meta.url), 'utf8')
      out.push(...[...shared.matchAll(/action: z\.literal\('([a-z_]+)'\)/g)].map((m) => `POST /api/account ${m[1]}`))
    } else if ((file === 'colleges' || file === 'documents') && method === 'POST') out.push(...block('BODIES').map((a) => `POST /api/${file} ${a}`))
    else if (file === 'google' && method === 'POST') out.push(...block('ACTIONS').map((a) => `POST /api/google ${a}`))
    else if (file === 'zoom' && method === 'POST') out.push(...block('ACTIONS').map((a) => `POST /api/zoom ${a}`))
    else if (file === 'student' && method === 'POST')
      out.push(
        'POST /api/student',
        ...block('PLATFORM').map((a) => `POST /api/student ${a}`),
        ...(src.includes('z.literal(INVOICE_ACTION)') ? [`POST /api/student ${INVOICE_ACTION}`] : []),
        ...(src.includes('action === EARLY_ACCESS_ACTION') ? [`POST /api/student ${EARLY_ACCESS_ACTION}`] : []),
      )
    else if (file === 'phone' && method === 'POST') out.push(...block('COUNSELOR').map((a) => `POST /api/phone ${a}`), ...['pair', 'claim', 'report'].filter((a) => src.includes(`'${a}'`)).map((a) => `POST /api/phone ${a}`))
    else {
      out.push(`${method} /api/${file}`)
      if (file === 'agent' && method === 'GET' && /progress/.test(src)) out.push('GET /api/agent progress')
    }
  }
  return out
}
{
  const inCode = apiFiles.flatMap((f) => actionsOf(f.replace(/\.ts$/, '')))
  check('every route file’s actions could be read from its source', apiFiles.every((f) => actionsOf(f.replace(/\.ts$/, '')).length > 0))
  const notInDoc = inCode.filter((r) => !access.routes[r])
  const gone = Object.keys(access.routes).filter((r) => !inCode.includes(r))
  check('every route action in api/ is in docs/access.json', notInDoc.length === 0, notInDoc.join(', '))
  check('…and every route in docs/access.json still exists', gone.length === 0, gone.join(', '))
}

// ── Each route cell, sent as each of the five ───────────────────────────────

let n = 0
/** The body that names this action, with ids of the firm's own rows, valid where the route checks the body before the caller. */
const BODY: Record<string, Record<string, unknown>> = {
  'POST /api/account preview': { action: 'preview', secret: 'Z'.repeat(43) },
  'POST /api/account accept': { action: 'accept', secret: 'Z'.repeat(43) },
  'POST /api/account delete_my_signin': { action: 'delete_my_signin' },
  'POST /api/account firm': { action: 'firm' },
  'POST /api/account invite_counselor': { action: 'invite_counselor', email: 'another@lantern.example' },
  'POST /api/account new_link': { action: 'new_link', invitationId: F.invitation },
  'POST /api/account revoke_invitation': { action: 'revoke_invitation', invitationId: F.invitation },
  'POST /api/account set_role': { action: 'set_role', userId: F.counselor, role: 'owner' },
  'POST /api/account removal_summary': { action: 'removal_summary', userId: F.counselor },
  'POST /api/account remove_member': { action: 'remove_member', userId: F.counselor },
  'POST /api/account leave': { action: 'leave' },
  'POST /api/account invite_student': { action: 'invite_student', studentId: F.student, email: 'tessa2@family.example', guardianKnows: true },
  'POST /api/account student_signin': { action: 'student_signin', studentId: F.student },
  'POST /api/account set_student_signin': { action: 'set_student_signin', studentId: F.student, on: true },
  // A name that does not match, so nothing is deleted: the cell is only whether the route lets the caller that far.
  'POST /api/account delete_account': { action: 'delete_account', confirm: 'Not my name' },
  'POST /api/account delete_firm': { action: 'delete_firm', confirm: 'Not the firm' },
  'POST /api/student essay_get': { action: 'essay_get', essayId: F.doc },
  // The first role through saves; the next is told a newer version was saved (409), which is past the route's check too.
  'POST /api/student essay_save': { action: 'essay_save', essayId: F.doc, body: 'The first line, again.', baseVersionId: P.version },
  'POST /api/student essay_comment': { action: 'essay_comment', essayId: F.doc, versionId: P.version, start: 0, end: 3, quote: 'The', body: 'Because.' },
  'POST /api/student essay_reply': { action: 'essay_reply', essayId: F.doc, commentId: P.comment, body: 'Because.' },
  'POST /api/student essay_seen': { action: 'essay_seen', essayId: F.doc, versionId: null },
  'POST /api/student essay_thread_since': { action: 'essay_thread_since', essayId: F.doc, since: '2026-01-01T00:00:00.000Z' },
  'POST /api/student file_open': { action: 'file_open', documentId: P.file },
  'POST /api/student message_send': { action: 'message_send', body: 'Hello.' },
  'POST /api/documents stories_list': { action: 'stories_list', studentId: F.student },
  'POST /api/documents story_get': { action: 'story_get', storyId: P.story },
  'POST /api/documents story_add': { action: 'story_add', studentId: F.student, title: 'A new story' },
  'POST /api/documents story_edit': { action: 'story_edit', storyId: P.story, title: 'The repair stall' },
  'POST /api/documents story_keep': { action: 'story_keep', storyId: P.story },
  // A story that does not exist: dropping it removes nothing; the cell is only whether the route lets the caller that far.
  'POST /api/documents story_drop': { action: 'story_drop', storyId: 'cccccccc-0000-4000-8000-0000000000cf' },
  'POST /api/documents story_show': { action: 'story_show', storyId: P.story, studentCanSee: true },
  'POST /api/documents plan_get': { action: 'plan_get', documentId: F.doc },
  'POST /api/documents plan_save': { action: 'plan_save', documentId: F.doc, page: { blocks: [{ type: 'paragraph', id: 'a1', style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [{ text: 'What this essay is for.' }] }] } },
  // An essay with no plan page and a point that does not exist: nothing is built or changed; the cell is only whether the route lets the caller that far.
  'POST /api/documents plan_build': { action: 'plan_build', documentId: F.doc },
  'POST /api/documents plan_refresh': { action: 'plan_refresh', documentId: F.doc },
  'POST /api/documents point_add': { action: 'point_add', documentId: F.doc, text: 'The repair stall' },
  'POST /api/documents point_edit': { action: 'point_edit', pointId: 'cccccccc-0000-4000-8000-0000000000cf', inDraft: true },
  'POST /api/documents point_remove': { action: 'point_remove', pointId: 'cccccccc-0000-4000-8000-0000000000cf' },
  'POST /api/documents point_order': { action: 'point_order', documentId: F.doc, ids: [] },
  'POST /api/documents step_set': { action: 'step_set', documentId: F.doc, what: 'Draft the second paragraph', whose: 'student' },
  'POST /api/documents step_done': { action: 'step_done', documentId: F.doc },
  'POST /api/documents reviews_get': { action: 'reviews_get', documentId: F.doc },
  // An essay with no text and an item that does not exist: nothing is sent or settled.
  'POST /api/documents review_send': { action: 'review_send', documentId: F.doc, items: [{ kind: 'comment', quote: 'the stall', before: '', comment: 'Say more here.' }] },
  'POST /api/documents review_settle': { action: 'review_settle', itemId: 'cccccccc-0000-4000-8000-0000000000cf', act: 'resolve' },
  'POST /api/documents essay_facts': { action: 'essay_facts', studentId: F.student },
  'POST /api/documents essay_queue': { action: 'essay_queue' },
  'POST /api/documents essay_details': { action: 'essay_details', documentId: F.doc, promptKind: 'personal_statement' },
  'POST /api/student plan_get': { action: 'plan_get', essayId: F.doc },
  'POST /api/student step_done': { action: 'step_done', essayId: F.doc },
  'POST /api/student reviews_list': { action: 'reviews_list', essayId: F.doc },
  // The first student role through saves; the next is told it saved a moment ago (429), which is past the route's check too.
  'POST /api/student plan_save': { action: 'plan_save', essayId: F.doc, page: { blocks: [{ type: 'paragraph', id: 'a1', style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [{ text: 'What this essay is for.' }] }] } },
  'POST /api/student story_add': { action: 'story_add', title: 'Something that happened' },
  'POST /api/student story_edit': { action: 'story_edit', storyId: P.ownStory, title: 'The first radio' },
  'POST /api/student links': { action: 'links', kind: 'essay', id: F.doc },
  // Invented. The hidden field is filled, so nothing is saved or sent: the cell is only whether the route lets the caller that far.
  'POST /api/student early_access': { action: 'early_access', name: 'Mira Okafor', email: 'mira@harbor-lane.example', practice: 'Harbor Lane Counseling', counselors: 'Just me', website: 'x' },
}
async function sendAs(route: string, role: Role, extraBody?: Record<string, unknown>): Promise<number> {
  reseat()
  const [method, path, action] = route.split(' ')
  const file = path.replace('/api/', '')
  const headers: Record<string, string> = { 'x-forwarded-for': `10.77.${Math.floor(n / 250)}.${n++ % 250}`, 'content-type': 'application/json' }
  if (role === 'owner') headers.authorization = 'Bearer owner-token'
  if (role === 'counselor') headers.authorization = 'Bearer counselor-token'
  if (role === 'student_account') headers.authorization = 'Bearer student-token'
  if (role === 'student_link') headers['x-student-token'] = linkToken
  const body = method === 'POST' ? JSON.stringify(extraBody ?? BODY[route] ?? (action ? { action } : file === 'student' ? { action: 'complete_task', taskId: F.task } : {})) : null
  const url = `http://localhost${path}${route === 'GET /api/agent progress' ? `?progress=${randomUUID()}` : ''}`
  const handler = api[file][method]
  const response = await handler(new Request(url, { method, headers, body }))
  const said = await response.text()
  if (process.env.SHOW_ROUTE === route) process.stdout.write(`${role} ${response.status} ${said}\n`)
  return response.status
}
// A student link's 404 is its refusal. The parent's invoice page answers 404 for a link that opens nothing, whoever asks: not a refusal of the caller.
const refusedStatus = (route: string, status: number) => status === 401 || status === 403 || (route.includes('/api/student') && !route.endsWith(` ${INVOICE_ACTION}`) && status === 404)
const routeStatus: Record<string, Partial<Record<Role, number>>> = {}
for (const [route, cells] of Object.entries(access.routes)) {
  routeStatus[route] = {}
  for (const role of ROLES) {
    const want = cells[role]
    const status = await sendAs(route, role)
    routeStatus[route][role] = status
    if (want === 'allowed') check(`${route} as ${W[role].name}: past the route’s own check`, !refusedStatus(route, status), String(status))
    else if (want === 'refused') check(`${route} as ${W[role].name}: refused`, refusedStatus(route, status), String(status))
    else check(`${route} as ${W[role].name}: a value this check knows`, false, want)
  }
  // Where the route lets a role through and the database decides, the database must refuse what the table says.
  if (cells.then?.startsWith('functions.')) {
    const f = access.functions[cells.then.slice('functions.'.length)]
    check(`${route}: the function it relies on is in the table`, Boolean(f), cells.then)
  }
}

// The owner-only rule a route enforces itself: a student's or the firm's files.
{
  const counselorStudent = await sendAs('POST /api/documents delete', 'counselor', { action: 'delete', studentId: F.student })
  const counselorFirm = await sendAs('POST /api/documents delete', 'counselor', { action: 'delete', firm: true })
  const ownerStudent = await sendAs('POST /api/documents delete', 'owner', { action: 'delete', studentId: F.student })
  check('deleting a student’s files: a counselor is refused by the server', counselorStudent === 403, String(counselorStudent))
  check('deleting all of the firm’s files: a counselor is refused by the server', counselorFirm === 403, String(counselorFirm))
  check('deleting a student’s files: the owner gets past that check', ownerStudent !== 401 && ownerStudent !== 403, String(ownerStudent))
  if (counselorStudent === 403 && counselorFirm === 403 && ownerStudent !== 403) passedRules.add('delete_files_owner_only')
}

// ── A removed member, at the routes ──────────────────────────────────────────

{
  // The counselor's sign-in still verifies; their membership row is gone.
  const members = fake.table('firm_members')
  const at = members.findIndex((m) => m.user_id === F.counselor)
  const removed = members.splice(at, 1)
  const memberRoutes = Object.entries(access.routes).filter(([, c]) => c.counselor === 'allowed' && c.student_account === 'refused').map(([r]) => r)
  const letThrough = []
  for (const route of memberRoutes) {
    const status = await sendAs(route, 'counselor')
    if (!refusedStatus(route, status)) letThrough.push(`${route} ${status}`)
  }
  check(`a removed member, still signed in, is refused by every member route at once (${memberRoutes.length})`, letThrough.length === 0, letThrough.join(', '))
  members.push(...removed)
}

// ── Every owner-only thing a screen offers is refused to a counselor by a rule here ──

for (const [key, s] of Object.entries(access.screen)) {
  const [kind, ...rest] = s.proof.split('.')
  const ref = rest.join('.')
  let pass = false
  let detail = s.proof
  if (kind === 'tables') {
    const [t, cmd] = [rest.slice(0, -1).join('.'), rest[rest.length - 1]] as [string, (typeof CMDS)[number]]
    const cell = access.tables[t]?.[cmd]
    pass = Boolean(cell) && cell.owner !== 'none' && (cell.counselor === 'none' || cell.counselor === 'firm-open')
    detail = cell ? `${cell.owner}/${cell.counselor}` : 'no such cell'
  } else if (kind === 'functions') {
    const f = access.functions[ref]
    pass = Boolean(f) && f.owner === 'allowed' && f.counselor === 'refused'
  } else if (kind === 'routes') {
    const r = access.routes[ref]
    pass = Boolean(r) && r.owner === 'allowed' && r.counselor === 'refused'
  } else if (kind === 'rule') pass = passedRules.has(ref)
  check(`owner only: ${s.what} (${key}) is refused to a counselor by ${s.proof}`, pass, detail)
}

// ── Screens offer a counselor nothing the rules above refuse ────────────────
{
  const settings = readFileSync(new URL('../src/screens/counselor/Settings.tsx', import.meta.url), 'utf8')
  const you = settings.slice(settings.indexOf('function FirmForm'), settings.indexOf('// ── Appearance'))
  check('Settings, You: a counselor sees the firm’s name, not a field the database would refuse', /owner \?[\s\S]*id="settings-firm-name"[\s\S]*: \([\s\S]*Only the firm’s owner can rename it\./.test(you))
}

console.log(failed === 0 ? `\nAll ${count} access checks passed.` : `\n${failed} of ${count} access checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
