// The counselor's essay queue: what needs reading, what needs an answer, and
// what needs a nudge, across every student. Worked out from `EssayFacts`
// alone; nothing here reads the clock (`today` is YYYY-MM-DD, `now` ISO).
//
// An essay appears at most once: Read wins over Answer (that is the order
// `needsYou` gives), and Nudge only takes what neither took. A final essay
// appears only for an unanswered question, in Answer.

import { type EssayFacts, type QueueGroup, type QueueItem } from '../../shared/essayWorkspace.js'
import { compareDeadline, countLine, cut, daysTo, editWhen, localDay, monthDay, needsYou, plural, SOON_DAYS, STALL_DAYS, stageOf } from './essayProgress.js'
import { daysBetween } from './dates.js'

export interface QueueDeadline {
  date: string
  label: string
  essays: number
  students: number
  soon: boolean
}

export interface EssayQueue {
  read: QueueItem[]
  answer: QueueItem[]
  nudge: QueueItem[]
  heading: string
  deadlines: QueueDeadline[]
}

const due = (e: EssayFacts) => (e.deadline ? `due ${monthDay(e.deadline)}` : undefined)

function item(e: EssayFacts, group: QueueGroup, line: string, action: QueueItem['action'], when?: string, whenLate?: boolean): QueueItem {
  const out: QueueItem = { group, essayId: e.id, studentId: e.studentId, studentName: e.studentName, essayName: e.name, line, action }
  if (when !== undefined) out.when = when
  if (whenLate !== undefined) out.whenLate = whenLate
  return out
}

/** "New draft last night · 84 words changed", "First full draft", and the like. */
function readLine(e: EssayFacts, now: string): string {
  const why = needsYou(e)
  if (why === 'review_finished' && e.reviewFinished) return `Went through your review · ${e.reviewFinished.handled} of ${e.reviewFinished.total} handled`
  if (why === 'step_finished') return cut(e.step ? `Finished the step: ${e.step.what}` : 'Finished the step', 60)
  const { over } = countLine(e.count, e.limit)
  const overText = `${plural(over, e.limit.unit === 'words' ? 'word' : 'character')} over the limit`
  if (!e.seenVersionId && !e.seenAt) return over > 0 ? `First full draft · ${overText}` : 'First full draft'
  // The words changed since the version the counselor last saw (all of them when it is gone).
  const seen = e.seenVersionId ? e.versions.findIndex((v) => v.id === e.seenVersionId) : -1
  const changed = e.versions.slice(seen + 1).reduce((n, v) => n + v.added + v.cut, 0)
  const newest = e.versions.at(-1)
  const when = newest ? ` ${editWhen(newest.createdAt, now)}` : ''
  return `New draft${when} · ${over > 0 ? overText : `${plural(changed, 'word')} changed`}`
}

/** "asked today", "asked yesterday", "asked 2 days ago". */
function askedWhen(at: string, now: string): { text: string; days: number } {
  const days = Math.max(0, daysBetween(localDay(at), localDay(now)))
  return { text: days === 0 ? 'asked today' : days === 1 ? 'asked yesterday' : `asked ${days} days ago`, days }
}

/** The nudge line, or undefined when the essay needs none. */
function nudgeLine(e: EssayFacts, today: string): { line: string; action: QueueItem['action'] } | undefined {
  const step = e.step && !e.step.done ? e.step : undefined
  const last = e.versions.at(-1)
  const quiet = last ? daysBetween(localDay(last.createdAt), today) : undefined
  const overdue = !!step?.due && step.due < today
  if (step && quiet !== undefined && quiet > STALL_DAYS) return { line: `No edits in ${quiet} days${overdue ? ' · step overdue' : ''}`, action: 'remind' }
  if (step && overdue && step.due) return { line: `Step overdue since ${monthDay(step.due)}`, action: 'remind' }
  if (!step && e.count > 0 && last) return { line: `No next step since ${monthDay(last.createdAt)}`, action: 'set_step' }
  return undefined
}

/** Deadline (soonest first, none last), then student, then essay. */
function queueOrder(a: { e: EssayFacts }, b: { e: EssayFacts }): number {
  return compareDeadline(a.e.deadline, b.e.deadline) || a.e.studentName.localeCompare(b.e.studentName) || a.e.name.localeCompare(b.e.name)
}

export function essayQueue(essays: EssayFacts[], today: string, now: string): EssayQueue {
  const groups: Record<QueueGroup, { e: EssayFacts; item: QueueItem }[]> = { read: [], answer: [], nudge: [] }
  for (const e of essays) {
    const final = stageOf(e) === 'final'
    // A final essay's question is still a question; anything else on it waits.
    const why = final && e.question ? 'question' : final ? undefined : needsYou(e)
    if (why === 'new_draft' || why === 'step_finished' || why === 'review_finished') {
      groups.read.push({ e, item: item(e, 'read', readLine(e, now), 'read', due(e)) })
    } else if (why === 'question' && e.question) {
      const asked = askedWhen(e.question.at, now)
      groups.answer.push({ e, item: item(e, 'answer', `“${cut(e.question.body, 78)}”`, 'reply', asked.text, asked.days > 1) })
    } else if (!final) {
      const nudge = nudgeLine(e, today)
      if (nudge) {
        const days = daysTo(e.deadline, today)
        groups.nudge.push({ e, item: item(e, 'nudge', nudge.line, nudge.action, due(e), days !== undefined ? days <= SOON_DAYS : undefined) })
      }
    }
  }
  const sorted = (g: QueueGroup) => [...groups[g]].sort(queueOrder).map((x) => x.item)
  const read = sorted('read')
  const answer = sorted('answer')
  const nudge = sorted('nudge')

  const shown = new Set([...read, ...answer, ...nudge].map((i) => i.essayId))
  const open = essays.filter((e) => stageOf(e) !== 'final')
  const others = open.filter((e) => !shown.has(e.id)).length
  const n = shown.size
  const heading =
    n === 0
      ? `Nothing needs you today. ${others === 1 ? '1 essay is moving.' : `${others} essays are moving.`}`
      : `${n} ${n === 1 ? 'needs' : 'need'} you today.${others === 0 ? '' : others === 1 ? ' 1 other essay is moving and is not shown.' : ` ${others} other essays are moving and are not shown.`}`

  const byDate = new Map<string, EssayFacts[]>()
  for (const e of open) {
    if (!e.deadline || e.deadline < today) continue
    byDate.set(e.deadline, [...(byDate.get(e.deadline) ?? []), e])
  }
  const deadlines = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, list]) => ({ date, label: monthDay(date), essays: list.length, students: new Set(list.map((e) => e.studentId)).size, soon: daysBetween(today, date) <= SOON_DAYS }))

  return { read, answer, nudge, heading, deadlines }
}

/** The first line of a reminder about one essay. The counselor edits it; nothing is sent from here. */
export function reminderLine(item: Pick<QueueItem, 'studentName' | 'essayName' | 'when'>): string {
  const first = item.studentName.split(' ')[0] ?? item.studentName
  const due = item.when?.startsWith('due ') ? `, ${item.when}` : ''
  return `Hi ${first}, a reminder about “${item.essayName}”${due}. `
}
