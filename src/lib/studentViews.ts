// The Students page's views and sorting: which students a view holds, how
// many, and the order a column heading puts them in. Pure: the page keeps the
// view and the sort in the address (`?view=`, `?sort=`, `?dir=`).

import { daysBetween, todayISO, type ISODate } from './dates.js'
import { fullName, type StudentStatus, type StudentSummary } from './derive.js'

/** `class-2027` is everyone graduating that year. */
export type StudentView = 'all' | 'attention' | 'parent' | 'student' | 'me' | `class-${number}`

const FIXED: { key: StudentView; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'attention', label: 'Behind or slipping' },
  { key: 'parent', label: 'Waiting on a parent' },
  { key: 'student', label: 'Waiting on a student' },
  { key: 'me', label: 'Waiting on me' },
]

/** Is this student in the view? "Waiting on" goes by the task their progress waits on now: the oldest open one. */
export function inView(s: StudentSummary, view: StudentView): boolean {
  if (view === 'all') return true
  if (view === 'attention') return s.status === 'behind' || s.status === 'slipping'
  if (view === 'parent') return s.waitingOn?.owner === 'parent'
  if (view === 'student') return s.waitingOn?.owner === 'student'
  if (view === 'me') return s.waitingOn?.owner === 'counselor'
  return s.student.gradYear === Number(view.slice('class-'.length))
}

/** The views as tabs with counts: the fixed five, then one for each class year in the caseload, earliest first. */
export function studentViews(all: StudentSummary[]): { key: StudentView; label: string; count: number }[] {
  const years = [...new Set(all.map((s) => s.student.gradYear))].sort((a, b) => a - b)
  return [...FIXED, ...years.map((y) => ({ key: `class-${y}` as StudentView, label: `Class of ${y}` }))].map((v) => ({ ...v, count: all.filter((s) => inView(s, v.key)).length }))
}

// ── Sorting ─────────────────────────────────────────────────────────────────

export type StudentSortKey = 'student' | 'status' | 'progress' | 'deadline' | 'waiting' | 'meeting' | 'review'
export type SortDir = 'asc' | 'desc'

export const STUDENT_SORTS: { key: StudentSortKey; label: string }[] = [
  { key: 'student', label: 'Student' },
  { key: 'status', label: 'Status' },
  { key: 'progress', label: 'Progress' },
  { key: 'deadline', label: 'Next deadline' },
  { key: 'waiting', label: 'Waiting on' },
  { key: 'meeting', label: 'Days since last meeting' },
  { key: 'review', label: 'To review' },
]

export const isStudentSort = (key: string | null | undefined): key is StudentSortKey => STUDENT_SORTS.some((s) => s.key === key)

/** The direction a heading sorts in when it is first pressed: the most to review first, everything else ascending. */
export const firstDir = (key: StudentSortKey): SortDir => (key === 'review' ? 'desc' : 'asc')

const STATUS_RANK: Record<StudentStatus, number> = { behind: 0, slipping: 1, new: 2, on_track: 3 }

/**
 * What a column sorts by. Ascending reads the way the column does:
 *   student    A to Z
 *   status     behind, slipping, just onboarded, on track
 *   progress   the least done first
 *   deadline   the soonest first
 *   waiting    the task due longest ago first (so, the most overdue)
 *   meeting    the longest since a meeting first
 *   review     the fewest to review first
 * `undefined` is a student with nothing in that column (no tasks, no deadline,
 * never met): they come last in either direction.
 */
function valueOf(s: StudentSummary, key: StudentSortKey): string | number | undefined {
  switch (key) {
    case 'student':
      return fullName(s.student).toLowerCase()
    case 'status':
      return STATUS_RANK[s.status]
    case 'progress':
      return s.progress.total > 0 ? s.progress.done / s.progress.total : undefined
    case 'deadline':
      return s.nextDeadline?.date
    case 'waiting':
      return s.waitingOn?.task.dueDate
    case 'meeting':
      return s.lastMeeting?.date
    case 'review':
      return s.pendingApprovalCount
  }
}

/** A new list in the order asked for. With no key it is the order given: most urgent first. Equal rows keep that order. */
export function sortStudents(rows: StudentSummary[], key?: StudentSortKey, dir: SortDir = key ? firstDir(key) : 'asc'): StudentSummary[] {
  if (!key) return [...rows]
  const sign = dir === 'asc' ? 1 : -1
  return rows
    .map((s, i) => ({ s, i, v: valueOf(s, key) }))
    .sort((a, b) => {
      if (a.v === undefined || b.v === undefined) return a.v === b.v ? a.i - b.i : a.v === undefined ? 1 : -1
      const order = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v))
      return order * sign || a.i - b.i
    })
    .map((x) => x.s)
}

// ── Last meeting ────────────────────────────────────────────────────────────

/** A last meeting longer ago than this is shown in the alert colour. */
export const MEETING_ALERT_DAYS = 30

/** "12 days ago", and whether it is long enough ago to say so in the alert colour. */
export function lastMeetingText(date: ISODate | undefined, today: ISODate = todayISO()): { text: string; alert: boolean } {
  if (!date) return { text: 'No meeting yet', alert: false }
  const days = daysBetween(date, today)
  return { text: days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`, alert: days > MEETING_ALERT_DAYS }
}
