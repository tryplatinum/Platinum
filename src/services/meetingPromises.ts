// Meeting promises, read as the signed-in member (row level security: the
// firm's own only; a student reads none). Counselors' records: nothing here is
// used by the student page or a family message. Writes go only through the
// database's own functions (set_promise_status, link_promise, unlink_promise,
// claim_meeting); later phases add them here (docs/meetings/PLAN.md section 6).

import { supabase } from '../lib/supabase'
import { PROMISE_COLUMNS, promisesFromRows, type MeetingPromise } from '../../shared/meetingPromises'

/** The most promises one download holds. */
const EXPORT_ROWS = 5_000

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

/**
 * The firm's promises (or one student's) for "Download my data". An empty list
 * before the table exists; undefined when they could not be read.
 */
export async function promisesForExport(firmId: string, studentId?: string): Promise<MeetingPromise[] | undefined> {
  try {
    let query = supabase.from('meeting_promises').select(PROMISE_COLUMNS).eq('firm_id', firmId)
    if (studentId) query = query.eq('student_id', studentId)
    const { data, error, status } = await query.order('created_at', { ascending: true }).limit(EXPORT_ROWS)
    if (error) return tableMissing(error, status) ? [] : undefined
    return promisesFromRows(data ?? [])
  } catch {
    return undefined
  }
}
