// One message that was sent (or queued, cancelled, or failed), as an entry on
// its thread's line: the words on Paper, then one caption saying how it went.
// Everything the old Sent row could do sits with the message it belongs to:
// Undo during the 10 seconds, Retry, Cancel while a text waits for the phone,
// the "not confirmed" warning with its two answers, the by-hand line with
// "Open in Messages", Copy, and the English version.
//
// The handlers are the old row's, moved here unchanged. Retry and "Send again"
// queue through sendMessage like any approved send. Nothing here calls a transport.

import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { previewStudentLink } from '../../../shared/dispatch'
import { HAND_SENT_NOTE, NOT_CONFIRMED, canSendByHand } from '../../../shared/phoneGateway'
import { useApprovalSends } from '../../lib/approvalSends'
import { answeredByHand, kindLabelOf } from '../../lib/conversations'
import { formatTimestamp } from '../../lib/dates'
import { canDeliver, messageStatusLabel } from '../../lib/delivery'
import { findStudent } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { copyText, textWithStudentLink } from '../../lib/studentLinks'
import { callPhone, phoneReason } from '../../services/phone'
import { useData, useStore } from '../../store/store'
import type { OutboxMessage } from '../../types'
import { HoldRing } from '../motion'
import { OpenInMessages } from '../OpenInMessages'
import { Button, Paper, cx, useToast } from '../ui'

const reasonOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

