// `Essays` in the sidebar: the counselor's queue across every student. The
// layout is components/essays/workspace/QueueView.tsx and every line comes
// from src/lib/essayQueue.ts; this file reads the facts and says what each
// press does. Nothing here calls a model, and `Draft a reminder` only opens
// `Write a message` with a first line: what is written there becomes a draft
// that waits for Approve like any other.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { EssayServerFacts, QueueItem } from '../../../shared/essayWorkspace'
import { QueueView } from '../../components/essays/workspace/QueueView'
import { WriteMessage } from '../../components/messages/WriteMessage'
import { usePageTitle } from '../../components/ui'
import { todayISO } from '../../lib/dates'
import { essayFacts } from '../../lib/essayFacts'
import { essayQueue, reminderLine } from '../../lib/essayQueue'
import { essayFactsBackend } from '../../services/essayFacts'
import { useData } from '../../store/store'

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

  const open = useCallback((item: QueueItem, tab?: 'chat' | 'plan') => void navigate(`/app/students/${item.studentId}/essays/${item.essayId}${tab ? `?tab=${tab}` : ''}`), [navigate])

  return (
    <>
      <QueueView
        queue={more ? { ...queue, heading: `${queue.heading} Only the first students’ essays are shown.` } : queue}
        loading={!server && !problem}
        problem={problem}
        onRetry={() => (setProblem(undefined), setRound((n) => n + 1))}
        onOpen={open}
        onRemind={setRemind}
        onSetStep={(item) => open(item, 'plan')}
      />
      {remind && <WriteMessage studentId={remind.studentId} startBody={reminderLine(remind)} onClose={() => setRemind(undefined)} onMade={(c) => void navigate(`/app/messages?c=${encodeURIComponent(c)}`)} />}
    </>
  )
}
