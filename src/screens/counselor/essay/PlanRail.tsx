// The rail's Plan tab for a counselor: the layout is
// components/essays/workspace/PlanTab.tsx; this file words the facts (dates,
// counts, the 14 days) and says what each press does. Nothing here calls a
// model: a build is the plan hook's, started by `Save plan` or `Rebuild`.

import { useEffect, useState } from 'react'
import type { EssayPlan, EssayVersionFact } from '../../../../shared/essayWorkspace'
import { PlanTab } from '../../../components/essays/workspace/PlanTab'
import type { PlanTabDay } from '../../../components/essays/workspace/contract'
import { Button, Field, Modal, ModalFooter, inputClass } from '../../../components/ui'
import { addDays, todayISO } from '../../../lib/dates'
import { essayFacts } from '../../../lib/essayFacts'
import { essayPattern } from '../../../lib/essayPattern'
import { daysTo, editWhen, lastDays, monthDay, plural } from '../../../lib/essayProgress'
import { readEssayFacts } from '../../../services/essayFacts'
import { readStories } from '../../../services/stories'
import { useStore } from '../../../store/store'
import type { Student, StudentDocument } from '../../../types'
import type { PlanDoc } from './usePlanDoc'

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "saved Dec 2 · checked against last night’s draft". */
export function builtLine(plan: Pick<EssayPlan, 'savedAt' | 'checkedAt'>, now: string): string {
  const saved = plan.savedAt ? ` · saved ${monthDay(plan.savedAt)}` : ''
  const when = plan.checkedAt ? editWhen(plan.checkedAt, now) : undefined
  const checked = when ? ` · checked against ${when === 'today' ? 'today’s' : when === 'last night' ? 'last night’s' : when === 'yesterday' ? 'yesterday’s' : 'the'} draft${when.endsWith('days ago') ? `, ${when}` : ''}` : ''
  return `Built by the assistant from your plan${saved}${checked}`
}

/** The fourteen days, oldest first, each worded for its dot. */
export function planDays(versions: EssayVersionFact[], today: string): PlanTabDay[] {
  if (versions.length === 0) return []
  const changed = new Map(lastDays({ versions }, today).map((d) => [d.day, d]))
  return Array.from({ length: 14 }, (_, i) => {
    const date = addDays(today, i - 13)
    const day = changed.get(date)
    const what = day ? [day.added ? `${plural(day.added, 'word')} added` : '', day.cut ? `${day.cut} cut` : ''].filter(Boolean).join(', ') || 'saved' : 'no change'
    return { date, label: `${monthDay(date)}: ${day?.name ? `“${day.name}”, ` : ''}${what}`, changed: Boolean(day), ...(day?.name ? { named: true } : {}) }
  })
}

