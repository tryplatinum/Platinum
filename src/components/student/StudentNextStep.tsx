// What a student sees of an essay's plan outside the plan page. On a phone,
// the `Next step` tab as designed: the step with `Open the essay` and
// `I finished this step`, how many plan points are in the draft, the summary
// and `Open the plan`. On a laptop the rail's Plan tab is the shared layout
// (components/essays/workspace/PlanTab.tsx) with a student's props.
//
// Nothing here starts a model call: finishing a step and opening the plan are
// the student's own, and the built plan is read as the counselor's side left it.

import { useState } from 'react'
import type { StudentPlan } from '../../../shared/studentApi'
import { cleanText } from '../../../shared/essayWorkspace'
import { monthDay } from '../../lib/essayProgress'
import { studentAction } from '../../services/studentPlatform'
import { PlanTab } from '../essays/workspace/PlanTab'
import { Button } from '../ui'

export const stepCaption = (step: NonNullable<StudentPlan['step']>, counselor: string): string => `${step.mine ? 'Your turn' : `${counselor.charAt(0).toUpperCase()}${counselor.slice(1)}’s turn`}${step.due ? ` · due ${monthDay(step.due)}` : ''}`

/** Marks the student's own step finished and answers the plan as it then stands. */
export function useFinishStep(token: string | undefined, essayId: string, onPlan: (plan: StudentPlan) => void) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const finish = () => {
    if (busy) return
    setBusy(true)
    setProblem(undefined)
    studentAction(token, { action: 'step_done', essayId })
      .then(onPlan)
      .catch((e: unknown) => setProblem(e instanceof Error && e.message ? e.message : 'That could not be saved. Try again in a moment.'))
      .finally(() => setBusy(false))
  }
  return { busy, problem, finish }
}

/** The phone's `Next step` tab. */
export function StudentNextStep({ plan, counselor, daysLeft, busy, problem, onOpenEssay, onOpenPlan, onFinish }: { plan: StudentPlan | undefined; /** "Ms. Alvarez", or "your counselor". */ counselor: string; /** "26 days left". */ daysLeft?: string; busy?: boolean; problem?: string; onOpenEssay: () => void; onOpenPlan: () => void; onFinish: () => void }) {
  const tracked = (plan?.points ?? []).filter((p) => p.state === 'tracked')
  const done = tracked.filter((p) => p.inDraft).length
  const page = plan ? cleanText(plan.page).trim() : ''
  const step = plan?.step
  return (
    <div data-student-step className="text-label flex flex-1 flex-col gap-4 p-5 font-normal">
      {problem && (
        <p role="alert" className="text-caption text-warn">
          {problem}
        </p>
      )}
      <div className="flex flex-col gap-3 rounded-modal border border-line bg-surface p-5">
        {step ? (
          <>
            <p className="text-caption font-semibold text-warn">{stepCaption(step, counselor)}</p>
            <p className="text-section text-heading">{step.what}</p>
          </>
        ) : (
          <>
            <p className="text-caption font-semibold text-muted">No step set</p>
            <p className="text-muted">When {counselor} sets your next step for this essay, it shows here.</p>
          </>
        )}
        <Button variant="primary" className="h-12" onClick={onOpenEssay}>
          Open the essay
        </Button>
        {step?.mine && (
          <Button className="h-12" disabled={busy} onClick={onFinish}>
            I finished this step
          </Button>
        )}
      </div>
      {tracked.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-caption flex justify-between text-muted">
            <span>
              {done} of {tracked.length} plan points in your draft
            </span>
            {daysLeft && <span>{daysLeft}</span>}
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div className="h-2 rounded-full bg-good" style={{ width: `${Math.round((done / tracked.length) * 100)}%` }} />
          </div>
        </div>
      )}
      <p className="text-caption pt-2 text-muted">The plan</p>
      <div className="rounded-card border border-line bg-surface px-4 py-3.5 text-ink">
        {plan?.summary ? <p>{plan.summary}</p> : <p className="text-muted">{page ? 'You and your counselor write what this essay will say on the plan page.' : 'There is no plan for this essay yet. You can start it.'}</p>}
        {tracked.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1">
            {tracked.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3">
                <span>{p.text}</span>
                <span className={`text-caption shrink-0 ${p.inDraft ? 'text-good' : 'text-muted'}`}>{p.inDraft ? 'In the draft' : 'Not yet'}</span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="mt-2 flex min-h-11 items-center text-accent" onClick={onOpenPlan}>
          {page ? 'Open the plan' : 'Write the plan'}
        </button>
      </div>
    </div>
  )
}

/** The rail's Plan tab for a student on a laptop. */
export function StudentPlanTab({ plan, firstName, words, busy, problem, onOpenPlan, onFinish }: { plan: StudentPlan | undefined; firstName: string; /** "169 / 650". */ words?: string; busy?: boolean; problem?: string; onOpenPlan: () => void; onFinish: () => void }) {
  const page = plan ? cleanText(plan.page).trim() : ''
  const step = plan?.step
  return (
    <PlanTab
      side="student"
      studentFirstName={firstName}
      state={!page ? 'blank' : plan?.builtAt ? 'built' : 'written'}
      pageText={page}
      summary={plan?.summary}
      points={(plan?.points ?? []).map((p, order) => ({ ...p, order, madeBy: 'assistant' as const, markedBy: 'assistant' as const }))}
      facts={{ ...(words ? { words } : {}) }}
      step={step ? { what: step.what, whose: step.mine ? 'You' : 'Your counselor', ...(step.due ? { due: monthDay(step.due) } : {}), late: Boolean(step.due && step.due < new Date().toISOString().slice(0, 10)) } : undefined}
      days={[]}
      busy={busy}
      problem={problem}
      onWritePlan={onOpenPlan}
      onOpenPlan={onOpenPlan}
      onStory={() => {}}
      onFinishStep={step?.mine ? onFinish : undefined}
      onCompareDay={() => {}}
    />
  )
}
