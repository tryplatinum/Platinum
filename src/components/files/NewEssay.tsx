// "New essay" from Documents: the same dialog and the same saving as the
// Essays tab and the sidebar Essays queue (NewEssayDialog, createEssay). On a
// student the student is fixed; on the firm page the dialog asks for one
// first. Made, the essay opens on its own page, as from anywhere else, and is
// listed in Documents at once (it is a row in the store).

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CameFrom, PromptKind } from '../../../shared/essayWorkspace'
import { activeStudents, fullName } from '../../lib/derive'
import { essayFacts } from '../../lib/essayFacts'
import { createEssay, newEssayPath, startFromAmong } from '../../screens/counselor/essay/newEssay'
import { useData, useStore } from '../../store/store'
import type { DocExtras } from '../../lib/docEntries'
import type { ID } from '../../types'
import { NewEssayDialog } from '../essays/workspace/NewEssayDialog'
import { useToast } from '../ui'

export function NewEssay({ studentId: fixed, extras, from, onClose }: { /** Fixed on a student's documents; absent on the firm page. */ studentId?: ID; extras: DocExtras; from: CameFrom; onClose: () => void }) {
  const data = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const account = useStore((s) => s.account)
  const { addDocument } = useStore.getState()
  const [studentId, setStudentId] = useState<ID | undefined>(fixed)
  const [busy, setBusy] = useState(false)
  const student = data.students.find((s) => s.id === studentId)
  const essays = useMemo(() => (student ? essayFacts({ student, documents: data.documents, colleges: data.colleges, server: extras.essayFacts?.[student.id] ?? [] }) : []), [student, data.documents, data.colleges, extras.essayFacts])
  const colleges = data.colleges.filter((c) => c.studentId === studentId).map((c) => ({ id: c.id, name: c.name }))
  return (
    <NewEssayDialog
      studentFirstName={student?.firstName ?? ''}
      {...(fixed ? {} : { students: activeStudents(data).map((s) => ({ id: s.id, name: fullName(s) })), studentId, onStudent: (id: string) => setStudentId(id || undefined) })}
      colleges={colleges}
      startFrom={(kind: PromptKind) => startFromAmong(essays, kind)}
      busy={busy}
      onClose={() => !busy && onClose()}
      onCreate={(input) =>
        void (async () => {
          if (account.status !== 'ready' || !student) return
          setBusy(true)
          const made = await createEssay({ studentId: student.id, who: { firmId: account.firmId, userId: account.userId }, colleges: data.colleges, addDocument, input })
          setBusy(false)
          onClose()
          if (made.note) return toast(made.note)
          void navigate(newEssayPath(student.id, made.id), { state: { from } })
        })()
      }
    />
  )
}
