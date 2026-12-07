// The assistant's student_activity tool, and the same changes for the meeting
// brief: what changed for a student, or across the caseload, and who has gone
// quiet. Read only, with the counselor's own client inside their firm (row
// level security decides what they see), computed by the one activity model
// (shared/studentActivity.ts), the same one Today's briefing uses.
//
// What it returns is counts, days, who and links. No essay text, comment,
// message, file contents, task title or profile value is read into it: the
// activity lines are read for their field names only, and nothing of a read
// is logged.

import { DEFAULT_TIME_ZONE, dayIn } from '../../shared/consent.js'
import { LOOKBACK_DAYS, addDay, changesLines, changesWords, emptyRecords, itemWords, profileFields, quietWords, studentActivityReport, whoOfActor, type ActivityRecords, type ActivityReport, type ActivityWho } from '../../shared/studentActivity.js'
import { firmZone } from './days.js'
import { readFailed, type AgentContext, type ToolResult } from './types.js'

export const ACTIVITY_TOOLS = [
  {
    name: 'student_activity',
    description:
      'What changed for students, and who has gone quiet, from the records (no guessing): tasks finished, added or gone late; files added; essay versions with words added and cut, comments, reviews sent and finished, plans saved, steps done, stories; messages from the student and replies; colleges added; meetings held; promises kept or overdue; profile fields changed. Each item is a count, who did it (student, counselor, parent), the latest day and a link. Quiet: nothing done by the student for 7+ days while a task, a promise or a college deadline within 30 days waits on them. With studentId (or in a student’s thread): that student. Without, in the general thread: the caseload, most notable first. Never any text.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string', description: 'One student. Left out in the general thread: the whole caseload.' },
        days: { type: 'number', description: 'The window in days, 1 to 60. 7 when left out.' },
      },
      additionalProperties: false,
    },
  },
] as const

/** The most students the caseload answer lists, changed and quiet each. */
export const CASELOAD_MAX = 12
/** The most rows one table read takes. */
const ROWS = 5_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Read = { data: unknown; error: { message?: string } | null }
const rows = <T>(r: Read): T[] => (r.error ? [] : ((r.data ?? []) as T[]))

/**
 * The records for one student or the caseload, since `from` (a day), read as
 * the counselor. Students must read; any other part that fails is left empty
 * and named in `unread`.
 */
