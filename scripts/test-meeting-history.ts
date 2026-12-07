// Offline checks for meeting history and promises (docs/meetings/PLAN.md).
// Phase 3: what the browser and the server compute about a promise, with no
// database: the same moment of a drafting run and the automatic links,
// suggestions and "Not the same", status both ways (task done, reopened,
// overdue; Done and Reopen on a promise), drop and unlink as shown, a deleted
// task, Make a task, counts and paging. The database's part (creation in
// save_transcript_drafts, replacement, the functions' rules) is in
// scripts/test-meeting-promises-db.ts. Phase 4: the History tab's decisions
// (src/lib/meetingHistory.ts: which meetings, captured, follow-up, promises,
// the chosen student's line, the type-ahead) and the screens' wiring. Phase 5:
// promises on screen (Today's "Promises due this week", open promises on the
// student's Meetings tab, "What was agreed" with each promise, the brief's
// states, Remind through the composer only, Make a task) and that none of it
// reaches the student side or a family-message builder. Phase 6: the student
// timeline (src/lib/meetingTimeline.ts): each kind of change between meetings,
// the boundaries, empty gaps, the cards, the summary text, the screen rendered
// with the seed, and that none of it reaches anything a family sees. Phase 7:
// the opened meeting's "Sent from this meeting" (found exactly, as Undo finds
// a message's origin), the line shown when promises could not be read, and
// theme colours only (light and dark). Only invented people.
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
import { DUE_SOON_DAYS, canRemind, promiseFacts, promiseWords, promisesDue, promisesForAgreements } from '../shared/meetingPromises.js'
import { promiseAsTask, promiseCaption } from '../src/lib/promiseView.js'
import { promisesDue as todayPromisesDue } from '../src/lib/today.js'
import { CAPTURED_LABEL, FOLLOW_UP_LABEL, SENT_STATE_LABEL, capturedKind, findStudents, followUpKind, historyMeetings, historyRows, historyStudents, lastMetText, meetingHref, promiseParts, sentFromMeeting, studentLine } from '../src/lib/meetingHistory.js'
import { recapNotice } from '../src/lib/undoSend.js'
import type { TranscriptSummary } from '../shared/transcriptView.js'
import type { Meeting, MeetingAI, ParentReport, Student } from '../src/types.js'
import { PER_KIND_MAX, betweenMeetings, gapAfter, heldBy, heldMeetings, nothingBetween, profileFields, promisesOfMeeting, recapOf, summaryDay, tasksFromText, timelineSummary, type TimelineInputs, type VersionStamp } from '../src/lib/meetingTimeline.js'
import { activityLine } from '../src/lib/activityLine.js'
import type { ActivityEvent, CollegeApp, CollegeListDraft, OutboxMessage, StudentDocument, Task } from '../src/types.js'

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

  // Phase 7: the opened meeting lists the messages sent from it, found exactly as Undo finds them.
  const held = meeting('m-sent', '2026-12-01', { title: 'Fall planning', ai: ai({ parentUpdates: [{ id: 'u1', parentId: 'parent-helen', bodyEn: 'Hello Helen, we met today.', review: 'approved' }] as MeetingAI['parentUpdates'] }), recap: { summary: 'We met.', nextSteps: ['Draft the essay'], review: 'approved' } as Meeting['recap'] })
  const msg = (id: string, extra: Partial<OutboxMessage>): OutboxMessage => ({ id, sentAt: '2026-12-01T18:00:00Z', studentId: STUDENT, toKind: 'student', toName: 'Emily', channel: 'text', language: 'en', kind: 'reminder_upcoming', body: 'x', trigger: 'approved', status: 'sent', sendAfter: '2026-12-01T18:00:10Z', ...extra }) as OutboxMessage
  const outbox = [
    msg('o-recap', { kind: 'meeting_recap', body: recapNotice(emily, held), sentAt: '2026-12-01T18:05:00Z' }),
    msg('o-parent', { kind: 'parent_report', toKind: 'parent', toName: 'Helen Hart', parentId: 'parent-helen', channel: 'email', body: 'Hello Helen, we met today.', status: 'queued', sentAt: '2026-12-01T18:06:00Z' }),
    msg('o-notice', { kind: 'meeting_notice', meetingId: 'm-sent', body: 'See you Tuesday.', sentAt: '2026-11-28T10:00:00Z' }),
    msg('o-undone', { kind: 'meeting_notice', meetingId: 'm-sent', status: 'cancelled' }),
    msg('o-failed', { kind: 'parent_report', toKind: 'parent', toName: 'Helen Hart', parentId: 'parent-helen', body: 'Old words', status: 'failed', sentAt: '2026-12-01T18:10:00Z' }),
    msg('o-reminder', { kind: 'reminder_upcoming', taskId: 'task-from-it', body: 'Hi Emily, the essay is due Friday.' }),
    msg('o-other-recap', { kind: 'meeting_recap', body: recapNotice(emily, meeting('m-else', '2026-11-01', { title: 'Summer check-in', recap: { summary: '', nextSteps: [], review: 'approved' } as Meeting['recap'] })) }),
    msg('o-other-student', { kind: 'meeting_recap', studentId: 'student-ava', body: recapNotice(emily, held) }),
  ]
  const fromIt = sentFromMeeting({ outbox, reports: [{ id: 'r1', meetingId: 'm-sent', parentId: 'parent-helen', status: 'sent', bodyEn: 'Old words' } as ParentReport], students }, held)
  check('the opened meeting lists what was sent from it: its notice, the recap’s notice, its parent update, oldest first', fromIt.map((m) => m.id).join() === 'o-notice,o-recap,o-parent,o-failed', fromIt.map((m) => m.id).join())
  check('…by kind, person and channel, never the words, each linking to Messages', fromIt[1].text === 'Meeting recap to Emily (Text)' && fromIt[2].text === 'Parent update to Helen Hart (Email)' && fromIt.every((m) => m.to === `/app/messages?message=${m.id}` && !m.text.includes('Hello') && !m.text.includes('Open Platinum')), fromIt.map((m) => m.text).join(' | '))
  check('…with how each stands (waiting, sent, not sent); an undone one, a task’s reminder, another meeting’s or student’s recap are not listed', fromIt[0].state === 'sent' && SENT_STATE_LABEL[fromIt[2].state] === 'Waiting to go' && SENT_STATE_LABEL[fromIt[3].state] === 'Not sent' && !fromIt.some((m) => ['o-undone', 'o-reminder', 'o-other-recap', 'o-other-student'].includes(m.id)))
  check('…a recap still waiting for approval has no notice to find, so nothing is guessed', sentFromMeeting({ outbox, reports: [], students }, { ...held, recap: { ...held.recap!, review: 'pending' }, ai: ai() }).map((m) => m.id).join() === 'o-notice')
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
  // Phase 6 moved the tab's main column into MeetingTimeline.tsx: the timeline opens ?meeting= now.
  const tab = read('src/screens/counselor/student/MeetingTimeline.tsx')
  check('the student’s Meetings tab opens ?meeting= in place and brings it into view', /params\.get\('meeting'\)/.test(tab) && /setToggled\(\(t\) => \(\{ \.\.\.t, \[asked\]: true \}\)\)/.test(tab) && /setShown\(\(n\) => Math\.max\(n, shownFor\(askedAt\)\)\)/.test(tab) && /data-meeting-card=\{m\.id\}/.test(tab) && /scrollIntoView/.test(tab))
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
    Object.assign(useMeetingPromises.getInitialState(), { loaded: true, available: true, failed: true })
    const failedRead = html('/app/meetings?tab=history')
    check('rendered when promises could not be read: a line says so, and rows count what was agreed instead', failedRead.includes('data-promises-failed') && text(failedRead).includes('Promises could not be read just now') && !text(failedRead).includes('1 overdue'))
    Object.assign(useMeetingPromises.getInitialState(), { loaded: false, available: false, failed: false, byId: {} })
    check('…and nothing is said before the first read answers', !html('/app/meetings?tab=history').includes('data-promises-failed'))

    win.innerWidth = 390
    const phone = html('/app/meetings?tab=history')
    check('rendered at 390px: two lines a meeting, no table, captured words for a screen reader only', phone.includes('data-history-list') && !phone.includes('data-history-table') && rowsIn(phone) === Math.min(PAGE_FIRST, held) && /<span class="sr-only">(Notes only|None|Uploaded|Zoom|Meet|Recorded[^<]*)<\/span>/.test(phone))
    const buttons = [...phone.matchAll(/<button [^>]*class="([^"]*)"/g)].map((m) => m[1])
    check('…every button is at least 44px under a finger', buttons.length > 0 && buttons.every((c) => /pointer-coarse:min-h-11|pointer-coarse:h-11/.test(c)), buttons.join(' / '))
  } finally {
    await vite.close()
  }
}

