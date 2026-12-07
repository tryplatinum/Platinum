// How a meeting promise reads on screen (docs/meetings/PLAN.md 7.2), as pure
// decisions the screens and the checks share: the words under a promise, its
// state's colour, and the task-shaped stand-in the reminder composer drafts
// from when the promise has no task. Reads nothing and writes nothing.
//
// Counselors only: nothing here is used by the student page, /me, the student
// link or a family-message builder. A promise's words reach a family only when
// a counselor approves a reminder drafted from them (ReminderComposer).

import { PROMISE_STATE_LABEL, type MeetingPromise, type PromiseState } from '../../shared/meetingPromises.js'
import { formatDate } from './dates.js'
import type { Task } from '../types.js'

/** The colour a state word takes; each also says its word, so colour is never the only sign. */
export const PROMISE_STATE_TONE: Record<PromiseState, string> = { open: 'text-muted', overdue: 'text-bad', done: 'text-good', dropped: 'text-muted' }

/** "By Dec 4 · Overdue", "No date said · Open", "Dropped: no longer needed". */
export function promiseCaption(state: PromiseState, due: string | undefined, droppedReason?: string, day: (iso: string) => string = formatDate): string {
  if (state === 'dropped') return droppedReason ? `Dropped: ${droppedReason}` : 'Dropped'
  return `${due ? `By ${day(due)}` : 'No date said'} · ${PROMISE_STATE_LABEL[state]}`
}

/** The longest task title a stand-in carries. */
const TITLE_MAX = 300

/**
 * A promise with no task, shaped as the task the reminder composer drafts
 * about: its words, its person (the parent named, when known), and its date.
 * Only for a student's or a parent's promise with a date (canRemind). A
 * parent's promise that names no known parent goes to `familyContact` (the
 * family's main contact), so the counselor sees whom it drafts to. It is
 * never saved: the composer is told its id is a promise's, so the approved
 * message names no task.
 */
export function promiseAsTask(p: MeetingPromise, familyContact?: string): Task | undefined {
  if ((p.who !== 'student' && p.who !== 'parent') || !p.due) return undefined
  return {
    id: p.id,
    studentId: p.studentId,
    title: p.what.trim().replace(/[.。]$/, '').slice(0, TITLE_MAX),
    category: 'planning',
    owner: p.who,
    ...(p.who === 'parent' && (p.parentId ?? familyContact) ? { ownerParentId: p.parentId ?? familyContact } : {}),
    dueDate: p.due,
    status: 'todo',
    createdOn: p.createdAt.slice(0, 10),
    source: 'counselor',
    meetingId: p.meetingId,
    attachments: [],
  }
}
