// Offline checks of the documents read model (src/lib/docEntries.ts): every
// kind of document maps to one entry with the right words, actions and place;
// an entry is listed in exactly one place; essays are never missing; empty
// folders are listed; the essays folder comes first; a member who is not an
// owner never gets an entry in a folder only an owner may open.
// No network, no database, no model.
//
//   node --import tsx scripts/test-doc-entries.ts      (part of npm run test:notes)

import { buildSeed } from '../src/data/seed.js'
import {
  COMPUTED_ESSAYS,
  NOT_YET_MIGRATED,
  docsMigrated,
  documentEntry,
  entriesForFirm,
  entriesForStudent,
  essaysFolder,
  foldersForStudent,
  libraryEntries,
  libraryFolders,
  livesInLabel,
  matchesFilter,
  recentForFirm,
  searchEntries,
  unsortedForFirm,
  unsortedForStudent,
  type DocExtras,
  type InvoiceLite,
  type StoryLite,
} from '../src/lib/docEntries.js'
import { readFileSync } from 'node:fs'
import { documentTypeFrom } from '../shared/caseload.js'
import { listableFiles, recentFiles, searchFiles, studentFiles } from '../src/lib/files.js'
import type { AppData, DocumentType, StudentDocument } from '../src/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail && !pass ? `  (${detail})` : ''}`)
}

const folder = (id: string, name: string, position: number, extra: Partial<DocumentType> = {}): DocumentType => ({ id, name, description: '', sensitivity: 'standard', position, ...extra })
const FOLDERS = [
  folder('f-tr', 'Transcripts and grades', 1),
  folder('f-te', 'Test scores', 2),
  folder('f-act', 'Activities and resume', 3),
  folder('f-es', 'Essays and writing', 4, { systemKey: 'essays' }),
  folder('f-fin', 'Financial aid', 5, { sensitivity: 'restricted' }),
  folder('f-pay', 'Firm paperwork', 6, { sensitivity: 'firm_only', systemKey: 'billing' }),
  folder('f-other', 'Other', 7),
  folder('f-old', 'Old scans', 8, { archivedAt: '2026-10-01T00:00:00Z' }),
  folder('f-gone', 'Retired', 9, { archivedAt: '2026-10-01T00:00:00Z' }),
  folder('l-hand', 'Handouts and guides', 1, { scope: 'library' }),
  folder('l-tmp', 'Templates', 2, { scope: 'library' }),
  folder('l-con', 'Contracts and forms', 3, { scope: 'library', sensitivity: 'firm_only' }),
  folder('l-other', 'Other', 4, { scope: 'library' }),
]

const seed = buildSeed()
const [kevin] = seed.students
let n = 0
const doc = (studentId: string, extra: Partial<StudentDocument>): StudentDocument => ({ id: `d${++n}`, studentId, name: `Doc ${n}`, kind: 'other', category: 'other', addedOn: `2026-11-${String(10 + n).padStart(2, '0')}`, addedBy: 'counselor', ...extra })
const pdf = (studentId: string, typeId: string | undefined, title: string, extra: Partial<StudentDocument> = {}) =>
  doc(studentId, { name: `${title}.pdf`, typeId, title, originalFilename: `${title.toLowerCase().replaceAll(' ', '-')}.pdf`, storagePath: `f/${studentId || '_'}/d${n + 1}/x.pdf`, sizeBytes: 1000, mimeType: 'application/pdf', uploadedByKind: 'counselor', fileStatus: 'filed', openedAt: '2026-11-01T00:00:00Z', ...extra })
const suggestion = (typeId: string, title: string) => ({ typeId, title, reason: 'r', alternatives: [], sure: true, model: 'm', at: '2026-11-20T00:00:00Z' })

