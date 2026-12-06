// An essay's progress and a student's essay summary: the words on the
// student's Essays tab, worked out from `EssayFacts` alone. Plain functions
// over plain data. Nothing here reads the clock: every answer that depends on
// "now" takes `today` (YYYY-MM-DD) or `now` (an ISO date and time).
//
// Times are read in the local time zone of whoever runs this, the same as the
// rest of src/lib/dates.ts, so "last night" means the counselor's night.

import { ESSAY_STAGES, PROMPT_KIND_LABEL, STAGE_LABEL, essayStage, turnOf, type EssayFacts, type EssayLimit, type EssayStage, type EssayVersionFact, type NeedsYou } from '../../shared/essayWorkspace.js'
import { addDays, daysBetween, parseISODate, toISODate } from './dates.js'

// ── Small helpers the queue shares ───────────────────────────────────────────

// Our own formatters: dates.ts's formatDate adds the year by reading the
// clock, and these lines must come out the same whatever day the code runs.
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' })

/** "Jan 1" from a date or a date and time. A date and time is read as its local day. */
export function monthDay(dateOrTime: string): string {
  return MONTH_DAY.format(parseISODate(localDay(dateOrTime)))
}

/** The local calendar day of an ISO date and time; a bare date is itself. */
export function localDay(dateOrTime: string): string {
  return dateOrTime.length <= 10 ? dateOrTime : toISODate(new Date(dateOrTime))
}

/** "1 word", "3 words". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Cut to `max` characters, the last one an ellipsis when anything was cut. */
export function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/**
 * When an edit happened, against now: "today", "last night", "yesterday",
 * "3 days ago". The rule, kept simple: yesterday is "last night" when the edit
 * was at 6 PM or later on the day before, else "yesterday". An edit in the
 * small hours of today is "today".
 */
export function editWhen(at: string, now: string): string {
  const days = daysBetween(localDay(at), localDay(now))
  if (days <= 0) return 'today'
  if (days === 1) return new Date(at).getHours() >= 18 ? 'last night' : 'yesterday'
  return `${days} days ago`
}

/** More than this many days since the last edit is a stall (8 days is, 7 is not). */
export const STALL_DAYS = 7
/** A deadline this many days out or fewer is near. */
export const SOON_DAYS = 14

const lastVersion = (e: EssayFacts): EssayVersionFact | undefined => e.versions.at(-1)
const isFinal = (e: EssayFacts) => stageOf(e) === 'final'
const openStep = (e: EssayFacts) => (e.step && !e.step.done ? e.step : undefined)

/** Deadline first (none last), then name: the order inside every list. */
export function byDeadlineThenName(a: EssayFacts, b: EssayFacts): number {
  return compareDeadline(a.deadline, b.deadline) || a.name.localeCompare(b.name)
}
export function compareDeadline(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  return a < b ? -1 : 1
}

// ── One essay ────────────────────────────────────────────────────────────────

export function stageOf(e: EssayFacts): EssayStage {
  return essayStage({ status: e.status, hasText: e.count > 0, hasPlan: e.hasPlan })
}

/** The tracker: "412 / 650", or "412 words" with no limit. */
export function countLine(count: number, limit: EssayLimit): { text: string; over: number; ratio: number; tone: 'accent' | 'good' | 'warn' } {
  const max = limit.max
  if (max === undefined || max <= 0) return { text: plural(count, limit.unit === 'words' ? 'word' : 'character'), over: 0, ratio: 0, tone: 'accent' }
  const over = Math.max(0, count - max)
  const tone = count > max ? 'warn' : count >= 0.9 * max ? 'good' : 'accent'
  return { text: `${count} / ${max}`, over, ratio: Math.min(1, Math.max(0, count / max)), tone }
}

export const overLine = (over: number): string => `${over} over`

export function planLine(e: EssayFacts): string {
  return e.plan ? `${e.plan.done} of ${e.plan.total}` : 'No plan'
}

/**
 * The last change. More than STALL_DAYS days since the last edit on an essay
 * that is not final is late: "No edits in 8 days".
 */
export function lastChange(e: EssayFacts, now: string): { text: string; late: boolean } {
  const last = lastVersion(e)
  if (!last) return { text: e.planSavedAt ? `Notes added ${monthDay(e.planSavedAt)}` : 'Not started', late: false }
  if (isFinal(e)) return { text: `Final ${monthDay(last.createdAt)}`, late: false }
  const days = daysBetween(localDay(last.createdAt), localDay(now))
  if (days > STALL_DAYS) return { text: `No edits in ${days} days`, late: true }
  return { text: `Edited ${editWhen(last.createdAt, now)}`, late: false }
}

export function daysTo(deadline: string | undefined, today: string): number | undefined {
  return deadline ? daysBetween(today, deadline) : undefined
}

/** "Jan 1 · 27 days left", "Dec 5 · today", "Dec 2 · 3 days ago". */
export function deadlineLine(deadline: string, today: string): string {
  const days = daysBetween(today, deadline)
  const rest = days === 0 ? 'today' : days > 0 ? `${plural(days, 'day')} left` : `${plural(-days, 'day')} ago`
  return `${monthDay(deadline)} · ${rest}`
}

