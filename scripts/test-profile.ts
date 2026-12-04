// Offline checks for a counselor's profile (Part D of the approve-only run):
// what the code counts about how they work, the minimum behind each number,
// forgetting, the batching of touches, the stored shapes, and that the app is
// the same when the three tables are not there. No keys and no network:
// Supabase's requests are answered here.
//
//   node --import tsx scripts/test-profile.ts      (also run by npm run test:notes)

import { readFileSync } from 'node:fs'
import { readLearned, readStated } from '../shared/profile.js'
import { buildSeed } from '../src/data/seed.js'
import { addDays, todayISO } from '../src/lib/dates.js'
import { MIN, daysSinceMeeting, daysSinceTouch, isForgotten, learn, learnIsDue, normalizeTitle, withReminderDecision } from '../src/lib/profile/learn.js'
import { addTouch, mergeTouches, openedFrom, takeBatch, type TouchBatch } from '../src/lib/profile/touchBatch.js'
import { DRAFT_KINDS, OBSERVATION_KINDS, OBSERVATION_STATUSES, TOUCH_KINDS, type Forgotten, type Touch } from '../src/lib/profile/types.js'
import { DRAFT_KIND_PLURAL, NOTHING_LEARNED, OBSERVATION_LABEL, daysPhrase, hourPhrase, learnedSentences } from '../src/lib/profile/sentences.js'
import type { LearnedProfile } from '../src/lib/profile/types.js'
import type { AppData, Approval, Meeting, Task } from '../src/types.js'

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
/** JSON with every object's keys in order, so two values are compared by what they hold. */
const same = (a: unknown, b: unknown) => {
  function sorted(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(sorted)
    if (!v || typeof v !== 'object') return v
    const entries = Object.entries(v).sort((x, y) => x[0].localeCompare(y[0]))
    return Object.fromEntries(entries.map((entry) => [entry[0], sorted(entry[1])]))
  }
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
}

const TODAY = '2026-12-03'
const ME = 'user-me'
const OTHER = 'user-other'
const seed = buildSeed()
const empty: AppData = { ...seed, students: [], tasks: [], meetings: [], colleges: [], documents: [], reports: [], outbox: [], replies: [], activity: [], weeklyTexts: [], personalNotes: [], collegeListDrafts: [], collegeListDraftItems: [], reminderSkips: [], agentProposals: [], templates: [], messageDrafts: [] }
const by = (id: string, at = `${TODAY}T10:00:00`): Approval => ({ by: 'Sarah Lindqvist', byId: id, at })
const student = (id: string) => ({ ...seed.students[0], id, archived: false })
function meeting(id: string, studentId: string, date: string, more: Partial<Meeting> = {}): Meeting {
  return { id, studentId, title: 'Check-in', date, time: '16:00', durationMin: 45, status: 'completed', transcript: 'Notes.', ...more }
}
function task(id: string, studentId: string, title: string, meetingId: string, dueDate: string): Task {
  return { id, studentId, title, category: 'planning', owner: 'student', dueDate, status: 'todo', createdOn: dueDate, source: 'ai_meeting', meetingId, attachments: [] }
}

// ── A new firm ──────────────────────────────────────────────────────────────
{
  const learned = learn({ data: empty, me: ME, touches: [], today: TODAY })
  check('a new firm has nothing learned but the day it was counted', JSON.stringify(learned) === JSON.stringify({ asOf: TODAY }), learned)
  check('…and asking about a student answers "never", not zero', daysSinceTouch(learned, 'nobody', TODAY) === undefined && daysSinceMeeting(learned, 'nobody', TODAY) === undefined)
  check('what was counted today is not counted again today, and is tomorrow', !learnIsDue(learned, TODAY) && learnIsDue(learned, addDays(TODAY, 1)) && learnIsDue({}, TODAY))
}

// ── The sample caseload ─────────────────────────────────────────────────────
{
  // The sample's dates are counted from the real today.
  const now = todayISO()
  const learned = learn({ data: seed, me: ME, touches: [], today: now })
  const again = learn({ data: seed, me: ME, touches: [], today: now })
  check('counting is the same twice over', JSON.stringify(learned) === JSON.stringify(again))
  const round = readLearned(JSON.parse(JSON.stringify(learned)))
  check('what is counted survives being stored and read back', same(round, learned), { round, learned })
  const live = seed.students.filter((s) => !s.archived)
  const withMeeting = live.filter((s) => seed.meetings.some((m) => m.studentId === s.id && m.status === 'completed' && m.date <= now))
  check('every student who has met has a last meeting on record', withMeeting.length > 0 && withMeeting.every((s) => Boolean(learned.students?.[s.id]?.lastMeetingOn)), Object.keys(learned.students ?? {}).length)
  const everyCounted = Object.entries(learned).every(([key, value]) => {
    if (key === 'asOf' || key === 'students' || key === 'usualTasks' || key === 'drafts' || key === 'reminderLog') return true
    return typeof (value as { n?: unknown }).n === 'number'
  })
  check('every learned number carries how many records it came from', everyCounted, learned)
  check('a usual gap is given only from three meetings', Object.values(learned.students ?? {}).every((r) => (r.usualGapDays === undefined) === (r.meetings < MIN.gapMeetings)), learned.students)
  check('the sample is too thin for the caseload-wide numbers, so they are absent', learned.longestQuietDays === undefined && learned.workDays === undefined && learned.workHours === undefined && learned.draftWaitHours === undefined, learned)
  check('on the sample: ten students with a last meeting, 45-minute meetings from 13, tasks due 10 days after from 8', Object.keys(learned.students ?? {}).length === 10 && learned.meetingMinutes?.value === 45 && learned.meetingMinutes.n === 13 && learned.taskLeadDays?.value === 10 && learned.taskLeadDays.n === 8, { ...learned, students: Object.keys(learned.students ?? {}).length })
  check('…Kevin is met every 14 days (3 meetings), last met yesterday; nobody else has met three times', learned.students?.['s-kevin']?.usualGapDays?.value === 14 && learned.students['s-kevin'].usualGapDays.n === 3 && daysSinceMeeting(learned, 's-kevin', now) === 1 && Object.values(learned.students).filter((r) => r.usualGapDays).length === 1, learned.students?.['s-kevin'])
  check('…and no usual task, share of parent updates or tally of drafts: the sample has too few of each', learned.usualTasks === undefined && learned.parentUpdateShare === undefined && learned.drafts === undefined, learned)
}

