// The Queue tab of Messages: the batch work that is not one person's thread.
// This week's texts, with "Draft all" and each text's own row, and the
// reminders a rule has scheduled, with "Send now".
//
// "Draft all" and "Send now" are the old strip's own actions, moved here.
// Neither sends anything by itself: drafting only writes drafts, and the daily
// send queues each reminder through sendMessage like any approved send. How it
// all works is behind the page's "?".

import { Link } from 'react-router-dom'
import { canDeliver } from '../../lib/delivery'
import { weeklyTextRows } from '../../lib/derive'
import type { ReminderDraft } from '../../lib/reminders'
import { useData, useStore } from '../../store/store'
import { Button, ProgressBar, Section, useToast } from '../ui'
import { WeeklyDone, WeeklyTextRow } from './WeeklyTextRow'
import { draftAllWeekly, useWeeklyDrafting } from './weeklyDrafting'

export function Queue({ queue, onApprove, onReviewWeekly }: { queue: ReminderDraft[]; /** Shows the conversations that hold a draft to approve. */ onApprove: () => void; /** Shows the conversations that hold a weekly text, and opens the first. */ onReviewWeekly: () => void }) {
  const data = useData()
  const toast = useToast()
  const sendMessage = useStore((s) => s.sendMessage)
  const progress = useWeeklyDrafting((s) => s.progress)
  const rows = weeklyTextRows(data)
  const undrafted = rows.filter((r) => !r.draft).length
  const waiting = queue.filter((r) => r.mode === 'needs_approval')
  const automatic = queue.filter((r) => r.mode === 'automatic')
  // Only what Platinum can send itself is queued. The rest stays in its thread to be copied.
  const sendable = automatic.filter((r) => canDeliver(r.message.channel))
  const byHand = automatic.length - sendable.length
  const runDailySend = () => {
    sendable.forEach((r) => sendMessage({ ...r.message, trigger: 'automatic' }))
    toast(`${sendable.length} ${sendable.length === 1 ? 'reminder is' : 'reminders are'} queued.${byHand > 0 ? ` ${byHand} ${byHand === 1 ? 'is' : 'are'} left for you to copy and send by hand.` : ''}`)
  }

  return (
    <div className="flex max-w-[680px] flex-col gap-12">
      <Section
        title="Weekly texts"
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
          {/* What there is to do with the whole batch, on a ruled row of its own. */}
          <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-2">
            <p className="nums text-row">{rows.length === 0 ? 'None this week.' : `${rows.length} this week.`}</p>
          </div>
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
        <ul className="-mt-4">
          <li className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
            <span className="flex min-w-0 flex-col">
              <span className="nums text-row">{automatic.length} scheduled</span>
              <span className="text-caption text-muted">Nothing sends on a timer.</span>
            </span>
            {sendable.length > 0 && (
              <Button onClick={runDailySend} aria-label={byHand > 0 ? `Send now, ${sendable.length} of ${automatic.length}` : 'Send now'}>
                Send now
              </Button>
            )}
          </li>
          {waiting.length > 0 && (
            <li className="flex min-h-12 items-center border-b border-line py-2">
              <button type="button" className="nums text-label min-h-8 text-accent hover:underline pointer-coarse:min-h-11" onClick={onApprove}>
                {waiting.length} {waiting.length === 1 ? 'needs' : 'need'} approval
              </button>
            </li>
          )}
        </ul>
      </Section>
    </div>
  )
}
