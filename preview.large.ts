// A large invented firm, for measuring speed (item 4.5): 300 students, 3,000
// tasks, 1,500 meetings and 5,000 messages. Preview and offline checks only;
// nothing in src/ imports it, so a production build never holds it.
//
// It is the invented sample caseload copied thirty times, each copy with fresh
// ids and its own invented names, then topped up with more tasks, past meetings
// and sent messages cloned from that copy's own rows. Deterministic: the same
// numbers and the same names every run (no Math.random, no clock beyond today).

import { buildSeed } from './src/data/seed'
import { stableId, swapIds } from './src/data/ids'
import { addDays, todayISO } from './src/lib/dates'
import type { AppData, Meeting, OutboxMessage, Task } from './src/types'

export const LARGE = { students: 300, tasks: 3000, meetings: 1500, messages: 5000 } as const

const FIRST = ['Avery', 'Brook', 'Cato', 'Dalia', 'Ezra', 'Fen', 'Greer', 'Hollis', 'Ines', 'Jory', 'Kael', 'Lio', 'Mira', 'Noor', 'Orin', 'Pema', 'Quill', 'Rhea', 'Soren', 'Tamsin', 'Uma', 'Vale', 'Wren', 'Xan', 'Yara', 'Zeno', 'Arlo', 'Bex', 'Cyra', 'Dov']
const LAST = ['Ashgrove', 'Brindle', 'Calloway', 'Dunmere', 'Elsworth', 'Fairholt', 'Greyling', 'Hartwell', 'Ivers', 'Jessup', 'Kestrel', 'Larchmont', 'Merrow', 'Northcote', 'Oakhurst', 'Pellow', 'Quarry', 'Rowntree', 'Stillwell', 'Thornby', 'Underhill', 'Vantreese', 'Whitlock', 'Yarrow', 'Zeller', 'Ambry', 'Birchall', 'Corwen', 'Dellow', 'Emberly']

/** A small fixed-seed generator, so every run is the same. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

/** Fresh ids for one copy, the same every run for the same copy number. */
function copyOf(base: AppData, n: number): AppData {
  const ids = new Map<string, string>()
  const add = (id: string) => ids.set(id, stableId(`large:${n}:${id}`))
  for (const s of base.students) {
    add(s.id)
    s.parents.forEach((p) => add(p.id))
  }
  for (const list of [base.tasks, base.meetings, base.colleges, base.documents, base.reports, base.outbox, base.activity, base.weeklyTexts, base.personalNotes, base.reminderSkips, base.messageDrafts]) list.forEach((row) => add(row.id))
  const copy = swapIds({ ...base, firm: undefined, reminderRules: undefined, templates: [], documentTypes: [] }, ids) as unknown as AppData
  // Invented names: one first and one last name per student, different in every copy.
  copy.students = copy.students.map((s, i) => {
    const first = FIRST[(n + i * 7) % FIRST.length]!
    const last = LAST[(n * 3 + i) % LAST.length]!
    const slug = `${first}.${last}.${n}`.toLowerCase()
    return {
      ...s,
      firstName: first,
      lastName: last,
      localName: undefined,
      email: s.email ? `${slug}@example.com` : undefined,
      parents: s.parents.map((p, j) => ({ ...p, name: `${j === 0 ? 'Sam' : 'Jo'} ${last}`, localName: undefined, email: p.email ? `${j === 0 ? 'sam' : 'jo'}.${last.toLowerCase()}.${n}@example.com` : undefined })),
    }
  })
  return copy
}

/** The large firm. `today` only moves the dates, so it can be fixed in a check. */
export function buildLarge(today: string = todayISO()): AppData {
  const base = buildSeed()
  const copies = Math.ceil(LARGE.students / base.students.length)
  const random = rng(4_5_2026)
  const out: AppData = { ...base, students: [], tasks: [], meetings: [], colleges: [], documents: [], reports: [], outbox: [], activity: [], weeklyTexts: [], personalNotes: [], reminderSkips: [], messageDrafts: [] }
  for (let n = 0; n < copies; n++) {
    const c = copyOf(base, n)
    out.students.push(...c.students)
    out.tasks.push(...c.tasks)
    out.meetings.push(...c.meetings)
    out.colleges.push(...c.colleges)
    out.documents.push(...c.documents)
    out.reports.push(...c.reports)
    out.outbox.push(...c.outbox)
    out.activity.push(...c.activity)
    out.weeklyTexts.push(...c.weeklyTexts)
    out.personalNotes.push(...c.personalNotes)
  }
  const students = out.students
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!

  // More tasks, each a clone of one of that copy's own, for another of its students, on another day.
  const sourceTasks = out.tasks.slice()
  for (let i = 0; out.tasks.length < LARGE.tasks; i++) {
    const t = pick(sourceTasks)
    const student = students[i % students.length]!
    const task: Task = { ...t, id: stableId(`large:task:${i}`), studentId: student.id, ownerParentId: t.owner === 'parent' ? student.parents[0]?.id : undefined, meetingId: undefined, dueDate: addDays(today, Math.floor(random() * 120) - 40), attachments: [], approval: undefined }
    out.tasks.push(task)
  }
  // More meetings: past ones, held, with short notes.
  for (let i = 0; out.meetings.length < LARGE.meetings; i++) {
    const student = students[i % students.length]!
    const meeting: Meeting = { id: stableId(`large:meeting:${i}`), studentId: student.id, title: 'Check-in', date: addDays(today, -7 - Math.floor(random() * 300)), time: '16:00', durationMin: 45, status: 'completed', transcript: 'Went over the open tasks and the next deadlines.' }
    out.meetings.push(meeting)
  }
  // More sent messages, to the student or their first parent, over the last year.
  const sourceMessages = out.outbox.filter((m) => m.status === 'sent')
  for (let i = 0; out.outbox.length < LARGE.messages; i++) {
    const m = pick(sourceMessages.length ? sourceMessages : out.outbox)
    const student = students[i % students.length]!
    const parent = student.parents[0]
    const toParent = m.toKind === 'parent' && parent
    const sentAt = new Date(`${addDays(today, -1 - Math.floor(random() * 365))}T17:00:00Z`).toISOString()
    const message: OutboxMessage = {
      ...m,
      id: stableId(`large:message:${i}`),
      studentId: student.id,
      toKind: toParent ? 'parent' : 'student',
      toName: toParent ? parent.name : `${student.firstName} ${student.lastName}`,
      parentId: toParent ? parent.id : undefined,
      status: 'sent',
      sentAt,
      sendAfter: sentAt,
      approvedAt: sentAt,
      taskId: undefined,
      dedupeKey: undefined,
      detail: undefined,
      error: undefined,
    }
    out.outbox.push(message)
  }
  return out
}
