// Offline checks for meeting history and promises (docs/meetings/PLAN.md).
// Phase 3: what the browser and the server compute about a promise, with no
// database: the same moment of a drafting run and the automatic links,
// suggestions and "Not the same", status both ways (task done, reopened,
// overdue; Done and Reopen on a promise), drop and unlink as shown, a deleted
// task, Make a task, counts and paging. The database's part (creation in
// save_transcript_drafts, replacement, the functions' rules) is in
// scripts/test-meeting-promises-db.ts. Phase 4: the History tab's decisions
// (src/lib/meetingHistory.ts: which meetings, captured, follow-up, promises,
// the chosen student's line, the type-ahead) and the screens' wiring. Only
// invented people.
//
//   node --import tsx scripts/test-meeting-history.ts      (also run by npm run test:notes)

import { readFileSync, readdirSync } from 'node:fs'
import {
  NO_DATE_DAYS,
  PAGE_FIRST,
  PAGE_MORE,
  autoLinks,
  countsText,
  doneStep,
  notSameKey,
  paged,
  promiseCounts,
  promiseState,
  promiseWho,
  promisesWhere,
  reopenStep,
  sameMoment,
  suggestedTask,
  taskForPromise,
  withoutTasks,
  type LinkTask,
  type MeetingPromise,
  type PromiseDraft,
  type PromiseMeeting,
} from '../shared/meetingPromises.js'
import { CAPTURED_LABEL, FOLLOW_UP_LABEL, capturedKind, findStudents, followUpKind, historyMeetings, historyRows, historyStudents, lastMetText, meetingHref, promiseParts, studentLine } from '../src/lib/meetingHistory.js'
import type { TranscriptSummary } from '../shared/transcriptView.js'
import type { Meeting, MeetingAI, ParentReport, Student } from '../src/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const TODAY = '2026-12-06'
const STUDENT = 'student-emily'
const MEETING = 'meeting-1'
const T1 = 'transcript-1'

let seq = 0
const promise = (what: string, extra: Partial<MeetingPromise> = {}): MeetingPromise => ({
  id: `p${++seq}`,
  studentId: STUDENT,
  meetingId: MEETING,
  transcriptId: T1,
  agreementIndex: seq,
  who: 'student',
  what,
  status: 'open',
  createdAt: `2026-12-01T16:${String(seq).padStart(2, '0')}:00Z`,
  updatedAt: '2026-12-01T16:00:00Z',
  ...extra,
})
const draft = (title: string, extra: Partial<PromiseDraft> = {}): PromiseDraft => ({ id: `d-${title}`, title, owner: 'student', dueDate: '2026-12-11', dueDateBasis: 'stated', review: 'approved', ...extra })
const task = (title: string, extra: Partial<LinkTask> = {}): LinkTask => ({ id: `t-${title}`, studentId: STUDENT, title, owner: 'student', status: 'todo', dueDate: '2026-12-11', meetingId: MEETING, source: 'ai_meeting', ...extra })

// ── The same moment ──────────────────────────────────────────────────────────
{
  const p = promise('Send the essay draft to Ms. Ortiz', { due: '2026-12-11', atSeconds: 300 })
  check('same person, same thing, same date said: the same moment', sameMoment(p, draft('Send essay draft to Ms. Ortiz', { at: 900 })))
  check('same person, same thing, said within 15 seconds (no date said): the same moment', sameMoment({ ...p, due: undefined }, draft('Send essay draft to Ms. Ortiz', { dueDateBasis: 'unsaid', at: 310 })))
  check('…20 seconds apart with no date in common: not', !sameMoment({ ...p, due: undefined }, draft('Send essay draft to Ms. Ortiz', { dueDateBasis: 'unsaid', at: 320 })))
  check('a date the model chose (inferred) is not a date said', !sameMoment({ ...p, atSeconds: undefined }, draft('Send essay draft to Ms. Ortiz', { dueDateBasis: 'inferred' })))
  check('another person: not', !sameMoment(p, draft('Send essay draft to Ms. Ortiz', { owner: 'parent' })))
  check('"everyone" is never linked by itself', !sameMoment({ ...p, who: 'other' }, draft('Send essay draft to Ms. Ortiz')))
  check('another thing at the same time: not', !sameMoment(p, draft('Book the campus visit', { at: 300 })))
  check('a title the counselor reworded before approving still matches by its drafted words', sameMoment(p, draft('Essay to counselor', { original: 'Send essay draft to Ms. Ortiz' })))
}

