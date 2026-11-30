// A student's files: the firm's file browser, started inside this student. Files
// a counselor or the student uploaded are stored for real; older rows are a name
// or a link only. Essay drafts are not listed here: they live in the Essays tab.
//
// Above the browser, the documents that were asked for and have not arrived,
// with a reminder a press away. A counselor's upload waiting for this student
// shows at the top of the browser, to be filed there.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileBrowser } from '../../../components/files/browser/FileBrowser'
import { ReminderComposer } from '../../../components/ReminderComposer'
import { Button, Card } from '../../../components/ui'
import { formatDate } from '../../../lib/dates'
import { daysLate, missingRequestedDocuments, ownerLabel } from '../../../lib/derive'
import { useData } from '../../../store/store'
import type { Student } from '../../../types'

export default function DocumentsTab({ student }: { student: Student }) {
  const data = useData()
  const [reminding, setReminding] = useState<string>()
  const missing = missingRequestedDocuments(data, student.id)

  return (
    <div className="flex flex-col gap-6">
      {missing.length > 0 && (
        <Card tone="bad" className="flex flex-col gap-3 p-5">
          <h2 className="text-[15px] font-semibold">
            {missing.length} {missing.length === 1 ? 'document' : 'documents'} requested and not received
          </h2>
          <ul className="flex flex-col gap-2">
            {missing.map((t) => {
              const late = daysLate(t)
              return (
                <li key={t.id} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium">{t.title}</span>{' '}
                      <span className="text-ink-soft">
                        ({ownerLabel(t, student)}, {late > 0 ? `${late} ${late === 1 ? 'day' : 'days'} late` : `due ${formatDate(t.dueDate)}`})
                      </span>
                    </span>
                    {t.owner !== 'counselor' && (
                      <Button variant="remind" onClick={() => setReminding(reminding === t.id ? undefined : t.id)} aria-expanded={reminding === t.id}>
                        Remind {t.owner === 'student' ? student.firstName : 'parent'}
                      </Button>
                    )}
                  </div>
                  {reminding === t.id && <ReminderComposer student={student} task={t} onDone={() => setReminding(undefined)} />}
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      <FileBrowser student={student} />

      <p className="text-[13px] text-muted">
        Essay drafts live in the{' '}
        <Link to="?tab=essays" className="tap-link font-semibold text-accent underline">
          Essays tab
        </Link>
        . A link a student attaches to a task is listed here too.
      </p>
    </div>
  )
}
