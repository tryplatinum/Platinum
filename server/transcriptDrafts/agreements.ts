// "What was agreed" from a ready transcript (transcripts part 2, phase 5;
// docs/transcripts/PLAN-2.md sections 4 and 9). The server-only feature
// 'meetingAgreements' (effort low) is asked beside the drafting call in
// run.ts, on the same source (the timed transcript, or the notes condensed
// from it, wrapped as data in server/prompts.ts). Our code then keeps only
// what the transcript says:
//
//   - an agreement whose quote is not found word for word in the transcript
//     (white space and the quote marks around it set aside) is dropped;
//   - its time is the start of the segment holding the quote (code wins over
//     the model); else the model's time when inside the transcript; else none;
//   - a due date must be a real day, else none; lengths are cut to the
//     column's limits; repeats are dropped; at most AGREEMENTS_MAX.
//
// Saved on meeting_transcripts.agreements through save_transcript_drafts, in
// the same transaction as the drafts. Members of the firm read it; it is
// never shown to a student or a family. readAgreements is the one read the
// assistant's prepare_meeting_brief makes, as the counselor (row level security).
//
// Logged: counts only, never a quote, a name or what was agreed.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeatureOutput } from '../../shared/contract.js'
import { AGREEMENTS_MAX, transcriptAgreement, transcriptAgreements, type TranscriptAgreement, type TranscriptSegment } from '../../shared/transcripts.js'
import type { Database } from '../../src/lib/database.types.js'
import { groundAt } from './shape.js'

type Proposed = FeatureOutput<'meetingAgreements'>['agreements'][number]

/** A quote shorter than this (after tidying) proves nothing. */
export const QUOTE_MIN = 8

/** White space squashed, the same on both sides of the comparison. */
const spaced = (text: string) => text.replace(/\s+/g, ' ').trim()
/** The quote marks a model puts around a quote, and a trailing ellipsis, set aside. */
const unquoted = (text: string) => spaced(text).replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '').replace(/(\.\.\.|…)$/, '').trim()

/** The transcript as one text to look quotes up in: its body, and its segments joined (a quote may run across two). */
export function haystack(body: string | null | undefined, segments: readonly TranscriptSegment[]): string {
  return [spaced(body ?? ''), spaced(segments.map((s) => s.text).join(' '))].filter(Boolean).join('\n')
}

const realDay = (value: string | null | undefined): string | undefined =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value) ? value : undefined

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text)

/**
 * The model's agreements, kept only where the transcript bears them out.
 * `dropped` counts the ones left out (for the log: a count, never text).
 */
export function keepAgreements(proposed: readonly Proposed[], transcript: { body: string | null | undefined; segments: readonly TranscriptSegment[] }): { agreements: TranscriptAgreement[]; dropped: number } {
  const text = haystack(transcript.body, transcript.segments)
  const out: TranscriptAgreement[] = []
  const seen = new Set<string>()
  let dropped = 0
  for (const p of proposed) {
    const quote = unquoted(p.quote ?? '')
    const what = spaced(p.what ?? '')
    if (quote.length < QUOTE_MIN || !what || !text.includes(quote)) {
      dropped++
      continue
    }
    // Cut at the column's limit: still a piece of what was said.
    const kept = cut(quote, 200).trim()
    const at = groundAt(kept, p.at, transcript.segments)
    const due = realDay(p.due)
    const row = {
      who: p.who,
      name: p.name?.trim() ? cut(spaced(p.name), 200) : null,
      what: cut(what, 300),
      due: due ?? null,
      decided: Boolean(p.decided),
      at_seconds: at ?? null,
      quote: kept,
    }
    const key = `${row.what.toLowerCase()}|${row.quote}`
    const valid = transcriptAgreement.safeParse(row)
    if (!valid.success || seen.has(key)) {
      dropped++
      continue
    }
    seen.add(key)
    out.push(valid.data)
    if (out.length === AGREEMENTS_MAX) break
  }
  return { agreements: out, dropped }
}

/**
 * The agreements of a meeting's ready transcript, read with the caller's own
 * client (members of the firm only). An empty list when there is none, or
 * before migration 22.
 */
export async function readAgreements(client: SupabaseClient<Database>, meetingId: string): Promise<TranscriptAgreement[]> {
  const { data, error } = await client.from('meeting_transcripts').select('agreements').eq('meeting_id', meetingId).eq('status', 'ready').order('ready_at', { ascending: false }).limit(1)
  if (error || !data?.length) return []
  const parsed = transcriptAgreements.safeParse(data[0].agreements)
  return parsed.success ? parsed.data : []
}
