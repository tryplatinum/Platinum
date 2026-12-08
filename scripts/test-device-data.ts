// What Platinum keeps in this browser (lib/deviceData.ts), checked offline.
//
//   * Every storage key in src/ is in the inventory, so a new one cannot be
//     added without deciding whether signing out clears it.
//   * One counselor's notes, drafts, flags, observations and reworded reminders
//     are kept under their firm and their own id, and a second person on the
//     same browser sees none of them: not in storage, not in memory.
//   * Signing out clears them; someone else signing in clears them first; the
//     same person signing back in after an expired session keeps them.
//   * A reworded reminder kept in the firm's table is read by a second device,
//     and it is what that device approves. Without the table it stays on the
//     device, as before.
//   * The table's rules, in PGlite: a member of the firm reads and writes, a
//     member of another firm cannot, and who edited it comes from the caller.
//
// No keys, no network: Supabase's requests are answered here.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
}

// ── Storage this browser would have ─────────────────────────────────────────

class MemoryStorage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v))
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
  clear() {
    this.map.clear()
  }
}
const local = new MemoryStorage()
const session = new MemoryStorage()
Object.assign(globalThis, { localStorage: local, sessionStorage: session })

// The firm's reminder_edits table, and the outbox, answered here.
const table = new Map<string, Record<string, unknown>>()
let tableThere = true
const queued: Record<string, unknown>[] = []
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = init?.method ?? 'GET'
  const raw = init?.body
  const body = (typeof raw === 'string' && raw ? JSON.parse(raw) : {}) as Record<string, unknown>
  if (url.includes('/rest/v1/reminder_edits')) {
    if (!tableThere) return json({ code: 'PGRST205', message: "Could not find the table 'public.reminder_edits' in the schema cache", details: null, hint: null }, 404)
    const firm = /firm_id=eq\.([^&]+)/.exec(url)?.[1]
    if (method === 'GET') return json([...table.values()].filter((r) => r.firm_id === firm))
    if (method === 'DELETE') {
      const key = decodeURIComponent(/reminder_key=eq\.([^&]+)/.exec(url)?.[1] ?? '')
      table.delete(`${firm}|${key}`)
      return json(null, 204)
    }
    const row = Array.isArray(body) ? body[0] : body
    table.set(`${String(row.firm_id)}|${String(row.reminder_key)}`, { ...row, edited_at: new Date().toISOString() })
    return json(null, 201)
  }
  const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1]
  if (name === 'queue_message') {
    const p = body.payload as Record<string, unknown>
    queued.push(p)
    const at = new Date().toISOString()
    const row = {
      id: p.id, firm_id: 'firm-a', student_id: p.studentId, sent_at: at, to_kind: p.toKind, to_name: p.toName, parent_id: p.parentId ?? null, channel: p.channel, language: p.language,
      kind: p.kind, body: p.body, body_en: p.bodyEn ?? null, trigger: 'approved', task_id: p.taskId ?? null, note: null, dedupe_key: p.dedupeKey ?? null,
      approval: { by: 'A', byId: 'user-a', at }, status: 'queued', send_after: new Date(Date.now() + 10_000).toISOString(), approved_by: 'user-a', approved_at: at,
      provider_message_id: null, error: null, delivery_detail: null,
    }
    return json({ message: row, activity: { id: crypto.randomUUID(), firm_id: 'firm-a', student_id: p.studentId, at, actor: 'counselor', actor_user: 'user-a', text: 'Approved a message.' } })
  }
  return json(null)
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const load = async <T>(path: string) => (await vite.ssrLoadModule(path)) as T
const device = await load<typeof import('../src/lib/deviceData')>('/src/lib/deviceData.ts')
const { useStore } = await load<typeof import('../src/store/store')>('/src/store/store.ts')
const { buildSeed } = await load<typeof import('../src/data/seed')>('/src/data/seed.ts')
const { withFreshIds } = await load<typeof import('../src/data/ids')>('/src/data/ids.ts')
const unsaved = await load<typeof import('../src/lib/unsaved')>('/src/lib/unsaved.ts')
const drafting = await load<typeof import('../src/lib/drafting')>('/src/lib/drafting.ts')
const started = await load<typeof import('../src/lib/gettingStarted')>('/src/lib/gettingStarted.ts')
const edits = await load<typeof import('../src/lib/reminderEdits')>('/src/lib/reminderEdits.ts')
const { databaseReminderEdits } = await load<typeof import('../src/services/reminderEditsBackend')>('/src/services/reminderEditsBackend.ts')
const touches = await load<typeof import('../src/services/touches')>('/src/services/touches.ts')
const colleges = await load<typeof import('../src/services/colleges')>('/src/services/colleges.ts')
const { watchDraftNotices } = await load<typeof import('../src/services/draftNotices')>('/src/services/draftNotices.ts')
const { shownKey } = await load<typeof import('../src/lib/profile/shown')>('/src/lib/profile/shown.ts')
const notify = await load<typeof import('../src/lib/notify')>('/src/lib/notify.ts')
const { useProfileStore } = await load<typeof import('../src/services/profile')>('/src/services/profile.ts')
const { pendingFirm } = await load<typeof import('../src/store/session')>('/src/store/session.ts')
const { reminderQueue } = await load<typeof import('../src/lib/reminders')>('/src/lib/reminders.ts')

