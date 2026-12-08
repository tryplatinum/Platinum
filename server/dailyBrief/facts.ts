// The facts the morning summary is written from (docs/daily-brief/PLAN.md
// section 2). Pure: it takes what server/dailyBrief/read.ts read as the caller
// and works out at most BRIEF_FACTS short facts, most urgent first, each with
// an id and the link our code makes for it. The model sees the facts; the
// links stay here and are matched to its lines in shape.ts.
//
// Never in a fact: essay text, message text, a transcript line, notes, a
// surname, an email or phone, a task's detail. Student first names, essay
// titles cut to 80 characters and promise lines cut to 120.

import { essayTimeline, QUIET_DAYS, type EssayChange } from '../../src/lib/briefing.js'
import { daysBetween, type ISODate } from '../../src/lib/dates.js'
import { summarizeAll } from '../../src/lib/derive.js'
import { studentActivity, type ThreadEvent } from '../../src/lib/studentActivity.js'
import { followUps, isLogged, meetingsForToday, promisesDue, slippingStudents } from '../../src/lib/today.js'
import type { AppData, Meeting } from '../../src/types.js'
import { promiseState, type MeetingPromise } from '../../shared/meetingPromises.js'
import { BRIEF_FACTS, BRIEF_PROMISE_CHARS, BRIEF_TITLE_CHARS, type BriefFact } from '../../shared/dailyBrief.js'
import { inline } from '../dataText.js'

/** Caps per kind (PLAN section 2). */
export const BRIEF_CAPS = { meeting: 8, promise: 12, essay_changed: 6, essay_quiet: 6, unread: 8, attention: 8, follow_up: 8, hours: 1 } as const
/** Open lines from a student's last meeting, per meeting fact. */
export const AGREED_LINES = 3

export interface FactsInput {
  data: AppData
  today: ISODate
  /** The signed-in member. */
  me: string
  /** When the request is made, for which of today's meetings are still to come. */
  now?: Date
  /** The firm's promises; undefined when they could not be read (or before the table exists). */
  promises?: readonly MeetingPromise[]
  /** Essay version dates (no text); undefined when they could not be read. */
  essayChanges?: readonly EssayChange[]
  /** Unread student messages: who and when only, never the text. */
  unread: readonly { studentId: string; createdAt: string }[]
  /** Essay thread events and what the member has seen (who and when only). */
  thread?: { events: readonly ThreadEvent[]; seen: readonly { documentId: string; lastSeenAt: string }[] }
  /** The member's meetings still to confirm as hours; undefined when billing is off or not readable. */
  hoursToConfirm?: number
}

export interface Gathered {
  facts: BriefFact[]
  /** Facts left out past the cap. */
  more: number
  /** A fact's id to its link (a path inside /app). */
  links: Record<string, string>
}

const first = (name: string) => inline(name.trim().split(/\s+/)[0] || name, 40)
const cut = (text: string, max: number) => inline(text, max)
const promiseWhoFor = (who: MeetingPromise['who']): 'you' | 'student' | 'parent' | 'other' => (who === 'counselor' ? 'you' : who)

/** A fact before its id is given. */
type FactBody = BriefFact extends infer F ? (F extends BriefFact ? Omit<F, 'id'> : never) : never
type Candidate = { fact: FactBody; link: string; rank: number; order: number }

/**
 * Urgency across kinds, lower first: overdue promises, today's meetings, late
 * follow-ups, promises due within 7 days, students needing attention, unread,
 * quiet essays near a deadline, essays changed, follow-ups due soon, hours.
 */
const RANK = { promise_overdue: 0, meeting: 1, follow_up_late: 2, promise_due: 3, attention: 4, unread: 5, essay_quiet: 6, essay_changed: 7, follow_up_soon: 8, hours: 9 } as const
const PREFIX: Record<BriefFact['kind'], string> = { meeting: 'm', promise: 'p', essay_changed: 'c', essay_quiet: 'q', unread: 'u', attention: 's', follow_up: 'f', hours: 'b' }

