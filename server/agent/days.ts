// A thread's days, in the firm's own time zone: which day a turn belongs to,
// and which earlier days have a conversation. Shared by the panel's read
// (history.ts) and the assistant's get_earlier_conversation. No model, no writes.

import { DEFAULT_TIME_ZONE, dayIn } from '../../shared/consent.js'
import type { Db } from './types.js'

/** The most earlier days listed. */
const EARLIER_DAYS = 60
/** The counselor's own rows read to find which days had a conversation. */
const DAY_SCAN_ROWS = 2_000
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The firm's time zone, read as the counselor; the default zone when it cannot be read. */
export async function firmZone(user: Db, firmId: string): Promise<string> {
  try {
    const { data, error } = await user.from('firms').select('time_zone').eq('id', firmId).maybeSingle()
    return !error && typeof data?.time_zone === 'string' && data.time_zone ? data.time_zone : DEFAULT_TIME_ZONE
  } catch {
    return DEFAULT_TIME_ZONE
  }
}

/** From the day before to two days after, in UTC: every zone's version of `day` falls inside. */
export function windowAround(day: string): [string, string] {
  const start = DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN
  if (Number.isNaN(start)) throw new Error('Not a day.')
  const hour = 3_600_000
  return [new Date(start - 24 * hour).toISOString(), new Date(start + 48 * hour).toISOString()]
}

/** The days before today on which the counselor wrote in this thread, newest first. */
export async function earlierDays(user: Db, threadId: string, zone: string, today: string): Promise<string[]> {
  const { data, error } = await user.from('agent_messages').select('created_at').eq('thread_id', threadId).eq('role', 'user').order('created_at', { ascending: false }).limit(DAY_SCAN_ROWS)
  if (error) throw Object.assign(new Error('Could not read the earlier days.'), { cause: error })
  const days: string[] = []
  for (const row of data ?? []) {
    const day = dayIn(zone, new Date(row.created_at))
    if (day < today && days[days.length - 1] !== day) days.push(day)
    if (days.length >= EARLIER_DAYS) break
  }
  return days
}
