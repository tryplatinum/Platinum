// Offline checks for "everything made can be changed and removed" (Part 6 of the
// first-hour run): a deleted task, college, note, parent or essay can be put
// back as it was; a note can be corrected; a student goes with everything that
// is theirs and nobody else's; a failed delete leaves the record; a skipped
// reminder can be found again. No keys and no network: Supabase's requests are
// answered here, as in test-saves.ts.

let online = true
const bodies: string[] = []
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!online) throw new TypeError('Failed to fetch')
  if (typeof init?.body === 'string') bodies.push(`${url} ${init.body}`)
  return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { emptyAppData, removedParent, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
const { skippedReminders } = (await vite.ssrLoadModule('/src/lib/reminders.ts')) as typeof import('../src/lib/reminders')
const { buildSeed } = (await vite.ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
type Notice = import('../src/lib/notify').Notice

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })
auth.refreshSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })

const notices: Notice[] = []
onNotify((notice) => notices.push(notice))
const store = () => useStore.getState()
const data = () => store().data
const settle = () => store().whenSaved()
const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
const reset = () => useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), ...buildSeed(), firm } })
reset()
export {}

// ── A task ──────────────────────────────────────────────────────────────────
{
  const task = data().tasks.find((t) => t.ownerParentId)!
  const count = data().tasks.length
  store().deleteTask(task.id)
  check('a deleted task is gone', !data().tasks.some((t) => t.id === task.id) && data().tasks.length === count - 1)
  store().restoreTask(task)
  const back = data().tasks.find((t) => t.id === task.id)
  check('…and put back it is the same task: same id, title, owner, due date, status', JSON.stringify(back) === JSON.stringify(task), back)
  store().restoreTask(task)
  check('…putting it back twice makes one task', data().tasks.filter((t) => t.id === task.id).length === 1)
  await settle()
  check('…and each step was saved without a failure notice', notices.length === 0, notices)
  // The parent it belonged to has gone meanwhile: the task comes back to the counselor, pointing at nobody.
  store().deleteTask(task.id)
  store().removeParent(task.studentId, task.ownerParentId!)
  store().restoreTask(task)
  const orphan = data().tasks.find((t) => t.id === task.id)!
  check('a task put back after its parent was removed points at no parent and is the counselor’s', orphan.ownerParentId === undefined && orphan.owner === 'counselor', orphan)
  await settle()
  reset()
}

// ── A college ───────────────────────────────────────────────────────────────
{
  const college = data().colleges[0]
  store().removeCollege(college.id)
  store().restoreCollege(college)
  check('a removed college is put back as it was', JSON.stringify(data().colleges.find((c) => c.id === college.id)) === JSON.stringify(college))
  store().restoreCollege({ ...college, id: 'c-nobody', studentId: 'no-such-student' })
  check('…and never onto a student who is not in the firm', !data().colleges.some((c) => c.id === 'c-nobody'))
  await settle()
}

// ── A thing to remember ─────────────────────────────────────────────────────
{
  const studentId = data().students[0].id
  store().addPersonalNote(studentId, 'Regional robotics final', '2027-01-15')
  const note = data().personalNotes.at(-1)!
  store().updatePersonalNote(note.id, { text: '  Regional robotics final, in Fresno ' })
  let now = data().personalNotes.find((n) => n.id === note.id)!
  check('a note’s wording can be corrected; who approved it and its date stay', now.text === 'Regional robotics final, in Fresno' && now.eventDate === '2027-01-15' && now.approval === note.approval, now)
  store().updatePersonalNote(note.id, { eventDate: undefined })
  now = data().personalNotes.find((n) => n.id === note.id)!
  check('…and its date can be cleared', now.eventDate === undefined && now.text === 'Regional robotics final, in Fresno')
  store().updatePersonalNote(note.id, { text: '   ' })
  check('…an empty correction changes nothing', data().personalNotes.find((n) => n.id === note.id)!.text === 'Regional robotics final, in Fresno')
  store().deletePersonalNote(note.id)
  store().restorePersonalNote(now)
  check('a deleted note is put back as it was', JSON.stringify(data().personalNotes.find((n) => n.id === note.id)) === JSON.stringify(now))
  await settle()
}

