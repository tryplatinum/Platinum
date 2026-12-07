// Offline checks of who reaches which stored file, and that a document row can
// only ever name its own object. No network and no keys.
//
//   1. The database (PGlite, the whole migration chain): a documents row's
//      storage_path must be its own firm's and its own document's, on insert and
//      on update; the migration refuses to apply over rows that break that; and
//      objects are reached only by the people who may read their row.
//   2. The server (server/documentSorting.ts behind POST /api/documents, against
//      the in-memory Supabase): even a row that names another firm's object
//      (as one could before the constraint) never makes the service role read,
//      sign or remove that object.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MIGRATIONS, asService, asUser, chain, refusal, type Db } from './pgliteChain.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'
import { MIME, isOwnStoragePath, opensInPage, storagePathFor } from '../shared/files.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail?: unknown): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail === undefined || pass ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}

// ── The shape of a path ─────────────────────────────────────────────────────

{
  const firm = randomUUID()
  const student = randomUUID()
  const doc = randomUUID()
  const own = storagePathFor(firm, student, doc, 'Transcript (final).pdf')
  check('a path made by storagePathFor is its own row’s', isOwnStoragePath({ id: doc, firm_id: firm, storage_path: own }))
  check('…and so is one with no student', isOwnStoragePath({ id: doc, firm_id: firm, storage_path: storagePathFor(firm, null, doc, 'a.pdf') }))
  check('another firm’s path is not', !isOwnStoragePath({ id: doc, firm_id: randomUUID(), storage_path: own }))
  check('another document’s path is not', !isOwnStoragePath({ id: randomUUID(), firm_id: firm, storage_path: own }))
  const odd = [`${firm}/${student}/${doc}`, `${firm}/${student}/${doc}/a/b.pdf`, `${firm}/${student}/${doc}/..`, `${firm}/../${doc}/a.pdf`, `/${firm}/${student}/${doc}/a.pdf`, `${firm.toUpperCase()}/${student}/${doc}/a.pdf`, '', null]
  check('a path in any other shape is not', odd.every((p) => !isOwnStoragePath({ id: doc, firm_id: firm, storage_path: p })))
}

// ── 1. The database ─────────────────────────────────────────────────────────

const { db, applied } = await chain()
check('the whole migration chain applies', applied.includes('20261215000007_file_paths.sql'), applied.at(-1))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
const as = (user: string, sql: string, params: unknown[] = []) => asUser(db, user, (tx) => tx.query(sql, params))
const refused = (user: string, sql: string, params: unknown[] = []) => refusal(() => as(user, sql, params))
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}

