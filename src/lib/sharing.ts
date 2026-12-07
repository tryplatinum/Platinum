// Whether a counselor may share a document with its student, and why not.
// The database holds the same rule (migration 20261215000019: a document in a
// folder that is not open to every member is never shared); this lets the
// screen say so before anyone presses anything.

import type { DocumentType, StudentDocument } from '../types'

export type ShareState =
  /** Nothing to share: no student yet, the student's own upload (they already see it), a name or link only, or still arriving. */
  | { kind: 'none' }
  /** In a folder closed to some members. */
  | { kind: 'refused'; reason: string }
  | { kind: 'toggle'; on: boolean }

export const OWNER_ONLY_REASON = 'In an owner-only folder, so it cannot be shared with the student.'

export function shareState(doc: Pick<StudentDocument, 'kind' | 'studentId' | 'storagePath' | 'uploadedByKind' | 'fileStatus' | 'typeId' | 'sharedWithStudent'> & Partial<Pick<StudentDocument, 'source'>>, folders: readonly Pick<DocumentType, 'id' | 'sensitivity'>[]): ShareState {
  if (!doc.studentId) return { kind: 'none' }
  const folder = doc.typeId ? folders.find((f) => f.id === doc.typeId) : undefined
  const closed = Boolean(doc.typeId) && (!folder || folder.sensitivity !== 'standard')
  // A Google Doc, Sheet or Slides file kept in Drive, once filed: shared means it is listed on the student's page (Google decides who can open it).
  const liveGoogle = doc.kind !== 'essay' && !doc.storagePath && doc.source === 'google_drive' && doc.fileStatus === 'filed'
  if (doc.kind !== 'essay' && !liveGoogle) {
    if (!doc.storagePath || doc.uploadedByKind === 'student_link' || doc.fileStatus === 'uploading' || doc.fileStatus === 'sorting') return { kind: 'none' }
  }
  if (closed) return { kind: 'refused', reason: OWNER_ONLY_REASON }
  return { kind: 'toggle', on: Boolean(doc.sharedWithStudent) }
}
