// One activity model for a firm's students: what changed over a window of
// days, who did it, and who has gone quiet. Used in three places, so they
// agree: Today's briefing (src/components/today/Briefing.tsx), the Inbox's
// Students tab and "New from students" (src/lib/studentActivity.ts), and the
// assistant's student_activity tool and meeting brief (server/agent/activity.ts).
//
// Pure: the browser and the server each read the records they are allowed to
// (the counselor's own client, so row level security decides) and hand them
// in already shaped. No model is asked. An item is a kind, a count, who did it,
// the newest day it happened and a link: never essay text, a comment, a
// message, a file's contents or a profile value. Words added and cut come from
// the saved word counts, so no essay text is read for them.
//
// What is not here, because no record of it exists: when a student opened a
// page or signed in (nothing is tracked, and nothing new is added for this),
// and when a college's status changed (a college row's update time moves on
// any edit, so it would be a guess).

import { promiseState, type PromiseTask } from './meetingPromises.js'

export type ActivityWho = 'student' | 'counselor' | 'parent'

export type ActivityKind =
  | 'task_done'
  | 'task_added'
  | 'task_late'
  | 'step_done'
  | 'file_added'
  | 'essay_saved'
  | 'essay_comment'
  | 'review_sent'
  | 'review_settled'
  | 'plan_saved'
  | 'story_added'
  | 'message_in'
  | 'message_reply'
  | 'message_sent'
  | 'college_added'
  | 'college_list'
  | 'meeting_held'
  | 'promise_done'
  | 'promise_overdue'
  | 'profile'

export const ACTIVITY_KINDS: readonly ActivityKind[] = ['task_done', 'task_added', 'task_late', 'step_done', 'file_added', 'essay_saved', 'essay_comment', 'review_sent', 'review_settled', 'plan_saved', 'story_added', 'message_in', 'message_reply', 'message_sent', 'college_added', 'college_list', 'meeting_held', 'promise_done', 'promise_overdue', 'profile']

/** One thing that changed for a student in the window: counts, who, when, where. Never words from a record. */
export interface ActivityItem {
  kind: ActivityKind
  who: ActivityWho
  count: number
  /** The newest day it happened in the window (YYYY-MM-DD, the firm's or the device's day). */
  at: string
  /** Where it is in the counselor's app. */
  to: string
  /** essay_saved: how many essays, and the words added and cut, from the saved word counts. */
  essays?: number
  words?: { added: number; cut: number }
  /** essay_saved: some of the versions came from the essay's Google Doc, where Platinum cannot tell who typed. */
  google?: number
  /** file_added: the kinds of file (transcript, score_report, …). */
  fileKinds?: string[]
  /** profile: the names of the fields changed, never their values. */
  fields?: string[]
}

/** A student with nothing done by them for a while while something waits on them. */
export interface QuietStudent {
  studentId: string
  name: string
  firstName: string
  /** Days since the student last did anything on record; undefined when nothing is on record in the read. */
  days?: number
  /** How far back the records go: "nothing in over N days" when `days` is undefined. */
  lookbackDays: number
  waiting: {
    /** Open tasks of the student's that are late or due within the deadline window. */
    tasks: number
    late: number
    /** Open or overdue promises the student made. */
    promises: number
    /** Days to the nearest college deadline within the window, for a college still being worked on. */
    deadlineDays?: number
  }
  to: string
}

export interface StudentChanges {
  studentId: string
  name: string
  firstName: string
  items: ActivityItem[]
  /** How many things the student did themselves in the window. */
  byStudent: number
  /** The newest day anything happened. */
  at: string
  to: string
}

export interface ActivityReport {
  since: string
  today: string
  /** Students with something in the window, most notable first. */
  changed: StudentChanges[]
  /** Students gone quiet, longest first. */
  quiet: QuietStudent[]
}

// ── The records, as each side reads them ────────────────────────────────────

/** A stamp in time (ISO) or a day (YYYY-MM-DD). */
type When = string

