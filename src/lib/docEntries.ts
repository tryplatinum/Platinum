// One read model for everything a counselor thinks of as a document: every
// `documents` row (stored files, name-or-link rows, live Google files, essays)
// plus a student's kept stories and, for those who may read them, the
// student's invoices. The Documents tab, the sidebar Documents page and the
// old files helpers in files.ts all read through here, so there is one rule
// for what is listed, where, and what it can do.
//
// Pure: no React, no network. What is not in the store (stories, how many
// essays use each story, the server's essay facts, invoices, members' names)
// arrives as `extras`, loaded by useDocExtras (src/components/files/docs.ts).
//
// Who may read what is the database's (document_is_readable and the storage
// policies). The data handed in is already what row level security let
// through; the only rule applied here is the screen's: a folder only an owner
// may open does not open for anyone else (`extras.owner === false`).

import { STAGE_LABEL, essayStage, type EssayServerFacts, type Story } from '../../shared/essayWorkspace.js'
import { MIME } from '../../shared/files.js'
import type { AppData, DocumentType, FolderSensitivity, ID, Student, StudentDocument } from '../types'
import { formatDate } from './dates.js'
import { fullName } from './derive.js'
import { essayFacts } from './essayFacts.js'

export type DocKind = 'essay' | 'story' | 'file' | 'google' | 'link' | 'invoice'
export type LivesIn = 'platinum' | 'google' | 'drive_copy' | 'link' | 'billing'
export type Unsorted = 'needs_folder' | 'check_folder' | 'sorting'
type Ability = 'rename' | 'move' | 'share' | 'download' | 'delete'

export interface DocEntry {
  /** `${source}:${id}`, unique across kinds. */
  key: string
  kind: DocKind
  /** documents.id, student_stories.id or invoices.id. */
  id: ID
  studentId?: ID
  /** A document with no student: section 7.1 of the design. */
  library?: 'mine' | 'firm'
  title: string
  /** The line under the name: "Essay · Drafting · 169 / 650 words", "Story · used in 3 essays", "PDF", "Google Doc", "Link". */
  what: string
  livesIn: LivesIn
  livesNote?: { text: string; tone?: 'warn' }
  /** The folder it is listed under; for a `check_folder` entry, the folder the assistant chose. */
  folderId?: ID
  unsorted?: Unsorted
  /** For a `needs_folder` entry: what the assistant suggested, when it named a folder that exists. */
  suggestion?: { folderId: ID; title: string }
  /** The student can see it on their page. */
  shared: boolean
  updatedAt: string
  /** A stored file no counselor has opened. */
  isNew: boolean
  open: { how: 'route'; to: string } | { how: 'preview' } | { how: 'tab'; href: string }
  can: { rename: boolean; move: boolean; share: 'toggle' | 'refused' | 'none'; download: boolean; delete: boolean }
  /** Why an action is off, worded for the menu. */
  why?: Partial<Record<Ability, string>>
  doc?: StudentDocument
  story?: StoryLite
  invoice?: InvoiceLite
}

/** What the read model needs of a story. */
export type StoryLite = Pick<Story, 'id' | 'studentId' | 'title' | 'source' | 'status' | 'studentCanSee' | 'createdAt' | 'updatedAt'>

/** What the read model needs of an invoice. Amounts are never read here. */
export interface InvoiceLite {
  id: ID
  studentId: ID
  number?: string
  about: string
  status: 'draft' | 'sending' | 'failed' | 'sent' | 'overdue' | 'part_paid' | 'paid' | 'void'
  issuedOn?: string
  dueOn?: string
  paidOn?: string
  updatedAt: string
}

export interface DocExtras {
  /** Kept and suggested stories, by student id. Only kept ones are listed. */
  stories?: Readonly<Record<ID, readonly StoryLite[]>>
  /** How many essays use each story (workspace_links with relation `uses`), by story id. */
  storyUses?: Readonly<Record<ID, number>>
  /** What only the server knows about each essay (its count, its plan), by student id. */
  essayFacts?: Readonly<Record<ID, readonly EssayServerFacts[]>>
  /** The invoices this member may read in Billing. Absent: none. */
  invoices?: readonly InvoiceLite[]
  /** Members' names, by user id, for "In Dana’s Drive". */
  members?: Readonly<Record<ID, string>>
  /** The signed-in member. */
  me?: ID
  /** False for a member who is not an owner: owner-only folders do not open. Undefined: the data is taken as it is. */
  owner?: boolean
  /** False before migration 20261215000026 (`docs=old`): system folders are found by name and only files and links move. */
  migrated?: boolean
}