export function SentBubble({ message: m, marked, dated }: { message: OutboxMessage; /** Arrived at by a link to this message: shown marked for a moment. */ marked?: boolean; /** Say the day as well as the time: there is no date column beside it. */ dated?: boolean }) {
  const toast = useToast()
  const sendMessage = useStore((s) => s.sendMessage)
  const reload = useStore((s) => s.reload)
  const data = useData()
  const [busy, setBusy] = useState(false)
  const [english, setEnglish] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const left = m.status === 'queued' ? Math.ceil((Date.parse(m.sendAfter) - now) / 1000) : 0
  const counting = left > 0
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [counting])

  const again = (note: string | undefined) =>
    sendMessage({
      studentId: m.studentId,
      toKind: m.toKind,
      toName: m.toName,
      parentId: m.parentId,
      channel: m.channel,
      language: m.language,
      kind: m.kind,
      body: m.body,
      bodyEn: m.bodyEn,
      trigger: 'approved',
      taskId: m.taskId,
      note,
      dedupeKey: m.dedupeKey,
    })
  const retry = () => {
    again(m.note)
  }

  // ── A text that went to the counselor's own phone ──
  const waitingForPhone = m.status === 'sending' && m.detail === 'phone_waiting'
  const notConfirmed = m.status === 'sending' && m.detail === 'phone_unknown'
  /** The same text, logged later as sent by hand: this message needs nothing more. */
  const sentByHand = answeredByHand(data.outbox, m)
  const byHand = canSendByHand(m) && !sentByHand
  const student = findStudent(data, m.studentId)
  const phone = (m.toKind === 'parent' ? student?.parents.find((p) => p.id === m.parentId)?.phone : student?.phone)?.trim()
  /** What went wrong the last time this message was copied, undone or opened in Messages. */
  const [handError, setHandError] = useState<string>()
  /** The text to send by hand. The student's link is filled in here; the stored row keeps the placeholder. */
  const handText = () => (m.toKind === 'student' ? textWithStudentLink(m.studentId, m.body) : m.body)
  const askPhone = async (action: string, body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setHandError(undefined)
    try {
      await callPhone(action, body)
      return true
    } catch (e) {
      setHandError(phoneReason(e))
      return false
    } finally {
      await reload(true)
      setBusy(false)
    }
  }
  const sendAgain = async () => {
    if (!(await askPhone('resolve', { outboxId: m.id, sent: false, again: true }))) return
    again(m.note)
  }
  const copy = () => {
    setHandError(undefined)
    void copyText(handText())
      .then(() => toast(`Copied. Paste it into ${CHANNEL_LABEL[m.channel]} yourself.`))
      .catch((e: unknown) => setHandError(reasonOf(e, 'Nothing was copied. Please try again.')))
  }

  // ── Undo, during the hold: the same queued message the toast cancels ──
  const confirmed = useApprovalSends((s) => Boolean(s.confirmed[m.id]))
  const [undoing, setUndoing] = useState(false)
  const undo = () => {
    setUndoing(true)
    setHandError(undefined)
    void useStore
      .getState()
      .cancelQueued(m.id)
      .catch((e: unknown) => setHandError(reasonOf(e, 'Could not undo the message.')))
      .finally(() => setUndoing(false))
  }

  const failed = m.status === 'failed'
  const cancelled = m.status === 'cancelled'
  const note = m.note?.replace('Legacy simulated send.', 'Sample message, not sent.')
  const full = formatTimestamp(m.sentAt)
  const time = `${dated ? `${new Date(m.sentAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ` : ''}${new Date(m.sentAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`

  return (
    <div data-message={m.id} data-status={m.status} className="flex flex-col items-start gap-2">
      <div
        tabIndex={0}
        aria-label={`${kindLabelOf(m)} by ${CHANNEL_LABEL[m.channel]}, ${full}. ${messageStatusLabel(m, now)}.`}
        title={full}
        className={cx('w-full max-w-[680px] rounded-card transition-shadow', marked && 'shadow-[0_0_0_3px_var(--color-accent-soft-2)]', cancelled && 'opacity-60')}
      >
        <Paper to={[kindLabelOf(m), CHANNEL_LABEL[m.channel], m.language !== 'en' && LANGUAGE_LABEL[m.language]].filter(Boolean).join(' · ')} lang={m.language}>
          {previewStudentLink(m.body)}
          {english && m.bodyEn && (
            <span lang="en" className="mt-4 block border-t border-paper-edge pt-4">
              <span className="text-caption block text-muted">English</span>
              {previewStudentLink(m.bodyEn)}
            </span>
          )}
        </Paper>
      </div>

      {/* One quiet line: how it went, and when. The full date and time are on hover and focus of the Paper. */}
      <p className="text-caption flex max-w-full flex-wrap items-center gap-x-2 text-muted">
        {/* A reminder the owner's switch sent says so in one phrase; nobody pressed anything for it. */}
        <span className={failed ? 'text-bad' : 'text-ink'}>{automaticallySent(m) ? 'Sent automatically by a reminder rule' : messageStatusLabel(m, now)}</span>
        {m.trigger !== 'approved' && !automaticallySent(m) && <span>· Automatically, by a reminder rule</span>}
        {note && <span>· {note}</span>}
        <span>
          ·{' '}
          <time dateTime={m.sentAt} title={full}>
            {time}
          </time>
        </span>
        {m.bodyEn && (
          <button type="button" className="text-accent hover:underline" aria-expanded={english} onClick={() => setEnglish(!english)}>
            {english ? 'Hide English' : 'Show English'}
          </button>
        )}
        <button type="button" className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-control text-muted hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label={`Copy the message for ${CHANNEL_LABEL[m.channel]}`} title={`Copy for ${CHANNEL_LABEL[m.channel]}`} onClick={copy}>
          <Copy size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </p>

      {counting && (
        <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1">
          <HoldRing from={m.approvedAt ?? m.sentAt} until={m.sendAfter} className="text-primary" />
          <span className="nums text-caption text-ink">
            {canDeliver(m.channel) ? 'Sending in' : 'Approved to send by hand. Undo for'} {left} {left === 1 ? 'second' : 'seconds'}.
          </span>
          {/* The database has to have queued it before it can be cancelled. */}
          <Button variant="text" disabled={!confirmed} busy={undoing} onClick={undo}>
            Undo
          </Button>
        </div>
      )}

      {(failed && !sentByHand && canDeliver(m.channel)) || waitingForPhone ? (
        <div className="flex flex-wrap gap-2">
          {failed && !sentByHand && canDeliver(m.channel) && <Button onClick={retry}>Retry</Button>}
          {waitingForPhone && (
            <Button busy={busy} onClick={() => void askPhone('cancel', { outboxId: m.id })}>
              Cancel
            </Button>
          )}
        </div>
      ) : null}

      {notConfirmed && (
        <div role="alert" className="flex max-w-[680px] flex-col items-start gap-2">
          <p className="text-caption text-warn">{NOT_CONFIRMED}</p>
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={() => void askPhone('resolve', { outboxId: m.id, sent: true })}>
              It was sent
            </Button>
            <Button disabled={busy} onClick={() => void sendAgain()}>
              Send again
            </Button>
          </div>
        </div>
      )}
      {byHand && (
        <div className="flex max-w-[680px] flex-wrap items-center gap-3">
          <p className="text-caption min-w-0 flex-1 basis-48 text-muted">{phone ? 'Not sent through your phone. Send it from this device.' : `${m.toName} has no phone number on file.`}</p>
          {phone && (
            <OpenInMessages
              phone={phone}
              text={handText}
              onError={setHandError}
              onOpen={() => {
                setHandError(undefined)
                again(HAND_SENT_NOTE)
                toast('Opening your Messages app.')
              }}
            />
          )}
        </div>
      )}
      {handError && (
        <p role="alert" className="text-caption max-w-[680px] text-bad">
          {handError}
        </p>
      )}
    </div>
  )
}

/** A message the owner's "Send reminders automatically" switch queued, and that has gone. */
export const automaticallySent = (m: Pick<OutboxMessage, 'trigger' | 'status'>): boolean => m.trigger === 'automatic' && m.status === 'sent'
