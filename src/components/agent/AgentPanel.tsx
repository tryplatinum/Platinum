// The counselor's assistant. It proposes and never acts. A pending proposal is
// the same approval card the Inbox shows, built from the same row in
// data.agentProposals, so a person can decide it in either place.
// Open or closed is remembered in this browser. Each student's thread, and the
// general thread, stay in memory for the session.
// On a laptop it is a page that floats over the right side, the same one the
// peek uses, and the page behind stays in reach. On anything narrower it fills
// the window and is a dialog: the page behind it is out of reach, Escape closes
// it, and focus goes back to the Assistant button.

import { ArrowLeft, ArrowUp, History, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { assistantPrompts } from '../../lib/assistantPrompts'
import { addDays, formatDateLong } from '../../lib/dates'
import { agentItemFor, agentRouteFor, isEssayProposal, proposalSummary, type AgentHistoryMessage, type AgentPage, type AgentProposalKind, type AgentProposalOut, type AgentProposalStatus, type AgentTurnSource } from '../../../shared/agent'
import { useApprovalSends } from '../../lib/approvalSends'
import { findStudent, fullName, proposalApproval } from '../../lib/derive'
import { assistantDraftLine } from '../../lib/notices'
import { notify } from '../../lib/notify'
import { proposalSendState } from '../../lib/undoSend'
import agentClient, { AgentNetworkError, AgentRequestError } from '../../services/agentClient'
import { useData, useStore } from '../../store/store'
import { runNew } from '../actions'
import { ApprovalCard, ApproveAll, SendState } from '../ApprovalCard'
import { HowIWorkOffer, useHowIWorkOffer } from '../HowIWork'
import { noticedForAssistant } from '../../services/noticing'
import { useTranscripts } from '../../services/transcripts'
import { reloadObservations } from '../../services/profile'
import { Spark } from '../Logo'
import { useIsLaptop } from '../motion'
import { Button, Skeleton, Thinking, cx } from '../ui'

const OPEN_KEY = 'platinum.agentPanel'


const KIND_LABEL: Record<AgentProposalKind, string> = {
  message: 'Message',
  parent_update: 'Parent update',
  task: 'Task',
  profile_change: 'Profile change',
  meeting_times: 'Meeting times',
  schedule_meeting: 'Meeting',
  apply_template: 'Template',
  task_change: 'Task change',
  add_college: 'College',
  student_reply: 'Reply in Platinum',
  plan_note: 'Note for the plan',
  essay_chat: 'Message for the essay chat',
  essay_step: 'Next step',
  story: 'Story',
  follow_up: 'Task for Today',
}

const STATUS_LABEL: Record<AgentProposalStatus, string> = { pending: 'Pending', approved: 'Approved', discarded: 'Discarded' }
const STATUS_LOOK = { pending: 'text-accent', approved: 'text-good', discarded: 'text-muted' } as const

/** Six lines of body text and the box's own padding: the composer grows this far and then scrolls. */
const COMPOSER_MAX = 6 * 24 + 16

type CardProposal = {
  /** The essay an essay-mode proposal belongs to: it is decided on that essay's Assistant tab. */
  essayId?: string
  id: string
  kind: AgentProposalKind
  studentId: string
  summary: string
  status: AgentProposalStatus
}

type UserBubble = { id: string; role: 'user'; text: string; /** "In Personal statement": the essay a turn was sent in. */ where?: string }
type AssistantBubble = { id: string; role: 'assistant'; text: string; sources: AgentTurnSource[]; proposals: CardProposal[] }
/** `retryText` is set for a network failure or a 5xx, which Retry sends again. */
type NoticeBubble = { id: string; role: 'notice'; text: string; tone: 'warn' | 'bad'; retryText?: string }
type Bubble = UserBubble | AssistantBubble | NoticeBubble

type ThreadUi = {
  threadId: string | null
  messages: Bubble[]
  pending: boolean
  draft: string
  hydrated: boolean
  /** When the counselor last sent. A history load that started earlier must not wipe that reply. */
  touchedAt: number
  /** The days before today with a conversation in this thread, newest first. The panel shows only today's. */
  earlierDays: string[]
  /** The firm's today, from the server. */
  today?: string
}

const EMPTY_THREAD: ThreadUi = { threadId: null, messages: [], pending: false, draft: '', hydrated: false, touchedAt: 0, earlierDays: [] }

/** Today's conversation (the panel starts each day clear), the list of earlier days, or one earlier day, read only. */
type View = { kind: 'today' } | { kind: 'days' } | { kind: 'day'; day: string }
type PastDay = { key: string; day: string; messages: Bubble[] | null; error?: string }

/** "Yesterday", or "Tue, Dec 1" (with the year when it is not this year). */
function dayLabel(day: string, today?: string): string {
  if (today && addDays(today, -1) === day) return 'Yesterday'
  const sameYear = !today || today.slice(0, 4) === day.slice(0, 4)
  return sameYear ? formatDateLong(day) : `${formatDateLong(day)}, ${day.slice(0, 4)}`
}

function emptyThread(): ThreadUi {
  return { ...EMPTY_THREAD, messages: [] }
}

/** Below 1024px the panel covers the whole screen, so it is never open at launch there. */
const PHONE = '(max-width: 1023px)'

/** Remembered for this tab only: a new tab or a new visit starts with the page clear. */
function readOpen(): boolean {
  try {
    if (window.matchMedia(PHONE).matches) return false
    return sessionStorage.getItem(OPEN_KEY) === 'open'
  } catch {
    return false
  }
}

function writeOpen(open: boolean) {
  try {
    sessionStorage.setItem(OPEN_KEY, open ? 'open' : 'closed')
    // The older, lasting copy made the panel come back on every load.
    localStorage.removeItem(OPEN_KEY)
  } catch {
    // Private mode, or storage disabled. The panel still toggles until reload.
  }
}

let bubbleId = 0
const nextId = () => `agent-${Date.now().toString(36)}-${bubbleId++}`

/**
 * A student's pages (`/app/students/:id` and anything under it) and a student
 * selected in Meetings (`/app/meetings?student=`) use that student's thread.
 * Every other counselor page is the general one.
 */
function studentIdFromLocation(pathname: string, search: string): string | null {
  const [, app, students, id] = pathname.split('/')
  if (app === 'app' && students === 'meetings') return new URLSearchParams(search).get('student')
  if (app !== 'app' || students !== 'students' || !id) return null
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}

function inboxHref(studentId: string | null): string {
  return studentId ? `/app?student=${encodeURIComponent(studentId)}` : '/app'
}

function cardsFromHistory(message: AgentHistoryMessage): CardProposal[] {
  return message.proposals.map((proposal) => ({
    essayId: message.essay?.id,
    id: proposal.id,
    kind: proposal.kind,
    studentId: proposal.studentId,
    summary: proposal.summary,
    status: proposal.status,
  }))
}

function cardsFromReply(proposals: AgentProposalOut[]): CardProposal[] {
  return proposals.map((proposal) => ({
    id: proposal.id,
    kind: proposal.kind,
    studentId: proposal.studentId,
    summary: proposalSummary(proposal),
    status: 'pending',
  }))
}

function fromTranscript(message: AgentHistoryMessage): Bubble {
  if (message.role === 'user') return { id: message.id, role: 'user', text: message.text, ...(message.essay ? { where: `In ${message.essay.name}` } : {}) }
  return { id: message.id, role: 'assistant', text: message.text, sources: message.sources, proposals: cardsFromHistory(message) }
}

/** The threads with any newer proposal status written onto their cards. The same object when nothing changed. */
function withStatuses(threads: Record<string, ThreadUi>, status: Map<string, AgentProposalStatus>): Record<string, ThreadUi> {
  const stale = (p: CardProposal) => status.has(p.id) && status.get(p.id) !== p.status
  let changed = false
  const next = Object.fromEntries(
    Object.entries(threads).map(([key, thread]) => {
      if (!thread.messages.some((m) => m.role === 'assistant' && m.proposals.some(stale))) return [key, thread]
      changed = true
      const messages = thread.messages.map((m) => (m.role === 'assistant' ? { ...m, proposals: m.proposals.map((p) => (stale(p) ? { ...p, status: status.get(p.id) ?? p.status } : p)) } : m))
      return [key, { ...thread, messages }]
    }),
  )
  return changed ? next : threads
}

function withoutRetry(messages: Bubble[], text: string): Bubble[] {
  return messages.filter((message) => !(message.role === 'notice' && message.retryText === text))
}

const OPEN_EVENT = 'platinum:open-assistant'

/**
 * Opens the panel from anywhere (Today's Assistant row, the command bar). The
 * panel itself lives in the layout. With `text`, the words are placed in its
 * input and the input is focused. Nothing is sent.
 */
export const openAssistant = (text?: string) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: typeof text === 'string' ? { text } : undefined }))

