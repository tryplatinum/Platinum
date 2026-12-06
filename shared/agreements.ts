// "What was agreed" in a meeting, as the counselor reads it (transcripts part
// 2, phase 5). Pure: no database, no model. Used by the meeting screens, the
// next meeting's brief in the browser (BriefCard) and the assistant's
// prepare_meeting_brief.
//
// Counselors only: nothing here is ever put in a message to a family, on the
// student page or on /me.

import type { TranscriptAgreement } from './transcripts.js'
import { clockText } from './transcriptView.js'

/** The few task fields matching needs. */
export interface TaskLike {
  title: string
  status: string
  meetingId?: string | null
  createdOn?: string | null
}

/** Where an agreement stands, when a task matches it: done, or still open. Undefined: no task matches. */
export type AgreementState = 'done' | 'open'

export const WHO_LABEL: Record<TranscriptAgreement['who'], string> = { student: 'Student', parent: 'Parent', counselor: 'Counselor', other: 'Everyone' }

/** "Ines" or "Student". */
export const whoText = (a: Pick<TranscriptAgreement, 'who' | 'name'>): string => a.name?.trim() || WHO_LABEL[a.who]

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'you', 'our', 'his', 'her', 'their', 'will', 'into', 'onto', 'about', 'by', 'to', 'of', 'on', 'in', 'at', 'a', 'an'])

/** Words to compare: Latin words of 3 letters or more less the common ones, and pairs of Chinese characters. */
export function matchWords(text: string): Set<string> {
  const out = new Set<string>()
  const lower = text.toLowerCase()
  for (const w of lower.match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (/\p{Script=Han}/u.test(w)) continue
    const word = w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w
    if (word.length >= 3 && !STOP.has(word)) out.add(word)
  }
  for (const run of lower.match(/\p{Script=Han}+/gu) ?? []) {
    if (run.length === 1) out.add(run)
    for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2))
  }
  return out
}

/** How alike two texts are, 0 to 1: shared words over the shorter one's words (0 with fewer than two shared). */
export function likeness(a: string, b: string): number {
  const x = matchWords(a)
  const y = matchWords(b)
  if (!x.size || !y.size) return 0
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  if (shared < 2 && Math.min(x.size, y.size) > 1) return 0
  return shared / Math.min(x.size, y.size)
}

/** Two texts this alike are the same piece of work. */
export const MATCH_AT = 0.5

/**
 * The task that carries an agreement out, if one does: among the tasks from
 * that meeting first, then any made on or after its day; the most alike, when
 * alike enough.
 */
export function matchingTask<T extends TaskLike>(agreement: Pick<TranscriptAgreement, 'what'>, tasks: readonly T[], meeting: { id: string; date: string }): T | undefined {
  const pools = [tasks.filter((t) => t.meetingId === meeting.id), tasks.filter((t) => t.meetingId !== meeting.id && (t.createdOn ?? '') >= meeting.date)]
  for (const pool of pools) {
    let best: T | undefined
    let score = 0
    for (const t of pool) {
      const s = likeness(agreement.what, t.title)
      if (s >= MATCH_AT && s > score) {
        best = t
        score = s
      }
    }
    if (best) return best
  }
  return undefined
}

export interface AgreedLine {
  who: string
  what: string
  due?: string
  decided: boolean
  atSeconds?: number
  /** Done or still open, when a task matches. */
  state?: AgreementState
}

/** "Last time you agreed": the previous meeting's agreements, each with done or open where a task matches. */
export function lastTimeAgreed(agreements: readonly TranscriptAgreement[], tasks: readonly TaskLike[], meeting: { id: string; date: string }): AgreedLine[] {
  return agreements.map((a) => {
    const task = matchingTask(a, tasks, meeting)
    return {
      who: whoText(a),
      what: a.what,
      ...(a.due ? { due: a.due } : {}),
      decided: a.decided,
      ...(typeof a.at_seconds === 'number' ? { atSeconds: a.at_seconds } : {}),
      ...(task ? { state: task.status === 'done' ? ('done' as const) : ('open' as const) } : {}),
    }
  })
}

/** "What was agreed" as plain text, for Copy as text. The quotes stay out: they are the counselor's to open. */
export function agreementsText(agreements: readonly TranscriptAgreement[], heading: string, day: (iso: string) => string = (iso) => iso): string {
  const lines = agreements.map((a) => {
    const at = typeof a.at_seconds === 'number' ? `[${clockText(a.at_seconds)}] ` : ''
    const due = a.due ? ` By ${day(a.due)}.` : ''
    const open = a.decided ? '' : ' (still open)'
    return `- ${at}${whoText(a)}: ${a.what.trim().replace(/[.。]$/, '')}.${due}${open}`
  })
  return [heading, ...lines].join('\n')
}
