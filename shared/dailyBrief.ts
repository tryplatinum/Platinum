// The morning summary at the top of Today's briefing (docs/daily-brief/PLAN.md),
// as the browser and the server both read it: the one server-run action on
// POST /api/ai (todayBrief), what it takes and what it answers, the limits,
// and the quiet line shown when there is no summary. The writing itself is
// server/dailyBrief/run.ts.
//
// The answer carries the lines and where each links to. Never the facts the
// lines were written from, and never a student's or parent's text.

import { z } from 'zod'

export const DAILY_BRIEF_INPUTS = {
  /** The caller's summary for the firm's day: the stored one, or written now. `again`: "Write again". */
  todayBrief: z.object({ again: z.literal(true).optional() }),
} as const

export type DailyBriefFeature = keyof typeof DAILY_BRIEF_INPUTS
export const DAILY_BRIEF_FEATURES = Object.keys(DAILY_BRIEF_INPUTS) as DailyBriefFeature[]
export const isDailyBriefFeature = (feature: string): feature is DailyBriefFeature => (DAILY_BRIEF_FEATURES as string[]).includes(feature)

/** The most lines a summary keeps. */
export const BRIEF_LINES = 5
/** Fewer sentences than this left after the grounding check dropped one (server/dailyBrief/shape.ts): no summary, only the count lines and the quiet line. A one-sentence answer with nothing dropped shows as is. */
export const BRIEF_MIN_LINES = 2
/** A line's text is cut here, on a word. */
export const BRIEF_LINE_MAX = 160
/** Writes in one day: the first and two "Write again". */
export const BRIEF_WRITES = 3
/** Rows of a day older than this are removed (on write and in the dispatcher's sweep). */
export const BRIEF_KEEP_DAYS = 14
/** A row left "writing" longer than this is taken over: the request that held it was cut off. */
export const BRIEF_STALE_MS = 2 * 60_000

/** Where a line may link to. The model names one; a line about a fact links where the fact does. */
export const BRIEF_PLACES = ['meeting', 'promise', 'student', 'essay', 'inbox', 'follow_ups', 'billing'] as const
export type BriefPlace = (typeof BRIEF_PLACES)[number]

// ── The facts (input to the model) ──────────────────────────────────────────
// Worked out by our code (server/dailyBrief/facts.ts) from the caller's own
// caseload. Counts, dates, first names, titles and promise lines cut short:
// never essay text, message text, a transcript, notes, a surname, an address.

const fid = z.string().regex(/^[a-z]\d{1,2}$/)
const first = z.string().max(40)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
/** A promise's words or an agreed line, cut to this. */
export const BRIEF_PROMISE_CHARS = 120
/** An essay title, cut to this. */
export const BRIEF_TITLE_CHARS = 80

export const BriefFact = z.discriminatedUnion('kind', [
  z.object({ id: fid, kind: z.literal('meeting'), student: first, time: z.string().regex(/^\d{2}:\d{2}$/), prepped: z.boolean(), agreed: z.array(z.string().max(BRIEF_PROMISE_CHARS)).max(3) }),
  z.object({ id: fid, kind: z.literal('promise'), who: z.enum(['you', 'student', 'parent', 'other']), student: first, what: z.string().max(BRIEF_PROMISE_CHARS), due: date, overdue: z.boolean(), daysLate: z.number().int().min(0) }),
  z.object({ id: fid, kind: z.literal('essay_changed'), student: first, title: z.string().max(BRIEF_TITLE_CHARS), byStudent: z.boolean() }),
  z.object({ id: fid, kind: z.literal('essay_quiet'), student: first, title: z.string().max(BRIEF_TITLE_CHARS), deadline: date, daysQuiet: z.number().int().min(0) }),
  z.object({ id: fid, kind: z.literal('unread'), student: first, messages: z.number().int().min(0), essayThreads: z.number().int().min(0) }),
  z.object({ id: fid, kind: z.literal('attention'), student: first, status: z.enum(['behind', 'slipping']), reason: z.string().max(80) }),
  z.object({ id: fid, kind: z.literal('follow_up'), student: first, waitingOn: z.enum(['student', 'parent']), daysLate: z.number().int().min(0), late: z.boolean() }),
  z.object({ id: fid, kind: z.literal('hours'), count: z.number().int().min(1) }),
])
export type BriefFact = z.infer<typeof BriefFact>
export type BriefFactKind = BriefFact['kind']
/** The most facts one summary is written from. */
export const BRIEF_FACTS = 40

/** A stored line (daily_briefs.lines): the text, the place and fact the model named, and the link our code made. */
export interface StoredBriefLine {
  text: string
  to: BriefPlace
  ref: string
  /** A path inside /app, or "" for a line with nowhere to go. */
  href: string
}

/** The day's summary as stored (daily_briefs.state), plus `off`: the feature is not running here. */
export type BriefState = 'writing' | 'ready' | 'no_facts' | 'allowance' | 'failed' | 'off'

export interface DailyBriefAnswer {
  state: BriefState
  /** The firm's day, "2026-12-07". Empty when off. */
  day: string
  /** On ready; on writing, the lines written before (a "Write again" in progress), if any. */
  lines: { text: string; href: string }[]
  /** When the lines were written (ISO). */
  writtenAt?: string
  /** Writes left today (0 to BRIEF_WRITES). */
  writesLeft: number
  /** A "Write again" that did not write: the earlier lines stay, and this says why. */
  again?: 'failed' | 'allowance' | 'no_facts'
}

/** The quiet line in place of the summary. Never an error box. Empty: show nothing (off, or still writing). */
export const BRIEF_QUIET_LINE: Record<BriefState, string> = {
  ready: 'Nothing to summarise this morning.',
  no_facts: 'Nothing to summarise this morning.',
  allowance: 'No summary today: the firm’s AI allowance is used up.',
  failed: 'The summary couldn’t be written this morning.',
  writing: '',
  off: '',
}

/** A path the browser may follow from a summary line: inside /app only, no scheme, no host. */
export const isBriefHref = (href: string): boolean => href === '' || (/^\/app(?:[/?#]|$)/.test(href) && !/^\/app[^]*\/\//.test(href) && !/[\s\\]/.test(href))
