// Offline checks of the essay workspace's list functions: an essay's progress
// and a student's summary (src/lib/essayProgress.ts), the counselor's queue
// (essayQueue.ts), the Essays home (essayHome.ts), the editor's Check marks (essayCheck.ts) and the
// counselor-only pattern note (essayPattern.ts). Plain functions over plain
// data: no keys, no network, no database. Only invented people and schools.
//
// Times are written without a zone ("2026-12-04T19:00:00"), so they are read
// as local time and the checks pass in any time zone.

import type { EssayFacts, EssayVersionFact } from '../shared/essayWorkspace.js'
import { checkCounts, checkSummary, checkTotal, CRUTCH_WORDS, essayCheck, SMALL_WORDS, type CheckMark } from '../src/lib/essayCheck.js'
import { essayPattern } from '../src/lib/essayPattern.js'
import {
  countLine,
  daysTo,
  deadlineLine,
  filterEssays,
  groupEssays,
  lastChange,
  lastDays,
  lastDaysLine,
  missingColleges,
  needsYou,
  nextLine,
  overLine,
  planLine,
  reuseLine,
  stageOf,
  stalled,
  studentSummary,
  waitingOnStudent,
} from '../src/lib/essayProgress.js'
import { essayHome, homeFiltered, NO_COLLEGE, readHome, type HomeFilters, type HomeSort } from '../src/lib/essayHome.js'
import { essayQueue } from '../src/lib/essayQueue.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const eq = (name: string, actual: unknown, expected: unknown) => check(name, same(actual, expected), `got ${JSON.stringify(actual)}`)

// A Saturday.
const TODAY = '2026-12-05'
const NOW = '2026-12-05T10:00:00'
const at = (day: string, hhmm = '10:00') => `${day}T${hhmm}:00`

let ids = 0
function v(day: string, opts: Partial<EssayVersionFact> = {}): EssayVersionFact {
  ids++
  return { id: `v${ids}`, createdAt: at(day), authorKind: 'student', count: 300, added: 20, cut: 5, ...opts }
}
function essay(opts: Partial<EssayFacts> = {}): EssayFacts {
  ids++
  return {
    id: `e${ids}`,
    studentId: 'maya',
    studentFirstName: 'Maya',
    studentName: 'Maya Chen',
    name: 'Personal statement',
    limit: { unit: 'words', max: 650 },
    count: 0,
    hasPlan: false,
    versions: [],
    shared: true,
    ...opts,
  }
}

// ── essayProgress: the stage, the count, the plan ────────────────────────────
{
  eq('stage: no text, no plan is not started', stageOf(essay()), 'not_started')
  eq('stage: no text and a plan is planning', stageOf(essay({ hasPlan: true })), 'planning')
  eq('stage: text is drafting', stageOf(essay({ count: 120, status: 'drafting' })), 'drafting')
  eq('stage: waiting on the student with text is revising', stageOf(essay({ count: 120, status: 'waiting_on_student' })), 'revising')
  eq('stage: submitted is final', stageOf(essay({ count: 120, status: 'submitted' })), 'final')

  const words650 = { unit: 'words', max: 650 } as const
  eq('count: "412 / 650" in the accent', countLine(412, words650), { text: '412 / 650', over: 0, ratio: 412 / 650, tone: 'accent' })
  eq('count: 89% is still the accent', countLine(89, { unit: 'words', max: 100 }).tone, 'accent')
  eq('count: 90% is good', countLine(90, { unit: 'words', max: 100 }).tone, 'good')
  eq('count: at the limit is good, nothing over, ratio 1', countLine(650, words650), { text: '650 / 650', over: 0, ratio: 1, tone: 'good' })
  eq('count: past the limit warns, 52 over, ratio capped', countLine(702, words650), { text: '702 / 650', over: 52, ratio: 1, tone: 'warn' })
  eq('count: no limit reads "412 words"', countLine(412, { unit: 'words' }), { text: '412 words', over: 0, ratio: 0, tone: 'accent' })
  eq('count: no limit in characters reads "412 characters"', countLine(412, { unit: 'characters' }).text, '412 characters')
  eq('count: one word is singular', countLine(1, { unit: 'words' }).text, '1 word')
  eq('count: characters with a limit', countLine(230, { unit: 'characters', max: 200 }), { text: '230 / 200', over: 30, ratio: 1, tone: 'warn' })
  eq('count: an empty essay', countLine(0, words650), { text: '0 / 650', over: 0, ratio: 0, tone: 'accent' })
  eq('overLine: "52 over"', overLine(52), '52 over')

  eq('plan: "2 of 4"', planLine(essay({ plan: { done: 2, total: 4 } })), '2 of 4')
  eq('plan: "No plan"', planLine(essay()), 'No plan')
}

// ── essayProgress: the last change ───────────────────────────────────────────
{
  const edited = (day: string, hhmm = '10:00') => lastChange(essay({ count: 300, versions: [v('2026-10-01'), v(day, { createdAt: at(day, hhmm) })] }), NOW)
  eq('last change: today', edited('2026-12-05', '08:15'), { text: 'Edited today', late: false })
  eq('last change: yesterday afternoon is "yesterday"', edited('2026-12-04', '15:00'), { text: 'Edited yesterday', late: false })
  eq('last change: yesterday after 6 PM is "last night"', edited('2026-12-04', '19:30'), { text: 'Edited last night', late: false })
  eq('last change: 3 days ago', edited('2026-12-02'), { text: 'Edited 3 days ago', late: false })
  eq('last change: 6 days without an edit is not late', edited('2026-11-29'), { text: 'Edited 6 days ago', late: false })
  eq('last change: 7 days without an edit is not late', edited('2026-11-28'), { text: 'Edited 7 days ago', late: false })
  eq('last change: 8 days without an edit is late', edited('2026-11-27'), { text: 'No edits in 8 days', late: true })
  eq('last change: "No edits in 9 days"', edited('2026-11-26'), { text: 'No edits in 9 days', late: true })
  eq('last change: a final essay gives the date of its last version, never late', lastChange(essay({ count: 600, status: 'final', versions: [v('2026-11-01'), v('2026-11-12')] }), NOW), { text: 'Final Nov 12', late: false })
  eq('last change: no versions and notes saved', lastChange(essay({ hasPlan: true, planSavedAt: at('2026-12-02') }), NOW), { text: 'Notes added Dec 2', late: false })
  eq('last change: nothing at all is "Not started"', lastChange(essay(), NOW), { text: 'Not started', late: false })
}