const essayDocs = [
  doc(kevin.id, { kind: 'essay', name: 'Personal statement', status: 'drafting', wordLimit: 650, drafts: [{ id: 'v1', text: 'one two three', savedOn: '2026-11-28', by: 'counselor' } as never], driveFileId: 'g-essay', googleDocOwner: 'u-me' }),
  doc(kevin.id, { kind: 'essay', name: 'Why Halden', status: 'not_started', driveFileId: 'g-essay-2', googleDocOwner: 'u-dana' }),
  doc(kevin.id, { kind: 'essay', name: 'Scholarship essay', typeId: 'f-fin' }),
]
const files = [
  pdf(kevin.id, 'f-tr', 'Transcript'),
  pdf(kevin.id, 'f-te', 'SAT score report', { source: 'google_drive', driveFileId: 'x1', driveState: 'newer', driveUrl: 'https://drive.google.com/x1' }),
  pdf(kevin.id, 'f-other', 'IMG_2291', { needsCheck: true, sortedBy: 'auto' }),
  pdf(kevin.id, undefined, 'scan', { fileStatus: 'suggested', aiSuggestion: suggestion('f-te', 'Practice test') }),
  pdf(kevin.id, undefined, 'photo', { uploadedByKind: 'student_link', fileStatus: 'sorting' }),
  pdf(kevin.id, 'f-fin', 'Aid offer'),
  pdf(kevin.id, 'f-te', 'Fresh report', { openedAt: undefined }),
  pdf(kevin.id, undefined, 'half-sent', { fileStatus: 'uploading' }),
  pdf(kevin.id, 'f-old', 'Old scan'),
  doc(kevin.id, { name: 'Activities list, working copy', source: 'google_drive', driveFileId: 'g-sheet', driveUrl: 'https://docs.google.com/document/d/g', mimeType: 'application/vnd.google-apps.document', fileStatus: 'filed', typeId: 'f-act', uploadedByUser: 'u-me', uploadedByKind: 'counselor' }),
  doc(kevin.id, { name: 'Portfolio site', url: 'https://example.com/portfolio', typeId: 'f-act' }),
  doc(kevin.id, { name: 'Note about the visa', typeId: 'f-other' }),
  pdf('', undefined, 'loose upload', { fileStatus: 'suggested' }),
  pdf('', 'l-hand', 'Junior year timeline', { library: 'firm', uploadedByUser: 'u-dana' }),
  pdf('', 'l-tmp', 'Brag sheet, blank', { library: 'mine', uploadedByUser: 'u-me' }),
  pdf('', 'l-tmp', 'Someone else’s template', { library: 'mine', uploadedByUser: 'u-dana' }),
]
const data: AppData = { ...seed, documentTypes: FOLDERS, documents: [...seed.documents.filter((d) => d.studentId !== kevin.id), ...essayDocs, ...files] }

const stories: StoryLite[] = [
  { id: 's1', studentId: kevin.id, title: 'Rebuilding the robotics arm', source: 'counselor', status: 'kept', studentCanSee: true, createdAt: '2026-11-20T00:00:00Z' },
  { id: 's2', studentId: kevin.id, title: 'The swim summer', source: 'student', status: 'kept', studentCanSee: true, createdAt: '2026-11-21T00:00:00Z' },
  { id: 's3', studentId: kevin.id, title: 'A suggestion', source: 'meeting', status: 'suggested', studentCanSee: false, createdAt: '2026-11-22T00:00:00Z' },
]
const invoices: InvoiceLite[] = [
  { id: 'i1', studentId: kevin.id, number: '1042', about: 'November hours', status: 'sent', issuedOn: '2026-12-01', dueOn: '2026-12-15', updatedAt: '2026-12-01T00:00:00Z' },
  { id: 'i2', studentId: kevin.id, number: '1031', about: 'October hours', status: 'paid', issuedOn: '2026-11-01', paidOn: '2026-11-09', updatedAt: '2026-11-09T00:00:00Z' },
  { id: 'i3', studentId: kevin.id, about: 'Draft', status: 'draft', updatedAt: '2026-12-02T00:00:00Z' },
]
const extras: DocExtras = { stories: { [kevin.id]: stories }, storyUses: { s1: 3 }, invoices, members: { 'u-dana': 'Dana Whitlock' }, me: 'u-me', owner: true }
const counselor: DocExtras = { ...extras, owner: false, invoices: undefined }

const all = entriesForStudent(data, extras, kevin.id)
const byTitle = (t: string) => all.find((e) => e.title === t)