// ── Kinds of row ────────────────────────────────────────────────────────────

export const GOOGLE_NATIVE: Record<string, string> = {
  'application/vnd.google-apps.document': 'Google Doc',
  'application/vnd.google-apps.spreadsheet': 'Google Sheet',
  'application/vnd.google-apps.presentation': 'Google Slides',
}

/** A Google Doc, Sheet or Slides file kept as a link to Drive: no stored copy, not an essay. */
export const isLiveGoogle = (d: Pick<StudentDocument, 'kind' | 'source' | 'storagePath'>) => d.kind !== 'essay' && d.source === 'google_drive' && !d.storagePath

/** Which entry kind a documents row is, or undefined for a row no screen lists (an upload still on its way). */
export function entryKindOf(d: StudentDocument): Exclude<DocKind, 'story' | 'invoice'> | undefined {
  if (d.fileStatus === 'uploading') return undefined
  if (d.kind === 'essay') return 'essay'
  if (d.storagePath) return 'file'
  if (isLiveGoogle(d)) return 'google'
  return 'link'
}

/** A file kind: what the old files screens called a file (anything but an essay). */
export const isFileKind = (kind: DocKind | undefined) => kind === 'file' || kind === 'google' || kind === 'link'

const titleOf = (d: StudentDocument) => d.title ?? d.name

/** A counselor's upload (or a picked Google file) that no person has filed yet. */
const waiting = (d: StudentDocument) => (Boolean(d.storagePath) || isLiveGoogle(d)) && d.uploadedByKind === 'counselor' && (d.fileStatus === 'sorting' || d.fileStatus === 'suggested')
const studentSorting = (d: StudentDocument) => Boolean(d.storagePath) && d.uploadedByKind === 'student_link' && d.fileStatus === 'sorting'
const checkLater = (d: StudentDocument) => (Boolean(d.storagePath) || isLiveGoogle(d)) && d.fileStatus === 'filed' && Boolean(d.needsCheck)

export function unsortedOf(d: StudentDocument): Unsorted | undefined {
  if (d.kind === 'essay') return undefined
  if (waiting(d)) return 'needs_folder'
  if (studentSorting(d)) return 'sorting'
  if (checkLater(d)) return 'check_folder'
  return undefined
}

/** "PDF", "Photo", "Word", "Excel", "Google Doc", "Link", "Note". */
export function kindWord(d: Pick<StudentDocument, 'mimeType' | 'url' | 'storagePath'>): string {
  if (d.mimeType && GOOGLE_NATIVE[d.mimeType]) return GOOGLE_NATIVE[d.mimeType]
  switch (d.mimeType) {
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
      return d.storagePath ? 'File' : d.url ? 'Link' : 'Note'
  }
}

/** The Lives in column's words. */
export function livesInLabel(e: Pick<DocEntry, 'livesIn' | 'doc'>): string {
  switch (e.livesIn) {
    case 'platinum':
      return 'Platinum'
    case 'google':
      return (e.doc?.mimeType && GOOGLE_NATIVE[e.doc.mimeType]) || 'Google Doc'
    case 'drive_copy':
      return 'Copy from Drive'
    case 'link':
      return 'Link'
    case 'billing':
      return 'Billing'
  }
}

// ── Folders ─────────────────────────────────────────────────────────────────

/** The id of the essays header when the firm has no folder for essays (before the migration): not a drop target. */
export const COMPUTED_ESSAYS = 'computed:essays'
/** The id of the group for documents with no folder to go under (a firm with no folders still open). */
export const COMPUTED_LOOSE = 'computed:loose'
export const ESSAYS_FOLDER_NAME = 'Essays and writing'
export const NOT_YET_MIGRATED = 'Not available until the database is updated.'
/**
 * Whether the database has 20261215000026: every folder it serves then says
 * whose it is (a student's or a library's). Before it, scope is absent, and
 * the screens leave out what needs it (My files, Firm files, moving a Google
 * file) instead of failing.
 */
export const docsMigrated = (types: readonly { scope?: string }[]): boolean => types.some((t) => t.scope !== undefined)
export const STORIES_STAY = 'Stories stay with the essays'
export const MANAGED_IN_BILLING = 'Managed in Billing'

