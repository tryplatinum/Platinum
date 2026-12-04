// What is coming for one student, in order: scheduled meetings, college
// deadlines and the due dates of open tasks, from today on. Pure. The peek and
// the student's Overview draw it as a line.

import { formatDate, formatTime, todayISO, type ISODate } from './dates.js'
import { meetingName } from './meetingName.js'
import { deadlinesFor, meetingsFor } from './derive.js'
import type { AppData, ID } from '../types'

export interface Coming {
  key: string
  date: ISODate
  kind: 'meeting' | 'college' | 'task'
  title: string
  /** "Dec 5 · 4:30 PM", "Dec 8". */
  when: string
}

export function comingUp(data: AppData, studentId: ID, limit: number, today: ISODate = todayISO()): Coming[] {
  const meetings: Coming[] = meetingsFor(data, studentId)
    .filter((m) => m.status === 'scheduled' && m.date >= today)
    .map((m) => ({ key: `m:${m.id}`, date: m.date, kind: 'meeting', title: meetingName(m), when: `${formatDate(m.date)} · ${formatTime(m.time)}` }))
  const dated: Coming[] = deadlinesFor(data, studentId)
    .filter((d) => d.date >= today)
    .map((d) => ({ key: `${d.kind}:${d.id}`, date: d.date, kind: d.kind, title: d.label, when: formatDate(d.date) }))
  return [...meetings, ...dated].sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit)
}

/** "Dad (Zhang Wei)" as "Dad": who something waits on, in one word. */
export const shortOwner = (label: string): string => label.replace(/\s*\(.*\)\s*$/, '')

/** "10 days late", or "due Dec 6" when it is not late. */
export const lateOrDue = (daysLate: number, dueDate: ISODate): string => (daysLate > 0 ? `${daysLate} ${daysLate === 1 ? 'day' : 'days'} late` : `due ${formatDate(dueDate)}`)
