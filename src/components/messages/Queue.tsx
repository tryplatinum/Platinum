// The Queue tab of Messages: the batch work that is not one person's thread.
// This week's texts, with "Draft all" and each text's own row, and reminders:
// what is in its 10 seconds now, and what was sent automatically today.
//
// Nothing is started from here. "Draft all" only writes drafts. A reminder is
// approved in the Inbox or its thread; with "Send reminders automatically" on
// (Settings, Reminders) the app queues the due ones itself when it loads and
// once an hour (services/automaticReminders.ts).

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { kindLabelOf } from '../../lib/conversations'
import { canDeliver } from '../../lib/delivery'
import { weeklyTextRows } from '../../lib/derive'
import { reminderSwitch, type ReminderDraft } from '../../lib/reminders'
import { useData } from '../../store/store'
import { Button, ProgressBar, Section, useToast } from '../ui'
import { WeeklyDone, WeeklyTextRow } from './WeeklyTextRow'
import { draftAllWeekly, useWeeklyDrafting } from './weeklyDrafting'

export function Queue({ queue, onApprove, onReviewWeekly }: { queue: ReminderDraft[]; /** Shows the conversations that hold a draft to approve. */ onApprove: () => void; /** Shows the conversations that hold a weekly text, and opens the first. */ onReviewWeekly: () => void }) {
  const data = useData()
  const toast = useToast()
  const progress = useWeeklyDrafting((s) => s.progress)
  const rows = weeklyTextRows(data)
  const undrafted = rows.filter((r) => !r.draft).length
  const waiting = queue.filter((r) => r.mode === 'needs_approval')
  const automatic = reminderSwitch(data.reminderRules).automatic
  // What is in its 10 seconds, counted down here, and what the switch sent today.
  const [now, setNow] = useState(() => Date.now())
  const holding = data.outbox.filter((m) => m.status === 'queued' && m.kind.startsWith('reminder') && Date.parse(m.sendAfter) > now)
  const counting = holding.length > 0
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [counting])
  const today = new Date(now).toDateString()
  const sentToday = data.outbox.filter((m) => m.trigger === 'automatic' && m.status === 'sent' && new Date(m.sentAt).toDateString() === today)
  const about = (m: (typeof data.outbox)[number]) => [kindLabelOf(m), data.tasks.find((t) => t.id === m.taskId)?.title].filter(Boolean).join(' · ')

  return (
    <div className="flex max-w-[680px] flex-col gap-12">
      <Section
        title="Weekly texts"
        count={rows.length > 0 ? `${rows.length} this week` : undefined}
        action={
          <>
            {(rows.length > 0 || progress) && (
              <Button variant="text" onClick={() => void draftAllWeekly(rows).then(toast)} busy={Boolean(progress)} disabled={undrafted === 0}>
                {progress ? `Drafting ${progress.done} of ${progress.total}` : undrafted ? `Draft all (${undrafted})` : 'All drafted'}
              </Button>
            )}
            {rows.length > 0 && (
              <Button variant="text" onClick={onReviewWeekly}>
                Review one by one
              </Button>
            )}
          </>
        }
      >
        <div className="-mt-4 flex flex-col">
          {rows.length === 0 && <p className="text-row flex min-h-12 items-center border-b border-line py-2 text-muted">None this week. Each student’s weekly text shows here, for you to draft and review.</p>}
          {progress && (
            <div className="flex min-h-10 flex-col justify-center gap-2 border-b border-line py-2">
              <p role="status" className="nums text-caption text-muted">
                Drafted {progress.done} of {progress.total}
                {progress.failed > 0 && `, ${progress.failed} failed`}
              </p>
              <ProgressBar label="Drafting the weekly texts" done={progress.done} total={progress.total} />
            </div>
          )}
          {rows.length > 0 && (
            <ul aria-label="This week’s texts">
              {rows.map((row) => (
                <li key={row.student.id} className="border-b border-line py-4">
                  <WeeklyTextRow row={row} />
                </li>
              ))}
            </ul>
          )}
          <WeeklyDone />
        </div>
      </Section>

      <Section
        title="Reminders"
        action={
          <Link to="/app/settings#reminder-rules" className="text-accent hover:underline">
            Rules
          </Link>
        }
      >
        <ul className="-mt-4" aria-label="Reminders">
          <li className="text-row flex min-h-12 items-center border-b border-line py-2 text-muted">{automatic ? 'Reminders from your rules are sent without asking while Platinum is open.' : 'Reminders are drafted for you. Nothing is sent until you approve it.'}</li>
          {holding.map((m) => (
            <li key={m.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-row break-words">To {m.toName}</span>
                <span className="text-caption break-words text-muted">{about(m)}</span>
              </span>
              <span className="nums text-caption shrink-0 text-muted">
                {canDeliver(m.channel) ? 'Sending in' : 'Undo for'} {Math.max(1, Math.ceil((Date.parse(m.sendAfter) - now) / 1000))}s
              </span>
            </li>
          ))}
          {sentToday.map((m) => (
            <li key={m.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-row break-words">To {m.toName}</span>
                <span className="text-caption break-words text-muted">{about(m)}</span>
              </span>
              <span className="text-caption shrink-0 text-muted">Sent automatically today</span>
            </li>
          ))}
          {waiting.length > 0 && (
            <li className="flex min-h-12 items-center border-b border-line py-2">
              <button type="button" className="nums text-label min-h-8 text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onApprove}>
                {waiting.length} {waiting.length === 1 ? 'needs' : 'need'} approval
              </button>
            </li>
          )}
        </ul>
      </Section>
    </div>
  )
}
