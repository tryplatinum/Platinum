// Meeting promises (docs/meetings/PLAN.md): one tracked promise from "what was
// agreed" in a meeting, as the browser and the server read the row (migration
// 20261215000025_meeting_promises.sql). Named "meeting promise" throughout so
// it is never mistaken for the older `promises` AI feature.
//
// Counselors only: nothing here is read by the student page, /me, the student
// link or a family-message builder. No database, no model.

import { z } from 'zod'
import type { TranscriptAgreement } from './transcripts.js'
import { MATCH_AT, likeness } from './agreements.js'

export const PROMISE_WHO = ['student', 'parent', 'counselor', 'other'] as const
export const PROMISE_STATUSES = ['open', 'done', 'dropped'] as const
export const PROMISE_LINK_KINDS = ['auto', 'confirmed', 'manual'] as const
export const PROMISE_WHAT_MAX = 300
export const PROMISE_REASON_MAX = 200

export type PromiseWho = (typeof PROMISE_WHO)[number]
export type PromiseStatus = (typeof PROMISE_STATUSES)[number]
export type PromiseLinkKind = (typeof PROMISE_LINK_KINDS)[number]

export interface MeetingPromise {
  id: string
  studentId: string
  meetingId: string
  transcriptId?: string
  /** Which item of the transcript's agreements it stands for; empty once a newer drafting run no longer owns it. */
  agreementIndex?: number
  who: PromiseWho
  parentId?: string
  name?: string
  what: string
  due?: string
  /** As stored. A linked promise is shown by its task's state; overdue is computed. */
  status: PromiseStatus
  droppedReason?: string
  taskId?: string
  linkKind?: PromiseLinkKind
  atSeconds?: number
  /** When a counselor last changed it by hand; empty for one nobody touched. */
  touchedAt?: string
  createdAt: string
  updatedAt: string
  doneAt?: string
}

/** The columns read for a promise. */
export const PROMISE_COLUMNS = 'id, student_id, meeting_id, transcript_id, agreement_index, who, parent_id, name, what, due, status, dropped_reason, task_id, link_kind, at_seconds, touched_at, created_at, updated_at, done_at'

const opt = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? undefined)

export const meetingPromiseRow = z.looseObject({
  id: z.string(),
  student_id: z.string(),
  meeting_id: z.string(),
  transcript_id: opt(z.string()),
  agreement_index: opt(z.number().int()),
  who: z.enum(PROMISE_WHO),
  parent_id: opt(z.string()),
  name: opt(z.string()),
  what: z.string(),
  due: opt(z.string()),
  status: z.enum(PROMISE_STATUSES),
  dropped_reason: opt(z.string()),
  task_id: opt(z.string()),
  link_kind: opt(z.enum(PROMISE_LINK_KINDS)),
  at_seconds: opt(z.number().int()),
  touched_at: opt(z.string()),
  created_at: z.string(),
  updated_at: z.string(),
  done_at: opt(z.string()),
})

/** One row as the app reads it, or undefined when it does not read. */
export function promiseFrom(row: unknown): MeetingPromise | undefined {
  const parsed = meetingPromiseRow.safeParse(row)
  if (!parsed.success) return undefined
  const r = parsed.data
  return {
    id: r.id,
    studentId: r.student_id,
    meetingId: r.meeting_id,
    transcriptId: r.transcript_id,
    agreementIndex: r.agreement_index,
    who: r.who,
    parentId: r.parent_id,
    name: r.name,
    what: r.what,
    due: r.due,
    status: r.status,
    droppedReason: r.dropped_reason,
    taskId: r.task_id,
    linkKind: r.link_kind,
    atSeconds: r.at_seconds,
    touchedAt: r.touched_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    doneAt: r.done_at,
  }
}

/** Rows that read; a row that does not is left out rather than failing the rest. */
export function promisesFromRows(rows: readonly unknown[]): MeetingPromise[] {
  return rows.map(promiseFrom).filter((p): p is MeetingPromise => p !== undefined)
}

// ── Decision or to-do ───────────────────────────────────────────────────────

const LEADING = /^((we|will|to)\s+)+/
const DECISION = /^(apply|applying|focus|keep|stay|stick with|skip|drop|not|no|don't|won't|go with|choose|chose|use|prioriti[sz]e|aim for|target|prefer|decided|agreed)\b/

/**
 * Whether an agreement is a decision (its promise starts done) rather than a
 * to-do (starts open): decided, no date, and its words start with a decision
 * word once a leading "we", "will" or "to" is set aside. Anything else is a
 * to-do, including all Chinese text. The same rule as the database's
 * meeting_promise_is_decision_ (migration 20261215000025); a parity check runs
 * both over the same lines.
 */
