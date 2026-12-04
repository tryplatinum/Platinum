// What Undo gives back.
//
// Pressing Undo in a message's 10 seconds cancels the send (cancel_message, in
// the database). This file is the other half, in the browser: the thing the
// counselor approved becomes a pending draft again, with the text it was
// approved with, so it is back in the review, in the Inbox and in the counts.
//
// The outbox row does not say what it was made from, so it is found by what it
// carries: who it was to, its kind, and its exact text. Everything here is a
// pure function of the firm's data. Nothing here writes to the outbox.

import type { AgentProposal, AppData, Meeting, OutboxMessage, ParentReport, Student } from '../types.js'
import { canDeliver } from './delivery.js'
import { meetingName } from './meetingName.js'

/** The short notice a student is sent when a meeting's recap is approved. The recap itself is on their page. */
export function recapNotice(student: Pick<Student, 'firstName'>, meeting: Pick<Meeting, 'title' | 'date' | 'recap'>): string {
  const steps = meeting.recap?.nextSteps.length ?? 0
  return `Hi ${student.firstName}, your recap from “${meetingName(meeting)}” is ready${steps === 0 ? '' : steps === 1 ? ', with 1 next step' : `, with ${steps} next steps`}. Open Platinum to see it.`
}

/** The short notice a student is sent when feedback on an essay is approved. */
export function essayFeedbackNotice(student: Pick<Student, 'firstName'>, counselorFirstName: string, essayName: string): string {
  return `Hi ${student.firstName}, ${counselorFirstName} shared feedback on “${essayName}”. Open Platinum to read it.`
}

/** The kinds of assistant draft that queue a message when approved. */
export const sendsAMessage = (p: Pick<AgentProposal, 'kind'>) => p.kind === 'message' || p.kind === 'parent_update'

/** True when this outbox row is the message that proposal would queue: the same student and the same words. */
export function isMessageOfProposal(p: AgentProposal, m: Pick<OutboxMessage, 'studentId' | 'body'>): boolean {
  return sendsAMessage(p) && p.studentId === m.studentId && String(p.payload.body ?? '') === m.body
}

/** Where a message came from. */
type Origin =
  | { type: 'recap'; meetingId: string }
  | { type: 'parent_update'; meetingId: string; updateId: string }
  | { type: 'report'; reportId: string }
  | { type: 'message_draft'; draftId: string }
  | { type: 'weekly_parent'; weeklyId: string }
  | { type: 'essay'; docId: string }
  | { type: 'proposal'; proposalId: string }

type Message = Pick<OutboxMessage, 'studentId' | 'toKind' | 'parentId' | 'kind' | 'body' | 'bodyEn'> & { id?: string }

/**
 * What a message was made from, looking for it in the state named: `approved`
 * is how it stands while the message is queued, `pending` is how it stands
 * once Undo has given it back. Undefined for a message with no draft behind it
 * that is kept (a rule reminder is worked out again from its task; a reminder
 * typed on a task is not kept).
 */
function originOf(data: AppData, m: Message, state: 'approved' | 'pending'): Origin | undefined {
  const approved = state === 'approved'
  const student = data.students.find((s) => s.id === m.studentId)

  if (m.kind === 'meeting_recap' && m.toKind === 'student' && student) {
    const meeting = data.meetings
      .filter((x) => x.studentId === m.studentId && x.recap?.review === state && recapNotice(student, x) === m.body)
      .sort((a, b) => (b.recap?.approval?.at ?? b.date).localeCompare(a.recap?.approval?.at ?? a.date))[0]
    if (meeting) return { type: 'recap', meetingId: meeting.id }
  }

  if (m.kind === 'essay_feedback' && m.toKind === 'student' && student) {
    const doc = data.documents.find((d) => d.studentId === m.studentId && d.feedback?.review === state && essayFeedbackNotice(student, data.firm.counselorFirstName, d.name) === m.body)
    if (doc) return { type: 'essay', docId: doc.id }
  }

  if (m.toKind === 'parent') {
    for (const meeting of data.meetings) {
      if (meeting.studentId !== m.studentId) continue
      const update = meeting.ai?.parentUpdates.find((u) => u.parentId === m.parentId && u.review === state && (u.bodyLocal ?? u.bodyEn) === m.body)
      if (update) return { type: 'parent_update', meetingId: meeting.id, updateId: update.id }
    }
    const report = data.reports.find((r) => r.studentId === m.studentId && r.parentId === m.parentId && r.status === (approved ? 'sent' : 'draft') && (r.bodyLocal ?? r.bodyEn) === m.body)
    if (report && m.kind === 'parent_report') return { type: 'report', reportId: report.id }
    const weekly = data.weeklyTexts.find((w) => w.studentId === m.studentId && w.parentCopy?.parentId === m.parentId && w.parentCopy?.status === (approved ? 'sent' : 'draft') && w.parentCopy?.body === m.body)
    if (weekly) return { type: 'weekly_parent', weeklyId: weekly.id }
  }

  const draft = data.messageDrafts.find(
    (d) => d.studentId === m.studentId && d.toKind === m.toKind && (d.parentId ?? undefined) === (m.parentId ?? undefined) && d.kind === m.kind && d.status === (approved ? 'approved' : 'draft') && d.body === m.body,
  )
  if (draft) return { type: 'message_draft', draftId: draft.id }

  const proposal = data.agentProposals.find((p) => p.status === state && isMessageOfProposal(p, m))
  if (proposal) return { type: 'proposal', proposalId: proposal.id }

  return undefined
}

