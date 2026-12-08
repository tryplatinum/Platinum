// The morning summary on Today, in the browser: asks the server once per page
// session per day (POST /api/ai todayBrief, server/dailyBrief/run.ts) and keeps
// the answer in memory, so moving between pages does not ask again. "Write
// again" asks with `again: true`. When another tab is writing it, asks again
// every 4 seconds, at most 5 times.
//
// Never an error on screen: an endpoint that is not there (the preview, no key)
// is "off", a request that fails is the quiet "couldn't be written" line.
//
// Kept on this device: only how many rows the last answer showed, under the
// firm and the person (deviceData.ts), so the next open holds that much room
// and nothing below moves. Never a line of the summary.

import { create } from 'zustand'
import type { DailyBriefAnswer } from '../../shared/dailyBrief'
import { onDeviceCleared, scopedKey } from '../lib/deviceData'
import { todayISO } from '../lib/dates'
import { afterAgain, reserveRows } from '../lib/morningSummary'
import { AiUnavailable, callDailyBrief } from './aiClient'

const ROWS_KEY = 'platinum.morningSummary.'
const POLL_MS = 4000
const POLLS = 5

interface BriefState {
  /** `<firm>.<person>.<day>` the answer is for. */
  key?: string
  answer?: DailyBriefAnswer
  pending: boolean
  rewriting: boolean
  /** The polite live region's words after a Write again. */
  said: string
}

const EMPTY: BriefState = { key: undefined, answer: undefined, pending: false, rewriting: false, said: '' }
export const useDailyBrief = create<BriefState>(() => ({ ...EMPTY }))

onDeviceCleared(() => useDailyBrief.setState({ ...EMPTY }))

const failedAnswer = (day: string): DailyBriefAnswer => ({ state: 'failed', day, lines: [], writesLeft: 0 })
const offAnswer: DailyBriefAnswer = { state: 'off', day: '', lines: [], writesLeft: 0 }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The key for this person today, or undefined when nobody is signed in to a firm. */
export function briefKey(firmId?: string, userId?: string): string | undefined {
  return firmId && userId ? `${firmId}.${userId}.${todayISO()}` : undefined
}

/** Asks once for this person and day; again only on a new day or a new person. */
export async function loadBrief(key: string): Promise<void> {
  const now = useDailyBrief.getState()
  if (now.key === key && (now.pending || now.answer)) return
  useDailyBrief.setState({ key, answer: undefined, pending: true, rewriting: false, said: '' })
  let answer: DailyBriefAnswer
  try {
    answer = await callDailyBrief({})
    for (let i = 0; i < POLLS && answer.state === 'writing' && !answer.lines.length; i++) {
      await wait(POLL_MS)
      if (useDailyBrief.getState().key !== key) return
      answer = await callDailyBrief({})
    }
    // Still writing after 20 seconds: the other tab's write was lost; say it quietly.
    if (answer.state === 'writing' && !answer.lines.length) answer = failedAnswer(answer.day)
  } catch (error) {
    answer = error instanceof AiUnavailable ? offAnswer : failedAnswer(todayISO())
  }
  if (useDailyBrief.getState().key !== key) return
  useDailyBrief.setState({ answer, pending: false })
}

/** "Write again". The earlier lines stay on screen until the new ones arrive. */
export async function writeAgain(): Promise<DailyBriefAnswer | undefined> {
  const { key, answer: before, rewriting } = useDailyBrief.getState()
  if (!key || rewriting || !before) return before
  useDailyBrief.setState({ rewriting: true, said: '' })
  let answer: DailyBriefAnswer
  try {
    answer = await callDailyBrief({ again: true })
  } catch {
    // The request itself failed: keep what was there; with lines, say so under them.
    answer = before.lines.length ? { ...before, again: 'failed' } : { ...before, state: 'failed' }
  }
  if (useDailyBrief.getState().key !== key) return undefined
  useDailyBrief.setState({ answer, rewriting: false, said: afterAgain(answer) })
  return answer
}

// ── The rows to hold on the next open ──────────────────────────────────────

/** How many rows to hold for this person today, from what this device saw last. */
export function rowsToHold(firmId?: string, userId?: string): number {
  const key = scopedKey(ROWS_KEY, firmId, userId)
  if (!key) return 0
  try {
    const raw = localStorage.getItem(key)
    const last = raw ? (JSON.parse(raw) as { day?: unknown; rows?: unknown }) : undefined
    const ok = last && typeof last.day === 'string' && typeof last.rows === 'number'
    return reserveRows(ok ? { day: last.day as string, rows: last.rows as number } : undefined, todayISO())
  } catch {
    return reserveRows(undefined, todayISO())
  }
}

/** Remembers how many rows the summary showed today: a count, nothing else. */
export function rememberRows(rows: number, firmId?: string, userId?: string): void {
  const key = scopedKey(ROWS_KEY, firmId, userId)
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify({ day: todayISO(), rows }))
  } catch {
    // Storage off: the next open holds the default.
  }
}