export function isDecision(a: Pick<TranscriptAgreement, 'decided' | 'due' | 'what'>): boolean {
  if (a.decided !== true || a.due) return false
  const words = a.what.replaceAll('’', "'").trim().toLowerCase().replace(LEADING, '')
  return DECISION.test(words)
}

// ── What a counselor sees ───────────────────────────────────────────────────

/** What a promise is shown as: overdue is computed, never stored. */
export type PromiseState = 'open' | 'overdue' | 'done' | 'dropped'

/** The task fields a promise's state reads. */
export interface PromiseTask {
  id: string
  status: string
  dueDate?: string
}

/** A promise's date: its own, else its linked task's. */
export const promiseDue = (p: Pick<MeetingPromise, 'due'>, task?: Pick<PromiseTask, 'dueDate'>): string | undefined => p.due ?? task?.dueDate

/**
 * A promise's state on a given day (YYYY-MM-DD): dropped stays dropped; a
 * linked promise whose task is known follows the task (done, else open or
 * overdue by its date); otherwise the stored status, open turning overdue the
 * day after its date. A promise with no date is never overdue. (PLAN section 3)
 */
export function promiseState(p: Pick<MeetingPromise, 'status' | 'due' | 'taskId'>, task: PromiseTask | undefined, today: string): PromiseState {
  if (p.status === 'dropped') return 'dropped'
  const linked = p.taskId && task && task.id === p.taskId ? task : undefined
  if (linked ? linked.status === 'done' : p.status === 'done') return 'done'
  const due = promiseDue(p, linked)
  return due && due < today ? 'overdue' : 'open'
}

// ── Linking (PLAN section 5) ────────────────────────────────────────────────

/** The draft fields "the same moment" reads (a drafted task, src/types.ts DraftTask). */
export interface PromiseDraft {
  id: string
  title: string
  /** The title as drafted, when the counselor changed it before approving. */
  original?: string
  owner: string
  dueDate: string
  dueDateBasis?: 'stated' | 'inferred' | 'unsaid'
  at?: number
  review: string
}

/** The meeting fields automatic linking reads. */
export interface PromiseMeeting {
  id: string
  ai?: { draftTasks: readonly PromiseDraft[]; auto?: { transcriptId: string } } | null
}

/** The task fields linking and suggestions read. */
export interface LinkTask extends PromiseTask {
  studentId: string
  title: string
  owner: string
  meetingId?: string
  source?: string
}

/** Seconds apart that still count as the same moment in a transcript. */
export const SAME_MOMENT_SECONDS = 15
/** Days apart a suggested task's date may be from the promise's. */
export const SUGGEST_DAYS = 7

const draftLikeness = (p: Pick<MeetingPromise, 'what'>, d: Pick<PromiseDraft, 'title' | 'original'>) => Math.max(likeness(p.what, d.title), d.original ? likeness(p.what, d.original) : 0)

/**
 * Whether a drafted task and a promise were said at the same moment of the
 * same drafting run: the same person (never "everyone"), the same thing
 * (titles alike), and the same date said or the same time in the transcript.
 */
export function sameMoment(p: Pick<MeetingPromise, 'who' | 'what' | 'due' | 'atSeconds'>, d: PromiseDraft): boolean {
  if (p.who === 'other' || d.owner !== p.who) return false
  if (draftLikeness(p, d) < MATCH_AT) return false
  const sameDate = d.dueDateBasis === 'stated' && Boolean(p.due) && d.dueDate === p.due
  const sameTime = typeof d.at === 'number' && typeof p.atSeconds === 'number' && Math.abs(d.at - p.atSeconds) <= SAME_MOMENT_SECONDS
  return sameDate || sameTime
}

/** A link to make: this promise is carried out by this task. */
export interface PromiseLink {
  promiseId: string
  taskId: string
}

/**
 * The automatic links still to make (link_kind 'auto'): for each open promise
 * nobody touched and nothing links, from the transcript its meeting's drafts
 * came from, the approved drafted task of the same moment, once that task
 * exists. One draft pairs with one promise, the closest in time first; a task
 * already carrying an automatic link of that meeting is not paired again.
 * Running it twice makes nothing new (the links made are no longer unlinked).
 */
