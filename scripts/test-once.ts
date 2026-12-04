// Offline checks that one press, one reminder and one automatic run make one
// result. No keys and no network: Supabase's requests are answered here, and
// the store is loaded through Vite's own module loader (it reads import.meta.env).
//
//   node --import tsx scripts/test-once.ts      (also run by npm run test:notes)

const IN_FLIGHT = 'rule-1:task-1:student'
let queueCalls = 0
/** The trigger each queue_message call asked for. */
const triggers: string[] = []
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (url.includes('/rpc/queue_message')) {
    queueCalls++
    const payload = (JSON.parse(String(init?.body ?? '{}')) as { payload: Record<string, unknown> }).payload
    triggers.push(String(payload.trigger ?? 'approved'))
    // What the database answers once another browser has the same reminder queued (migration 20261215000003_outbox_once).
    if (payload.dedupeKey === IN_FLIGHT) return json({ code: '23505', details: null, hint: null, message: 'duplicate key value violates unique constraint "outbox_dedupe_in_flight"' }, 409)
    const now = new Date()
    const message = { id: payload.id, firm_id: 'f', student_id: payload.studentId, to_kind: payload.toKind, to_name: payload.toName, parent_id: null, channel: payload.channel, language: payload.language, kind: payload.kind, body: payload.body, body_en: null, trigger: payload.trigger ?? 'approved', task_id: null, note: null, dedupe_key: payload.dedupeKey ?? null, status: 'queued', send_after: new Date(now.getTime() + 10_000).toISOString(), sent_at: now.toISOString(), approved_by: 'u', approved_at: now.toISOString(), approval: { by: 'Sarah Lee', byId: 'u', at: now.toISOString() }, error: null, provider_message_id: null, created_at: now.toISOString(), updated_at: now.toISOString() }
    const activity = { id: crypto.randomUUID(), firm_id: 'f', student_id: payload.studentId, actor: 'counselor', text: 'Approved a reminder.', at: now.toISOString(), created_at: now.toISOString() }
    return json({ message, activity })
  }
  // reminderKeysTaken: nothing is queued elsewhere.
  if (url.includes('/rest/v1/outbox')) return json([])
  return json(null)
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
const { isAlreadyQueued } = (await vite.ssrLoadModule('/src/data/repo.ts')) as typeof import('../src/data/repo')

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

const session = { user: { id: 'u' } }
const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session }, error: null })
auth.refreshSession = async () => ({ data: { session }, error: null })

const notices: unknown[] = []
onNotify((notice) => notices.push(notice))
const settle = () => useStore.getState().whenSaved()
const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), firm } })
useStore.getState().addStudent({ firstName: 'Rosa', lastName: 'Delgado', gradYear: 2027, school: 'Marlow Ridge High School', city: 'San Jose', preferredChannel: 'email', email: 'rosa@example.com' })
await settle()
const rosa = useStore.getState().data.students[0].id
const reminder = (dedupeKey: string) => ({ studentId: rosa, toKind: 'student' as const, toName: 'Rosa', channel: 'email' as const, language: 'en' as const, kind: 'reminder_upcoming' as const, body: 'Hi Rosa, a reminder.', trigger: 'automatic' as const, dedupeKey })
const failures = () => notices.filter((n) => (n as { alert?: boolean }).alert || (n as { kind?: string }).kind === 'retry')

// ── The same reminder already queued by another browser ─────────────────────
check('the database’s refusal of a second live reminder is recognised', isAlreadyQueued({ code: '23505', message: 'duplicate key value violates unique constraint "outbox_dedupe_in_flight"' }))
check('…and no other refusal is taken for it', !isAlreadyQueued({ code: '23505', message: 'duplicate key value violates unique constraint "students_pkey"' }) && !isAlreadyQueued({ code: '42501', message: 'outbox_dedupe_in_flight' }) && !isAlreadyQueued(null))
{
  notices.length = 0
  const calls = queueCalls
  const fresh = useStore.getState().sendMessage(reminder('rule-1:task-2:student'))
  const already = useStore.getState().sendMessage(reminder(IN_FLIGHT))
  await settle()
  const outbox = useStore.getState().data.outbox
  check('a reminder another browser already queued is not an error: nothing alarming is said', failures().length === 0, notices)
  check('…it is not tried again', queueCalls === calls + 2)
  check('…this browser’s copy is let go, so only the one that is going shows', !outbox.some((m) => m.id === already))
  check('…and a reminder queued alongside it still went', outbox.some((m) => m.id === fresh && m.status === 'queued'))
}

