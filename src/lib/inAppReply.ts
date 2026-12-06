// Posting a counselor's reply inside Platinum (student_messages), once.
//
// A reply from an approved "Reply in Platinum" card names its card
// (proposal_id). The database keeps one message per card (a unique index,
// migration 20261215000020), so approving the same card again, after the
// decision failed to save the first time, is refused there and taken here as
// already sent. A reply typed in Messages names no card and always posts.
//
// No React and no store: the browser passes its Supabase client, and the
// offline checks pass one over PGlite.

/** A unique-index refusal, as Postgres and PostgREST report it. */
export const UNIQUE_VIOLATION = '23505'

export type ReplyRow = {
  firm_id: string
  student_id: string
  author_kind: 'counselor'
  author_user: string
  body: string
  proposal_id?: string
}

type Answer = PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
/** The one call this needs from a Supabase client. */
export type ReplyDb = { from(table: 'student_messages'): { insert(row: ReplyRow): { select(columns: string): { single(): Answer } } } }

export type Posted<T> = { kind: 'posted'; row: T } | { kind: 'already_sent' }

/** Posts the reply. A second post for the same card is 'already_sent', never an error and never a second message. Throws words for a person otherwise. */
export async function postReply<T>(db: ReplyDb, row: ReplyRow, columns: string): Promise<Posted<T>> {
  const { data, error } = await db.from('student_messages').insert(row).select(columns).single()
  if (error?.code === UNIQUE_VIOLATION && row.proposal_id) return { kind: 'already_sent' }
  if (error || !data) throw new Error('That did not post. Try again.')
  return { kind: 'posted', row: data as T }
}
