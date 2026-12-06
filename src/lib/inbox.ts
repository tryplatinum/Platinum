// What the Inbox holds and how many things are in it, so the page, the sidebar
// badge and the Students header always give the same number.

import type { AppData, CollegeListDraft, ID, OutboxMessage, Reply, StudentDocument } from '../types'
import { conversationOfReply, replyFromName, replyLine, whenShort } from './conversations.js'
import { canDeliver } from './delivery.js'
import { previewStudentLink } from '../../shared/dispatch.js'
import { daysBetween, formatTimestamp, todayISO, type ISODate } from './dates.js'
import { APPROVAL_TYPE_LABEL, allPendingApprovals, approvalGroups, findStudent, fullName, type ApprovalItem, type ApprovalKind } from './derive.js'
import { fileTitle, filesToCheck, waitingFiles } from './files.js'
import { CHANNEL_LABEL } from './language.js'
import { reminderQueue } from './reminders.js'

export interface InboxContents {
  approvals: ApprovalItem[]
  /** Counselor uploads nobody has filed yet. */
  toFile: StudentDocument[]
  /** Filed without a person choosing the folder. */
  toCheck: StudentDocument[]
  listDrafts: CollegeListDraft[]
  /** Replies to emails sent from Platinum that nobody has opened yet. Nothing to approve: they leave once read. */
  replies: Reply[]
}

export function inboxContents(data: AppData, studentId?: ID): InboxContents {
  const mine = (x: { studentId: ID }) => !studentId || x.studentId === studentId
  return {
    approvals: allPendingApprovals(data, reminderQueue(data), studentId),
    toFile: waitingFiles(data).filter(mine),
    toCheck: filesToCheck(data).filter(mine),
    listDrafts: data.collegeListDrafts.filter((d) => d.status === 'draft' && mine(d) && findStudent(data, d.studentId)),
    // Only a reply whose thread can be opened: the email it answers is loaded.
    replies: data.replies.filter((r) => !r.seenAt && mine(r) && conversationOfReply(data, r) !== undefined),
  }
}

export const inboxSize = (c: InboxContents) => c.approvals.length + c.toFile.length + c.toCheck.length + c.listDrafts.length + c.replies.length

export const inboxCount = (data: AppData) => inboxSize(inboxContents(data))

/** Inside its Undo window, or handed to the counselor's phone and not sent yet. */
export const messageOnItsWay = (m: OutboxMessage, now: number) => canDeliver(m.channel) && ((m.status === 'queued' && Date.parse(m.sendAfter) > now) || (m.status === 'sending' && m.detail === 'phone_waiting'))

// ── The Inbox as a list ─────────────────────────────────────────────────────

/** One thing waiting, as a row of two lines. The same row is used in the Inbox list and on Today. */
export interface InboxRow {
  /** Also what `?item=` holds in the address. */
  key: string
  studentId?: ID
  /** What kind of thing it is: "Reminder", "File", "College list". */
  pill: string
  /** Who it goes to and how: "To Zhang Wei · WeChat". Empty when it goes to nobody. */
  who: string
  /** The message or the file, on one line. */
  line: string
  /** The whole row in words, for the heading above its detail. */
  label: string
  item?: ApprovalItem
  /** A counselor upload nobody has filed yet. */
  toFile?: StudentDocument
  /** A file put in a folder without a person choosing it. */
  toCheck?: StudentDocument
  listDraft?: CollegeListDraft
  /** A reply to an email, not opened yet. */
  reply?: Reply
  /** Where a reply's row leads: its thread in Messages, at that reply. */
  to?: string
  /** How many days past its task's due date, when it is. The row says so in the alert colour. */
  daysLate?: number
}

export interface InboxGroup {
  id: string
  /** The student's name, a template's name, "Files", or "College list drafts". */
  name: string
  studentId?: ID
  rows: InboxRow[]
}

const oneLine = (text: string) => previewStudentLink(text).replace(/\s+/g, ' ').trim()

