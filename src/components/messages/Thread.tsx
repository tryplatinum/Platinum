// The right pane of Messages: one person's thread. What was sent, and what they
// wrote back to an email when "Show replies" is on, oldest first with a line per
// day, then, after "Not sent yet", everything waiting to go out
// to them. A waiting item has a dashed outline and no fill, so it can never be
// taken for something that went out.
//
// A draft to approve is the Inbox's own approval card, drawn here from the same
// item: deciding it in either place removes it from both. A scheduled reminder
// is queued by "Send now" exactly as the daily send would queue it. A weekly
// text is the weekly text row. There is no box for typing a message here:
// "Write a message" on the Messages page makes a draft, which then waits in this thread.

import { ChevronLeft } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { previewStudentLink } from '../../../shared/dispatch'
import { UNDO_SECONDS } from '../../../shared/outbox'
import { KIND_LABEL, dayHeading, localDay, replyMark, timeline, type Conversation, type WaitingItem } from '../../lib/conversations'
import { canDeliver, notConnectedLine } from '../../lib/delivery'
import { APPROVAL_TYPE_LABEL } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import type { ReminderDraft } from '../../lib/reminders'
import { copyText, textWithStudentLink } from '../../lib/studentLinks'
import { useStore } from '../../store/store'
import { ApprovalCard } from '../ApprovalCard'
import { Button, Modal, Pill, cx, useToast } from '../ui'
import { useGoogleStatusQuietly } from '../../services/google'
import { ReplyBubble } from './ReplyBubble'
import { SentBubble } from './SentBubble'
import { ParentCopyBlock, WeeklyTextRow } from './WeeklyTextRow'

