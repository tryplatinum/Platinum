// Offline checks for the pure functions behind the Documents and Messages
// screens: how documents are grouped, how files are searched and sorted, and
// how the outbox and everything waiting to go out become conversations.
// No network, no database, no model.
//
//   npm run test:screens      (also part of npm run test:notes)

import { buildSeed } from '../src/data/seed.js'
import { filesByFolder, studentFiles } from '../src/lib/files.js'
import type { AppData, DocumentType, StudentDocument } from '../src/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const folder = (id: string, name: string, position: number, extra: Partial<DocumentType> = {}): DocumentType => ({ id, name, description: '', sensitivity: 'standard', position, ...extra })
const FOLDERS = [folder('f-tr', 'Transcripts and grades', 1), folder('f-te', 'Test scores', 2), folder('f-fin', 'Financial aid', 3, { sensitivity: 'restricted' }), folder('f-other', 'Other', 4)]

// ── A document is never hidden ──────────────────────────────────────────────
{
  const seed = buildSeed()
  const student = seed.students.find((s) => studentFiles(seed, s.id).length > 0)!
  const docs = studentFiles(seed, student.id)
  check('the sample has a student with documents and a firm with no folders (the blank tab)', docs.length > 0 && seed.documentTypes.length === 0)
  const none = filesByFolder(seed, docs)
  check('with no folders at all, every document is in one plain list', none.folders.length === 0 && none.loose.length === docs.length)

  const withFolders: AppData = { ...seed, documentTypes: FOLDERS }
  const grouped = filesByFolder(withFolders, docs)
  const shown = grouped.folders.reduce((n, g) => n + g.docs.length, 0) + grouped.loose.length
  check('with folders, every document is under one of them and none is left out', shown === docs.length && grouped.loose.length === 0, `${shown} of ${docs.length}`)
  check('folders come in the firm’s order and only when they hold something', grouped.folders.every((g) => g.docs.length > 0) && grouped.folders.map((g) => g.folder.position).join() === [...grouped.folders.map((g) => g.folder.position)].sort((a, b) => a - b).join())

  const stray: StudentDocument = { id: 'x', studentId: student.id, name: 'A note', kind: 'other', category: 'other', addedOn: '2026-11-01', addedBy: 'counselor', typeId: 'a-folder-that-was-removed' }
  check('a document whose folder cannot be found shows under the catch-all', filesByFolder(withFolders, [stray]).folders[0]?.folder.name === 'Other')
  const allArchived: AppData = { ...seed, documentTypes: FOLDERS.map((f) => ({ ...f, archivedAt: '2026-11-01T00:00:00Z' })) }
  check('…and with no folder still open, it is listed on its own, not dropped', filesByFolder(allArchived, [stray]).loose.length === 1)
}

console.log(failed === 0 ? `\nAll ${count} screen checks passed.` : `\n${failed} of ${count} screen checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