// ── Automatic links ──────────────────────────────────────────────────────────
{
  const essay = promise('Send the essay draft', { due: '2026-12-11', atSeconds: 120 })
  const visit = promise('Book the campus visit', { who: 'parent', parentId: 'parent-helen', atSeconds: 400 })
  const touched = promise('Finish the activities list', { atSeconds: 600, touchedAt: '2026-12-02T10:00:00Z' })
  const otherRun = promise('Register for the SAT', { transcriptId: 'transcript-old', atSeconds: 700 })
  const pending = promise('Write the scholarship list', { atSeconds: 800 })
  const drafts = [
    draft('Send the essay draft', { at: 125 }),
    draft('Book the campus visit', { owner: 'parent', dueDateBasis: 'unsaid', at: 402 }),
    draft('Finish the activities list', { at: 600 }),
    draft('Register for the SAT', { at: 700 }),
    draft('Write the scholarship list', { at: 800, review: 'pending' }),
  ]
  const meetings: PromiseMeeting[] = [{ id: MEETING, ai: { draftTasks: drafts, auto: { transcriptId: T1 } } }]
  const tasks = [task('Send the essay draft'), task('Book the campus visit', { owner: 'parent' }), task('Finish the activities list'), task('Register for the SAT')]
  const promises = [essay, visit, touched, otherRun, pending]
  const links = autoLinks(promises, meetings, tasks)
  const linked = (p: MeetingPromise) => links.find((l) => l.promiseId === p.id)?.taskId
  check('an approved drafted task of the same moment links its promise', linked(essay) === 't-Send the essay draft' && linked(visit) === 't-Book the campus visit')
  check('a promise the counselor touched is never linked automatically', linked(touched) === undefined)
  check('a promise from another transcript than the drafts’ is not', linked(otherRun) === undefined)
  check('a draft not approved (no task yet) links nothing', linked(pending) === undefined)
  check('only those', links.length === 2, JSON.stringify(links))
  check('a draft approved but not yet a task (not saved): nothing yet', autoLinks([essay], meetings, []).length === 0)
  check('a task of the same title made by hand (not from the drafts) is not used', autoLinks([essay], meetings, [task('Send the essay draft', { source: 'counselor' })]).length === 0)
  check('a meeting whose drafts came from no transcript links nothing', autoLinks([essay], [{ id: MEETING, ai: { draftTasks: drafts } }], tasks).length === 0)

  const after = promises.map((p) => (linked(p) ? { ...p, taskId: linked(p), linkKind: 'auto' as const } : p))
  check('running again makes nothing new (idempotent)', autoLinks(after, meetings, tasks).length === 0)
  check('a dropped or done promise is not linked', autoLinks([{ ...essay, status: 'dropped' }, { ...visit, status: 'done' }], meetings, tasks).length === 0)

  const twin = promise('Send the essay draft again', { due: undefined, atSeconds: 140 })
  const one = autoLinks([twin, essay], meetings, tasks)
  check('one draft pairs with one promise: the closest in time', one.length === 1 && one[0]?.promiseId === essay.id, JSON.stringify(one))
  check('…and once it carries an automatic link, a second promise is not paired with it later', autoLinks([twin, { ...essay, taskId: 't-Send the essay draft', linkKind: 'auto' }], meetings, tasks).length === 0)
}

// ── Suggestions ──────────────────────────────────────────────────────────────
{
  const p = promise('Ask Ms. Ortiz for a recommendation letter', { due: '2026-12-15', transcriptId: undefined })
  const near = task('Recommendation letter from Ms. Ortiz for the scholarship', { dueDate: '2026-12-20', source: 'counselor', meetingId: undefined })
  const exact = task('Ask Ms. Ortiz for recommendation letter', { dueDate: '2026-12-22', source: 'counselor', meetingId: undefined })
  check('a task of the same student, owner, words and a date within 7 days is suggested', suggestedTask(p, [near])?.id === near.id)
  check('the most alike is chosen first', suggestedTask(p, [near, exact])?.id === exact.id)
  check('a date 8 days off is not suggested', suggestedTask(p, [{ ...exact, dueDate: '2026-12-23' }]) === undefined)
  check('another owner kind is not', suggestedTask(p, [{ ...near, owner: 'parent' }]) === undefined)
  check('…but a promise for everyone matches any owner', suggestedTask({ ...p, who: 'other' }, [{ ...near, owner: 'counselor' }])?.id === near.id)
  check('a task already done is not', suggestedTask(p, [{ ...near, status: 'done' }]) === undefined)
  check('another student’s task is not', suggestedTask(p, [{ ...near, studentId: 'student-ava' }]) === undefined)
  check('words that differ are not', suggestedTask(p, [task('Book the campus visit')]) === undefined)
  check('a promise with no date matches on words alone', suggestedTask({ ...p, due: undefined }, [{ ...near, dueDate: '2027-03-01' }])?.id === near.id)
  check('"Not the same" is remembered per promise: that task is not offered again, another is', suggestedTask(p, [near, exact], new Set([notSameKey(p.id, exact.id)]))?.id === near.id && suggestedTask(promise(p.what, { due: p.due }), [exact], new Set([notSameKey(p.id, exact.id)]))?.id === exact.id)
  check('a linked, done or dropped promise gets no suggestion', suggestedTask({ ...p, taskId: 'x', linkKind: 'manual' }, [near]) === undefined && suggestedTask({ ...p, status: 'done' }, [near]) === undefined && suggestedTask({ ...p, status: 'dropped' }, [near]) === undefined)
}