export interface ActivityRecords {
  students: readonly { id: string; firstName: string; lastName: string; archived?: boolean }[]
  tasks: readonly { id: string; studentId: string; owner: string; status: string; dueDate?: string; createdOn?: string; completedOn?: string; completedBy?: string; essayId?: string; meetingId?: string }[]
  /** Files that are not essays, with who added them. */
  files: readonly { id: string; studentId: string; kind: string; addedOn: When; by: ActivityWho }[]
  /** Essay versions: who and when and the word count, never the body. `source` as stored (student, counselor, import, google). */
  versions: readonly { documentId: string; studentId: string; source: string; createdAt: When; wordCount?: number }[]
  /** Essay comments by people (the old AI notes left out), never the body. */
  comments: readonly { documentId: string; studentId: string; byStudent: boolean; createdAt: When }[]
  reviews: readonly { documentId: string; studentId: string; sentAt: When; finishedAt?: When }[]
  plans: readonly { documentId: string; studentId: string; savedAt: When; byStudent: boolean }[]
  stories: readonly { id: string; studentId: string; createdAt: When; byStudent: boolean }[]
  /** The conversation inside Platinum: who and when. */
  messages: readonly { studentId: string; from: 'student' | 'counselor'; createdAt: When }[]
  /** Messages that left through the outbox (billing's left out), sent. */
  sent: readonly { studentId: string; toKind: string; sentAt: When }[]
  colleges: readonly { id: string; studentId: string; addedAt?: When; deadline?: string; status?: string }[]
  /** College list drafts approved. */
  listDrafts: readonly { studentId: string; approvedAt?: When }[]
  meetings: readonly { id: string; studentId: string; date: string; status: string }[]
  promises: readonly { id: string; studentId: string; who: string; status: string; due?: string; taskId?: string; doneAt?: When; updatedAt?: When }[]
  /** Profile changes from the activity lines: field names only. */
  profile: readonly { studentId: string; at: When; by: ActivityWho; fields: string[] }[]
}

export const emptyRecords = (): ActivityRecords => ({ students: [], tasks: [], files: [], versions: [], comments: [], reviews: [], plans: [], stories: [], messages: [], sent: [], colleges: [], listDrafts: [], meetings: [], promises: [], profile: [] })

export interface ActivityOptions {
  /** The first day of the window, inclusive. */
  since: string
  today: string
  /** The day a stamp falls on. Default: its first ten characters (UTC). The browser passes the device's day, the server the firm's. */
  dayOf?: (at: When) => string
  /** How far back the records were read, for "nothing in over N days". */
  lookbackDays?: number
  /** Only this student. */
  studentId?: string
}

/** A student is quiet after this many days with nothing of their own… */
export const QUIET_AFTER_DAYS = 7
/** …and worth naming when a task, a promise or a college deadline is this close. */
export const WAITING_WITHIN_DAYS = 30
/** How far back the records are read for the quiet group. */
export const LOOKBACK_DAYS = 60

const DONE_COLLEGE = new Set(['submitted', 'admitted', 'deferred', 'waitlisted', 'denied'])
const OPEN_TASK = (s: string) => s !== 'done'

