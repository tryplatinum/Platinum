// Enough history for the counselor's own profile to notice something.
// PREVIEW ONLY: preview.tsx imports this, and nothing under src/, api/, server/
// or shared/ may.
//
// It adds invented records to the sample and answers with the learned values
// that go with them, so four kinds of observation are true on Today: a meeting
// that is due, a quiet record, a meeting with no parent update, and students
// who share a deadline. `heavyDay` adds a fifth: five meetings tomorrow with
// one brief. Every name and record here is invented.

import { stableId } from './src/data/ids'
import { todayISO } from './src/lib/dates'
import type { StudentRhythm } from './src/lib/profile/types'
import type { AppData } from './src/types'

const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA')
const back = (days: number) => new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA')

type Student = AppData['students'][number]

export function addPreviewHistory(seed: AppData, options: { heavyDay?: boolean } = {}): { students: Record<string, StudentRhythm> } {
  const today = todayISO()
  const live = seed.students.filter((s) => !s.archived)
  const used = new Set<string>()
  const take = (fits: (s: Student) => boolean) => {
    const found = live.find((s) => !used.has(s.id) && fits(s))
    if (found) used.add(found.id)
    return found
  }
  const openTasks = (id: string) => seed.tasks.filter((t) => t.studentId === id && t.status !== 'done')
  const students: Record<string, StudentRhythm> = {}

  // A meeting that is due: nothing scheduled, and the last one five weeks ago against a usual two.
  const due = take((s) => !seed.meetings.some((m) => m.studentId === s.id && m.status === 'scheduled' && m.date >= today))
  if (due) {
    const lastMeetingOn = back(35)
    // A meeting the sample holds after that day would make it untrue: this student's history is moved behind it.
    for (const m of seed.meetings) if (m.studentId === due.id && m.status === 'completed' && m.date > lastMeetingOn) m.date = lastMeetingOn
    students[due.id] = { lastMeetingOn, lastTouchOn: back(6), meetings: 5, usualGapDays: { value: 14, n: 4 } }
  }

  // A meeting three days ago with notes and no parent update, for a student whose parent has heard nothing since.
  const since = back(3)
  const noWord = take(
    (s) =>
      s.parents.length > 0 &&
      !seed.reports.some((r) => r.studentId === s.id && r.createdOn >= since) &&
      !seed.outbox.some((o) => o.studentId === s.id && o.toKind === 'parent' && o.status !== 'cancelled' && (o.approvedAt ?? o.sentAt ?? '').slice(0, 10) >= since),
  )
  if (noWord) {
    seed.meetings.push({
      id: stableId('history-update'),
      studentId: noWord.id,
      title: 'Check-in',
      date: since,
      time: '15:00',
      durationMin: 45,
      status: 'completed',
      location: 'Zoom',
      transcript: 'Went through the open tasks. The activities list is nearly done. Agreed to look at the essay outline next time.',
      ai: { decided: ['Essay outline is next'], progress: ['Activities list nearly done'], watch: [], notes: [], notesReview: 'approved', draftTasks: [], parentUpdates: [], profileChanges: [], source: 'placeholder' },
    })
    students[noWord.id] = { lastMeetingOn: since, lastTouchOn: since, meetings: 2 }
  }

  // A quiet record: open tasks, and no work on it for three weeks against a usual twelve days.
  const quiet = take((s) => openTasks(s.id).length > 0)
  if (quiet) students[quiet.id] = { lastTouchOn: back(21), meetings: 1 }

  // Three students with a deadline on the same day, one of them with nothing due before it.
  // The day is the latest in the next twelve on which some student has no open task due yet.
  const undecided = (id: string) => seed.colleges.find((c) => c.studentId === id && (c.status === 'considering' || c.status === 'in_progress'))
  const nothingDueBy = (day: string) => live.find((s) => undecided(s.id) && !openTasks(s.id).some((t) => t.dueDate <= day))
  const deadline = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map(ahead).find((day) => nothingDueBy(day)) ?? ahead(2)
  const free = nothingDueBy(deadline)
  // The other two already have something due before it, so the line names one student.
  const sharers = [free, ...live.filter((s) => s.id !== free?.id && undecided(s.id) && openTasks(s.id).some((t) => t.dueDate <= deadline))].filter((s): s is Student => Boolean(s)).slice(0, 3)
  if (free && sharers.length === 3) {
    for (const s of sharers) {
      const college = undecided(s.id)
      if (college) college.deadline = deadline
    }
  }

  if (options.heavyDay) {
    const tomorrow = ahead(1)
    const brief = seed.meetings.find((m) => m.brief)?.brief
    const titles = ['Essay check-in', 'College list review', 'Application review', 'Financial aid forms', 'Supplements']
    // Not the student whose meeting is due: a meeting tomorrow would make that untrue.
    live.filter((s) => s.id !== due?.id).slice(0, 5).forEach((s, i) => {
      seed.meetings.push({
        id: stableId(`history-tomorrow-${i}`),
        studentId: s.id,
        title: titles[i],
        date: tomorrow,
        time: `${String(9 + i * 2).padStart(2, '0')}:00`,
        durationMin: 30,
        status: 'scheduled',
        location: 'Zoom',
        ...(i === 0 && brief ? { brief: { ...brief, preparedOn: today } } : {}),
      })
    })
  }
  return { students }
}