export function gatherBriefFacts(input: FactsInput): Gathered {
  const { data, today, me } = input
  const students = new Map(data.students.filter((s) => !s.archived).map((s) => [s.id, s]))
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  const candidates: Candidate[] = []
  const add = (kind: keyof typeof RANK, fact: Candidate['fact'], link: string, order: number) => candidates.push({ fact, link, rank: RANK[kind], order })

  // Today's meetings of this member still to be held or logged, by time.
  const todays = meetingsForToday(data, input.now ?? new Date(), today)
    .list.filter((m) => m.when === 'today' && (!m.meeting.counselorId || m.meeting.counselorId === me))
    .slice(0, BRIEF_CAPS.meeting)
  todays.forEach((m, i) => {
    const last = lastHeld(data.meetings, m.student.id, today)
    const agreed = last
      ? (input.promises ?? [])
          .filter((p) => p.meetingId === last.id && ['open', 'overdue'].includes(promiseState(p, p.taskId ? tasks.get(p.taskId) : undefined, today)))
          .slice(0, AGREED_LINES)
          .map((p) => cut(p.what, BRIEF_PROMISE_CHARS))
      : []
    add('meeting', { kind: 'meeting', student: first(m.student.firstName), time: /^\d{2}:\d{2}$/.test(m.meeting.time) ? m.meeting.time : '00:00', prepped: Boolean(m.meeting.brief), agreed }, `/app/meetings?student=${m.student.id}`, i)
  })

  // Promises overdue or due within 7 days, of this member's meetings: overdue first, most late first.
  const due = promisesDue(data, input.promises, me, today)
    .map((d) => ({ ...d, late: d.state === 'overdue' ? Math.max(0, daysBetween(d.due, today)) : 0 }))
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'overdue' ? -1 : 1) || b.late - a.late || a.due.localeCompare(b.due))
    .slice(0, BRIEF_CAPS.promise)
  due.forEach((d, i) => {
    const s = students.get(d.promise.studentId)
    if (!s) return
    add(
      d.state === 'overdue' ? 'promise_overdue' : 'promise_due',
      { kind: 'promise', who: promiseWhoFor(d.promise.who), student: first(s.firstName), what: cut(d.promise.what, BRIEF_PROMISE_CHARS), due: d.due, overdue: d.state === 'overdue', daysLate: d.late },
      '/app/today#promises-due',
      i,
    )
  })

  // Essays: changed since yesterday (newest first), and quiet with a deadline within 30 days (nearest first).
  const timeline = essayTimeline({ data, today, essayChanges: input.essayChanges })
  const essayOf = new Map(timeline.essays.map((d) => [d.id, d]))
  ;[...timeline.changedSinceYesterday]
    .sort((a, b) => (timeline.last.get(b.documentId) ?? '').localeCompare(timeline.last.get(a.documentId) ?? ''))
    .slice(0, BRIEF_CAPS.essay_changed)
    .forEach((c, i) => {
      const doc = essayOf.get(c.documentId)
      const s = doc?.studentId ? students.get(doc.studentId) : undefined
      if (!doc || !s) return
      add('essay_changed', { kind: 'essay_changed', student: first(s.firstName), title: cut(doc.name, BRIEF_TITLE_CHARS), byStudent: c.byStudent }, `/app/students/${s.id}/essays/${doc.id}`, i)
    })
  timeline.quiet.slice(0, BRIEF_CAPS.essay_quiet).forEach((q, i) => {
    const s = q.doc.studentId ? students.get(q.doc.studentId) : undefined
    if (!s) return
    const changed = timeline.last.get(q.doc.id)
    const daysQuiet = changed ? Math.max(QUIET_DAYS, daysBetween(changed.slice(0, 10), today)) : QUIET_DAYS
    add('essay_quiet', { kind: 'essay_quiet', student: first(s.firstName), title: cut(q.doc.name, BRIEF_TITLE_CHARS), deadline: q.deadline, daysQuiet }, `/app/students/${s.id}/essays/${q.doc.id}`, i)
  })

  // Unread messages and essay threads with news, per student, most first. Counts only.
  const activity = studentActivity({
    data,
    inApp: input.unread.map((m, i) => ({ id: String(i), studentId: m.studentId, authorKind: 'student' as const, body: '', createdAt: m.createdAt })),
    thread: input.thread,
    me,
  })
  const perStudent = new Map<string, { messages: number; essayThreads: number }>()
  for (const row of activity) {
    const was = perStudent.get(row.studentId) ?? { messages: 0, essayThreads: 0 }
    perStudent.set(row.studentId, row.kind === 'messages' ? { ...was, messages: was.messages + row.count } : { ...was, essayThreads: was.essayThreads + 1 })
  }
  ;[...perStudent]
    .sort((a, b) => b[1].messages + b[1].essayThreads - (a[1].messages + a[1].essayThreads))
    .slice(0, BRIEF_CAPS.unread)
    .forEach(([studentId, n], i) => {
      const s = students.get(studentId)
      if (s) add('unread', { kind: 'unread', student: first(s.firstName), messages: n.messages, essayThreads: n.essayThreads }, '/app?tab=students', i)
    })

  // Students needing attention, worst first, with the reason the screens give.
  const all = summarizeAll(data)
  slippingStudents(all)
    .slice(0, BRIEF_CAPS.attention)
    .forEach((s, i) => {
      add('attention', { kind: 'attention', student: first(s.student.firstName), status: s.status === 'behind' ? 'behind' : 'slipping', reason: cut(s.reasons[0] ?? s.status, 80) }, `/app/students/${s.student.id}`, i)
    })

  // Follow-ups late or due within 3 days, most late first.
  followUps(data, all, today)
    .filter((f) => f.lateness !== 'later' && (f.owner === 'student' || f.owner === 'parent'))
    .slice(0, BRIEF_CAPS.follow_up)
    .forEach((f, i) => {
      const late = f.daysLate > 0
      add(late ? 'follow_up_late' : 'follow_up_soon', { kind: 'follow_up', student: first(f.student.firstName), waitingOn: f.owner === 'parent' ? 'parent' : 'student', daysLate: f.daysLate, late }, '/app/students?sort=waiting', i)
    })

  if (input.hoursToConfirm && input.hoursToConfirm > 0) add('hours', { kind: 'hours', count: input.hoursToConfirm }, '/app/billing', 0)

  const chosen = [...candidates].sort((a, b) => a.rank - b.rank || a.order - b.order)
  const kept = chosen.slice(0, BRIEF_FACTS)
  const counters: Partial<Record<BriefFact['kind'], number>> = {}
  const facts: BriefFact[] = []
  const links: Record<string, string> = {}
  for (const c of kept) {
    const n = (counters[c.fact.kind] = (counters[c.fact.kind] ?? 0) + 1)
    const id = `${PREFIX[c.fact.kind]}${n}`
    facts.push({ id, ...c.fact } as BriefFact)
    links[id] = c.link
  }
  return { facts, more: chosen.length - kept.length, links }
}

/** The student's most recent meeting before today that was held (completed or written down). */
function lastHeld(meetings: readonly Meeting[], studentId: string, today: ISODate): Meeting | undefined {
  return meetings
    .filter((m) => m.studentId === studentId && m.date < today && (m.status === 'completed' || isLogged(m)))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))[0]
}
