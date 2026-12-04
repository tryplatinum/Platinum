// Noticing: what is worth saying to one counselor, from counted facts. Pure:
// the firm's records, the counselor's profile and today go in; observations
// come out. Nothing here asks a model, writes anywhere or draws anything.
//
// Saying nothing is the usual result. A detector that lacks the numbers it
// needs returns nothing, and every observation carries the fact it rests on.
//
//   Kind              Fires when                                                   Needs
//   ────────────────  ───────────────────────────────────────────────────────────  ─────────────────────────────────
//   rhythm            days since the last meeting are past 1.5 times the usual     a usual gap with that student
//                     gap with that student, and nothing is scheduled              (3 meetings)
//   quiet             open tasks, and no work of any kind for longer than the      longestQuietDays (5 students)
//                     usual longest quiet stretch across the caseload
//   promise           a quote stored with a meeting 2 to 14 days ago has no task   a stored quote (the one model
//                     or message since that shares its words                       call, made when notes are approved)
//   update_missed     a meeting 2 to 10 days ago has no parent update, drafted     parentUpdateShare of 0.6 or more
//                     or sent, and the student has a parent                        (5 meetings)
//   usual_task        a task that followed 60% or more of the earlier meetings     a learned usual task, and 4 earlier
//                     with the same title is absent 2 to 14 days after one         meetings of that title with tasks
//   deadline_cluster  3 or more students share a deadline day within 14 days and   none
//                     one of them has no open task due on or before it
//   heavy_day         tomorrow has 4 or more meetings, fewer than half briefed     none
//   waiting           a draft has waited more than twice the usual time, and at    draftWaitHours (5 drafts)
//                     least a day
//   reply_waiting     a family's reply is unread after two working days            none (work days, else Mon to Fri)
//   trusted           the last 20 rule reminders of a kind went out unchanged;     20 decided reminders of the kind
//                     the firm's owner only, and only while the switch is off

import type { AppData, Approval, ID, Meeting, Student, Task } from '../../types'
import { addDays, daysBetween, formatDate, toISODate, type ISODate } from '../dates.js'
import { reminderSwitch } from '../reminders.js'
import { normalizeTitle } from './learn.js'
import type { CounselorProfile, NewObservation, Observation, ObservationKind, StatedProfile, StoppedKind } from './types'

// ── The numbers ─────────────────────────────────────────────────────────────

export const NOTICE = {
  /** Past this many times the usual gap, a meeting is due. */
  rhythmTimes: 1.5,
  /** A meeting is looked at for a promise, or a usual task, from this many days after it… */
  settleDays: 2,
  /** …to this many. */
  promiseDays: 14,
  usualTaskDays: 14,
  /** A meeting is looked at for a parent update from `settleDays` to this many days after it. */
  updateDays: 10,
  /** "Most meetings": the share of meetings followed by a parent update, or by one task title. */
  most: 0.6,
  /** Earlier meetings of the same title, with tasks, before a usual task is expected of that title. */
  usualTaskMeetings: 4,
  clusterStudents: 3,
  clusterDays: 14,
  heavyMeetings: 4,
  /** A draft has waited when it is past this many times the usual wait… */
  waitingTimes: 2,
  /** …and never before this many hours. */
  waitingFloorHours: 24,
  replyWorkingDays: 2,
  /** The last this many rule reminders of one kind, all unchanged. */
  trustedDrafts: 20,
  laterDays: 7,
  /** On Today: at most this many a day. One a load is the caller's to keep: it asks once. */
  perDay: 3,
  /** This many dismissals of one kind in a row stop that kind. */
  dismissalsInARow: 3,
  /** How many the assistant is given. */
  forAssistant: 3,
} as const

/** The two kinds that may also be said as a small notification, once each a day. */
export const NOTIFY_KINDS: readonly ObservationKind[] = ['reply_waiting', 'heavy_day']

export interface NoticeInput {
  data: AppData
  profile: CounselorProfile
  /** The signed-in counselor's user id. */
  me: ID
  today: ISODate
  /** The same moment as `today`, to the minute. */
  now: Date
  /** True for the firm's owner. `trusted` is made for nobody else. */
  owner?: boolean
  /** What is already stored for this counselor, in any status. */
  observations?: readonly Observation[]
}

type Ctx = Omit<NoticeInput, 'observations'>

// ── Small helpers ───────────────────────────────────────────────────────────

const live = (data: AppData): Student[] => data.students.filter((s) => !s.archived)
const isLive = (data: AppData, id: ID | undefined): boolean => Boolean(id) && data.students.some((s) => s.id === id && !s.archived)
const open = (t: Task) => t.status !== 'done'
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

function approvalsOf(m: Meeting): Approval[] {
  const all = [m.ai?.notesApproval, m.recap?.approval, ...(m.ai?.draftTasks ?? []).map((t) => t.approval), ...(m.ai?.parentUpdates ?? []).map((u) => u.approval), ...(m.ai?.profileChanges ?? []).map((c) => c.approval), ...(m.ai?.personalNotes ?? []).map((n) => n.approval)]
  return all.filter((a): a is Approval => Boolean(a))
}