// ── Status both ways ─────────────────────────────────────────────────────────
{
  const p = promise('Send the essay draft', { due: '2026-12-01', taskId: 't1', linkKind: 'auto' })
  const t = { id: 't1', status: 'todo', dueDate: '2026-12-11' }
  check('a linked promise follows its task: task done, promise done', promiseState(p, { ...t, status: 'done' }, TODAY) === 'done')
  check('task reopened: open again when its date is ahead', promiseState({ ...p, due: undefined }, t, TODAY) === 'open')
  check('task reopened after its date: overdue (the promise’s own date first)', promiseState(p, t, TODAY) === 'overdue')
  check('a linked promise with no date of its own uses its task’s date', promiseState({ ...p, due: undefined }, { ...t, dueDate: '2026-12-05' }, TODAY) === 'overdue')
  check('a linked promise whose task is not here is shown by its own state', promiseState(p, undefined, TODAY) === 'overdue' && promiseState({ ...p, due: undefined }, undefined, TODAY) === 'open')
  check('an unlinked open promise turns overdue the day after its date, never on it', promiseState(promise('x', { due: TODAY }), undefined, TODAY) === 'open' && promiseState(promise('x', { due: '2026-12-05' }), undefined, TODAY) === 'overdue')
  check('a promise with no date is never overdue', promiseState(promise('x'), undefined, '2030-01-01') === 'open')
  check('dropped is dropped whatever its task', promiseState({ ...p, status: 'dropped', taskId: undefined }, { ...t, status: 'done' }, TODAY) === 'dropped')

  const done = doneStep(p, t)
  check('Done on a linked promise marks its task done (not the promise)', done.kind === 'task' && done.taskId === 't1' && done.status === 'done')
  check('Done on a linked promise whose task is done does nothing', doneStep(p, { ...t, status: 'done' }).kind === 'none')
  const solo = promise('Look at summer programs')
  const d2 = doneStep(solo, undefined)
  check('Done on an unlinked promise marks the promise done', d2.kind === 'promise' && d2.status === 'done')
  check('Done on a linked promise whose task is gone marks the promise itself', doneStep(p, undefined).kind === 'promise')
  check('Done on a dropped promise does nothing', doneStep({ ...solo, status: 'dropped' }, undefined).kind === 'none')
  const r1 = reopenStep(p, { ...t, status: 'done' })
  check('Reopen on a linked promise reopens its task', r1.kind === 'task' && r1.status === 'todo')
  check('Reopen on a linked promise whose task is open does nothing', reopenStep(p, t).kind === 'none')
  const r2 = reopenStep({ ...solo, status: 'done' }, undefined)
  const r3 = reopenStep({ ...solo, status: 'dropped' }, undefined)
  check('Reopen on an unlinked done or dropped promise opens it', r2.kind === 'promise' && r2.status === 'open' && r3.kind === 'promise' && r3.status === 'open')
}

// ── Drop and unlink, as shown; a deleted task ───────────────────────────────
{
  const linked = promise('Send the essay draft', { taskId: 't1', linkKind: 'manual' })
  const other = promise('Book the campus visit', { taskId: 't2', linkKind: 'auto' })
  // What set_promise_status(…, 'dropped') answers: unlinked, dropped.
  const dropped = { ...linked, status: 'dropped' as const, taskId: undefined, linkKind: undefined, droppedReason: 'The family chose another school.' }
  check('a dropped promise shows dropped even though its old task is done', promiseState(dropped, { id: 't1', status: 'done' }, TODAY) === 'dropped')
  check('…and gets no suggestion', suggestedTask(dropped, [task('Send the essay draft')]) === undefined)
  const unlinked = { ...linked, taskId: undefined, linkKind: undefined }
  check('an unlinked promise no longer follows the task it had', promiseState(unlinked, { id: 't1', status: 'done' }, TODAY) === 'open')
  check('…and may be offered that task again as a suggestion', suggestedTask(unlinked, [task('Send the essay draft', { id: 't1' })])?.id === 't1')
  const left = withoutTasks({ [linked.id]: linked, [other.id]: other }, new Set(['t1']))
  check('a task deleted here leaves its promise open and unlinked, others as they were', left[linked.id]?.taskId === undefined && left[linked.id]?.linkKind === undefined && left[linked.id]?.status === 'open' && left[other.id]?.taskId === 't2')
}

