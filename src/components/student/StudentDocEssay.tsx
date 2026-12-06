// A student's essay that is a Google Doc. The student has no Google connection
// in Platinum, so the doc itself is shown in a frame, edge to edge, with
// Google's own tools: they write there, signed in to Google as themselves, and
// Platinum writes nothing for them. Beside it, the essay's chat and its plan.
//
// Under 768px the frame is not used (Google's editor does not fit a phone
// inside a frame): three tabs, `Next step`, `Essay` and `Chat`, where `Essay`
// is the latest copy Platinum holds, read only, with `Open in Google Docs`.
//
// The page lies over the student's column (the tabs under it stay where they
// are): an essay takes the whole window, as it does for a counselor.
//
// Nothing here calls a model, and nothing here saves essay text.

import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { essayStage, type RailTab } from '../../../shared/essayWorkspace'
import type { StudentEssaySummary } from '../../../shared/studentApi'
import { EssayThread } from '../essays/EssayThread'
import type { EssaySession, EssaySnapshot } from '../essays/session'
import { EssayPage } from '../essays/workspace/EssayPage'
import { DocFallback, GoogleDocFrame } from '../essays/workspace/GoogleDocFrame'
import { StudentPhoneEssay } from '../essays/workspace/StudentPhoneEssay'
import { CHAT_POLL_MS, useChatPolling } from '../essays/workspace/useChatPolling'
import { useReviews } from '../essays/workspace/useReviews'
import { StudentNextStep, StudentPlanTab, useFinishStep } from './StudentNextStep'
import { useStudentPlan } from './StudentPlan'
import { useMediaQuery } from '../motion'
import { listStudentEssays, studentAction, type StudentEssayMeta } from '../../services/studentPlatform'
import { useStore } from '../../store/store'

type PhoneTab = 'step' | 'essay' | 'chat'
const PHONE_TABS: readonly PhoneTab[] = ['step', 'essay', 'chat']
const STUDENT_RAIL: readonly RailTab[] = ['chat', 'plan']

const railStartsOpen = () => typeof window === 'undefined' || window.innerWidth > 1100

/** "Common App · 412 of 650 words". */
export function phoneCaption(meta: Pick<StudentEssayMeta, 'target' | 'wordCount' | 'wordLimit'>): string {
  const words = meta.wordLimit ? `${meta.wordCount} of ${meta.wordLimit} words` : `${meta.wordCount} ${meta.wordCount === 1 ? 'word' : 'words'}`
  return [meta.target, words].filter(Boolean).join(' · ')
}

