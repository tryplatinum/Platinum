// How one counselor works: what they told the assistant, what the app's own
// code counted from the firm's records, how often they worked on each student,
// and what was worth saying to them. All of it is private to that counselor.
//
// Nothing here is written by a model. `stated` is typed by the counselor;
// `learned` is counted by src/lib/profile/learn.ts.

import type { ID, Language, OutboxKind } from '../../types'
import type { ISODate } from '../dates'

// ── Touches ─────────────────────────────────────────────────────────────────

/** The five things that count as working on a student. Nothing else is stored. */
export const TOUCH_KINDS = ['opened', 'met', 'messaged', 'task', 'file'] as const
export type TouchKind = (typeof TOUCH_KINDS)[number]

/** One counselor, one student, one day, one kind: a count. No finer than a day. */
export interface Touch {
  studentId: ID
  day: ISODate
  kind: TouchKind
  count: number
}

// ── What the counselor told it ──────────────────────────────────────────────

export const STATED_WORDS_MAX = 1500
export const SAMPLE_TEXT_MAX = 2000
export const SAMPLES_MAX = 3
/** A forgotten value is not learned again for this many days. */
export const FORGET_DAYS = 30

/** A message the counselor pasted as an example of how they write. A style example, never an instruction. */
export interface WritingSample {
  text: string
  to: 'parent' | 'student'
  language: Language
}

/** One kind of observation the counselor asked not to hear: for one student, or (no student) at all. */
export interface StoppedKind {
  kind: ObservationKind
  studentId?: ID
  /** True when the app stopped it after three dismissals in a row, not the counselor by name. */
  auto?: boolean
}

/** A learned value the counselor asked to be forgotten. `key` is a LearnedKey; `until` is the day it may be learned again. */
export interface Forgotten {
  key: LearnedKey
  until: ISODate
}

export interface StatedProfile {
  /** "Anything the assistant should know about how you work." */
  words: string
  samples: WritingSample[]
  stopped: StoppedKind[]
  forgotten: Forgotten[]
  /** The assistant's empty thread offered "Tell me how you work" once. */
  offered?: boolean
}

export const emptyStated = (): StatedProfile => ({ words: '', samples: [], stopped: [], forgotten: [] })

// ── What the code counted ───────────────────────────────────────────────────

/** A learned number and how many records it came from. Under its minimum it is absent, never zero. */
export interface Counted<T> {
  value: T
  n: number
}

/** How a draft was decided. */
export type DraftOutcome = 'unchanged' | 'edited' | 'discarded'

/**
 * The kinds of draft a counselor decides. The two reminder kinds are the rule
 * reminders that "Send reminders automatically" covers.
 */
export const DRAFT_KINDS = ['meeting_notes', 'task', 'parent_update', 'recap', 'parent_report', 'weekly_text', 'reminder_upcoming', 'reminder_late', 'assistant'] as const
export type DraftKind = (typeof DRAFT_KINDS)[number]

/** Of the last twenty decided drafts of one kind. `n` is how many that was. */
export interface DraftTally {
  unchanged: number
  edited: number
  discarded: number
  n: number
}

/** One decided rule reminder. Kept as a short log because the outbox does not say whether the text was changed. */
export interface ReminderDecision {
  kind: Extract<OutboxKind, 'reminder_upcoming' | 'reminder_late'>
  outcome: DraftOutcome
  at: string
}

export interface StudentRhythm {
  /** The last day this counselor worked on the student in any way. */
  lastTouchOn?: ISODate
  /** The last meeting that was held. */
  lastMeetingOn?: ISODate
  /** How many held meetings the gap was taken from. */
  meetings: number
  /** The usual days between meetings with this student: the median of the last five gaps. */
  usualGapDays?: Counted<number>
}

/** A task this counselor tends to assign after a meeting. */
export interface UsualTask {
  /** The title as it was last written. */
  title: string
  /** The normalized title it is matched by. */
  key: string
  /** How many times it was assigned after a meeting. */
  n: number
  /** Of how many meetings that had tasks. */
  meetings: number
}

export interface LearnedProfile {
  /** The day these were counted. */
  asOf?: ISODate
  students?: Record<ID, StudentRhythm>
  /** Across the caseload, the usual longest stretch between two days of work on one student. */
  longestQuietDays?: Counted<number>
  /** The usual length of a meeting, in minutes. */
  meetingMinutes?: Counted<number>
  /** The days of the week they work in Platinum: 0 = Sunday … 6 = Saturday. */
  workDays?: Counted<number[]>
  /** The hours of the day they work in Platinum, local time: from this hour up to (not including) that one. */
  workHours?: Counted<{ from: number; to: number }>
  /** How long a draft usually waits before they decide it, in hours. */
  draftWaitHours?: Counted<number>
  /** Task titles that recur after their meetings. */
  usualTasks?: UsualTask[]
  /** The usual days between a meeting and the due dates of its tasks. */
  taskLeadDays?: Counted<number>
  /** Of their last ten meetings, the share followed by a parent update: 0 to 1. */
  parentUpdateShare?: Counted<number>
  /** For each kind of draft, how the last twenty were decided. */
  drafts?: Partial<Record<DraftKind, DraftTally>>
  /** The rule reminders decided lately, newest last, at most forty. Carried forward, not recounted. */
  reminderLog?: ReminderDecision[]
}

/**
 * What can be forgotten on its own. A student's rhythm is `student:<id>`, a
 * usual task is `usualTask:<key>`, a kind of draft is `drafts:<kind>`.
 */
export type LearnedKey =
  | 'longestQuietDays'
  | 'meetingMinutes'
  | 'workDays'
  | 'workHours'
  | 'draftWaitHours'
  | 'taskLeadDays'
  | 'parentUpdateShare'
  | `student:${string}`
  | `usualTask:${string}`
  | `drafts:${DraftKind}`

export interface CounselorProfile {
  stated: StatedProfile
  learned: LearnedProfile
  /** When `learned` was last counted. */
  learnedAt?: string
}

export const emptyProfile = (): CounselorProfile => ({ stated: emptyStated(), learned: {} })

// ── Observations ────────────────────────────────────────────────────────────

export const OBSERVATION_KINDS = ['rhythm', 'quiet', 'promise', 'update_missed', 'usual_task', 'deadline_cluster', 'heavy_day', 'waiting', 'reply_waiting', 'trusted'] as const
export type ObservationKind = (typeof OBSERVATION_KINDS)[number]

export const OBSERVATION_STATUSES = ['new', 'shown', 'acted', 'later', 'dismissed'] as const
export type ObservationStatus = (typeof OBSERVATION_STATUSES)[number]

/** Something worth saying to this counselor, with the numbers and record ids it rests on. */
export interface Observation {
  id: ID
  /** Absent when it is about the caseload or a day, not one student. */
  studentId?: ID
  kind: ObservationKind
  /** The numbers and record ids it rests on. */
  fact: Record<string, unknown>
  /** Unique for the counselor, so the same observation is never made twice. */
  key: string
  status: ObservationStatus
  snoozeUntil?: string
  createdAt: string
  decidedAt?: string
}

/** A new observation, before it is stored. */
export type NewObservation = Pick<Observation, 'kind' | 'fact' | 'key'> & { studentId?: ID }