export function autoLinks(promises: readonly MeetingPromise[], meetings: readonly PromiseMeeting[], tasks: readonly LinkTask[]): PromiseLink[] {
  const autoTaken = new Set(promises.filter((p) => p.linkKind === 'auto' && p.taskId).map((p) => p.taskId as string))
  const out: PromiseLink[] = []
  const byMeeting = new Map<string, MeetingPromise[]>()
  for (const p of promises) {
    if (p.status !== 'open' || p.taskId || p.touchedAt || !p.transcriptId) continue
    byMeeting.set(p.meetingId, [...(byMeeting.get(p.meetingId) ?? []), p])
  }
  for (const [meetingId, open] of byMeeting) {
    const meeting = meetings.find((m) => m.id === meetingId)
    const transcriptId = meeting?.ai?.auto?.transcriptId
    if (!meeting?.ai || !transcriptId) continue
    const pairs: { p: MeetingPromise; taskId: string; draftId: string; apart: number; alike: number }[] = []
    for (const d of meeting.ai.draftTasks) {
      if (d.review !== 'approved') continue
      const task = tasks.find((t) => t.meetingId === meetingId && t.source === 'ai_meeting' && t.title === d.title && !autoTaken.has(t.id))
      if (!task) continue
      for (const p of open) {
        if (p.transcriptId !== transcriptId || !sameMoment(p, d)) continue
        const apart = typeof d.at === 'number' && typeof p.atSeconds === 'number' ? Math.abs(d.at - p.atSeconds) : SAME_MOMENT_SECONDS + 1
        pairs.push({ p, taskId: task.id, draftId: d.id, apart, alike: draftLikeness(p, d) })
      }
    }
    pairs.sort((a, b) => a.apart - b.apart || b.alike - a.alike)
    const promisesUsed = new Set<string>()
    const draftsUsed = new Set<string>()
    for (const pair of pairs) {
      if (promisesUsed.has(pair.p.id) || draftsUsed.has(pair.draftId)) continue
      promisesUsed.add(pair.p.id)
      draftsUsed.add(pair.draftId)
      out.push({ promiseId: pair.p.id, taskId: pair.taskId })
    }
  }
  return out
}

/** "Not the same" pairs are kept as `promiseId:taskId`. */
export const notSameKey = (promiseId: string, taskId: string): string => `${promiseId}:${taskId}`

const dayNumber = (iso: string): number => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000)

/**
 * The existing task an open, unlinked promise most likely means, to offer as
 * "Looks like the task X": a task of the same student, not done, with the same
 * owner kind ("everyone" matches any), a title alike enough, and, when both
 * have a date, due within 7 days of the promise's. Pairs the counselor called
 * "Not the same" are left out. The most alike first, then the nearest date.
 */
export function suggestedTask<T extends LinkTask>(p: MeetingPromise, tasks: readonly T[], notSame: ReadonlySet<string> = new Set()): T | undefined {
  if (p.status !== 'open' || p.taskId) return undefined
  let best: { t: T; alike: number; apart: number } | undefined
  for (const t of tasks) {
    if (t.studentId !== p.studentId || t.status === 'done') continue
    if (p.who !== 'other' && t.owner !== p.who) continue
    if (notSame.has(notSameKey(p.id, t.id))) continue
    const alike = likeness(p.what, t.title)
    if (alike < MATCH_AT) continue
    const apart = p.due && t.dueDate ? Math.abs(dayNumber(p.due) - dayNumber(t.dueDate)) : 0
    if (apart > SUGGEST_DAYS) continue
    if (!best || alike > best.alike || (alike === best.alike && apart < best.apart)) best = { t, alike, apart }
  }
  return best?.t
}

// ── Status both ways (PLAN section 3) ───────────────────────────────────────

/** What a press does: change the linked task, change the promise itself, or nothing. */
export type PromiseStep = { kind: 'task'; taskId: string; status: 'done' | 'todo' } | { kind: 'promise'; status: PromiseStatus } | { kind: 'none' }

const linkedTask = (p: Pick<MeetingPromise, 'taskId'>, task: PromiseTask | undefined) => (p.taskId && task && task.id === p.taskId ? task : undefined)

/** Done: a linked promise marks its task done (the promise follows); an unlinked one is marked done itself. */
export function doneStep(p: MeetingPromise, task: PromiseTask | undefined): PromiseStep {
  if (p.status === 'dropped') return { kind: 'none' }
  const t = linkedTask(p, task)
  if (t) return t.status === 'done' ? { kind: 'none' } : { kind: 'task', taskId: t.id, status: 'done' }
  return p.status === 'done' ? { kind: 'none' } : { kind: 'promise', status: 'done' }
}

/** Reopen: a linked promise reopens its task; an unlinked done or dropped one is opened again. */
export function reopenStep(p: MeetingPromise, task: PromiseTask | undefined): PromiseStep {
  const t = p.status === 'dropped' ? undefined : linkedTask(p, task)
  if (t) return t.status === 'done' ? { kind: 'task', taskId: t.id, status: 'todo' } : { kind: 'none' }
  return p.status === 'open' ? { kind: 'none' } : { kind: 'promise', status: 'open' }
}

