// "Today's briefing": up to six lines, each a count of something to act on
// and where to act on it. Worked out on load from data already in the page
// and the essays' version dates (no text, no AI call). Pure, so the checks
// read it (scripts/test-screens.ts).
//
// The lines, in order, each only when there is something to say:
//   meetings today, and how many are prepped (a brief saved);
//   meetings held and still to confirm as hours, to Billing;
//   drafts waiting in the Inbox;
//   meeting transcripts ready for follow-ups (a count, never their text);
//   drafts written by themselves from a transcript, one line a meeting;
//   unread student messages, and essays whose thread moved since you last
//   opened them (one count per essay, not per message): both to the Inbox's
//   Students tab;
//   essays changed since yesterday, by the counselor or the student;
//   essays with no change in 7 days and a deadline within 30;
//   students needing attention;
//   follow-ups due (late or due within 3 days);
//   promises overdue, only when Today has no AI morning summary to say it
//   (components/today/Briefing.tsx), to the "Promises due this week" card.

import { addDays, daysBetween } from './dates.js'
import { draftNoticeLine, readyCountLine } from '../../shared/transcriptView.js'
import { changesWords, quietWords, type ActivityReport } from '../../shared/studentActivity.js'
import type { AppData, ID, Meeting, Student } from '../types'

type ISODate = string

/** The most lines the briefing shows. */
export const BRIEFING_LINES = 6
/** An essay is quiet after this many days without a new version… */
export const QUIET_DAYS = 7
/** …and worth a line when its deadline is this close. */
export const DEADLINE_DAYS = 30

/** When an essay was saved and by whom: a version's date, never its text. */
export type EssayChange = { documentId: ID; studentId: ID; source: 'counselor' | 'import' | 'student' | 'google'; createdAt: string }

export type BriefingKey = 'meetings' | 'hours' | 'drafts' | `drafts_ready:${string}` | `drafts_stuck:${string}` | 'transcripts' | 'messages' | 'essay_activity' | 'essays_changed' | 'essays_quiet' | 'attention' | 'follow_ups' | 'promises_overdue'
export interface BriefingLine {
  key: BriefingKey
  text: string
  /** Where to act on it. */
  to: string
}

export interface BriefingInput {
  data: Pick<AppData, 'documents' | 'colleges' | 'students'>
  today: ISODate
  /** Today's meetings that are still to be held or logged. */
  meetingsToday: { meeting: Pick<Meeting, 'id' | 'brief'>; student: Pick<Student, 'id'> }[]
  draftsWaiting: number
  /** The signed-in member's meetings whose hours are still to confirm. Undefined while billing is not read, or is off. */
  meetingsToConfirm?: number
  /** Ready meeting transcripts whose meeting has no drafts yet (shared/transcriptView.ts). */
  transcriptsReady?: number
  /** Meetings whose drafts the server wrote by itself from a transcript and that still wait (one line each, first name only). */
  draftsReady?: readonly { meetingId: ID; studentId: ID; firstName: string }[]
  /** Meetings whose automatic drafting failed or waits on the allowance (one line each, first name only); the Inbox row has the press. */
  draftsStuck?: readonly { meetingId: ID; firstName: string; kind: 'failed' | 'skipped_budget' }[]
  /** Unread messages from students in Platinum. */
  unreadStudentMessages?: number
  /** Essays whose thread moved since the signed-in member last opened them (lib/studentActivity.ts). */
  essaysWithActivity?: number
  /** Versions saved in the last QUIET_DAYS days or more. Undefined when they could not be read: the essay lines then use the old drafts' dates. */
  essayChanges?: readonly EssayChange[]
  attention: number
  followUps: { daysLate: number; lateness: 'late' | 'soon' | 'later' }[]
  /** The signed-in member's overdue meeting promises (lib/today.ts promisesDue). Given only when there is no morning summary. */
  promisesOverdue?: number
}

/** Where a line about promises goes: the "Promises due this week" card on Today. */
export const PROMISES_DUE_LINK = '/app/today#promises-due'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const DONE = new Set(['final', 'submitted'])

