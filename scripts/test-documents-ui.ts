// Offline checks of the documents screens: a student's Documents tab
// (StudentDocuments) rendered to markup with react-dom/server on an invented
// caseload, and the rules the screens' source must keep. No keys, no network.
// Only invented people.
//
// The components reach the store, which reads the build's settings
// (import.meta.env), which only Vite supplies: they are loaded through Vite's
// own loader, with no server listening and nothing fetched.

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import type { AppData, DocumentType, StudentDocument } from '../src/types'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !detail ? '' : `  (${detail})`}`)
}

// Nothing is fetched: anything a component asks the server is answered "not here".
globalThis.fetch = async () => new Response('{}', { status: 404 })

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const storeMod = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const docsMod = (await vite.ssrLoadModule('/src/components/files/StudentDocuments.tsx')) as typeof import('../src/components/files/StudentDocuments')
const modelMod = (await vite.ssrLoadModule('/src/lib/docEntries.ts')) as typeof import('../src/lib/docEntries')

// ── An invented student with a little of everything ─────────────────────────
const folder = (id: string, name: string, position: number, extra: Partial<DocumentType> = {}): DocumentType => ({ id, name, description: '', sensitivity: 'standard', position, scope: 'student', ...extra })
const FOLDERS: DocumentType[] = [
  folder('f-tr', 'Transcripts and grades', 1),
  folder('f-te', 'Test scores', 2),
  folder('f-es', 'Essays and writing', 3, { systemKey: 'essays' }),
  folder('f-fin', 'Financial aid', 4, { sensitivity: 'restricted' }),
  folder('f-other', 'Other', 5),
]
const MAYA = { id: 'st-maya', firstName: 'Maya', lastName: 'Ortiz', gradYear: 2027, archived: false } as unknown as AppData['students'][number]
const doc = (id: string, extra: Partial<StudentDocument>): StudentDocument => ({ id, studentId: MAYA.id, name: id, kind: 'other', category: 'other', addedOn: '2026-11-20', addedBy: 'counselor', ...extra })
const pdf = (id: string, typeId: string | undefined, title: string, extra: Partial<StudentDocument> = {}) => doc(id, { title, typeId, originalFilename: `${id}.pdf`, storagePath: `f/${MAYA.id}/${id}/x.pdf`, mimeType: 'application/pdf', uploadedByKind: 'counselor', fileStatus: 'filed', openedAt: '2026-11-21T00:00:00Z', ...extra })
const documents: StudentDocument[] = [
  doc('essay-1', { kind: 'essay', name: 'Personal statement', status: 'drafting', wordLimit: 650 }),
  pdf('tr-1', 'f-tr', 'Transcript, grades 9 to 11', { sharedWithStudent: true }),
  pdf('scan-1', undefined, 'scan', { fileStatus: 'suggested', aiSuggestion: { typeId: 'f-te', title: 'Practice test score report', reason: 'r', alternatives: [], sure: true, model: 'm', at: '2026-11-20T00:00:00Z' } }),
]
const base = storeMod.emptyAppData()
const data: AppData = { ...base, firm: { ...base.firm, members: { u: 'Sarah Lindqvist' } }, students: [MAYA], documentTypes: FOLDERS, documents }
// Rendered on the server, a store answers its first state (zustand's server snapshot): the caseload is put there.
const setData = (next: AppData) => Object.assign(storeMod.useStore.getInitialState(), { mode: 'firm', account: { status: 'ready', userId: 'u', email: 'sarah@example.com', firmId: 'f', role: 'owner' }, data: next })
setData(data)

const render = (path: string, props: Partial<Parameters<typeof docsMod.StudentDocuments>[0]> = {}) =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(docsMod.StudentDocuments, { student: MAYA, ...props })))
const html = render('/app/students/st-maya?tab=documents')
const at = (needle: string) => html.indexOf(needle)
const words = (s: string) => s.replace(/<span class="sr-only">.*?<\/span>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

// ── The tab ──
check('the control row: search, the four chips, then the one filled New', /Search Maya’s documents/.test(html) && ['All', 'Essays and stories', 'Google Drive', 'Shared with Maya'].every((c) => words(html).includes(c)) && (html.match(/<button[^>]*bg-primary/g) ?? []).length === 1)
check('Unsorted comes before the folders', at('>Unsorted<') > 0 && at('>Unsorted<') < at('<caption'), `${at('>Unsorted<')} ${at('<caption')}`)
check('an Unsorted row says the suggestion, with Accept and Choose a folder', html.includes('Suggested: <span class="text-heading">Test scores</span>, as “Practice test score report”') && words(html).includes('Accept') && words(html).includes('Choose a folder'))
check('the essays folder is the first folder, open, with the essay in it', at('Essays and writing') < at('Transcripts and grades') && html.includes('data-entry="doc:essay-1"') && at('data-entry="doc:essay-1"') < at('Transcripts and grades'))
check('every open folder is listed, an empty one saying Empty', ['Test scores', 'Other'].every((n) => html.includes(n)) && (words(html).match(/Empty/g) ?? []).length >= 2)
check('a folder only an owner can open is marked with a lock', /Financial aid<\/span><span title="Only an owner can open these files"/.test(html))
check('folder headers are buttons with aria-expanded; the table has a caption', /<button type="button" aria-expanded="(true|false)"/.test(html) && html.includes('<caption class="sr-only">Maya’s documents, by folder</caption>'))
check('a folder opened from the address shows its rows; the Shared column names the student', render('/app/students/st-maya?tab=documents&open=f-es,f-tr').includes('title="Maya can see this"') && !html.includes('data-entry="doc:tr-1"'))
check('no "Essay drafts: In Essays" footer, and no old places', !/Essay drafts|To file|Recent<\/a>|From Google Drive<\/a>/.test(html))
check('an essay row opens the essay route', JSON.stringify(modelMod.documentEntry(data, {}, documents[0])?.open) === JSON.stringify({ how: 'route', to: '/app/students/st-maya/essays/essay-1' }))

// ── Nested, on the Documents page ──
const nested = render('/app/documents?open=st-maya', { nested: true })
check('nested: no control row of its own (no search, no filled button)', !nested.includes('Search Maya’s documents') && !/<button[^>]*bg-primary/.test(nested))
check('nested: Unsorted is a level-3 heading, then the same folder table', /<h3[^>]*>Unsorted/.test(nested) && nested.includes('<caption'))
const searching = render('/app/documents', { nested: true, query: 'transcript' })
check('nested with the page’s search: matching folders open, the rest say No match, Unsorted hidden', searching.includes('data-entry="doc:tr-1"') && words(searching).includes('No match') && !/>Unsorted</.test(searching))

// ── An empty student ──
setData({ ...data, documents: [] })
const empty = render('/app/students/st-maya?tab=documents')
check('a student with nothing: one line with three direct actions, every folder Empty, no Unsorted', words(empty).includes('Nothing for Maya yet.') && words(empty).includes('Upload files') && words(empty).includes('start an essay') && !/>Unsorted</.test(empty) && (words(empty).match(/Empty/g) ?? []).length >= 4)
setData(data)

// ── An essay made from each of the three entry points is in all three places, with no reload ──
// The Essays queue, the student's Essays tab and Documents' New essay all save through the one
// createEssay (newEssay.ts) with the store's addDocument; each is driven here with its own
// arguments. Then, with nothing read again from the server (no essay facts), each new essay is
// in the Documents list (the read model and the tab as drawn), in the queue's list (every
// student's essayFacts) and in the student's Essays tab (that student's essayFacts).
{
  const newEssay = (await vite.ssrLoadModule('/src/screens/counselor/essay/newEssay.ts')) as typeof import('../src/screens/counselor/essay/newEssay')
  const factsLib = (await vite.ssrLoadModule('/src/lib/essayFacts.ts')) as typeof import('../src/lib/essayFacts')
  const factsService = (await vite.ssrLoadModule('/src/services/essayFacts.ts')) as typeof import('../src/services/essayFacts')
  factsService.setEssayFactsBackend({ forStudent: async () => [], forAll: async () => ({ facts: [], more: false }), setDetails: async () => undefined })
  storeMod.useStore.setState({ data, mode: 'firm', account: { status: 'ready', userId: 'u', email: 'sarah@example.com', firmId: 'f', role: 'owner' } as never })
  const who = { firmId: 'f', userId: 'u' }
  const input = (name: string) => ({ name, promptKind: 'why_college' as const, prompt: 'Why us?', limit: 300, limitUnit: 'words' as const })
  const made: { from: string; id: string }[] = []
  for (const from of ['the Essays queue', 'the student’s Essays tab', 'Documents › New essay']) {
    const result = await newEssay.createEssay({ studentId: MAYA.id, who, colleges: storeMod.useStore.getState().data.colleges, addDocument: storeMod.useStore.getState().addDocument, input: input(`Made from ${from}`) })
    made.push({ from, id: result.id })
  }
  const now = storeMod.useStore.getState().data
  setData(now)
  const entries = modelMod.entriesForStudent(now, {}, MAYA.id)
  const tab = render('/app/students/st-maya?tab=documents')
  const queue = now.students.filter((x) => !x.archived).flatMap((student) => factsLib.essayFacts({ student, documents: now.documents, colleges: now.colleges, server: [] }))
  const essaysTab = factsLib.essayFacts({ student: MAYA, documents: now.documents, colleges: now.colleges, server: [] })
  for (const { from, id } of made) {
    check(`an essay made from ${from} is in Documents (the list and the tab as drawn)`, entries.some((e) => e.key === `doc:${id}` && e.kind === 'essay') && tab.includes(`data-entry="doc:${id}"`))
    check(`…in the Essays queue and in the student’s Essays tab, with nothing read again`, queue.some((f) => f.id === id) && essaysTab.some((f) => f.id === id))
  }
  const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  check('the three entry points save through the same createEssay with the store’s addDocument', ['src/screens/counselor/EssayQueue.tsx', 'src/screens/counselor/student/EssaysTab.tsx', 'src/components/files/NewEssay.tsx'].every((f) => /createEssay\(\{[\s\S]{0,200}addDocument[\s\S]{0,200}useStore|useStore[\s\S]*createEssay\(\{[\s\S]{0,200}addDocument/.test(src(f))))
  setData(data)
}

// ── The rules the source keeps ──
const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const SCREENS = ['src/components/files/StudentDocuments.tsx', 'src/components/files/DocTable.tsx', 'src/screens/counselor/Documents.tsx', 'src/components/files/useEntryActions.tsx', 'src/components/files/browser/NewMenu.tsx']
check('theme colours only: no hex values on the documents screens', SCREENS.every((f) => !/#[0-9a-fA-F]{3,8}\b/.test(source(f).replace(/\/\/.*$/gm, ''))), SCREENS.filter((f) => /#[0-9a-fA-F]{3,8}\b/.test(source(f))).join(', '))
check('the student tab uses StudentDocuments, the old browser is gone', source('src/screens/counselor/student/DocumentsTab.tsx').includes('<StudentDocuments student={student} />') && !source('src/screens/counselor/Documents.tsx').includes('FileBrowser'))
check('the sidebar page opens a student in place: a disclosure with aria-expanded, never a link to the tab', /aria-expanded=\{open\}/.test(source('src/screens/counselor/Documents.tsx')) && !/to=\{`\/app\/students\/\$\{student\.id\}\?tab=documents`\}/.test(source('src/screens/counselor/Documents.tsx')))
check('the sidebar page keeps open students in the address', source('src/screens/counselor/Documents.tsx').includes("p.set('open', next.join(','))"))
check('the essays folder is the only place New essay and New story are offered from a folder', source('src/components/files/StudentDocuments.tsx').includes('writing: !folderId || folderId === essaysId'))
check('New folder is not in the New menu', !source('src/components/files/browser/NewMenu.tsx').includes("label: 'New folder'"))
check('the Drive line says Google files stay in Drive', source('src/components/google/DrivePicker.tsx').includes('Google Docs, Sheets and Slides stay in Drive and open there. Other files are copied. Nothing in Drive is changed.'))
check('no bare "Already imported." in the tray', !source('src/components/files/Tray.tsx').replace(/\/\*\*.*\*\//g, '').includes("note: 'Already imported.'"))
check('no toast sends the counselor to the essay’s page to share', ![...SCREENS, 'src/components/files/ShareWithStudent.tsx'].some((f) => source(f).includes('Share it from the essay’s page')))

await vite.close()
console.log(failed ? `\n${failed} of ${count} documents screen checks failed.` : `\nAll ${count} documents screen checks passed.`)
process.exit(failed ? 1 : 0)
