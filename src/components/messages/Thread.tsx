// The right pane of Messages: one person's thread, as a line. Each thing sent
// is a dot with its date and the words on Paper; what they wrote back to an
// email, when "Show replies" is on, is a Paper set further right. Then what is
// waiting to go out: a draft is the spark, a scheduled reminder or this week's
// text is an open dot. The line ends at "Write a message".
//
// A draft to approve is the Inbox's own approval card, drawn here from the same
// item: deciding it in either place removes it from both. A scheduled reminder
// goes out by itself, with "Send reminders automatically" on, the next time the app checks. A weekly
// text is the weekly text row. There is no box for typing a message here:
// "Write a message" makes a draft, which then waits in this thread.

import { ChevronLeft } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { previewStudentLink } from '../../../shared/dispatch'
import { KIND_LABEL, needsAttention, replyMark, timeline, type Conversation, type WaitingItem } from '../../lib/conversations'
import { APPROVAL_TYPE_LABEL, fullName } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import type { ReminderDraft } from '../../lib/reminders'
import { useStore } from '../../store/store'
import { ApprovalCard } from '../ApprovalCard'
import { Line, type DotKind, type LineEntry } from '../Line'
import { usePeek } from '../Peek'
import { Button, DecisionBar, KindIcon, Modal, ModalFooter, Paper, cx, type Kind } from '../ui'
import { ROW_BAR } from './WeeklyTextRow'
import { useGoogleStatusQuietly } from '../../services/google'
import { ReplyBubble } from './ReplyBubble'
import { InAppBubble, InAppReply, inAppMark } from './InApp'
import { markInAppRead } from '../../services/inAppMessages'
import { SentBubble } from './SentBubble'
import { ParentCopyBlock, WeeklyTextRow } from './WeeklyTextRow'

/** "Dec 1", for the column left of the line. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** The icon that stands for a kind of approval in a thread. */
const KIND_OF: Partial<Record<string, Kind>> = { reminder: 'reminder', report: 'report', parent_update: 'report', agent_parent_update: 'report', recap: 'notes', weekly_text: 'weekly', weekly_parent: 'weekly' }