export function briefing(input: BriefingInput): BriefingLine[] {
  const lines: BriefingLine[] = []
  const { data, today } = input

  const meetings = input.meetingsToday.length
  if (meetings) {
    const prepped = input.meetingsToday.filter((m) => m.meeting.brief).length
    lines.push({ key: 'meetings', text: `${plural(meetings, 'meeting')} today, ${prepped === meetings ? (meetings === 1 ? 'prepped' : 'all prepped') : prepped === 0 ? 'none prepped' : `${prepped} prepped`}`, to: '/app/meetings' })
  }
  if (input.meetingsToConfirm) lines.push({ key: 'hours', text: `${plural(input.meetingsToConfirm, 'meeting')} to confirm as hours`, to: '/app/billing' })
  if (input.draftsWaiting) lines.push({ key: 'drafts', text: `${plural(input.draftsWaiting, 'draft')} waiting for you`, to: '/app' })
  for (const d of input.draftsReady ?? []) lines.push({ key: `drafts_ready:${d.meetingId}`, text: `Drafts ready for ${d.firstName}’s meeting`, to: `/app/meetings?student=${d.studentId}` })
  for (const d of input.draftsStuck ?? []) lines.push({ key: `drafts_stuck:${d.meetingId}`, text: draftNoticeLine(d.kind, d.firstName), to: '/app' })
  if (input.transcriptsReady) lines.push({ key: 'transcripts', text: readyCountLine(input.transcriptsReady), to: '/app' })
  // What is new from students: both lead to the Inbox's Students tab.
  if (input.unreadStudentMessages) lines.push({ key: 'messages', text: `${plural(input.unreadStudentMessages, 'unread student message')}`, to: '/app?tab=students' })
  if (input.essaysWithActivity) lines.push({ key: 'essay_activity', text: `${plural(input.essaysWithActivity, 'essay')} with new comments or edits`, to: '/app?tab=students' })

  const { essays, changedSinceYesterday, quiet } = essayTimeline({ data, today, essayChanges: input.essayChanges })
  const essayTo = (d: { id: ID; studentId?: ID }) => `/app/students/${d.studentId}/essays/${d.id}`
  if (changedSinceYesterday.length) {
    const byStudent = changedSinceYesterday.filter((c) => c.byStudent).length
    const one = essays.find((d) => d.id === changedSinceYesterday[0].documentId)!
    lines.push({
      key: 'essays_changed',
      text: `${plural(changedSinceYesterday.length, 'essay')} changed since yesterday${byStudent ? `, ${byStudent} by ${byStudent === 1 ? 'the student' : 'students'}` : ''}`,
      to: changedSinceYesterday.length === 1 ? essayTo(one) : `/app/students/${one.studentId}?tab=essays`,
    })
  }

  if (quiet.length) {
    lines.push({ key: 'essays_quiet', text: `${plural(quiet.length, 'essay')} unchanged for ${QUIET_DAYS}+ days with a deadline within ${DEADLINE_DAYS}`, to: essayTo(quiet[0].doc) })
  }

  if (input.attention) lines.push({ key: 'attention', text: `${plural(input.attention, 'student')} needing attention`, to: '/app/students?view=attention' })
  const due = input.followUps.filter((f) => f.lateness !== 'later')
  if (due.length) {
    const late = due.filter((f) => f.daysLate > 0).length
    lines.push({ key: 'follow_ups', text: `${plural(due.length, 'follow-up')} due${late ? `, ${late} late` : ''}`, to: '/app/students?sort=waiting' })
  }
  if (input.promisesOverdue) lines.push({ key: 'promises_overdue', text: `${plural(input.promisesOverdue, 'promise')} overdue`, to: PROMISES_DUE_LINK })
  return lines.slice(0, BRIEFING_LINES)
}

/**
 * Which essays changed since yesterday (and whether a student changed them) and
 * which are quiet with a deadline close, nearest deadline first. Shared with the
 * morning summary's facts (server/dailyBrief/facts.ts), so the two never differ.
 */