// ── Each minimum: just under is absent, at it is a value ────────────────────
{
  // A usual gap with one student: three meetings.
  const two = { ...empty, students: [student('s1')], meetings: [meeting('m1', 's1', '2026-10-01'), meeting('m2', 's1', '2026-10-15')] }
  const three = { ...two, meetings: [...two.meetings, meeting('m3', 's1', '2026-11-01')] }
  const l2 = learn({ data: two, me: ME, touches: [], today: TODAY })
  const l3 = learn({ data: three, me: ME, touches: [], today: TODAY })
  check('two meetings give no usual gap; three give the median of the gaps', l2.students?.s1.usualGapDays === undefined && l3.students?.s1.usualGapDays?.value === 16 && l3.students.s1.usualGapDays.n === 3, { l2: l2.students, l3: l3.students })
  check('…with the last meeting and the days since it', l3.students?.s1.lastMeetingOn === '2026-11-01' && daysSinceMeeting(l3, 's1', TODAY) === 32 && daysSinceTouch(l3, 's1', TODAY) === 32)
  const seven = { ...empty, students: [student('s1')], meetings: ['2026-06-01', '2026-06-08', '2026-07-08', '2026-07-22', '2026-08-05', '2026-08-19', '2026-09-02'].map((d, i) => meeting(`m${i}`, 's1', d)) }
  check('the usual gap is the median of the last five gaps, not of all of them', learn({ data: seven, me: ME, touches: [], today: TODAY }).students?.s1.usualGapDays?.value === 14)

  // Meeting length: five meetings.
  const lengths = (n: number) => ({ ...empty, students: [student('s1')], meetings: Array.from({ length: n }, (_, i) => meeting(`m${i}`, 's1', addDays('2026-09-01', i * 7), { durationMin: i === 0 ? 90 : 30 })) })
  check('four meetings give no usual length; five give the median', learn({ data: lengths(4), me: ME, touches: [], today: TODAY }).meetingMinutes === undefined && learn({ data: lengths(5), me: ME, touches: [], today: TODAY }).meetingMinutes?.value === 30)

  // The longest quiet stretch: five students with three days of work each.
  const quiet = (n: number): { data: AppData; touches: Touch[] } => ({
    data: { ...empty, students: Array.from({ length: n }, (_, i) => student(`s${i}`)) },
    touches: Array.from({ length: n }, (_, i) => ['2026-11-01', '2026-11-11', '2026-11-15'].map((day): Touch => ({ studentId: `s${i}`, day, kind: 'opened', count: 1 }))).flat(),
  })
  const q4 = learn({ ...quiet(4), me: ME, today: TODAY })
  const q5 = learn({ ...quiet(5), me: ME, today: TODAY })
  check('four students give no usual longest quiet stretch; five give it', q4.longestQuietDays === undefined && q5.longestQuietDays?.value === 10 && q5.longestQuietDays.n === 5, { q4: q4.longestQuietDays, q5: q5.longestQuietDays })
  check('…and a touch is the last day of work on a student', q5.students?.s0.lastTouchOn === '2026-11-15' && daysSinceTouch(q5, 's0', TODAY) === 18)
  const twoDays = quiet(5)
  twoDays.touches = twoDays.touches.filter((t) => t.day !== '2026-11-11')
  check('a student with two days of work does not count toward it', learn({ ...twoDays, me: ME, today: TODAY }).longestQuietDays === undefined)

  // When they work: twenty times.
  const stamps = (n: number): AppData => ({ ...empty, activity: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, at: new Date(2026, 10, 2 + (i % 3) * 7, 9 + (i % 8), 0, 0).toISOString(), studentId: 's1', actor: 'counselor' as const, text: 'Did something.', actorUser: ME })) })
  const w19 = learn({ data: stamps(19), me: ME, touches: [], today: TODAY })
  const w20 = learn({ data: stamps(20), me: ME, touches: [], today: TODAY })
  check('nineteen times give no working days or hours; twenty give them', w19.workDays === undefined && w19.workHours === undefined && w20.workDays?.n === 20 && w20.workHours?.n === 20, { w19, w20 })
  check('…the days are the ones they work (Mondays here) and the hours span their day', JSON.stringify(w20.workDays?.value) === '[1]' && w20.workHours?.value.from === 9 && w20.workHours.value.to === 17, w20)
  const someoneElse = { ...stamps(30), activity: stamps(30).activity.map((a) => ({ ...a, actorUser: OTHER })) }
  check('another counselor’s work is not this one’s', learn({ data: someoneElse, me: ME, touches: [], today: TODAY }).workDays === undefined)

  // How long a draft waits: five decided drafts with a known start.
  const proposals = (n: number): AppData => ({ ...empty, agentProposals: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, studentId: 's1', threadId: 't', kind: 'message' as const, payload: {}, rationale: '', sources: [], status: 'approved' as const, createdAt: `2026-11-${10 + i}T10:00:00.000Z`, decidedBy: ME, decidedAt: `2026-11-${10 + i}T${12 + i}:00:00.000Z` })) })
  const d4 = learn({ data: proposals(4), me: ME, touches: [], today: TODAY })
  const d5 = learn({ data: proposals(5), me: ME, touches: [], today: TODAY })
  check('four decided drafts give no usual wait; five give the median in hours', d4.draftWaitHours === undefined && d5.draftWaitHours?.value === 4 && d5.draftWaitHours.n === 5, { d4: d4.draftWaitHours, d5: d5.draftWaitHours })
  check('…and five decided assistant drafts are tallied', d4.drafts?.assistant === undefined && d5.drafts?.assistant?.unchanged === 5 && d5.drafts.assistant.n === 5, d5.drafts)

  // What they usually assign: a title after three meetings; lead time from five tasks.
  const assign = (n: number): AppData => ({
    ...empty,
    students: [student('s1')],
    meetings: Array.from({ length: n }, (_, i) => meeting(`m${i}`, 's1', addDays('2026-09-01', i * 14))),
    tasks: Array.from({ length: n }, (_, i) => [task(`t${i}`, 's1', i % 2 ? 'Send me your essay draft.' : 'send me your Essay draft', `m${i}`, addDays('2026-09-01', i * 14 + 7)), task(`u${i}`, 's1', `One-off ${'abcdefgh'[i]}`, `m${i}`, addDays('2026-09-01', i * 14 + 10))]).flat(),
  })
  const a2 = learn({ data: assign(2), me: ME, touches: [], today: TODAY })
  const a3 = learn({ data: assign(3), me: ME, touches: [], today: TODAY })
  check('a title after two meetings is not usual; after three it is, however it was typed', a2.usualTasks === undefined && a3.usualTasks?.length === 1 && a3.usualTasks[0].key === 'send me your essay draft' && a3.usualTasks[0].n === 3 && a3.usualTasks[0].meetings === 3, { a2: a2.usualTasks, a3: a3.usualTasks })
  check('…a title used once is never usual', !a3.usualTasks?.some((t) => t.key.startsWith('one off')))
  check('four tasks give no usual lead time; six give the median days to the due date', a2.taskLeadDays === undefined && a3.taskLeadDays?.n === 6 && a3.taskLeadDays.value === 9, { a2: a2.taskLeadDays, a3: a3.taskLeadDays })
  check('titles are matched without case, punctuation or numbers', normalizeTitle('  Send “UC PIQ 3 and 4” — draft! ') === 'send uc piq and draft')

  // Whether a parent update follows: five meetings with notes.
  const updates = (n: number, sent: number): AppData => ({
    ...empty,
    students: [student('s1')],
    meetings: Array.from({ length: n }, (_, i) =>
      meeting(`m${i}`, 's1', addDays('2026-09-01', i * 7), {
        ai: { decided: [], progress: [], watch: [], notes: [], notesReview: 'approved', draftTasks: [], parentUpdates: i < sent ? [{ id: `u${i}`, parentId: 'p', bodyEn: 'Hello.', review: 'approved', approval: by(ME) }] : [], profileChanges: [], source: { kind: 'placeholder', reason: 'check' } },
      }),
    ),
  })
  const u4 = learn({ data: updates(4, 4), me: ME, touches: [], today: TODAY })
  const u5 = learn({ data: updates(5, 4), me: ME, touches: [], today: TODAY })
  check('four meetings give no share; five give how many were followed by a parent update', u4.parentUpdateShare === undefined && u5.parentUpdateShare?.value === 0.8 && u5.parentUpdateShare.n === 5, { u4: u4.parentUpdateShare, u5: u5.parentUpdateShare })
  const twelve = learn({ data: updates(12, 2), me: ME, touches: [], today: TODAY })
  check('…of the last ten meetings only', twelve.parentUpdateShare?.n === 10 && twelve.parentUpdateShare.value === 0)

  // Drafts: five decided of a kind, and how each was decided.
  const decided = (n: number): AppData => ({
    ...empty,
    students: [student('s1')],
    meetings: [
      meeting('m1', 's1', '2026-11-01', {
        ai: {
          decided: [], progress: [], watch: [], notes: [], notesReview: 'approved', notesApproval: by(ME),
          draftTasks: Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Task ${i}`, category: 'planning' as const, owner: 'student' as const, dueDate: '2026-11-10', review: i === 0 ? ('dismissed' as const) : ('approved' as const), approval: i === 0 ? undefined : by(ME, `2026-11-01T1${i}:00:00`), original: i === 1 ? 'Task one, as drafted' : i === 2 ? 'Task 2' : undefined })),
          parentUpdates: [], profileChanges: [], source: { kind: 'placeholder', reason: 'check' },
        },
      }),
    ],
  })
  const t4 = learn({ data: decided(4), me: ME, touches: [], today: TODAY })
  const t5 = learn({ data: decided(5), me: ME, touches: [], today: TODAY })
  check('four decided drafts of a kind give no tally; five do', t4.drafts?.task === undefined && t5.drafts?.task?.n === 5, { t4: t4.drafts, t5: t5.drafts })
  check('…one discarded, one changed, three as written (a change put back is as written)', t5.drafts?.task?.discarded === 1 && t5.drafts.task.edited === 1 && t5.drafts.task.unchanged === 3, t5.drafts?.task)
  const theirs = decided(5)
  theirs.meetings[0].ai!.draftTasks = theirs.meetings[0].ai!.draftTasks.map((t) => (t.approval ? { ...t, approval: by(OTHER) } : t))
  theirs.meetings[0].ai!.notesApproval = by(OTHER)
  const notMine = learn({ data: theirs, me: ME, touches: [], today: TODAY })
  check('a meeting another counselor approved is not this counselor’s: no tally, no rhythm', notMine.drafts === undefined && notMine.students === undefined, notMine)
  const metByMe = learn({ data: theirs, me: ME, touches: [{ studentId: 's1', day: '2026-11-01', kind: 'met', count: 1 }], today: TODAY })
  check('…unless this counselor logged it that day', metByMe.students?.s1.lastMeetingOn === '2026-11-01')
  const noNames = decided(5)
  noNames.meetings[0].ai!.draftTasks = noNames.meetings[0].ai!.draftTasks.map((t) => (t.approval ? { ...t, approval: { by: 'Sarah Lindqvist', at: t.approval.at } } : t))
  noNames.meetings[0].ai!.notesApproval = { by: 'Sarah Lindqvist', at: '2026-11-01T10:00:00' }
  check('a meeting that names nobody counts for everyone in the firm', learn({ data: noNames, me: ME, touches: [], today: TODAY }).drafts?.task?.n === 5 && learn({ data: noNames, me: OTHER, touches: [], today: TODAY }).drafts?.task?.n === 5)

  // Rule reminders: a log, because the outbox does not say whether the text was changed.
  let log = {}
  for (let i = 0; i < 45; i++) log = withReminderDecision(log, { kind: 'reminder_upcoming', outcome: i === 44 ? 'edited' : 'unchanged', at: `2026-11-01T00:${String(i).padStart(2, '0')}:00` })
  const r = learn({ data: empty, me: ME, touches: [], today: TODAY, prior: log })
  check('rule reminders are tallied from the last twenty decided, and the log keeps forty', r.drafts?.reminder_upcoming?.n === 20 && r.drafts.reminder_upcoming.edited === 1 && r.drafts.reminder_upcoming.unchanged === 19 && r.reminderLog?.length === 40, r.drafts)
  check('…and a kind nobody decided has no tally', r.drafts?.reminder_late === undefined)
}

// ── Forgetting ──────────────────────────────────────────────────────────────
{
  const data: AppData = { ...empty, students: [student('s1')], meetings: Array.from({ length: 6 }, (_, i) => meeting(`m${i}`, 's1', addDays('2026-09-01', i * 14))) }
  const before = learn({ data, me: ME, touches: [], today: TODAY })
  check('before forgetting: a usual length and a rhythm with the student', before.meetingMinutes?.value === 45 && before.students?.s1.usualGapDays?.value === 14)
  const forgotten: Forgotten[] = [{ key: 'meetingMinutes', until: addDays(TODAY, 30) }, { key: 'student:s1', until: addDays(TODAY, 30) }]
  const after = learn({ data, me: ME, touches: [], today: TODAY, forgotten })
  check('a forgotten value is gone, and so is a forgotten student’s rhythm', after.meetingMinutes === undefined && after.students === undefined, after)
  const day29 = learn({ data, me: ME, touches: [], today: addDays(TODAY, 29), forgotten })
  const day30 = learn({ data, me: ME, touches: [], today: addDays(TODAY, 30), forgotten })
  check('it is not learned again for 30 days, and is on the 30th', day29.meetingMinutes === undefined && day30.meetingMinutes?.value === 45 && day30.students?.s1 !== undefined, { day29, day30 })
  check('…the rest is untouched', isForgotten(forgotten, 'meetingMinutes', TODAY) && !isForgotten(forgotten, 'workDays', TODAY))
  let log = {}
  for (let i = 0; i < 6; i++) log = withReminderDecision(log, { kind: 'reminder_late', outcome: 'unchanged', at: `2026-11-0${i + 1}T00:00:00` })
  const cleared = learn({ data: empty, me: ME, touches: [], today: TODAY, prior: log, forgotten: [{ key: 'drafts:reminder_late', until: addDays(TODAY, 30) }] })
  check('forgetting a kind of reminder starts its count again', cleared.drafts === undefined && cleared.reminderLog === undefined, cleared)
}

// ── Touches: one number a student, day and kind ─────────────────────────────
{
  const batch: TouchBatch = new Map()
  const opened = new Set<string>()
  const first = addTouch(batch, opened, 's1', 'opened', TODAY)
  const second = addTouch(batch, opened, 's1', 'opened', TODAY)
  check('two opens of one student in a day count once', first && !second && batch.size === 1 && [...batch.values()][0].count === 1)
  addTouch(batch, opened, 's1', 'task', TODAY)
  addTouch(batch, opened, 's1', 'task', TODAY)
  addTouch(batch, opened, 's2', 'opened', TODAY)
  const waiting = takeBatch(batch)
  check('the other four kinds count up, and another student is their own', waiting.length === 3 && waiting.find((t) => t.kind === 'task')?.count === 2 && batch.size === 0, waiting)
  check('a touch holds a student, a day, a kind and a count, and nothing else', waiting.every((t) => Object.keys(t).sort().join() === 'count,day,kind,studentId'))
  check('after the batch is written, the same student is still not opened twice that day', !addTouch(batch, opened, 's1', 'opened', TODAY))
  check('…and is the next day', addTouch(batch, new Set(), 's1', 'opened', addDays(TODAY, 1)))
  check('a touch with no student is nothing', !addTouch(batch, opened, '', 'met', TODAY))
  const remembered = openedFrom(JSON.stringify({ day: TODAY, keys: [`s1|${TODAY}|opened`] }), TODAY)
  check('a reload remembers who was opened today, and forgets yesterday', remembered.size === 1 && openedFrom(JSON.stringify({ day: addDays(TODAY, -1), keys: ['x'] }), TODAY).size === 0 && openedFrom('not json', TODAY).size === 0)
  const merged = mergeTouches([{ studentId: 's1', day: TODAY, kind: 'task', count: 2 }, { studentId: 's1', day: TODAY, kind: 'opened', count: 1 }], [{ studentId: 's1', day: TODAY, kind: 'task', count: 1 }, { studentId: 's1', day: TODAY, kind: 'opened', count: 1 }])
  check('stored and waiting touches are one list: counts add, "opened" stays one', merged.length === 2 && merged.find((t) => t.kind === 'task')?.count === 3 && merged.find((t) => t.kind === 'opened')?.count === 1, merged)
  check('the five words are the five the database allows', TOUCH_KINDS.join() === 'opened,met,messaged,task,file' && TOUCH_KINDS.every((k) => src('supabase/migrations/20261214000001_counselor_profile.sql').includes(`'${k}'`)))
  const sql = src('supabase/migrations/20261214000001_counselor_profile.sql')
  check('…and the statuses and kinds of an observation fit its columns', OBSERVATION_STATUSES.every((s) => sql.includes(`'${s}'`)) && OBSERVATION_KINDS.every((k) => k.length <= 40) && DRAFT_KINDS.length === 9)
}

// ── What is stored is read forgivingly ──────────────────────────────────────
{
  const stated = readStated({ words: 'x'.repeat(2000), samples: [{ text: 'Dear Mrs. Okafor, a short note.', to: 'parent', language: 'en' }, { text: '', to: 'parent', language: 'en' }, { text: 'Hi', to: 'teacher', language: 'en' }, { text: 'a', to: 'student', language: 'en' }, { text: 'b', to: 'student', language: 'zh-Hant' }, { text: 'c', to: 'student', language: 'en' }], stopped: [{ kind: 'rhythm', studentId: 's1' }, { kind: 'made up' }], forgotten: [{ key: 'meetingMinutes', until: '2027-01-02' }, { key: 'x', until: 'soon' }], extra: 'dropped' })
  check('what the counselor typed is cut to 1,500 characters', stated.words.length === 1500)
  check('at most three examples, and one that does not fit is dropped without losing the rest', stated.samples.length === 3 && stated.samples[0].text.startsWith('Dear') && stated.samples[1].text === 'a', stated.samples)
  check('an unknown kind or a bad date is dropped, the rest kept', stated.stopped.length === 1 && stated.forgotten.length === 1 && !('extra' in stated))
  check('nothing stored, or something unreadable, is an empty profile', JSON.stringify(readStated(null)) === JSON.stringify({ words: '', samples: [], stopped: [], forgotten: [] }) && JSON.stringify(readStated('junk')) === JSON.stringify(readStated(undefined)))
  const learned = readLearned({ asOf: TODAY, meetingMinutes: { value: 45, n: 6 }, workDays: 'most days', drafts: { task: { unchanged: 3, edited: 1, discarded: 1, n: 5 } }, somethingNew: 1 })
  check('a learned value that does not fit is absent, and the others are kept', learned.meetingMinutes?.value === 45 && !('workDays' in learned) && learned.drafts?.task.n === 5 && !('somethingNew' in learned), learned)
  check('nothing learned reads as nothing, with no empty keys', JSON.stringify(readLearned(undefined)) === '{}' && JSON.stringify(readLearned([])) === '{}')
}

// ── Where the tables are read, and where they are not ───────────────────────
{
  const tables = /counselor_profiles|counselor_touches|observations|record_touches/
  check('loading the firm does not read the three tables', !tables.test(src('shared/caseload.ts')) && !tables.test(src('src/data/repo.ts')))
  check('…and neither does the student’s page, the assistant, the dispatcher or a transport', !tables.test(src('server/studentLink.ts')) && !tables.test(src('server/dispatch.ts')) && !tables.test(src('api/student.ts')))
  const reader = src('server/profile.ts')
  check('the server reads a profile as the caller, for the caller’s own firm and user id, and never through the service role', reader.includes('caller.client.from(\'counselor_profiles\')') && reader.includes(".eq('firm_id', caller.firmId).eq('user_id', caller.userId)") && !reader.includes('serviceClient'))
  const link = src('server/studentLink.ts')
  check('the student’s page is still handed a recap’s summary and next steps only, so no drafted original goes with it', link.includes("recap: { summary: recap.summary, nextSteps: recap.nextSteps ?? [], review: 'approved' }") && !/\boriginal\b|notesOriginal/.test(link))
  const touches = src('src/services/touches.ts')
  check('a touch never throws and never waits: the store calls it and carries on', /export function touch\([^)]*\): void \{\s*try \{/.test(touches) && !/await/.test(touches.slice(touches.indexOf('export function touch('), touches.indexOf('export const waitingTouches'))))
  const store = src('src/store/store.ts')
  check('the store only counts: it does not read the profile or wait on it', !/services\/profile'/.test(store) && !/await touch|await reminderDecided/.test(store))
  check('nothing kept about a counselor is put in a log', !/console\./.test(src('src/services/profile.ts') + src('src/services/profileBackend.ts') + touches + reader))
}

// ── With the three tables missing, the app is the same ──────────────────────
{
  const asked: string[] = []
  let tablesThere = false
  const rows: Record<string, unknown[]> = { counselor_profiles: [], counselor_touches: [], observations: [] }
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    const name = /\/rest\/v1\/(?:rpc\/)?([a-z_]+)/.exec(url)?.[1] ?? ''
    asked.push(`${method} ${name}`)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (name in rows || name === 'record_touches') {
      // What the database answers before the migration is pushed.
      if (!tablesThere) return json({ code: name === 'record_touches' ? 'PGRST202' : 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache` }, 404)
      if (name === 'record_touches') return json(1)
      if (method === 'GET') return json(url.includes('counselor_profiles') ? null : rows[name])
      return json(method === 'DELETE' ? null : [])
    }
    return json(null)
  }) as typeof fetch

  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
  const { attempt, emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
  const backendModule = (await vite.ssrLoadModule('/src/services/profileBackend.ts')) as typeof import('../src/services/profileBackend')
  const profile = (await vite.ssrLoadModule('/src/services/profile.ts')) as typeof import('../src/services/profile')
  const touching = (await vite.ssrLoadModule('/src/services/touches.ts')) as typeof import('../src/services/touches')
  const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')
  const auth = supabase.auth as unknown as Record<string, unknown>
  auth.getSession = async () => ({ data: { session: { user: { id: ME }, access_token: 't' } }, error: null })
  auth.refreshSession = async () => ({ data: { session: { user: { id: ME } } }, error: null })
  backendModule.setProfileBackend(backendModule.databaseBackend)

  const notices: unknown[] = []
  onNotify((notice) => notices.push(notice))
  const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah' }
  useStore.setState({ account: { status: 'ready', userId: ME, email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), firm } })

  let threw: unknown
  try {
    await profile.loadProfile()
  } catch (error) {
    threw = error
  }
  const state = () => profile.useProfileStore.getState()
  check('with the tables missing the profile loads as empty, with no error', threw === undefined && state().status === 'ready' && state().profile.stated.words === '' && state().observations.length === 0 && state().touches.length === 0, { threw: String(threw), state: state() })
  check('…the three tables were asked for, and answered "not there"', ['counselor_profiles', 'counselor_touches', 'observations'].every((t) => asked.includes(`GET ${t}`)), asked)
  check('…what is counted from an empty firm is kept on the page, and the write that failed is dropped', state().profile.learned.asOf !== undefined && asked.some((a) => a === 'POST counselor_profiles'), asked)

  const saved = await attempt(() => useStore.getState().addStudent({ firstName: 'Rosa', lastName: 'Delgado', gradYear: 2027, school: 'Marlow Ridge High School', city: 'San Jose', preferredChannel: 'email' }))
  check('a save lands', saved.ok && useStore.getState().data.students.length === 1, saved)
  const rosa = useStore.getState().data.students[0].id
  touching.touch(rosa, 'opened')
  touching.touch(rosa, 'opened')
  useStore.getState().addTask({ studentId: rosa, title: 'Draft the first essay', dueDate: addDays(TODAY, 7), owner: 'student' } as Parameters<ReturnType<typeof useStore.getState>['addTask']>[0])
  await useStore.getState().whenSaved()
  check('opening a student and adding a task count three touches as two rows, waiting to be written', touching.waitingTouches().length === 2 && touching.waitingTouches().every((t) => t.count === 1 && t.studentId === rosa), touching.waitingTouches())
  check('…and the task was saved all the same', useStore.getState().data.tasks.length === 1)
  let flushThrew: unknown
  try {
    await touching.flushTouches()
  } catch (error) {
    flushThrew = error
  }
  check('the touches are written, refused, and dropped without a word', flushThrew === undefined && asked.includes('POST record_touches') && touching.waitingTouches().length === 0, asked.slice(-3))
  check('saving what the counselor typed says it did not land, and keeps it on the page', (await profile.saveStated({ words: 'I meet every student twice a month.' })) === false && state().profile.stated.words.startsWith('I meet'))
  check('an observation that cannot be stored is not shown as stored', (await profile.addObservations([{ kind: 'heavy_day', fact: { meetings: 4 }, key: 'heavy_day:2026-12-04' }])).length === 0)
  check('forgetting everything says it did not happen', (await profile.forgetEverything()) === false)
  check('none of it put a notice on the page', notices.length === 0, notices)

  // The same calls once the tables are there.
  tablesThere = true
  profile.resetProfile()
  await profile.loadProfile()
  check('with the tables there the same load is ready and empty for a new counselor', state().status === 'ready' && state().owner === ME)
  check('…and what they typed is saved', (await profile.saveStated({ words: 'I meet every student twice a month.' })) === true)

  // A rule reminder the counselor decided is added to their log.
  const signals = (await vite.ssrLoadModule('/src/lib/profile/signals.ts')) as typeof import('../src/lib/profile/signals')
  signals.reminderDecided({ kind: 'reminder_late', outcome: 'unchanged' })
  signals.reminderDecided({ kind: 'reminder_late', outcome: 'edited' })
  await new Promise((r) => setTimeout(r, 20))
  const logged = state().profile.learned.reminderLog ?? []
  check('a decided rule reminder is added to the counselor’s log, as written or changed', logged.length === 2 && logged[0].outcome === 'unchanged' && logged[1].outcome === 'edited' && logged.every((d) => d.kind === 'reminder_late'), logged)

  // What the store keeps when a draft is changed.
  const s = useStore.getState()
  const meetingId = s.addMeeting({ studentId: rosa, title: 'Check-in', date: TODAY, time: '16:00', durationMin: 45 } as Parameters<typeof s.addMeeting>[0])
  s.completeMeeting(meetingId, 'Rosa will draft the first essay by Friday.')
  s.setMeetingDrafts(meetingId, {
    ai: { decided: ['Start the essay'], progress: [], watch: [], notes: [], notesReview: 'pending', draftTasks: [{ id: 'd1', title: 'Draft the first essay', category: 'essay', owner: 'student', dueDate: addDays(TODAY, 7), review: 'pending' }], parentUpdates: [{ id: 'u1', parentId: 'p1', bodyEn: 'Hello Helen, Rosa is starting her essay.', review: 'pending' }], profileChanges: [], source: { kind: 'placeholder', reason: 'check' } },
    recap: { summary: 'Thanks for today, Rosa.', nextSteps: ['Draft the first essay'], review: 'pending' },
  } as Parameters<typeof s.setMeetingDrafts>[1])
  const ai = () => useStore.getState().data.meetings.find((m) => m.id === meetingId)!
  check('a draft nobody changed keeps no original', ai().ai?.draftTasks[0].original === undefined && ai().ai?.parentUpdates[0].original === undefined && ai().recap?.original === undefined && ai().ai?.notesOriginal === undefined)
  s.updateDraftTask(meetingId, 'd1', { title: 'Draft the first essay by Friday' })
  s.updateDraftTask(meetingId, 'd1', { title: 'Draft the first essay by Friday noon' })
  s.updateDraftTask(meetingId, 'd1', { dueDate: addDays(TODAY, 5) })
  s.updateParentUpdate(meetingId, 'u1', { bodyEn: 'Hello Helen, Rosa has started her essay.' })
  s.updateRecap(meetingId, { summary: 'Thanks for today, Rosa. Good start.' })
  s.updateMeetingNotes(meetingId, { decided: ['Start the essay this week'] })
  check('the first change keeps the text as drafted, and later changes do not replace it', ai().ai?.draftTasks[0].original === 'Draft the first essay' && ai().ai?.parentUpdates[0].original === 'Hello Helen, Rosa is starting her essay.' && ai().recap?.original === 'Thanks for today, Rosa.\nDraft the first essay', ai())
  check('…for the notes too', typeof ai().ai?.notesOriginal === 'string' && ai().ai!.notesOriginal!.includes('Start the essay'))
  const counted = learn({ data: { ...useStore.getState().data, meetings: useStore.getState().data.meetings.map((m) => (m.id === meetingId && m.ai ? { ...m, ai: { ...m.ai, draftTasks: [{ ...m.ai.draftTasks[0], review: 'approved' as const, approval: by(ME) }] } } : m)) }, me: ME, touches: [], today: TODAY })
  check('a meeting logged today counts as the last meeting', counted.students?.[rosa]?.lastMeetingOn === TODAY, counted.students)
  await useStore.getState().whenSaved()
  check('logging the meeting counted a "met" touch', touching.waitingTouches().some((t) => t.kind === 'met' && t.studentId === rosa), touching.waitingTouches())

  // On a student's own page nothing is counted.
  touching.setTouchesOn(false)
  touching.touch(rosa, 'opened')
  check('with no counselor signed in, nothing is counted', touching.waitingTouches().length === 0)
  await vite.close()
}