/** A meeting is this counselor's when they approved something from it, or when nothing on it names anyone. The same rule the learner uses. */
export function isMine(m: Meeting, me: ID): boolean {
  const named = approvalsOf(m).map((a) => a.byId).filter(Boolean)
  return named.length === 0 || named.includes(me)
}

const held = (data: AppData, me: ID, today: ISODate): Meeting[] => data.meetings.filter((m) => m.status === 'completed' && m.date <= today && isMine(m, me) && isLive(data, m.studentId))
const hasNotes = (m: Meeting) => Boolean(m.transcript?.trim())

/** The moment a meeting ended, which stands in for when its drafts were written (that time is not stored). */
function endOf(m: Meeting): number {
  const [h, min] = m.time.split(':').map(Number)
  const end = new Date(`${m.date}T00:00:00`)
  end.setHours(h || 0, (min || 0) + m.durationMin, 0, 0)
  return end.getTime()
}

/** The Monday-to-Friday week, used until the counselor's own work days are learned. */
const WEEKDAYS = [1, 2, 3, 4, 5]

/** Working days that have fully begun since a moment: the days after its own day, up to and including today. */
export function workingDaysSince(from: string, today: ISODate, workDays: readonly number[] = WEEKDAYS): number {
  const start = toISODate(new Date(from))
  let n = 0
  for (let day = addDays(start, 1); day <= today && n < 60; day = addDays(day, 1)) {
    if (workDays.includes(new Date(`${day}T12:00:00`).getDay())) n++
  }
  return n
}

// ── A promise and whether it was kept ───────────────────────────────────────

const STOP = new Set(
  'about after again also another around because been before being could does doing done each every from going have having here into just like make more most much must need next only other over really said same send should some soon such than that their them then there these they this those through today tomorrow until very want week well were what when where which while will with would your yours email call text meeting'.split(' '),
)
const CJK = /[㐀-鿿豈-﫿]/

/** The words a sentence is matched by: Latin words of four letters or more that are not common ones, and pairs of Chinese characters. */
export function significantWords(text: string): Set<string> {
  const words = new Set<string>()
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w) continue
    if (CJK.test(w)) {
      for (let i = 0; i + 1 < w.length; i++) if (CJK.test(w[i]) && CJK.test(w[i + 1])) words.add(w.slice(i, i + 2))
    } else if (w.length >= 4 && !STOP.has(w)) {
      // "essays" and "essay" are one word.
      words.add(w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)
    }
  }
  return words
}

/**
 * True when `text` covers the promise: it shares two of its significant words,
 * or its only one. A quote with no significant word counts as kept, so the
 * detector says nothing when it cannot tell.
 */
export function coversPromise(quote: string, text: string): boolean {
  const want = significantWords(quote)
  if (want.size === 0) return true
  const have = significantWords(text)
  let shared = 0
  for (const w of want) if (have.has(w)) shared++
  return shared >= Math.min(2, want.size)
}

/** True when a task or a message for the student, made on or after the meeting's day, covers the quote. */
export function promiseKept(data: AppData, m: Meeting, quote: string): boolean {
  if (significantWords(quote).size === 0) return true
  const since = m.date
  if (data.tasks.some((t) => t.studentId === m.studentId && t.createdOn >= since && coversPromise(quote, `${t.title} ${t.detail ?? ''}`))) return true
  if ((m.ai?.draftTasks ?? []).some((t) => t.review !== 'dismissed' && coversPromise(quote, `${t.title} ${t.detail ?? ''}`))) return true
  return data.outbox.some((o) => o.studentId === m.studentId && o.status !== 'cancelled' && toISODate(new Date(o.approvedAt ?? o.sentAt)) >= since && coversPromise(quote, `${o.body} ${o.bodyEn ?? ''}`))
}

// ── The detectors ───────────────────────────────────────────────────────────
// Each returns what should exist now. The same cause always gives the same key.

function rhythm({ data, profile, today }: Ctx): NewObservation[] {
  const out: NewObservation[] = []
  for (const s of live(data)) {
    const r = profile.learned.students?.[s.id]
    if (!r?.usualGapDays || !r.lastMeetingOn || r.usualGapDays.value < 1) continue
    const daysSince = daysBetween(r.lastMeetingOn, today)
    if (daysSince <= r.usualGapDays.value * NOTICE.rhythmTimes) continue
    if (!rhythmHolds(data, s.id, r.lastMeetingOn, today)) continue
    out.push({ kind: 'rhythm', studentId: s.id, key: `rhythm:${s.id}:${r.lastMeetingOn}`, fact: { studentId: s.id, lastMeetingOn: r.lastMeetingOn, daysSince, usualGapDays: r.usualGapDays.value, meetings: r.usualGapDays.n } })
  }
  return out
}
/** Nothing scheduled from today on, and no meeting held after the one the fact names. */
const rhythmHolds = (data: AppData, studentId: ID, lastMeetingOn: ISODate, today: ISODate) =>
  !data.meetings.some((m) => m.studentId === studentId && ((m.status === 'scheduled' && m.date >= today) || (m.status === 'completed' && m.date > lastMeetingOn)))

