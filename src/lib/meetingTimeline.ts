// The student's meeting timeline (docs/meetings/PLAN.md 7.3 and 8), as pure
// decisions the screen and the checks share: the held meetings newest first,
// what each card says (date, length, who held it, a two-line recap, its
// promises, the tasks that came from it), what changed between each pair of
// meetings, and the plain-text summary for a handover or a parent question.
//
// Built in code from what the store already holds, plus two reads the screen
// makes (the student's activity lines and essay version stamps, never a body).
// No model is asked and nothing is sent. Nothing private to another counselor
// is read: no counselor profile, no personal calendar, no message drafts, no
// billing messages, and only essays the reader's own documents list holds.
// Counselors only: none of this reaches the student page, /me, the student
// link or a family message. The summary is copied by a person, after reading it.

import { PROMISE_STATE_LABEL, promiseState, type MeetingPromise, type PromiseState } from '../../shared/meetingPromises.js'
import { kindLabelOf } from './conversations.js'
import { type ISODate } from './dates.js'
import { CHANNEL_LABEL } from './language.js'
import { meetingName } from './meetingName.js'
import type { ActivityEvent, AppData, CollegeApp, CollegeListDraft, ID, Meeting, OutboxMessage, Student, StudentDocument, Task } from '../types.js'

// ── Which meetings, and when ────────────────────────────────────────────────

/** The meetings the timeline shows: this student's held ones, newest first. */
export function heldMeetings(meetings: readonly Meeting[], studentId: ID): Meeting[] {
  return meetings
    .filter((m) => m.studentId === studentId && m.status === 'completed')
    .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')) || b.id.localeCompare(a.id))
}

/** When a meeting started, on this device's clock (as the rest of the browser counts days). */
export function meetingStartMs(m: Pick<Meeting, 'date' | 'time'>): number {
  const [h, min] = (m.time || '00:00').split(':').map(Number)
  const [y, mo, d] = m.date.split('-').map(Number)
  return new Date(y, mo - 1, d, Number.isFinite(h) ? h : 0, Number.isFinite(min) ? min : 0).getTime()
}

/** When it ended: its start plus its length. */
export const meetingEndMs = (m: Pick<Meeting, 'date' | 'time' | 'durationMin'>): number => meetingStartMs(m) + Math.max(0, m.durationMin || 0) * 60_000

/**
 * The stretch after one held meeting: up to the next one, or up to now for the
 * newest. A thing with a time counts when it happened at or after the older
 * meeting ended and before the newer one started (during a meeting counts for
 * neither). A thing with only a day (a task's added or done day) counts from
 * the older meeting's day up to, not including, the newer one's day.
 */
export interface Gap {
  older: Meeting
  /** Absent for the newest meeting: the stretch runs to now. */
  newer?: Meeting
  fromMs: number
  toMs: number
  fromDate: ISODate
  /** The newer meeting's day; absent: no end. */
  toDate?: ISODate
}

export function gapAfter(older: Meeting, newer: Meeting | undefined, nowMs: number): Gap {
  return { older, newer, fromMs: meetingEndMs(older), toMs: newer ? meetingStartMs(newer) : nowMs + 1, fromDate: older.date, toDate: newer?.date }
}

const inTime = (g: Gap, at: string | undefined): boolean => {
  if (!at) return false
  const t = Date.parse(at)
  return Number.isFinite(t) && t >= g.fromMs && t < g.toMs
}
const inDays = (g: Gap, day: ISODate | undefined): boolean => Boolean(day) && day! >= g.fromDate && (g.toDate === undefined || day! < g.toDate)

// ── What changed between meetings ───────────────────────────────────────────

export type ChangeKind = 'task_done' | 'task_added' | 'college' | 'essay' | 'profile' | 'message'

/** One line of a "Between meetings" strip, with where it is in Platinum. */
export interface Change {
  kind: ChangeKind
  text: string
  /** A link inside the counselor's app. */
  to: string
  /** For order inside its kind: the day or the time it happened. */
  at: string
}

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  task_done: 'Task done',
  task_added: 'Task added',
  college: 'College list',
  essay: 'Essay',
  profile: 'Profile',
  message: 'Message sent',
}

