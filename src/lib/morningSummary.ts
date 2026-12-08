// The morning summary at the top of Today's briefing (docs/daily-brief/PLAN.md
// section 8), as the page shows it: what the server answered (todayBrief, read
// by services/dailyBrief.ts) turned into one of four views. Pure, so the
// checks read it without a browser (scripts/test-daily-brief.ts).
//
//   hidden   nothing at all: the feature is off here, or the page could not ask
//   loading  lines of text held in place while the first answer is on its way
//   lines    the summary (its sentences, read as one paragraph), when it was
//            written, and Write again
//   quiet    one quiet line saying why there is no summary (never an error box)
//
// The count lines under it show the "N promises overdue" line only when there
// is no summary (showOverdueCount), so the two never say the same thing twice.

import { BRIEF_LINES, BRIEF_QUIET_LINE, isBriefHref, type DailyBriefAnswer } from '../../shared/dailyBrief.js'
import { formatDate, formatTime, toISODate } from './dates.js'

/** Lines of paragraph text held for a summary on a day whose answer is not known yet. */
export const RESERVE_UNKNOWN = 3

/** Lines of paragraph text a summary is given at least, so a short one doesn't shrink the box. */
export const PARAGRAPH_ROWS = 3

/** text-body's line height in px: the paragraph and its held space are counted in these lines. */
export const LINE_PX = 24

/** One sentence of the paragraph. */
export interface SummaryLine {
  text: string
  /** A path inside /app, or undefined for a sentence with nowhere to go (shown as plain text). */
  to?: string
}

export interface AgainButton {
  show: boolean
  left: number
  busy: boolean
  /** "Write again (2 left)", or "Writing…" while it works. */
  label: string
  /** For a screen reader: "Write the summary again, 2 left". */
  aria: string
}

export type SummaryView =
  | { kind: 'hidden' }
  | { kind: 'loading'; rows: number }
  | { kind: 'lines'; lines: SummaryLine[]; written: string; again: AgainButton; note: string }
  | { kind: 'quiet'; text: string; again: AgainButton }

export interface SummaryState {
  /** The server's last answer, if any. */
  answer?: DailyBriefAnswer
  /** The first answer is on its way. */
  pending: boolean
  /** Write again is on its way. */
  rewriting: boolean
  /** How many rows to hold while the first answer is on its way (reserveRows). */
  reserve: number
}

/** A line's link, only when it stays inside /app. */
export function lineLink(href: string): string | undefined {
  return href !== '' && isBriefHref(href) ? href : undefined
}

/** Why a Write again that did not write left the earlier lines in place. */
export const AGAIN_NOTE: Record<NonNullable<DailyBriefAnswer['again']>, string> = {
  failed: 'Couldn’t write it again just now. This is the earlier summary.',
  allowance: 'Couldn’t write it again: the firm’s AI allowance is used up.',
  no_facts: 'Nothing new to write from. This is the earlier summary.',
}

function againButton(answer: DailyBriefAnswer, rewriting: boolean): AgainButton {
  const left = Math.max(0, answer.writesLeft)
  // Q9: after "nothing to summarise" there is nothing a second write could say, so no button.
  const show = rewriting || (left > 0 && answer.state !== 'no_facts' && answer.again !== 'no_facts')
  return {
    show,
    left,
    busy: rewriting,
    label: rewriting ? 'Writing…' : `Write again (${left} left)`,
    aria: rewriting ? 'Writing the summary again' : `Write the summary again, ${left} left`,
  }
}

/** "Written this morning at 8:02", in the counselor's own clock. */
export function writtenLine(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return ''
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const h = at.getHours()
  const hhmm = `${String(h).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  const clock = formatTime(hhmm)
  if (toISODate(at) !== toISODate(now)) return `Written ${formatDate(toISODate(at))} at ${clock}`
  // Before 5 in the morning the hour alone is unclear, so it keeps AM.
  if (h < 5) return `Written at ${clock}`
  const part = h < 12 ? 'this morning' : h < 17 ? 'this afternoon' : 'this evening'
  return `Written ${part} at ${clock.replace(/ [AP]M$/, '')}`
}

export function summaryView(state: SummaryState, now: Date = new Date()): SummaryView {
  const { answer, pending, rewriting, reserve } = state
  if (!answer) return pending && reserve > 0 ? { kind: 'loading', rows: reserve } : { kind: 'hidden' }
  if (answer.state === 'off') return { kind: 'hidden' }
  const lines = answer.lines.slice(0, BRIEF_LINES).map((l) => ({ text: l.text, to: lineLink(l.href) }))
  if (lines.length > 0) {
    return { kind: 'lines', lines, written: writtenLine(answer.writtenAt, now), again: againButton(answer, rewriting), note: answer.again && !rewriting ? AGAIN_NOTE[answer.again] : '' }
  }
  // Another tab is writing it: hold the rows, the service asks again.
  if (answer.state === 'writing') return { kind: 'loading', rows: Math.max(1, reserve || RESERVE_UNKNOWN) }
  return { kind: 'quiet', text: BRIEF_QUIET_LINE[answer.state] || BRIEF_QUIET_LINE.failed, again: againButton(answer, rewriting) }
}

/** The count line "N promises overdue" shows only when there is no summary to say it. */
export const showOverdueCount = (view: SummaryView): boolean => view.kind === 'hidden' || view.kind === 'quiet'

/**
 * How many lines of text to hold on the next open, from what the last answer showed:
 * its own count on the same day; on a new day 3 if there was a summary, 1 for a quiet
 * line, none when the feature was off.
 */
export function reserveRows(last: { day: string; rows: number } | undefined, today: string): number {
  if (!last) return RESERVE_UNKNOWN
  if (last.rows <= 0) return 0
  if (last.day === today) return Math.min(BRIEF_LINES, last.rows)
  return last.rows === 1 ? 1 : RESERVE_UNKNOWN
}

/** What to remember for reserveRows: a summary holds PARAGRAPH_ROWS lines of text, a quiet line one. Undefined while it is still loading. */
export function rowsShown(view: SummaryView): number | undefined {
  if (view.kind === 'loading') return undefined
  if (view.kind === 'hidden') return 0
  return view.kind === 'lines' ? PARAGRAPH_ROWS : 1
}

/** The paragraph as it is read: the sentences in order, each followed by one space but the last. */
export function paragraphParts(lines: SummaryLine[]): Array<SummaryLine & { gap: boolean }> {
  return lines.map((line, i) => ({ text: line.text.trim(), to: line.to, gap: i < lines.length - 1 }))
}

/** What a screen reader hears when a Write again finishes. */
export function afterAgain(answer: DailyBriefAnswer | undefined): string {
  if (!answer) return 'The summary couldn’t be written again.'
  if (answer.again) return AGAIN_NOTE[answer.again]
  if (answer.state === 'ready' && answer.lines.length) return 'Summary written again.'
  return BRIEF_QUIET_LINE[answer.state] || 'The summary couldn’t be written again.'
}
