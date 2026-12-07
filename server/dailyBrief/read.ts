// What the morning summary's facts are worked out from, read as the caller
// (row level security), the same rows the Today page reads: the caseload,
// the firm's promises, essay version and comment dates, unread student
// messages, and the caller's meetings still to confirm as hours. Who and
// when only: no essay text, no message text, no comment text is selected.
//
// A read that fails, or a table not there yet, leaves its part out (as the
// page does); only the caseload is needed.

import type { SupabaseClient } from '@supabase/supabase-js'
import { loadCaseload } from '../../shared/caseload.js'
import { BillingOverview } from '../../shared/billing.js'
import { PROMISE_COLUMNS, promisesFromRows } from '../../shared/meetingPromises.js'
import { QUIET_DAYS, type EssayChange } from '../../src/lib/briefing.js'
import { addDays, type ISODate } from '../../src/lib/dates.js'
import type { ThreadEvent } from '../../src/lib/studentActivity.js'
import type { Database } from '../../src/lib/database.types.js'
import type { FactsInput } from './facts.js'

type Db = SupabaseClient<Database>

/** Rows one read takes at most (as the browser's reads). */
const ROWS = 2_000
/** How far back essay thread news is read (src/services/essayActivity.ts ACTIVITY_DAYS). */
const ACTIVITY_DAYS = 30

export interface BriefCaller {
  firmId: string
  userId: string
  client: Db
}

export async function readBriefInput(caller: BriefCaller, today: ISODate): Promise<FactsInput> {
  const { client, firmId, userId } = caller
  const since = `${addDays(today, -Math.max(QUIET_DAYS + 1, ACTIVITY_DAYS))}T00:00:00Z`
  const [data, promises, versions, comments, seen, unread, hours] = await Promise.all([
    loadCaseload(client, firmId, userId),
    client.from('meeting_promises').select(PROMISE_COLUMNS).eq('firm_id', firmId).order('created_at', { ascending: false }).limit(ROWS),
    client.from('essay_versions').select('document_id, student_id, source, author_user, created_at').eq('firm_id', firmId).gte('created_at', since).order('created_at', { ascending: false }).limit(ROWS),
    client.from('essay_comments').select('document_id, student_id, kind, author_user, created_at').eq('firm_id', firmId).neq('kind', 'ai').gte('created_at', since).order('created_at', { ascending: false }).limit(ROWS),
    client.from('essay_views').select('document_id, last_seen_at').eq('firm_id', firmId).eq('viewer_user', userId).limit(ROWS),
    client.from('student_messages').select('student_id, created_at').eq('firm_id', firmId).eq('author_kind', 'student').is('read_by_firm_at', null).order('created_at', { ascending: false }).limit(ROWS),
    hoursToConfirm(client, userId),
  ])

  type V = { document_id: string; student_id: string; source: string; author_user: string | null; created_at: string }
  type C = { document_id: string; student_id: string; kind: string; author_user: string | null; created_at: string }
  const versionRows = versions.error ? undefined : ((versions.data ?? []) as V[])
  const essayChanges: EssayChange[] | undefined = versionRows?.map((r) => ({ documentId: r.document_id, studentId: r.student_id, source: r.source as EssayChange['source'], createdAt: r.created_at }))
  const thread =
    versionRows && !comments.error && !seen.error
      ? {
          events: [
            ...versionRows.map((r): ThreadEvent => ({ documentId: r.document_id, studentId: r.student_id, what: 'version', byStudent: r.source === 'student', authorUser: r.author_user ?? undefined, createdAt: r.created_at })),
            ...((comments.data ?? []) as C[]).map((r): ThreadEvent => ({ documentId: r.document_id, studentId: r.student_id, what: 'comment', byStudent: r.kind === 'student', authorUser: r.author_user ?? undefined, createdAt: r.created_at })),
          ],
          seen: ((seen.data ?? []) as { document_id: string; last_seen_at: string }[]).map((r) => ({ documentId: r.document_id, lastSeenAt: r.last_seen_at })),
        }
      : undefined

  return {
    data,
    today,
    me: userId,
    promises: promises.error ? undefined : promisesFromRows(promises.data ?? []),
    essayChanges,
    unread: unread.error ? [] : ((unread.data ?? []) as { student_id: string; created_at: string }[]).map((r) => ({ studentId: r.student_id, createdAt: r.created_at })),
    thread,
    hoursToConfirm: hours,
  }
}

/** The caller's meetings still to confirm as hours, from the billing overview they may read. Undefined when billing is off or unreadable. */
async function hoursToConfirm(client: Db, userId: string): Promise<number | undefined> {
  try {
    // Not in the generated types (the billing migrations' function); read as the browser reads it.
    const rpc = client as unknown as { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> }
    const { data, error } = await rpc.rpc('billing_overview')
    if (error || data === null) return undefined
    const read = BillingOverview.safeParse(data)
    if (!read.success) return undefined
    return read.data.entries.filter((e) => e.state === 'to_confirm' && e.source === 'meeting' && e.counselorId === userId).length
  } catch {
    return undefined
  }
}
