// Messages as conversations. One conversation is one person: a student, or one
// of a student's parents. A person reached on two channels is still one
// conversation. It holds what was sent to them, oldest first, and then what is
// waiting to go out, built from what the app already derives:
//
//   * a draft that needs approval and would be sent to them (the Inbox's own
//     list, allPendingApprovals);
//   * a reminder that will go out by itself (reminderQueue, mode automatic: the firm's switch is on);
//   * this week's text to a student, drafted or not (weeklyTextRows), and its
//     parent copy in that parent's conversation.
//
// Nothing here is new state, and nothing here sends: the screen calls the same
// actions the Inbox, the queue and the weekly texts always called.

import { byId as rowById } from './byStudent.js'
import { HAND_SENT_NOTE, PHONE_REASON } from '../../shared/phoneGateway.js'
import { previewStudentLink } from '../../shared/dispatch.js'
import type { AppData, ID, OutboxKind, OutboxMessage, Parent, Reply, Student, WeeklyText } from '../types'
import { todayISO } from './dates.js'
import { canDeliver } from './delivery.js'
import { allPendingApprovals, fullName, weeklyTextRows, weeklyTextWeek, type ApprovalItem, type WeeklyTextRow } from './derive.js'
import { reminderQueue, type ReminderDraft } from './reminders.js'
import { backAsDraft } from './undoSend.js'

// One name: what goes to a parent is a "Parent update", after a meeting or
// drafted on its own, in the review, the Inbox, Messages and Activity. The
// stored kind stays `parent_report`, and so do the student page's "Parent
// reports" tab and the email's subject.
export const KIND_LABEL: Record<OutboxKind, string> = {
  parent_report: 'Parent update',
  reminder_upcoming: 'Reminder: due soon',
  reminder_late: 'Reminder: late',
  meeting_recap: 'Meeting recap',
  essay_feedback: 'Essay feedback',
  weekly_text: 'Weekly text',
  meeting_notice: 'Meeting notice',
  invoice: 'Invoice',
  billing_note: 'Billing note',
}

/** The note the store puts on a message the counselor typed ("Write a message"). */
export const TYPED_NOTE = 'Written by you'

/**
 * What a message is called on screen. The stored kinds have no "message": one
 * the assistant drafted is stored as a reminder with no task and no rule
 * behind it, and one the counselor typed carries its own note. Both are a
 * plain "Message". A reminder about a task keeps the reminder's name.
 */
export function kindLabelOf(m: Pick<OutboxMessage, 'kind' | 'taskId' | 'dedupeKey' | 'note'>): string {
  if (m.note === TYPED_NOTE) return 'Message'
  if (m.kind === 'reminder_upcoming' && !m.taskId && !m.dedupeKey) return 'Message'
  return KIND_LABEL[m.kind]
}

/** Something that has not been sent. A conversation shows these after everything that was. */
export type WaitingItem =
  /** A draft in the Inbox that would be sent to this person. */
  | { type: 'draft'; key: string; text: string; item: ApprovalItem }
  /** A reminder that will go out by itself the next time the app checks: "Send reminders automatically" is on. */
  | { type: 'scheduled'; key: string; text: string; reminder: ReminderDraft }
  /** This week's text to the student, drafted or not. */
  | { type: 'weekly'; key: string; text: string; row: WeeklyTextRow }
  /** The parent copy that goes with a student's weekly text, waiting for its own approval. */
  | { type: 'weekly_parent'; key: string; text: string; weekly: WeeklyText }

export interface Conversation {
  /** `student:<id>`, `parent:<studentId>:<parentId>`, or by name for a parent row with no parent on record. */
  id: string
  who: 'student' | 'parent'
  /** The person's name. */
  name: string
  studentId: ID
  parentId?: ID
  /** Undefined when the student has since been removed. */
  student?: Student
  parent?: Parent
  /** Everything sent to them, whatever its status, oldest first. */
  sent: OutboxMessage[]
  /** What they wrote back to an email, oldest first. Empty unless "Show replies" is on. */
  replies: Reply[]
  waiting: WaitingItem[]
  /** The student's conversation inside Platinum (student_messages), oldest first. Student conversations only. */
  inApp?: InAppMessage[]
  counts: { drafts: number; scheduled: number; weekly: number; attention: number; /** Replies nobody has opened yet. */ unseen: number; /** The student's in-app messages nobody in the firm has read. */ inAppUnread?: number }
  /** For sorting: the newest thing sent or received, or now when there is neither and something is waiting. */
  newestAt: string
}

