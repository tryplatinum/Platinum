// The peek for an essay or a story: the document named in the address
// (`?peek=story:<id>`) on a 480px page over the right side, so the person
// keeps their place. An essay in the peek is read only: its current text, its
// plan and its count. A story in the peek can be edited. `Open` goes to the
// document's own page. Under 1024px there is no peek (docPeek.ts sends the
// link to the page instead).

import { useEffect, useState } from 'react'
import { STAGE_LABEL, essayStage, type CameFrom, type EssayPlan } from '../../../../shared/essayWorkspace'
import { wordCount } from '../../../../shared/essays'
import { DocPeekFrame } from '../../../components/essays/workspace/DocPeekFrame'
import { EssayPeekView } from '../../../components/essays/workspace/EssayPeekView'
import { useDocPeek, type DocTarget } from '../../../components/essays/workspace/docPeek'
import { reducedMotion } from '../../../components/motion'
import { readPlan } from '../../../services/essayPlan'
import { currentVersionText } from '../../../services/essays'
import { useData, useStore } from '../../../store/store'
import type { Student, StudentDocument } from '../../../types'
import { StoryDoc } from './StoryDoc'

export function DocPeek({ student, from }: { student: Student; /** Where the person is now, for the opened page's Back. */ from?: CameFrom }) {
  const peek = useDocPeek(student.id)
  const data = useData()
  const target = peek.target
  const key = target && `${target.kind}:${target.id}`
  // The document stays a moment after the address lets go, so the page can be seen to leave.
  const [shown, setShown] = useState<DocTarget | undefined>(target)
  const [leaving, setLeaving] = useState(false)
  const shownKey = shown && `${shown.kind}:${shown.id}`
  if (target && key !== shownKey) {
    setShown(target)
    setLeaving(false)
  }
  if (!target && shown && !leaving) setLeaving(true)
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(
      () => {
        setShown(undefined)
        setLeaving(false)
      },
      reducedMotion() ? 0 : 120,
    )
    return () => clearTimeout(timer)
  }, [leaving])
  if (!shown) return null

  const essay = shown.kind === 'essay' ? data.documents.find((d) => d.id === shown.id && d.kind === 'essay' && d.studentId === student.id) : undefined
  // An essay that is not this student's, or is gone: nothing to show.
  if (shown.kind === 'essay' && !essay) return null
  return (
    <DocPeekFrame key={shownKey} kind={shown.kind} leaving={leaving} onOpenPage={() => peek.openPage(shown, from)} onClose={peek.close}>
      {essay ? <EssayPeek essay={essay} /> : <StoryDoc key={shown.id} student={student} storyId={shown.id} where="peek" onGone={peek.close} />}
    </DocPeekFrame>
  )
}

function EssayPeek({ essay }: { essay: StudentDocument }) {
  const account = useStore((s) => s.account)
  const firmId = account.status === 'ready' ? account.firmId : undefined
  const [text, setText] = useState<string>()
  const [plan, setPlan] = useState<EssayPlan>()
  useEffect(() => {
    let live = true
    void currentVersionText(firmId, essay.id).then((read) => live && setText(read?.text ?? essay.drafts?.at(-1)?.text ?? ''))
    void readPlan(essay.id).then((read) => live && setPlan(read))
    return () => {
      live = false
    }
  }, [firmId, essay.id, essay.drafts])
  const body = text ?? ''
  const count = wordCount(body)
  const stage = STAGE_LABEL[essayStage({ status: essay.status, hasText: Boolean(body.trim()), hasPlan: Boolean(plan?.pageText.trim()) })]
  const words = text === undefined ? undefined : essay.wordLimit ? `${count} of ${essay.wordLimit} words` : `${count} ${count === 1 ? 'word' : 'words'}`
  const points = (plan?.points ?? []).filter((p) => p.state === 'tracked').sort((a, b) => a.order - b.order)
  return (
    <EssayPeekView
      title={essay.name}
      line={[essay.target, stage, words].filter(Boolean).join(' · ')}
      text={body}
      plan={plan && (plan.summary || points.length) ? { summary: plan.summary, points: points.map((p) => ({ id: p.id, text: p.text, state: p.inDraft ? ('in_draft' as const) : ('planned' as const) })) } : undefined}
      empty={text === undefined ? 'Reading…' : undefined}
    />
  )
}
