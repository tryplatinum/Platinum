// Who can reach which rows, checked offline against every table the
// migrations make. The whole chain runs in PGlite (see scripts/pgliteChain.ts)
// and every statement runs as one person: an owner, a counselor or a student
// account of one of two firms, or someone who is not signed in.
//
//   node --import tsx scripts/test-isolation-offline.ts     (part of npm run test:notes)
//
// The tables, policies, grants and callable functions are read from the
// catalog, so a table or function added later is checked without being named
// here; one that this file cannot seed or has not covered is a failure.
// Every write attempt runs in a transaction that is rolled back, so the checks
// do not change each other's rows.

import { randomBytes, randomUUID } from 'node:crypto'
import { asService, chain, type Db } from './pgliteChain'
import { SOFT_REFS, insertRow, seedOrder, valueFor, type Column as SeedColumn, type Fk } from './seedAll'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  if (!pass || process.env.VERBOSE) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs (${applied.length} files)`, applied.length > 0)

// ── Who is calling ───────────────────────────────────────────────────────────

type Who = { name: string; user?: string }
class Rollback extends Error {}
type Outcome<T> = { ok: true; value: T } | { ok: false; code?: string; message: string }

/** Runs `work` as `who` and always rolls it back. */
async function as<T>(who: Who, work: (tx: Db) => Promise<T>): Promise<Outcome<T>> {
  let value: T | undefined
  try {
    await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who.user ?? ''])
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
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

// ── The catalog ──────────────────────────────────────────────────────────────

type Column = SeedColumn & { type: string }

const tables = (await rows<{ t: string }>(`select c.relname t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1`)).map((r) => r.t)
const columns: Record<string, Column[]> = {}
for (const r of await rows<{ t: string; c: string; dt: string; udt: string; nn: boolean; def: boolean }>(
  `select table_name t, column_name c, data_type dt, udt_name udt, is_nullable = 'NO' nn, column_default is not null def
   from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
)) (columns[r.t] ??= []).push({ name: r.c, type: r.dt, udt: r.udt, notnull: r.nn, hasDefault: r.def })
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
const checks: Record<string, string[]> = {}
for (const r of await rows<{ t: string; d: string }>(`select conrelid::regclass::text t, pg_get_constraintdef(oid) d from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`)) (checks[r.t] ??= []).push(r.d)

// References that are not foreign keys but name a row of another table (SOFT_REFS,
// scripts/seedAll.ts). Each is checked like a foreign key: it may only name a row
// of the same firm.

// Shared reference data, the same for every firm: read by any signed-in person, written by the server.
const GLOBAL = new Set(['college_directory', 'college_programs'])
const has = (t: string, c: string) => (columns[t] ?? []).some((x) => x.name === c)

// ── Two firms ────────────────────────────────────────────────────────────────

const hex64 = () => randomBytes(32).toString('hex')
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}

type Firm = { key: 'A' | 'B'; id: string; owner: string; counselor: string; studentUser: string; rows: Record<string, Record<string, unknown>> }

async function makeFirm(key: 'A' | 'B'): Promise<Firm> {
  const owner = await person(`owner-${key.toLowerCase()}@firm.example`)
  const counselor = await person(`counselor-${key.toLowerCase()}@firm.example`)
  const studentUser = await person(`student-${key.toLowerCase()}@family.example`)
  const made = await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [owner])
    await tx.exec('set local role authenticated')
    return (await tx.query<{ id: string }>(`select public.create_firm($1, $2) as id`, [`Firm ${key}`, `Owner ${key}`])).rows[0].id
  })
  await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', $3)`, [made, counselor, `Counselor ${key}`])
  return { key, id: made, owner, counselor, studentUser, rows: {} }
}

const A = await makeFirm('A')
const B = await makeFirm('B')

// ── Seeding one row of every table for each firm ─────────────────────────────

const globalRows: Record<string, Record<string, unknown>> = {}

// Columns whose generic value would be wrong for the row's meaning.
const OVERRIDES: Record<string, (f: Firm) => Record<string, unknown>> = {
  personal_notes: () => ({ approval: { by: 'Owner', at: new Date().toISOString() } }),
  message_drafts: () => ({ to_kind: 'parent' }),
  // The outbox's parent_id is filled from the firm's parent row, so the message is to that parent.
  outbox: () => ({ to_kind: 'parent' }),
  invitations: () => ({ kind: 'student' }),
  documents: () => ({ kind: 'essay', storage_path: null, current_version_id: null }),
  // proposal_id names a student_reply card only (checked in test-essays-integration); the seeded card is another kind.
  student_messages: () => ({ author_kind: 'counselor', proposal_id: null }),
  student_accounts: (f) => ({ user_id: f.studentUser }),
  agent_threads: (f) => ({ counselor_id: f.owner }),
  phone_devices: (f) => ({ counselor_id: f.owner }),
  phone_setup_codes: (f) => ({ counselor_id: f.owner }),
  google_connections: (f) => ({ user_id: f.owner }),
  zoom_connections: (f) => ({ user_id: f.owner, refresh_token_encrypted: 'sealed' }),
  student_drive_folders: (f) => ({ drive_folder_id: `folder-${f.key}` }),
  college_programs: () => ({ cip_code: '1107', credential_level: 3 }),
  stored_files_to_remove: (f) => ({ path: `${f.id}/_/${randomUUID()}/left-behind.pdf` }),
  recordings_to_remove: (f) => ({ prefix: `${f.id}/${randomUUID()}/${randomUUID()}/` }),
  // A ready transcript drafted from, with "what was agreed", so the part 2 columns are read across firms too.
  meeting_transcripts: () => ({ source: 'paste', status: 'ready', capture: null, body: 'Notes.', segments: [], ready_at: new Date().toISOString(), failed_at: null, error_code: null, condensed: null, draft_status: 'ready', drafted_at: new Date().toISOString(), draft_error: null, agreements: [{ who: 'student', name: null, what: 'Send the draft', due: null, decided: true, at_seconds: 0, quote: 'Send the draft' }] }),
  student_account_consents: () => ({ wording_version: 'guardian-v1' }),
  contact_consents: () => ({ contact_kind: 'student', parent_id: null, agreed_by: 'self' }),
  // A rate is by counselor or by service, never both.
  billing_rates: () => ({ service_id: null }),
  // The essay workspace (20261215000023). A link is an essay that uses a story; a held comment has no Google id.
  workspace_links: () => ({ from_kind: 'essay', to_kind: 'story', relation: 'uses' }),
  essay_review_items: () => ({ kind: 'comment', comment: 'Be specific.', replacement: null, place: 'held', google_id: null }),
  essay_comments: () => ({ review_id: null }),
  student_stories: () => ({ source: 'counselor', meeting_id: null }),
  saved_comments: (f) => ({ user_id: f.owner }),
  daily_briefs: (f) => ({ user_id: f.owner }),
  // Meeting promises (20261215000025): a parent's promise (its parent_id is filled from the firm's parent row),
  // linked by hand to the firm's task, from the seeded transcript's first line.
  meeting_promises: () => ({ who: 'parent', status: 'open', link_kind: 'manual', agreement_index: 0, dropped_reason: null, done_at: null }),
}

