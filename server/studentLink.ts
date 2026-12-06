// Everything a student can read and change, whether they came by their secret
// link or with a student sign-in. A student is never a member of the firm, so
// no table is open to them; this path uses the service role, which bypasses
// row level security. That makes this file the security boundary for students:
//
//   * every query is filtered by the link's (or the account's) firm AND student,
//   * the page is built field by field from an allow-list (no parent details,
//     no counselor notes, no drafts, no transcripts, no other students),
//   * the only write is the database function student_link_write, which
//     touches one task the student owns and records it as done by the student.

import { createHash, randomUUID } from 'node:crypto'
import { linkIsExpired } from '../shared/dispatch.js'
import { STUDENT_FILES_PER_DAY, STUDENT_TOTAL_BYTES, STUDENT_UPLOAD_SECONDS, DOCUMENTS_BUCKET, uploadWindowClosed } from '../shared/files.js'
import type { StudentUpload, StudentUploadTicket, StudentWrite } from '../shared/student.js'
import { STUDENT_HOURS_LEFT, type StudentHoursLeft } from '../shared/studentApi.js'
import type { AppData, Attachment, CollegeApp, EssayFeedback, Meeting, Recap, StudentDocument, Task } from '../src/types.js'
import { FileError, checkDeclared, confirmUpload, firmHasRoom, removeAbandonedUploads, removeObjects, sortStudentDrop, uploadingRow } from './documentSorting.js'
import { serviceClient } from './supabase.js'
import { log } from './log.js'

/** The most rows of one kind a student's page is sent. */
const LIST_MAX = 500

export interface Link {
  firmId: string
  studentId: string
  /** The student_links row. Recorded on each file dropped through the link. */
  id?: string
}

/** Thrown for anything the student should simply be told did not work. */
export class StudentLinkError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

const pad = (value: number) => String(value).padStart(2, '0')
const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const daysFromNow = (days: number) => isoDate(new Date(Date.now() + days * 86_400_000))

/** SHA-256 of the link token. The raw token is never written down. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** The student a token opens, or undefined when it is unknown, revoked, expired, or the student is archived. Lookup is by hash only. */
export async function findLink(token: string): Promise<Link | undefined> {
  const { data, error } = await serviceClient()
    .from('student_links')
    .select('id, firm_id, student_id, expires_at')
    .eq('token_hash', hashToken(token))
    .is('revoked_at', null)
    .maybeSingle()
  if (error) throw new Error(`student link lookup failed: ${error.message}`)
  if (!data) return undefined
  if (linkIsExpired(data.expires_at)) return undefined
  // An archived student's link opens nothing, the same way an unknown one does.
  const student = await serviceClient().from('students').select('archived').eq('firm_id', data.firm_id).eq('id', data.student_id).maybeSingle()
  if (student.error) throw new Error(`student link lookup failed: ${student.error.message}`)
  if (!student.data || student.data.archived) return undefined
  return { firmId: data.firm_id, studentId: data.student_id, id: data.id }
}

/**
 * The student a sign-in opens. A student account gets exactly what the link
 * gets: the result is the same `Link` (firm and student, no link row), and
 * studentPage, studentWrite and the two upload steps below run on it unchanged.
 *
 * 'off' when a member has turned the sign-in off or the student is archived:
 * checked on every request, so turning it off takes effect on the next one.
 * undefined when this person has no student account at all (a counselor, or
 * someone who belongs to nothing).
 */
export async function findStudentAccount(userId: string): Promise<Link | 'off' | undefined> {
  const db = serviceClient()
  const { data, error } = await db.from('student_accounts').select('firm_id, student_id, disabled_at').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`student account lookup failed: ${error.message}`)
  if (!data) return undefined
  if (data.disabled_at) return 'off'
  const student = await db.from('students').select('archived').eq('firm_id', data.firm_id).eq('id', data.student_id).maybeSingle()
  if (student.error) throw new Error(`student account lookup failed: ${student.error.message}`)
  if (!student.data || student.data.archived) return 'off'
  return { firmId: data.firm_id, studentId: data.student_id }
}