// ── essayProgress: deadlines ─────────────────────────────────────────────────
{
  eq('daysTo: no deadline', daysTo(undefined, TODAY), undefined)
  eq('daysTo: Jan 1 is 27 days', daysTo('2027-01-01', TODAY), 27)
  eq('daysTo: past is negative', daysTo('2026-12-02', TODAY), -3)
  eq('deadline: "Jan 1 · 27 days left"', deadlineLine('2027-01-01', TODAY), 'Jan 1 · 27 days left')
  eq('deadline: today', deadlineLine('2026-12-05', TODAY), 'Dec 5 · today')
  eq('deadline: tomorrow is "1 day left"', deadlineLine('2026-12-06', TODAY), 'Dec 6 · 1 day left')
  eq('deadline: 14 days', deadlineLine('2026-12-19', TODAY), 'Dec 19 · 14 days left')
  eq('deadline: past is "3 days ago"', deadlineLine('2026-12-02', TODAY), 'Dec 2 · 3 days ago')
  eq('deadline: yesterday is "1 day ago"', deadlineLine('2026-12-04', TODAY), 'Dec 4 · 1 day ago')
}

// ── essayProgress: the last 14 days ──────────────────────────────────────────
{
  const v1 = v('2026-11-21', { added: 300, cut: 0 })
  const v2 = v('2026-11-22', { added: 10, cut: 2, name: 'Second try' })
  const v3 = v('2026-12-01', { added: 30, cut: 4, createdAt: at('2026-12-01', '09:00') })
  const v4 = v('2026-12-01', { added: 12, cut: 6, createdAt: at('2026-12-01', '16:00'), name: 'After the meeting' })
  const v5 = v('2026-12-04', { added: 42, cut: 3, createdAt: at('2026-12-04', '21:10') })
  const e = essay({ count: 390, versions: [v1, v2, v3, v4, v5] })
  const days = lastDays(e, TODAY)
  eq('last days: one entry per day with a change, 15 days back left out, 14 days back kept', days.map((d) => d.day), ['2026-11-22', '2026-12-01', '2026-12-04'])
  eq('last days: the first day compares with the version before it', days[0], { day: '2026-11-22', added: 10, cut: 2, versionId: v2.id, name: 'Second try', previousVersionId: v1.id })
  eq('last days: two versions on one day are summed, the last kept, compared with the day before', days[1], { day: '2026-12-01', added: 42, cut: 10, versionId: v4.id, name: 'After the meeting', previousVersionId: v2.id })
  eq('last days: a shorter window', lastDays(e, TODAY, 3).map((d) => d.versionId), [v5.id])
  eq('last days: the essay first day has no version before it', lastDays(essay({ versions: [v1] }), '2026-11-25')[0]?.previousVersionId, undefined)
  eq('last days line: "4 edits · last night, 42 words added"', lastDaysLine(e, TODAY), '4 edits · last night, 42 words added')
  eq('last days line: only words cut', lastDaysLine(essay({ versions: [v('2026-12-05', { added: 0, cut: 12 })] }), TODAY), '1 edit · today, 12 words cut')
  eq('last days line: nothing in 14 days', lastDaysLine(essay({ versions: [v1] }), TODAY), 'No edits in 14 days')
  eq('last days line: no versions', lastDaysLine(essay(), TODAY), 'No edits in 14 days')
}

// ── essayProgress: needs you, waiting, stalled, next ─────────────────────────
{
  const sv = v('2026-12-04')
  const cv = v('2026-12-04', { authorKind: 'counselor' })
  const base = { count: 300, versions: [cv, sv], seenAt: at('2026-12-01'), seenVersionId: cv.id }
  eq('needs you: a finished review comes first', needsYou(essay({ ...base, reviewFinished: { at: NOW, handled: 8, total: 8 }, question: { body: 'Is this ok?', at: NOW }, stepFinishedAt: NOW })), 'review_finished')
  eq('needs you: a question before a finished step', needsYou(essay({ ...base, question: { body: 'Is this ok?', at: NOW }, stepFinishedAt: NOW })), 'question')
  eq('needs you: a finished step before a new draft', needsYou(essay({ ...base, stepFinishedAt: NOW })), 'step_finished')
  eq('needs you: a student version newer than the one seen', needsYou(essay(base)), 'new_draft')
  eq('needs you: nothing once the newest is the one seen', needsYou(essay({ ...base, seenVersionId: sv.id })), undefined)
  eq('needs you: a counselor version last, already seen, is nothing', needsYou(essay({ count: 300, versions: [sv, cv], seenAt: NOW, seenVersionId: cv.id })), undefined)
  eq('needs you: a student version never opened, even under a counselor one', needsYou(essay({ count: 300, versions: [sv, cv] })), 'new_draft')
  eq('needs you: no versions is nothing', needsYou(essay()), undefined)

  eq('waiting: an open student step', waitingOnStudent(essay({ count: 10, step: { what: 'Cut the intro', whose: 'student', done: false } })), true)
  eq('waiting: the status says the student', waitingOnStudent(essay({ count: 10, status: 'waiting_on_student' })), true)
  eq('waiting: a counselor step is not', waitingOnStudent(essay({ count: 10, step: { what: 'Read it', whose: 'counselor', done: false } })), false)
  eq('waiting: a done student step is not', waitingOnStudent(essay({ count: 10, step: { what: 'Cut the intro', whose: 'student', done: true } })), false)
  eq('waiting: a final essay is not', waitingOnStudent(essay({ count: 10, status: 'final', step: { what: 'Cut the intro', whose: 'student', done: false } })), false)

  const quiet = (day: string) => essay({ count: 200, versions: [v(day)] })
  eq('stalled: 6 days', stalled(quiet('2026-11-29'), TODAY), false)
  eq('stalled: 7 days', stalled(quiet('2026-11-28'), TODAY), false)
  eq('stalled: 8 days', stalled(quiet('2026-11-27'), TODAY), true)
  eq('stalled: a recent plan save counts', stalled(essay({ count: 200, hasPlan: true, versions: [v('2026-11-01')], planSavedAt: at('2026-12-03') }), TODAY), false)
  eq('stalled: a plan saved long ago with no text', stalled(essay({ hasPlan: true, planSavedAt: at('2026-11-01') }), TODAY), true)
  eq('stalled: not started is never stalled', stalled(essay(), TODAY), false)
  eq('stalled: final is never stalled', stalled(essay({ count: 200, status: 'final', versions: [v('2026-10-01')] }), TODAY), false)

  const step = (due: string | undefined, whose: 'student' | 'counselor' = 'student') => essay({ count: 100, step: { what: 'Cut the intro', whose, due, done: false } })
  eq('next: Maya, the step, "Tue" this week', nextLine(step('2026-12-08'), TODAY), { who: 'Maya', what: 'Cut the intro', when: 'Tue', late: false })
  eq('next: due today', nextLine(step('2026-12-05'), TODAY)?.when, 'Today')
  eq('next: a week out is the date', nextLine(step('2026-12-12'), TODAY)?.when, 'Dec 12')
  eq('next: past due is overdue and late', nextLine(step('2026-12-01'), TODAY), { who: 'Maya', what: 'Cut the intro', when: 'overdue', late: true })
  eq('next: a counselor step is "You"', nextLine(step(undefined, 'counselor'), TODAY), { who: 'You', what: 'Cut the intro', when: '', late: false })
  eq('next: a final essay is Done', nextLine(essay({ count: 600, status: 'final' }), TODAY), { who: '', what: 'Done', when: '', late: false })
  eq('next: no step', nextLine(essay({ count: 100 }), TODAY), undefined)
}