// ── Promises on screen: the decisions (phase 5) ─────────────────────────────
{
  check('words compare as the database does: case, spaces and end punctuation set aside', promiseWords('  Send the  Draft. ') === 'send the draft' && promiseWords('交作文。') === '交作文')
  const agreements = [
    { who: 'student' as const, what: 'Send the draft' },
    { who: 'parent' as const, what: 'Book the visit' },
    { who: 'counselor' as const, what: 'Share the list' },
  ]
  const own = promise('Send the draft', { id: 'own0', transcriptId: 'T-new', agreementIndex: 0 })
  const keptSame = promise('Book the visit.', { id: 'kept1', who: 'parent', transcriptId: 'T-old', agreementIndex: undefined, touchedAt: 'x' })
  const keptOther = promise('Call the school', { id: 'kept2', who: 'counselor', transcriptId: 'T-old', agreementIndex: undefined, touchedAt: 'x' })
  const m = promisesForAgreements(agreements, 'T-new', [keptOther, keptSame, own])
  check('each agreement finds its promise by transcript and index', m.lines[0]?.id === 'own0')
  check('…a promise kept from an earlier draft (no index) is matched by who and words (D10)', m.lines[1]?.id === 'kept1' && m.lines[2] === undefined)
  check('…and one that matches no line is listed as kept from an earlier draft', m.kept.map((p) => p.id).join() === 'kept2')
  check('…another person with the same words is not the same promise', promisesForAgreements([{ who: 'student', what: 'Book the visit' }], 'T-new', [keptSame]).lines[0] === undefined)
  check('…an index of another transcript is not this line', promisesForAgreements(agreements, 'T-other', [own]).lines[0] === undefined)

  const ME = 'me'
  const meetings = [
    { id: 'mine', counselorId: ME },
    { id: 'theirs', counselorId: 'colleague' },
    { id: 'unclaimed' },
  ]
  const students = new Set([STUDENT])
  const tasks: Record<string, { id: string; status: string; dueDate?: string }> = { 't-late': { id: 't-late', status: 'todo', dueDate: '2026-12-02' }, 't-done': { id: 't-done', status: 'done', dueDate: '2026-12-02' } }
  const taskOf = (id: string | undefined) => (id ? tasks[id] : undefined)
  const due = (what: string, extra: Partial<MeetingPromise>) => promise(what, { meetingId: 'mine', ...extra })
  const list = [
    due('soon', { id: 'soon', due: '2026-12-09' }),
    due('later', { id: 'later', due: '2026-12-20' }),
    due('old overdue', { id: 'old', due: '2026-11-20' }),
    due('new overdue', { id: 'new', due: '2026-12-04' }),
    due('no date', { id: 'nodate' }),
    due('linked late', { id: 'linked', taskId: 't-late', linkKind: 'manual' }),
    due('linked done', { id: 'linkdone', due: '2026-12-01', taskId: 't-done', linkKind: 'auto' }),
    due('done', { id: 'done', due: '2026-12-01', status: 'done', doneAt: 'x' }),
    due('dropped', { id: 'dropped', due: '2026-12-01', status: 'dropped' }),
    due('today', { id: 'today', due: TODAY }),
    due('edge', { id: 'edge', due: '2026-12-13' }),
    promise('colleague', { id: 'colleague', meetingId: 'theirs', due: '2026-12-01' }),
    promise('unclaimed', { id: 'unclaimed', meetingId: 'unclaimed', due: '2026-12-01' }),
    due('archived', { id: 'gone', studentId: 'student-gone', due: '2026-12-01' }),
  ]
  const shown = promisesDue(list, meetings, students, ME, taskOf, TODAY)
  check('Promises due this week: overdue first (oldest date first), then due today to 7 days ahead (soonest first)', shown.map((r) => r.promise.id).join() === 'old,linked,new,today,soon,edge', shown.map((r) => r.promise.id).join())
  check('…a linked promise is listed by its task’s date and leaves when its task is done', shown.find((r) => r.promise.id === 'linked')?.due === '2026-12-02' && !shown.some((r) => r.promise.id === 'linkdone'))
  check('…not one with no date, one further than 7 days, done or dropped', !shown.some((r) => ['nodate', 'later', 'done', 'dropped'].includes(r.promise.id)) && DUE_SOON_DAYS === 7)
  check('…only my own meetings’ promises: never a colleague’s, nor an unclaimed meeting’s, nor a student out of the caseload', !shown.some((r) => ['colleague', 'unclaimed', 'gone'].includes(r.promise.id)))
  check('…signed out: nothing', promisesDue(list, meetings, students, undefined, taskOf, TODAY).length === 0)
  check('…from the store: an archived student is left out, and nothing before promises can be read', todayPromisesDue({ meetings: meetings as never, tasks: [], students: [{ id: STUDENT, archived: true }] as never }, list, ME, TODAY).length === 0 && todayPromisesDue({ meetings: meetings as never, tasks: [], students: [{ id: STUDENT }] as never }, undefined, ME, TODAY).length === 0 && todayPromisesDue({ meetings: meetings as never, tasks: [], students: [{ id: STUDENT }] as never }, list, ME, TODAY).length > 0)

  check('Remind: a student’s or a parent’s promise with a date, its own or its task’s', canRemind({ who: 'student', due: '2026-12-09', status: 'open' }, undefined) && canRemind({ who: 'parent', taskId: 't-late', status: 'open' }, tasks['t-late']) && !canRemind({ who: 'student', status: 'open' }, undefined))
  check('…never for the counselor’s own or everyone’s, nor a dropped one', !canRemind({ who: 'counselor', due: '2026-12-09', status: 'open' }, undefined) && !canRemind({ who: 'other', due: '2026-12-09', status: 'open' }, undefined) && !canRemind({ who: 'student', due: '2026-12-09', status: 'dropped' }, undefined))
  const stand = promiseAsTask(promise('Send the scholarship form.', { id: 'pp', who: 'parent', parentId: 'parent-1', due: '2026-12-09' }))
  check('a promise with no task is reminded about as a task-shaped stand-in: its words, its parent, its date', stand?.title === 'Send the scholarship form' && stand.owner === 'parent' && stand.ownerParentId === 'parent-1' && stand.dueDate === '2026-12-09' && stand.status === 'todo' && stand.id === 'pp')
  check('…a parent not known by name goes to the family’s main contact; no stand-in without a date or for the counselor', promiseAsTask(promise('x', { who: 'parent', due: '2026-12-09' }), 'primary')?.ownerParentId === 'primary' && promiseAsTask(promise('x', { who: 'student' })) === undefined && promiseAsTask(promise('x', { who: 'counselor', due: '2026-12-09' })) === undefined)
  check('the words under a promise: date and state, or the drop reason', promiseCaption('overdue', '2026-12-01', undefined, (d) => d) === 'By 2026-12-01 · Overdue' && promiseCaption('open', undefined) === 'No date said · Open' && promiseCaption('dropped', '2026-12-01', 'Moved to summer') === 'Dropped: Moved to summer')
  const facts = promiseFacts(promise('x', { taskId: 't-late', linkKind: 'confirmed' }), { ...tasks['t-late'], title: 'Late task' }, TODAY)
  check('for the assistant: state, date, overdue and the linked task', facts.state === 'overdue' && facts.overdue && facts.due === '2026-12-02' && facts.task?.title === 'Late task' && facts.task.link === 'confirmed' && promiseFacts(promise('y', { status: 'dropped', droppedReason: 'r' }), undefined, TODAY).droppedReason === 'r')
}