/** student_hours_left() is not in src/lib/database.types.ts until `npm run db:types` runs after the billing migration. */
type HoursRpc = { rpc(fn: 'student_hours_left', args: { p_firm: string; p_student: string }): PromiseLike<{ data: unknown; error: { message: string } | null }> }

/**
 * The student's hours left, or undefined: only while the firm has "Students
 * see hours left" on and the student has an active package or retainer. The
 * database's answer is cut to the contract; anything else is left out.
 */
export async function studentHoursLeft(link: Link): Promise<StudentHoursLeft | undefined> {
  const { data, error } = await (serviceClient() as unknown as HoursRpc).rpc('student_hours_left', { p_firm: link.firmId, p_student: link.studentId })
  if (error) throw new Error(`student hours left read failed: ${error.message}`)
  const read = STUDENT_HOURS_LEFT.safeParse(data)
  return read.success ? read.data : undefined
}

/** Done tasks stay on the page this long. */
const RECENT_DAYS = 30

/**
 * The student's page, in the shape the app's store holds, so the same phone
 * view renders it. Lists a student never sees are empty.
 */
export async function studentPage(link: Link): Promise<AppData> {
  const db = serviceClient()
  const mine = <Q extends { eq: (column: string, value: string) => Q }>(query: Q) => query.eq('firm_id', link.firmId).eq('student_id', link.studentId)

  const [firm, owner, student, tasks, upcoming, recapped, colleges, essays] = await Promise.all([
    db.from('firms').select('name').eq('id', link.firmId).single(),
    db.from('firm_members').select('display_name').eq('firm_id', link.firmId).eq('role', 'owner').order('created_at').limit(1).maybeSingle(),
    db.from('students').select('id, first_name, grad_year, onboarded_on').eq('firm_id', link.firmId).eq('id', link.studentId).single(),
    mine(db.from('tasks').select('id, title, detail, category, owner, due_date, status, progress_note, completed_on, completed_by, created_on, attachments'))
      .or(`status.neq.done,completed_on.gte.${daysFromNow(-RECENT_DAYS)}`)
      .order('seq')
      .limit(LIST_MAX),
    // From yesterday (UTC), so a meeting later today is included in every time zone.
    mine(db.from('meetings').select('id, title, date, time, duration_min, location')).eq('status', 'scheduled').gte('date', daysFromNow(-1)).order('date').order('time').limit(5),
    mine(db.from('meetings').select('id, title, date, time, duration_min, recap')).eq('status', 'completed').eq('recap->>review', 'approved').order('date', { ascending: false }).limit(1),
    mine(db.from('colleges').select('id, name, plan, deadline, status, fit')).order('seq').limit(LIST_MAX),
    mine(db.from('documents').select('id, name, category, added_on, feedback')).eq('kind', 'essay').eq('feedback->>review', 'approved').order('seq', { ascending: false }).limit(LIST_MAX),
  ])
  for (const result of [firm, owner, student, tasks, upcoming, recapped, colleges, essays]) {
    if (result.error) throw new Error(`student page query failed: ${result.error.message}`)
  }

  const counselor = owner.data?.display_name ?? 'Your counselor'
  const s = student.data!

  const taskList: Task[] = tasks.data!.map((t) => {
    const own = t.owner === 'student'
    return {
      id: t.id,
      studentId: s.id,
      title: t.title,
      // Notes and attachments on other people's tasks are not the student's to read.
      detail: own ? (t.detail ?? undefined) : undefined,
      category: t.category as Task['category'],
      owner: t.owner as Task['owner'],
      dueDate: t.due_date,
      status: t.status as Task['status'],
      progressNote: own ? (t.progress_note ?? undefined) : undefined,
      completedOn: t.completed_on ?? undefined,
      completedBy: (t.completed_by ?? undefined) as Task['completedBy'],
      createdOn: t.created_on,
      source: 'counselor',
      attachments: own ? ((t.attachments ?? []) as unknown as Attachment[]) : [],
    }
  })

  const meetings: Meeting[] = [
    ...upcoming.data!.map((m): Meeting => ({ id: m.id, studentId: s.id, title: m.title, date: m.date, time: m.time, durationMin: m.duration_min, location: m.location ?? undefined, status: 'scheduled' })),
    ...recapped.data!.map((m): Meeting => {
      const recap = m.recap as unknown as Recap
      return {
        id: m.id,
        studentId: s.id,
        title: m.title,
        date: m.date,
        time: m.time,
        durationMin: m.duration_min,
        status: 'completed',
        recap: { summary: recap.summary, nextSteps: recap.nextSteps ?? [], review: 'approved' },
      }
    }),
  ]

  const documents: StudentDocument[] = essays.data!.map((d) => {
    const f = d.feedback as unknown as EssayFeedback
    return {
      id: d.id,
      studentId: s.id,
      name: d.name,
      kind: 'essay',
      category: d.category as StudentDocument['category'],
      addedOn: d.added_on,
      addedBy: 'counselor',
      feedback: { overall: f.overall, strengths: f.strengths ?? [], points: f.points ?? [], review: 'approved', generatedOn: f.generatedOn, source: f.source },
    }
  })

  return {
    firm: { name: firm.data!.name, weeklyTextDay: 0, sortFilesAutomatically: false, counselorName: counselor, counselorFirstName: counselor.trim().split(/\s+/)[0] || 'Your counselor' },
    students: [
      {
        id: s.id,
        firstName: s.first_name,
        lastName: '',
        gradYear: s.grad_year,
        school: '',
        city: '',
        tests: { aps: [] },
        majors: [],
        interests: [],
        activities: [],
        counselorNotes: '',
        onboardedOn: s.onboarded_on,
        parents: [],
        reportSettings: { schedule: 'manual', recipientIds: [] },
      },
    ],
    tasks: taskList,
    meetings,
    colleges: colleges.data!.map(
      (c): CollegeApp => ({ id: c.id, studentId: s.id, name: c.name, plan: (c.plan ?? undefined) as CollegeApp['plan'], deadline: c.deadline ?? undefined, status: c.status as CollegeApp['status'], fit: c.fit as CollegeApp['fit'] }),
    ),
    documents,
    reports: [],
    outbox: [],
    // What a parent or the student wrote back is the firm's to read, never the student page's.
    replies: [],
    reminderRules: [],
    activity: [],
    weeklyTexts: [],
    // Things to remember are the counselor's. No query in this file reads personal_notes.
    personalNotes: [],
    // Folders and draft college lists are the firm's. No query in this file reads them.
    documentTypes: [],
    collegeListDrafts: [],
    collegeListDraftItems: [],
    reminderSkips: [],
    agentProposals: [],
    // The firm's templates and its drafts are never sent to a student's page.
    templates: [],
    messageDrafts: [],
  }
}

