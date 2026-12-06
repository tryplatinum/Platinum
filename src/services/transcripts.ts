// Meeting transcripts, read as the signed-in member (row level security: the
// firm's own only). Nothing here writes a transcript: every write to one is
// the server's. Recording consent is saved here, through the database's own
// function. Audio is never read here.

import { supabase } from '../lib/supabase'
import { TRANSCRIPT_COLUMNS, transcriptsFromRows, type MeetingTranscript, type RecordingConsent, type RecordingConsentMethod } from '../../shared/transcripts'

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

/**
 * Of these meetings, the ones with a transcript recording, transcribing or
 * ready: the recorder does not arm for them. An empty set before the table
 * exists or when it cannot be read (the server refuses a second recording anyway).
 */
export async function meetingsWithTranscript(firmId: string, meetingIds: readonly string[]): Promise<Set<string>> {
  if (meetingIds.length === 0) return new Set()
  try {
    const { data, error } = await supabase.from('meeting_transcripts').select('meeting_id').eq('firm_id', firmId).in('meeting_id', [...meetingIds]).in('status', ['recording', 'uploading', 'transcribing', 'ready'])
    if (error) return new Set()
    return new Set((data ?? []).map((r) => r.meeting_id))
  } catch {
    return new Set()
  }
}

/**
 * Records, changes or removes a family's consent to recording, as the
 * signed-in member (set_recording_consent: the database records who). `method`
 * undefined removes the consent. Answers the saved consent, or throws with a
 * sentence fit to show.
 */
export async function saveRecordingConsent(studentId: string, input: { method?: RecordingConsentMethod; at?: string; optOut: boolean }): Promise<RecordingConsent | undefined> {
  const { data, error } = await supabase.rpc('set_recording_consent', { p_student: studentId, p_method: input.method ?? null, p_at: input.method ? (input.at ?? null) : null, p_opt_out: input.optOut })
  if (error) throw new Error(/not in your firm|future|written, verbal/i.test(error.message) ? error.message : 'Recording consent was not saved. Check your connection and try again.')
  const row = (data ?? {}) as { recording_consent_at?: string | null; recording_consent_by?: string | null; recording_consent_method?: string | null; recording_opt_out?: boolean }
  if (!row.recording_consent_at && !row.recording_opt_out) return undefined
  return { at: row.recording_consent_at ?? undefined, by: row.recording_consent_by ?? undefined, method: (row.recording_consent_method ?? undefined) as RecordingConsentMethod | undefined, optOut: Boolean(row.recording_opt_out) }
}
