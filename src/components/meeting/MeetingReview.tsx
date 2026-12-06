// Review of everything the AI drafted from one meeting: a bar that says how
// far the review is and holds the one filled button, then one ruled row for
// each part (notes, tasks, parent updates, recap, things to remember, profile
// changes). A row says what is inside and how it stands.
//
// The parts that send something (parent updates, the recap) are open when the
// review opens, with their whole text on the page; so is the first other part
// still waiting. The one filled button, "Approve all and send 2 messages",
// approves everything not yet decided in one press, with no second dialog:
// the text was on the page, and the one notice's Undo gives the messages back
// as drafts. If a part that sends was closed by hand, the press opens it and
// asks for the press again, so nothing is sent whose text was not on screen.
//
// A part that sends cannot be approved from its closed row: the row's button
// is "Review", which opens it. Items that only change the record are approved,
// edited or discarded on their own row. Approved items flow into the real task
// list, the profile, the parent reports and the student's recap; until then
// nothing leaves this panel.

import { ChevronRight } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { formatDate, formatDateLong } from '../../lib/dates'
import { findParent, meetingApprovals, ownerLabel, pendingInMeeting, reviewSections, type ApprovalItem, type ReviewSection } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_NATIVE } from '../../lib/language'
import { nextPressKeepsTheRest } from '../../lib/notify'
import { recapNotice } from '../../lib/undoSend'
import { draftMeetingNow, useDrafting } from '../../services/meetingDrafting'
import { draftAgainFromTranscript, draftFamilyMessages } from '../../services/transcriptDrafts'
import { useMeetingTranscript } from '../../services/transcripts'
import { useData, useStore } from '../../store/store'
import type { Approval, DraftPersonalNote, DraftTask, Language, Meeting, ProfileChange, Review, Student } from '../../types'
import { canDeliver, sentByHand } from '../../lib/delivery'
import { ApprovalCard, approveItem, discardItem } from '../ApprovalCard'
import { recipientLine } from '../Bilingual'
import { Spark } from '../Logo'
import { useRecordingStatus } from './Recorder'
import { TranscriptLine, TranscriptTime, useViewer } from './Transcript'
import { WhatWasAgreed } from './WhatWasAgreed'
import { MOD_KEY, reducedMotion } from '../motion'
import { ApprovalStamp, Button, DecisionBar, Empty, Paper, ReviewTag, Section, SegmentedControl, SendLabel, Thinking, cx, useConfirm, useToast } from '../ui'

type PartKey = ReviewSection['key']

/** One row of the review: what it is called, what is inside, how it stands, and what it shows when open. */
interface PartSpec {
  key: PartKey
  title: string
  /** Shown after the title for a part that is a list. */
  count?: number
  /** One line, in muted text, on the closed row. */
  preview: string
  /** Approving it queues a message: only from inside, under the full text. */
  sends: boolean
  /** What still waits in it and is not sent by hand. */
  waiting: ApprovalItem[]
  pending: number
  review: Review
  approvedLabel?: string
  body: ReactNode
}

const firstSentence = (text: string) => text.split(/(?<=[.!?。！？])\s+/)[0] ?? text

/** The worst state among a list of drafts: pending if any is pending. */
const groupReview = (items: { review: Review }[]): Review =>
  items.some((i) => i.review === 'pending') ? 'pending' : items.some((i) => i.review === 'approved') ? 'approved' : 'dismissed'

/**
 * `head` draws the rows above the review bar (the student and the meeting) and
 * is handed "Redraft" to place among them. Without it Redraft sits on the bar.
 */