/** One thing in a thread that has happened: a message that went out, or a reply that came back. */
export type ThreadEntry = { type: 'sent'; at: string; message: OutboxMessage } | { type: 'reply'; at: string; reply: Reply } | { type: 'inapp'; at: string; inApp: InAppMessage }

/**
 * One message of a student's conversation inside Platinum. It never leaves
 * Platinum: the student reads it on their page. Written by the student or by a
 * member, never by the assistant.
 */
export interface InAppMessage {
  id: ID
  studentId: ID
  authorKind: 'student' | 'counselor'
  body: string
  createdAt: string
  readByStudentAt?: string
  readByFirmAt?: string
}

/** What the channel of an in-app message is called. */
export const IN_APP_CHANNEL = 'Platinum'

/** A conversation's sent messages, replies and in-app messages as one list, in the order they happened. */
export function timeline(c: Pick<Conversation, 'sent' | 'replies'> & Partial<Pick<Conversation, 'inApp'>>): ThreadEntry[] {
  return [
    ...c.sent.map((message): ThreadEntry => ({ type: 'sent', at: message.sentAt, message })),
    ...c.replies.map((reply): ThreadEntry => ({ type: 'reply', at: reply.receivedAt, reply })),
    ...(c.inApp ?? []).map((inApp): ThreadEntry => ({ type: 'inapp', at: inApp.createdAt, inApp })),
  ].sort((a, b) => a.at.localeCompare(b.at))
}

/** What `?message=` holds for a reply, and what its bubble is marked with. */
export const replyMark = (id: ID) => `reply-${id}`

/** Which conversation a reply belongs to: the one the email it answers is in. Undefined when that email is not loaded. */
export function conversationOfReply(data: AppData, reply: Pick<Reply, 'outboxId'>): string | undefined {
  const answered = rowById(data.outbox).get(reply.outboxId)
  return answered ? conversationOfMessage(data, answered) : undefined
}

/** The first line of a reply, for a row. */
export const replyLine = (reply: Pick<Reply, 'body' | 'attachments'>): string => reply.body.replace(/\s+/g, ' ').trim() || (reply.attachments > 0 ? 'Sent a file. Open it in Gmail.' : 'An empty reply.')

/** Who a reply says it is from: the name it gave, or the address. */
export const replyFromName = (reply: Pick<Reply, 'fromName' | 'fromAddress'>): string => reply.fromName?.trim() || reply.fromAddress

/** The same text, logged later as sent by hand, or answered on the phone as sent again: the row needs nothing more. */
export function answeredByHand(outbox: readonly OutboxMessage[], m: OutboxMessage): boolean {
  if (m.error === PHONE_REASON.sentAgain) return true
  return outbox.some((o) => o.id !== m.id && o.note === HAND_SENT_NOTE && o.status !== 'cancelled' && o.studentId === m.studentId && o.toName === m.toName && o.body === m.body && o.sentAt > m.sentAt)
}

/**
 * A sent row that still needs the counselor: it failed on a channel Platinum
 * can deliver on, or the phone did not confirm it, and no later by-hand send
 * has answered it. The same rule the row's own Retry and warning follow.
 */
export function needsAttention(outbox: readonly OutboxMessage[], m: OutboxMessage): boolean {
  const failed = m.status === 'failed' && canDeliver(m.channel)
  const notConfirmed = m.status === 'sending' && m.detail === 'phone_unknown'
  return (failed || notConfirmed) && !answeredByHand(outbox, m)
}

const studentKey = (studentId: ID) => `student:${studentId}`
const parentKey = (studentId: ID, parentId: ID | undefined, name: string) => (parentId ? `parent:${studentId}:${parentId}` : `parent:${studentId}:name:${name}`)

/** Which conversation a logged message belongs to. An older parent row with no parent id is matched by name. */
export function conversationOfMessage(data: AppData, m: Pick<OutboxMessage, 'studentId' | 'toKind' | 'toName' | 'parentId'>): string {
  if (m.toKind === 'student') return studentKey(m.studentId)
  const parents = rowById(data.students).get(m.studentId)?.parents ?? []
  const parent = parents.find((p) => p.id === m.parentId) ?? parents.find((p) => p.name === m.toName)
  return parentKey(m.studentId, parent?.id ?? m.parentId, m.toName)
}

