// An early access request from the landing page: saved, then a notice of it
// emailed to the founders' own inbox.
//
// This is the second send that does not go through the dispatcher (the first
// is the wake email, server/phoneGateway/wake.ts), and it is held as tightly:
//   * it goes only to EARLY_ACCESS_TO, and only when that address is also on
//     SEND_ALLOWLIST. The recipient is never taken from the request;
//   * it is sent from the Google connection of EARLY_ACCESS_SENDER_USER_ID (a
//     founder's own Gmail), with the existing Gmail send function;
//   * its subject is fixed, "Early access request", and its body is plain
//     text: the four fields the visitor typed and the time, one to a line,
//     with every line break and control character taken out of what was
//     typed. What was typed never goes into a header, and there is no Reply-To.
//
// The request is saved first. "Sent" is answered only after the save: when the
// email then fails, the request is still safe in early_access_requests and
// the visitor is told it was sent. Without the table (the migration not
// pushed) or without the service role the answer is "not open", and nothing
// is kept. A request that fills the hidden field is answered as saved and
// dropped: not saved, not emailed.
//
// Logs: one line per request, an outcome code only (EarlyAccessOutcome), with
// the request id the front door adds. Never a name, an address, a practice or
// the body.
//
// earlyAccess() takes its dependencies, so the offline tests can drive every
// branch with fakes; liveDeps() is what the route uses.

import { allowlistAllows, parseAllowlist } from '../shared/dispatch.js'
import type { EarlyAccessBody } from '../shared/earlyAccess.js'
import { env } from './env.js'
import { log } from './log.js'
import { serviceClient, serviceConfigured } from './supabase.js'
import { GmailTransport } from './transport/gmail.js'

/** The one subject the notice ever has. */
export const EARLY_ACCESS_SUBJECT = 'Early access request'

/** How each request ended, the only thing logged about it. */
export type EarlyAccessOutcome =
  | 'saved_emailed'
  | 'saved_no_sender'
  | 'saved_no_recipient'
  | 'saved_off_allowlist'
  | 'saved_email_failed'
  | 'dropped_hidden'
  | 'not_open'
  | 'save_failed'

/** Logged in a second line when the email went out but the row could not be marked. The answer does not change. */
export const EARLY_ACCESS_MARK_FAILED = 'mark_failed'

/** What the route answers: `saved` (200), `not_open` (503), `failed` (500). */
export type EarlyAccessAnswer = 'saved' | 'not_open' | 'failed'

/** The fields that are saved and emailed. Already checked and trimmed by EarlyAccessBody. */
export type EarlyAccessFields = Pick<EarlyAccessBody, 'name' | 'email' | 'practice' | 'counselors'>

export type EarlyAccessInsert = { ok: true; id: string } | { ok: false; reason: 'missing' | 'failed' }

export type EarlyAccessEmail = { to: string; subject: string; body: string; senderUserId: string }

