// One message that was sent (or queued, cancelled, or failed), as a bubble on
// the right of its thread. Everything the old Sent row could do sits on the
// bubble it belongs to: Undo during the 10 seconds, Retry, Cancel while a text
// waits for the phone, the "not confirmed" warning with its two answers, the
// by-hand line with "Open in Messages", Copy, and the English version.
//
// The handlers are the old row's, moved here unchanged. Retry and "Send again"
// queue through sendMessage like any approved send. Nothing here calls a transport.

import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { previewStudentLink } from '../../../shared/dispatch'
import { UNDO_SECONDS } from '../../../shared/outbox'
import { HAND_SENT_NOTE, NOT_CONFIRMED, canSendByHand } from '../../../shared/phoneGateway'
import { useApprovalSends } from '../../lib/approvalSends'
import { KIND_LABEL, answeredByHand } from '../../lib/conversations'
import { formatTimestamp } from '../../lib/dates'
import { canDeliver, messageStatusLabel } from '../../lib/delivery'
import { findStudent } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { copyText, textWithStudentLink } from '../../lib/studentLinks'
import { callPhone, phoneReason } from '../../services/phone'
import { useData, useStore } from '../../store/store'
import type { OutboxMessage } from '../../types'
import { TimeLeft } from '../motion'
import { OpenInMessages } from '../OpenInMessages'
import { Button, cx, useToast } from '../ui'

const reasonOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

export function SentBubble({ message: m, marked }: { message: OutboxMessage; /** Arrived at by a link to this message: shown marked for a moment. */ marked?: boolean }) {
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
    toast('Queued again. Undo is on the toast.')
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
    toast('Queued again. Undo is on the toast.')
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
  const time = new Date(m.sentAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

  return (
    <li data-message={m.id} className="flex flex-col items-end gap-1">
      <div className="flex max-w-full items-end justify-end gap-1">
        <Button variant="quiet" className="min-w-11 shrink-0 justify-center px-3" aria-label={`Copy the message for ${CHANNEL_LABEL[m.channel]}`} title={`Copy for ${CHANNEL_LABEL[m.channel]}`} onClick={copy}>
          <Copy size={18} strokeWidth={1.75} aria-hidden />
        </Button>
        <div
          tabIndex={0}
          aria-label={`${KIND_LABEL[m.kind]} by ${CHANNEL_LABEL[m.channel]}, ${full}. ${messageStatusLabel(m, now)}.`}
          title={full}
          className={cx(
            'min-w-0 max-w-[min(70%,40rem)] rounded-2xl rounded-br-md px-4 py-2.5 text-sm leading-relaxed transition-shadow',
            failed ? 'border-2 border-bad bg-surface text-ink' : cancelled ? 'border border-line bg-surface-2 text-ink-soft' : 'bg-accent text-on-primary',
            marked && 'ring-4 ring-accent-soft-2',
          )}
        >
          <p lang={m.language} className="whitespace-pre-wrap break-words">
            {previewStudentLink(m.body)}
          </p>
          {english && m.bodyEn && (
            <p className={cx('mt-2 whitespace-pre-wrap break-words border-t pt-2 text-[13px]', failed || cancelled ? 'border-line' : 'border-on-primary/30')}>
              <span className="block text-xs font-semibold opacity-80">English, for you</span>
              {previewStudentLink(m.bodyEn)}
            </p>
          )}
        </div>
      </div>

      {/* One quiet line: how it went, and when. The full date and time are on hover and focus of the bubble. */}
      <p className="max-w-full text-right text-[13px] text-muted">
        {CHANNEL_LABEL[m.channel]}
        {m.language !== 'en' && ` · ${LANGUAGE_LABEL[m.language]}`}
        {` · ${KIND_LABEL[m.kind]} · `}
        <span className={cx('font-semibold', failed ? 'text-bad' : 'text-ink')}>{messageStatusLabel(m, now)}</span>
        {m.trigger !== 'approved' && ' · Sent by a reminder rule'}
        {note && ` · ${note}`}
        {' · '}
        <time dateTime={m.sentAt} title={full}>
          {time}
        </time>
        {m.bodyEn && (
          <>
            {' · '}
            <button type="button" className="tap-link font-semibold text-accent hover:underline" aria-expanded={english} onClick={() => setEnglish(!english)}>
              {english ? 'Hide English' : 'Show English'}
            </button>
          </>
        )}
      </p>

      {counting && (
        <div className="flex max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <span className="flex flex-col items-end gap-1">
            <span className="nums text-[13px] font-semibold text-ink">
              {canDeliver(m.channel) ? 'Sending in' : 'Approved to send by hand. Undo for'} {left} {left === 1 ? 'second' : 'seconds'}.
            </span>
            <TimeLeft from={m.approvedAt ?? m.sentAt} until={m.sendAfter} className="text-accent" />
          </span>
          {/* The database has to have queued it before it can be cancelled. */}
          <Button disabled={!confirmed} busy={undoing} onClick={undo}>
            Undo
          </Button>
        </div>
      )}

      {(failed && !sentByHand && canDeliver(m.channel)) || waitingForPhone ? (
        <div className="flex flex-wrap justify-end gap-2">
          {failed && !sentByHand && canDeliver(m.channel) && <Button onClick={retry}>Retry</Button>}
          {waitingForPhone && (
            <Button busy={busy} onClick={() => void askPhone('cancel', { outboxId: m.id })}>
              Cancel
            </Button>
          )}
        </div>
      ) : null}

      {notConfirmed && (
        <div role="alert" className="flex max-w-[min(100%,34rem)] flex-col gap-2 rounded-lg bg-warn-soft px-3 py-2">
          <p className="text-[13px] text-warn">{NOT_CONFIRMED}</p>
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
        <div className="flex max-w-[min(100%,34rem)] flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
          <p className="min-w-0 flex-1 basis-48 text-[13px] text-ink-soft">
            {phone ? 'This text did not go out through your phone. You can send it yourself from this device.' : `${m.toName} has no phone number on file, so there is nowhere to send this.`}
          </p>
          {phone && (
            <OpenInMessages
              phone={phone}
              text={handText}
              onError={setHandError}
              onOpen={() => {
                setHandError(undefined)
                again(HAND_SENT_NOTE)
                toast(`Opening your Messages app. You can undo the queued message for ${UNDO_SECONDS} seconds.`)
              }}
            />
          )}
        </div>
      )}
      {handError && (
        <p role="alert" className="max-w-[min(100%,34rem)] text-right text-[13px] text-bad">
          {handError}
        </p>
      )}
    </li>
  )
}
