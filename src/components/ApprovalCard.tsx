// One draft or pending send, with everything needed to decide it: the full
// text, who it goes to, why it was drafted, and Approve, Edit and Discard.
// The Inbox, the assistant panel and the student's own tabs all use this
// card, so a draft reads and is edited the same way wherever it is met.
//
// Words written to someone (a message, a reminder, a report, a recap, notes)
// are set on Paper. A change to the record (a task, a profile change, a
// college, a meeting time) is plain text: what it was and what it becomes.
// In the Inbox's reading pane (`bar`) the buttons sit in a bar that stays at
// the bottom of the pane, with their keys printed on them.

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AddCollegePayload, ApplyTemplatePayload, ScheduleMeetingPayload, TaskChangePayload, englishIsCurrent, slotWords } from '../../shared/agent'
import { Link } from 'react-router-dom'
import { STUDENT_LINK_PLACEHOLDER, STUDENT_LINK_PREVIEW, previewStudentLink } from '../../shared/dispatch'
import { UNDO_SECONDS } from '../../shared/outbox'
import { deciding, rememberSend, useApprovalSends } from '../lib/approvalSends'
import { UPDATED_MESSAGE, reloadPage } from '../lib/updated'
import { messageStatusLabel, sentByHand } from '../lib/delivery'
import { APPROVAL_TYPE_LABEL, findStudent, fullName, type ApprovalItem } from '../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../lib/language'
import { reminderQueue } from '../lib/reminders'
import { setReminderEdit } from '../lib/reminderEdits'
import { copyText, textWithStudentLink } from '../lib/studentLinks'
import { translateProposal } from '../services/agentClient'
import { ProposalNotDecided, useData, useStore } from '../store/store'
import { asOneNotice } from '../lib/notify'
import { formatDate } from '../lib/dates'
import type { AgentProposal, DraftParentUpdate, DraftTask, ID, OwnerType, ProfileChange, ProfilePatch } from '../types'
import { SidesNote } from './Bilingual'
import { approvalKind } from './InboxLine'
import { HoldRing, MOD_KEY, focusPage, useLeaving } from './motion'
import { WeeklyTextSend, WeeklyTextSendNote, weeklyNote, weeklyTextLength, weeklyTextLimit, weeklyTextTooLong } from './WeeklyTextSend'
import { Button, DecisionBar, TypedInput, TypedTextarea, Field, KindIcon, Modal, ModalFooter, Paper, SendLabel, cx, inputBase, inputClass, paperEditClass, textareaClass, useToast } from './ui'

const reasonOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

/** Tall enough to read the whole message while editing it. */
const rowsFor = (text: string) => Math.min(14, Math.max(4, Math.ceil(text.length / 60) + text.split('\n').length - 1))


/** Words written to someone: these are read, and edited, on Paper. Everything else is a change to the record. */
const ON_PAPER: ReadonlySet<ApprovalItem['kind']> = new Set<ApprovalItem['kind']>(['notes', 'parent_update', 'recap', 'report', 'essay', 'weekly_text', 'weekly_parent', 'reminder', 'agent_message', 'agent_parent_update', 'agent_student_reply', 'template_message'])

/** True for a draft that is read on Paper. The Inbox stamps these when they are approved. */
export const isPaperItem = (item: Pick<ApprovalItem, 'kind'>): boolean => ON_PAPER.has(item.kind)

/** A source line that only repeats what the kind's icon already says. */
const SAYS_NOTHING = /^(Drafted as a parent update|Parent update draft|Drafted by the assistant)$/

/**
 * `children` takes the place of the plain preview, for a screen that shows more
 * of the draft. `actions` follow the buttons and `note` is a line under them.
 * `compact` is the size for the assistant panel and for a draft inside another list.
 */
