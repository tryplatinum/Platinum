// "Getting started": what a new firm does first, as five ruled rows. Each row
// is a tick, one line and one button. A tick comes from the firm's own data
// (lib/gettingStarted.ts), never from pressing the button. When the last
// required row is ticked the list is shown once more, every row ticked, with
// "You are set up."; after that, or once the counselor hides it, it is gone.

import { Check } from 'lucide-react'
import { Fragment, useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { gettingStartedFinished, gettingStartedHidden, gettingStartedSeen, gettingStartedView, hideGettingStarted, markGettingStartedFinished, markGettingStartedSeen, type GettingStarted as Steps, type GettingStartedView, type Step } from '../../lib/gettingStarted'
import { useStore } from '../../store/store'
import { Button, LinkButton, Section, Skeleton, cx, useConfirm } from '../ui'

const LINK = 'tap-link text-accent hover:underline'

/** What Today draws of the list for this firm on this device, and the press that hides it. */
export function useGettingStartedShown(steps: Steps): [view: GettingStartedView, hide: () => void] {
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : ''))
  // What this device remembered when the page opened. Read once for a firm, so "You are set up." stays while Today is open.
  const was = useMemo(() => ({ hidden: gettingStartedHidden(firmId), seen: gettingStartedSeen(firmId), finished: gettingStartedFinished(firmId) }), [firmId])
  const [hiddenFor, setHiddenFor] = useState<string>()
  // The list was on this page unfinished: finishing it here is then something to say.
  const [seenFor, setSeenFor] = useState<string>()
  const view = gettingStartedView(steps, { hidden: was.hidden || hiddenFor === firmId, seen: was.seen || seenFor === firmId, finished: was.finished })
  if (view === 'steps' && seenFor !== firmId) setSeenFor(firmId)
  useEffect(() => {
    if (view === 'steps') markGettingStartedSeen(firmId)
    if (view === 'done') markGettingStartedFinished(firmId)
  }, [view, firmId])
  return [
    view,
    () => {
      hideGettingStarted(firmId)
      setHiddenFor(firmId)
    },
  ]
}

export function GettingStarted({ steps, done: allDone = false, onHide, onAddStudent, onLogMeeting, offerSample }: { steps: Steps; /** Every required row is ticked: shown once, with "You are set up." */ done?: boolean; onHide: () => void; onAddStudent: () => void; onLogMeeting: () => void; /** A firm with no students can try the invented ones. */ offerSample: boolean }) {
  const confirm = useConfirm()
  const hasStudent = steps.steps.some((s) => s.key === 'student' && s.done)
  const done = steps.steps.filter((s) => s.done).length
  const reasonId = useId()
  // Finished: the rows that were done, with no buttons. An optional row left undone is not listed as if it were.
  const rows = allDone ? steps.steps.filter((s) => s.done) : steps.steps
  // While Google's answer is on its way its row is a grey line in its place, so the list does not jump when it comes.
  const googleAt = steps.waiting && !allDone ? rows.findIndex((s) => s.key === 'meeting') : -1

  const button = (step: Step) => {
    const width = 'w-28 shrink-0 sm:w-32'
    switch (step.key) {
      case 'student':
        return (
          <Button className={width} onClick={onAddStudent}>
            Add student
          </Button>
        )
      case 'parent':
        return steps.parentFor ? (
          <LinkButton className={width} to={`/app/students/${steps.parentFor}?parent=new`}>
            Add parent
          </LinkButton>
        ) : (
          <Button className={width} disabled aria-describedby={`${reasonId}-parent`}>
            Add parent
          </Button>
        )
      case 'google':
        return (
          <LinkButton className={width} to="/app/settings?section=connectors">
            Settings
          </LinkButton>
        )
      case 'meeting':
        return (
          <Button className={width} disabled={!hasStudent} aria-describedby={hasStudent ? undefined : `${reasonId}-meeting`} onClick={onLogMeeting}>
            Log meeting
          </Button>
        )
      case 'approve':
        return (
          <LinkButton className={width} to="/app">
            Inbox
          </LinkButton>
        )
    }
  }

  const loadSample = async () => {
    const yes = await confirm({
      title: 'Look around with invented students',
      body: 'This adds ten invented students with their parents, tasks, meetings and drafts; to remove them, press “Remove them” at the top of Today or Students.',
      action: 'Add invented students',
    })
    if (yes) useStore.getState().loadSample()
  }

  return (
    <Section
      title="Getting started"
      count={allDone || steps.waiting ? undefined : `${done} of ${steps.steps.length}`}
      className="mb-12"
      action={
        <Button variant="text" onClick={onHide} aria-label="Hide Getting started">
          Hide
        </Button>
      }
    >
      <ol className="-mt-4">
        {rows.map((step, at) => (
          <Fragment key={step.key}>
            {at === googleAt && (
              <li aria-hidden data-step="google-waiting" className="flex min-h-14 items-center gap-3 border-b border-line py-2">
                <Skeleton className="h-5 w-5 shrink-0 rounded-full" />
                <Skeleton className="h-3.5 w-44 max-w-[50%]" />
              </li>
            )}
            <li data-step={step.key} data-done={step.done} className="flex min-h-14 items-center gap-3 border-b border-line py-2">
              <span aria-hidden className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border', step.done ? 'border-good bg-good text-surface' : 'border-line-strong')}>
                {step.done && <Check size={12} strokeWidth={2.5} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cx('text-row', step.done && 'text-muted')}>
                  <span className="sr-only">{step.done ? 'Done: ' : 'To do: '}</span>
                  {step.text}
                  {step.key === 'student' && !step.done && (
                    <>
                      ,{' '}
                      <Link to="/app/students/import" className={LINK}>
                        or import a spreadsheet
                      </Link>
                    </>
                  )}
                </p>
                {step.note && !allDone && <p className="text-caption text-muted">{step.note}</p>}
                {step.blocked && !allDone && (
                  <p id={`${reasonId}-${step.key}`} data-blocked className="text-caption text-muted">
                    {step.blocked}
                  </p>
                )}
              </div>
              {!allDone && button(step)}
            </li>
          </Fragment>
        ))}
      </ol>
      {allDone && (
        <p role="status" data-set-up className="text-row mt-4">
          You are set up.
        </p>
      )}
      {offerSample && !allDone && (
        <p className="text-label mt-4">
          <button type="button" onClick={() => void loadSample()} className={LINK}>
            Or look around with invented students
          </button>
        </p>
      )}
    </Section>
  )
}
