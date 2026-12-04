// Failure on purpose, in the browser (item 4.4). The store is driven as the
// screens drive it, with Supabase's and the server's answers made here, and
// one write is made to fail partway. Each check asks the same three things as
// scripts/test-failures.ts: one sentence to read, nothing typed lost, nothing
// left half-written in what the database holds.
//
// Covered elsewhere and not repeated: the network dropping after the database
// saved an Approve (the "lost answer" in scripts/test-one-press.ts), a refused
// press with one database call (same file), and a session that ends during a
// save (scripts/test-saves.ts and scripts/test-signin.ts).
//
//   node --import tsx scripts/test-failures-browser.ts      (also run by npm run test:notes)

export {}

type Row = Record<string, unknown>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// ── What the database holds, and which call is made to fail ─────────────────
const outbox = new Map<string, Row>()
const students = new Map<string, Row>()
const tasks = new Map<string, Row>()
const calls: string[] = []
/** The rpc or server action to refuse, and on which of its calls (1 = the first). */
let refuse: { name: string; on: number; error?: 'network' } | undefined
const seen = new Map<string, number>()
let withFunction = true

function queue(p: Row): Row {
  const at = new Date().toISOString()
  const row: Row = {
    id: p.id, firm_id: 'f', student_id: p.studentId, sent_at: at, to_kind: p.toKind, to_name: p.toName, parent_id: p.parentId ?? null,
    channel: p.channel, language: p.language, kind: p.kind, body: p.body, body_en: p.bodyEn ?? null, trigger: p.trigger ?? 'approved',
    task_id: p.taskId ?? null, note: p.note ?? null, dedupe_key: p.dedupeKey ?? null, approval: { by: 'Sarah Lee', byId: 'u', at },
    status: 'queued', send_after: new Date(Date.now() + 10_000).toISOString(), approved_by: 'u', approved_at: at, provider_message_id: null, error: null, delivery_detail: null,
  }
  outbox.set(String(p.id), row)
  return { message: row, activity: { id: crypto.randomUUID(), firm_id: 'f', student_id: p.studentId, at, actor: 'counselor', actor_user: 'u', text: 'Approved a message.' } }
}
function apply(changes: Row | null | undefined): void {
  const up = (changes?.upsert ?? {}) as Record<string, Row[]>
  for (const t of up.tasks ?? []) tasks.set(String(t.id), t)
  for (const s of up.students ?? []) students.set(String(s.id), s)
  const del = (changes?.delete ?? {}) as Record<string, string[]>
  for (const id of del.students ?? []) students.delete(id)
}
/** True when this call is the one a check said to refuse. */
function refused(name: string): boolean {
  const n = (seen.get(name) ?? 0) + 1
  seen.set(name, n)
  return refuse?.name === name && refuse.on === n
}
const refusal = () => (refuse?.error === 'network' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(json({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }, 500)))