export async function readActivityRecords(ctx: AgentContext, from: string, studentId?: string): Promise<{ records: ActivityRecords; unread: string[] } | { failed: { message?: string } }> {
  const since = `${from}T00:00:00Z`
  const only = <Q extends { eq: (c: string, v: string) => Q }>(q: Q): Q => (studentId ? q.eq('student_id', studentId) : q)
  const u = ctx.user
  const f = ctx.firmId
  const [students, tasks, files, versions, comments, reviews, plans, stories, messages, sent, colleges, drafts, meetings, promises, lines] = (await Promise.all([
    (studentId ? u.from('students').select('id, first_name, last_name, archived').eq('firm_id', f).eq('id', studentId) : u.from('students').select('id, first_name, last_name, archived').eq('firm_id', f)).limit(ROWS),
    only(u.from('tasks').select('id, student_id, owner, status, due_date, created_on, completed_on, completed_by, essay_id, meeting_id').eq('firm_id', f)).limit(ROWS),
    only(u.from('documents').select('id, student_id, kind, added_on, added_by, uploaded_by_kind').eq('firm_id', f).neq('kind', 'essay').gte('added_on', from)).limit(ROWS),
    // No body: who, when and the word count.
    only(u.from('essay_versions').select('document_id, student_id, source, word_count, created_at').eq('firm_id', f).gte('created_at', since)).order('created_at', { ascending: false }).limit(ROWS),
    only(u.from('essay_comments').select('document_id, student_id, kind, created_at').eq('firm_id', f).in('kind', ['student', 'counselor']).gte('created_at', since)).limit(ROWS),
    only(u.from('essay_reviews').select('document_id, student_id, sent_at, finished_at').eq('firm_id', f).or(`sent_at.gte."${since}",finished_at.gte."${since}"`)).limit(ROWS),
    only(u.from('essay_plans').select('document_id, student_id, saved_at, saved_by_student_id').eq('firm_id', f).gte('saved_at', since)).limit(ROWS),
    only(u.from('student_stories').select('id, student_id, created_at, author_student_id').eq('firm_id', f).gte('created_at', since)).limit(ROWS),
    only(u.from('student_messages').select('student_id, author_kind, created_at').eq('firm_id', f).gte('created_at', since)).limit(ROWS),
    only(u.from('outbox').select('student_id, to_kind, kind, sent_at').eq('firm_id', f).eq('status', 'sent').gte('sent_at', since)).limit(ROWS),
    only(u.from('colleges').select('id, student_id, created_at, deadline, status').eq('firm_id', f)).limit(ROWS),
    only(u.from('college_list_drafts').select('student_id, approved_at').eq('firm_id', f).eq('status', 'approved').gte('approved_at', since)).limit(ROWS),
    only(u.from('meetings').select('id, student_id, date, status').eq('firm_id', f).gte('date', from)).limit(ROWS),
    only(u.from('meeting_promises').select('id, student_id, who, status, due, task_id, done_at, updated_at').eq('firm_id', f)).limit(ROWS),
    // Read for the field names a profile line names; the text itself is never returned or logged.
    only(u.from('activity').select('student_id, actor, text, at').eq('firm_id', f).gte('at', since)).order('at', { ascending: false }).limit(ROWS),
  ])) as Read[]
  if (students.error) return { failed: students.error }

  const parts = { tasks, files, versions, comments, reviews, plans, stories, messages, sent, colleges, drafts, meetings, promises, lines }
  const unread = Object.entries(parts)
    .filter(([, r]) => r.error)
    .map(([name]) => name)

  type T = { id: string; student_id: string; owner: string; status: string; due_date: string | null; created_on: string | null; completed_on: string | null; completed_by: string | null; essay_id: string | null; meeting_id: string | null }
  type F = { id: string; student_id: string | null; kind: string; added_on: string; added_by: string; uploaded_by_kind: string | null }
  const fileWho = (r: F): ActivityWho => (r.uploaded_by_kind === 'student_link' || r.added_by === 'student' ? 'student' : r.added_by === 'parent' ? 'parent' : 'counselor')
  const BILLING = new Set(['invoice', 'billing_note'])
  const records: ActivityRecords = {
    ...emptyRecords(),
    students: rows<{ id: string; first_name: string; last_name: string; archived: boolean | null }>(students).map((s) => ({ id: s.id, firstName: s.first_name, lastName: s.last_name, archived: Boolean(s.archived) })),
    tasks: rows<T>(tasks).map((t) => ({ id: t.id, studentId: t.student_id, owner: t.owner, status: t.status, dueDate: t.due_date ?? undefined, createdOn: t.created_on ?? undefined, completedOn: t.completed_on ?? undefined, completedBy: t.completed_by ?? undefined, essayId: t.essay_id ?? undefined, meetingId: t.meeting_id ?? undefined })),
    files: rows<F>(files).flatMap((r) => (r.student_id ? [{ id: r.id, studentId: r.student_id, kind: r.kind, addedOn: r.added_on, by: fileWho(r) }] : [])),
    versions: rows<{ document_id: string; student_id: string; source: string; word_count: number | null; created_at: string }>(versions).map((v) => ({ documentId: v.document_id, studentId: v.student_id, source: v.source, createdAt: v.created_at, ...(typeof v.word_count === 'number' ? { wordCount: v.word_count } : {}) })),
    comments: rows<{ document_id: string; student_id: string; kind: string; created_at: string }>(comments).map((c) => ({ documentId: c.document_id, studentId: c.student_id, byStudent: c.kind === 'student', createdAt: c.created_at })),
    reviews: rows<{ document_id: string; student_id: string; sent_at: string; finished_at: string | null }>(reviews).map((r) => ({ documentId: r.document_id, studentId: r.student_id, sentAt: r.sent_at, ...(r.finished_at ? { finishedAt: r.finished_at } : {}) })),
    plans: rows<{ document_id: string; student_id: string; saved_at: string | null; saved_by_student_id: string | null }>(plans).flatMap((p) => (p.saved_at ? [{ documentId: p.document_id, studentId: p.student_id, savedAt: p.saved_at, byStudent: Boolean(p.saved_by_student_id) }] : [])),
    stories: rows<{ id: string; student_id: string; created_at: string; author_student_id: string | null }>(stories).map((s) => ({ id: s.id, studentId: s.student_id, createdAt: s.created_at, byStudent: Boolean(s.author_student_id) })),
    messages: rows<{ student_id: string; author_kind: string; created_at: string }>(messages).map((m) => ({ studentId: m.student_id, from: m.author_kind === 'student' ? ('student' as const) : ('counselor' as const), createdAt: m.created_at })),
    sent: rows<{ student_id: string; to_kind: string; kind: string; sent_at: string | null }>(sent).flatMap((m) => (m.sent_at && !BILLING.has(m.kind) ? [{ studentId: m.student_id, toKind: m.to_kind, sentAt: m.sent_at }] : [])),
    colleges: rows<{ id: string; student_id: string; created_at: string | null; deadline: string | null; status: string }>(colleges).map((c) => ({ id: c.id, studentId: c.student_id, ...(c.created_at ? { addedAt: c.created_at } : {}), ...(c.deadline ? { deadline: c.deadline } : {}), status: c.status })),
    listDrafts: rows<{ student_id: string; approved_at: string | null }>(drafts).map((d) => ({ studentId: d.student_id, ...(d.approved_at ? { approvedAt: d.approved_at } : {}) })),
    meetings: rows<{ id: string; student_id: string; date: string; status: string }>(meetings).map((m) => ({ id: m.id, studentId: m.student_id, date: m.date, status: m.status })),
    promises: rows<{ id: string; student_id: string; who: string; status: string; due: string | null; task_id: string | null; done_at: string | null; updated_at: string | null }>(promises).map((p) => ({ id: p.id, studentId: p.student_id, who: p.who, status: p.status, ...(p.due ? { due: p.due } : {}), ...(p.task_id ? { taskId: p.task_id } : {}), ...(p.done_at ? { doneAt: p.done_at } : {}), ...(p.updated_at ? { updatedAt: p.updated_at } : {}) })),
    profile: rows<{ student_id: string | null; actor: string; text: string; at: string }>(lines).flatMap((a) => {
      const fields = a.student_id ? profileFields(a.text) : undefined
      return fields && a.student_id ? [{ studentId: a.student_id, at: a.at, by: whoOfActor(a.actor), fields }] : []
    }),
  }
  return { records, unread }
}