// ── A parent ────────────────────────────────────────────────────────────────
{
  reset()
  const student = data().students.find((s) => s.parents.length > 1 && s.parents[0].isPrimary && data().tasks.some((t) => t.ownerParentId === s.parents[0].id && t.status !== 'done'))!
  const parent = student.parents[0]
  const theirs = data().tasks.filter((t) => t.ownerParentId === parent.id && t.status !== 'done').map((t) => t.id)
  const was = removedParent(data(), student.id, parent.id)!
  store().removeParent(student.id, parent.id)
  const without = data().students.find((s) => s.id === student.id)!
  check('removing the main contact makes the next parent the main contact and moves their open tasks to the counselor', without.parents[0].isPrimary && data().tasks.filter((t) => theirs.includes(t.id)).every((t) => t.owner === 'counselor' && !t.ownerParentId))
  store().restoreParent(student.id, was)
  const again = data().students.find((s) => s.id === student.id)!
  check('put back, they are in the same place and the only main contact', again.parents[0].id === parent.id && again.parents.filter((p) => p.isPrimary).length === 1 && again.parents[0].isPrimary, again.parents.map((p) => [p.name, p.isPrimary]))
  check('…their details are as they were', JSON.stringify(again.parents[0]) === JSON.stringify(parent))
  check('…they receive reports again if they did', again.reportSettings.recipientIds.includes(parent.id) === student.reportSettings.recipientIds.includes(parent.id))
  check('…and their open tasks are theirs again', theirs.length > 0 && data().tasks.filter((t) => theirs.includes(t.id)).every((t) => t.owner === 'parent' && t.ownerParentId === parent.id))
  await settle()
  check('…with nothing queued, drafted or sent by any of it', data().outbox.length === buildSeed().outbox.length && notices.length === 0, notices)
}

// ── An essay ────────────────────────────────────────────────────────────────
{
  reset()
  const at = data().documents.findIndex((d) => !d.storagePath)
  const doc = data().documents[at]
  store().removeDocument(doc.id)
  store().restoreDocument(doc, at)
  check('a removed essay or listed document is put back in the same place', data().documents[at] === doc)
  store().restoreDocument({ ...doc, id: 'd-stored', storagePath: 'f/s/x.pdf' }, 0)
  check('…a stored file is never "put back": its file is gone', !data().documents.some((d) => d.id === 'd-stored'))
  await settle()
}

// ── A student ───────────────────────────────────────────────────────────────
{
  reset()
  const before = data()
  const student = before.students.find((s) => before.tasks.some((t) => t.studentId === s.id) && before.meetings.some((m) => m.studentId === s.id))!
  const others = (d: typeof before) => JSON.stringify([d.students.filter((s) => s.id !== student.id), d.tasks.filter((t) => t.studentId !== student.id), d.meetings.filter((m) => m.studentId !== student.id), d.colleges.filter((c) => c.studentId !== student.id), d.personalNotes.filter((n) => n.studentId !== student.id), d.outbox.filter((m) => m.studentId !== student.id)])
  const untouched = others(before)

  online = false
  bodies.length = 0
  let done = await store().removeStudents([student.id])
  check('with no connection a student is not deleted, and the reason is a sentence', typeof done === 'string' && /connection/i.test(done), done)
  check('…the student and everything of theirs is still there', data().students.some((s) => s.id === student.id) && data().tasks.filter((t) => t.studentId === student.id).length === before.tasks.filter((t) => t.studentId === student.id).length)
  online = true

  done = await store().removeStudents([student.id])
  const after = data()
  const left = [after.tasks, after.meetings, after.colleges, after.documents, after.reports, after.outbox, after.weeklyTexts, after.personalNotes, after.activity, after.messageDrafts ?? [], after.agentProposals].flat().filter((row) => (row as { studentId?: string }).studentId === student.id)
  check('an owner deletes a student: one went', done === 1, done)
  check('…with every task, meeting, college, file, note, draft and message record of theirs', !after.students.some((s) => s.id === student.id) && left.length === 0, left.length)
  check('…and nothing belonging to anybody else', others(after) === untouched)
  check('…and no message was queued by it', !bodies.some((b) => /queue_message/.test(b)), bodies.filter((b) => /queue_message/.test(b)))
  check('deleting a student who is not there deletes nobody', (await store().removeStudents([student.id])) === 0)
}

