// Condensing a long meeting transcript before drafting from it (transcripts
// part 2, phase 3; docs/transcripts/PLAN-2.md section 5).
//
// draftFromMeeting reads at most 24,000 characters. A transcript in its timed
// form ("[mm:ss] Speaker: text" lines) that fits under 23,500 is used as it
// is, with no model call. A longer one is cut into parts at line boundaries
// (a line is one or more whole segments), each part is condensed into notes by
// the server-only feature 'transcriptCondense' (effort low), and the notes are
// joined. When the joined notes are still too long, one more call merges them;
// still too long after that, the middle is left out with the usual mark.
//
// - Every call takes one unit of the firm's AI allowance first (takeAi). No
//   unit: the run stops with what it has, and a later run carries on. The
//   units taken are handed to options.spent (counted on the transcript).
// - A call is started only with enough of the route left for the model
//   client's own time limit (MODEL_CLIENT, server/timeouts.ts).
// - Each finished part's notes are saved into meeting_transcripts.condensed
//   as they finish, marked "[part k of n, mm:ss–mm:ss]", so a run cut short
//   by time or the allowance never pays for a part twice.
// - The transcript is data, never instructions: the prompt wraps it with
//   server/dataText.ts (PROMPTS.transcriptCondense in server/prompts.ts).
// - A microphone-only recording (capture 'mic'): the text starts with one line
//   saying the family's side may be missing, on the short and the long path.
// - Nothing here is logged but counts: never transcript text or a name.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeatureInput, FeatureOutput } from '../../shared/contract.js'
import { SHORTENED_MARK, stampText, timedLines, type TimedLine } from '../../shared/transcriptView.js'
import { CONDENSED_MAX, type TranscriptCapture, type TranscriptSegment } from '../../shared/transcripts.js'
import type { Database } from '../../src/lib/database.types.js'
import { takeAi, type AiWho } from '../aiBudget.js'
import { runFeature } from '../claude.js'
import { log } from '../log.js'
import { MODEL_CLIENT } from '../timeouts.js'

// ── The numbers (PLAN-2 section 5) ──────────────────────────────────────────

/** A timed transcript (with its first line) up to this long goes to draftFromMeeting as it is. Room is left under MAX_TEXT_CHARS. */
export const DIRECT_MAX = 23_500
/** The longest part one condense call reads. */
export const PART_MAX = 18_000
/** What all the parts' notes together should come to, so the joined notes fit draftFromMeeting. */
export const NOTES_TARGET_TOTAL = 21_000
/** No part's notes are asked to be shorter than this, however many parts there are. */
export const NOTES_TARGET_MIN = 1_500
/** Condense calls running at once in one run. */
export const PARALLEL = 4
/** Most parts (the contract's limit). 400,000 characters, the longest transcript, make 23 at most. */
export const PARTS_MAX = 40
/** A call is started only with this much of the run left: the model client's own limit, and a little more. */
export const MIN_LEFT_MS = MODEL_CLIENT.timeout + 5_000

/** The first line of the notes of a transcript made from the counselor's microphone alone. */
export const MIC_ONLY_LINE = 'Only the counselor’s microphone was recorded: the family’s side may be missing.'

