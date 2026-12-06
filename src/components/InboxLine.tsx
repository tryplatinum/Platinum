// One thing waiting, as a row of two lines: an icon and the words for what it
// is ("Reminder"), then who it goes to, with how late it is at the right;
// under them one line of the message.
// Nothing is approved from this short form: the Inbox opens the whole draft
// from it.

import type { ApprovalKind } from '../lib/derive'
import type { InboxRow } from '../lib/inbox'
import { useLeaving } from './motion'
import { KIND, Late, cx, type Kind } from './ui'

const APPROVAL_ICON: Record<ApprovalKind, Kind> = {
  notes: 'notes',
  task: 'task',
  parent_update: 'report',
  recap: 'notes',
  profile: 'task',
  remember: 'notes',
  report: 'report',
  essay: 'notes',
  weekly_text: 'weekly',
  weekly_parent: 'weekly',
  reminder: 'reminder',
  agent_message: 'weekly',
  agent_parent_update: 'report',
  agent_task: 'task',
  agent_profile_change: 'task',
  agent_meeting_times: 'times',
  agent_schedule_meeting: 'times',
  agent_apply_template: 'template',
  agent_task_change: 'task',
  agent_add_college: 'college',
  agent_student_reply: 'reply',
  template_message: 'weekly',
}

/** The icon for a kind of approval. Its own name ("Recap for student") is given beside it, for the tooltip and a screen reader. */
export const approvalKind = (kind: ApprovalKind): Kind => APPROVAL_ICON[kind]

/** The icon for any row of the Inbox. */
export const rowKind = (row: InboxRow): Kind => (row.item ? APPROVAL_ICON[row.item.kind] : row.reply ? 'reply' : row.listDraft ? 'college' : 'file')

export const lateWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'} late`

export function InboxLine({ row, student, className, outcome }: { row: InboxRow; /** A name to put first, where no heading above gives it. */ student?: string; className?: string; /** How it was decided, shown while the row leaves: "Approved". */ outcome?: string }) {
  const leaving = useLeaving()
  // The kind first, the recipient second: three rows to one parent under one student no longer read the same.
  const who = [student, row.who].filter(Boolean).join(' · ')
  const kind = rowKind(row)
  const Icon = KIND[kind].icon
  return (
    <span className={cx('flex min-w-0 items-start gap-3', leaving && 'opacity-60', className)}>
      {/* The words beside it say what it is, so the icon is for the eye only. */}
      <span data-kind={kind} className="mt-px inline-flex shrink-0 text-muted">
        <Icon size={16} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          {leaving && outcome ? (
            <span className={cx('text-caption', outcome === 'Approved' || outcome === 'Copied' ? 'text-good' : 'text-muted')}>{outcome}</span>
          ) : (
            <>
              <span data-row-kind className="text-caption shrink-0 font-medium text-heading">
                {row.pill}
              </span>
              {/* The recipient gives way first. How late it is stays whole, at the right edge. */}
              {who && <span className="text-caption min-w-0 truncate text-muted">{who}</span>}
            </>
          )}
          {row.daysLate !== undefined && <Late className="ml-auto shrink-0">{lateWords(row.daysLate)}</Late>}
        </span>
        <span lang={row.item?.language} className="text-body truncate text-ink">
          {row.line}
        </span>
      </span>
    </span>
  )
}