// ── A skipped reminder ──────────────────────────────────────────────────────
{
  reset()
  const d = data()
  const task = d.tasks.find((t) => t.status !== 'done')!
  const student = d.students.find((s) => s.id === task.studentId)!
  const parent = student.parents[0]
  const skips = [
    { id: 'k1', dedupeKey: `parent_late:${task.id}:${parent.id}`, skippedAt: '2026-12-01T10:00:00Z' },
    { id: 'k2', dedupeKey: `student_upcoming:${task.id}:student`, skippedAt: '2026-12-02T10:00:00Z', until: '2026-12-04' },
    { id: 'k3', dedupeKey: `student_late:${task.id}:student`, skippedAt: '2026-11-20T10:00:00Z', until: '2026-11-21' },
    { id: 'k4', dedupeKey: 'parent_late:no-such-task:no-such-parent', skippedAt: '2026-11-30T10:00:00Z' },
  ]
  const list = skippedReminders({ ...d, reminderSkips: skips }, '2026-12-03')
  check('skipped reminders still held back are listed, newest first; one whose day has passed is not', list.map((s) => s.skip.id).join() === 'k2,k1,k4', list.map((s) => s.skip.id))
  check('…each says which task and student it is about and who it would go to', list[1].about.includes(task.title) && list[1].about.includes(student.lastName) && list[1].to === parent.name && list[0].to === student.firstName, list)
  check('…a skip whose task was deleted is still listed, so it can be turned back on', list[2].about === 'A task that is no longer here' && list[2].to === 'a parent')
  check('with nothing skipped there is nothing to list', skippedReminders({ ...d, reminderSkips: [] }).length === 0)
}

