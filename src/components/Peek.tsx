// The peek: a student opened on a second page that slides over the right side
// while the list stays where it is. Which student is in the address
// (?peek=<studentId>), so Back closes it and a reload keeps it. Below 1024px
// there is no peek: a row goes to the student page.

import { ChevronDown, ChevronUp, Maximize2, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { comingUp, lateOrDue, shortOwner } from '../lib/comingUp'
import { formatDateLong, formatTime, todayISO } from '../lib/dates'
import { meetingName } from '../lib/meetingName'
import { daysLate, findStudent, fullName, isOpen, nextMeeting, ownerLabel, sortByUrgency, summarize, tasksFor } from '../lib/derive'
import { prepareBrief } from '../services/workflows'
import { touch } from '../services/touches'
import { useData } from '../store/store'
import type { ID } from '../types'
import { LogMeetingModal, MeetingFormModal } from './forms'
import { Line } from './Line'
import { reducedMotion, useGo, useIsLaptop } from './motion'
import { Portrait } from './Portrait'
import { ReminderComposer, reminderRecipient } from './ReminderComposer'
import { AiErrorNote, Button, Facts, LinkButton, Section, Status, Thinking, cx, useAi } from './ui'

// ── The list behind ─────────────────────────────────────────────────────────
// The page that opened the peek says which students it is showing, in order,
// so J and K can move through them and the peek can say "3 of 10".

let list: ID[] = []
const listeners = new Set<() => void>()

/** Called by a page with the students it lists, in the order shown. */
export function usePeekList(ids: ID[]): void {
  const key = ids.join(' ')
  useEffect(() => {
    list = key ? key.split(' ') : []
    listeners.forEach((l) => l())
    return () => {
      list = []
      listeners.forEach((l) => l())
    }
  }, [key])
}

export function usePeekOrder(): ID[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => list,
  )
}

/**
 * `open(id)` shows a student in the peek, or goes to their page where there is
 * no room for one. `id` is the student showing now. `close()` goes back if the
 * peek was opened from this page, so Back and Escape agree.
 */
export function usePeek(): { id?: ID; open: (id: ID, options?: { replace?: boolean }) => void; close: () => void; href: (id: ID) => string } {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const laptop = useIsLaptop()
  // `peek=essay:<id>` and `peek=story:<id>` are the essay workspace's (essays/workspace/docPeek.ts): no student to show here.
  const raw = params.get('peek') ?? undefined
  const id = raw?.includes(':') ? undefined : raw
  const withPeek = (student?: ID) => {
    const next = new URLSearchParams(location.search)
    if (student) next.set('peek', student)
    else next.delete('peek')
    const query = next.toString()
    return `${location.pathname}${query ? `?${query}` : ''}`
  }
  return {
    id: laptop ? id : undefined,
    href: (student) => (laptop ? withPeek(student) : `/app/students/${student}`),
    open: (student, options) => {
      if (!laptop) void navigate(`/app/students/${student}`)
      // Moving from one student to the next replaces, so one Back closes the peek.
      else void navigate(withPeek(student), { replace: options?.replace ?? Boolean(id), state: id ? location.state : { peek: true } })
    },
    close: () => {
      if (!id) return
      // Opened from this page: going back is closing, so Back and Escape agree. Opened by a link or a reload: take it out of the address.
      if ((location.state as { peek?: boolean } | null)?.peek) void navigate(-1)
      else void navigate(withPeek(undefined), { replace: true })
    },
  }
}

/** Mounted once in the layout, at laptop width, while the assistant is closed. */
export function Peek() {
  const { id } = usePeek()
  // The student stays a moment after the address lets go, so the page can be seen to leave.
  const [shown, setShown] = useState(id)
  const [leaving, setLeaving] = useState(false)
  if (id && id !== shown) {
    setShown(id)
    setLeaving(false)
  }
  if (!id && shown && !leaving) setLeaving(true)
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(
      () => {
        setShown(undefined)
        setLeaving(false)
      },
      reducedMotion() ? 0 : 120,
    )
    return () => clearTimeout(timer)
  }, [leaving])
  if (!shown) return null
  return <PeekPage studentId={shown} leaving={leaving} />
}

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
const ICON_BUTTON = 'control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading disabled:opacity-45'