/**
 * The firm's data after a queued message was cancelled: whatever it was
 * approved from is a pending draft again, with the same text. A message with
 * nothing behind it leaves the data as it is.
 *
 * A parent update approved from a meeting also made a "sent" report for the
 * student's Parent reports tab; that report is taken away with it, because
 * nothing was sent. Approving again makes a new one.
 */
export function returnToDraft(given: AppData, cancelled: Message): AppData {
  const data = unmention(given, cancelled.id)
  const origin = originOf(data, cancelled, 'approved')
  if (!origin) return data
  switch (origin.type) {
    case 'recap':
      return { ...data, meetings: data.meetings.map((m) => (m.id === origin.meetingId && m.recap ? { ...m, recap: { ...m.recap, review: 'pending', approval: undefined } } : m)) }
    case 'parent_update': {
      const meeting = data.meetings.find((m) => m.id === origin.meetingId)
      const update = meeting?.ai?.parentUpdates.find((u) => u.id === origin.updateId)
      // The report that approval made: the same meeting, parent and words.
      const made = data.reports.find((r) => r.meetingId === origin.meetingId && r.parentId === update?.parentId && r.status === 'sent' && r.bodyEn === update?.bodyEn && r.bodyLocal === update?.bodyLocal)
      return {
        ...data,
        reports: made ? data.reports.filter((r) => r.id !== made.id) : data.reports,
        meetings: data.meetings.map((m) =>
          m.id === origin.meetingId && m.ai ? { ...m, ai: { ...m.ai, parentUpdates: m.ai.parentUpdates.map((u) => (u.id === origin.updateId ? { ...u, review: 'pending', approval: undefined } : u)) } } : m,
        ),
      }
    }
    case 'report':
      return { ...data, reports: data.reports.map((r) => (r.id === origin.reportId ? { ...r, status: 'draft', sentOn: undefined, approval: undefined } : r)) }
    case 'message_draft':
      return { ...data, messageDrafts: data.messageDrafts.map((d) => (d.id === origin.draftId ? { ...d, status: 'draft', approval: undefined } : d)) }
    case 'weekly_parent':
      return { ...data, weeklyTexts: data.weeklyTexts.map((w) => (w.id === origin.weeklyId && w.parentCopy ? { ...w, parentCopy: { ...w.parentCopy, status: 'draft', approval: undefined } } : w)) }
    case 'essay':
      // Approving moved the essay on to "revising"; it goes back to where it was. Feedback approved before
      // that was recorded has nothing to go back to, and it is the counselor's turn again.
      return {
        ...data,
        documents: data.documents.map((d) => {
          if (d.id !== origin.docId || !d.feedback) return d
          const { statusBefore, ...feedback } = d.feedback
          return { ...d, status: statusBefore ?? 'needs_feedback', feedback: { ...feedback, review: 'pending', approval: undefined } }
        }),
      }
    case 'proposal':
      return { ...data, agentProposals: data.agentProposals.map((p) => (p.id === origin.proposalId ? { ...p, status: 'pending', decidedBy: undefined, decidedAt: undefined } : p)) }
  }
}

/** A thing to remember that the cancelled message mentioned is not mentioned after all, so a later message may still bring it up. */
function unmention(data: AppData, messageId: string | undefined): AppData {
  if (!messageId || !data.personalNotes.some((n) => n.uses.some((u) => u.messageId === messageId))) return data
  return { ...data, personalNotes: data.personalNotes.map((n) => (n.uses.some((u) => u.messageId === messageId) ? { ...n, uses: n.uses.filter((u) => u.messageId !== messageId) } : n)) }
}

/**
 * True for a cancelled message whose draft is waiting again, or was approved
 * again since. Messages leaves such a row out of the thread: the draft, or the
 * message that went, is there, and the same words are not shown twice.
 * `reminderKeys` are the rule reminders that are due now.
 */
