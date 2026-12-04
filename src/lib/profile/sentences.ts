// What the app has counted about how a counselor works, written out for them:
// one plain sentence a value, each with the count behind it. Settings, "How I
// work" lists these, each with "Forget this".
//
// A sentence states a number. It never judges it: no "only", "just" or "rarely".
// A value that is absent has no sentence.

import type { ISODate } from '../dates'
import { DRAFT_KINDS, type DraftKind, type LearnedKey, type LearnedProfile, type ObservationKind } from './types'

export interface LearnedSentence {
  key: LearnedKey
  text: string
}

/** "1 meeting", "5 meetings". */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** "a, b and c". */
const listed = (words: readonly string[]) => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

/** Days of the week as a run ("Monday to Friday") when they are consecutive, else a list. The week is read from Monday. */
export function daysPhrase(days: readonly number[]): string {
  const order = [1, 2, 3, 4, 5, 6, 0]
  const have = order.filter((d) => days.includes(d))
  if (!have.length) return ''
  if (have.length === 7) return 'every day'
  const positions = have.map((d) => order.indexOf(d))
  const run = positions.every((p, i) => i === 0 || p === positions[i - 1] + 1)
  if (run && have.length >= 3) return `${WEEKDAY[have[0]]} to ${WEEKDAY[have[have.length - 1]]}`
  return listed(have.map((d) => WEEKDAY[d]))
}

/** An hour of the day as a clock reads it: 9 is "9am", 18 is "6pm", 0 and 24 are "midnight", 12 is "noon". */
export function hourPhrase(hour: number): string {
  const h = ((Math.round(hour) % 24) + 24) % 24
  if (h === 0) return 'midnight'
  if (h === 12) return 'noon'
  return h < 12 ? `${h}am` : `${h - 12}pm`
}

/** How long a draft waits: under an hour, hours, or days from two days up. */
function waitPhrase(hours: number): string {
  if (hours < 1) return 'under an hour'
  if (hours < 48) return count(Math.round(hours), 'hour')
  return count(Math.round(hours / 24), 'day')
}

/** Each kind of draft, as several of them are called. */
export const DRAFT_KIND_PLURAL: Record<DraftKind, string> = {
  meeting_notes: 'sets of meeting notes',
  task: 'draft tasks',
  parent_update: 'parent updates',
  recap: 'recaps',
  parent_report: 'parent reports',
  weekly_text: 'weekly texts',
  reminder_upcoming: 'reminders before a due date',
  reminder_late: 'reminders about a late task',
  assistant: 'assistant drafts',
}

/** What each kind of observation is about, for "Stopped: …" in How I work. */
export const OBSERVATION_LABEL: Record<ObservationKind, string> = {
  rhythm: 'a student past their usual time between meetings',
  quiet: 'a student with open tasks and no recent work',
  promise: 'something you said you would do after a meeting',
  update_missed: 'a meeting with no parent update',
  usual_task: 'a usual task not yet assigned after a meeting',
  deadline_cluster: 'several students with a deadline in the same two weeks',
  heavy_day: 'a full day of meetings tomorrow',
  waiting: 'drafts waiting longer than usual',
  reply_waiting: 'a reply from a family not yet read',
  trusted: 'reminders you approve as written',
}

/**
 * Every learned value as a sentence, in the order the page lists them: the
 * counselor's own habits first, then each student they have a rhythm with.
 * `students` gives the names; a student no longer in the firm has no sentence.
 */
export function learnedSentences(learned: LearnedProfile, students: readonly { id: string; firstName: string }[], _today?: ISODate): LearnedSentence[] {
  const out: LearnedSentence[] = []
  const say = (key: LearnedKey, text: string) => out.push({ key, text })

  const { meetingMinutes, workDays, workHours, draftWaitHours, taskLeadDays, parentUpdateShare, longestQuietDays } = learned
  if (meetingMinutes) say('meetingMinutes', `Your meetings usually run ${count(Math.round(meetingMinutes.value), 'minute')}, from ${count(meetingMinutes.n, 'meeting')}.`)
  if (workDays && daysPhrase(workDays.value)) say('workDays', `You usually work in Platinum ${workDays.value.length === 7 ? '' : 'on '}${daysPhrase(workDays.value)}, from ${count(workDays.n, 'action')}.`)
  if (workHours) say('workHours', `You usually work in Platinum from ${hourPhrase(workHours.value.from)} to ${hourPhrase(workHours.value.to)}, from ${count(workHours.n, 'action')}.`)
  if (draftWaitHours) say('draftWaitHours', `A draft usually waits ${waitPhrase(draftWaitHours.value)} before you decide it, from ${count(draftWaitHours.n, 'draft')}.`)
  if (parentUpdateShare) say('parentUpdateShare', `A parent update followed ${Math.round(parentUpdateShare.value * 100)}% of your last ${count(parentUpdateShare.n, 'meeting')}.`)
  for (const task of learned.usualTasks ?? []) say(`usualTask:${task.key}`, `After a meeting you often assign “${task.title}”: ${count(task.n, 'time')} in ${count(task.meetings, 'meeting')}.`)
  if (taskLeadDays) say('taskLeadDays', `Tasks from a meeting are usually due ${count(Math.round(taskLeadDays.value), 'day')} later, from ${count(taskLeadDays.n, 'task')}.`)
  if (longestQuietDays) say('longestQuietDays', `The longest you usually go between days of work on one student is ${count(Math.round(longestQuietDays.value), 'day')}, from ${count(longestQuietDays.n, 'student')}.`)

  for (const kind of DRAFT_KINDS) {
    const tally = learned.drafts?.[kind]
    if (!tally || tally.n <= 0) continue
    say(`drafts:${kind}`, `Of your last ${tally.n} ${DRAFT_KIND_PLURAL[kind]}, you approved ${tally.unchanged} as written, changed ${tally.edited} and discarded ${tally.discarded}.`)
  }

  for (const student of students) {
    const gap = learned.students?.[student.id]?.usualGapDays
    const meetings = learned.students?.[student.id]?.meetings ?? 0
    if (!gap) continue
    say(`student:${student.id}`, `You usually meet ${student.firstName} every ${count(Math.round(gap.value), 'day')}, from ${count(meetings || gap.n, 'meeting')}.`)
  }
  return out
}

/** One line for a learned list with nothing in it yet: what will appear, not a blank and not zeros. */
export const NOTHING_LEARNED = 'Nothing yet. As you use Platinum, what it counts will show here: how often you meet each student, how long a draft waits for you, and what you usually assign after a meeting.'