/** Documents the server holds, and what storage holds. */
const documents = new Map<string, Row>()
const stored = new Set<string>()
let storageDown = false
let exportFetchDown = new Set<string>()

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
  const text = typeof raw === 'string' ? raw : ''
  const args = (text && text.startsWith('{') ? JSON.parse(text) : {}) as Row

  // ── The server's documents route ──
  if (url.includes('/api/documents')) {
    const action = String(args.action)
    const answer = (data: unknown) => json({ ok: true, data })
    calls.push(`documents:${action}`)
    if (refused(`documents:${action}`)) return refusal()
    if (action === 'start') {
      const id = crypto.randomUUID()
      const row = { id, firm_id: 'f', student_id: args.studentId ?? null, name: args.filename, original_filename: args.filename, mime_type: args.type, size_bytes: args.size, storage_path: `f/${args.studentId ?? '_'}/${id}/${args.filename}`, file_status: 'uploading', uploaded_by_kind: 'counselor', created_at: new Date().toISOString() }
      documents.set(id, row)
      return answer(row)
    }
    if (action === 'delete') {
      const row = documents.get(String(args.documentId))
      if (row) stored.delete(String(row.storage_path))
      documents.delete(String(args.documentId))
      return answer({ removed: [args.documentId] })
    }
    if (action === 'finish') return answer({ ...documents.get(String(args.documentId)), file_status: 'sorting' })
    if (action === 'open') {
      const row = documents.get(String(args.documentId))
      return answer({ url: `https://storage.test/signed/${row?.id}`, document: row })
    }
    return answer({ removed: [] })
  }
  // ── A stored file fetched for the export ──
  if (url.startsWith('https://storage.test/signed/')) {
    const id = url.split('/').pop()!
    if (exportFetchDown.has(id)) throw new TypeError('Failed to fetch')
    return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'content-type': 'application/pdf' } })
  }

  // ── Supabase's database functions ──
  const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1]
  if (name) calls.push(name)
  // "write" is whichever of the two the store uses for edits: save_changes, or apply_changes before that function exists.
  if (name && (refused(name) || ((name === 'save_changes' || name === 'apply_changes') && refuse?.name === 'write' && refused('write')))) return refusal()
  if (name === 'save_changes') {
    if (!withFunction) return json({ code: 'PGRST202', message: 'Could not find the function public.save_changes', details: null, hint: null }, 404)
    apply(args.changes as Row)
    const queued = ((args.messages ?? []) as Row[]).map(queue)
    return json({ queued, already: [], versions: {} })
  }
  if (name === 'queue_message') return json(queue(args.payload as Row))
  if (name === 'apply_changes') {
    apply(args.changes as Row)
    return json(null)
  }
  if (name === 'cancel_message') {
    const row = outbox.get(String(args.id))
    if (!row) return json({ code: '42501', message: 'That message can no longer be undone.', details: null, hint: null }, 403)
    row.status = 'cancelled'
    return json({ message: row, activity: { id: crypto.randomUUID(), firm_id: 'f', student_id: row.student_id, at: new Date().toISOString(), actor: 'counselor', actor_user: 'u', text: 'Cancelled a message.' } })
  }
  if (name === 'record_export') return json(null)
  return json(null)
}) as typeof fetch

// The browser sends a file to storage with XMLHttpRequest (for its progress). A stand-in that
// stores it, or drops the connection the way a browser reports it.
class FakeXhr {
  status = 0
  responseText = ''
  upload: { onprogress?: (e: { loaded: number }) => void } = {}
  onload?: () => void
  onerror?: () => void
  ontimeout?: () => void
  private url = ''
  open(_method: string, url: string) {
    this.url = url
  }
  setRequestHeader() {}
  getResponseHeader() {
    return null
  }
  send() {
    setTimeout(() => {
      if (storageDown) return this.onerror?.()
      stored.add(this.url.split('/object/documents/')[1] ?? '')
      this.status = 200
      this.responseText = '{"Key":"documents/x"}'
      this.onload?.()
    }, 0)
  }
}
;(globalThis as unknown as Record<string, unknown>).XMLHttpRequest = FakeXhr

// ── The store, through Vite's own loader (it reads import.meta.env) ─────────
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
type Notice = import('../src/lib/notify').Notice

let failed = 0
let count = 0
const check = (label: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}
/** One sentence a person can read: no database, server or browser words in it. */
const plain = (message: unknown) => typeof message === 'string' && /^[A-Z“"]/.test(message.trim()) && /[.!?”")]$/.test(message.trim()) && !/fetch|statement|timeout|rpc|apply_changes|queue_message|save_changes|PGRST|\b5\d\d\b|TypeError|undefined|null/i.test(message)

const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session: { user: { id: 'u' }, access_token: 'token' } }, error: null })
auth.refreshSession = async () => ({ data: { session: { user: { id: 'u' }, access_token: 'token' } }, error: null })
useStore.setState({ reload: async () => undefined } as never)
const notices: Notice[] = []
onNotify((n) => notices.push(n))
const settle = () => useStore.getState().whenSaved()
const reset = (r?: typeof refuse) => {
  refuse = r
  seen.clear()
  calls.length = 0
  notices.length = 0
}

