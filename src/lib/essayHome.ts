// The Essays home: every essay of the firm in one list, found by a search,
// narrowed by a status and three menus, and put in order by one sort. Worked
// out from `EssayFacts` and the queue (src/lib/essayQueue.ts) alone; nothing
// here reads the clock (`today` is YYYY-MM-DD, `now` ISO) and nothing calls a
// model. The queue's wording is kept: its line for an essay is the status's
// description here, and its three groups are the three statuses a person
// reads, `To read`, `To answer` and `Follow up`.

import { STAGE_LABEL, type EssayFacts, type QueueGroup, type QueueItem } from '../../shared/essayWorkspace.js'
import type { EssayContent } from '../../shared/templates.js'
import type { EssayQueue } from './essayQueue.js'
import { compareDeadline, daysTo, editWhen, localDay, monthDay, SOON_DAYS, stageOf } from './essayProgress.js'
import { daysBetween } from './dates.js'

export const HOME_STATUSES = ['all', 'read', 'answer', 'follow', 'final'] as const
export type HomeStatus = (typeof HOME_STATUSES)[number]
export const HOME_STATUS_LABEL: Record<HomeStatus, string> = {
  all: 'All',
  read: 'To read',
  answer: 'To answer',
  follow: 'Follow up',
  final: 'Finished',
}

/** What waits on the counselor, in the words a person reads. */
export type HomeNeed = 'read' | 'answer' | 'follow'
export const HOME_NEED_LABEL: Record<HomeNeed, string> = {
  read: 'To read',
  answer: 'To answer',
  follow: 'Follow up',
}
const NEED_OF: Record<QueueGroup, HomeNeed> = {
  read: 'read',
  answer: 'answer',
  nudge: 'follow',
}

export const HOME_DUES = ['week', 'month', 'past', 'none'] as const
export type HomeDue = (typeof HOME_DUES)[number]
export const HOME_DUE_LABEL: Record<HomeDue, string> = {
  week: 'This week',
  month: 'This month',
  past: 'Past due',
  none: 'No deadline',
}

export const HOME_SORTS = ['edit', 'due', 'student', 'name'] as const
export type HomeSort = (typeof HOME_SORTS)[number]
export const HOME_SORT_LABEL: Record<HomeSort, string> = {
  edit: 'Last edit',
  due: 'Due date',
  student: 'Student',
  name: 'Essay name',
}

/** The `College` menu's value for an essay with no college. */
export const NO_COLLEGE = 'none'
export const NO_COLLEGE_LABEL = 'No college'

export interface HomeFilters {
  q?: string
  status?: HomeStatus
  /** A student's id. */
  student?: string
  /** A college's name as the essay shows it, or NO_COLLEGE. */
  college?: string
  due?: HomeDue
}

export interface HomeRow {
  essayId: string
  studentId: string
  studentName: string
  name: string
  /** The college's name, when the essay has one. */
  college?: string
  /** It waits on the counselor. */
  need?: HomeNeed
  /** The queue's full line for it: the status's description, never printed in the row. */
  needLine?: string
  /** The essay's stage label, for an essay that waits on nobody here. */
  stage: string
  final: boolean
  /** YYYY-MM-DD. */
  deadline?: string
  /** "Feb 25". */
  due?: string
  /** Within SOON_DAYS, or past. */
  dueSoon: boolean
  /** The words `editWhen` gives for the newest version, with a capital: "Today", "3 days ago". Absent: no text yet. */
  lastEdit?: string
  /** Where a press opens it: Chat for `To answer`, the Plan tab for `Follow up`, else the draft. */
  open: 'draft' | 'chat' | 'plan'
  /** In words or characters; 0 is "No draft yet" in the grid. */
  count: number
  /** The essay's prompt kind and limit, for `Save as template`. */
  promptKind?: EssayFacts['promptKind']
  prompt?: string
  limit: EssayFacts['limit']
}

export interface HomeGroup {
  /** `Today`, `Previous 7 days`, `Earlier`, or a student's name. Absent: a flat list. */
  label?: string
  rows: HomeRow[]
}

