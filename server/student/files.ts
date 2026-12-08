// A student's files: the list, by folder, and opening one. Service role,
// always filtered by the link's firm and student (see scope.ts).
//
// Which files: the student's own stored documents (not essays, not links) that
// either the student added (by their link or their sign-in) or a counselor
// shared with them, and that sit outside any folder or in one open to every
// member. A file in a restricted or owner-only folder is never listed or
// opened, even one the student added. A file still uploading is left out.
// Also a Google Doc, Sheet or Slides file kept in Drive that a counselor shared
// and filed in an open folder: only its title and its address are sent (never
// the Drive id or whose Drive holds it), and it opens in Google, which decides
// who may read it. Shared essays are listed by the essays read, not here.
//
// Opening is the counselors' rule: a signed link to that one object, made by
// the server and good for SIGNED_URL_SECONDS. The link is returned once and
// never logged; the event is recorded as the student's.

import { DOCUMENTS_BUCKET, SIGNED_URL_SECONDS, isOwnStoragePath, opensInPage } from '../../shared/files.js'
import type { StudentFile } from '../../shared/studentApi.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'
import { StudentActionError, failed, foldersOf, inOpenFolder, mine, type Db } from './scope.js'

const LIST_MAX = 500
const FILE_COLUMNS = 'id, firm_id, name, title, original_filename, type_id, added_on, uploaded_by_kind, shared_with_student, storage_path, mime_type, file_status, source, drive_url'

interface FileRow {
  id: string
  firm_id: string
  name: string
  title: string | null
  original_filename: string | null
  type_id: string | null
  added_on: string
  uploaded_by_kind: string | null
  shared_with_student: boolean
  storage_path: string | null
  mime_type: string | null
  file_status: string | null
  source: string | null
  drive_url: string | null
}

const GOOGLE_WORDS: Record<string, string> = {
  'application/vnd.google-apps.document': 'Google Doc',
  'application/vnd.google-apps.spreadsheet': 'Google Sheet',
  'application/vnd.google-apps.presentation': 'Google Slides',
}

/** A Google file kept in Drive, shared by a counselor and filed: listed with its address only. */
const isLiveShared = (d: FileRow) => !d.storage_path && d.source === 'google_drive' && d.shared_with_student === true && d.file_status === 'filed' && Boolean(d.drive_url) && Boolean(d.mime_type && GOOGLE_WORDS[d.mime_type])

const notFound = () => new StudentActionError(404, 'not_found', 'That file is not on your list. Refresh the page.')

/** The student's or shared, stored, not uploading, not an essay, in an open folder. */
const visible = (d: FileRow, folders: Map<string, { open: boolean }>) =>
  ((Boolean(d.storage_path) && d.file_status !== 'uploading' && (d.uploaded_by_kind === 'student_link' || d.shared_with_student === true)) || isLiveShared(d)) && inOpenFolder(d.type_id, folders)

async function files(db: Db, link: Link, documentId?: string): Promise<{ rows: FileRow[]; folders: Map<string, { name: string; open: boolean }> }> {
  let query = mine(link, db.from('documents').select(FILE_COLUMNS)).neq('kind', 'essay').or('uploaded_by_kind.eq.student_link,shared_with_student.eq.true')
  if (documentId) query = query.eq('id', documentId)
  const [found, folders] = await Promise.all([query.order('seq', { ascending: false }).limit(LIST_MAX), foldersOf(db, link.firmId)])
  if (found.error) throw failed('student files read', found.error)
  return { rows: ((found.data ?? []) as FileRow[]).filter((d) => visible(d, folders)), folders }
}

const nameOf = (d: FileRow) => d.title?.trim() || d.name?.trim() || d.original_filename || 'File'

export async function listFiles(link: Link): Promise<StudentFile[]> {
  const { rows, folders } = await files(serviceClient(), link)
  return rows.map((d) => ({
    id: d.id,
    name: nameOf(d),
    folder: d.type_id ? (folders.get(d.type_id)?.name ?? 'Not filed yet') : 'Not filed yet',
    addedOn: d.added_on,
    mine: d.uploaded_by_kind === 'student_link',
    opensInPage: opensInPage(d.mime_type),
    ...(isLiveShared(d) ? { href: d.drive_url!, what: GOOGLE_WORDS[d.mime_type!] } : {}),
  }))
}

export async function openFile(link: Link, documentId: string): Promise<{ url: string; download: boolean; name: string }> {
  const db = serviceClient()
  const { rows } = await files(db, link, documentId)
  const row = rows[0]
  // A Google file kept in Drive opens in Google, from its own address: there is nothing here to sign.
  if (!row || !row.storage_path || !isOwnStoragePath(row)) throw notFound()
  const download = !opensInPage(row.mime_type)
  const signed = await db.storage.from(DOCUMENTS_BUCKET).createSignedUrl(row.storage_path!, SIGNED_URL_SECONDS, download ? { download: row.original_filename ?? true } : undefined)
  if (signed.error || !signed.data?.signedUrl) throw new StudentActionError(404, 'not_found', 'That file could not be opened. Try again.')
  const event = await db.from('document_events').insert({ firm_id: link.firmId, document_id: row.id, actor_kind: 'student_link', action: download ? 'downloaded' : 'viewed', detail: { by: 'student' } })
  if (event.error) throw failed('student file event write', event.error)
  return { url: signed.data.signedUrl, download, name: nameOf(row) }
}
