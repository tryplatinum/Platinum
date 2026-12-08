// The activity records (shared/studentActivity.ts) from what the browser
// holds: the store's tasks, files, colleges, list drafts, meetings, sent
// messages (a read of their status and time, billing's left out) and profile
// lines; the in-app conversation; the essay threads; the meeting promises; and
// the extra reads (src/services/activityReads.ts). Who, when and counts only:
// no message, essay or file text is copied in. Pure.

import type { MeetingPromise } from '../../shared/meetingPromises.js'
import { emptyRecords, profileFields, whoOfActor, type ActivityWho } from '../../shared/studentActivity.js'
import type { AppData } from '../types'
import type { InAppMessage } from './conversations'
import type { ActivityExtras, BrowserRecords, ThreadEvent } from './studentActivity'

const fileWho = (d: AppData['documents'][number]): ActivityWho => (d.uploadedByKind === 'student_link' || d.addedBy === 'student' ? 'student' : d.addedBy === 'parent' ? 'parent' : 'counselor')
const BILLING = new Set(['invoice', 'billing_note'])

/**
 * The activity records from what the page holds: the store (tasks, files,
 * colleges, list drafts, meetings, sent messages, profile lines), the in-app
 * conversation, the essay threads, and the extra reads. Archived students are
 * left in; the model leaves them out.
 */
export function activityRecords(input: {
  data: Pick<AppData, 'students' | 'tasks' | 'documents' | 'colleges' | 'collegeListDrafts' | 'meetings' | 'outbox' | 'activity'>
  inApp: readonly InAppMessage[]
  thread?: { events: readonly ThreadEvent[] }
  extras?: Partial<ActivityExtras>
  promises?: readonly MeetingPromise[]
}): BrowserRecords {
  const { data } = input
  const events = input.thread?.events ?? []
  return {
    ...emptyRecords(),
    students: data.students.map((s) => ({ id: s.id, firstName: s.firstName, lastName: s.lastName, archived: s.archived })),
    tasks: data.tasks.map((t) => ({ id: t.id, studentId: t.studentId, owner: t.owner, status: t.status, dueDate: t.dueDate, createdOn: t.createdOn, completedOn: t.completedOn, completedBy: t.completedBy, meetingId: t.meetingId })),
    files: data.documents.filter((d) => d.kind !== 'essay' && d.studentId).map((d) => ({ id: d.id, studentId: d.studentId, kind: d.kind, addedOn: d.addedOn, by: fileWho(d) })),
    ...threadRecords(input.inApp, events),
    reviews: input.extras?.reviews ?? [],
    plans: input.extras?.plans ?? [],
    stories: input.extras?.stories ?? [],
    sent: data.outbox.filter((m) => m.status === 'sent' && m.sentAt && !BILLING.has(m.kind)).map((m) => ({ studentId: m.studentId, toKind: m.toKind, sentAt: m.sentAt })),
    colleges: data.colleges.map((c) => ({ id: c.id, studentId: c.studentId, addedAt: c.addedAt, deadline: c.deadline, status: c.status })),
    listDrafts: data.collegeListDrafts.filter((d) => d.status === 'approved').map((d) => ({ studentId: d.studentId, approvedAt: d.approvedAt })),
    meetings: data.meetings.map((m) => ({ id: m.id, studentId: m.studentId, date: m.date, status: m.status })),
    promises: (input.promises ?? []).map((p) => ({ id: p.id, studentId: p.studentId, who: p.who, status: p.status, due: p.due, taskId: p.taskId, doneAt: p.doneAt, updatedAt: p.updatedAt })),
    profile: data.activity.flatMap((a) => {
      const fields = a.studentId ? profileFields(a.text) : undefined
      return fields ? [{ studentId: a.studentId, at: a.at, by: whoOfActor(a.actor), fields }] : []
    }),
  }
}


/** The essay threads and the in-app conversation as records: who, when, a version's source and word count, whether a message is read. */
export function threadRecords(inApp: readonly InAppMessage[], events: readonly ThreadEvent[]): Pick<BrowserRecords, 'versions' | 'comments' | 'messages'> {
  return {
    versions: events.filter((e) => e.what === 'version').map((e) => ({ documentId: e.documentId, studentId: e.studentId, source: e.source ?? (e.byStudent ? 'student' : 'counselor'), createdAt: e.createdAt, wordCount: e.wordCount, authorUser: e.authorUser })),
    comments: events.filter((e) => e.what === 'comment').map((e) => ({ documentId: e.documentId, studentId: e.studentId, byStudent: e.byStudent, createdAt: e.createdAt, authorUser: e.authorUser })),
    messages: inApp.map((m) => ({ studentId: m.studentId, from: m.authorKind, createdAt: m.createdAt, read: Boolean(m.readByFirmAt) })),
  }
}
