// What every student action stands on. A student is no member of a firm, so
// every read and write here uses the service role, which bypasses row level
// security. That makes these files the boundary, as server/studentLink.ts is:
//
//   * firm and student always come from the link or the sign-in (`Link`),
//     never from the body, and every query is filtered by both;
//   * a document is the student's to see only when it is theirs, it is not in
//     a folder that is closed to some members (restricted or owner-only), and
//     either a counselor shared it or the student added it themselves;
//   * nothing a student typed is ever written to a log line.

import { log } from '../log.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'

export type Db = ReturnType<typeof serviceClient>

/** Thrown for anything the student should simply be told. */
export class StudentActionError extends Error {
  status: number
  code: string
  extra?: Record<string, unknown>
  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

export const failed = (what: string, error: { message: string }) => new Error(`${what} failed: ${error.message}`)

/** The firm's folders: which are open to every member (sensitivity 'standard'), and their names. */
export async function foldersOf(db: Db, firmId: string): Promise<Map<string, { name: string; open: boolean }>> {
  const { data, error } = await db.from('document_types').select('id, name, sensitivity').eq('firm_id', firmId)
  if (error) throw failed('student folders read', error)
  return new Map((data ?? []).map((f) => [f.id, { name: f.name, open: f.sensitivity === 'standard' }]))
}

/** A document outside any folder, or in a folder open to every member. A folder that cannot be found counts as closed. */
export const inOpenFolder = (typeId: string | null | undefined, folders: Map<string, { open: boolean }>): boolean => !typeId || folders.get(typeId)?.open === true

/** The student's first name, for an activity line. */
export async function firstName(db: Db, link: Link): Promise<string> {
  const { data } = await db.from('students').select('first_name').eq('firm_id', link.firmId).eq('id', link.studentId).maybeSingle()
  return data?.first_name?.trim() || 'The student'
}

/** One line in the firm's activity, as done by the student. Never holds what the student wrote. */
export async function studentActivity(db: Db, link: Link, text: string): Promise<void> {
  const { error } = await db.from('activity').insert({ firm_id: link.firmId, student_id: link.studentId, at: new Date().toISOString(), actor: 'student', text })
  // An activity line is a courtesy; the action itself stands. The line's text is not logged.
  if (error) log.error('student activity not written', {}, error)
}

/** Rows of this firm and this student. */
export const mine = <Q extends { eq: (column: string, value: string) => Q }>(link: Link, query: Q): Q => query.eq('firm_id', link.firmId).eq('student_id', link.studentId)

/** How many of a count query's rows there are. */
export const countOf = (answer: { count: number | null; error: { message: string } | null }, what: string): number => {
  if (answer.error) throw failed(what, answer.error)
  return answer.count ?? 0
}

export const hoursAgo = (hours: number, now = Date.now()) => new Date(now - hours * 3_600_000).toISOString()
export const secondsAgo = (seconds: number, now = Date.now()) => new Date(now - seconds * 1000).toISOString()
