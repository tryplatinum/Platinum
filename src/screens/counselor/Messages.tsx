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
//   ?tab=weekly | queue | approve | attention   one of the filter chips (the old tab names still work)
//   ?c=<id>         the open conversation

import { ChevronRight, MessagesSquare } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { UNDO_SECONDS } from '../../../shared/outbox'
import { ConversationList } from '../../components/messages/ConversationList'
import { Thread } from '../../components/messages/Thread'
import { WriteMessage } from '../../components/messages/WriteMessage'
import { Reveal, useReveal, useRoomFor } from '../../components/motion'
import { Button, Card, Empty, PageHeader, usePageTitle } from '../../components/ui'
import { conversationOfMessage, conversationOfReply, conversations, filterCounts, matchesSearch, onlyKind, passesFilter, type ConversationFilter } from '../../lib/conversations'
import { findStudent, fullName } from '../../lib/derive'
import { REMINDER_MODE_LABEL, reminderQueue } from '../../lib/reminders'
import { callPhone } from '../../services/phone'
import { useData, useStore } from '../../store/store'

/** The list beside the thread needs this much room. Narrower, one takes the other's place. */
const TWO_PANES = 820

/** `weekly` and `queue` are the old tabs' names, in links made before the tabs became chips. */
const FILTER_OF_TAB: Record<string, ConversationFilter> = { weekly: 'weekly', queue: 'scheduled', scheduled: 'scheduled', approve: 'approve', attention: 'attention' }
const TAB_OF_FILTER: Record<ConversationFilter, string | undefined> = { all: undefined, weekly: 'weekly', scheduled: 'queue', approve: 'approve', attention: 'attention' }

export default function Messages() {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const how = useReveal()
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
  const open = openId ? (scoped.find((c) => c.id === openId) ?? all.find((c) => c.id === openId)) : undefined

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
      queue={queue}
      onReviewWeekly={() => {
        const first = scoped.find((c) => c.waiting.some((w) => w.type === 'weekly'))
        change({ tab: 'weekly', c: first?.id, message: undefined }, !two && Boolean(first))
      }}
    />
  )

  return (
    <>
      <PageHeader
        title="Messages"
        pill={
          <button type="button" {...how.button} className="flex min-h-11 items-center gap-1 rounded-control text-[13px] font-semibold text-accent">
            <ChevronRight size={16} strokeWidth={1.75} className="motion-chevron shrink-0" aria-hidden />
            How sending works
          </button>
        }
        actions={
          <Button variant="primary" disabled={!canWrite} title={canWrite ? undefined : 'Add a student first.'} onClick={() => setWriting(true)}>
            Write a message
          </Button>
        }
      />
      <Reveal open={how.open} id={how.id} className="-mt-3">
        <p className="rounded-card border border-accent-line bg-accent-soft px-4 py-3 text-sm text-ink-soft">
          <strong className="text-ink">Approved messages wait {UNDO_SECONDS} seconds.</strong> Undo is on the toast and on the message in its conversation. After that they are sent through the allowlist. You can still copy a message into email, text, WeChat or LINE
          yourself. A reminder rule set to “{REMINDER_MODE_LABEL.automatic}” does not send by itself: its reminders wait, marked “Scheduled”, until you press “Run the daily send now”.
        </p>
      </Reveal>

      <div ref={frame}>
        {two ? (
          <div className="grid grid-cols-[minmax(300px,340px)_minmax(0,1fr)] items-start gap-4">
            <Card className="sticky top-4 flex max-h-[calc(100dvh-2rem)] min-h-[24rem] flex-col overflow-hidden">{list}</Card>
            <Card className="sticky top-4 flex h-[calc(100dvh-2rem)] min-h-[24rem] flex-col overflow-hidden">
              {open ? (
                <Thread key={open.id} conversation={open} messageId={messageId || undefined} heading={heading} scrolls />
              ) : (
                <div className="flex flex-1 items-center justify-center">
                  <Empty icon={MessagesSquare} title="Choose a conversation to see what was sent and what is waiting to go out." />
                </div>
              )}
            </Card>
          </div>
        ) : open ? (
          <Card className="flex flex-col">
            <Thread key={open.id} conversation={open} messageId={messageId || undefined} heading={heading} onBack={back} scrolls={false} />
          </Card>
        ) : (
          <Card className="flex flex-col">{list}</Card>
        )}
      </div>
      {writing && <WriteMessage studentId={student?.id} onClose={() => setWriting(false)} onMade={(c) => change({ c, message: undefined, tab: undefined, kind: undefined })} />}
    </>
  )
}