export function Thread({
  conversation: c,
  messageId,
  onBack,
  heading,
  scrolls,
}: {
  conversation: Conversation
  /** A message to scroll to and mark for a moment (`?message=`). */
  messageId?: string
  /** One column: the thread has taken the list's place, and this goes back to it. */
  onBack?: () => void
  heading?: Ref<HTMLHeadingElement>
  /** Two panes: the thread scrolls inside its own pane. Otherwise the page scrolls. */
  scrolls: boolean
}) {
  const body = useRef<HTMLDivElement>(null)
  const [marked, setMarked] = useState(messageId)

  // Opens at the newest sent message with what is waiting in view, or at the message a link named.
  useLayoutEffect(() => {
    const pane = body.current
    if (!pane) return
    const named = messageId ? pane.querySelector<HTMLElement>(`[data-message="${CSS.escape(messageId)}"]`) : null
    const target = named ?? pane.querySelector<HTMLElement>('[data-not-sent]') ?? pane.querySelector<HTMLElement>('[data-message]:last-of-type') ?? pane.lastElementChild
    if (!(target instanceof HTMLElement)) return
    if (scrolls) pane.scrollTop = Math.max(0, target.offsetTop - pane.offsetTop - (named ? pane.clientHeight / 3 : pane.clientHeight / 2))
    // One column: the page scrolls. Not when the thread has nothing above what is waiting.
    else if (named || pane.querySelector('[data-message]')) target.scrollIntoView({ block: 'center' })
  }, [c.id, messageId, scrolls])
  useEffect(() => {
    setMarked(messageId)
    if (!messageId) return
    const timer = setTimeout(() => setMarked(undefined), 2500)
    return () => clearTimeout(timer)
  }, [messageId, c.id])

  // Opening the thread is reading it: its replies stop being new, here and in the Inbox.
  const markRepliesSeen = useStore((s) => s.markRepliesSeen)
  const unseen = c.replies.filter((r) => !r.seenAt).map((r) => r.id).join(' ')
  useEffect(() => {
    if (unseen) markRepliesSeen(unseen.split(' '))
  }, [unseen, markRepliesSeen])
  const repliesOn = Boolean(useGoogleStatusQuietly()?.replies)
  const entries = timeline(c)
  /** The email addresses Platinum holds for this person. */
  const onFile = [c.who === 'parent' ? c.parent?.email : c.student?.email].filter((a): a is string => Boolean(a))

  const person = c.who === 'parent' ? c.parent : undefined
  const channel = person?.channel ?? (c.who === 'student' ? c.student?.preferredChannel : undefined)
  const language = person?.language ?? (c.who === 'student' ? 'en' : undefined)
  let day = ''

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-1 border-b border-line px-4 py-3 sm:px-5">
        {onBack && (
          <Button variant="quiet" className="-ml-3 self-start" onClick={onBack}>
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden />
            Back
          </Button>
        )}
        <h2 ref={heading} tabIndex={-1} className="text-base font-semibold text-heading focus:outline-none">
          {c.name}
        </h2>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
          {c.who === 'student' ? (
            c.student ? (
              <Link to={`/app/students/${c.student.id}`} className="tap-link font-medium text-accent hover:underline">
                Student
              </Link>
            ) : (
              'Student'
            )
          ) : (
            <span>
              Parent of{' '}
              {c.student ? (
                <Link to={`/app/students/${c.student.id}`} className="tap-link font-medium text-accent hover:underline">
                  {c.student.firstName}
                </Link>
              ) : (
                'a student'
              )}
            </span>
          )}
          <span className="nums">
            {[channel && `Prefers ${CHANNEL_LABEL[channel]}`, language && LANGUAGE_LABEL[language], `${c.sent.length} sent${c.replies.length > 0 ? `, ${c.replies.length} ${c.replies.length === 1 ? 'reply' : 'replies'}` : ''}${c.waiting.length > 0 ? `, ${c.waiting.length} not sent yet` : ''}`].filter(Boolean).join(' · ')}
          </span>
        </p>
      </header>

      <div ref={body} className={cx('flex flex-col gap-4 px-4 py-4 sm:px-5', scrolls && 'min-h-0 flex-1 overflow-y-auto')}>
        {entries.length === 0 && <p className="text-center text-[13px] text-muted">Nothing has been sent to {c.name} yet.</p>}
        <ol className="flex flex-col gap-4" aria-label={c.replies.length > 0 ? `Messages with ${c.name}` : `Sent to ${c.name}`}>
          {entries.map((entry) => {
            const starts = localDay(entry.at) !== day
            day = localDay(entry.at)
            const key = entry.type === 'sent' ? entry.message.id : replyMark(entry.reply.id)
            return (
              <FragmentWithDay key={key} day={starts ? dayHeading(entry.at) : undefined}>
                {entry.type === 'sent' ? <SentBubble message={entry.message} marked={marked === key} /> : <ReplyBubble reply={entry.reply} mark={key} marked={marked === key} onFile={onFile} />}
              </FragmentWithDay>
            )
          })}
        </ol>

        {c.waiting.length > 0 && (
          <>
            <Divider data-not-sent>Not sent yet</Divider>
            <ul className="flex flex-col gap-4" aria-label={`Not sent to ${c.name} yet`}>
              {c.waiting.map((w) => (
                <Waiting key={w.key} item={w} conversation={c} />
              ))}
            </ul>
          </>
        )}

        <p className="pt-2 text-center text-[13px] text-muted">
          {repliesOn || c.replies.length > 0
            ? 'Replies to emails sent from Platinum show here while the app is open. Everything else arrives in your own email and phone.'
            : 'Replies arrive in your own email and phone. Platinum shows what it sent.'}
        </p>
      </div>
    </div>
  )
}

function FragmentWithDay({ day, children }: { day?: string; children: ReactNode }) {
  return (
    <>
      {day && (
        <li>
          <Divider>{day}</Divider>
        </li>
      )}
      {children}
    </>
  )
}

function Divider({ children, ...rest }: { children: ReactNode; 'data-not-sent'?: boolean }) {
  return (
    <div {...rest} className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-muted">
      <span className="h-px flex-1 bg-line" aria-hidden />
      <span>{children}</span>
      <span className="h-px flex-1 bg-line" aria-hidden />
    </div>
  )
}

/** The dashed bubble around anything that has not gone out. */
function Bubble({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <li className="flex justify-end">
      <div className="flex w-full max-w-[min(100%,40rem)] flex-col gap-2 rounded-2xl rounded-br-md border-2 border-dashed border-line-strong px-4 py-3">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        {children}
      </div>
    </li>
  )
}

