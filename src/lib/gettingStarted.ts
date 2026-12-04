// The five steps of a firm's first hour, and whether each is done. Every answer
// is read from the firm's own data: nothing here remembers a press.

import type { AppData, ID } from '../types'
import { APPROVE_RULE } from './approveRule'
import { scopedKey } from './deviceData'

export type StepKey = 'student' | 'parent' | 'google' | 'meeting' | 'approve'

export interface Step {
  key: StepKey
  text: string
  done: boolean
  /** Not needed for the list to count as finished. */
  optional?: boolean
  /** A second line under the row's name. */
  note?: string
  /** Why the row's button cannot be pressed yet, said under the row. */
  blocked?: string
}

export interface GettingStarted {
  steps: Step[]
  /** Every step that is not optional is done. */
  finished: boolean
  /** Google's state is not known yet: its row and the count are not drawn until it is. */
  waiting: boolean
  /** Who "Add a parent to them" opens: the newest student with no parent, else the newest student. */
  parentFor?: ID
}

/** True once a counselor has approved anything a draft became: a task, a note, a recap, a report, a message. */
function approvedSomething(data: AppData): boolean {
  if (data.outbox.length > 0) return true
  if (data.tasks.some((t) => t.approval)) return true
  if (data.reports.some((r) => r.approval || r.status === 'sent')) return true
  if (data.messageDrafts.some((d) => d.status === 'approved')) return true
  if (data.weeklyTexts.some((w) => w.approval)) return true
  return data.meetings.some((m) => {
    if (m.recap?.review === 'approved') return true
    const ai = m.ai
    if (!ai) return false
    return ai.notesReview === 'approved' || [...ai.draftTasks, ...ai.parentUpdates, ...ai.profileChanges, ...(ai.personalNotes ?? [])].some((part) => part.review === 'approved')
  })
}

/** Why "Add parent" and "Log meeting" cannot be pressed on a firm with no student. */
export const NEEDS_A_STUDENT = 'Add a student first.'

/**
 * `google` is the counselor's own connection: true or false when the server
 * offers Google, undefined when it does not (the step is then left out), and
 * 'loading' until the server has said which. While it is loading the step is
 * left out and `waiting` is set, so a count is never drawn and then changed.
 */
export function gettingStarted(data: AppData, google: boolean | undefined | 'loading'): GettingStarted {
  const students = data.students.filter((s) => !s.archived)
  const newestFirst = [...students].reverse()
  const steps: Step[] = [
    { key: 'student', text: 'Add your first student', done: students.length > 0 },
    { key: 'parent', text: 'Add a parent to them', done: students.some((s) => s.parents.length > 0), blocked: students.length === 0 ? NEEDS_A_STUDENT : undefined },
    ...(google === undefined || google === 'loading' ? [] : [{ key: 'google' as const, text: 'Connect Google (optional)', done: google, optional: true }]),
    { key: 'meeting', text: 'Log a meeting with your notes', done: data.meetings.some((m) => Boolean(m.transcript?.trim())), blocked: students.length === 0 ? NEEDS_A_STUDENT : undefined },
    { key: 'approve', text: 'Approve your first draft', done: approvedSomething(data), note: APPROVE_RULE },
  ]
  return {
    steps,
    finished: steps.every((s) => s.done || s.optional),
    waiting: google === 'loading',
    parentFor: (newestFirst.find((s) => s.parents.length === 0) ?? newestFirst[0])?.id,
  }
}

const HIDDEN_KEY = 'platinum.getting-started.hidden.'
const SEEN_KEY = 'platinum.getting-started.seen.'
const FINISHED_KEY = 'platinum.getting-started.finished.'

// Each under the firm and the person (lib/deviceData.ts): one member hiding the list does not hide it for another.
const keyFor = (prefix: string, firmId: ID) => scopedKey(prefix, firmId)
const flag = (prefix: string, firmId: ID): boolean => {
  const key = keyFor(prefix, firmId)
  try {
    return key ? localStorage.getItem(key) === '1' : false
  } catch {
    return false
  }
}
const raise = (prefix: string, firmId: ID): void => {
  const key = keyFor(prefix, firmId)
  try {
    if (key) localStorage.setItem(key, '1')
  } catch {
    // No storage: it holds until the page is loaded again.
  }
}

/** This device has shown the list, unfinished, for this firm. Only then is finishing it something to say. */
export const gettingStartedSeen = (firmId: ID): boolean => flag(SEEN_KEY, firmId)
export const markGettingStartedSeen = (firmId: ID): void => raise(SEEN_KEY, firmId)
/** "You are set up." has been shown for this firm on this device. It is shown once. */
export const gettingStartedFinished = (firmId: ID): boolean => flag(FINISHED_KEY, firmId)
export const markGettingStartedFinished = (firmId: ID): void => raise(FINISHED_KEY, firmId)

export type GettingStartedView = 'steps' | 'done' | 'none'

/**
 * What Today draws. The steps while a required one is open. "You are set up."
 * once, when the last required row is ticked on a device that showed the list
 * unfinished: a firm that was already finished the first time this device saw
 * it (the invented sample, a firm set up elsewhere) gets nothing. Hide ends both.
 */
export function gettingStartedView(steps: Pick<GettingStarted, 'finished'>, was: { hidden: boolean; seen: boolean; finished: boolean }): GettingStartedView {
  if (was.hidden) return 'none'
  if (!steps.finished) return 'steps'
  return was.seen && !was.finished ? 'done' : 'none'
}

/** "Hide" is remembered for this firm and person on this device. */
export function gettingStartedHidden(firmId: ID): boolean {
  return flag(HIDDEN_KEY, firmId)
}

export function hideGettingStarted(firmId: ID): void {
  raise(HIDDEN_KEY, firmId)
}