/** Days past `sortDue`, or nothing when it has no due date or is not late. */
export const lateBy = (item: Pick<ApprovalItem, 'sortDue'>, today: ISODate = todayISO()): number | undefined => {
  if (!item.sortDue) return undefined
  const late = daysBetween(item.sortDue.slice(0, 10), today)
  return late > 0 ? late : undefined
}

export function approvalRow(data: AppData, item: ApprovalItem, nameStudent = false): InboxRow {
  const student = findStudent(data, item.studentId)
  const pill = APPROVAL_TYPE_LABEL[item.kind]
  return {
    daysLate: lateBy(item),
    key: item.key,
    studentId: item.studentId,
    pill,
    who: [nameStudent && student ? fullName(student) : '', item.toName ? `To ${item.toName}${item.channel ? ` · ${CHANNEL_LABEL[item.channel]}` : ''}` : ''].filter(Boolean).join(' · '),
    line: oneLine(item.preview) || item.sourceLine,
    label: `${pill}${item.toName ? ` to ${item.toName}` : ''}${student ? `, ${fullName(student)}` : ''}`,
    item,
  }
}

const time = (stamp: string | undefined) => Date.parse(stamp ?? '') || 0

/**
 * Everything in the Inbox in the order it is shown: one group for each student
 * (whatever the drafts came from: the row's pill says the kind), then files,
 * then college list drafts. A student with the most pressing draft comes
 * first. Inside a group the most late row is first, then the newest.
 */
export function inboxGroups(data: AppData, c: InboxContents, today: ISODate = todayISO()): InboxGroup[] {
  const lateFirst = (a: ApprovalItem, b: ApprovalItem) => (lateBy(b, today) ?? 0) - (lateBy(a, today) ?? 0) || time(b.sortAt) - time(a.sortAt)
  const found: { group: InboxGroup; items: ApprovalItem[]; named: boolean }[] = []
  const ofStudent = new Map<ID, ApprovalItem[]>()
  for (const g of approvalGroups(c.approvals)) {
    const student = findStudent(data, g.studentId)
    if (!student) continue
    // Drafts made together from a template: one group under the template's name, each row saying whose it is.
    if (g.groupName) {
      found.push({ group: { id: g.sourceKey, name: g.groupName, rows: [] }, items: [...g.items], named: true })
      continue
    }
    const items = ofStudent.get(g.studentId)
    if (items) items.push(...g.items)
    else {
      const first = [...g.items]
      ofStudent.set(g.studentId, first)
      found.push({ group: { id: `student:${g.studentId}`, name: fullName(student), studentId: g.studentId, rows: [] }, items: first, named: false })
    }
  }
  const groups = found.map(({ group, items, named }) => ({ ...group, rows: items.sort(lateFirst).map((item) => approvalRow(data, item, named)) }))
  // What people wrote back comes first: it is news, and there is nothing to decide about it.
  const replies = replyRows(data, c)
  if (replies.length > 0) groups.unshift({ id: 'replies', name: 'Replies', rows: replies })
  const files = fileRows(data, c)
  if (files.length > 0) groups.push({ id: 'files', name: 'Files', rows: files })
  const lists = listRows(data, c)
  if (lists.length > 0) groups.push({ id: 'lists', name: 'College list drafts', rows: lists })
  return groups
}

/** Files waiting to be filed, then files filed without a person choosing the folder. */
export function fileRows(data: AppData, c: Pick<InboxContents, 'toFile' | 'toCheck'>): InboxRow[] {
  const fileRow = (doc: StudentDocument, waiting: boolean): InboxRow => {
    const student = doc.studentId ? findStudent(data, doc.studentId) : undefined
    const title = fileTitle(doc)
    return {
      key: `file:${doc.id}`,
      studentId: student?.id,
      pill: 'File',
      who: student ? fullName(student) : 'No student yet',
      line: `${title} · ${waiting ? 'waiting to be filed' : 'filed for you, waiting to be checked'}`,
      label: `File “${title}”${student ? `, ${fullName(student)}` : ''}`,
      ...(waiting ? { toFile: doc } : { toCheck: doc }),
    }
  }
  return [...c.toFile.map((d) => fileRow(d, true)), ...c.toCheck.map((d) => fileRow(d, false))]
}

