// What day it is for a firm. The server runs in UTC; a firm's "today" is the date in
// its own time zone (firms.time_zone, set by an owner in Settings, You). Until the
// column exists, or when it cannot be read, the default zone is used, never UTC.

import { DEFAULT_TIME_ZONE, dayIn } from '../shared/consent.js'
import { serviceClient } from './supabase.js'

/** The firm's time zone, or the default one when it cannot be read. Never throws. */
export async function firmTimeZone(firmId: string): Promise<string> {
  try {
    const { data, error } = await serviceClient().from('firms').select('time_zone').eq('id', firmId).maybeSingle()
    return !error && typeof data?.time_zone === 'string' && data.time_zone ? data.time_zone : DEFAULT_TIME_ZONE
  } catch {
    return DEFAULT_TIME_ZONE
  }
}

/** Today's date for the firm, as "2026-12-04". */
export async function firmToday(firmId: string, at: Date = new Date()): Promise<string> {
  return dayIn(await firmTimeZone(firmId), at)
}