/** Promises whose task is gone from the firm's tasks: open and unlinked, as the database leaves them (FK set null). */
export function withoutTasks(byId: Readonly<Record<string, MeetingPromise>>, goneTaskIds: ReadonlySet<string>): Record<string, MeetingPromise> {
  if (goneTaskIds.size === 0) return { ...byId }
  return Object.fromEntries(Object.entries(byId).map(([id, p]) => [id, p.taskId && goneTaskIds.has(p.taskId) ? { ...p, taskId: undefined, linkKind: undefined } : p]))
}

// ── Make a task (PLAN 5.3) ──────────────────────────────────────────────────

/** Days after today a task made from a promise with no date is due. */
export const NO_DATE_DAYS = 7

export interface PromiseNewTask {
  studentId: string
  meetingId: string
  title: string
  owner: 'student' | 'parent' | 'counselor'
  ownerParentId?: string
  dueDate: string
  category: 'planning'
}

const addDays = (iso: string, days: number): string => new Date((dayNumber(iso) + days) * 86_400_000).toISOString().slice(0, 10)

/** The task "Make a task" makes: the promise's owner ("everyone" becomes the counselor), words and date (or 7 days from today). */
export function taskForPromise(p: MeetingPromise, today: string): PromiseNewTask {
  const owner = p.who === 'other' ? 'counselor' : p.who
  return {
    studentId: p.studentId,
    meetingId: p.meetingId,
    title: p.what.trim().replace(/[.。]$/, ''),
    owner,
    ...(owner === 'parent' && p.parentId ? { ownerParentId: p.parentId } : {}),
    dueDate: p.due ?? addDays(today, NO_DATE_DAYS),
    category: 'planning',
  }
}

// ── Lists and counts ────────────────────────────────────────────────────────

/** A student's or a meeting's promises in reading order: by meeting, then the order they were said. */
export function promisesWhere(byId: Readonly<Record<string, MeetingPromise>>, test: (p: MeetingPromise) => boolean): MeetingPromise[] {
  return Object.values(byId)
    .filter(test)
    .sort((a, b) => a.meetingId.localeCompare(b.meetingId) || (a.agreementIndex ?? 99) - (b.agreementIndex ?? 99) || (a.atSeconds ?? 0) - (b.atSeconds ?? 0) || a.createdAt.localeCompare(b.createdAt))
}

export interface PromiseCounts {
  agreed: number
  open: number
  overdue: number
  done: number
  dropped: number
}

/** How a list of promises stands on a day. */
export function promiseCounts(list: readonly MeetingPromise[], taskOf: (id: string | undefined) => PromiseTask | undefined, today: string): PromiseCounts {
  const counts: PromiseCounts = { agreed: list.length, open: 0, overdue: 0, done: 0, dropped: 0 }
  for (const p of list) counts[promiseState(p, taskOf(p.taskId), today)]++
  return counts
}

/** "3 agreed · 1 open · 1 overdue": parts at 0 left out, except agreed. */
export function countsText(c: PromiseCounts): string {
  const parts = [`${c.agreed} agreed`]
  if (c.open) parts.push(`${c.open} open`)
  if (c.overdue) parts.push(`${c.overdue} overdue`)
  if (c.done) parts.push(`${c.done} done`)
  if (c.dropped) parts.push(`${c.dropped} dropped`)
  return parts.join(' · ')
}

/** Who a promise is for, in a counselor's words: the student's first name, the parent's name, "You", "Everyone". */
export function promiseWho(p: Pick<MeetingPromise, 'who' | 'parentId' | 'name'>, student: { firstName: string; parents: readonly { id: string; name: string }[] }): string {
  if (p.who === 'student') return student.firstName
  if (p.who === 'parent') return student.parents.find((x) => x.id === p.parentId)?.name ?? p.name?.trim() ?? 'Parent'
  if (p.who === 'counselor') return 'You'
  return 'Everyone'
}

/** History and the timeline: the 5 most recent first, then 20 more each time "More" is pressed. */
export const PAGE_FIRST = 5
export const PAGE_MORE = 20
export const paged = <T>(list: readonly T[], shown: number): { rows: T[]; left: number } => ({ rows: list.slice(0, shown), left: Math.max(0, list.length - shown) })

// ── Promises beside "what was agreed" (phase 5) ─────────────────────────────