/** The category an attached link is filed under. Mirrors attachToTask in src/store/store.ts. */
function categoryFor(task: { expects_document: string | null; category: string }): string {
  if (task.expects_document) return task.expects_document
  return task.category === 'financial' || task.category === 'testing' || task.category === 'recommendation' ? task.category : 'application'
}

/** One of the three writes, checked against the link's student. Mirrors the store's actions for actor 'student'. */
/** At most this many links and files on one task, and this many links a student adds through the page in a day. */
export const STUDENT_LINKS_PER_TASK = 20
export const STUDENT_LINKS_PER_DAY = 30

export async function studentWrite(link: Link, write: StudentWrite): Promise<void> {
  const db = serviceClient()
  const [task, student] = await Promise.all([
    db
      .from('tasks')
      .select('id, title, status, category, completed_on, completed_by, expects_document, attachments')
      .eq('id', write.taskId)
      .eq('firm_id', link.firmId)
      .eq('student_id', link.studentId)
      .eq('owner', 'student')
      .maybeSingle(),
    db.from('students').select('first_name').eq('firm_id', link.firmId).eq('id', link.studentId).single(),
  ])
  if (task.error || student.error) throw new Error(`student write lookup failed: ${(task.error ?? student.error)!.message}`)
  if (!task.data) throw new StudentLinkError('That task is not on your list any more. Refresh the page.', 404)

  const t = task.data
  const who = student.data.first_name
  // The student's own calendar date, as long as it is plausible.
  const today = [daysFromNow(-1), daysFromNow(0), daysFromNow(1)].includes(write.today) ? write.today : daysFromNow(0)

  let patch: Record<string, unknown>
  let activity: string
  let document: Record<string, unknown> | null = null

  if (write.action === 'progress') {
    const status = write.status ?? t.status
    const done = status === 'done'
    patch = { status, completed_on: done ? (t.completed_on ?? today) : null, completed_by: done ? (t.completed_by ?? 'student') : null }
    if (write.progressNote !== undefined) patch.progress_note = write.progressNote
    activity = `${who} updated “${t.title}”`
    if (status !== t.status) {
      activity = done ? `${who} marked “${t.title}” done` : status === 'in_progress' ? `${who} started “${t.title}”` : `${who} reopened “${t.title}”`
    } else if (write.progressNote) {
      activity += `: ${write.progressNote}`
    }
  } else {
    const before = (t.attachments ?? []) as unknown as Attachment[]
    if (before.length >= STUDENT_LINKS_PER_TASK) throw new StudentLinkError(`This task already has ${STUDENT_LINKS_PER_TASK} links and files, which is the limit. Send the rest to your counselor.`, 429)
    // Links the student added through the page in the last day, across every task.
    const lately = await db
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('firm_id', link.firmId)
      .eq('student_id', link.studentId)
      .eq('added_by', 'student')
      .not('url', 'is', null)
      .gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
    if (lately.error) throw new Error(`student link count failed: ${lately.error.message}`)
    if ((lately.count ?? 0) >= STUDENT_LINKS_PER_DAY) throw new StudentLinkError(`You have added ${STUDENT_LINKS_PER_DAY} links today, which is the limit. Add the rest tomorrow, or send them to your counselor.`, 429)
    const attachments = [...before, { id: randomUUID(), kind: 'link', name: write.name, url: write.url, addedOn: today, addedBy: 'student' } satisfies Attachment]
    patch = { status: t.status === 'todo' ? 'in_progress' : t.status, attachments }
    activity = `${who} linked “${write.name}” on “${t.title}”`
    document = { name: write.name, url: write.url, category: categoryFor(t) }
  }

  const { error } = await db.rpc('student_link_write', {
    p_firm: link.firmId,
    p_student: link.studentId,
    p_task: t.id,
    p_patch: patch as never,
    p_activity: activity,
    p_document: document as never,
  })
  if (error) throw new Error(`student write failed: ${error.message}`)
}