const inOrder = (folders: readonly DocumentType[]) => [...folders].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
const studentScope = (f: DocumentType) => f.scope !== 'library'

/** The firm's folders a student has, in the firm's order. */
export const studentFolderList = (data: Pick<AppData, 'documentTypes'>) => inOrder(data.documentTypes.filter(studentScope))
/** The firm's folders for documents with no student. */
export const libraryFolderList = (data: Pick<AppData, 'documentTypes'>) => inOrder(data.documentTypes.filter((f) => f.scope === 'library'))

/** Where essays and stories live: the folder marked for them, else (before the migration) the one named for them, else the first whose name says essay. */
export function essaysFolder(data: Pick<AppData, 'documentTypes'>): DocumentType | undefined {
  const all = studentFolderList(data)
  return all.find((f) => f.systemKey === 'essays') ?? all.find((f) => f.name === ESSAYS_FOLDER_NAME) ?? all.find((f) => !f.archivedAt && /essay/i.test(f.name))
}

/** Where invoices are listed: the folder marked for billing, else the one named "Firm paperwork". */
export function billingFolder(data: Pick<AppData, 'documentTypes'>): DocumentType | undefined {
  const all = studentFolderList(data)
  return all.find((f) => f.systemKey === 'billing') ?? all.find((f) => f.name === 'Firm paperwork')
}

const FOLDER_FOR_CATEGORY: Record<string, string> = { academic: 'Transcripts and grades', testing: 'Test scores', application: 'Applications', recommendation: 'Recommendations', financial: 'Financial aid' }

/** The folder a file or link of a student shows under: its own, else by its old category, else the catch-all. */
function fileFolder(data: Pick<AppData, 'documentTypes'>, d: StudentDocument): DocumentType | undefined {
  const own = data.documentTypes.find((f) => f.id === d.typeId)
  if (own) return own
  const all = d.library ? libraryFolderList(data) : studentFolderList(data)
  const open = all.filter((f) => !f.archivedAt)
  return all.find((f) => f.name === FOLDER_FOR_CATEGORY[d.category]) ?? open.find((f) => f.name === 'Other') ?? open.at(-1)
}

/** The folder an essay is in: its own when set, otherwise the essays folder. Computed, never written. */
export function essayFolderOf(data: Pick<AppData, 'documentTypes'>, essay: Pick<StudentDocument, 'typeId'>): DocumentType | undefined {
  return data.documentTypes.find((f) => f.id === essay.typeId) ?? essaysFolder(data)
}

const closed = (f: { sensitivity: FolderSensitivity } | undefined) => Boolean(f && f.sensitivity !== 'standard')

// ── Building entries ────────────────────────────────────────────────────────

const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0]

function driveNote(owner: ID | undefined, extras: DocExtras): string | undefined {
  if (!owner) return undefined
  if (owner === extras.me) return 'In your Drive'
  const first = firstName(extras.members?.[owner])
  return first ? `In ${first}’s Drive` : 'In a colleague’s Drive'
}

const latest = (...stamps: (string | undefined)[]) => stamps.filter((s): s is string => Boolean(s)).sort().at(-1) ?? ''

const DRIVE_STATE_NOTE: Record<NonNullable<StudentDocument['driveState']>, { text: string; tone?: 'warn' }> = {
  current: { text: 'Up to date' },
  newer: { text: 'Newer in Drive', tone: 'warn' },
  gone: { text: 'No longer in Drive' },
  no_access: { text: 'No access', tone: 'warn' },
}

interface Context {
  data: Pick<AppData, 'documentTypes' | 'students' | 'documents' | 'colleges'>
  extras: DocExtras
}