// ── essayProgress: a student's summary, filters and groups ───────────────────
{
  const mk = (name: string, opts: Partial<EssayFacts>) => essay({ name, ...opts })
  const list: EssayFacts[] = [
    mk('Why Corbin', { collegeId: 'corbin', forName: 'Corbin College', promptKind: 'why_college', deadline: '2027-01-15' }),
    mk('Community', { hasPlan: true, planSavedAt: at('2026-12-04'), collegeId: 'halden', forName: 'Halden University', promptKind: 'community', deadline: '2027-01-01' }),
    mk('Personal statement', { count: 640, status: 'drafting', forName: 'Common App', promptKind: 'personal_statement', deadline: '2027-01-01', versions: [v('2026-12-04')] }),
    mk('Why Halden', { count: 240, status: 'drafting', collegeId: 'halden', forName: 'Halden University', promptKind: 'why_college', deadline: '2027-01-01', versions: [v('2026-11-20')], step: { what: 'Name one class', whose: 'student', done: false } }),
    mk('Activity', { count: 140, status: 'drafting', collegeId: 'westmark', forName: 'Westmark University', promptKind: 'activity', deadline: '2026-12-15', versions: [v('2026-12-03')], question: { body: 'Can I use the radio story?', at: at('2026-12-03') }, seenAt: at('2026-12-04') }),
    mk('Why Westmark', { count: 250, status: 'revising', collegeId: 'westmark', forName: 'Westmark University', promptKind: 'why_college', deadline: '2026-12-15', versions: [v('2026-12-02', { authorKind: 'counselor' })], seenAt: NOW }),
    mk('Challenge', { count: 600, status: 'waiting_on_student', collegeId: 'northfield', forName: 'Northfield College', promptKind: 'challenge', versions: [v('2026-12-01', { authorKind: 'counselor' })], seenAt: NOW }),
    mk('Early statement', { count: 600, status: 'final', collegeId: 'lakeshore', forName: 'Lakeshore University', promptKind: 'personal_statement', deadline: '2026-11-01', versions: [v('2026-10-30', { id: 'early-last' })], seenAt: NOW, seenVersionId: 'early-last' }),
    mk('Short answer', { count: 90, status: 'submitted', collegeId: 'westmark', forName: 'Westmark University', promptKind: 'short_answer', deadline: '2026-12-15', versions: [v('2026-11-30', { id: 'short-last' })], seenAt: NOW, seenVersionId: 'short-last' }),
  ]
  const s = studentSummary(list, TODAY)
  eq('summary: total', s.total, 9)
  eq('summary: every stage listed, lower case', s.stageLine, '1 not started · 1 planning · 3 drafting · 2 revising · 2 final')
  eq('summary: the next deadline is the soonest not final, today or later', s.nextDeadline, { date: '2026-12-15', days: 10, notFinal: 2, line: 'Next deadline Dec 15 · 10 days', notFinalLine: '2 essays not final' })
  eq('summary: needs you, waiting, stalled', [s.needYou, s.waiting, s.stalled], [3, 2, 1])
  const later = studentSummary(list.filter((e) => e.deadline !== '2026-12-15'), TODAY).nextDeadline
  eq('summary: "Jan 1 · 27 days" and "3 essays not final"', [later?.line, later?.notFinalLine], ['Next deadline Jan 1 · 27 days', '3 essays not final'])
  eq('summary: one essay not final', studentSummary([list[0]], TODAY).nextDeadline?.notFinalLine, '1 essay not final')
  eq('summary: a deadline today', studentSummary([mk('Today', { deadline: TODAY })], TODAY).nextDeadline?.line, 'Next deadline Dec 5 · today')
  const none = studentSummary([], TODAY)
  eq('summary: no essays', [none.total, none.stageLine, none.nextDeadline, none.needYou], [0, '0 not started · 0 planning · 0 drafting · 0 revising · 0 final', undefined, 0])
  eq('summary: only past and final deadlines give no next deadline', studentSummary([list[7], mk('Late', { deadline: '2026-12-01' })], TODAY).nextDeadline, undefined)

  eq('filter: all', filterEssays(list, 'all', TODAY).length, 9)
  eq('filter: needs you', filterEssays(list, 'needs_you', TODAY).map((e) => e.name), ['Personal statement', 'Why Halden', 'Activity'])
  eq('filter: waiting', filterEssays(list, 'waiting', TODAY).map((e) => e.name), ['Why Halden', 'Challenge'])
  eq('filter: stalled', filterEssays(list, 'stalled', TODAY).map((e) => e.name), ['Why Halden'])

  const byDeadline = groupEssays(list, 'deadline', TODAY)
  eq('group by deadline: soonest first, none last', byDeadline.map((g) => g.name), ['Nov 1 · 34 days ago', 'Dec 15 · 10 days left', 'Jan 1 · 27 days left', 'Jan 15 · 41 days left', 'No deadline'])
  eq('group by deadline: warn within 14 days and not all final; final-only and far groups do not', byDeadline.map((g) => g.warn), [false, true, false, false, false])
  eq('group by deadline: "1 of 3 final"', byDeadline[1].finalLine, '1 of 3 final')
  eq('group by deadline: inside, by deadline then name', byDeadline[2].essays.map((e) => e.name), ['Community', 'Personal statement', 'Why Halden'])

  const byCollege = groupEssays(list, 'college', TODAY)
  eq('group by college: the date appended when all share it, ordered by soonest, Common App its own group', byCollege.map((g) => g.name), ['Lakeshore University · Nov 1', 'Westmark University · Dec 15', 'Common App · Jan 1', 'Halden University · Jan 1', 'Corbin College · Jan 15', 'Northfield College'])
  eq('group by college: a group with different deadlines gets no date', groupEssays([list[0], mk('Corbin short', { collegeId: 'corbin', forName: 'Corbin College', deadline: '2027-01-20' })], 'college', TODAY)[0].name, 'Corbin College')

  const byKind = groupEssays([...list, mk('Odd one', {})], 'kind', TODAY)
  eq('group by kind: most essays first, then label, no kind under Other', byKind.map((g) => `${g.name} ${g.essays.length}`), ['Why this college 3', 'Personal statement 2', 'Activity 1', 'Challenge 1', 'Community 1', 'Other 1', 'Short answer 1'])
  eq('group by kind: inside, by deadline then name', byKind[0].essays.map((e) => e.name), ['Why Westmark', 'Why Halden', 'Why Corbin'])
  eq('group: no essays gives no groups', groupEssays([], 'deadline', TODAY), [])

  eq('reuse: "Started from Why Halden"', reuseLine(mk('Why Corbin 2', { startedFrom: { id: 'h', name: 'Why Halden' } }), list), { text: 'Started from Why Halden', essay: { id: 'h', name: 'Why Halden' } })
  const reuse = reuseLine(list[0], list)
  eq('reuse: names the one furthest along, its stage in brackets', reuse, { text: 'Same kind of prompt as Why Westmark (revising)', essay: { id: list[5].id, name: 'Why Westmark' }, stage: 'revising' })
  eq('reuse: an essay with text gets nothing', reuseLine(list[3], list), undefined)
  eq('reuse: another student is not matched', reuseLine(essay({ studentId: 'leo', promptKind: 'why_college' }), list), undefined)
  eq('reuse: more words wins between equal stages', reuseLine(list[0], list.filter((e) => e.name !== 'Why Westmark'))?.essay.name, 'Why Halden')

  const colleges = [
    { id: 'halden', name: 'Halden University' },
    { id: 'northfield', name: 'Northfield College' },
    { id: 'corbin', name: 'Corbin College' },
    { id: 'zed', name: 'Lakeshore University East' },
  ]
  eq('missing colleges: those with no essay, in the list order', missingColleges(list, [{ id: 'x', name: 'Westmark University West' }, ...colleges]), [{ id: 'x', name: 'Westmark University West' }, { id: 'zed', name: 'Lakeshore University East' }])
  eq('missing colleges: no essays means all', missingColleges([], colleges).length, 4)
}