// ── Adding a file ───────────────────────────────────────────────────────────
// The link can add files and nothing else: no query here lists, opens or
// downloads one, and studentPage() above returns no stored file.

const asLinkError = (error: unknown): never => {
  throw error instanceof FileError ? new StudentLinkError(error.message, error.status) : error
}

/**
 * Step 1. Checks the declared size and type and the link's limits, creates the
 * documents row (file_status 'uploading') and returns a one-time signed upload
 * token for that row's exact path. Uploads this student started more than
 * STUDENT_UPLOAD_SECONDS ago and never finished are removed first, with their objects.
 */
export async function startStudentUpload(link: Link, upload: Extract<StudentUpload, { action: 'start_upload' }>): Promise<StudentUploadTicket> {
  const db = serviceClient()
  const declared = (() => {
    try {
      return checkDeclared(upload.filename, upload.size, upload.type)
    } catch (error) {
      return asLinkError(error)
    }
  })()
  await removeAbandonedUploads(db, link.firmId, link.studentId, STUDENT_UPLOAD_SECONDS * 1000)

  const existing = await db.from('documents').select('size_bytes, created_at, uploaded_by_kind').eq('firm_id', link.firmId).eq('student_id', link.studentId).not('storage_path', 'is', null)
  if (existing.error) throw new Error(`student upload lookup failed: ${existing.error.message}`)
  const dayAgo = Date.now() - 86_400_000
  const today = existing.data.filter((d) => d.uploaded_by_kind === 'student_link' && new Date(d.created_at).getTime() > dayAgo).length
  if (today >= STUDENT_FILES_PER_DAY) throw new StudentLinkError(`You have added ${STUDENT_FILES_PER_DAY} files today, which is the limit. Add the rest tomorrow, or send them to your counselor.`, 429)
  const stored = existing.data.reduce((sum, d) => sum + (d.size_bytes ?? 0), 0)
  if (stored + declared.size > STUDENT_TOTAL_BYTES) throw new StudentLinkError('There is no room left for more files. Ask your counselor to make space.', 413)
  // The firm's own total too (FIRM_STORAGE_BYTES), counted across every student.
  if (!(await firmHasRoom(db, link.firmId, declared.size))) throw new StudentLinkError('There is no room left for more files. Ask your counselor to make space.', 413)

  const day = [daysFromNow(-1), daysFromNow(0), daysFromNow(1)].includes(upload.today) ? upload.today : daysFromNow(0)
  // The cap above is per student. Which link the file came through is recorded for the counselor to see.
  const row = { ...uploadingRow({ firmId: link.firmId, studentId: link.studentId, ...declared, by: 'student_link', today: day }), student_link_id: link.id ?? null }
  const made = await db.from('documents').insert(row)
  // The database holds the same limits under a lock, so uploads started at once cannot pass them together.
  if (made.error?.code === 'PL429') throw new StudentLinkError(`You have added ${STUDENT_FILES_PER_DAY} files today, which is the limit. Add the rest tomorrow, or send them to your counselor.`, 429)
  if (made.error?.code === 'PL413') throw new StudentLinkError('There is no room left for more files. Ask your counselor to make space.', 413)
  if (made.error) throw new Error(`student upload row failed: ${made.error.message}`)
  // Supabase Storage takes no expiry for an upload URL; it lasts the project's fixed time. finishStudentUpload enforces STUDENT_UPLOAD_SECONDS.
  const signed = await db.storage.from(DOCUMENTS_BUCKET).createSignedUploadUrl(row.storage_path)
  if (signed.error || !signed.data?.token) {
    await db.from('documents').delete().eq('id', row.id).eq('firm_id', link.firmId)
    throw new Error(`student upload URL failed: ${signed.error?.message ?? 'no token'}`)
  }
  return { documentId: row.id, path: row.storage_path, token: signed.data.token }
}