export function listRows(data: AppData, c: Pick<InboxContents, 'listDrafts'>): InboxRow[] {
  return c.listDrafts.flatMap((draft): InboxRow[] => {
    const student = findStudent(data, draft.studentId)
    if (!student) return []
    return [{ key: `list:${draft.id}`, studentId: student.id, pill: 'College list', who: fullName(student), line: `Draft list, made ${formatTimestamp(draft.createdAt)}`, label: `College list draft, ${fullName(student)}`, listDraft: draft }]
  })
}

/** Replies nobody has opened, newest first: who wrote, about which student, the first line, and when. */
export function replyRows(data: AppData, c: Pick<InboxContents, 'replies'>, now = new Date()): InboxRow[] {
  return [...c.replies]
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .flatMap((reply): InboxRow[] => {
      const conversation = conversationOfReply(data, reply)
      if (!conversation) return []
      const student = findStudent(data, reply.studentId)
      const from = replyFromName(reply)
      return [
        {
          key: `reply:${reply.id}`,
          studentId: reply.studentId,
          pill: 'Reply',
          who: [`From ${from}`, student && fullName(student) !== from ? fullName(student) : '', whenShort(reply.receivedAt, now)].filter(Boolean).join(' · '),
          line: replyLine(reply),
          label: `Reply from ${from}${student ? `, ${fullName(student)}` : ''}`,
          reply,
          to: `/app/messages?${new URLSearchParams({ c: conversation, message: `reply-${reply.id}` })}`,
        },
      ]
    })
}

// ── Tabs, search and sort ───────────────────────────────────────────────────

/** `students`: what is new from students (unread messages in Platinum, essay threads that moved). Its rows are not drafts: the page counts and shows them itself (lib/studentActivity.ts). */
export type InboxTab = 'all' | 'replies' | 'send' | 'meetings' | 'files' | 'lists' | 'students'

export const INBOX_TABS: { key: InboxTab; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'replies', label: 'Replies' },
  { key: 'students', label: 'Students' },
  { key: 'send', label: 'To send' },
  { key: 'meetings', label: 'From meetings' },
  { key: 'files', label: 'Files' },
  { key: 'lists', label: 'College lists' },
]

/** Kinds where approving queues a message or hands one over to be sent, whatever `isSend` says. */
const SEND_KINDS: ReadonlySet<ApprovalKind> = new Set<ApprovalKind>(['weekly_text', 'weekly_parent', 'reminder', 'parent_update', 'report', 'recap', 'agent_message', 'agent_parent_update', 'template_message'])

/**
 * "To send": approving it queues a message or hands one over (a weekly text, a
 * reminder, a parent update or report, a recap, a message). Everything else an
 * approval can be is "From meetings": notes, tasks, profile changes, notes to
 * self, essay feedback, and what the assistant proposes that is not a message.
 */
export const tabOfApproval = (item: Pick<ApprovalItem, 'kind' | 'isSend'>): 'send' | 'meetings' => (item.isSend || SEND_KINDS.has(item.kind) ? 'send' : 'meetings')

/** The tabs to show: one with nothing in it is left out, except All and the one that is chosen. */
export const visibleTabs = <T extends { key: InboxTab; count: number }>(tabs: T[], current: InboxTab): T[] => tabs.filter((t) => t.key === 'all' || t.count > 0 || t.key === current)

const NONE: InboxContents = { approvals: [], toFile: [], toCheck: [], listDrafts: [], replies: [] }

/** What one tab holds. */
export function inTab(c: InboxContents, tab: InboxTab): InboxContents {
  if (tab === 'all') return c
  if (tab === 'files') return { ...NONE, toFile: c.toFile, toCheck: c.toCheck }
  if (tab === 'lists') return { ...NONE, listDrafts: c.listDrafts }
  if (tab === 'replies') return { ...NONE, replies: c.replies }
  if (tab === 'students') return NONE
  return { ...NONE, approvals: c.approvals.filter((i) => tabOfApproval(i) === tab) }
}

