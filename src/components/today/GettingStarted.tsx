// "Getting started": what a new firm does first, as five ruled rows. Each row
// is a tick, one line and one button. A tick comes from the firm's own data
// (lib/gettingStarted.ts), never from pressing the button. The list leaves
// Today when every required row is ticked, or when the counselor hides it.

import { Check } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { gettingStartedHidden, hideGettingStarted, type GettingStarted as Steps, type Step } from '../../lib/gettingStarted'
import { useStore } from '../../store/store'
import { Button, LinkButton, Section, cx, useConfirm } from '../ui'

const LINK = 'tap-link text-accent hover:underline'

/** Whether the list is on the page: not finished, and not hidden for this firm on this device. */
export function useGettingStartedShown(steps: Steps): [shown: boolean, hide: () => void] {
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : ''))
  // Read again when the firm changes; set when Hide is pressed.
  const [hiddenFor, setHiddenFor] = useState<string>()
  const hidden = hiddenFor === firmId || gettingStartedHidden(firmId)
  return [
    !steps.finished && !hidden,
    () => {
      hideGettingStarted(firmId)
      setHiddenFor(firmId)
    },
  ]
}

export function GettingStarted({ steps, onHide, onAddStudent, onLogMeeting, offerSample }: { steps: Steps; onHide: () => void; onAddStudent: () => void; onLogMeeting: () => void; /** A firm with no students can try the invented ones. */ offerSample: boolean }) {
  const confirm = useConfirm()
  const hasStudent = steps.steps.some((s) => s.key === 'student' && s.done)
  const done = steps.steps.filter((s) => s.done).length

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
          <Button className={width} disabled title="Add a student first">
            Add parent
          </Button>
        )
      case 'google':
        return (
          <LinkButton className={width} to="/app/settings?section=google">
            Settings
          </LinkButton>
        )
      case 'meeting':
        return (
          <Button className={width} disabled={!hasStudent} title={hasStudent ? undefined : 'Add a student first'} onClick={onLogMeeting}>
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
      count={`${done} of ${steps.steps.length}`}
      className="mb-12"
      action={
        <Button variant="text" onClick={onHide} aria-label="Hide Getting started">
          Hide
        </Button>
      }
    >
      <ol className="-mt-4">
        {steps.steps.map((step) => (
          <li key={step.key} data-step={step.key} data-done={step.done} className="flex min-h-14 items-center gap-3 border-b border-line py-2">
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
              {step.note && <p className="text-caption text-muted">{step.note}</p>}
            </div>
            {button(step)}
          </li>
        ))}
      </ol>
      {offerSample && (
        <p className="text-label mt-4">
          <button type="button" onClick={() => void loadSample()} className={LINK}>
            Or look around with invented students
          </button>
        </p>
      )}
    </Section>
  )
}