// ── Make a task ──────────────────────────────────────────────────────────────
{
  const made = taskForPromise(promise('Book the campus visit.', { who: 'parent', parentId: 'parent-helen', due: '2026-12-20' }), TODAY)
  check('Make a task: the promise’s owner, parent, words (no end stop), date and meeting', made.owner === 'parent' && made.ownerParentId === 'parent-helen' && made.title === 'Book the campus visit' && made.dueDate === '2026-12-20' && made.meetingId === MEETING && made.studentId === STUDENT)
  check('…with no date said: 7 days from today', taskForPromise(promise('Look at summer programs'), TODAY).dueDate === '2026-12-13' && NO_DATE_DAYS === 7)
  check('…a promise for everyone becomes the counselor’s task', taskForPromise(promise('Talk again in January', { who: 'other' }), TODAY).owner === 'counselor')
  check('…a parent never matched to a parent of the student names none', taskForPromise(promise('Send the forms', { who: 'parent', name: 'Chen' }), TODAY).ownerParentId === undefined)
}

// ── Lists, counts, who ──────────────────────────────────────────────────────
{
  const list = [promise('a', { due: '2026-12-01' }), promise('b'), promise('c', { status: 'done', doneAt: 'x' }), promise('d', { status: 'dropped' }), promise('e', { taskId: 'tdone', linkKind: 'auto' })]
  const c = promiseCounts(list, (id) => (id === 'tdone' ? { id: 'tdone', status: 'done' } : undefined), TODAY)
  check('counts: agreed, open, overdue, done (a linked one by its task), dropped', c.agreed === 5 && c.open === 1 && c.overdue === 1 && c.done === 2 && c.dropped === 1, JSON.stringify(c))
  check('counts as words, parts at 0 left out', countsText(c) === '5 agreed · 1 open · 1 overdue · 2 done · 1 dropped' && countsText({ agreed: 3, open: 0, overdue: 0, done: 3, dropped: 0 }) === '3 agreed · 3 done' && countsText({ agreed: 0, open: 0, overdue: 0, done: 0, dropped: 0 }) === '0 agreed')
  const student = { firstName: 'Emily', parents: [{ id: 'parent-helen', name: 'Helen Chen' }] }
  check('who: the student, the parent by record, else the name said, you, everyone', promiseWho({ who: 'student' }, student) === 'Emily' && promiseWho({ who: 'parent', parentId: 'parent-helen' }, student) === 'Helen Chen' && promiseWho({ who: 'parent', name: 'Mr. Chen' }, student) === 'Mr. Chen' && promiseWho({ who: 'counselor' }, student) === 'You' && promiseWho({ who: 'other' }, student) === 'Everyone')
  const byId = Object.fromEntries([promise('second', { agreementIndex: 1 }), promise('first', { agreementIndex: 0 }), promise('other student', { studentId: 'student-ava' })].map((p) => [p.id, p]))
  const mine = promisesWhere(byId, (p) => p.studentId === STUDENT)
  check('a student’s promises, in the order they were said', mine.map((p) => p.what).join(',') === 'first,second')
  const rows = Array.from({ length: 27 }, (_, i) => i)
  check('5 first, then 20 more each time', paged(rows, PAGE_FIRST).rows.length === 5 && paged(rows, PAGE_FIRST).left === 22 && paged(rows, PAGE_FIRST + PAGE_MORE).left === 2 && paged(rows, PAGE_FIRST + 2 * PAGE_MORE).rows.length === 27)
}