/** The row a foreign key points at, for this firm (or the shared row). */
function referenced(fk: Fk, firm: Firm): Record<string, unknown> | undefined {
  if (fk.refSchema === 'auth') return { id: firm.owner }
  if (fk.refTable === 'firms') return { id: firm.id }
  if (fk.refTable === 'firm_members') return firm.rows.firm_members
  if (GLOBAL.has(fk.refTable)) return globalRows[fk.refTable]
  return firm.rows[fk.refTable]
}

async function seed(table: string, firm?: Firm): Promise<Record<string, unknown>> {
  const f = firm ?? A
  const values: Record<string, unknown> = {}
  for (const fk of fks.filter((x) => x.table === table)) {
    const target = referenced(fk, f)
    if (!target) continue
    fk.cols.forEach((c, i) => (values[c] ??= target[fk.refCols[i]]))
  }
  for (const soft of SOFT_REFS.filter((s) => s.table === table)) values[soft.col] ??= f.rows[soft.refTable]?.id
  if (has(table, 'firm_id') && firm) values.firm_id = firm.id
  Object.assign(values, OVERRIDES[table]?.(f) ?? {})
  for (const col of columns[table]) {
    if (col.name in values) continue
    if (col.notnull && !col.hasDefault) values[col.name] = valueFor(checks[table], table, col, f.key)
  }
  const { sql, params } = insertRow(table, values, columns[table])
  return (await service(sql, params)).rows[0] as Record<string, unknown>
}

// Order: a table after every table it points at.
const order = seedOrder(tables, fks)

const unseeded: string[] = []
for (const t of order) {
  if (GLOBAL.has(t)) {
    try { globalRows[t] = await seed(t) } catch (e) { unseeded.push(`${t}: ${(e as Error).message}`) }
    continue
  }
  for (const f of [A, B]) {
    if (t === 'firms') { f.rows.firms = (await service(`select * from public.firms where id = $1`, [f.id])).rows[0] as Record<string, unknown>; continue }
    if (t === 'firm_members') { f.rows.firm_members = (await service(`select * from public.firm_members where firm_id = $1 and user_id = $2`, [f.id, f.owner])).rows[0] as Record<string, unknown>; continue }
    try {
      f.rows[t] = await seed(t, f)
    } catch (e) {
      // A table the firm already has rows of (made by create_firm): use one.
      const existing = has(t, 'firm_id') ? (await service(`select * from public.${t} where firm_id = $1 limit 1`, [f.id])).rows[0] : undefined
      if (existing) f.rows[t] = existing as Record<string, unknown>
      else unseeded.push(`${t}: ${(e as Error).message}`)
    }
  }
}
check('every table in public has a seeded row for each firm (or one shared row)', unseeded.length === 0, unseeded.join(' | '))

// ── The catalog's own rules ──────────────────────────────────────────────────

{
  const off = await rows<{ t: string }>(`select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`)
  check('row level security is on for every table', off.length === 0, off.map((r) => r.t).join(', '))

  // A policy that lets every signed-in person through. Only shared reference data may have one.
  const OPEN_ALLOWED = new Set(['college_directory', 'college_programs'])
  const open = await rows<{ t: string; p: string }>(
    `select tablename t, policyname p from pg_policies where schemaname in ('public', 'storage') and (btrim(coalesce(qual, '')) = 'true' or btrim(coalesce(with_check, '')) = 'true')`,
  )
  const bad = open.filter((r) => !OPEN_ALLOWED.has(r.t))
  check('no policy is simply "true", except on the shared college directory', bad.length === 0, bad.map((r) => `${r.t}.${r.p}`).join(', '))

  const anonTables = await rows<{ t: string; p: string }>(
    `select table_schema || '.' || table_name t, privilege_type p from information_schema.role_table_grants where grantee in ('anon', 'PUBLIC') and table_schema in ('public', 'storage')`,
  )
  check('nothing in public or storage is granted to someone who is not signed in', anonTables.length === 0, anonTables.map((r) => `${r.t}:${r.p}`).join(', '))

  const anonFunctions = await rows<{ f: string }>(
    `select p.proname f from pg_proc p where p.pronamespace = 'public'::regnamespace
       and (has_function_privilege('anon', p.oid, 'execute'))`,
  )
  check('no function in public can be called by someone who is not signed in', anonFunctions.length === 0, anonFunctions.map((r) => r.f).join(', '))

  const create = await rows<{ a: boolean; u: boolean }>(`select has_schema_privilege('anon', 'public', 'create') a, has_schema_privilege('authenticated', 'public', 'create') u`)
  check('neither someone not signed in nor a signed-in person can create objects in public', !create[0].a && !create[0].u)

  const anonSequences = await rows<{ s: string }>(`select c.relname s from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('anon', c.oid, 'select'))`)
  check('no sequence in public is granted to someone who is not signed in', anonSequences.length === 0, anonSequences.map((r) => r.s).join(', '))
}

// ── Helpers for the row checks ───────────────────────────────────────────────

const ident = (t: string, row: Record<string, unknown>) => {
  const cols = pk[t]
  return { where: cols.map((c, i) => `"${c}" = $${i + 1}`).join(' and '), params: cols.map((c) => row[c]) }
}
const plain = (v: unknown) => (v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v)
// PGlite reports affectedRows as 0 for a select, so the larger of the two is the count.
const touched = (r: { rows: unknown[]; affectedRows?: number }) => Math.max(r.rows.length, r.affectedRows ?? 0)
const refused = (o: Outcome<{ rows: unknown[]; affectedRows?: number }>) => !o.ok || touched(o.value) === 0
const why = (o: Outcome<{ rows: unknown[]; affectedRows?: number }>) => (o.ok ? `${touched(o.value)} rows` : `${o.code} ${o.message}`)
const asOwner = (f: Firm): Who => ({ name: `owner of ${f.key}`, user: f.owner })
const asCounselor = (f: Firm): Who => ({ name: `counselor of ${f.key}`, user: f.counselor })
const asStudent = (f: Firm): Who => ({ name: `student of ${f.key}`, user: f.studentUser })
const anonymous: Who = { name: 'someone not signed in' }

