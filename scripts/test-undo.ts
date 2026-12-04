// Offline checks for Undo: a message cancelled inside its 10 seconds gives its
// draft back, for every kind of thing a counselor approves. And for the one
// Approve after a meeting: one press, one notice, one Undo for all of it.
// Through the real store, with Supabase's requests answered here. No keys and
// no network.

type Row = Record<string, unknown>
const outbox = new Map<string, Row>()
const decided: string[] = []
let refuseCancel = false
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const line = (studentId: unknown, text: string): Row => ({ id: crypto.randomUUID(), firm_id: 'f', student_id: studentId, at: new Date().toISOString(), actor: 'counselor', actor_user: 'u', text })

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
  const args = (typeof raw === 'string' && raw ? JSON.parse(raw) : {}) as Row
  const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1]
  if (name === 'queue_message') {
    const p = args.payload as Row
    const at = new Date().toISOString()
    const row: Row = {
      id: p.id, firm_id: 'f', student_id: p.studentId, sent_at: at, to_kind: p.toKind, to_name: p.toName, parent_id: p.parentId ?? null,
      channel: p.channel, language: p.language, kind: p.kind, body: p.body, body_en: p.bodyEn ?? null, trigger: p.trigger ?? 'approved',
      task_id: p.taskId ?? null, note: p.note ?? null, dedupe_key: p.dedupeKey ?? null, approval: { by: p.approvedBy ?? 'Counselor', byId: 'u', at },
      status: 'queued', send_after: new Date(Date.now() + 10_000).toISOString(), approved_by: 'u', approved_at: at,
      provider_message_id: null, error: null, delivery_detail: null,
    }
    outbox.set(String(p.id), row)
    return json({ message: row, activity: line(p.studentId, `Approved a message to ${String(p.toName)}.`) })
  }
  if (name === 'cancel_message') {
    const row = outbox.get(String(args.id))
    if (refuseCancel || !row || row.status !== 'queued') return json({ code: '42501', message: 'That message can no longer be undone.', details: null, hint: null }, 403)
    row.status = 'cancelled'
    return json({ message: row, activity: line(row.student_id, `Cancelled a message to ${String(row.to_name)}.`) })
  }
  if (name === 'decide_agent_proposal') {
    decided.push(String(args.proposal))
    return json(true)
  }
  // One message's status, read before an assistant draft is recorded as approved.
  if (url.includes('/rest/v1/outbox') && url.includes('select=status')) {
    const id = /id=eq\.([^&]+)/.exec(url)?.[1]
    const row = id ? outbox.get(decodeURIComponent(id)) : undefined
    return json(row ? { status: row.status } : null, row ? 200 : 406)
  }
  if (url.includes('/reminder_skips') && (init?.method ?? (input instanceof Request ? input.method : 'GET')) === 'POST') {
    return json({ id: crypto.randomUUID(), firm_id: 'f', dedupe_key: args.dedupe_key, skipped_by: 'u', until: args.until ?? null, skipped_at: new Date().toISOString() })
  }
  return json(null)
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { buildSeed } = (await vite.ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
const { withFreshIds } = (await vite.ssrLoadModule('/src/data/ids.ts')) as typeof import('../src/data/ids')
const { inboxCount } = (await vite.ssrLoadModule('/src/lib/inbox.ts')) as typeof import('../src/lib/inbox')
const { reminderQueue } = (await vite.ssrLoadModule('/src/lib/reminders.ts')) as typeof import('../src/lib/reminders')
const { conversations } = (await vite.ssrLoadModule('/src/lib/conversations.ts')) as typeof import('../src/lib/conversations')
const { recapNotice, settleProposals, returnToDraft, backAsDraft } = (await vite.ssrLoadModule('/src/lib/undoSend.ts')) as typeof import('../src/lib/undoSend')
const { meetingName } = (await vite.ssrLoadModule('/src/lib/meetingName.ts')) as typeof import('../src/lib/meetingName')
const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
type Notice = import('../src/lib/notify').Notice
type AppData = import('../src/types').AppData
type AgentProposal = import('../src/types').AgentProposal

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })

// The database needs uuids; the sample is given them the way loading it does.
const seed = withFreshIds(buildSeed())
useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...seed, outbox: [] } })
const store = () => useStore.getState()
const data = (): AppData => store().data
const saved = () => store().whenSaved()
const queued = () => data().outbox.filter((m) => m.status === 'queued')
const newest = () => data().outbox[0]

