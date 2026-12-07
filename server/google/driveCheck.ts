// How a document that came from Google Drive stands against Drive, looked at
// when someone is there: no webhooks and no schedule. The Documents tab asks
// when it opens (drive_check), for the rows not checked in the last 15
// minutes. Only the signed-in member's own Drive connection is used, so only
// the rows that came through it (uploaded_by_user, or google_doc_owner for an
// essay's doc) are checked; a colleague's rows keep their last known state.
//
//   gone       trashed in Drive, or Drive answers 404
//   no_access  Drive answers 403: this connection can no longer open it
//   newer      a stored copy older than Drive's modifiedTime
//   current    anything else
//
// Two more actions on a row: "Update the copy from Drive" (drive_update)
// replaces a stored copy's bytes in the same row, the way a linked folder's
// sync replaces a changed file, and "Save a PDF copy" (drive_pdf) makes a
// separate stored PDF of a Google Doc, Sheet or Slides file kept in Drive.
// Nothing in Drive is changed by any of them. Titles are never overwritten.

import { DOCUMENTS_BUCKET, sniffMime } from '../../shared/files.js'
import { FileError, assertFirmHasRoom, bucket, fileDocument, finishCounselorUpload, logEvent, plausibleDay, sha256, uploadingRow, type DocumentRow } from '../documentSorting.js'
import { serviceClient, type Caller } from '../supabase.js'
import { log } from '../log.js'
import { GoogleError, type Who } from './connection.js'
import { downloadDriveFile, getDriveFile } from './drive.js'
import { isGoogleNative } from './driveFiles.js'

type SignedIn = Extract<Caller, { ok: true }>
export type DriveState = 'current' | 'newer' | 'gone' | 'no_access'

/** The most rows one check looks at. */
export const DRIVE_CHECK_MAX = 50

/** What Drive's answer means for one row. Pure, so it can be checked offline. */
export function driveStateOf(row: Pick<DocumentRow, 'storage_path' | 'drive_modified_at'>, answer: { trashed?: boolean; modifiedTime?: string } | 'not_found' | 'forbidden'): DriveState {
  if (answer === 'not_found') return 'gone'
  if (answer === 'forbidden') return 'no_access'
  if (answer.trashed) return 'gone'
  if (row.storage_path && answer.modifiedTime && (!row.drive_modified_at || Date.parse(row.drive_modified_at) < Date.parse(answer.modifiedTime))) return 'newer'
  return 'current'
}

const whose = (row: DocumentRow) => (row.kind === 'essay' ? (row as { google_doc_owner?: string | null }).google_doc_owner : row.uploaded_by_user)

/**
 * Checks up to 50 rows of one student against Drive, as the signed-in member.
 * Rows read as the caller (row level security decides which); only those that
 * came through the caller's own connection are looked up. Answers the rows as
 * they now stand.
 */
export async function driveCheck(caller: SignedIn, input: { ids: string[] }): Promise<{ documents: DocumentRow[] }> {
  const ids = [...new Set(input.ids)].slice(0, DRIVE_CHECK_MAX)
  if (ids.length === 0) return { documents: [] }
  const read = await caller.client.from('documents').select('*').eq('firm_id', caller.firmId).in('id', ids).not('drive_file_id', 'is', null)
  if (read.error) throw new FileError('The documents could not be read. Try again.', 502)
  // One student at a time, as the tab asks: rows of anyone else are left for their own check.
  const first = read.data[0]?.student_id ?? null
  const rows = read.data.filter((r) => r.student_id === first && whose(r) === caller.userId)
  const who: Who = { userId: caller.userId, firmId: caller.firmId }
  const db = serviceClient()
  const now = new Date().toISOString()
  const changed: string[] = []
  for (const row of rows) {
    let answer: Parameters<typeof driveStateOf>[1]
    try {
      const file = await getDriveFile(who, row.drive_file_id!)
      answer = { trashed: file.trashed, modifiedTime: file.modifiedTime }
    } catch (error) {
      if (error instanceof GoogleError && error.status === 404) answer = 'not_found'
      else if (error instanceof GoogleError && error.status === 403) answer = 'forbidden'
      // Google needing a reconnect, or busy: stop here; what was not checked keeps its last known state.
      else break
    }
    const state = driveStateOf(row, answer)
    // A Google file kept in Drive: Drive's own time is noted too. Nothing else (its title stays as it is here).
    const live = !row.storage_path && row.kind !== 'essay' && typeof answer === 'object' && answer.modifiedTime ? { drive_modified_at: answer.modifiedTime } : {}
    const written = await db.from('documents').update({ drive_state: state, drive_checked_at: now, ...live }).eq('id', row.id).eq('firm_id', caller.firmId)
    if (written.error) {
      // Before 20261215000026 there is nowhere to keep it: nothing is checked.
      log.warn('drive_check_not_saved', { code: written.error.code ?? '' })
      break
    }
    if (state !== row.drive_state) await logEvent(db, row, { kind: 'counselor', user: caller.userId }, 'drive_checked', { state }).catch(() => undefined)
    changed.push(row.id)
  }
  if (changed.length === 0) return { documents: [] }
  const after = await caller.client.from('documents').select('*').eq('firm_id', caller.firmId).in('id', changed)
  return { documents: after.data ?? [] }
}