/** A copy of `row` with a fresh key and fresh values for its unique text. */
function copyOf(t: string, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row }
  for (const c of ['seq', 'created_at', 'updated_at']) delete out[c]
  if (pk[t].length === 1 && columns[t].find((c) => c.name === pk[t][0])?.udt === 'uuid' && pk[t][0] === 'id') out.id = randomUUID()
  for (const col of columns[t]) if ((checks[t] ?? []).some((d) => d.includes(col.name) && d.includes('{64}'))) out[col.name] = hex64()
  for (const col of columns[t]) if ((checks[t] ?? []).some((d) => d.includes(col.name) && d.includes('{1,32}'))) out[col.name] = randomBytes(8).toString('hex')
  return out
}
const insertSql = (t: string, row: Record<string, unknown>) => {
  const names = Object.keys(row)
  return { sql: `insert into public.${t} (${names.map((n) => `"${n}"`).join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`, params: names.map((n) => plain(row[n])) }
}

/** Foreign keys and soft references of `t` that point at a firm-scoped row other than the firm itself. */
const refsOf = (t: string) => [
  ...fks.filter((f) => f.table === t && f.refSchema === 'public' && f.refTable !== 'firms' && !GLOBAL.has(f.refTable) && f.refTable !== t).map((f) => ({ cols: f.cols.filter((c) => c !== 'firm_id'), refTable: f.refTable, refCols: f.refCols.filter((_, i) => f.cols[i] !== 'firm_id') })),
  ...SOFT_REFS.filter((s) => s.table === t).map((s) => ({ cols: [s.col], refTable: s.refTable, refCols: ['id'] })),
].filter((r) => r.cols.length > 0)

const scoped = tables.filter((t) => !GLOBAL.has(t))

// ── A member of firm A and firm B's rows ─────────────────────────────────────

for (const who of [asOwner(A), asCounselor(A)]) {
  for (const t of scoped) {
    const theirs = B.rows[t]
    if (!theirs) continue
    const id = ident(t, theirs)
    const read = await as(who, (tx) => tx.query(`select 1 from public.${t} where ${id.where}`, id.params))
    check(`${who.name} cannot read firm B's ${t}`, refused(read), why(read))

    const firstCol = columns[t].find((c) => !pk[t].includes(c.name) && !['seq', 'created_at', 'updated_at'].includes(c.name))
    if (firstCol) {
      const write = await as(who, (tx) => tx.query(`update public.${t} set "${firstCol.name}" = "${firstCol.name}" where ${id.where}`, id.params))
      check(`${who.name} cannot change firm B's ${t}`, refused(write), why(write))
    }
    const remove = await as(who, (tx) => tx.query(`delete from public.${t} where ${id.where}`, id.params))
    check(`${who.name} cannot delete firm B's ${t}`, refused(remove), why(remove))

    const copy = insertSql(t, copyOf(t, theirs))
    const add = await as(who, (tx) => tx.query(copy.sql, copy.params))
    check(`${who.name} cannot add a ${t} row to firm B`, !add.ok, add.ok ? 'it was added' : '')
  }
}

// ── Moving a row of firm A to firm B, or pointing it at firm B's rows ────────

/** Columns a signed-in person's write never sets: a trigger keeps what was there. */
const SERVER_SET = new Set(['tasks.essay_id', 'essay_comments.review_id'])

for (const who of [asOwner(A), asCounselor(A)]) {
  for (const t of scoped) {
    const mine = A.rows[t]
    if (!mine || !has(t, 'firm_id') || t === 'firms') continue
    const id = ident(t, mine)
    const move = await as(who, (tx) => tx.query(`update public.${t} set firm_id = $${id.params.length + 1} where ${id.where}`, [...id.params, B.id]))
    check(`${who.name} cannot move a ${t} row to firm B`, refused(move), why(move))

    for (const ref of refsOf(t)) {
      const target = B.rows[ref.refTable] ?? (ref.refTable === 'firm_members' ? B.rows.firm_members : undefined)
      if (!target) continue
      const sets = ref.cols.map((c, i) => `"${c}" = $${id.params.length + i + 1}`).join(', ')
      // A column only the server sets: a signed-in person's write goes in with the column kept as it was.
      // What matters is that no row ends up naming firm B's row.
      if (ref.cols.length === 1 && SERVER_SET.has(`${t}.${ref.cols[0]}`)) {
        const col = ref.cols[0]
        const value = target[ref.refCols[0]]
        const crossedRow = copyOf(t, mine)
        crossedRow[col] = value
        const insert = insertSql(t, crossedRow)
        const held = await as(who, async (tx) => {
          await tx.query(`update public.${t} set ${sets} where ${id.where}`, [...id.params, value])
          return tx.query(`select 1 from public.${t} where "${col}" = $1`, [value])
        })
        check(`${who.name} cannot point a ${t} row at firm B's ${ref.refTable} (${col})`, !held.ok || held.value.rows.length === 0, held.ok ? 'a row names it' : '')
        const added = await as(who, async (tx) => {
          await tx.query(insert.sql, insert.params)
          return tx.query(`select 1 from public.${t} where "${col}" = $1`, [value])
        })
        check(`${who.name} cannot add a ${t} row that names firm B's ${ref.refTable} (${col})`, !added.ok || added.value.rows.length === 0, added.ok ? 'a row names it' : '')
        continue
      }
      const point = await as(who, (tx) => tx.query(`update public.${t} set ${sets} where ${id.where}`, [...id.params, ...ref.refCols.map((c) => target[c])]))
      check(`${who.name} cannot point a ${t} row at firm B's ${ref.refTable} (${ref.cols.join(', ')})`, refused(point), why(point))

      // The same for a new row: first a copy that names firm A's own rows must go in,
      // so that a refusal of the next one is about the reference and nothing else.
      const own = insertSql(t, copyOf(t, mine))
      const baseline = await as(who, (tx) => tx.query(own.sql, own.params))
      if (!baseline.ok) continue
      const crossed = copyOf(t, mine)
      ref.cols.forEach((c, i) => (crossed[c] = target[ref.refCols[i]]))
      const other = insertSql(t, crossed)
      const add = await as(who, (tx) => tx.query(other.sql, other.params))
      check(`${who.name} cannot add a ${t} row that names firm B's ${ref.refTable} (${ref.cols.join(', ')})`, !add.ok, add.ok ? 'it was added' : '')
    }
  }
}