// ── What it has learned, as sentences (Settings, How I work) ────────────────
{
  const people = [{ id: 's1', firstName: 'Nora' }, { id: 's2', firstName: 'Maya' }]
  const full: LearnedProfile = {
    meetingMinutes: { value: 45, n: 13 },
    workDays: { value: [1, 2, 3, 4, 5], n: 120 },
    workHours: { value: { from: 9, to: 18 }, n: 120 },
    draftWaitHours: { value: 5, n: 12 },
    parentUpdateShare: { value: 0.7, n: 10 },
    usualTasks: [{ title: 'Send the activities list', key: 'send the activities list', n: 4, meetings: 9 }],
    taskLeadDays: { value: 10, n: 8 },
    longestQuietDays: { value: 12, n: 8 },
    drafts: { parent_update: { unchanged: 9, edited: 2, discarded: 1, n: 12 } },
    students: { s1: { meetings: 5, usualGapDays: { value: 14, n: 4 } }, s2: { meetings: 2, lastMeetingOn: '2026-11-20' }, gone: { meetings: 6, usualGapDays: { value: 7, n: 5 } } },
  }
  const lines = learnedSentences(full, people, TODAY)
  const text = (key: string) => lines.find((l) => l.key === key)?.text
  check('a student’s rhythm is the sentence the brief gives', text('student:s1') === 'You usually meet Nora every 14 days, from 5 meetings.', text('student:s1'))
  check('a student with no usual gap, or no longer in the firm, has no sentence', text('student:s2') === undefined && text('student:gone') === undefined)
  check('meeting length', text('meetingMinutes') === 'Your meetings usually run 45 minutes, from 13 meetings.', text('meetingMinutes'))
  check('days of work, as a run', text('workDays') === 'You usually work in Platinum on Monday to Friday, from 120 actions.', text('workDays'))
  check('hours of work, as a clock reads them', text('workHours') === 'You usually work in Platinum from 9am to 6pm, from 120 actions.', text('workHours'))
  check('how long a draft waits', text('draftWaitHours') === 'A draft usually waits 5 hours before you decide it, from 12 drafts.', text('draftWaitHours'))
  check('the share of meetings with a parent update is a percentage', text('parentUpdateShare') === 'A parent update followed 70% of your last 10 meetings.', text('parentUpdateShare'))
  check('a usual task', text('usualTask:send the activities list') === 'After a meeting you often assign “Send the activities list”: 4 times in 9 meetings.', text('usualTask:send the activities list'))
  check('the usual days to a task’s due date', text('taskLeadDays') === 'Tasks from a meeting are usually due 10 days later, from 8 tasks.', text('taskLeadDays'))
  check('the usual longest quiet stretch', text('longestQuietDays') === 'The longest you usually go between days of work on one student is 12 days, from 8 students.', text('longestQuietDays'))
  check('how a kind of draft was decided', text('drafts:parent_update') === 'Of your last 12 parent updates, you approved 9 as written, changed 2 and discarded 1.', text('drafts:parent_update'))
  check('one sentence a value, and a key on each', lines.length === 10 && new Set(lines.map((l) => l.key)).size === 10, lines.length)

  const one = learnedSentences({ meetingMinutes: { value: 1, n: 1 }, draftWaitHours: { value: 1, n: 1 }, taskLeadDays: { value: 1, n: 1 }, longestQuietDays: { value: 1, n: 1 }, students: { s1: { meetings: 1, usualGapDays: { value: 1, n: 1 } } }, usualTasks: [{ title: 'Call', key: 'call', n: 1, meetings: 1 }] }, people, TODAY).map((l) => l.text).join(' ')
  check('one of a thing is singular', one.includes('1 minute,') && one.includes('1 meeting.') && one.includes('1 hour ') && one.includes('1 draft.') && one.includes('1 day later') && one.includes('1 task.') && one.includes('1 student.') && one.includes('every 1 day,') && one.includes('1 time in 1 meeting.') && !/\b1 (minutes|meetings|hours|drafts|days|tasks|students|times)\b/.test(one), one)
  check('a wait under an hour, and one of days', learnedSentences({ draftWaitHours: { value: 0.4, n: 6 } }, [], TODAY)[0].text.includes('waits under an hour') && learnedSentences({ draftWaitHours: { value: 72, n: 6 } }, [], TODAY)[0].text.includes('waits 3 days'))
  check('days that are not a run are listed', daysPhrase([1, 3, 6]) === 'Monday, Wednesday and Saturday' && daysPhrase([1, 2]) === 'Monday and Tuesday' && daysPhrase([6, 0, 5]) === 'Friday to Sunday' && daysPhrase([0, 1, 2, 3, 4, 5, 6]) === 'every day' && daysPhrase([]) === '', [daysPhrase([1, 3, 6]), daysPhrase([6, 0, 5])])
  check('every day reads without "on"', learnedSentences({ workDays: { value: [0, 1, 2, 3, 4, 5, 6], n: 30 } }, [], TODAY)[0].text === 'You usually work in Platinum every day, from 30 actions.')
  check('hours: morning, afternoon, noon and midnight', hourPhrase(9) === '9am' && hourPhrase(18) === '6pm' && hourPhrase(12) === 'noon' && hourPhrase(0) === 'midnight' && hourPhrase(24) === 'midnight' && hourPhrase(23) === '11pm')
  check('an absent value has no sentence, and an empty profile has none', learnedSentences({}, people, TODAY).length === 0 && learnedSentences({ asOf: TODAY, students: { s1: { meetings: 0 } }, usualTasks: [], drafts: {} }, people, TODAY).length === 0)
  check('with nothing learned the page says what will show, with no number in it', NOTHING_LEARNED.startsWith('Nothing yet.') && !/\d/.test(NOTHING_LEARNED))

  // Every sentence the file can write, with every kind of draft: none judges the number it gives.
  const everyDraft = Object.fromEntries(DRAFT_KINDS.map((k) => [k, { unchanged: 3, edited: 1, discarded: 1, n: 5 }]))
  const all = [...learnedSentences({ ...full, drafts: everyDraft }, people, TODAY).map((l) => l.text), ...Object.values(OBSERVATION_LABEL), ...Object.values(DRAFT_KIND_PLURAL), NOTHING_LEARNED]
  const judging = all.filter((t) => /\b(only|just|rarely|never|seldom|ignored|forgot|neglect)\b|haven't bothered|!/i.test(t))
  check('no sentence judges: no "only", "just", "rarely", and no exclamation mark', judging.length === 0, judging)
  check('every kind of draft and of observation has its words', DRAFT_KINDS.every((k) => DRAFT_KIND_PLURAL[k]) && OBSERVATION_KINDS.every((k) => OBSERVATION_LABEL[k]))
  check('each sentence ends with its count and a full stop', learnedSentences({ ...full, drafts: everyDraft }, people, TODAY).every((l) => /\d[^.]*\.$/.test(l.text)))

  // The same sentences survive what the server and the database hand back.
  check('a profile read back from storage gives the same sentences', same(learnedSentences(readLearned(JSON.parse(JSON.stringify(full))) as LearnedProfile, people, TODAY), lines))
}

console.log(failed === 0 ? `\nAll ${count} profile checks passed.` : `\n${failed} of ${count} profile checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
