// A student's documents: everything they have, in one list (essays, stories,
// files, links, Google files, invoices), under the firm's folders, with what
// needs a decision in "Unsorted" on top (components/files/StudentDocuments.tsx).
//
// Above it, the documents that were asked for and have not arrived, with a
// reminder a press away.

import { useState } from 'react'
import { StudentDocuments } from '../../../components/files/StudentDocuments'
import { ReminderComposer } from '../../../components/ReminderComposer'
import { Button, Section } from '../../../components/ui'
import { lateOrDue, shortOwner } from '../../../lib/comingUp'
import { daysLate, missingRequestedDocuments, ownerLabel } from '../../../lib/derive'
import { useData } from '../../../store/store'
import type { Student } from '../../../types'

export default function DocumentsTab({ student }: { student: Student }) {
  const data = useData()
  const [reminding, setReminding] = useState<string>()
  const missing = missingRequestedDocuments(data, student.id)

  return (
    <div className="flex flex-col gap-12">
      {missing.length > 0 && (
        <Section title="Requested, not received" count={missing.length}>
          <ul className="-mt-4">
            {missing.map((t) => {
              const late = daysLate(t)
              return (
                <li key={t.id} className="border-b border-line">
                  <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-1">
                    <span className="min-w-0">
                      <span className="text-row block">{t.title}</span>
                      <span className="text-caption text-muted">
                        {shortOwner(ownerLabel(t, student))} · <span className={late > 0 ? 'text-bad' : undefined}>{lateOrDue(late, t.dueDate)}</span>
                      </span>
                    </span>
                    {t.owner !== 'counselor' && (
                      <Button onClick={() => setReminding(reminding === t.id ? undefined : t.id)} aria-expanded={reminding === t.id} aria-label={`Remind ${t.owner === 'student' ? student.firstName : 'parent'}: ${t.title}`}>
                        Remind
                      </Button>
                    )}
                  </div>
                  {reminding === t.id && (
                    <div className="motion-rise pb-4">
                      <ReminderComposer student={student} task={t} onDone={() => setReminding(undefined)} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      <StudentDocuments student={student} />
    </div>
  )
}
