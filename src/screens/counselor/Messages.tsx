// Messages, as one messenger. On the left, a conversation per person: a
// student, or one of their parents. On the right, that person's thread: what
// was sent, then everything that is waiting to go out to them (drafts to
// approve, scheduled reminders, this week's text).
//
// Nothing about sending changed. Every send still goes through sendMessage, the
// queue, the 10-second hold, the dispatcher and the allowlist; a weekly text is
// still sent only by Copy or "Open in Messages". There is no box for typing a
// message. Replies arrive in the counselor's own email and phone; the one thing
// received that is shown is a reply to an email Platinum sent, and only when the
// counselor has turned "Show replies" on in Settings.
//
// The address still says what to show:
//   ?student=<id>   only that student and their parents
//   ?kind=<kind>    only messages of one kind
//   ?message=<id>   opens the conversation at that message (`reply-<id>` for a reply)
//   ?tab=queue      the Queue tab: this week's texts and the scheduled reminders
//   ?tab=weekly | scheduled | approve | attention   one of the text filters over the conversations
//   ?c=<id>         the open conversation

import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { UNDO_SECONDS } from '../../../shared/outbox'
import { ConversationList } from '../../components/messages/ConversationList'
import { Thread } from '../../components/messages/Thread'
import { WriteMessage } from '../../components/messages/WriteMessage'
import { Queue } from '../../components/messages/Queue'
import { useRoomFor } from '../../components/motion'
import { Button, Empty, PageHeader, Tabs, usePageTitle, type TabItem } from '../../components/ui'
import { conversationOfMessage, conversationOfReply, conversations, filterCounts, matchesSearch, onlyKind, passesFilter, type ConversationFilter } from '../../lib/conversations'
import { findStudent, fullName } from '../../lib/derive'
import { REMINDER_MODE_LABEL, reminderQueue } from '../../lib/reminders'
import { callPhone } from '../../services/phone'
import { useData, useStore } from '../../store/store'

/** The list beside the thread needs this much room. Narrower, one takes the other's place. */
const TWO_PANES = 880

/** The filters over the conversations share `?tab=` with the Queue tab: any value that is not `queue` is Conversations. */
const FILTER_OF_TAB: Record<string, ConversationFilter> = { weekly: 'weekly', scheduled: 'scheduled', approve: 'approve', attention: 'attention' }
const TAB_OF_FILTER: Record<ConversationFilter, string | undefined> = { all: undefined, weekly: 'weekly', scheduled: 'scheduled', approve: 'approve', attention: 'attention' }

const TABS: TabItem<'conversations' | 'queue'>[] = [
  { key: 'conversations', label: 'Conversations' },
  { key: 'queue', label: 'Queue' },
]