// ── History (phase 4) ────────────────────────────────────────────────────────
{
  const ME = 'user-me'
  const person = (id: string, firstName: string, lastName: string, extra: Partial<Student> = {}): Student => ({ id, firstName, lastName, parents: [], ...extra }) as unknown as Student
  const emily = person(STUDENT, 'Emily', 'Hart')
  const ava = person('student-ava', 'Ava', 'Lindqvist', { localName: '林雅' })
  const noah = person('student-noah', 'Noah', 'Emery')
  const students = [emily, ava, noah]
  const meeting = (id: string, date: string, extra: Partial<Meeting> = {}): Meeting => ({ id, studentId: STUDENT, title: 'Check-in', date, time: '16:00', durationMin: 45, status: 'completed', counselorId: ME, ...extra })
  const meetings = [
    meeting('m-old', '2026-11-01'),
    meeting('m-new', '2026-12-01'),
    meeting('m-later-same-day', '2026-12-01', { time: '18:30' }),
    meeting('m-unclaimed', '2026-11-20', { counselorId: undefined, studentId: 'student-ava' }),
    meeting('m-theirs', '2026-11-25', { counselorId: 'user-other' }),
    meeting('m-coming', '2026-12-10', { status: 'scheduled' }),
    meeting('m-passed-unlogged', '2026-12-03', { status: 'scheduled' }),
    meeting('m-gone-student', '2026-11-28', { studentId: 'student-removed' }),
  ]
  const ids = historyMeetings(meetings, students, ME, TODAY).map((m) => m.id)
  check('History: mine and unclaimed, held or past, newest first (date then time)', ids.join() === 'm-passed-unlogged,m-later-same-day,m-new,m-unclaimed,m-old', ids.join())
  check('…never another counselor’s meeting, one still to come, or one of a student not in the caseload', !ids.includes('m-theirs') && !ids.includes('m-coming') && !ids.includes('m-gone-student'))
  check('…signed out (no member): only the unclaimed ones', historyMeetings(meetings, students, undefined, TODAY).map((m) => m.id).join() === 'm-unclaimed')

  const t = (source: TranscriptSummary['source'], extra: Partial<TranscriptSummary> = {}): TranscriptSummary => ({ id: `t-${source}`, studentId: STUDENT, meetingId: 'm', source, status: 'ready', consentTicked: true, createdAt: '2026-12-01T17:00:00Z', ...extra }) as TranscriptSummary
  const bare = { transcript: undefined }
  check('captured: recorded, microphone only', capturedKind(bare, t('recorder', { capture: 'mic' })) === 'mic' && CAPTURED_LABEL.mic === 'Recorded, microphone only')
  check('captured: recorded with call audio', capturedKind(bare, t('recorder', { capture: 'mic_and_tab' })) === 'call' && CAPTURED_LABEL.call === 'Recorded with call audio')
  check('captured: uploaded audio or text, Zoom, Meet', capturedKind(bare, t('upload_audio')) === 'upload' && capturedKind(bare, t('upload_text')) === 'upload' && capturedKind(bare, t('zoom_cloud')) === 'zoom' && capturedKind(bare, t('meet_drive')) === 'meet')
  check('captured: pasted notes, or notes on the meeting with no transcript, are notes only', capturedKind(bare, t('paste')) === 'notes' && capturedKind({ transcript: 'We talked about the list.' }, undefined) === 'notes' && CAPTURED_LABEL.notes === 'Notes only')
  check('captured: a failed transcript counts for nothing; nothing at all is none', capturedKind(bare, t('zoom_cloud', { status: 'failed' })) === 'none' && capturedKind({ transcript: '  ' }, undefined) === 'none' && CAPTURED_LABEL.none === 'None')
  check('captured: one still transcribing already says how it was captured', capturedKind(bare, t('recorder', { status: 'transcribing', capture: 'mic' })) === 'mic')

  const ai = (extra: Partial<MeetingAI> = {}): MeetingAI => ({ decided: [], progress: [], watch: [], notes: [], notesReview: 'approved', draftTasks: [], parentUpdates: [], profileChanges: [], source: { model: 'stand-in', at: '2026-12-01T17:00:00Z' }, ...extra }) as unknown as MeetingAI
  const update = (review: 'pending' | 'approved' | 'dismissed') => ({ id: `u-${review}`, parentId: 'parent-helen', bodyEn: 'Hello', review })
  const recap = (review: 'pending' | 'approved') => ({ summary: 'We met.', nextSteps: [], review })
  check('follow-up: drafts waiting comes first', followUpKind(meeting('f1', '2026-12-01', { ai: ai({ notesReview: 'pending' }), recap: recap('approved') }), []) === 'waiting' && FOLLOW_UP_LABEL.waiting === 'Drafts waiting')
  check('follow-up: recap sent', followUpKind(meeting('f2', '2026-12-01', { ai: ai(), recap: recap('approved') }), []) === 'recap' && FOLLOW_UP_LABEL.recap === 'Recap sent')
  check('follow-up: parent update sent, from the approved draft or a sent report of the meeting', followUpKind(meeting('f3', '2026-12-01', { ai: ai({ parentUpdates: [update('approved')] as MeetingAI['parentUpdates'] }) }), []) === 'parent' && followUpKind(meeting('f4', '2026-12-01'), [{ meetingId: 'f4', status: 'sent' } as ParentReport]) === 'parent' && FOLLOW_UP_LABEL.parent === 'Parent update sent')
  check('follow-up: both', followUpKind(meeting('f5', '2026-12-01', { ai: ai({ parentUpdates: [update('approved')] as MeetingAI['parentUpdates'] }), recap: recap('approved') }), []) === 'both')
  check('follow-up: a dismissed update and a draft report are not a follow-up', followUpKind(meeting('f6', '2026-12-01', { ai: ai({ parentUpdates: [update('dismissed')] as MeetingAI['parentUpdates'] }) }), [{ meetingId: 'f6', status: 'draft' } as ParentReport]) === 'none' && FOLLOW_UP_LABEL.none === 'No follow-up yet')

  const ps = [
    promise('a', { meetingId: 'm-new', due: '2026-12-01' }),
    promise('b', { meetingId: 'm-new' }),
    promise('c', { meetingId: 'm-new', status: 'done', doneAt: 'x' }),
    promise('d', { meetingId: 'm-old', taskId: 't-open', linkKind: 'manual' }),
  ]
  const tasksById: Record<string, { id: string; status: string; dueDate?: string }> = { 't-open': { id: 't-open', status: 'todo', dueDate: '2026-11-15' } }
  const rows = historyRows({ data: { meetings, students, reports: [] }, transcripts: { 'm-new': t('recorder', { meetingId: 'm-new', capture: 'mic_and_tab' }) }, promises: ps, taskOf: (id) => (id ? tasksById[id] : undefined), me: ME, today: TODAY })
  const row = (id: string) => rows.find((r) => r.meeting.id === id)!
  check('a row: captured from its transcript, promises counted with their tasks', row('m-new').captured === 'call' && row('m-new').promises?.agreed === 3 && row('m-new').promises?.overdue === 1 && row('m-old').promises?.overdue === 1 && row('m-old').captured === 'none')
  check('…an unclaimed row says so', row('m-unclaimed').unclaimed && !row('m-new').unclaimed)
  check('promise cell: “3 agreed · 1 open · 1 overdue · 1 done”, overdue marked for the alert colour, nothing agreed is empty', promiseParts(row('m-new').promises!).map((p) => p.text).join(' · ') === '3 agreed · 1 open · 1 overdue · 1 done' && promiseParts(row('m-new').promises!).filter((p) => p.bad).map((p) => p.text).join() === '1 overdue' && promiseParts(row('m-later-same-day').promises!).length === 0)
  const fallback = historyRows({ data: { meetings, students, reports: [] }, transcripts: { 'm-new': t('recorder', { meetingId: 'm-new', agreements: [{}, {}] as TranscriptSummary['agreements'] }) }, promises: undefined, taskOf: () => undefined, me: ME, today: TODAY })
  check('before promises can be read: no counts, the transcript’s agreements are counted instead', fallback.every((r) => r.promises === undefined) && fallback.find((r) => r.meeting.id === 'm-new')!.agreed === 2)

  const emilyRows = rows.filter((r) => r.student.id === STUDENT)
  check('the chosen student’s line: “Last met N days ago · M meetings · K promises open” (overdue counts as open)', studentLine(emilyRows, TODAY) === 'Last met 3 days ago · 4 meetings · 3 promises open', studentLine(emilyRows, TODAY))
  check('…one meeting, one promise: singular; none: “No meetings yet”', studentLine([{ ...row('m-old') }], TODAY) === 'Last met 35 days ago · 1 meeting · 1 promise open' && studentLine([], TODAY) === 'No meetings yet')
  check('…without promises the promise part is left out', studentLine(fallback.filter((r) => r.student.id === STUDENT), TODAY) === 'Last met 3 days ago · 4 meetings')
  check('Last met: today, yesterday, N days ago, or no meetings yet', lastMetText(TODAY, TODAY) === 'Last met today' && lastMetText('2026-12-05', TODAY) === 'Last met yesterday' && lastMetText('2026-11-24', TODAY) === 'Last met 12 days ago' && lastMetText(undefined, TODAY) === 'No meetings yet')

  check('Find a student: the start of a first or last name, first names first', findStudents(students, 'em').map((s) => s.firstName).join() === 'Emily,Noah' && findStudents(students, 'lind').map((s) => s.firstName).join() === 'Ava')
  check('…a full name, a local name, any case and spaces', findStudents(students, '  EMILY   hart ').length === 1 && findStudents(students, '林').map((s) => s.firstName).join() === 'Ava')
  check('…nothing typed lists nobody; no match lists nobody; never more than the limit', findStudents(students, '  ').length === 0 && findStudents(students, 'zz').length === 0 && findStudents(students, 'e', 1).length === 1)
  check('…over the students with a row in History, once each, A to Z', historyStudents(rows).map((s) => s.firstName).join() === 'Ava,Emily')
  check('a row opens the meeting on the student’s Meetings tab', meetingHref({ id: 'm-new', studentId: STUDENT }) === `/app/students/${STUDENT}?tab=meetings&meeting=m-new`)
}