function essayEntry(ctx: Context, d: StudentDocument, student: Student | undefined): DocEntry {
  const { data, extras } = ctx
  const facts = student ? essayFacts({ student, documents: [d], colleges: data.colleges, server: extras.essayFacts?.[student.id] ?? [] })[0] : undefined
  const count = facts?.count ?? 0
  const unit = facts?.limit.unit ?? 'words'
  const max = facts?.limit.max ?? d.wordLimit
  const stage = essayStage({ status: d.status, hasText: count > 0, hasPlan: facts?.hasPlan ?? false })
  const folder = essayFolderOf(data, d)
  const google = Boolean(d.driveFileId)
  const migrated = extras.migrated !== false
  const holder = d.googleDocOwner
  const mayShare = !google || !holder || holder === extras.me
  const holderName = holder && holder !== extras.me ? (firstName(extras.members?.[holder]) ?? 'a colleague') : undefined
  const ownerOnly = closed(folder)
  return {
    key: `doc:${d.id}`,
    kind: 'essay',
    id: d.id,
    studentId: d.studentId,
    title: d.name,
    what: ['Essay', STAGE_LABEL[stage], max ? `${count} / ${max} ${unit}` : `${count} ${unit}`].join(' · '),
    livesIn: google ? 'google' : 'platinum',
    livesNote: google ? (driveNote(holder, extras) ? { text: driveNote(holder, extras)! } : undefined) : undefined,
    folderId: folder?.id ?? COMPUTED_ESSAYS,
    shared: d.sharedWithStudent === true,
    updatedAt: latest(d.drafts?.at(-1)?.savedOn, d.driveModifiedAt, d.addedOn),
    isNew: false,
    open: { how: 'route', to: `/app/students/${d.studentId}/essays/${d.id}` },
    can: { rename: true, move: migrated, share: ownerOnly ? 'refused' : mayShare ? 'toggle' : 'refused', download: false, delete: true },
    why: {
      ...(migrated ? {} : { move: NOT_YET_MIGRATED }),
      ...(ownerOnly ? { share: 'In an owner-only folder, so it cannot be shared with the student.' } : mayShare ? {} : { share: `Only ${holderName}, whose Drive holds this doc, can share it.` }),
      download: 'Opens in the essay editor',
    },
    doc: d,
  }
}

function fileEntry(ctx: Context, d: StudentDocument, kind: 'file' | 'google' | 'link'): DocEntry {
  const { data, extras } = ctx
  const unsorted = unsortedOf(d)
  const folder = unsorted === 'needs_folder' || unsorted === 'sorting' ? undefined : fileFolder(data, d)
  const suggested = unsorted === 'needs_folder' && d.aiSuggestion ? data.documentTypes.find((f) => f.id === d.aiSuggestion!.typeId) : undefined
  const fromStudent = d.uploadedByKind === 'student_link'
  const migrated = extras.migrated !== false
  const ownerOnly = closed(folder)
  let livesIn: LivesIn
  let livesNote: DocEntry['livesNote']
  if (kind === 'file') {
    livesIn = d.source === 'google_drive' ? 'drive_copy' : 'platinum'
    livesNote = d.source === 'google_drive' ? (d.driveState ? DRIVE_STATE_NOTE[d.driveState] : undefined) : fromStudent ? { text: 'Added by the student' } : undefined
  } else if (kind === 'google') {
    livesIn = 'google'
    livesNote = d.driveState && d.driveState !== 'current' ? DRIVE_STATE_NOTE[d.driveState] : driveNote(d.uploadedByUser, extras) ? { text: driveNote(d.uploadedByUser, extras)! } : undefined
  } else {
    livesIn = 'link'
  }
  // Sharing: a stored file through set_document_shared; a live Google row only lists it on the student's page.
  const share: DocEntry['can']['share'] = !d.studentId || unsorted === 'needs_folder' || unsorted === 'sorting' || fromStudent || kind === 'link' ? 'none' : ownerOnly ? 'refused' : 'toggle'
  const href = kind === 'google' ? d.driveUrl : kind === 'link' ? d.url : undefined
  return {
    key: `doc:${d.id}`,
    kind,
    id: d.id,
    ...(d.studentId ? { studentId: d.studentId } : {}),
    ...(d.library && !d.studentId ? { library: d.library } : {}),
    title: titleOf(d),
    what: kindWord(d),
    livesIn,
    ...(livesNote ? { livesNote } : {}),
    ...(folder ? { folderId: folder.id } : {}),
    ...(unsorted ? { unsorted } : {}),
    ...(suggested ? { suggestion: { folderId: suggested.id, title: d.aiSuggestion!.title } } : {}),
    shared: Boolean(d.sharedWithStudent) || (fromStudent && Boolean(d.studentId)),
    updatedAt: latest(d.addedOn, kind === 'google' ? d.driveModifiedAt : undefined),
    isNew: kind === 'file' && d.fileStatus === 'filed' && !d.openedAt,
    open: href ? { how: 'tab', href } : { how: 'preview' },
    can: {
      rename: unsorted !== 'sorting',
      move: unsorted === undefined || unsorted === 'check_folder' ? kind !== 'google' || migrated : false,
      share,
      download: kind === 'file' && unsorted !== 'sorting',
      delete: unsorted !== 'sorting',
    },
    why: {
      ...(unsorted === 'needs_folder' ? { move: 'File it first.' } : {}),
      ...(unsorted === 'sorting' ? { move: 'Sorting…', rename: 'Sorting…', delete: 'Sorting…' } : {}),
      ...(kind === 'google' && !migrated ? { move: NOT_YET_MIGRATED } : {}),
      ...(kind !== 'file' ? { download: kind === 'google' ? 'Opens in Google Drive. Save a PDF copy to keep one here.' : 'Nothing is stored for this one' } : {}),
      ...(ownerOnly ? { share: 'In an owner-only folder, so it cannot be shared with the student.' } : {}),
    },
    doc: d,
  }
}