export function essayTimeline(input: { data: Pick<AppData, 'documents' | 'colleges' | 'students'>; today: ISODate; essayChanges?: readonly EssayChange[] }) {
  const { data, today } = input
  const students = new Map(data.students.filter((s) => !s.archived).map((s) => [s.id, s]))
  const essays = data.documents.filter((d) => d.kind === 'essay' && d.studentId && students.has(d.studentId))

  // When each essay last changed: its newest version, or its newest old draft when versions could not be read.
  const last = new Map<ID, string>()
  const changedSinceYesterday: { documentId: ID; byStudent: boolean }[] = []
  const yesterday = addDays(today, -1)
  if (input.essayChanges) {
    for (const c of input.essayChanges) {
      const was = last.get(c.documentId)
      if (!was || c.createdAt > was) last.set(c.documentId, c.createdAt)
    }
    const seen = new Map<ID, boolean>()
    for (const c of input.essayChanges) {
      if (c.createdAt.slice(0, 10) < yesterday || !essays.some((d) => d.id === c.documentId)) continue
      seen.set(c.documentId, (seen.get(c.documentId) ?? false) || c.source === 'student')
    }
    for (const [documentId, byStudent] of seen) changedSinceYesterday.push({ documentId, byStudent })
  } else {
    for (const d of essays) {
      const newest = (d.drafts ?? []).map((x) => x.savedOn).sort().at(-1)
      if (newest) last.set(d.id, newest)
      if (newest && newest >= yesterday) changedSinceYesterday.push({ documentId: d.id, byStudent: false })
    }
  }
  // Quiet essays with a deadline close: the linked college's when there is one, else the student's next.
  const quiet = essays.flatMap((d) => {
    if (DONE.has(d.status ?? '')) return []
    const changed = last.get(d.id)
    if (changed && daysBetween(changed.slice(0, 10), today) < QUIET_DAYS) return []
    const own = d.collegeId ? data.colleges.find((c) => c.id === d.collegeId) : undefined
    const next = data.colleges.filter((c) => c.studentId === d.studentId && c.deadline && c.deadline >= today).sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''))[0]
    const deadline = own?.deadline ? (own.deadline >= today ? own.deadline : undefined) : next?.deadline
    if (!deadline || daysBetween(today, deadline) > DEADLINE_DAYS) return []
    return [{ doc: d, deadline }]
  })
  quiet.sort((a, b) => a.deadline.localeCompare(b.deadline))
  return { essays, last, changedSinceYesterday, quiet }
}

// ── The students part of the same box ───────────────────────────────────────
// Written by code from the one activity model (shared/studentActivity.ts):
// up to five students with something since the counselor's last working day,
// most notable first, each a line of plain words after their name, then a
// quieter group of students who have gone quiet. Nothing at all on an empty
// firm or a day with nothing.

/** The most students the briefing names as having moved… */
export const BRIEFING_STUDENTS = 5
/** …and as having gone quiet. */
export const BRIEFING_QUIET = 3

export interface BriefingStudent {
  studentId: ID
  name: string
  /** The student's page. */
  to: string
  /** After the name: "finished 2 tasks, added a transcript, essay grew by 180 words" or "nothing in 9 days, 2 tasks waiting". */
  words: string
}

export interface BriefingStudents {
  /** "Since Friday", "Since yesterday". */
  heading: string
  moved: BriefingStudent[]
  quiet: BriefingStudent[]
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })

/** The students part from an activity report, or undefined when there is nothing to say. */
export function briefingStudents(report: ActivityReport): BriefingStudents | undefined {
  const quietIds = new Set(report.quiet.map((q) => q.studentId))
  // A quiet student whose only news is trouble (a task gone late) is said once, in the quiet group.
  const moved = report.changed
    .filter((s) => !(quietIds.has(s.studentId) && s.byStudent === 0))
    .slice(0, BRIEFING_STUDENTS)
    .map((s) => ({ studentId: s.studentId, name: s.name, to: s.to, words: changesWords(s, 3) }))
  const quiet = report.quiet.slice(0, BRIEFING_QUIET).map((q) => ({ studentId: q.studentId, name: q.name, to: q.to, words: quietWords(q) }))
  if (!moved.length && !quiet.length) return undefined
  const gap = daysBetween(report.since, report.today)
  const heading = gap <= 1 ? 'Since yesterday' : `Since ${WEEKDAY.format(new Date(`${report.since}T12:00:00Z`))}`
  return { heading, moved, quiet }
}
