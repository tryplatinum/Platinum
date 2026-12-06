// The student's conversation with the firm, inside Platinum. Service role,
// always filtered by the link's firm and student (see scope.ts). Nothing here
// leaves Platinum: no transport, no outbox, no dispatcher.
//
// A message is plain text, 1 to STUDENT_MESSAGE_MAX characters, at most
// MESSAGES_PER_HOUR an hour and MESSAGES_PER_DAY a day, counted from the
// table. Its words are never logged and never put in an activity line.

import { MESSAGES_PER_DAY, MESSAGES_PER_HOUR, MESSAGES_SENT, type StudentThreadMessage } from '../../shared/studentApi.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'
import { StudentActionError, countOf, failed, firstName, hoursAgo, mine, studentActivity, type Db } from './scope.js'

const COLUMNS = 'id, author_kind, author_user, body, created_at, read_by_student_at, read_by_firm_at'

interface Row {
  id: string
  author_kind: string
  author_user: string | null
  body: string
  created_at: string
  read_by_student_at: string | null
  read_by_firm_at: string | null
}

async function names(db: Db, link: Link, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const { data, error } = await db.from('firm_members').select('user_id, display_name').eq('firm_id', link.firmId).in('user_id', unique)
  if (error) throw failed('student message names read', error)
  return new Map((data ?? []).map((m) => [m.user_id, m.display_name?.trim() || 'Your counselor']))
}

const shape = (r: Row, named: Map<string, string>): StudentThreadMessage =>
  r.author_kind === 'student'
    ? { id: r.id, from: 'student', body: r.body, createdAt: r.created_at, seen: Boolean(r.read_by_firm_at) }
    : { id: r.id, from: 'counselor', authorName: (r.author_user && named.get(r.author_user)) || 'Your counselor', body: r.body, createdAt: r.created_at, seen: Boolean(r.read_by_student_at) }

export async function listMessages(link: Link): Promise<StudentThreadMessage[]> {
  const db = serviceClient()
  const { data, error } = await mine(link, db.from('student_messages').select(COLUMNS)).order('created_at', { ascending: false }).limit(MESSAGES_SENT)
  if (error) throw failed('student messages read', error)
  const rows = ((data ?? []) as Row[]).reverse()
  const named = await names(
    db,
    link,
    rows.map((r) => r.author_user).filter((id): id is string => Boolean(id)),
  )
  return rows.map((r) => shape(r, named))
}

export async function postStudentMessage(link: Link, body: string): Promise<StudentThreadMessage> {
  const db = serviceClient()
  const sent = (hours: number) => mine(link, db.from('student_messages').select('id', { count: 'exact', head: true })).eq('author_kind', 'student').gte('created_at', hoursAgo(hours))
  const [hour, day] = await Promise.all([sent(1), sent(24)])
  if (countOf(hour, 'student message count') >= MESSAGES_PER_HOUR) throw new StudentActionError(429, 'rate_limited', `You have sent ${MESSAGES_PER_HOUR} messages in the last hour, which is the limit. Wait a little, then send the rest.`)
  if (countOf(day, 'student message count') >= MESSAGES_PER_DAY) throw new StudentActionError(429, 'rate_limited', `You have sent ${MESSAGES_PER_DAY} messages today, which is the limit. Send the rest tomorrow.`)
  const { data, error } = await db.from('student_messages').insert({ firm_id: link.firmId, student_id: link.studentId, author_kind: 'student', author_user: null, body, read_by_student_at: null, read_by_firm_at: null }).select(COLUMNS).single()
  if (error) throw failed('student message write', error)
  // Who wrote, never what.
  await studentActivity(db, link, `${await firstName(db, link)} sent a message`)
  return shape(data as Row, new Map())
}

/** Marks every counselor message to this student as read by the student. */
export async function markRead(link: Link): Promise<{ marked: number }> {
  const db = serviceClient()
  const { data, error } = await mine(link, db.from('student_messages').update({ read_by_student_at: new Date().toISOString() })).eq('author_kind', 'counselor').is('read_by_student_at', null).select('id')
  if (error) throw failed('student messages read mark', error)
  return { marked: (data ?? []).length }
}

/** Counselor messages the student has not read. */
export async function unreadMessages(link: Link): Promise<number> {
  const db = serviceClient()
  return countOf(await mine(link, db.from('student_messages').select('id', { count: 'exact', head: true })).eq('author_kind', 'counselor').is('read_by_student_at', null), 'student unread count')
}