function storyEntry(ctx: Context, s: StoryLite): DocEntry {
  const folder = essaysFolder(ctx.data)
  const uses = ctx.extras.storyUses?.[s.id] ?? 0
  const theirs = s.source === 'student'
  return {
    key: `story:${s.id}`,
    kind: 'story',
    id: s.id,
    studentId: s.studentId,
    title: s.title,
    what: uses === 0 ? 'Story · not used yet' : `Story · used in ${uses} ${uses === 1 ? 'essay' : 'essays'}`,
    livesIn: 'platinum',
    folderId: folder?.id ?? COMPUTED_ESSAYS,
    shared: theirs || s.studentCanSee,
    updatedAt: s.updatedAt ?? s.createdAt,
    isNew: false,
    open: { how: 'route', to: `/app/students/${s.studentId}/stories/${s.id}` },
    can: { rename: true, move: false, share: theirs ? 'none' : 'toggle', download: false, delete: !theirs },
    why: { move: STORIES_STAY, download: 'Opens in the story view', ...(theirs ? { delete: 'The student wrote this story' } : {}) },
    story: s,
  }
}

const day = (iso: string | undefined) => (iso ? formatDate(iso.slice(0, 10)) : '')

export function invoiceWhat(i: InvoiceLite): string {
  switch (i.status) {
    case 'paid':
      return `Invoice · Paid${i.paidOn ? ` ${day(i.paidOn)}` : ''}`
    case 'void':
      return 'Invoice · Void'
    case 'sending':
      return 'Invoice · Sending'
    case 'failed':
      return 'Invoice · Not sent'
    case 'part_paid':
      return ['Invoice · Part paid', i.dueOn && `due ${day(i.dueOn)}`].filter(Boolean).join(' · ')
    default:
      return ['Invoice', i.issuedOn && `Sent ${day(i.issuedOn)}`, i.dueOn && `due ${day(i.dueOn)}`].filter(Boolean).join(' · ')
  }
}

function invoiceEntry(ctx: Context, i: InvoiceLite): DocEntry {
  const folder = billingFolder(ctx.data)
  return {
    key: `invoice:${i.id}`,
    kind: 'invoice',
    id: i.id,
    studentId: i.studentId,
    title: `Invoice ${i.number ?? ''}${i.about ? `, ${i.about}` : ''}`.replace('Invoice ,', 'Invoice,'),
    what: invoiceWhat(i),
    livesIn: 'billing',
    ...(folder ? { folderId: folder.id } : {}),
    shared: false,
    updatedAt: i.issuedOn ?? i.updatedAt,
    isNew: false,
    open: { how: 'route', to: `/app/billing?tab=invoices&invoice=${i.id}` },
    can: { rename: false, move: false, share: 'none', download: false, delete: false },
    why: { rename: MANAGED_IN_BILLING, move: MANAGED_IN_BILLING, share: MANAGED_IN_BILLING, download: MANAGED_IN_BILLING, delete: MANAGED_IN_BILLING },
    invoice: i,
  }
}

/** One documents row as an entry, or undefined for a row no screen lists. */
export function documentEntry(data: Context['data'], extras: DocExtras, d: StudentDocument): DocEntry | undefined {
  const kind = entryKindOf(d)
  if (!kind) return undefined
  const ctx = { data, extras }
  if (kind === 'essay') {
    if (!d.studentId) return undefined
    return essayEntry(ctx, d, data.students.find((s) => s.id === d.studentId))
  }
  return fileEntry(ctx, d, kind)
}