/** The order a strip lists kinds in. */
const KIND_ORDER: ChangeKind[] = ['task_done', 'task_added', 'college', 'essay', 'profile', 'message']

/** At most this many lines of one kind in one strip; the rest are one "and N more" line. */
export const PER_KIND_MAX = 5

/** An essay version's stamp: which essay, who saved it, when. Never its text. */
export interface VersionStamp {
  documentId: ID
  studentId: ID
  source: 'counselor' | 'import' | 'student' | 'google'
  createdAt: string
}

/** What the strips and the summary are computed from. */
export interface TimelineInputs {
  student: Pick<Student, 'id' | 'firstName' | 'lastName' | 'parents'>
  tasks: readonly Task[]
  colleges: readonly CollegeApp[]
  collegeListDrafts: readonly CollegeListDraft[]
  documents: readonly StudentDocument[]
  outbox: readonly OutboxMessage[]
  /** The student's activity lines: the store's and the ones read for the timeline, in any order (repeats are fine). */
  activity: readonly ActivityEvent[]
  versions: readonly VersionStamp[]
}

const BY: Partial<Record<string, string>> = { student: 'the student', parent: 'a parent', counselor: 'a counselor', ai: 'the assistant', system: 'Platinum' }

/** Messages a counselor without billing should not see described: billing's are left out. */
const BILLING_KINDS = new Set<OutboxMessage['kind']>(['invoice', 'billing_note'])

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

const VERSION_BY: Record<VersionStamp['source'], string> = { student: 'student', counselor: 'counselor', import: 'counselor', google: 'Google Doc' }

/**
 * What changed in one gap, from the data only: tasks done and added, college
 * list additions and approved list drafts, essay versions saved, profile fields
 * changed, messages sent. Each line links to its place. Billing messages,
 * message text, essay text and profile values are never included.
 */