/** Approve, Undo, approve again: the same four facts for every kind. */
async function roundTrip(kind: string, approve: () => void | Promise<unknown>, pending: () => boolean, text: () => string) {
  const before = { count: inboxCount(data()), text: text(), activity: data().activity.length }
  check(`${kind}: it starts as a pending draft`, pending())
  await approve()
  await saved()
  const first = newest()
  check(`${kind}: approving queues one message and the draft leaves the Inbox`, first?.status === 'queued' && !pending() && inboxCount(data()) === before.count - 1, { status: first?.status, count: inboxCount(data()), was: before.count })

  refuseCancel = true
  const refused = await store().cancelQueued(first.id).then(() => false, () => true)
  refuseCancel = false
  check(`${kind}: an Undo the database refuses changes nothing`, refused && !pending() && newest().status === 'queued')

  await store().cancelQueued(first.id)
  await saved()
  const row = data().outbox.find((m) => m.id === first.id)
  check(`${kind}: after Undo it is a pending draft again, with the text it was approved with`, pending() && text() === before.text, { text: text(), was: before.text })
  check(`${kind}: …and the Inbox count is what it was`, inboxCount(data()) === before.count, { count: inboxCount(data()), was: before.count })
  check(`${kind}: …the cancelled row stays in the outbox as the database left it, and Activity keeps both lines`, row?.status === 'cancelled' && data().activity.length >= before.activity + 2, { status: row?.status })
  check(`${kind}: …and Messages does not show the same words twice`, row !== undefined && backAsDraft(data(), row, new Set(reminderQueue(data()).map((r) => r.key))) && !conversations(data()).some((c) => c.sent.some((m) => m.id === first.id)))

  await approve()
  await saved()
  const second = newest()
  check(`${kind}: approving again queues a new message`, second.id !== first.id && second.status === 'queued' && second.body === first.body && !pending(), { first: first.id, second: second.id, status: second.status })
  return { first, second }
}

// ── A meeting's parent update and recap ─────────────────────────────────────
const found = data().meetings.find((m) => m.ai?.parentUpdates.some((u) => u.review === 'pending') && m.recap?.review === 'pending')
if (!found) throw new Error('The sample has no meeting with a pending parent update and recap.')
const meetingId = found.id
const updateId = found.ai!.parentUpdates.find((u) => u.review === 'pending')!.id
const theMeeting = () => data().meetings.find((m) => m.id === meetingId)!
const update = () => theMeeting().ai!.parentUpdates.find((u) => u.id === updateId)!

// The counselor's own edit, in both languages, is what comes back.
store().updateParentUpdate(meetingId, updateId, { bodyEn: `${update().bodyEn} Edited by hand.`, ...(update().bodyLocal ? { bodyLocal: `${update().bodyLocal}（已修改）` } : {}) })
const reportsBefore = data().reports.length
const parentUpdate = await roundTrip('parent update', () => store().reviewParentUpdate(meetingId, updateId, 'approved'), () => update().review === 'pending', () => `${update().bodyEn}|${update().bodyLocal ?? ''}`)
check('parent update: the "sent" report it made was taken away by Undo, and approving again made exactly one', data().reports.length === reportsBefore + 1, { now: data().reports.length, was: reportsBefore })
check('parent update: the message carries the edited words', parentUpdate.second.body.includes('已修改') || parentUpdate.second.body.includes('Edited by hand.'))

const student = data().students.find((s) => s.id === found.studentId)!
store().updateRecap(meetingId, { summary: `${theMeeting().recap!.summary} Edited.` })
const recap = await roundTrip('recap', () => store().reviewRecap(meetingId, 'approved'), () => theMeeting().recap!.review === 'pending', () => `${theMeeting().recap!.summary}|${theMeeting().recap!.nextSteps.join('|')}`)
check('recap: what is queued is the notice the review shows', recap.second.body === recapNotice(student, theMeeting()))

// ── A parent report written on the student's page ───────────────────────────
const draftReport = data().reports.find((r) => r.status === 'draft')
if (!draftReport) throw new Error('The sample has no draft report.')
const report = () => data().reports.find((r) => r.id === draftReport.id)!
await roundTrip('parent report', () => store().approveReport(draftReport.id), () => report().status === 'draft', () => `${report().bodyEn}|${report().bodyLocal ?? ''}`)

// ── A rule reminder ─────────────────────────────────────────────────────────
const due = reminderQueue(data()).find((r) => r.mode === 'needs_approval') ?? reminderQueue(data())[0]
if (!due) throw new Error('The sample has no reminder due.')
const reminder = () => reminderQueue(data()).find((r) => r.key === due.key)
const reminders = await roundTrip('rule reminder', () => void store().sendMessage({ ...reminder()!.message, trigger: 'approved' }), () => reminder() !== undefined, () => reminder()?.message.body ?? '')
check('rule reminder: both rows carry the rule’s key, and the database took the second', reminders.first.dedupeKey === due.key && reminders.second.dedupeKey === due.key)