// ── Every kind maps ─────────────────────────────────────────────────────────
{
  const ps = byTitle('Personal statement')!
  check('an essay is an entry, opened in the essay editor', ps.kind === 'essay' && ps.open.how === 'route' && ps.open.to === `/app/students/${kevin.id}/essays/${ps.id}`)
  check('…its line has the stage and the count the Essays tab shows', ps.what === 'Essay · Drafting · 3 / 650 words', ps.what)
  check('…a Google Doc in my Drive says so', livesInLabel(ps) === 'Google Doc' && ps.livesNote?.text === 'In your Drive')
  const why = byTitle('Why Halden')!
  check('…one in a colleague’s Drive names them, and only they may share it', why.livesNote?.text === 'In Dana’s Drive' && why.can.share === 'refused' && why.why?.share === 'Only Dana, whose Drive holds this doc, can share it.', JSON.stringify(why.why))
  check('…an essay is in the essays folder, computed, not stored', ps.folderId === 'f-es' && !ps.doc?.typeId)
  check('…an essay with its own folder is listed there', byTitle('Scholarship essay')?.folderId === 'f-fin')
  const story = byTitle('Rebuilding the robotics arm')!
  check('a kept story is an entry, used in 3 essays, opened in the story view', story.kind === 'story' && story.what === 'Story · used in 3 essays' && story.open.how === 'route' && story.open.to === `/app/students/${kevin.id}/stories/s1`)
  check('…stories stay with the essays and cannot be moved', story.folderId === 'f-es' && !story.can.move && story.why?.move === 'Stories stay with the essays')
  check('…a story nobody used says so', byTitle('The swim summer')?.what === 'Story · not used yet')
  check('…a story the student wrote is always shared, with no switch', byTitle('The swim summer')?.shared === true && byTitle('The swim summer')?.can.share === 'none')
  check('…a suggested story is not a document yet', !byTitle('A suggestion'))
  const transcript = byTitle('Transcript')!
  check('a stored file opens in the preview window', transcript.kind === 'file' && transcript.open.how === 'preview' && transcript.livesIn === 'platinum' && transcript.what === 'PDF')
  const sat = byTitle('SAT score report')!
  check('a copy from Drive that is newer says so, in the warn tone', sat.livesIn === 'drive_copy' && livesInLabel(sat) === 'Copy from Drive' && sat.livesNote?.text === 'Newer in Drive' && sat.livesNote.tone === 'warn')
  const live = byTitle('Activities list, working copy')!
  check('a live Google file opens in Google, in a new tab, and says whose Drive', live.kind === 'google' && live.open.how === 'tab' && live.what === 'Google Doc' && live.livesNote?.text === 'In your Drive' && !live.can.download)
  check('…and can be shared (listed on the student’s page)', live.can.share === 'toggle')
  const link = byTitle('Portfolio site')!
  check('a link opens in a new tab and lives in Link', link.kind === 'link' && link.open.how === 'tab' && link.livesIn === 'link' && link.what === 'Link')
  check('a name with no address is a Note', byTitle('Note about the visa')?.what === 'Note')
  const inv = byTitle('Invoice 1042, November hours')!
  check('an invoice is an entry in the billing folder, opened in Billing, with nothing else to do', inv.kind === 'invoice' && inv.folderId === 'f-pay' && inv.open.how === 'route' && inv.open.to.includes('invoice=i1') && !inv.can.rename && !inv.can.move && !inv.can.delete && inv.why?.move === 'Managed in Billing')
  check('…its line says when it was sent and when it is due, never an amount', inv.what.startsWith('Invoice · Sent') && inv.what.includes('due') && !/\$|\d+\.\d\d/.test(inv.what), inv.what)
  check('…a paid one says when', Boolean(byTitle('Invoice 1031, October hours')?.what.startsWith('Invoice · Paid')))
  check('…a draft is not listed', !all.some((e) => e.id === 'i3'))
  check('an upload still on its way is listed nowhere', !all.some((e) => e.title === 'half-sent'))
  check('a stored file nobody opened is New', byTitle('Fresh report')?.isNew === true && byTitle('Transcript')?.isNew === false)
}

// ── Unsorted ────────────────────────────────────────────────────────────────
{
  const unsorted = unsortedForStudent(data, extras, kevin.id)
  const kinds = Object.fromEntries(unsorted.map((e) => [e.title, e.unsorted]))
  check('a counselor upload waiting is needs_folder, with the suggestion', kinds.scan === 'needs_folder' && unsorted.find((e) => e.title === 'scan')?.suggestion?.folderId === 'f-te')
  check('a student’s upload being sorted is sorting', kinds.photo === 'sorting')
  check('a file filed with a check is check_folder, naming its tentative folder', kinds.IMG_2291 === 'check_folder' && unsorted.find((e) => e.title === 'IMG_2291')?.folderId === 'f-other')
  const groups = foldersForStudent(data, extras, kevin.id)
  const listed = groups.flatMap((g) => g.entries)
  check('an unsorted entry is in Unsorted only, never under a folder as well', unsorted.every((u) => !listed.some((e) => e.key === u.key)))
  check('every entry is in exactly one place', all.every((e) => listed.filter((x) => x.key === e.key).length + unsorted.filter((x) => x.key === e.key).length === 1), all.filter((e) => listed.filter((x) => x.key === e.key).length + unsorted.filter((x) => x.key === e.key).length !== 1).map((e) => e.title).join(', '))
}

