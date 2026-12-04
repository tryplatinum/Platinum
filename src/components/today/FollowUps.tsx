// Follow-ups: one row for each student who is waiting on someone, the most
// overdue first. A row is one line: who the student is, who it waits on and
// how late, and one button: Remind, which opens the reminder composer under
// the row (the reminder becomes a draft in the Inbox), or Open when the task
// is the counselor's own. The task's title is the row's tooltip and is shown
// in the composer.

import { useState } from 'react'
import { dueText, fullName } from '../../lib/derive'
import type { FollowUp } from '../../lib/today'
import { usePeek } from '../Peek'
import { Portrait } from '../Portrait'
import { ReminderComposer } from '../ReminderComposer'
import { Button, LinkButton, Section, SectionLink, cx } from '../ui'

/** As many as fit beside the schedule. The rest are on Students. */
const SHOWN = 6
/** Students, in the same order: whoever is waiting longest first. */
export const ALL_FOLLOW_UPS = '/app/students?sort=waiting'

export function FollowUpsCard({ rows }: { rows: FollowUp[] }) {
  const [reminding, setReminding] = useState<string>()
  return (
    <Section title="Follow-ups" count={rows.length > 0 ? rows.length : undefined} action={rows.length > 0 ? <SectionLink to={ALL_FOLLOW_UPS} aria-label="All follow-ups">All</SectionLink> : undefined}>
      {rows.length === 0 ? (
        <p className="text-row -mt-4 flex min-h-12 items-center border-b border-line text-muted">Nobody is waiting.</p>
      ) : (
        // The heading's rule is the first row's top line; the last row keeps its own.
        <ul className="-mt-4">
          {rows.slice(0, SHOWN).map((row) => (
            <FollowUpRow key={row.student.id} row={row} open={reminding === row.student.id} onToggle={() => setReminding(reminding === row.student.id ? undefined : row.student.id)} />
          ))}
        </ul>
      )}
    </Section>
  )
}

/** "Dad (Zhang Wei)" is "Dad" on the row; the name is in the tooltip and the composer. */
const shortOwner = (row: FollowUp) => (row.owner === 'counselor' ? 'You' : row.label.replace(/\s*\(.*\)$/, ''))

export function FollowUpRow({ row, open, onToggle }: { row: FollowUp; open: boolean; onToggle: () => void }) {
  const { student, task } = row
  const peek = usePeek()
  const name = fullName(student)
  const when = row.daysLate > 0 ? `${row.daysLate} ${row.daysLate === 1 ? 'day' : 'days'}` : row.lateness === 'soon' ? dueText(task.dueDate) : ''
  return (
    <li className="border-b border-line" title={`${task.title} · waiting on ${row.label}`}>
      <div className="row flex min-h-14 items-center gap-3">
        <button type="button" onClick={() => peek.open(student.id)} aria-label={`${name}: ${task.title}`} className="flex min-h-10 min-w-0 flex-1 items-center gap-3 text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          <Portrait name={name} id={student.id} size={28} />
          <span data-student-name className="text-row min-w-0 truncate">
            {name}
          </span>
        </button>
        <span className="text-caption flex shrink-0 items-baseline gap-1 whitespace-nowrap text-muted">
          <span>{shortOwner(row)}</span>
          {when && <span className={cx('nums before:mr-1 before:text-muted before:content-["·"]', row.lateness === 'late' ? 'text-bad' : 'text-warn')}>{when}</span>}
          {row.daysLate > 0 && <span className="sr-only">late</span>}
        </span>
        {row.owner === 'counselor' ? (
          <LinkButton to={`/app/students/${student.id}`} className="w-20" aria-label={`Open ${name}`}>
            Open
          </LinkButton>
        ) : (
          <Button className="w-20" aria-expanded={open} aria-label={`${row.owner === 'parent' ? 'Remind parent' : 'Remind student'}: ${name}, ${task.title}`} onClick={onToggle}>
            Remind
          </Button>
        )}
      </div>
      {open && (
        <div className="motion-rise pb-4">
          <ReminderComposer student={student} task={task} onDone={onToggle} />
        </div>
      )}
    </li>
  )
}