function quiet({ data, profile, today }: Ctx): NewObservation[] {
  const usual = profile.learned.longestQuietDays
  if (!usual || usual.value < 1) return []
  const out: NewObservation[] = []
  for (const s of live(data)) {
    const lastTouchOn = profile.learned.students?.[s.id]?.lastTouchOn
    if (!lastTouchOn) continue
    const openTasks = data.tasks.filter((t) => t.studentId === s.id && open(t)).length
    const daysSince = daysBetween(lastTouchOn, today)
    if (!openTasks || daysSince <= usual.value) continue
    out.push({ kind: 'quiet', studentId: s.id, key: `quiet:${s.id}:${lastTouchOn}`, fact: { studentId: s.id, lastTouchOn, daysSince, usualDays: usual.value, students: usual.n, openTasks } })
  }
  return out
}

function promise({ data, me, today }: Ctx): NewObservation[] {
  const out: NewObservation[] = []
  for (const m of held(data, me, today)) {
    const age = daysBetween(m.date, today)
    if (age < NOTICE.settleDays || age > NOTICE.promiseDays || m.ai?.notesReview !== 'approved') continue
    ;(m.ai.promises ?? []).forEach((p, index) => {
      if (!p.quote.trim() || promiseKept(data, m, p.quote)) return
      out.push({ kind: 'promise', studentId: m.studentId, key: `promise:${m.id}:${index}`, fact: { studentId: m.studentId, meetingId: m.id, meetingDate: m.date, quote: p.quote, index, dueOn: addDays(today, 3) } })
    })
  }
  return out
}

/** A meeting with notes, a student with a parent, and no parent update drafted, decided or sent since. */
function updateMissing(data: AppData, m: Meeting): boolean {
  const student = data.students.find((s) => s.id === m.studentId)
  if (!student || student.archived || student.parents.length === 0 || !hasNotes(m)) return false
  // A draft that waits, was approved, or was discarded on purpose is not a missing one.
  if ((m.ai?.parentUpdates ?? []).length > 0) return false
  if (data.reports.some((r) => r.meetingId === m.id || (r.studentId === m.studentId && r.createdOn >= m.date))) return false
  return !data.outbox.some((o) => o.studentId === m.studentId && o.toKind === 'parent' && o.status !== 'cancelled' && toISODate(new Date(o.approvedAt ?? o.sentAt)) >= m.date)
}

function updateMissed({ data, profile, me, today }: Ctx): NewObservation[] {
  const share = profile.learned.parentUpdateShare
  if (!share || share.value < NOTICE.most) return []
  const out: NewObservation[] = []
  for (const m of held(data, me, today)) {
    const daysAgo = daysBetween(m.date, today)
    if (daysAgo < NOTICE.settleDays || daysAgo > NOTICE.updateDays || !updateMissing(data, m)) continue
    out.push({ kind: 'update_missed', studentId: m.studentId, key: `update_missed:${m.id}`, fact: { studentId: m.studentId, meetingId: m.id, meetingDate: m.date, daysAgo, share: share.value, meetings: share.n } })
  }
  return out
}

/** How meetings are grouped as "the same title". An untitled meeting is one group of its own. */
export const meetingTitleKey = (m: Pick<Meeting, 'title'>): string => normalizeTitle(m.title) || 'meeting'

/** True when the student has that task (by normalized title) made on or after the meeting's day, or a draft of it from the meeting that was not left alone. */
function taskPresent(data: AppData, m: Meeting, taskKey: string): boolean {
  if (data.tasks.some((t) => t.studentId === m.studentId && t.createdOn >= m.date && normalizeTitle(t.title) === taskKey)) return true
  // Waiting in the review, approved, or discarded on purpose: in each case the counselor has it in hand.
  return (m.ai?.draftTasks ?? []).some((t) => normalizeTitle(t.title) === taskKey)
}

