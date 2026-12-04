// One press, one save: the edits a press makes and the messages it queues go to
// the database in one call (save_changes), so a failure halfway leaves nothing
// half-written. Through the real store, with Supabase's requests answered here.
// No keys and no network. The database side is proved in scripts/test-integrity.ts.
//
//   node --import tsx scripts/test-one-press.ts      (also run by npm run test:notes)

type Row = Record<string, unknown>
type Mode = 'together' | 'missing' | 'refused' | 'lost' | 'conflict'
let mode: Mode = 'together'
const calls: string[] = []
const outbox = new Map<string, Row>()
const tasks = new Map<string, Row>()
const cancelled: string[] = []
const expected: unknown[] = []
let version = 0
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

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
function apply(changes: Row | null): void {
  const put = ((changes?.upsert as Row | undefined)?.tasks ?? []) as Row[]
  for (const t of put) tasks.set(String(t.id), t)
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
  const args = (typeof raw === 'string' && raw ? JSON.parse(raw) : {}) as Row
  const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1]
  if (name) calls.push(name)
  if (name === 'save_changes') {
    if (mode === 'missing') return json({ code: 'PGRST202', message: 'Could not find the function public.save_changes', details: null, hint: null }, 404)
    if (mode === 'refused') return json({ code: '22023', message: 'The message needs the parent it is addressed to.', details: null, hint: null }, 400)
    expected.push((args.changes as Row | null)?.expect)
    if (mode === 'conflict') return json({ code: 'PT409', message: 'Someone else changed this just before you.', details: '[{"table":"tasks"}]', hint: null }, 409)
    // All of it, or none of it: the stand-in does what the function does.
    apply(args.changes as Row | null)
    const queued = ((args.messages ?? []) as Row[]).map(queue)
    if (mode === 'lost') throw new TypeError('Failed to fetch')
    const written = (((args.changes as Row | null)?.upsert as Row | undefined)?.tasks ?? []) as Row[]
    version++
    return json({ queued, already: [], versions: written.length ? { tasks: Object.fromEntries(written.map((t) => [t.id, `2026-12-04T10:00:00.00000${version}+00:00`])) } : {} })
  }
  if (name === 'queue_message') return json(queue(args.payload as Row))
  if (name === 'apply_changes') {
    apply(args.changes as Row)
    return json(null)
  }
  if (name === 'cancel_message') {
    const row = outbox.get(String(args.id))
    cancelled.push(String(args.id))
    if (!row) return json({ code: '42501', message: 'That message can no longer be undone.', details: null, hint: null }, 403)
    row.status = 'cancelled'
    return json({ message: row, activity: { id: crypto.randomUUID(), firm_id: 'f', student_id: row.student_id, at: new Date().toISOString(), actor: 'counselor', actor_user: 'u', text: 'Cancelled a message.' } })
  }
  return json(null)
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { attempt, emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { sawRows } = (await vite.ssrLoadModule('/src/data/versions.ts')) as typeof import('../src/data/versions')

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })
auth.refreshSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })
// A reload after a failure asks the database for the truth; here it keeps what the store has.
useStore.setState({ reload: async () => undefined } as never)

const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
const student = crypto.randomUUID()
const parent = crypto.randomUUID()
const task = crypto.randomUUID()
const base = emptyAppData()
useStore.setState({
  account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' },
  load: 'ready',
  mode: 'firm',
  data: {
    ...base,
    firm,
    students: [{ id: student, firstName: 'Nora', lastName: 'Vale', gradYear: 2027, school: 'Marlow Ridge', city: 'San Jose', preferredChannel: 'email', email: 'nora@example.com', parents: [{ id: parent, name: 'Helen Vale', relationship: 'Mother', language: 'en', channel: 'email', email: 'helen@example.com', isPrimary: true }], gpa: undefined, gpaWeighted: undefined, tests: { aps: [] }, majors: [], interests: [], activities: [], counselorNotes: '', onboardedOn: '2026-09-01', reportSettings: { schedule: 'after_meetings', recipientIds: [] }, archived: false, weeklyText: true, parentCopy: 'when_slipping' }] as never,
    tasks: [{ id: task, studentId: student, title: 'Draft the essay', category: 'essay', owner: 'student', dueDate: '2026-12-10', status: 'todo', createdOn: '2026-12-01', source: 'counselor', attachments: [] }] as never,
  },
})

