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
import { Button, Facts, Section } from '../../../components/ui'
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

      <FileBrowser student={student} />

      <Facts
        className="border-t border-line"
        facts={[
          {
            label: 'Essay drafts',
            value: (
              <Link to="?tab=essays" className="tap-link text-accent hover:underline">
                In Essays
              </Link>
            ),
          },
        ]}
      />
    </div>
  )
}
