// The Assistant tab of an essay page: the one assistant, opened on this essay.
// It is the student's thread with the assistant, sent in essay mode with the
// essay's id (the server checks both), so a conversation moves between Today
// and an essay and stays one conversation. The layout is
// components/essays/workspace/AssistantTab.tsx.
//
// What the assistant proposes is accepted here and nowhere else, and accepting
// is the counselor's own act: a note lands on the plan page for them to save,
// a chat message only fills the chat box, a step is set through the plan's own
// action, a story goes to the story bank, a follow-up becomes a task of theirs.

import { useCallback, useEffect, useRef, useState } from 'react'
import { EssayChatPayload, EssayStepPayload, FollowUpPayload, PlanNotePayload, StoryPayload, isEssayProposal } from '../../../../shared/agent'
import { AssistantTab } from '../../../components/essays/workspace/AssistantTab'
import type { AssistantProposalView, AssistantTurn } from '../../../components/essays/workspace/contract'
import { decideAgentProposal } from '../../../data/repo'
import { addDays, todayISO } from '../../../lib/dates'
import { monthDay } from '../../../lib/essayProgress'
import agentClient, { AgentRequestError, type AgentHistoryMessage } from '../../../services/agentClient'
import { planBackend } from '../../../services/essayPlan'
import { storiesBackend } from '../../../services/stories'
import { useStore } from '../../../store/store'
import type { Student, StudentDocument } from '../../../types'

export const ESSAY_QUESTIONS = ['Does this answer the prompt?', 'What is missing from the plan?', 'What changed since I last read it?', 'Where is the length?']

type Held = { id: string; kind: string; payload: unknown; done?: string }

/** A proposal as the tab shows it. Undefined when what it carries cannot be read. */
export function proposalView(p: Held, studentFirstName: string): AssistantProposalView | undefined {
  const dismiss = { key: 'dismiss', label: 'Dismiss' }
  const view = (title: string, body: string, actions: { key: string; label: string }[]): AssistantProposalView => ({ id: p.id, title, body, actions: [...actions, dismiss], ...(p.done ? { done: p.done } : {}) })
  if (p.kind === 'plan_note') {
    const x = PlanNotePayload.safeParse(p.payload)
    return x.success ? view('A note for the plan', x.data.text, [{ key: 'plan', label: 'Add to the plan' }]) : undefined
  }
  if (p.kind === 'essay_chat') {
    const x = EssayChatPayload.safeParse(p.payload)
    return x.success ? view('A message for the chat', x.data.body, [{ key: 'chat', label: 'Send to chat' }]) : undefined
  }
  if (p.kind === 'essay_step') {
    const x = EssayStepPayload.safeParse(p.payload)
    return x.success ? view('Next step', [x.data.what, x.data.whose === 'student' ? studentFirstName : 'You', x.data.due ? `due ${monthDay(x.data.due)}` : ''].filter(Boolean).join(' · '), [{ key: 'step', label: 'Set this step' }]) : undefined
  }
  if (p.kind === 'story') {
    const x = StoryPayload.safeParse(p.payload)
    return x.success ? view(x.data.title, [x.data.body, x.data.from ? `From ${x.data.from}` : ''].filter(Boolean).join('\n'), [{ key: 'keep', label: 'Keep this story' }]) : undefined
  }
  if (p.kind === 'follow_up') {
    const x = FollowUpPayload.safeParse(p.payload)
    return x.success ? view('A task for Today', [x.data.title, x.data.detail ?? ''].filter(Boolean).join('\n'), [{ key: 'today', label: 'Add to Today' }]) : undefined
  }
  return undefined
}

const DONE: Record<string, string> = { plan: 'Added to the plan page. Save the plan to keep it.', chat: 'In the chat box. Send it from Chat.', step: 'Set as the next step.', keep: 'Kept in the story bank.', today: 'Added to Today.', dismiss: 'Dismissed.' }

