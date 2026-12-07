// "Download my data": the firm's records as spreadsheet files. Pure: the data
// the page has already loaded goes in, a list of named CSV texts comes out.
// Nothing is fetched, and nothing is here that the counselor cannot already
// read in the app: no ids, no sign-in links, nothing from Google. A message
// body is as stored, so a student's or a parent's invoice link appears only as
// its placeholder ({{student_link}}, {{invoice_link}}): the dispatcher fills
// those in the copy it sends and never in the row.
//
// students.csv is written with the headers Import students matches by itself,
// with up to two parents on the student's row, so the file can be imported
// into another firm (or this one, where every row reads "Already here").

import { INVOICE_STATUS_LABEL, KIND_LABEL, PAYMENT_METHOD_LABEL, invoiceOwed, invoicePaid, invoiceTotal, serviceName, type BillingOverview, type EntrySource, type EntryState, type LowLevel } from '../../shared/billing'
import type { EssayComment, EssayVersion, StudentMessage } from '../../shared/essays'
import type { MeetingAgreements, MeetingTranscript } from '../../shared/transcripts'
import { promiseState, type MeetingPromise, type PromiseLinkKind, type PromiseState, type PromiseWho } from '../../shared/meetingPromises'
import type { AppData, Channel, Meeting, OwnerType, Parent, Student, StudentDocument, Task } from '../types'
import { kindLabelOf } from './conversations.js'
import { csvCell } from './csv.js'
import { fullName } from './derive.js'
import { LANGUAGE_LABEL } from './importStudents.js'
import { CHANNEL_LABEL } from './language.js'

export interface ExportFile {
  name: string
  text: string
}

/**
 * One cell of a downloaded file. A value that opens with =, +, - or @ would be
 * run as a formula by a spreadsheet, and so can one that opens with a tab or a
 * carriage return before such a sign, which some spreadsheets skip. Each is
 * written after a tab, in quotes: the spreadsheet shows it as text, and Import
 * students (which trims a cell's ends) reads the value back.
 */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `"\t${value.replaceAll('"', '""')}"` : csvCell(value)
}

/** A whole file: a byte order mark so Excel reads Chinese, then CRLF rows. */
export function exportCsv(header: readonly string[], rows: readonly (readonly (string | number | undefined)[])[]): string {
  const line = (cells: readonly (string | number | undefined)[]) => cells.map((cell) => safeCell(cell === undefined ? '' : String(cell))).join(',')
  return '\ufeff' + [header, ...rows].map(line).join('\r\n') + '\r\n'
}

const PARENT_COLUMNS = ['name', 'relationship', 'email', 'phone', 'language', 'WeChat ID', 'LINE ID'] as const

export const STUDENT_HEADERS: string[] = [
  'First name',
  'Last name',
  'Name in Chinese',
  'Graduation year',
  'School',
  'City',
  'Email',
  'Phone',
  'Language',
  'GPA',
  'Weighted GPA',
  'SAT',
  'ACT',
  'Intended majors',
  'Counselor notes',
  ...[1, 2].flatMap((slot) => PARENT_COLUMNS.map((column) => `Parent ${slot} ${column}`)),
  'Archived',
]

/** The main contact first, then the others in the order they were added: the import makes the first parent the main one. */
export const parentsInOrder = (student: Student): Parent[] => [...student.parents.filter((p) => p.isPrimary), ...student.parents.filter((p) => !p.isPrimary)]

const parentCells = (parent: Parent | undefined) =>
  parent ? [parent.name, parent.relationship, parent.email, parent.phone, LANGUAGE_LABEL[parent.language], parent.wechatId, parent.lineId] : PARENT_COLUMNS.map(() => '')

const OWNER: Record<OwnerType, string> = { student: 'Student', parent: 'Parent', counselor: 'Counselor' }
const TASK_STATUS: Record<Task['status'], string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' }
const words = (value: string) => value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
const channel = (value: Channel) => CHANNEL_LABEL[value]
const lines = (items: readonly string[] | undefined) => (items ?? []).join('\n')

/** The meeting's approved record in three short lists, as one cell. Empty until the counselor approved it. */
function record(meeting: Meeting): string {
  const ai = meeting.ai
  if (!ai || ai.notesReview !== 'approved') return ''
  const part = (title: string, items: readonly string[]) => (items.length > 0 ? `${title}\n${items.map((item) => `- ${item}`).join('\n')}` : '')
  return [part('Decided', ai.decided), part('Progress', ai.progress), part('Watch', ai.watch)].filter(Boolean).join('\n\n')
}

