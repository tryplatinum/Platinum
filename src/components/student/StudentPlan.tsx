// The plan page of one of the student's essays, as the student reads it and
// adds to it: the bar in the toolbar's place and the 680px column. It is the
// same page the counselor writes on, without the Assistant row: no student
// action starts a model call, and `Save plan` stores what the student wrote
// and stops. `@` offers the stories the student may see.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { EssayDoc } from '../../../shared/essayWorkspace'
import type { StudentPlan, StudentStory } from '../../../shared/studentApi'
import { editWhen } from '../../lib/essayProgress'
import { studentAction } from '../../services/studentPlatform'
import { EssaySurface } from '../essays/editor/EssaySurface'
import { SelectionBar } from '../essays/editor/SelectionBar'
import type { Box } from '../essays/editor/types'
import { useEssayEditor } from '../essays/editor/useEssayEditor'
import { PlanBar, PlanColumn } from '../essays/workspace/PlanPage'
import { StoryPicker } from '../essays/workspace/StoryPicker'
import { useConfirm } from '../ui'
import { useLeaveGuard } from '../unsaved'

const LEAVE = { title: 'Leave without saving?', body: 'What you changed on the plan page since it was last saved will be lost.', action: 'Leave' }

export interface StudentPlanDoc {
  /** The plan as last read or saved. */
  plan?: StudentPlan
  /** There is something on the page. */
  hasPage: boolean
  bar: ReactNode
  middle: ReactNode
  /** The plan as the server answered it after something else changed it (a step finished). The page being typed is left alone. */
  update: (plan: StudentPlan) => void
}

export function useStudentPlan({ token, essayId, essayName, prompt, limit, active, onLeave }: { token: string | undefined; essayId: string; essayName: string; prompt?: string; limit?: string; /** The plan page fills the middle. */ active: boolean; onLeave: () => void }): StudentPlanDoc {
  const confirm = useConfirm()
  const [plan, setPlan] = useState<StudentPlan>()
  const [stories, setStories] = useState<StudentStory[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [at, setAt] = useState<Box>()
  const [reading, setReading] = useState(true)
  /** The page as it was read: what a save is put together with, so the counselor's paragraphs saved since are kept. */
  const base = useRef<EssayDoc | undefined>(undefined)
  const clean = useRef('')
  const docNow = useRef<() => EssayDoc>(() => ({ blocks: [] }))

  const { editor, now, handle } = useEssayEditor({
    doc: { blocks: [] },
    groups: 'page',
    // Not while the page is being read: words typed then would be replaced by the read.
    editable: active && plan !== undefined && !saving && !reading,
    placeholder: 'Write whatever you are thinking. What should this essay say about you? Which stories, what to avoid, how it could end. No format needed.',
    onChange: (doc) => setDirty(JSON.stringify(doc.blocks) !== clean.current),
    onAt: (box) => setAt(box),
  })
  docNow.current = handle.getDoc
  const editorSetDoc = handle.setDoc
  const setDoc = useCallback(
    (doc: EssayDoc) => {
      editorSetDoc(doc)
      clean.current = JSON.stringify(docNow.current().blocks)
    },
    [editorSetDoc],
  )

  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  // Words on the page that nobody has saved: closing the tab or going elsewhere asks first.
  useLeaveGuard(dirty, LEAVE, { samePage: true })
  useEffect(() => {
    let live = true
    if (!dirtyRef.current) {
      setReading(true)
      studentAction(token, { action: 'plan_get', essayId })
        .then((got) => {
          // Words typed while it was being read stay: the read is not laid over them.
          if (!live || dirtyRef.current) return
          base.current = got.page
          setPlan(got)
          setDoc(got.page)
          setDirty(false)
          setProblem(undefined)
        })
        .catch((error: unknown) => live && setProblem(error instanceof Error && error.message ? error.message : 'The plan could not be read. Try again in a moment.'))
        .finally(() => live && setReading(false))
    }
    if (active)
      studentAction(token, { action: 'stories_list' })
        .then((list) => live && setStories(list))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [token, essayId, active, setDoc])

  const save = async () => {
    if (saving) return
    setSaving(true)
    setProblem(undefined)
    try {
      const saved = await studentAction(token, { action: 'plan_save', essayId, page: handle.getDoc(), ...(base.current ? { base: base.current } : {}) })
      base.current = saved.page
      setPlan(saved)
      setDoc(saved.page)
      setDirty(false)
      onLeave()
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'The plan could not be saved. Your words are still here; try again in a moment.')
    } finally {
      setSaving(false)
    }
  }
  const cancel = async () => {
    if (dirty) {
      const yes = await confirm(LEAVE)
      if (!yes) return
      if (base.current) setDoc(base.current)
      setDirty(false)
    }
    onLeave()
  }

  const hasPage = Boolean(plan?.page.blocks.some((b) => b.type === 'paragraph' && b.runs.some((r) => r.text.trim())))
  const update = (next: StudentPlan) => setPlan((had) => ({ ...next, page: had?.page ?? next.page }))
  if (!active) return { plan, hasPage, bar: null, middle: null, update }
  const state = saving ? 'Saving…' : dirty || problem ? 'Not saved' : plan?.savedAt ? `Saved ${editWhen(plan.savedAt, new Date().toISOString())}` : 'Nothing saved yet'
  return {
    plan,
    hasPage,
    update,
    bar: <PlanBar essayName={essayName} sharedLine="Your counselor reads this too" save={state} busy={saving} onCancel={() => void cancel()} onSave={() => void save()} />,
    middle: (
      <>
        <PlanColumn prompt={prompt} limit={limit}>
          {problem && (
            <p role="alert" className="text-caption mb-3 text-warn">
              {problem}
            </p>
          )}
          <EssaySurface editor={editor} groups="page" label={`${essayName}, the plan`} />
          <SelectionBar now={now} handle={handle} onLink={() => undefined} onStory={(box) => setAt(box)} />
        </PlanColumn>
        {at && <StoryPicker at={at} stories={stories.map((s) => ({ id: s.id, title: s.title }))} onPick={(story) => (setAt(undefined), handle.linkStory(story))} onClose={() => setAt(undefined)} />}
      </>
    ),
  }
}