function PeekPage({ studentId, leaving }: { studentId: ID; leaving: boolean }) {
  const data = useData()
  const peek = usePeek()
  const go = useGo()
  const order = usePeekOrder()
  const box = useRef<HTMLElement>(null)
  const opener = useRef<Element | null>(null)
  const student = findStudent(data, studentId)
  const { busy, error, run } = useAi()
  const [modal, setModal] = useState<'log' | 'schedule'>()
  const [reminding, setReminding] = useState<ID>()

  const at = order.indexOf(studentId)
  // Where J and K have got to, ahead of the address: two quick presses move two students.
  const showing = useRef(studentId)
  useEffect(() => {
    showing.current = studentId
  }, [studentId])
  // Opening a student beside the list counts as working on them, once a day.
  const openedId = student?.id
  useEffect(() => touch(openedId, 'opened'), [openedId])
  const step = (by: number) => {
    const from = order.indexOf(showing.current)
    if (from < 0 || order.length < 2) return
    showing.current = order[(from + by + order.length) % order.length]
    peek.open(showing.current, { replace: true })
  }
  const openPage = () => go(`/app/students/${studentId}`, { from: box.current })

  // Focus moves in when the peek opens, and back to the row when it closes.
  useEffect(() => {
    // Once: in development React runs this twice, and the second time focus is already here.
    if (!box.current?.contains(document.activeElement)) opener.current = document.activeElement
    box.current?.focus({ preventScroll: true })
    return () => {
      const from = opener.current
      queueMicrotask(() => {
        if (from instanceof HTMLElement && from.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus({ preventScroll: true })
      })
    }
  }, [])
  useEffect(() => setReminding(undefined), [studentId])

  // Escape closes; J and K move through the list behind; Enter on the peek itself opens the page.
  useEffect(() => {
    if (leaving) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (document.querySelector('dialog[open], [data-command-bar], [role="menu"]')) return
      const target = e.target as HTMLElement | null
      const typing = target?.closest('input, textarea, select, [contenteditable="true"]')
      if (e.key === 'Escape') {
        if (typing && target instanceof HTMLElement) return target.blur()
        e.preventDefault()
        peek.close()
      } else if (typing) return
      else if (e.key === 'j' || e.key === 'J') step(1)
      else if (e.key === 'k' || e.key === 'K') step(-1)
      else if (e.key === 'Enter' && (target === box.current || target === document.body)) {
        e.preventDefault()
        openPage()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!student) return null
  const name = fullName(student)
  const summary = summarize(data, student)
  const meeting = nextMeeting(data, student.id)
  const waiting = sortByUrgency(tasksFor(data, student.id).filter(isOpen)).slice(0, 3)
  const coming = comingUp(data, student.id, 4)
  const today = todayISO()

  return (
    <aside
      ref={box}
      tabIndex={-1}
      role="complementary"
      aria-label={`${name}, at a glance`}
      data-peek
      data-leaving={leaving}
      inert={leaving}
      className="float-page motion-peek fixed bottom-3 right-3 top-3 z-30 flex w-[480px] flex-col"
      // Focus is put here for the keyboard and the screen reader; there is nothing to operate, so no ring.
      style={{ outline: 'none' }}
    >
      <header className="flex shrink-0 items-center gap-1 px-4 pt-4">
        <button type="button" className={ICON_BUTTON} aria-label="Close" title="Close (Esc)" onClick={peek.close}>
          <X {...ICON} />
        </button>
        {at >= 0 && (
          <>
            <span className="nums text-caption ml-2 text-muted" aria-live="polite">
              {at + 1} of {order.length}
            </span>
            <button type="button" className={ICON_BUTTON} aria-label="Previous student" title="Previous (K)" disabled={order.length < 2} onClick={() => step(-1)}>
              <ChevronUp {...ICON} />
            </button>
            <button type="button" className={cx(ICON_BUTTON, '-ml-1')} aria-label="Next student" title="Next (J)" disabled={order.length < 2} onClick={() => step(1)}>
              <ChevronDown {...ICON} />
            </button>
          </>
        )}
        <Button variant="text" className="ml-auto" keys="↵" aria-keyshortcuts="Enter" onClick={openPage}>
          <Maximize2 {...ICON} />
          Open
        </Button>
      </header>

      <div key={studentId} className="motion-fade flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto overscroll-contain p-6">
        <div className="flex items-start gap-4">
          <Portrait name={name} id={student.id} size={48} />
          <div className="min-w-0">
            <h2 className="text-section" data-student-name>
              {name}
            </h2>
            {student.localName && <p className="text-caption text-muted">{student.localName}</p>}
            <p className="mt-1">
              <Status status={summary.status} />
            </p>
            <p className="text-caption mt-1 text-muted">
              Class of {student.gradYear} · {student.school}
            </p>
          </div>
        </div>

        <Section
          title="Next meeting"
          action={
            !meeting && (
              <Button variant="text" onClick={() => setModal('schedule')}>
                Schedule
              </Button>
            )
          }
        >
          {meeting ? (
            <>
              <Facts
                labelWidth="w-20"
                facts={[
                  { label: 'When', value: `${formatDateLong(meeting.date)} · ${formatTime(meeting.time)}` },
                  { label: 'About', value: meetingName(meeting) },
                  { label: 'Brief', value: meeting.brief?.headline, hide: !meeting.brief?.headline || busy },
                ]}
              />
              {busy && <Thinking inline label="Preparing…" />}
              <AiErrorNote message={error} />
              <div className="mt-3">
                <Button busy={busy} onClick={() => run(() => prepareBrief(meeting.id))}>
                  Prepare brief
                </Button>
              </div>
            </>
          ) : (
            <p className="text-row text-muted">No meeting scheduled.</p>
          )}
        </Section>

        <Section title="Waiting on">
          {waiting.length === 0 ? (
            <p className="text-row text-muted">Nothing open.</p>
          ) : (
            <ul>
              {waiting.map((t) => {
                const late = daysLate(t, today)
                const canRemind = Boolean(reminderRecipient(student, t))
                const open = reminding === t.id
                return (
                  <li key={t.id} className="border-b border-line">
                    <div className="flex min-h-12 items-center gap-3 py-1">
                      <div className="min-w-0 flex-1">
                        <p className="text-label truncate text-heading" title={t.title}>
                          {t.title}
                        </p>
                        <p className="text-caption text-muted">
                          {shortOwner(ownerLabel(t, student))} · <span className={late > 0 ? 'text-bad' : undefined}>{lateOrDue(late, t.dueDate)}</span>
                        </p>
                      </div>
                      {canRemind && (
                        <Button className="shrink-0" aria-expanded={open} aria-label={`Remind about ${t.title}`} onClick={() => setReminding(open ? undefined : t.id)}>
                          Remind
                        </Button>
                      )}
                    </div>
                    {open && (
                      <div className="motion-rise pb-4">
                        <ReminderComposer student={student} task={t} onDone={() => setReminding(undefined)} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Section>

        {summary.pendingApprovalCount > 0 && (
          <Section title="To review">
            <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line">
              <p className="text-row">
                {summary.pendingApprovalCount} {summary.pendingApprovalCount === 1 ? 'draft' : 'drafts'}
              </p>
              <LinkButton to={`/app?student=${student.id}`} aria-label={`Review ${student.firstName}’s drafts`}>
                Review
              </LinkButton>
            </div>
          </Section>
        )}

        {coming.length > 0 && (
          <Section title="Coming up">
            <Line label={`Coming up for ${student.firstName}`} entries={coming.map((c, i) => ({ key: c.key, kind: i === 0 ? 'next' : 'later', title: c.title, caption: c.when }))} />
          </Section>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-6 py-4">
        <Button variant="primary" onClick={openPage}>
          Open page
        </Button>
        <LinkButton to={`/app/messages?student=${student.id}`}>Message</LinkButton>
        <Button onClick={() => setModal('log')}>Log a meeting</Button>
      </footer>

      {modal === 'log' && <LogMeetingModal studentId={student.id} onClose={() => setModal(undefined)} />}
      {modal === 'schedule' && <MeetingFormModal studentId={student.id} onClose={() => setModal(undefined)} />}
    </aside>
  )
}
