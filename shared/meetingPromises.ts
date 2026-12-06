// Meeting promises (docs/meetings/PLAN.md): one tracked promise from "what was
// agreed" in a meeting, as the browser and the server read the row (migration
// 20261215000025_meeting_promises.sql). Named "meeting promise" throughout so
// it is never mistaken for the older `promises` AI feature.
//
// Counselors only: nothing here is read by the student page, /me, the student
// link or a family-message builder. No database, no model.

import { z } from 'zod'
import type { TranscriptAgreement } from './transcripts.js'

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
