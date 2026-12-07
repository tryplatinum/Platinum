// Sends queued outbox rows for one firm once the undo window has passed.
// Uses the service-role client for status updates. The only caller of a
// transport. The allowlist is checked before every send.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  INVOICE_LINK_PLACEHOLDER,
  STUDENT_LINK_PLACEHOLDER,
  allowlistAllows,
  fillInvoiceLink,
  fillStudentLink,
  invoiceLinkUrl,
  parseAllowlist,
  resolveAddress,
  studentLinkExpiry,
  withoutInvoiceLinks,
  withoutStudentLinks,
  type RecipientContact, studentLinkUrl } from '../shared/dispatch.js'
import { emailSubject } from '../shared/emailSubject.js'
import { BILLING_KINDS, QUEUE_CHANNELS, type QueueChannel, type QueueLanguage } from '../shared/outbox.js'
import { HAND_SENT_NOTE } from '../shared/phoneGateway.js'
import { saveThreadId } from './google/replies.js'
import { sweepJobs } from './phoneGateway/jobs.js'
import { newInvoiceLink } from './invoiceLink.js'
import { sweepRecordings } from './transcribe/audio.js'
import { sweepDailyBriefs } from './dailyBrief/run.js'
import { finishAbandoned } from './transcribe/recorder.js'
import { checkFirmRecordings } from './zoom/recordings.js'
import { hashToken } from './studentLink.js'
import { serviceClient } from './supabase.js'
import { getTransport } from './transport/index.js'
import { env } from './env.js'
import { log } from './log.js'
import { consentRefusal, firmRules, heldForQuietHours, type FirmRules } from './consentRules.js'

type OutboxRow = {
  id: string
  firm_id: string
  student_id: string
  to_kind: string
  to_name: string
  parent_id: string | null
  channel: string
  language: string
  kind: string
  body: string
  body_en: string | null
  status: string
  /** Who approved it. Email through Gmail is sent from this person's mailbox. */
  approved_by: string | null
  /** "Sent from your own phone" marks a text the counselor already sent by hand. */
  note: string | null
  /** 'approved' when a counselor approved this message; 'automatic' when a rule queued it. */
  trigger: string | null
  /** Set when the message is about one task. Absent on older rows. */
  task_id?: string | null
}

export type DispatchSummary = {
  processed: number
  sent: number
  failed: number
  skipped: number
  /** Handed to the counselor's own phone and not sent yet. Counted in `processed`, not in `sent`. */
  waiting: number
  /** Texts given up on in this run because a phone never answered. Their rows changed, so the browser reloads. */
  swept: number
  /** Only with TEXT_CONSENT=required: texts left queued because it is quiet hours where the firm is. */
  held?: number
}

const kindLabel = (kind: string) => kind.replace(/_/g, ' ')

/** One line about a message. None for an invoice or a billing note: every member reads Activity. */
async function activity(row: Pick<OutboxRow, 'firm_id' | 'student_id' | 'kind'>, text: string): Promise<void> {
  if ((BILLING_KINDS as readonly string[]).includes(row.kind)) return
  const { error } = await serviceClient().from('activity').insert({
    firm_id: row.firm_id,
    student_id: row.student_id,
    actor: 'system',
    text,
  })
  if (error) log.error('[dispatch] activity not written', {}, error)
}

async function markFailed(row: OutboxRow, error: string, detail?: string): Promise<void> {
  const { error: updateError } = await serviceClient()
    .from('outbox')
    .update({ status: 'failed', error, ...(detail ? { delivery_detail: detail } : {}) })
    .eq('id', row.id)
    .eq('status', 'sending')
  if (updateError) log.error('[dispatch] fail update', {}, updateError)
  await activity(row, `Failed to send a ${kindLabel(row.kind)} to ${row.to_name}: ${error}`)
}