// ── essayQueue ───────────────────────────────────────────────────────────────
{
  const leo = { studentId: 'leo', studentFirstName: 'Leo', studentName: 'Leo Tanaka' }
  const priya = { studentId: 'priya', studentFirstName: 'Priya', studentName: 'Priya Raman' }
  const daniel = { studentId: 'daniel', studentFirstName: 'Daniel', studentName: 'Daniel Okafor' }
  const sofia = { studentId: 'sofia', studentFirstName: 'Sofia', studentName: 'Sofia Marin' }
  const seen = v('2026-11-20', { authorKind: 'counselor' })
  const essays: EssayFacts[] = [
    // Read: a new draft since the version seen.
    essay({ name: 'Personal statement', count: 600, deadline: '2027-01-05', versions: [seen, v('2026-12-03', { added: 30, cut: 10 }), v('2026-12-04', { createdAt: at('2026-12-04', '22:00'), added: 40, cut: 4 })], seenAt: at('2026-11-21'), seenVersionId: seen.id }),
    // Read: a first draft never opened, over the limit.
    essay({ ...leo, name: 'Why Halden', count: 302, limit: { unit: 'words', max: 250 }, deadline: '2027-01-01', versions: [v('2026-12-05', { createdAt: at('2026-12-05', '08:00') })] }),
    // Read: a finished review.
    essay({ ...priya, name: 'Community', count: 300, deadline: '2027-01-05', versions: [seen], seenAt: NOW, seenVersionId: seen.id, reviewFinished: { at: NOW, handled: 8, total: 8 } }),
    // Read: a finished step, cut to 60 characters.
    essay({ ...daniel, name: 'Activity', count: 120, versions: [seen], seenAt: NOW, seenVersionId: seen.id, stepFinishedAt: NOW, step: { what: 'Rewrite the opening around the night the radio first played again', whose: 'student', done: true } }),
    // Answer: asked two days ago, cut to 80.
    essay({ ...sofia, name: 'Why Northfield', count: 200, deadline: '2026-12-20', versions: [seen], seenAt: NOW, seenVersionId: seen.id, question: { body: 'Should I keep the part about my grandfather’s repair stall, or is it too long for this prompt? I can cut it.', at: at('2026-12-03') } }),
    // Answer: asked today, and a finished review on another essay wins over a question.
    essay({ ...leo, name: 'Why Corbin', count: 200, versions: [seen], seenAt: NOW, seenVersionId: seen.id, question: { body: 'Is this ok?', at: at('2026-12-05', '09:00') } }),
    essay({ ...leo, name: 'Why Lakeshore', count: 200, versions: [seen], seenAt: NOW, seenVersionId: seen.id, question: { body: 'Done?', at: at('2026-12-04') }, reviewFinished: { at: NOW, handled: 3, total: 5 } }),
    // Nudge: no edits in 9 days, step overdue.
    essay({ ...priya, name: 'Why Westmark', count: 200, deadline: '2026-12-15', versions: [v('2026-11-26', { authorKind: 'counselor' })], seenAt: NOW, step: { what: 'Name one class', whose: 'student', due: '2026-12-01', done: false } }),
    // Nudge: no edits in 9 days, the step not yet due.
    essay({ ...daniel, name: 'Why Halden', count: 200, deadline: '2027-01-30', versions: [v('2026-11-26', { authorKind: 'counselor' })], seenAt: NOW, step: { what: 'Name one class', whose: 'student', due: '2026-12-20', done: false } }),
    // Nudge: a step overdue, recent edits.
    essay({ ...sofia, name: 'Challenge', count: 200, deadline: '2026-12-19', versions: [v('2026-12-03', { authorKind: 'counselor' })], seenAt: NOW, step: { what: 'Trim to 650', whose: 'student', due: '2026-12-01', done: false } }),
    // Nudge: text and no next step.
    essay({ ...sofia, name: 'Personal statement', count: 400, deadline: '2026-12-20', versions: [v('2026-11-28', { authorKind: 'counselor' })], seenAt: NOW }),
    // Moving, not shown: a recent counselor edit with a step, and an untouched essay.
    essay({ ...daniel, name: 'Community', count: 300, deadline: '2027-01-30', versions: [v('2026-12-04', { authorKind: 'counselor' })], seenAt: NOW, step: { what: 'Read it aloud', whose: 'student', done: false } }),
    essay({ ...daniel, name: 'Short answer', deadline: '2026-12-05' }),
    // Final: never in the queue, never counted.
    essay({ ...priya, name: 'Early statement', count: 600, status: 'final', deadline: '2026-12-06', versions: [v('2026-11-01', { id: 'final-last' })], seenAt: at('2026-11-02'), seenVersionId: 'final-last' }),
  ]
  const q = essayQueue(essays, TODAY, NOW)
  const lines = (items: typeof q.read) => items.map((i) => `${i.studentName} | ${i.essayName} | ${i.line} | ${i.when ?? ''}${i.whenLate ? ' !' : ''} | ${i.action}`)
  eq('queue read: lines, when and order (deadline, then student, then essay)', lines(q.read), [
    'Leo Tanaka | Why Halden | First full draft · 52 words over the limit | due Jan 1 | read',
    'Maya Chen | Personal statement | New draft last night · 84 words changed | due Jan 5 | read',
    'Priya Raman | Community | Went through your review · 8 of 8 handled | due Jan 5 | read',
    'Daniel Okafor | Activity | Finished the step: Rewrite the opening around the night the… |  | read',
    'Leo Tanaka | Why Lakeshore | Went through your review · 3 of 5 handled |  | read',
  ])
  check('queue read: the finished-step line is cut to 60 characters at most', q.read[3].line.length <= 60 && q.read[3].line.endsWith('…'))
  eq('queue answer: the question in quotes, asked when, late after 1 day', lines(q.answer), [
    'Sofia Marin | Why Northfield | “Should I keep the part about my grandfather’s repair stall, or is it too long…” | asked 2 days ago ! | reply',
    'Leo Tanaka | Why Corbin | “Is this ok?” | asked today | reply',
  ])
  check('queue answer: the question line is cut to 80 characters', q.answer[0].line.length === 80, String(q.answer[0].line.length))
  eq('queue nudge: lines, when, late within 14 days (Dec 19 is, Dec 20 at 15 days is not)', lines(q.nudge), [
    'Priya Raman | Why Westmark | No edits in 9 days · step overdue | due Dec 15 ! | remind',
    'Sofia Marin | Challenge | Step overdue since Dec 1 | due Dec 19 ! | remind',
    'Sofia Marin | Personal statement | No next step since Nov 28 | due Dec 20 | set_step',
    'Daniel Okafor | Why Halden | No edits in 9 days | due Jan 30 | remind',
  ])
  const all = [...q.read, ...q.answer, ...q.nudge].map((i) => i.essayId)
  check('queue: an essay appears at most once', new Set(all).size === all.length)
  check('queue: a final essay with nothing new never appears, not even as a nudge', !all.includes(essays[13].id))
  eq('queue: the heading', q.heading, '11 need you today. 2 other essays are moving and are not shown.')
  eq('queue: deadlines today or later, not final, soonest first, with distinct students', q.deadlines, [
    { date: '2026-12-05', label: 'Dec 5', essays: 1, students: 1, soon: true },
    { date: '2026-12-15', label: 'Dec 15', essays: 1, students: 1, soon: true },
    { date: '2026-12-19', label: 'Dec 19', essays: 1, students: 1, soon: true },
    { date: '2026-12-20', label: 'Dec 20', essays: 2, students: 1, soon: false },
    { date: '2027-01-01', label: 'Jan 1', essays: 1, students: 1, soon: false },
    { date: '2027-01-05', label: 'Jan 5', essays: 2, students: 2, soon: false },
    { date: '2027-01-30', label: 'Jan 30', essays: 2, students: 1, soon: false },
  ])
  const shuffled = [...essays].reverse()
  check('queue: the order is the same whatever order the essays come in', same(essayQueue(shuffled, TODAY, NOW), q))
  eq('queue heading: one', essayQueue([essays[2]], TODAY, NOW).heading, '1 needs you today.')
  eq('queue heading: one and one other', essayQueue([essays[2], essays[11]], TODAY, NOW).heading, '1 needs you today. 1 other essay is moving and is not shown.')
  eq('queue heading: nothing', essayQueue([essays[11], essays[12], essays[13]], TODAY, NOW).heading, 'Nothing needs you today. 2 essays are moving.')
  // A final essay: never in Read, even with a new student draft and a finished review; its question still goes to Answer.
  const finalDraft = essay({ ...priya, name: 'Final draft', count: 600, status: 'final', versions: [v('2026-12-04')], reviewFinished: { at: NOW, handled: 2, total: 2 }, stepFinishedAt: NOW })
  const finalQuestion = essay({ ...priya, name: 'Final question', count: 600, status: 'submitted', versions: [v('2026-12-04')], question: { body: 'Did it go in?', at: at('2026-12-05', '08:00') } })
  const fq = essayQueue([finalDraft, finalQuestion], TODAY, NOW)
  check('queue: a final essay with a new draft and a finished review is in no group', ![...fq.read, ...fq.answer, ...fq.nudge].some((i) => i.essayId === finalDraft.id))
  eq('queue: a final essay with an unanswered question is in Answer only', [fq.read.length, fq.nudge.length, fq.answer.map((i) => [i.essayId, i.line, i.when, i.action])], [0, 0, [[finalQuestion.id, '“Did it go in?”', 'asked today', 'reply']]])
  eq('queue: final essays count in neither part of the heading', fq.heading, '1 needs you today.')
  eq('queue heading: no essays at all', essayQueue([], TODAY, NOW), { read: [], answer: [], nudge: [], heading: 'Nothing needs you today. 0 essays are moving.', deadlines: [] })

  const draft = (versions: EssayVersionFact[], opts: Partial<EssayFacts> = {}) => essayQueue([essay({ count: 300, versions, seenAt: at('2026-11-21'), seenVersionId: seen.id, ...opts })], TODAY, NOW).read[0]?.line
  eq('queue read: a new draft today', draft([seen, v('2026-12-05', { createdAt: at('2026-12-05', '07:00'), added: 5, cut: 0 })]), 'New draft today · 5 words changed')
  eq('queue read: a new draft 3 days ago, one word changed', draft([seen, v('2026-12-02', { added: 1, cut: 0 })]), 'New draft 3 days ago · 1 word changed')
  eq('queue read: a new draft over a character limit', draft([seen, v('2026-12-04')], { count: 230, limit: { unit: 'characters', max: 200 } }), 'New draft yesterday · 30 characters over the limit')
  eq('queue read: a first draft within the limit', draft([v('2026-12-04')], { seenAt: undefined, seenVersionId: undefined }), 'First full draft')
  const asked = essayQueue([essay({ count: 10, question: { body: 'Ok?', at: at('2026-12-04') } })], TODAY, NOW).answer[0]
  eq('queue answer: asked yesterday is not late', [asked?.when, asked?.whenLate], ['asked yesterday', false])
}

