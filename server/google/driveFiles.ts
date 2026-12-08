// Files from Google Drive, into the same pipeline as uploads.
//
//   * importDriveFile   one file a counselor picked. Done as that counselor, so
//                       row level security applies. It then waits for them like
//                       any upload: the browser asks for a suggestion next.
//   * linkFolder        ties a Drive folder to a student.
//   * syncFolder        one bounded batch of a linked folder's sync. The browser
//                       calls again until nothing is left.
//   * unlinkFolder, listFolders, importRemovedAgain
//
// There is no second pipeline. A file is copied into the `documents` bucket and
// then goes through documentSorting.ts: the check of its real type and size,
// the content hash, and the same sorting. A file from a linked folder is filed
// automatically like a student's own upload, because the person who linked the
// folder chose the student; unsure ones are marked "Check these". Its folder is
// decided before it is stored (decideFiling), so a file that belongs where only
// the owner can open it is never readable by anyone else, even for a moment.
//
// Who acts in a sync: whoever opened the page may not be the person who linked
// the folder, and a synced file may land in a folder only the owner can open.
// So a sync runs with the service role, always filtered by the caller's firm,
// uses the Google connection of the person who linked the folder, and hands
// back only the rows the caller can read (read again as the caller).
//
// Nothing here logs a file name, a folder name or a token.

import { DOCUMENTS_BUCKET, MAX_FILE_BYTES, isOwnStoragePath, sniffMime } from '../../shared/files.js'
import { randomUUID } from 'node:crypto'
import {
  GOOGLE_EXPORTABLE,
  GOOGLE_FOLDER,
  REASON,
  SYNC_BUDGET_MS,
  SYNC_LEASE_MS,
  planSync,
  storedName,
  takeBatch,
  type LinkedFolder,
  type QueueItem,
  type SkippedFile,
  type SyncState,
} from '../../shared/google.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { FIRM_FULL_MESSAGE } from '../../shared/files.js'
import { FileError, assertFirmHasRoom, bucket, decideFiling, finishCounselorUpload, firmHasRoom, logEvent, plausibleDay, removeObjects, sha256, suggestForCounselor, uploadingRow, type DocumentRow } from '../documentSorting.js'
import { serviceClient, type Caller } from '../supabase.js'
import { syncBatchLimit } from './config.js'
import { GoogleError, type Who } from './connection.js'
import { downloadDriveFile, getDriveFile, listFolderTree } from './drive.js'
import { log } from '../log.js'

type SignedIn = Extract<Caller, { ok: true }>
type FolderRow = Database['public']['Tables']['student_drive_folders']['Row']

/** The columns a signed-in person may read. sync_state and lease_until are the server's alone. */
const PUBLIC_COLUMNS = 'id, firm_id, student_id, linked_by, drive_folder_id, folder_name, drive_url, status, last_synced_at, last_error, progress_done, progress_total, skipped, missing_file_ids, removed_here_count'

type PublicFolderRow = Pick<FolderRow, 'id' | 'student_id' | 'linked_by' | 'folder_name' | 'drive_url' | 'status' | 'last_synced_at' | 'last_error' | 'progress_done' | 'progress_total' | 'skipped' | 'missing_file_ids' | 'removed_here_count'>

/** Drive file names can say a lot ("Tax return 2025.pdf"). They are kept short, and shown only to the linker and the owner. */
const NAME_MAX = 200

const folderFor = (row: PublicFolderRow, caller: SignedIn, readableMissing?: string[]): LinkedFolder => {
  const trusted = row.linked_by === caller.userId || caller.role === 'owner'
  const skipped = ((row.skipped as unknown as SkippedFile[]) ?? []).map((s) => ({ name: trusted ? s.name.slice(0, NAME_MAX) : '', reason: s.reason }))
  return {
  id: row.id,
  studentId: row.student_id,
  name: row.folder_name,
  url: row.drive_url ?? undefined,
  status: row.status as LinkedFolder['status'],
  lastSyncedAt: row.last_synced_at ?? undefined,
  lastError: row.last_error ?? undefined,
  done: row.progress_done,
  total: row.progress_total,
  // Anyone else gets the reasons with a count, never the names.
  skipped: trusted ? skipped : [...new Map(skipped.map((s) => [s.reason, s])).values()],
  skippedCount: skipped.filter((s) => trusted || s.reason).length,
  // Only the Drive ids of files this person can read anyway.
  missingFileIds: readableMissing ?? (trusted ? row.missing_file_ids : []),
  removedHere: row.removed_here_count,
  mine: row.linked_by === caller.userId,
  }
}

