// What the Today page shows, worked out from data already loaded.

import type { CalendarEvent } from '../../shared/calendar.js'
import { promisesDue as duePromises, type DuePromise, type MeetingPromise } from '../../shared/meetingPromises.js'
import type { AppData, ID, Meeting, OwnerType, Student, Task } from '../types'
import { addDays, daysBetween, todayISO, type ISODate } from './dates.js'
import { activeStudents, collegeIsPending, collegeLabel, daysLate, fullName, isOpen, lastReminder, type ApprovalItem, type StudentStatus, type StudentSummary } from './derive.js'

export interface TodayMeeting {
  meeting: Meeting
  student: Student
  /** `earlier` is a meeting from the last week that was never logged. */
  when: 'earlier' | 'today' | 'tomorrow'
  /** Its time has passed. */
  over: boolean
}

/** A scheduled meeting this many days old can still be logged from Today. */
const UNLOGGED_DAYS = 7

/** "14:30" as minutes into the day. */
const minutes = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

const byTime = (a: { meeting: Meeting }, b: { meeting: Meeting }) => (a.meeting.date + a.meeting.time).localeCompare(b.meeting.date + b.meeting.time)

/** A meeting with notes was held and written down. It is not still to come, whatever its day and time say. */
export const isLogged = (meeting: Pick<Meeting, 'transcript'>): boolean => Boolean(meeting.transcript?.trim())

/**
 * Meetings today and tomorrow in time order, after any that were held and not
 * logged. `next` is the one after that. A meeting that has notes is left out:
 * it is on the student's page and in the review, not on the schedule.
 */
export function meetingsForToday(data: AppData, now = new Date(), today: ISODate = todayISO()): { list: TodayMeeting[]; next?: { meeting: Meeting; student: Student } } {
  const students = new Map(activeStudents(data).map((s) => [s.id, s]))
  const tomorrow = addDays(today, 1)
  const clock = now.getHours() * 60 + now.getMinutes()
  const list: TodayMeeting[] = []
  const later: { meeting: Meeting; student: Student }[] = []
  for (const meeting of data.meetings) {
    const student = students.get(meeting.studentId)
    if (!student || isLogged(meeting)) continue
    if (meeting.date === today) list.push({ meeting, student, when: 'today', over: clock >= minutes(meeting.time) + meeting.durationMin })
    else if (meeting.date === tomorrow) list.push({ meeting, student, when: 'tomorrow', over: false })
    else if (meeting.status === 'scheduled' && meeting.date < today && daysBetween(meeting.date, today) <= UNLOGGED_DAYS) list.push({ meeting, student, when: 'earlier', over: true })
    else if (meeting.status === 'scheduled' && meeting.date > tomorrow) later.push({ meeting, student })
  }
  return { list: list.sort(byTime), next: later.sort(byTime)[0] }
}

/** Students who are behind or slipping, worst first: behind before slipping, then the most overdue, then the most late tasks. */
export function slippingStudents(all: StudentSummary[]): StudentSummary[] {
  const rank = (s: StudentSummary) => (s.status === 'behind' ? 0 : 1)
  return all
    .filter((s) => s.status === 'behind' || s.status === 'slipping')
    .sort((a, b) => rank(a) - rank(b) || (b.waitingOn?.daysLate ?? 0) - (a.waitingOn?.daysLate ?? 0) || b.progress.late - a.progress.late)
}

/**
 * A few drafts to clear from Today, chosen for spread: the oldest first, and no
 * more than one for any student, so it is never three of one family's reminders.
 */
export function waitingSpread(approvals: ApprovalItem[], count = 3): ApprovalItem[] {
  const seen = new Set<string>()
  const picked: ApprovalItem[] = []
  // A stable sort: drafts of the same age keep the order the Inbox gives them.
  for (const item of [...approvals].sort((a, b) => (Date.parse(a.sortAt) || 0) - (Date.parse(b.sortAt) || 0))) {
    if (seen.has(item.studentId)) continue
    seen.add(item.studentId)
    picked.push(item)
    if (picked.length === count) break
  }
  return picked
}

// ── The header ──────────────────────────────────────────────────────────────