export function ApprovalCard({
  item,
  compact,
  showStudent,
  hideKind,
  className,
  children,
  actions,
  note,
  primary,
  bar,
  keys: printKeys = false,
  onDecide,
  startEditing = false,
}: {
  item: ApprovalItem
  /** Told how the draft was decided, in the same press, for a screen that shows it somewhere else as it leaves. */
  onDecide?: (how: 'approved' | 'copied' | 'discarded' | 'skipped') => void
  /** The one filled button of the view it is in. Everywhere else the decision is a quiet button. */
  primary?: boolean
  /** The Inbox's reading pane: the buttons are a bar that stays at the bottom, with their keys on them, and the pane's own heading says what this is. */
  bar?: boolean
  /** Print the keys that press the buttons: only where the screen listens for them. */
  keys?: boolean
  compact?: boolean
  showStudent?: boolean
  /** The heading around the card already says what it is. */
  hideKind?: boolean
  className?: string
  children?: ReactNode
  actions?: ReactNode
  note?: ReactNode
  /** Opens with its editor showing: for a row that was sent here by its own Edit. */
  startEditing?: boolean
}) {
  const data = useData()
  const toast = useToast()
  const leaving = useLeaving()
  const [editing, setEditing] = useState(startEditing)
  const [discarding, setDiscarding] = useState(false)
  const [skipping, setSkipping] = useState(false)
  const [settled, setSettled] = useState<'approved' | 'discarded' | 'skipped'>()
  const [error, setError] = useState<string>()
  const root = useRef<HTMLDivElement>(null)
  const student = findStudent(data, item.studentId)
  const busy = useApprovalSends((s) => Boolean(item.proposalId && s.deciding[item.proposalId]))

  // Where the card is replaced by its outcome rather than leaving a list, focus stays in that place.
  useLayoutEffect(() => {
    const el = root.current
    return () => {
      if (!el?.contains(document.activeElement)) return
      const home = el.closest<HTMLElement>('[data-focus-home]')
      queueMicrotask(() => {
        if (el.isConnected || (document.activeElement && document.activeElement !== document.body)) return
        if (home?.isConnected) home.focus({ preventScroll: true })
        else focusPage()
      })
    }
  }, [])
  const messageId = useApprovalSends((s) => (item.proposalId ? s.messageOf[item.proposalId] : undefined))
  // A draft whose message is already on its way is not offered for approval again.
  const sending = data.outbox.some((m) => m.id === messageId && m.status !== 'cancelled') ? messageId : undefined
  const weekly = item.kind === 'weekly_text' ? data.weeklyTexts.find((w) => w.id === item.weeklyTextId) : undefined
  const meeting = item.meetingId ? data.meetings.find((m) => m.id === item.meetingId) : undefined
  const profile = item.kind === 'profile' ? meeting?.ai?.profileChanges.find((c) => c.id === item.draftId) : undefined
  // A proposal that is a change to the record, drawn from the proposal itself.
  const proposed = DRAWN_FROM_THE_PROPOSAL.includes(item.kind) && item.proposalId ? data.agentProposals.find((p) => p.id === item.proposalId) : undefined
  const recap = item.kind === 'recap' ? meeting?.recap : undefined
  // Nothing to send or save: the database would refuse it.
  const blank = (!item.preview.trim() && (item.isSend || item.kind === 'remember' || item.kind === 'task')) || Boolean(item.problem)
  // A channel Platinum cannot send on: the counselor copies the text and sends it themselves.
  const byHand = sentByHand(item) && !weekly
  const [copying, setCopying] = useState(false)

  const run = (work: () => void | Promise<void>, outcome: 'approved' | 'discarded', fallback: string) => {
    setError(undefined)
    setSettled(outcome)
    onDecide?.(outcome === 'discarded' ? (weekly ? 'skipped' : 'discarded') : byHand ? 'copied' : 'approved')
    return Promise.resolve()
      .then(work)
      .catch((e: unknown) => {
        setSettled(undefined)
        setError(reasonOf(e, fallback))
        throw e
      })
  }

  const onApprove = (copied = false) => {
    // Decided at once, in the same press: the card only shows it afterwards.
    let work: void | Promise<void>
    try {
      work = approveItem(item)
    } catch (e) {
      setError(reasonOf(e, 'Could not approve.'))
      return
    }
    void run(() => work, 'approved', 'Could not approve.')
      .then(() => {
        // A message that was queued says so itself, with its Undo. Anything else approved leaves the list: that is the sign.
        if (copied && item.channel) toast(`Copied. Paste it into ${CHANNEL_LABEL[item.channel]}${item.toName ? ` to ${item.toName}` : ''}.`)
      })
      .catch(() => undefined)
  }

  /** By hand: nothing is approved or logged unless the text reached the clipboard. */
  const onCopy = async () => {
    setCopying(true)
    setError(undefined)
    try {
      await copyText(textWithStudentLink(item.studentId, item.preview))
    } catch (e) {
      setError(`${reasonOf(e, 'Nothing was copied. Please try again.')} This message is not marked approved.`)
      return
    } finally {
      setCopying(false)
    }
    onApprove(true)
  }

  const onDiscard = () => {
    setDiscarding(false)
    void run(() => discardItem(item), 'discarded', weekly ? 'Could not skip the text.' : 'Could not discard.')
      // Nothing is said: the row leaving is the sign.
      .catch(() => undefined)
  }

  const onSkip = async (mode: 'once' | 'until_on') => {
    if (!item.reminderKey) return
    const draft = reminderQueue(data).find((r) => r.key === item.reminderKey)
    setSkipping(false)
    setError(undefined)
    try {
      setSettled('skipped')
      onDecide?.('skipped')
      await useStore.getState().skipReminder(item.reminderKey, mode, item.studentId, draft?.taskTitle ?? 'task')
    } catch (e) {
      setSettled(undefined)
      setError(reasonOf(e, 'Could not skip the reminder.'))
    }
  }

  const onPaper = isPaperItem(item)
  const to = item.toName ? `To ${item.toName}${item.channel ? ` · ${CHANNEL_LABEL[item.channel]}` : ''}${item.language && item.language !== 'en' ? ` · ${LANGUAGE_LABEL[item.language]}` : ''}` : undefined
  const english = englishOf(data, item)
  const notes = item.kind === 'notes' ? meeting?.ai : undefined
  const fromTheAssistant = item.kind.startsWith('agent_') || item.kind === 'weekly_text' || item.kind === 'weekly_parent' || Boolean(meeting) || item.sourceLine === 'Drafted as a parent report' || item.kind === 'essay'
  const keys = printKeys ? { approve: primary ? `${MOD_KEY}↵` : undefined, edit: 'E' } : undefined

  /** One line each, in amber or red, kept beside the buttons so they are read before anything is approved. */
  const tooLong = Boolean(weekly && weeklyTextTooLong(weekly.body, item.language ?? 'en'))
  const warned = !leaving && Boolean((byHand && item.channel) || item.problem || item.caution || tooLong || error)
  const warnings = warned && (
    <>
      {byHand && item.channel && <span className="text-caption block text-warn">Send by hand in {CHANNEL_LABEL[item.channel]}.</span>}
      {item.problem && (
        <span role="alert" className="text-caption block text-bad">
          {item.problem} It cannot be approved until then.
        </span>
      )}
      {item.caution && <span className="text-caption block text-warn">{item.caution}</span>}
      {tooLong && <span className="text-caption block text-bad">Too long for one text.</span>}
      {error && (
        <span role="alert" className="text-caption block text-bad">
          {error}
          {error === UPDATED_MESSAGE && (
            <>
              {' '}
              <button type="button" className="tap-link text-accent hover:underline" onClick={reloadPage}>
                Reload
              </button>
            </>
          )}
        </span>
      )}
    </>
  )

  const decision = leaving ? (
    <span className={cx('motion-fade text-caption inline-flex min-h-10 items-center', settled === 'approved' || (weekly && !settled) ? 'text-good' : 'text-muted')}>
      {settled === 'approved' || (weekly && !settled) ? (byHand ? 'Copied' : 'Approved') : settled ? (settled === 'skipped' || weekly ? 'Skipped' : 'Discarded') : ''}
    </span>
  ) : sending ? (
    <SendState messageId={sending} />
  ) : weekly ? (
    student && <WeeklyTextSend draft={weekly} student={student} text={weekly.body} primary={primary} keys={keys?.approve} />
  ) : byHand && item.channel ? (
    <Button variant={primary ? 'primary' : 'quiet'} data-action="approve" keys={keys?.approve} onClick={() => void onCopy()} disabled={blank} busy={busy || copying}>
      Copy for {CHANNEL_LABEL[item.channel]}
    </Button>
  ) : (
    <Button variant={primary ? 'primary' : 'quiet'} data-action="approve" keys={keys?.approve} onClick={() => onApprove()} disabled={blank} busy={busy}>
      {item.isSend ? <SendLabel>Approve and send</SendLabel> : 'Approve'}
    </Button>
  )

  const buttons = (
    <>
      {decision}
      {!leaving && (
        <>
          {canEdit(item) && !sending && (
            <Button data-action="edit" keys={editing ? undefined : keys?.edit} onClick={() => setEditing(!editing)} aria-expanded={editing} disabled={busy}>
              {editing ? 'Done' : 'Edit'}
            </Button>
          )}
          {item.kind === 'reminder' && (
            <Button variant="text" className="text-muted" onClick={() => setSkipping(true)}>
              Skip
            </Button>
          )}
          {actions}
          {canDiscard(item) && (
            <Button variant="text" className="text-muted" onClick={() => setDiscarding(true)} disabled={busy}>
              {weekly ? 'Skip' : 'Discard'}
            </Button>
          )}
        </>
      )}
    </>
  )

  const editingNow = editing && !sending && !leaving && Boolean(student)
  const body = children ? (
    children
  ) : editingNow ? (
    onPaper ? (
      <div data-paper className="paper motion-rise max-w-[680px]">
        {to && <p className="text-caption mb-3 text-muted">{to}</p>}
        <EditPanel item={item} onClose={() => setEditing(false)} />
      </div>
    ) : (
      <div className="motion-rise">
        <EditPanel item={item} onClose={() => setEditing(false)} />
      </div>
    )
  ) : proposed ? (
    <ProposedChange proposal={proposed} disabled={Boolean(leaving) || busy} />
  ) : profile ? (
    <div className="text-body">
      <p className="text-row">{profile.label}</p>
      <p>
        <span className="text-muted line-through">{profile.from}</span> <span aria-label="changes to">→</span> <span className="font-semibold">{profile.to}</span>
      </p>
    </div>
  ) : onPaper ? (
    <Paper to={to} ai={fromTheAssistant} className={compact ? '!p-4' : undefined}>
      {notes ? (
        <div className="flex flex-col gap-4">
          {(
            [
              ['Decided', notes.decided],
              ['Progress', notes.progress],
              ['Watch', notes.watch],
            ] as const
          )
            .filter(([, lines]) => lines.length > 0)
            .map(([label, lines]) => (
              <div key={label}>
                <p className="text-label text-heading">{label}</p>
                <ul className="list-disc pl-5">
                  {lines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          {notes.decided.length + notes.progress.length + notes.watch.length === 0 && previewStudentLink(item.preview)}
        </div>
      ) : (
        <>
          {english !== undefined && item.language && <span className="text-caption mb-1 block text-muted">{LANGUAGE_LABEL[item.language]}</span>}
          <span lang={item.language}>{previewStudentLink(item.preview)}</span>
          {/* What the student will see behind the message, so it can all be read before it is approved. */}
          {recap && recap.nextSteps.length > 0 && (
            <ol className="mt-2 list-decimal whitespace-normal pl-5" aria-label="Next steps">
              {recap.nextSteps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          )}
          {english !== undefined && (
            <span lang="en" className="mt-4 block border-t border-paper-edge pt-4">
              <span className="text-caption mb-1 block text-muted">English</span>
              {english}
            </span>
          )}
        </>
      )}
    </Paper>
  ) : (
    <p lang={item.language} className="text-body max-w-prose whitespace-pre-wrap break-words">
      {previewStudentLink(item.preview)}
    </p>
  )

  return (
    <div ref={root} className={cx('flex flex-col', bar ? 'min-h-full flex-1' : 'gap-3', compact && 'w-full', className)} data-settled={leaving ? settled : undefined}>
      <div className={cx('flex min-w-0 flex-col gap-3', bar && 'pb-6')} data-stamp={onPaper ? 'paper' : 'plain'}>
        {(!hideKind || (showStudent && student)) && !bar && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {!hideKind && (
              <span className="text-caption inline-flex items-center gap-2 text-muted">
                <KindIcon kind={approvalKind(item.kind)} name={APPROVAL_TYPE_LABEL[item.kind]} />
                <span aria-hidden>{APPROVAL_TYPE_LABEL[item.kind]}</span>
              </span>
            )}
            {showStudent && student && (
              <Link to={`/app/students/${student.id}`} className="tap-link text-caption text-accent hover:underline">
                {fullName(student)}
              </Link>
            )}
            {to && !onPaper && <span className="text-caption text-muted">{to}</span>}
          </div>
        )}
        {bar && to && !onPaper && <p className="text-caption text-muted">{to}</p>}
        {body}
        {/* The assistant's source line is its reason, which is shown once, below. */}
        {!children && !(compact && item.rationale) && item.sourceLine !== item.rationale && !SAYS_NOTHING.test(item.sourceLine) && <p className="text-caption text-muted">{item.sourceLine}</p>}
        {(item.kind === 'agent_message' || item.kind === 'agent_parent_update') && item.language && item.language !== 'en' && item.proposalId && english === undefined && <ShowInEnglish proposalId={item.proposalId} />}
        {item.rationale && item.kind.startsWith('agent_') && <p className="text-caption text-muted">Why: {item.rationale}</p>}
        {item.sourcesLine && <p className="text-caption text-muted">Sources: {item.sourcesLine}</p>}
        {weekly && student && !leaving && !bar && <WeeklyTextSendNote student={student} />}
        {note && !leaving && !bar && <p className="text-caption text-muted">{note}</p>}
      </div>

      {bar ? (
        // One bar, a line above it. What stands in the way of the usual send is inside it, not on a line over it.
        <DecisionBar
          label="Decide this draft"
          note={
            warned || (!leaving && (note || (weekly && student))) ? (
              <>
                {warnings}
                {!leaving && weekly && student && <span className="block">{weeklyNote(student)}</span>}
                {!leaving && note && <span className="block">{note}</span>}
              </>
            ) : undefined
          }
        >
          <div data-action-bar className="contents">
            {buttons}
          </div>
        </DecisionBar>
      ) : (
        <>
          {warned && <p className="flex flex-col">{warnings}</p>}
          <div className="flex min-h-10 flex-wrap items-center gap-2">{buttons}</div>
        </>
      )}

      {discarding && (
        <Modal title={weekly ? 'Skip this week’s text?' : 'Discard this draft?'} onClose={() => setDiscarding(false)}>
          <p className="text-body">{weekly ? 'It will not be sent this week. You can take it back under “Done this week”.' : 'It leaves the Inbox and will not be sent or saved.'}</p>
          <ModalFooter>
            <Button data-autofocus onClick={() => setDiscarding(false)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={onDiscard}>
              {weekly ? 'Skip this week' : 'Discard'}
            </Button>
          </ModalFooter>
        </Modal>
      )}
      {skipping && (
        <Modal title="Skip this reminder?" onClose={() => setSkipping(false)}>
          <p className="text-body">It leaves the Inbox. You can undo from the toast.</p>
          <ModalFooter>
            <Button onClick={() => setSkipping(false)}>Cancel</Button>
            <Button onClick={() => void onSkip('until_on')}>Skip until turned on</Button>
            <Button variant="primary" onClick={() => void onSkip('once')}>
              Skip this time
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}

/** The English beside a draft written in another language, when the draft keeps one. Shown under it on the same Paper. */
function englishOf(data: ReturnType<typeof useData>, item: ApprovalItem): string | undefined {
  if (!item.language || item.language === 'en') return undefined
  if (item.kind === 'report') {
    const report = data.reports.find((r) => r.id === item.reportId)
    return report?.bodyLocal !== undefined ? report.bodyEn : undefined
  }
  if (item.kind === 'parent_update') {
    const draft = data.meetings.find((m) => m.id === item.meetingId)?.ai?.parentUpdates.find((u) => u.id === item.draftId)
    return draft?.bodyLocal !== undefined ? draft.bodyEn : undefined
  }
  if (item.kind === 'weekly_parent') return data.weeklyTexts.find((w) => w.id === item.weeklyTextId)?.parentCopy?.bodyEn
  if (item.kind === 'reminder') return reminderQueue(data).find((r) => r.key === item.reminderKey)?.message.bodyEn
  if (item.kind === 'agent_message' || item.kind === 'agent_parent_update') {
    // English written for an earlier wording is not shown as if it were this message's.
    const payload = data.agentProposals.find((p) => p.id === item.proposalId)?.payload
    return payload && englishIsCurrent(payload) ? String(payload.bodyEn) : undefined
  }
  return undefined
}

/**
 * Where a message approved on this card stands: counting down with Undo, then
 * Sent or Cancelled. Undo cancels the same queued message the toast would.
 */
export function SendState({ messageId }: { messageId: ID }) {
  const message = useData().outbox.find((m) => m.id === messageId)
  const confirmed = useApprovalSends((s) => Boolean(s.confirmed[messageId]))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string>()
  const [now, setNow] = useState(() => Date.now())
  const left = message?.status === 'queued' ? Math.ceil((Date.parse(message.sendAfter) - now) / 1000) : 0
  const counting = left > 0
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [counting])

  if (!message) return <span className="text-caption text-bad">Not queued. Nothing was sent.</span>
  const byHand = sentByHand({ isSend: true, channel: message.channel })
  if (!counting) return <span className="text-caption text-ink">{message.status === 'queued' && !byHand ? 'Approved. Sending now.' : messageStatusLabel(message, now)}</span>
  return (
    <span className="motion-fade flex flex-wrap items-center gap-x-3 gap-y-1">
      <HoldRing from={message.approvedAt ?? message.sentAt} until={message.sendAfter} className="text-primary" />
      <span className="nums text-caption text-ink">
        {byHand ? 'Copied. Undo for' : 'Sending in'} {left} {left === 1 ? 'second' : 'seconds'}
      </span>
      <Button
        variant="text"
        // The database has to have queued it before it can be cancelled.
        disabled={!confirmed}
        busy={busy}
        onClick={() => {
          setBusy(true)
          setFailed(undefined)
          void useStore
            .getState()
            .cancelQueued(messageId)
            .catch((error: unknown) => setFailed(reasonOf(error, 'Could not undo the message.')))
            .finally(() => setBusy(false))
        }}
      >
        Undo
      </Button>
      {failed && (
        <span role="alert" className="text-caption basis-full text-bad">
          {failed}
        </span>
      )}
    </span>
  )
}

/** "Approve all" for a group, with the confirmation that says how many items and how many messages. */
export function ApproveAll({ items, title = 'Approve all in this group?', ticked = false, primary }: { items: ApprovalItem[]; title?: string; /** The items are ones a counselor ticked, not a whole group: one is enough, and the button says how many. */ ticked?: boolean; /** The one filled button of its view. */ primary?: boolean }) {
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)
  // A weekly text, and a message on a channel that is not connected, are sent by hand: they cannot be approved along with the rest.
  // A draft with a blank still in it cannot be approved at all, alone or with the rest.
  const blocked = items.filter((i) => i.problem).length
  const approvable = items.filter((i) => i.kind !== 'weekly_text' && !sentByHand(i) && !i.problem)
  const left = items.length - approvable.length
  const sends = approvable.filter((i) => i.isSend).length
  // What "Approve 11 of 13" leaves behind, by name.
  const byHand = items.filter((i) => i.kind !== 'weekly_text' && sentByHand(i) && !i.problem).length
  const weeklyLeft = left - byHand - blocked
  const leftLine = [
    byHand > 0 && `${byHand} ${byHand === 1 ? 'is' : 'are'} for WeChat or LINE and ${byHand === 1 ? 'stays' : 'stay'} here for you to copy.`,
    blocked > 0 && `${blocked} ${blocked === 1 ? 'has' : 'have'} a blank still in the text and ${blocked === 1 ? 'stays' : 'stay'} here until it is filled in.`,
    weeklyLeft > 0 && `${weeklyLeft} weekly ${weeklyLeft === 1 ? 'text stays' : 'texts stay'} here for you to send by hand.`,
  ]
    .filter(Boolean)
    .join(' ')
  if (ticked && items.length > 0 && approvable.length === 0) return <span className="text-caption text-muted">{leftLine || 'These cannot be approved together.'}</span>
  if (items.length < (ticked ? 1 : 2) || approvable.length === 0) return null

  const approveAll = async () => {
    setConfirming(false)
    setWorking(true)
    // One press is one countdown with one Undo for every message it queued.
    const results = await asOneNotice(async () => {
      const settled = await Promise.allSettled(approvable.map(async (item) => approveItem(item)))
      await useStore.getState().whenSaved()
      return settled
    })
    setWorking(false)
    const failed = results.filter((r) => r.status === 'rejected')
    // The rows leaving and the one countdown are the sign. Only what did not happen is said.
    const unsaid = [left > 0 && leftLine, failed.length > 0 && `${failed.length} could not be approved. ${reasonOf(failed[0]?.reason, '')}`].filter(Boolean).join(' ').trim()
    if (unsaid) toast(unsaid)
  }

  return (
    <>
      <Button variant={primary ? 'primary' : 'quiet'} onClick={() => setConfirming(true)} busy={working}>
        {left > 0 ? `Approve ${approvable.length} of ${items.length}` : ticked ? `Approve ${approvable.length}` : 'Approve all'}
      </Button>
      {confirming && (
        <Modal title={title} onClose={() => setConfirming(false)}>
          <p className="text-body">
            {approvable.length} {approvable.length === 1 ? 'item' : 'items'}
            {sends > 0 ? `, including ${sends} ${sends === 1 ? 'message' : 'messages'} that will be queued to send. One Undo covers them for ${UNDO_SECONDS} seconds.` : '. No messages will be queued.'}
            {left > 0 && ` ${leftLine}`}
          </p>
          {sends > 0 && (
            // Every message this press sends, whole, with who it goes to: a message's full text is read before it is approved.
            <ol aria-label="What will be sent" data-approve-all-messages className="mt-3 flex max-h-[50vh] flex-col gap-3 overflow-y-auto">
              {approvable
                .filter((i) => i.isSend)
                .map((i) => (
                  <li key={i.key} className="border-t border-line pt-3">
                    <span className="text-caption block text-muted">
                      {i.toName ? `To ${i.toName}` : 'To the student'}
                      {i.channel ? ` · ${CHANNEL_LABEL[i.channel]}` : ''}
                      {i.language && i.language !== 'en' ? ` · ${LANGUAGE_LABEL[i.language]}` : ''}
                    </span>
                    <span className="text-body block whitespace-pre-wrap" lang={i.language}>
                      {previewStudentLink(i.preview)}
                    </span>
                  </li>
                ))}
            </ol>
          )}
          <ModalFooter>
            <Button data-autofocus onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void approveAll()}>
              {sends > 0 ? <SendLabel>Approve and send {approvable.length}</SendLabel> : `Approve ${approvable.length}`}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  )
}

const OWNER_WORD = { student: 'Student', parent: 'Parent', counselor: 'You' } as const

/**
 * What the assistant proposes, drawn from the proposal itself, for the kinds
 * that are a change to the record and not a message: a meeting with times to
 * choose from, a template's dated tasks, a task before and after, a college.
 * The same on the card in the chat and the card in the Inbox. Choosing a time
 * saves the choice on the proposal, so both cards agree and approving
 * schedules that one.
 */
function ProposedChange({ proposal, disabled }: { proposal: AgentProposal; disabled: boolean }) {
  const group = useId()
  if (proposal.kind === 'schedule_meeting') {
    const meeting = ScheduleMeetingPayload.safeParse(proposal.payload)
    if (!meeting.success) return <p className="text-body text-bad">This proposal could not be read. Discard it and ask again.</p>
    const { slots, chosen, title, durationMin, location } = meeting.data
    const at = Math.min(chosen, slots.length - 1)
    return (
      <fieldset className="text-body flex flex-col gap-1" disabled={disabled}>
        <legend className="text-row">
          {title} · {durationMin} minutes{location ? ` · ${location}` : ''}
        </legend>
        {slots.length > 1 && <p className="text-caption text-muted">Approving schedules the chosen time.</p>}
        {slots.map((slot, i) => (
          <label key={`${slot.date}${slot.time}`} className="check-row">
            <input type="radio" name={group} checked={i === at} onChange={() => useStore.getState().updateAgentProposal(proposal.id, { ...proposal.payload, chosen: i })} />
            <span className="min-w-0">
              <span className="font-semibold">{slotWords(slot)}</span>
              {slot.reason && <span className="text-caption block text-muted">{slot.reason}</span>}
            </span>
          </label>
        ))}
      </fieldset>
    )
  }
  if (proposal.kind === 'apply_template') {
    const use = ApplyTemplatePayload.safeParse(proposal.payload)
    if (!use.success) return <p className="text-body text-bad">This proposal could not be read. Discard it and ask again.</p>
    if (use.data.templateKind === 'message') {
      return (
        <p className="text-body max-w-prose">
          Use the message template <span className="font-semibold">“{use.data.templateName}”</span> for the {use.data.to}
          {use.data.dueDate ? `, with ${formatDate(use.data.dueDate)} as the due date it mentions` : ''}. Approving puts its draft in the Inbox. Nothing is sent.
        </p>
      )
    }
    return (
      <div className="text-body">
        <p className="text-row">
          From the plan “{use.data.templateName}”: {use.data.tasks.length} {use.data.tasks.length === 1 ? 'task' : 'tasks'}
          {use.data.anchor ? `, counted back from ${formatDate(use.data.anchor)}` : ''}
        </p>
        <ul className="mt-1 flex flex-col gap-0.5">
          {use.data.tasks.map((task) => (
            <li key={`${task.title}${task.dueDate}`} className="flex flex-wrap justify-between gap-x-4">
              <span className="min-w-0">{task.title}</span>
              <span className="nums text-caption shrink-0 text-muted">
                {OWNER_WORD[task.owner]} · due {formatDate(task.dueDate)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  if (proposal.kind === 'task_change') {
    const change = TaskChangePayload.safeParse(proposal.payload)
    if (!change.success) return <p className="text-body text-bad">This proposal could not be read. Discard it and ask again.</p>
    const { before, patch, markDone } = change.data
    const rows: [label: string, was: string, now: string][] = [
      ['Title', before.title, patch.title ?? before.title],
      ['Due', formatDate(before.dueDate), formatDate(patch.dueDate ?? before.dueDate)],
      ['Owner', OWNER_WORD[before.owner], OWNER_WORD[patch.owner ?? before.owner]],
      ['Status', before.status === 'done' ? 'Done' : 'Open', markDone ? 'Done' : before.status === 'done' ? 'Done' : 'Open'],
    ]
    return (
      <div className="text-body">
        <p className="text-row">{before.title}</p>
        <dl className="mt-1 flex flex-col gap-0.5">
          {rows
            .filter(([, was, now]) => was !== now)
            .map(([label, was, now]) => (
              <div key={label} className="flex flex-wrap gap-x-2">
                <dt className="text-caption w-14 shrink-0 pt-[3px] text-muted">{label}</dt>
                <dd className="min-w-0">
                  <span className="text-muted line-through">{was}</span> <span aria-label="changes to">→</span> <span className="font-semibold">{now}</span>
                </dd>
              </div>
            ))}
        </dl>
      </div>
    )
  }
  const college = AddCollegePayload.safeParse(proposal.payload)
  if (!college.success) return <p className="text-body text-bad">This proposal could not be read. Discard it and ask again.</p>
  return (
    <div className="text-body">
      <p className="text-row">Add {college.data.name} to the college list</p>
      <p className="text-caption text-muted">
        {[college.data.plan && `Plan ${college.data.plan}`, college.data.deadline && `deadline ${formatDate(college.data.deadline)}`].filter(Boolean).join(' · ') || 'No plan or deadline yet'}.
      </p>
    </div>
  )
}

function ShowInEnglish({ proposalId }: { proposalId: string }) {
  const data = useData()
  const proposal = data.agentProposals.find((row) => row.id === proposalId)
  const stored = proposal && englishIsCurrent(proposal.payload) ? String(proposal.payload.bodyEn).trim() : ''
  const [written, setWritten] = useState<{ for: string; english: string }>()
  // English written in this card counts only while the message reads as it did when it was written.
  const english = stored || (written && written.for === String(proposal?.payload.body ?? '') ? written.english : '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string>()
  if (english) return <p className="motion-fade text-letter max-w-prose whitespace-pre-wrap text-muted">{english}</p>
  return (
    <>
      <Button
        className="self-start"
        busy={busy}
        onClick={() => {
          setBusy(true)
          setFailed(undefined)
          void translateProposal(proposalId)
            .then((bodyEn) => {
              const body = String(proposal?.payload.body ?? '')
              setWritten({ for: body, english: bodyEn })
              if (proposal) useStore.getState().updateAgentProposal(proposal.id, { ...proposal.payload, bodyEn, bodyEnOf: body })
            })
            .catch((error: unknown) => setFailed(reasonOf(error, 'Could not show the English.')))
            .finally(() => setBusy(false))
        }}
      >
        {busy ? 'Translating…' : 'Show in English'}
      </Button>
      {failed && (
        <p role="alert" className="text-caption text-bad">
          {failed}
        </p>
      )}
    </>
  )
}

const DRAWN_FROM_THE_PROPOSAL: ApprovalItem['kind'][] = ['agent_schedule_meeting', 'agent_apply_template', 'agent_task_change', 'agent_add_college']

function canEdit(item: ApprovalItem): boolean {
  // A proposed change is taken or left as it is (a meeting's time is chosen on the card itself);
  // anything else, a rule reminder included, can be reworded before it is approved.
  return !DRAWN_FROM_THE_PROPOSAL.includes(item.kind)
}

function canDiscard(item: ApprovalItem): boolean {
  return item.kind !== 'reminder'
}

/** The box every edit form sits in. What is typed is kept as it is typed; Done only closes the box. */
function EditBox({ onClose, children, row }: { onClose: () => void; children: ReactNode; row?: boolean }) {
  return (
    <div className={cx('flex gap-4', row ? 'flex-wrap items-end' : 'flex-col')}>
      {children}
      <Button className="self-start" onClick={onClose}>
        Done
      </Button>
    </div>
  )
}

function EditPanel({ item, onClose }: { item: ApprovalItem; onClose: () => void }) {
  const data = useData()
  const store = useStore.getState()
  const student = findStudent(data, item.studentId)
  const meeting = item.meetingId ? data.meetings.find((m) => m.id === item.meetingId) : undefined
  const local = item.language && item.language !== 'en' ? LANGUAGE_LABEL[item.language] : 'Their language'

  if (item.kind === 'notes' && meeting) {
    const ai = meeting.ai
    if (!ai) return null
    const lines = (xs: string[]) => xs.join('\n')
    const parse = (raw: string) => raw.split('\n').map((s) => s.trim()).filter(Boolean)
    const fields = [
      ['Decided', 'decided', 3],
      ['Progress', 'progress', 3],
      ['Watch', 'watch', 3],
      ['Full notes · private', 'notes', 4],
    ] as const
    return (
      <EditBox onClose={onClose}>
        {fields.map(([label, key, rows]) => (
          <Field key={key} label={label}>
            <TypedTextarea className={textareaClass} rows={rows} value={lines(ai[key])} onChange={(e) => store.updateMeetingNotes(meeting.id, { [key]: parse(e.target.value) })} />
          </Field>
        ))}
      </EditBox>
    )
  }

  if (item.kind === 'profile' && meeting) {
    const change = meeting.ai?.profileChanges.find((c) => c.id === item.draftId)
    if (!change) return null
    return <ProfileChangeEditor meetingId={meeting.id} change={change} onClose={onClose} />
  }

  if (item.kind === 'task' && meeting && item.draftId) {
    const draft = meeting.ai?.draftTasks.find((t) => t.id === item.draftId)
    if (!draft) return null
    const patch = (p: Partial<DraftTask>) => store.updateDraftTask(meeting.id, draft.id, p)
    return (
      <EditBox onClose={onClose} row>
        <Field label="Task" className="min-w-[14rem] flex-1">
          <TypedInput className={inputClass} value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label="Owner">
          <select
            className={inputBase}
            value={draft.owner === 'parent' ? `parent:${draft.ownerParentId}` : draft.owner}
            onChange={(e) => {
              const v = e.target.value
              patch(v.startsWith('parent:') ? { owner: 'parent', ownerParentId: v.slice(7) } : { owner: v as OwnerType, ownerParentId: undefined })
            }}
          >
            <option value="student">{student?.firstName ?? 'Student'}</option>
            {student?.parents.map((p) => (
              <option key={p.id} value={`parent:${p.id}`}>
                {p.name} ({p.relationship})
              </option>
            ))}
            <option value="counselor">You</option>
          </select>
        </Field>
        <Field label="Due date">
          <input className={inputBase} type="date" value={draft.dueDate} onChange={(e) => e.target.value && patch({ dueDate: e.target.value, dueDateBasis: 'stated' })} />
        </Field>
        <Field label="Detail" className="w-full">
          <TypedTextarea className={textareaClass} rows={2} value={draft.detail ?? ''} onChange={(e) => patch({ detail: e.target.value })} />
        </Field>
      </EditBox>
    )
  }

  if (item.kind === 'parent_update' && meeting && item.draftId) {
    const draft = meeting.ai?.parentUpdates.find((u) => u.id === item.draftId)
    if (!draft) return null
    const patch = (p: Partial<DraftParentUpdate>) => store.updateParentUpdate(meeting.id, draft.id, p)
    return (
      <EditBox onClose={onClose}>
        {draft.bodyLocal !== undefined && (
          <Field label={`${local}, as ${item.toName ?? 'the parent'} will receive it`}>
            <TypedTextarea lang={item.language} className={paperEditClass} rows={rowsFor(draft.bodyLocal)} value={draft.bodyLocal} onChange={(e) => patch({ bodyLocal: e.target.value })} />
          </Field>
        )}
        <Field label={draft.bodyLocal === undefined ? 'Message' : 'English, for your records'}>
          <TypedTextarea className={paperEditClass} rows={rowsFor(draft.bodyEn)} value={draft.bodyEn} onChange={(e) => patch({ bodyEn: e.target.value })} />
        </Field>
        {draft.bodyLocal !== undefined && <SidesNote language={item.language ?? 'en'} local={draft.bodyLocal} en={draft.bodyEn} recipient={item.toName} />}
      </EditBox>
    )
  }

  if (item.kind === 'reminder' && item.reminderKey) {
    // A reminder's words are the rule's sentence. A change is kept on this device for this reminder until it is sent or skipped.
    const key = item.reminderKey
    const draft = reminderQueue(data).find((r) => r.key === key)
    if (!draft) return null
    const { body, bodyEn } = draft.message
    const base = draft.ruleBody ?? body
    const baseEn = draft.ruleBody === undefined ? bodyEn : draft.ruleBodyEn
    const keep = (p: { body?: string; bodyEn?: string }) => setReminderEdit(key, { base, baseEn, body: p.body ?? body, bodyEn: bodyEn === undefined ? undefined : (p.bodyEn ?? bodyEn) })
    return (
      <EditBox onClose={onClose}>
        <Field label={bodyEn === undefined ? 'Message' : `${local}, as ${item.toName ?? 'the parent'} will receive it`}>
          <TypedTextarea lang={item.language} className={paperEditClass} rows={rowsFor(body)} value={body} onChange={(e) => keep({ body: e.target.value })} />
        </Field>
        {bodyEn !== undefined && (
          <Field label="English, for your records">
            <TypedTextarea className={paperEditClass} rows={rowsFor(bodyEn)} value={bodyEn} onChange={(e) => keep({ bodyEn: e.target.value })} />
          </Field>
        )}
        {bodyEn !== undefined && <SidesNote language={item.language ?? 'en'} local={body} en={bodyEn} recipient={item.toName} />}
        {draft.ruleBody !== undefined && (
          <p className="text-caption text-muted">
            Changed from the rule’s wording.{' '}
            <button type="button" className="tap-link text-accent hover:underline" onClick={() => setReminderEdit(key, undefined)}>
              Use the rule’s wording
            </button>
          </p>
        )}
      </EditBox>
    )
  }

  if (item.kind === 'recap' && meeting?.recap) {
    const recap = meeting.recap
    return (
      <EditBox onClose={onClose}>
        <Field label="Recap">
          <TypedTextarea className={paperEditClass} rows={4} value={recap.summary} onChange={(e) => store.updateRecap(meeting.id, { summary: e.target.value })} />
        </Field>
        <Field label="Next steps, one per line">
          <TypedTextarea
            className={textareaClass}
            rows={Math.max(3, recap.nextSteps.length + 1)}
            value={recap.nextSteps.join('\n')}
            onChange={(e) => store.updateRecap(meeting.id, { nextSteps: e.target.value.split('\n') })}
            onBlur={() => store.updateRecap(meeting.id, { nextSteps: recap.nextSteps.map((s) => s.trim()).filter(Boolean) })}
          />
        </Field>
      </EditBox>
    )
  }

  if (item.kind === 'remember' && meeting && item.draftId) {
    const note = meeting.ai?.personalNotes?.find((n) => n.id === item.draftId)
    if (!note) return null
    return (
      <EditBox onClose={onClose} row>
        <Field label="Note to self" className="min-w-[14rem] flex-1">
          <TypedInput className={inputClass} maxLength={300} value={note.text} onChange={(e) => store.updateDraftNote(meeting.id, note.id, { text: e.target.value })} />
        </Field>
        <Field label="Date of the event, if there is one">
          <input type="date" className={inputBase} value={note.eventDate ?? ''} onChange={(e) => store.updateDraftNote(meeting.id, note.id, { eventDate: e.target.value || undefined, eventDateApprox: undefined })} />
        </Field>
      </EditBox>
    )
  }

  if (item.kind === 'report' && item.reportId) {
    const report = data.reports.find((r) => r.id === item.reportId)
    if (!report) return null
    return (
      <EditBox onClose={onClose}>
        <Field label="Subject">
          <TypedInput className={inputClass} value={report.subject} onChange={(e) => store.updateReport(report.id, { subject: e.target.value })} />
        </Field>
        {report.bodyLocal !== undefined && (
          <Field label={`${local}, as ${item.toName ?? 'the parent'} will receive it`}>
            <TypedTextarea lang={item.language} className={paperEditClass} rows={rowsFor(report.bodyLocal)} value={report.bodyLocal} onChange={(e) => store.updateReport(report.id, { bodyLocal: e.target.value })} />
          </Field>
        )}
        <Field label={report.bodyLocal === undefined ? 'Message' : 'English, for your records'}>
          <TypedTextarea className={paperEditClass} rows={rowsFor(report.bodyEn)} value={report.bodyEn} onChange={(e) => store.updateReport(report.id, { bodyEn: e.target.value })} />
        </Field>
        {report.bodyLocal !== undefined && <SidesNote language={item.language ?? 'en'} local={report.bodyLocal} en={report.bodyEn} recipient={item.toName} />}
      </EditBox>
    )
  }

  if (item.kind === 'essay' && item.docId) {
    const doc = data.documents.find((d) => d.id === item.docId)
    const feedback = doc?.feedback
    if (!feedback) return null
    const patchPoint = (i: number, fields: { observation?: string; question?: string }) =>
      store.updateEssayFeedback(doc.id, { points: feedback.points.map((p, j) => (j === i ? { ...p, ...fields } : p)) })
    return (
      <EditBox onClose={onClose}>
        <Field label="Overall">
          <TypedTextarea className={paperEditClass} rows={4} value={feedback.overall} onChange={(e) => store.updateEssayFeedback(doc.id, { overall: e.target.value })} />
        </Field>
        <Field label="What works, one per line">
          <TypedTextarea
            className={textareaClass}
            rows={Math.max(2, feedback.strengths.length + 1)}
            value={feedback.strengths.join('\n')}
            onChange={(e) => store.updateEssayFeedback(doc.id, { strengths: e.target.value.split('\n') })}
            onBlur={() => store.updateEssayFeedback(doc.id, { strengths: feedback.strengths.map((s) => s.trim()).filter(Boolean) })}
          />
        </Field>
        {feedback.points.map((p, i) => (
          <fieldset key={i} className="flex flex-col gap-2">
            <legend className="text-caption mb-1 text-muted">
              {p.area}
              {p.location && ` · ${p.location}`}
            </legend>
            <Field label={`Question ${i + 1}`}>
              <TypedTextarea className={textareaClass} rows={2} value={p.question} onChange={(e) => patchPoint(i, { question: e.target.value })} />
            </Field>
            <Field label={`Observation ${i + 1}`}>
              <TypedTextarea className={textareaClass} rows={2} value={p.observation} onChange={(e) => patchPoint(i, { observation: e.target.value })} />
            </Field>
          </fieldset>
        ))}
      </EditBox>
    )
  }

  if (item.kind === 'weekly_text' && item.weeklyTextId) {
    const text = data.weeklyTexts.find((w) => w.id === item.weeklyTextId)
    if (!text) return null
    return (
      <EditBox onClose={onClose}>
        <Field label={`Text to ${student?.firstName ?? 'the student'}`} hint={`${weeklyTextLength(text.body, item.language ?? 'en')} of ${weeklyTextLimit(item.language ?? 'en')}${item.language && item.language !== 'en' ? '' : ' characters'}.`}>
          <TypedTextarea
            className={paperEditClass}
            rows={4}
            value={previewStudentLink(text.body)}
            onChange={(e) => store.updateWeeklyText(text.id, e.target.value.split(STUDENT_LINK_PREVIEW).join(STUDENT_LINK_PLACEHOLDER))}
          />
        </Field>
      </EditBox>
    )
  }

  if (item.kind === 'weekly_parent' && item.weeklyTextId) {
    const text = data.weeklyTexts.find((w) => w.id === item.weeklyTextId)
    const copy = text?.parentCopy
    if (!copy) return null
    return (
      <EditBox onClose={onClose}>
        <Field label={copy.bodyEn === undefined ? 'Message' : `${local}, as ${item.toName ?? 'the parent'} will receive it`}>
          <TypedTextarea lang={copy.language} className={paperEditClass} rows={rowsFor(copy.body)} value={copy.body} onChange={(e) => store.updateWeeklyParentCopy(text.id, { body: e.target.value })} />
        </Field>
        {copy.bodyEn !== undefined && (
          <Field label="English, for your records">
            <TypedTextarea className={paperEditClass} rows={rowsFor(copy.bodyEn)} value={copy.bodyEn} onChange={(e) => store.updateWeeklyParentCopy(text.id, { bodyEn: e.target.value })} />
          </Field>
        )}
        {copy.bodyEn !== undefined && <SidesNote language={copy.language} local={copy.body} en={copy.bodyEn} recipient={item.toName} />}
      </EditBox>
    )
  }

  if (item.kind === 'template_message' && item.messageDraftId) {
    const draft = data.messageDrafts.find((d) => d.id === item.messageDraftId)
    if (!draft) return null
    return (
      <EditBox onClose={onClose}>
        {draft.subject !== undefined && (
          <Field label="Subject">
            <TypedInput className={inputClass} value={draft.subject} onChange={(e) => store.updateMessageDraft(draft.id, { subject: e.target.value })} />
          </Field>
        )}
        <Field label={`Message, as ${item.toName ?? 'they'} will receive it`}>
          <TypedTextarea lang={draft.language} className={paperEditClass} rows={rowsFor(draft.body)} value={draft.body} onChange={(e) => store.updateMessageDraft(draft.id, { body: e.target.value })} />
        </Field>
      </EditBox>
    )
  }

  if (item.proposalId && item.kind.startsWith('agent_')) {
    const proposal = data.agentProposals.find((p) => p.id === item.proposalId)
    if (!proposal) return null
    const payload = proposal.payload
    const save = (next: Record<string, unknown>) => store.updateAgentProposal(proposal.id, next)
    if (item.kind === 'agent_student_reply') {
      return (
        <EditBox onClose={onClose}>
          <Field label="Reply, as it will show in Platinum">
            <TypedTextarea className={paperEditClass} rows={rowsFor(String(payload.body ?? ''))} maxLength={4000} value={String(payload.body ?? '')} onChange={(e) => save({ ...payload, body: e.target.value })} />
          </Field>
        </EditBox>
      )
    }
    if (item.kind === 'agent_message' || item.kind === 'agent_parent_update') {
      return (
        <EditBox onClose={onClose}>
          <Field label={typeof payload.bodyEn === 'string' ? `${local}, as ${item.toName ?? 'they'} will receive it` : 'Message'}>
            <TypedTextarea lang={item.language} className={paperEditClass} rows={rowsFor(String(payload.body ?? ''))} value={String(payload.body ?? '')} onChange={(e) => save({ ...payload, body: e.target.value })} />
          </Field>
          {typeof payload.bodyEn === 'string' && (
            <Field label="English, for your records">
              <TypedTextarea className={paperEditClass} rows={rowsFor(payload.bodyEn)} value={payload.bodyEn} onChange={(e) => save({ ...payload, bodyEn: e.target.value, bodyEnOf: String(payload.body ?? '') })} />
            </Field>
          )}
          {typeof payload.bodyEn === 'string' && <SidesNote language={item.language ?? 'en'} local={String(payload.body ?? '')} en={payload.bodyEn} recipient={item.toName} />}
        </EditBox>
      )
    }
    if (item.kind === 'agent_task') {
      return (
        <EditBox onClose={onClose} row>
          <Field label="Task" className="min-w-[14rem] flex-1">
            <TypedInput className={inputClass} value={String(payload.title ?? '')} onChange={(e) => save({ ...payload, title: e.target.value })} />
          </Field>
          <Field label="Due date">
            <input className={inputBase} type="date" value={String(payload.dueDate ?? '')} onChange={(e) => save({ ...payload, dueDate: e.target.value })} />
          </Field>
          <Field label="Detail" className="w-full">
            <TypedTextarea className={textareaClass} rows={2} value={String(payload.detail ?? '')} onChange={(e) => save({ ...payload, detail: e.target.value })} />
          </Field>
        </EditBox>
      )
    }
    if (item.kind === 'agent_profile_change') {
      return (
        <EditBox onClose={onClose}>
          <Field label={`Proposed value (was ${String(payload.from ?? '')})`}>
            <input
              className={inputClass}
              value={String(payload.to ?? '')}
              onChange={(e) => {
                const to = e.target.value
                const patch = payload.patch as { kind?: string; field?: string; value?: unknown } | undefined
                if (patch?.kind === 'score' && patch.field) {
                  const value = Number(to)
                  if (Number.isFinite(value)) save({ ...payload, to, patch: { ...patch, value } })
                  else save({ ...payload, to })
                } else if (patch?.kind === 'setMajors') {
                  save({ ...payload, to, patch: { kind: 'setMajors', value: to.split(',').map((s) => s.trim()).filter(Boolean) } })
                } else if (patch?.kind === 'addInterest') {
                  save({ ...payload, to, patch: { kind: 'addInterest', value: to.trim() } })
                } else {
                  save({ ...payload, to })
                }
              }}
            />
          </Field>
        </EditBox>
      )
    }
    if (item.kind === 'agent_meeting_times') {
      const slots = Array.isArray(payload.slots) ? (payload.slots as { when: string; reason: string }[]) : []
      return (
        <EditBox onClose={onClose}>
          {slots.map((slot, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-2">
              <Field label={`Time ${i + 1}`}>
                <TypedInput className={inputClass} value={slot.when} onChange={(e) => save({ ...payload, slots: slots.map((s, j) => (j === i ? { ...s, when: e.target.value } : s)) })} />
              </Field>
              <Field label="Why this time">
                <TypedInput className={inputClass} value={slot.reason} onChange={(e) => save({ ...payload, slots: slots.map((s, j) => (j === i ? { ...s, reason: e.target.value } : s)) })} />
              </Field>
            </div>
          ))}
        </EditBox>
      )
    }
  }

  return null
}

/** Proposed-value editor matching ProfileTab field kinds (score, majors, interest, activity). */
function ProfileChangeEditor({ meetingId, change, onClose }: { meetingId: string; change: ProfileChange; onClose: () => void }) {
  const update = useStore((s) => s.updateProfileChange)
  const patch = change.patch

  const save = (next: { to: string; patch: ProfilePatch }) => update(meetingId, change.id, next)

  if (patch.kind === 'score') {
    return (
      <EditBox onClose={onClose} row>
        <Field label={`${change.label} (was ${change.from})`}>
          <input
            className={inputBase}
            inputMode="decimal"
            value={change.to}
            onChange={(e) => {
              const value = Number(e.target.value)
              if (!Number.isFinite(value)) return
              save({ to: e.target.value, patch: { kind: 'score', field: patch.field, value } })
            }}
          />
        </Field>
      </EditBox>
    )
  }

  if (patch.kind === 'setMajors') {
    return (
      <EditBox onClose={onClose}>
        <Field label={`Intended majors (was ${change.from})`}>
          <input
            className={inputClass}
            value={change.to}
            onChange={(e) => {
              const value = e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
              save({ to: e.target.value, patch: { kind: 'setMajors', value } })
            }}
          />
        </Field>
      </EditBox>
    )
  }

  if (patch.kind === 'addInterest') {
    return (
      <EditBox onClose={onClose}>
        <Field label="Interest to add">
          <TypedInput className={inputClass} value={change.to} onChange={(e) => save({ to: e.target.value, patch: { kind: 'addInterest', value: e.target.value.trim() } })} />
        </Field>
      </EditBox>
    )
  }

  // addActivity
  const activity = patch.activity
  return (
    <EditBox onClose={onClose} row>
      <Field label="Activity" className="min-w-[10rem] flex-1">
        <input
          className={inputClass}
          value={activity.name}
          onChange={(e) => {
            const next = { ...activity, name: e.target.value }
            save({ to: `${next.name}${next.role ? ` · ${next.role}` : ''}`, patch: { kind: 'addActivity', activity: next } })
          }}
        />
      </Field>
      <Field label="Role" className="min-w-[8rem] flex-1">
        <input
          className={inputClass}
          value={activity.role}
          onChange={(e) => {
            const next = { ...activity, role: e.target.value }
            save({ to: `${next.name}${next.role ? ` · ${next.role}` : ''}`, patch: { kind: 'addActivity', activity: next } })
          }}
        />
      </Field>
      <Field label="Detail (optional)" className="min-w-[10rem] flex-[2]">
        <input
          className={inputClass}
          value={activity.detail ?? ''}
          onChange={(e) => {
            const next = { ...activity, detail: e.target.value || undefined }
            save({ to: `${next.name}${next.role ? ` · ${next.role}` : ''}`, patch: { kind: 'addActivity', activity: next } })
          }}
        />
      </Field>
    </EditBox>
  )
}

/**
 * Approves an assistant draft through the store, and notes which message it
 * queued. If the message was queued but the decision was not saved, the card
 * still offers Undo for it, and no second approval.
 */
async function approveProposal(id: ID): Promise<void> {
  return deciding(id, async () => {
    const outbox = useStore.getState().data.outbox
    const earlier = useApprovalSends.getState().messageOf[id]
    if (earlier && outbox.some((m) => m.id === earlier && m.status !== 'cancelled')) throw new Error('This message is already queued.')
    try {
      const messageId = await useStore.getState().approveAgentProposal(id)
      if (messageId) rememberSend(id, messageId)
    } catch (error) {
      if (error instanceof ProposalNotDecided) rememberSend(id, error.messageId)
      throw error
    }
  })
}

export function approveItem(item: ApprovalItem): void | Promise<void> {
  const s = useStore.getState()
  const data = s.data
  switch (item.kind) {
    case 'notes':
      if (item.meetingId) s.reviewNotes(item.meetingId, 'approved')
      break
    case 'task':
      if (item.meetingId && item.draftId) s.reviewDraftTask(item.meetingId, item.draftId, 'approved')
      break
    case 'parent_update':
      if (item.meetingId && item.draftId) s.reviewParentUpdate(item.meetingId, item.draftId, 'approved')
      break
    case 'recap':
      if (item.meetingId) s.reviewRecap(item.meetingId, 'approved')
      break
    case 'profile':
      if (item.meetingId && item.draftId) s.reviewProfileChange(item.meetingId, item.draftId, 'approved')
      break
    case 'remember':
      if (item.meetingId && item.draftId) s.reviewDraftNote(item.meetingId, item.draftId, 'approved')
      break
    case 'report':
      if (item.reportId) s.approveReport(item.reportId)
      break
    case 'essay':
      if (item.docId) s.reviewEssayFeedback(item.docId, 'approved')
      break
    case 'weekly_text':
      // Sent by hand with Copy or Open in Messages (WeeklyTextSend), never from here.
      break
    case 'weekly_parent':
      if (item.weeklyTextId) s.sendWeeklyParentCopy(item.weeklyTextId)
      break
    case 'reminder': {
      const draft = reminderQueue(data).find((r) => r.key === item.reminderKey)
      if (draft) s.sendMessage({ ...draft.message, trigger: 'approved' })
      break
    }
    case 'template_message':
      // Throws when a blank is still in the text; otherwise queues through sendMessage like any approved send.
      if (item.messageDraftId) s.approveMessageDraft(item.messageDraftId)
      break
    case 'agent_message':
    case 'agent_parent_update':
    case 'agent_task':
    case 'agent_profile_change':
    case 'agent_meeting_times':
    case 'agent_schedule_meeting':
    case 'agent_apply_template':
    case 'agent_task_change':
    case 'agent_add_college':
    case 'agent_student_reply':
      if (item.proposalId) return approveProposal(item.proposalId)
      break
  }
}

export function discardItem(item: ApprovalItem): void | Promise<void> {
  const s = useStore.getState()
  switch (item.kind) {
    case 'notes':
      if (item.meetingId) s.reviewNotes(item.meetingId, 'dismissed')
      break
    case 'task':
      if (item.meetingId && item.draftId) s.reviewDraftTask(item.meetingId, item.draftId, 'dismissed')
      break
    case 'parent_update':
      if (item.meetingId && item.draftId) s.reviewParentUpdate(item.meetingId, item.draftId, 'dismissed')
      break
    case 'recap':
      if (item.meetingId) s.reviewRecap(item.meetingId, 'dismissed')
      break
    case 'profile':
      if (item.meetingId && item.draftId) s.reviewProfileChange(item.meetingId, item.draftId, 'dismissed')
      break
    case 'remember':
      if (item.meetingId && item.draftId) s.reviewDraftNote(item.meetingId, item.draftId, 'dismissed')
      break
    case 'report':
      if (item.reportId) s.discardReport(item.reportId)
      break
    case 'essay':
      if (item.docId) s.reviewEssayFeedback(item.docId, 'dismissed')
      break
    case 'weekly_text': {
      const text = s.data.weeklyTexts.find((w) => w.id === item.weeklyTextId)
      if (text) s.skipWeeklyText(text.studentId, text.weekStart)
      break
    }
    case 'weekly_parent': {
      const text = s.data.weeklyTexts.find((w) => w.id === item.weeklyTextId)
      if (text) s.setWeeklyParentCopy(text.studentId, text.weekStart, undefined)
      break
    }
    case 'reminder':
      break
    case 'template_message':
      if (item.messageDraftId) s.discardMessageDraft(item.messageDraftId)
      break
    case 'agent_message':
    case 'agent_parent_update':
    case 'agent_task':
    case 'agent_profile_change':
    case 'agent_meeting_times':
    case 'agent_schedule_meeting':
    case 'agent_apply_template':
    case 'agent_task_change':
    case 'agent_add_college':
    case 'agent_student_reply':
      if (item.proposalId) {
        const id = item.proposalId
        return deciding(id, () => s.discardAgentProposal(id))
      }
      break
  }
}