// ── History on screen (phase 4) ──────────────────────────────────────────────
{
  const read = (f: string) => readFileSync(f, 'utf8')
  const meetingsScreen = read('src/screens/counselor/Meetings.tsx')
  const history = read('src/screens/counselor/meetings/History.tsx')
  check('Meetings has a History tab beside Calendar (?tab=history)', /\{ key: 'calendar', label: 'Calendar' \},\s*\{ key: 'history', label: 'History' \}/.test(meetingsScreen) && /view === 'history' \? <History \/>/.test(meetingsScreen))
  check('History: “Find a student…” is a combobox with arrow keys, Enter, Escape and a × to clear', history.includes('placeholder="Find a student…"') && history.includes('role="combobox"') && /ArrowDown/.test(history) && /'Enter'/.test(history) && /'Escape'/.test(history) && history.includes('aria-label="Clear student"'))
  check('…the chosen student is kept in the address and the line sits above the table', /next\.set\('student', id\)/.test(history) && /studentLine\(rows, today\)[\s\S]*HistoryTable/.test(history))
  check('…the columns: date and time, student, length, captured, follow-up, promises', ['Date and time', 'Student', 'Length', 'Captured', 'Follow-up', 'Promises'].every((h) => history.includes(`>\n            ${h}\n          </th>`)))
  check('…captured icons are hidden from a screen reader, which reads the words', /<Icon [^>]*aria-hidden/.test(history) && /words \? 'min-w-0' : 'sr-only'/.test(history))
  check('…5 first, then More adds 20', /useState\(PAGE_FIRST\)/.test(history) && /setShown\(shown \+ PAGE_MORE\)/.test(history))
  check('…an unclaimed row says “No counselor set” and Claim calls claim_meeting through the service', history.includes('No counselor set') && /await claimMeeting\(meetingId\)/.test(history))
  check('…empty states', history.includes("'No meetings held yet.'") && history.includes('`No meetings with ${student.firstName} yet.`') && history.includes('No student matches “{typed.trim()}”.'))
  check('…two lines a meeting where the table has no room', /wide \? \(\s*<HistoryTable/.test(history) && history.includes('<HistoryList'))
  check('…promise counts come from the store of promises only when readable', /s\.available && s\.loaded && !s\.failed/.test(history))
  const tab = read('src/screens/counselor/student/MeetingsTab.tsx')
  check('the student’s Meetings tab opens ?meeting= in place and brings it into view', /params\.get\('meeting'\)/.test(tab) && /setViewing\(asked\)/.test(tab) && /data-meeting-card=\{m\.id\}/.test(tab) && /data-meeting-card=\{recent\.id\}/.test(tab) && /scrollIntoView/.test(tab))
  const table = read('src/components/StudentTable.tsx')
  check('Students: a sortable “Days since last meeting” column', /<Heading id="meeting" label="Days since last meeting"[^>]*sort=\{sort\}/.test(table) && /data-last-met/.test(table))
  const page = read('src/screens/counselor/StudentPage.tsx')
  check('the student page header says “Last met N days ago” or “No meetings yet”', /lastMetText\(summary\.lastMeeting\?\.date, todayISO\(\)\)/.test(page))
  const studentSide = ['src/screens/student', 'src/screens/me'].flatMap((dir) => {
    try {
      return readdirSync(dir, { recursive: true }).map((f) => `${dir}/${f}`).filter((f) => /\.tsx?$/.test(f))
    } catch {
      return []
    }
  })
  check('nothing on the student side reads History', studentSide.every((f) => !/meetingHistory|meetings\/History/.test(read(f))))
}

// ── History rendered with the invented seed (phase 4) ───────────────────────
{
  // The screen reads the browser's store and Vite's settings, so it is loaded through Vite's own loader
  // (no server listening, nothing fetched) and rendered to markup. Server rendering reads a store's
  // initial state, so the seed is put there. The room the table needs is read from the window's width.
  const win = { innerWidth: 1280, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} }
  ;(globalThis as { window?: unknown }).window ??= win
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router-dom')
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const { History } = (await vite.ssrLoadModule('/src/screens/counselor/meetings/History.tsx')) as typeof import('../src/screens/counselor/meetings/History')
    const { useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
    const { useMeetingPromises } = (await vite.ssrLoadModule('/src/services/meetingPromises.ts')) as typeof import('../src/services/meetingPromises')
    const { buildSeed } = (await vite.ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
    const seed = buildSeed()
    const put = (data: typeof seed) => Object.assign(useStore.getInitialState(), { data })
    const html = (url: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, createElement(History)))
    const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
    const rowsIn = (h: string) => (h.match(/data-history-row=/g) ?? []).length

    put(seed)
    const held = seed.meetings.filter((m) => m.status === 'completed' || m.date < TODAY).length
    const desk = html('/app/meetings?tab=history')
    check('rendered: the table with its six headings, the five newest rows, then More', desk.includes('data-history-table') && rowsIn(desk) === Math.min(PAGE_FIRST, held) && (held <= PAGE_FIRST || desk.includes('data-history-more')) && ['Date and time', 'Student', 'Length', 'Captured', 'Follow-up', 'Promises'].every((h) => desk.includes(`>${h}</th>`)), `${rowsIn(desk)} rows of ${held}`)
    check('…the seed’s meetings were made before counselors were recorded: each says “No counselor set” with Claim', (desk.match(/No counselor set/g) ?? []).length === rowsIn(desk) && (desk.match(/data-history-claim=/g) ?? []).length === rowsIn(desk))
    check('…each row links to its meeting on the student’s page', (desk.match(/href="\/app\/students\/[^"?]+\?tab=meetings&amp;meeting=/g) ?? []).length === rowsIn(desk))
    check('…captured words are on screen beside a hidden icon', /<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg><span class="min-w-0">(Notes only|None|Uploaded|Zoom|Meet|Recorded[^<]*)<\/span>/.test(desk))

    const kevin = seed.students.find((s) => seed.meetings.some((m) => m.studentId === s.id))!
    const one = html(`/app/meetings?tab=history&student=${kevin.id}`)
    const kevinHeld = seed.meetings.filter((m) => m.studentId === kevin.id && (m.status === 'completed' || m.date < TODAY)).length
    check('rendered with a student chosen: the chip with × and the line above the table', one.includes('data-history-chosen') && one.includes('aria-label="Clear student"') && /data-history-student-line[^>]*>Last met [^<]* · \d+ meetings?</.test(one) && one.indexOf('data-history-student-line') < one.indexOf('data-history-table'))
    check('…only that student’s meetings', rowsIn(one) === Math.min(PAGE_FIRST, kevinHeld) && (one.match(/data-history-row=/g) ?? []).length > 0)

    put({ ...seed, meetings: seed.meetings.filter((m) => m.studentId !== kevin.id) })
    check('rendered: a chosen student with no meetings says so', text(html(`/app/meetings?tab=history&student=${kevin.id}`)).includes(`No meetings with ${kevin.firstName} yet.`))
    put({ ...seed, meetings: [] })
    check('rendered: no meetings held yet', text(html('/app/meetings?tab=history')).includes('No meetings held yet.') && !html('/app/meetings?tab=history').includes('data-history-table'))

    // Promises readable: the cell counts them.
    const first = historyMeetings(seed.meetings, seed.students, undefined, TODAY)[0]
    put(seed)
    Object.assign(useMeetingPromises.getInitialState(), { loaded: true, available: true, failed: false, byId: { pr1: promise('Send the draft', { id: 'pr1', studentId: first.studentId, meetingId: first.id, due: '2026-12-01' }), pr2: promise('Book the visit', { id: 'pr2', studentId: first.studentId, meetingId: first.id }) } })
    const counted = html('/app/meetings?tab=history')
    check('rendered with promises: “2 agreed · 1 open · 1 overdue”, the overdue part in the alert colour', text(counted).includes('2 agreed · 1 open · 1 overdue') && /<span class="font-semibold text-bad">1 overdue<\/span>/.test(counted))
    Object.assign(useMeetingPromises.getInitialState(), { loaded: false, available: false, byId: {} })

    win.innerWidth = 390
    const phone = html('/app/meetings?tab=history')
    check('rendered at 390px: two lines a meeting, no table, captured words for a screen reader only', phone.includes('data-history-list') && !phone.includes('data-history-table') && rowsIn(phone) === Math.min(PAGE_FIRST, held) && /<span class="sr-only">(Notes only|None|Uploaded|Zoom|Meet|Recorded[^<]*)<\/span>/.test(phone))
    const buttons = [...phone.matchAll(/<button [^>]*class="([^"]*)"/g)].map((m) => m[1])
    check('…every button is at least 44px under a finger', buttons.length > 0 && buttons.every((c) => /pointer-coarse:min-h-11|pointer-coarse:h-11/.test(c)), buttons.join(' / '))
  } finally {
    await vite.close()
  }
}