export interface EssayHome {
  groups: HomeGroup[]
  /** Every row that passes, in the order shown. */
  rows: HomeRow[]
  /** How many pass each of the three statuses with the other filters as they are. */
  counts: Record<HomeNeed, number>
  /** Essays of the firm (archived students' left out by the caller). */
  total: number
  /** The `Student` menu: the students who have an essay, by name. */
  students: { id: string; name: string }[]
  /** The `College` menu: the colleges essays belong to, by name. `No college` is added by the view. */
  colleges: string[]
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function rowOf(e: EssayFacts, item: QueueItem | undefined, today: string, now: string): HomeRow {
  const need = item ? NEED_OF[item.group] : undefined
  const newest = e.versions.at(-1)
  const days = daysTo(e.deadline, today)
  const stage = stageOf(e)
  return {
    essayId: e.id,
    studentId: e.studentId,
    studentName: e.studentName,
    name: e.name,
    ...(e.forName ? { college: e.forName } : {}),
    ...(need ? { need, needLine: item?.line } : {}),
    stage: STAGE_LABEL[stage],
    final: stage === 'final',
    ...(e.deadline ? { deadline: e.deadline, due: monthDay(e.deadline) } : {}),
    dueSoon: days !== undefined && days <= SOON_DAYS,
    ...(newest ? { lastEdit: capital(editWhen(newest.createdAt, now)) } : {}),
    open: need === 'answer' ? 'chat' : need === 'follow' ? 'plan' : 'draft',
    count: e.count,
    ...(e.promptKind ? { promptKind: e.promptKind } : {}),
    ...(e.prompt ? { prompt: e.prompt } : {}),
    limit: e.limit,
  }
}

/** Every filter but the status. */
function passesOthers(r: HomeRow, f: HomeFilters, today: string): boolean {
  const q = f.q?.trim().toLowerCase()
  if (q && !`${r.name}\n${r.studentName}\n${r.college ?? ''}`.toLowerCase().includes(q)) return false
  if (f.student && r.studentId !== f.student) return false
  if (f.college && (f.college === NO_COLLEGE ? r.college !== undefined : r.college !== f.college)) return false
  if (f.due) {
    const days = daysTo(r.deadline, today)
    if (f.due === 'none' && days !== undefined) return false
    if (f.due === 'past' && !(days !== undefined && days < 0)) return false
    if (f.due === 'week' && !(days !== undefined && days >= 0 && days <= 7)) return false
    if (f.due === 'month' && !(days !== undefined && days >= 0 && days <= 31)) return false
  }
  return true
}

function passesStatus(r: HomeRow, status: HomeStatus): boolean {
  if (status === 'all') return !r.final
  if (status === 'final') return r.final
  return r.need === status
}

const byName = (a: HomeRow, b: HomeRow) => a.name.localeCompare(b.name) || a.studentName.localeCompare(b.studentName)

/** The newest edit's time, for the `Last edit` order. */
const editedAt = (e: EssayFacts | undefined) => e?.versions.at(-1)?.createdAt

export function essayHome(essays: EssayFacts[], queue: Pick<EssayQueue, 'read' | 'answer' | 'nudge'>, filters: HomeFilters, sort: HomeSort, today: string, now: string): EssayHome {
  const items = new Map<string, QueueItem>()
  for (const i of [...queue.read, ...queue.answer, ...queue.nudge]) if (!items.has(i.essayId)) items.set(i.essayId, i)
  const facts = new Map(essays.map((e) => [e.id, e]))
  const all = essays.map((e) => rowOf(e, items.get(e.id), today, now))
  const others = all.filter((r) => passesOthers(r, filters, today))
  const counts: Record<HomeNeed, number> = { read: 0, answer: 0, follow: 0 }
  for (const r of others) if (r.need) counts[r.need]++
  const status = filters.status ?? 'all'
  const rows = others.filter((r) => passesStatus(r, status))

  let groups: HomeGroup[]
  if (sort === 'edit') {
    const at = (r: HomeRow) => editedAt(facts.get(r.essayId))
    rows.sort((a, b) => {
      const x = at(a)
      const y = at(b)
      if (x === y) return byName(a, b)
      if (!x) return 1
      if (!y) return -1
      return x < y ? 1 : -1
    })
    const ago = (r: HomeRow) => {
      const t = at(r)
      return t ? daysBetween(localDay(t), localDay(now)) : undefined
    }
    const bands: [string, (d: number | undefined) => boolean][] = [
      ['Today', (d) => d !== undefined && d <= 0],
      ['Previous 7 days', (d) => d !== undefined && d > 0 && d <= 7],
      ['Earlier', (d) => d === undefined || d > 7],
    ]
    groups = bands.map(([label, test]) => ({ label, rows: rows.filter((r) => test(ago(r))) })).filter((g) => g.rows.length > 0)
  } else if (sort === 'student') {
    rows.sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId.localeCompare(b.studentId) || byName(a, b))
    groups = []
    for (const r of rows) {
      const last = groups.at(-1)
      if (last && last.rows[0].studentId === r.studentId) last.rows.push(r)
      else groups.push({ label: r.studentName, rows: [r] })
    }
  } else {
    rows.sort(sort === 'due' ? (a, b) => compareDeadline(a.deadline, b.deadline) || a.studentName.localeCompare(b.studentName) || byName(a, b) : byName)
    groups = rows.length ? [{ rows }] : []
  }

  const students = [...new Map(essays.map((e) => [e.studentId, e.studentName])).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  const colleges = [...new Set(essays.map((e) => e.forName).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b))
  return { groups, rows: groups.flatMap((g) => g.rows), counts, total: essays.length, students, colleges }
}

// ── The address ──────────────────────────────────────────────────────────────

const pick = <T extends string>(list: readonly T[], value: string | null): T | undefined => (value && (list as readonly string[]).includes(value) ? (value as T) : undefined)

/** The page's filters, sort and view from its query string. */
export function readHome(params: URLSearchParams): { filters: HomeFilters; sort: HomeSort; view?: 'list' | 'grid' } {
  const filters: HomeFilters = {}
  const q = params.get('q')
  if (q) filters.q = q
  const status = pick(HOME_STATUSES, params.get('status'))
  if (status && status !== 'all') filters.status = status
  const student = params.get('student')
  if (student) filters.student = student
  const college = params.get('college')
  if (college) filters.college = college
  const due = pick(HOME_DUES, params.get('due'))
  if (due) filters.due = due
  return { filters, sort: pick(HOME_SORTS, params.get('sort')) ?? 'edit', view: pick(['list', 'grid'] as const, params.get('view')) }
}

/** Search, status or a menu is set: `Clear` shows. */
export const homeFiltered = (f: HomeFilters): boolean => Boolean(f.q?.trim() || (f.status && f.status !== 'all') || f.student || f.college || f.due)

/** What `Save as template` carries from an essay: its kind, prompt and limit. Never its draft, plan page, stories or name. */
export const templateFromEssay = (row: Pick<HomeRow, 'promptKind' | 'prompt' | 'limit'>): EssayContent => ({
  promptKind: row.promptKind ?? 'other',
  ...(row.prompt?.trim() ? { prompt: row.prompt.trim() } : {}),
  ...(row.limit.max ? { limit: { max: row.limit.max, unit: row.limit.unit } } : {}),
})