/**
 * Who a draft in the Inbox would be sent to: a conversation id, or undefined
 * for a draft that is not a message to anyone (a task, notes, a profile change),
 * and for the weekly text and its parent copy, which have their own items.
 */
export function conversationOfDraft(data: AppData, item: ApprovalItem, queue: readonly ReminderDraft[]): string | undefined {
  if (!item.isSend || item.kind === 'weekly_text' || item.kind === 'weekly_parent') return undefined
  const student = rowById(data.students).get(item.studentId)
  if (!student) return undefined
  if (item.kind === 'reminder') {
    const draft = queue.find((r) => r.key === item.reminderKey)
    if (!draft) return undefined
    return draft.message.toKind === 'parent' ? parentKey(student.id, draft.message.parentId, draft.message.toName) : studentKey(student.id)
  }
  if (item.kind === 'report') {
    const report = (item.reportId === undefined ? undefined : rowById(data.reports).get(item.reportId))
    const parent = student.parents.find((p) => p.id === report?.parentId)
    if (parent) return parentKey(student.id, parent.id, parent.name)
  }
  // Every other draft names who it goes to. A parent is found by name; anyone else is the student.
  const parent = student.parents.find((p) => p.name === item.toName)
  return parent ? parentKey(student.id, parent.id, parent.name) : studentKey(student.id)
}

const oneLine = (text: string) => previewStudentLink(text).replace(/\s+/g, ' ').trim()

/** Every conversation: each person something was sent to, and each person something is waiting for. */
export function conversations(data: AppData, now = new Date().toISOString(), inApp: readonly InAppMessage[] = []): Conversation[] {
  const byId = new Map<string, Conversation>()
  const open = (id: string, studentId: ID, who: 'student' | 'parent', fallbackName: string, parentId?: ID): Conversation => {
    const found = byId.get(id)
    if (found) return found
    const student = rowById(data.students).get(studentId)
    const parent = who === 'parent' ? student?.parents.find((p) => p.id === parentId) : undefined
    const made: Conversation = {
      id,
      who,
      name: who === 'student' ? (student ? fullName(student) : fallbackName) : (parent?.name ?? fallbackName),
      studentId,
      parentId: parent?.id ?? parentId,
      student,
      parent,
      sent: [],
      replies: [],
      waiting: [],
      counts: { drafts: 0, scheduled: 0, weekly: 0, attention: 0, unseen: 0 },
      newestAt: '',
    }
    byId.set(id, made)
    return made
  }
  /** `parent:<studentId>:<parentId>` back into its parts. */
  const fromId = (id: string, name: string): Conversation => {
    const [who, studentId, third, ...rest] = id.split(':')
    if (who === 'student') return open(id, studentId, 'student', name)
    return open(id, studentId, 'parent', third === 'name' ? rest.join(':') : name, third === 'name' ? undefined : third)
  }

  // ── Sent, oldest first ──
  const queue = reminderQueue(data)
  const due = new Set(queue.map((r) => r.key))
  for (const m of [...data.outbox].sort((a, b) => a.sentAt.localeCompare(b.sentAt))) {
    // Undone, and its draft is waiting again below: the same words are not shown twice.
    if (backAsDraft(data, m, due)) continue
    const c = fromId(conversationOfMessage(data, m), m.toName)
    c.sent.push(m)
    c.newestAt = m.sentAt
    if (needsAttention(data.outbox, m)) c.counts.attention++
  }

  // ── Replies, oldest first, each in the conversation of the email it answers ──
  for (const reply of [...data.replies].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))) {
    const answered = rowById(data.outbox).get(reply.outboxId)
    if (!answered) continue
    const c = fromId(conversationOfMessage(data, answered), answered.toName)
    c.replies.push(reply)
    if (reply.receivedAt > c.newestAt) c.newestAt = reply.receivedAt
    if (!reply.seenAt) c.counts.unseen++
  }

  // ── In Platinum, oldest first, in the student's own conversation. Only students the firm still has. ──
  for (const m of [...inApp].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const student = rowById(data.students).get(m.studentId)
    if (!student) continue
    const c = fromId(studentKey(m.studentId), fullName(student))
    ;(c.inApp ??= []).push(m)
    if (m.createdAt > c.newestAt) c.newestAt = m.createdAt
    if (m.authorKind === 'student' && !m.readByFirmAt) c.counts.inAppUnread = (c.counts.inAppUnread ?? 0) + 1
  }

  // ── Waiting ──
  for (const item of allPendingApprovals(data, queue)) {
    const id = conversationOfDraft(data, item, queue)
    if (!id) continue
    const c = fromId(id, item.toName ?? '')
    c.waiting.push({ type: 'draft', key: item.key, text: oneLine(item.preview), item })
    c.counts.drafts++
  }
  const active = new Set(data.students.filter((s) => !s.archived).map((s) => s.id))
  for (const reminder of queue) {
    if (reminder.mode !== 'automatic' || !active.has(reminder.studentId)) continue
    const m = reminder.message
    const c = fromId(m.toKind === 'parent' ? parentKey(reminder.studentId, m.parentId, m.toName) : studentKey(reminder.studentId), m.toName)
    c.waiting.push({ type: 'scheduled', key: `scheduled:${reminder.key}`, text: oneLine(m.body), reminder })
    c.counts.scheduled++
  }
  for (const row of weeklyTextRows(data)) {
    const c = fromId(studentKey(row.student.id), fullName(row.student))
    c.waiting.push({ type: 'weekly', key: `weekly:${row.student.id}`, text: row.draft?.body.trim() ? oneLine(row.draft.body) : 'This week’s text is not drafted yet.', row })
    c.counts.weekly++
  }
  // A parent copy waits for its own approval, whether or not the student's text has gone.
  const weekStart = weeklyTextWeek(data.firm.weeklyTextDay, todayISO())
  for (const weekly of data.weeklyTexts) {
    const copy = weekly.parentCopy
    if (weekly.weekStart !== weekStart || !copy || copy.status !== 'draft' || !active.has(weekly.studentId)) continue
    const parent = rowById(data.students).get(weekly.studentId)?.parents.find((p) => p.id === copy.parentId)
    if (!parent) continue
    const c = fromId(parentKey(weekly.studentId, parent.id, parent.name), parent.name)
    c.waiting.push({ type: 'weekly_parent', key: `weekly-parent:${weekly.id}`, text: oneLine(copy.body), weekly })
    c.counts.drafts++
  }

  for (const c of byId.values()) if (c.waiting.length > 0 && !c.newestAt) c.newestAt = now
  return [...byId.values()].sort(inOrder)
}