// ── A rule reminder reworded before it is approved ───────────────────────────
{
  const edits = (await vite.ssrLoadModule('/src/lib/reminderEdits.ts')) as typeof import('../src/lib/reminderEdits')
  const { automaticReminders } = (await vite.ssrLoadModule('/src/lib/reminders.ts')) as typeof import('../src/lib/reminders')
  const { reminderHasGone } = (await vite.ssrLoadModule('/src/services/automaticReminders.ts')) as typeof import('../src/services/automaticReminders')
  const kept = new Map<string, string>()
  const device = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size } }
  await edits.openReminderEdits('f', device, undefined, 'u')
  const other = reminderQueue(data()).find((r) => r.key !== due.key && r.message.toKind === 'parent' && r.message.bodyEn !== undefined) ?? reminderQueue(data()).find((r) => r.key !== due.key)
  if (!other) throw new Error('The sample has no second reminder due.')
  const mine = () => reminderQueue(data()).find((r) => r.key === other.key)
  const rule = { body: other.message.body, bodyEn: other.message.bodyEn }
  const local = `${rule.body} 麻烦您了。`
  const english = rule.bodyEn === undefined ? undefined : `${rule.bodyEn} Thank you.`
  edits.setReminderEdit(other.key, { base: rule.body, baseEn: rule.bodyEn, body: local, bodyEn: english })
  check('reworded reminder: the draft everywhere reads the new words, in both languages, and knows the rule’s own', mine()?.message.body === local && mine()?.message.bodyEn === english && mine()?.ruleBody === rule.body && mine()?.message.dedupeKey === other.key)
  check('reworded reminder: it is kept on this device by firm and person, and nowhere in the firm’s data', [...kept.keys()].join() === 'platinum.reminder-edits.f.u' && !JSON.stringify(data()).includes('麻烦您了'))
  await edits.openReminderEdits('f', device, undefined, 'u')
  check('reworded reminder: a reload brings it back', mine()?.message.body === local)
  await edits.openReminderEdits('another-firm', device, undefined, 'u')
  check('reworded reminder: another firm on the same device does not get it', mine()?.message.body === rule.body)
  await edits.openReminderEdits('f', device, undefined, 'u')
  check('reworded reminder: another person on the same device does not get it', (await edits.openReminderEdits('f', device, undefined, 'someone-else'), mine()?.message.body === rule.body))
  await edits.openReminderEdits('f', device, undefined, 'u')

  // With the switch on, the one being reworded is passed over; the rest still go.
  const before = data()
  const on = { ...before, reminderRules: before.reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'automatic' as const })) }
  const auto = automaticReminders(on)
  // The same reminders with nothing reworded: every one Platinum can deliver would go.
  const plain = reminderQueue(on, {})
  const wouldGo = plain.filter((r) => r.mode === 'automatic').map((r) => r.key)
  const reworded = wouldGo[0]
  if (reworded) {
    const body = plain.find((r) => r.key === reworded)!.message.body
    edits.setReminderEdit(reworded, { base: body, body: `${body} Thank you.` })
  }
  const autoNow = automaticReminders(on).map((r) => r.key)
  if (reworded) edits.setReminderEdit(reworded, undefined)
  check('reworded reminder: the switch never sends one that is being reworded', !auto.some((r) => r.key === other.key) && reminderQueue(on).find((r) => r.key === other.key)?.mode === 'needs_approval')
  check('…one that would have gone by itself stays a draft while it is reworded, and the others still go', reworded !== undefined && !autoNow.includes(reworded) && autoNow.length === wouldGo.length - 1 && automaticReminders(on).length === wouldGo.length - (wouldGo.includes(other.key) ? 1 : 0), { wouldGo: wouldGo.length, now: autoNow.length })

  const sent = await roundTrip('reworded reminder', () => void store().sendMessage({ ...mine()!.message, trigger: 'approved' }), () => mine() !== undefined, () => mine()?.message.body ?? '')
  check('reworded reminder: what was queued, both times, is the reworded text', sent.first.body === local && sent.second.body === local && sent.second.bodyEn === english)
  check('reworded reminder: in its 10 seconds the words are kept; once it has gone they are finished with', !reminderHasGone(data().outbox)(other.key, edits.reminderEdits()[other.key]) && reminderHasGone(data().outbox.map((m) => (m.id === sent.second.id ? { ...m, status: 'sent' as const } : m)))(other.key, edits.reminderEdits()[other.key]))
  await store().cancelQueued(sent.second.id)
  await saved()
  check('reworded reminder: Undo once more and it is a draft with the reworded text', mine()?.message.body === local)

  // The rule's own sentence changing (a new due date) leaves the old rewording behind.
  const moved = { ...data(), tasks: data().tasks.map((t) => (t.id === other.taskId ? { ...t, title: `${t.title} (updated)` } : t)) }
  const after = reminderQueue(moved).find((r) => r.key === other.key)
  check('reworded reminder: when the rule’s own sentence changes, the old rewording is not put on the new words', after === undefined || (after.ruleBody === undefined && after.message.body !== local))

  edits.setReminderEdit(other.key, { base: rule.body, baseEn: rule.bodyEn, body: rule.body, bodyEn: rule.bodyEn })
  check('reworded reminder: typing the rule’s own words back is no rewording at all', mine()?.ruleBody === undefined && kept.size === 0)
  edits.setReminderEdit(other.key, { base: rule.body, baseEn: rule.bodyEn, body: local, bodyEn: english })
  await store().skipReminder(other.key, "once", other.studentId, other.taskTitle).catch(() => undefined)
  await saved()
  check('reworded reminder: skipping it clears the rewording', edits.reminderEdits()[other.key] === undefined && kept.size === 0)
  edits.setReminderEdit(due.key, { base: 'x', body: 'y' })
  edits.clearReminderEdits(device)
  check('signing out leaves no reworded text on the device', kept.size === 0 && Object.keys(edits.reminderEdits()).length === 0)
  edits.openReminderEdits(undefined, undefined)
}

