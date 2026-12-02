// Review of everything the AI drafted from one meeting, as one document: a
// heading for each part, then the words on Paper (notes, parent update, recap)
// or plain rows (tasks, things to remember, profile changes). Each item is
// approved, edited or discarded on the same card the Inbox uses; a part's
// "Approve" approves what is left in it and becomes a green check. Approved
// items flow into the real task list, the profile, the parent reports and the
// student's recap; until then nothing leaves this panel.

import { type ReactNode, useState } from 'react'
import { formatDate, formatDateLong } from '../../lib/dates'
import { findParent, meetingApprovals, ownerLabel, pendingInMeeting, reviewSections, type ApprovalItem, type ReviewSection } from '../../lib/derive'
import { CHANNEL_LABEL } from '../../lib/language'
import { draftMeeting } from '../../services/workflows'
import { useData, useStore } from '../../store/store'
import type { Approval, DraftPersonalNote, DraftTask, Meeting, ProfileChange, Review, Student } from '../../types'
import { sentByHand } from '../../lib/delivery'
import { ApprovalCard, approveItem } from '../ApprovalCard'
import { Bilingual, recipientLine } from '../Bilingual'
import { AiErrorNote, AiTag, ApprovalStamp, Button, Disclosure, Empty, Paper, PlaceholderNote, ReviewTag, SendLabel, Thinking, cx, useAi, useToast } from '../ui'

export function MeetingReview({ meeting, student }: { meeting: Meeting; student: Student }) {
  const approveAll = useStore((s) => s.approveAllInMeeting)
  const toast = useToast()
  const data = useData()
  const { busy, error, run } = useAi()
  const sections = reviewSections(meeting)
  const settled = sections.filter((s) => s.pending === 0).length
  const pending = pendingInMeeting(meeting)
  const ai = meeting.ai
  /** Parent updates and the recap are queued as messages when they are approved. */
  const waiting = meetingApprovals(data, meeting)
  // A message on a channel that is not connected is copied and sent by hand, so it is left out of "everything".
  const byHand = waiting.filter(sentByHand)
  const sends = waiting.filter((i) => i.isSend && !sentByHand(i)).length
  const section = (key: ReviewSection['key']) => sections.find((s) => s.key === key)
  // Redrafting replaces every draft, so it is offered only while none has been reviewed.
  const untouched = Boolean(ai) && sections.every((s) => s.pending === s.total)

  if (!ai && !meeting.recap) {
    return (
      <div className="flex flex-col items-start gap-4">
        {meeting.transcript ? (
          <>
            <p className="text-body text-muted">Notes saved. No drafts yet.</p>
            <SourceNotes meeting={meeting} />
            <AiErrorNote message={error} />
            {busy ? (
              <Thinking label="Reading the notes…" />
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => run(() => draftMeeting(meeting.id, 'full'))}>Draft follow-ups</Button>
                <Button onClick={() => run(() => draftMeeting(meeting.id, 'tasks'))}>Tasks only</Button>
              </div>
            )}
          </>
        ) : (
          <Empty title="Logged without notes." />
        )}
      </div>
    )
  }

  return (
    <div data-review className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="nums text-caption flex items-center gap-2 text-muted">
          {settled} of {sections.length} approved
          {ai && pending > 0 && <AiTag source={ai.source} />}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {waiting.length > byHand.length && (
            <Button
              onClick={() => {
                if (byHand.length === 0) approveAll(meeting.id)
                else for (const item of waiting) if (!sentByHand(item)) void approveItem(item)
                toast(
                  [
                    byHand.length === 0 ? 'Approved everything from this meeting.' : 'Approved the rest from this meeting.',
                    sends > 0 && `${sends} ${sends === 1 ? 'message is' : 'messages are'} queued.`,
                    byHand.length > 0 && `${byHand.length} ${byHand.length === 1 ? 'is' : 'are'} left for you to copy and send by hand.`,
                  ]
                    .filter(Boolean)
                    .join(' '),
                )
              }}
            >
              {sends > 0 ? <SendLabel>Approve and send the rest</SendLabel> : 'Approve the rest'}
            </Button>
          )}
          {untouched && meeting.transcript && (
            <Button variant="text" onClick={() => run(() => draftMeeting(meeting.id, 'full'))} busy={busy}>
              Redraft
            </Button>
          )}
        </div>
      </div>

      <PlaceholderNote source={ai?.source} />
      <AiErrorNote message={error} />
      {busy && <Thinking label="Reading the notes…" />}

      {ai && <NotesSection meeting={meeting} />}
      {ai && section('tasks') && <TasksSection meeting={meeting} student={student} />}
      {ai && section('parents') && <ParentsSection meeting={meeting} student={student} />}
      {meeting.recap && <RecapSection meeting={meeting} student={student} />}
      {ai && section('remember') && <RememberSection meeting={meeting} />}
      {ai && section('profile') && <ProfileSection meeting={meeting} />}
    </div>
  )
}