export function backAsDraft(data: AppData, m: OutboxMessage, reminderKeys?: ReadonlySet<string>): boolean {
  if (m.status !== 'cancelled') return false
  if (m.dedupeKey && reminderKeys?.has(m.dedupeKey)) return true
  // A reminder written from "Remind" comes back under a key made from the cancelled message (lib/reminders.ts).
  if (reminderKeys?.has(`typed:${m.id}`)) return true
  if (originOf(data, m, 'pending') !== undefined) return true
  // Approved again since: the message that went is in the thread, and the undone attempt is in Activity.
  return data.outbox.some((o) => o.id !== m.id && o.status !== 'cancelled' && o.studentId === m.studentId && o.toKind === m.toKind && o.toName === m.toName && o.body === m.body && o.sentAt >= m.sentAt)
}

/**
 * Where an approved parent report's message stands. A report is marked "sent"
 * the moment it is approved, while its message still has its 10 seconds and
 * then has to be sent, so the record reads the message itself: the newest
 * message to that parent about that student with the report's own words (the
 * outbox row names no report; this is the same match Undo uses). `sent` when
 * there is no such message: an older record, or one sent by hand.
 */
export function reportSendState(data: Pick<AppData, 'outbox'>, report: Pick<ParentReport, 'studentId' | 'parentId' | 'bodyEn' | 'bodyLocal' | 'status'>): 'sending' | 'sent' | 'not_sent' {
  if (report.status !== 'sent') return 'sent'
  const words = report.bodyLocal ?? report.bodyEn
  const message = data.outbox
    .filter((m) => m.status !== 'cancelled' && m.toKind === 'parent' && m.studentId === report.studentId && m.parentId === report.parentId && m.body === words)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0]
  // A message copied to send by hand is not one Platinum sends: the record stays as the counselor left it.
  if (!message || !canDeliver(message.channel)) return 'sent'
  return message.status === 'sent' ? 'sent' : message.status === 'failed' ? 'not_sent' : 'sending'
}

/**
 * What an approved assistant draft's card says. `sending` while its message is
 * in its 10 seconds or with the sender; `approved` once it has gone (or for a
 * draft that sends nothing); `undone` when every message it queued was
 * cancelled, so a card never reads "Approved" for something that did not go.
 */
export function proposalSendState(data: Pick<AppData, 'outbox'>, p: AgentProposal): 'sending' | 'approved' | 'undone' {
  if (!sendsAMessage(p) || p.status !== 'approved') return 'approved'
  const made = data.outbox.filter((m) => isMessageOfProposal(p, m) && (m.approvedAt ?? m.sentAt) >= p.createdAt)
  // An older record with no message loaded behind it stays as it was.
  if (made.length === 0) return 'approved'
  const live = made.filter((m) => m.status !== 'cancelled')
  if (live.length === 0) return 'undone'
  return live.some((m) => m.status === 'queued' || m.status === 'sending') ? 'sending' : 'approved'
}

/**
 * An assistant draft that queues a message is recorded as approved in the
 * database only once its 10 seconds have passed, so that Undo can give it back
 * as a pending draft (the database lets a proposal be decided once). Until
 * then, and after a reload inside the 10 seconds, the browser shows it as
 * approved because its message is in the outbox.
 *
 * Returns the data as the screens should see it, the proposals whose message
 * is past its 10 seconds and still to be recorded (`record`), and those still
 * inside them with the instant they end (`held`).
 *
 * The database records the decision under whoever records it, so only the
 * member who pressed Approve (`me`, the message's `approvedBy`) records it.
 * Found by anyone else's load, it reads as approved by the one who pressed it
 * and is left for their next load.
 */
export function settleProposals(data: AppData, now: number, me?: string): { data: AppData; record: string[]; held: { proposalId: string; messageId: string; until: string }[] } {
  const record: string[] = []
  const held: { proposalId: string; messageId: string; until: string }[] = []
  const shown = new Map<string, OutboxMessage>()
  for (const p of data.agentProposals) {
    if (p.status !== 'pending' || !sendsAMessage(p)) continue
    // Made after the proposal was, and not undone.
    const message = data.outbox.find((m) => m.status !== 'cancelled' && isMessageOfProposal(p, m) && (m.approvedAt ?? m.sentAt) >= p.createdAt)
    if (!message) continue
    shown.set(p.id, message)
    if (me !== undefined && message.approvedBy !== undefined && message.approvedBy !== me) continue
    if (message.status === 'queued' && Date.parse(message.sendAfter) > now) held.push({ proposalId: p.id, messageId: message.id, until: message.sendAfter })
    else record.push(p.id)
  }
  if (shown.size === 0) return { data, record, held }
  return {
    data: { ...data, agentProposals: data.agentProposals.map((p) => (shown.has(p.id) ? { ...p, status: 'approved', decidedBy: shown.get(p.id)!.approvedBy, decidedAt: shown.get(p.id)!.approvedAt ?? shown.get(p.id)!.sentAt } : p)) },
    record,
    held,
  }
}