// ── A reminder written from "Remind" on a task ──────────────────────────────
// It has no draft stored anywhere: the cancelled message is the record of its
// words, and it comes back from there as a draft in the Inbox.
{
  const task = data().tasks.find((t) => t.status !== 'done' && t.owner === 'student' && t.studentId === student.id) ?? data().tasks.find((t) => t.status !== 'done' && t.owner === 'student')!
  const who = data().students.find((s) => s.id === task.studentId)!
  const words = `Hi ${who.firstName}, a reminder written by hand about “${task.title}”.`
  const typed = (): ReturnType<typeof reminderQueue>[number] | undefined => reminderQueue(data()).find((r) => r.typed && r.taskId === task.id)
  const countBefore = inboxCount(data())
  store().sendMessage({ studentId: who.id, toKind: 'student', toName: `${who.firstName} ${who.lastName}`, channel: 'email', language: 'en', kind: 'reminder_upcoming', body: words, trigger: 'approved', taskId: task.id })
  await saved()
  const first = newest()
  // A reminder about the task that has just gone holds back the rule's own for that task, so the count is taken here.
  const countSent = inboxCount(data())
  check('Remind reminder: approving queues it, and nothing is left behind as a draft', first.status === 'queued' && first.body === words && typed() === undefined)
  await store().cancelQueued(first.id)
  await saved()
  const back = typed()
  check('Remind reminder: after Undo it is a draft in the Inbox with its words', back !== undefined && back.message.body === words && back.mode === 'needs_approval' && inboxCount(data()) === countBefore + 1, { back: back?.message.body, count: inboxCount(data()), was: countBefore })
  check('Remind reminder: …Messages does not show the cancelled one beside it', backAsDraft(data(), data().outbox.find((m) => m.id === first.id)!, new Set(reminderQueue(data()).map((r) => r.key))))
  const { automaticReminders } = (await vite.ssrLoadModule('/src/lib/reminders.ts')) as typeof import('../src/lib/reminders')
  const on = { ...data(), reminderRules: data().reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'automatic' as const })) }
  check('Remind reminder: the switch never sends it by itself', !automaticReminders(on).some((r) => r.key === back?.key) && reminderQueue(on).find((r) => r.key === back?.key)?.mode === 'needs_approval')
  store().sendMessage({ ...back!.message, trigger: 'approved' })
  await saved()
  const second = newest()
  check('Remind reminder: approving it again queues the same words, and it leaves the Inbox', second.id !== first.id && second.body === words && typed() === undefined && inboxCount(data()) === countSent, { same: second.id !== first.id, body: second.body, typed: typed()?.key, count: inboxCount(data()), was: countBefore })
  await store().cancelQueued(second.id)
  await saved()
  check('Remind reminder: undone a second time it comes back once, not twice', reminderQueue(data()).filter((r) => r.typed && r.taskId === task.id).length === 1 && typed()?.message.body === words)
  await store().skipReminder(typed()!.key, 'once', who.id, task.title).catch(() => undefined)
  await saved()
  check('Remind reminder: Skip lets it go for good', typed() === undefined)
}

// ── Essay feedback ──────────────────────────────────────────────────────────
// Approving moves the essay on to "revising"; Undo puts it back where it was.
{
  const essay = data().documents.find((d) => d.kind === 'essay' && d.studentId === student.id) ?? data().documents.find((d) => d.kind === 'essay')!
  store().updateDocument(essay.id, { status: 'drafting' })
  store().setEssayFeedback(essay.id, { overall: 'Clear opening; the middle wanders.', strengths: ['A real voice'], points: [], review: 'pending', generatedOn: new Date().toISOString().slice(0, 10), source: { kind: 'ai', model: 'x', at: new Date().toISOString() } as never })
  await saved()
  const doc = () => data().documents.find((d) => d.id === essay.id)!
  await roundTrip('essay feedback', () => store().reviewEssayFeedback(essay.id, 'approved'), () => doc().feedback?.review === 'pending', () => `${doc().feedback?.overall}`)
  check('essay feedback: approved, the essay is being revised', doc().status === 'revising')
  const last = newest()
  await store().cancelQueued(last.id)
  await saved()
  check('essay feedback: after Undo the essay is back at the status it had before, not "needs feedback"', doc().status === 'drafting' && doc().feedback?.review === 'pending', { status: doc().status })
}

// ── A thing to remember that a message mentioned ────────────────────────────
// Sending marks it as mentioned, so it is not said twice. Undo un-marks it.
{
  const note = data().personalNotes[0]
  if (!note) throw new Error('The sample has no thing to remember.')
  const task = data().tasks.find((t) => t.status !== 'done' && t.owner === 'student' && t.studentId === note.studentId) ?? data().tasks.find((t) => t.status !== 'done' && t.owner === 'student')!
  const who = data().students.find((s) => s.id === task.studentId)!
  const uses = () => data().personalNotes.find((n) => n.id === note.id)!.uses.length
  const before = uses()
  store().sendMessage({ studentId: who.id, toKind: 'student', toName: `${who.firstName} ${who.lastName}`, channel: 'email', language: 'en', kind: 'reminder_upcoming', body: `Hi ${who.firstName}, good luck this weekend. Also “${task.title}”.`, trigger: 'approved', taskId: task.id }, { id: note.id, text: note.text, stage: 'ahead' })
  await saved()
  const sent = newest()
  check('a thing to remember: a message that mentions it marks it as mentioned', uses() === before + 1)
  await store().cancelQueued(sent.id)
  await saved()
  check('a thing to remember: Undo un-marks it, so a later message may still mention it', uses() === before, { uses: uses(), was: before })
  const back = reminderQueue(data()).find((r) => r.typed && r.key === `typed:${sent.id}`)
  if (back) await store().skipReminder(back.key, 'once', who.id, task.title).catch(() => undefined)
  await saved()
}