export interface DayChange {
  day: string
  added: number
  cut: number
  /** The last version of the day. */
  versionId: string
  name?: string
  /** The version before the day's first, to compare against. Absent for the essay's first day. */
  previousVersionId?: string
}

/** One entry per day in the last `days` days (today included) that has a change, oldest first. */
export function lastDays(e: Pick<EssayFacts, 'versions'>, today: string, days = 14): DayChange[] {
  const from = addDays(today, -(days - 1))
  const out: DayChange[] = []
  e.versions.forEach((v, i) => {
    const day = localDay(v.createdAt)
    if (day < from || day > today) return
    const entry = out.at(-1)
    if (entry && entry.day === day) {
      entry.added += v.added
      entry.cut += v.cut
      entry.versionId = v.id
      entry.name = v.name
      return
    }
    out.push({ day, added: v.added, cut: v.cut, versionId: v.id, name: v.name, previousVersionId: e.versions[i - 1]?.id })
  })
  return out
}

/**
 * "3 edits · last night, 42 words added". The count is the versions in the
 * last 14 days; the rest is the latest day's change: words added, else words
 * cut. With nothing in the last 14 days: "No edits in 14 days".
 */
export function lastDaysLine(e: Pick<EssayFacts, 'versions'>, today: string): string {
  const from = addDays(today, -13)
  const recent = e.versions.filter((v) => {
    const day = localDay(v.createdAt)
    return day >= from && day <= today
  })
  const latest = recent.at(-1)
  if (!latest) return 'No edits in 14 days'
  const day = lastDays(e, today).at(-1)
  // `today` has no time of day, so "last night" is read against the end of today.
  const when = editWhen(latest.createdAt, `${today}T23:59:59`)
  const words = day && day.added > 0 ? `, ${plural(day.added, 'word')} added` : day && day.cut > 0 ? `, ${plural(day.cut, 'word')} cut` : ''
  return `${plural(recent.length, 'edit')} · ${when}${words}`
}

export function needsYou(e: EssayFacts): NeedsYou | undefined {
  if (e.reviewFinished) return 'review_finished'
  if (e.question) return 'question'
  if (e.stepFinishedAt) return 'step_finished'
  const newest = lastVersion(e)
  if (newest?.authorKind === 'student' && newest.id !== e.seenVersionId) return 'new_draft'
  if (!e.seenAt && !e.seenVersionId && e.versions.some((v) => v.authorKind === 'student')) return 'new_draft'
  return undefined
}

export function waitingOnStudent(e: EssayFacts): boolean {
  if (isFinal(e)) return false
  return openStep(e)?.whose === 'student' || turnOf(e.status) === 'student'
}

/** The day of the last edit or plan save, whichever is later. */
function lastActivity(e: EssayFacts): string | undefined {
  const days = [lastVersion(e)?.createdAt, e.planSavedAt].filter((d): d is string => !!d).map(localDay)
  return days.sort().at(-1)
}

/** Not final, has text or a plan, and nothing saved for more than STALL_DAYS days. */
export function stalled(e: EssayFacts, today: string): boolean {
  if (isFinal(e) || (e.count === 0 && !e.hasPlan)) return false
  const last = lastActivity(e)
  // With no date at all there is nothing to say it stopped.
  return last !== undefined && daysBetween(last, today) > STALL_DAYS
}

/** The open step: who, what, when. "Tue" within the week, "Dec 12" beyond, "Today", "overdue". */
export function nextLine(e: EssayFacts, today: string): { who: string; what: string; when: string; late: boolean } | undefined {
  if (isFinal(e)) return { who: '', what: 'Done', when: '', late: false }
  const step = openStep(e)
  if (!step) return undefined
  const who = step.whose === 'student' ? e.studentFirstName : 'You'
  if (!step.due) return { who, what: step.what, when: '', late: false }
  const days = daysBetween(today, step.due)
  if (days < 0) return { who, what: step.what, when: 'overdue', late: true }
  const when = days === 0 ? 'Today' : days < 7 ? WEEKDAY.format(parseISODate(step.due)) : monthDay(step.due)
  return { who, what: step.what, when, late: false }
}

// ── A student's essays ───────────────────────────────────────────────────────

export interface StudentSummary {
  total: number
  byStage: Record<EssayStage, number>
  stageLine: string
  nextDeadline?: { date: string; days: number; notFinal: number; line: string; notFinalLine: string }
  needYou: number
  waiting: number
  stalled: number
}

/**
 * The summary line of a student's essays. `notFinal` counts the essays due on
 * the next deadline that are not final.
 */