/** Open or closed, plus Cmd+J / Ctrl+J. Cmd+K is reserved for the command bar. */
export function useAgentPanel() {
  const [open, setOpen] = useState(readOpen)

  useEffect(() => {
    const onOpen = () => {
      setOpen(true)
      writeOpen(true)
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [])

  const toggle = useCallback(() => {
    setOpen((current) => {
      const next = !current
      writeOpen(next)
      return next
    })
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    writeOpen(false)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.key.toLowerCase() !== 'j' || event.altKey || event.shiftKey) return
      if (!event.metaKey && !event.ctrlKey) return
      event.preventDefault()
      setOpen((current) => {
        const next = !current
        writeOpen(next)
        return next
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return { open, toggle, close }
}

export function AgentPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pathname, search } = useLocation()
  const data = useData()
  const routeStudentId = studentIdFromLocation(pathname, search)
  const student = routeStudentId ? findStudent(data, routeStudentId) : undefined
  // A student page whose id is not in the firm falls back to the general thread.
  const studentId = student ? student.id : null
  const threadKey = studentId ?? 'all'
  const title = student ? `Assistant · ${fullName(student)}` : 'Assistant · All students'
  // The transcript questions are offered only when the student has a ready transcript (the summaries the page already polls).
  const hasTranscript = useTranscripts((s) => Boolean(studentId) && Object.values(s.byMeeting).some((t) => t.studentId === studentId && t.status === 'ready'))
  const parentName = student ? (student.parents.find((p) => p.isPrimary) ?? student.parents[0])?.name : undefined
  const prompts = assistantPrompts(pathname, student?.firstName, { transcripts: hasTranscript, parentName })
  /** An empty firm: the three requests have nobody to be about. */
  const noStudents = !data.students.some((s) => !s.archived)
  const howOffer = useHowIWorkOffer()

  const [threads, setThreads] = useState<Record<string, ThreadUi>>({})
  const thread = threads[threadKey] ?? EMPTY_THREAD
  const [view, setView] = useState<View>({ kind: 'today' })
  const [past, setPast] = useState<PastDay | null>(null)
  // Opening the panel, or another student's thread, always starts on today.
  useEffect(() => {
    setView({ kind: 'today' })
  }, [open, threadKey])
  const pendingGuard = useRef<Record<string, boolean>>({})
  /** What the panel shows now, for a reply that arrives later. */
  const showing = useRef({ open, threadKey })
  useEffect(() => {
    showing.current = { open, threadKey }
  }, [open, threadKey])
  const startedAt = useRef(0)
  const [tick, setTick] = useState(0)
  const [progress, setProgress] = useState('')
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const wasOpen = useRef(false)

  // Reload history when the panel opens or the student changes, so a proposal
  // approved on another page shows its new status. An in-flight send is left alone.
  useEffect(() => {
    if (!open) return
    const key = studentId ?? 'all'
    const scope = studentId
    const started = Date.now()
    let cancel = false
    // Only today's turns: each day starts clear. Earlier days stay stored and are listed under Earlier.
    void agentClient.loadThread(scope, 'today').then((loaded) => {
      if (cancel) return
      setThreads((prev) => {
        const existing = prev[key]
        if (existing?.pending || (existing?.touchedAt ?? 0) > started) return prev
        return {
          ...prev,
          [key]: {
            threadId: loaded.threadId,
            messages: loaded.messages.map(fromTranscript),
            pending: false,
            draft: existing?.draft ?? '',
            hydrated: true,
            touchedAt: existing?.touchedAt ?? 0,
            earlierDays: loaded.earlierDays ?? [],
            today: loaded.today,
          },
        }
      })
    }).catch((error: unknown) => {
      if (cancel) return
      const text = error instanceof AgentRequestError || error instanceof AgentNetworkError ? error.message : 'The assistant could not be reached.'
      setThreads((prev) => {
        const existing = prev[key]
        if (existing?.pending || (existing?.touchedAt ?? 0) > started || (existing?.messages.length ?? 0) > 0) return prev
        return {
          ...prev,
          [key]: {
            threadId: existing?.threadId ?? null,
            messages: [{ id: nextId(), role: 'notice', text, tone: 'bad' }],
            pending: false,
            draft: existing?.draft ?? '',
            hydrated: true,
            touchedAt: 0,
            earlierDays: existing?.earlierDays ?? [],
            today: existing?.today,
          },
        }
      })
    })
    return () => {
      cancel = true
    }
  }, [open, studentId])

  // One earlier day, read only, when the counselor picks it under Earlier.
  const pastDay = view.kind === 'day' ? view.day : null
  useEffect(() => {
    if (!open || !pastDay) return
    const key = threadKey
    let cancel = false
    setPast({ key, day: pastDay, messages: null })
    agentClient
      .loadThread(studentId, pastDay)
      .then((loaded) => {
        if (!cancel) setPast({ key, day: pastDay, messages: loaded.messages.map(fromTranscript) })
      })
      .catch((error: unknown) => {
        const text = error instanceof AgentRequestError || error instanceof AgentNetworkError ? error.message : 'That day could not be loaded.'
        if (!cancel) setPast({ key, day: pastDay, messages: [], error: text })
      })
    return () => {
      cancel = true
    }
  }, [open, pastDay, studentId, threadKey])

  // The browser keeps only pending proposals, so a decided one leaves `data` at the
  // next reload. Its status is copied onto the card while the row is still there.
  const rows = data.agentProposals
  useEffect(() => {
    const status = new Map<string, AgentProposalStatus>(rows.map((row) => [row.id, row.status]))
    setThreads((prev) => withStatuses(prev, status))
  }, [rows])

  // A pending card with no row: it was drafted a moment ago and has not been loaded
  // yet, or it was decided in another tab. Load again, then ask the server.
  const missing = useMemo(() => {
    const known = new Set(rows.map((row) => row.id))
    return thread.messages
      .flatMap((m) => (m.role === 'assistant' ? m.proposals : []))
      .filter((p) => p.status === 'pending' && !known.has(p.id))
      .map((p) => p.id)
      .join()
  }, [rows, thread.messages])
  useEffect(() => {
    if (!open || !missing) return
    let cancel = false
    let tries = 0
    const timer = window.setInterval(() => {
      if (++tries >= 3) window.clearInterval(timer)
      void useStore
        .getState()
        .reload(true)
        .then(() => agentClient.loadThread(studentId, 'today'))
        .then((loaded) => {
          if (cancel) return
          const status = new Map<string, AgentProposalStatus>(loaded.messages.flatMap((m) => m.proposals.map((p) => [p.id, p.status] as const)))
          setThreads((prev) => withStatuses(prev, status))
        })
        .catch(() => undefined)
    }, 1500)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [open, missing, studentId])

  useEffect(() => {
    if (!thread.pending) return
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [thread.pending, threadKey])

  useEffect(() => {
    if (!open) return
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
    // By length: approving a card rewrites its message and must not move the page.
  }, [open, threadKey, thread.messages.length, thread.pending])

  // Opening puts the cursor in the box. Closing gives focus back to the button, unless it has already moved on.
  const laptop = useIsLaptop()
  const covers = open && !laptop
  useEffect(() => {
    if (open && !wasOpen.current) inputRef.current?.focus()
    if (!open && wasOpen.current) {
      const active = document.activeElement
      if (!active || active === document.body || panelRef.current?.contains(active)) document.getElementById('assistant-button')?.focus()
    }
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!covers) return
    const onKey = (event: KeyboardEvent) => {
      // Escape in a window opened from here closes that window only.
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [covers, onClose])

  // Words handed over from the command bar: put in the box and left there for the counselor to send.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const text = (event as CustomEvent<{ text?: string } | undefined>).detail?.text
      if (typeof text !== 'string') return
      setThreads((prev) => ({ ...prev, [threadKey]: { ...(prev[threadKey] ?? emptyThread()), draft: text } }))
      // After the panel has opened and taken focus for itself.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const input = inputRef.current
          if (!input) return
          input.focus()
          input.setSelectionRange(text.length, text.length)
        }),
      )
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [threadKey])

  // One line that grows with what is typed, up to six.
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, COMPOSER_MAX)}px`
  }, [thread.draft, open])

  const patch = (key: string, update: (current: ThreadUi) => ThreadUi) => {
    setThreads((prev) => {
      const current = prev[key] ?? emptyThread()
      return { ...prev, [key]: update(current) }
    })
  }

  /** Where the counselor is as they ask: a route from a fixed list, and on the Inbox the row that is open. No text is sent. */
  const pageNow = (): AgentPage | undefined => {
    const route = agentRouteFor(pathname)
    if (!route) return undefined
    const open = route === 'inbox' ? new URLSearchParams(search).get('item') : null
    return { route, ...(open ? agentItemFor(open) : {}) }
  }

  const submit = (text: string, retry = false) => {
    const body = text.trim()
    if (!body) return
    // Asking from an earlier day goes on today's conversation.
    setView({ kind: 'today' })
    const key = threadKey
    const scope = studentId
    if (pendingGuard.current[key]) return
    pendingGuard.current[key] = true
    startedAt.current = Date.now()
    const requestId = crypto.randomUUID()
    setProgress('')
    const poll = window.setInterval(() => {
      void agentClient.progress(requestId).then((step) => {
        if (step) setProgress(step)
      }).catch(() => {
        // A missed poll just leaves the previous step on screen.
      })
    }, 800)
    patch(key, (current) => ({
      ...current,
      pending: true,
      hydrated: true,
      touchedAt: Date.now(),
      draft: retry ? current.draft : '',
      messages: retry ? withoutRetry(current.messages, body) : [...current.messages, { id: nextId(), role: 'user', text: body }],
    }))
    const noticed = noticedForAssistant()
    void agentClient
      .send(scope, body, requestId, pageNow(), noticed)
      .then((response) => {
        // The assistant may have brought one of these up; the server marked it. Read them again so Today does not repeat it.
        if (noticed.length) void reloadObservations()
        const seconds = (Date.now() - startedAt.current) / 1000
        console.debug(`[agent] reply in ${seconds.toFixed(1)}s`)
        if (response.proposals.length > 0) void useStore.getState().reload(true)
        // Said only when the panel is closed, or open on another thread: here the cards are the sign.
        const made = assistantDraftLine({
          drafts: response.proposals.map((p) => {
            const to = p.payload && typeof p.payload === 'object' && 'toName' in p.payload ? (p.payload as { toName?: unknown }).toName : undefined
            const about = findStudent(useStore.getState().data, p.studentId)
            return { about: typeof to === 'string' && to.trim() ? to.trim() : about ? fullName(about) : 'a student', studentId: p.studentId }
          }),
          panelShowsThem: showing.current.open && showing.current.threadKey === key,
        })
        if (made) notify(made.message, { action: made.action })
        patch(key, (current) => ({
          ...current,
          pending: false,
          touchedAt: Date.now(),
          threadId: response.threadId,
          messages: [
            ...withoutRetry(current.messages, body),
            { id: nextId(), role: 'assistant', text: response.reply, sources: response.sources, proposals: cardsFromReply(response.proposals) },
          ],
        }))
      })
      .catch((error: unknown) => {
        const seconds = (Date.now() - startedAt.current) / 1000
        console.debug(`[agent] reply failed in ${seconds.toFixed(1)}s`)
        const server = error instanceof AgentRequestError
        const text = server || error instanceof AgentNetworkError ? error.message : 'The assistant could not be reached.'
        const retryable = !server || error.status >= 500
        patch(key, (current) => ({
          ...current,
          pending: false,
          touchedAt: Date.now(),
          messages: [
            ...current.messages,
            { id: nextId(), role: 'notice', text, tone: server && error.status === 429 ? 'warn' : 'bad', retryText: retryable ? body : undefined },
          ],
        }))
      })
      .finally(() => {
        window.clearInterval(poll)
        setProgress('')
        pendingGuard.current[key] = false
      })
  }

  const onToday = view.kind === 'today'
  const showSuggestions = onToday && thread.hydrated && thread.messages.length === 0 && !thread.pending
  // With earlier days and nothing yet today, the first request offered picks up where they left off.
  const offered = thread.earlierDays.length > 0 ? ['Where did we leave off?', ...prompts.filter((p) => p !== 'Where did we leave off?')] : prompts
  const shownPast = view.kind === 'day' && past?.key === threadKey && past.day === view.day ? past : null
  const elapsed = thread.pending && startedAt.current ? Math.floor((Date.now() - startedAt.current) / 1000) : 0
  void tick
  const base = progress || 'Thinking…'
  const thinking = elapsed >= 3 ? `${base.replace(/…$/, '')}… ${elapsed}s` : base

  return (
    <>
      {covers && <div aria-hidden className="motion-fade fixed inset-0 z-30 bg-[var(--backdrop)]" onClick={onClose} />}
      <aside
        id="agent-panel"
        ref={panelRef}
        role={covers ? 'dialog' : 'complementary'}
        aria-modal={covers || undefined}
        aria-labelledby="agent-panel-title"
        data-open={open}
        className={cx(
          'motion-panel fixed inset-0 z-40 min-h-0 flex-col bg-surface text-ink',
          open ? 'flex' : 'hidden',
          'lg:float-page lg:inset-y-3 lg:left-auto lg:right-3 lg:z-30 lg:w-[480px]',
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 px-6 pb-2 pt-5">
          <div className="flex min-w-0 items-center gap-2">
            <Spark size={16} />
            <h2 id="agent-panel-title" className="text-section truncate" title={title}>
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
          {onToday && thread.earlierDays.length > 0 && (
            <button type="button" data-assistant-earlier onClick={() => setView({ kind: 'days' })} title="Earlier conversations" className="text-label flex min-h-10 items-center gap-1.5 rounded-control px-2 text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
              <History size={14} strokeWidth={1.75} aria-hidden />
              Earlier
            </button>
          )}
          {!onToday && (
            <button type="button" data-assistant-today onClick={() => setView({ kind: 'today' })} className="text-label flex min-h-10 items-center gap-1.5 rounded-control px-2 text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
              Today
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close assistant" className="-mr-2 flex h-10 w-10 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:h-11 pointer-coarse:w-11">
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
          </div>
        </header>

        <div ref={logRef} className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-6 py-4" role="log" aria-label="Conversation" tabIndex={0}>
          {view.kind === 'days' && (
            <div data-assistant-days className="flex flex-col gap-2">
              <p className="text-lede text-muted">Each day starts clear here. Earlier conversations are kept, and the assistant still remembers them.</p>
              <div className="flex w-full flex-col">
                {thread.earlierDays.map((day) => (
                  <button key={day} type="button" onClick={() => setView({ kind: 'day', day })} className="row text-body flex min-h-12 items-center border-b border-line py-2 text-left text-heading">
                    {dayLabel(day, thread.today)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {view.kind === 'day' && (
            <div data-assistant-past={view.day} className="flex flex-col gap-6">
              <div className="flex items-center justify-between gap-2">
                <p className="text-caption text-muted">{dayLabel(view.day, thread.today)}</p>
                <button type="button" onClick={() => setView({ kind: 'days' })} className="text-label text-accent hover:underline">
                  All earlier days
                </button>
              </div>
              {!shownPast?.messages && (
                <div className="flex flex-col gap-3" role="status" aria-label="Opening that day">
                  <Skeleton className="ml-auto h-10 w-2/3" />
                  <Skeleton className="h-4 w-full" />
                </div>
              )}
              {shownPast?.error && <p className="text-body text-bad">{shownPast.error}</p>}
              {shownPast?.messages && !shownPast.error && shownPast.messages.length === 0 && <p className="text-body text-muted">Nothing was said that day in this conversation.</p>}
              {shownPast?.messages?.map((message) => (
                <BubbleView key={message.id} message={message} studentId={studentId} pending={thread.pending} onRetry={(text) => submit(text, true)} />
              ))}
            </div>
          )}
          {onToday && !thread.hydrated && !thread.pending && (
            <div className="flex flex-col gap-3" role="status" aria-label="Opening this conversation">
              <Skeleton className="ml-auto h-10 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          )}
          {showSuggestions && noStudents && (
            // With nobody in the firm there is nothing to ask about yet: say what comes first, with the button that does it.
            <div data-assistant-start="empty" className="flex flex-col items-start gap-3">
              <p className="text-lede text-muted">Add a student first. Then ask about them here.</p>
              <Button
                onClick={() => {
                  onClose()
                  runNew('student')
                }}
              >
                Add student
              </Button>
            </div>
          )}
          {showSuggestions && !noStudents && (
            <div data-assistant-start className="flex flex-col gap-2">
              <p className="text-lede text-muted">{student ? `Ask about ${student.firstName}.` : 'Ask about your students.'}</p>
              <div className="flex w-full flex-col">
                {offered.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={thread.pending}
                    onClick={() => {
                      // Fills the box and stops there: the counselor reads it, changes it if they like, and sends it.
                      patch(threadKey, (current) => ({ ...current, draft: prompt }))
                      inputRef.current?.focus()
                    }}
                    className="row text-body flex min-h-12 items-center border-b border-line py-2 text-left text-heading disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {prompt}
                  </button>
                ))}
                {howOffer && <HowIWorkOffer onGo={laptop ? undefined : onClose} />}
              </div>
            </div>
          )}
          {onToday &&
            thread.messages.map((message) => (
              <BubbleView key={message.id} message={message} studentId={studentId} pending={thread.pending} onRetry={(text) => submit(text, true)} />
            ))}
          {onToday && thread.pending && <Thinking inline label={thinking} />}
        </div>

        <form
          className="shrink-0 px-6 pb-[calc(20px+env(safe-area-inset-bottom))] pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            submit(thread.draft)
          }}
        >
          <div className="flex items-end gap-2 rounded-control border border-line-strong bg-surface py-1 pl-3 pr-1 focus-within:border-accent focus-within:shadow-[0_0_0_1px_var(--color-accent)]">
            <textarea
              ref={inputRef}
              className="text-body my-1 min-h-6 flex-1 resize-none border-0 bg-transparent p-0 text-ink placeholder:text-faint focus:outline-none max-lg:text-[16px]"
              rows={1}
              // The box around it shows the focus; the global ring would draw a second one inside.
              style={{ outline: 'none' }}
              value={thread.draft}
              disabled={thread.pending}
              placeholder="Ask"
              aria-label="Message the assistant"
              onChange={(event) => {
                const value = event.target.value
                patch(threadKey, (current) => ({ ...current, draft: value }))
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                event.preventDefault()
                submit(thread.draft)
              }}
            />
            <button type="submit" aria-label="Send" title="Send" disabled={thread.pending || thread.draft.trim() === ''} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-primary text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:h-10 pointer-coarse:w-10">
              <ArrowUp size={16} strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        </form>
      </aside>
    </>
  )
}

function BubbleView({ message, studentId, pending, onRetry }: { message: Bubble; /** The thread's student. Null on the general thread, where each card names its student. */ studentId: string | null; pending: boolean; onRetry: (text: string) => void }) {
  // A bubble made here has just arrived; one from the stored thread was already there.
  const fresh = message.id.startsWith('agent-')
  if (message.role === 'user') {
    return (
      <div data-from="counselor" className={cx('ml-auto flex max-w-[85%] flex-col items-end gap-1', fresh && 'motion-rise')}>
        {message.where && <p className="text-caption text-muted">{message.where}</p>}
        <div className="text-body whitespace-pre-wrap break-words rounded-card bg-surface-2 px-4 py-2 text-ink">{message.text}</div>
      </div>
    )
  }
  if (message.role === 'notice') return <Notice message={message} pending={pending} onRetry={onRetry} />
  return (
    <div data-from="assistant" className={cx('flex w-full flex-col items-start gap-3', fresh && 'motion-rise')}>
      {/* Plain text on the page, with the spark at the start of the first line. */}
      <div className="flex w-full items-start gap-2">
        <Spark size={14} className="mt-[5px]" />
        <p className="text-body min-w-0 flex-1 whitespace-pre-wrap break-words">{message.text}</p>
      </div>
      {message.sources.length > 0 && <p className="text-caption pl-[22px] text-muted">{message.sources.map((source) => source.label).join(' · ')}</p>}
      {message.proposals.map((proposal) => (
        // Focus comes to this box when the card's buttons are gone.
        <div key={proposal.id} tabIndex={-1} data-focus-home className="w-full focus:outline-none">
          <ProposalCard proposal={proposal} showStudent={proposal.studentId !== studentId} />
        </div>
      ))}
      <ApproveAllInReply proposals={message.proposals} />
    </div>
  )
}

function Notice({ message, pending, onRetry }: { message: NoticeBubble; pending: boolean; onRetry: (text: string) => void }) {
  const warn = message.tone === 'warn'
  return (
    <div role={warn ? 'status' : 'alert'} className="flex flex-wrap items-center gap-3">
      <p className={cx('text-body min-w-0 flex-1 basis-48', warn ? 'text-warn' : 'text-bad')}>{message.text}</p>
      {message.retryText && (
        <Button disabled={pending} onClick={() => onRetry(message.retryText ?? '')}>
          Try again
        </Button>
      )}
    </div>
  )
}

/** "Approve all" under a reply that still holds two or more pending proposals. */
function ApproveAllInReply({ proposals }: { proposals: CardProposal[] }) {
  const { agentProposals: rows, students } = useData()
  const messageOf = useApprovalSends((s) => s.messageOf)
  // One already queued is on its way, even if its row has not caught up.
  const pending = rows.filter((row) => row.status === 'pending' && !messageOf[row.id] && proposals.some((p) => p.id === row.id))
  if (pending.length < 2) return null
  return (
    <div>
      <ApproveAll items={pending.map((row) => proposalApproval(row, students.find((s) => s.id === row.studentId)))} title="Approve all in this reply?" />
    </div>
  )
}

function ProposalCard({ proposal, showStudent }: { proposal: CardProposal; showStudent: boolean }) {
  const { agentProposals, outbox, students } = useData()
  const row = agentProposals.find((p) => p.id === proposal.id)
  const messageId = useApprovalSends((s) => s.messageOf[proposal.id])
  const status = row?.status ?? proposal.status
  // While its message is in its 10 seconds the card says so; one whose every message was undone never reads "Approved".
  const sendState = row ? proposalSendState({ outbox }, row) : 'approved'
  const label = status === 'approved' && sendState === 'sending' ? 'Sending…' : status === 'approved' && sendState === 'undone' ? 'Undone' : STATUS_LABEL[status]

  // A proposal is words waiting to be approved: it sits on Paper.
  if (row && status === 'pending') {
    return (
      <div data-paper className="paper w-full p-4!">
        <ApprovalCard item={proposalApproval(row, students.find((s) => s.id === row.studentId))} compact showStudent={showStudent} />
      </div>
    )
  }
  return (
    <div data-paper className="paper motion-fade w-full p-4!">
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption text-muted">{KIND_LABEL[proposal.kind]}</p>
        <span className={cx('text-caption', label === 'Approved' ? STATUS_LOOK[status] : 'text-muted')}>{label}</span>
      </div>
      <p className="text-body mt-1 break-words">{proposal.summary}</p>
      {status === 'pending' && isEssayProposal(proposal.kind) && proposal.essayId && (
        <Link to={`/app/students/${proposal.studentId}/essays/${proposal.essayId}?tab=assistant`} className="text-label mt-1 inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          Open in the essay
        </Link>
      )}
      {status === 'pending' && !isEssayProposal(proposal.kind) && (
        <Link to={inboxHref(proposal.studentId)} className="text-label mt-1 inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          Review in the Inbox
        </Link>
      )}
      {status === 'approved' && messageId && (
        <div className="mt-2">
          <SendState messageId={messageId} />
        </div>
      )}
    </div>
  )
}