const dayMs = (d: string) => Date.parse(`${d}T12:00:00Z`)
export const daysFrom = (a: string, b: string) => Math.round((dayMs(b) - dayMs(a)) / 86_400_000)
export const addDay = (d: string, n: number) => new Date(dayMs(d) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * The first day of "since the counselor's last working day": the weekday
 * before today, so on a Monday it is the Friday (the weekend comes with it),
 * on a Sunday the Friday too. Today is always in the window.
 */
export function lastWorkingDay(today: string): string {
  const weekday = new Date(dayMs(today)).getUTCDay()
  const back = weekday === 1 ? 3 : weekday === 0 ? 2 : 1
  return addDay(today, -back)
}

const WHO_VERSION = (source: string): ActivityWho => (source === 'student' ? 'student' : 'counselor')

/**
 * What changed for each student between `since` and `today` (both days in),
 * and who has gone quiet. Archived students are left out. Pure.
 */
export function studentActivityReport(records: ActivityRecords, options: ActivityOptions): ActivityReport {
  const { since, today } = options
  const dayOf = options.dayOf ?? ((at: When) => at.slice(0, 10))
  const inWindow = (at: When | undefined): at is When => {
    if (!at) return false
    const d = at.length === 10 ? at : dayOf(at)
    return d >= since && d <= today
  }
  const day = (at: When) => (at.length === 10 ? at : dayOf(at))
  const students = records.students.filter((s) => !s.archived && (!options.studentId || s.id === options.studentId))
  const known = new Set(students.map((s) => s.id))
  const base = (id: string) => `/app/students/${id}`

  // Items are gathered per student, per kind and who.
  const per = new Map<string, Map<string, ActivityItem>>()
  const add = (studentId: string, kind: ActivityKind, who: ActivityWho, at: When, to: string, extra?: (item: ActivityItem) => void) => {
    if (!known.has(studentId)) return
    const mine = per.get(studentId) ?? per.set(studentId, new Map()).get(studentId)!
    const key = `${kind}:${who}`
    const item = mine.get(key) ?? mine.set(key, { kind, who, count: 0, at: '', to }).get(key)!
    item.count++
    const d = day(at)
    if (d > item.at) item.at = d
    extra?.(item)
  }

  const taskById = new Map(records.tasks.map((t) => [t.id, t]))
  for (const t of records.tasks) {
    const to = t.essayId ? `${base(t.studentId)}/essays/${t.essayId}` : `${base(t.studentId)}?tab=overview`
    if (t.status === 'done' && inWindow(t.completedOn)) {
      const who: ActivityWho = t.completedBy === 'student' ? 'student' : t.completedBy === 'parent' ? 'parent' : 'counselor'
      add(t.studentId, t.essayId ? 'step_done' : 'task_done', who, t.completedOn, to)
    }
    if (!t.essayId && inWindow(t.createdOn)) add(t.studentId, 'task_added', 'counselor', t.createdOn, to)
    // Went late in the window: still open, and its due day passed on a day inside it.
    if (OPEN_TASK(t.status) && t.dueDate && t.dueDate < today && t.dueDate >= addDay(since, -1)) add(t.studentId, 'task_late', t.owner === 'parent' ? 'parent' : t.owner === 'counselor' ? 'counselor' : 'student', addDay(t.dueDate, 1), to)
  }

  for (const f of records.files) {
    if (!inWindow(f.addedOn)) continue
    add(f.studentId, 'file_added', f.by, f.addedOn, `${base(f.studentId)}?tab=documents`, (item) => {
      item.fileKinds = [...new Set([...(item.fileKinds ?? []), f.kind])]
    })
  }

  // Essays: versions per essay, words from the saved counts against the version before (read further back than the window).
  const byEssay = new Map<string, ActivityRecords['versions'][number][]>()
  for (const v of records.versions) byEssay.set(v.documentId, [...(byEssay.get(v.documentId) ?? []), v])
  const essaysOf = new Map<string, Set<string>>()
  for (const list of byEssay.values()) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    list.forEach((v, i) => {
      if (!inWindow(v.createdAt)) return
      const before = list[i - 1]?.wordCount
      const delta = v.wordCount !== undefined && before !== undefined ? v.wordCount - before : 0
      const who = WHO_VERSION(v.source)
      add(v.studentId, 'essay_saved', who, v.createdAt, `${base(v.studentId)}/essays/${v.documentId}`, (item) => {
        const w = item.words ?? { added: 0, cut: 0 }
        item.words = { added: w.added + Math.max(0, delta), cut: w.cut + Math.max(0, -delta) }
        if (v.source === 'google') item.google = (item.google ?? 0) + 1
        const key = `${v.studentId}:${who}`
        const ids = essaysOf.get(key) ?? essaysOf.set(key, new Set()).get(key)!
        ids.add(v.documentId)
        item.essays = ids.size
        // One essay: its page. More: the student's Essays tab.
        item.to = ids.size === 1 ? `${base(v.studentId)}/essays/${v.documentId}` : `${base(v.studentId)}?tab=essays`
      })
    })
  }

  for (const c of records.comments) if (inWindow(c.createdAt)) add(c.studentId, 'essay_comment', c.byStudent ? 'student' : 'counselor', c.createdAt, `${base(c.studentId)}/essays/${c.documentId}`)
  for (const r of records.reviews) {
    if (inWindow(r.sentAt)) add(r.studentId, 'review_sent', 'counselor', r.sentAt, `${base(r.studentId)}/essays/${r.documentId}`)
    if (inWindow(r.finishedAt)) add(r.studentId, 'review_settled', 'student', r.finishedAt, `${base(r.studentId)}/essays/${r.documentId}`)
  }
  for (const p of records.plans) if (inWindow(p.savedAt)) add(p.studentId, 'plan_saved', p.byStudent ? 'student' : 'counselor', p.savedAt, `${base(p.studentId)}/essays/${p.documentId}`)
  for (const s of records.stories) if (inWindow(s.createdAt)) add(s.studentId, 'story_added', s.byStudent ? 'student' : 'counselor', s.createdAt, `${base(s.studentId)}?tab=essays`)

  const conversation = (id: string) => `/app/messages?c=${encodeURIComponent(`student:${id}`)}`
  for (const m of records.messages) if (inWindow(m.createdAt)) add(m.studentId, m.from === 'student' ? 'message_in' : 'message_reply', m.from === 'student' ? 'student' : 'counselor', m.createdAt, conversation(m.studentId))
  for (const m of records.sent) if (inWindow(m.sentAt)) add(m.studentId, 'message_sent', 'counselor', m.sentAt, `/app/messages?student=${encodeURIComponent(m.studentId)}`)

  for (const c of records.colleges) if (inWindow(c.addedAt)) add(c.studentId, 'college_added', 'counselor', c.addedAt, `${base(c.studentId)}?tab=overview`)
  for (const d of records.listDrafts) if (inWindow(d.approvedAt)) add(d.studentId, 'college_list', 'counselor', d.approvedAt, `${base(d.studentId)}?tab=overview`)
  for (const m of records.meetings) if (m.status === 'completed' && inWindow(m.date)) add(m.studentId, 'meeting_held', 'counselor', m.date, `${base(m.studentId)}?tab=meetings`)

  const promiseTask = (taskId: string | undefined): PromiseTask | undefined => {
    const t = taskId ? taskById.get(taskId) : undefined
    return t ? { id: t.id, status: t.status, dueDate: t.dueDate } : undefined
  }
  for (const p of records.promises) {
    const task = promiseTask(p.taskId)
    const state = promiseState({ status: p.status as never, due: p.due, taskId: p.taskId }, task, today)
    const who: ActivityWho = p.who === 'student' ? 'student' : p.who === 'parent' ? 'parent' : 'counselor'
    const to = `${base(p.studentId)}?tab=meetings`
    const linked = p.taskId ? taskById.get(p.taskId) : undefined
    const doneOn = linked ? (linked.status === 'done' ? linked.completedOn : undefined) : p.doneAt
    if (state === 'done' && inWindow(doneOn)) add(p.studentId, 'promise_done', who, doneOn, to)
    const due = linked?.dueDate ?? p.due
    if (state === 'overdue' && due && due >= addDay(since, -1)) add(p.studentId, 'promise_overdue', who, addDay(due, 1), to)
  }

  for (const p of records.profile) {
    if (!inWindow(p.at)) continue
    add(p.studentId, 'profile', p.by, p.at, `${base(p.studentId)}?tab=profile`, (item) => {
      item.fields = [...new Set([...(item.fields ?? []), ...p.fields])]
    })
  }

  // ── Changed, most notable first ──
  const changed: StudentChanges[] = []
  for (const s of students) {
    const items = [...(per.get(s.id)?.values() ?? [])]
    if (!items.length) continue
    items.sort((a, b) => notability(b) - notability(a) || b.at.localeCompare(a.at) || ACTIVITY_KINDS.indexOf(a.kind) - ACTIVITY_KINDS.indexOf(b.kind))
    const byStudent = items.filter((i) => i.who === 'student' && !TROUBLE.has(i.kind)).reduce((n, i) => n + i.count, 0)
    changed.push({ studentId: s.id, name: `${s.firstName} ${s.lastName}`.trim(), firstName: s.firstName, items, byStudent, at: items.reduce((m, i) => (i.at > m ? i.at : m), ''), to: base(s.id) })
  }
  changed.sort((a, b) => score(b) - score(a) || b.at.localeCompare(a.at) || a.name.localeCompare(b.name))

  // ── Quiet: nothing of the student's own for QUIET_AFTER_DAYS while something waits on them ──
  const lookbackDays = options.lookbackDays ?? LOOKBACK_DAYS
  const last = new Map<string, string>()
  const saw = (studentId: string, at: When | undefined) => {
    if (!at || !known.has(studentId)) return
    const d = day(at)
    if (d > today) return
    if (d > (last.get(studentId) ?? '')) last.set(studentId, d)
  }
  for (const t of records.tasks) if (t.status === 'done' && t.completedBy === 'student') saw(t.studentId, t.completedOn)
  for (const f of records.files) if (f.by === 'student') saw(f.studentId, f.addedOn)
  // A Google Doc's change may be the student's typing: it is counted as theirs here, so nobody is called quiet who was writing.
  for (const v of records.versions) if (v.source === 'student' || v.source === 'google') saw(v.studentId, v.createdAt)
  for (const c of records.comments) if (c.byStudent) saw(c.studentId, c.createdAt)
  for (const r of records.reviews) saw(r.studentId, r.finishedAt)
  for (const p of records.plans) if (p.byStudent) saw(p.studentId, p.savedAt)
  for (const s of records.stories) if (s.byStudent) saw(s.studentId, s.createdAt)
  for (const m of records.messages) if (m.from === 'student') saw(m.studentId, m.createdAt)
  for (const p of records.profile) if (p.by === 'student') saw(p.studentId, p.at)

  const quiet: QuietStudent[] = []
  const horizon = addDay(today, WAITING_WITHIN_DAYS)
  for (const s of students) {
    const lastDay = last.get(s.id)
    const days = lastDay ? daysFrom(lastDay, today) : undefined
    if (days !== undefined && days < QUIET_AFTER_DAYS) continue
    const open = records.tasks.filter((t) => t.studentId === s.id && t.owner === 'student' && OPEN_TASK(t.status) && t.dueDate && t.dueDate <= horizon)
    const late = open.filter((t) => t.dueDate! < today).length
    const promises = records.promises.filter((p) => {
      if (p.studentId !== s.id || p.who !== 'student') return false
      const state = promiseState({ status: p.status as never, due: p.due, taskId: p.taskId }, promiseTask(p.taskId), today)
      return state === 'open' || state === 'overdue'
    }).length
    const next = records.colleges
      .filter((c) => c.studentId === s.id && c.deadline && c.deadline >= today && c.deadline <= horizon && !DONE_COLLEGE.has(c.status ?? ''))
      .map((c) => c.deadline!)
      .sort()[0]
    if (!open.length && !promises && !next) continue
    quiet.push({ studentId: s.id, name: `${s.firstName} ${s.lastName}`.trim(), firstName: s.firstName, ...(days !== undefined ? { days } : {}), lookbackDays, waiting: { tasks: open.length, late, promises, ...(next ? { deadlineDays: daysFrom(today, next) } : {}) }, to: base(s.id) })
  }
  quiet.sort((a, b) => (b.days ?? Infinity) - (a.days ?? Infinity) || b.waiting.late - a.waiting.late || a.name.localeCompare(b.name))

  return { since, today, changed, quiet }
}