const ownerA = await person('avery@northgate.example')
const counselorA = await person('dana@northgate.example')
const ownerB = await person('rowan@elsewhere.example')
const counselorB = await person('kit@elsewhere.example')
const stranger = await person('sam@nowhere.example')
const firmA = (await asUser(db, ownerA, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const firmB = (await asUser(db, ownerB, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Ruiz'), ($3, $4, 'counselor', 'Kit Moreno')`, [firmA, counselorA, firmB, counselorB])
const studentA = randomUUID()
const studentB = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $4, 'Nia', 'Okafor', 2027)`, [studentA, firmA, studentB, firmB])
const openFolderA = randomUUID()
const ownerFolderA = randomUUID()
await service(`insert into public.document_types (id, firm_id, name, sensitivity, position) values ($1, $3, 'Open test folder', 'standard', 91), ($2, $3, 'Owner-only test folder', 'firm_only', 92)`, [openFolderA, ownerFolderA, firmA])

/** A stored file as the server makes it: a filed row and its object. */
async function storedFile(firm: string, student: string | null, folder: string | null, name: string): Promise<{ id: string; path: string }> {
  const id = randomUUID()
  const path = storagePathFor(firm, student, id, name)
  await service(
    `insert into public.documents (id, firm_id, student_id, name, title, kind, category, added_by, storage_path, original_filename, mime_type, size_bytes, file_status, type_id, uploaded_by_kind)
     values ($1, $2, $3, $4, $4, 'other', 'other', 'counselor', $5, $4, 'application/pdf', 10, 'filed', $6, 'counselor')`,
    [id, firm, student, name, path, folder],
  )
  await service(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [path])
  return { id, path }
}

const folderB = (await service(`select id from public.document_types where firm_id = $1 order by position limit 1`, [firmB])).rows[0] as { id: string }
const fileB = await storedFile(firmB, studentB, folderB.id, 'transcript.pdf')
const openA = await storedFile(firmA, studentA, openFolderA, 'transcript.pdf')
const ownerOnlyA = await storedFile(firmA, studentA, ownerFolderA, 'tax-return.pdf')

// Two objects with no row: what deleting a student through apply_changes alone leaves behind. A row
// already holding a path is protected by storage_path's unique rule; these are not.
const orphanB = storagePathFor(firmB, studentB, randomUUID(), 'left-behind.pdf')
const orphanA = storagePathFor(firmA, studentA, randomUUID(), 'left-behind.pdf')
await service(`insert into storage.objects (bucket_id, name) values ('documents', $1), ('documents', $2)`, [orphanB, orphanA])

/** Refused by this rule, not by another one. */
const isOurs = (r: { code?: string; message: string } | undefined) => r?.code === '23514' && r.message.includes('documents_storage_path_is_own')

// A row a member writes: the columns the browser and the server would send.
const plant = (user: string, id: string, firm: string, path: string, status = 'uploading') =>
  refused(
    user,
    `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by, storage_path, file_status, uploaded_by_kind, updated_at)
     values ($1, $2, null, 'planted', 'other', 'other', 'counselor', $3, $4, 'counselor', now() - interval '2 hours')`,
    [id, firm, path, status],
  )

{
  const planted = await plant(counselorA, randomUUID(), firmA, orphanB)
  check('a member cannot add a row that names another firm’s object', isOurs(planted), planted)
  const sameFirm = await plant(counselorA, randomUUID(), firmA, orphanA)
  check('…nor one that names another document’s object in their own firm', isOurs(sameFirm), sameFirm)
  const freshId = randomUUID()
  const ownPath = await plant(counselorA, freshId, firmA, storagePathFor(firmA, null, freshId, 'notes.pdf'))
  check('a row naming its own path is added as before', ownPath === undefined, ownPath)
  const essay = await refused(counselorA, `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by) values ($1, $2, $3, 'Essay', 'essay', 'application', 'counselor')`, [randomUUID(), firmA, studentA])
  check('a row with no stored file is added as before', essay === undefined, essay)

  // A row with no path yet cannot be given someone else's later.
  const bare = randomUUID()
  await as(counselorA, `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by) values ($1, $2, $3, 'Essay', 'essay', 'application', 'counselor')`, [bare, firmA, studentA])
  const moved = await refused(counselorA, `update public.documents set storage_path = $1, file_status = 'uploading' where id = $2`, [orphanB, bare])
  check('a member cannot point an existing row at another firm’s object', isOurs(moved), moved)
  const movedService = await refusal(() => service(`update public.documents set storage_path = $1, file_status = 'uploading', uploaded_by_kind = 'counselor' where id = $2`, [orphanB, bare]))
  check('…and neither can the server by mistake', isOurs(movedService), movedService)
}

{
  // The migration refuses to apply over a row that already breaks the rule, and changes nothing.
  const before = await chain('20261215000004_reminder_owner.sql')
  const bad = randomUUID()
  const oldFirm = randomUUID()
  await before.db.query(`insert into public.firms (id, name) values ($1, 'Old Firm')`, [oldFirm])
  await before.db.query(
    `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by, storage_path, file_status, uploaded_by_kind) values ($1, $2, null, 'old', 'other', 'other', 'counselor', $3, 'uploading', 'counselor')`,
    [bad, oldFirm, `${randomUUID()}/_/${randomUUID()}/elsewhere.pdf`],
  )
  const migration = readFileSync(join(MIGRATIONS, '20261215000007_file_paths.sql'), 'utf8')
  const applying = await refusal(() => before.db.transaction((tx) => tx.exec(migration)))
  check('the migration does not apply over a row that names another object, and fails whole', isOurs(applying), applying)
  const left = await before.db.query(`select 1 from pg_constraint where conname = 'documents_storage_path_is_own'`)
  check('…leaving no half-made constraint behind', left.rows.length === 0)
  await before.db.close()
}

{
  // Objects: exactly the people who may read the row.
  const reads = async (user: string, path: string) => (await as(user, `select 1 from storage.objects where bucket_id = 'documents' and name = $1`, [path])).rows.length === 1
  check('a counselor of another firm who knows the exact path cannot read the object', !(await reads(counselorB, openA.path)) && !(await reads(ownerB, openA.path)))
  const removeB = await as(counselorB, `delete from storage.objects where bucket_id = 'documents' and name = $1 returning name`, [openA.path])
  check('…nor delete it', removeB.rows.length === 0)
  check('a counselor of another firm cannot read an object left behind either', !(await reads(counselorB, orphanA)) && !(await reads(ownerA, orphanA)))
  const putB = await refused(counselorB, `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [storagePathFor(firmA, studentA, randomUUID(), 'planted.pdf')])
  check('…nor put an object under that firm', putB !== undefined)
  check('someone signed in who belongs to no firm reads nothing', !(await reads(stranger, openA.path)) && !(await reads(stranger, fileB.path)))
  check('a counselor reads a file in an open folder of their own firm', await reads(counselorA, openA.path))
  check('a counselor cannot read an owner-only file of their own firm', !(await reads(counselorA, ownerOnlyA.path)))
  check('the owner reads both', (await reads(ownerA, openA.path)) && (await reads(ownerA, ownerOnlyA.path)))

  // A student deleted: the rows go with them, and what is left in storage is readable by no one.
  await service(`delete from public.students where id = $1`, [studentA])
  const rowsLeft = await service(`select 1 from public.documents where student_id = $1`, [studentA])
  check('deleting a student removes their documents’ rows', rowsLeft.rows.length === 0)
  check('…and no member, not even the owner, can read an object that was left behind', !(await reads(ownerA, ownerOnlyA.path)) && !(await reads(counselorA, ownerOnlyA.path)) && !(await reads(ownerA, openA.path)))
}