export function betweenMeetings(g: Gap, input: TimelineInputs): Change[] {
  const sid = input.student.id
  const base = `/app/students/${sid}`
  const out: Change[] = []

  for (const t of input.tasks) {
    if (t.studentId !== sid) continue
    if (t.status === 'done' && inDays(g, t.completedOn)) {
      const by = t.completedBy && BY[t.completedBy] ? ` (by ${BY[t.completedBy]})` : ''
      out.push({ kind: 'task_done', text: `${t.title}${by}`, to: `${base}?tab=overview`, at: t.completedOn! })
    }
    // A task made from the older meeting is on that meeting's card, not here.
    if (inDays(g, t.createdOn) && t.meetingId !== g.older.id) out.push({ kind: 'task_added', text: t.title, to: `${base}?tab=overview`, at: t.createdOn })
  }

  const added = input.colleges.filter((c) => c.studentId === sid && inTime(g, c.addedAt)).sort((a, b) => a.addedAt!.localeCompare(b.addedAt!))
  if (added.length) out.push({ kind: 'college', text: `Added ${added.map((c) => c.name).join(', ')}`, to: `${base}?tab=overview`, at: added[0].addedAt! })
  for (const d of input.collegeListDrafts) {
    if (d.studentId === sid && d.status === 'approved' && inTime(g, d.approvedAt)) out.push({ kind: 'college', text: 'Approved a college list draft', to: `${base}?tab=overview`, at: d.approvedAt! })
  }

  // Essays: only those in the reader's own documents list (an essay they cannot open is never named).
  const essays = new Map(input.documents.filter((d) => d.studentId === sid && d.kind === 'essay').map((d) => [d.id, d]))
  const perEssay = new Map<ID, VersionStamp[]>()
  for (const v of input.versions) {
    if (v.studentId !== sid || !essays.has(v.documentId) || !inTime(g, v.createdAt)) continue
    perEssay.set(v.documentId, [...(perEssay.get(v.documentId) ?? []), v])
  }
  for (const [id, vs] of perEssay) {
    const counts = new Map<string, number>()
    for (const v of vs) counts.set(VERSION_BY[v.source], (counts.get(VERSION_BY[v.source]) ?? 0) + 1)
    const who = [...counts].map(([k, n]) => `${k} ${n}`).join(', ')
    const first = vs.map((v) => v.createdAt).sort()[0]
    out.push({ kind: 'essay', text: `“${essays.get(id)!.name}”: ${vs.length} ${vs.length === 1 ? 'version' : 'versions'} saved (${who})`, to: `${base}/essays/${id}`, at: first })
  }

  const seen = new Set<ID>()
  for (const a of input.activity) {
    if (a.studentId !== sid || seen.has(a.id) || !inTime(g, a.at)) continue
    seen.add(a.id)
    const fields = profileFields(a.text)
    if (!fields) continue
    const by = a.actor === 'student' || a.actor === 'parent' ? ` (by ${BY[a.actor]})` : ''
    out.push({ kind: 'profile', text: `${fields.join(', ')}${by}`, to: `${base}?tab=profile`, at: a.at })
  }

  for (const m of input.outbox) {
    if (m.studentId !== sid || m.status !== 'sent' || BILLING_KINDS.has(m.kind) || !inTime(g, m.sentAt)) continue
    out.push({ kind: 'message', text: `${kindLabelOf(m)} to ${m.toName} (${CHANNEL_LABEL[m.channel] ?? m.channel})`, to: `/app/messages?message=${encodeURIComponent(m.id)}`, at: m.sentAt })
  }

  // Kind by kind, oldest first inside a kind; past PER_KIND_MAX one line says how many more.
  const lines: Change[] = []
  for (const kind of KIND_ORDER) {
    const of = out.filter((c) => c.kind === kind).sort((a, b) => a.at.localeCompare(b.at) || a.text.localeCompare(b.text))
    lines.push(...of.slice(0, PER_KIND_MAX))
    if (of.length > PER_KIND_MAX) {
      const more = of.length - PER_KIND_MAX
      const to = kind === 'message' ? `/app/messages?student=${encodeURIComponent(sid)}` : of[PER_KIND_MAX].to
      lines.push({ kind, text: `and ${more} more`, to, at: of[of.length - 1].at })
    }
  }
  return lines
}

/** What an empty strip says. */
export const nothingBetween = (g: Pick<Gap, 'newer'>): string => (g.newer ? 'Nothing recorded between these meetings.' : 'Nothing recorded since this meeting.')

// ── One card ────────────────────────────────────────────────────────────────

/**
 * The card's two-line recap: the approved recap (in English for the counselor
 * when it was written in another language), else the draft, marked as a draft.
 * Never the counselor's notes.
 */
export function recapOf(m: Pick<Meeting, 'recap'>): { text: string; draft: boolean } | undefined {
  const r = m.recap
  if (!r) return undefined
  const text = (r.summaryEn ?? r.summary ?? '').trim()
  if (!text) return undefined
  return { text, draft: r.review !== 'approved' }
}

/** Who held it, when known: "You", a colleague's name, or nothing. */
export function heldBy(m: Pick<Meeting, 'counselorId'>, me: ID | undefined, members: Record<ID, string> | undefined): string | undefined {
  if (!m.counselorId) return undefined
  if (me && m.counselorId === me) return 'You'
  return members?.[m.counselorId]
}

/** "2 of 3 tasks done" for the tasks made from the meeting, or nothing. */
export function tasksFromText(tasks: readonly Pick<Task, 'meetingId' | 'status'>[], meetingId: ID): string | undefined {
  const of = tasks.filter((t) => t.meetingId === meetingId)
  if (of.length === 0) return undefined
  const done = of.filter((t) => t.status === 'done').length
  return `${done} of ${of.length} ${of.length === 1 ? 'task' : 'tasks'} from it done`
}