function usualTask({ data, profile, me, today }: Ctx): NewObservation[] {
  const learnedTasks = profile.learned.usualTasks ?? []
  if (!learnedTasks.length) return []
  const mine = held(data, me, today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const tasksOf = new Map<ID, Set<string>>()
  for (const t of data.tasks) {
    if (!t.meetingId) continue
    if (!tasksOf.has(t.meetingId)) tasksOf.set(t.meetingId, new Set())
    tasksOf.get(t.meetingId)!.add(normalizeTitle(t.title))
  }
  const lead = profile.learned.taskLeadDays?.value ?? 7
  const out: NewObservation[] = []
  for (const m of mine) {
    const age = daysBetween(m.date, today)
    if (age < NOTICE.settleDays || age > NOTICE.usualTaskDays || !hasNotes(m)) continue
    const group = meetingTitleKey(m)
    const earlier = mine.filter((x) => x.id !== m.id && meetingTitleKey(x) === group && (x.date + x.time).localeCompare(m.date + m.time) < 0 && tasksOf.has(x.id))
    if (earlier.length < NOTICE.usualTaskMeetings) continue
    for (const usual of learnedTasks) {
      const followed = earlier.filter((x) => tasksOf.get(x.id)!.has(usual.key)).length
      if (followed / earlier.length < NOTICE.most || taskPresent(data, m, usual.key)) continue
      const dueOn = [addDays(m.date, lead), addDays(today, 1)].sort()[1]
      out.push({ kind: 'usual_task', studentId: m.studentId, key: `usual_task:${m.id}:${usual.key}`, fact: { studentId: m.studentId, meetingId: m.id, meetingDate: m.date, title: usual.title, taskKey: usual.key, followed, of: earlier.length, dueOn } })
    }
  }
  return out
}

const UNDECIDED = new Set(['considering', 'in_progress'])

/** For one deadline day: the students who share it, and those among them with no open task due on or before it. */
function clusterOn(data: AppData, date: ISODate): { studentIds: ID[]; without: ID[] } {
  const studentIds = [...new Set(data.colleges.filter((c) => c.deadline === date && UNDECIDED.has(c.status) && isLive(data, c.studentId)).map((c) => c.studentId))].sort()
  const without = studentIds.filter((id) => !data.tasks.some((t) => t.studentId === id && open(t) && t.dueDate <= date))
  return { studentIds, without }
}

function deadlineCluster({ data, today }: Ctx): NewObservation[] {
  const until = addDays(today, NOTICE.clusterDays)
  const dates = [...new Set(data.colleges.map((c) => c.deadline ?? '').filter((d) => d >= today && d <= until))].sort()
  const out: NewObservation[] = []
  for (const date of dates) {
    const { studentIds, without } = clusterOn(data, date)
    if (studentIds.length < NOTICE.clusterStudents || without.length === 0) continue
    out.push({ kind: 'deadline_cluster', studentId: without[0], key: `deadline_cluster:${date}`, fact: { date, daysAway: daysBetween(today, date), studentIds, without } })
  }
  return out
}

function tomorrowOf(data: AppData, date: ISODate): { meetingIds: ID[]; unbriefed: ID[] } {
  const list = data.meetings.filter((m) => m.status === 'scheduled' && m.date === date && isLive(data, m.studentId)).sort((a, b) => a.time.localeCompare(b.time))
  return { meetingIds: list.map((m) => m.id), unbriefed: list.filter((m) => !m.brief).map((m) => m.id) }
}

function heavyDay({ data, today }: Ctx): NewObservation[] {
  const date = addDays(today, 1)
  const { meetingIds, unbriefed } = tomorrowOf(data, date)
  const briefs = meetingIds.length - unbriefed.length
  if (meetingIds.length < NOTICE.heavyMeetings || briefs * 2 >= meetingIds.length) return []
  return [{ kind: 'heavy_day', key: `heavy_day:${date}`, fact: { date, meetings: meetingIds.length, briefs, meetingIds: unbriefed } }]
}

/** Every draft still to be decided, with the moment it began to wait. `id` says where it lives: "proposal:…", "draft:…", "meeting:…". */
export function pendingDrafts(data: AppData, me: ID): { id: string; since: number }[] {
  const out: { id: string; since: number }[] = []
  for (const p of data.agentProposals) if (p.status === 'pending' && isLive(data, p.studentId)) out.push({ id: `proposal:${p.id}`, since: Date.parse(p.createdAt) })
  for (const d of data.messageDrafts) if (d.status === 'draft' && isLive(data, d.studentId)) out.push({ id: `draft:${d.id}`, since: Date.parse(d.createdAt) })
  for (const m of data.meetings) {
    if (m.status !== 'completed' || !isLive(data, m.studentId) || !isMine(m, me)) continue
    const waits = m.ai?.notesReview === 'pending' || (m.ai?.draftTasks ?? []).some((t) => t.review === 'pending') || (m.ai?.parentUpdates ?? []).some((u) => u.review === 'pending') || m.recap?.review === 'pending'
    if (waits) out.push({ id: `meeting:${m.id}`, since: endOf(m) })
  }
  return out.filter((d) => Number.isFinite(d.since))
}

/** The Monday of the week a day is in: one `waiting` observation a week at most. */
const weekOf = (day: ISODate): ISODate => addDays(day, -((new Date(`${day}T12:00:00`).getDay() + 6) % 7))

function waiting({ data, profile, me, today, now }: Ctx): NewObservation[] {
  const usual = profile.learned.draftWaitHours
  if (!usual) return []
  const limit = Math.max(usual.value * NOTICE.waitingTimes, NOTICE.waitingFloorHours)
  const late = pendingDrafts(data, me)
    .map((d) => ({ id: d.id, hours: (now.getTime() - d.since) / 3_600_000 }))
    .filter((d) => d.hours > limit)
    .sort((a, b) => b.hours - a.hours)
  if (!late.length) return []
  return [{ kind: 'waiting', key: `waiting:${weekOf(today)}`, fact: { count: late.length, oldestHours: Math.round(late[0].hours), usualHours: usual.value, drafts: usual.n, ids: late.map((d) => d.id) } }]
}

function replyWaiting({ data, profile, today }: Ctx): NewObservation[] {
  const workDays = profile.learned.workDays?.value ?? WEEKDAYS
  const out: NewObservation[] = []
  for (const r of data.replies) {
    if (r.seenAt || !isLive(data, r.studentId)) continue
    const workingDays = workingDaysSince(r.receivedAt, today, workDays)
    if (workingDays < NOTICE.replyWorkingDays) continue
    out.push({ kind: 'reply_waiting', studentId: r.studentId, key: `reply_waiting:${r.id}`, fact: { studentId: r.studentId, replyId: r.id, outboxId: r.outboxId, fromName: r.fromName ?? '', receivedAt: r.receivedAt, workingDays } })
  }
  return out
}

const REMINDER_KINDS = ['reminder_upcoming', 'reminder_late'] as const

function trusted({ data, profile, owner }: Ctx): NewObservation[] {
  if (!owner) return []
  const rules = reminderSwitch(data.reminderRules)
  if (rules.automatic || !rules.anyOn) return []
  const out: NewObservation[] = []
  for (const kind of REMINDER_KINDS) {
    const tally = profile.learned.drafts?.[kind]
    if (!tally || tally.n < NOTICE.trustedDrafts || tally.unchanged < NOTICE.trustedDrafts) continue
    out.push({ kind: 'trusted', key: `trusted:${kind}`, fact: { reminderKind: kind, unchanged: tally.unchanged } })
  }
  return out
}

const DETECTORS: Record<ObservationKind, (ctx: Ctx) => NewObservation[]> = { rhythm, quiet, promise, update_missed: updateMissed, usual_task: usualTask, deadline_cluster: deadlineCluster, heavy_day: heavyDay, waiting, reply_waiting: replyWaiting, trusted }

// ── What should exist now ───────────────────────────────────────────────────

/** True when the counselor asked not to hear this kind: at all, or for this student. */
export function isStopped(stated: Pick<StatedProfile, 'stopped'>, kind: ObservationKind, studentId?: ID): boolean {
  return stated.stopped.some((s) => s.kind === kind && (!s.studentId || s.studentId === studentId))
}

/** Every observation the records support today, whatever is stored and whatever was stopped. */
export function candidates(input: Ctx): NewObservation[] {
  return (Object.keys(DETECTORS) as ObservationKind[]).flatMap((kind) => DETECTORS[kind](input))
}

/**
 * The observations to store now: those the records support, less the ones the
 * counselor stopped and the ones already stored under the same key (in any
 * status, so nothing is made twice and nothing declined comes back).
 */
export function notice(input: NoticeInput): NewObservation[] {
  const have = new Set((input.observations ?? []).map((o) => o.key))
  const seen = new Set<string>()
  return candidates(input).filter((o) => {
    if (have.has(o.key) || seen.has(o.key) || isStopped(input.profile.stated, o.kind, o.studentId)) return false
    seen.add(o.key)
    return true
  })
}

// ── Whether one still holds ─────────────────────────────────────────────────

/**
 * False when the cause is gone: the meeting was scheduled, the task was added,
 * the update was sent, the reply was read, the brief exists, the switch was
 * turned on. Read from the observation's own fact. The caller then closes it
 * without a word.
 */
export function stillTrue(o: Pick<Observation, 'kind' | 'fact' | 'studentId'>, { data, profile, me, today, owner }: Ctx): boolean {
  const f = o.fact
  if (o.studentId && !isLive(data, o.studentId)) return false
  const meeting = () => data.meetings.find((m) => m.id === str(f.meetingId))
  switch (o.kind) {
    case 'rhythm':
      return rhythmHolds(data, str(f.studentId), str(f.lastMeetingOn), today)
    case 'quiet': {
      const last = profile.learned.students?.[str(f.studentId)]?.lastTouchOn
      return (!last || last === str(f.lastTouchOn)) && data.tasks.some((t) => t.studentId === str(f.studentId) && open(t))
    }
    case 'promise': {
      const m = meeting()
      const quote = m?.ai?.promises?.[num(f.index)]?.quote
      return Boolean(m && quote && daysBetween(m.date, today) <= NOTICE.promiseDays && !promiseKept(data, m, quote))
    }
    case 'update_missed': {
      const m = meeting()
      return Boolean(m && daysBetween(m.date, today) <= NOTICE.updateDays && updateMissing(data, m))
    }
    case 'usual_task': {
      const m = meeting()
      return Boolean(m && daysBetween(m.date, today) <= NOTICE.usualTaskDays && !taskPresent(data, m, str(f.taskKey)))
    }
    case 'deadline_cluster': {
      if (str(f.date) < today) return false
      const { studentIds, without } = clusterOn(data, str(f.date))
      return studentIds.length >= NOTICE.clusterStudents && without.length > 0
    }
    case 'heavy_day': {
      if (str(f.date) <= today) return false
      const { meetingIds, unbriefed } = tomorrowOf(data, str(f.date))
      return meetingIds.length >= NOTICE.heavyMeetings && (meetingIds.length - unbriefed.length) * 2 < meetingIds.length
    }
    case 'waiting': {
      const still = new Set(pendingDrafts(data, me).map((d) => d.id))
      return ids(f.ids).some((id) => still.has(id))
    }
    case 'reply_waiting':
      return data.replies.some((r) => r.id === str(f.replyId) && !r.seenAt)
    case 'trusted': {
      const rules = reminderSwitch(data.reminderRules)
      return Boolean(owner) && !rules.automatic && rules.anyOn
    }
  }
}

/** The stored observations whose cause is gone, for the caller to close. Decided ones are left as the record of the decision. */
export function toClose(observations: readonly Observation[], ctx: Ctx): ID[] {
  return observations.filter((o) => (o.status === 'new' || o.status === 'shown' || o.status === 'later') && !stillTrue(o, ctx)).map((o) => o.id)
}

// ── Order ───────────────────────────────────────────────────────────────────

/** After the ones bound to a date, the rest in this order: nearest a family first, the firm's own settings last. */
const KIND_ORDER: ObservationKind[] = ['heavy_day', 'deadline_cluster', 'reply_waiting', 'promise', 'update_missed', 'usual_task', 'rhythm', 'quiet', 'waiting', 'trusted']
const DATED: ReadonlySet<ObservationKind> = new Set(['heavy_day', 'deadline_cluster'])

/**
 * By how soon a student is affected: an observation bound to a date (tomorrow's
 * meetings, a shared deadline) by that date, soonest first; then the others by
 * kind, in KIND_ORDER; then by how large the fact is, then by key. Stable.
 */
export function rank<T extends Pick<Observation, 'kind' | 'fact' | 'key'>>(observations: readonly T[]): T[] {
  const size = (o: T) => num(o.fact.daysSince) || num(o.fact.daysAgo) || num(o.fact.workingDays) || num(o.fact.oldestHours)
  return [...observations].sort((a, b) => {
    const da = DATED.has(a.kind), db = DATED.has(b.kind)
    if (da !== db) return da ? -1 : 1
    if (da && db && str(a.fact.date) !== str(b.fact.date)) return str(a.fact.date).localeCompare(str(b.fact.date))
    const k = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    return k || size(b) - size(a) || a.key.localeCompare(b.key)
  })
}

// ── What may be shown, and what a response does ─────────────────────────────

/** True when a stored observation may be said now: not decided, not snoozed, not stopped, for this viewer, and still so. */
export function allowed(o: Observation, ctx: Ctx): boolean {
  if (o.status === 'acted' || o.status === 'dismissed') return false
  // Brought up by the assistant: the server marks it shown with the time it was said. Not said again, here or there.
  if (o.status === 'shown' && o.decidedAt) return false
  if (o.status === 'later' && (!o.snoozeUntil || Date.parse(o.snoozeUntil) > ctx.now.getTime())) return false
  if (o.kind === 'trusted' && !ctx.owner) return false
  if (isStopped(ctx.profile.stated, o.kind, o.studentId)) return false
  return stillTrue(o, ctx)
}

/** Every stored observation that may be said now, highest first. */
export const sayable = (observations: readonly Observation[], ctx: Ctx): Observation[] => rank(observations.filter((o) => allowed(o, ctx)))

/**
 * The one line for Today on this load, or nothing. `shownToday` is how many
 * lines Today has already shown this counselor today (the caller counts; at
 * most three a day), and `shownIds` are those already shown today, which are
 * shown again in place of a new one, so a reload does not use up the day.
 */
export function nextToShow(observations: readonly Observation[], ctx: Ctx, shown: { today: number; ids?: readonly ID[] } = { today: 0 }): Observation | undefined {
  const list = sayable(observations, ctx)
  const again = list.find((o) => shown.ids?.includes(o.id))
  if (again) return again
  return shown.today >= NOTICE.perDay ? undefined : list[0]
}

/** The three highest for the assistant, with what was already shown on Today today left out. */
export function forAssistant(observations: readonly Observation[], ctx: Ctx, shownTodayIds: readonly ID[] = []): Observation[] {
  return sayable(observations, ctx).filter((o) => !shownTodayIds.includes(o.id)).slice(0, NOTICE.forAssistant)
}

/** The observations that may be said as a small notification: the two kinds only. The caller says each kind once a day. */
export const forNotification = (observations: readonly Observation[], ctx: Ctx): Observation[] => sayable(observations, ctx).filter((o) => NOTIFY_KINDS.includes(o.kind))

export type NoticeResponse = 'acted' | 'later' | 'not_useful' | 'stop'

export interface ResponseResult {
  /** What to store on the observation (`decideObservation`). */
  status: Observation['status']
  snoozeUntil?: string
  /** Set when the stopped list changed (`saveStated({ stopped })`). */
  stopped?: StoppedKind[]
  /** True when this response made the third dismissal in a row, and the kind was stopped for the counselor. */
  stoppedByItself?: boolean
}

/**
 * What a response does. The action marks it acted. `Later` hides it for 7 days.
 * `Not useful` stops that kind for that student; `Stop these` stops it for the
 * counselor. Three dismissals of one kind in a row stop that kind too.
 * `observations` is everything stored for this counselor, this one included as it was.
 */
export function afterResponse(o: Observation, response: NoticeResponse, { stated, observations, now }: { stated: StatedProfile; observations: readonly Observation[]; now: Date }): ResponseResult {
  if (response === 'acted') return { status: 'acted' }
  if (response === 'later') return { status: 'later', snoozeUntil: new Date(now.getTime() + NOTICE.laterDays * 86_400_000).toISOString() }
  const stopped = [...stated.stopped]
  const add = (s: StoppedKind) => {
    if (!isStopped({ stopped }, s.kind, s.studentId)) stopped.push(s)
  }
  if (response === 'stop') add({ kind: o.kind })
  else if (o.studentId) add({ kind: o.kind, studentId: o.studentId })
  // The last decisions of this kind before this one, newest first: two dismissals there make this the third in a row.
  const before = observations.filter((x) => x.id !== o.id && x.kind === o.kind && x.decidedAt && x.status !== 'new' && x.status !== 'shown').sort((a, b) => str(b.decidedAt).localeCompare(str(a.decidedAt)))
  const third = before.length >= NOTICE.dismissalsInARow - 1 && before.slice(0, NOTICE.dismissalsInARow - 1).every((x) => x.status === 'dismissed')
  const stoppedByItself = third && !isStopped({ stopped }, o.kind)
  if (stoppedByItself) stopped.push({ kind: o.kind, auto: true })
  return { status: 'dismissed', ...(stopped.length !== stated.stopped.length ? { stopped } : {}), ...(stoppedByItself ? { stoppedByItself } : {}) }
}

/** How I work, "Turn back on": the kind is said again, for every student. */
export const turnBackOn = (stated: Pick<StatedProfile, 'stopped'>, kind: ObservationKind): StoppedKind[] => stated.stopped.filter((s) => s.kind !== kind)

/** The kinds stopped for the counselor as a whole, for the "Stopped: …" list. */
export const stoppedKinds = (stated: Pick<StatedProfile, 'stopped'>): ObservationKind[] => [...new Set(stated.stopped.filter((s) => !s.studentId).map((s) => s.kind))]

// ── Saying it ───────────────────────────────────────────────────────────────

/**
 * What an observation's button does, as data. Each names something the app
 * already has; the caller carries it out.
 *
 *   propose_times        the assistant, on the student's thread, with `ask` in the box (openAssistant): it proposes times as a card
 *   draft_checkin        the same, asking for a check-in message: an assistant draft that waits for approval
 *   draft_parent_update  the student's Parent reports tab, "Draft a report" (services/ai parentReport, then the Inbox)
 *   add_task             the store's addTask with this title and day; with no title, the student's Tasks "Add" form
 *   prepare_briefs       "Prepare brief" for each meeting (services/ai preMeetingBrief, then the store's setMeetingBrief)
 *   open_students        the roster filtered to these students (/app/students?ids=)
 *   open_inbox           /app
 *   open_conversation    Messages on the reply (/app/messages?message=<replyId>)
 *   open_reminder_switch Settings, Reminders (/app/settings?section=reminders)
 */
export type ActionSpec =
  | { type: 'propose_times'; studentId: ID; ask: string }
  | { type: 'draft_checkin'; studentId: ID; ask: string }
  | { type: 'draft_parent_update'; studentId: ID; meetingId: ID; to: string }
  | { type: 'add_task'; studentId: ID; title?: string; dueOn: ISODate; meetingId?: ID; owner: 'student' | 'counselor'; to: string }
  | { type: 'prepare_briefs'; meetingIds: ID[] }
  | { type: 'open_students'; studentIds: ID[]; to: string }
  | { type: 'open_inbox'; to: string }
  | { type: 'open_conversation'; studentId: ID; replyId: ID; to: string }
  | { type: 'open_reminder_switch'; to: string }

export interface Said {
  /** One sentence: the fact, then nothing more. The offer is the button. */
  text: string
  action: { label: string; do: ActionSpec }
}

/** "9 days" under two weeks, "5 weeks" from there. */
export function span(days: number): string {
  if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'}`
  const weeks = Math.round(days / 7)
  return `${weeks} weeks`
}
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const hoursSpan = (hours: number) => (hours >= 48 ? span(Math.round(hours / 24)) : many(Math.max(1, Math.round(hours)), 'hour'))
const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

const REMINDER_WORDS = { reminder_upcoming: 'reminders before a due date', reminder_late: 'reminders about late tasks' } as const

/**
 * The fixed sentence for an observation, with its numbers filled in, and the
 * one action that goes with it. Undefined when the records it names are gone.
 */
export function sentenceFor(o: Pick<Observation, 'kind' | 'fact' | 'studentId'>, data: AppData): Said | undefined {
  const f = o.fact
  const nameOf = (id: ID | undefined) => data.students.find((s) => s.id === id)?.firstName
  const name = nameOf(o.studentId)
  const studentId = o.studentId ?? ''
  switch (o.kind) {
    case 'rhythm':
      if (!name) return undefined
      return { text: `${possessive(name)} last meeting was ${span(num(f.daysSince))} ago; you usually meet every ${span(num(f.usualGapDays))}.`, action: { label: 'Propose times', do: { type: 'propose_times', studentId, ask: `Propose times for my next meeting with ${name}.` } } }
    case 'quiet':
      if (!name) return undefined
      return { text: `${possessive(name)} record has been quiet for ${span(num(f.daysSince))}, with ${many(num(f.openTasks), 'task')} open.`, action: { label: 'Draft a check-in', do: { type: 'draft_checkin', studentId, ask: `Draft a short check-in message to ${name} about their open tasks.` } } }
    case 'promise': {
      if (!name) return undefined
      const quote = str(f.quote).trim()
      return {
        text: `The notes from ${formatDate(str(f.meetingDate))} with ${name} say “${clip(quote, 120)}”, and no task or message since mentions it.`,
        action: { label: 'Add a task', do: { type: 'add_task', studentId, title: clip(quote, 90), dueOn: str(f.dueOn) || '', meetingId: str(f.meetingId), owner: 'counselor', to: `/app/students/${studentId}` } },
      }
    }
    case 'update_missed':
      if (!name) return undefined
      return { text: `${possessive(name)} meeting on ${formatDate(str(f.meetingDate))} has no parent update; you send one after most meetings.`, action: { label: 'Draft an update', do: { type: 'draft_parent_update', studentId, meetingId: str(f.meetingId), to: `/app/students/${studentId}?tab=reports` } } }
    case 'usual_task':
      if (!name) return undefined
      return {
        text: `After a meeting like ${possessive(name)} on ${formatDate(str(f.meetingDate))} you usually add “${clip(str(f.title), 80)}”; this one has none.`,
        action: { label: 'Add the task', do: { type: 'add_task', studentId, title: str(f.title), dueOn: str(f.dueOn), meetingId: str(f.meetingId), owner: 'student', to: `/app/students/${studentId}` } },
      }
    case 'deadline_cluster': {
      const without = ids(f.without)
      const first = nameOf(without[0])
      if (!first) return undefined
      const who = without.length === 1 ? `${first} has` : `${without.length} of them have`
      const text = `${many(ids(f.studentIds).length, 'student')} have a deadline on ${formatDate(str(f.date))}, and ${who} nothing due before it.`
      if (without.length === 1) return { text, action: { label: 'Add a task', do: { type: 'add_task', studentId: without[0], dueOn: addDays(str(f.date), -3), owner: 'student', to: `/app/students/${without[0]}` } } }
      return { text, action: { label: 'See these students', do: { type: 'open_students', studentIds: without, to: `/app/students?ids=${without.join(',')}` } } }
    }
    case 'heavy_day': {
      const briefs = num(f.briefs)
      return { text: `Tomorrow has ${many(num(f.meetings), 'meeting')}, and ${briefs === 0 ? 'none has' : `${briefs} ${briefs === 1 ? 'has' : 'have'}`} a brief.`, action: { label: 'Prepare briefs', do: { type: 'prepare_briefs', meetingIds: ids(f.meetingIds) } } }
    }
    case 'waiting': {
      const count = num(f.count)
      const waited = count === 1 ? `1 draft has waited ${hoursSpan(num(f.oldestHours))}` : `${count} drafts have waited, the oldest for ${hoursSpan(num(f.oldestHours))}`
      return { text: `${waited}; you usually decide within ${hoursSpan(num(f.usualHours))}.`, action: { label: 'Open the Inbox', do: { type: 'open_inbox', to: '/app' } } }
    }
    case 'reply_waiting': {
      const from = str(f.fromName).trim() || (name ? `${possessive(name)} family` : '')
      if (!from) return undefined
      const whose = str(f.fromName).trim() ? `${possessive(from)} reply` : `A reply from ${from}`
      return { text: `${whose} has been unread for ${many(num(f.workingDays), 'working day')}.`, action: { label: 'Open it', do: { type: 'open_conversation', studentId, replyId: str(f.replyId), to: `/app/messages?message=${str(f.replyId)}` } } }
    }
    case 'trusted': {
      const words = REMINDER_WORDS[str(f.reminderKind) as keyof typeof REMINDER_WORDS]
      if (!words) return undefined
      return { text: `The last ${num(f.unchanged)} ${words} went out exactly as drafted.`, action: { label: 'Send these automatically', do: { type: 'open_reminder_switch', to: '/app/settings?section=reminders' } } }
    }
  }
}

/** What the assistant is given for one observation: the fixed sentence, the offer and the numbers it must keep. */
export function forModel(o: Pick<Observation, 'kind' | 'fact' | 'studentId'>, data: AppData): { kind: ObservationKind; studentId?: ID; sentence: string; offer: string; fact: Record<string, unknown> } | undefined {
  const said = sentenceFor(o, data)
  return said ? { kind: o.kind, ...(o.studentId ? { studentId: o.studentId } : {}), sentence: said.text, offer: said.action.label, fact: o.fact } : undefined
}

/** How a kind is named in How I work ("Stopped: …"). */
export const KIND_NAME: Record<ObservationKind, string> = {
  rhythm: 'a meeting that is due',
  quiet: 'a quiet record',
  promise: 'something you said you would do',
  update_missed: 'a meeting with no parent update',
  usual_task: 'a task you usually add',
  deadline_cluster: 'students who share a deadline',
  heavy_day: 'a full day tomorrow',
  waiting: 'drafts that have waited',
  reply_waiting: 'an unread reply',
  trusted: 'reminders you never change',
}
