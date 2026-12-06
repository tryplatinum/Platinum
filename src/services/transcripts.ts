// Meeting transcripts, read as the signed-in member (row level security: the
// firm's own only). Nothing here writes: every write to a transcript is the
// server's. Audio is never read here.

import { supabase } from '../lib/supabase'
import { TRANSCRIPT_COLUMNS, transcriptsFromRows, type MeetingTranscript } from '../../shared/transcripts'

/** The most transcripts one download holds. */
const EXPORT_ROWS = 5_000

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

/**
 * The firm's transcripts (or one student's) for "Download my data": text and
 * segments, never audio. An empty list before the table exists; undefined when
 * they could not be read.
 */
export async function transcriptsForExport(firmId: string, studentId?: string): Promise<MeetingTranscript[] | undefined> {
  try {
    let query = supabase.from('meeting_transcripts').select(TRANSCRIPT_COLUMNS).eq('firm_id', firmId)
    if (studentId) query = query.eq('student_id', studentId)
    const { data, error, status } = await query.order('created_at', { ascending: true }).limit(EXPORT_ROWS)
    if (error) return tableMissing(error, status) ? [] : undefined
    return transcriptsFromRows(data ?? [])
  } catch {
    return undefined
  }
}