/** Whether a member who is not an owner may see this entry in a list. Invoices are the billing service's to give. */
function visible(data: Context['data'], extras: DocExtras, e: DocEntry): boolean {
  if (extras.owner !== false || e.kind === 'invoice' || e.unsorted === 'needs_folder' || e.unsorted === 'sorting') return true
  return !closed(data.documentTypes.find((f) => f.id === e.folderId))
}

const newestFirst = (a: DocEntry, b: DocEntry) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title)

// ── Selectors ───────────────────────────────────────────────────────────────

/** Everything one student has: documents rows, kept stories, and invoices this member may read. Newest first. */
export function entriesForStudent(data: Context['data'], extras: DocExtras, studentId: ID): DocEntry[] {
  const ctx = { data, extras }
  const rows = data.documents.filter((d) => d.studentId === studentId).flatMap((d) => documentEntry(data, extras, d) ?? [])
  const stories = (extras.stories?.[studentId] ?? []).filter((s) => s.status === 'kept').map((s) => storyEntry(ctx, s))
  const invoices = (extras.invoices ?? []).filter((i) => i.studentId === studentId && i.status !== 'draft').map((i) => invoiceEntry(ctx, i))
  return [...rows, ...stories, ...invoices].filter((e) => visible(data, extras, e)).sort(newestFirst)
}

/** What needs a decision for one student, newest first. Listed here only, never under a folder as well. */
export const unsortedForStudent = (data: Context['data'], extras: DocExtras, studentId: ID) => entriesForStudent(data, extras, studentId).filter((e) => e.unsorted)

export interface FolderView {
  id: ID
  name: string
  sensitivity: FolderSensitivity
  archived: boolean
  systemKey?: DocumentType['systemKey']
  /** A header the screen made up (no such folder in the database): not a drop target, cannot be added to. */
  computed?: boolean
  /** Only an owner may open it, and the person is not one: it does not open, and says "Owner only". */
  locked: boolean
}
export interface FolderGroup {
  folder: FolderView
  entries: DocEntry[]
}

const view = (f: DocumentType, extras: DocExtras): FolderView => ({
  id: f.id,
  name: f.name,
  sensitivity: f.sensitivity,
  archived: Boolean(f.archivedAt),
  ...(f.systemKey ? { systemKey: f.systemKey } : {}),
  locked: closed(f) && extras.owner === false,
})

/** Sorted within a folder: essays, then stories, then the rest, each newest first. */
const KIND_ORDER: Record<DocKind, number> = { essay: 0, story: 1, invoice: 2, google: 3, file: 3, link: 3 }
const inFolderOrder = (a: DocEntry, b: DocEntry) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || newestFirst(a, b)

/** Groups entries under folders: every open folder (empty ones too), the essays folder first, an archived one only while it holds something. */
function grouped(folders: readonly DocumentType[], entries: readonly DocEntry[], extras: DocExtras, first?: DocumentType, computedFirst?: string): FolderGroup[] {
  const under = new Map<ID, DocEntry[]>()
  for (const e of entries) {
    if (e.unsorted) continue
    const id = e.folderId && (folders.some((f) => f.id === e.folderId) || e.folderId === COMPUTED_ESSAYS) ? e.folderId : COMPUTED_LOOSE
    under.set(id, [...(under.get(id) ?? []), e])
  }
  const ordered = first ? [first, ...folders.filter((f) => f.id !== first.id)] : [...folders]
  const groups: FolderGroup[] = ordered
    .filter((f) => !f.archivedAt || (under.get(f.id)?.length ?? 0) > 0)
    .map((f) => ({ folder: view(f, extras), entries: [...(under.get(f.id) ?? [])].sort(inFolderOrder) }))
  if (computedFirst) groups.unshift({ folder: { id: COMPUTED_ESSAYS, name: computedFirst, sensitivity: 'standard', archived: false, computed: true, locked: false }, entries: [...(under.get(COMPUTED_ESSAYS) ?? [])].sort(inFolderOrder) })
  const loose = under.get(COMPUTED_LOOSE)
  if (loose?.length) groups.push({ folder: { id: COMPUTED_LOOSE, name: 'Not in a folder', sensitivity: 'standard', archived: false, computed: true, locked: false }, entries: loose.sort(inFolderOrder) })
  // What a person may not open is not handed over, only its header.
  return groups.map((g) => (g.folder.locked && !g.entries.some((e) => e.kind === 'invoice') ? { ...g, entries: [] } : g.folder.locked ? { folder: { ...g.folder, locked: false }, entries: g.entries.filter((e) => e.kind === 'invoice') } : g))
}

