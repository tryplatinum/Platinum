// The Meetings screen's History tab (docs/meetings/PLAN.md 7.1), as pure
// decisions the screen and the checks share: which meetings are in it, how
// each was captured, where its follow-up stands, how its promises stand, the
// line about one chosen student, and the type-ahead over students. Reads
// nothing and writes nothing. Counselors only: none of this reaches the
// student page or a family message.

import { countsText, promiseCounts, type MeetingPromise, type PromiseCounts, type PromiseTask } from '../../shared/meetingPromises.js'
import type { TranscriptSummary } from '../../shared/transcriptView.js'
import { kindLabelOf } from './conversations.js'
import { daysBetween, type ISODate } from './dates.js'
import { fullName, pendingInMeeting } from './derive.js'
import { CHANNEL_LABEL } from './language.js'
import { recapNotice } from './undoSend.js'
import type { AppData, ID, Meeting, OutboxMessage, OutboxStatus, Student } from '../types.js'

// ── Which meetings ──────────────────────────────────────────────────────────

/**
 * The meetings History lists for this member: their own (counselor_id is
 * theirs) and those nobody has claimed (made before the column existed), that
 * were held or whose day has passed, of a student still in the caseload,
 * newest first. A meeting another counselor holds is never here.
 */
export function historyMeetings(meetings: readonly Meeting[], students: readonly Pick<Student, 'id'>[], me: ID | undefined, today: ISODate): Meeting[] {
  const known = new Set(students.map((s) => s.id))
  return meetings
    .filter((m) => known.has(m.studentId) && (!m.counselorId || (me !== undefined && m.counselorId === me)) && (m.status === 'completed' || m.date < today))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.id.localeCompare(a.id))
}

/** A meeting nobody has claimed: it shows "No counselor set" and Claim. */
export const unclaimed = (m: Pick<Meeting, 'counselorId'>): boolean => !m.counselorId

// ── Captured ────────────────────────────────────────────────────────────────

export type CapturedKind = 'mic' | 'call' | 'recorded' | 'upload' | 'zoom' | 'meet' | 'notes' | 'none'

export const CAPTURED_LABEL: Record<CapturedKind, string> = {
  mic: 'Recorded, microphone only',
  call: 'Recorded with call audio',
  recorded: 'Recorded in Platinum',
  upload: 'Uploaded',
  zoom: 'Zoom',
  meet: 'Meet',
  notes: 'Notes only',
  none: 'None',
}

/**
 * How a meeting was captured: from its shown transcript (one ready or under
 * way; a failed one counts for nothing), else notes typed or pasted, else none.
 */
export function capturedKind(m: Pick<Meeting, 'transcript'>, t: Pick<TranscriptSummary, 'source' | 'capture' | 'status'> | undefined): CapturedKind {
  if (t && t.status !== 'failed' && t.status !== 'cancelled' && t.status !== 'replaced') {
    if (t.source === 'recorder') return t.capture === 'mic_and_tab' ? 'call' : t.capture === 'mic' ? 'mic' : 'recorded'
    if (t.source === 'upload_audio' || t.source === 'upload_text') return 'upload'
    if (t.source === 'zoom_cloud') return 'zoom'
    if (t.source === 'meet_drive') return 'meet'
    if (t.source === 'paste') return 'notes'
  }
  return m.transcript?.trim() ? 'notes' : 'none'
}

// ── Follow-up ───────────────────────────────────────────────────────────────

export type FollowUpKind = 'waiting' | 'both' | 'recap' | 'parent' | 'none'

export const FOLLOW_UP_LABEL: Record<FollowUpKind, string> = {
  waiting: 'Drafts waiting',
  both: 'Recap and parent update sent',
  recap: 'Recap sent',
  parent: 'Parent update sent',
  none: 'No follow-up yet',
}

/**
 * Where a meeting's follow-up stands: drafts still to review first; else what
 * was approved to go out (the recap to the student, an update to a parent).
 */
export function followUpKind(m: Meeting, reports: AppData['reports']): FollowUpKind {
  if (pendingInMeeting(m) > 0) return 'waiting'
  const recap = m.recap?.review === 'approved'
  const parent = Boolean(m.ai?.parentUpdates.some((u) => u.review === 'approved')) || reports.some((r) => r.meetingId === m.id && r.status === 'sent')
  return recap && parent ? 'both' : recap ? 'recap' : parent ? 'parent' : 'none'
}