/**
 * Step 2. Confirms the object exists, checks its real size and its real type
 * from its first bytes, and records its hash; a file that fails is removed with
 * its row. Then writes the 'uploaded' event and an activity entry as done by
 * the student, and returns at once. `sort` files the document; the caller runs
 * it after the response, so the student never waits on the model.
 */
export async function finishStudentUpload(link: Link, documentId: string): Promise<{ name: string; sort: () => Promise<void> }> {
  const db = serviceClient()
  const found = await db.from('documents').select('*').eq('id', documentId).eq('firm_id', link.firmId).eq('student_id', link.studentId).eq('uploaded_by_kind', 'student_link').eq('file_status', 'uploading').maybeSingle()
  if (found.error) throw new Error(`student upload lookup failed: ${found.error.message}`)
  const row = found.data
  if (!row) throw new StudentLinkError('That upload was not found. Add the file again.', 404)
  if (uploadWindowClosed(row.created_at)) {
    await removeObjects(db, [row.storage_path!]).catch(() => undefined)
    await db.from('documents').delete().eq('id', row.id).eq('firm_id', link.firmId)
    throw new StudentLinkError('That upload took too long. Add the file again.', 410)
  }

  const { bytes, hash } = await confirmUpload(db, row).catch(asLinkError)
  const saved = await db.from('documents').update({ size_bytes: bytes.length, content_hash: hash, file_status: 'sorting' }).eq('id', row.id).eq('file_status', 'uploading')
  if (saved.error) throw new Error(`student upload save failed: ${saved.error.message}`)

  const student = await db.from('students').select('first_name').eq('firm_id', link.firmId).eq('id', link.studentId).single()
  // The activity line names no file: activity is readable by the whole firm, and the file may be sorted where only the owner can open it.
  const [event, activity] = await Promise.all([
    db.from('document_events').insert({ firm_id: link.firmId, document_id: row.id, actor_kind: 'student_link', action: 'uploaded', detail: { by: 'student_link' } }),
    db.from('activity').insert({ firm_id: link.firmId, student_id: link.studentId, at: new Date().toISOString(), actor: 'student', text: `${student.data?.first_name ?? 'The student'} added a file` }),
  ])
  if (event.error ?? activity.error) log.error('student upload log not written', {}, event.error ?? activity.error)

  return { name: row.original_filename ?? row.name, sort: () => sortStudentDrop(link.firmId, row.id, bytes) }
}
