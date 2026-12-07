// Offline checks for the one activity model (shared/studentActivity.ts) and
// the browser's records (src/lib/activityRecords.ts, src/lib/studentActivity.ts).
// No model, no network, no database: invented records only.
//
//   node --import tsx scripts/test-student-activity.ts   (also part of npm run test:notes)

import { readFileSync } from 'node:fs'
import { activityRecords } from '../src/lib/activityRecords.js'
import { newRows, studentActivity } from '../src/lib/studentActivity.js'
import { BRIEFING_QUIET, BRIEFING_STUDENTS, briefingStudents } from '../src/lib/briefing.js'
import { changesLines, changesWords, emptyRecords, itemWords, lastWorkingDay, profileFields, quietWords, studentActivityReport, type ActivityRecords } from '../shared/studentActivity.js'
import type { AppData } from '../src/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const text = (x: unknown) => JSON.stringify(x)

// Monday, Dec 7, 2026: the last working day is Friday, Dec 4.
const TODAY = '2026-12-07'
const day = (n: number) => new Date(Date.parse(`${TODAY}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const at = (n: number, hh = '15') => `${day(n)}T${hh}:00:00.000Z`

// ── The last working day ────────────────────────────────────────────────────
check('Monday looks back to Friday', lastWorkingDay('2026-12-07') === '2026-12-04')
check('Tuesday looks back to Monday', lastWorkingDay('2026-12-08') === '2026-12-07')
check('Sunday looks back to Friday', lastWorkingDay('2026-12-06') === '2026-12-04')
check('Saturday looks back to Friday', lastWorkingDay('2026-12-05') === '2026-12-04')

// ── An invented caseload ────────────────────────────────────────────────────
const MAYA = 'st-maya'
const OWEN = 'st-owen'
const LENA = 'st-lena'
const ARCHIVED = 'st-gone'
const QUIET_NONE = 'st-none'
const ESSAY = 'doc-ps'
const ESSAY_2 = 'doc-why'
const SECRET = 'The lighthouse keeper’s daughter counted every wave'

const records: ActivityRecords = {
  ...emptyRecords(),
  students: [
    { id: MAYA, firstName: 'Maya', lastName: 'Ortega' },
    { id: OWEN, firstName: 'Owen', lastName: 'Fairley' },
    { id: LENA, firstName: 'Lena', lastName: 'Brandt' },
    { id: ARCHIVED, firstName: 'Ari', lastName: 'Gone', archived: true },
    { id: QUIET_NONE, firstName: 'Noa', lastName: 'Pell' },
  ],
  tasks: [
    // Maya finished two tasks and an essay step since Friday; one older done task is outside the window.
    { id: 't1', studentId: MAYA, owner: 'student', status: 'done', dueDate: day(3), createdOn: day(-20), completedOn: day(-1), completedBy: 'student' },
    { id: 't2', studentId: MAYA, owner: 'student', status: 'done', dueDate: day(5), createdOn: day(-20), completedOn: day(0), completedBy: 'student' },
    { id: 't3', studentId: MAYA, owner: 'student', status: 'done', dueDate: day(5), createdOn: day(-20), completedOn: day(-6), completedBy: 'student' },
    { id: 'step', studentId: MAYA, owner: 'student', status: 'done', dueDate: day(2), createdOn: day(-10), completedOn: day(-2), completedBy: 'student', essayId: ESSAY },
    // Owen: a task of his went late on Saturday, one new task was added; he has done nothing for 12 days.
    { id: 't4', studentId: OWEN, owner: 'student', status: 'todo', dueDate: day(-2), createdOn: day(-30) },
    { id: 't5', studentId: OWEN, owner: 'student', status: 'todo', dueDate: day(10), createdOn: day(-1) },
    { id: 't6', studentId: OWEN, owner: 'student', status: 'done', dueDate: day(-12), createdOn: day(-30), completedOn: day(-12), completedBy: 'student' },
    // Lena: a parent finished one.
    { id: 't7', studentId: LENA, owner: 'parent', status: 'done', dueDate: day(1), createdOn: day(-9), completedOn: day(-3), completedBy: 'parent' },
    // The archived student's work never shows.
    { id: 't8', studentId: ARCHIVED, owner: 'student', status: 'done', dueDate: day(1), createdOn: day(-9), completedOn: day(0), completedBy: 'student' },
    // Noa: an open task due in 20 days, and nothing on record at all.
    { id: 't9', studentId: QUIET_NONE, owner: 'student', status: 'todo', dueDate: day(20), createdOn: day(-90) },
  ],
  files: [
    { id: 'f1', studentId: MAYA, kind: 'transcript', addedOn: day(-1), by: 'student' },
    { id: 'f2', studentId: LENA, kind: 'score_report', addedOn: day(0), by: 'counselor' },
    { id: 'f3', studentId: LENA, kind: 'other', addedOn: day(-30), by: 'student' },
  ],
  versions: [
    // Maya's personal statement: 400 words before the window, then 520 and 580 in it: grew by 180.
    { documentId: ESSAY, studentId: MAYA, source: 'student', createdAt: at(-10), wordCount: 400 },
    { documentId: ESSAY, studentId: MAYA, source: 'student', createdAt: at(-2), wordCount: 520 },
    { documentId: ESSAY, studentId: MAYA, source: 'student', createdAt: at(0, '09'), wordCount: 580 },
    // Lena's essay cut by a counselor, and changed in its Google Doc.
    { documentId: ESSAY_2, studentId: LENA, source: 'counselor', createdAt: at(-5), wordCount: 700 },
    { documentId: ESSAY_2, studentId: LENA, source: 'counselor', createdAt: at(-1), wordCount: 640 },
  ],
  comments: [
    { documentId: ESSAY, studentId: MAYA, byStudent: true, createdAt: at(-1) },
    { documentId: ESSAY, studentId: MAYA, byStudent: false, createdAt: at(-1, '16') },
  ],
  reviews: [{ documentId: ESSAY, studentId: MAYA, sentAt: at(-6), finishedAt: at(-1) }],
  plans: [{ documentId: ESSAY_2, studentId: LENA, savedAt: at(0), byStudent: false }],
  stories: [{ id: 's1', studentId: MAYA, createdAt: at(-2), byStudent: true }],
  messages: [
    { studentId: MAYA, from: 'student', createdAt: at(-1) },
    { studentId: MAYA, from: 'counselor', createdAt: at(-1, '18') },
    { studentId: OWEN, from: 'student', createdAt: at(-12) },
  ],
  sent: [{ studentId: LENA, toKind: 'parent', sentAt: at(-1) }],
  colleges: [
    { id: 'c1', studentId: LENA, addedAt: at(-2), deadline: day(40), status: 'considering' },
    { id: 'c2', studentId: OWEN, deadline: day(12), status: 'in_progress' },
    { id: 'c3', studentId: OWEN, deadline: day(5), status: 'submitted' },
  ],
  listDrafts: [{ studentId: LENA, approvedAt: at(-1) }],
  meetings: [
    { id: 'm1', studentId: LENA, date: day(-3), status: 'completed' },
    { id: 'm2', studentId: OWEN, date: day(1), status: 'scheduled' },
  ],
  promises: [
    { id: 'p1', studentId: OWEN, who: 'student', status: 'open', due: day(-1) },
    { id: 'p2', studentId: MAYA, who: 'student', status: 'done', doneAt: at(-1) },
    { id: 'p3', studentId: MAYA, who: 'student', status: 'open', taskId: 't2' },
  ],
  profile: [{ studentId: LENA, at: at(-1), by: 'counselor', fields: ['GPA', 'Activities'] }],
}

const report = studentActivityReport(records, { since: lastWorkingDay(TODAY), today: TODAY })
const of = (id: string) => report.changed.find((s) => s.studentId === id)
const maya = of(MAYA)!
const owen = of(OWEN)
const lena = of(LENA)!
const kinds = (s: { items: { kind: string; who: string; count: number }[] } | undefined) => Object.fromEntries((s?.items ?? []).map((i) => [`${i.kind}:${i.who}`, i.count]))

check('Maya is the most notable: her own work since Friday', report.changed[0]?.studentId === MAYA, text(report.changed.map((s) => s.name)))
check('the archived student is left out everywhere', !report.changed.some((s) => s.studentId === ARCHIVED) && !report.quiet.some((s) => s.studentId === ARCHIVED))
check('tasks finished in the window, by the student; an older one is not counted', kinds(maya)['task_done:student'] === 2, text(kinds(maya)))
check('an essay step done is its own kind, linked to the essay', kinds(maya)['step_done:student'] === 1 && maya.items.find((i) => i.kind === 'step_done')!.to === `/app/students/${MAYA}/essays/${ESSAY}`)
const grew = maya.items.find((i) => i.kind === 'essay_saved')!
check('essay words from the saved counts against the version before the window: grew by 180', grew.words?.added === 180 && grew.words?.cut === 0 && grew.count === 2 && grew.essays === 1, text(grew))
check('…and it reads "essay grew by 180 words"', itemWords(grew) === 'essay grew by 180 words', itemWords(grew))
check('a transcript the student added', kinds(maya)['file_added:student'] === 1 && itemWords(maya.items.find((i) => i.kind === 'file_added')!) === 'added a transcript')
check('comments by the student and by a counselor are told apart', kinds(maya)['essay_comment:student'] === 1 && kinds(maya)['essay_comment:counselor'] === 1)
check('a review finished by the student counts; one sent before the window does not', kinds(maya)['review_settled:student'] === 1 && kinds(maya)['review_sent:counselor'] === undefined)
check('a story the student added', kinds(maya)['story_added:student'] === 1)
check('a message from the student and a reply', kinds(maya)['message_in:student'] === 1 && kinds(maya)['message_reply:counselor'] === 1)
check('a promise kept in the window; one linked to a task done in the window is kept too', kinds(maya)['promise_done:student'] === 2, text(kinds(maya)))
check('the student’s own count leaves out the counselor’s', maya.byStudent === 2 + 1 + 2 + 1 + 1 + 1 + 1 + 1 + 2, String(maya.byStudent))
check('the line in plain words, most notable first, at most four parts', changesWords(maya).startsWith('finished 2 tasks') && changesWords(maya).split(', ').length === 5 && /and \d+ more$/.test(changesWords(maya)), changesWords(maya))

check('Owen: a task of his went late on Saturday, and a new task', kinds(owen)['task_late:student'] === 1 && kinds(owen)['task_added:counselor'] === 1, text(kinds(owen)))
check('Owen: his promise went overdue in the window', kinds(owen)['promise_overdue:student'] === 1)
check('Lena: a parent finished a task, a counselor cut her essay, a score report, a plan saved, a college and a list, a meeting, a message sent, the profile', kinds(lena)['task_done:parent'] === 1 && kinds(lena)['essay_saved:counselor'] === 1 && kinds(lena)['file_added:counselor'] === 1 && kinds(lena)['plan_saved:counselor'] === 1 && kinds(lena)['college_added:counselor'] === 1 && kinds(lena)['college_list:counselor'] === 1 && kinds(lena)['meeting_held:counselor'] === 1 && kinds(lena)['message_sent:counselor'] === 1 && kinds(lena)['profile:counselor'] === 1, text(kinds(lena)))
const cut = lena.items.find((i) => i.kind === 'essay_saved')!
check('the counselor’s edit counts words cut, and says who', cut.words?.cut === 60 && itemWords(cut) === 'essay edited by a counselor', text(cut))
check('a profile change names fields, never values, and who', itemWords(lena.items.find((i) => i.kind === 'profile')!) === 'a counselor updated the profile (GPA, Activities)')
check('a message sent through the outbox says it came from the firm', itemWords(lena.items.find((i) => i.kind === 'message_sent')!) === '1 message from the firm')
{
  // Every firm-side or parent-side item names who did it, so none reads as the student's own; the few neutral ones say what happened, not who.
  const NEUTRAL = new Set(['meeting_held', 'college_list', 'college_added'])
  const kinds = ['task_done', 'task_added', 'task_late', 'step_done', 'file_added', 'essay_saved', 'essay_comment', 'review_sent', 'plan_saved', 'story_added', 'message_reply', 'message_sent', 'college_added', 'college_list', 'meeting_held', 'promise_done', 'promise_overdue', 'profile'] as const
  const bad = kinds.flatMap((kind) => (['counselor', 'parent'] as const).map((who) => ({ kind, who, says: itemWords({ kind, who, count: 2, at: TODAY, to: '/app', fileKinds: ['transcript'], essays: 1, words: { added: 5, cut: 0 } }) }))).filter((x) => !NEUTRAL.has(x.kind) && !/counselor|parent|the firm|Google Docs/.test(x.says))
  check('every item not done by the student names a counselor, a parent or the firm', bad.length === 0, text(bad))
  check('a college added says where it went, not who', itemWords({ kind: 'college_added', who: 'counselor', count: 2, at: TODAY, to: '/app' }) === '2 colleges added to the list')
}
check('every item has a kind, a count, who, a day and an app link', report.changed.every((s) => s.items.every((i) => i.count > 0 && /^\d{4}-\d{2}-\d{2}$/.test(i.at) && i.to.startsWith('/app') && ['student', 'counselor', 'parent'].includes(i.who))))
check('every student links to their page', report.changed.every((s) => s.to === `/app/students/${s.studentId}`))

// ── Quiet ───────────────────────────────────────────────────────────────────
const quietOwen = report.quiet.find((q) => q.studentId === OWEN)
check('Owen is quiet: nothing of his own in 12 days, two tasks waiting (one late), a promise open, a deadline in 12 days (a submitted college does not count)', quietOwen?.days === 12 && quietOwen.waiting.tasks === 2 && quietOwen.waiting.late === 1 && quietOwen.waiting.promises === 1 && quietOwen.waiting.deadlineDays === 12, text(quietOwen))
check('…in plain words', quietOwen !== undefined && quietWords(quietOwen) === 'nothing in 12 days, 2 tasks waiting (1 late), 1 promise open, a deadline in 12 days', quietOwen ? quietWords(quietOwen) : '')
const noa = report.quiet.find((q) => q.studentId === QUIET_NONE)
check('a student with nothing on record at all is quiet "in over 60 days" and listed first', noa?.days === undefined && report.quiet[0]?.studentId === QUIET_NONE && quietWords(noa!) === 'nothing in over 60 days, 1 task waiting', noa ? quietWords(noa) : text(report.quiet))
check('Maya is not quiet (busy), Lena is not quiet (nothing waits on her)', !report.quiet.some((q) => q.studentId === MAYA || q.studentId === LENA), text(report.quiet.map((q) => q.name)))
const google = studentActivityReport({ ...records, versions: [...records.versions, { documentId: 'doc-o', studentId: OWEN, source: 'google', createdAt: at(-1) }] }, { since: lastWorkingDay(TODAY), today: TODAY })
check('a change in the Google Doc keeps a student from being called quiet (Platinum cannot tell who typed)', !google.quiet.some((q) => q.studentId === OWEN))
check('…and reads as a change in Google Docs, not as the student’s', itemWords(google.changed.find((s) => s.studentId === OWEN)!.items.find((i) => i.kind === 'essay_saved')!) === 'essay changed in Google Docs')

// ── One student, a wider window, an empty firm ──────────────────────────────
const one = studentActivityReport(records, { since: day(-30), today: TODAY, studentId: LENA })
check('with one student: only that student', one.changed.length === 1 && one.changed[0].studentId === LENA && one.quiet.length === 0)
check('a wider window counts the older file too', one.changed[0].items.some((i) => i.kind === 'file_added' && i.who === 'student'))
const empty = studentActivityReport(emptyRecords(), { since: lastWorkingDay(TODAY), today: TODAY })
check('an empty firm: nothing changed, nobody quiet', empty.changed.length === 0 && empty.quiet.length === 0)
const still = studentActivityReport({ ...records, tasks: [], files: [], versions: [], comments: [], reviews: [], plans: [], stories: [], messages: [], sent: [], listDrafts: [], meetings: [], promises: [], profile: [], colleges: [] }, { since: lastWorkingDay(TODAY), today: TODAY })
check('a day with nothing: nothing changed', still.changed.length === 0 && still.quiet.length === 0)
check('the brief’s lines say who and the day, and carry no text', changesLines(maya).every((l) => /\((by the student|by a parent|by the firm), latest \d{4}-\d{2}-\d{2}\)$/.test(l)))

// ── Never text ──────────────────────────────────────────────────────────────
check('nothing in the report carries text from a record', !text(report).includes(SECRET) && !text(report).includes('lighthouse'))
const source = readFileSync(new URL('../shared/studentActivity.ts', import.meta.url), 'utf8')
check('the records have no field for a body, a quote, a comment or a message text', !/\b(body|quote|comment|title|what)\s*\??:/.test(source.split('export interface ActivityRecords')[1].split('export const emptyRecords')[0]))
check('the model asks no model and reads nothing itself', !/fetch\(|supabase|anthropic|runFeature|callAi/i.test(source.replace(/^\/\/.*$/gm, '')))
check('profile lines give field names only', text(profileFields('Sarah updated the profile: GPA, intended major')) === text(['GPA', 'Intended major']) && profileFields('Profile updated: SAT → 1580')?.[0] === 'SAT' && profileFields('Sam logged the meeting') === undefined)

// ── The browser's records, and the Inbox from the same records ──────────────
{
  const data = {
    students: [{ id: MAYA, firstName: 'Maya', lastName: 'Ortega', archived: false, parents: [] }],
    tasks: [{ id: 't1', studentId: MAYA, title: SECRET, owner: 'student', status: 'done', dueDate: day(3), createdOn: day(-20), completedOn: day(0), completedBy: 'student', category: 'other', source: 'counselor', attachments: [] }],
    documents: [
      { id: ESSAY, studentId: MAYA, name: 'Personal statement', kind: 'essay', category: 'application', addedOn: day(-30), addedBy: 'counselor' },
      { id: 'f1', studentId: MAYA, name: SECRET, kind: 'transcript', category: 'academic', addedOn: day(0), addedBy: 'counselor', uploadedByKind: 'student_link' },
    ],
    colleges: [],
    collegeListDrafts: [],
    meetings: [],
    outbox: [
      { id: 'o1', studentId: MAYA, status: 'sent', sentAt: at(0), kind: 'reminder_upcoming', toKind: 'student', body: SECRET },
      { id: 'o2', studentId: MAYA, status: 'sent', sentAt: at(0), kind: 'invoice', toKind: 'parent', body: SECRET },
    ],
    activity: [{ id: 'a1', at: at(0), studentId: MAYA, actor: 'student', text: 'Maya updated the profile: Activities' }],
  } as unknown as AppData
  const inApp = [
    { id: 'i1', studentId: MAYA, authorKind: 'student' as const, body: SECRET, createdAt: at(0, '10') },
    { id: 'i2', studentId: MAYA, authorKind: 'student' as const, body: SECRET, createdAt: at(-1), readByFirmAt: at(-1, '20') },
  ]
  const events = [
    { documentId: ESSAY, studentId: MAYA, what: 'version' as const, byStudent: true, createdAt: at(-3), source: 'student', wordCount: 300 },
    { documentId: ESSAY, studentId: MAYA, what: 'version' as const, byStudent: true, createdAt: at(0, '11'), source: 'student', wordCount: 350 },
    { documentId: ESSAY, studentId: MAYA, what: 'comment' as const, byStudent: false, authorUser: 'me', createdAt: at(0, '12') },
  ]
  const recs = activityRecords({ data, inApp, thread: { events } })
  check('the browser records carry no text: not a task title, a file name, a message or an outbox body', !text(recs).includes(SECRET))
  check('a file a student sent through their link is the student’s', recs.files[0]?.by === 'student')
  check('billing’s sent messages are left out', recs.sent.length === 1)
  check('profile lines become field names with who', recs.profile.length === 1 && recs.profile[0].by === 'student' && text(recs.profile[0].fields) === text(['Activities']))
  const r = studentActivityReport(recs, { since: lastWorkingDay(TODAY), today: TODAY, dayOf: (iso) => iso.slice(0, 10) })
  const items = r.changed[0]?.items ?? []
  check('Today’s model from the browser records: the essay grew by 50 words, a transcript, a task, two messages (read or not)', items.some((i) => i.kind === 'essay_saved' && i.words?.added === 50) && items.some((i) => i.kind === 'file_added') && items.some((i) => i.kind === 'task_done') && items.some((i) => i.kind === 'message_in' && i.count === 2), text(items))
  const rows = newRows({ data, records: recs, seen: [{ documentId: ESSAY, lastSeenAt: at(-1) }], me: 'me', now: Date.parse(at(0, '23')) })
  const essayRow = rows.find((x) => x.kind === 'essay')
  const msgRow = rows.find((x) => x.kind === 'messages')
  check('the Inbox from the same records: one unread message, one essay edit since last opened, my own comment not news', msgRow?.kind === 'messages' && msgRow.count === 1 && essayRow?.kind === 'essay' && essayRow.versions === 1 && essayRow.comments === 0, text(rows))
  const same = studentActivity({ data, inApp, thread: { events, seen: [{ documentId: ESSAY, lastSeenAt: at(-1) }] }, me: 'me', now: Date.parse(at(0, '23')) })
  check('…and studentActivity() gives the same rows', text(same) === text(rows))
  const seenNow = newRows({ data, records: recs, seen: [{ documentId: ESSAY, lastSeenAt: at(0, '13') }], me: 'me' })
  check('opening the essay marks it seen: its row goes', !seenNow.some((x) => x.kind === 'essay'))
  const old = newRows({ data, records: { ...recs, versions: [{ ...recs.versions[0], createdAt: at(-45) }], comments: [] }, seen: [], me: 'me', now: Date.parse(at(0)) })
  check('an essay event older than 30 days is not new in the Inbox', !old.some((x) => x.kind === 'essay'))
}

// ── Today's students part ───────────────────────────────────────────────────
{
  const part = briefingStudents(report)
  check('Today: the students part heads "Since Friday" on a Monday', part?.heading === 'Since Friday', part?.heading)
  check('…Maya first, her line in plain words, her name links to her page', part?.moved[0]?.name === 'Maya Ortega' && part.moved[0].to === `/app/students/${MAYA}` && part.moved[0].words.startsWith('finished 2 tasks'), text(part?.moved[0]))
  check('…a quiet student whose only news is a late task is named once, in the quiet group', !part?.moved.some((m) => m.studentId === OWEN) && part?.quiet.some((q) => q.studentId === OWEN && q.words.startsWith('nothing in 12 days')) === true, text(part))
  check('…at most five moved and three quiet', (part?.moved.length ?? 0) <= BRIEFING_STUDENTS && (part?.quiet.length ?? 0) <= BRIEFING_QUIET && BRIEFING_STUDENTS === 5)
  check('…"Since yesterday" on a Tuesday', briefingStudents(studentActivityReport(records, { since: lastWorkingDay('2026-12-08'), today: '2026-12-08' }))?.heading === 'Since yesterday')
  check('…an empty firm or a day with nothing: no students part at all', briefingStudents(empty) === undefined && briefingStudents(still) === undefined)
  const many = studentActivityReport({ ...emptyRecords(), students: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, firstName: `S${i}`, lastName: 'Test' })), messages: Array.from({ length: 9 }, (_, i) => ({ studentId: `s${i}`, from: 'student' as const, createdAt: at(0) })) }, { since: lastWorkingDay(TODAY), today: TODAY })
  check('…nine students moved: five are named', briefingStudents(many)?.moved.length === 5)
  const source = readFileSync(new URL('../src/components/today/Briefing.tsx', import.meta.url), 'utf8')
  check('…the box computes it with the shared model since the last working day, with no model call, and More goes to Students', /studentActivityReport\(records, \{ since: lastWorkingDay\(today\)/.test(source) && /<SectionLink to="\/app\/students"/.test(source) && !/callAi|services\/ai|agentClient/.test(source))
}

// ── Wiring ──────────────────────────────────────────────────────────────────
{
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
  check('the essay activity read takes the word count and source, never a body', /select\('document_id, student_id, source, author_user, word_count, created_at'\)/.test(read('src/services/essays.ts')))
  check('the extra reads take who and when, never a body, a quote or a line', !/select\('[^']*\b(body|quote|line|title)\b/.test(read('src/services/activityReads.ts')))
  check('the Inbox and Today read the same records', read('src/services/essayActivity.ts').includes('export function useActivityRecords') && /newRows\(\{ data, records/.test(read('src/services/essayActivity.ts')))
}

console.log(failed ? `\n${failed} of ${count} student activity checks FAILED.` : `\nAll ${count} student activity checks passed.`)
if (failed) process.exit(1)