// ── Promises ────────────────────────────────────────────────────────────────

/** Each meeting's promises. */
export function promisesByMeeting(promises: Iterable<MeetingPromise>): Map<ID, MeetingPromise[]> {
  const out = new Map<ID, MeetingPromise[]>()
  for (const p of promises) out.set(p.meetingId, [...(out.get(p.meetingId) ?? []), p])
  return out
}

/** "3 agreed · 1 open · 1 overdue" as parts, the overdue one marked for the alert colour. Empty when nothing was agreed. */
export function promiseParts(c: PromiseCounts): { text: string; bad: boolean }[] {
  if (c.agreed === 0) return []
  return countsText(c)
    .split(' · ')
    .map((text) => ({ text, bad: text.endsWith(' overdue') }))
}

// ── One row ─────────────────────────────────────────────────────────────────

export interface HistoryRow {
  meeting: Meeting
  student: Student
  captured: CapturedKind
  followUp: FollowUpKind
  /** Undefined while promises cannot be read (before the table exists): the agreements' count is shown instead. */
  promises?: PromiseCounts
  /** How many things were agreed, from the transcript, when promises cannot be read. */
  agreed?: number
  unclaimed: boolean
}

export interface HistoryInputs {
  data: Pick<AppData, 'meetings' | 'students' | 'reports'>
  /** The shown transcript of each meeting. */
  transcripts: Readonly<Record<ID, TranscriptSummary>>
  /** The firm's promises, or undefined when they cannot be read. */
  promises?: Iterable<MeetingPromise>
  taskOf: (id: string | undefined) => PromiseTask | undefined
  me: ID | undefined
  today: ISODate
}

/** Every row of History, newest first. */
export function historyRows(input: HistoryInputs): HistoryRow[] {
  const { data, transcripts, taskOf, me, today } = input
  const students = new Map(data.students.map((s) => [s.id, s]))
  const byMeeting = input.promises ? promisesByMeeting(input.promises) : undefined
  return historyMeetings(data.meetings, data.students, me, today).map((m) => {
    const t = transcripts[m.id]
    return {
      meeting: m,
      student: students.get(m.studentId)!,
      captured: capturedKind(m, t),
      followUp: followUpKind(m, data.reports),
      promises: byMeeting ? promiseCounts(byMeeting.get(m.id) ?? [], taskOf, today) : undefined,
      agreed: byMeeting ? undefined : t?.status === 'ready' ? (t.agreements?.length ?? 0) : 0,
      unclaimed: unclaimed(m),
    }
  })
}

// ── One student ─────────────────────────────────────────────────────────────

/** "Last met 12 days ago", "Last met today", "Last met yesterday", or "No meetings yet". */
export function lastMetText(date: ISODate | undefined, today: ISODate): string {
  if (!date) return 'No meetings yet'
  const days = daysBetween(date, today)
  if (days <= 0) return 'Last met today'
  if (days === 1) return 'Last met yesterday'
  return `Last met ${days} days ago`
}

/**
 * The line above the table when one student is chosen:
 * "Last met 12 days ago · 4 meetings · 2 promises open". Open counts overdue
 * ones too. Without promises (not readable) that part is left out.
 */
export function studentLine(rows: readonly HistoryRow[], today: ISODate): string {
  if (rows.length === 0) return 'No meetings yet'
  const newest = rows.reduce((a, b) => (b.meeting.date > a.meeting.date ? b : a))
  const parts = [lastMetText(newest.meeting.date, today), `${rows.length} ${rows.length === 1 ? 'meeting' : 'meetings'}`]
  if (rows.every((r) => r.promises)) {
    const open = rows.reduce((n, r) => n + (r.promises!.open + r.promises!.overdue), 0)
    parts.push(`${open} ${open === 1 ? 'promise' : 'promises'} open`)
  }
  return parts.join(' · ')
}

// ── Find a student ──────────────────────────────────────────────────────────

/** The most students the type-ahead lists at once. */
export const FIND_SHOWN = 8