// ── Shared bits ─────────────────────────────────────────────────────────────

/**
 * One part of the review: a label heading, and at its right edge "Approve"
 * for what is still waiting in it, or how it was decided.
 */
function Part({ k, title, items, review, approval, approvedLabel, children }: { k: ReviewSection['key']; title: string; /** What still waits in this part, as the Inbox's items. */ items: (ApprovalItem | undefined)[]; review: Review; approval?: Approval; approvedLabel?: string; children: ReactNode }) {
  // Something copied and sent by hand is approved on its own card, where the copy is.
  const waiting = items.filter((i): i is ApprovalItem => Boolean(i) && !sentByHand(i!))
  return (
    <section data-part={k} className="flex flex-col gap-3">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4">
        <h3 className="text-label font-sans text-heading">{title}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {waiting.length > 0 ? (
            <Button variant="text" aria-label={`Approve ${title.toLowerCase()}`} onClick={() => waiting.forEach((i) => void approveItem(i))}>
              {waiting.length > 1 ? `Approve ${waiting.length}` : 'Approve'}
            </Button>
          ) : (
            <SectionState review={review} approval={approval} approvedLabel={approvedLabel} />
          )}
        </div>
      </div>
      {children}
    </section>
  )
}

function SectionState({ review, approval, approvedLabel }: { review: Review; approval?: Approval; approvedLabel?: string }) {
  return (
    <>
      <ApprovalStamp approval={approval} />
      <ReviewTag review={review} approvedLabel={approvedLabel} />
    </>
  )
}

/** The worst state among a list of drafts: pending if any is pending. */
const groupReview = (items: { review: Review }[]): Review =>
  items.some((i) => i.review === 'pending') ? 'pending' : items.some((i) => i.review === 'approved') ? 'approved' : 'dismissed'