export function studentSummary(essays: EssayFacts[], today: string): StudentSummary {
  const byStage = Object.fromEntries(ESSAY_STAGES.map((s) => [s, 0])) as Record<EssayStage, number>
  for (const e of essays) byStage[stageOf(e)]++
  const stageLine = ESSAY_STAGES.map((s) => `${byStage[s]} ${STAGE_LABEL[s].toLowerCase()}`).join(' · ')
  const open = essays.filter((e) => !isFinal(e) && e.deadline !== undefined && e.deadline >= today)
  const date = open.map((e) => e.deadline as string).sort()[0]
  let nextDeadline: StudentSummary['nextDeadline']
  if (date) {
    const days = daysBetween(today, date)
    const notFinal = open.filter((e) => e.deadline === date).length
    nextDeadline = { date, days, notFinal, line: `Next deadline ${monthDay(date)} · ${days === 0 ? 'today' : plural(days, 'day')}`, notFinalLine: `${plural(notFinal, 'essay')} not final` }
  }
  return {
    total: essays.length,
    byStage,
    stageLine,
    nextDeadline,
    needYou: essays.filter((e) => needsYou(e) !== undefined).length,
    waiting: essays.filter(waitingOnStudent).length,
    stalled: essays.filter((e) => stalled(e, today)).length,
  }
}

export type EssayFilter = 'all' | 'needs_you' | 'waiting' | 'stalled'

export function filterEssays(essays: EssayFacts[], filter: EssayFilter, today: string): EssayFacts[] {
  if (filter === 'needs_you') return essays.filter((e) => needsYou(e) !== undefined)
  if (filter === 'waiting') return essays.filter(waitingOnStudent)
  if (filter === 'stalled') return essays.filter((e) => stalled(e, today))
  return [...essays]
}

export interface EssayGroup {
  key: string
  name: string
  warn: boolean
  finalLine: string
  essays: EssayFacts[]
}

/**
 * The Essays tab's groups. A group warns when its soonest deadline is within
 * SOON_DAYS days (or past) and not every essay in it is final; that rule is
 * the same for all three groupings.
 */
export function groupEssays(essays: EssayFacts[], by: 'deadline' | 'college' | 'kind', today: string): EssayGroup[] {
  const buckets = new Map<string, { name: string; essays: EssayFacts[] }>()
  const put = (key: string, name: string, e: EssayFacts) => {
    const bucket = buckets.get(key) ?? { name, essays: [] }
    bucket.essays.push(e)
    buckets.set(key, bucket)
  }
  for (const e of essays) {
    if (by === 'deadline') put(e.deadline ?? 'none', e.deadline ? deadlineLine(e.deadline, today) : 'No deadline', e)
    else if (by === 'college') {
      // A college on the list keys by its id; a target like "Common App" keys by its name.
      const key = e.collegeId ? `college:${e.collegeId}` : e.forName ? `for:${e.forName}` : 'none'
      put(key, e.forName ?? 'No college', e)
    } else {
      const kind = e.promptKind ?? 'other'
      put(kind, PROMPT_KIND_LABEL[kind], e)
    }
  }
  const soonest = (list: EssayFacts[]) => list.map((e) => e.deadline).filter((d): d is string => !!d).sort()[0]
  const groups: EssayGroup[] = [...buckets.entries()].map(([key, b]) => {
    const list = [...b.essays].sort(byDeadlineThenName)
    const finals = list.filter(isFinal).length
    const first = soonest(list)
    const days = daysTo(first, today)
    let name = b.name
    if (by === 'college' && first && list.every((e) => e.deadline === first)) name += ` · ${monthDay(first)}`
    return { key, name, warn: days !== undefined && days <= SOON_DAYS && finals < list.length, finalLine: `${finals} of ${list.length} final`, essays: list }
  })
  if (by === 'kind') return groups.sort((a, b) => b.essays.length - a.essays.length || a.name.localeCompare(b.name))
  return groups.sort((a, b) => compareDeadline(soonest(a.essays), soonest(b.essays)) || a.name.localeCompare(b.name))
}

/**
 * Where an essay could start from. A prompt kind of "other" matches nothing:
 * two "other" prompts say nothing about being alike.
 */
export function reuseLine(e: EssayFacts, all: EssayFacts[]): { text: string; essay: { id: string; name: string }; stage?: string } | undefined {
  if (e.startedFrom) return { text: `Started from ${e.startedFrom.name}`, essay: { id: e.startedFrom.id, name: e.startedFrom.name } }
  if (e.count > 0 || !e.promptKind || e.promptKind === 'other') return undefined
  const rank = (x: EssayFacts) => ESSAY_STAGES.indexOf(stageOf(x))
  const best = all
    .filter((x) => x.id !== e.id && x.studentId === e.studentId && x.promptKind === e.promptKind && x.count > 0)
    .sort((a, b) => rank(b) - rank(a) || b.count - a.count)[0]
  if (!best) return undefined
  const stage = STAGE_LABEL[stageOf(best)].toLowerCase()
  return { text: `Same kind of prompt as ${best.name} (${stage})`, essay: { id: best.id, name: best.name }, stage }
}

export function missingColleges(essays: EssayFacts[], colleges: { id: string; name: string }[]): { id: string; name: string }[] {
  const have = new Set(essays.map((e) => e.collegeId).filter(Boolean))
  return colleges.filter((c) => !have.has(c.id))
}