/** One student's folders with their entries, in the order the tab lists them. */
export function foldersForStudent(data: Context['data'], extras: DocExtras, studentId: ID, entries = entriesForStudent(data, extras, studentId)): FolderGroup[] {
  const essays = essaysFolder(data)
  return grouped(studentFolderList(data), entries, extras, essays, essays ? undefined : ESSAYS_FOLDER_NAME)
}

const activeIds = (data: Pick<AppData, 'students'>) => new Set(data.students.filter((s) => !s.archived).map((s) => s.id))

/** Documents rows that belong to no student and no library: uploads waiting for a person on the firm screen. */
const unfiled = (data: Context['data'], extras: DocExtras) => data.documents.filter((d) => !d.studentId && !d.library).flatMap((d) => documentEntry(data, extras, d) ?? [])

/** Every entry of the firm's active students, the libraries the member may read, and uploads with no student yet. */
export function entriesForFirm(data: Context['data'], extras: DocExtras): DocEntry[] {
  const active = activeIds(data)
  const ofStudents = [...active].flatMap((id) => entriesForStudent(data, extras, id))
  return [...ofStudents, ...libraryEntries(data, extras), ...unfiled(data, extras)].sort(newestFirst)
}

/** Everything that needs a decision across the firm, newest first. */
export const unsortedForFirm = (data: Context['data'], extras: DocExtras) => entriesForFirm(data, extras).filter((e) => e.unsorted)

/** Recent: everything listed, newest first. */
export const recentForFirm = (data: Context['data'], extras: DocExtras, limit = 200) => entriesForFirm(data, extras).filter((e) => e.unsorted !== 'sorting').slice(0, limit)

/** Documents with no student, in My files (the member's own) or Firm files. */
export function libraryEntries(data: Context['data'], extras: DocExtras, which?: 'mine' | 'firm'): DocEntry[] {
  return data.documents
    .filter((d) => !d.studentId && d.library && (!which || d.library === which) && (d.library !== 'mine' || !extras.me || d.uploadedByUser === extras.me))
    .flatMap((d) => documentEntry(data, extras, d) ?? [])
    .filter((e) => visible(data, extras, e))
    .sort(newestFirst)
}

/** My files or Firm files, under the library folders. */
export function libraryFolders(data: Context['data'], extras: DocExtras, which: 'mine' | 'firm'): FolderGroup[] {
  return grouped(libraryFolderList(data), libraryEntries(data, extras, which), extras)
}

/** The folder name an entry is listed under, for a flat list. */
export function folderNameOf(data: Pick<AppData, 'documentTypes'>, e: DocEntry): string | undefined {
  if (e.folderId === COMPUTED_ESSAYS) return ESSAYS_FOLDER_NAME
  return data.documentTypes.find((f) => f.id === e.folderId)?.name
}

/** Whose an entry is, for a flat list: the student's name, My files or Firm files. */
export function ownerLabelOf(data: Pick<AppData, 'students'>, e: DocEntry): string {
  if (e.library === 'mine') return 'My files'
  if (e.library === 'firm') return 'Firm files'
  const s = data.students.find((x) => x.id === e.studentId)
  return s ? fullName(s) : 'No student yet'
}

/**
 * Search: the title, the original filename, the student's name, the folder's
 * name and the `what` line. Every word must be found somewhere. Newest first.
 */
export function searchEntries(data: Context['data'], entries: readonly DocEntry[], query: string): DocEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return entries
    .filter((e) => {
      const student = data.students.find((s) => s.id === e.studentId)
      const folder = e.unsorted === 'needs_folder' || e.unsorted === 'sorting' ? '' : (folderNameOf(data, e) ?? '')
      const hay = [e.title, e.doc?.originalFilename ?? '', e.doc?.name ?? '', student ? fullName(student) : '', student?.localName ?? '', folder, e.what].join('\n').toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    .sort(newestFirst)
}

export type DocFilter = 'all' | 'writing' | 'drive' | 'shared' | 'recent'

/** The filter chips: Essays and stories, Google Drive, Shared with the student. */
export function matchesFilter(e: DocEntry, filter: DocFilter): boolean {
  switch (filter) {
    case 'writing':
      return e.kind === 'essay' || e.kind === 'story'
    case 'drive':
      return e.livesIn === 'google' || e.livesIn === 'drive_copy'
    case 'shared':
      return e.shared
    default:
      return true
  }
}
