// Replies to emails Platinum sent, read from the counselor's own Gmail.
//
// THE TEXT OF A REPLY IS UNTRUSTED. It was written by someone outside the
// firm. It is stored and shown as plain text only: never as HTML, with no link
// made clickable. It is never passed to a model and is not in any assistant
// tool: `list_recent_messages` and the student summary do not see it, and the
// assistant's copy of the caseload is loaded without replies
// (shared/caseload.ts). Do not change that without a review.
//
// The rules this file keeps:
//
//   1. One read, by a stored id only. `gmailRead` below is the only place in
//      the codebase that reads Gmail. It builds its address from a thread id
//      or a message id that Platinum stored itself when it sent the email, and
//      checks the id's shape first. There is no list, search, history, label
//      or watch call, here or anywhere else. scripts/test-replies.ts fails if
//      any other Gmail address is ever asked for.
//   2. Own mailbox only. A check uses the signed-in caller's own connection and
//      reads only the conversations of emails that caller approved
//      (outbox.approved_by). Nobody's request reads anyone else's mailbox.
//   3. Off unless turned on twice: GMAIL_REPLIES=on on the server, and "Show
//      replies" pressed by the counselor (the gmail.readonly scope on their
//      connection). With either missing, nothing here runs.
//   4. Nothing is logged: no body, subject, address, token or raw answer from
//      Google, in a log, an error or the activity table. A failure ends the
//      run quietly and the next run tries again.
//   5. Sending never depends on this. The conversation's id is saved in its
//      own update after the message is marked sent, and a failure there is
//      ignored. A missing column or table (the migration not pushed yet) is the
//      same as no replies.

import { GMAIL_ID, GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE, REPLIES_EVERY_MS, gmailMessage, gmailThread } from '../../shared/google.js'
import { serviceClient, type Caller } from '../supabase.js'
import { GMAIL_API, google, repliesEnabled } from './config.js'
import { accessTokenFor, dropAccessToken, googleAvailable } from './connection.js'
import { attachmentCount, replyText, senderOf } from './replyText.js'

type SignedIn = Extract<Caller, { ok: true }>

/** Emails sent longer ago than this are no longer watched for replies. */
export const REPLY_WINDOW_DAYS = 30
/** How many conversations one check reads. */
export const MAX_THREADS = 40
/** How many emails sent before their conversation's id was kept are looked up in one check. */
export const MAX_BACKFILL = 20
/** One check stops opening conversations after this long, so it fits a function's time. */
export const BUDGET_MS = 20_000

/** For tests: the time, so the budget and the once-a-minute rule can be checked without waiting. */
export const repliesClock = { now: () => Date.now() }

/** Sent emails whose message Gmail no longer has. Remembered in this instance only, so they are not asked for on every check. */
const gone = new Set<string>()

/** For tests. */
export const forgetGoneMessages = () => gone.clear()

/**
 * The one Gmail read. `thread` returns a conversation with every message in
 * it; `message` returns one message's ids and labels and no content, to learn
 * which conversation an email sent earlier belongs to. The id is checked here,
 * whatever the caller already did.
 */
function gmailRead(token: string, what: 'thread' | 'message', id: string): Promise<Response> {
  if (!GMAIL_ID.test(id)) throw new Error('not a Gmail id')
  const url = what === 'thread' ? `${GMAIL_API}/threads/${id}?format=full` : `${GMAIL_API}/messages/${id}?format=minimal`
  return google.fetch(url, { headers: { authorization: `Bearer ${token}` } })
}

/** Stops the whole check: Google is busy, the grant is gone, or the answer could not be read. */
class Stop extends Error {}

/**
 * Saves the conversation an email went out in. Called by the dispatcher after
 * the message is already marked sent. Never throws and never logs: if the
 * column is not there yet, or the id is not one, the send is no less sent.
 */
export async function saveThreadId(outboxId: string, threadId: string | undefined): Promise<void> {
  if (!repliesEnabled() || !threadId || !GMAIL_ID.test(threadId)) return
  try {
    await serviceClient().from('outbox').update({ gmail_thread_id: threadId }).eq('id', outboxId)
  } catch {
    // Not saved. The next check finds the conversation from the message id instead.
  }
}

interface SentRow {
  id: string
  student_id: string
  sent_at: string
  provider_message_id: string | null
  gmail_thread_id: string | null
}

/**
 * Looks for new replies in the caller's own conversations and stores them.
 * Answers how many were added, and nothing else: no text, no names, and no
 * reason when it did nothing.
 */
