// The counts the student's Home tab shows beside the page: how many essays
// have new counselor comments, how many counselor messages are unread, and how
// many of the student's own open tasks still wait for a document. Counts only.

import type { StudentHomeCounts } from '../../shared/studentApi.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'
import { essaysWithNewComments } from './essays.js'
import { unreadMessages } from './messages.js'
import { failed, mine } from './scope.js'

/** The student's open tasks that expect a document and have none: no file on the task, and nothing attached. The assistant's list_files uses the same rule. */
async function filesRequested(link: Link): Promise<number> {
  const db = serviceClient()
  const [tasks, linked] = await Promise.all([
    mine(link, db.from('tasks').select('id, status, expects_document, attachments')).eq('owner', 'student').in('status', ['todo', 'in_progress']).not('expects_document', 'is', null).limit(500),
    mine(link, db.from('documents').select('task_id')).not('task_id', 'is', null).limit(2000),
  ])
  if (tasks.error) throw failed('student requested files read', tasks.error)
  if (linked.error) throw failed('student task files read', linked.error)
  const received = new Set((linked.data ?? []).map((d) => d.task_id))
  return (tasks.data ?? []).filter((t) => t.expects_document && !received.has(t.id) && !(Array.isArray(t.attachments) && t.attachments.length > 0)).length
}

export async function homeCounts(link: Link): Promise<StudentHomeCounts> {
  const [essays, messages, files] = await Promise.all([essaysWithNewComments(link), unreadMessages(link), filesRequested(link)])
  return { essaysWithNewComments: essays, unreadMessages: messages, filesRequested: files }
}