// ── Rows that belong to one person ───────────────────────────────────────────

// Each of these holds one member's own data. The row is the owner's; the counselor
// of the same firm must not read, change or remove it.
const PERSONAL: Record<string, true> = {
  counselor_profiles: true, counselor_touches: true, observations: true, google_connections: true, zoom_connections: true,
  phone_devices: true, phone_setup_codes: true, phone_send_jobs: true, phone_job_events: true,
  agent_threads: true, agent_messages: true, saved_comments: true,
  // The morning summary (20261215000027): read by that member alone; only the server writes.
  daily_briefs: true,
}
// Tables with a user column that are not one person's own: the column records who did something.
const SHARED_WITH_A_USER_COLUMN = new Set([
  'firm_members', 'student_accounts', 'invitations', 'documents', 'document_events', 'activity', 'outbox', 'templates',
  'student_links', 'student_drive_folders', 'reminder_skips', 'agent_proposals', 'college_list_drafts', 'inbound_messages',
  'student_account_consents', 'time_entries', 'billing_rates', 'meeting_counselors', 'meeting_transcripts',
  // created_by is empty when the database made it from a transcript; every member of the firm reads and works on it.
  'meeting_promises',
  // counselor_id names who scheduled the meeting; every member of the firm reads and works on it.
  'meetings',
])
{
  const userish = tables.filter((t) => columns[t].some((c) => /^(user_id|counselor_id|owner_user|created_by|approved_by|decided_by|linked_by|skipped_by|actor_user|uploaded_by_user|accepted_by|disabled_by|by_user)$/.test(c.name)))
  const unclassified = userish.filter((t) => !PERSONAL[t] && !SHARED_WITH_A_USER_COLUMN.has(t))
  check('every table with a user column is classed as one person’s or shared', unclassified.length === 0, unclassified.join(', '))
  // personal_notes are "things to remember" about a student, shared by the firm by design: no user column.
  check('"things to remember" (personal_notes) has no user column, so it is the firm’s, not one member’s', !has('personal_notes', 'user_id') && !has('personal_notes', 'counselor_id'))
}
for (const t of Object.keys(PERSONAL)) {
  const row = A.rows[t]
  if (!row) { check(`a ${t} row of the owner was seeded`, false); continue }
  const id = ident(t, row)
  const who = asCounselor(A)
  const read = await as(who, (tx) => tx.query(`select 1 from public.${t} where ${id.where}`, id.params))
  check(`another member of the same firm cannot read the owner's ${t}`, refused(read), why(read))
  const firstCol = columns[t].find((c) => !pk[t].includes(c.name) && !['seq', 'created_at', 'updated_at'].includes(c.name))!
  const write = await as(who, (tx) => tx.query(`update public.${t} set "${firstCol.name}" = "${firstCol.name}" where ${id.where}`, id.params))
  check(`…cannot change it`, refused(write), why(write))
  const remove = await as(who, (tx) => tx.query(`delete from public.${t} where ${id.where}`, id.params))
  check(`…cannot remove it`, refused(remove), why(remove))
  if (has(t, 'user_id') || has(t, 'counselor_id')) {
    const col = has(t, 'user_id') ? 'user_id' : 'counselor_id'
    const planted = copyOf(t, row)
    planted[col] = A.owner
    const ins = insertSql(t, planted)
    const add = await as(who, (tx) => tx.query(ins.sql, ins.params))
    check(`…cannot write a ${t} row in the owner's name`, !add.ok, add.ok ? 'it was added' : '')
  }
}

// ── A student account, and someone not signed in ─────────────────────────────

for (const who of [asStudent(A), anonymous]) {
  for (const t of tables) {
    const read = await as(who, (tx) => tx.query<Record<string, unknown>>(`select * from public.${t}`))
    if (who.user && t === 'student_accounts') {
      const seen = read.ok ? read.value.rows : []
      check(`${who.name} reads only their own sign-in row`, seen.every((r) => r.user_id === who.user), `${seen.length} rows`)
      continue
    }
    if (who.user && GLOBAL.has(t)) continue // the college directory is the same for everyone
    check(`${who.name} reads nothing from ${t}`, !read.ok || read.value.rows.length === 0, read.ok ? `${read.value.rows.length} rows` : '')
    if (t === 'firms' || !A.rows[t]) continue
    const ins = insertSql(t, copyOf(t, A.rows[t]))
    const add = await as(who, (tx) => tx.query(ins.sql, ins.params))
    check(`${who.name} cannot add to ${t}`, !add.ok, add.ok ? 'it was added' : '')
    const remove = await as(who, (tx) => tx.query(`delete from public.${t}`))
    check(`${who.name} cannot delete from ${t}`, refused(remove), why(remove))
  }
}

// ── Owner-only operations refuse a counselor ─────────────────────────────────

{
  const c = asCounselor(A)
  const studentId = A.rows.students.id
  const del = await as(c, (tx) => tx.query(`delete from public.students where id = $1`, [studentId]))
  check('a counselor cannot delete a student', refused(del), why(del))
  const rename = await as(c, (tx) => tx.query(`update public.firms set name = 'Renamed' where id = $1`, [A.id]))
  check('a counselor cannot rename the firm', refused(rename), why(rename))
  const folder = await as(c, (tx) => tx.query(`insert into public.document_types (firm_id, name) values ($1, 'A folder')`, [A.id]))
  check('a counselor cannot add a folder', !folder.ok)
  const role = await as(c, (tx) => tx.query(`select public.set_member_role($1, 'counselor')`, [A.owner]))
  check('a counselor cannot change a role', !role.ok)
  const removeMember = await as(c, (tx) => tx.query(`select public.remove_member($1)`, [A.owner]))
  check('a counselor cannot remove a member', !removeMember.ok)
  const invite = await as(c, (tx) => tx.query(`select public.invite_counselor('new@firm.example', $1, null)`, [hex64()]))
  check('a counselor cannot invite a counselor', !invite.ok)
  const summary = await as(c, (tx) => tx.query(`select public.member_removal_summary($1)`, [A.owner]))
  check('a counselor cannot read what removing a member would leave', !summary.ok)
  const clear = await as(c, (tx) => tx.query(`select public.apply_changes($1, '{"clear": true}'::jsonb)`, [A.id]))
  check('a counselor cannot clear the caseload', !clear.ok)
}