/** Anything that needs attention or approval, or holds a reply nobody has read, first. Then whoever was heard about most recently. */
function inOrder(a: Conversation, b: Conversation): number {
  const first = (c: Conversation) => (c.counts.attention > 0 || c.counts.drafts > 0 || c.counts.unseen > 0 || (c.counts.inAppUnread ?? 0) > 0 ? 0 : 1)
  return first(a) - first(b) || b.newestAt.localeCompare(a.newestAt) || a.name.localeCompare(b.name)
}

// ── Finding and narrowing ───────────────────────────────────────────────────

export type ConversationFilter = 'all' | 'approve' | 'weekly' | 'attention'

export const passesFilter = (c: Conversation, filter: ConversationFilter): boolean =>
  filter === 'all' ||
  (filter === 'approve' && c.counts.drafts > 0) ||
  (filter === 'weekly' && c.waiting.some((w) => w.type === 'weekly' || w.type === 'weekly_parent')) ||
  (filter === 'attention' && c.counts.attention > 0)

/** How many things each filter holds, for its chip. Things, not people: three drafts to one parent count three. */
export function filterCounts(list: readonly Conversation[]): Record<ConversationFilter, number> {
  const sum = (pick: (c: Conversation) => number) => list.reduce((n, c) => n + pick(c), 0)
  return { all: list.length, approve: sum((c) => c.counts.drafts), weekly: sum((c) => c.counts.weekly), attention: sum((c) => c.counts.attention) }
}

/** Names (the person, and the student for a parent) and the words of every message, the English version included. */
export function matchesSearch(c: Conversation, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = [c.name, c.student ? fullName(c.student) : '', c.student?.localName ?? '', c.parent?.localName ?? '', ...c.sent.flatMap((m) => [m.body, m.bodyEn ?? '']), ...c.replies.flatMap((r) => [r.body, r.fromName ?? '']), ...(c.inApp ?? []).map((m) => m.body), ...c.waiting.map((w) => w.text)].join('\n').toLowerCase()
  return words.every((word) => hay.includes(word))
}