// ── Counselors only ──────────────────────────────────────────────────────────
{
  const service = readFileSync('src/services/meetingPromises.ts', 'utf8')
  check('the browser writes promises only through the database’s functions, never the table', !/from\('meeting_promises'\)\s*\.(insert|update|upsert|delete)/.test(service) && /rpc\('set_promise_status'/.test(service) && /rpc\('link_promise'/.test(service) && /rpc\('unlink_promise'/.test(service))
  check('automatic links wait for the store’s writes (the task must exist first)', /whenSaved\(\)[\s\S]{0,200}autoLinks\(/.test(service))
  const transcripts = readFileSync('src/services/transcripts.ts', 'utf8')
  check('promises are read with the transcripts and after a drafting run is shown', /watchPromises\(\)/.test(transcripts) && /reload\(true\)\.then\(\(\) => refreshPromises\(\)\)/.test(transcripts))
  const device = readFileSync('src/lib/deviceData.ts', 'utf8')
  check('"Not the same" is personal device data, cleared on sign-out', /key: 'platinum\.promises\.notSame\.', prefix: true, storage: 'local',[^\n]*personal: true/.test(device))
}

console.log(failed === 0 ? `\nAll ${count} meeting history checks passed.` : `\n${failed} of ${count} meeting history checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