async function markSent(row: OutboxRow, providerMessageId: string): Promise<void> {
  const { error } = await serviceClient()
    .from('outbox')
    .update({ status: 'sent', provider_message_id: providerMessageId, error: null, sent_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('status', 'sending')
  if (error) log.error('[dispatch] sent update', {}, error)
  await activity(row, `Sent a ${kindLabel(row.kind)} to ${row.to_name}.`)
}

/**
 * The message was handed to the counselor's own phone and has not been sent
 * yet. The row stays 'sending', so no later run picks it up; the phone's report
 * (or the sweep in /api/phone) settles it.
 */
async function markWaiting(row: OutboxRow): Promise<void> {
  const { error } = await serviceClient().from('outbox').update({ delivery_detail: 'phone_waiting', error: null }).eq('id', row.id).eq('status', 'sending')
  if (error) log.error('[dispatch] waiting update', {}, error)
  await activity(row, `Waiting for your phone to send a ${kindLabel(row.kind)} to ${row.to_name}.`)
}

async function loadRecipient(row: OutboxRow): Promise<RecipientContact> {
  const db = serviceClient()
  if (row.to_kind === 'parent' && row.parent_id) {
    const { data, error } = await db.from('parents').select('phone, email').eq('id', row.parent_id).eq('firm_id', row.firm_id).maybeSingle()
    if (error) throw new Error(`recipient lookup failed: ${error.message}`)
    return { phone: data?.phone, email: data?.email }
  }
  const { data, error } = await db.from('students').select('phone, email').eq('id', row.student_id).eq('firm_id', row.firm_id).maybeSingle()
  if (error) throw new Error(`recipient lookup failed: ${error.message}`)
  return { phone: data?.phone, email: data?.email }
}

/** What a counselor sees when the address changed after approval. */
export const ADDRESS_CHANGED = 'The address changed after this was approved. Approve it again to send it to the new address.'

/** The fingerprint queued with a message (migration 20261215000013): sha256 of the trimmed, lower-case address. */
export const addressFingerprint = (address: string) => createHash('sha256').update(address.trim().toLowerCase(), 'utf8').digest('hex')

/**
 * The fingerprint of the address this message was approved for, or undefined when
 * there is none to compare: a row queued before the fingerprint existed, or a
 * database without the column (that migration not pushed). Then the message is
 * sent as before.
 */
async function pinnedAddressOf(row: OutboxRow): Promise<string | undefined> {
  const { data, error } = await serviceClient().from('outbox').select('to_address_hash').eq('id', row.id).eq('firm_id', row.firm_id).maybeSingle()
  if (error) return undefined
  const pinned = (data as { to_address_hash?: string | null } | null)?.to_address_hash
  return typeof pinned === 'string' && pinned ? pinned : undefined
}

/** Someone with every kind of address, so only the channel decides. */
const ANYONE: RecipientContact = { phone: '+15550100', email: 'someone@example.com' }

/**
 * True for a message a counselor approved on a channel Platinum has no way to
 * send on (WeChat, LINE). The screen only lets such a message be approved with
 * Copy, so the counselor has the text and sends it from their own app. The row
 * is the record of that, exactly as a weekly text sent with Copy or Open in
 * Messages is: it was sent by hand, it did not fail. A message a rule queued by
 * itself on such a channel was copied by nobody, and still fails.
 */
export function approvedToSendByHand(row: { channel: string; trigger?: string | null }): boolean {
  // A channel the queue knows, that resolveAddress refuses even for someone with every address.
  const known = (QUEUE_CHANNELS as readonly string[]).includes(row.channel)
  return row.trigger === 'approved' && known && !resolveAddress(row.channel as QueueChannel, ANYONE).ok
}

/**
 * Records a message the counselor sent by hand, the way the phone transport
 * records a hand-sent text: 'sent', a `hand_` id, and the note "Sent from your
 * own phone" unless the row already says how it went. Nothing is sent from
 * here and no transport is called.
 */
async function markSentByHand(row: OutboxRow): Promise<void> {
  const { error } = await serviceClient()
    .from('outbox')
    .update({ status: 'sent', provider_message_id: `hand_${randomUUID()}`, error: null, sent_at: new Date().toISOString(), note: row.note?.trim() ? row.note : HAND_SENT_NOTE })
    .eq('id', row.id)
    .eq('status', 'sending')
  if (error) log.error('[dispatch] sent-by-hand update', {}, error)
  await activity(row, `Sent a ${kindLabel(row.kind)} to ${row.to_name}.`)
}

function newToken(): string {
  return randomBytes(32).toString('base64url')
}

/**
 * For a student-recipient body that still has {{student_link}}, insert a fresh
 * student_links row (30-day expiry) and replace the placeholder. The raw token
 * never touches the database or the activity log.
 */
async function withStudentLink(row: OutboxRow, body: string, bodyEn: string | null): Promise<{ body: string; bodyEn: string | null }> {
  if (row.to_kind !== 'student' || !body.includes(STUDENT_LINK_PLACEHOLDER)) {
    return { body, bodyEn }
  }
  const base = env.publicAppUrl()
  if (!base) throw new Error('PUBLIC_APP_URL is not set on the server')

  const token = newToken()
  const expiresAt = studentLinkExpiry()
  const { error } = await serviceClient()
    .from('student_links')
    .insert({
      firm_id: row.firm_id,
      student_id: row.student_id,
      token_hash: hashToken(token),
      expires_at: expiresAt,
    })
  if (error) throw new Error(`student link insert failed: ${error.message}`)

  const url = studentLinkUrl(base, token)
  return {
    body: fillStudentLink(body, url),
    bodyEn: bodyEn && bodyEn.includes(STUDENT_LINK_PLACEHOLDER) ? fillStudentLink(bodyEn, url) : bodyEn,
  }
}

/**
 * For an invoice's email that has {{invoice_link}}, make the parent's link now
 * (only its hash is stored, and the invoice's earlier links are revoked) and
 * replace the placeholder in the text handed to the transport. The row keeps
 * the placeholder.
 */
async function withInvoiceLink(row: OutboxRow, body: string, bodyEn: string | null): Promise<{ body: string; bodyEn: string | null }> {
  if (row.kind !== 'invoice' || !body.includes(INVOICE_LINK_PLACEHOLDER)) return { body, bodyEn }
  const base = env.publicAppUrl()
  if (!base) throw new Error('PUBLIC_APP_URL is not set on the server')
  const url = invoiceLinkUrl(base, await newInvoiceLink(row.id))
  return { body: fillInvoiceLink(body, url), bodyEn: bodyEn ? fillInvoiceLink(bodyEn, url) : bodyEn }
}

/** True when this row is still in the firm. A lookup error is thrown, so a database failure does not become a send. */
async function rowExists(table: 'students' | 'parents' | 'tasks', id: string, firmId: string): Promise<boolean> {
  const { data, error } = await serviceClient().from(table).select('id').eq('id', id).eq('firm_id', firmId).maybeSingle()
  if (error) throw new Error(`${table} lookup failed: ${error.message}`)
  return Boolean(data)
}

async function processOne(row: OutboxRow, allowlist: ReturnType<typeof parseAllowlist>, rules?: FirmRules): Promise<'sent' | 'failed' | 'waiting'> {
  try {
    // A member removed in the same moment this was queued is no longer allowed to send.
    // Checked before every transport, including the log transport and a hand-sent record.
    if (row.approved_by) {
      const { data, error } = await serviceClient().from('firm_members').select('user_id').eq('firm_id', row.firm_id).eq('user_id', row.approved_by).maybeSingle()
      if (error) throw new Error(`membership lookup failed: ${error.message}`)
      if (!data) {
        await markFailed(row, 'The sender is no longer in this firm.')
        return 'failed'
      }
    }
    if (!(await rowExists('students', row.student_id, row.firm_id))) {
      await markFailed(row, 'The student was removed before this could be sent.')
      return 'failed'
    }
    if (row.to_kind === 'parent' && row.parent_id && !(await rowExists('parents', row.parent_id, row.firm_id))) {
      await markFailed(row, 'The parent was removed before this could be sent.')
      return 'failed'
    }
    if (row.task_id && !(await rowExists('tasks', row.task_id, row.firm_id))) {
      await markFailed(row, 'The task was removed before this could be sent.')
      return 'failed'
    }
    // Approved on a channel with no transport: the counselor copied it and sends it themselves.
    if (approvedToSendByHand(row)) {
      await markSentByHand(row)
      return 'sent'
    }
    const recipient = await loadRecipient(row)
    const address = resolveAddress(row.channel as QueueChannel, recipient)
    if (!address.ok) {
      await markFailed(row, address.error)
      return 'failed'
    }
    if (!allowlistAllows(allowlist, address.channel, address.to)) {
      await markFailed(row, 'recipient not on allowlist')
      return 'failed'
    }
    // The address must be the one the message was approved for: a change inside the ten seconds
    // cannot redirect it. This only refuses; a row with no fingerprint is sent as before.
    const pinned = await pinnedAddressOf(row)
    if (pinned && pinned !== addressFingerprint(address.to)) {
      await markFailed(row, ADDRESS_CHANGED)
      return 'failed'
    }
    // Only with TEXT_CONSENT=required: consent and the stop list. This can only refuse.
    if (rules) {
      const refused = await consentRefusal(row, address)
      if (refused) {
        await markFailed(row, refused)
        return 'failed'
      }
    }

    const student = await withStudentLink(row, row.body, row.body_en)
    const filled = await withInvoiceLink(row, student.body, student.bodyEn)
    // Chosen per channel, and only after the allowlist check above.
    const transport = getTransport(row.channel as QueueChannel)
    const result = await transport.send({
      channel: row.channel as QueueChannel,
      to: address.to,
      body: filled.body,
      language: row.language as QueueLanguage,
      // The outbox has no subject yet: an email gets one from its kind, in its language.
      ...(address.channel === 'email' ? { subject: emailSubject(row.kind, row.language) } : {}),
      senderUserId: row.approved_by ?? undefined,
      outboxId: row.id,
      note: row.note ?? undefined,
    })
    if (result.waiting) {
      await markWaiting(row)
      return 'waiting'
    }
    await markSent(row, result.providerMessageId)
    // The email's conversation, kept so a reply in it can be shown. Its own update, after the
    // message is already marked sent: if it fails (the column not there yet), the send is no less sent.
    if (result.threadId) await saveThreadId(row.id, result.threadId).catch(() => undefined)
    return 'sent'
  } catch (error) {
    const message = withoutInvoiceLinks(withoutStudentLinks(error instanceof Error ? error.message : 'send failed'))
    // The phone transport says why a text can be sent by hand instead.
    const detail = error instanceof Error && 'deliveryDetail' in error && typeof error.deliveryDetail === 'string' ? error.deliveryDetail : undefined
    // LogTransport and allowlist refusal never throw into here for the allowlist
    // case; a thrown error means the transport or link step failed. Do not log
    // the body (it may contain a raw student-link token).
    log.error('[dispatch] send error', {}, message)
    await markFailed(row, message, detail)
    return 'failed'
  }
}

/** How long a claimed message may sit on 'sending' before it is taken as cut off. A send takes seconds. */
export const STALE_SENDING_MS = 15 * 60_000

/** What the counselor reads on a message whose send was cut off part-way. */
export const STALE_SENDING_REASON = 'It is not known whether this went out: the send was cut off before it finished. Check with the recipient before sending it again.'

/**
 * A row claimed ('sending') more than STALE_SENDING_MS ago, that is not waiting
 * on the counselor's phone, was cut off part-way: the function stopped between
 * handing it to the transport and recording what happened. It may or may not
 * have gone, so it is never sent again here: it is marked failed with
 * STALE_SENDING_REASON, and the counselor decides. A row with a phone job is
 * left to the phone's own sweep. Every update re-checks the row is still
 * 'sending' and still old, so a send under way is never touched.
 */
export async function settleStaleSends(firmId: string): Promise<number> {
  const before = new Date(Date.now() - STALE_SENDING_MS).toISOString()
  const { data, error } = await serviceClient()
    .from('outbox')
    .select('id, firm_id, student_id, to_name, kind, delivery_detail')
    .eq('firm_id', firmId)
    .eq('status', 'sending')
    .lt('updated_at', before)
    .limit(50)
  if (error || !data?.length) return 0
  let settled = 0
  for (const row of data) {
    if (row.delivery_detail === 'phone_waiting') continue
    // A row the phone has a job for is the phone sweep's; an unreadable job table leaves it alone.
    const job = await serviceClient().from('phone_send_jobs').select('id').eq('outbox_id', row.id).maybeSingle()
    if (job.error || job.data) continue
    const moved = await serviceClient()
      .from('outbox')
      .update({ status: 'failed', error: STALE_SENDING_REASON })
      .eq('id', row.id)
      .eq('firm_id', firmId)
      .eq('status', 'sending')
      .lt('updated_at', before)
      .select('id')
    if (moved.error || !moved.data?.length) continue
    settled++
    await activity(row, `Not known whether a ${kindLabel(row.kind)} to ${row.to_name} was sent: the send was cut off.`)
  }
  return settled
}

/**
 * Claims and sends every due queued message for one firm. Atomic claim:
 * status queued → sending, skip when another caller already took the row.
 */
export async function dispatchFirm(firmId: string, options: { now?: Date } = {}): Promise<DispatchSummary> {
  const runStarted = Date.now()
  // Texts a phone never answered for are given up on here too, so a row does not sit on
  // "Waiting for your phone" until someone opens a page. It sends nothing, and a failure
  // (the phone tables not being there, say) never stops the messages below from going out.
  let swept = 0
  try {
    swept = await sweepJobs()
  } catch (error) {
    log.error('[dispatch] phone sweep', {}, error)
  }
  // A send cut off part-way is settled as not known, so it never sits on "Sending" for good. It sends nothing.
  try {
    swept += await settleStaleSends(firmId)
  } catch (error) {
    log.error('[dispatch] stale sends', {}, error)
  }
  // Meeting audio no longer needed (a saved, cancelled or long-failed transcript, or a deleted row) is removed. It sends nothing.
  try {
    await sweepRecordings(serviceClient(), firmId)
    // A recording whose tab closed (no slice for 15 minutes) goes on to be transcribed.
    if (env.recording()) await finishAbandoned(serviceClient(), firmId)
  } catch (error) {
    log.error('[dispatch] recordings sweep', {}, error)
  }
  // Morning summaries (daily_briefs) of a day more than 14 days back are removed. It sends nothing, and never throws.
  await sweepDailyBriefs(firmId)
  const allowlist = parseAllowlist(env.sendAllowlist())
  // Read only when the server requires consent. Otherwise every send below is exactly as before.
  const rules = env.textConsentRequired() ? await firmRules(firmId) : undefined
  const now = new Date().toISOString()
  const { data: due, error } = await serviceClient()
    .from('outbox')
    .select('id, firm_id, student_id, to_kind, to_name, parent_id, channel, language, kind, body, body_en, status, approved_by, note, trigger, task_id')
    .eq('firm_id', firmId)
    .eq('status', 'queued')
    .lte('send_after', now)
    .order('send_after', { ascending: true })

  if (error) throw new Error(`outbox read failed: ${error.message}`)

  const summary: DispatchSummary = { processed: 0, sent: 0, failed: 0, skipped: 0, waiting: 0, swept }
  if (rules) summary.held = 0
  for (const candidate of due ?? []) {
    // Quiet hours: a text is not claimed, so it stays queued and the first run after 9 AM takes it.
    if (rules && heldForQuietHours(candidate, rules, options.now)) {
      summary.held!++
      continue
    }
    const claimed = await serviceClient()
      .from('outbox')
      // The claim's time, so a send cut off part-way can be told from one under way (settleStaleSends).
      .update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('id', candidate.id)
      .eq('status', 'queued')
      .select('id, firm_id, student_id, to_kind, to_name, parent_id, channel, language, kind, body, body_en, status, approved_by, note, trigger, task_id')
      .maybeSingle()

    if (claimed.error) throw new Error(`outbox claim failed: ${claimed.error.message}`)
    if (!claimed.data) {
      summary.skipped++
      continue
    }

    summary.processed++
    const outcome = await processOne(claimed.data as OutboxRow, allowlist, rules)
    if (outcome === 'sent') summary.sent++
    else if (outcome === 'waiting') summary.waiting++
    else summary.failed++
  }
  // After the sends: Zoom cloud recordings of meetings that ended (ZOOM_RECORDINGS). Only reads Zoom; never throws.
  await checkFirmRecordings(serviceClient(), firmId, runStarted)
  return summary
}