/** The report for one student or the caseload over a window ending today, on the firm's days. */
export async function activityReport(ctx: AgentContext, options: { since: string; studentId?: string }): Promise<{ report: ActivityReport; unread: string[] } | { failed: { message?: string } }> {
  const zone = await firmZone(ctx.user, ctx.firmId)
  const today = ctx.today ?? dayIn(zone)
  const lookback = Math.max(LOOKBACK_DAYS, Math.round((Date.parse(today) - Date.parse(options.since)) / 86_400_000))
  const read = await readActivityRecords(ctx, addDay(today, -lookback), options.studentId)
  if ('failed' in read) return read
  const report = studentActivityReport(read.records, { since: options.since, today, dayOf: (at) => dayIn(zone || DEFAULT_TIME_ZONE, new Date(at)), lookbackDays: lookback, studentId: options.studentId })
  return { report, unread: read.unread }
}

export async function studentActivityTool(ctx: AgentContext, input: Record<string, unknown>): Promise<ToolResult> {
  const asked = typeof input.studentId === 'string' && input.studentId.trim() ? input.studentId.trim() : undefined
  if (asked && !UUID.test(asked)) return { ok: false, error: 'studentId must be a student id from find_students.' }
  if (ctx.studentId && asked && asked !== ctx.studentId) return { ok: false, error: 'This thread is for another student. Ask only about this student, or switch to the general thread.' }
  const studentId = asked ?? ctx.studentId ?? undefined
  const days = Math.min(60, Math.max(1, Math.round(Number(input.days) || 7)))
  const today = ctx.today ?? dayIn(await firmZone(ctx.user, ctx.firmId))
  const since = addDay(today, -days)
  const result = await activityReport(ctx, { since, studentId })
  if ('failed' in result) return readFailed('student_activity', result.failed)
  const { report, unread } = result
  if (studentId && !report.changed.length && !report.quiet.length && !(await knownStudent(ctx, studentId))) return { ok: false, error: 'Student not found.' }

  const changed = report.changed.slice(0, studentId ? 1 : CASELOAD_MAX).map((s) => ({
    studentId: s.studentId,
    student: s.name,
    summary: changesWords(s, 6),
    byStudent: s.byStudent,
    latest: s.at,
    items: s.items.map((i) => ({ kind: i.kind, who: i.who, count: i.count, latest: i.at, link: i.to, says: itemWords(i), ...(i.words ? { wordsAdded: i.words.added, wordsCut: i.words.cut } : {}) })),
  }))
  const quiet = report.quiet.slice(0, studentId ? 1 : CASELOAD_MAX).map((q) => ({ studentId: q.studentId, student: q.name, says: quietWords(q), daysQuiet: q.days ?? `over ${q.lookbackDays}`, waiting: q.waiting, link: q.to }))
  return {
    ok: true,
    data: {
      today: report.today,
      since: report.since,
      days,
      ...(studentId ? {} : { studentsChanged: report.changed.length, studentsQuiet: report.quiet.length }),
      changed,
      quiet,
      ...(studentId && !changed.length ? { note: `Nothing recorded for this student since ${report.since}.` } : {}),
      ...(unread.length ? { notRead: `These could not be read, so they are left out: ${unread.join(', ')}.` } : {}),
      rule: 'Counts, days and who, from the records. Say what changed in plain words; never guess what a student did beyond these items, and never say a student was seen or signed in: that is not recorded.',
    },
  }
}

async function knownStudent(ctx: AgentContext, studentId: string): Promise<boolean> {
  const { data } = await ctx.user.from('students').select('id').eq('firm_id', ctx.firmId).eq('id', studentId).maybeSingle()
  return Boolean(data)
}

/** Kinds the brief already lists by name (its own task lines) or knows (the last meeting). */
const BRIEF_HAS = new Set(['task_done', 'task_added', 'step_done', 'meeting_held'])

/**
 * For prepare_meeting_brief: what else changed for the student since the last
 * meeting (a day), in the same words as Today and the tool: files, essays,
 * comments, reviews, plans, stories, messages, colleges, promises, profile,
 * tasks gone late. Empty when nothing did or it cannot be read.
 */
export async function changesSinceMeeting(ctx: AgentContext, studentId: string, since: string): Promise<string[]> {
  try {
    const result = await activityReport(ctx, { since, studentId })
    if ('failed' in result) return []
    const s = result.report.changed[0]
    return s ? changesLines({ items: s.items.filter((i) => !BRIEF_HAS.has(i.kind)) }) : []
  } catch {
    return []
  }
}