export function EssayAssistant({ student, essay, selection, onChat, onPlanNote, onChanged }: { student: Student; essay: StudentDocument; /** The words selected in the essay right now and the paragraph around them. */ selection: () => { text: string; paragraph: string } | undefined; /** Fills the chat box and shows Chat. */ onChat: (text: string) => void; /** Opens the plan page and puts a note on it. */ onPlanNote: (text: string) => void; /** The plan or the stories changed. */ onChanged: () => void }) {
  const addTask = useStore((s) => s.addTask)
  const reload = useStore((s) => s.reload)
  const [turns, setTurns] = useState<{ id: string; role: 'user' | 'assistant'; text: string; where?: string; held: Held[] }[]>([])
  const [loading, setLoading] = useState(true)
  const [thinking, setThinking] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const [draft, setDraft] = useState('')
  const [busyId, setBusyId] = useState<string>()
  const last = useRef('')

  const fromHistory = useCallback(
    (m: AgentHistoryMessage) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      // A turn sent somewhere else says where.
      ...(m.essay?.id === essay.id ? {} : { where: m.essay ? `In ${m.essay.name}` : 'On Today' }),
      held: m.proposals.filter((p) => isEssayProposal(p.kind) && m.essay?.id === essay.id).map((p) => ({ id: p.id, kind: p.kind, payload: p.payload, ...(p.status === 'approved' ? { done: 'Accepted.' } : p.status === 'discarded' ? { done: DONE.dismiss } : {}) })),
    }),
    [essay.id],
  )

  useEffect(() => {
    let live = true
    setLoading(true)
    agentClient
      .loadThread(student.id)
      .then((thread) => live && setTurns(thread.messages.map(fromHistory)))
      .catch(() => undefined)
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [student.id, fromHistory])

  const ask = (text: string) => {
    if (thinking || !text.trim()) return
    last.current = text
    setProblem(undefined)
    setDraft('')
    setThinking('Reading the essay…')
    setTurns((all) => [...all, { id: `mine-${Date.now()}`, role: 'user', text, held: [] }])
    agentClient
      .send(student.id, text, undefined, undefined, undefined, { essayId: essay.id, selection: selection() })
      .then((answer) => setTurns((all) => [...all, { id: `answer-${Date.now()}`, role: 'assistant', text: answer.reply, held: answer.proposals.filter((p) => isEssayProposal(p.kind)).map((p) => ({ id: p.id, kind: p.kind, payload: p.payload })) }]))
      .catch((e: unknown) => {
        setTurns((all) => all.slice(0, -1))
        setDraft(text)
        setProblem(e instanceof AgentRequestError && e.message ? e.message : 'The assistant could not answer. Try again.')
      })
      .finally(() => setThinking(undefined))
  }

  const act = async (proposalId: string, key: string) => {
    const held = turns.flatMap((t) => t.held).find((p) => p.id === proposalId)
    if (!held || held.done || busyId) return
    setBusyId(proposalId)
    setProblem(undefined)
    try {
      if (key === 'plan') onPlanNote(PlanNotePayload.parse(held.payload).text)
      else if (key === 'chat') onChat(EssayChatPayload.parse(held.payload).body)
      else if (key === 'step') {
        const step = EssayStepPayload.parse(held.payload)
        await planBackend().setStep(essay.id, { what: step.what, whose: step.whose, ...(step.due ? { due: step.due } : {}) })
        void reload(true)
        onChanged()
      } else if (key === 'keep') {
        const story = StoryPayload.parse(held.payload)
        await storiesBackend().add(student.id, { title: story.title, body: story.body })
        onChanged()
      } else if (key === 'today') {
        const task = FollowUpPayload.parse(held.payload)
        // A task of the counselor's own, with the way back to this essay.
        addTask({ studentId: student.id, title: task.title, owner: 'counselor', dueDate: task.dueDate ?? addDays(todayISO(), 1), detail: [task.detail, `From the essay “${essay.name}”: /app/students/${student.id}/essays/${essay.id}`].filter(Boolean).join('\n') })
      }
      // The proposal is marked decided. If that cannot be recorded, what the counselor did still stands.
      await decideAgentProposal(proposalId, key === 'dismiss' ? 'discarded' : 'approved').catch(() => undefined)
      setTurns((all) => all.map((t) => ({ ...t, held: t.held.map((p) => (p.id === proposalId ? { ...p, done: DONE[key] ?? 'Accepted.' } : p)) })))
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : 'That could not be done. Try again.')
    } finally {
      setBusyId(undefined)
    }
  }

  const shown: AssistantTurn[] = turns.map((t) => ({ id: t.id, role: t.role, text: t.text, ...(t.where ? { where: t.where } : {}), proposals: t.held.flatMap((p) => proposalView(p, student.firstName) ?? []) }))
  return <AssistantTab turns={shown} loading={loading} thinking={thinking} problem={problem} onRetry={problem && last.current ? () => ask(last.current) : undefined} suggestions={ESSAY_QUESTIONS} draft={draft} onDraft={setDraft} onAsk={ask} onAction={(id, key) => void act(id, key)} busyId={busyId} />
}