// ── Every key in src/ is in the inventory ───────────────────────────────────

const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(name)) files.push(p)
  }
}
walk(new URL('../src', import.meta.url).pathname)
const known = (key: string) => device.DEVICE_KEYS.some((k) => (k.prefix ? key.startsWith(k.key) || k.key.startsWith(key) : key === k.key || k.key.startsWith(key)))
const users = files.filter((f) => /\b(localStorage|sessionStorage)\b/.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')))
const KNOWN_FILES = [
  // docSync.ts and workspace/held.ts keep an essay's unsent changes and unsent comments under the essay draft's own key (essayDraftKey + '.doc', '.held').
  'components/agent/AgentPanel.tsx', 'components/essays/docSync.ts', 'components/essays/essayDraft.ts', 'components/essays/workspace/held.ts', 'components/student/StudentEssayEditor.tsx', 'components/files/browser/NewMenu.tsx', 'components/files/StudentDocuments.tsx', 'lib/deviceData.ts', 'lib/drafting.ts', 'lib/gettingStarted.ts',
  'lib/reminderEdits.ts', 'lib/unsaved.ts', 'main.tsx', 'screens/counselor/EssayQueue.tsx', 'screens/student/StudentLinkLayout.tsx', 'services/colleges.ts', 'services/dailyBrief.ts', 'services/draftNotices.ts', 'services/idle.ts', 'services/idleClock.ts', 'services/noticing.ts',
  'services/touches.ts', 'services/recorder.ts', 'services/transcripts.ts', 'services/meetingPromises.ts', 'services/transcriptDrafts.ts', 'store/session.ts', 'store/store.ts', 'theme.ts',
]
const strays = users.map((f) => f.split('/src/')[1]).filter((f) => !KNOWN_FILES.includes(f))
check('every file that keeps something in this browser is one whose keys are in the inventory', strays.length === 0, strays)
const literals = new Set<string>()
for (const f of files) {
  const text = readFileSync(f, 'utf8')
  for (const m of text.matchAll(/['"`](platinum[.-][A-Za-z0-9.-]*)/g)) literals.add(m[1])
  for (const m of text.matchAll(/(?:get|set|remove)Item\(\s*['"`]([^'"`$]+)['"`]/g)) literals.add(m[1])
}
// Literals that name no stored key: a lock between tabs, the recorder's channel between tabs, and a downloaded file's name.
const notKeys = new Set(['platinum.automatic-reminders.', 'platinum-recorder'])
const unknown = [...literals].filter((k) => !notKeys.has(k) && !known(k) && !k.endsWith('.zip'))
check('every storage key written in src/ is in the inventory', unknown.length === 0, unknown)
check('the inventory says, for every key, whether signing out clears it', device.DEVICE_KEYS.every((k) => typeof k.personal === 'boolean' && k.holds.length > 0))

// ── One counselor on this browser ───────────────────────────────────────────

const A = { firmId: 'firm-a', userId: 'user-a' }
const B = { firmId: 'firm-a', userId: 'user-b' }
const seed = withFreshIds(buildSeed())
const signIn = (who: typeof A) =>
  useStore.setState({ account: { status: 'ready', userId: who.userId, email: `${who.userId}@example.com`, firmId: who.firmId, role: 'owner' }, mode: 'firm', load: 'ready', data: seed })

const noTable = { load: async () => 'missing' as const, save: async () => false }

async function fill(who: typeof A): Promise<void> {
  signIn(who)
  device.claimDevice(who.userId)
  unsaved.writeDraft(unsaved.draftKey(unsaved.draftScope(who.firmId, who.userId), 'stu-1'), { notes: `Notes typed by ${who.userId}.` })
  drafting.writeAttempt('meet-1', { status: 'failed', mode: 'full', at: Date.now(), reason: `Failed for ${who.userId}` })
  started.hideGettingStarted(who.firmId)
  started.markGettingStartedSeen(who.firmId)
  edits.setReminderEditsBackend(noTable)
  await edits.openReminderEdits(who.firmId, local, Date.now(), who.userId)
  edits.setReminderEdit('reminder-1', { base: 'The rule’s words.', body: `Reworded by ${who.userId}.` })
  const stop = watchDraftNotices()
  stop()
  local.setItem(shownKey(who.firmId, who.userId), JSON.stringify({ day: '2026-12-04', ids: ['o1'], told: [] }))
  touches.setTouchesOn(true)
  touches.touch('stu-1', 'opened')
  colleges.dismissMatch('college-1', 123)
  local.setItem(device.personKey('platinum.documents.driveUsed.')!, '1')
  useProfileStore.setState({ status: 'ready', owner: who.userId, observations: [{ id: 'o1', kind: 'rhythm', fact: {}, key: 'k', status: 'new', createdAt: new Date().toISOString() }] })
  notify.notifyQueued([{ id: `m-${who.userId}`, sendAfter: new Date(Date.now() + 10_000).toISOString() }])
}

const personalKeys = () => [...local.map.keys()].filter((k) => device.isPersonalKey(k))
const leftOf = (who: typeof A) => {
  const keys = personalKeys().filter((k) => k.includes(who.userId))
  const values = [...local.map.values()].filter((v) => v.includes(who.userId))
  return {
    keys,
    values,
    memory: {
      edits: Object.keys(edits.reminderEdits()).length,
      touches: touches.waitingTouches().length,
      profile: useProfileStore.getState().observations.length,
      queued: notify.queuedInThisTab().size,
      dismissed: colleges.matchDismissed('college-1', 123),
      drafting: drafting.readAttempt('meet-1') !== undefined,
    },
  }
}
const empty = (left: ReturnType<typeof leftOf>) =>
  left.keys.length === 0 && left.values.length === 0 && Object.values(left.memory).every((v) => v === 0 || v === false)

await fill(A)
{
  const keys = personalKeys().filter((k) => k !== 'pending-firm')
  const unscoped = keys.filter((k) => !(k.includes(A.firmId) && k.includes(A.userId)) && !k.startsWith('platinum.documents.driveUsed.'))
  check('every key holding firm or person data is under the firm and the person', keys.length >= 8 && unscoped.length === 0, { keys, unscoped })
  check('…what is about the person and no firm (Drive used) is under the person', keys.some((k) => k === `platinum.documents.driveUsed.${A.userId}`))
  check('one of each was made, in storage and in memory', !empty(leftOf(A)), leftOf(A))
}

// Another member signs in on the same browser, with no sign-out in between.
await new Promise((r) => setTimeout(r, 10))
signIn(B)
device.claimDevice(B.userId)
check('someone else signing in clears everything the last person left, in storage and in memory', empty(leftOf(A)), leftOf(A))
check('…and what they would read under their own id is empty', unsaved.latestDraft(unsaved.draftScope(B.firmId, B.userId)) === undefined && !started.gettingStartedHidden(B.firmId) && drafting.readAttempt('meet-1') === undefined)

// The same person signing back in (an expired session) keeps what they had.
await fill(A)
device.claimDevice(A.userId)
check('the same person signing in again keeps their unsaved notes', unsaved.latestDraft(unsaved.draftScope(A.firmId, A.userId))?.draft.notes === `Notes typed by ${A.userId}.`)

// A firm named at sign-up survives someone else's sign-in (it is read only for its own address), and goes on sign-out.
pendingFirm.keep({ firm: 'Northbank Counseling', name: 'Rae', email: 'rae@example.com' })
device.claimDevice('user-c')
check('a firm named at sign-up waits through another person signing in, readable only for its own address', pendingFirm.read('rae@example.com')?.firm === 'Northbank Counseling' && pendingFirm.read('other@example.com') === undefined)

// Signing out.
await fill(A)
device.releaseDevice()
check('signing out clears everything personal, in storage and in memory', empty(leftOf(A)) && personalKeys().length === 0, { left: leftOf(A), keys: personalKeys() })
check('…and records no one, so the next person clears nothing of theirs', local.getItem('platinum.device.user') === null)
check('…and keeps how this browser shows things', (local.setItem('appearance', 'dark'), device.releaseDevice(), local.getItem('appearance') === 'dark'))

// Notifications showing when someone signs out go, except a countdown, which ends by itself.
{
  let cleared = 0
  const stop = notify.onClearNotices(() => cleared++)
  device.clearDeviceData()
  stop()
  check('notifications on screen are taken down when the device is cleared', cleared === 1)
}

// Unsaved notes typed before keys carried the person are taken over, not lost.
{
  local.setItem('platinum.unsaved.firm-a.meeting.stu-9.new', JSON.stringify({ notes: 'Typed before the change.', savedAt: Date.now() }))
  unsaved.adoptLegacyDrafts('firm-a', 'user-a')
  check('unsaved notes kept under the old key are taken over by the person who opens Log meeting', local.getItem('platinum.unsaved.firm-a.meeting.stu-9.new') === null && unsaved.readDraft(unsaved.draftKey(unsaved.draftScope('firm-a', 'user-a'), 'stu-9'))?.notes === 'Typed before the change.')
  local.setItem('platinum.reminder-edits.firm-a', JSON.stringify({ r9: { base: 'b', body: 'Typed before the change.', at: new Date().toISOString() } }))
  edits.setReminderEditsBackend(noTable)
  await edits.openReminderEdits('firm-a', local, Date.now(), 'user-a')
  check('a reworded reminder kept under the old key is taken over too', edits.reminderEdits().r9?.body === 'Typed before the change.' && local.getItem('platinum.reminder-edits.firm-a') === null)
  device.releaseDevice()
}

// ── A reworded reminder on a second device ──────────────────────────────────

{
  signIn(A)
  const due = reminderQueue(useStore.getState().data).find((r) => r.message.channel === 'email' || r.message.channel === 'text')
  if (!due) throw new Error('The sample has no reminder due.')
  const local1 = new MemoryStorage()
  edits.setReminderEditsBackend(databaseReminderEdits)
  await edits.openReminderEdits('firm-a', local1, Date.now(), A.userId)
  check('with the table there, the edits are kept in it', edits.reminderEditsKeptIn() === 'database')
  const reworded = `${due.message.body} Thank you for your help.`
  edits.setReminderEdit(due.key, { base: due.message.body, baseEn: due.message.bodyEn, body: reworded, bodyEn: due.message.bodyEn })
  await new Promise((r) => setTimeout(r, 20))
  check('…the reworded text is in the firm’s table, not on this device', table.size === 1 && local1.length === 0 && JSON.stringify([...table.values()][0]).includes('Thank you for your help.'))

  // A second device: nothing in memory, nothing on its own storage, another member of the firm.
  device.clearDeviceData({ local: local1 })
  signIn(B)
  const local2 = new MemoryStorage()
  await edits.openReminderEdits('firm-a', local2, Date.now(), B.userId)
  const there = reminderQueue(useStore.getState().data).find((r) => r.key === due.key)
  check('a second device of the firm reads the reworded text', there?.message.body === reworded, there?.message.body)
  void useStore.getState().sendMessage({ ...there!.message, trigger: 'approved' })
  await new Promise((r) => setTimeout(r, 50))
  check('…and what it approves is that text', queued.at(-1)?.body === reworded, queued.at(-1)?.body)

  // Without the table (migration not pushed): kept on the device, as before.
  tableThere = false
  device.clearDeviceData({ local: local2 })
  await edits.openReminderEdits('firm-a', local2, Date.now(), B.userId)
  edits.setReminderEdit('reminder-x', { base: 'Words.', body: 'Other words.' })
  check('without the table the edit is kept on this device, under the firm and the person', edits.reminderEditsKeptIn() === 'device' && local2.getItem(`platinum.reminder-edits.firm-a.${B.userId}`)?.includes('Other words.') === true)
  // When the table appears, what was only on the device is moved into it.
  tableThere = true
  await edits.openReminderEdits('firm-a', local2, Date.now(), B.userId)
  await new Promise((r) => setTimeout(r, 20))
  check('once the table is there, an edit kept only on the device is moved into it and leaves the device', [...table.keys()].includes('firm-a|reminder-x') && local2.getItem(`platinum.reminder-edits.firm-a.${B.userId}`) === null)
  device.releaseDevice(local2)
}

// ── Nothing of one person stays in a cache another would read ───────────────

{
  const agent = ['src/components/agent/AgentPanel.tsx', 'src/services/agentClient.ts'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))
  check('the assistant keeps no thread in a module-level cache (it is the panel’s, gone with the page)', agent.every((t) => !/^(?:let|const) \w+\s*(?::[^=]+)?=\s*new Map/m.test(t)))
  const sessionFile = readFileSync(new URL('../src/store/session.ts', import.meta.url), 'utf8')
  check('a different person signing in empties the firm’s data before theirs loads', /claimDevice\(userId\)/.test(sessionFile) && /before\.userId !== userId[^\n]*data: emptyAppData\(\)/.test(sessionFile))
  check('signing out releases the device', /export async function signOut[\s\S]{0,400}releaseDevice\(\)/.test(sessionFile))
}

// ── The table's rules, in PGlite ────────────────────────────────────────────

{
  const { chain, asService, asUser, refusal } = await import('./pgliteChain')
  const { db } = await chain()
  const user = async (email: string) => {
    const id = crypto.randomUUID()
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
    return id
  }
  const ownerA = await user('a@example.com')
  const counselorA = await user('c@example.com')
  const ownerB = await user('b@example.com')
  const firmA = await asUser(db, ownerA, async (tx) => (await tx.query<{ id: string }>('select public.create_firm($1, $2) as id', ['Firm A', 'Owner A'])).rows[0].id)
  await asUser(db, ownerB, (tx) => tx.query('select public.create_firm($1, $2)', ['Firm B', 'Owner B']))
  await asService(db, (tx) => tx.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Counselor A')`, [firmA, counselorA]))
  const row = (by: string, key: string) => asUser(db, by, (tx) => tx.query(`insert into public.reminder_edits (firm_id, reminder_key, body, rule_text_hash, edited_by) values ($1, $2, '{"base":"b","body":"x"}', 'h', $3)`, [firmA, key, ownerB]))
  check('a member of the firm keeps a reworded reminder', (await refusal(() => row(ownerA, 'k1'))) === undefined)
  const stamped = await asService(db, async (tx) => (await tx.query<{ edited_by: string }>(`select edited_by from public.reminder_edits where reminder_key = 'k1'`)).rows[0]?.edited_by)
  check('…and who edited it is the caller, whatever the row said', stamped === ownerA)
  check('another member of the firm reads and changes it', (await asUser(db, counselorA, async (tx) => (await tx.query(`update public.reminder_edits set body = '{"base":"b","body":"y"}' where reminder_key = 'k1' returning 1`)).rows.length)) === 1)
  check('a member of another firm cannot read it', (await asUser(db, ownerB, async (tx) => (await tx.query(`select 1 from public.reminder_edits`)).rows.length)) === 0)
  check('a member of another firm cannot write into this firm', (await refusal(() => row(ownerB, 'k2'))) !== undefined)
  check('a member of another firm cannot delete it', (await asUser(db, ownerB, async (tx) => (await tx.query(`delete from public.reminder_edits where reminder_key = 'k1' returning 1`)).rows.length)) === 0)
  check('someone not signed in reads nothing', (await refusal(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select 1 from public.reminder_edits') }))) !== undefined)
  check('one row a reminder in a firm', (await refusal(() => asService(db, (tx) => tx.query(`insert into public.reminder_edits (firm_id, reminder_key, body, rule_text_hash) values ($1, 'k1', '{}', 'h')`, [firmA])))) !== undefined)
  check('the body is an object, and not a large one', (await refusal(() => asService(db, (tx) => tx.query(`insert into public.reminder_edits (firm_id, reminder_key, body, rule_text_hash) values ($1, 'k3', '"text"', 'h')`, [firmA])))) !== undefined)
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} device-data checks passed.` : `\n${failed} of ${count} device-data checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