/** Kinds that are something gone wrong rather than done: they rank a student up but are not the student's work. */
const TROUBLE = new Set<ActivityKind>(['task_late', 'promise_overdue'])

/** How much an item says: the student's own work most, then trouble, then everything else. */
function notability(i: ActivityItem): number {
  if (TROUBLE.has(i.kind)) return 2 * i.count
  return (i.who === 'student' ? 3 : 1) * i.count
}
const score = (s: StudentChanges) => s.items.reduce((n, i) => n + notability(i), 0)

// ── Words, written by code ──────────────────────────────────────────────────

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const FILE_WORD: Record<string, string> = { transcript: 'transcript', score_report: 'score report', recommendation: 'recommendation', resume: 'résumé', other: 'file' }
const article = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`)

/** One item in plain words, as it reads after the student's name: "finished 2 tasks", "essay grew by 180 words". */
export function itemWords(i: ActivityItem): string {
  const n = i.count
  const mine = i.who === 'student'
  const parent = i.who === 'parent'
  switch (i.kind) {
    case 'task_done':
      return mine ? `finished ${plural(n, 'task')}` : parent ? `a parent finished ${plural(n, 'task')}` : `a counselor marked ${plural(n, 'task')} done`
    case 'step_done':
      return mine ? `finished ${n === 1 ? 'an essay step' : `${n} essay steps`}` : `a counselor marked ${n === 1 ? 'an essay step' : `${n} essay steps`} done`
    case 'task_added':
      return `a counselor added ${plural(n, 'task')}`
    case 'task_late':
      return parent ? `${plural(n, 'parent task')} went late` : i.who === 'counselor' ? `${plural(n, 'counselor task')} went late` : `${plural(n, 'task')} went late`
    case 'file_added': {
      const kinds = i.fileKinds ?? []
      const what = n === 1 ? article(FILE_WORD[kinds[0]] ?? 'file') : kinds.length === 1 && kinds[0] !== 'other' ? `${n} ${FILE_WORD[kinds[0]] ?? 'file'}s` : `${n} files`
      return mine ? `added ${what}` : parent ? `a parent added ${what}` : `a counselor added ${what}`
    }
    case 'essay_saved': {
      const essays = i.essays ?? 1
      const w = i.words ?? { added: 0, cut: 0 }
      const net = w.added - w.cut
      const subject = essays === 1 ? 'essay' : `${essays} essays`
      if (!mine) return i.google && i.google === n ? `${subject} changed in Google Docs` : `${subject} edited by a counselor`
      if (net > 0) return `${subject} grew by ${plural(net, 'word')}`
      if (net < 0) return `${subject} cut by ${plural(-net, 'word')}`
      return `saved ${plural(n, 'essay version')}`
    }
    case 'essay_comment':
      return mine ? `left ${plural(n, 'comment')} on essays` : `${plural(n, 'essay comment')} from a counselor`
    case 'review_sent':
      return `a counselor sent ${n === 1 ? 'an essay review' : `${n} essay reviews`}`
    case 'review_settled':
      return `went through ${n === 1 ? 'a review' : `${n} reviews`}`
    case 'plan_saved':
      return `${mine ? '' : 'a counselor '}saved ${n === 1 ? 'an essay plan' : `${n} essay plans`}`
    case 'story_added':
      return `${mine ? '' : 'a counselor '}added ${n === 1 ? 'a story' : `${n} stories`}`
    case 'message_in':
      return `sent ${plural(n, 'message')}`
    case 'message_reply':
      return `${plural(n, 'reply', 'replies')} from the firm in Platinum`
    case 'message_sent':
      return `${plural(n, 'message')} from the firm`
    case 'college_added':
      return `${plural(n, 'college')} added to the list`
    case 'college_list':
      return 'college list approved'
    case 'meeting_held':
      return n === 1 ? 'had a meeting' : `had ${n} meetings`
    case 'promise_done':
      return mine ? `kept ${plural(n, 'promise')}` : `${plural(n, 'promise')} kept by ${parent ? 'a parent' : 'a counselor'}`
    case 'promise_overdue':
      return mine ? `${plural(n, 'promise')} overdue` : `${plural(n, parent ? 'parent promise' : 'counselor promise')} overdue`
    case 'profile':
      return `${mine ? '' : parent ? 'a parent ' : 'a counselor '}updated the profile${i.fields?.length ? ` (${i.fields.slice(0, 3).join(', ')})` : ''}`
  }
}

/** A student's line after their name: the most notable items first, at most `max`. "finished 2 tasks, added a transcript, essay grew by 180 words". */
export function changesWords(s: Pick<StudentChanges, 'items'>, max = 4): string {
  const parts = s.items.slice(0, max).map(itemWords)
  const more = s.items.length - max
  return more > 0 ? `${parts.join(', ')}, and ${more} more` : parts.join(', ')
}

/** A quiet student's line after their name: "nothing in 9 days, 2 tasks waiting". */
export function quietWords(q: Pick<QuietStudent, 'days' | 'lookbackDays' | 'waiting'>): string {
  const when = q.days === undefined ? `nothing in over ${q.lookbackDays} days` : `nothing in ${q.days} days`
  const w = q.waiting
  const parts = [w.tasks ? `${plural(w.tasks, 'task')} waiting${w.late ? ` (${w.late} late)` : ''}` : '', w.promises ? `${plural(w.promises, 'promise')} open` : '', w.deadlineDays !== undefined ? (w.deadlineDays === 0 ? 'a deadline today' : `a deadline in ${plural(w.deadlineDays, 'day')}`) : ''].filter(Boolean)
  return [when, ...parts].join(', ')
}

/** For the meeting brief: one line a change since the last meeting, the same words Today uses. */
export function changesLines(s: Pick<StudentChanges, 'items'>): string[] {
  return s.items.map((i) => `${itemWords(i)} (${i.who === 'student' ? 'by the student' : i.who === 'parent' ? 'by a parent' : 'by the firm'}, latest ${i.at})`)
}

// ── Reading profile lines (moved here from src/lib/meetingTimeline.ts) ──────

/** Field names only, from the profile lines the app writes (src/store/store.ts). Values are never kept. */
export function profileFields(text: string): string[] | undefined {
  const field = (f: string) => {
    const t = f.trim()
    if (/^new activity\b/i.test(t)) return 'Activities'
    if (!t || t.length > 40) return 'Profile'
    return t[0].toUpperCase() + t.slice(1)
  }
  const said = / updated the profile: (.+)$/.exec(text)
  if (said) return [...new Set(said[1].split(/,\s*/).map(field))]
  const reviewed = /^Profile updated: (.+?) → /.exec(text)
  if (reviewed) return [field(reviewed[1])]
  const assistant = /^Approved profile change from the assistant: (.+)$/.exec(text)
  if (assistant) return [field(assistant[1])]
  return undefined
}

/** An activity line's author, for a profile change. */
export const whoOfActor = (actor: string): ActivityWho => (actor === 'student' ? 'student' : actor === 'parent' ? 'parent' : 'counselor')
