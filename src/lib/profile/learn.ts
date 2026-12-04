// What the app's own code counts about how one counselor works. Pure: the
// firm's records, this counselor's touches and today go in; numbers come out.
// No model is asked, and nothing here writes anywhere.
//
// A number is used only when it has enough behind it. Every learned value
// carries `n`, the number of records it came from, and a value under its
// minimum is absent, not zero. A new firm has an empty result.
//
//   Value                    Counted from                                          Minimum
//   ───────────────────────  ────────────────────────────────────────────────────  ─────────────────────────
//   students[id].usualGap    the last five gaps between held meetings              3 meetings with the student
//   longestQuietDays         each student's longest gap between days of work,      5 students with 3 or more
//                            over 120 days; the median across students             days of work each
//   meetingMinutes           the last twenty held meetings' lengths; the median    5 meetings
//   workDays, workHours      the last 200 times they approved, sent or logged      20 times
//   draftWaitHours           the last forty drafts with a known start and          5 drafts
//                            decision; the median
//   usualTasks               task titles that follow their meetings                3 meetings with that title
//   taskLeadDays             days from a meeting to its tasks' due dates           5 tasks
//   parentUpdateShare        the last ten held meetings with notes                 5 meetings
//   drafts[kind]             the last twenty decided drafts of the kind            5 drafts
//
// "This counselor": a draft's approval carries the approver's id, so approved
// drafts, sent messages and Activity lines are exact. A meeting has no owner on
// record: it is this counselor's when they approved something from it or
// logged a `met` touch that day, and it counts for everyone in the firm when
// nothing on it names anyone (older records, and anything only discarded).

import type { AppData, Approval, ID, Meeting } from '../../types'
import { addDays, daysBetween, toISODate, type ISODate } from '../dates.js'
import { DRAFT_KINDS, type Counted, type DraftKind, type DraftOutcome, type DraftTally, type Forgotten, type LearnedKey, type LearnedProfile, type ReminderDecision, type StudentRhythm, type Touch, type UsualTask } from './types.js'

export const MIN = {
  /** Held meetings with one student before a usual gap is given. */
  gapMeetings: 3,
  /** Students with enough days of work before a usual longest quiet stretch is given. */
  quietStudents: 5,
  /** Days of work on one student before that student counts toward it. */
  quietDays: 3,
  meetingMinutes: 5,
  workStamps: 20,
  draftWait: 5,
  usualTask: 3,
  taskLead: 5,
  parentUpdateMeetings: 5,
  drafts: 5,
} as const

/** How far back, in days, work on a student is looked at for the usual longest quiet stretch. */
export const QUIET_WINDOW_DAYS = 120
export const DRAFTS_LOOKED_AT = 20
export const REMINDER_LOG_MAX = 40