// ── Every function a signed-in person can call ───────────────────────────────

type Call = (f: { me: Firm; other: Firm }) => Promise<{ name: string; pass: boolean; detail?: string }[]>

const one = async <T>(who: Who, sql: string, params: unknown[] = []) => as(who, async (tx) => (await tx.query<T>(sql, params)).rows[0])
const fails = (name: string, o: Outcome<unknown>) => ({ name, pass: !o.ok, detail: o.ok ? 'it ran' : '' })
const falseOrFails = (name: string, o: Outcome<Record<string, unknown> | undefined>) => ({ name, pass: !o.ok || Object.values(o.value ?? {})[0] === false || Object.values(o.value ?? {})[0] === null, detail: o.ok ? JSON.stringify(o.value) : '' })

// Functions that act only on the caller or on their arguments, and read no row.
const NO_ROW_FUNCTIONS: Record<string, string> = {
  create_firm: 'makes a new firm for the caller; a member of a firm is refused by one_kind_of_account',
  rename_self: 'renames the caller in their own firm only',
  leave_firm: 'removes the caller from their own firm only',
  delete_firm: 'deletes only the caller’s own firm, as its last member and an owner (scripts/test-consent-db.ts)',
  path_uuid: 'reads a segment of a text path; touches no row',
  student_grade: 'arithmetic on a year and a date; touches no row',
  document_is_owner_only: 'a test on the values it is given; touches no row',
  document_is_others_mine: 'a test on the values it is given (a library and an uploader); touches no row',
  billing_template_payments_ok_: 'a test on the payment list it is given; touches no row',
  billing_plan_payments_ok_: 'a test on the payment list it is given; touches no row',
}