// ── A message still on its way blocks deleting what it is about ────────────
{
  const { heldMessage, heldReason, stillToGo } = (await vite.ssrLoadModule('/src/lib/held.ts')) as typeof import('../src/lib/held')
  reset()
  notices.length = 0
  const now = Date.now()
  const soon = new Date(now + 8_000).toISOString()
  const past = new Date(now - 60_000).toISOString()
  const d0 = data()
  const student = d0.students.find((s) => s.parents.length > 0 && d0.tasks.some((t) => t.studentId === s.id) && d0.meetings.some((m) => m.studentId === s.id))!
  const parent = student.parents[0]
  const task = d0.tasks.find((t) => t.studentId === student.id)!
  const meeting = d0.meetings.find((m) => m.studentId === student.id)!
  const other = d0.students.find((s) => s.id !== student.id && d0.tasks.some((t) => t.studentId === s.id))!
  const row = (over: Record<string, unknown>) => ({ id: `q-${Math.random()}`, sentAt: new Date(now).toISOString(), studentId: student.id, toKind: 'student', toName: student.firstName, channel: 'email', language: 'en', kind: 'reminder_upcoming', body: 'x', trigger: 'approved', status: 'queued', sendAfter: soon, ...over }) as (typeof d0.outbox)[number]
  const withRows = (...rows: (typeof d0.outbox)[number][]) => useStore.setState((s) => ({ data: { ...s.data, outbox: [...rows, ...s.data.outbox.filter((m) => m.status !== 'queued')] } }))
  const quiet = { ...d0, outbox: d0.outbox.filter((m) => m.status !== 'queued') }

  check('with nothing on its way nothing is held', !heldMessage(quiet, { student: student.id }, now) && !heldMessage(quiet, { parent: parent.id }, now) && !heldMessage(quiet, { task: task.id }, now) && !heldMessage(quiet, { meeting: meeting.id }, now))
  check('still to go: inside its 10 seconds on any channel; past them only where Platinum sends it itself', stillToGo({ status: 'queued', sendAfter: soon, channel: 'wechat' }, now) && !stillToGo({ status: 'queued', sendAfter: past, channel: 'wechat' }, now) && stillToGo({ status: 'queued', sendAfter: past, channel: 'email' }, now) && !stillToGo({ status: 'sent', sendAfter: soon, channel: 'email' }, now) && !stillToGo({ status: 'cancelled', sendAfter: soon, channel: 'email' }, now))

  const toParent = row({ toKind: 'parent', toName: parent.name, parentId: parent.id, kind: 'parent_report' })
  const aboutTask = row({ taskId: task.id })
  const byRule = row({ dedupeKey: `student_upcoming:${task.id}:student` })
  check('a student is held by any message about them, and nobody else is', !!heldMessage({ ...quiet, outbox: [aboutTask] }, { student: student.id }, now) && !heldMessage({ ...quiet, outbox: [aboutTask] }, { student: other.id }, now))
  check('a parent is held by a message to them, and not by one to the student', !!heldMessage({ ...quiet, outbox: [toParent] }, { parent: parent.id }, now) && !heldMessage({ ...quiet, outbox: [aboutTask] }, { parent: parent.id }, now))
  check('a task is held by a message that names it, or a rule reminder made for it, and not by another message to the same student', !!heldMessage({ ...quiet, outbox: [aboutTask] }, { task: task.id }, now) && !!heldMessage({ ...quiet, outbox: [byRule] }, { task: task.id }, now) && !heldMessage({ ...quiet, outbox: [toParent] }, { task: task.id }, now))
  const approvedMeeting = { ...meeting, recap: { ...(meeting.recap ?? { summary: 's', nextSteps: [] }), review: 'approved' }, ai: { ...(meeting.ai ?? { draftTasks: [], profileChanges: [], personalNotes: [] }), parentUpdates: [{ id: 'pu', parentId: parent.id, bodyEn: 'x', review: 'approved' }] } } as typeof meeting
  const pendingMeeting = { ...approvedMeeting, recap: { ...approvedMeeting.recap!, review: 'pending' }, ai: { ...approvedMeeting.ai!, parentUpdates: approvedMeeting.ai!.parentUpdates.map((u) => ({ ...u, review: 'pending' })) } } as typeof meeting
  const recap = row({ kind: 'meeting_recap' })
  const meetings = (m: typeof meeting) => quiet.meetings.map((x) => (x.id === m.id ? m : x))
  check('a meeting is held by its approved recap or parent update still on its way', !!heldMessage({ outbox: [recap], meetings: meetings(approvedMeeting) }, { meeting: meeting.id }, now) && !!heldMessage({ outbox: [toParent], meetings: meetings(approvedMeeting) }, { meeting: meeting.id }, now))
  check('…and not by a reminder, nor while its own drafts are still waiting', !heldMessage({ outbox: [aboutTask], meetings: meetings(approvedMeeting) }, { meeting: meeting.id }, now) && !heldMessage({ outbox: [recap, toParent], meetings: meetings(pendingMeeting) }, { meeting: meeting.id }, now))
  check('the sentence is the student’s, with the noun changed', heldReason({ ...quiet, outbox: [aboutTask] }, { task: task.id }, 'this task', now) === 'A message about this task is waiting to go. Undo it or let it go first.' && heldReason(quiet, { task: task.id }, 'this task', now) === null)

  // The store's own actions refuse, whoever calls them.
  withRows(aboutTask)
  store().deleteTask(task.id)
  check('the store does not delete a task while a message about it is on its way, and says why', data().tasks.some((t) => t.id === task.id) && notices.some((n) => 'message' in n && String(n.message).includes('A message about this task is waiting to go.')), notices)
  notices.length = 0
  withRows(toParent)
  store().removeParent(student.id, parent.id)
  check('…nor remove the parent a message is going to', data().students.find((s) => s.id === student.id)!.parents.some((p) => p.id === parent.id) && notices.some((n) => 'message' in n && String(n.message).includes(`A message about ${parent.name} is waiting to go.`)), notices)
  notices.length = 0
  useStore.setState((s) => ({ data: { ...s.data, meetings: s.data.meetings.map((m) => (m.id === meeting.id ? approvedMeeting : m)) } }))
  withRows(recap)
  store().deleteMeeting(meeting.id)
  check('…nor delete the meeting its recap came from', data().meetings.some((m) => m.id === meeting.id) && notices.some((n) => 'message' in n && String(n.message).includes('A message about this meeting is waiting to go.')), notices)
  notices.length = 0
  const refused = await store().removeStudents([student.id, other.id])
  check('…nor delete students when a message about one of them is on its way: none goes, and the reason comes back', refused === `A message about ${student.firstName} is waiting to go. Undo it or let it go first.` && data().students.some((s) => s.id === other.id) && data().students.some((s) => s.id === student.id), refused)
  // Once it has gone (or was undone) each delete works again.
  useStore.setState((s) => ({ data: { ...s.data, outbox: s.data.outbox.map((m) => (m.id === recap.id ? { ...m, status: 'cancelled' as const } : m)) } }))
  store().deleteMeeting(meeting.id)
  store().deleteTask(task.id)
  check('once the message was undone the meeting and the task can be deleted', !data().meetings.some((m) => m.id === meeting.id) && !data().tasks.some((t) => t.id === task.id))
  await settle()
  reset()
  notices.length = 0
}

await vite.close()
if (failed > 0) {
  console.error(`${failed} record checks failed`)
  process.exit(1)
}
console.log('All record checks passed.')