export interface LearnInput {
  data: AppData
  /** The signed-in counselor's user id. */
  me: ID
  /** This counselor's own touches. */
  touches: readonly Touch[]
  today: ISODate
  /** What was learned before. Only the reminder log is carried forward from it. */
  prior?: LearnedProfile
  /** Values the counselor asked to be forgotten; those still inside their 30 days are left out. */
  forgotten?: readonly Forgotten[]
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
const counted = <T>(value: T, n: number): Counted<T> => ({ value, n })
const round1 = (x: number) => Math.round(x * 10) / 10
const dayOf = (stamp: string): ISODate => toISODate(new Date(stamp))

/** A task title as it is matched: lower case, no punctuation or numbers, one space between words. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[“”"'’‘`]/g, '')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Every approval recorded inside one meeting's drafts. */
function approvalsOf(m: Meeting): Approval[] {
  const all = [m.ai?.notesApproval, m.recap?.approval, ...(m.ai?.draftTasks ?? []).map((t) => t.approval), ...(m.ai?.parentUpdates ?? []).map((u) => u.approval), ...(m.ai?.profileChanges ?? []).map((c) => c.approval), ...(m.ai?.personalNotes ?? []).map((n) => n.approval)]
  return all.filter((a): a is Approval => Boolean(a))
}

/** True when a value's key was forgotten and its 30 days are not over. */
export function isForgotten(forgotten: readonly Forgotten[] | undefined, key: LearnedKey, today: ISODate): boolean {
  return Boolean(forgotten?.some((f) => f.key === key && f.until > today))
}

export const sameText = (a: string | undefined, b: string | undefined) => (a ?? '').trim() === (b ?? '').trim()

const tally = (outcomes: DraftOutcome[]): DraftTally | undefined => {
  const last = outcomes.slice(-DRAFTS_LOOKED_AT)
  if (last.length < MIN.drafts) return undefined
  return { unchanged: last.filter((o) => o === 'unchanged').length, edited: last.filter((o) => o === 'edited').length, discarded: last.filter((o) => o === 'discarded').length, n: last.length }
}

/** Adds one decided rule reminder to the log, newest last, keeping the last forty. */
export function withReminderDecision(learned: LearnedProfile, decision: ReminderDecision): LearnedProfile {
  return { ...learned, reminderLog: [...(learned.reminderLog ?? []), decision].slice(-REMINDER_LOG_MAX) }
}

export function learn({ data, me, touches, today, prior, forgotten }: LearnInput): LearnedProfile {
  const forgot = (key: LearnedKey) => isForgotten(forgotten, key, today)
  const live = new Set(data.students.filter((s) => !s.archived).map((s) => s.id))
  const metDays = new Set(touches.filter((t) => t.kind === 'met').map((t) => `${t.studentId}|${t.day}`))

  // ── Whose meeting ──
  const mine = (m: Meeting): boolean => {
    const ids = approvalsOf(m).map((a) => a.byId).filter(Boolean)
    if (ids.includes(me) || metDays.has(`${m.studentId}|${m.date}`)) return true
    return ids.length === 0
  }
  const byMe = (a: Approval | undefined) => Boolean(a) && (a!.byId === undefined || a!.byId === me)
  const held = data.meetings.filter((m) => m.status === 'completed' && m.date <= today && mine(m)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const heldIds = new Set(held.map((m) => m.id))
  const meetingOf = new Map(data.meetings.map((m) => [m.id, m]))

  // ── Days of work on each student: the touches, and what the records say this counselor did ──
  const days = new Map<ID, Set<ISODate>>()
  const worked = (studentId: ID, day: ISODate) => {
    if (!studentId || !day || day > today) return
    if (!days.has(studentId)) days.set(studentId, new Set())
    days.get(studentId)!.add(day)
  }
  for (const t of touches) worked(t.studentId, t.day)
  for (const m of held) worked(m.studentId, m.date)
  for (const o of data.outbox) if (o.approvedBy === me || o.approval?.byId === me) worked(o.studentId, dayOf(o.approvedAt ?? o.sentAt))
  for (const e of data.activity) if (e.actorUser === me) worked(e.studentId, dayOf(e.at))
  for (const t of data.tasks) if (t.approval?.byId === me) worked(t.studentId, dayOf(t.approval.at))

  // ── Each student ──
  const students: Record<ID, StudentRhythm> = {}
  for (const id of live) {
    if (forgot(`student:${id}`)) continue
    const dates = [...new Set(held.filter((m) => m.studentId === id).map((m) => m.date))].sort()
    const touched = [...(days.get(id) ?? [])].sort()
    if (!dates.length && !touched.length) continue
    const rhythm: StudentRhythm = { meetings: dates.length }
    if (touched.length) rhythm.lastTouchOn = touched[touched.length - 1]
    if (dates.length) rhythm.lastMeetingOn = dates[dates.length - 1]
    if (dates.length >= MIN.gapMeetings) {
      const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d)).slice(-5)
      rhythm.usualGapDays = counted(Math.round(median(gaps)), dates.length)
    }
    students[id] = rhythm
  }

  const learned: LearnedProfile = { asOf: today }
  if (Object.keys(students).length) learned.students = students

  // ── The usual longest quiet stretch ──
  if (!forgot('longestQuietDays')) {
    const since = addDays(today, -QUIET_WINDOW_DAYS)
    const longest: number[] = []
    for (const id of live) {
      const recent = [...(days.get(id) ?? [])].filter((d) => d >= since).sort()
      if (recent.length < MIN.quietDays) continue
      longest.push(Math.max(...recent.slice(1).map((d, i) => daysBetween(recent[i], d))))
    }
    if (longest.length >= MIN.quietStudents) learned.longestQuietDays = counted(Math.round(median(longest)), longest.length)
  }

  // ── Meeting length ──
  if (!forgot('meetingMinutes')) {
    const lengths = held.slice(-20).map((m) => m.durationMin).filter((n) => n > 0)
    if (lengths.length >= MIN.meetingMinutes) learned.meetingMinutes = counted(Math.round(median(lengths)), lengths.length)
  }