// ── A template message and a typed message: both are message drafts ─────────
const parent = student.parents[0]
for (const [kind, templateId] of [['template message', data().templates.find((t) => t.kind === 'message')?.id], ['typed message', undefined]] as const) {
  store().addMessageDrafts([{ studentId: student.id, templateId, toKind: 'parent', parentId: parent.id, toName: parent.name, channel: 'email', language: 'en', kind: 'parent_report', body: `A note for ${parent.name} about ${kind}.` }])
  const id = data().messageDrafts.at(-1)!.id
  const draft = () => data().messageDrafts.find((d) => d.id === id)!
  await roundTrip(kind, () => void store().approveMessageDraft(id), () => draft().status === 'draft', () => draft().body)
}

// ── An assistant draft ──────────────────────────────────────────────────────
const PROPOSAL = crypto.randomUUID()
const proposal: AgentProposal = {
  id: PROPOSAL, studentId: student.id, threadId: crypto.randomUUID(), kind: 'message', rationale: 'Asked for in the chat.', sources: [], status: 'pending', createdAt: new Date(Date.now() - 60_000).toISOString(),
  payload: { recipientKind: 'parent', toName: parent.name, parentId: parent.id, channel: 'email', language: 'zh-Hant', body: '您好，這是一則提醒。', bodyEn: 'Hello, this is a reminder.', outboxKind: 'reminder_upcoming' },
}
useStore.setState((s) => ({ data: { ...s.data, agentProposals: [proposal] } }))
const theProposal = () => data().agentProposals.find((p) => p.id === PROPOSAL)!
const assistant = await roundTrip('assistant draft', () => store().approveAgentProposal(PROPOSAL), () => theProposal().status === 'pending', () => `${String(theProposal().payload.body)}|${String(theProposal().payload.bodyEn)}`)
check('assistant draft: the message has both languages', assistant.second.bodyEn === 'Hello, this is a reminder.')
check('assistant draft: the database is not told "approved" while Undo is still possible', decided.length === 0, decided)

// What a load does with an assistant draft whose message is in the outbox.
const loaded: AppData = { ...data(), agentProposals: [proposal] }
const inHold = settleProposals(loaded, Date.now())
check('assistant draft: loaded inside its 10 seconds it reads as approved and is recorded later', inHold.data.agentProposals[0].status === 'approved' && inHold.held.length === 1 && inHold.held[0].messageId === assistant.second.id && inHold.record.length === 0, inHold.held)
const afterHold = settleProposals(loaded, Date.now() + 11_000)
check('assistant draft: loaded after its 10 seconds it is recorded as approved', afterHold.data.agentProposals[0].status === 'approved' && afterHold.record.join() === PROPOSAL && afterHold.held.length === 0)
const undone = settleProposals({ ...loaded, outbox: loaded.outbox.map((m) => ({ ...m, status: 'cancelled' as const })) }, Date.now())
check('assistant draft: when every message of it was undone it stays pending', undone.data.agentProposals[0].status === 'pending' && undone.record.length === 0 && undone.held.length === 0)
const older = settleProposals({ ...loaded, agentProposals: [{ ...proposal, createdAt: new Date(Date.now() + 60_000).toISOString() }] }, Date.now())
check('assistant draft: a message from before the draft was made is not taken for it', older.data.agentProposals[0].status === 'pending')

// Settled by someone else's load: shown under the member who pressed Approve, and left for them to record.
const byOther = settleProposals(loaded, Date.now() + 11_000, 'someone-else')
check('assistant draft: settled by another member’s load it reads as approved by the one who pressed Approve', byOther.data.agentProposals[0].status === 'approved' && byOther.data.agentProposals[0].decidedBy === 'u')
check('…and it is not recorded under the member whose load found it: it is left for the one who approved it', byOther.record.length === 0 && byOther.held.length === 0)
const byMe = settleProposals(loaded, Date.now() + 11_000, 'u')
check('…the one who approved it records it on their next load', byMe.record.join() === PROPOSAL)

// In its 10 seconds the card reads "Sending…", and never "Approved" for a message that was undone.
{
  const { proposalSendState } = (await vite.ssrLoadModule('/src/lib/undoSend.ts')) as typeof import('../src/lib/undoSend')
  const p = inHold.data.agentProposals[0]
  check('assistant draft: in its 10 seconds the card reads "Sending…"', proposalSendState(inHold.data, p) === 'sending')
  const gone = { ...inHold.data, outbox: inHold.data.outbox.map((m) => (m.id === assistant.second.id ? { ...m, status: 'sent' as const } : m)) }
  check('…and "Approved" once the message has gone', proposalSendState(gone, p) === 'approved')
  const cancelled = { ...inHold.data, agentProposals: [{ ...p, status: 'approved' as const }], outbox: inHold.data.outbox.map((m) => (m.id === assistant.second.id || m.id === assistant.first.id ? { ...m, status: 'cancelled' as const } : m)) }
  check('…and a draft whose every message was undone never reads "Approved"', proposalSendState(cancelled, cancelled.agentProposals[0]) === 'undone')
}

