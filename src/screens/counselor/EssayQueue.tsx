// `Essays` in the sidebar: the counselor's queue across every student. The
// layout is components/essays/workspace/QueueView.tsx and every line comes
// from src/lib/essayQueue.ts; this file reads the facts and says what each
// press does. Nothing here calls a model, and `Draft a reminder` only opens
// `Write a message` with a first line: what is written there becomes a draft
// that waits for Approve like any other. `New essay` asks for the student in
// the dialog, then makes the essay exactly as a student's Essays tab does.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { EssayServerFacts, PromptKind, QueueItem } from '../../../shared/essayWorkspace'
import type { NewEssayInput } from '../../components/essays/workspace/contract'
import { NewEssayDialog } from '../../components/essays/workspace/NewEssayDialog'
import { QueueView } from '../../components/essays/workspace/QueueView'
import { WriteMessage } from '../../components/messages/WriteMessage'
import { Note, usePageTitle } from '../../components/ui'
import { todayISO } from '../../lib/dates'
import { fullName } from '../../lib/derive'
import { essayFacts } from '../../lib/essayFacts'
import { essayQueue, reminderLine } from '../../lib/essayQueue'
import { essayFactsBackend } from '../../services/essayFacts'
import { useData, useStore } from '../../store/store'
import { createEssay, newEssayPath, startFromAmong } from './essay/newEssay'

export default function EssayQueue() {
  usePageTitle('Essays')
  const data = useData()
  const navigate = useNavigate()
  const [server, setServer] = useState<EssayServerFacts[]>()
  const [more, setMore] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [round, setRound] = useState(0)
  const [remind, setRemind] = useState<QueueItem>()

  useEffect(() => {
    let live = true
    essayFactsBackend()
      .forAll()
      .then((read) => {
        if (!live) return
        setServer(read.facts)
        setMore(read.more)
        setProblem(undefined)
      })
      .catch(() => live && setProblem('The essays could not be read.'))
    return () => {
      live = false
    }
  }, [round])

  const queue = useMemo(() => {
    const essays = data.students.filter((s) => !s.archived).flatMap((student) => essayFacts({ student, documents: data.documents, colleges: data.colleges, server: server ?? [] }))
    return essayQueue(essays, todayISO(), new Date().toISOString())
  }, [data.students, data.documents, data.colleges, server])

  // ── New essay: the student is chosen in the dialog ──
  const account = useStore((s) => s.account)
  const addDocument = useStore((s) => s.addDocument)
  const [creating, setCreating] = useState<{ studentId?: string }>()
  const [busy, setBusy] = useState(false)
  const [told, setTold] = useState<string>()
  const students = useMemo(() => data.students.filter((s) => !s.archived).map((s) => ({ id: s.id, name: fullName(s) })).sort((a, b) => a.name.localeCompare(b.name)), [data.students])
  const chosen = creating?.studentId ? data.students.find((s) => s.id === creating.studentId) : undefined
  const colleges = useMemo(() => (chosen ? data.colleges.filter((c) => c.studentId === chosen.id).map((c) => ({ id: c.id, name: c.name })) : []), [data.colleges, chosen])
  const chosenEssays = useMemo(() => (chosen ? essayFacts({ student: chosen, documents: data.documents, colleges: data.colleges, server: server ?? [] }) : []), [chosen, data.documents, data.colleges, server])
  const create = async (input: NewEssayInput) => {
    if (account.status !== 'ready' || !chosen) return
    setBusy(true)
    const made = await createEssay({ studentId: chosen.id, who: { firmId: account.firmId, userId: account.userId }, colleges: data.colleges, addDocument, input })
    setBusy(false)
    setCreating(undefined)
    if (made.note) {
      setTold(made.note)
      setRound((n) => n + 1)
      return
    }
    void navigate(newEssayPath(chosen.id, made.id))
  }

  const open = useCallback((item: QueueItem, tab?: 'chat' | 'plan') => void navigate(`/app/students/${item.studentId}/essays/${item.essayId}${tab ? `?tab=${tab}` : ''}`), [navigate])

  return (
    <>
      {told && (
        <div className="mb-4 max-w-260">
          <Note tone="warn" role="alert">
            {told}
          </Note>
        </div>
      )}
      <QueueView
        onNewEssay={students.length > 0 ? () => (setTold(undefined), setCreating({})) : undefined}
        queue={more ? { ...queue, heading: `${queue.heading} Only the first students’ essays are shown.` } : queue}
        loading={!server && !problem}
        problem={problem}
        onRetry={() => (setProblem(undefined), setRound((n) => n + 1))}
        onOpen={open}
        onRemind={setRemind}
        onSetStep={(item) => open(item, 'plan')}
      />
      {creating && (
        <NewEssayDialog
          studentFirstName={chosen?.firstName ?? ''}
          students={students}
          studentId={creating.studentId}
          onStudent={(studentId) => setCreating({ studentId: studentId || undefined })}
          colleges={colleges}
          startFrom={(kind: PromptKind) => startFromAmong(chosenEssays, kind)}
          busy={busy}
          onClose={() => !busy && setCreating(undefined)}
          onCreate={(input) => void create(input)}
        />
      )}
      {remind && <WriteMessage studentId={remind.studentId} startBody={reminderLine(remind)} onClose={() => setRemind(undefined)} onMade={(c) => void navigate(`/app/messages?c=${encodeURIComponent(c)}`)} />}
    </>
  )
}