// ── essayHome: every essay, filtered, searched and sorted ─────────────────────
{
  const leo = { studentId: 'leo', studentFirstName: 'Leo', studentName: 'Leo Tanaka' }
  const ana = { studentId: 'ana', studentFirstName: 'Ana', studentName: 'Ana Ortiz' }
  const seen = v('2026-11-20', { authorKind: 'counselor' })
  const essays: EssayFacts[] = [
    // To read: a student's draft last night.
    essay({ id: 'h-read', name: 'Personal statement', count: 600, deadline: '2026-12-10', versions: [seen, v('2026-12-04', { createdAt: at('2026-12-04', '22:00') })], seenAt: at('2026-11-21'), seenVersionId: seen.id }),
    // To answer: a question.
    essay({ id: 'h-answer', ...leo, name: 'Why Halden', forName: 'Halden University', count: 200, deadline: '2027-01-05', versions: [v('2026-12-05', { authorKind: 'counselor' })], seenAt: NOW, question: { body: 'Is this ok?', at: at('2026-12-04') } }),
    // Follow up: no next step, edited 12 days ago.
    essay({ id: 'h-follow', ...ana, name: 'Activity essay', forName: 'Marlow College', count: 140, versions: [v('2026-11-23', { authorKind: 'counselor' })], seenAt: NOW }),
    // Waits on nobody: edited 3 days ago, past due.
    essay({ id: 'h-quiet', ...leo, name: 'Community', forName: 'Marlow College', count: 100, deadline: '2026-12-01', versions: [v('2026-12-02', { authorKind: 'counselor' })], seenAt: NOW, step: { what: 'Read it aloud', whose: 'student', done: false } }),
    // No text yet, no deadline.
    essay({ id: 'h-empty', ...ana, name: 'Brainstorm' }),
    // Final.
    essay({ id: 'h-final', ...ana, name: 'Early statement', count: 600, status: 'final', deadline: '2026-12-20', versions: [v('2026-11-01', { id: 'final-v', authorKind: 'counselor' })], seenAt: NOW, seenVersionId: 'final-v' }),
  ]
  const q = essayQueue(essays, TODAY, NOW)
  const home = (filters: HomeFilters = {}, sort: HomeSort = 'edit') => essayHome(essays, q, filters, sort, TODAY, NOW)
  const ids = (h: ReturnType<typeof home>) => h.rows.map((r) => r.essayId).join(',')
  const all = home()
  eq('home: All leaves out final essays; Last edit is newest first, no edit last', ids(all), 'h-answer,h-read,h-quiet,h-follow,h-empty')
  eq('home: Last edit groups the rows under Today, Previous 7 days and Earlier', all.groups.map((g) => `${g.label}:${g.rows.length}`), ['Today:1', 'Previous 7 days:2', 'Earlier:2'])
  eq('home: the three counts', all.counts, { read: 1, answer: 1, follow: 1 })
  eq('home: total is every essay, final ones too', all.total, 6)
  eq('home: Finished shows only final essays', ids(home({ status: 'final' })), 'h-final')
  eq('home: To read, To answer and Follow up each narrow the list', [ids(home({ status: 'read' })), ids(home({ status: 'answer' })), ids(home({ status: 'follow' }))], ['h-read', 'h-answer', 'h-follow'])
  const r = all.rows.find((x) => x.essayId === 'h-read')!
  check('home row: To read with the queue line as its description, draft opens', r.need === 'read' && r.needLine === 'New draft last night · 25 words changed' && r.open === 'draft', JSON.stringify(r))
  check('home row: To answer opens on Chat, Follow up on the Plan tab', all.rows.find((x) => x.essayId === 'h-answer')?.open === 'chat' && all.rows.find((x) => x.essayId === 'h-follow')?.open === 'plan')
  const quiet = all.rows.find((x) => x.essayId === 'h-quiet')!
  check('home row: waits on nobody: the stage label, no need', !quiet.need && quiet.stage === 'Drafting', JSON.stringify(quiet))
  check('home row: due within SOON_DAYS or past is soon; further is not', r.dueSoon && quiet.dueSoon && !all.rows.find((x) => x.essayId === 'h-answer')!.dueSoon && r.due === 'Dec 10')
  check('home row: last edit in editWhen’s words with a capital; none without text', r.lastEdit === 'Last night' && quiet.lastEdit === '3 days ago' && all.rows.find((x) => x.essayId === 'h-empty')!.lastEdit === undefined)
  check('home row: the college under the name; none when it has none', quiet.college === 'Marlow College' && r.college === undefined)
  eq('home search: the essay’s name, the student’s and the college’s, as typed', [ids(home({ q: 'halden' })), ids(home({ q: 'ana ort' })), ids(home({ q: 'MARLOW' }))], ['h-answer', 'h-follow,h-empty', 'h-quiet,h-follow'])
  eq('home search: the counts follow the search', home({ q: 'tanaka' }).counts, { read: 0, answer: 1, follow: 0 })
  eq('home filter: a student', ids(home({ student: 'leo' })), 'h-answer,h-quiet')
  eq('home filter: a college, and No college', [ids(home({ college: 'Marlow College' })), ids(home({ college: NO_COLLEGE }))], ['h-quiet,h-follow', 'h-read,h-empty'])
  eq('home filter: due this week, this month, past due, no deadline', [ids(home({ due: 'week' })), ids(home({ due: 'month' })), ids(home({ due: 'past' })), ids(home({ due: 'none' }))], ['h-read', 'h-answer,h-read', 'h-quiet', 'h-follow,h-empty'])
  eq('home filter: two together', ids(home({ student: 'leo', college: 'Marlow College' })), 'h-quiet')
  eq('home filter: a status and a menu together', ids(home({ status: 'final', student: 'ana' })), 'h-final')
  eq('home sort: Due date, soonest first, none last, flat', [ids(home({}, 'due')), home({}, 'due').groups.map((g) => g.label ?? '').join()], ['h-quiet,h-read,h-answer,h-follow,h-empty', ''])
  eq('home sort: Essay name, flat', ids(home({}, 'name')), 'h-follow,h-empty,h-quiet,h-read,h-answer')
  eq('home sort: Student groups under each student’s name', home({}, 'student').groups.map((g) => `${g.label}:${g.rows.map((x) => x.essayId).join('+')}`), ['Ana Ortiz:h-follow+h-empty', 'Leo Tanaka:h-quiet+h-answer', 'Maya Chen:h-read'])
  eq('home menus: the students who have an essay, and the colleges essays belong to', [all.students.map((s) => s.name), all.colleges], [['Ana Ortiz', 'Leo Tanaka', 'Maya Chen'], ['Halden University', 'Marlow College']])
  check('home: nothing passing gives no groups', home({ q: 'nobody' }).groups.length === 0 && home({ q: 'nobody' }).rows.length === 0)
  check('home: no essays at all', essayHome([], essayQueue([], TODAY, NOW), {}, 'edit', TODAY, NOW).total === 0)
  check('home: the order is the same whatever order the essays come in', ids(essayHome([...essays].reverse(), q, {}, 'edit', TODAY, NOW)) === ids(all))
  const read = readHome(new URLSearchParams('q=hal&status=answer&student=leo&college=none&due=week&sort=student&view=grid'))
  eq('home address: every filter, the sort and the view read back', read, { filters: { q: 'hal', status: 'answer', student: 'leo', college: 'none', due: 'week' }, sort: 'student', view: 'grid' })
  eq('home address: unknown values are left out', readHome(new URLSearchParams('status=nudge&due=soon&sort=size&view=cards')), { filters: {}, sort: 'edit', view: undefined })
  check('home: Clear shows only when the search, the status or a menu is set', !homeFiltered({}) && !homeFiltered({ q: '  ', status: 'all' }) && homeFiltered({ status: 'final' }) && homeFiltered({ due: 'past' }) && homeFiltered({ q: 'x' }))
}