export function Thread({
  conversation: c,
  messageId,
  onBack,
  heading,
  scrolls,
  onWrite,
  unread = false,
}: {
  conversation: Conversation
  /** The thread was opened for the counselor, not by them: its replies stay new until they do something in it. */
  unread?: boolean
  /** A message to scroll to and mark for a moment (`?message=`). */
  messageId?: string
  /** One column: the thread has taken the list's place, and this goes back to it. */
  onBack?: () => void
  heading?: Ref<HTMLHeadingElement>
  /** Two panes: the thread scrolls inside its own pane. Otherwise the page scrolls. */
  scrolls: boolean
  /** Opens "Write a message": the last dot on the line. */
  onWrite?: () => void
}) {
  const body = useRef<HTMLDivElement>(null)
  const [marked, setMarked] = useState(messageId)
  const peek = usePeek()

  // Opens at the newest sent message with what is waiting in view, or at the message a link named.
  useLayoutEffect(() => {
    const pane = body.current
    if (!pane) return
    const named = messageId ? pane.querySelector<HTMLElement>(`[data-message="${CSS.escape(messageId)}"]`) : null
    const target = named ?? pane.querySelector<HTMLElement>('[data-not-sent]') ?? [...pane.querySelectorAll<HTMLElement>('[data-message]')].at(-1) ?? pane.lastElementChild
    if (!(target instanceof HTMLElement)) return
    if (scrolls) pane.scrollTop = Math.max(0, target.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - (named ? pane.clientHeight / 3 : pane.clientHeight / 2))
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
    if (unseen && !unread) markRepliesSeen(unseen.split(' '))
  }, [unseen, unread, markRepliesSeen])
  // The same for what the student wrote inside Platinum.
  const inAppUnread = c.counts.inAppUnread ?? 0
  useEffect(() => {
    if (inAppUnread > 0 && !unread) void markInAppRead(c.studentId)
  }, [inAppUnread, unread, c.studentId])
  const repliesOn = Boolean(useGoogleStatusQuietly()?.replies)
  const entries = timeline(c)
  /** The email addresses Platinum holds for this person. */
  const onFile = [c.who === 'parent' ? c.parent?.email : c.student?.email].filter((a): a is string => Boolean(a))

  const person = c.who === 'parent' ? c.parent : undefined
  const channel = person?.channel ?? (c.who === 'student' ? c.student?.preferredChannel : undefined)
  const language = person?.language ?? (c.who === 'student' ? 'en' : undefined)
  const now = Date.now()

  const line: LineEntry[] = [
    ...entries.map((entry): LineEntry => {
      if (entry.type === 'reply') {
        const key = replyMark(entry.reply.id)
        return { key, kind: 'past', when: dayOf(entry.at), children: <ReplyBubble reply={entry.reply} mark={key} marked={marked === key} onFile={onFile} dated={!scrolls} /> }
      }
      if (entry.type === 'inapp') {
        const key = inAppMark(entry.inApp.id)
        return { key, kind: 'past', when: dayOf(entry.at), children: <InAppBubble message={entry.inApp} studentName={c.name} marked={marked === key} dated={!scrolls} /> }
      }
      const m = entry.message
      const kind: DotKind = m.status === 'failed' && needsAttention(c.sent, m) ? 'late' : m.status === 'queued' && Date.parse(m.sendAfter) > now ? 'next' : 'past'
      return { key: m.id, kind, when: dayOf(entry.at), children: <SentBubble message={m} marked={marked === m.id} dated={!scrolls} /> }
    }),
    ...c.waiting.map((w, i): LineEntry => ({ key: w.key, kind: w.type === 'draft' ? 'ai' : 'later', when: w.type === 'draft' ? 'Draft' : w.type === 'scheduled' ? 'Next' : 'Weekly', children: <Waiting item={w} conversation={c} first={i === 0} /> })),
    ...(onWrite
      ? [
          {
            key: 'write',
            kind: 'later' as const,
            children: (
              <Button variant="text" onClick={onWrite}>
                Write a message
              </Button>
            ),
          },
        ]
      : []),
  ]
  // A student who has written in Platinum can be answered there, at once and nowhere else.
  if (c.who === 'student' && c.student && (c.inApp?.length ?? 0) > 0) line.push({ key: 'in-app-reply', kind: 'later', children: <InAppReply studentId={c.studentId} firstName={c.student.firstName} /> })
  const replyKeys = new Set([...c.replies.map((r) => replyMark(r.id)), ...(c.inApp ?? []).filter((m) => m.authorKind === 'student').map((m) => inAppMark(m.id))])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {onBack && (
        <Button variant="text" className="mb-1 shrink-0 self-start" onClick={onBack}>
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
          Back
        </Button>
      )}
      {/* The name on its line; who they are and where an answer arrives share its baseline. */}
      <header data-heading-row className="mb-4 flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line pb-3">
        <h2 ref={heading} tabIndex={-1} className="text-section focus:outline-none">
          {c.name}
        </h2>
        <p className="text-caption flex flex-wrap items-baseline gap-x-2 text-muted">
          <span>{[channel && CHANNEL_LABEL[channel], language && LANGUAGE_LABEL[language]].filter(Boolean).join(' · ')}</span>
          {c.student && (
            <>
              <span aria-hidden>·</span>
              {/* The student, opened beside the thread. */}
              <button type="button" data-peek-link className="text-accent hover:underline" onClick={() => peek.open(c.student!.id)}>
                {c.who === 'student' ? 'Student' : `Parent of ${fullName(c.student)}`}
              </button>
            </>
          )}
          {/* Where an answer will arrive: on the heading's row, not a line by itself under the thread. */}
          <span aria-hidden>·</span>
          <span>{repliesOn || c.replies.length > 0 ? 'Email replies show here.' : 'Replies go to your email.'}</span>
          {(c.inApp?.length ?? 0) > 0 && (
            <>
              <span aria-hidden>·</span>
              <span>Messages in Platinum show here.</span>
            </>
          )}
        </p>
      </header>

      <div ref={body} className={cx('flex flex-col gap-2', scrolls && '-mr-3 min-h-0 flex-1 overflow-y-auto pr-3')}>
        {entries.length === 0 && c.waiting.length === 0 && <p className="text-lede text-muted">Nothing sent yet.</p>}
        {/* Beside the list there is room for the date column. In one column the date is in each entry's caption. */}
        <Line entries={line} times={scrolls} label={`Messages with ${c.name}`} indent={(e) => scrolls && replyKeys.has(e.key)} />
      </div>
    </div>
  )
}