/** Words compared the way the database's sync does: lower case, spaces squashed, end punctuation dropped. */
export const promiseWords = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.,;:!?。，；：！？]+$/u, '')

/** The agreement fields matching reads. */
export interface PromiseAgreement {
  who: PromiseWho
  what: string
}

/**
 * The promise each agreement of a transcript stands for, in the agreements'
 * order: the one made from that line (same transcript and index), else a kept
 * promise of the same meeting with the same person and words (a promise the
 * counselor touched before a redraft keeps no index: decision D10). `kept` is
 * every other promise of the meeting, listed as "from an earlier draft".
 */
export function promisesForAgreements(
  agreements: readonly PromiseAgreement[],
  transcriptId: string | undefined,
  meetingPromises: readonly MeetingPromise[],
): { lines: (MeetingPromise | undefined)[]; kept: MeetingPromise[] } {
  const used = new Set<string>()
  const lines = agreements.map((a, i) => {
    const own = transcriptId ? meetingPromises.find((p) => !used.has(p.id) && p.transcriptId === transcriptId && p.agreementIndex === i) : undefined
    const found = own ?? meetingPromises.find((p) => !used.has(p.id) && p.agreementIndex === undefined && p.who === a.who && promiseWords(p.what) === promiseWords(a.what))
    if (found) used.add(found.id)
    return found
  })
  return { lines, kept: meetingPromises.filter((p) => !used.has(p.id)) }
}

/** State words a counselor reads. */
export const PROMISE_STATE_LABEL: Record<PromiseState, string> = { open: 'Open', overdue: 'Overdue', done: 'Done', dropped: 'Dropped' }

/** How one promise stands, for the assistant: state, date, overdue, and its task when linked. Read only. */
export interface PromiseFacts {
  state: PromiseState
  due?: string
  overdue: boolean
  task?: { id: string; title: string; link: PromiseLinkKind }
  droppedReason?: string
}

export function promiseFacts(p: MeetingPromise, task: (PromiseTask & { title: string }) | undefined, today: string): PromiseFacts {
  const linked = p.taskId && task && task.id === p.taskId ? task : undefined
  const state = promiseState(p, linked, today)
  const due = promiseDue(p, linked)
  return {
    state,
    ...(due ? { due } : {}),
    overdue: state === 'overdue',
    ...(linked && p.linkKind ? { task: { id: linked.id, title: linked.title, link: p.linkKind } } : {}),
    ...(state === 'dropped' && p.droppedReason ? { droppedReason: p.droppedReason } : {}),
  }
}

/** Days ahead "Promises due this week" looks. */
export const DUE_SOON_DAYS = 7

/** A promise on Today: its state and the date it is listed by. */
export interface DuePromise {
  promise: MeetingPromise
  state: 'open' | 'overdue'
  due: string
}

/**
 * "Promises due this week": promises of the meetings this member holds
 * (meetings.counselor_id is theirs), still open, overdue first (oldest date
 * first), then due from today to 7 days ahead (soonest first). A promise with
 * no date is not listed; nor one of a student no longer in the caseload.
 */
export function promisesDue(
  promises: readonly MeetingPromise[],
  meetings: readonly { id: string; counselorId?: string }[],
  students: ReadonlySet<string>,
  me: string | undefined,
  taskOf: (id: string | undefined) => PromiseTask | undefined,
  today: string,
): DuePromise[] {
  if (!me) return []
  const mine = new Set(meetings.filter((m) => m.counselorId === me).map((m) => m.id))
  const until = addDays(today, DUE_SOON_DAYS)
  const out: DuePromise[] = []
  for (const p of promises) {
    if (!mine.has(p.meetingId) || !students.has(p.studentId)) continue
    const task = taskOf(p.taskId)
    const state = promiseState(p, task, today)
    if (state !== 'open' && state !== 'overdue') continue
    const due = promiseDue(p, p.taskId && task?.id === p.taskId ? task : undefined)
    if (!due || (state === 'open' && due > until)) continue
    out.push({ promise: p, state, due })
  }
  return out.sort((a, b) => (a.state === b.state ? 0 : a.state === 'overdue' ? -1 : 1) || a.due.localeCompare(b.due) || a.promise.createdAt.localeCompare(b.promise.createdAt))
}

/** Remind is for a student's or a parent's promise with a date to remind about (its own, or its task's). */
export function canRemind(p: Pick<MeetingPromise, 'who' | 'due' | 'taskId' | 'status'>, task: PromiseTask | undefined): boolean {
  if (p.status === 'dropped' || (p.who !== 'student' && p.who !== 'parent')) return false
  return Boolean(p.due || (p.taskId && task?.id === p.taskId && task.dueDate))
}
