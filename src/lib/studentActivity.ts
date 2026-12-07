// What is new from students, in one quiet place: the Inbox's "Students" tab,
// a line on Today's briefing, and a small "New from …" in the Students list.
// Two kinds of row, one per student or per essay, never one per message:
//
//   messages   a student with unread messages in Platinum (student_messages);
//   essay      an essay whose thread moved since the signed-in member last
//              opened it: a version or a comment by anyone but them (AI notes
//              are not read here). Opening the essay marks it seen.
//
// Pure, so the checks run it (scripts/test-essays-integration.ts). No text of
// an essay is read here: only who and when.

import type { AppData, ID } from '../types'
import type { InAppMessage } from './conversations'
import { fullName } from './derive.js'

export type ThreadEvent = { documentId: string; studentId: string; what: 'version' | 'comment'; byStudent: boolean; authorUser?: string; createdAt: string }

export type StudentActivityRow =
  | { key: string; kind: 'messages'; studentId: ID; name: string; count: number; at: string; to: string }
  | { key: string; kind: 'essay'; studentId: ID; documentId: ID; name: string; essay: string; versions: number; comments: number; byStudent: boolean; at: string; to: string }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "2 new messages", "1 new comment and 2 edits". */
export function activityWords(row: StudentActivityRow): string {
  if (row.kind === 'messages') return `${plural(row.count, 'new message')}`
  const parts = [row.comments ? plural(row.comments, 'new comment') : '', row.versions ? plural(row.versions, 'edit') : ''].filter(Boolean)
  return parts.join(' and ')
}

export function studentActivity(input: {
  data: Pick<AppData, 'students' | 'documents'>
  inApp: readonly InAppMessage[]
  thread?: { events: readonly ThreadEvent[]; seen: readonly { documentId: string; lastSeenAt: string }[] }
  /** The signed-in member: their own versions and comments are not news to them. */
  me: string
}): StudentActivityRow[] {
  const students = new Map(input.data.students.filter((s) => !s.archived).map((s) => [s.id, s]))
  const rows: StudentActivityRow[] = []

  const unread = new Map<ID, { count: number; at: string }>()
  for (const m of input.inApp) {
    if (m.authorKind !== 'student' || m.readByFirmAt || !students.has(m.studentId)) continue
    const was = unread.get(m.studentId) ?? { count: 0, at: '' }
    unread.set(m.studentId, { count: was.count + 1, at: m.createdAt > was.at ? m.createdAt : was.at })
  }
  for (const [studentId, u] of unread) {
    const s = students.get(studentId)!
    rows.push({ key: `messages:${studentId}`, kind: 'messages', studentId, name: fullName(s), count: u.count, at: u.at, to: `/app/messages?c=${encodeURIComponent(`student:${studentId}`)}` })
  }

  if (input.thread) {
    const seen = new Map(input.thread.seen.map((v) => [v.documentId, v.lastSeenAt]))
    const essays = new Map(input.data.documents.filter((d) => d.kind === 'essay' && d.studentId && students.has(d.studentId)).map((d) => [d.id, d]))
    const per = new Map<ID, { versions: number; comments: number; byStudent: boolean; at: string }>()
    for (const e of input.thread.events) {
      const doc = essays.get(e.documentId)
      if (!doc || (!e.byStudent && e.authorUser === input.me)) continue
      if (e.createdAt <= (seen.get(e.documentId) ?? '')) continue
      const was = per.get(e.documentId) ?? { versions: 0, comments: 0, byStudent: false, at: '' }
      per.set(e.documentId, {
        versions: was.versions + (e.what === 'version' ? 1 : 0),
        comments: was.comments + (e.what === 'comment' ? 1 : 0),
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

/** The students with something new from them: unread messages, or essay activity of their own. */
export const newFromStudents = (rows: readonly StudentActivityRow[]): ReadonlySet<ID> => new Set(rows.filter((r) => r.kind === 'messages' || r.byStudent).map((r) => r.studentId))