/** "Good morning", by the clock on the counselor's own machine. */
export function greeting(now = new Date()): string {
  const h = now.getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The day in one sentence, from the same three numbers the tiles show. */
export function daySentence(day: { meetings: number; toReview: number; attention: number }): string {
  if (day.meetings === 0 && day.toReview === 0 && day.attention === 0) return 'No meetings today, nothing to review, and no student is behind or slipping.'
  return `${day.meetings === 0 ? 'No meetings today' : `${count(day.meetings, 'meeting')} today`}, ${day.toReview === 0 ? 'nothing to review' : `${day.toReview} to review`}, ${
    day.attention === 0 ? 'no student behind or slipping' : `${count(day.attention, 'student')} behind or slipping`
  }.`
}

// ── Follow-ups ──────────────────────────────────────────────────────────────

/** Open tasks that wait on a student or a parent, and how many of them are late. The Follow-ups tile. */
export function followUpCounts(data: AppData, today: ISODate = todayISO()): { open: number; overdue: number } {
  const active = new Set(activeStudents(data).map((s) => s.id))
  const waiting = data.tasks.filter((t) => active.has(t.studentId) && isOpen(t) && t.owner !== 'counselor')
  return { open: waiting.length, overdue: waiting.filter((t) => daysLate(t, today) > 0).length }
}

/** How pressing a follow-up is: late, due within three days, or later. The row's left edge. */
export type Lateness = 'late' | 'soon' | 'later'
export const SOON_DAYS = 3

export const latenessOf = (task: Pick<Task, 'dueDate'>, today: ISODate = todayISO()): Lateness => {
  const until = daysBetween(today, task.dueDate)
  return until < 0 ? 'late' : until <= SOON_DAYS ? 'soon' : 'later'
}

export interface FollowUp {
  student: Student
  task: Task
  owner: OwnerType
  /** "Kevin", "Dad (Zhang Wei)", "You". */
  label: string
  daysLate: number
  lateness: Lateness
  /** When a reminder about this task last went out, if one did. */
  remindedAt?: string
}

/** One row for each student who is waiting on someone, the most overdue first, then the soonest due. */
export function followUps(data: AppData, all: StudentSummary[], today: ISODate = todayISO()): FollowUp[] {
  return all
    .flatMap((s): FollowUp[] => {
      const w = s.waitingOn
      if (!w) return []
      return [{ student: s.student, task: w.task, owner: w.owner, label: w.label, daysLate: w.daysLate, lateness: latenessOf(w.task, today), remindedAt: lastReminder(data, w.task.id) }]
    })
    .sort((a, b) => b.daysLate - a.daysLate || a.task.dueDate.localeCompare(b.task.dueDate) || fullName(a.student).localeCompare(fullName(b.student)))
}

// ── The schedule ────────────────────────────────────────────────────────────

/** Its time has passed, or it was held, and nothing was written down. */
export const isUnlogged = (m: TodayMeeting): boolean => !isLogged(m.meeting) && (m.meeting.status === 'completed' || m.over)

export type ScheduleEntry = { kind: 'meeting'; key: string; time: string; item: TodayMeeting; unlogged: boolean } | { kind: 'google'; key: string; time?: string; event: CalendarEvent }

/**
 * Today on one timeline: meetings held and not logged first (from today or the
 * last week), then today's meetings and the counselor's own Google events in
 * time order. An all-day event comes before the timed ones. `tomorrow` is how
 * many meetings are on tomorrow, for the line under the timeline.
 */
export function todaySchedule(list: TodayMeeting[], events: CalendarEvent[], today: ISODate = todayISO()): { entries: ScheduleEntry[]; tomorrow: number } {
  const unlogged: ScheduleEntry[] = []
  const timed: ScheduleEntry[] = []
  for (const item of list) {
    if (item.when === 'tomorrow') continue
    const entry: ScheduleEntry = { kind: 'meeting', key: item.meeting.id, time: item.meeting.time, item, unlogged: isUnlogged(item) }
    if (entry.unlogged) unlogged.push(entry)
    else timed.push(entry)
  }
  for (const event of events) if (event.date === today && !event.cancelled) timed.push({ kind: 'google', key: `g:${event.id}`, time: event.time, event })
  timed.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))
  return { entries: [...unlogged, ...timed], tomorrow: list.filter((m) => m.when === 'tomorrow').length }
}

// ── The caseload ────────────────────────────────────────────────────────────

/** The order the ring and its rows are read in: what needs attention first. */
export const CASELOAD_ORDER: StudentStatus[] = ['behind', 'slipping', 'on_track', 'new']

export interface CaseloadShare {
  status: StudentStatus
  count: number
  /** 0 to 1, of the students counted. */
  share: number
}

/** The class years in the caseload, earliest first. */
export const classYears = (all: StudentSummary[]): number[] => [...new Set(all.map((s) => s.student.gradYear))].sort((a, b) => a - b)