{
  // What a deleted row leaves behind is noted for the server, and only for the server.
  const noted = (await service(`select path from public.stored_files_to_remove where firm_id = $1`, [firmA])).rows.map((r) => (r as { path: string }).path)
  check('a row deleted with its student notes its object for removal', noted.includes(openA.path) && noted.includes(ownerOnlyA.path))
  await service(`delete from public.documents where id = $1`, [fileB.id])
  const notedB = (await service(`select firm_id, path from public.stored_files_to_remove where path = $1`, [fileB.path])).rows as { firm_id: string }[]
  check('…and so does one file deleted on its own, under its own firm', notedB.length === 1 && notedB[0].firm_id === firmB)
  const essayGone = randomUUID()
  await as(counselorA, `insert into public.documents (id, firm_id, name, kind, category, added_by) values ($1, $2, 'Essay', 'essay', 'application', 'counselor')`, [essayGone, firmA])
  const before = (await service(`select count(*)::int n from public.stored_files_to_remove`)).rows[0] as { n: number }
  await as(counselorA, `delete from public.documents where id = $1`, [essayGone])
  const after = (await service(`select count(*)::int n from public.stored_files_to_remove`)).rows[0] as { n: number }
  check('a row with no stored file notes nothing', before.n === after.n)
  for (const [who, user] of [['the owner', ownerA], ['a counselor', counselorA], ['someone of another firm', ownerB]] as const) {
    const read = await refusal(() => as(user, `select path from public.stored_files_to_remove`))
    const add = await refusal(() => as(user, `insert into public.stored_files_to_remove (firm_id, path) values ($1, $2)`, [firmA, `${firmA}/_/${randomUUID()}/x.pdf`]))
    const forget = await refusal(() => as(user, `delete from public.stored_files_to_remove`))
    check(`${who} cannot read, add or forget a note`, read !== undefined && add !== undefined && forget !== undefined)
  }
  const anon = await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(`select 1 from public.stored_files_to_remove`) }))
  check('someone not signed in cannot read a note', anon !== undefined)
  const wrongFirm = await refusal(() => service(`insert into public.stored_files_to_remove (firm_id, path) values ($1, $2)`, [firmA, fileB.path]))
  check('a note’s path is always under its own firm', wrongFirm?.code === '23514', wrongFirm)
}