// ── essayCheck ───────────────────────────────────────────────────────────────
const SAMPLE = [
  "My grandfather's radio sat on the kitchen shelf for eleven years without making a sound. Every morning I dusted the radio and wondered what it always used to say. When I was fourteen, I carried it six blocks to Mr. Liao's repair stall near the market.",
  'Mr. Liao looked at the radio for a long time. He did not promise anything. Instead he handed me a screwdriver and told me to open the back so that I could see how every wire and tube had been placed by someone who expected the radio to outlive him.',
  'Liao let me come back every Saturday. Liao never explained more than he had to, but he would hum along with each station we found and nod when a solder joint held, and that nod was worth more to me than any grade. Some weeks we fixed nothing at all, and he said that was part of the work too. He kept a coffee can of old knobs under the counter, sorted by color.',
  'The first time the speaker crackled, my little sister ran in from the hallway and asked whether it was haunted. I said no, but I was not completely sure. By spring the radio played again. I learned that patience is a kind of attention, and I still think about the afternoons in Mr. Liao’s stall. Now I want to study engineering at Halden University, where I hope to keep opening things up to see how they work.',
].join('\n')
{
  const all = (word: string) => [...SAMPLE.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map((m) => m.index)
  const span = (from: string, to: string) => {
    const start = SAMPLE.indexOf(from)
    return { start, end: SAMPLE.indexOf(to, start) + to.length }
  }
  const long = span('Liao never', 'any grade.')
  const expected: CheckMark[] = [
    ...all('radio').map((start) => ({ kind: 'repeat' as const, start, end: start + 5, reason: 'Used 5 times', word: 'radio' })),
    { kind: 'crutch', start: SAMPLE.indexOf('always'), end: SAMPLE.indexOf('always') + 6, reason: 'Essays lean on this' },
    { kind: 'long', ...long, reason: 'Long sentence: 36 words. Consider two.' },
    { kind: 'same_start', start: long.start, end: long.start + 4, reason: 'Starts like the sentence before' },
    { kind: 'crutch', start: SAMPLE.indexOf('I learned that'), end: SAMPLE.indexOf('I learned that') + 14, reason: 'Essays lean on this' },
  ]
  expected.sort((a, b) => a.start - b.start)
  const marks = essayCheck(SAMPLE)
  const words = SAMPLE.split(/\s+/).length
  check('check sample: about 250 words', words >= 220 && words <= 280, String(words))
  eq('check sample: the marks, exactly by offsets and reasons', marks, expected)
  check('check sample: "Liao" is used five times and never marked as a repeat', all('Liao').length === 5 && !marks.some((m) => m.kind === 'repeat' && SAMPLE.slice(m.start, m.end) === 'Liao'))
  check('check sample: "radio" is used five times and every one is marked', all('radio').length === 5 && marks.filter((m) => m.kind === 'repeat').length === 5)
  check('check sample: the 35-word sentence is not marked', !marks.some((m) => m.kind === 'long' && SAMPLE.slice(m.start, m.end).startsWith('Instead')) && SAMPLE.slice(SAMPLE.indexOf('Instead'), SAMPLE.indexOf('outlive him.') + 12).split(/\s+/).length === 35)
  check('check sample: "Mr." does not end a sentence', !marks.some((m) => m.kind === 'same_start' && SAMPLE.slice(m.start, m.end) === 'Liao' && m.start !== long.start))
  eq('check sample: counts, repeats as distinct words', checkCounts(marks), { total: 9, repeat: 1, long: 1, sameStart: 1, crutch: 2 })
  eq('check sample: the total beside Check is every mark', checkTotal(marks), 9)
  eq('check sample: the summary reads "1 repeated word" for radio five times', checkSummary(checkCounts(marks)), '1 repeated word · 1 long sentence · 1 repeated start · 2 crutch words')

  // Small words are left out of the repeat count, however often.
  eq('check: small words are not repeats', essayCheck('The cat and the dog and the bird and the fish were there.').filter((m) => m.kind === 'repeat'), [])
  eq('check: words under three letters are not repeats', essayCheck('Ox ox ox ox ran.').filter((m) => m.kind === 'repeat'), [])
  check('check: SMALL_WORDS is about 120 words and holds the basics', SMALL_WORDS.size >= 100 && SMALL_WORDS.size <= 200 && ['the', 'and', 'not', 'said', 'would', 'with'].every((w) => SMALL_WORDS.has(w)), String(SMALL_WORDS.size))
  check('check: CRUTCH_WORDS holds the named phrases', ['very', 'really', 'passion', 'passionate', 'ever since I was', 'always', 'truly', 'incredibly', 'unique', 'journey', 'I learned that', 'taught me', 'in conclusion', 'from a young age', 'a lot'].every((p) => CRUTCH_WORDS.includes(p)))
  const rep = essayCheck('Stall one. A stall two. My stall three. Her stall four.')
  eq('check: a word used four times, case-insensitive, at sentence starts too', rep.filter((m) => m.kind === 'repeat').map((m) => [m.start, m.reason]), [[0, 'Used 4 times'], [13, 'Used 4 times'], [27, 'Used 4 times'], [44, 'Used 4 times']])
  const two = essayCheck('Radio wire radio wire. Radio wire radio wire.').filter((m) => m.kind === 'repeat')
  eq('check: each repeat mark carries its word, lower case', two.map((m) => m.word), ['radio', 'wire', 'radio', 'wire', 'radio', 'wire', 'radio', 'wire'])
  eq('check: two repeated words count as two, eight marks as eight', [checkCounts(two).repeat, checkTotal(two)], [2, 8])
  eq('check: three times is not a repeat', essayCheck('Stall one. A stall two. My stall three.').filter((m) => m.kind === 'repeat'), [])

  const n = (k: number) => Array.from({ length: k }, (_, i) => `w${'abcdefghij'[i % 10]}`).join(' ')
  eq('check: a 36-word sentence is marked', essayCheck(`${n(36)}.`).filter((m) => m.kind === 'long').map((m) => [m.start, m.end, m.reason]), [[0, n(36).length + 1, 'Long sentence: 36 words. Consider two.']])
  eq('check: a 35-word sentence is not', essayCheck(`${n(35)}.`).filter((m) => m.kind === 'long'), [])

  const abbr = 'Dr. Okafor met Ms. Marin at St. Corbin with J. Liao. Then they left.'
  eq('check: Mr., Ms., Dr., St. and initials do not end a sentence', essayCheck(abbr.replace('Then', 'Dr.')).filter((m) => m.kind === 'same_start').map((m) => m.start), [abbr.indexOf('Then')])
  const startA = 'I fixed it. I kept it! Then I gave it away? Then I missed it.'
  eq('check: two sentences in a row starting alike mark the second first word', essayCheck(startA).filter((m) => m.kind === 'same_start').map((m) => [m.start, m.end, m.reason]), [[12, 13, 'Starts like the sentence before'], [44, 48, 'Starts like the sentence before']])
  eq('check: a closing quote belongs to the sentence', essayCheck('He said “Go.” He left.').filter((m) => m.kind === 'same_start').map((m) => m.start), [14])
  eq('check: a paragraph break ends a sentence', essayCheck('The radio hummed\nThe stall closed').filter((m) => m.kind === 'same_start').map((m) => m.start), [17])

  const crutch = essayCheck('It was very, Very real. Ever since I was ten I had a passion. I learned\nthat. Everything is passionately veryish.').filter((m) => m.kind === 'crutch')
  eq('check: crutch words case-insensitive, whole phrases, on word boundaries', crutch.map((m) => [m.start, m.end]), [[7, 11], [13, 17], [24, 40], [53, 60]])
  check('check: a crutch phrase across a line break is not matched', !crutch.some((m) => m.start === 62))

  const emoji = '📻 Radio radio radio radio 🎉 very.'
  const em = essayCheck(emoji)
  eq('check: emoji do not break offsets', em.map((m) => [m.kind, emoji.slice(m.start, m.end)]), [['repeat', 'Radio'], ['repeat', 'radio'], ['repeat', 'radio'], ['repeat', 'radio'], ['crutch', 'very']])
  check('check: an emoji takes two UTF-16 units before the first mark', em[0].start === 3)
  eq('check: empty text', essayCheck(''), [])
  eq('check: white space only', essayCheck('  \n\n  '), [])
  eq('check summary: singulars', checkSummary({ total: 4, repeat: 1, long: 1, sameStart: 1, crutch: 1 }), '1 repeated word · 1 long sentence · 1 repeated start · 1 crutch word')
  eq('check summary: only the kinds that occur', checkSummary({ total: 6, repeat: 4, long: 0, sameStart: 0, crutch: 2 }), '4 repeated words · 2 crutch words')
  eq('check summary: nothing', checkSummary(checkCounts([])), '')
}

// ── essayPattern ─────────────────────────────────────────────────────────────
{
  const judgment = /suspicious|pasted|unusual|copied|\bAI\b|cheat|plagiar/i
  const outputs: string[] = []
  const p = (versions: EssayVersionFact[], n: number) => {
    const out = essayPattern(versions, n)
    if (out) outputs.push(out.text)
    return out
  }
  const start = v('2026-11-01', { count: 60, added: 60, cut: 0 })
  const big = v('2026-11-30', { added: 380, cut: 10, count: 440 })
  eq('pattern: one student edit of 380 words', p([start, big], 640), { text: 'On Nov 30, 380 words arrived in one edit.', versionId: big.id })
  eq('pattern: 250 words is enough', p([start, v('2026-11-30', { added: 250 })], 900)?.text, 'On Nov 30, 250 words arrived in one edit.')
  eq('pattern: 249 words in a long essay is not', p([start, v('2026-11-30', { added: 249 })], 900), undefined)
  eq('pattern: a short essay, 60% and 150 words', p([start, v('2026-11-30', { added: 150 })], 250)?.text, 'On Nov 30, 150 words arrived in one edit.')
  eq('pattern: a short essay, 150 words but under 60%', p([start, v('2026-11-30', { added: 150 })], 260), undefined)
  eq('pattern: a short essay, 60% but under 150 words', p([start, v('2026-11-30', { added: 149 })], 200), undefined)
  eq('pattern: 500 words is not a short essay', p([start, v('2026-11-30', { added: 240 })], 500), undefined)
  eq('pattern: a counselor edit is ignored', p([start, v('2026-11-30', { added: 400, authorKind: 'counselor' })], 640), undefined)
  eq('pattern: an edit by someone else is ignored', p([start, v('2026-11-30', { added: 400, authorKind: 'other' })], 640), undefined)
  eq('pattern: a first version under 100 words is ignored', p([v('2026-11-01', { count: 99, added: 99 })], 120), undefined)
  eq('pattern: a first version of 300 words counts', p([v('2026-11-02', { count: 300, added: 300 })], 600)?.text, 'On Nov 2, 300 words arrived in one edit.')
  const bigger = v('2026-12-02', { added: 420 })
  eq('pattern: the largest such edit', p([start, big, bigger, v('2026-12-03', { added: 260 })], 900)?.versionId, bigger.id)
  eq('pattern: no versions', p([], 0), undefined)
  check('pattern: no judgment words in any output', outputs.length >= 5 && outputs.every((t) => !judgment.test(t)), outputs.join(' / '))
}

console.log(failed === 0 ? `\nAll ${count} essay list checks passed.` : `\n${failed} of ${count} essay list checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