// Undone from another tab inside the 10 seconds: the timer here must not record it as approved.
// Two drafts approved at once; the other tab undoes one of them; both timers run out (10 seconds).
{
  await store().cancelQueued(assistant.second.id)
  await saved()
  const twin = (id: string, body: string): AgentProposal => ({ ...proposal, id, status: 'pending', createdAt: new Date(Date.now() - 1_000).toISOString(), payload: { ...proposal.payload, body, bodyEn: `${body} (en)` } })
  const ELSEWHERE = crypto.randomUUID()
  const ALONE = crypto.randomUUID()
  useStore.setState((s) => ({ data: { ...s.data, agentProposals: [...s.data.agentProposals, twin(ELSEWHERE, '另一個分頁撤回了這則。'), twin(ALONE, '這則沒有人撤回。')] } }))
  decided.length = 0
  await store().approveAgentProposal(ELSEWHERE)
  await store().approveAgentProposal(ALONE)
  await saved()
  const undoneThere = data().outbox.find((m) => m.body === '另一個分頁撤回了這則。')!
  // The other tab: the database has it cancelled; this tab's copy still says queued.
  outbox.get(undoneThere.id)!.status = 'cancelled'
  await new Promise((r) => setTimeout(r, 11_500))
  await saved()
  check('assistant draft: undone in another tab inside its 10 seconds, it is not recorded as approved here', !decided.includes(ELSEWHERE), decided)
  check('…and one left alone is recorded once its 10 seconds are over', decided.includes(ALONE), decided)
}

// ── One press after a meeting ───────────────────────────────────────────────
await store().cancelQueued(parentUpdate.second.id)
await store().cancelQueued(recap.second.id)
await saved()
// The one notice covers messages Platinum sends itself; this parent is put on email so both are.
useStore.setState((s) => ({ data: { ...s.data, students: s.data.students.map((x) => (x.id === student.id ? { ...x, preferredChannel: 'email' as const, parents: x.parents.map((p) => ({ ...p, channel: 'email' as const })) } : x)) } }))
const notices: Notice[] = []
const stop = onNotify((notice) => notices.push(notice))
store().together(() => {
  store().reviewParentUpdate(meetingId, updateId, 'approved')
  store().reviewRecap(meetingId, 'approved')
})
await saved()
const press = notices.filter((n) => n.kind === 'queue')
const both = press[0]?.kind === 'queue' ? [press[0].messageId, ...(press[0].also ?? [])] : []
check('one press that queues two messages gives one notice that holds both', press.length === 1 && both.length === 2 && both.every((id) => data().outbox.some((m) => m.id === id && m.status === 'queued')), notices)
check('…and nothing asks a second time: both are approved', update().review === 'approved' && theMeeting().recap!.review === 'approved')
for (const id of both) await store().cancelQueued(id)
await saved()
check('the one Undo cancels every message of the press and each is a pending draft again', update().review === 'pending' && theMeeting().recap!.review === 'pending' && both.every((id) => data().outbox.find((m) => m.id === id)?.status === 'cancelled'))
notices.length = 0
store().together(() => store().reviewRecap(meetingId, 'approved'))
await saved()
check('a press that queues one message gives the ordinary notice', notices.filter((n) => n.kind === 'queue').length === 1 && notices.every((n) => n.kind !== 'queue' || n.also === undefined), notices)
store().reviewParentUpdate(meetingId, updateId, 'approved')
await saved()
stop()