/** The six files, in a fixed order. An empty firm gives six files of headers only. */
export function exportFiles(data: AppData): ExportFile[] {
  const students = [...data.students].sort((a, b) => fullName(a).localeCompare(fullName(b)))
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const nameOf = (studentId: string) => {
    const student = byId.get(studentId)
    return student ? fullName(student) : ''
  }
  const byStudent = <T extends { studentId: string }>(rows: readonly T[], then: (a: T, b: T) => number) =>
    [...rows].filter((row) => byId.has(row.studentId)).sort((a, b) => nameOf(a.studentId).localeCompare(nameOf(b.studentId)) || then(a, b))

  const studentRows = students.map((s) => {
    const [first, second] = parentsInOrder(s)
    return [
      s.firstName,
      s.lastName,
      s.localName,
      s.gradYear,
      s.school,
      s.city,
      s.email,
      s.phone,
      LANGUAGE_LABEL[s.language ?? 'en'],
      s.gpa,
      s.gpaWeighted,
      s.tests.sat,
      s.tests.act,
      s.majors.join('; '),
      s.counselorNotes,
      ...parentCells(first),
      ...parentCells(second),
      s.archived ? 'Yes' : '',
    ]
  })

  const parentRows = students.flatMap((s) =>
    parentsInOrder(s).map((p) => [fullName(s), p.name, p.localName, p.relationship, p.isPrimary ? 'Yes' : '', LANGUAGE_LABEL[p.language], channel(p.channel), p.email, p.phone, p.wechatId, p.lineId, p.note]),
  )

  const taskRows = byStudent(data.tasks, (a, b) => a.dueDate.localeCompare(b.dueDate)).map((t) => {
    const student = byId.get(t.studentId)
    const parent = t.owner === 'parent' ? student?.parents.find((p) => p.id === t.ownerParentId) : undefined
    return [nameOf(t.studentId), t.title, t.detail, words(t.category), parent ? `Parent (${parent.name})` : OWNER[t.owner], t.dueDate, TASK_STATUS[t.status], t.completedOn, t.progressNote, t.createdOn]
  })

  const meetingRows = byStudent(data.meetings, (a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).map((m) => {
    const recap = m.recap?.review === 'approved' ? m.recap : undefined
    return [nameOf(m.studentId), m.title, m.date, m.time, m.durationMin, m.location, m.status === 'completed' ? 'Held' : 'Scheduled', m.transcript, record(m), recap?.summary, lines(recap?.nextSteps)]
  })

  const collegeRows = byStudent(data.colleges, (a, b) => a.name.localeCompare(b.name)).map((c) => [nameOf(c.studentId), c.name, c.plan, c.deadline, words(c.status), c.fit, c.note])

  const messageRows = data.outbox
    .filter((m) => m.status === 'sent')
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    .map((m) => [m.sentAt, nameOf(m.studentId), m.toName, m.toKind === 'parent' ? 'Parent' : 'Student', channel(m.channel), LANGUAGE_LABEL[m.language], kindLabelOf(m), m.body, m.bodyEn])

  return [
    { name: 'students.csv', text: exportCsv(STUDENT_HEADERS, studentRows) },
    { name: 'parents.csv', text: exportCsv(['Student', 'Name', 'Name in their own script', 'Relationship', 'Main contact', 'Language', 'Channel', 'Email', 'Phone', 'WeChat ID', 'LINE ID', 'Note'], parentRows) },
    { name: 'tasks.csv', text: exportCsv(['Student', 'Task', 'Detail', 'Category', 'Owner', 'Due', 'Status', 'Completed on', 'Progress note', 'Created on'], taskRows) },
    { name: 'meetings.csv', text: exportCsv(['Student', 'Title', 'Date', 'Time', 'Minutes', 'Place', 'Status', 'Notes', 'Approved record', 'Approved recap', 'Recap next steps'], meetingRows) },
    { name: 'colleges.csv', text: exportCsv(['Student', 'College', 'Plan', 'Deadline', 'Status', 'Fit', 'Note'], collegeRows) },
    { name: 'sent-messages.csv', text: exportCsv(['Sent', 'Student', 'To', 'Recipient', 'Channel', 'Language', 'Kind', 'Message', 'English version'], messageRows) },
  ]
}

/** "platinum-alder-vine-college-counseling-2026-12-03.zip". */
export function exportFileName(firmName: string, today: string): string {
  const slug = firmName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return `platinum-${slug || 'firm'}-${today}.zip`
}

// ── Everything else the firm has stored ─────────────────────────────────────
//
// The six files above are the ones Import students reads back. These are the
// rest of what the firm keeps, so "Download my data" holds all of it: every
// message in whatever state, replies, Activity, parent reports, the list of
// files, things to remember, consents and the stop list, for an owner the
// firm's billing, and the signed-in member's own profile (never another
// member's). Stored files themselves are
// fetched by the page and added under files/ (see storedFilesForExport).

export interface ExportExtras {
  /** Consent to texts, as the server stores it. Absent when the tables are not there yet. */
  consents?: readonly { student_id: string; contact_kind: string; parent_id: string | null; agreed_by: string; agreed_on: string; wording_version: string; recorded_at: string; withdrawn_at: string | null }[]
  stops?: readonly { channel: string; value: string; added_at: string }[]
  /** The signed-in member's own profile: what they typed and what was counted. */
  profile?: { stated: unknown; learned: unknown }
  /** Essay versions, comments on them, and messages between students and the firm. Absent when they could not be read. */
  essays?: { versions: readonly EssayVersion[]; comments: readonly EssayComment[]; messages: readonly StudentMessage[] }
  /**
   * The billing overview the database answered for the signed-in member. Written
   * only when it is an owner's: a counselor's download carries no billing at
   * all, so no rate, price, amount, invoice or payment. `wholeFirm` false (one
   * student's download) leaves out the firm's settings, services, rates and plans
   * it sells, and keeps that student's plans, hours and invoices.
   */
  billing?: { overview: BillingOverview; wholeFirm: boolean }
  /** Meeting transcripts, as text. Never audio. Absent when they could not be read. */
  transcripts?: readonly MeetingTranscript[]
  /** "What was agreed" in each meeting, from its transcript. Absent when it could not be read. */
  agreements?: readonly MeetingAgreements[]
  /** Promises from what was agreed, with the day their state is shown for. Absent when they could not be read. */
  promises?: { list: readonly MeetingPromise[]; today: string }
}

const TRANSCRIPT_SOURCE: Record<MeetingTranscript['source'], string> = {
  recorder: 'Recorded in Platinum',
  upload_audio: 'Uploaded recording',
  upload_text: 'Uploaded transcript',
  zoom_cloud: 'Zoom cloud recording',
  meet_drive: 'Google Meet recording',
  paste: 'Pasted',
}
const TRANSCRIPT_STATE: Record<MeetingTranscript['status'], string> = {
  recording: 'Recording',
  uploading: 'Uploading',
  transcribing: 'Transcribing',
  ready: 'Ready',
  failed: 'Failed',
  cancelled: 'Cancelled',
  replaced: 'Replaced by a newer transcript',
}
export const TRANSCRIPT_HEADERS = ['Created', 'Student', 'Meeting', 'Meeting date', 'Source', 'Heard', 'Language', 'State', 'Ready', 'By', 'Text']

/** transcripts.csv: every transcript of these students, its text with the times when it has them. Never audio. */
export function transcriptFiles(data: Pick<AppData, 'students' | 'meetings' | 'firm'>, transcripts: readonly MeetingTranscript[]): ExportFile[] {
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const meetings = new Map(data.meetings.map((m) => [m.id, m]))
  const members = data.firm.members
  const member = (id: string | undefined) => (!members ? 'A counselor' : (id && members[id]) || 'Former counselor')
  const clock = (seconds: number) => {
    const whole = Math.floor(seconds)
    const h = Math.floor(whole / 3600)
    const m = Math.floor((whole % 3600) / 60)
    const s = whole % 60
    return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
  }
  const text = (t: MeetingTranscript) =>
    t.segments.length ? t.segments.map((g) => `[${clock(g.start)}] ${g.speaker ? `${g.speaker}: ` : ''}${g.text}`).join('\n') : (t.body ?? '')
  const rows = transcripts
    .filter((t) => byId.has(t.studentId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((t) => {
      const student = byId.get(t.studentId)
      const meeting = meetings.get(t.meetingId)
      const heard = t.capture === 'mic' ? 'Counselor’s side only' : t.capture === 'mic_and_tab' ? 'Microphone and the call' : ''
      return [t.createdAt, student ? fullName(student) : '', meeting?.title ?? '', meeting?.date ?? '', TRANSCRIPT_SOURCE[t.source], heard, t.language ?? '', TRANSCRIPT_STATE[t.status], t.readyAt ?? '', member(t.createdBy), text(t)]
    })
  return [{ name: 'transcripts.csv', text: exportCsv(TRANSCRIPT_HEADERS, rows) }]
}

const AGREEMENT_WHO_WORD: Record<MeetingAgreements['items'][number]['who'], string> = { student: 'Student', parent: 'Parent', counselor: 'Counselor', other: 'Someone else' }
export const AGREEMENT_HEADERS = ['Student', 'Meeting', 'Meeting date', 'Who', 'Name', 'What', 'Due', 'Decided or open', 'Time', 'Quote']

/** agreements.csv: "what was agreed" in each meeting, one row a line, in meeting order then by time. Never the transcript's text. */
export function agreementFiles(data: Pick<AppData, 'students' | 'meetings'>, agreements: readonly MeetingAgreements[]): ExportFile[] {
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const meetings = new Map(data.meetings.map((m) => [m.id, m]))
  const clock = (seconds: number) => {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = seconds % 60
    return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
  }
  const rows = agreements
    .filter((a) => byId.has(a.studentId))
    .map((a) => ({ a, meeting: meetings.get(a.meetingId) }))
    .sort((x, y) => (x.meeting?.date ?? '').localeCompare(y.meeting?.date ?? ''))
    .flatMap(({ a, meeting }) => {
      const student = byId.get(a.studentId)
      return [...a.items]
        .sort((x, y) => (x.at_seconds ?? Infinity) - (y.at_seconds ?? Infinity))
        .map((item) => [student ? fullName(student) : '', meeting?.title ?? '', meeting?.date ?? '', AGREEMENT_WHO_WORD[item.who], item.name ?? '', item.what, item.due ?? '', item.decided ? 'Decided' : 'Still open', item.at_seconds == null ? '' : clock(item.at_seconds), item.quote])
    })
  return [{ name: 'agreements.csv', text: exportCsv(AGREEMENT_HEADERS, rows) }]
}

const PROMISE_WHO_WORD: Record<PromiseWho, string> = { student: 'Student', parent: 'Parent', counselor: 'Counselor', other: 'Someone else' }
const PROMISE_STATE_WORD: Record<PromiseState, string> = { open: 'Open', overdue: 'Overdue', done: 'Done', dropped: 'Dropped' }
const PROMISE_LINK_WORD: Record<PromiseLinkKind, string> = { auto: 'Automatic', confirmed: 'Suggested, confirmed', manual: 'By hand' }
export const PROMISE_HEADERS = ['Student', 'Meeting', 'Meeting date', 'Who', 'Name', 'What', 'Due', 'Shown as', 'Dropped reason', 'Linked task', 'Link', 'Done at', 'Created']

/**
 * promises.csv: each promise from what was agreed, in meeting order then by
 * time, with what it is shown as on `today` (a linked promise follows its
 * task; overdue is computed). Counselors' records, like agreements.csv.
 */
export function promiseFiles(data: Pick<AppData, 'students' | 'meetings' | 'tasks'>, promises: readonly MeetingPromise[], today: string): ExportFile[] {
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const meetings = new Map(data.meetings.map((m) => [m.id, m]))
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  const rows = promises
    .filter((p) => byId.has(p.studentId))
    .map((p) => ({ p, meeting: meetings.get(p.meetingId) }))
    .sort((x, y) => (x.meeting?.date ?? '').localeCompare(y.meeting?.date ?? '') || (x.p.agreementIndex ?? Infinity) - (y.p.agreementIndex ?? Infinity) || x.p.createdAt.localeCompare(y.p.createdAt))
    .map(({ p, meeting }) => {
      const student = byId.get(p.studentId)
      const task = p.taskId ? tasks.get(p.taskId) : undefined
      const parent = p.parentId ? student?.parents.find((x) => x.id === p.parentId)?.name : undefined
      return [student ? fullName(student) : '', meeting?.title ?? '', meeting?.date ?? '', PROMISE_WHO_WORD[p.who], parent ?? p.name ?? '', p.what, p.due ?? '', PROMISE_STATE_WORD[promiseState(p, task, today)], p.droppedReason ?? '', task?.title ?? '', p.linkKind ? PROMISE_LINK_WORD[p.linkKind] : '', p.doneAt ?? '', p.createdAt]
    })
  return [{ name: 'promises.csv', text: exportCsv(PROMISE_HEADERS, rows) }]
}

const VERSION_SOURCE: Record<EssayVersion['source'], string> = { counselor: 'Counselor', import: 'Imported', student: 'Student', google: 'Google Doc' }
const COMMENT_KIND: Record<EssayComment['kind'], string> = { counselor: 'Counselor', ai: 'AI', student: 'Student' }

/** The three essay files. Names, never ids: the essay by its name, a member by their name. */
export function essayFiles(data: Pick<AppData, 'students' | 'documents' | 'firm'>, essays: NonNullable<ExportExtras['essays']>): ExportFile[] {
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const nameOf = (studentId: string) => {
    const student = byId.get(studentId)
    return student ? fullName(student) : ''
  }
  const essayName = new Map(data.documents.map((d) => [d.id, d.name]))
  // A member who has left the firm keeps their words, under "Former counselor"; "A counselor" when the firm's list could not be read.
  const members = data.firm.members
  const member = (id: string | undefined) => (!members ? 'A counselor' : (id && members[id]) || 'Former counselor')
  const mine = <T extends { studentId: string }>(rows: readonly T[]) => rows.filter((r) => byId.has(r.studentId))
  const numbers = new Map<string, number>()
  const perEssay = new Map<string, number>()
  for (const v of [...essays.versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const n = (perEssay.get(v.documentId) ?? 0) + 1
    perEssay.set(v.documentId, n)
    numbers.set(v.id, n)
  }
  const versions = mine(essays.versions)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((v) => [v.createdAt, nameOf(v.studentId), essayName.get(v.documentId) ?? '', numbers.get(v.id), VERSION_SOURCE[v.source], v.source === 'student' ? nameOf(v.studentId) : member(v.authorUser), v.wordCount, v.body])
  const comments = mine(essays.comments)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => [c.createdAt, nameOf(c.studentId), essayName.get(c.documentId) ?? '', numbers.get(c.versionId), COMMENT_KIND[c.kind], c.kind === 'student' ? nameOf(c.studentId) : c.kind === 'ai' ? 'AI' : member(c.authorUser), c.quote, c.body, c.resolvedAt ?? ''])
  const messages = mine(essays.messages)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => [m.createdAt, nameOf(m.studentId), m.authorKind === 'student' ? 'Student' : 'Counselor', m.authorKind === 'student' ? nameOf(m.studentId) : member(m.authorUser), m.body, m.readByStudentAt ?? '', m.readByFirmAt ?? ''])
  return [
    { name: 'essay-versions.csv', text: exportCsv(ESSAY_VERSION_HEADERS, versions) },
    { name: 'essay-comments.csv', text: exportCsv(ESSAY_COMMENT_HEADERS, comments) },
    { name: 'student-messages.csv', text: exportCsv(STUDENT_MESSAGE_HEADERS, messages) },
  ]
}

export const ESSAY_VERSION_HEADERS = ['Saved', 'Student', 'Essay', 'Version', 'Source', 'By', 'Words', 'Text']
export const ESSAY_COMMENT_HEADERS = ['Written', 'Student', 'Essay', 'On version', 'Kind', 'By', 'Quoted words', 'Comment', 'Resolved']
export const STUDENT_MESSAGE_HEADERS = ['Sent', 'Student', 'From', 'By', 'Message', 'Read by the student', 'Read by the firm']

const dollars = (cents: number | undefined) => (cents === undefined ? '' : (cents / 100).toFixed(2))
const yesNo = (value: boolean) => (value ? 'Yes' : 'No')
const ENTRY_STATE: Record<EntryState, string> = { to_confirm: 'To confirm', confirmed: 'Confirmed', skipped: 'Skipped', invoiced: 'Invoiced' }
const ENTRY_SOURCE: Record<EntrySource, string> = { meeting: 'Meeting', calendar: 'Google Calendar', manual: 'Logged' }
const LOW_LEVEL: Record<LowLevel, string> = { '2h': '2 hours left', '3h': '3 hours left', '20pct': '20% left' }
const ROUND_TO: Record<number, string> = { 1: 'The minute', 5: '5 minutes', 15: '15 minutes' }
const TERMS: Record<number, string> = { 0: 'On receipt', 14: '14 days after the invoice', 30: '30 days after the invoice' }
const IDLE: Record<number, string> = { 15: '15 minutes', 30: '30 minutes', 60: '1 hour', 150: '2½ hours', 240: '4 hours' }
const SESSION: Record<number, string> = { 12: '12 hours', 24: '24 hours', 168: '7 days' }

/**
 * The firm's billing, for an owner's download only: an overview that is not
 * an owner's gives no file. Names, never ids; an entry's note is kept (this
 * is the firm's own record); the parent's invoice links are never here: the
 * overview does not carry them, and the invoice emails in messages.csv hold
 * only the {{invoice_link}} placeholder. Amounts are dollars with two decimals.
 */
export function billingFiles(data: Pick<AppData, 'students' | 'firm'>, overview: BillingOverview, wholeFirm: boolean): ExportFile[] {
  if (overview.role !== 'owner') return []
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const nameOf = (studentId: string) => {
    const student = byId.get(studentId)
    return student ? fullName(student) : ''
  }
  const parentName = (studentId: string, parentId: string | undefined) => (parentId ? (byId.get(studentId)?.parents.find((p) => p.id === parentId)?.name ?? '') : '')
  const members = data.firm.members
  const member = (id: string) => (!members ? 'A counselor' : members[id] || 'Former counselor')
  const service = (id: string) => serviceName(id, overview.services)
  const byStudent = <T extends { studentId: string }>(rows: readonly T[], then: (a: T, b: T) => number) =>
    [...rows].filter((row) => byId.has(row.studentId)).sort((a, b) => nameOf(a.studentId).localeCompare(nameOf(b.studentId)) || then(a, b))

  const plans = byStudent(overview.plans, (a, b) => a.periodStart.localeCompare(b.periodStart)).map((p) => [
    nameOf(p.studentId),
    p.name,
    KIND_LABEL[p.kind],
    p.includedMinutes,
    p.periodStart,
    p.expiresOn,
    parentName(p.studentId, p.payerParentId),
    yesNo(p.active),
    dollars(p.priceCents),
    dollars(p.rateCents),
    (p.payments ?? []).map((pay) => `${pay.due}: ${dollars(pay.cents)}`).join('\n'),
  ])

  const entries = byStudent(overview.entries, (a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.createdAt.localeCompare(b.createdAt)).map((e) => [
    nameOf(e.studentId),
    e.date,
    e.startTime,
    member(e.counselorId),
    service(e.serviceId),
    e.minutes,
    yesNo(e.billable),
    ENTRY_STATE[e.state],
    ENTRY_SOURCE[e.source],
    e.invoiceNumber,
    dollars(e.rateCents),
    e.note,
  ])

  const invoices = byStudent(overview.invoices ?? [], (a, b) => (a.issuedOn ?? a.createdAt).localeCompare(b.issuedOn ?? b.createdAt))
  const numberOf = (i: (typeof invoices)[number]) => i.number ?? 'Draft'
  const invoiceRows = invoices.map((i) => [numberOf(i), nameOf(i.studentId), i.payerName, i.about, i.issuedOn, i.dueOn, INVOICE_STATUS_LABEL[i.status], dollars(invoiceTotal(i)), dollars(invoicePaid(i)), dollars(i.status === 'void' ? 0 : invoiceOwed(i))])
  const lineRows = invoices.flatMap((i) => i.lines.map((l) => [numberOf(i), nameOf(i.studentId), l.label, l.detail, dollars(l.cents)]))
  const paymentRows = invoices.flatMap((i) => [...i.payments].sort((a, b) => a.paidOn.localeCompare(b.paidOn)).map((p) => [numberOf(i), nameOf(i.studentId), p.paidOn, dollars(p.cents), PAYMENT_METHOD_LABEL[p.method]]))

  const theirs: ExportFile[] = [
    { name: 'student-plans.csv', text: exportCsv(BILLING_PLAN_HEADERS, plans) },
    { name: 'time-entries.csv', text: exportCsv(TIME_ENTRY_HEADERS, entries) },
    { name: 'invoices.csv', text: exportCsv(INVOICE_HEADERS, invoiceRows) },
    { name: 'invoice-lines.csv', text: exportCsv(['Invoice', 'Student', 'Line', 'Detail', 'Amount ($)'], lineRows) },
    { name: 'invoice-payments.csv', text: exportCsv(['Invoice', 'Student', 'Paid on', 'Amount ($)', 'How'], paymentRows) },
  ]
  if (!wholeFirm) return theirs

  const s = overview.settings
  const settings: [string, string | number][] = [
    ['Meetings become hours', yesNo(s.fromMeetings)],
    ['Suggest from Google Calendar', yesNo(s.fromCalendar)],
    ['Round time to', ROUND_TO[s.roundStep] ?? `${s.roundStep} minutes`],
    ['Warn when a package has', LOW_LEVEL[s.lowLevel]],
    ['When a package runs out', s.whenOut === 'bill' ? 'Bill extra hours at the hourly rate' : 'Track them and bill nothing until renewed'],
    ['Payment is due', TERMS[s.termsDays] ?? `${s.termsDays} days after the invoice`],
    ['How to pay', s.payText ?? ''],
    ['Counselors see prices', yesNo(s.counselorsSeeAmounts)],
    ['Parents see the hours behind an invoice', yesNo(s.parentsSeeHours)],
    ['Students see hours left', yesNo(s.studentsSeeHours)],
    ['Sign out after no activity for', IDLE[s.idleMinutes] ?? `${s.idleMinutes} minutes`],
    ['Always ask for the password after', SESSION[s.sessionHours] ?? `${s.sessionHours} hours`],
    ['Warn one minute before', yesNo(s.warnBeforeSignOut)],
  ]
  const services = [...overview.services].sort((a, b) => a.order - b.order).map((v) => [v.name, yesNo(v.billable), v.archived ? 'Yes' : ''])
  const rates = overview.rates
  const rateRows = rates
    ? [
        ...Object.entries(rates.byCounselor)
          .map(([id, cents]) => ['Counselor', member(id), dollars(cents)])
          .sort((a, b) => a[1].localeCompare(b[1])),
        ...Object.entries(rates.byService)
          .map(([id, cents]) => ['Service', service(id), dollars(cents)])
          .sort((a, b) => a[1].localeCompare(b[1])),
      ]
    : []
  const templates = [...(overview.templates ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((t) => [t.name, KIND_LABEL[t.kind], t.includedMinutes, dollars(t.priceCents), dollars(t.rateCents), (t.payments ?? []).map((pay) => `${pay.on === 'start' ? 'At signing' : pay.on}: ${dollars(pay.cents)}`).join('\n'), t.archived ? 'Yes' : ''])

  return [
    { name: 'billing-settings.csv', text: exportCsv(['Setting', 'Value'], settings) },
    { name: 'billing-services.csv', text: exportCsv(['Service', 'Billable', 'Archived'], services) },
    { name: 'billing-rates.csv', text: exportCsv(['Rate for', 'Name', 'Rate an hour ($)'], rateRows) },
    { name: 'plan-templates.csv', text: exportCsv(['Plan', 'Kind', 'Minutes', 'Price ($)', 'Hourly rate ($)', 'Payments', 'Archived'], templates) },
    ...theirs,
  ]
}

export const BILLING_PLAN_HEADERS = ['Student', 'Plan', 'Kind', 'Minutes', 'Started', 'Ends', 'Payer', 'Active', 'Price ($)', 'Hourly rate ($)', 'Payments']
export const TIME_ENTRY_HEADERS = ['Student', 'Date', 'Start', 'Counselor', 'Service', 'Minutes', 'Billable', 'State', 'From', 'Invoice', 'Rate an hour ($)', 'Note']
export const INVOICE_HEADERS = ['Invoice', 'Student', 'Payer', 'About', 'Issued', 'Due', 'Status', 'Total ($)', 'Paid ($)', 'Owed ($)']

const STATUS_WORD: Record<string, string> = { queued: 'Waiting to go', cancelled: 'Cancelled', sending: 'Sending', sent: 'Sent', failed: 'Not sent' }

/** The rest of the firm's records. An empty firm gives each file with its header row only. */
export function exportMoreFiles(data: AppData, extras: ExportExtras = {}): ExportFile[] {
  const byId = new Map(data.students.map((s) => [s.id, s]))
  const nameOf = (studentId: string | undefined) => {
    const student = studentId ? byId.get(studentId) : undefined
    return student ? fullName(student) : ''
  }
  const parentName = (studentId: string, parentId: string | null | undefined) => (parentId ? (byId.get(studentId)?.parents.find((p) => p.id === parentId)?.name ?? '') : '')

  const messages = [...data.outbox]
    .sort((a, b) => (a.sendAfter ?? '').localeCompare(b.sendAfter ?? ''))
    .map((m) => [m.sendAfter, m.status === 'sent' ? m.sentAt : '', STATUS_WORD[m.status] ?? m.status, nameOf(m.studentId), m.toName, m.toKind === 'parent' ? 'Parent' : 'Student', channel(m.channel), LANGUAGE_LABEL[m.language], kindLabelOf(m), m.trigger === 'automatic' ? 'Automatic' : 'Approved', m.body, m.bodyEn, m.error])

  const replies = [...data.replies].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)).map((r) => [r.receivedAt, nameOf(r.studentId), r.fromName, r.fromAddress, r.body, r.attachments])

  const activity = [...data.activity].sort((a, b) => a.at.localeCompare(b.at)).map((a) => [a.at, nameOf(a.studentId), words(String(a.actor)), a.text])

  const reports = [...data.reports]
    .sort((a, b) => a.createdOn.localeCompare(b.createdOn))
    .map((r) => [r.createdOn, nameOf(r.studentId), parentName(r.studentId, r.parentId), r.status === 'sent' ? 'Sent' : 'Draft', r.sentOn, channel(r.channel), LANGUAGE_LABEL[r.language], r.subject, r.bodyEn, r.bodyLocal])

  const documents = [...data.documents]
    .sort((a, b) => a.addedOn.localeCompare(b.addedOn))
    .map((d) => [nameOf(d.studentId), d.title ?? d.name, words(String(d.kind)), d.addedOn, d.originalFilename, d.mimeType, d.sizeBytes, d.url ?? d.driveUrl, d.storagePath ? `files/${exportedFileName(d)}` : '', d.status ? words(d.status) : '', d.sharedWithStudent ? 'Yes' : '', d.note])

  const notes = [...data.personalNotes].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((n) => [n.createdAt, nameOf(n.studentId), n.text, n.eventDate, n.source === 'meeting' ? 'From a meeting' : 'Added by a counselor'])

  const consents = [...(extras.consents ?? [])]
    .filter((c) => byId.has(c.student_id))
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
    .map((c) => [nameOf(c.student_id), c.contact_kind === 'parent' ? parentName(c.student_id, c.parent_id) : nameOf(c.student_id), c.contact_kind === 'parent' ? 'Parent' : 'Student', c.agreed_by === 'guardian' ? 'A parent or guardian, for the student' : 'Themselves', c.agreed_on, c.wording_version, c.recorded_at, c.withdrawn_at ?? ''])
  const stops = [...(extras.stops ?? [])].sort((a, b) => a.added_at.localeCompare(b.added_at)).map((s) => [s.channel === 'text' ? 'Text' : 'Email', s.value, s.added_at])

  const files: ExportFile[] = [
    { name: 'messages.csv', text: exportCsv(['Send after', 'Sent', 'State', 'Student', 'To', 'Recipient', 'Channel', 'Language', 'Kind', 'How', 'Message', 'English version', 'Why it was not sent'], messages) },
    { name: 'replies.csv', text: exportCsv(['Received', 'Student', 'From', 'Address', 'Reply', 'Attachments'], replies) },
    { name: 'activity.csv', text: exportCsv(['When', 'Student', 'By', 'What happened'], activity) },
    { name: 'parent-updates.csv', text: exportCsv(['Created', 'Student', 'Parent', 'State', 'Sent on', 'Channel', 'Language', 'Subject', 'English', 'In their language'], reports) },
    { name: 'files.csv', text: exportCsv(['Student', 'Title', 'Kind', 'Added', 'Original name', 'Type', 'Bytes', 'Link', 'In this zip', 'Essay status', 'Shared with the student', 'Note'], documents) },
    { name: 'things-to-remember.csv', text: exportCsv(['Added', 'Student', 'Note', 'Date', 'Where it came from'], notes) },
    { name: 'text-consents.csv', text: exportCsv(['Student', 'Contact', 'Contact is', 'Agreed', 'On', 'Wording', 'Recorded', 'Withdrawn'], consents) },
    { name: 'stop-list.csv', text: exportCsv(['Channel', 'Number or address', 'Added'], stops) },
  ]
  if (extras.essays) files.push(...essayFiles(data, extras.essays))
  if (extras.billing) files.push(...billingFiles(data, extras.billing.overview, extras.billing.wholeFirm))
  if (extras.transcripts) files.push(...transcriptFiles(data, extras.transcripts))
  if (extras.agreements) files.push(...agreementFiles(data, extras.agreements))
  if (extras.promises) files.push(...promiseFiles(data, extras.promises.list, extras.promises.today))
  if (extras.profile) files.push({ name: 'my-profile.json', text: JSON.stringify(extras.profile, null, 2) + '\n' })
  return files
}

/** The name a stored file has under files/ in the zip: unique by its id, readable by its own name. */
export function exportedFileName(d: Pick<StudentDocument, 'id' | 'originalFilename' | 'name' | 'title'>): string {
  // eslint-disable-next-line no-control-regex
  const base = (d.originalFilename || d.title || d.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').slice(0, 120)
  return `${d.id.slice(0, 8)}-${base}`
}

/** One student's share of the firm's records: their row, parents, tasks, meetings, colleges, files, messages and the rest. */
export function forStudent(data: AppData, studentId: string): AppData {
  const mine = <T extends { studentId?: string }>(rows: readonly T[]) => rows.filter((r) => r.studentId === studentId)
  return {
    ...data,
    students: data.students.filter((s) => s.id === studentId),
    tasks: mine(data.tasks),
    meetings: mine(data.meetings),
    colleges: mine(data.colleges),
    documents: mine(data.documents),
    reports: mine(data.reports),
    outbox: mine(data.outbox),
    replies: mine(data.replies),
    activity: mine(data.activity),
    weeklyTexts: mine(data.weeklyTexts),
    personalNotes: mine(data.personalNotes),
    agentProposals: mine(data.agentProposals),
    messageDrafts: mine(data.messageDrafts),
    collegeListDrafts: mine(data.collegeListDrafts),
    collegeListDraftItems: [],
    templates: [],
    reminderSkips: [],
  }
}

/** The stored files of these records the page fetches for the zip: uploaded files only, not essays or links. */
export function storedFilesForExport(data: Pick<AppData, 'documents'>): StudentDocument[] {
  return data.documents.filter((d) => Boolean(d.storagePath) && d.fileStatus !== 'uploading')
}

/** "platinum-emily-chen-2026-12-04.zip". */
export function studentExportFileName(student: Student, today: string): string {
  return exportFileName(fullName(student), today)
}