  // ── When they work: the times they approved, sent or logged something ──
  const stamps: string[] = [
    ...data.activity.filter((e) => e.actorUser === me).map((e) => e.at),
    ...data.outbox.filter((o) => o.approvedBy === me && o.approvedAt).map((o) => o.approvedAt!),
    ...data.agentProposals.filter((p) => p.decidedBy === me && p.decidedAt).map((p) => p.decidedAt!),
    ...data.meetings.flatMap((m) => approvalsOf(m).filter((a) => a.byId === me).map((a) => a.at)),
  ]
    .filter((s) => !Number.isNaN(new Date(s).getTime()))
    .sort()
    .slice(-200)
  if (stamps.length >= MIN.workStamps) {
    const when = stamps.map((s) => new Date(s))
    if (!forgot('workDays')) {
      const perDay = [0, 0, 0, 0, 0, 0, 0]
      for (const d of when) perDay[d.getDay()]++
      const usual = perDay.map((n, day) => ({ n, day })).filter((x) => x.n / when.length >= 0.1).map((x) => x.day)
      if (usual.length) learned.workDays = counted(usual, when.length)
    }
    if (!forgot('workHours')) {
      const hours = when.map((d) => d.getHours()).sort((a, b) => a - b)
      const at = (share: number) => hours[Math.min(hours.length - 1, Math.floor(share * hours.length))]
      learned.workHours = counted({ from: at(0.1), to: Math.min(24, at(0.9) + 1) }, when.length)
    }
  }