/** Active students by status, for one class year or for all of them. Every status is listed, also at zero. */
export function caseload(all: StudentSummary[], gradYear?: number): { total: number; parts: CaseloadShare[] } {
  const counted = gradYear ? all.filter((s) => s.student.gradYear === gradYear) : all
  const total = counted.length
  return {
    total,
    parts: CASELOAD_ORDER.map((status) => {
      const n = counted.filter((s) => s.status === status).length
      return { status, count: n, share: total ? n / total : 0 }
    }),
  }
}

/** "33%", and "<1%" for a share too small to round up, so the shares never read as nothing where there is something. */
export const shareText = (share: number): string => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`)

// ── The assistant ───────────────────────────────────────────────────────────

/** What the assistant has ready: its own drafts waiting in the Inbox, and briefs already prepared for today's meetings. */
export function assistantReady(data: AppData, today: ISODate = todayISO()): { drafts: number; briefs: number } {
  const active = new Set(activeStudents(data).map((s) => s.id))
  return {
    drafts: (data.agentProposals ?? []).filter((p) => p.status === 'pending' && active.has(p.studentId)).length,
    briefs: data.meetings.filter((m) => m.date === today && m.status === 'scheduled' && m.brief && active.has(m.studentId)).length,
  }
}

// ── The season line ─────────────────────────────────────────────────────────

/** Deadlines this far ahead get a tick on the season line. */
export const SEASON_LOOKAHEAD_DAYS = 60

export interface SeasonTick {
  date: ISODate
  /** 0 to 1 along the line. */
  at: number
  /** Whose deadline, and for what: "Kevin Zhang", "Stanford REA". */
  deadlines: { studentId: string; student: string; college: string }[]
}

export interface Season {
  /** August 1. */
  start: ISODate
  /** May 31. */
  end: ISODate
  /** Where today is, 0 to 1. In June and July, before the line starts, it is 0. */
  today: number
  /** The first of each month from August to May, for the labels under the line. */
  months: { label: string; at: number }[]
  ticks: SeasonTick[]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * The application year as a line from August to May, with today on it and a
 * tick for each day in the next 60 on which a college on the caseload's lists
 * is due. Only applications still open count (considering or in progress), and
 * only active students. June and July belong to the year about to start.
 */
export function seasonLine(data: AppData, today: ISODate = todayISO()): Season {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const startYear = month >= 6 ? year : year - 1
  const start = `${startYear}-08-01`
  const end = `${startYear + 1}-05-31`
  const length = daysBetween(start, end)
  const at = (date: ISODate) => Math.min(1, Math.max(0, daysBetween(start, date) / length))
  const months = [8, 9, 10, 11, 12, 1, 2, 3, 4, 5].map((m) => ({ label: MONTHS[m - 1], at: at(`${m >= 8 ? startYear : startYear + 1}-${String(m).padStart(2, '0')}-01`) }))

  const students = new Map(activeStudents(data).map((s) => [s.id, s]))
  const byDate = new Map<ISODate, SeasonTick['deadlines']>()
  for (const c of data.colleges) {
    const student = students.get(c.studentId)
    if (!student || !c.deadline || !collegeIsPending(c)) continue
    const until = daysBetween(today, c.deadline)
    if (until < 0 || until > SEASON_LOOKAHEAD_DAYS || c.deadline < start || c.deadline > end) continue
    const list = byDate.get(c.deadline) ?? []
    list.push({ studentId: student.id, student: fullName(student), college: collegeLabel(c) })
    byDate.set(c.deadline, list)
  }
  const ticks = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, deadlines]) => ({ date, at: at(date), deadlines: deadlines.sort((a, b) => a.student.localeCompare(b.student) || a.college.localeCompare(b.college)) }))
  return { start, end, today: at(today), months, ticks }
}

/** Ticks too close to tell apart by pointer or by key are one stop on the line: those within `near` of the one before. */
export function tickStops(ticks: SeasonTick[], near = 0.02): SeasonTick[][] {
  const stops: SeasonTick[][] = []
  for (const tick of ticks) {
    const last = stops.at(-1)
    if (last && tick.at - last.at(-1)!.at <= near) last.push(tick)
    else stops.push([tick])
  }
  return stops
}

/**
 * "Promises due this week" (docs/meetings/PLAN.md 7.2): promises of the
 * meetings this member holds, overdue first, then due in the next 7 days, of
 * students still in the caseload. Empty before promises can be read.
 */
export function promisesDue(data: Pick<AppData, 'meetings' | 'tasks' | 'students'>, promises: readonly MeetingPromise[] | undefined, me: ID | undefined, today: ISODate = todayISO()): DuePromise[] {
  if (!promises?.length) return []
  const students = new Set(data.students.filter((s) => !s.archived).map((s) => s.id))
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  return duePromises(promises, data.meetings, students, me, (id) => (id ? tasks.get(id) : undefined), today)
}