export async function checkReplies(caller: SignedIn): Promise<{ added: number }> {
  const nothing = { added: 0 }
  if (!repliesEnabled() || !googleAvailable()) return nothing
  const db = serviceClient()
  const who = { userId: caller.userId, firmId: caller.firmId }

  // The caller's own connection, in the firm they are signed in to. Nobody else's is ever read.
  const connection = await db.from('google_connections').select('firm_id, google_address, scopes, last_error, replies_checked_at').eq('user_id', caller.userId).maybeSingle()
  if (connection.error || !connection.data) return nothing
  const mine = connection.data
  if (mine.firm_id !== caller.firmId || mine.last_error === 'reconnect') return nothing
  if (!mine.scopes.includes(GMAIL_READ_SCOPE) || !mine.scopes.includes(GMAIL_SEND_SCOPE)) return nothing

  // At most once a minute. The time is written before anything is read, so a second tab does not start a second check.
  const now = repliesClock.now()
  if (mine.replies_checked_at && now - Date.parse(mine.replies_checked_at) < REPLIES_EVERY_MS) return nothing
  const marked = await db.from('google_connections').update({ replies_checked_at: new Date(now).toISOString() }).eq('user_id', caller.userId)
  if (marked.error) return nothing

  // Emails this caller approved, sent in the last 30 days, newest first.
  const since = new Date(now - REPLY_WINDOW_DAYS * 86_400_000).toISOString()
  const sent = await db
    .from('outbox')
    .select('id, student_id, sent_at, provider_message_id, gmail_thread_id')
    .eq('firm_id', caller.firmId)
    .eq('approved_by', caller.userId)
    .eq('channel', 'email')
    .eq('status', 'sent')
    .gte('sent_at', since)
    .order('sent_at', { ascending: false })
    .limit(500)
  if (sent.error || !sent.data.length) return nothing
  const rows = sent.data as SentRow[]

  let token: string
  try {
    token = await accessTokenFor(who, GMAIL_READ_SCOPE)
  } catch {
    // An ended grant is already recorded on the connection by accessTokenFor; the screens say "Reconnect".
    return nothing
  }

  /** One read, with the same answer to a refused token as sending has: a fresh one is asked for, once. */
  let renewed = false
  const read = async (what: 'thread' | 'message', id: string): Promise<unknown> => {
    for (;;) {
      let res: Response
      try {
        res = await gmailRead(token, what, id)
      } catch {
        throw new Stop()
      }
      if (res.status === 401 && !renewed) {
        renewed = true
        dropAccessToken(caller.userId)
        try {
          token = await accessTokenFor(who, GMAIL_READ_SCOPE)
        } catch {
          // The grant has ended. accessTokenFor has recorded it, so the screens say "Reconnect".
          throw new Stop()
        }
        continue
      }
      // Deleted in Gmail: there is nothing to read, and nothing wrong.
      if (res.status === 404) return undefined
      // Refused again, not allowed, busy or broken: the next check tries again.
      if (!res.ok) throw new Stop()
      return (await res.json().catch(() => undefined)) as unknown
    }
  }

  let added = 0
  const started = repliesClock.now()
  const inTime = () => repliesClock.now() - started < BUDGET_MS
  try {
    // ── Emails sent before their conversation's id was kept ──
    const unknown = rows.filter((r) => !r.gmail_thread_id && r.provider_message_id && GMAIL_ID.test(r.provider_message_id) && !gone.has(r.provider_message_id)).slice(0, MAX_BACKFILL)
    for (const row of unknown) {
      if (!inTime()) break
      const answer = gmailMessage.safeParse(await read('message', row.provider_message_id!))
      if (!answer.success || !answer.data.threadId) {
        gone.add(row.provider_message_id!)
        continue
      }
      const saved = await db.from('outbox').update({ gmail_thread_id: answer.data.threadId }).eq('id', row.id).eq('firm_id', caller.firmId)
      // The column is not there yet: nothing can be kept, so nothing more is read.
      if (saved.error) throw new Stop()
      row.gmail_thread_id = answer.data.threadId
    }

    // ── The conversations, most recently written to first ──
    const threads = [...new Set(rows.flatMap((r) => (r.gmail_thread_id && GMAIL_ID.test(r.gmail_thread_id) ? [r.gmail_thread_id] : [])))].slice(0, MAX_THREADS)
    const own = mine.google_address.trim().toLowerCase()
    for (const threadId of threads) {
      if (!inTime()) break
      const thread = gmailThread.safeParse(await read('thread', threadId))
      if (!thread.success) continue
      // The emails Platinum sent in this conversation, oldest first.
      const ours = rows.filter((r) => r.gmail_thread_id === threadId).sort((a, b) => a.sent_at.localeCompare(b.sent_at))
      const found = thread.data.messages.slice(0, 200).flatMap((message) => {
        // Not what the counselor sent or is still writing.
        if (message.labelIds.includes('SENT') || message.labelIds.includes('DRAFT')) return []
        const from = senderOf(message)
        if (!from || from.address === own) return []
        const at = Number(message.internalDate)
        if (!Number.isFinite(at) || at <= 0) return []
        const receivedAt = new Date(at).toISOString()
        // The latest email of ours sent before it; the first one when the clocks disagree.
        const answers = ours.filter((r) => new Date(r.sent_at).toISOString() <= receivedAt).at(-1) ?? ours[0]
        if (!answers) return []
        return [
          {
            firm_id: caller.firmId,
            student_id: answers.student_id,
            outbox_id: answers.id,
            owner_user: caller.userId,
            channel: 'email',
            from_address: from.address,
            from_name: from.name ?? null,
            body: replyText(message),
            attachments: attachmentCount(message),
            received_at: receivedAt,
            gmail_message_id: message.id,
          },
        ]
      })
      if (found.length === 0) continue
      // One row per Gmail message, however often the conversation is read.
      const stored = await db.from('inbound_messages').upsert(found, { onConflict: 'firm_id,gmail_message_id', ignoreDuplicates: true }).select('id')
      // The table is not there yet: the same as no replies.
      if (stored.error) throw new Stop()
      added += stored.data.length
    }
  } catch (error) {
    // Anything else is a fault of ours. Its own message is not passed on (api/google.ts logs only the message), since it could hold what was read.
    if (!(error instanceof Stop)) throw new Error('checking for replies failed', { cause: error })
  }
  return { added }
}