/** A meeting's promises, in the order they were said. */
export function promisesOfMeeting(promises: Iterable<MeetingPromise>, meetingId: ID): MeetingPromise[] {
  return [...promises].filter((p) => p.meetingId === meetingId).sort((a, b) => (a.atSeconds ?? 1e9) - (b.atSeconds ?? 1e9) || (a.agreementIndex ?? 99) - (b.agreementIndex ?? 99) || a.createdAt.localeCompare(b.createdAt))
}

// ── The summary ─────────────────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
/** "Dec 1, 2026", the same on every device. */
export const summaryDay = (iso: ISODate): string => DAY.format(new Date(`${iso}T00:00:00Z`))

/** Who a promise is for, in a summary another person reads ("the counselor", not "you"). */
function whoFor(p: Pick<MeetingPromise, 'who' | 'parentId' | 'name'>, student: TimelineInputs['student']): string {
  if (p.who === 'student') return student.firstName
  if (p.who === 'parent') return student.parents.find((x) => x.id === p.parentId)?.name ?? p.name?.trim() ?? 'A parent'
  if (p.who === 'counselor') return 'The counselor'
  return 'Everyone'
}

/**
 * The plain-text summary of the whole timeline, newest first: for each held
 * meeting its day, name and length, the approved recap (a draft is left out),
 * what was agreed and how each stands, then what changed after it. Built in
 * code; no model. Never in it: the counselor's notes, transcript words or
 * quotes, a draft, message text, essay text, profile values, a drop reason.
 * `promises` undefined: promises could not be read, so that part is left out.
 */
export function timelineSummary(meetings: readonly Meeting[], promises: readonly MeetingPromise[] | undefined, input: TimelineInputs, today: ISODate, nowMs: number): string {
  const s = input.student
  const held = heldMeetings(meetings, s.id)
  const lines: string[] = [`${s.firstName} ${s.lastName}: meetings summary, ${summaryDay(today)}`, 'Review before sharing.', '']
  if (held.length === 0) return [...lines, 'No meetings held yet.'].join('\n')
  lines.push(`${held.length} ${held.length === 1 ? 'meeting' : 'meetings'}, newest first.`)
  const taskOf = new Map(input.tasks.map((t) => [t.id, t]))
  held.forEach((m, i) => {
    lines.push('', `${summaryDay(m.date)}: ${meetingName(m)} (${m.durationMin} min)`)
    const recap = recapOf(m)
    if (recap && !recap.draft) lines.push(`  Recap: ${recap.text.replace(/\s+/g, ' ')}`)
    if (promises) {
      const of = promisesOfMeeting(promises, m.id)
      if (of.length) {
        lines.push('  Agreed:')
        for (const p of of) {
          const state: PromiseState = promiseState(p, p.taskId ? taskOf.get(p.taskId) : undefined, today)
          const due = p.due ? `, by ${summaryDay(p.due)}` : ''
          lines.push(`  - ${whoFor(p, s)}: ${p.what.trim()}${due} (${PROMISE_STATE_LABEL[state]})`)
        }
      }
    }
    const gap = gapAfter(m, i > 0 ? held[i - 1] : undefined, nowMs)
    const changes = betweenMeetings(gap, input)
    lines.push(gap.newer ? '  After it, before the next meeting:' : '  Since then:')
    if (changes.length === 0) lines.push('  - Nothing recorded.')
    for (const c of changes) lines.push(`  - ${CHANGE_LABEL[c.kind]}: ${c.text}`)
  })
  return lines.join('\n')
}

/** The store's parts the timeline reads, by name, so the screen passes them in one go. */
export const timelineInputs = (data: Pick<AppData, 'tasks' | 'colleges' | 'collegeListDrafts' | 'documents' | 'outbox' | 'activity'>, student: TimelineInputs['student'], extra: { activity: readonly ActivityEvent[]; versions: readonly VersionStamp[] }): TimelineInputs => ({
  student,
  tasks: data.tasks,
  colleges: data.colleges,
  collegeListDrafts: data.collegeListDrafts,
  documents: data.documents,
  outbox: data.outbox,
  activity: [...extra.activity, ...data.activity],
  versions: extra.versions,
})