export function PlanRail({ student, essay, plan, versions, count, onOpenPlan, onStory, onCompare, onHistory }: { student: Student; essay: StudentDocument; plan: PlanDoc; /** The essay's versions as dated changes, oldest first. */ versions: EssayVersionFact[]; /** The draft's count now. */ count: number; onOpenPlan: () => void; onStory: (id: string) => void; /** Two version ids, older first; the first absent for the essay's first day. */ onCompare: (from: string | undefined, to: string) => void; onHistory?: () => void }) {
  const reload = useStore((s) => s.reload)
  const colleges = useStore((s) => s.data.colleges)
  const [titles, setTitles] = useState<Record<string, string>>({})
  const [deadline, setDeadline] = useState<string>()
  const [stepOpen, setStepOpen] = useState(false)
  const today = todayISO()
  const now = new Date().toISOString()
  const built = plan.plan
  const storyIds = (built?.points ?? []).map((p) => p.storyId).filter(Boolean).join(',')
  useEffect(() => {
    let live = true
    if (storyIds) void readStories(student.id).then((list) => live && setTitles(Object.fromEntries(list.map((s) => [s.id, s.title]))))
    // The deadline as the lists have it: the essay's own, or its college's.
    void readEssayFacts(student.id).then((server) => live && setDeadline(essayFacts({ student, documents: [essay], colleges, server }).find((f) => f.id === essay.id)?.deadline))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, essay.id, essay.collegeId, essay.target, colleges, storyIds])

  const page = built?.pageText.trim() ?? ''
  const state = plan.building ? 'building' : !page ? 'blank' : built?.builtAt && built.buildProblem !== 'failed' ? 'built' : built?.buildProblem === 'failed' ? 'failed' : built?.builtAt ? 'built' : 'written'
  const left = daysTo(deadline, today)
  const last = versions.at(-1)
  const step = built?.step
  const pattern = essayPattern(versions, count)
  const changedLine = built?.builtAt && built.changedSinceBuild ? (built.buildProblem === 'allowance' ? 'The plan changed since this was built. Today’s AI allowance is used up, so it was not read again.' : `${built.savedByKind === 'student' ? student.firstName : (built.savedBy ?? 'Someone')} added to the plan${built.savedAt ? ` ${monthDay(built.savedAt)}` : ''}`) : undefined
  const days = planDays(versions, today)

  return (
    <>
      <PlanTab
        side="counselor"
        studentFirstName={student.firstName}
        state={state}
        pageText={page}
        summary={built?.summary}
        builtLine={built ? builtLine(built, now) : undefined}
        changedLine={changedLine}
        points={built?.points ?? []}
        storyTitles={titles}
        facts={{
          words: essay.wordLimit ? `${count.toLocaleString('en-US')} / ${essay.wordLimit.toLocaleString('en-US')}` : count.toLocaleString('en-US'),
          ...(deadline ? { due: monthDay(deadline), ...(left !== undefined ? { dueIn: left === 0 ? 'today' : left > 0 ? plural(left, 'day') : `${plural(-left, 'day')} ago` } : {}) } : {}),
          ...(last ? { lastEdit: cap(editWhen(last.createdAt, now)) } : {}),
        }}
        step={step && !step.done ? { what: step.what, whose: step.whose === 'student' ? student.firstName : 'You', ...(step.due ? { due: monthDay(step.due) } : {}), late: Boolean(step.due && step.due < today) } : undefined}
        days={days}
        pattern={pattern?.text}
        busy={plan.busy}
        problem={plan.planProblem ?? (built?.buildProblem === 'failed' ? 'The assistant could not build a plan from this page. The page is saved as you wrote it.' : built?.buildProblem === 'allowance' && !built.builtAt ? 'Today’s AI allowance is used up, so the plan was not built. The page is saved.' : undefined)}
        onWritePlan={onOpenPlan}
        onOpenPlan={onOpenPlan}
        onRebuild={plan.rebuild}
        onStory={onStory}
        onRename={(id, text) => plan.change((b) => b.editPoint(id, { text }))}
        onRemove={(id) => plan.change((b) => b.removePoint(id))}
        onFlip={(id, inDraft) => plan.change((b) => b.editPoint(id, { inDraft }))}
        onAddPoint={(text) => plan.change((b) => b.addPoint(essay.id, text))}
        onSetStep={() => setStepOpen(true)}
        onCompareDay={(date) => {
          const day = lastDays({ versions }, today).find((d) => d.day === date)
          if (day) onCompare(day.previousVersionId, day.versionId)
        }}
        onHistory={onHistory}
      />
      {stepOpen && (
        <StepDialog
          studentFirstName={student.firstName}
          step={step && !step.done ? step : undefined}
          onClose={() => setStepOpen(false)}
          onSet={(next) => {
            setStepOpen(false)
            // The step is a task: Today and reminders read it from the store, which is read again once it is saved.
            plan.change(async (b) => {
              const saved = await b.setStep(essay.id, next)
              void reload(true)
              return saved
            })
          }}
          onDone={() => {
            setStepOpen(false)
            plan.change(async (b) => {
              const saved = await b.finishStep(essay.id)
              void reload(true)
              return saved
            })
          }}
        />
      )}
    </>
  )
}

/** `Set a step`: what, whose, and when. With a step already there it can also be marked finished. */
function StepDialog({ studentFirstName, step, onSet, onDone, onClose }: { studentFirstName: string; step?: { what: string; whose: 'student' | 'counselor'; due?: string }; onSet: (step: { what: string; whose: 'student' | 'counselor'; due?: string }) => void; onDone: () => void; onClose: () => void }) {
  const [what, setWhat] = useState(step?.what ?? '')
  const [whose, setWhose] = useState<'student' | 'counselor'>(step?.whose ?? 'student')
  const [due, setDue] = useState(step?.due ?? '')
  return (
    <Modal title={step ? 'Next step' : 'Set a step'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (what.trim()) onSet({ what: what.trim(), whose, ...(due ? { due } : {}) })
        }}
      >
        <Field label="What">
          <input className={inputClass} maxLength={200} placeholder="Rewrite the ending" value={what} onChange={(e) => setWhat(e.target.value)} data-autofocus />
        </Field>
        <Field label="Whose">
          <select className={inputClass} value={whose} onChange={(e) => setWhose(e.target.value === 'counselor' ? 'counselor' : 'student')}>
            <option value="student">{studentFirstName}</option>
            <option value="counselor">You</option>
          </select>
        </Field>
        <Field label="Due" hint="Left empty, it is due in a week.">
          <input className={inputClass} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <ModalFooter>
          {step && (
            <Button variant="text" className="mr-auto" onClick={onDone}>
              Mark finished
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!what.trim()}>
            {step ? 'Save step' : 'Set step'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