// ── A second press while the first is still running does nothing ────────────
{
  const { onlyOne } = (await vite.ssrLoadModule('/src/lib/oneAtATime.ts')) as typeof import('../src/lib/oneAtATime')
  const guard = onlyOne()
  let runs = 0
  let release = () => {}
  const work = () =>
    new Promise<string>((done) => {
      runs++
      release = () => done('saved')
    })
  const first = guard(work)
  const second = guard(work)
  release()
  const [a, b] = await Promise.all([first, second])
  check('two presses while the first is running start one piece of work', runs === 1 && a === 'saved' && b === undefined, { runs, a, b })
  check('once it has finished, the next press runs again', (await guard(async () => 'again')) === 'again')
  check('a press after a failure runs again', await (async () => {
    await guard(async () => {
      throw new Error('no')
    }).catch(() => undefined)
    return (await guard(async () => 'ok')) === 'ok'
  })())

  // Each form and button that creates something on the server goes through such a guard.
  const { readFileSync } = await import('node:fs')
  const src = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const guarded: [string, string, RegExp][] = [
    ['Add student, add parent, schedule (a form’s own save)', 'src/components/forms.tsx', /function useSave\(\)[\s\S]{0,400}useState\(onlyOne\)/],
    ['Log meeting and every AI button (useAi)', 'src/components/ui.tsx', /export function useAi\(\)[\s\S]{0,300}useState\(onlyOne\)/],
    ['Sign up, sign in, create firm, accept an invitation (useSubmit)', 'src/screens/counselor/SignIn.tsx', /export function useSubmit\(\)[\s\S]{0,300}useState\(onlyOne\)/],
    ['Import', 'src/screens/counselor/ImportStudents.tsx', /const run = \(\) => guard\(importTicked\)/],
    ['Invite a counselor', 'src/screens/counselor/Firm.tsx', /void guard\(\(\) => sendInvite\(address\)\)/],
  ]
  for (const [what, file, pattern] of guarded) check(`a second press does nothing: ${what}`, pattern.test(src(file)))
  check('Accept invitation uses useSubmit', /useSubmit\(\)/.test(src('src/screens/Join.tsx')))
}

// ── Only an owner's open Platinum sends reminders by itself ─────────────────
{
  const { queuesAutomatically } = (await vite.ssrLoadModule('/src/services/automaticReminders.ts')) as typeof import('../src/services/automaticReminders')
  check('an owner’s browser queues reminders by itself', queuesAutomatically({ status: 'ready', role: 'owner' }))
  check('a counselor’s does not, and neither does a browser not yet signed in', !queuesAutomatically({ status: 'ready', role: 'counselor' }) && !queuesAutomatically({ status: 'loading' }))
  const { readFileSync } = await import('node:fs')
  const run = readFileSync(new URL('../src/services/automaticReminders.ts', import.meta.url), 'utf8')
  check('the automatic run asks that before anything else it does', /if \(account\.status !== 'ready'[^\n]*\n[^\n]*\n\s*if \(!queuesAutomatically\(account\)\) return 0/.test(run))
  // The owner's run itself, end to end in the browser's code: a rule on automatic and a task due tomorrow.
  const { runAutomaticReminders } = (await vite.ssrLoadModule('/src/services/automaticReminders.ts')) as typeof import('../src/services/automaticReminders')
  const { addDays, todayISO } = (await vite.ssrLoadModule('/src/lib/dates.ts')) as typeof import('../src/lib/dates')
  useStore.setState((st) => ({ data: { ...st.data, reminderRules: st.data.reminderRules.map((r) => ({ ...r, mode: r.id === 'student_upcoming' ? ('automatic' as const) : ('off' as const) })) } }))
  useStore.getState().addTask({ studentId: rosa, title: 'Send the activities list', owner: 'student', dueDate: addDays(todayISO(), 1), category: 'planning' })
  await settle()
  const asCounselor = () => useStore.setState((st) => ({ account: { ...(st.account as { status: 'ready'; userId: string; email: string; firmId: string }), role: 'counselor' as const } }))
  const asOwner = () => useStore.setState((st) => ({ account: { ...(st.account as { status: 'ready'; userId: string; email: string; firmId: string }), role: 'owner' as const } }))
  asCounselor()
  const counselorRun = await runAutomaticReminders()
  check('a counselor’s open Platinum queues nothing by itself', counselorRun === 0)
  asOwner()
  const callsBefore = triggers.length
  const ownerRun = await runAutomaticReminders()
  await settle()
  check('the owner’s run still queues the due reminder, marked automatic', ownerRun === 1 && triggers.slice(callsBefore).join() === 'automatic', { ownerRun, triggers: triggers.slice(callsBefore) })
  const settings = readFileSync(new URL('../src/components/ReminderSettings.tsx', import.meta.url), 'utf8')
  // The database refuses a counselor's automatic rule (migration 20261215000004_reminder_owner); the screen shows its sentence as it is.
  const { plainReason } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
  check('the database’s refusal of a counselor’s automatic rule reaches the screen as written', plainReason(new Error('Could not save: Only the firm’s owner can change this.')) === 'Only the firm’s owner can change this.')
  check('the switch says whose account they go from', settings.includes('They go from your account, while you have Platinum open.') && !/teammate/.test(settings))
}

console.log(failed === 0 ? `\nAll ${count} once checks passed.` : `\n${failed} of ${count} once checks FAILED.`)
await vite.close()
process.exit(failed === 0 ? 0 : 1)

export {}
