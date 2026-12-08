// The browser's side of the one activity model (shared/studentActivity.ts):
// the records it is computed from, shaped once from what the page holds, and
// what is new from students in one quiet place: the Inbox's "Students" tab, a
// line on Today's briefing, and a small "New from …" in the Students list.
// Today's student lines (src/components/today/Briefing.tsx) come from the same
// records, so the three places agree.
//
// The Inbox has two kinds of row, one per student or per essay, never one per
// message:
//
//   messages   a student with unread messages in Platinum (student_messages);
//   essay      an essay whose thread moved since the signed-in member last
//              opened it: a version or a comment by anyone but them (AI notes
//              are not read here). Opening the essay marks it seen.
//
// The records are made in lib/activityRecords.ts. Pure, so the checks run it (scripts/test-essays-integration.ts,
// scripts/test-student-activity.ts). No text of an essay or a message is put
// into the records: only who, when and word counts.

import type { ActivityRecords } from '../../shared/studentActivity.js'
import { threadRecords } from './activityRecords.js'
import type { AppData, ID } from '../types'
import type { InAppMessage } from './conversations'
import { fullName } from './derive.js'

/** One essay-thread event, as the essay backend reads it: who and when, a version's source and word count, never text. */
export type ThreadEvent = { documentId: string; studentId: string; what: 'version' | 'comment'; byStudent: boolean; authorUser?: string; createdAt: string; source?: string; wordCount?: number }

/** Reviews, plan saves and stories, read for the activity model (src/services/activityReads.ts). Who and when only. */
export type ActivityExtras = Pick<ActivityRecords, 'reviews' | 'plans' | 'stories'>

export type StudentActivityRow =
  | { key: string; kind: 'messages'; studentId: ID; name: string; count: number; at: string; to: string }
  | { key: string; kind: 'essay'; studentId: ID; documentId: ID; name: string; essay: string; versions: number; comments: number; byStudent: boolean; at: string; to: string }

/** How far back the Inbox's Students tab looks for essays that moved (the reads go further back, for the quiet group). */
export const NEW_FOR_DAYS = 30

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "2 new messages", "1 new comment and 2 edits". */
export function activityWords(row: StudentActivityRow): string {
  if (row.kind === 'messages') return `${plural(row.count, 'new message')}`
  const parts = [row.comments ? plural(row.comments, 'new comment') : '', row.versions ? plural(row.versions, 'edit') : ''].filter(Boolean)
  return parts.join(' and ')
}

/** The records, with what the Inbox rows also need: who wrote a version or comment, and whether a message is read. */
export type BrowserRecords = Omit<ActivityRecords, 'versions' | 'comments' | 'messages'> & {
  versions: (ActivityRecords['versions'][number] & { authorUser?: string })[]
  comments: (ActivityRecords['comments'][number] & { authorUser?: string })[]
  messages: (ActivityRecords['messages'][number] & { read: boolean })[]
}

/**
 * What is new from students for the signed-in member, from the same records:
 * unread messages per student, and per essay the versions and comments by
 * anyone but them since they last opened it. With `now`, only the last
 * NEW_FOR_DAYS days of essay events count.
 */
export function newRows(input: { data: Pick<AppData, 'students' | 'documents'>; records: Pick<BrowserRecords, 'messages' | 'versions' | 'comments'>; seen?: readonly { documentId: string; lastSeenAt: string }[]; me: string; now?: number }): StudentActivityRow[] {
  const students = new Map(input.data.students.filter((s) => !s.archived).map((s) => [s.id, s]))
  const rows: StudentActivityRow[] = []

  const unread = new Map<ID, { count: number; at: string }>()
  for (const m of input.records.messages) {
    if (m.from !== 'student' || m.read || !students.has(m.studentId)) continue
    const was = unread.get(m.studentId) ?? { count: 0, at: '' }
    unread.set(m.studentId, { count: was.count + 1, at: m.createdAt > was.at ? m.createdAt : was.at })
  }
  for (const [studentId, u] of unread) {
    const s = students.get(studentId)!
    rows.push({ key: `messages:${studentId}`, kind: 'messages', studentId, name: fullName(s), count: u.count, at: u.at, to: `/app/messages?c=${encodeURIComponent(`student:${studentId}`)}` })
  }

  if (input.seen) {
    const from = input.now === undefined ? '' : new Date(input.now - NEW_FOR_DAYS * 86_400_000).toISOString()
    const seen = new Map(input.seen.map((v) => [v.documentId, v.lastSeenAt]))
    const essays = new Map(input.data.documents.filter((d) => d.kind === 'essay' && d.studentId && students.has(d.studentId)).map((d) => [d.id, d]))
    const per = new Map<ID, { versions: number; comments: number; byStudent: boolean; at: string }>()
    const events = [
      ...input.records.versions.map((v) => ({ documentId: v.documentId, byStudent: v.source === 'student', authorUser: v.authorUser, createdAt: v.createdAt, version: true })),
      ...input.records.comments.map((c) => ({ documentId: c.documentId, byStudent: c.byStudent, authorUser: c.authorUser, createdAt: c.createdAt, version: false })),
    ]
    for (const e of events) {
      if (!essays.has(e.documentId) || (!e.byStudent && e.authorUser === input.me)) continue
      if (e.createdAt < from || e.createdAt <= (seen.get(e.documentId) ?? '')) continue
      const was = per.get(e.documentId) ?? { versions: 0, comments: 0, byStudent: false, at: '' }
      per.set(e.documentId, {
        versions: was.versions + (e.version ? 1 : 0),
        comments: was.comments + (e.version ? 0 : 1),
        byStudent: was.byStudent || e.byStudent,
        at: e.createdAt > was.at ? e.createdAt : was.at,
      })
    }
    for (const [documentId, a] of per) {
      const doc = essays.get(documentId)!
      const s = students.get(doc.studentId!)!
      rows.push({ key: `essay:${documentId}`, kind: 'essay', studentId: s.id, documentId, name: fullName(s), essay: doc.name, ...a, to: `/app/students/${s.id}/essays/${documentId}` })
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at))
}

/** The Inbox rows from the in-app messages and the essay threads, through the same records. */
export function studentActivity(input: {
  data: Pick<AppData, 'students' | 'documents'>
  inApp: readonly InAppMessage[]
  thread?: { events: readonly ThreadEvent[]; seen: readonly { documentId: string; lastSeenAt: string }[] }
  /** The signed-in member: their own versions and comments are not news to them. */
  me: string
  now?: number
}): StudentActivityRow[] {
  const records = threadRecords(input.inApp, input.thread?.events ?? [])
  return newRows({ data: input.data, records, seen: input.thread?.seen, me: input.me, now: input.now })
}

/** The students with something new from them: unread messages, or essay activity of their own. */
export const newFromStudents = (rows: readonly StudentActivityRow[]): ReadonlySet<ID> => new Set(rows.filter((r) => r.kind === 'messages' || r.byStudent).map((r) => r.studentId))