/** The "No longer in Drive" ids this caller may be told about: those of documents they can read. */
async function readableMissing(caller: SignedIn, rows: PublicFolderRow[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  const all = [...new Set(rows.flatMap((r) => r.missing_file_ids))]
  if (all.length === 0) return out
  // Read as the caller: row level security leaves out what only the owner may see.
  const { data, error } = await caller.client.from('documents').select('drive_file_id, student_id').eq('firm_id', caller.firmId).in('drive_file_id', all.slice(0, 500))
  if (error) throw failed('reading the stored Drive files failed', error)
  for (const row of rows) out.set(row.id, row.missing_file_ids.filter((id) => data.some((d) => d.drive_file_id === id && d.student_id === row.student_id)))
  return out
}

const failed = (doing: string, error: { message: string }) => new Error(`${doing}: ${error.message}`)
const folders = () => serviceClient().from('student_drive_folders')

const driveColumns = (file: { id: string; modifiedTime?: string; webViewLink?: string; url?: string }) => ({
  source: 'google_drive',
  drive_file_id: file.id,
  drive_url: file.webViewLink ?? file.url ?? `https://drive.google.com/open?id=${encodeURIComponent(file.id)}`,
  drive_modified_at: file.modifiedTime ?? null,
})

// ── One picked file ─────────────────────────────────────────────────────────

/** Where a Drive file Platinum already holds is, so the tray can say so and open it. */
export type Where =
  | { kind: 'essay'; essayId: string; studentId: string; studentName?: string; title: string }
  | { kind: 'file' | 'google'; documentId: string; studentId?: string; studentName?: string; title: string; folderName?: string }

export interface Imported {
  document: DocumentRow
  /** True when this Drive file was already here and nothing new was stored. */
  already: boolean
  /** With `already`: where it is. */
  where?: Where
  /** The title of a file with the very same contents that this student already has. */
  sameAs?: string
}

/** Rows that hold a copy or a link: every state but a row still waiting for its bytes. file_status is null on an essay, so a plain `neq` would miss it. */
export const NOT_UPLOADING = 'file_status.is.null,file_status.neq.uploading'

/** A Google Doc, Sheet or Slides file: kept as a link to Drive, never copied. */
export const isGoogleNative = (mimeType: string) => GOOGLE_EXPORTABLE.includes(mimeType)

/** "Kevin already has this file, in a folder only an owner can open." */
export const ownerOnlyAlready = (firstName: string | undefined) => `${firstName ?? 'This student'} already has this file, in a folder only an owner can open.`

type HeldRow = Pick<DocumentRow, 'id' | 'firm_id' | 'student_id' | 'kind' | 'name' | 'title' | 'type_id' | 'storage_path' | 'source'>

/** Where a row is, in the words the tray uses. Read as the caller. */
export async function whereOf(db: SignedIn['client'], firmId: string, row: HeldRow): Promise<Where> {
  const [student, folder] = await Promise.all([
    row.student_id ? db.from('students').select('first_name, last_name').eq('id', row.student_id).eq('firm_id', firmId).maybeSingle() : Promise.resolve({ data: null }),
    row.type_id ? db.from('document_types').select('name').eq('id', row.type_id).eq('firm_id', firmId).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const studentName = student.data ? student.data.first_name : undefined
  const title = row.title ?? row.name
  if (row.kind === 'essay' && row.student_id) return { kind: 'essay', essayId: row.id, studentId: row.student_id, ...(studentName ? { studentName } : {}), title }
  return { kind: row.storage_path ? 'file' : 'google', documentId: row.id, ...(row.student_id ? { studentId: row.student_id } : {}), ...(studentName ? { studentName } : {}), title, ...(folder.data ? { folderName: folder.data.name } : {}) }
}

async function firstNameOf(db: SignedIn['client'], firmId: string, studentId: string | undefined): Promise<string | undefined> {
  if (!studentId) return undefined
  const { data } = await db.from('students').select('first_name').eq('id', studentId).eq('firm_id', firmId).maybeSingle()
  return data?.first_name ?? undefined
}

/** Every row of this firm the caller can read that already holds this Drive file. */
async function heldRows(db: SignedIn['client'], firmId: string, driveFileId: string): Promise<DocumentRow[]> {
  const found = await db.from('documents').select('*').eq('firm_id', firmId).eq('drive_file_id', driveFileId).or(NOT_UPLOADING).limit(50)
  if (found.error) throw failed('looking for an earlier copy failed', found.error)
  return found.data
}

/**
 * Brings one picked Drive file in for the caller, who then files it like any
 * upload. A Google Doc, Sheet or Slides file stays in Drive: its row is a link
 * that opens there, and nothing is downloaded or stored. Anything else is
 * copied into storage. With a student (from a student's page) the student is
 * set; without one the file waits for a student and a folder.
 *
 * A Drive file Platinum already holds is never brought in twice: for the same
 * student (or, with no student, for anyone in the firm) the answer is where it
 * is. An essay belongs to one student, so another student's essay doc is refused.
 */
export async function importDriveFile(caller: SignedIn, input: { fileId: string; studentId?: string; today?: string }): Promise<Imported> {
  const db = caller.client
  const who: Who = { userId: caller.userId, firmId: caller.firmId }
  const file = await getDriveFile(who, input.fileId)
  if (file.mimeType === GOOGLE_FOLDER) throw new GoogleError('refused', 'That is a folder. Open it and choose files, or link it to a student.', 400)

  // The same Drive file again: the row already here is the answer.
  const held = await heldRows(db, caller.firmId, file.id)
  const same = held.find((r) => (input.studentId ? r.student_id === input.studentId : true))
  if (same) return { document: same, already: true, where: await whereOf(db, caller.firmId, same) }
  const theirEssay = held.find((r) => r.kind === 'essay')
  if (theirEssay) {
    const name = await firstNameOf(db, caller.firmId, theirEssay.student_id ?? undefined)
    throw new FileError(`This is ${name ? `${name}’s` : 'another student’s'} essay “${theirEssay.name}”. An essay belongs to one student.`, 409)
  }

  if (isGoogleNative(file.mimeType)) return importLiveGoogle(caller, file, input)

  const got = await downloadDriveFile(who, file)
  if (!got.ok) throw new GoogleError('refused', got.reason, 400)
  if (sniffMime(got.bytes) !== got.mime) throw new GoogleError('refused', REASON.wrongContents, 415)

  await assertFirmHasRoom(db, caller.firmId, got.bytes.length)
  const row = { ...uploadingRow({ firmId: caller.firmId, studentId: input.studentId, filename: storedName(file), size: got.bytes.length, mime: got.mime, by: 'counselor', userId: caller.userId, today: plausibleDay(input.today) }), ...driveColumns(file) }
  const inserted = await db.from('documents').insert(row).select('*').single()
  if (inserted.error) {
    if (inserted.error.code === '23503') throw new FileError('That student was not found.', 404)
    if (inserted.error.code === '23505') return alreadyAfterRace(caller, file.id, input.studentId)
    throw failed('creating the imported file failed', inserted.error)
  }
  // As the caller: storage lets a member write only to the exact path of a row that is waiting for its file.
  const stored = await bucket(db).upload(row.storage_path, got.bytes, { contentType: got.mime, upsert: false })
  if (stored.error) {
    await db.from('documents').delete().eq('id', row.id).eq('firm_id', caller.firmId)
    throw failed('storing the imported file failed', stored.error)
  }
  // The same step an upload goes through: the stored object is read back and checked, its hash recorded.
  const document = await finishCounselorUpload(caller, row.id)

  let sameAs: string | undefined
  if (input.studentId && document.content_hash) {
    const twin = await db.from('documents').select('title, name').eq('firm_id', caller.firmId).eq('student_id', input.studentId).eq('content_hash', document.content_hash).neq('id', document.id).or(NOT_UPLOADING).limit(1)
    sameAs = twin.data?.[0] ? (twin.data[0].title ?? twin.data[0].name) : undefined
  }
  return { document, already: false, sameAs }
}

/**
 * The unique index refused a second row for this student: another request got
 * there first (the answer is that row), or the row is one the caller cannot
 * read (filed where only an owner can open it), which is said in those words.
 */
async function alreadyAfterRace(caller: SignedIn, driveFileId: string, studentId: string | undefined): Promise<Imported> {
  const again = (await heldRows(caller.client, caller.firmId, driveFileId)).find((r) => (studentId ? r.student_id === studentId : !r.student_id))
  if (again) return { document: again, already: true, where: await whereOf(caller.client, caller.firmId, again) }
  // The other request is still storing its copy (its row is "uploading"): it is the same file, arriving now.
  if (studentId) {
    const arriving = await caller.client.from('documents').select('*').eq('firm_id', caller.firmId).eq('student_id', studentId).eq('drive_file_id', driveFileId).eq('file_status', 'uploading').maybeSingle()
    if (arriving.data) return { document: arriving.data, already: true, where: await whereOf(caller.client, caller.firmId, arriving.data) }
  }
  throw new FileError(ownerOnlyAlready(await firstNameOf(caller.client, caller.firmId, studentId)), 409)
}

/** The row of a Google Doc, Sheet or Slides file that stays in Drive: a title and a link. Waits to be filed like an upload. */
async function importLiveGoogle(caller: SignedIn, file: { id: string; name: string; mimeType: string; modifiedTime?: string; webViewLink?: string }, input: { studentId?: string; today?: string }): Promise<Imported> {
  const row = {
    id: randomUUID(),
    firm_id: caller.firmId,
    student_id: input.studentId ?? null,
    name: file.name.slice(0, NAME_MAX) || 'Google file',
    title: file.name.slice(0, NAME_MAX) || 'Google file',
    kind: 'other',
    category: 'other',
    added_on: plausibleDay(input.today),
    added_by: 'counselor',
    mime_type: file.mimeType,
    uploaded_by_kind: 'counselor',
    uploaded_by_user: caller.userId,
    file_status: 'sorting',
    ...driveColumns(file),
  }
  const inserted = await caller.client.from('documents').insert(row).select('*').single()
  if (inserted.error) {
    if (inserted.error.code === '23503') throw new FileError('That student was not found.', 404)
    if (inserted.error.code === '23505') return alreadyAfterRace(caller, file.id, input.studentId)
    throw failed('adding the Google file failed', inserted.error)
  }
  await logEvent(caller.client, inserted.data, { kind: 'counselor', user: caller.userId }, 'uploaded', { by: 'counselor', source: 'google_drive', live: true })
  return { document: inserted.data, already: false }
}

/**
 * The suggestion for a picked Google Doc, Sheet or Slides file: the same
 * sorting as an upload, read from a PDF Google makes in memory for this one
 * call (nothing is stored). Waits for the counselor either way. Any other row
 * goes through suggestForCounselor.
 */
export async function suggestFor(caller: SignedIn, documentId: string): Promise<DocumentRow> {
  const { data: row, error } = await caller.client.from('documents').select('*').eq('id', documentId).eq('firm_id', caller.firmId).maybeSingle()
  if (error) throw failed('reading the document failed', error)
  if (!row || row.storage_path || row.source !== 'google_drive' || !row.drive_file_id || row.kind === 'essay') return suggestForCounselor(caller, documentId)
  if (row.file_status !== 'sorting') return row
  let patch: Database['public']['Tables']['documents']['Update']
  try {
    const got = await downloadDriveFile({ userId: caller.userId, firmId: caller.firmId }, { id: row.drive_file_id, name: row.name, mimeType: row.mime_type ?? '' })
    patch = got.ok ? await suggestionPatch(caller.client, row, got.bytes) : { needs_check: true }
  } catch {
    patch = { needs_check: true }
  }
  const saved = await caller.client.from('documents').update({ ...patch, file_status: 'suggested' }).eq('id', row.id).eq('file_status', 'sorting').select('*').maybeSingle()
  if (saved.error) throw failed('saving the suggestion failed', saved.error)
  return saved.data ?? row
}

/** What decideFiling would file it as, kept as a suggestion: the counselor still files it. */
async function suggestionPatch(db: SignedIn['client'], row: DocumentRow, bytes: Uint8Array): Promise<Database['public']['Tables']['documents']['Update']> {
  const decided = await decideFiling(db, row, bytes)
  const suggestion = decided.patch.ai_suggestion
  return suggestion ? { ai_suggestion: suggestion, needs_check: decided.patch.needs_check ?? false } : { type_id: decided.patch.type_id ?? null, needs_check: true }
}

// ── Linked folders ──────────────────────────────────────────────────────────

export async function listFolders(caller: SignedIn, studentId: string): Promise<LinkedFolder[]> {
  // The student is read as the caller first, so this answers only about a student of their own firm.
  const student = await caller.client.from('students').select('id').eq('id', studentId).eq('firm_id', caller.firmId).maybeSingle()
  if (student.error) throw failed('reading the student failed', student.error)
  if (!student.data) return []
  // File names and Drive ids are not granted to signed-in people on this table: they are read here and cut down per person.
  const { data, error } = await folders().select(PUBLIC_COLUMNS).eq('firm_id', caller.firmId).eq('student_id', studentId).order('created_at').limit(100)
  if (error) throw failed('reading linked folders failed', error)
  const missing = await readableMissing(caller, data)
  return data.map((row) => folderFor(row, caller, missing.get(row.id)))
}

/** Ties a Drive folder to a student. The first sync is the browser's next call. */
export async function linkFolder(caller: SignedIn, input: { folderId: string; studentId: string }): Promise<LinkedFolder> {
  const student = await caller.client.from('students').select('id').eq('id', input.studentId).eq('firm_id', caller.firmId).maybeSingle()
  if (student.error) throw failed('reading the student failed', student.error)
  if (!student.data) throw new FileError('That student was not found.', 404)
  const folder = await getDriveFile({ userId: caller.userId, firmId: caller.firmId }, input.folderId)
  if (folder.mimeType !== GOOGLE_FOLDER) throw new GoogleError('refused', 'Choose a folder to link, not a file.', 400)

  const { data, error } = await folders()
    .insert({ firm_id: caller.firmId, student_id: input.studentId, linked_by: caller.userId, drive_folder_id: folder.id, folder_name: folder.name.slice(0, 300) || 'Folder', drive_url: folder.webViewLink ?? null, status: 'syncing' })
    .select(PUBLIC_COLUMNS)
    .single()
  if (error) throw error.code === '23505' ? new FileError('That folder is already linked to this student.', 409) : failed('linking the folder failed', error)
  return folderFor(data, caller)
}

/** Removes the link. Files already imported stay exactly as they are. */
export async function unlinkFolder(caller: SignedIn, id: string): Promise<{ removed: string }> {
  const { data, error } = await folders().delete().eq('id', id).eq('firm_id', caller.firmId).select('id')
  if (error) throw failed('unlinking the folder failed', error)
  if (data.length === 0) throw new FileError('That linked folder was not found.', 404)
  return { removed: id }
}

/** "Unless they ask": forgets which files were deleted here, so the next sync brings them back. */
export async function importRemovedAgain(caller: SignedIn, id: string): Promise<LinkedFolder> {
  const row = await folderRow(caller, id)
  const state = (row.sync_state ?? {}) as SyncState
  const { data, error } = await folders()
    .update({ sync_state: { ...state, removedHere: [], queue: [] } as unknown as Json, removed_here_count: 0 })
    .eq('id', id)
    .eq('firm_id', caller.firmId)
    .select(PUBLIC_COLUMNS)
    .single()
  if (error) throw failed('saving the folder failed', error)
  return folderFor(data, caller)
}

async function folderRow(caller: SignedIn, id: string): Promise<FolderRow> {
  const { data, error } = await folders().select('*').eq('id', id).eq('firm_id', caller.firmId).maybeSingle()
  if (error) throw failed('reading the linked folder failed', error)
  if (!data) throw new FileError('That linked folder was not found.', 404)
  return data
}

// ── Sync ────────────────────────────────────────────────────────────────────

export interface SyncResult {
  folder: LinkedFolder
  /** True when there is more to do: the browser calls again. */
  more: boolean
  /** True when another call is syncing this folder right now. Nothing was done by this one. */
  busy: boolean
  /** Rows imported or replaced by this call, as the caller may read them. */
  documents: DocumentRow[]
}

/** For tests: the clock a sync measures its time with. */
export const syncClock = { now: () => Date.now() }

/**
 * One batch of a linked folder's sync, made to fit a 60-second function.
 *
 * The first call looks at the whole folder and decides what to do (planSync):
 * what is new, what changed, what is gone. That list is saved on the folder.
 * This call and the ones after it work through it, a file at a time, saving
 * after each, and stop taking new files after about 40 seconds. A call that is
 * cut off loses nothing: the next one carries on from what was saved, and a
 * file already imported is never imported twice (the Drive id is unique per
 * student, and a row left half-made is removed and done again).
 */
export async function syncFolder(caller: SignedIn, input: { id: string; today?: string; restart?: boolean }): Promise<SyncResult> {
  const startedAt = syncClock.now()
  const before = await folderRow(caller, input.id)

  // One sync at a time. The lease runs out by itself if this call dies.
  const nowIso = new Date(startedAt).toISOString()
  const leased = await folders()
    .update({ lease_until: new Date(startedAt + SYNC_LEASE_MS).toISOString() })
    .eq('id', before.id)
    .eq('firm_id', caller.firmId)
    .or(`lease_until.is.null,lease_until.lt.${nowIso}`)
    .select('*')
  if (leased.error) throw failed('starting the sync failed', leased.error)
  const row = leased.data[0]
  if (!row) return { folder: folderFor(before, caller, (await readableMissing(caller, [before])).get(before.id)), more: true, busy: true, documents: [] }

  const touched: string[] = []
  let state = (row.sync_state ?? {}) as SyncState
  let patch: Database['public']['Tables']['student_drive_folders']['Update'] = {}
  const save = async (change: Database['public']['Tables']['student_drive_folders']['Update']) => {
    patch = { ...patch, ...change }
    // A file deleted here while this sync runs was written by another request: keep it.
    const fresh = await folders().select('sync_state').eq('id', row.id).maybeSingle()
    const removedHere = [...new Set([...(state.removedHere ?? []), ...(((fresh.data?.sync_state ?? {}) as SyncState).removedHere ?? [])])]
    state = { ...state, removedHere, queue: state.queue?.filter((q) => !removedHere.includes(q.id)) }
    const { error } = await folders().update({ ...change, sync_state: state as unknown as Json, removed_here_count: removedHere.length }).eq('id', row.id).eq('firm_id', caller.firmId)
    if (error) throw failed('saving the sync failed', error)
  }

  try {
    if (!row.linked_by) throw new GoogleError('reconnect', 'The person who linked this folder has left the firm. Unlink it and link it again.', 409)
    // The linker's connection, and only as a connection of this firm: someone who has left it syncs nothing.
    const linker: Who = { userId: row.linked_by, firmId: row.firm_id }

    // ── Decide what to do, unless a sync is already part-way ──
    if (input.restart || row.status !== 'syncing' || !state.queue?.length) {
      const tree = await listFolderTree(linker, row.drive_folder_id)
      const held = await serviceClient().from('documents').select('id, drive_file_id, drive_modified_at, file_status, storage_path').eq('firm_id', row.firm_id).eq('student_id', row.student_id).not('drive_file_id', 'is', null)
      if (held.error) throw failed('reading the stored Drive files failed', held.error)
      const plan = planSync({
        listed: tree.listed,
        known: held.data.map((d) => ({ driveFileId: d.drive_file_id!, documentId: d.id, driveModifiedAt: d.drive_modified_at, fileStatus: d.file_status })),
        state,
        truncated: tree.truncated,
        tooDeep: tree.tooDeep,
        maxBytes: MAX_FILE_BYTES,
      })
      // Rows an interrupted import left half-made go, with whatever part of the object arrived. They are in the queue again.
      const unfinished = held.data.filter((d) => plan.unfinished.includes(d.id))
      if (unfinished.length) {
        await removeObjects(serviceClient(), unfinished.flatMap((d) => (d.storage_path ? [d.storage_path] : []))).catch(() => undefined)
        await serviceClient().from('documents').delete().eq('firm_id', row.firm_id).eq('file_status', 'uploading').in('id', unfinished.map((d) => d.id))
      }
      state = { ...state, queue: plan.queue, known: plan.known }
      await save({ status: 'syncing', last_error: null, skipped: plan.skipped as unknown as Json, missing_file_ids: plan.missing, progress_done: 0, progress_total: plan.queue.length })
    }

    // ── Work through the list until the time is up ──
    const queue = state.queue ?? []
    const goOn = takeBatch(queue, startedAt, syncClock.now, SYNC_BUDGET_MS, syncBatchLimit())
    let taken = 0
    let done = patch.progress_done ?? row.progress_done
    const skipped = [...((patch.skipped ?? row.skipped) as unknown as SkippedFile[])]
    while (goOn(taken)) {
      const item = queue[taken++]
      let outcome: { documentId?: string; skipped?: string }
      try {
        outcome = await importQueued(row, linker, item, input.today)
      } catch (error) {
        // Google needing a reconnect, or being unreachable, stops the sync where it is. Anything else is this one
        // file's problem: it is listed as left out and the sync moves on, so one bad file never blocks a folder.
        if (error instanceof GoogleError) throw error
        log.error('google drive file not imported', {}, error)
        outcome = { skipped: REASON.failed }
      }
      done++
      if (outcome.documentId) touched.push(outcome.documentId)
      if (outcome.skipped) skipped.push({ name: item.name, reason: outcome.skipped })
      state = {
        ...state,
        queue: queue.slice(taken),
        known: outcome.documentId ? [...new Set([...(state.known ?? []), item.id])] : state.known,
        // Left out for a reason found only by reading it: not read again until Drive says it changed.
        settled: outcome.skipped ? { ...state.settled, [item.id]: { at: item.modifiedTime ?? '', reason: outcome.skipped } } : state.settled,
      }
      await save({ progress_done: done, skipped: skipped as unknown as Json })
    }
    if ((state.queue ?? []).length === 0) await save({ status: 'idle', last_synced_at: new Date(syncClock.now()).toISOString(), last_error: null })
  } catch (error) {
    if (error instanceof GoogleError && (error.code === 'reconnect' || error.code === 'not_connected')) {
      await save({ status: 'reconnect', last_error: 'Reconnect Google to sync.' }).catch(() => undefined)
    } else {
      // What was saved stays, so the next call carries on from there.
      if (!(error instanceof GoogleError)) log.error('google drive sync stopped', {}, error)
      await save({ status: 'error', last_error: error instanceof GoogleError || error instanceof FileError ? error.message.slice(0, 300) : 'The sync stopped. Try “Sync now” again.' }).catch(() => undefined)
    }
  } finally {
    await folders().update({ lease_until: null }).eq('id', row.id).eq('firm_id', caller.firmId)
  }

  const after = await folders().select(PUBLIC_COLUMNS).eq('id', row.id).eq('firm_id', caller.firmId).maybeSingle()
  const shown = after.data ?? row
  const folder = folderFor(shown, caller, (await readableMissing(caller, [shown])).get(shown.id))
  // Read as the caller: a file that went where only the owner can open it is not handed to anyone else.
  const documents = touched.length ? ((await caller.client.from('documents').select('*').eq('firm_id', caller.firmId).in('id', touched)).data ?? []) : []
  return { folder, more: folder.status === 'syncing' && folder.done < folder.total, busy: false, documents }
}

/** The same contents already stored for this student: stored once. */
export const isDuplicate = (hash: string, held: { content_hash: string | null; drive_file_id: string | null; file_status: string | null }[], driveFileId: string) =>
  held.some((d) => d.content_hash === hash && d.drive_file_id !== driveFileId && d.file_status !== 'uploading')

/** A stored object's path must be this firm's and this document's before the service role writes to it. */
const ownPath = isOwnStoragePath

/**
 * One file of a sync: a new file is checked, its folder decided, and only then
 * stored, already filed; a changed one replaces the stored copy and keeps its
 * folder and title. Returns the document it wrote, or why the file was left out.
 */
async function importQueued(folder: FolderRow, linker: Who, item: QueueItem, today?: string): Promise<{ documentId?: string; skipped?: string }> {
  const db = serviceClient()
  // A Google Doc, Sheet or Slides file that is already here as a link: only Drive's time is noted. Copies taken before stay copies.
  if (item.change === 'changed' && item.documentId && isGoogleNative(item.mimeType)) {
    const live = await db.from('documents').select('id, storage_path').eq('id', item.documentId).eq('firm_id', folder.firm_id).eq('student_id', folder.student_id).eq('drive_file_id', item.id).maybeSingle()
    if (live.error) throw failed('reading the Google file failed', live.error)
    if (live.data && !live.data.storage_path) {
      const noted = await db.from('documents').update({ drive_modified_at: item.modifiedTime ?? null }).eq('id', live.data.id).eq('firm_id', folder.firm_id)
      if (noted.error) throw failed('saving the Google file failed', noted.error)
      return { documentId: live.data.id }
    }
  }
  const got = await downloadDriveFile(linker, item)
  if (!got.ok) return { skipped: got.reason }
  // A new Google Doc, Sheet or Slides file stays in Drive: filed from the PDF Google made in memory, and only a link is kept.
  if (item.change === 'new' && isGoogleNative(item.mimeType)) return importQueuedLive(folder, linker, item, got.bytes, today)
  // The checks every upload gets, on the bytes in hand: within the size limit, and really the type it claims.
  if (got.bytes.length > MAX_FILE_BYTES) return { skipped: REASON.tooLarge }
  if (sniffMime(got.bytes) !== got.mime) return { skipped: REASON.wrongContents }
  const hash = sha256(got.bytes)

  if (item.change === 'changed' && item.documentId) {
    // Only the very row this sync is about: this firm, this student, this Drive file.
    const current = await db.from('documents').select('*').eq('id', item.documentId).eq('firm_id', folder.firm_id).eq('student_id', folder.student_id).eq('drive_file_id', item.id).maybeSingle()
    if (current.error) throw failed('reading the stored copy failed', current.error)
    const doc = current.data
    // Deleted here in the meantime, or no longer the row it was: it is left alone.
    if (!doc || !doc.storage_path || !ownPath(doc)) return {}
    const changed = doc.content_hash !== hash
    if (changed) {
      const stored = await db.storage.from(DOCUMENTS_BUCKET).upload(doc.storage_path, got.bytes, { contentType: got.mime, upsert: true })
      if (stored.error) throw failed('replacing the stored copy failed', stored.error)
    }
    // A replaced copy shows as new again, in the folder and under the title it already had.
    const updated = await db
      .from('documents')
      .update({ drive_modified_at: item.modifiedTime ?? null, ...(changed ? { size_bytes: got.bytes.length, content_hash: hash, mime_type: got.mime, opened_at: null } : {}) })
      .eq('id', doc.id)
      .eq('firm_id', folder.firm_id)
    if (updated.error) throw failed('saving the replaced copy failed', updated.error)
    if (changed) await logEvent(db, doc, { kind: 'system' }, 'uploaded', { source: 'google_drive', replaced: true })
    return { documentId: doc.id }
  }

  const held = await db.from('documents').select('content_hash, drive_file_id, file_status').eq('firm_id', folder.firm_id).eq('student_id', folder.student_id).eq('content_hash', hash)
  if (held.error) throw failed('checking for the same file failed', held.error)
  if (isDuplicate(hash, held.data, item.id)) return { skipped: REASON.duplicate }

  // A row for this Drive file already there? Half-made by a call that died: it goes and the file is done again.
  // Otherwise it is already imported (another request got there first).
  const there = await db.from('documents').select('id, firm_id, storage_path, file_status').eq('firm_id', folder.firm_id).eq('student_id', folder.student_id).eq('drive_file_id', item.id).maybeSingle()
  if (there.error) throw failed('reading the earlier copy failed', there.error)
  if (there.data && there.data.file_status !== 'uploading') return {}
  if (there.data) {
    if (ownPath(there.data)) await removeObjects(db, [there.data.storage_path!]).catch(() => undefined)
    await db.from('documents').delete().eq('id', there.data.id).eq('firm_id', folder.firm_id).eq('file_status', 'uploading')
  }

  // The firm's total (FIRM_STORAGE_BYTES): a file that would pass it is left in Drive and listed as skipped, with the reason.
  if (!(await firmHasRoom(db, folder.firm_id, got.bytes.length))) return { skipped: FIRM_FULL_MESSAGE }

  // Decide the folder first, from the bytes in memory. Nothing is stored yet, so nobody can read it yet.
  const draft = { ...uploadingRow({ firmId: folder.firm_id, studentId: folder.student_id, filename: storedName(item), size: got.bytes.length, mime: got.mime, by: 'counselor', userId: linker.userId, today: plausibleDay(today) }), ...driveColumns(item) }
  const filing = await decideFiling(db, draft as unknown as DocumentRow, got.bytes, item.hint)

  // The object first, then the row, written once and already filed: who may read it is settled from its first moment.
  const stored = await db.storage.from(DOCUMENTS_BUCKET).upload(draft.storage_path, got.bytes, { contentType: got.mime, upsert: false })
  if (stored.error) throw failed('storing the imported file failed', stored.error)
  const inserted = await db.from('documents').insert({ ...draft, ...filing.patch, size_bytes: got.bytes.length, content_hash: hash, file_status: 'filed', sorted_by: 'auto' }).select('id, firm_id').single()
  if (inserted.error) {
    await removeObjects(db, [draft.storage_path]).catch(() => undefined)
    // Already here (another request got there first): nothing more to do.
    if (inserted.error.code === '23505') return {}
    throw failed('creating the imported file failed', inserted.error)
  }
  await logEvent(db, inserted.data, { kind: 'counselor', user: linker.userId }, 'uploaded', { by: 'counselor', source: 'google_drive' })
  await logEvent(db, inserted.data, { kind: 'system' }, 'auto_sorted', filing.detail)
  return { documentId: draft.id }
}

/** One new Google Doc, Sheet or Slides file of a sync: its folder decided from the bytes in memory, then a row that links to Drive, already filed. Nothing is stored. */
async function importQueuedLive(folder: FolderRow, linker: Who, item: QueueItem, bytes: Uint8Array, today?: string): Promise<{ documentId?: string; skipped?: string }> {
  const db = serviceClient()
  const there = await db.from('documents').select('id').eq('firm_id', folder.firm_id).eq('student_id', folder.student_id).eq('drive_file_id', item.id).maybeSingle()
  if (there.error) throw failed('reading the earlier copy failed', there.error)
  if (there.data) return {}
  const draft = {
    id: randomUUID(),
    firm_id: folder.firm_id,
    student_id: folder.student_id,
    name: item.name.slice(0, NAME_MAX) || 'Google file',
    title: item.name.slice(0, NAME_MAX) || 'Google file',
    kind: 'other',
    category: 'other',
    added_on: plausibleDay(today),
    added_by: 'counselor',
    mime_type: item.mimeType,
    uploaded_by_kind: 'counselor',
    uploaded_by_user: linker.userId,
    ...driveColumns(item),
  }
  const filing = await decideFiling(db, { ...draft, file_status: 'sorting' } as unknown as DocumentRow, bytes, item.hint)
  const inserted = await db.from('documents').insert({ ...draft, ...filing.patch, file_status: 'filed', sorted_by: 'auto' }).select('id, firm_id').single()
  if (inserted.error) {
    if (inserted.error.code === '23505') return {}
    throw failed('adding the Google file failed', inserted.error)
  }
  await logEvent(db, inserted.data, { kind: 'counselor', user: linker.userId }, 'uploaded', { by: 'counselor', source: 'google_drive', live: true })
  await logEvent(db, inserted.data, { kind: 'system' }, 'auto_sorted', filing.detail)
  return { documentId: draft.id }
}