// ── Promises on screen: the wiring (phase 5) ────────────────────────────────
{
  const read = (f: string) => readFileSync(f, 'utf8')
  const code = (f: string) => read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const rows = code('src/components/meeting/Promises.tsx')
  check('a promise row: Done or Reopen through the service, Remind, Open meeting, and More with Link to task…, Make a task, Unlink, Drop…', /markPromiseDone\(p\)/.test(rows) && /reopenPromise\(p\)/.test(rows) && />\s*Remind\s*</.test(rows) && />\s*Open meeting\s*</.test(rows) && ["'Link to task…'", "'Make a task'", "'Unlink from the task'", "'Drop…'"].every((w) => rows.includes(w)))
  check('…Today keeps to Done, Remind and Open meeting', /where === 'today'\s*\?\s*\[\]/.test(rows))
  check('…the suggestion line: “Looks like the task X.” Link · Not the same', rows.includes('Looks like the task “{suggestion.title}”.') && /linkPromise\(p\.id, suggestion\.id, 'confirmed'\)/.test(rows) && /markNotSame\(p\.id, suggestion\.id\)/.test(rows))
  check('…Link to task… links by hand, Make a task makes a linked task, Drop takes an optional reason of 200 characters', /linkPromise\(p\.id, chosen, 'manual'\)/.test(rows) && /makeTaskForPromise\(p, \{ title, dueDate \}\)/.test(rows) && /dropPromise\(p\.id, reason\)/.test(rows) && /maxLength=\{PROMISE_REASON_MAX\}/.test(rows))
  check('Remind opens the reminder composer, and nothing else: no send, no outbox, no queue', /<ReminderComposer student=\{student\} task=\{remindTask\} promiseId=/.test(rows) && !/sendMessage|queue_message|outbox|dispatch/i.test(rows))
  const composer = code('src/components/ReminderComposer.tsx')
  check('…the composer sends only on the counselor’s approval, and a promise stand-in names no task in the outbox', /taskId: promiseId \? undefined : task\.id/.test(composer) && /trigger: 'approved'/.test(composer))
  const today = code('src/screens/counselor/Today.tsx')
  const card = code('src/components/today/PromisesDue.tsx')
  check('Today: “Promises due this week” after Follow-ups, on a laptop and a phone, only for a firm with students', (today.match(/\{follow\}\s*\{promised\}/g) ?? []).length === 2 && /none \? \([\s\S]*\) : \([\s\S]*\{promised\}/.test(today))
  check('…hidden when empty and before promises can be read; my own meetings only', /const shown = rows\.length > 0/.test(card) && /if \(!shown\) return null/.test(card) && /ready \? promisesDue\(data, Object\.values\(byId\), me\)/.test(card) && /where="today"/.test(card))
  const tab = code('src/screens/counselor/student/MeetingTimeline.tsx')
  check('the student’s Meetings tab: open promises at the top, every action', /data-open-promises[\s\S]*title="Open promises"[\s\S]*where="student"/.test(tab) && tab.indexOf('data-open-promises') < tab.indexOf('<MeetingCard') && /<MeetingTimeline /.test(code('src/screens/counselor/student/MeetingsTab.tsx')))
  check('…and History’s ?meeting= still opens and brings the meeting into view', /params\.get\('meeting'\)/.test(tab) && /data-meeting-card=\{m\.id\}/.test(tab) && /scrollIntoView/.test(tab))
  const agreed = code('src/components/meeting/WhatWasAgreed.tsx')
  check('What was agreed: each line with its promise (state, link, actions), kept ones listed, as before without promises', /promisesForAgreements\(items, t\?\.id, ofMeeting\)/.test(agreed) && /<PromiseRow key=\{p\.id\} promise=\{p\} student=\{student\} where="meeting"/.test(agreed) && agreed.includes('Kept from an earlier draft') && agreed.includes("'Still open'"))
  const brief = code('src/components/meeting/BriefCard.tsx')
  check('the brief: “Last time you agreed” with each promise’s state', /PROMISE_STATE_LABEL\[a\.promise\]/.test(brief) && /promisesForAgreements\(/.test(brief))
  const serverBrief = code('server/agent/brief.ts')
  check('prepare_meeting_brief reads promises as the counselor, inside the firm', /ctx\.user\.from\('meeting_promises'\)\.select\(PROMISE_COLUMNS\)\.eq\('firm_id', ctx\.firmId\)/.test(serverBrief))
  const tools = code('server/agent/transcriptTools.ts')
  check('list_meeting_agreements reads promises as the counselor, inside the firm, and writes nothing', /ctx\.user\.from\('meeting_promises'\)\.select\(PROMISE_COLUMNS\)\.eq\('firm_id', ctx\.firmId\)/.test(tools) && !/\.(insert|update|upsert|delete|rpc)\(/.test(tools))
  const access = read('docs/access.json')
  check('docs/access.json says the assistant reads promises, read only', /list_meeting_agreements and prepare_meeting_brief also read meeting_promises/.test(access))
}

// ── Promises rendered with the invented seed (phase 5) ──────────────────────
{
  const win = { innerWidth: 1280, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} }
  ;(globalThis as { window?: unknown }).window ??= win
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router-dom')
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const { PromisesDueCard } = (await vite.ssrLoadModule('/src/components/today/PromisesDue.tsx')) as typeof import('../src/components/today/PromisesDue')
    const { PromiseList } = (await vite.ssrLoadModule('/src/components/meeting/Promises.tsx')) as typeof import('../src/components/meeting/Promises')
    const { useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
    const { useMeetingPromises } = (await vite.ssrLoadModule('/src/services/meetingPromises.ts')) as typeof import('../src/services/meetingPromises')
    const { todayISO, addDays } = (await vite.ssrLoadModule('/src/lib/dates.ts')) as typeof import('../src/lib/dates')
    const { buildSeed } = (await vite.ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
    const seed = buildSeed()
    const ME = 'member-me'
    const day = todayISO()
    const held = seed.meetings.find((m) => m.status === 'completed')!
    const student = seed.students.find((s) => s.id === held.studentId)!
    const meetings = seed.meetings.map((m) => (m.id === held.id ? { ...m, counselorId: ME } : m))
    const notice = { id: 'tl-notice', sentAt: `${addDays(todayISO(), -11)}T15:00:00Z`, studentId: student.id, toKind: 'student', toName: student.firstName, channel: 'email', language: 'en', kind: 'meeting_notice', body: 'See you then.', trigger: 'approved', status: 'sent', sendAfter: `${addDays(todayISO(), -11)}T15:00:10Z`, meetingId: 'tl-0' } as OutboxMessage
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings, outbox: [...seed.outbox, notice] }, account: { status: 'ready', userId: ME, email: 'me@example.invalid', firmId: 'firm', role: 'counselor' } })
    const put = (list: MeetingPromise[], ready = true) => Object.assign(useMeetingPromises.getInitialState(), { loaded: ready, available: ready, failed: false, byId: Object.fromEntries(list.map((p) => [p.id, p])) })
    const mk = (id: string, what: string, extra: Partial<MeetingPromise>) => promise(what, { id, studentId: student.id, meetingId: held.id, ...extra })
    const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/app'] }, el))

    put([mk('r-soon', 'Send the activity list', { due: addDays(day, 3) }), mk('r-late', 'Upload the transcript', { due: addDays(day, -4) }), mk('r-me', 'Share the scholarship list', { who: 'counselor', due: addDays(day, 1) })])
    const card = html(createElement(PromisesDueCard))
    const ids = [...card.matchAll(/data-promise="([^"]+)"/g)].map((x) => x[1])
    check('rendered Today: “Promises due this week”, overdue first, the student named on each line', card.includes('Promises due this week') && ids.join() === 'r-late,r-me,r-soon' && card.includes(`${student.firstName} ${student.lastName} · `), ids.join())
    check('…overdue in the alert colour with its word, and a count of overdue', /text-bad font-semibold">By [^<]+ · Overdue</.test(card) && /<span class="text-bad">1 overdue<\/span>/.test(card))
    check('…Done and Open meeting on each, Remind only for the student’s or a parent’s, and no More menu', (card.match(/>Done</g) ?? []).length === 3 && (card.match(/>Open meeting</g) ?? []).length === 3 && (card.match(/>Remind</g) ?? []).length === 2 && !card.includes('More for:'))
    check('…Open meeting goes to the meeting on the student’s Meetings tab', card.includes(`href="/app/students/${student.id}?tab=meetings&amp;meeting=${held.id}"`))
    put([mk('r-far', 'Later', { due: addDays(day, 20) }), mk('r-done', 'Done one', { due: addDays(day, -1), status: 'done', doneAt: 'x' })])
    check('rendered Today: hidden when nothing is due this week', html(createElement(PromisesDueCard)) === '')
    put([mk('r-late', 'Upload the transcript', { due: addDays(day, -4) })], false)
    check('…and before promises can be read', html(createElement(PromisesDueCard)) === '')
    put([mk('r-late', 'Upload the transcript', { due: addDays(day, -4) })])
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings: seed.meetings } })
    check('…and for a meeting that is not mine', html(createElement(PromisesDueCard)) === '')
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings } })

    const theirTask = seed.tasks.find((t) => t.studentId === student.id && t.status !== 'done' && t.owner === 'student')
    const list = [mk('s-open', theirTask ? theirTask.title : 'Upload the transcript', { due: theirTask?.dueDate }), mk('s-parent', 'Book the campus visit', { who: 'parent', due: addDays(day, 2) })]
    put(list)
    const tab = html(createElement(PromiseList, { promises: list, student: () => student, where: 'student', label: 'Open promises' }))
    check('rendered on the student’s tab: More (Link to task…, Make a task, Drop…) on each row', (tab.match(/aria-label="More for: /g) ?? []).length === 2)
    check('…a promise that looks like an existing task offers “Looks like the task X. Link · Not the same”', theirTask !== undefined && (tab.includes('data-promise-suggestion') && tab.includes(`Looks like the task “${theirTask.title.replace(/&/g, '&amp;')}”.`) && tab.includes('>Not the same<')))
    const buttons = [...tab.matchAll(/<button [^>]*class="([^"]*)"/g)].map((x) => x[1])
    const big = /pointer-coarse:min-h-11|pointer-coarse:h-11|(^| )control( |$)/
    check('…every button is at least 44px under a finger', buttons.length > 0 && buttons.every((c) => big.test(c)), buttons.filter((c) => !big.test(c)).join(' / '))
    put([], false)
  } finally {
    await vite.close()
  }
}

// ── The student timeline (phase 6) ──────────────────────────────────────────
{
  // Local times, as the browser counts them (meetingStartMs reads the device's clock).
  const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`).toISOString()
  const S = 'student-ines'
  const base = `/app/students/${S}`
  const ines = { id: S, firstName: 'Ines', lastName: 'Varga', parents: [{ id: 'par-1', name: 'Marta Varga' }] } as unknown as TimelineInputs['student']
  const meeting = (id: string, date: string, time: string, durationMin: number, extra: Partial<Meeting> = {}): Meeting => ({ id, studentId: S, title: `Talk ${id}`, date, time, durationMin, status: 'completed', ...extra })
  const A = meeting('m-a', '2026-11-10', '16:00', 60, { recap: { summary: 'We chose the eight colleges for the list.', nextSteps: [], review: 'approved' }, ai: { notes: ['NOTE-SECRET counselor only'] } as unknown as MeetingAI, transcript: 'TRANSCRIPT-SECRET words said' })
  const B = meeting('m-b', '2026-11-24', '16:00', 45, { recap: { summary: 'DRAFT-RECAP not approved yet.', nextSteps: [], review: 'pending' } })
  const C = meeting('m-c', '2026-12-01', '10:00', 30, { counselorId: 'member-me' })
  const later = meeting('m-later', '2026-12-10', '10:00', 30, { status: 'scheduled' })
  const others = meeting('m-other', '2026-11-20', '10:00', 30, { studentId: 'student-other' })
  const meetings = [A, C, later, others, B]
  const held = heldMeetings(meetings, S)
  check('the timeline: this student’s held meetings, newest first (no scheduled one, no other student’s)', held.map((m) => m.id).join() === 'm-c,m-b,m-a')
  const NOW = Date.parse(at('2026-12-06', '12:00'))
  const gAB = gapAfter(A, B, NOW)
  const gBC = gapAfter(B, C, NOW)
  const gC = gapAfter(C, undefined, NOW)

  const tk = (id: string, extra: Partial<Task>): Task => ({ id, studentId: S, title: id, category: 'planning', owner: 'student', dueDate: '2026-12-20', status: 'todo', createdOn: '2026-11-01', source: 'counselor', attachments: [], ...extra })
  const empty: TimelineInputs = { student: ines, tasks: [], colleges: [], collegeListDrafts: [], documents: [], outbox: [], activity: [], versions: [] }
  const only = (g: typeof gAB, extra: Partial<TimelineInputs>) => betweenMeetings(g, { ...empty, ...extra })
  const texts = (g: typeof gAB, extra: Partial<TimelineInputs>) => only(g, extra).map((c) => `${c.kind}|${c.text}|${c.to}`)

  // Tasks done: by day, from the older meeting's day up to (not including) the newer one's.
  const done = [
    tk('Sent the activity list', { status: 'done', completedOn: '2026-11-15', completedBy: 'student' }),
    tk('Done on B’s day', { status: 'done', completedOn: '2026-11-24', completedBy: 'parent' }),
    tk('Done on A’s day', { status: 'done', completedOn: '2026-11-10', completedBy: 'counselor' }),
    tk('Done before A', { status: 'done', completedOn: '2026-11-09' }),
    tk('Another student’s', { studentId: 'student-other', status: 'done', completedOn: '2026-11-15' }),
  ]
  check('between meetings: a task done, with who did it, linking to the student’s tasks', texts(gAB, { tasks: done }).join(';') === `task_done|Done on A’s day (by a counselor)|${base}?tab=overview;task_done|Sent the activity list (by the student)|${base}?tab=overview`, texts(gAB, { tasks: done }).join(';'))
  check('…a day-only change on the newer meeting’s day belongs to the next stretch; before the first meeting, to none', texts(gBC, { tasks: done }).join(';') === `task_done|Done on B’s day (by a parent)|${base}?tab=overview` && !texts(gAB, { tasks: done }).some((t) => t.includes('before A')))
  const added = [tk('Book the SAT', { createdOn: '2026-11-12' }), tk('From A itself', { createdOn: '2026-11-12', meetingId: 'm-a', source: 'ai_meeting' }), tk('From B, on B’s day', { createdOn: '2026-11-24', meetingId: 'm-b', source: 'ai_meeting' }), tk('Added on B’s day', { createdOn: '2026-11-24' })]
  check('between meetings: a task added; one made from the older meeting is on its card, not here', texts(gAB, { tasks: added }).join(';') === `task_added|Book the SAT|${base}?tab=overview` && texts(gBC, { tasks: added }).join(';') === `task_added|Added on B’s day|${base}?tab=overview`)
  const many = Array.from({ length: PER_KIND_MAX + 2 }, (_, i) => tk(`Task ${i}`, { createdOn: '2026-11-13' }))
  const capped = only(gAB, { tasks: many })
  check(`…at most ${PER_KIND_MAX} lines of a kind, then “and N more”`, capped.length === PER_KIND_MAX + 1 && capped[PER_KIND_MAX].text === 'and 2 more')

  // Things with a time: from the older meeting's end up to the newer one's start.
  const college = (id: string, name: string, addedAt: string | undefined, studentId = S): CollegeApp => ({ id, studentId, name, status: 'considering', fit: 'Target', addedAt })
  const colleges = [college('c1', 'Northfield College', at('2026-11-10', '16:30')), college('c2', 'Lakeshore University', at('2026-11-10', '17:00')), college('c3', 'Pinecrest College', at('2026-11-24', '15:59')), college('c4', 'Harbor Tech', at('2026-11-24', '16:00')), college('c5', 'Old row', undefined), college('c6', 'Elsewhere', at('2026-11-15', '10:00'), 'student-other')]
  check('between meetings: colleges added, from the end of the older meeting to the start of the newer one', texts(gAB, { colleges }).join(';') === `college|Added Lakeshore University, Pinecrest College|${base}?tab=overview`, texts(gAB, { colleges }).join(';'))
  check('…added during a meeting counts for neither stretch; a row with no added time for none', !texts(gAB, { colleges }).join().includes('Northfield') && !texts(gBC, { colleges }).join().includes('Northfield') && !texts(gBC, { colleges }).join().includes('Harbor') && !JSON.stringify(only(gC, { colleges })).includes('Old row'))
  const drafts = [{ id: 'd1', studentId: S, status: 'approved', approvedAt: at('2026-11-20', '09:00'), createdAt: at('2026-11-19', '09:00'), preferences: {} }, { id: 'd2', studentId: S, status: 'discarded', createdAt: at('2026-11-20', '09:00'), preferences: {} }] as unknown as CollegeListDraft[]
  check('…an approved college list draft; a discarded one is not a change', texts(gAB, { collegeListDrafts: drafts }).join(';') === `college|Approved a college list draft|${base}?tab=overview`)

  const essay = { id: 'doc-why', studentId: S, name: 'Why Northfield', kind: 'essay', category: 'application', addedOn: '2026-11-01', addedBy: 'counselor' } as StudentDocument
  const v = (documentId: string, source: VersionStamp['source'], when: string): VersionStamp => ({ documentId, studentId: S, source, createdAt: when })
  const versions = [v('doc-why', 'student', at('2026-11-12', '20:00')), v('doc-why', 'student', at('2026-11-13', '20:00')), v('doc-why', 'counselor', at('2026-11-14', '09:00')), v('doc-hidden', 'student', at('2026-11-14', '09:00'))]
  check('between meetings: essay versions saved, by whom, linking to the essay', texts(gAB, { documents: [essay], versions }).join(';') === `essay|“Why Northfield”: 3 versions saved (student 2, counselor 1)|${base}/essays/doc-why`, texts(gAB, { documents: [essay], versions }).join(';'))
  check('…an essay the reader’s documents do not hold (a folder they cannot open) is never named', !JSON.stringify(only(gAB, { documents: [essay], versions })).includes('doc-hidden'))

  const act = (id: string, text: string, when: string, actor: ActivityEvent['actor'] = 'counselor'): ActivityEvent => ({ id, at: when, studentId: S, actor, text })
  const activity = [act('a1', 'Ines updated the profile: GPA, SAT', at('2026-11-12', '10:00'), 'student'), act('a2', 'Profile updated: Majors → Marine biology 1580', at('2026-11-13', '10:00')), act('a3', 'Approved profile change from the assistant: testing', at('2026-11-14', '10:00')), act('a4', 'Sam approved a new task: Book the SAT', at('2026-11-14', '11:00')), act('a1', 'Ines updated the profile: GPA, SAT', at('2026-11-12', '10:00'), 'student'), act('a5', 'Ines updated the profile: new activity “Robotics club”', at('2026-11-15', '10:00'), 'student')]
  const profile = texts(gAB, { activity })
  check('between meetings: profile fields changed, the field names only, each line once', profile.join(';') === [`profile|GPA, SAT (by the student)|${base}?tab=profile`, `profile|Majors|${base}?tab=profile`, `profile|Testing|${base}?tab=profile`, `profile|Activities (by the student)|${base}?tab=profile`].join(';'), profile.join(';'))
  check('…never the value that was set, and not other activity lines', !profile.join().includes('Marine') && !profile.join().includes('1580') && !profile.join().includes('Robotics') && !profile.join().includes('approved a new task') && profileFields('Sam logged the meeting') === undefined)

  const msg = (id: string, extra: Partial<OutboxMessage>): OutboxMessage => ({ id, sentAt: at('2026-11-18', '09:00'), studentId: S, toKind: 'parent', toName: 'Marta Varga', channel: 'email', language: 'en', kind: 'meeting_recap', body: 'BODY-SECRET message words', trigger: 'approved', status: 'sent', sendAfter: at('2026-11-18', '09:00'), ...extra })
  const outbox = [msg('o1', {}), msg('o2', { status: 'queued' }), msg('o3', { status: 'cancelled' }), msg('o4', { kind: 'invoice' }), msg('o5', { kind: 'billing_note' }), msg('o6', { studentId: 'student-other' }), msg('o7', { kind: 'reminder_late', toKind: 'student', toName: 'Ines Varga', channel: 'text', taskId: 't1' })]
  const sent = texts(gAB, { outbox })
  check('between meetings: messages sent, kind, to whom and how, linking to the message', sent.join(';') === `message|Meeting recap to Marta Varga (Email)|/app/messages?message=o1;message|Reminder: late to Ines Varga (Text)|/app/messages?message=o7`, sent.join(';'))
  check('…not waiting or cancelled ones, not billing’s, never the words of a message', !sent.join().match(/o2|o3|o4|o5|o6/) && !JSON.stringify(only(gAB, { outbox })).includes('BODY-SECRET'))

  const all: TimelineInputs = { ...empty, tasks: [...done, ...added], colleges, collegeListDrafts: drafts, documents: [essay], versions, activity, outbox }
  check('an empty stretch has no lines and says so', betweenMeetings(gapAfter(B, C, NOW), { ...empty, tasks: [tk('far', { createdOn: '2025-01-01' })] }).length === 0 && nothingBetween(gBC) === 'Nothing recorded between these meetings.' && nothingBetween(gC) === 'Nothing recorded since this meeting.')
  const since = betweenMeetings(gC, { ...empty, tasks: [tk('Since C', { createdOn: '2026-12-03' })], outbox: [msg('o9', { sentAt: at('2026-12-01', '10:15') })] })
  check('above the newest: everything since it ended, up to now', since.map((c) => c.text).join() === 'Since C' && gC.toDate === undefined)
  check('the kinds come in one order: done, added, college list, essays, profile, messages', [...new Set(betweenMeetings(gAB, all).map((c) => c.kind))].join() === 'task_done,task_added,college,essay,profile,message')

  // Cards.
  check('a card’s recap: the approved one; else the draft, marked as a draft; the English one for the counselor; none without one', recapOf(A)?.draft === false && recapOf(B)?.draft === true && recapOf(C) === undefined && recapOf({ recap: { summary: '我们选了学校', summaryEn: 'We chose schools', nextSteps: [], review: 'approved' } })?.text === 'We chose schools')
  check('who held it: you, a colleague by name, or nothing', heldBy(C, 'member-me', {}) === 'You' && heldBy(C, 'someone', { 'member-me': 'Sam Okafor' }) === 'Sam Okafor' && heldBy(A, 'member-me', {}) === undefined)
  check('the tasks made from it', tasksFromText([tk('x', { meetingId: 'm-a', status: 'done' }), tk('y', { meetingId: 'm-a' })], 'm-a') === '1 of 2 tasks from it done' && tasksFromText([], 'm-a') === undefined)
  const pr = (id: string, extra: Partial<MeetingPromise>) => promise(`P ${id}`, { id, studentId: S, meetingId: 'm-a', ...extra })
  check('a card’s promises, in the order they were said', promisesOfMeeting([pr('p2', { atSeconds: 90 }), pr('p1', { atSeconds: 30 }), pr('px', { meetingId: 'm-b' })], 'm-a').map((p) => p.id).join() === 'p1,p2')

  // The summary.
  const promisesList = [
    pr('s1', { what: 'Send the activity list', due: '2026-11-20', status: 'done', atSeconds: 10 }),
    pr('s2', { who: 'parent', parentId: 'par-1', what: 'Book the campus visit', due: '2026-11-30', atSeconds: 20 }),
    pr('s3', { who: 'counselor', what: 'Share the scholarship list', atSeconds: 30 }),
    pr('s4', { what: 'Retake the SAT', status: 'dropped', droppedReason: 'DROP-SECRET family reason', atSeconds: 40 }),
  ]
  const text = timelineSummary(meetings, promisesList, all, '2026-12-06', NOW)
  check('the summary: the student’s name, the day, “Review before sharing.”', text.startsWith(`Ines Varga: meetings summary, ${summaryDay('2026-12-06')}\nReview before sharing.`) && summaryDay('2026-12-06') === 'Dec 6, 2026')
  check('…every held meeting, newest first, with its day, name and length', text.indexOf('Dec 1, 2026: Talk m-c (30 min)') > 0 && text.indexOf('Dec 1, 2026: Talk m-c') < text.indexOf('Nov 24, 2026: Talk m-b (45 min)') && text.indexOf('Nov 24, 2026') < text.indexOf('Nov 10, 2026: Talk m-a (60 min)') && !text.includes('m-later') && !text.includes('m-other'))
  check('…the approved recap; a draft is left out', text.includes('  Recap: We chose the eight colleges for the list.') && !text.includes('DRAFT-RECAP'))
  check('…what was agreed with how each stands (the counselor named as such)', ['  - Ines: Send the activity list, by Nov 20, 2026 (Done)', '  - Marta Varga: Book the campus visit, by Nov 30, 2026 (Overdue)', '  - The counselor: Share the scholarship list (Open)', '  - Ines: Retake the SAT (Dropped)'].every((l) => text.includes(l)))
  check('…what changed after each meeting, with the same lines as the strips', text.includes('  After it, before the next meeting:\n  - Task done: Done on A’s day (by a counselor)') && text.includes('  - Essay: “Why Northfield”: 3 versions saved (student 2, counselor 1)') && /Since then:\n {2}- Nothing recorded\./.test(text))
  check('…never the counselor’s notes, transcript words, a drop reason, message text or a profile value', !/NOTE-SECRET|TRANSCRIPT-SECRET|DROP-SECRET|BODY-SECRET|Marine|1580|Robotics/.test(text))
  check('…without readable promises, no “Agreed” part; with no meetings, it says so', !timelineSummary(meetings, undefined, all, '2026-12-06', NOW).includes('Agreed:') && timelineSummary([], promisesList, all, '2026-12-06', NOW).endsWith('No meetings held yet.'))

  // The wiring.
  const read = (f: string) => readFileSync(f, 'utf8')
  const code = (f: string) => read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const screen = code('src/screens/counselor/student/MeetingTimeline.tsx')
  check('the timeline: 5 cards, then More adds 20; a meeting asked for further down is drawn', /useState\(PAGE_FIRST\)/.test(screen) && /setShown\(shown \+ PAGE_MORE\)/.test(screen) && /held\.slice\(0, shown\)/.test(screen))
  check('…a strip above the newest and between each pair of cards drawn', /<Between gap=\{gapAfter\(held\[0\], undefined, nowMs\)\}/.test(screen) && /i \+ 1 < visible\.length && <Between gap=\{gapAfter\(held\[i \+ 1\], m, nowMs\)\}/.test(screen))
  check('…each card: data-meeting-card, its recap marked Draft when not approved, its promises through PromiseList', /data-meeting-card=\{m\.id\}/.test(screen) && /recap\.draft && <span[^>]*>Draft<\/span>/.test(screen) && /<PromiseList promises=\{promises\}[\s\S]{0,80}where="meeting"/.test(screen))
  check('…the summary opens in a dialog from the screen’s own data', /timelineSummary\(held, promisesReady \? studentPromises : undefined, inputs, today, nowMs\)/.test(screen) && /<TimelineSummary /.test(screen))
  const dialog = code('src/components/meeting/TimelineSummary.tsx')
  check('the summary dialog: read-only text, Copy, “Review before sharing”, nothing sent', /readOnly/.test(dialog) && />\s*Copy\s*</.test(dialog) && /Review before sharing\./.test(dialog) && /clipboard\.writeText\(text\)/.test(dialog))
  const timelineFiles = ['src/lib/meetingTimeline.ts', 'src/screens/counselor/student/MeetingTimeline.tsx', 'src/components/meeting/TimelineSummary.tsx', 'src/services/timelineReads.ts']
  const asking = timelineFiles.filter((f) => /\/api\/(ai|agent)|anthropic|services\/ai|sendMessage|queue_message|dispatch|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|fetch\(/i.test(code(f)))
  check('no model is asked and nothing is written or sent by the timeline or the summary', asking.length === 0, asking.join())
  const reads = code('src/services/timelineReads.ts')
  check('the timeline reads, as the signed-in member, the student’s activity lines and version stamps, never an essay’s text', /from\('activity'\)\.select\('\*'\)\.eq\('firm_id', firmId\)\.eq\('student_id', studentId\)/.test(reads) && /from\('essay_versions'\)\.select\('document_id, student_id, source, created_at'\)/.test(reads) && !/body/.test(reads.replace(/[^\n]*from\('activity'\)[^\n]*/, '')))
  check('nothing private to another counselor: no profiles, personal calendars, message drafts or billing', !/counselor_profiles|counselorProfile|messageDrafts|message_drafts|google_calendar|billing/i.test(code('src/lib/meetingTimeline.ts').replace(/BILLING_KINDS[^\n]*/g, '').replace(/'invoice', 'billing_note'/, '')))
}

// ── The timeline rendered with the invented seed (phase 6) ──────────────────
{
  const win = { innerWidth: 1280, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} }
  ;(globalThis as { window?: unknown }).window ??= win
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router-dom')
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const { MeetingTimeline } = (await vite.ssrLoadModule('/src/screens/counselor/student/MeetingTimeline.tsx')) as typeof import('../src/screens/counselor/student/MeetingTimeline')
    const { useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
    const { useMeetingPromises } = (await vite.ssrLoadModule('/src/services/meetingPromises.ts')) as typeof import('../src/services/meetingPromises')
    const { buildSeed } = (await vite.ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
    const { todayISO, addDays } = (await vite.ssrLoadModule('/src/lib/dates.ts')) as typeof import('../src/lib/dates')
    const seed = buildSeed()
    const first = seed.meetings.find((m) => m.status === 'completed')!
    const student = seed.students.find((s) => s.id === first.studentId)!
    // Eight held meetings for this student, a week apart, so More shows.
    const extra = Array.from({ length: 8 }, (_, i): Meeting => ({ id: `tl-${i}`, studentId: student.id, title: `Check-in ${i}`, date: addDays(todayISO(), -10 - i * 7), time: '15:00', durationMin: 40, status: 'completed' }))
    const meetings = [...seed.meetings.filter((m) => m.studentId !== student.id), ...extra]
    const notice = { id: 'tl-notice', sentAt: `${addDays(todayISO(), -11)}T15:00:00Z`, studentId: student.id, toKind: 'student', toName: student.firstName, channel: 'email', language: 'en', kind: 'meeting_notice', body: 'See you then.', trigger: 'approved', status: 'sent', sendAfter: `${addDays(todayISO(), -11)}T15:00:10Z`, meetingId: 'tl-0' } as OutboxMessage
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings, outbox: [...seed.outbox, notice] }, account: { status: 'ready', userId: 'member-me', email: 'me@example.invalid', firmId: 'firm', role: 'counselor' } })
    const open = promise('Upload the transcript', { id: 'tl-p', studentId: student.id, meetingId: 'tl-1', due: addDays(todayISO(), -2) })
    Object.assign(useMeetingPromises.getInitialState(), { loaded: true, available: true, failed: false, byId: { 'tl-p': open } })
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/app/students/${student.id}?tab=meetings`] }, createElement(MeetingTimeline, { student, held: () => null, onLog() {}, onSchedule() {}, canSchedule: true })))
    const cards = [...html.matchAll(/data-meeting-card="([^"]+)"/g)].map((x) => x[1])
    check('rendered timeline: open promises first, then 5 cards newest first, then More', html.indexOf('data-open-promises') >= 0 && html.indexOf('data-open-promises') < html.indexOf('data-meeting-card') && cards.join() === 'tl-0,tl-1,tl-2,tl-3,tl-4' && html.includes('More (3 older)'), cards.join())
    const strips = [...html.matchAll(/data-between="([^"]+)"/g)].map((x) => x[1])
    check('…a strip above the newest and one between each pair shown', strips.join() === 'tl-0,tl-1,tl-2,tl-3,tl-4' && html.includes('Since the last meeting') && html.includes('Between meetings') && /data-change="task_(done|added)"/.test(html), [html.includes('Since the last meeting'), html.includes('Between meetings'), /data-change="task_(done|added)"/.test(html)].join())
    check('…the card for tl-1 lists its promise, the overdue one in the alert colour', /^data-meeting-card="tl-1"[^]*?data-promise="tl-p" data-promise-state="overdue"[^]*?text-bad/.test(html.slice(html.indexOf('data-meeting-card="tl-1"'), html.indexOf('data-meeting-card="tl-2"'))) && html.includes('No recap.'))
    const newest = html.slice(html.indexOf('data-meeting-card="tl-0"'), html.indexOf('data-meeting-card="tl-1"'))
    check('…the opened newest card says what was sent from it, linking to the message in Messages', newest.includes('data-sent-from-meeting') && newest.includes('Sent from this meeting') && newest.includes('href="/app/messages?message=tl-notice"') && newest.includes(`Meeting notice to ${student.firstName} (Email)`) && !newest.includes('See you then.'))
    check('…the summary button is there, and no summary is built until it is pressed', html.includes('Summary for a handover or a parent question') && !html.includes('data-timeline-summary'))
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings: seed.meetings.filter((m) => m.studentId !== student.id) } })
    Object.assign(useMeetingPromises.getInitialState(), { loaded: true, available: true, failed: false, byId: {} })
    const none = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/app'] }, createElement(MeetingTimeline, { student, held: () => null, onLog() {}, onSchedule() {}, canSchedule: true })))
    check('…with no meetings: “No meetings yet.”, Log a meeting and Schedule, no strip, no summary', none.includes('No meetings yet.') && none.includes('>Log a meeting<') && none.includes('>Schedule<') && !none.includes('data-between') && !none.includes('Summary for'))
    Object.assign(useStore.getInitialState(), { data: { ...seed, meetings } })
    Object.assign(useMeetingPromises.getInitialState(), { loaded: true, available: true, failed: true, byId: { 'tl-p': open } })
    const failedTl = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/app/students/${student.id}?tab=meetings`] }, createElement(MeetingTimeline, { student, held: () => null, onLog() {}, onSchedule() {}, canSchedule: true })))
    check('rendered timeline when promises could not be read: a line says so, no open promises, the cards still drawn', failedTl.includes('data-promises-failed') && !failedTl.includes('data-open-promises') && (failedTl.match(/data-meeting-card=/g) ?? []).length === 5)
    Object.assign(useMeetingPromises.getInitialState(), { loaded: false, available: false, failed: false, byId: {} })
  } finally {
    await vite.close()
  }
}

// ── Light and dark, and the opened meeting (phase 7) ─────────────────────────
{
  const files = ['src/screens/counselor/meetings/History.tsx', 'src/components/meeting/Promises.tsx', 'src/components/today/PromisesDue.tsx', 'src/screens/counselor/student/MeetingTimeline.tsx', 'src/components/meeting/TimelineSummary.tsx', 'src/components/meeting/MeetingReport.tsx', 'src/lib/promiseView.ts']
  const fixed = files.filter((f) => /#[0-9a-fA-F]{3,8}\b|(?:text|bg|border)-\[(?!\d)|rgb\(|(?:text|bg|border)-(?:red|green|blue|gray|slate|zinc|amber|yellow|white|black)\b/.test(readFileSync(f, 'utf8')))
  check('the new screens use the theme’s colour names only, so light and dark are both covered by check-contrast', fixed.length === 0, fixed.join())
  const report = readFileSync('src/components/meeting/MeetingReport.tsx', 'utf8')
  check('the opened meeting (MeetingReport) shows its transcript line, what was agreed, tasks, parent updates, the recap and “Sent from this meeting”', ['<TranscriptLine', '<WhatWasAgreed', 'Tasks', 'Parent update', 'Recap for', 'Sent from this meeting', 'sentFromMeeting(data, meeting)'].every((w) => report.includes(w)))
}

// ── Counselors only ──────────────────────────────────────────────────────────
{
  const service = readFileSync('src/services/meetingPromises.ts', 'utf8')
  check('the browser writes promises only through the database’s functions, never the table', !/from\('meeting_promises'\)\s*\.(insert|update|upsert|delete)/.test(service) && /rpc\('set_promise_status'/.test(service) && /rpc\('link_promise'/.test(service) && /rpc\('unlink_promise'/.test(service))
  check('automatic links wait for the store’s writes (the task must exist first)', /whenSaved\(\)[\s\S]{0,200}autoLinks\(/.test(service))
  const transcripts = readFileSync('src/services/transcripts.ts', 'utf8')
  check('promises are read with the transcripts and after a drafting run is shown', /watchPromises\(\)/.test(transcripts) && /reload\(true\)\.then\(\(\) => refreshPromises\(\)\)/.test(transcripts))
  const device = readFileSync('src/lib/deviceData.ts', 'utf8')
  const own = (dir: string) => {
    try {
      return readdirSync(dir, { recursive: true }).map((f) => `${dir}/${f}`).filter((f) => /\.tsx?$/.test(f))
    } catch {
      return []
    }
  }
  const PROMISE_TOUCH = /meeting_promises|meetingPromises|promiseView|meeting\/Promises|PromisesDue|promisesForAgreements|list_meeting_agreements|meetingTimeline|MeetingTimeline|timelineReads|TimelineSummary/
  const familySide = [...own('src/screens/student'), ...own('src/components/student'), 'src/lib/reminders.ts', 'src/lib/facts.ts', 'src/lib/templateUse.ts', 'src/lib/reminderEdits.ts', 'shared/templates.ts', 'api/student.ts', 'server/studentLink.ts', ...own('server/student')]
  const touching = familySide.filter((f) => PROMISE_TOUCH.test(readFileSync(f, 'utf8')))
  check('promises and the timeline stay counselors’: the student page, /me, the student link and the family-message builders never read them', familySide.length > 10 && touching.length === 0, touching.join())
  check('"Not the same" is personal device data, cleared on sign-out', /key: 'platinum\.promises\.notSame\.', prefix: true, storage: 'local',[^\n]*personal: true/.test(device))
}

// ── Activity lines from a claim or a promise change (written by the database) ─
{
  const members = { 'user-dana': 'Dana Whitlock', 'user-avery': 'Avery Stone' }
  const ctx = { counselorName: 'Avery Stone', counselorFirstName: 'Avery', members }
  const stored = [
    'Dana claimed the meeting with Ava Chen on Dec 1, 2026.',
    'Dana marked a promise done for Ava Chen: “Write the second supplemental essay about the robotics team…”.',
    'Dana reopened a promise for Ava Chen: “Send the essay draft”.',
    'Dana dropped a promise for Ava Chen: “Send the essay draft”.',
    'Dana linked a promise for Ava Chen to the task “Send the essay draft to Ms. Rivera”: “Send the essay draft”.',
    'Dana unlinked a promise for Ava Chen from its task: “Send the essay draft”.',
  ]
  check('Activity shows each claim and promise line as the database wrote it, under the member who did it', stored.every((text) => activityLine({ actor: 'counselor', text, studentId: 's1', at: '2026-12-06T16:00:00Z', actorUser: 'user-dana' }, ctx) === text))
  const sql = readFileSync('supabase/migrations/20261215000025_meeting_promises.sql', 'utf8')
  check('the lines quote at most a promise’s first 60 characters and never a drop reason', /left\(btrim\(p_what\), 60\)/.test(sql) && !/meeting_line_\([^;]*reason/.test(sql))
}

console.log(failed === 0 ? `\nAll ${count} meeting history checks passed.` : `\n${failed} of ${count} meeting history checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
