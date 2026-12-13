// What is older than a stated age, by table, as counts. Read only: it deletes
// nothing and changes nothing. Platinum deletes nothing by age on its own; this
// is for deciding what a retention rule would remove, before there is one.
//
//   npm run retention:report -- --linked [--days 730]
//
// It reads the linked project (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from
// .env / .env.local) and so asks for --linked, and prints which project it is
// about to read. It prints counts only: never a name, an address, a message or
// an id.

import './loadEnv'
import { createClient } from '@supabase/supabase-js'

/** The tables whose rows grow with time, and the column that says how old a row is. */
export const AGED: readonly { table: string; column: string; what: string }[] = [
  { table: 'outbox', column: 'created_at', what: 'messages, in every state' },
  { table: 'inbound_messages', column: 'received_at', what: 'replies from families' },
  { table: 'activity', column: 'at', what: 'Activity lines' },
  { table: 'meetings', column: 'created_at', what: 'meetings and their notes' },
  { table: 'reports', column: 'created_at', what: 'parent updates' },
  { table: 'documents', column: 'created_at', what: 'files and essays' },
  { table: 'document_events', column: 'created_at', what: 'file history' },
  { table: 'agent_messages', column: 'created_at', what: 'assistant conversation lines' },
  { table: 'agent_proposals', column: 'created_at', what: 'assistant drafts' },
  { table: 'counselor_touches', column: 'day', what: 'counts of what a counselor opened and did' },
  { table: 'observations', column: 'created_at', what: 'things the assistant noticed' },
  { table: 'daily_briefs', column: 'day', what: 'morning summaries (the server removes them after 14 days)' },
  { table: 'phone_job_events', column: 'at', what: 'phone send history' },
  { table: 'student_links', column: 'created_at', what: 'student links' },
  { table: 'invitations', column: 'created_at', what: 'invitations' },
  { table: 'contact_consents', column: 'recorded_at', what: 'consents to texts (kept on purpose: the record of consent)' },
  { table: 'early_access_requests', column: 'created_at', what: 'early access requests from the landing page (deleted by hand, on request)' },
]

/** The cut-off: rows from before this are older than `days`. */
export function cutoff(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString()
}

/** The project ref from a Supabase URL, which is all that is printed about where it reads. */
export function projectRef(url: string): string {
  try {
    return new URL(url).hostname.split('.')[0] || 'unknown'
  } catch {
    return 'unknown'
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const days = Number(args[args.indexOf('--days') + 1]) > 0 && args.includes('--days') ? Number(args[args.indexOf('--days') + 1]) : 730
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  if (!args.includes('--linked')) {
    console.log('This reads the linked Supabase project (counts only, nothing is changed). Run it again with --linked to go ahead.')
    process.exit(2)
  }
  if (!url || !key) {
    console.log('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed in .env.local.')
    process.exit(2)
  }
  console.log(`Reading project ${projectRef(url)}: rows older than ${days} days (before ${cutoff(days).slice(0, 10)}). Read only.`)
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const before = cutoff(days)
  for (const { table, column, what } of AGED) {
    const { count, error } = await db.from(table as never).select('*', { count: 'exact', head: true }).lt(column, before)
    console.log(`${table.padEnd(20)} ${error ? 'could not be read' : String(count ?? 0).padStart(8)}  ${what}`)
  }
}

if (process.argv[1]?.endsWith('retention-report.ts')) await main()
