// Offline checks for meeting history and promises (docs/meetings/PLAN.md).
// Phase 3: what the browser and the server compute about a promise, with no
// database: the same moment of a drafting run and the automatic links,
// suggestions and "Not the same", status both ways (task done, reopened,
// overdue; Done and Reopen on a promise), drop and unlink as shown, a deleted
// task, Make a task, counts and paging. The database's part (creation in
// save_transcript_drafts, replacement, the functions' rules) is in
// scripts/test-meeting-promises-db.ts. Only invented people.
//
//   node --import tsx scripts/test-meeting-history.ts      (also run by npm run test:notes)

import { readFileSync } from 'node:fs'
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