function Waiting({ item, conversation, first }: { item: WaitingItem; conversation: Conversation; /** The first thing not sent: the thread opens here. */ first: boolean }) {
  const mark = first ? { 'data-not-sent': true } : {}
  switch (item.type) {
    case 'draft':
      return (
        <div {...mark} data-waiting="draft" className="flex max-w-[680px] flex-col gap-2">
          <p className="text-caption flex items-center gap-2 text-muted">
            <KindIcon kind={KIND_OF[item.item.kind] ?? 'weekly'} name={APPROVAL_TYPE_LABEL[item.item.kind]} />
            {APPROVAL_TYPE_LABEL[item.item.kind]}
          </p>
          {/* The Inbox's own card, from the same item: its buttons, its wording for a channel that is not connected, its sources. */}
          <ApprovalCard item={item.item} compact hideKind />
        </div>
      )
    case 'scheduled':
      return (
        <div {...mark} data-waiting="scheduled">
          <Scheduled reminder={item.reminder} />
        </div>
      )
    case 'weekly':
      return (
        <div {...mark} data-waiting="weekly" className="flex max-w-[680px] flex-col gap-2">
          <p className="text-caption flex items-center gap-2 text-muted">
            <KindIcon kind="weekly" />
            This week’s text
          </p>
          <WeeklyTextRow row={item.row} />
        </div>
      )
    case 'weekly_parent':
      return conversation.student ? (
        <div {...mark} data-waiting="weekly_parent" className="flex max-w-[680px] flex-col gap-2">
          <p className="text-caption flex items-center gap-2 text-muted">
            <KindIcon kind="weekly" />
            With this week’s text
          </p>
          <ParentCopyBlock text={item.weekly} student={conversation.student} bare />
        </div>
      ) : null
  }
}

/**
 * A reminder that will go out by itself: "Send reminders automatically" is on and Platinum can deliver it.
 * It is queued when the app loads and once an hour, so this is only seen for one that became due since.
 * It can be read and skipped here; there is no button to send it, because nobody has to.
 */
function Scheduled({ reminder: r }: { reminder: ReminderDraft }) {
  const [english, setEnglish] = useState(false)
  const [skipping, setSkipping] = useState(false)
  const [error, setError] = useState<string>()
  const m = r.message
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
    <div className="flex max-w-[680px] flex-col items-start gap-2">
      <p className="text-caption flex items-center gap-2 text-muted">
        <KindIcon kind="reminder" name={KIND_LABEL[m.kind]} />
        <span className={m.kind === 'reminder_late' ? 'text-bad' : undefined}>{KIND_LABEL[m.kind]}</span>
        <span>· {r.taskTitle}</span>
      </p>
      <Paper to={[`To ${m.toName}`, CHANNEL_LABEL[m.channel], m.language !== 'en' && LANGUAGE_LABEL[m.language]].filter(Boolean).join(' · ')} lang={m.language} className="w-full">
        {previewStudentLink(m.body)}
        {english && m.bodyEn && (
          <span lang="en" className="mt-4 block border-t border-paper-edge pt-4">
            <span className="text-caption block text-muted">English</span>
            {previewStudentLink(m.bodyEn)}
          </span>
        )}
      </Paper>
      {/* One bar under the text. Why it cannot go the usual way is inside it, not on a line above. */}
      <DecisionBar label="This reminder" className={ROW_BAR} note="Sent automatically within the hour, while Platinum is open.">
        {m.bodyEn && (
          <Button variant="text" aria-expanded={english} onClick={() => setEnglish(!english)}>
            {english ? 'Hide English' : 'Show English'}
          </Button>
        )}
        <Button variant="text" onClick={() => setSkipping(true)}>
          Skip
        </Button>
      </DecisionBar>
      {error && (
        <p role="alert" className="text-caption text-bad">
          {error}
        </p>
      )}
      {skipping && (
        <Modal title="Skip this reminder?" onClose={() => setSkipping(false)}>
          <p className="text-body">It will not be sent. You can undo from the toast.</p>
          <ModalFooter>
            <Button variant="text" onClick={() => setSkipping(false)}>
              Cancel
            </Button>
            <Button onClick={() => void skip('until_on')}>Skip until I turn it back on</Button>
            <Button variant="primary" onClick={() => void skip('once')}>
              Skip this time
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}