// ── Folders ─────────────────────────────────────────────────────────────────
{
  const groups = foldersForStudent(data, extras, kevin.id)
  check('the essays folder comes first', groups[0].folder.id === 'f-es')
  check('…then the firm’s order', groups.slice(1).map((g) => g.folder.id).join(',') === 'f-tr,f-te,f-act,f-fin,f-pay,f-other,f-old', groups.map((g) => g.folder.id).join(','))
  const empty = foldersForStudent(data, extras, 'a-student-with-nothing')
  check('empty folders are listed: a student with nothing has every open folder, empty', empty.length === 7 && empty.every((g) => g.entries.length === 0), empty.map((g) => g.folder.id).join(','))
  check('an archived folder is listed only while it holds something', groups.some((g) => g.folder.id === 'f-old') && !groups.some((g) => g.folder.id === 'f-gone'))
  check('library folders are never on a student', !groups.some((g) => g.folder.id.startsWith('l-')))
  check('the essays folder holds essays, then stories', groups[0].entries.slice(0, 2).every((e) => e.kind === 'essay') && groups[0].entries.some((e) => e.kind === 'story'))
}

// ── A member who is not an owner ───────────────────────────────────────────
{
  const theirs = entriesForStudent(data, counselor, kevin.id)
  check('a non-owner never gets an entry in an owner-only folder', !theirs.some((e) => e.folderId === 'f-fin' || e.folderId === 'f-pay'), theirs.filter((e) => e.folderId === 'f-fin' || e.folderId === 'f-pay').map((e) => e.title).join(', '))
  check('…including an essay filed there', !theirs.some((e) => e.title === 'Scholarship essay'))
  const groups = foldersForStudent(data, counselor, kevin.id)
  const fin = groups.find((g) => g.folder.id === 'f-fin')!
  check('…the folder is still listed, locked and empty', fin.folder.locked && fin.entries.length === 0)
  const withInvoices = foldersForStudent(data, { ...counselor, invoices }, kevin.id).find((g) => g.folder.id === 'f-pay')!
  check('a member who may read invoices sees them in the billing folder, and nothing else of it', withInvoices.entries.length === 2 && withInvoices.entries.every((e) => e.kind === 'invoice'))
  check('a search by a non-owner finds nothing in an owner-only folder', searchEntries(data, theirs, 'aid offer').length === 0)
}

// ── Essays are never missing ───────────────────────────────────────────────
{
  const essays = data.documents.filter((d) => d.kind === 'essay' && d.studentId === kevin.id)
  check('entriesForStudent lists every essay', essays.every((d) => all.some((e) => e.id === d.id && e.kind === 'essay')))
  const recent = recentForFirm(data, extras, 10_000)
  check('recentForFirm lists every essay of an active student', data.documents.filter((d) => d.kind === 'essay' && data.students.some((s) => s.id === d.studentId && !s.archived)).every((d) => recent.some((e) => e.id === d.id)))
  check('searchEntries finds an essay by its title', searchEntries(data, all, 'personal statement').some((e) => e.kind === 'essay'))
  check('…and by its line', searchEntries(data, all, 'drafting').some((e) => e.title === 'Personal statement'))
  check('…and by the folder', searchEntries(data, all, 'essays and writing').some((e) => e.kind === 'story'))
  check('search: every word must be found', searchEntries(data, all, 'personal zzzz').length === 0)
  check('search: nothing typed, nothing found', searchEntries(data, all, '  ').length === 0)
}

// ── The firm and the libraries ─────────────────────────────────────────────
{
  const firm = unsortedForFirm(data, extras)
  check('the firm’s Unsorted has an upload with no student yet', firm.some((e) => e.title === 'loose upload' && !e.studentId))
  check('…and each student’s', firm.some((e) => e.title === 'scan'))
  const mine = libraryEntries(data, extras, 'mine')
  check('My files lists my own files only', mine.length === 1 && mine[0].title === 'Brag sheet, blank' && mine[0].library === 'mine')
  check('Firm files lists the firm’s', libraryEntries(data, extras, 'firm').map((e) => e.title).join() === 'Junior year timeline')
  const lib = libraryFolders(data, extras, 'firm')
  check('library folders are listed in their order, empty ones too', lib.map((g) => g.folder.id).join(',') === 'l-hand,l-tmp,l-con,l-other')
  check('a library file is never on a student', !entriesForFirm(data, extras).some((e) => e.library && e.studentId))
  check('the student page never lists a library file', !all.some((e) => e.library))
}

// ── Filters ─────────────────────────────────────────────────────────────────
{
  check('Essays and stories: essays and stories only', all.filter((e) => matchesFilter(e, 'writing')).every((e) => e.kind === 'essay' || e.kind === 'story'))
  check('Google Drive: Google Docs and copies from Drive', all.filter((e) => matchesFilter(e, 'drive')).map((e) => e.title).sort().join() === ['Activities list, working copy', 'Personal statement', 'SAT score report', 'Why Halden'].sort().join())
}