const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
const STUDENT = crypto.randomUUID()
const PARENT = crypto.randomUUID()
const OTHER_PARENT = crypto.randomUUID()
const TASK = crypto.randomUUID()
const nora = { id: STUDENT, firstName: 'Nora', lastName: 'Vale', gradYear: 2027, school: 'Marlow Ridge', city: 'San Jose', preferredChannel: 'email', email: 'nora@example.com', parents: [{ id: PARENT, name: 'Helen Vale', relationship: 'Mother', language: 'en', channel: 'email', email: 'helen@example.com', isPrimary: true }, { id: OTHER_PARENT, name: 'Owen Vale', relationship: 'Father', language: 'en', channel: 'email', email: 'owen@example.com', isPrimary: false }], gpa: undefined, gpaWeighted: undefined, tests: { aps: [] }, majors: [], interests: [], activities: [], counselorNotes: '', onboardedOn: '2026-09-01', reportSettings: { schedule: 'after_meetings', recipientIds: [] }, archived: false, weeklyText: true, parentCopy: 'when_slipping' }
const draftTask = { id: TASK, studentId: STUDENT, title: 'Draft the essay', category: 'essay', owner: 'student', dueDate: '2026-12-10', status: 'todo', createdOn: '2026-12-01', source: 'counselor', attachments: [] }
tasks.set(TASK, { ...draftTask })
useStore.setState({
  account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' },
  load: 'ready',
  mode: 'firm',
  data: { ...emptyAppData(), firm, students: [nora] as never, tasks: [draftTask] as never },
})
const storeTitle = () => (useStore.getState().data.tasks.find((t) => t.id === TASK) as { title: string } | undefined)?.title

/** One press: a change to the task and a message to each parent, saved together. */
function press(title: string): string[] {
  const ids: string[] = []
  const s = useStore.getState()
  s.together(() => {
    s.updateTask(TASK, { title })
    for (const [parentId, toName] of [[PARENT, 'Helen Vale'], [OTHER_PARENT, 'Owen Vale']]) {
      ids.push(s.sendMessage({ studentId: STUDENT, toKind: 'parent', toName, parentId, channel: 'email', language: 'en', kind: 'parent_report', body: `Hello ${toName.split(' ')[0]}, Nora has a draft due.`, trigger: 'approved' } as never))
    }
  })
  return ids
}

// ── 1. One press, the old separate calls: the second of three writes fails ──
// Without save_changes in the database (not yet pushed), a press is: the first
// message, the second message, then the edits. Each is made to fail in turn.
{
  withFunction = false
  for (const [label, r] of [
    ['the second message is refused', { name: 'queue_message', on: 2 }],
    ['the edits are refused after both messages were queued', { name: 'apply_changes', on: 1 }],
    ['the connection drops on the second message', { name: 'queue_message', on: 2, error: 'network' as const }],
  ] as const) {
    reset(r)
    const before = storeTitle()
    const ids = press(`Changed by a press where ${label}`)
    await settle()
    const live = ids.filter((id) => outbox.get(id)?.status === 'queued')
    check(`a press where ${label}: no message is left on its way`, live.length === 0, { live, calls })
    check(`…the edit is not kept, on the page or in the database`, storeTitle() === before && (tasks.get(TASK) as Row).title === before)
    check(`…neither message shows on the page as queued`, ids.every((id) => !useStore.getState().data.outbox.some((m) => m.id === id && m.status === 'queued')))
    const said = notices.at(-1)
    const text = said && 'message' in said ? said.message : ''
    check(`…and one sentence says nothing was sent`, Boolean(said) && said!.kind !== 'retry' && /nothing was sent/i.test(text) && plain(text.replace(/ The draft is back where it was\.$/, '')), notices)
  }
  withFunction = true
}

// ── 2. The import: the second of three batches fails ───────────────────────
{
  reset({ name: 'write', on: 2 })
  const row = (first: string) => ({ student: { firstName: first, lastName: 'Imported', gradYear: 2027, school: 'Marlow Ridge', city: 'San Jose', preferredChannel: 'email' as const }, profile: {}, parents: [] })
  const one = await useStore.getState().addImportedStudents([row('Ada'), row('Ben')])
  const two = await useStore.getState().addImportedStudents([row('Cy'), row('Di')])
  const names = () => useStore.getState().data.students.map((s) => s.firstName)
  check('an import whose second batch fails: the first batch is saved, on the page and in the database', Array.isArray(one) && one.every((id) => students.has(id)) && ['Ada', 'Ben'].every((n) => names().includes(n)))
  check('…the second batch answers "not saved", so the screen keeps those rows in its table to try again', two === undefined && !names().includes('Cy') && !names().includes('Di'), { two, names: names() })
  check('…and nothing of the second batch reached the database', ![...students.values()].some((s) => s.first_name === 'Cy' || s.firstName === 'Cy'))
  reset()
  const again = await useStore.getState().addImportedStudents([row('Cy'), row('Di')])
  check('…"Try the rest again" saves them', Array.isArray(again) && names().includes('Cy') && names().includes('Di'))
}

