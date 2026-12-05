// The list on the left of Meetings, By student. Pure, so the checks can run it.
//
//   To review      students whose last meeting has drafts waiting
//   This week      every meeting still scheduled this week, Monday to Sunday, one row each
//   Next week      every meeting the Monday to Sunday after, one row each
//   Later          students whose first meeting is after next week
//   Not scheduled  students with no meeting from this Monday on
//
// This week and Next week list meetings, not students, so a student with two
// meetings next week is there twice and none is hidden behind another. They
// are shown even when empty, so an empty week reads as empty, not as missing.

import { addDays, todayISO, weekStart } from './dates'
import { pendingInMeeting, type StudentSummary } from './derive'
import type { AppData, ID, Meeting } from '../types'

export interface MeetingList {
  review: StudentSummary[]
  thisWeek: Meeting[]
  nextWeek: Meeting[]
  later: StudentSummary[]
  unscheduled: StudentSummary[]
}

export function meetingList(data: Pick<AppData, 'meetings'>, summaries: readonly StudentSummary[], today: string = todayISO()): MeetingList {
  const monday = weekStart(today)
  const sunday = addDays(monday, 6)
  const nextSunday = addDays(sunday, 7)
  const listed = new Set(summaries.map((s) => s.student.id))
  const scheduled = data.meetings.filter((m) => m.status === 'scheduled' && listed.has(m.studentId) && m.date >= monday).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const review = summaries.filter((s) => s.lastMeeting && pendingInMeeting(s.lastMeeting) > 0)
  const reviewing = new Set(review.map((s) => s.student.id))
  const first = new Map<ID, Meeting>()
  for (const m of scheduled) if (!first.has(m.studentId)) first.set(m.studentId, m)
  const rest = summaries.filter((s) => !reviewing.has(s.student.id))
  return {
    review,
    thisWeek: scheduled.filter((m) => m.date <= sunday),
    nextWeek: scheduled.filter((m) => m.date > sunday && m.date <= nextSunday),
    later: rest.filter((s) => (first.get(s.student.id)?.date ?? '') > nextSunday).sort((a, b) => first.get(a.student.id)!.date.localeCompare(first.get(b.student.id)!.date)),
    unscheduled: rest.filter((s) => !first.has(s.student.id)),
  }
}