// ── The one press also approved things that send nothing ────────────────────
// Undo gives back the messages; notes, tasks and profile changes approved by
// the same press stay approved, and the Undo says so.
{
  const notifyMod = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
  const noticesMod = (await vite.ssrLoadModule('/src/lib/notices.ts')) as typeof import('../src/lib/notices')
  const heard: Notice[] = []
  const off = notifyMod.onNotify((n) => heard.push(n))
  const at = new Date(Date.now() + 10_000).toISOString()
  notifyMod.nextPressKeepsTheRest()
  notifyMod.notifyQueued([{ id: 'k1', sendAfter: at, byHand: false }, { id: 'k2', sendAfter: at, byHand: false }])
  notifyMod.notifyQueued([{ id: 'k3', sendAfter: at, byHand: false }])
  off()
  const [press, later] = heard.filter((n) => n.kind === 'queue')
  check('one press that also approved notes or tasks: its countdown knows the rest stays approved', press?.kind === 'queue' && press.kept === true, press)
  check('…and only that press: the next countdown does not', later?.kind === 'queue' && later.kept === undefined, later)
  check('…its Undo says the messages are drafts again and the rest stays approved, in one short line', typeof noticesMod.undoneLine === 'function' && noticesMod.undoneLine(true) === 'Back as drafts. The rest stays approved.' && (noticesMod.undoneLine(true) ?? '').length <= 48 && noticesMod.undoneLine(false) === undefined)
  const review = (await import('node:fs')).readFileSync(new URL('../src/components/meeting/MeetingReview.tsx', import.meta.url), 'utf8')
  const ui = (await import('node:fs')).readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8')
  check('…the review marks a press that approves messages with other parts, and the countdown says the line after its Undo', /nextPressKeepsTheRest\(\)/.test(review) && /undoneLine\(kept/.test(ui))
  // The browser drive of this is in the audit notes (390 and 1440); offline, the rule is read from the review itself.
  const pressCode = review.slice(review.indexOf('const approveAll = () => {'), review.indexOf('// J and K move'))
  check('the one Approve sends nothing until each sending part has been on screen to its end: it takes the counselor there and asks again', /const unread = parts\.filter\(\(p\) => p\.sends && p\.waiting\.length > 0 && !seen\.has\(p\.key\)\)/.test(pressCode) && pressCode.indexOf('if (unread.length > 0)') < pressCode.indexOf('together(') && /to the end, then press again\./.test(pressCode))
  check('…a part that sends carries the mark whose coming into view counts as read', /onSeen=\{part\.sends \? \(\) => markSeen\(part\.key\) : undefined\}/.test(review) && /\{onSeen && <SeenMark onSeen=\{onSeen\} \/>\}/.test(review) && /new IntersectionObserver/.test(review))
}

// ── An untitled meeting is named by its date ────────────────────────────────
const year = new Date().getFullYear()
check('a meeting logged with no title is "Meeting on Dec 3"', meetingName({ title: 'Meeting', date: `${year}-12-03` }) === 'Meeting on Dec 3' && meetingName({ title: '  ', date: `${year}-12-03` }) === 'Meeting on Dec 3')
check('…a meeting with a title keeps it', meetingName({ title: 'Fall check-in', date: `${year}-12-03` }) === 'Fall check-in')
check('…and the notice a student is sent quotes that name, with its next steps counted', recapNotice({ firstName: 'Nora' }, { title: 'Meeting', date: `${year}-12-03`, recap: { summary: 'x', nextSteps: ['a'], review: 'pending' } }) === 'Hi Nora, your recap from “Meeting on Dec 3” is ready, with 1 next step. Open Platinum to see it.')

// ── An approved report's record follows its message ─────────────────────────
{
  const { reportSendState } = (await vite.ssrLoadModule('/src/lib/undoSend.ts')) as typeof import('../src/lib/undoSend')
  const rowOf = (r: AppData['reports'][number]) => data().outbox.find((m) => m.status === 'queued' && m.toKind === 'parent' && m.studentId === r.studentId && m.parentId === r.parentId && m.body === (r.bodyLocal ?? r.bodyEn) && m.channel !== 'wechat' && m.channel !== 'line')
  const report = data().reports.find((r) => r.status === 'sent' && rowOf(r))
  const row = report && rowOf(report)
  const as = (status: 'sent' | 'failed' | 'cancelled' | 'sending') => ({ outbox: data().outbox.map((m) => (m.id === row?.id ? { ...m, status } : m)) })
  check('an approved report reads "sending" while its message is in its 10 seconds or with the sender', report !== undefined && reportSendState(data(), report) === 'sending' && reportSendState(as('sending'), report) === 'sending')
  check('…"sent" once the message has gone, and "not sent" when it failed', report !== undefined && reportSendState(as('sent'), report) === 'sent' && reportSendState(as('failed'), report) === 'not_sent')
  check('…and a record with no message behind it (an older one, or one sent by hand) stays as it was', report !== undefined && reportSendState({ outbox: [] }, report) === 'sent' && reportSendState({ outbox: data().outbox.map((m) => (m.id === row?.id ? { ...m, channel: 'wechat' as const } : m)) }, report) === 'sent')
  const record = (await import('node:fs')).readFileSync(new URL('../src/components/meeting/MeetingReport.tsx', import.meta.url), 'utf8')
  check('the meeting’s record says "Approved. Sending to …" until then', record.includes('reportSendState(data, r)') && record.includes('Approved. Sending to ${name}.'))
}

// ── Everything that can queue a message ─────────────────────────────────────
// A message reaches the outbox only from the store: an action adds a queued row
// (deliver, or sendMessage, which calls it), and save() hands each new queued
// row to queueMessage. Every caller below needs a person's press, except the
// owner's automatic reminders. A new caller fails this check until it is
// added here, with what presses it.
{
  const { readFileSync, readdirSync, statSync } = await import('node:fs')
  const { join, relative } = await import('node:path')
  const root = new URL('..', import.meta.url).pathname
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const full = join(dir, f); return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(f) ? [full] : [] })
  const sources = ['src', 'server', 'shared', 'api'].flatMap((d) => files(join(root, d))).map((f) => ({ file: relative(root, f), text: readFileSync(f, 'utf8') }))
  const store = sources.find((s) => s.file === 'src/store/store.ts')!.text
  // queueMessage: only save() calls it.
  const queueCallers = sources.filter((s) => /\bqueueMessage\(/.test(s.text.replace(/export async function queueMessage\(/, ''))).map((s) => s.file)
  check('only the store’s save() calls queueMessage', queueCallers.join() === 'src/store/store.ts' && (store.match(/\bqueueMessage\(/g) ?? []).length === 1, queueCallers)
  // deliver(): the store actions that add a queued row, each pressed by a person.
  const DELIVER: Record<string, string> = {
    reviewEssayFeedback: 'Approve on essay feedback',
    reviewRecap: 'Approve on a meeting’s recap, or the one Approve',
    reviewParentUpdate: 'Approve on a parent update, or the one Approve',
    approveReport: 'Approve on a parent report',
    sendWeeklyText: 'Sent from your own phone, on a weekly text',
    sendWeeklyParentCopy: 'Approve on a weekly text’s parent copy',
    sendMessage: 'see the callers below',
  }
  const lines = store.split('\n')
  const actionAt = (n: number) => { for (let i = n; i >= 0; i--) { const m = /^ {4}([a-zA-Z]+): /.exec(lines[i]!); if (m) return m[1]! } return '?' }
  const delivers = [...new Set(lines.flatMap((l, i) => (/[^a-zA-Z]deliver\(/.test(l) && !/function deliver\(/.test(l) ? [actionAt(i)] : [])))].sort()
  check('every store action that adds a queued message is one a person presses', delivers.join() === Object.keys(DELIVER).sort().join(), delivers)
  // sendMessage(): who calls it outside the store.
  const SEND: Record<string, string> = {
    'src/components/ApprovalCard.tsx': 'Approve and send on a reminder in the Inbox',
    'src/components/ReminderComposer.tsx': 'Approve and send in Remind, on a task',
    'src/components/messages/SentBubble.tsx': 'Send again, on a message that was not sent',
    'src/lib/meetingNotify.ts': 'Schedule, Save or Cancel this meeting, with people ticked under Also notify',
    'src/lib/proposals.ts': 'Approve on an assistant draft (approveAgentProposal)',
    'src/store/templates.ts': 'Approve on a template or typed message (approveMessageDraft)',
    'src/services/automaticReminders.ts': 'the owner’s automatic reminders: the one send without a press',
  }
  const senders = sources.filter((s) => s.file !== 'src/store/store.ts' && /\bsendMessage\(/.test(s.text)).map((s) => s.file).sort()
  check('everything outside the store that queues a message is in the list', senders.join() === Object.keys(SEND).sort().join(), senders)
  check('…and inside the store sendMessage is only handed on to an assistant draft', (store.match(/\.sendMessage\(/g) ?? []).length === 1 && /sendMessage: \(message\) => get\(\)\.sendMessage\(message\)/.test(store))
  // The one path without a press does nothing unless every condition holds.
  const { automaticReminders } = (await vite.ssrLoadModule('/src/lib/reminders.ts')) as typeof import('../src/lib/reminders')
  const base = data()
  const on = { ...base, outbox: [], reminderRules: base.reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'automatic' as const })) }
  const auto = automaticReminders(on)
  const one = auto[0]
  check('the automatic run has reminders to send in this firm with the switch on', one !== undefined)
  if (one) {
    const ruleOff = { ...on, reminderRules: on.reminderRules.map((r) => (r.id === one.ruleId ? { ...r, mode: 'off' as const } : r)) }
    check('automatic: nothing when the switch is off', automaticReminders({ ...on, reminderRules: on.reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'needs_approval' as const })) }).length === 0)
    check('automatic: nothing from a rule that is off', !automaticReminders(ruleOff).some((r) => r.ruleId === one.ruleId))
    check('automatic: nothing for a skipped reminder', !automaticReminders({ ...on, reminderSkips: [{ id: 'k', dedupeKey: one.key, skippedAt: new Date().toISOString() }] }).some((r) => r.key === one.key))
    const undoneRow = { ...one.message, id: 'u-1', sentAt: new Date().toISOString(), sendAfter: new Date().toISOString(), status: 'cancelled' as const, trigger: 'automatic' as const }
    check('automatic: nothing for one that was undone', !automaticReminders({ ...on, outbox: [undoneRow] }).some((r) => r.key === one.key))
    check('automatic: nothing on WeChat or LINE, or to someone with no number or address', automaticReminders(on).every((r) => r.message.channel !== 'wechat' && r.message.channel !== 'line'))
    const bare = { ...on, students: on.students.map((s) => (s.id === one.studentId ? { ...s, phone: undefined, email: undefined, parents: s.parents.map((p) => ({ ...p, phone: undefined, email: undefined })) } : s)) }
    check('…no number or address: none for that student', !automaticReminders(bare).some((r) => r.studentId === one.studentId))
  }
}

// ── Things with nothing behind them ─────────────────────────────────────────
const lone = { studentId: student.id, toKind: 'student' as const, kind: 'reminder_upcoming' as const, body: 'Typed on a task, kept nowhere.' }
check('a message with no draft behind it leaves the data as it was', returnToDraft(data(), lone) === data())
check('nothing is left queued by mistake: one message for each second approval', queued().length === 8, queued().map((m) => m.kind))

await vite.close()
if (failed > 0) {
  console.error(`\n${failed} undo check${failed === 1 ? '' : 's'} failed.`)
  process.exit(1)
}
console.log('All undo checks passed.')

export {}