// ── My files and Firm files, moving, and the essays folder (20261215000026) ──
{
  const kid = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Maya', 'Lin', 2027)`, [kid, firmA])
  const folderOf = async (name: string, scope = 'student') => ((await service(`select id from public.document_types where firm_id = $1 and name = $2 and scope = $3`, [firmA, name, scope])).rows[0] as { id: string }).id
  const essays = (await service(`select id, name from public.document_types where firm_id = $1 and system_key = 'essays'`, [firmA])).rows as { id: string; name: string }[]
  check('a new firm’s essays folder is marked', essays.length === 1 && essays[0].name === 'Essays and writing')
  const billing = (await service(`select name, sensitivity from public.document_types where firm_id = $1 and system_key = 'billing'`, [firmA])).rows as { name: string; sensitivity: string }[]
  check('…and its billing folder, owner-only', billing.length === 1 && billing[0].name === 'Firm paperwork' && billing[0].sensitivity === 'firm_only')
  const library = (await service(`select name from public.document_types where firm_id = $1 and scope = 'library' order by position`, [firmA])).rows.map((r) => (r as { name: string }).name)
  check('…and the four library folders, beside a student “Other” of the same name', library.join() === 'Handouts and guides,Templates,Contracts and forms,Other')

  const archive = await refused(ownerA, `update public.document_types set archived_at = now() where id = $1`, [essays[0].id])
  check('the essays folder cannot be archived, with a sentence fit to show', archive?.code === '22023' && archive.message === 'Essays live here, so this folder cannot be archived or made owner-only.', archive)
  const closeIt = await refused(ownerA, `update public.document_types set sensitivity = 'restricted' where id = $1`, [essays[0].id])
  check('…nor made owner-only', closeIt?.code === '22023', closeIt)
  const renamed = await refused(ownerA, `update public.document_types set name = 'Writing', position = 99 where id = $1`, [essays[0].id])
  check('…but it can be renamed and reordered', renamed === undefined, renamed)
  const unmark = await as(ownerA, `update public.document_types set system_key = null where id = $1 returning system_key`, [essays[0].id])
  check('…and a signed-in owner cannot take its mark away', (unmark.rows[0] as { system_key: string | null }).system_key === 'essays')
  const gone = await refusal(() => service(`delete from public.document_types where id = $1`, [essays[0].id]))
  check('…nor can anyone delete it', gone?.code === '22023', gone)
  const openBilling = await refused(ownerA, `update public.document_types set sensitivity = 'standard' where firm_id = $1 and system_key = 'billing'`, [firmA])
  check('the billing folder cannot be opened up', openBilling?.code === '22023', openBilling)
  const fake = await as(ownerA, `insert into public.document_types (firm_id, name, system_key) values ($1, 'My essays', 'essays') returning system_key`, [firmA]).catch((e: Error) => e)
  check('a folder an owner makes is never a system folder', !(fake instanceof Error) && (fake.rows[0] as { system_key: string | null }).system_key === null, fake instanceof Error ? fake.message : undefined)

  // My files: readable by its uploader only, not even by the owner.
  const mineId = randomUUID()
  const minePath = storagePathFor(firmA, null, mineId, 'brag-sheet.pdf')
  const tmpl = await folderOf('Templates', 'library')
  await service(
    `insert into public.documents (id, firm_id, student_id, name, title, kind, category, added_by, storage_path, original_filename, mime_type, size_bytes, file_status, type_id, uploaded_by_kind, uploaded_by_user, library)
     values ($1, $2, null, 'Brag sheet', 'Brag sheet', 'other', 'other', 'counselor', $3, 'brag-sheet.pdf', 'application/pdf', 10, 'filed', $4, 'counselor', $5, 'mine')`,
    [mineId, firmA, minePath, tmpl, counselorA],
  )
  await service(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [minePath])
  const sees = async (user: string) => (await as(user, `select 1 from public.documents where id = $1`, [mineId])).rows.length === 1
  const objects = async (user: string) => (await as(user, `select 1 from storage.objects where bucket_id = 'documents' and name = $1`, [minePath])).rows.length === 1
  check('a file in My files is readable by its uploader', (await sees(counselorA)) && (await objects(counselorA)))
  check('…and by nobody else, not even the firm’s owner', !(await sees(ownerA)) && !(await objects(ownerA)))
  check('…document_is_readable says the same', ((await as(ownerA, `select public.document_is_readable($1) r`, [mineId])).rows[0] as { r: boolean }).r === false && ((await as(counselorA, `select public.document_is_readable($1) r`, [mineId])).rows[0] as { r: boolean }).r === true)
  const ownerEdit = await as(ownerA, `update public.documents set title = 'Taken' where id = $1 returning id`, [mineId])
  const ownerDelete = await as(ownerA, `delete from public.documents where id = $1 returning id`, [mineId])
  check('…the owner can neither change nor delete it', ownerEdit.rows.length === 0 && ownerDelete.rows.length === 0)
  const ownerFile = await refused(ownerA, `select public.move_document($1, $2)`, [mineId, tmpl])
  check('…nor move it', ownerFile?.code === '42501', ownerFile)
  const steal = await as(counselorA, `update public.documents set library = 'firm', uploaded_by_user = $2 where id = $1 returning library, uploaded_by_user`, [mineId, ownerA])
  check('a library cannot be changed by a plain update', (steal.rows[0] as { library: string }).library === 'mine' && (steal.rows[0] as { uploaded_by_user: string }).uploaded_by_user === counselorA)
  const planted = randomUUID()
  await as(counselorA, `insert into public.documents (id, firm_id, name, kind, category, added_by, library, url, uploaded_by_user) values ($1, $2, 'A link', 'other', 'other', 'counselor', 'mine', 'https://example.com', $3)`, [planted, firmA, ownerA])
  check('a row a member puts in My files is their own, whoever it names', ((await service(`select uploaded_by_user u from public.documents where id = $1`, [planted])).rows[0] as { u: string }).u === counselorA)
  const withStudent = await refusal(() => service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by, library) values ($1, $2, 'x', 'other', 'other', 'counselor', 'firm')`, [firmA, kid]))
  check('a library row never has a student', withStudent?.code === '23514', withStudent)

  // Sharing it with the firm, and back.
  const notYours = await refused(ownerA, `select public.set_document_library($1, 'firm')`, [mineId])
  check('only its uploader shares a file with the firm', notYours !== undefined)
  await as(counselorA, `select public.set_document_library($1, 'firm')`, [mineId])
  check('shared with the firm, the owner reads it', await sees(ownerA))
  await as(ownerA, `insert into public.document_events (firm_id, document_id, actor_kind, actor_user, action) values ($1, $2, 'counselor', $3, 'viewed')`, [firmA, mineId, ownerA])
  const back = await refused(counselorA, `select public.set_document_library($1, 'mine')`, [mineId])
  check('…and once someone else has opened it, it cannot be made only mine again', back?.code === '22023', back)

  // Moving: any row with a student, the right kind of folder, logged.
  const essay = randomUUID()
  await as(counselorA, `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by) values ($1, $2, $3, 'Personal statement', 'essay', 'application', 'counselor')`, [essay, firmA, kid])
  const other = await folderOf('Other')
  await as(counselorA, `select public.move_document($1, $2)`, [essay, other])
  const moved = (await service(`select type_id from public.documents where id = $1`, [essay])).rows[0] as { type_id: string }
  const logged = (await service(`select action from public.document_events where document_id = $1`, [essay])).rows.map((r) => (r as { action: string }).action)
  check('an essay moves to another folder, and the move is logged', moved.type_id === other && logged.includes('moved'), logged.join())
  const toLibrary = await refused(counselorA, `select public.move_document($1, $2)`, [essay, tmpl])
  check('…never into a library folder', toLibrary?.code === '22023', toLibrary)
  const unfiled = randomUUID()
  await service(
    `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by, storage_path, file_status, uploaded_by_kind) values ($1, $2, $3, 'scan', 'other', 'other', 'counselor', $4, 'suggested', 'counselor')`,
    [unfiled, firmA, kid, storagePathFor(firmA, kid, unfiled, 'scan.pdf')],
  )
  const fileFirst = await refused(counselorA, `select public.move_document($1, $2)`, [unfiled, other])
  check('a stored file not yet filed is not moved: “File it first.”', fileFirst?.code === '22023' && fileFirst.message === 'File it first.', fileFirst)
  const intoClosed = await as(counselorA, `select public.move_document($1, $2)`, [essay, ownerFolderA]).then(() => undefined, (e: { code?: string }) => e)
  check('a counselor may move an essay into an owner-only folder', intoClosed === undefined)
  const studentFolder = await refused(counselorA, `select public.file_document($1, $2, 'x', null, null, 'typed', 'firm')`, [unfiled, other])
  check('file_document refuses a library for a student’s file', studentFolder?.code === '22023', studentFolder)

  // A live Google file: filed with file_link.
  const live = randomUUID()
  await service(
    `insert into public.documents (id, firm_id, student_id, name, kind, category, added_by, source, drive_file_id, drive_url, mime_type, file_status, uploaded_by_kind, uploaded_by_user)
     values ($1, $2, $3, 'Activities list', 'other', 'other', 'counselor', 'google_drive', 'g-1', 'https://docs.google.com/document/d/g-1', 'application/vnd.google-apps.document', 'suggested', 'counselor', $4)`,
    [live, firmA, kid, counselorA],
  )
  await as(counselorA, `select public.file_link($1, $2, 'Activities list, working copy')`, [live, other])
  const filedLive = (await service(`select file_status, type_id, title, storage_path from public.documents where id = $1`, [live])).rows[0] as { file_status: string; type_id: string; title: string; storage_path: string | null }
  check('file_link files a live Google file, nothing stored', filedLive.file_status === 'filed' && filedLive.type_id === other && filedLive.title === 'Activities list, working copy' && filedLive.storage_path === null)
  check('…and logs it', ((await service(`select action from public.document_events where document_id = $1`, [live])).rows as { action: string }[]).some((r) => r.action === 'filed_link'))
  const notLive = await refused(counselorA, `select public.file_link($1, $2, 'x')`, [essay, other])
  check('file_link refuses anything that is not a live Google file', notLive?.code === '22023', notLive)
  const drive = await as(counselorA, `update public.documents set drive_state = 'gone', drive_checked_at = now() where id = $1 returning drive_state`, [live])
  check('the Drive state is the server’s: a member’s update keeps it', (drive.rows[0] as { drive_state: string | null }).drive_state === null)

  // A member who leaves takes their own files with them.
  const leaving = randomUUID()
  const leavingPath = storagePathFor(firmA, null, leaving, 'notes.pdf')
  await service(
    `insert into public.documents (id, firm_id, name, kind, category, added_by, storage_path, file_status, type_id, uploaded_by_kind, uploaded_by_user, library) values ($1, $2, 'notes', 'other', 'other', 'counselor', $3, 'filed', $4, 'counselor', $5, 'mine')`,
    [leaving, firmA, leavingPath, tmpl, counselorA],
  )
  await service(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firmA, counselorA])
  const left = (await service(`select 1 from public.documents where id = $1`, [leaving])).rows.length
  const noted = (await service(`select 1 from public.stored_files_to_remove where path = $1`, [leavingPath])).rows.length
  check('a member who leaves: their My files rows go, and each object is queued for removal', left === 0 && noted === 1)
  check('…a file they shared with the firm stays', (await service(`select 1 from public.documents where id = $1`, [mineId])).rows.length === 1)
}

await db.close()

// ── 2. The server, behind POST /api/documents ───────────────────────────────

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY
delete process.env.VERCEL
delete process.env.NODE_ENV
delete process.env.ANTHROPIC_API_KEY

const fake = fakeSupabase()
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
for (const method of ['warn', 'error', 'info'] as const) console[method] = () => undefined

const FIRM = randomUUID()
const OTHER = randomUUID()
const OWNER = randomUUID()
const STUDENT = randomUUID()
fake.table('firms').push({ id: FIRM, name: 'Northgate College Counseling', sort_files_automatically: false })
fake.table('firm_members').push({ id: randomUUID(), firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00.000Z' })
fake.table('document_types').push({ id: randomUUID(), firm_id: FIRM, name: 'Other', sensitivity: 'standard', position: 1, archived_at: null, is_catch_all: true })
fake.users.set('owner-token', OWNER)

// Another firm's object, and a row in this firm that names it: what a member could make before the constraint.
const foreignPath = storagePathFor(OTHER, randomUUID(), randomUUID(), 'transcript.pdf')
fake.objects.set(`documents/${foreignPath}`, new TextEncoder().encode('%PDF-1.4 someone else’s file'))
const longAgo = new Date(Date.now() - 3 * 3_600_000).toISOString()
const plantedRow = (status: string) => {
  const id = randomUUID()
  fake.table('documents').push({ id, firm_id: FIRM, student_id: STUDENT, name: 'planted', title: 'planted', kind: 'other', category: 'other', added_by: 'counselor', storage_path: foreignPath, original_filename: 'planted.pdf', mime_type: 'application/pdf', size_bytes: 10, file_status: status, uploaded_by_kind: 'counselor', updated_at: longAgo, created_at: longAgo, seq: fake.table('documents').length + 1 })
  return id
}

const api = await import('../api/documents.js')
let address = 0
async function post(body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await api.POST(new Request('http://localhost/api/documents', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token', 'x-forwarded-for': `10.7.0.${address++}` }, body: JSON.stringify(body) }))
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}
const stillThere = () => fake.objects.has(`documents/${foreignPath}`)

{
  const id = plantedRow('uploading')
  await post({ action: 'settle' })
  check('clearing abandoned uploads never removes an object another row names', stillThere())
  check('…and the row that named it is gone', !fake.table('documents').some((d) => d.id === id))
}
{
  const id = plantedRow('uploading')
  fake.table('documents').find((d) => d.id === id)!.updated_at = new Date().toISOString()
  const finish = await post({ action: 'finish', documentId: id })
  check('finishing an upload whose row names another object refuses, and removes only the row', finish.status === 409 && stillThere() && !fake.table('documents').some((d) => d.id === id), finish)
}
{
  const id = plantedRow('filed')
  const open = await post({ action: 'open', documentId: id })
  check('opening such a row signs nothing', open.status === 404 && JSON.stringify(open.body).indexOf('url') === -1, open)
  fake.table('documents').splice(fake.table('documents').findIndex((d) => d.id === id), 1)
}
{
  const id = plantedRow('filed')
  const gone = await post({ action: 'delete', studentId: STUDENT })
  check('deleting a student’s files never removes an object another row names', stillThere(), gone)
  check('…and the row that named it is gone', !fake.table('documents').some((d) => d.id === id))
}
{
  const id = plantedRow('filed')
  const gone = await post({ action: 'delete', documentId: id })
  check('deleting one file never removes an object another row names', stillThere() && gone.status === 200, gone)
}

{
  // Files left behind: removed on the next load, only this firm's, never one a row still holds.
  const left = storagePathFor(FIRM, STUDENT, randomUUID(), 'left-behind.pdf')
  const heldId = randomUUID()
  const held = storagePathFor(FIRM, STUDENT, heldId, 'still-here.pdf')
  for (const p of [left, held]) fake.objects.set(`documents/${p}`, new TextEncoder().encode('%PDF-1.4'))
  fake.table('documents').push({ id: heldId, firm_id: FIRM, student_id: STUDENT, name: 'still here', title: 'still here', kind: 'other', category: 'other', added_by: 'counselor', storage_path: held, original_filename: 'still-here.pdf', mime_type: 'application/pdf', size_bytes: 8, file_status: 'filed', uploaded_by_kind: 'counselor', updated_at: new Date().toISOString(), created_at: new Date().toISOString(), seq: 999 })
  const notes = fake.table('stored_files_to_remove')
  // Ids as the fake compares them (text); the real column is a number.
  notes.push({ id: '1', firm_id: FIRM, path: left }, { id: '2', firm_id: FIRM, path: held }, { id: '3', firm_id: FIRM, path: foreignPath }, { id: '4', firm_id: OTHER, path: foreignPath })
  const settled = await post({ action: 'settle' })
  check('loading documents removes an object whose row was deleted another way', settled.status === 200 && !fake.objects.has(`documents/${left}`), settled)
  check('…but never one a row still holds', fake.objects.has(`documents/${held}`))
  check('…nor one a note of this firm names under another firm', stillThere())
  check('…and this firm’s notes are forgotten, another firm’s are left for it', fake.table('stored_files_to_remove').length === 1 && fake.table('stored_files_to_remove')[0].firm_id === OTHER, fake.table('stored_files_to_remove'))
  // A project where the migration is not pushed: loading documents works as before.
  fake.missing.add('stored_files_to_remove')
  const without = await post({ action: 'settle' })
  check('with the table missing, loading documents works as before', without.status === 200, without)
}

{
  // Only a PDF or a picture is ever served to be shown in the page.
  check('a PDF, a PNG and a JPEG open in the page', [MIME.pdf, MIME.png, MIME.jpeg].every(opensInPage))
  check('HEIC, Word, Excel, HTML, SVG and anything unnamed do not', ![MIME.heic, MIME.docx, MIME.xlsx, 'text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', '', null, undefined].some(opensInPage))
  const stored = (mime: string, name: string) => {
    const id = randomUUID()
    const path = storagePathFor(FIRM, STUDENT, id, name)
    fake.objects.set(`documents/${path}`, new TextEncoder().encode('bytes'))
    fake.table('documents').push({ id, firm_id: FIRM, student_id: STUDENT, name, title: name, kind: 'other', category: 'other', added_by: 'counselor', storage_path: path, original_filename: name, mime_type: mime, size_bytes: 5, file_status: 'filed', uploaded_by_kind: 'counselor', updated_at: new Date().toISOString(), created_at: new Date().toISOString(), opened_at: null, seq: 1000 + fake.table('documents').length })
    return id
  }
  const urlOf = (answer: { body: Record<string, unknown> }) => String((answer.body.data as { url?: string } | undefined)?.url ?? '')
  const pdf = await post({ action: 'open', documentId: stored(MIME.pdf, 'transcript.pdf'), mode: 'view' })
  check('a PDF opened to view is served to be shown', pdf.status === 200 && urlOf(pdf).includes('token=') && !urlOf(pdf).includes('download='), pdf)
  for (const [mime, name] of [[MIME.docx, 'essay.docx'], [MIME.heic, 'photo.heic'], ['text/html', 'page.html'], ['image/svg+xml', 'drawing.svg']] as const) {
    const opened = await post({ action: 'open', documentId: stored(mime, name), mode: 'view' })
    check(`a ${name.split('.')[1].toUpperCase()} file opened to view is served only as a download`, opened.status === 200 && urlOf(opened).includes('download='), opened)
  }
  const preview = readFileSync(new URL('../src/components/files/browser/PreviewWindow.tsx', import.meta.url), 'utf8')
  const row = readFileSync(new URL('../src/components/files/FileRow.tsx', import.meta.url), 'utf8')
  check('both previews show a fetched file as the type its row says, never the stored copy’s', [preview, row].every((s) => s.includes('shownInPage(await res.blob(), doc.mimeType)') && !s.includes('URL.createObjectURL(await res.blob())')))
  const shown = await import('../src/lib/files.js')
  let refused = ''
  try {
    shown.shownInPage(new Blob(['<script>'], { type: 'text/html' }), 'text/html')
  } catch (error) {
    refused = error instanceof Error ? error.message : ''
  }
  check('a file that is not a PDF or a picture is not shown in the page at all', refused.includes('Download it instead'))
}

{
  // What an upload must be, through the same route the browser uses.
  const big = await post({ action: 'start', filename: 'scan.pdf', size: 26_214_401, type: MIME.pdf, studentId: STUDENT })
  check('an upload over 25 MB is refused before anything is made', big.status === 413, big)
  for (const [name, type] of [['page.html', 'text/html'], ['drawing.svg', 'image/svg+xml'], ['run.exe', 'application/octet-stream']] as const) {
    const odd = await post({ action: 'start', filename: name, size: 100, type, studentId: STUDENT })
    check(`a ${name.split('.')[1].toUpperCase()} file is refused before anything is made`, odd.status === 415, odd)
  }
  const elsewhere = await post({ action: 'start', filename: 'a.pdf', size: 100, type: MIME.pdf, studentId: STUDENT, firmId: OTHER })
  check('an upload cannot name a firm: the firm is always the caller’s', elsewhere.status === 400, elsewhere)
  const started = await post({ action: 'start', filename: '../../Okafor, Nia: transcript (final)!.pdf', size: 100, type: MIME.pdf, studentId: STUDENT })
  const made = started.body.data as { id: string; firm_id: string; storage_path: string } | undefined
  check('an upload’s path is under the caller’s firm and its own row, with the name cleaned', started.status === 200 && Boolean(made) && isOwnStoragePath(made!) && made!.storage_path.startsWith(`${FIRM}/`) && /^[A-Za-z0-9.-]+$/.test(made!.storage_path.split('/')[3]), made?.storage_path)
  // The browser puts something else at that path than it said: an HTML page named as a PDF.
  fake.objects.set(`documents/${made!.storage_path}`, new TextEncoder().encode('<html><script>alert(1)</script></html>'))
  const finished = await post({ action: 'finish', documentId: made!.id })
  check('an upload whose first bytes are not the type it claimed is refused, and its row and object removed', finished.status === 415 && !fake.objects.has(`documents/${made!.storage_path}`) && !fake.table('documents').some((d) => d.id === made!.id), finished)
  const empty = await post({ action: 'start', filename: 'blank.pdf', size: 0, type: MIME.pdf, studentId: STUDENT })
  check('an empty file is refused', empty.status === 400, empty)
}

// ── Work cut off part-way is settled on the next load, never left "working" ──
{
  const { STUCK_SORTING_MS } = await import('../shared/files.js')
  const stuckRow = (by: 'counselor' | 'student_link', minutesAgo: number) => {
    const id = randomUUID()
    const path = storagePathFor(FIRM, STUDENT, id, 'transcript.pdf')
    fake.objects.set(`documents/${path}`, new TextEncoder().encode('%PDF-1.4 a transcript'))
    fake.table('documents').push({ id, firm_id: FIRM, student_id: STUDENT, name: 'transcript.pdf', title: 'Transcript', kind: 'other', category: 'other', added_by: 'counselor', storage_path: path, original_filename: 'transcript.pdf', mime_type: MIME.pdf, size_bytes: 10, file_status: 'sorting', uploaded_by_kind: by, type_id: null, updated_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString() })
    return id
  }
  const minutes = Math.ceil(STUCK_SORTING_MS / 60_000) + 5
  const counselors = stuckRow('counselor', minutes)
  const students = stuckRow('student_link', minutes)
  const fresh = stuckRow('counselor', 0)
  await post({ action: 'settle' })
  const statusOf = (id: string) => fake.table('documents').find((d) => d.id === id)?.file_status
  check("a counselor's file left sorting when the work was cut off waits for them to choose a folder", statusOf(counselors) === 'suggested')
  check("a student's file left sorting is filed where it can be checked", statusOf(students) === 'filed')
  check('a file still being sorted is left alone', statusOf(fresh) === 'sorting')
}

globalThis.fetch = realFetch
console.log(failed === 0 ? `\nAll ${count} file access checks passed.` : `\n${failed} of ${count} file access checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
