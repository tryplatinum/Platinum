// Queueing automatic drafting for a transcript that just became ready
// (transcripts part 2, phase 4; docs/transcripts/PLAN-2.md section 3.1).
//
// Called right after each of the three ready_transcript() calls (the last
// transcribed part of a recording, an upload or a Zoom recording; a
// transcript file; pasted notes). One conditional update, so it is
// idempotent by transcript id: a second call, a second tab or a retry of the
// same request changes nothing. A failure to queue is logged without detail
// and never fails the transcript: the sweep on app load queues what was
// missed (queueMissed).
//
// Service role, after the caller's firm was checked. Nothing here reads the
// transcript's text.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types.js'
import { log } from '../log.js'

type Db = SupabaseClient<Database>

// The sweep looks back only this many hours (a rolling window, PROGRESS-2
// follow-up 4). An older ready transcript that was never queued is never
// drafted automatically: it keeps part 1's "Draft follow-ups" press (PLAN-2 Q8).
// Queueing when a transcript becomes ready (queueDrafting) has no window.
export const DRAFT_SWEEP_HOURS = 48

/** Queues drafting for one ready transcript of this firm, once. Answers whether this call queued it. */
export async function queueDrafting(db: Db, firmId: string, transcriptId: string): Promise<boolean> {
  try {
    const { data, error } = await db
      .from('meeting_transcripts')
      .update({ draft_status: 'queued' })
      .eq('id', transcriptId)
      .eq('firm_id', firmId)
      .eq('status', 'ready')
      .is('draft_status', null)
      .select('id')
    if (error) {
      // Before migration 22 is pushed the column is not there: nothing to queue.
      if (error.code !== '42703' && error.code !== 'PGRST204') log.error('transcript drafting not queued', { code: error.code ?? 'unknown' })
      return false
    }
    return (data ?? []).length > 0
  } catch (error) {
    log.error('transcript drafting not queued', {}, error)
    return false
  }
}

/** The sweep: queues this firm's ready transcripts that were missed (ready within the last DRAFT_SWEEP_HOURS, never queued). Answers how many. */
export async function queueMissed(db: Db, firmId: string, now = Date.now(), limit = 20): Promise<number> {
  const since = new Date(now - DRAFT_SWEEP_HOURS * 60 * 60 * 1000).toISOString()
  try {
    const { data, error } = await db.from('meeting_transcripts').select('id').eq('firm_id', firmId).eq('status', 'ready').is('draft_status', null).gte('ready_at', since).order('ready_at').limit(limit)
    if (error || !data?.length) return 0
    let queued = 0
    for (const row of data) if (await queueDrafting(db, firmId, row.id)) queued++
    if (queued) log.info('transcript drafting queued by the sweep', { count: queued })
    return queued
  } catch (error) {
    log.error('transcript drafting sweep failed', {}, error)
    return 0
  }
}