function Waiting({ item, conversation }: { item: WaitingItem; conversation: Conversation }) {
  switch (item.type) {
    case 'draft':
      return (
        <Bubble label={<>Draft to approve · {APPROVAL_TYPE_LABEL[item.item.kind]}</>}>
          {/* The Inbox's own card, from the same item: its buttons, its wording for a channel that is not connected, its sources. */}
          <ApprovalCard item={item.item} compact hideKind />
        </Bubble>
      )
    case 'scheduled':
      return <Scheduled reminder={item.reminder} />
    case 'weekly':
      return (
        <Bubble label="This week’s text">
          <WeeklyTextRow row={item.row} />
        </Bubble>
      )
    case 'weekly_parent':
      return conversation.student ? (
        <Bubble label="Goes with this week’s text">
          <ParentCopyBlock text={item.weekly} student={conversation.student} bare />
        </Bubble>
      ) : null
  }
}

/** A reminder a rule has scheduled. "Send now" queues this one, as the daily send would. */
function Scheduled({ reminder: r }: { reminder: ReminderDraft }) {
  const toast = useToast()
  const sendMessage = useStore((s) => s.sendMessage)
  const [english, setEnglish] = useState(false)
  const [skipping, setSkipping] = useState(false)
  const [error, setError] = useState<string>()
  const m = r.message
  const deliverable = canDeliver(m.channel)

  const sendNow = () => {
    sendMessage({ ...m, trigger: 'automatic' })
    toast(`Queued. Sending in ${UNDO_SECONDS} seconds.`)
  }
  /** On a channel that is not connected: nothing is approved or logged unless the text reached the clipboard. */
  const copy = () =>
    void copyText(m.toKind === 'student' ? textWithStudentLink(r.studentId, m.body) : m.body)
      .then(() => {
        sendMessage({ ...m, trigger: 'approved' })
        toast(`Copied. Paste it into ${CHANNEL_LABEL[m.channel]} to ${m.toName}.`)
      })
      .catch((e: unknown) => toast(`${e instanceof Error ? e.message : 'Nothing was copied.'} This reminder is not marked approved.`))
  const skip = async (mode: 'once' | 'until_on') => {
    setSkipping(false)
    setError(undefined)
    try {
      await useStore.getState().skipReminder(r.key, mode, r.studentId, r.taskTitle)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not skip the reminder.')
    }
  }

  return (
    <Bubble
      label={
        <>
          Scheduled for the next daily send
          <Pill tone={m.kind === 'reminder_late' ? 'bad' : 'warn'} className="normal-case tracking-normal">
            {KIND_LABEL[m.kind]}
          </Pill>
        </>
      }
    >
      <p className="text-[13px] text-muted">
        To {m.toName} · {CHANNEL_LABEL[m.channel]}
        {m.language !== 'en' && ` · ${LANGUAGE_LABEL[m.language]}`}
      </p>
      {!deliverable && <p className="text-[13px] font-medium text-warn">{notConnectedLine(m.channel)}</p>}
      <p lang={m.language} className="whitespace-pre-wrap break-words text-sm leading-relaxed">
        {previewStudentLink(m.body)}
      </p>
      {english && m.bodyEn && (
        <p className="whitespace-pre-wrap break-words rounded-lg border border-line p-3 text-[13px] leading-relaxed text-ink-soft">
          <span className="mb-1 block text-xs font-semibold text-muted">English, for you</span>
          {previewStudentLink(m.bodyEn)}
        </p>
      )}
      <p className="text-[13px] text-muted">Reminder about “{r.taskTitle}”</p>
      <div className="flex flex-wrap items-center gap-2">
        {deliverable ? <Button onClick={sendNow}>Send now</Button> : <Button onClick={copy}>Copy for {CHANNEL_LABEL[m.channel]}</Button>}
        <Button onClick={() => setSkipping(true)}>Skip</Button>
        {m.bodyEn && (
          <Button variant="quiet" aria-expanded={english} onClick={() => setEnglish(!english)}>
            {english ? 'Hide English' : 'Show English'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-bad">
          {error}
        </p>
      )}
      {skipping && (
        <Modal title="Skip this reminder?" onClose={() => setSkipping(false)}>
          <p className="text-sm text-ink-soft">It will not be sent. You can undo from the toast.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button variant="primary" onClick={() => void skip('once')}>
              Skip this time
            </Button>
            <Button onClick={() => void skip('until_on')}>Skip until I turn it back on</Button>
            <Button variant="quiet" onClick={() => setSkipping(false)}>
              Cancel
            </Button>
          </div>
        </Modal>
      )}
    </Bubble>
  )
}