export interface EarlyAccessDeps {
  /** Saves one row. `missing`: the table (or the service role) is not there. Never throws. */
  insert: (row: EarlyAccessFields) => Promise<EarlyAccessInsert>
  /** Sets emailed_at on the row. False when that failed. Never throws. */
  markEmailed: (id: string, at: string) => Promise<boolean>
  /** Sends the notice. Throws when it was not sent. */
  send: (email: EarlyAccessEmail) => Promise<void>
  /** The two settings, '' when not set, and the allowlist check. Read at each request. */
  settings: () => { senderUserId: string; to: string; onAllowlist: (address: string) => boolean }
  /** Writes the outcome line. */
  log: (outcome: EarlyAccessOutcome | typeof EARLY_ACCESS_MARK_FAILED) => void
  now: () => Date
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One line of what was typed: no line break, no control character, no Unicode line or paragraph separator. */
export const oneLine = (value: string): string => value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()

/** The notice's body: the four fields and the time, one to a line, and nothing else. */
export function earlyAccessBody(fields: EarlyAccessFields, at: Date): string {
  return [
    `Name: ${oneLine(fields.name)}`,
    `Work email: ${oneLine(fields.email)}`,
    `Practice: ${oneLine(fields.practice)}`,
    `Counselors: ${oneLine(fields.counselors)}`,
    `Received: ${at.toISOString()}`,
  ].join('\n')
}

/**
 * One request from the form. `website` is the hidden field: filled, the
 * request is answered as saved and dropped. Never throws.
 */
export async function earlyAccess(request: EarlyAccessFields & { website: string }, deps: EarlyAccessDeps): Promise<{ outcome: EarlyAccessOutcome; answer: EarlyAccessAnswer }> {
  const done = (outcome: EarlyAccessOutcome, answer: EarlyAccessAnswer) => {
    deps.log(outcome)
    return { outcome, answer }
  }
  if (request.website.trim() !== '') return done('dropped_hidden', 'saved')

  const fields: EarlyAccessFields = { name: request.name, email: request.email, practice: request.practice, counselors: request.counselors }
  let saved: EarlyAccessInsert
  try {
    saved = await deps.insert(fields)
  } catch {
    saved = { ok: false, reason: 'failed' }
  }
  if (!saved.ok) return saved.reason === 'missing' ? done('not_open', 'not_open') : done('save_failed', 'failed')

  // Saved. From here on the answer is "saved", whatever happens to the email.
  const { senderUserId, to, onAllowlist } = deps.settings()
  if (!UUID.test(senderUserId)) return done('saved_no_sender', 'saved')
  if (!to) return done('saved_no_recipient', 'saved')
  if (!onAllowlist(to)) return done('saved_off_allowlist', 'saved')

  const at = deps.now()
  try {
    await deps.send({ to, subject: EARLY_ACCESS_SUBJECT, body: earlyAccessBody(fields, at), senderUserId })
  } catch {
    return done('saved_email_failed', 'saved')
  }
  const marked = await deps.markEmailed(saved.id, deps.now().toISOString()).catch(() => false)
  if (!marked) deps.log(EARLY_ACCESS_MARK_FAILED)
  return done('saved_emailed', 'saved')
}

// ── The live dependencies ───────────────────────────────────────────────────

/** The table or the column is not there yet: the migration is not pushed. */
const MISSING = new Set(['PGRST205', '42P01', 'PGRST204', '42703'])
export const tableMissing = (error: { code?: string; message?: string } | null | undefined): boolean =>
  Boolean(error && (MISSING.has(error.code ?? '') || (/early_access_requests/.test(error.message ?? '') && /does not exist|schema cache/i.test(error.message ?? ''))))

/** The dependencies the route uses: the service client (SUPABASE_CALL_MS), the Gmail send function (GOOGLE_CALL_MS), server/env.ts and server/log.ts. */
export function liveDeps(): EarlyAccessDeps {
  return {
    async insert(row) {
      if (!serviceConfigured()) return { ok: false, reason: 'missing' }
      try {
        const { data, error } = await serviceClient().from('early_access_requests').insert(row).select('id').single()
        if (error) return { ok: false, reason: tableMissing(error) ? 'missing' : 'failed' }
        return data ? { ok: true, id: data.id } : { ok: false, reason: 'failed' }
      } catch {
        return { ok: false, reason: 'failed' }
      }
    },
    async markEmailed(id, at) {
      try {
        const { error } = await serviceClient().from('early_access_requests').update({ emailed_at: at }).eq('id', id)
        return !error
      } catch {
        return false
      }
    },
    async send(email) {
      await new GmailTransport().send({ channel: 'email', to: email.to, subject: email.subject, body: email.body, language: 'en', senderUserId: email.senderUserId })
    },
    settings: () => ({
      senderUserId: env.earlyAccessSenderUserId(),
      to: env.earlyAccessTo(),
      onAllowlist: (address) => allowlistAllows(parseAllowlist(env.sendAllowlist()), 'email', address),
    }),
    // The outcome code only. A Gmail failure's own sentence can name the sender, so it is not logged.
    log: (outcome) => {
      const level = outcome === 'saved_emailed' || outcome === 'dropped_hidden' ? 'info' : outcome === 'save_failed' || outcome === 'saved_email_failed' ? 'error' : 'warn'
      log[level]('early access request', { outcome })
    },
    now: () => new Date(),
  }
}

/** What api/student.ts uses. A test replaces `deps` to run the route without a database or Gmail. */
export const earlyAccessSeam = { deps: (): EarlyAccessDeps => liveDeps() }