/** How many each tab holds, of what is given: pass what is left after the student filter and the search. */
export function tabCounts(c: InboxContents): Record<InboxTab, number> {
  const send = c.approvals.filter((i) => tabOfApproval(i) === 'send').length
  return { all: inboxSize(c), replies: c.replies.length, send, meetings: c.approvals.length - send, files: c.toFile.length + c.toCheck.length, lists: c.listDrafts.length, students: 0 }
}

/**
 * Narrows the Inbox to what the words typed are found in: the student's name,
 * who it goes to, the kind, and the text of the draft. Every word must be
 * there, in any order. A file is found by its title and its student.
 */
export function searchInbox(data: AppData, c: InboxContents, query: string): InboxContents {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return c
  const has = (...parts: (string | undefined)[]) => {
    const hay = parts.filter(Boolean).join('\n').toLowerCase()
    return words.every((w) => hay.includes(w))
  }
  const nameOf = (id: ID | undefined) => {
    const student = id ? findStudent(data, id) : undefined
    return student ? `${fullName(student)} ${student.localName ?? ''}` : ''
  }
  const file = (d: StudentDocument) => has(nameOf(d.studentId), fileTitle(d), d.originalFilename, 'file')
  return {
    approvals: c.approvals.filter((i) => has(nameOf(i.studentId), i.toName, APPROVAL_TYPE_LABEL[i.kind], i.preview, i.sourceLine)),
    toFile: c.toFile.filter(file),
    toCheck: c.toCheck.filter(file),
    listDrafts: c.listDrafts.filter((d) => has(nameOf(d.studentId), 'college list draft')),
    replies: c.replies.filter((r) => has(nameOf(r.studentId), r.fromName, r.fromAddress, r.body, 'reply')),
  }
}

export type InboxSort = 'student' | 'urgent' | 'newest' | 'oldest'

export const INBOX_SORTS: { value: InboxSort; label: string }[] = [
  { value: 'student', label: 'By student' },
  { value: 'urgent', label: 'Most urgent first' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

/**
 * The Inbox as one flat list, each row naming its student. `urgent`: the
 * earliest due date first, and what has no due date after, newest first.
 * `newest` and `oldest` go by when the thing was made. Equal rows keep the
 * order the Inbox already gives them.
 */
export function inboxFlat(data: AppData, c: InboxContents, sort: Exclude<InboxSort, 'student'>): InboxRow[] {
  const rows = [
    ...c.approvals.map((item) => ({ row: approvalRow(data, item, true), due: item.sortDue, at: time(item.sortAt) })),
    ...fileRows(data, c).map((row) => ({ row, due: undefined as string | undefined, at: time((row.toFile ?? row.toCheck)?.addedOn) })),
    ...listRows(data, c).map((row) => ({ row, due: undefined as string | undefined, at: time(row.listDraft?.createdAt) })),
    ...replyRows(data, c).map((row) => ({ row, due: undefined as string | undefined, at: time(row.reply?.receivedAt) })),
  ]
  const newest = (a: (typeof rows)[number], b: (typeof rows)[number]) => b.at - a.at
  const order =
    sort === 'newest'
      ? newest
      : sort === 'oldest'
        ? (a: (typeof rows)[number], b: (typeof rows)[number]) => a.at - b.at
        : (a: (typeof rows)[number], b: (typeof rows)[number]) => (a.due && b.due ? a.due.localeCompare(b.due) || newest(a, b) : a.due ? -1 : b.due ? 1 : newest(a, b))
  return rows.sort(order).map((r) => r.row)
}

/** The row to show when `was` has left: the one that came after it, or the one before. */
export function rowAfter(before: readonly string[], was: string, now: readonly string[]): string | undefined {
  const at = before.indexOf(was)
  if (at < 0) return now[0]
  const still = new Set(now)
  for (let i = at + 1; i < before.length; i++) if (still.has(before[i])) return before[i]
  for (let i = at - 1; i >= 0; i--) if (still.has(before[i])) return before[i]
  return undefined
}