/** A row of the caller's firm that came through the caller's own Drive connection. */
async function ownDriveRow(caller: SignedIn, documentId: string): Promise<DocumentRow> {
  const { data, error } = await caller.client.from('documents').select('*').eq('id', documentId).eq('firm_id', caller.firmId).maybeSingle()
  if (error) throw new FileError('That document could not be read. Try again.', 502)
  if (!data || !data.drive_file_id) throw new FileError('That document is no longer there.', 404)
  if (whose(data) !== caller.userId) throw new FileError('Only the person whose Google connection added it can do this.', 403)
  return data
}

/**
 * "Update the copy from Drive": the stored copy's bytes are replaced in the
 * same row (same id, folder, title and sharing), as a linked folder's sync
 * replaces a changed file. Shows as new again.
 */
export async function updateCopy(caller: SignedIn, input: { documentId: string }): Promise<DocumentRow> {
  const row = await ownDriveRow(caller, input.documentId)
  if (!row.storage_path) throw new FileError('This one opens in Google Drive: there is no copy to update.', 400)
  const who: Who = { userId: caller.userId, firmId: caller.firmId }
  const file = await getDriveFile(who, row.drive_file_id!)
  if (file.trashed) throw new FileError('This file is no longer in Google Drive. The copy is kept as it is.', 404)
  const got = await downloadDriveFile(who, file)
  if (!got.ok) throw new GoogleError('refused', got.reason, 400)
  if (sniffMime(got.bytes) !== got.mime) throw new FileError('What Drive sent is not the kind of file it says it is.', 415)
  const db = serviceClient()
  const stored = await db.storage.from(DOCUMENTS_BUCKET).upload(row.storage_path, got.bytes, { contentType: got.mime, upsert: true })
  if (stored.error) throw new FileError('The copy could not be replaced. Try again.', 502)
  const updated = await db
    .from('documents')
    .update({ size_bytes: got.bytes.length, content_hash: sha256(got.bytes), mime_type: got.mime, drive_modified_at: file.modifiedTime ?? null, opened_at: null, drive_state: 'current', drive_checked_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('firm_id', caller.firmId)
  if (updated.error) throw new FileError('The copy could not be saved. Try again.', 502)
  await logEvent(db, row, { kind: 'counselor', user: caller.userId }, 'copy_updated', { source: 'google_drive' }).catch(() => undefined)
  const after = await caller.client.from('documents').select('*').eq('id', row.id).maybeSingle()
  if (!after.data) throw new FileError('That document is no longer there.', 404)
  return after.data
}

/**
 * "Save a PDF copy" of a Google Doc, Sheet or Slides file kept in Drive: a
 * separate stored file titled "<title> (PDF, <date>)", in the same folder,
 * with no Drive id (so the one-row-per-Drive-file rule is not touched). The
 * only way a PDF copy of a Google file is made.
 */
export async function savePdfCopy(caller: SignedIn, input: { documentId: string; today?: string }): Promise<{ document: DocumentRow | null; hidden: boolean; folderName: string }> {
  const row = await ownDriveRow(caller, input.documentId)
  if (row.storage_path || row.kind === 'essay' || !row.mime_type || !isGoogleNative(row.mime_type)) throw new FileError('Only a Google Doc, Sheet or Slides file kept in Drive can be saved as a PDF here.', 400)
  if (!row.type_id) throw new FileError('File it first.', 409)
  const who: Who = { userId: caller.userId, firmId: caller.firmId }
  const got = await downloadDriveFile(who, { id: row.drive_file_id!, name: row.name, mimeType: row.mime_type })
  if (!got.ok) throw new GoogleError('refused', got.reason, 400)
  await assertFirmHasRoom(caller.client, caller.firmId, got.bytes.length)
  const today = plausibleDay(input.today)
  const title = `${row.title ?? row.name} (PDF, ${today})`
  const library = (row as { library?: 'mine' | 'firm' | null }).library ?? undefined
  const fresh = { ...uploadingRow({ firmId: caller.firmId, studentId: row.student_id ?? undefined, filename: `${(row.title ?? row.name).slice(0, 200)}.pdf`, size: got.bytes.length, mime: 'application/pdf', by: 'counselor', userId: caller.userId, today }), title, source: 'upload' }
  const inserted = await caller.client.from('documents').insert(fresh).select('id').single()
  if (inserted.error) throw new FileError('The PDF copy could not be made. Try again.', 502)
  const stored = await bucket(caller.client).upload(fresh.storage_path, got.bytes, { contentType: 'application/pdf', upsert: false })
  if (stored.error) {
    await caller.client.from('documents').delete().eq('id', fresh.id).eq('firm_id', caller.firmId)
    throw new FileError('The PDF copy could not be stored. Try again.', 502)
  }
  await finishCounselorUpload(caller, fresh.id)
  return fileDocument(caller, { documentId: fresh.id, typeId: row.type_id, title, ...(row.student_id ? { studentId: row.student_id } : {}), ...(library ? { library } : {}) })
}