/** One press: a change to the task and a message to the parent, saved together. */
function press(title: string): string {
  let id = ''
  const s = useStore.getState()
  s.together(() => {
    s.updateTask(task, { title })
    id = s.sendMessage({ studentId: student, toKind: 'parent', toName: 'Helen Vale', parentId: parent, channel: 'email', language: 'en', kind: 'parent_report', body: 'Hello Helen, Nora has a draft due.', trigger: 'approved' } as never)
  })
  return id
}
const settle = () => useStore.getState().whenSaved()
const storeTitle = () => (useStore.getState().data.tasks.find((t) => t.id === task) as { title: string } | undefined)?.title
const storeMessage = (id: string) => useStore.getState().data.outbox.find((m) => m.id === id)

// The page read the task at this version.
sawRows('tasks', [{ id: task, updated_at: '2026-12-04T09:00:00.000000+00:00' }])

// ── With the database's one call ─────────────────────────────────────────────
{
  calls.length = 0
  const id = press('Draft the essay, first pass')
  await settle()
  check('one press is one call: the edit and the message go together', calls.filter((c) => c !== 'cancel_message').join(',') === 'save_changes', calls)
  check('…both are saved', (tasks.get(task) as Row | undefined)?.title === 'Draft the essay, first pass' && outbox.get(id)?.status === 'queued')
  check('…and the page shows the message queued', storeMessage(id)?.status === 'queued')
}

// ── Two people editing one record ────────────────────────────────────────────
{
  const sentFirst = expected[0] as { tasks?: Record<string, string> } | undefined
  check('a save names the version of the task this page read', sentFirst?.tasks?.[task] === '2026-12-04T09:00:00.000000+00:00', expected)
  expected.length = 0
  useStore.getState().updateTask(task, { title: 'Draft the essay, second pass' })
  await settle()
  const sentNext = expected[0] as { tasks?: Record<string, string> } | undefined
  check('…and the next save names the version the last one answered with, not the old one', sentNext?.tasks?.[task] === '2026-12-04T10:00:00.000001+00:00', expected)

  mode = 'conflict'
  const result = await attempt(() => useStore.getState().updateTask(task, { title: 'Changed on a stale page' }))
  check('when someone else changed it first, the save is refused and the page says so plainly', !result.ok && /^Someone else changed it just before you/.test(result.reason), result)
  check('…and their version stays: this page’s change is not kept', storeTitle() === 'Draft the essay, second pass' && (tasks.get(task) as Row).title === 'Draft the essay, second pass')
  mode = 'together'
}

// ── The database refuses the press ───────────────────────────────────────────
{
  mode = 'refused'
  calls.length = 0
  const was = storeTitle()
  const id = press('Changed by a press that failed')
  await settle()
  check('a refused press leaves the page as it was: the edit is not kept', storeTitle() === was)
  check('…the message is not on the page', storeMessage(id) === undefined)
  check('…and nothing reached the database', (tasks.get(task) as Row | undefined)?.title === was && !outbox.has(id))
}

// ── The answer is lost after the database saved it ───────────────────────────
{
  mode = 'lost'
  cancelled.length = 0
  const id = press('Saved, but the answer was lost')
  await settle()
  check('when the answer is lost after the database saved the press, its message is undone, not left to go', cancelled.includes(id) && outbox.get(id)?.status === 'cancelled', { cancelled, status: outbox.get(id)?.status })
}

// ── A database without the function yet ─────────────────────────────────────
{
  mode = 'missing'
  calls.length = 0
  const id = press('Saved the old way')
  await settle()
  check('without the function, the press is saved with the separate calls it always made', calls.includes('save_changes') && calls.indexOf('queue_message') > calls.indexOf('save_changes') && calls.includes('apply_changes'), calls)
  check('…and both land', (tasks.get(task) as Row | undefined)?.title === 'Saved the old way' && outbox.get(id)?.status === 'queued')
  calls.length = 0
  press('Saved the old way again')
  await settle()
  check('…and it is not asked for again on the next press', !calls.includes('save_changes'), calls)
}

// ── A removal in two steps can be run again ──────────────────────────────────
// Removing students takes their stored files first (the server), then their rows. When the
// second step fails, the first is done and harmless to repeat: pressing again finishes it.
{
  const source = (await import('node:fs')).readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('removeStudents: async (ids) =>'), source.indexOf('removeStudents: async (ids) =>') + 2600)
  check('removing students takes the files first and the rows second, each step safe to repeat', /clearStudentFiles\(/.test(body) && body.indexOf('clearStudentFiles(') < body.indexOf('attempt(') && /return plainReason\(error\)/.test(body))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} one-press checks passed.` : `\n${failed} of ${count} one-press checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