export default function Messages() {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  usePageTitle('Messages')
  const frame = useRef<HTMLDivElement>(null)
  const two = useRoomFor(frame, TWO_PANES)
  const heading = useRef<HTMLHeadingElement>(null)
  const [query, setQuery] = useState('')
  const [writing, setWriting] = useState(false)
  const canWrite = data.students.some((s) => !s.archived)

  const studentId = params.get('student') ?? ''
  const kind = params.get('kind') ?? ''
  const messageId = params.get('message') ?? ''
  const onQueue = params.get('tab') === 'queue'
  const filter = FILTER_OF_TAB[params.get('tab') ?? ''] ?? 'all'
  const student = studentId ? findStudent(data, studentId) : undefined

  const queue = useMemo(() => reminderQueue(data), [data])
  const all = useMemo(() => conversations(data), [data])
  // ?student= and ?kind= narrow what there is. The chips and the search narrow what is shown.
  const scoped = useMemo(() => {
    const mine = studentId ? all.filter((c) => c.studentId === studentId) : all
    return kind ? onlyKind(mine, kind) : mine
  }, [all, studentId, kind])
  const shown = scoped.filter((c) => passesFilter(c, filter) && matchesSearch(c, query))

  // The open conversation: the one a message link names, or the one in the address.
  const named = messageId ? data.outbox.find((m) => m.id === messageId) : undefined
  const namedReply = messageId.startsWith('reply-') ? data.replies.find((r) => `reply-${r.id}` === messageId) : undefined
  const openId = params.get('c') ?? (named ? conversationOfMessage(data, named) : namedReply ? conversationOfReply(data, namedReply) : undefined)
  const asked = openId ? (scoped.find((c) => c.id === openId) ?? all.find((c) => c.id === openId)) : undefined
  // With the list and a thread side by side and nothing asked for, the thread is not left empty: it shows
  // the first conversation in the list's own order (what needs attention, a draft or an unread reply first,
  // then the newest). The search does not move it, and it stays put while that conversation is in the list.
  // The address is left alone, so Back and a link to Messages are as they were.
  const [auto, setAuto] = useState<string>()
  const candidates = scoped.filter((c) => passesFilter(c, filter))
  const autoOn = two && !asked && !onQueue
  const autoId = autoOn ? (auto && candidates.some((c) => c.id === auto) ? auto : candidates[0]?.id) : undefined
  if (autoOn && autoId !== auto) setAuto(autoId)
  const open = asked ?? (autoId ? candidates.find((c) => c.id === autoId) : undefined)
  // A thread nobody chose does not count as read until the counselor does something in it.
  const [touched, setTouched] = useState<string>()
  const unread = Boolean(open && !asked && touched !== open.id)
  const touch = () => {
    if (open && !asked && touched !== open.id) setTouched(open.id)
  }

  const change = (patch: Record<string, string | undefined>, push = false) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: !push, state: push ? { fromList: true } : location.state })
  }
  // In one column, opening a conversation is a step the browser's Back undoes.
  const openConversation = (id: string) => change({ c: id, message: undefined }, !two)
  const back = () => ((location.state as { fromList?: boolean } | null)?.fromList ? navigate(-1) : change({ c: undefined, message: undefined }))

  // Focus follows the thread when it takes the list's place.
  const wasOpen = useRef(openId)
  useEffect(() => {
    if (openId && openId !== wasOpen.current && !two) heading.current?.focus()
    wasOpen.current = openId
  }, [openId, two])

  // While a text waits for the counselor's phone, ask the server how it is going, so the bubble
  // moves on by itself (to sent, to "phone did not answer") without a page reload.
  const reload = useStore((s) => s.reload)
  const waitingForPhone = data.outbox.some((m) => m.status === 'sending' && m.detail === 'phone_waiting')
  useEffect(() => {
    if (!waitingForPhone) return
    const timer = setInterval(() => {
      void callPhone('status')
        .catch(() => undefined)
        .then(() => reload(true))
    }, 10_000)
    return () => clearInterval(timer)
  }, [waitingForPhone, reload])

  // The rules moved to Settings.
  if (params.get('tab') === 'rules') return <Navigate to="/app/settings#reminder-rules" replace />

  const list = (
    <ConversationList
      list={shown}
      counts={filterCounts(scoped)}
      total={all.length}
      filter={filter}
      onFilter={(next) => change({ tab: TAB_OF_FILTER[next] })}
      query={query}
      onQuery={setQuery}
      kind={kind}
      onKind={(next) => change({ kind: next || undefined })}
      studentName={student ? fullName(student) : undefined}
      onClearStudent={() => change({ student: undefined })}
      onClearAll={() => {
        setQuery('')
        change({ student: undefined, kind: undefined, tab: undefined, message: undefined })
      }}
      openId={open?.id}
      onOpen={openConversation}
    />
  )
  const write = () => setWriting(true)

  return (
    <>
      <PageHeader
        title="Messages"
        rule
        beside={<Tabs tabs={TABS} label="Messages view" />}
        actions={
          <Button variant="primary" disabled={!canWrite} title={canWrite ? undefined : 'Add a student first.'} onClick={write}>
            Write a message
          </Button>
        }
        help={
          <>
            <p>
              Approved messages wait {UNDO_SECONDS} seconds. Undo is on the toast and on the message in its conversation. After that they are sent through the allowlist. You can still copy a message into email, text, WeChat or LINE yourself.
            </p>
            <p>
              A reminder rule set to “{REMINDER_MODE_LABEL.automatic}” does not send by itself: its reminders wait, marked “Scheduled”, until you press “Send now”. Nothing goes out on a timer.
            </p>
            <p>A weekly text is one short text per student: next meeting, late tasks, what is due, and their task link. You send each one from your own phone. Where “Also tell parent” is ticked, a separate short message to the parent is drafted for you to approve on its own.</p>
            <p>Replies arrive in your own email and phone. A reply to an email Platinum sent shows in the conversation when “Show replies” is on in Settings.</p>
          </>
        }
      />

      {onQueue ? (
        <Queue
          queue={queue}
          onApprove={() => change({ tab: 'approve' })}
          onReviewWeekly={() => {
            const first = scoped.find((c) => c.waiting.some((w) => w.type === 'weekly'))
            change({ tab: 'weekly', c: first?.id, message: undefined }, !two && Boolean(first))
          }}
        />
      ) : (
        <div ref={frame}>
          {two ? (
            <div className="grid grid-cols-[420px_1px_minmax(0,1fr)] items-start gap-x-8">
              <div className="sticky top-6 flex max-h-[calc(100dvh-48px)] min-h-[24rem] flex-col">{list}</div>
              <div aria-hidden className="sticky top-6 h-[calc(100dvh-48px)] bg-line" />
              <div className="sticky top-6 flex h-[calc(100dvh-48px)] min-h-[24rem] flex-col" onPointerDown={touch} onKeyDown={touch} onWheel={touch}>
                {open ? (
                  <Thread key={open.id} conversation={open} messageId={messageId || undefined} heading={heading} scrolls onWrite={canWrite ? write : undefined} unread={unread} />
                ) : (
                  <Empty title={all.length === 0 ? 'No messages yet.' : 'No conversation to show.'} />
                )}
              </div>
            </div>
          ) : open ? (
            <Thread key={open.id} conversation={open} messageId={messageId || undefined} heading={heading} onBack={back} scrolls={false} onWrite={canWrite ? write : undefined} />
          ) : (
            list
          )}
        </div>
      )}
      {writing && <WriteMessage studentId={student?.id ?? open?.student?.id} onClose={() => setWriting(false)} onMade={(c) => change({ c, message: undefined, tab: undefined, kind: undefined })} />}
    </>
  )
}