export function StudentDocEssay({ session, snap, meta, doc, firstName, token, back }: { session: EssaySession; snap: EssaySnapshot; meta: StudentEssayMeta; doc: { url: string }; firstName: string; token: string | undefined; back: string }) {
  const navigate = useNavigate()
  const narrow = useMediaQuery('(max-width: 767px)')
  const [params, setParams] = useSearchParams()
  const [railOpen, setRailOpen] = useState(railStartsOpen)
  const [others, setOthers] = useState<StudentEssaySummary[]>([])

  useEffect(() => {
    let live = true
    listStudentEssays(token)
      .then((list) => live && setOthers(list))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [token])

  const tabParam = params.get('tab')
  const setTab = (tab: string | undefined) => {
    const next = new URLSearchParams(params)
    if (tab) next.set('tab', tab)
    else next.delete('tab')
    setParams(next, { replace: true })
  }

  // The plan page takes the middle while `doc=plan` is in the address, so Back returns to the essay.
  const planOpen = params.get('doc') === 'plan'
  const showPlan = (open: boolean) => {
    const next = new URLSearchParams(params)
    if (open) next.set('doc', 'plan')
    else next.delete('doc')
    setParams(next)
  }
  const plan = useStudentPlan({ token, essayId: meta.id, essayName: meta.name, prompt: meta.prompt, limit: meta.wordLimit ? `${meta.wordLimit} words` : undefined, active: planOpen, onLeave: () => showPlan(false) })

  const copy = snap.base?.body ?? ''
  const hasText = meta.wordCount > 0 || snap.versions.length > 0
  const stage = essayStage({ status: meta.status, hasText, hasPlan: false })
  // The counselor's name as the student's page already has it; without one, "your counselor".
  const counselorName = useStore((x) => x.data.firm.counselorName)?.trim()
  const counselor = counselorName && counselorName !== 'Your counselor' ? counselorName : 'your counselor'
  const reviews = useReviews({
    side: 'student',
    essayId: meta.id,
    load: () => studentAction(token, { action: 'reviews_list', essayId: meta.id }).catch(() => undefined),
    acts: () => [],
    elsewhere: 'Accept, reject and reply in the Google Doc. What you do there shows here.',
    tick: snap.comments.length,
  })
  // New chat items every 10 seconds while the Chat tab is on screen; none while it is not.
  const pollChat = useCallback(() => session.poll(), [session])
  useChatPolling(pollChat, CHAT_POLL_MS.student, narrow ? tabParam === 'chat' : railOpen && tabParam !== 'plan')
  const chat = reviews.list ?? <EssayThread card={reviews.card} session={session} names={{ members: meta.people, studentFirstName: firstName }} me={{ userId: '', owner: false }} onPick={() => {}} viewer="student" audience="Your counselor reads this chat." placeholder={`Message ${counselor}`} />
  const step = useFinishStep(token, meta.id, plan.update)

  if (narrow && planOpen) {
    // On a phone the plan page is the whole screen.
    return (
      <div className="fixed inset-0 z-30 flex flex-col bg-surface">
        {plan.bar}
        {plan.middle}
      </div>
    )
  }
  if (narrow) {
    // The phone opens on `Next step`, as the reference does.
    const tab: PhoneTab = PHONE_TABS.includes(tabParam as PhoneTab) ? (tabParam as PhoneTab) : 'step'
    return (
      <div className="fixed inset-0 z-30 flex flex-col bg-canvas">
        <StudentPhoneEssay
          name={meta.name}
          caption={phoneCaption(meta)}
          tab={tab}
          onTab={(key) => setTab(key === 'step' ? undefined : key)}
          onBack={() => navigate(back)}
          step={<StudentNextStep plan={plan.plan} counselor={counselor} busy={step.busy} problem={step.problem} onOpenEssay={() => setTab('essay')} onOpenPlan={() => showPlan(true)} onFinish={step.finish} />}
          essay={<DocFallback url={doc.url} fallbackText={copy} fallbackReason={copy ? 'The latest copy. You write in Google Docs.' : 'Nothing is written yet. You write in Google Docs.'} />}
          chat={<div className="flex min-h-0 flex-1 flex-col p-5">{chat}</div>}
        />
      </div>
    )
  }

  const tab: RailTab = STUDENT_RAIL.includes(tabParam as RailTab) ? (tabParam as RailTab) : 'chat'
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-canvas">
      <EssayPage
        header={{
          side: 'student',
          back: { label: 'Back to your essays', onBack: () => navigate(back) },
          name: meta.name,
          others: others.map((e) => ({
            id: e.id,
            name: e.name,
            stage: essayStage({
              status: e.status,
              hasText: e.wordCount > 0,
              hasPlan: false,
            }),
            current: e.id === meta.id,
          })),
          onOpenOther: (id) => id !== meta.id && navigate(`${back}/${id}`),
          target: meta.target,
          stage,
          save: 'Saved to Google Docs',
          links: [],
          onOpenLink: () => {},
          more: [{ label: 'Open in Google Docs', href: doc.url }],
          railOpen,
          onToggleRail: () => setRailOpen(!railOpen),
        }}
        flush
        bar={planOpen ? plan.bar : undefined}
        middle={planOpen ? plan.middle : <GoogleDocFrame url={doc.url} title={meta.name} fallbackText={copy} />}
        rail={{
          side: 'student',
          open: railOpen,
          tabs: [
            { key: 'chat', label: 'Chat' },
            { key: 'plan', label: 'Plan' },
          ],
          current: tab,
          onSelect: (key) => setTab(key === 'chat' ? undefined : key),
          onOpen: () => setRailOpen(true),
          children: (
            <div className={`flex min-h-0 flex-1 flex-col gap-5 p-4 ${tab === 'chat' ? '' : 'overflow-auto'}`}>
              {tab === 'chat' && chat}
              {tab === 'plan' && <StudentPlanTab plan={plan.plan} firstName={firstName} words={meta.wordLimit ? `${meta.wordCount} / ${meta.wordLimit}` : String(meta.wordCount)} busy={step.busy} problem={step.problem} onOpenPlan={() => showPlan(true)} onFinish={step.finish} />}
            </div>
          ),
        }}
      />
    </div>
  )
}