const CALLS: Record<string, Call> = {
  is_firm_member: async ({ other }) => [falseOrFails('is_firm_member is false for another firm', await one(asOwner(A), `select public.is_firm_member($1) v`, [other.id]))],
  is_firm_owner: async ({ other }) => [falseOrFails('is_firm_owner is false for another firm', await one(asOwner(A), `select public.is_firm_owner($1) v`, [other.id]))],
  add_draft_to_college_list: async ({ other }) => [fails('add_draft_to_college_list refuses another firm’s draft', await one(asOwner(A), `select public.add_draft_to_college_list($1)`, [other.rows.college_list_drafts.id]))],
  apply_changes: async ({ me, other }) => {
    const o = asOwner(A)
    const task = { ...copyOf('tasks', me.rows.tasks), student_id: other.rows.students.id }
    const out = [
      fails('apply_changes refuses another firm', await one(o, `select public.apply_changes($1, '{}'::jsonb)`, [other.id])),
      fails('apply_changes refuses a row for another firm’s student', await one(o, `select public.apply_changes($1, $2::jsonb)`, [me.id, JSON.stringify({ upsert: { tasks: [task] } })])),
      fails('apply_changes refuses to overwrite another firm’s row by its id', await one(o, `select public.apply_changes($1, $2::jsonb)`, [me.id, JSON.stringify({ upsert: { tasks: [{ ...copyOf('tasks', me.rows.tasks), id: other.rows.tasks.id }] } })])),
    ]
    const removed = await as(o, async (tx) => {
      await tx.query(`select public.apply_changes($1, $2::jsonb)`, [me.id, JSON.stringify({ delete: { tasks: [other.rows.tasks.id] } })])
      await tx.exec('reset role')
      return (await tx.query(`select 1 from public.tasks where id = $1`, [other.rows.tasks.id])).rows.length
    })
    out.push({ name: 'apply_changes deletes nothing of another firm’s', pass: !removed.ok || removed.value === 1, detail: removed.ok ? String(removed.value) : '' })
    return out
  },
  cancel_message: async ({ other }) => [fails('cancel_message refuses another firm’s message', await one(asOwner(A), `select public.cancel_message($1)`, [other.rows.outbox.id]))],
  decide_agent_proposal: async ({ other }) => [falseOrFails('decide_agent_proposal changes nothing of another firm’s', await one(asOwner(A), `select public.decide_agent_proposal($1, 'approved') v`, [other.rows.agent_proposals.id]))],
  edit_agent_proposal: async ({ other }) => [falseOrFails('edit_agent_proposal changes nothing of another firm’s', await one(asOwner(A), `select public.edit_agent_proposal($1, '{}'::jsonb) v`, [other.rows.agent_proposals.id]))],
  document_is_readable: async ({ other }) => [falseOrFails('document_is_readable is false for another firm’s file', await one(asOwner(A), `select public.document_is_readable($1) v`, [other.rows.documents.id]))],
  document_type_is_open: async ({ other }) => [falseOrFails('document_type_is_open is false for another firm’s folder', await one(asOwner(A), `select public.document_type_is_open($1) v`, [other.rows.document_types.id]))],
  stored_file_is_readable: async ({ me, other }) => [
    falseOrFails('stored_file_is_readable is false for another firm', await one(asOwner(A), `select public.stored_file_is_readable($1, $2) v`, [other.id, other.rows.documents.id])),
    falseOrFails('…and for another firm’s file under the caller’s own firm id', await one(asOwner(A), `select public.stored_file_is_readable($1, $2) v`, [me.id, other.rows.documents.id])),
  ],
  file_document: async ({ me, other }) => [
    fails('file_document refuses another firm’s file', await one(asOwner(A), `select public.file_document($1, $2, 'A title', $3, null, 'filed')`, [other.rows.documents.id, me.rows.document_types.id, me.rows.students.id])),
    fails('…and another firm’s folder or student for the caller’s own file', await one(asOwner(A), `select public.file_document($1, $2, 'A title', $3, null, 'filed')`, [me.rows.documents.id, other.rows.document_types.id, other.rows.students.id])),
  ],
  move_document: async ({ me, other }) => [
    fails('move_document refuses another firm’s document', await one(asOwner(A), `select public.move_document($1, $2)`, [other.rows.documents.id, me.rows.document_types.id])),
    fails('…and another firm’s folder for the caller’s own document', await one(asOwner(A), `select public.move_document($1, $2)`, [me.rows.documents.id, other.rows.document_types.id])),
  ],
  file_link: async ({ me, other }) => [
    fails('file_link refuses another firm’s document', await one(asOwner(A), `select public.file_link($1, $2, 'A title', $3)`, [other.rows.documents.id, me.rows.document_types.id, me.rows.students.id])),
    fails('…and another firm’s folder or student for the caller’s own document', await one(asOwner(A), `select public.file_link($1, $2, 'A title', $3)`, [me.rows.documents.id, other.rows.document_types.id, other.rows.students.id])),
  ],
  set_document_library: async ({ other }) => [fails('set_document_library refuses another firm’s document', await one(asOwner(A), `select public.set_document_library($1, 'firm')`, [other.rows.documents.id]))],
  invite_counselor: async () => [fails('invite_counselor refuses a counselor', await one(asCounselor(A), `select public.invite_counselor('x@firm.example', $1, null)`, [hex64()]))],
  invite_student: async ({ other }) => [fails('invite_student refuses another firm’s student', await one(asOwner(A), `select public.invite_student($1, 'kid@family.example', $2, 'v1', null)`, [other.rows.students.id, hex64()]))],
  log_meeting_drafts_ready: async ({ other }) => [fails('log_meeting_drafts_ready refuses another firm’s meeting', await one(asOwner(A), `select public.log_meeting_drafts_ready($1)`, [other.rows.meetings.id]))],
  mark_reply_seen: async ({ other }) => {
    const seen = await as(asOwner(A), async (tx) => {
      await tx.query(`select public.mark_reply_seen($1)`, [other.rows.inbound_messages.id])
      await tx.exec('reset role')
      return (await tx.query<{ seen_at: unknown }>(`select seen_at from public.inbound_messages where id = $1`, [other.rows.inbound_messages.id])).rows[0]?.seen_at
    })
    return [{ name: 'mark_reply_seen marks nothing of another firm’s', pass: !seen.ok || seen.value === null }]
  },
  member_removal_summary: async ({ other }) => [fails('member_removal_summary refuses another firm’s member', await one(asOwner(A), `select public.member_removal_summary($1)`, [other.counselor]))],
  owner_only_file_count: async ({ other }) => [fails('owner_only_file_count refuses another firm', await one(asOwner(A), `select public.owner_only_file_count($1)`, [other.id]))],
  queue_message: async ({ me, other }) => {
    const o = asOwner(A)
    const base = { toKind: 'student', toName: 'Someone', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hello.' }
    const taskDropped = await as(o, async (tx) => {
      const r = (await tx.query<{ v: { message: { task_id: string | null } } }>(`select public.queue_message($1::jsonb) v`, [JSON.stringify({ ...base, studentId: me.rows.students.id, taskId: other.rows.tasks.id })])).rows[0]
      return r.v.message.task_id
    })
    return [
      fails('queue_message refuses another firm’s student', await one(o, `select public.queue_message($1::jsonb)`, [JSON.stringify({ ...base, studentId: other.rows.students.id })])),
      fails('…and another firm’s parent for the caller’s own student', await one(o, `select public.queue_message($1::jsonb)`, [JSON.stringify({ ...base, toKind: 'parent', parentId: other.rows.parents.id, studentId: me.rows.students.id })])),
      { name: '…and does not tie a message to another firm’s task', pass: !taskDropped.ok || taskDropped.value === null },
    ]
  },
  record_export: async ({ other }) => [fails('record_export refuses another firm’s student', await one(asOwner(A), `select public.record_export($1)`, [other.rows.students.id]))],
  record_touches: async ({ other }) => {
    const r = await one<{ v: number }>(asOwner(A), `select public.record_touches($1::jsonb) v`, [JSON.stringify([{ student_id: other.rows.students.id, day: new Date().toISOString().slice(0, 10), kind: 'opened' }])])
    return [{ name: 'record_touches writes nothing for another firm’s student', pass: !r.ok || r.value?.v === 0 }]
  },
  remove_member: async ({ other }) => [
    fails('remove_member refuses another firm’s member', await one(asOwner(A), `select public.remove_member($1)`, [other.counselor])),
    fails('…and a counselor removing the owner', await one(asCounselor(A), `select public.remove_member($1)`, [A.owner])),
  ],
  revoke_invitation: async ({ other }) => [fails('revoke_invitation refuses another firm’s invitation', await one(asOwner(A), `select public.revoke_invitation($1)`, [other.rows.invitations.id]))],
  save_changes: async ({ me, other }) => {
    const o = asOwner(A)
    const base = { toKind: 'student', toName: 'Someone', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hello.' }
    return [
      fails('save_changes refuses another firm', await one(o, `select public.save_changes($1, '{}'::jsonb, '[]'::jsonb)`, [other.id])),
      fails('…and a row for another firm’s student under the caller’s own firm', await one(o, `select public.save_changes($1, $2::jsonb, '[]'::jsonb)`, [me.id, JSON.stringify({ upsert: { tasks: [{ ...copyOf('tasks', me.rows.tasks), student_id: other.rows.students.id }] } })])),
      fails('…and a message to another firm’s student', await one(o, `select public.save_changes($1, '{}'::jsonb, $2::jsonb)`, [me.id, JSON.stringify([{ ...base, studentId: other.rows.students.id }])])),
    ]
  },
  add_essay_version: async ({ other }) => [fails('add_essay_version refuses another firm’s essay', await one(asOwner(A), `select public.add_essay_version(null, $1, 'Text', 1, 'counselor', $2)`, [other.rows.documents.id, other.rows.documents.current_version_id ?? null]))],
  set_document_shared: async ({ other }) => [fails('set_document_shared refuses another firm’s document', await one(asOwner(A), `select public.set_document_shared($1, true)`, [other.rows.documents.id]))],
  set_essay_comment_resolved: async ({ other }) => [fails('set_essay_comment_resolved refuses another firm’s comment', await one(asOwner(A), `select public.set_essay_comment_resolved($1, true)`, [other.rows.essay_comments.id]))],
  add_essay_version_rich: async ({ other }) => [fails('add_essay_version_rich refuses another firm’s essay', await one(asOwner(A), `select public.add_essay_version_rich(null, $1, 'Text', null, 1, 'counselor', $2)`, [other.rows.documents.id, other.rows.documents.current_version_id ?? null]))],
  name_essay_version: async ({ other }) => [fails('name_essay_version refuses another firm’s version', await one(asOwner(A), `select public.name_essay_version($1, 'Mine')`, [other.rows.essay_versions.id]))],
  mark_essay_seen: async ({ other }) => [fails('mark_essay_seen refuses another firm’s essay', await one(asOwner(A), `select public.mark_essay_seen($1, null)`, [other.rows.documents.id]))],
  mark_student_messages_read: async ({ other }) => {
    const r = await one<{ v: number }>(asOwner(A), `select public.mark_student_messages_read($1) v`, [other.rows.students.id])
    return [{ name: 'mark_student_messages_read marks nothing of another firm’s', pass: !r.ok || r.value?.v === 0 }]
  },
  set_recording_consent: async ({ other }) => {
    const r = await one(asOwner(A), `select public.set_recording_consent($1, 'written', null, false, 'student_adult', null)`, [other.rows.students.id])
    const kept = (await service(`select recording_consent_at from public.students where id = $1`, [other.rows.students.id])).rows[0] as { recording_consent_at: string | null }
    return [fails('set_recording_consent refuses another firm’s student', r), { name: '…and that student’s consent is unchanged', pass: kept.recording_consent_at === null }]
  },
  set_member_role: async ({ other }) => [fails('set_member_role refuses another firm’s member', await one(asOwner(A), `select public.set_member_role($1, 'owner')`, [other.counselor]))],
  set_student_account_disabled: async ({ other }) => [fails('set_student_account_disabled refuses another firm’s student', await one(asOwner(A), `select public.set_student_account_disabled($1, true)`, [other.rows.students.id]))],
  // Billing (20261215000024).
  sync_meeting_entries: async ({ other }) => {
    const count = `select count(*)::int n from public.time_entries where firm_id = $1`
    const before = (await rows<{ n: number }>(count, [other.id]))[0].n
    const after = await as(asOwner(A), async (tx) => {
      await tx.query(`select public.sync_meeting_entries()`)
      await tx.exec('reset role')
      return (await tx.query<{ n: number }>(count, [other.id])).rows[0].n
    })
    return [{ name: 'sync_meeting_entries makes no entry for another firm’s meetings', pass: after.ok && after.value === before, detail: after.ok ? `${before} → ${after.value}` : after.message }]
  },
  suggest_calendar_entries: async ({ other }) => {
    const event = { eventId: 'isolation-event', studentId: other.rows.students.id, parent: false, date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), startTime: '10:00', minutes: 30 }
    return [fails('suggest_calendar_entries refuses another firm’s student', await one(asOwner(A), `select public.suggest_calendar_entries($1::jsonb)`, [JSON.stringify([event])]))]
  },
  billing_overview: async ({ other }) => {
    const r = await one<{ v: unknown }>(asOwner(A), `select public.billing_overview() v`)
    const text = r.ok ? JSON.stringify(r.value) : ''
    const leaked = [other.rows.time_entries.id, other.rows.student_plans.id, other.rows.invoices.id, other.rows.billing_services.id].filter((x) => text.includes(String(x)))
    return [{ name: 'billing_overview answers nothing of another firm’s', pass: r.ok && leaked.length === 0, detail: r.ok ? leaked.join(', ') : r.message }]
  },
  confirm_time_entries: async ({ other }) => [fails('confirm_time_entries refuses another firm’s entry', await one(asOwner(A), `select public.confirm_time_entries($1::jsonb)`, [JSON.stringify([{ id: other.rows.time_entries.id, minutes: 30 }])]))],
  confirm_meeting_entry: async ({ other }) => [fails('confirm_meeting_entry refuses another firm’s meeting', await one(asOwner(A), `select public.confirm_meeting_entry($1, 30)`, [other.rows.meetings.id]))],
  skip_time_entry: async ({ other }) => [fails('skip_time_entry refuses another firm’s entry', await one(asOwner(A), `select public.skip_time_entry($1)`, [other.rows.time_entries.id]))],
  log_time: async ({ me, other }) => [
    fails('log_time refuses another firm’s student', await one(asOwner(A), `select public.log_time($1::jsonb)`, [JSON.stringify({ studentId: other.rows.students.id, serviceId: me.rows.billing_services.id, date: '2026-12-01', minutes: 30, note: '' })])),
    fails('…and another firm’s service for the caller’s own student', await one(asOwner(A), `select public.log_time($1::jsonb)`, [JSON.stringify({ studentId: me.rows.students.id, serviceId: other.rows.billing_services.id, date: '2026-12-01', minutes: 30, note: '' })])),
  ],
  save_student_plan: async ({ me, other }) => [
    fails('save_student_plan refuses another firm’s student', await one(asOwner(A), `select public.save_student_plan($1::jsonb)`, [JSON.stringify({ studentId: other.rows.students.id, kind: 'hourly', name: 'Hourly', periodStart: '2026-01-05' })])),
    fails('…and another firm’s plan under the caller’s own student', await one(asOwner(A), `select public.save_student_plan($1::jsonb, '2999-01-01')`, [JSON.stringify({ id: other.rows.student_plans.id, studentId: me.rows.students.id, kind: 'hourly', name: 'Hourly', periodStart: '2026-01-05' })])),
    fails('…and another firm’s parent as the payer', await one(asOwner(A), `select public.save_student_plan($1::jsonb)`, [JSON.stringify({ studentId: me.rows.students.id, kind: 'hourly', name: 'Hourly', periodStart: '2026-01-05', payerParentId: other.rows.parents.id })])),
    fails('…and another firm’s template', await one(asOwner(A), `select public.save_student_plan($1::jsonb)`, [JSON.stringify({ studentId: me.rows.students.id, kind: 'hourly', name: 'Hourly', periodStart: '2026-01-05', templateId: other.rows.plan_templates.id })])),
  ],
  edit_time_entry: async ({ other }) => [fails('edit_time_entry refuses another firm’s entry', await one(asOwner(A), `select public.edit_time_entry($1, '{"note": "x"}'::jsonb, '2999-01-01')`, [other.rows.time_entries.id]))],
  draft_invoice: async ({ other }) => [fails('draft_invoice refuses another firm’s plan', await one(asOwner(A), `select public.draft_invoice($1, 'package')`, [other.rows.student_plans.id]))],
  save_invoice_draft: async ({ other }) => [fails('save_invoice_draft refuses another firm’s invoice', await one(asOwner(A), `select public.save_invoice_draft($1, '[]'::jsonb, null, '2999-01-01')`, [other.rows.invoices.id]))],
  delete_invoice_draft: async ({ other }) => [fails('delete_invoice_draft refuses another firm’s invoice', await one(asOwner(A), `select public.delete_invoice_draft($1)`, [other.rows.invoices.id]))],
  approve_invoice: async ({ other }) => [fails('approve_invoice refuses another firm’s invoice', await one(asOwner(A), `select public.approve_invoice($1, '{"toName": "P", "channel": "email", "language": "en", "body": "Hi {{invoice_link}}"}'::jsonb, '2999-01-01')`, [other.rows.invoices.id]))],
  void_invoice: async ({ other }) => [fails('void_invoice refuses another firm’s invoice', await one(asOwner(A), `select public.void_invoice($1)`, [other.rows.invoices.id]))],
  record_payment: async ({ other }) => [fails('record_payment refuses another firm’s invoice', await one(asOwner(A), `select public.record_payment($1, '{"cents": 1, "paidOn": "2026-12-01", "method": "cash"}'::jsonb)`, [other.rows.invoices.id]))],
  revoke_invoice_link: async ({ other }) => [fails('revoke_invoice_link refuses another firm’s invoice', await one(asOwner(A), `select public.revoke_invoice_link($1)`, [other.rows.invoices.id]))],
  transcript_ai_units_week: async ({ other }) => [fails('transcript_ai_units_week refuses another firm', await one(asOwner(A), `select public.transcript_ai_units_week($1)`, [other.id]))],
  // Meeting history and promises (20261215000025).
  claim_meeting: async ({ other }) => {
    const r = await as(asOwner(A), async (tx) => {
      await tx.exec('reset role')
      await tx.query(`update public.meetings set counselor_id = null where id = $1`, [other.rows.meetings.id])
      await tx.exec('set local role authenticated')
      const claimed = await tx.query(`select public.claim_meeting($1)`, [other.rows.meetings.id]).then(() => true, () => false)
      return claimed
    })
    return [{ name: 'claim_meeting refuses another firm’s meeting, even one with no counselor', pass: !r.ok || r.value === false, detail: r.ok ? String(r.value) : '' }]
  },
  set_promise_status: async ({ other }) => [fails('set_promise_status refuses another firm’s promise', await one(asOwner(A), `select public.set_promise_status($1, 'dropped', 'x')`, [other.rows.meeting_promises.id]))],
  link_promise: async ({ me, other }) => [
    fails('link_promise refuses another firm’s promise', await one(asOwner(A), `select public.link_promise($1, $2, 'manual')`, [other.rows.meeting_promises.id, me.rows.tasks.id])),
    fails('…and another firm’s task for the caller’s own promise', await one(asOwner(A), `select public.link_promise($1, $2, 'manual')`, [me.rows.meeting_promises.id, other.rows.tasks.id])),
  ],
  unlink_promise: async ({ other }) => [fails('unlink_promise refuses another firm’s promise', await one(asOwner(A), `select public.unlink_promise($1)`, [other.rows.meeting_promises.id]))],
}

{
  const callable = (await rows<{ f: string }>(`select distinct p.proname f from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)).map((r) => r.f)
  const uncovered = callable.filter((f) => !CALLS[f] && !NO_ROW_FUNCTIONS[f])
  check('every function a signed-in person can call is checked here', uncovered.length === 0, uncovered.join(', '))
  for (const f of callable) {
    const call = CALLS[f]
    if (!call) continue
    for (const r of await call({ me: A, other: B })) check(r.name, r.pass, r.detail)
  }
  // A student account is not a member of any firm: every function that reads a firm's rows refuses it.
  const s = asStudent(A)
  check('a student account is not a member of its firm', (await one<{ v: boolean }>(s, `select public.is_firm_member($1) v`, [A.id])).ok && (await one<{ v: boolean }>(s, `select public.is_firm_member($1) v`, [A.id]) as { ok: true; value: { v: boolean } }).value.v === false)
  check('a student account cannot queue a message', !(await one(s, `select public.queue_message($1::jsonb)`, [JSON.stringify({ studentId: A.rows.students.id, toKind: 'student', toName: 'Me', channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'Hi.' })])).ok)
  check('a student account cannot change its firm’s rows through apply_changes', !(await one(s, `select public.apply_changes($1, '{}'::jsonb)`, [A.id])).ok)
}

// ── A student's hours left (the server's alone) ──────────────────────────────

{
  // As GET /api/student calls it: the service role, with the firm and student a link or sign-in gave. Both firms show
  // students their hours and firm B's student has a package; rolled back afterwards.
  const answers: unknown[] = []
  try {
    await db.transaction(async (tx) => {
      await tx.query(`update public.billing_settings set students_see_hours = true where firm_id in ($1, $2)`, [A.id, B.id])
      await tx.query(`update public.student_plans set kind = 'hours_package', included_minutes = 600, active = true where id = $1`, [B.rows.student_plans.id])
      await tx.exec('set local role service_role')
      for (const firm of [A.id, B.id]) answers.push((await tx.query<{ v: unknown }>(`select public.student_hours_left($1, $2) v`, [firm, B.rows.student_plans.student_id])).rows[0].v)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
  check('student_hours_left answers nothing for another firm’s student', answers[0] === null, JSON.stringify(answers[0]))
  check('student_hours_left answers for the firm’s own student (so the refusal above is about the firm)', typeof answers[1] === 'object' && answers[1] !== null, JSON.stringify(answers[1]))
}

// ── Stored files ─────────────────────────────────────────────────────────────

{
  const bucket = (await rows(`select 1 from storage.buckets where id = 'documents'`)).length === 1
  check('the documents bucket is made by the migrations', bucket)
  const path = `${B.id}/${B.rows.students.id}/${B.rows.documents.id}/file.pdf`
  await service(`update public.documents set storage_path = $1, file_status = 'filed', type_id = $2 where id = $3`, [path, B.rows.document_types.id, B.rows.documents.id])
  await service(`insert into storage.objects (bucket_id, name, owner) values ('documents', $1, $2)`, [path, B.owner])
  for (const who of [asOwner(A), asCounselor(A), asStudent(B), anonymous]) {
    const read = await as(who, (tx) => tx.query(`select 1 from storage.objects where bucket_id = 'documents' and name = $1`, [path]))
    check(`${who.name} cannot read firm B's stored file, knowing its exact path`, refused(read), why(read))
    const remove = await as(who, (tx) => tx.query(`delete from storage.objects where bucket_id = 'documents' and name = $1`, [path]))
    check(`${who.name} cannot delete it`, refused(remove), why(remove))
    const put = await as(who, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${B.id}/${B.rows.students.id}/${randomUUID()}/planted.pdf`]))
    check(`${who.name} cannot put a file in firm B's folder`, !put.ok)
  }
  const own = await as(asOwner(B), (tx) => tx.query(`select 1 from storage.objects where bucket_id = 'documents' and name = $1`, [path]))
  check('firm B’s owner can read the file (so the refusals above are about the firm)', own.ok && own.value.rows.length === 1, why(own))
}

await db.close()
console.log(failed === 0 ? `\nAll ${count} isolation checks passed.` : `\n${failed} of ${count} isolation checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