export function MeetingReview({ meeting, student, head }: { meeting: Meeting; student: Student; head?: (redraft: ReactNode) => ReactNode }) {
  const data = useData()
  const drafting = useDrafting(meeting.id)
  const busy = drafting?.status === 'drafting'
  // Drafting again failed: the drafts that were here are still here.
  const [notRedrafted, setNotRedrafted] = useState(false)
  const sections = reviewSections(meeting)
  const settled = sections.filter((s) => s.pending === 0).length
  const ai = meeting.ai
  /** Parent updates and the recap are queued as messages when they are approved. */
  const all = meetingApprovals(data, meeting)
  // A message on a channel that is not connected is copied and sent by hand, so it is left out of "the rest".
  const rest = all.filter((i) => !sentByHand(i))
  const byHand = all.length - rest.length
  const sends = rest.filter((i) => i.isSend)
  const has = (key: PartKey) => sections.some((s) => s.key === key)
  const pendingOf = (key: PartKey) => sections.find((s) => s.key === key)?.pending ?? 0
  const waitingOf = (...kinds: ApprovalItem['kind'][]) => rest.filter((i) => kinds.includes(i.kind))
  // Redrafting replaces every draft, so it is offered only while none has been reviewed.
  const untouched = Boolean(ai) && sections.every((s) => s.pending === s.total)
  // Said beside the button when a press opened a closed part instead of approving.
  const [readFirst, setReadFirst] = useState<string>()
  // The parts that send whose whole text has been on screen: their end has come into view at least once.
  // On a phone the button sits above them, so it sends nothing until they have been read to the end.
  const [seen, setSeen] = useState<ReadonlySet<PartKey>>(() => new Set())
  const markSeen = (key: PartKey) => setSeen((was) => (was.has(key) ? was : new Set([...was, key])))

  const parts: PartSpec[] = []
  if (ai) {
    parts.push({ key: 'notes', title: 'Meeting notes', preview: ai.decided[0] ?? ai.progress[0] ?? ai.watch[0] ?? ai.notes[0] ?? '', sends: false, waiting: waitingOf('notes'), pending: pendingOf('notes'), review: ai.notesReview, body: <NotesBody meeting={meeting} /> })
    if (has('tasks'))
      parts.push({ key: 'tasks', title: 'Tasks', count: ai.draftTasks.length, preview: ai.draftTasks[0]?.title ?? '', sends: false, waiting: waitingOf('task'), pending: pendingOf('tasks'), review: groupReview(ai.draftTasks), approvedLabel: 'Added to tasks', body: <TasksBody meeting={meeting} student={student} /> })
    if (has('parents')) {
      const to = ai.parentUpdates.map((u) => findParent(student, u.parentId)).filter((p) => p !== undefined)
      const channels = [...new Set(to.map((p) => CHANNEL_LABEL[p.channel]))]
      parts.push({
        key: 'parents',
        title: ai.parentUpdates.length > 1 ? 'Parent updates' : 'Parent update',
        count: ai.parentUpdates.length,
        preview: `To ${to.map((p) => p.name).join(' and ')}, ${channels.join(' and ')}`,
        sends: true,
        waiting: waitingOf('parent_update'),
        pending: pendingOf('parents'),
        review: groupReview(ai.parentUpdates),
        approvedLabel: 'Sent',
        body: <ParentsBody meeting={meeting} student={student} />,
      })
    }
  }
  if (meeting.recap) parts.push({ key: 'recap', title: `Recap for ${student.firstName}`, preview: firstSentence(meeting.recap.summary), sends: true, waiting: waitingOf('recap'), pending: pendingOf('recap'), review: meeting.recap.review, approvedLabel: `Shared with ${student.firstName}`, body: <RecapBody meeting={meeting} student={student} /> })
  if (ai && has('remember')) {
    const notes = ai.personalNotes ?? []
    parts.push({ key: 'remember', title: 'Remember', count: notes.length, preview: notes[0]?.text ?? '', sends: false, waiting: waitingOf('remember'), pending: pendingOf('remember'), review: groupReview(notes), approvedLabel: 'Saved', body: <RememberBody meeting={meeting} /> })
  }
  if (ai && has('profile')) {
    const first = ai.profileChanges[0]
    parts.push({ key: 'profile', title: 'Profile changes', count: ai.profileChanges.length, preview: first ? `${first.label}: ${first.to}` : '', sends: false, waiting: waitingOf('profile'), pending: pendingOf('profile'), review: groupReview(ai.profileChanges), approvedLabel: 'Applied', body: <ProfileBody meeting={meeting} /> })
  }

  // The parts that send start open, their whole text on the page, and so does the first other part still waiting. Opening one does not close the others.
  const firstWaiting = () => parts.find((p) => p.pending > 0)?.key
  const sending = () => parts.filter((p) => p.sends && p.pending > 0).map((p) => p.key)
  const [open, setOpen] = useState<ReadonlySet<PartKey>>(() => new Set([...sending(), firstWaiting()].filter((k) => k !== undefined)))
  const root = useRef<HTMLDivElement>(null)
  const focusPart = (key: PartKey) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-part="${key}"] [data-part-toggle]`)?.focus({ preventScroll: true }))
  // A part whose last draft was just decided closes, and the next one waiting opens.
  const stand = parts.map((p) => `${p.key}:${p.pending > 0 ? 1 : 0}`).join()
  const [stood, setStood] = useState(stand)
  const [moveTo, setMoveTo] = useState<PartKey>()
  if (stand !== stood) {
    const was = new Map(stood.split(',').map((x) => x.split(':') as [string, string]))
    const done = parts.filter((p) => p.pending === 0 && was.get(p.key) === '1').map((p) => p.key)
    // Undo gave a message back: its part is waiting again, and opens with its text.
    const back = parts.filter((p) => p.sends && p.pending > 0 && was.get(p.key) === '0').map((p) => p.key)
    setStood(stand)
    setReadFirst(undefined)
    if (done.length > 0 || back.length > 0) {
      const next = new Set(open)
      done.forEach((k) => next.delete(k))
      back.forEach((k) => next.add(k))
      const to = firstWaiting()
      if (to) next.add(to)
      setOpen(next)
      if (done.length > 0) setMoveTo(to ?? done[0])
    }
  }
  useEffect(() => {
    if (!moveTo) return
    // Only when focus was lost with the buttons that have gone, or was already in the review.
    if (!document.activeElement || document.activeElement === document.body || root.current?.contains(document.activeElement)) focusPart(moveTo)
    setMoveTo(undefined)
  }, [moveTo])

  const toggle = (key: PartKey, to?: boolean) => {
    const next = new Set(open)
    if (to ?? !next.has(key)) next.add(key)
    else next.delete(key)
    setOpen(next)
  }
  const approvePart = (part: PartSpec) => part.waiting.forEach((i) => void approveItem(i))

  /**
   * The one press. Everything not yet decided is approved together, and the
   * messages are queued as one notice with one Undo. A message is only sent
   * when its text is on the page: a part that sends and was closed by hand is
   * opened instead, and the press is asked for again.
   */
  const approveAll = () => {
    const closed = parts.filter((p) => p.sends && p.waiting.length > 0 && !open.has(p.key))
    if (closed.length > 0) {
      setOpen(new Set([...open, ...closed.map((p) => p.key)]))
      setReadFirst(`${closed.map((p) => p.title).join(' and ')} ${closed.length === 1 ? 'was' : 'were'} closed. Read ${closed.length === 1 ? 'it' : 'them'}, then press again.`)
      requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-part="${closed[0].key}"]`)?.scrollIntoView({ block: 'nearest' }))
      return
    }
    // A message is sent only once its whole text has been on screen. Not read to the end yet: the press takes
    // the counselor to it instead, and is asked for again.
    const unread = parts.filter((p) => p.sends && p.waiting.length > 0 && !seen.has(p.key))
    if (unread.length > 0) {
      setReadFirst(`Read ${unread.map((p) => p.title.charAt(0).toLowerCase() + p.title.slice(1)).join(' and ')} to the end, then press again.`)
      requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-part="${unread[0].key}"]`)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }))
      return
    }
    setReadFirst(undefined)
    // Undo gives back only the messages; the notes, tasks and profile changes of this press stay approved, and its Undo says so.
    if (sends.length > 0 && rest.some((i) => !i.isSend)) nextPressKeepsTheRest()
    useStore.getState().together(() => rest.forEach((i) => void approveItem(i)))
  }

  // J and K move between the parts, Enter opens one (it is a button), and ⌘↵ or Ctrl+↵ approves the open part.
  const keys = useRef({ parts, open, approvePart })
  useEffect(() => {
    keys.current = { parts, open, approvePart }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = root.current
      if (!el || document.querySelector('dialog[open]')) return
      const at = e.target as HTMLElement | null
      if (at && at !== document.body && !el.contains(at)) return
      if (at?.closest('input, textarea, select, [contenteditable="true"]')) return
      const { parts: list, open: shown, approvePart: approve } = keys.current
      const here = at?.closest<HTMLElement>('[data-part]')?.dataset.part as PartKey | undefined
      if ((e.key === 'j' || e.key === 'k') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const i = list.findIndex((p) => p.key === here)
        const to = list[Math.max(0, Math.min(list.length - 1, i < 0 ? 0 : i + (e.key === 'j' ? 1 : -1)))]
        if (!to) return
        e.preventDefault()
        el.querySelector<HTMLElement>(`[data-part="${to.key}"] [data-part-toggle]`)?.focus()
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        // Only a part that is open: what it sends is on screen.
        const part = list.find((p) => p.key === here && shown.has(p.key) && p.waiting.length > 0) ?? (here ? undefined : list.find((p) => shown.has(p.key) && p.waiting.length > 0))
        if (!part) return
        e.preventDefault()
        approve(part)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  if (!ai && !meeting.recap) {
    return (
      <div className="flex flex-col items-start gap-4">
        {meeting.transcript ? (
          <>
            <NoDrafts meeting={meeting} />
            <SourceNotes meeting={meeting} />
          </>
        ) : (
          <Empty title="Logged without notes." />
        )}
      </div>
    )
  }

  const redraft = untouched && meeting.transcript && (
    <Button
      variant="text"
      busy={busy}
      onClick={() => {
        setNotRedrafted(false)
        void draftMeetingNow(meeting.id, 'full').then((ok) => setNotRedrafted(!ok))
      }}
    >
      Redraft
    </Button>
  )
  const sample = ai?.source?.kind === 'placeholder' && pendingInMeeting(meeting) > 0 ? ai.source : undefined

  return (
    <div ref={root} data-review className="flex flex-col">
      {head?.(redraft)}
      {/* The review bar: how far it is, and the one filled button of the page. It stays at the top while the review scrolls. */}
      <div data-review-bar className="sticky top-0 z-20 flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface py-2">
        <div className="flex min-w-0 items-center gap-3">
          <p className="nums text-caption whitespace-nowrap text-muted">
            {settled} of {sections.length} approved
          </p>
          <span aria-hidden className="block h-0.5 w-24 overflow-hidden rounded-full bg-line">
            <span className="block h-full bg-good transition-[width] duration-(--duration-reveal)" style={{ width: `${sections.length ? (settled / sections.length) * 100 : 0}%` }} />
          </span>
          {sample && (
            <span title={`Sample text, not from the AI. ${sample.reason}`} className="text-caption inline-flex items-center gap-1 whitespace-nowrap text-warn">
              <Spark size={12} className="text-warn" />
              Sample
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!head && redraft}
          {readFirst ? (
            <p role="status" className="text-caption text-warn">
              {readFirst}
            </p>
          ) : (
            byHand > 0 && (
              <p data-by-hand className="text-caption text-muted">
                {byHand} {byHand === 1 ? 'stays' : 'stay'} for you to copy and send by hand.
              </p>
            )
          )}
          {rest.length > 0 && (
            <Button variant="primary" data-approve-all onClick={approveAll}>
              {sends.length > 0 ? (
                <SendLabel>
                  Approve all and send {sends.length} {sends.length === 1 ? 'message' : 'messages'}
                </SendLabel>
              ) : (
                'Approve all'
              )}
            </Button>
          )}
        </div>
      </div>

      {notRedrafted && !busy && (
        <p role="alert" className="text-body py-3 text-bad">
          The drafts could not be written again. The ones here are unchanged.
        </p>
      )}
      {busy && <Thinking label="Reading the notes…" />}
      {ai?.auto && !ai.auto.notesRedraft && <AutoDraftsNote meeting={meeting} />}
      {ai && (!ai.auto || ai.auto.notesRedraft) && !busy && <NotesDraftsNote meeting={meeting} />}

      {parts.map((part) => (
        <PartRow key={part.key} part={part} open={open.has(part.key)} onToggle={(to) => toggle(part.key, to)} onApprove={() => approvePart(part)} onSeen={part.sends ? () => markSeen(part.key) : undefined} />
      ))}

      <div className="mt-6">
        <WhatWasAgreed meeting={meeting} student={student} />
      </div>

    </div>
  )
}

/**
 * A meeting whose notes are saved and which has no drafts. One of three things
 * is true and each is said in a sentence: the drafts are being written, they
 * could not be written (with "Try again"), or nobody has asked for them here.
 * The notes themselves are shown by the caller, so it is plain they are safe.
 */
export function NoDrafts({ meeting }: { meeting: Meeting }) {
  const drafting = useDrafting(meeting.id)
  if (drafting?.status === 'drafting') return <Thinking label={meeting.transcript ? 'Reading the notes…' : 'Reading the transcript…'} />
  if (drafting?.status === 'failed') {
    return (
      <div data-drafts-failed className="flex flex-col items-start gap-3">
        <div role="alert">
          <p className="text-body text-bad">The drafts could not be written.</p>
          <p className="text-caption text-muted">{[drafting.reason, meeting.transcript ? 'The meeting and your notes are saved.' : 'The meeting and its transcript are saved.'].filter(Boolean).join(' ')}</p>
        </div>
        <Button onClick={() => void draftMeetingNow(meeting.id, drafting.mode)}>Try again</Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-body text-muted">{meeting.transcript ? 'Notes saved. No drafts yet.' : 'Transcript ready. No drafts yet.'}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void draftMeetingNow(meeting.id, 'full')}>Draft follow-ups</Button>
        <Button onClick={() => void draftMeetingNow(meeting.id, 'tasks')}>Tasks only</Button>
      </div>
    </div>
  )
}

/** "Last meeting" for a meeting whose notes are saved and not yet drafted from: the two ways to draft sit on the heading's row. */
export function UndraftedMeeting({ meeting, title, count }: { meeting: Meeting; title: ReactNode; count?: ReactNode }) {
  const student = useData().students.find((s) => s.id === meeting.studentId)
  // No notes, but a ready transcript: the same two ways to draft, which read the transcript.
  const transcript = useMeetingTranscript(meeting.id)
  const fromTranscript = !meeting.transcript && transcript?.status === 'ready'
  return (
    <Section title={title} count={count}>
      {meeting.transcript || fromTranscript ? (
        <div className="flex flex-col items-start gap-3">
          <NoDrafts meeting={meeting} />
          {meeting.transcript && <Paper>{meeting.transcript}</Paper>}
        </div>
      ) : (
        <Empty title="Logged without notes." />
      )}
      {student && <TranscriptLine meeting={meeting} student={student} />}
      {student && (
        <div className="mt-6">
          <WhatWasAgreed meeting={meeting} student={student} />
        </div>
      )}
    </Section>
  )
}

// ── One row of the accordion ────────────────────────────────────────────────

function PartRow({ part, open, onToggle, onApprove, onSeen }: { part: PartSpec; open: boolean; onToggle: (to?: boolean) => void; onApprove: () => void; onSeen?: () => void }) {
  const id = useId()
  const name = part.title.toLowerCase()
  return (
    <section data-part={part.key} data-open={open}>
      <div className="flex min-h-12 items-center gap-3 border-b border-line">
        <h3 className="min-w-0 flex-1">
          <button type="button" data-part-toggle aria-expanded={open} aria-controls={id} onClick={() => onToggle()} className="flex min-h-12 w-full min-w-0 items-center gap-2 rounded-control text-left">
            <ChevronRight size={16} strokeWidth={1.75} className="motion-chevron shrink-0 text-muted" aria-hidden />
            <span className="text-row shrink-0 font-semibold text-heading">{part.title}</span>
            {part.count !== undefined && <span className="nums text-caption shrink-0 font-normal text-muted">{part.count}</span>}
            {!open && <span className="text-caption ml-2 min-w-0 truncate font-normal text-muted">{part.preview}</span>}
          </button>
        </h3>
        <div className="flex shrink-0 items-center gap-2">
          {part.pending === 0 ? (
            <ReviewTag review={part.review} approvedLabel={part.review === 'approved' ? 'Approved' : undefined} />
          ) : open ? null : part.sends || part.waiting.length === 0 ? (
            // What it sends has to be read first: the approval is inside, under the full text.
            <Button aria-label={`Review ${name}`} onClick={() => onToggle(true)}>
              Review
            </Button>
          ) : (
            <Button aria-label={`Approve ${name}`} onClick={onApprove}>
              {part.waiting.length > 1 ? `Approve ${part.waiting.length}` : 'Approve'}
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div id={id} className="motion-fade flex flex-col border-b border-line">
          {part.body}
          {onSeen && <SeenMark onSeen={onSeen} />}
          {/* A list part ends in its own bar: what is left in it, approved together. */}
          {!part.sends && part.key !== 'notes' && part.waiting.length > 0 && (
            <DecisionBar label={`Approve ${name}`} className="border-t-0">
              <Button aria-label={`Approve ${name}`} keys={`${MOD_KEY}↵`} aria-keyshortcuts="Meta+Enter Control+Enter" onClick={onApprove}>
                {part.waiting.length > 1 ? `Approve ${part.waiting.length}` : 'Approve'}
              </Button>
            </DecisionBar>
          )}
        </div>
      )}
    </section>
  )
}

// ── Shared bits ─────────────────────────────────────────────────────────────

/** Says once that the end of a part has come into view: everything above it has been on screen. */
function SeenMark({ onSeen }: { onSeen: () => void }) {
  const mark = useRef<HTMLSpanElement>(null)
  const told = useRef(onSeen)
  useEffect(() => {
    told.current = onSeen
  })
  useEffect(() => {
    const el = mark.current
    if (!el) return
    // Where nothing can watch the page, there is no way to know: the text counts as read, as before.
    if (typeof IntersectionObserver === 'undefined') {
      told.current()
      return
    }
    const watch = new IntersectionObserver((seen) => {
      if (seen.some((e) => e.isIntersecting)) {
        told.current()
        watch.disconnect()
      }
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return <span ref={mark} data-seen-mark aria-hidden className="block h-px" />
}

function SourceNotes({ meeting }: { meeting: Meeting }) {
  if (!meeting.transcript) return null
  return <p className="text-caption whitespace-pre-wrap break-words text-muted">{meeting.transcript}</p>
}

/** Decided, Progress and Watch on one Paper: a label heading for each, and its points in the letter face. Also used by the read-only report. */
export function SummaryCards({ ai }: { ai: Pick<NonNullable<Meeting['ai']>, 'decided' | 'progress' | 'watch'> }) {
  const groups = [
    ['Decided', ai.decided],
    ['Progress', ai.progress],
    ['Watch', ai.watch],
  ] as const
  return (
    <Paper>
      <div className="flex flex-col gap-3 whitespace-normal">
        {groups.map(([label, items]) => (
          <div key={label}>
            <h4 className="text-label text-heading">{label}</h4>
            {items.length ? (
              <ul className="list-disc pl-5">
                {items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">Nothing noted.</p>
            )}
          </div>
        ))}
      </div>
    </Paper>
  )
}

/** How a draft was decided, at the right of its row. Fades in when it was decided on this screen. */
function Settled({ here, review, approval, approvedLabel }: { here: boolean; review: Review; approval?: Approval; approvedLabel?: string }) {
  return (
    <span className={cx('flex min-h-10 shrink-0 flex-wrap items-center gap-2', here && 'motion-fade')} title={approval ? `Approved by ${approval.by}` : undefined}>
      <ReviewTag review={review} approvedLabel={approvedLabel} />
    </span>
  )
}

/** Whether a draft was waiting when this row first appeared. */
function useStartedPending(pending: boolean): boolean {
  const [first] = useState(pending)
  return first
}

/** Focus comes here when the buttons inside are gone. */
const HOME = { tabIndex: -1, 'data-focus-home': true } as const
const ROW = 'flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2 last:border-b-0 focus:outline-none'

/** The approval for one draft of a meeting, or undefined once it is decided. */
function useApproval(meeting: Meeting, kind: ApprovalItem['kind'], draftId?: string): ApprovalItem | undefined {
  const data = useData()
  return meetingApprovals(data, meeting).find((i) => i.kind === kind && i.draftId === draftId)
}

/**
 * A draft in the form every screen edits it in: the Inbox's card, with its
 * editor already open. Its own Approve, Done and Discard are under it.
 */
function EditCard({ item, bar }: { item: ApprovalItem; bar?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input, textarea, select')?.focus()
  }, [])
  return (
    <div ref={box} className="w-full py-2">
      <ApprovalCard item={item} compact hideKind bar={bar} startEditing />
    </div>
  )
}

/** Approve, Edit, Discard for one row that changes the record, at its far right. The main one is a quiet button, the others are text, the destructive one last. */
function RowActions({ item, what, onEdit }: { item: ApprovalItem; what: string; onEdit: () => void }) {
  const confirm = useConfirm()
  const home = (el: HTMLElement) => {
    const at = el.closest<HTMLElement>('[data-focus-home]')
    requestAnimationFrame(() => {
      if (at?.isConnected && (!document.activeElement || document.activeElement === document.body)) at.focus({ preventScroll: true })
    })
  }
  return (
    <span className="ml-auto flex shrink-0 items-center gap-2">
      <Button
        data-action="approve"
        aria-label={`Approve ${what}`}
        onClick={(e) => {
          home(e.currentTarget)
          void approveItem(item)
        }}
      >
        Approve
      </Button>
      <Button variant="text" data-row-edit aria-label={`Edit ${what}`} onClick={onEdit}>
        Edit
      </Button>
      <Button
        variant="danger"
        aria-label={`Discard ${what}`}
        onClick={(e) => {
          const el = e.currentTarget
          void confirm({ title: 'Discard this draft?', body: 'It leaves the Inbox and will not be saved.', action: 'Discard' }).then((yes) => {
            if (!yes) return
            home(el)
            void discardItem(item)
          })
        }}
      >
        Discard
      </Button>
    </span>
  )
}

// ── Notes ───────────────────────────────────────────────────────────────────

function NotesBody({ meeting }: { meeting: Meeting }) {
  const ai = meeting.ai!
  const item = useApproval(meeting, 'notes')
  const confirm = useConfirm()
  const [editing, setEditing] = useState(false)
  const [more, setMore] = useState<'full' | 'source'>()
  const moreId = useId()
  if (item && editing) return <EditCard item={item} />
  const link = (key: 'full' | 'source', label: string) => (
    <Button variant="text" aria-expanded={more === key} aria-controls={moreId} onClick={() => setMore(more === key ? undefined : key)}>
      {label}
    </Button>
  )
  return (
    <div {...HOME} className="flex flex-col pt-3 focus:outline-none">
      <SummaryCards ai={ai} />
      {/* The footer of the notes: the two longer readings, as links. */}
      <div className="flex min-h-8 flex-wrap items-center gap-x-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        {ai.notes.length > 0 && link('full', 'Full notes')}
        {meeting.transcript && link('source', 'What the AI read')}
        {!item && ai.notesApproval && (
          <span className="ml-auto">
            <ApprovalStamp approval={ai.notesApproval} />
          </span>
        )}
      </div>
      <div id={moreId}>
        {more === 'full' && (
          <ul className="text-body motion-fade list-disc pb-3 pl-5">
            {ai.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {more === 'source' && (
          <div className="motion-fade pb-3">
            <SourceNotes meeting={meeting} />
          </div>
        )}
      </div>
      {item && (
        <DecisionBar label="Decide the meeting notes">
          <Button
            data-action="approve"
            keys={`${MOD_KEY}↵`}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            onClick={() => {
              void approveItem(item)
            }}
          >
            Approve
          </Button>
          <Button data-row-edit onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            variant="danger"
            onClick={() =>
              void confirm({ title: 'Discard this draft?', body: 'It leaves the Inbox and will not be saved.', action: 'Discard' }).then((yes) => {
                if (!yes) return
                void discardItem(item)
              })
            }
          >
            Discard
          </Button>
        </DecisionBar>
      )}
    </div>
  )
}

// ── Tasks ───────────────────────────────────────────────────────────────────

function TasksBody({ meeting, student }: { meeting: Meeting; student: Student }) {
  return (
    <ul className="flex flex-col">
      {meeting.ai!.draftTasks.map((t) => (
        <DraftTaskRow key={t.id} meeting={meeting} student={student} draft={t} />
      ))}
    </ul>
  )
}

function DraftTaskRow({ meeting, student, draft }: { meeting: Meeting; student: Student; draft: DraftTask }) {
  const item = useApproval(meeting, 'task', draft.id)
  const started = useStartedPending(Boolean(item))
  const [editing, setEditing] = useState(false)
  return (
    <li {...HOME} className={cx(ROW, draft.review === 'dismissed' && 'opacity-60')}>
      {item && editing ? (
        <EditCard item={item} />
      ) : (
        <>
          <div className="min-w-[12rem] flex-1">
            <p className="text-row">{draft.title}</p>
            {draft.detail && <p className="text-caption text-muted">{draft.detail}</p>}
            {draft.at !== undefined && (
              <p className="text-caption text-muted">
                Said at <TranscriptTime meeting={meeting} student={student} at={draft.at} /> in the transcript
              </p>
            )}
          </div>
          <span className="text-caption w-20 shrink-0 truncate text-muted">{ownerLabel(draft, student)}</span>
          <span className="nums text-caption w-20 shrink-0 text-muted">
            {formatDate(draft.dueDate)}
            {draft.dueDateBasis === 'inferred' && item && <span className="text-warn"> · suggested</span>}
            {draft.dueDateBasis === 'unsaid' && item && <span data-no-date className="text-warn"> · No date said</span>}
          </span>
          {item ? <RowActions item={item} what={draft.title} onEdit={() => setEditing(true)} /> : <Settled here={started} review={draft.review} approval={draft.approval} approvedLabel="Added to tasks" />}
        </>
      )}
    </li>
  )
}

// ── Parent updates ──────────────────────────────────────────────────────────

function ParentsBody({ meeting, student }: { meeting: Meeting; student: Student }) {
  return (
    <ul className="flex flex-col">
      {meeting.ai!.parentUpdates.map((u) => (
        <ParentUpdateRow key={u.id} meeting={meeting} student={student} updateId={u.id} />
      ))}
    </ul>
  )
}

type Shown = 'local' | 'en' | 'both'

/** What a parent will receive, on Paper. It opens in the parent's own language; English and both side by side are one press away. */
function ParentWords({ language, en, local, to }: { language: Language; en: string; local?: string; to: string }) {
  const [shown, setShown] = useState<Shown>('local')
  const hasLocal = language !== 'en' && local !== undefined
  if (!hasLocal) return <Paper to={to}>{en}</Paper>
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-caption text-muted">{to}</p>
        <SegmentedControl
          label="Language"
          value={shown}
          onChange={setShown}
          options={[
            { value: 'local', label: LANGUAGE_NATIVE[language] },
            { value: 'en', label: 'English' },
            { value: 'both', label: 'Both' },
          ]}
        />
      </div>
      <div data-paper className={cx('paper grid max-w-none gap-6', shown === 'both' && 'lg:grid-cols-2')}>
        {shown !== 'en' && (
          <p lang={language} data-received className="text-letter min-w-0 whitespace-pre-wrap break-words text-ink">
            {local}
          </p>
        )}
        {shown !== 'local' && (
          <p lang="en" className={cx('text-letter min-w-0 whitespace-pre-wrap break-words text-ink', shown === 'both' && 'border-t border-paper-edge pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0')}>
            {en}
          </p>
        )}
      </div>
    </div>
  )
}

function ParentUpdateRow({ meeting, student, updateId }: { meeting: Meeting; student: Student; updateId: string }) {
  const toast = useToast()
  const update = meeting.ai!.parentUpdates.find((u) => u.id === updateId)!
  const item = useApproval(meeting, 'parent_update', updateId)
  const started = useStartedPending(Boolean(item))
  const [editing, setEditing] = useState(false)
  const parent = findParent(student, update.parentId)
  if (!parent) return null
  const body = <ParentWords language={parent.language} en={update.bodyEn} local={update.bodyLocal} to={recipientLine(parent)} />
  const copy = (
    <Button
      variant="text"
      onClick={() => {
        void navigator.clipboard?.writeText(update.bodyLocal ?? update.bodyEn)
        toast(`Copied. Paste it into ${CHANNEL_LABEL[parent.channel]} yourself.`)
      }}
    >
      Copy for {CHANNEL_LABEL[parent.channel]}
    </Button>
  )
  const edit = (
    <Button data-row-edit aria-label={`Edit the update to ${parent.name}`} onClick={() => setEditing(true)}>
      Edit
    </Button>
  )
  return (
    <li {...HOME} className={cx('border-b border-line pt-4 last:border-b-0 focus:outline-none', update.review === 'dismissed' && 'opacity-60')}>
      {item && editing ? (
        <EditCard item={item} bar />
      ) : item ? (
        // The card's decision is its bar, under the full text. Its own Edit is replaced by the one that opens the editor.
        // On a channel that is not connected the card's own button is the copy, so a second one is not shown beside it.
        <ApprovalCard item={item} compact hideKind bar className="[&_[data-action=edit]]:hidden" actions={sentByHand(item) ? edit : <>{edit}{copy}</>}>
          {body}
        </ApprovalCard>
      ) : (
        <div className="flex flex-col gap-2 pb-2">
          {body}
          <span className="flex min-h-10 flex-wrap items-center gap-3">
            <Settled here={started} review={update.review} approval={update.approval} approvedLabel={`Sent by ${CHANNEL_LABEL[parent.channel]}`} />
            {copy}
          </span>
        </div>
      )}
    </li>
  )
}

// ── Recap for the student ───────────────────────────────────────────────────

/**
 * Drafts the server wrote by itself from the meeting's transcript: said once,
 * with why messages to the family were left out and "Draft messages too".
 */
function AutoDraftsNote({ meeting }: { meeting: Meeting }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string>()
  const left = meeting.ai?.auto?.familyLeftOut
  const why =
    left === 'old_meeting'
      ? 'Messages to the family were not drafted because this meeting was more than two weeks ago.'
      : left === 'essay_text'
        ? 'A message to the family was left out because it repeated the student’s essay.'
        : undefined
  return (
    <div data-auto-drafts className="text-caption flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 text-muted">
      <span>Drafted from the meeting’s transcript.</span>
      {why && <span>{why}</span>}
      {why && (
        <Button
          variant="text"
          busy={busy}
          onClick={() => {
            setBusy(true)
            setSaid(undefined)
            draftFamilyMessages(meeting.id)
              .catch((error: unknown) => setSaid(error instanceof Error ? error.message : 'The messages were not drafted.'))
              .finally(() => setBusy(false))
          }}
        >
          Draft messages too
        </Button>
      )}
      {said && (
        <span role="alert" className="text-bad">
          {said}
        </span>
      )}
    </div>
  )
}

/**
 * Drafts the counselor made from their notes, on a meeting that also has a
 * ready transcript: "Draft again from the transcript" adds the transcript's
 * follow-ups beside them (transcriptDraftRetry with force). Shown to the
 * firm's counselors only, while recording is on; asked first.
 */
function NotesDraftsNote({ meeting }: { meeting: Meeting }) {
  const transcript = useMeetingTranscript(meeting.id)
  const status = useRecordingStatus()
  const { role } = useViewer()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string>()
  if (!role || !status?.on || transcript?.status !== 'ready') return null
  const again = async () => {
    const yes = await confirm({
      title: 'Draft again from the transcript?',
      body: 'The assistant reads the meeting’s transcript and adds follow-up drafts from it: tasks, notes for the profile, the recap and parent updates where there are none yet. What you already changed or approved stays as it is, and a task you already have is not added twice. Nothing is sent: every new draft waits here for you.',
      action: 'Draft again',
    })
    if (!yes) return
    setBusy(true)
    setSaid(undefined)
    draftAgainFromTranscript(transcript.id)
      .catch((error: unknown) => setSaid(error instanceof Error ? error.message : 'The drafts were not written.'))
      .finally(() => setBusy(false))
  }
  return (
    <div data-notes-drafts className="text-caption flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 text-muted">
      <span>Drafted from your notes.</span>
      <Button variant="text" busy={busy} onClick={() => void again()}>
        Draft again from the transcript
      </Button>
      {said && (
        <span role="alert" className="text-bad">
          {said}
        </span>
      )}
    </div>
  )
}

function RecapBody({ meeting, student }: { meeting: Meeting; student: Student }) {
  const recap = meeting.recap!
  const item = useApproval(meeting, 'recap')
  const [editing, setEditing] = useState(false)
  if (item && editing) return <EditCard item={item} bar />
  const body = (
    // Where the recap goes is said here, once. What the student is sent about it is the line under the Paper.
    <Paper to={item ? `On ${student.firstName}’s page once you approve` : `On ${student.firstName}’s page`}>
      <div className="whitespace-normal">
        <p>{recap.summary}</p>
        {recap.nextSteps.length > 0 && (
          <ol className="mt-2 list-decimal pl-5">
            {recap.nextSteps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        )}
      </div>
      {recap.summaryEn && (
        // The English twin of a recap in the student's language: for the counselor to read, never sent.
        <div data-recap-en className="text-caption mt-3 whitespace-normal border-t border-line pt-2 text-muted">
          <p>In English, for you: {recap.summaryEn}</p>
          {recap.nextStepsEn && recap.nextStepsEn.length > 0 && (
            <ol className="mt-1 list-decimal pl-5">
              {recap.nextStepsEn.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Paper>
  )
  return (
    <div {...HOME} className="pt-4 focus:outline-none">
      {item ? (
        <ApprovalCard
          item={item}
          compact
          hideKind
          bar
          className="[&_[data-action=edit]]:hidden"
          actions={
            <Button data-row-edit aria-label="Edit the recap" onClick={() => setEditing(true)}>
              Edit
            </Button>
          }
        >
          <div className="flex flex-col gap-3">
            {body}
            <StudentNotice meeting={meeting} student={student} />
          </div>
        </ApprovalCard>
      ) : (
        <div className="flex flex-col gap-2 pb-2">
          {body}
          {recap.approval && <ApprovalStamp approval={recap.approval} />}
        </div>
      )}
    </div>
  )
}

/**
 * The one line that is queued to the student when the recap is approved. The
 * recap itself is on their page; this is what arrives. It is built by the
 * function the store queues with (recapNotice), so the two cannot differ.
 */
function StudentNotice({ meeting, student }: { meeting: Meeting; student: Student }) {
  const channel = student.preferredChannel ?? 'text'
  const address = channel === 'email' ? student.email : channel === 'text' ? student.phone : undefined
  const reachable = canDeliver(channel) ? Boolean(address?.trim()) : true
  return (
    <div data-student-notice className="flex flex-col gap-1">
      <p className="text-label text-heading">
        What {student.firstName} is sent
        <span className="text-caption ml-2 font-normal text-muted">{canDeliver(channel) ? CHANNEL_LABEL[channel] : `${CHANNEL_LABEL[channel]}, copied and sent by you`}</span>
      </p>
      {reachable ? (
        <p className="text-body whitespace-pre-wrap break-words text-ink">{recapNotice(student, meeting)}</p>
      ) : (
        <p className="text-body text-warn">
          Nothing: there is no {channel === 'email' ? 'email address' : 'phone number'} on {student.firstName}’s profile.
        </p>
      )}
    </div>
  )
}

// ── Remember ────────────────────────────────────────────────────────────────

/**
 * Personal details the student mentioned, picked out by the AI. Reviewed like
 * profile changes: approve, edit or discard. Only approved ones are saved, and
 * they are used only in texts to the student. How they are used is behind the
 * page's "?".
 */
function RememberBody({ meeting }: { meeting: Meeting }) {
  return (
    <ul className="flex flex-col">
      {(meeting.ai!.personalNotes ?? []).map((note) => (
        <DraftNoteRow key={note.id} meeting={meeting} note={note} />
      ))}
    </ul>
  )
}

function DraftNoteRow({ meeting, note }: { meeting: Meeting; note: DraftPersonalNote }) {
  const item = useApproval(meeting, 'remember', note.id)
  const started = useStartedPending(Boolean(item))
  const [editing, setEditing] = useState(false)
  return (
    <li {...HOME} className={cx(ROW, note.review === 'dismissed' && 'opacity-60')}>
      {item && editing ? (
        <EditCard item={item} />
      ) : (
        <>
          <div className="min-w-[12rem] flex-1">
            <p className="text-row">{note.text}</p>
            <p className="text-caption text-muted">{[note.eventDate ? (note.eventDateApprox ? `Around ${formatDate(note.eventDate)}` : formatDateLong(note.eventDate)) : 'No date', `“${note.evidence}”`].join(' · ')}</p>
          </div>
          {item ? <RowActions item={item} what={note.text} onEdit={() => setEditing(true)} /> : <Settled here={started} review={note.review} approval={note.approval} approvedLabel="Saved" />}
        </>
      )}
    </li>
  )
}

// ── Profile changes ─────────────────────────────────────────────────────────

function ProfileBody({ meeting }: { meeting: Meeting }) {
  return (
    <ul className="flex flex-col">
      {meeting.ai!.profileChanges.map((c) => (
        <ProfileChangeRow key={c.id} meeting={meeting} change={c} />
      ))}
    </ul>
  )
}

function ProfileChangeRow({ meeting, change: c }: { meeting: Meeting; change: ProfileChange }) {
  const item = useApproval(meeting, 'profile', c.id)
  const started = useStartedPending(Boolean(item))
  const [editing, setEditing] = useState(false)
  const [why, setWhy] = useState(false)
  const whyId = useId()
  return (
    <li {...HOME} className={cx(ROW, c.review === 'dismissed' && 'opacity-60')}>
      {item && editing ? (
        <EditCard item={item} />
      ) : (
        <>
          <span className="text-caption w-32 shrink-0 text-muted">{c.label}</span>
          <p className="text-row min-w-[10rem] flex-1">
            <span className="text-muted line-through">{c.from}</span> <span aria-label="changes to">→</span> <span className="text-heading">{c.to}</span>
          </p>
          <Button variant="text" className="text-muted" aria-expanded={why} aria-controls={whyId} onClick={() => setWhy(!why)}>
            Why
          </Button>
          {item ? <RowActions item={item} what={`the change to ${c.label}`} onEdit={() => setEditing(true)} /> : <Settled here={started} review={c.review} approval={c.approval} approvedLabel="Applied" />}
          {why && (
            <p id={whyId} className="text-caption motion-fade basis-full pb-1 text-muted">
              “{c.evidence}”
            </p>
          )}
        </>
      )}
    </li>
  )
}