// ── Before the migration ───────────────────────────────────────────────────
{
  const old: AppData = { ...data, documentTypes: FOLDERS.filter((f) => f.scope !== 'library').map(({ systemKey: _key, ...f }) => f) }
  check('without system_key, the essays folder is found by name', essaysFolder(old)?.id === 'f-es')
  const none: AppData = { ...old, documentTypes: old.documentTypes.filter((f) => f.id !== 'f-es') }
  const groups = foldersForStudent(none, extras, kevin.id)
  check('…with no such folder, essays are listed under a computed header that is not a drop target', groups[0].folder.id === COMPUTED_ESSAYS && groups[0].folder.computed === true && groups[0].entries.some((e) => e.kind === 'essay'))
  const e = documentEntry(old, { ...extras, migrated: false }, essayDocs[0])!
  check('…and an essay cannot be moved yet, with the reason', !e.can.move && e.why?.move === 'Not available until the database is updated.')
}

// ── The old files helpers are the read model's files-only view ─────────────
{
  check('studentFiles never lists an essay, and lists a live Google file', studentFiles(data, kevin.id).every((d) => d.kind !== 'essay') && studentFiles(data, kevin.id).some((d) => d.name === 'Activities list, working copy'))
  check('listableFiles never lists a library file', !listableFiles(data).some((d) => d.library))
  check('recentFiles and searchFiles still work', recentFiles(data, kevin.id).length > 0 && searchFiles(data, 'transcript', kevin.id).length > 0)
}

// ── Before the migration is pushed, and the migration itself ──
{
  const typeRow = (extra: Record<string, unknown>) => documentTypeFrom({ id: 't', firm_id: 'f', name: 'Other', description: '', sensitivity: 'standard', position: 1, archived_at: null, created_at: '', updated_at: '', ...extra } as never)
  check('a folder row without scope reads as not yet migrated', !docsMigrated([typeRow({})]))
  check('a folder row with scope student reads as migrated', docsMigrated([typeRow({ scope: 'student', system_key: null })]) && typeRow({ scope: 'student' }).scope === 'student')
  check('a library folder row keeps its scope', typeRow({ scope: 'library' }).scope === 'library')
  check('no folders at all is not migrated', !docsMigrated([]))
  check('the sentence for what waits on the database', NOT_YET_MIGRATED.length > 0 && !/migrat/i.test(NOT_YET_MIGRATED))

  const sql = readFileSync(new URL('../supabase/migrations/20261215000026_documents_unified.sql', import.meta.url), 'utf8')
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
  const drops = [...code.matchAll(/\bdrop\s+(constraint|function|policy|table|column|index|trigger|type|view)\s+(?:if exists\s+)?([\w.]+)/gi)].map((m) => `${m[1].toLowerCase()} ${m[2]}`)
  const named = ['constraint document_types_firm_id_name_key', 'constraint documents_student_unless_waiting', 'policy documents_select', 'policy documents_update', 'policy documents_delete', 'constraint document_events_action_check', 'function public.file_document', 'constraint billing_settings_idle_minutes_check']
  check('the migration drops only what its header names', drops.length === named.length && drops.every((d) => named.includes(d)), drops.join(', '))
  check('no table, column or data is dropped', !/drop\s+(table|column)|\btruncate\b|delete\s+from\s+public\.(documents|document_types)\b(?![^;]*library = 'mine')/i.test(code))
  check('the essays folder says why it cannot be archived', sql.includes('Essays live here, so this folder cannot be archived or made owner-only.'))
  check('a stored file is filed before it is moved', sql.includes('File it first.'))
  check('signing out after no activity: 2½ hours is a choice and the default', /check \(idle_minutes in \(15, 30, 60, 150, 240\)\)/.test(code) && /idle_minutes set default 150/.test(code))
  for (const fn of ['move_document(uuid, uuid)', 'file_link(', 'set_document_library(uuid, text)', 'document_is_others_mine(text, uuid)', 'file_document(uuid, uuid, text, uuid, text, text, text)']) {
    const name = fn.replace(/\(.*$/, '')
    check(`${name} is granted to authenticated and taken from anon`, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated`).test(code) && new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon`).test(code))
  }
  check('every new function sets an empty search path', [...code.matchAll(/create (?:or replace )?function[\s\S]*?\$\$/gi)].every((m) => /set search_path = ''/.test(m[0])))
}

console.log(`\n${count - failed}/${count} checks passed.`)
if (failed) process.exit(1)
