// Derived facts about stored files and folders, so the student's Documents
// tab, the firm-wide Documents screen and the upload tray all agree.
//
// A stored file is a document with a storagePath. Essays and the older
// name-or-link rows have none and are never treated as files to sort.

import { MIME, opensInPage } from '../../shared/files.js'
import type { AppData, DocumentType, ID, Student, StudentDocument } from '../types'
import { fullName } from './derive.js'
import { entryKindOf, isFileKind } from './docEntries.js'

/**
 * A row the files views list: a stored file, a live Google file or a
 * name-or-link row, never an essay and never an upload still on its way. The
 * one rule is the read model's (docEntries.ts); these helpers are its files-only view.
 */
const isListedFile = (d: StudentDocument) => isFileKind(entryKindOf(d))

export const isStoredFile = (doc: StudentDocument) => Boolean(doc.storagePath)

export const fileTitle = (doc: StudentDocument) => doc.title ?? doc.name

/**
 * A fetched file made ready to show in the page, as the type its row says it
 * is (a PDF or a picture), never as whatever type the stored copy claims. Any
 * other file is not shown in the page at all.
 */
export function shownInPage(blob: Blob, mimeType: string | undefined): string {
  if (!opensInPage(mimeType)) throw new Error('This file cannot be shown here. Download it instead.')
  return URL.createObjectURL(new Blob([blob], { type: mimeType }))
}

/** The firm's folders for students, in the firm's own order. Library folders (My files, Firm files) are not among them. */
export function foldersInOrder(data: AppData): DocumentType[] {
  return data.documentTypes.filter((f) => f.scope !== 'library').sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
}

/** Folders that still take new files. */
export const openFolders = (data: AppData) => foldersInOrder(data).filter((f) => !f.archivedAt)

export const folderById = (data: AppData, id: ID | undefined) => data.documentTypes.find((f) => f.id === id)

const FOLDER_FOR_CATEGORY: Record<string, string> = { academic: 'Transcripts and grades', testing: 'Test scores', application: 'Applications', recommendation: 'Recommendations', financial: 'Financial aid' }

/** The folder a document shows under. An older row with no folder goes by its category, or else under the catch-all. */
export function folderOf(data: AppData, doc: StudentDocument): DocumentType | undefined {
  return folderById(data, doc.typeId) ?? data.documentTypes.find((f) => f.name === FOLDER_FOR_CATEGORY[doc.category]) ?? catchAllFolder(data)
}

/**
 * A list of documents as a student's page shows it: under each folder that holds
 * something, in the firm's order, and then the ones with no folder to go under
 * (a firm with no folders at all, or none still open). A document is never left out.
 */
export function filesByFolder(data: AppData, docs: StudentDocument[]): { folders: { folder: DocumentType; docs: StudentDocument[] }[]; loose: StudentDocument[] } {
  const under = new Map<ID, StudentDocument[]>()
  const loose: StudentDocument[] = []
  for (const doc of docs) {
    const folder = folderOf(data, doc)
    if (folder) under.set(folder.id, [...(under.get(folder.id) ?? []), doc])
    else loose.push(doc)
  }
  return { folders: foldersInOrder(data).flatMap((folder) => (under.has(folder.id) ? [{ folder, docs: under.get(folder.id)! }] : [])), loose }
}

/** The folder new files fall into when nothing better is known. */
export const catchAllFolder = (data: AppData) => openFolders(data).find((f) => f.name === 'Other') ?? openFolders(data).at(-1)

/** A student's upload the AI has not filed yet. Shown to the counselor as "Sorting…". */
export const isSorting = (doc: StudentDocument) => isStoredFile(doc) && doc.uploadedByKind === 'student_link' && doc.fileStatus === 'sorting'

/** Filed, but marked for a person to look at: the AI was not sure, failed, or sorting is switched off. */
export const needsCheck = (doc: StudentDocument) => isStoredFile(doc) && doc.fileStatus === 'filed' && Boolean(doc.needsCheck)

/** Filed and never opened by a counselor. */
export const isNewFile = (doc: StudentDocument) => isStoredFile(doc) && doc.fileStatus === 'filed' && !doc.openedAt