function SourceNotes({ meeting }: { meeting: Meeting }) {
  if (!meeting.transcript) return null
  return (
    <Disclosure label="What the AI read" className="w-full">
      <p className="text-caption whitespace-pre-wrap break-words pb-2 text-muted">{meeting.transcript}</p>
    </Disclosure>
  )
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
      <div className="flex flex-col gap-4 whitespace-normal">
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

/** What was decided, and by whom, once a draft is no longer waiting. Fades in when it was decided on this screen. */
function Settled({ here, review, approval, approvedLabel }: { here: boolean; review: Review; approval?: Approval; approvedLabel?: string }) {
  return (
    <span className={cx('flex min-h-8 flex-wrap items-center gap-2', here && 'motion-fade')}>
      <SectionState review={review} approval={approval} approvedLabel={approvedLabel} />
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
const ROW = 'border-b border-line py-3 focus:outline-none'

/** The approval for one draft of a meeting, or undefined once it is decided. */
function useApproval(meeting: Meeting, kind: ApprovalItem['kind'], draftId?: string): ApprovalItem | undefined {
  const data = useData()
  return meetingApprovals(data, meeting).find((i) => i.kind === kind && i.draftId === draftId)
}

// ── Notes ───────────────────────────────────────────────────────────────────

function NotesSection({ meeting }: { meeting: Meeting }) {
  const ai = meeting.ai!
  const item = useApproval(meeting, 'notes')
  const summary = (
    <>
      <SummaryCards ai={ai} />
      {ai.notes.length > 0 && (
        <Disclosure label="Full notes">
          <ul className="text-body list-disc pb-2 pl-5">
            {ai.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </Disclosure>
      )}
      <SourceNotes meeting={meeting} />
    </>
  )
  return (
    <Part k="notes" title="Meeting notes" items={[item]} review={ai.notesReview} approval={ai.notesApproval}>
      <div {...HOME} className="focus:outline-none">
        {item ? (
          <ApprovalCard item={item} compact hideKind note="Private. Never sent.">
            {summary}
          </ApprovalCard>
        ) : (
          summary
        )}
      </div>
    </Part>
  )
}

// ── Tasks ───────────────────────────────────────────────────────────────────

function TasksSection({ meeting, student }: { meeting: Meeting; student: Student }) {
  const data = useData()
  const tasks = meeting.ai!.draftTasks
  const items = meetingApprovals(data, meeting).filter((i) => i.kind === 'task')
  return (
    <Part k="tasks" title="Tasks" items={items} review={groupReview(tasks)} approvedLabel="Added to tasks">
      <ul className="flex flex-col border-t border-line">
        {tasks.map((t) => (
          <DraftTaskRow key={t.id} meeting={meeting} student={student} draft={t} />
        ))}
      </ul>
    </Part>
  )
}

function DraftTaskRow({ meeting, student, draft }: { meeting: Meeting; student: Student; draft: DraftTask }) {
  const item = useApproval(meeting, 'task', draft.id)
  const started = useStartedPending(Boolean(item))
  const body = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div className="min-w-[14rem] flex-1">
        <p className="text-row">{draft.title}</p>
        <p className="text-caption text-muted">{[ownerLabel(draft, student), draft.detail].filter(Boolean).join(' · ')}</p>
      </div>
      <span className="nums text-caption text-muted">
        {formatDate(draft.dueDate)}
        {draft.dueDateBasis === 'inferred' && item && <span className="text-warn"> · suggested</span>}
      </span>
    </div>
  )
  return (
    <li {...HOME} className={cx(ROW, draft.review === 'dismissed' && 'opacity-60')}>
      {item ? (
        <ApprovalCard item={item} compact hideKind>
          {body}
        </ApprovalCard>
      ) : (
        <>
          {body}
          <Settled here={started} review={draft.review} approval={draft.approval} approvedLabel="Added to tasks" />
        </>
      )}
    </li>
  )
}

// ── Parent updates ──────────────────────────────────────────────────────────

function ParentsSection({ meeting, student }: { meeting: Meeting; student: Student }) {
  const data = useData()
  const updates = meeting.ai!.parentUpdates
  const items = meetingApprovals(data, meeting).filter((i) => i.kind === 'parent_update')
  return (
    <Part k="parents" title={updates.length > 1 ? 'Parent updates' : 'Parent update'} items={items} review={groupReview(updates)} approvedLabel="Sent">
      <ul className="flex flex-col gap-4">
        {updates.map((u) => (
          <ParentUpdateRow key={u.id} meeting={meeting} student={student} updateId={u.id} />
        ))}
      </ul>
    </Part>
  )
}

function ParentUpdateRow({ meeting, student, updateId }: { meeting: Meeting; student: Student; updateId: string }) {
  const toast = useToast()
  const update = meeting.ai!.parentUpdates.find((u) => u.id === updateId)!
  const item = useApproval(meeting, 'parent_update', updateId)
  const started = useStartedPending(Boolean(item))
  const parent = findParent(student, update.parentId)
  if (!parent) return null
  // Bilingual puts the words on Paper itself: both languages on one sheet.
  const body = (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-muted">{recipientLine(parent)}</p>
      <Bilingual language={parent.language} en={update.bodyEn} local={update.bodyLocal} recipient={parent.name} />
    </div>
  )
  const copy = (
    <Button
      onClick={() => {
        void navigator.clipboard?.writeText(update.bodyLocal ?? update.bodyEn)
        toast(`Copied. Paste it into ${CHANNEL_LABEL[parent.channel]} yourself.`)
      }}
    >
      Copy for {CHANNEL_LABEL[parent.channel]}
    </Button>
  )
  return (
    <li {...HOME} className={cx('focus:outline-none', update.review === 'dismissed' && 'opacity-60')}>
      {item ? (
        // On a channel that is not connected the card's own button is the copy, so a second one is not shown beside it.
        <ApprovalCard item={item} compact hideKind actions={sentByHand(item) ? undefined : copy}>
          {body}
        </ApprovalCard>
      ) : (
        <div className="flex flex-col gap-3">
          {body}
          <span className="flex flex-wrap items-center gap-2">
            <Settled here={started} review={update.review} approval={update.approval} approvedLabel={`Sent by ${CHANNEL_LABEL[parent.channel]}`} />
            {copy}
          </span>
        </div>
      )}
    </li>
  )
}

// ── Recap for the student ───────────────────────────────────────────────────

function RecapSection({ meeting, student }: { meeting: Meeting; student: Student }) {
  const recap = meeting.recap!
  const item = useApproval(meeting, 'recap')
  const body = (
    <Paper to={`To ${student.firstName}`} ai={Boolean(item)}>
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
    </Paper>
  )
  return (
    <Part k="recap" title={`Recap for ${student.firstName}`} items={[item]} review={recap.review} approval={recap.approval} approvedLabel={`Shared with ${student.firstName}`}>
      <div {...HOME} className="focus:outline-none">
        {item ? (
          <ApprovalCard item={item} compact hideKind note={`${student.firstName} sees it after you approve.`}>
            {body}
          </ApprovalCard>
        ) : (
          body
        )}
      </div>
    </Part>
  )
}

// ── Remember ────────────────────────────────────────────────────────────────

/**
 * Personal details the student mentioned, picked out by the AI. Reviewed like
 * profile changes: approve, edit or discard. Only approved ones are saved, and
 * they are used only in texts to the student. How they are used is behind the
 * page's "?".
 */
function RememberSection({ meeting }: { meeting: Meeting }) {
  const data = useData()
  const notes = meeting.ai!.personalNotes ?? []
  const items = meetingApprovals(data, meeting).filter((i) => i.kind === 'remember')
  return (
    <Part k="remember" title="Remember" items={items} review={groupReview(notes)} approvedLabel="Saved">
      <ul className="flex flex-col border-t border-line">
        {notes.map((note) => (
          <DraftNoteRow key={note.id} meeting={meeting} note={note} />
        ))}
      </ul>
    </Part>
  )
}

function DraftNoteRow({ meeting, note }: { meeting: Meeting; note: DraftPersonalNote }) {
  const item = useApproval(meeting, 'remember', note.id)
  const started = useStartedPending(Boolean(item))
  const body = (
    <div>
      <p className="text-body">{note.text}</p>
      <p className="text-caption text-muted">
        {[note.eventDate ? (note.eventDateApprox ? `Around ${formatDate(note.eventDate)}` : formatDateLong(note.eventDate)) : 'No date', `“${note.evidence}”`].join(' · ')}
      </p>
    </div>
  )
  return (
    <li {...HOME} className={cx(ROW, note.review === 'dismissed' && 'opacity-60')}>
      {item ? (
        <ApprovalCard item={item} compact hideKind>
          {body}
        </ApprovalCard>
      ) : (
        <>
          {body}
          <Settled here={started} review={note.review} approval={note.approval} approvedLabel="Saved" />
        </>
      )}
    </li>
  )
}

// ── Profile changes ─────────────────────────────────────────────────────────

function ProfileSection({ meeting }: { meeting: Meeting }) {
  const data = useData()
  const changes = meeting.ai!.profileChanges
  const items = meetingApprovals(data, meeting).filter((i) => i.kind === 'profile')
  return (
    <Part k="profile" title="Profile changes" items={items} review={groupReview(changes)} approvedLabel="Applied">
      <ul className="flex flex-col border-t border-line">
        {changes.map((c) => (
          <ProfileChangeRow key={c.id} meeting={meeting} change={c} />
        ))}
      </ul>
    </Part>
  )
}

function ProfileChangeRow({ meeting, change: c }: { meeting: Meeting; change: ProfileChange }) {
  const item = useApproval(meeting, 'profile', c.id)
  const started = useStartedPending(Boolean(item))
  const body = (
    <div className="min-w-0">
      <p className="text-caption text-muted">{c.label}</p>
      <p className="text-body">
        <span className="text-muted line-through">{c.from}</span> <span aria-label="changes to">→</span> <span className="text-heading">{c.to}</span>
      </p>
      <p className="text-caption text-muted">“{c.evidence}”</p>
    </div>
  )
  return (
    <li {...HOME} className={cx(ROW, c.review === 'dismissed' && 'opacity-60')}>
      {item ? (
        <ApprovalCard item={item} compact hideKind>
          {body}
        </ApprovalCard>
      ) : (
        <>
          {body}
          <Settled here={started} review={c.review} approval={c.approval} approvedLabel="Applied" />
        </>
      )}
    </li>
  )
}
