// "Download my data": the firm's records as spreadsheet files. Pure: the data
// the page has already loaded goes in, a list of named CSV texts comes out.
// Nothing is fetched, and nothing is here that the counselor cannot already
// read in the app: no ids, no sign-in links, nothing from Google.
//
// students.csv is written with the headers Import students matches by itself,
// with up to two parents on the student's row, so the file can be imported
// into another firm (or this one, where every row reads "Already here").

import type { AppData, Channel, Meeting, OwnerType, Parent, Student, Task } from '../types'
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
 * run as a formula by a spreadsheet, so it is written after a tab, in quotes:
 * the spreadsheet shows it as text, and Import students (which trims a cell's
 * ends) reads the original value back.
 */
export function safeCell(value: string): string {
  return /^[=+\-@]/.test(value) ? `"\t${value.replaceAll('"', '""')}"` : csvCell(value)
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
