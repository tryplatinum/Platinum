// A message that is still on its way blocks deleting what it is about.
//
// An approved message waits 10 seconds before it can go, with Undo. While it
// waits, the student, parent, task or meeting it is about cannot be deleted:
// the counselor undoes the message or lets it go first, so a delete never
// decides whether something is sent. One rule, used by the store's delete
// actions and by the screens that offer them.
//
// The outbox row names its student, its parent (the recipient) and its task.
// It does not name a meeting, so a meeting is tied to a waiting recap or parent
// update through the meeting's own approved drafts: a recap to that meeting's
// student while its recap is approved, or a parent update to a parent whose
// update from that meeting is approved. That can hold a meeting for a message
// from the student's other meeting, for those 10 seconds only. A meeting notice
// names its meeting and never holds it: the notice that a meeting is cancelled
// is queued just before the meeting is deleted (src/lib/meetingNotify.ts).

import type { AppData, ID, OutboxMessage } from '../types'
import { canDeliver } from './delivery'

export type About = { student: ID } | { parent: ID } | { task: ID } | { meeting: ID }

/**
 * Still on its way: inside its 10 seconds, or past them and waiting for the
 * sender. A message on a channel Platinum cannot send on (it is copied and sent
 * by hand) only counts while Undo is still offered.
 */
export const stillToGo = (m: Pick<OutboxMessage, 'status' | 'sendAfter' | 'channel'>, now: number): boolean =>
  m.status === 'queued' && (canDeliver(m.channel) || Date.parse(m.sendAfter) > now)

/** The first message still on its way that is about this record. */
export function heldMessage(data: Pick<AppData, 'outbox' | 'meetings'>, about: About, now: number = Date.now()): OutboxMessage | undefined {
  const waiting = data.outbox.filter((m) => stillToGo(m, now))
  if (waiting.length === 0) return undefined
  if ('student' in about) return waiting.find((m) => m.studentId === about.student)
  if ('parent' in about) return waiting.find((m) => m.parentId === about.parent)
  if ('task' in about) return waiting.find((m) => m.taskId === about.task || m.dedupeKey?.split(':').includes(about.task))
  const meeting = data.meetings.find((m) => m.id === about.meeting)
  if (!meeting) return undefined
  const updated = new Set((meeting.ai?.parentUpdates ?? []).filter((u) => u.review === 'approved').map((u) => u.parentId))
  return waiting.find(
    (m) =>
      m.studentId === meeting.studentId &&
      ((m.kind === 'meeting_recap' && meeting.recap?.review === 'approved') || (m.kind === 'parent_report' && m.parentId !== undefined && updated.has(m.parentId))),
  )
}

/** "A message about Nora is waiting to go. Undo it or let it go first." */
export const heldSentence = (what: string): string => `A message about ${what} is waiting to go. Undo it or let it go first.`

/** The sentence for this record when a message about it is still on its way, else null. `what` is how the sentence names it. */
export const heldReason = (data: Pick<AppData, 'outbox' | 'meetings'>, about: About, what: string, now: number = Date.now()): string | null =>
  heldMessage(data, about, now) ? heldSentence(what) : null