/**
 * Students for "Find a student…": those with a meeting in History, whose
 * name (first, last, full or local) starts a word with what was typed, the
 * ones whose first name starts with it first, then A to Z. Nothing typed:
 * none (the list opens only once something is typed).
 */
export function findStudents(students: readonly Student[], typed: string, limit = FIND_SHOWN): Student[] {
  const q = typed.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!q) return []
  const words = (s: Student) => [fullName(s), s.localName ?? ''].join(' ').toLowerCase()
  const hit = (s: Student) => {
    const name = words(s)
    return name.startsWith(q) || name.includes(` ${q}`) || (s.localName ?? '').toLowerCase().includes(q)
  }
  return students
    .filter(hit)
    .sort((a, b) => Number(!a.firstName.toLowerCase().startsWith(q)) - Number(!b.firstName.toLowerCase().startsWith(q)) || fullName(a).localeCompare(fullName(b)))
    .slice(0, limit)
}

/** The students with a row in History, A to Z, once each. */
export function historyStudents(rows: readonly HistoryRow[]): Student[] {
  const seen = new Map<ID, Student>()
  for (const r of rows) if (!seen.has(r.student.id)) seen.set(r.student.id, r.student)
  return [...seen.values()].sort((a, b) => fullName(a).localeCompare(fullName(b)))
}

/** Where a row opens: the meeting on the student's Meetings tab. */
export const meetingHref = (m: Pick<Meeting, 'id' | 'studentId'>): string => `/app/students/${m.studentId}?tab=meetings&meeting=${m.id}`

// ── Sent from one meeting ───────────────────────────────────────────────────

/** How a message from a meeting stands, in words. A cancelled one (Undo) is not listed. */
export const SENT_STATE_LABEL: Record<Exclude<OutboxStatus, 'cancelled'>, string> = {
  queued: 'Waiting to go',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Not sent',
}

export interface SentFromMeeting {
  id: ID
  /** "Meeting recap to Ava (Text)". Never the message's words. */
  text: string
  state: Exclude<OutboxStatus, 'cancelled'>
  at: string
  to: string
}

/**
 * The messages that went out from this meeting, oldest first, found exactly as
 * Undo finds them (src/lib/undoSend.ts): a meeting notice carries the meeting's
 * id; the recap's notice to the student is its known words; a parent update is
 * the words of an update approved in this meeting, or of a report made from it.
 * A reminder about a task from the meeting is the task's, not the meeting's, and
 * is not listed. Cancelled ones (Undo) are left out. Nothing is guessed from dates.
 */
export function sentFromMeeting(data: Pick<AppData, 'outbox' | 'reports' | 'students'>, meeting: Meeting): SentFromMeeting[] {
  const student = data.students.find((s) => s.id === meeting.studentId)
  const recap = meeting.recap?.review === 'approved' && student ? recapNotice(student, meeting) : undefined
  const parentWords = new Set<string>()
  for (const u of meeting.ai?.parentUpdates ?? []) if (u.review === 'approved') parentWords.add(`${u.parentId ?? ''}\u0000${u.bodyLocal ?? u.bodyEn}`)
  for (const r of data.reports) if (r.meetingId === meeting.id && r.status === 'sent') parentWords.add(`${r.parentId ?? ''}\u0000${r.bodyLocal ?? r.bodyEn}`)
  const fromIt = (m: OutboxMessage): boolean => {
    if (m.meetingId === meeting.id) return true
    if (m.studentId !== meeting.studentId) return false
    if (m.kind === 'meeting_recap') return m.toKind === 'student' && recap !== undefined && m.body === recap
    if (m.kind === 'parent_report') return m.toKind === 'parent' && parentWords.has(`${m.parentId ?? ''}\u0000${m.body}`)
    return false
  }
  return data.outbox
    .filter((m) => m.status !== 'cancelled' && fromIt(m))
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    .map((m) => ({
      id: m.id,
      text: `${kindLabelOf(m)} to ${m.toName} (${CHANNEL_LABEL[m.channel] ?? m.channel})`,
      state: m.status as Exclude<OutboxStatus, 'cancelled'>,
      at: m.sentAt,
      to: `/app/messages?message=${encodeURIComponent(m.id)}`,
    }))
}