  // ── How long a draft waits ──
  if (!forgot('draftWaitHours')) {
    const waits: { at: string; hours: number }[] = []
    const add = (from: string | undefined, to: string | undefined) => {
      if (!from || !to) return
      const hours = (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000
      // A wait past thirty days is a draft that was left, not a habit.
      if (hours >= 0 && hours <= 24 * 30) waits.push({ at: to, hours })
    }
    for (const p of data.agentProposals) if (p.decidedBy === me) add(p.createdAt, p.decidedAt)
    for (const d of data.messageDrafts) if (d.approval?.byId === me) add(d.createdAt, d.approval.at)
    for (const m of held) {
      // Drafts are written when the meeting is logged, which is not stored: the end of the meeting stands in for it.
      const [h, min] = m.time.split(':').map(Number)
      const end = new Date(`${m.date}T00:00:00`)
      end.setHours(h || 0, (min || 0) + m.durationMin, 0, 0)
      for (const a of approvalsOf(m)) if (a.byId === me) add(end.toISOString(), a.at)
    }
    const last = waits.sort((a, b) => a.at.localeCompare(b.at)).slice(-40)
    if (last.length >= MIN.draftWait) learned.draftWaitHours = counted(round1(median(last.map((w) => w.hours))), last.length)
  }

  // ── What they usually assign ──
  const after = data.tasks.filter((t) => t.meetingId && heldIds.has(t.meetingId))
  const withTasks = new Set(after.map((t) => t.meetingId!))
  const byTitle = new Map<string, { title: string; on: string; meetings: Set<ID> }>()
  for (const t of after) {
    const key = normalizeTitle(t.title)
    if (!key) continue
    const on = meetingOf.get(t.meetingId!)!.date
    const seen = byTitle.get(key) ?? { title: t.title, on, meetings: new Set<ID>() }
    seen.meetings.add(t.meetingId!)
    if (on >= seen.on) Object.assign(seen, { title: t.title, on })
    byTitle.set(key, seen)
  }
  const usual: UsualTask[] = [...byTitle.entries()]
    .filter(([key, v]) => v.meetings.size >= MIN.usualTask && !forgot(`usualTask:${key}`))
    .map(([key, v]) => ({ title: v.title, key, n: v.meetings.size, meetings: withTasks.size }))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
    .slice(0, 8)
  if (usual.length) learned.usualTasks = usual

  if (!forgot('taskLeadDays')) {
    const leads = after.map((t) => daysBetween(meetingOf.get(t.meetingId!)!.date, t.dueDate)).filter((d) => d >= 0 && d <= 120)
    if (leads.length >= MIN.taskLead) learned.taskLeadDays = counted(Math.round(median(leads)), leads.length)
  }

  // ── Whether a parent update follows a meeting ──
  if (!forgot('parentUpdateShare')) {
    const lastTen = held.filter((m) => m.transcript?.trim()).slice(-10)
    if (lastTen.length >= MIN.parentUpdateMeetings) {
      const followed = lastTen.filter((m) => (m.ai?.parentUpdates ?? []).some((u) => u.review === 'approved') || data.reports.some((r) => r.meetingId === m.id && r.status === 'sent')).length
      learned.parentUpdateShare = counted(Math.round((followed / lastTen.length) * 100) / 100, lastTen.length)
    }
  }

  // ── How each kind of draft was decided ──
  const decided: Record<DraftKind, { at: string; outcome: DraftOutcome }[]> = { meeting_notes: [], task: [], parent_update: [], recap: [], parent_report: [], weekly_text: [], reminder_upcoming: [], reminder_late: [], assistant: [] }
  const outcomeOf = (review: string, approval: Approval | undefined, edited: boolean): DraftOutcome | undefined => {
    if (review === 'dismissed') return 'discarded'
    if (review !== 'approved' || !byMe(approval)) return undefined
    return edited ? 'edited' : 'unchanged'
  }
  for (const m of held) {
    // A discard carries no time of its own; the meeting's day orders it.
    const note = (kind: DraftKind, outcome: DraftOutcome | undefined, approval: Approval | undefined) => {
      if (outcome) decided[kind].push({ at: approval?.at ?? `${m.date}T23:59:59`, outcome })
    }
    if (m.ai) {
      note('meeting_notes', outcomeOf(m.ai.notesReview, m.ai.notesApproval, m.ai.notesOriginal !== undefined && m.ai.notesOriginal !== notesText(m.ai)), m.ai.notesApproval)
      for (const t of m.ai.draftTasks) note('task', outcomeOf(t.review, t.approval, t.original !== undefined && !sameText(t.original, t.title)), t.approval)
      for (const u of m.ai.parentUpdates) note('parent_update', outcomeOf(u.review, u.approval, u.original !== undefined && !sameText(u.original, u.bodyLocal ?? u.bodyEn)), u.approval)
    }
    if (m.recap) note('recap', outcomeOf(m.recap.review, m.recap.approval, m.recap.original !== undefined && !sameText(m.recap.original, recapText(m.recap))), m.recap.approval)
  }
  for (const r of data.reports) {
    if (r.status === 'sent' && r.source && r.approval?.byId === me) decided.parent_report.push({ at: r.approval.at, outcome: r.source.original !== undefined && !sameText(r.source.original, r.bodyLocal ?? r.bodyEn) ? 'edited' : 'unchanged' })
  }
  for (const w of data.weeklyTexts) {
    if (w.status === 'sent' && w.approval?.byId === me) decided.weekly_text.push({ at: w.approval.at, outcome: w.source?.original !== undefined && !sameText(w.source.original, w.body) ? 'edited' : 'unchanged' })
    if (w.status === 'skipped') decided.weekly_text.push({ at: `${w.weekStart}T23:59:59`, outcome: 'discarded' })
  }
  for (const p of data.agentProposals) {
    // Whether an assistant draft was changed before approval is not on record: an approved one counts as unchanged.
    if (p.decidedBy === me && p.decidedAt && p.status !== 'pending') decided.assistant.push({ at: p.decidedAt, outcome: p.status === 'approved' ? 'unchanged' : 'discarded' })
  }
  const reminderLog = (prior?.reminderLog ?? []).slice(-REMINDER_LOG_MAX)
  for (const d of reminderLog) decided[d.kind].push({ at: d.at, outcome: d.outcome })

  const drafts: Partial<Record<DraftKind, DraftTally>> = {}
  for (const kind of DRAFT_KINDS) {
    if (forgot(`drafts:${kind}`)) continue
    const t = tally(decided[kind].sort((a, b) => a.at.localeCompare(b.at)).map((d) => d.outcome))
    if (t) drafts[kind] = t
  }
  if (Object.keys(drafts).length) learned.drafts = drafts
  // A forgotten reminder kind starts its count again.
  const keptLog = reminderLog.filter((d) => !forgot(`drafts:${d.kind}`))
  if (keptLog.length) learned.reminderLog = keptLog

  return learned
}

/** The text of a meeting's notes as one string, for telling whether they were edited. */
export const notesText = (ai: { decided: string[]; progress: string[]; watch: string[]; notes: string[] }): string => JSON.stringify([ai.decided, ai.progress, ai.watch, ai.notes])
/** The text of a recap as one string, for the same. */
export const recapText = (recap: { summary: string; nextSteps: string[] }): string => [recap.summary, ...recap.nextSteps].join('\n')

/** Days since this counselor last worked on a student, or undefined when they never did. */
export function daysSinceTouch(learned: LearnedProfile, studentId: ID, today: ISODate): number | undefined {
  const on = learned.students?.[studentId]?.lastTouchOn
  return on ? daysBetween(on, today) : undefined
}

/** Days since the last held meeting with a student, or undefined when there was none. */
export function daysSinceMeeting(learned: LearnedProfile, studentId: ID, today: ISODate): number | undefined {
  const on = learned.students?.[studentId]?.lastMeetingOn
  return on ? daysBetween(on, today) : undefined
}

/** True when what was learned is from before today, or was never counted. */
export const learnIsDue = (learned: LearnedProfile, today: ISODate): boolean => learned.asOf !== today