// ── 3. An upload whose file never reaches storage ───────────────────────────
{
  reset()
  storageDown = true
  const file = new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], 'transcript.pdf', { type: 'application/pdf' })
  let error: unknown
  try {
    await useStore.getState().uploadFile(file, { studentId: STUDENT })
  } catch (e) {
    error = e
  }
  storageDown = false
  const { reasonOf } = (await vite.ssrLoadModule('/src/components/files/Tray.tsx')) as { reasonOf?: (e: unknown) => string }
  const said = reasonOf ? reasonOf(error) : error instanceof Error ? error.message : String(error)
  check('an upload whose file never reached storage: the tray says "Not uploaded." with a reason to read', Boolean(error) && plain(said), { said, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) })
  check('…the row it made is removed on the server, so no file in the list names nothing', calls.includes('documents:delete') && documents.size === 0, { calls, left: documents.size })
  check('…and it is not on the page', !useStore.getState().data.documents.some((d) => d.fileStatus === 'uploading'))
}

// ── 4. Download my data: one stored file cannot be fetched ──────────────────
{
  reset()
  const { downloadExport } = (await vite.ssrLoadModule('/src/services/exportDownload.ts')) as typeof import('../src/services/exportDownload')
  const a = crypto.randomUUID()
  const b = crypto.randomUUID()
  for (const [id, name] of [[a, 'transcript.pdf'], [b, 'essay.pdf']]) {
    const row = { id, firm_id: 'f', student_id: STUDENT, name, original_filename: name, mime_type: 'application/pdf', size_bytes: 4, storage_path: `f/${STUDENT}/${id}/${name}`, file_status: 'filed' }
    documents.set(id, row)
  }
  useStore.setState((s) => ({ data: { ...s.data, documents: [...documents.values()].map((d) => ({ id: d.id, studentId: STUDENT, name: d.name, title: d.name, originalFilename: d.name, kind: 'file', category: 'other', addedOn: '2026-12-01', addedBy: 'counselor', mimeType: 'application/pdf', sizeBytes: 4, storagePath: d.storage_path, fileStatus: 'filed', uploadedByKind: 'counselor' })) as never } }))
  exportFetchDown = new Set([b])
  let saved: Blob | undefined
  const g = globalThis as unknown as Record<string, unknown>
  g.URL = Object.assign(URL, { createObjectURL: (blob: Blob) => ((saved = blob), 'blob:x'), revokeObjectURL: () => undefined })
  g.document = { createElement: () => ({ click() {}, remove() {}, set href(_: string) {}, set download(_: string) {} }), body: { append() {} } }
  g.window = { setTimeout: (f: () => void) => setTimeout(f, 0) }
  let result: { missing: number } | undefined
  let error: unknown
  try {
    result = await downloadExport()
  } catch (e) {
    error = e
  }
  const zip = saved ? Buffer.from(await saved.arrayBuffer()).toString('latin1') : ''
  check('Download my data with one file that cannot be fetched: the zip is still made, and says how many were left out', !error && result?.missing === 1 && zip.length > 0, { error: error instanceof Error ? error.message : error, result })
  check('…its read-me names the file that is missing, so it can be downloaded by hand', zip.includes('read-me.txt') && zip.includes('essay.pdf') && /could not be added/.test(zip))
  exportFetchDown = new Set()
  documents.clear()
}

// ── 5. Deleting a student with files: the rows are refused after the files went ──
{
  reset({ name: 'write', on: 1 })
  const doomed = crypto.randomUUID()
  students.set(doomed, { id: doomed, first_name: 'Quinn' })
  useStore.setState((s) => ({ data: { ...s.data, students: [...s.data.students, { ...nora, id: doomed, firstName: 'Quinn', parents: [] } as never] } }))
  const reason = await useStore.getState().removeStudents([doomed])
  check('deleting a student whose rows are then refused: the student is still on the page and in the database', useStore.getState().data.students.some((s) => s.id === doomed) && students.has(doomed))
  check('…with a sentence to read', plain(reason), reason)
  reset()
  const again = await useStore.getState().removeStudents([doomed])
  check('…and pressing again finishes it', again === 1 && !useStore.getState().data.students.some((s) => s.id === doomed) && !students.has(doomed), { again })
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} browser failure checks passed.` : `\n${failed} of ${count} browser failure checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