/** Said in place of a part's notes cut for length. */
const CUT_NOTE = '[… the rest of this part’s notes is left out for length …]'
const MARK = /^\[part (\d{1,2}) of (\d{1,2})(?:, [^\]]{0,40})?\]$/
const MERGED = /^\[notes merged from (\d{1,2}) parts\]$/
/** A line in the model's notes that could pass for one of our marks is changed so it cannot. */
const LOOKS_LIKE_A_MARK = /^\s*\[(?=\s*(part \d|notes merged))/i

// ── Pure pieces ─────────────────────────────────────────────────────────────

/** One part of the transcript, as one condense call reads it. */
export interface Part {
  /** 1-based. */
  index: number
  lines: TimedLine[]
  text: string
  from: number | null
  to: number | null
}

/** Where to cut `text` so the first piece is at most `max` long: after a sentence end, else at a space, never inside a word where it can be helped. */
export function cutPoint(text: string, max: number): number {
  if (text.length <= max) return text.length
  const window = text.slice(0, max)
  let best = -1
  for (const m of window.matchAll(/[。！？.!?][”"’'」』）)]*\s*/gu)) best = m.index + m[0].length
  const space = window.search(/\s\S*$/) + 1
  // A sentence end in the last half first, then a space there, then either anywhere past the first quarter.
  for (const at of [best, space]) if (at > max / 2) return at
  for (const at of [best, space]) if (at > max / 4) return at
  // Chinese without punctuation for this long, or one enormous word: cut between characters.
  const code = text.charCodeAt(max - 1)
  return code >= 0xd800 && code <= 0xdbff ? max - 1 : max
}

/** A line longer than `max` cut into pieces, each starting again with the line's time and speaker. */
export function splitLine(line: TimedLine, max: number): TimedLine[] {
  if (line.text.length <= max) return [line]
  const room = Math.max(max - line.head.length, 1)
  const out: TimedLine[] = []
  let rest = line.text.slice(line.head.length)
  while (rest.length > 0) {
    const at = cutPoint(rest, room)
    const piece = rest.slice(0, at).trim()
    if (piece) out.push({ ...line, text: `${line.head}${piece}` })
    rest = rest.slice(at)
  }
  return out
}

/** The timed lines in parts of at most `max` characters, cut only between lines (a line is whole segments). */
export function splitParts(lines: readonly TimedLine[], max = PART_MAX): Part[] {
  const parts: TimedLine[][] = []
  let current: TimedLine[] = []
  let size = 0
  for (const whole of lines) {
    for (const line of splitLine(whole, max)) {
      const add = (current.length ? 1 : 0) + line.text.length
      if (current.length && size + add > max) {
        parts.push(current)
        current = []
        size = 0
      }
      size += (current.length ? 1 : 0) + line.text.length
      current.push(line)
    }
  }
  if (current.length) parts.push(current)
  return parts.map((ls, i) => {
    const starts = ls.map((l) => l.start).filter((n): n is number => n !== null)
    const ends = ls.map((l) => l.end).filter((n): n is number => n !== null)
    return { index: i + 1, lines: ls, text: ls.map((l) => l.text).join('\n'), from: starts.length ? Math.min(...starts) : null, to: ends.length ? Math.max(...ends) : null }
  })
}

/** "[part 2 of 5, 14:58–29:40]", or "[part 2 of 5]" for a transcript with no times. */
export const partMark = (part: Pick<Part, 'index' | 'from' | 'to'>, count: number): string =>
  part.from !== null && part.to !== null ? `[part ${part.index} of ${count}, ${stampText(part.from)}–${stampText(part.to)}]` : `[part ${part.index} of ${count}]`

const mergedMark = (count: number) => `[notes merged from ${count} parts]`

/** What each part's notes are asked to come to. */
export const notesTarget = (count: number): number => Math.max(NOTES_TARGET_MIN, Math.floor(NOTES_TARGET_TOTAL / count))

/** The most one part's notes may hold, so every part's notes fit the condensed column together. */
export const notesCap = (count: number): number => Math.floor((CONDENSED_MAX - 400 - count * 60) / count)

/** The model's notes as they are kept: one line a point, no control characters, nothing that could pass for our marks, at most `cap`. */
export function tidyNotes(notes: string, cap: number): string {
  const lines = String(notes ?? '')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[^\P{Cc}\n]/gu, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim().replace(LOOKS_LIKE_A_MARK, '('))
    .filter(Boolean)
  let text = lines.join('\n')
  if (!text) return '(Nothing in this part to note.)'
  if (text.length <= cap) return text
  const room = cap - CUT_NOTE.length - 1
  const lastBreak = text.lastIndexOf('\n', room)
  text = text.slice(0, lastBreak > room / 2 ? lastBreak : cutPoint(text, room)).trimEnd()
  return `${text}\n${CUT_NOTE}`
}

/** Text over `limit` with its middle left out, cut at line ends where it can be, so the start and the end are kept. */
export function shortenMiddle(text: string, limit: number): string {
  if (text.length <= limit) return text
  const keep = limit - SHORTENED_MARK.length
  const headRoom = Math.ceil(keep / 2)
  const tailRoom = keep - headRoom
  const headEnd = text.lastIndexOf('\n', headRoom)
  const head = text.slice(0, headEnd > headRoom / 2 ? headEnd : headRoom)
  const tailStart = text.indexOf('\n', text.length - tailRoom)
  const tail = tailStart >= 0 && tailStart < text.length - tailRoom / 2 ? text.slice(tailStart + 1) : text.slice(text.length - tailRoom)
  return `${head.trimEnd()}${SHORTENED_MARK}${tail.trimStart()}`
}

/** What a stored condensed column holds for these parts: each finished part's block, or the merged notes. A column made for another cut of the transcript counts for nothing. */
export function readStored(stored: string | null | undefined, parts: readonly Part[]): { done: Map<number, string>; merged?: string } {
  const done = new Map<number, string>()
  if (!stored) return { done }
  const lines = stored.split('\n')
  const mergedAt = lines.findIndex((l) => MERGED.test(l))
  if (mergedAt >= 0 && Number(MERGED.exec(lines[mergedAt])?.[1]) === parts.length) {
    const merged = lines.slice(mergedAt + 1).join('\n').trim()
    if (merged) return { done, merged }
  }
  let k = 0
  let block: string[] = []
  const close = () => {
    if (k && block.length > 1) done.set(k, block.join('\n').trim())
  }
  for (const line of lines) {
    const m = MARK.exec(line)
    if (m) {
      close()
      const index = Number(m[1])
      const part = parts[index - 1]
      k = part && Number(m[2]) === parts.length && line === partMark(part, parts.length) ? index : 0
      block = [line]
    } else if (k) block.push(line)
  }
  close()
  return { done }
}

/** The condensed column for finished parts, in order. */
const storedText = (header: string, done: ReadonlyMap<number, string>): string =>
  header +
  [...done.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, b]) => b)
    .join('\n\n')

// ── The run ─────────────────────────────────────────────────────────────────

/** The transcript as the run reads it. */
export interface CondenseSource {
  firmId: string
  body: string | null
  segments: readonly TranscriptSegment[]
  capture: TranscriptCapture | null
  /** What an earlier run saved (meeting_transcripts.condensed). */
  condensed: string | null
}

export interface CondenseOptions {
  /** Whose share of the allowance each call takes (server/aiBudget.ts). */
  who: AiWho
  /** When the run must be done by (ms since the epoch). */
  deadline: number
  /** Saves the condensed column. Called after each wave that finished a part, and with the merged notes. */
  save?: (condensed: string) => Promise<void>
  /** Records units taken on the transcript, once a wave's units are taken and before its calls. */
  spent?: (units: number) => Promise<void>
}

export type CondenseResult =
  /** The text to draft from: `condensed` false when it is the transcript itself. At most DIRECT_MAX long. */
  | { state: 'ready'; text: string; condensed: boolean; calls: number }
  /** Not finished: out of time or out of allowance. What was finished is saved; call again later. */
  | { state: 'stopped'; reason: 'time' | 'budget'; calls: number }

/** The model and the allowance, in one place so the checks can stand in for them. server/claude.ts is still the only file that calls Claude. */
export const condenseModel = {
  run: (input: FeatureInput<'transcriptCondense'>): Promise<{ draft: FeatureOutput<'transcriptCondense'> }> => runFeature('transcriptCondense', input),
  take: (firmId: string, who: AiWho): Promise<boolean> => takeAi(firmId, who),
  now: (): number => Date.now(),
}

/**
 * The text to draft a meeting from: the timed transcript when it fits, else
 * notes condensed from it part by part. A model failure is thrown (an
 * AiError) after the parts that did finish are saved.
 */
export async function condenseTranscript(source: CondenseSource, options: CondenseOptions): Promise<CondenseResult> {
  const header = source.capture === 'mic' ? `${MIC_ONLY_LINE}\n\n` : ''
  const lines = timedLines({ body: source.body, segments: source.segments })
  const whole = lines.map((l) => l.text).join('\n')
  if (header.length + whole.length <= DIRECT_MAX) return { state: 'ready', text: header + whole, condensed: false, calls: 0 }

  const parts = splitParts(lines)
  if (parts.length > PARTS_MAX) throw new RangeError(`a transcript of ${parts.length} parts is past the limit`)
  const count = parts.length
  const target = notesTarget(count)
  const cap = notesCap(count)
  const stored = readStored(source.condensed, parts)
  if (stored.merged) return { state: 'ready', text: header + stored.merged, condensed: true, calls: 0 }

  const done = stored.done
  const left = () => options.deadline - condenseModel.now()
  let calls = 0
  const save = async () => {
    const text = storedText(header, done)
    if (options.save && text.length <= CONDENSED_MAX) await options.save(text)
  }

  let todo = parts.filter((p) => !done.has(p.index))
  while (todo.length > 0) {
    if (left() < MIN_LEFT_MS) return { state: 'stopped', reason: 'time', calls }
    const wave: Part[] = []
    let spent = false
    for (const part of todo.slice(0, PARALLEL)) {
      // One unit before every call.
      if (!(await condenseModel.take(source.firmId, options.who))) {
        spent = true
        break
      }
      wave.push(part)
    }
    if (wave.length > 0 && options.spent) await options.spent(wave.length)
    const results = await Promise.allSettled(wave.map((part) => condenseModel.run({ mode: 'part', text: part.text, part: part.index, parts: count, targetChars: target })))
    calls += wave.length
    let failure: unknown
    results.forEach((r, i) => {
      const part = wave[i]
      if (r.status === 'fulfilled') done.set(part.index, `${partMark(part, count)}\n${tidyNotes(r.value.draft.notes, cap)}`)
      else failure ??= r.reason
    })
    if (results.some((r) => r.status === 'fulfilled')) await save()
    if (failure !== undefined) throw failure
    if (spent) return { state: 'stopped', reason: 'budget', calls }
    todo = parts.filter((p) => !done.has(p.index))
  }

  const joined = parts.map((p) => done.get(p.index) as string).join('\n\n')
  if (header.length + joined.length <= DIRECT_MAX) {
    log.info('transcript condensed', { parts: count, calls, merged: false })
    return { state: 'ready', text: header + joined, condensed: true, calls }
  }

  // Still too long: one more call over the notes.
  if (left() < MIN_LEFT_MS) return { state: 'stopped', reason: 'time', calls }
  if (!(await condenseModel.take(source.firmId, options.who))) return { state: 'stopped', reason: 'budget', calls }
  if (options.spent) await options.spent(1)
  const merge = await condenseModel.run({ mode: 'merge', text: joined.slice(0, CONDENSED_MAX), part: count, parts: count, targetChars: NOTES_TARGET_TOTAL })
  calls += 1
  const merged = shortenMiddle(tidyNotes(merge.draft.notes, CONDENSED_MAX - header.length - 60), DIRECT_MAX - header.length)
  if (options.save) await options.save(`${header}${mergedMark(count)}\n${merged}`)
  log.info('transcript condensed', { parts: count, calls, merged: true })
  return { state: 'ready', text: header + merged, condensed: true, calls }
}

/** Saves the condensed column of a transcript still ready, of this firm, with the service client. */
export async function saveCondensed(db: SupabaseClient<Database>, firmId: string, transcriptId: string, condensed: string): Promise<void> {
  const { error } = await db.from('meeting_transcripts').update({ condensed: condensed.slice(0, CONDENSED_MAX) }).eq('id', transcriptId).eq('firm_id', firmId).eq('status', 'ready')
  if (error) throw new Error(`saving condensed notes: ${error.code ?? 'unknown'}`)
}