/** The conversation as it is when only one kind of message is wanted (`?kind=`): its sent messages of that kind, and nothing waiting. */
export function onlyKind(list: readonly Conversation[], kind: string): Conversation[] {
  return list.flatMap((c) => {
    const sent = c.sent.filter((m) => m.kind === kind)
    return sent.length ? [{ ...c, sent, replies: [], waiting: [], counts: { drafts: 0, scheduled: 0, weekly: 0, attention: c.counts.attention, unseen: 0 } }] : []
  })
}

/** "Student", or "Parent of Kevin". */
export const whoLine = (c: Conversation) => (c.who === 'student' ? 'Student' : `Parent of ${c.student?.firstName ?? 'a student'}`)

/**
 * The newest thing in a conversation, on one line: a reply nobody has read
 * yet, else what is waiting if anything is, else the last thing sent or received.
 */
export function newestLine(c: Conversation): string {
  const unseen = c.replies.filter((r) => !r.seenAt).at(-1)
  if (unseen) return replyLine(unseen)
  const unread = c.inApp?.filter((m) => m.authorKind === 'student' && !m.readByFirmAt).at(-1)
  if (unread) return oneLine(unread.body)
  const waiting = c.waiting.at(-1)
  if (waiting) return waiting.text
  const last = timeline(c).at(-1)
  return last ? (last.type === 'reply' ? replyLine(last.reply) : last.type === 'inapp' ? oneLine(last.inApp.body) : oneLine(last.message.body)) : ''
}

/** Today as a time, this week as a weekday, older as a date. */
export function whenShort(iso: string, now = new Date()): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(at)) / 86_400_000)
  if (days <= 0) return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (days < 7) return at.toLocaleDateString('en-US', { weekday: 'short' })
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** The newest message sent to them that was not undone. A draft still waiting counts as newer than anything sent. */
const newestSent = (c: Pick<Conversation, 'sent'>) => c.sent.filter((m) => m.status !== 'cancelled').at(-1)

/** True when the row's word is about its newest sent message not going: nothing newer is waiting, and that message needs attention. */
const newestNotSent = (c: Pick<Conversation, 'sent' | 'counts'>): OutboxMessage | undefined => {
  const newest = newestSent(c)
  return c.counts.drafts === 0 && newest && needsAttention(c.sent, newest) ? newest : undefined
}

/**
 * How many messages in the conversation were not sent and still need the
 * counselor, beyond the one the row's word already names. The row says
 * "1 not sent" after its state, so an old failure is neither the row's whole
 * story nor lost: the conversation stays under "Needs attention".
 */
export function notSentCount(c: Pick<Conversation, 'sent' | 'counts'>): number {
  const named = newestNotSent(c)
  return c.sent.filter((m) => m !== named && needsAttention(c.sent, m)).length
}

/** "1 not sent", "2 not sent", or nothing. */
export const notSentLine = (c: Pick<Conversation, 'sent' | 'counts'>): string | undefined => {
  const n = notSentCount(c)
  return n > 0 ? `${n} not sent` : undefined
}

/**
 * The one small badge on a row. Its word is the newest message's: "Failed"
 * only when the newest message sent is the one that failed, never because of
 * an older one (that is `notSentLine`).
 */
export function badgeOf(c: Conversation, now = Date.now()): { label: string; tone: 'accent' | 'bad' | 'warn' | 'neutral' } | undefined {
  const holding = c.sent.filter((m) => m.status === 'queued' && Date.parse(m.sendAfter) > now).at(-1)
  if (holding) return { label: `${canDeliver(holding.channel) ? 'Sending in' : 'Undo for'} ${Math.ceil((Date.parse(holding.sendAfter) - now) / 1000)}s`, tone: 'accent' }
  const notSent = newestNotSent(c)
  if (notSent) return { label: notSent.status === 'failed' ? 'Failed' : 'Not confirmed', tone: 'bad' }
  if (c.counts.drafts > 0) return { label: c.counts.drafts > 1 ? `${c.counts.drafts} drafts` : 'Draft', tone: 'warn' }
  // A due rule reminder that the owner's switch will send by itself; there is no filter for these any more.
  if (c.counts.scheduled > 0) return { label: 'Goes automatically', tone: 'neutral' }
  if (c.counts.weekly > 0) return { label: 'Weekly text', tone: 'neutral' }
  return undefined
}
