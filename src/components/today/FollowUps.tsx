// Follow-ups: one row for each student who is waiting on someone, the most
// overdue first. The coloured left edge says how pressing it is, and the words
// in the row say the same. A row has one button: remind the student or the
// parent it waits on, which opens the reminder composer in place (the reminder
// becomes a draft in the Inbox), or Open when the task is the counselor's own.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate } from '../../lib/dates'
import { dueText, fullName } from '../../lib/derive'
import type { FollowUp, Lateness } from '../../lib/today'
import { ReminderComposer } from '../ReminderComposer'
import { Button, Card, CardHeader, Empty, LinkButton, cx } from '../ui'

/** As many as fit beside the schedule. The rest are on Students. */
const SHOWN = 6
/** Students, in the same order: whoever is waiting longest first. */
export const ALL_FOLLOW_UPS = '/app/students?sort=waiting'

export const EDGE: Record<Lateness, string> = { late: 'bg-bad-bar', soon: 'bg-warn-bar', later: 'bg-silver' }
const WHEN_TEXT: Record<Lateness, string> = { late: 'font-semibold text-bad', soon: 'font-semibold text-warn', later: 'text-muted' }

export function FollowUpsCard({ rows }: { rows: FollowUp[] }) {
  const [reminding, setReminding] = useState<string>()
  const viewAll = (
    <Link to={ALL_FOLLOW_UPS} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">
      View all
    </Link>
  )
  return (
    <Card>
      <CardHeader size="section" className="px-4 py-2 sm:px-5" title="Follow-ups" count={rows.length} action={rows.length > 0 ? viewAll : undefined} />
      <div className="border-t border-line">
        {rows.length === 0 ? (
          <Empty title="Nobody is waiting on anyone: no student has an open task." />
        ) : (
          <ul>
            {rows.slice(0, SHOWN).map((row) => (
              <FollowUpRow key={row.student.id} row={row} open={reminding === row.student.id} onToggle={() => setReminding(reminding === row.student.id ? undefined : row.student.id)} />
            ))}
          </ul>
        )}
        {rows.length > SHOWN && (
          <p className="border-t border-line px-4 py-1 text-sm text-muted sm:px-5">
            {rows.length - SHOWN} more.{' '}
            <Link to={ALL_FOLLOW_UPS} className="tap-link font-semibold text-accent hover:underline">
              View all {rows.length}
            </Link>
          </p>
        )}
      </div>
    </Card>
  )
}

export function FollowUpRow({ row, open, onToggle }: { row: FollowUp; open: boolean; onToggle: () => void }) {
  const { student, task } = row
  const when = row.daysLate > 0 ? `${row.daysLate} ${row.daysLate === 1 ? 'day' : 'days'} late` : row.lateness === 'soon' ? dueText(task.dueDate) : `due ${formatDate(task.dueDate)}`
  const who = row.owner === 'counselor' ? 'Waiting on you' : `Waiting on ${row.label}`
  return (
    <li className="relative border-t border-line first:border-t-0">
      <span aria-hidden className={cx('absolute inset-y-0 left-0 w-[3px]', EDGE[row.lateness])} />
      <div className="flex flex-col gap-2 py-2.5 pl-4 pr-4 sm:flex-row sm:items-center sm:gap-3 sm:pl-5 sm:pr-5">
        <div className="min-w-0 sm:flex-1">
          <p className="line-clamp-2 text-sm sm:line-clamp-1" title={task.title}>
            <Link to={`/app/students/${student.id}`} className="tap-link font-semibold text-heading hover:text-accent hover:underline">
              {fullName(student)}
            </Link>
            <span className="text-ink"> · {task.title}</span>
          </p>
          <p className="text-[13px] text-muted sm:truncate">
            {who} · <span className={WHEN_TEXT[row.lateness]}>{when}</span>
            {row.remindedAt ? ` · reminded ${formatDate(row.remindedAt.slice(0, 10))}` : row.owner !== 'counselor' && ' · not reminded yet'}
          </p>
        </div>
        {row.owner === 'counselor' ? (
          <LinkButton to={`/app/students/${student.id}`} className="shrink-0 self-start sm:self-auto" aria-label={`Open ${fullName(student)}`}>
            Open
          </LinkButton>
        ) : (
          <Button className="shrink-0 self-start sm:self-auto" aria-expanded={open} aria-label={`${row.owner === 'parent' ? 'Remind parent' : 'Remind student'}: ${fullName(student)}, ${task.title}`} onClick={onToggle}>
            {row.owner === 'parent' ? 'Remind parent' : 'Remind student'}
          </Button>
        )}
      </div>
      {open && (
        <div className="motion-rise px-4 pb-3 sm:px-5">
          <ReminderComposer student={student} task={task} onDone={onToggle} />
        </div>
      )}
    </li>
  )
}