/** A counselor's upload that no person has filed yet. Listed under Unsorted on its student's page until it is filed. */
export const isWaiting = (doc: StudentDocument) => isStoredFile(doc) && doc.uploadedByKind === 'counselor' && (doc.fileStatus === 'sorting' || doc.fileStatus === 'suggested')

/**
 * A student's files: older name-or-link rows, live Google files, filed files,
 * and the student's own uploads still being sorted. Never essays (the read
 * model in docEntries.ts lists those with everything else), and never a
 * counselor's upload that is still waiting to be filed.
 */
export function studentFiles(data: AppData, studentId: ID): StudentDocument[] {
  return data.documents
    .filter((d) => d.studentId === studentId && isListedFile(d) && (!isStoredFile(d) || d.fileStatus === 'filed' || isSorting(d)))
    .sort((a, b) => b.addedOn.localeCompare(a.addedOn))
}

const active = (data: AppData) => new Set(data.students.filter((s) => !s.archived).map((s) => s.id))

/** "Waiting for you": counselor uploads not yet filed, newest first. */
export const waitingFiles = (data: AppData) => data.documents.filter(isWaiting)

/** "Check these", across the firm's active students. */
export function filesToCheck(data: AppData): StudentDocument[] {
  const students = active(data)
  return data.documents.filter((d) => needsCheck(d) && students.has(d.studentId))
}

/** Who added a file, in a word or two. */
export function uploadedBy(doc: StudentDocument, student: Student | undefined, me: ID | undefined): string {
  if (doc.uploadedByKind === 'student_link' || doc.addedBy === 'student') return student?.firstName ?? 'The student'
  if (doc.addedBy === 'parent') return 'Parent'
  if (isStoredFile(doc) && doc.uploadedByUser && doc.uploadedByUser !== me) return 'A colleague'
  return 'You'
}

/** "PDF", "Photo", "Word", "Excel": a short tag for the kind of file. */
export function fileKind(doc: Pick<StudentDocument, 'mimeType' | 'url' | 'name'>): string {
  switch (doc.mimeType) {
    case MIME.pdf:
      return 'PDF'
    case MIME.jpeg:
    case MIME.png:
    case MIME.heic:
      return 'Photo'
    case MIME.docx:
      return 'Word'
    case MIME.xlsx:
      return 'Excel'
    default:
      return doc.url ? 'Link' : 'Note'
  }
}

/** PDFs and ordinary images open in the preview panel. Everything else downloads. */
export const canPreview = (doc: StudentDocument) => opensInPage(doc.mimeType)

/** A file the same student already has with the same contents. */
export function duplicateOf(data: AppData, studentId: ID | undefined, hash: string | undefined, exceptId?: ID): StudentDocument | undefined {
  if (!studentId || !hash) return undefined
  return data.documents.find((d) => d.id !== exceptId && d.studentId === studentId && d.contentHash === hash && d.fileStatus !== 'uploading')
}

/** "Suggested: put this under Maya Chen, Test scores, as “SAT score report, Aug 2026”", in plain words. */
export function suggestionLine(data: AppData, doc: StudentDocument): string | undefined {
  const suggestion = doc.aiSuggestion
  const folder = folderById(data, suggestion?.typeId)
  if (!suggestion || !folder) return undefined
  const student = data.students.find((s) => s.id === doc.studentId)
  return `Suggested: put this under ${student ? `${fullName(student)}, ` : ''}${folder.name}, as “${suggestion.title}”`
}

// ── The drive: what each place holds ────────────────────────────────────────
// The file browser (components/files/browser) asks these. They are pure, so the
// firm-wide screen and a student's tab always agree, and so they can be checked offline.

/** Everything a files screen may list: every document that is not an essay, for an active student or for no student yet. */
export function listableFiles(data: AppData, studentId?: ID): StudentDocument[] {
  const students = active(data)
  return data.documents.filter((d) => isListedFile(d) && !d.library && (studentId ? d.studentId === studentId : !d.studentId || students.has(d.studentId)))
}

