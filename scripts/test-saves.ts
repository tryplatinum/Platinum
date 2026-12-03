// Offline checks for what happens when a save fails (Part 4 of the first-hour
// run): the form's own save reports failure and the store keeps nothing, a
// failure is said in a counselor's words, and only a counselor's own page is
// returned to after signing in again. No keys and no network: Supabase's
// requests are answered here.

let online = true
let expired = false
const calls: string[] = []
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  calls.push(url)
  if (!online) throw new TypeError('Failed to fetch')
  if (expired) return new Response(JSON.stringify({ code: 'PGRST301', message: 'JWT expired' }), { status: 401, headers: { 'content-type': 'application/json' } })
  return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch

// The store reads the build's settings (import.meta.env), which only Vite supplies: the modules are
// loaded through Vite's own loader, with no server listening and nothing fetched.
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { attempt, emptyAppData, plainReason, useStore, whatWasNotSaved } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
const { returnPath } = (await vite.ssrLoadModule('/src/lib/returnPath.ts')) as typeof import('../src/lib/returnPath')
type Notice = import('../src/lib/notify').Notice

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

// The session, stood in for: there is one until it is let go of.
let session: { user: { id: string } } | null = { user: { id: 'u' } }
let signedOut = 0
const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session }, error: null })
auth.refreshSession = async () => (expired ? { data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } } : { data: { session }, error: null })
auth.signOut = async () => {
  session = null
  signedOut++
  return { error: null }
}

const notices: Notice[] = []
onNotify((notice) => notices.push(notice))
const settle = () => useStore.getState().whenSaved()
const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), firm } })
const student = { firstName: 'Rosa', lastName: 'Delgado', gradYear: 2027, school: 'Marlow Ridge High School', city: 'San Jose', preferredChannel: 'email' as const }
const students = () => useStore.getState().data.students

// ── A form's own save ───────────────────────────────────────────────────────
online = false
let saved = await attempt(() => useStore.getState().addStudent(student))
check('with no connection a form’s save answers "not saved", with a reason to show', !saved.ok && /no connection/i.test(saved.reason), saved)
check('…the student is not in the firm', students().length === 0)
check('…and no toast is shown: the form says it beside its button', notices.length === 0, notices)

online = true
saved = await attempt(() => useStore.getState().addStudent(student))
check('pressing the button again with the connection back saves it, and answers with the new id', saved.ok && students().length === 1 && students()[0].id === saved.value, saved)
const rosa = students()[0].id

online = false
const parent = await attempt(() => useStore.getState().addParent(rosa, { name: 'Elena Delgado', relationship: 'Mother', language: 'en', channel: 'email', email: 'elena.delgado@example.com' }))
check('a parent that could not be saved is not on the student', !parent.ok && students()[0].parents.length === 0, parent)

// ── A press with no form: a toast with Try again ────────────────────────────
notices.length = 0
useStore.getState().updateStudent(rosa, { city: 'Cupertino' })
await settle()
const toast = notices[0]
check('a change with no form of its own is undone and a toast says what was not saved', students()[0].city === 'San Jose' && toast?.kind === 'retry' && /^Your change to the student was not saved\. There is no connection/.test(toast.message), notices)
check('…in a counselor’s words', toast?.kind === 'retry' && !/fail|fetch|error|rpc|apply_changes|\d{3}/i.test(toast.message), toast)
online = true
if (toast?.kind === 'retry') toast.retry()
await settle()
check('Try again does the same thing again once the connection is back', students()[0].city === 'Cupertino' && notices.length === 1, { city: students()[0].city, notices })

// ── An approval is not repeated from a toast ────────────────────────────────
const source = await (await import('node:fs/promises')).readFile(new URL('../src/store/store.ts', import.meta.url), 'utf8')
check('a failed save that would have queued a message never offers Try again', /if \(redo && fresh\.length === 0\) notifyRetry\(/.test(source))

// ── The session has ended ───────────────────────────────────────────────────
notices.length = 0
expired = true
const late = await attempt(() => useStore.getState().updateStudent(rosa, { city: 'Irvine' }))
check('a save the server refuses because the session ran out lets go of the session', !late.ok && signedOut === 1 && students()[0].city === 'Cupertino', { late, signedOut })
check('…and says so, with where the counselor will come back to', notices.some((n) => n.kind === 'text' && /signed out/.test(n.message) && /come back to this page/.test(n.message)), notices)
expired = false
session = { user: { id: 'u' } }
online = false
signedOut = 0
await attempt(() => useStore.getState().updateStudent(rosa, { city: 'Irvine' }))
check('no connection is not the end of a session: nobody is signed out', signedOut === 0)
online = true

// ── The sentence ────────────────────────────────────────────────────────────
check('a database’s own words are never shown', plainReason(new Error('Could not save: new row violates row-level security policy for table "students"')) === 'The server did not accept it. Try again.' && plainReason(new Error('Could not save: JWT expired')) === 'The server did not accept it. Try again.')
check('a sentence the database wrote for the counselor is', plainReason(new Error('Could not save: Only the firm’s owner can delete a student.')) === 'Only the firm’s owner can delete a student.')
const before = useStore.getState().data
check('what was not saved: a new row is "not added"', whatWasNotSaved({ upsert: { tasks: [{ id: 'new' }] }, delete: {} }, false, before) === 'The task was not added.')
check('…a row that was there is "your change to"', whatWasNotSaved({ upsert: { students: [{ id: rosa }], activity: [{ id: 'a' }] }, delete: {} }, false, before) === 'Your change to the student was not saved.')
check('…a row taken away is "not removed"', whatWasNotSaved({ upsert: {}, delete: { colleges: ['c'] } }, false, before) === 'The college was not removed.')
check('…an approval that queues a message says nothing was sent', whatWasNotSaved(undefined, true, before) === 'The message was not approved, and nothing was sent.')
check('…and anything wider is "that change"', whatWasNotSaved({ upsert: { tasks: [{ id: 't' }], meetings: [{ id: 'm' }] }, delete: {} }, false, before) === 'That change was not saved.')

// ── Back to the same page after signing in ──────────────────────────────────
check('a counselor’s page is returned to, with its query', returnPath('/app/students?sort=deadline&ids=a,b') === '/app/students?sort=deadline&ids=a,b' && returnPath('/app') === '/app' && returnPath('/app/meetings?log=1') === '/app/meetings?log=1')
for (const bad of ['https://example.com/app', '//example.com/app', '/application', '/signin', '/s/abc', '/me', 'app/today', '/app\\..\\x', '/\\example.com', 'javascript:alert(1)', '', undefined, 42, '/app/today\n//example.com']) {
  check(`nothing else is: ${JSON.stringify(bad)}`, returnPath(bad) === undefined)
}

await vite.close()
console.log(failed === 0 ? '\nAll save checks passed.' : `\n${failed} save check(s) failed.`)
process.exit(failed === 0 ? 0 : 1)