/** "To file": uploads waiting for a person, then files filed without one choosing. For the firm, or for one student. */
export function filesToFile(data: AppData, studentId?: ID): { waiting: StudentDocument[]; check: StudentDocument[] } {
  const mine = (d: StudentDocument) => !studentId || d.studentId === studentId
  return { waiting: waitingFiles(data).filter(mine), check: filesToCheck(data).filter(mine) }
}

const newestFirst = (a: StudentDocument, b: StudentDocument) => b.addedOn.localeCompare(a.addedOn) || fileTitle(a).localeCompare(fileTitle(b))

/** "Recent": stored files that are filed, or that a student just added and the AI is still sorting, newest first. */
export function recentFiles(data: AppData, studentId?: ID): StudentDocument[] {
  return listableFiles(data, studentId)
    .filter((d) => isStoredFile(d) && d.studentId && (d.fileStatus === 'filed' || isSorting(d)))
    .sort(newestFirst)
}

/** "From Google Drive": every stored file that was copied from Drive, filed or not. */
export function driveFiles(data: AppData, studentId?: ID): StudentDocument[] {
  return listableFiles(data, studentId)
    .filter((d) => isStoredFile(d) && d.source === 'google_drive')
    .sort(newestFirst)
}

/** A waiting upload whose suggestion can be accepted as it stands: the AI named a folder that exists and a student is known. */
export const canAcceptSuggestion = (data: AppData, doc: StudentDocument) => isWaiting(doc) && Boolean(doc.aiSuggestion && doc.studentId && folderById(data, doc.aiSuggestion.typeId))

/** What one student's place holds: each folder with what is in it (empty ones too, in the firm's order), and the files with no folder to go under. */
export function studentFolders(data: AppData, studentId: ID): { folders: { folder: DocumentType; docs: StudentDocument[] }[]; loose: StudentDocument[] } {
  const filed = studentFiles(data, studentId).filter((d) => !isSorting(d))
  const { folders, loose } = filesByFolder(data, filed)
  const held = new Map(folders.map((g) => [g.folder.id, g.docs]))
  return { folders: foldersInOrder(data).map((folder) => ({ folder, docs: held.get(folder.id) ?? [] })), loose }
}

/**
 * Search across everything the person can see: the title, the original
 * filename, the student's name and the folder's name. Every word has to be
 * found somewhere. A flat list, newest first.
 */
export function searchFiles(data: AppData, query: string, studentId?: ID): StudentDocument[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return listableFiles(data, studentId)
    .filter((d) => {
      const student = data.students.find((s) => s.id === d.studentId)
      const hay = [fileTitle(d), d.originalFilename ?? '', d.name, student ? fullName(student) : '', student?.localName ?? '', (d.fileStatus === 'filed' || !isStoredFile(d) ? folderOf(data, d)?.name : undefined) ?? ''].join('\n').toLowerCase()
      return words.every((word) => hay.includes(word))
    })
    .sort(newestFirst)
}

export type FileSortKey = 'name' | 'student' | 'folder' | 'addedBy' | 'date' | 'size'

/** A list of files in the order a column header asks for. Files with nothing in that column go last. */
export function sortFiles(data: AppData, docs: readonly StudentDocument[], key: FileSortKey, descending: boolean, me?: ID): StudentDocument[] {
  const student = (d: StudentDocument) => data.students.find((s) => s.id === d.studentId)
  const text = (d: StudentDocument): string => {
    switch (key) {
      case 'name':
        return fileTitle(d)
      case 'student': {
        const s = student(d)
        return s ? fullName(s) : ''
      }
      case 'folder':
        return folderOf(data, d)?.name ?? ''
      case 'addedBy':
        return uploadedBy(d, student(d), me)
      default:
        return d.addedOn
    }
  }
  const sorted = [...docs].sort((a, b) => {
    if (key === 'size') {
      if (a.sizeBytes === undefined || b.sizeBytes === undefined) return a.sizeBytes === b.sizeBytes ? 0 : a.sizeBytes === undefined ? 1 : -1
      return (a.sizeBytes - b.sizeBytes) * (descending ? -1 : 1)
    }
    const [x, y] = [text(a), text(b)]
    if (!x || !y) return x === y ? 0 : x ? -1 : 1
    return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) * (descending ? -1 : 1)
  })
  return sorted
}
