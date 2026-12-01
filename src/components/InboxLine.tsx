// One thing waiting, as two lines: what it is and who it goes to, then one
// line of the message. The Inbox list and Today both show this row, and both
// open the whole draft from it, so nothing is approved from the short form.

import type { InboxRow } from '../lib/inbox'
import { useLeaving } from './motion'
import { Pill, cx } from './ui'

export function InboxLine({ row, student, className, outcome }: { row: InboxRow; /** A name to put first, where no heading above gives it. */ student?: string; className?: string; /** How it was decided, shown while the row leaves: "Approved". */ outcome?: string }) {
  const leaving = useLeaving()
  const who = [student, row.who].filter(Boolean).join(' · ')
  return (
    <span className={cx('flex min-w-0 flex-col gap-1', leaving && 'opacity-60', className)}>
      <span className="flex min-w-0 items-center gap-2">
        {leaving && outcome ? (
          <Pill tone={outcome === 'Approved' || outcome === 'Copied' ? 'good' : 'neutral'} className="shrink-0">
            {outcome}
          </Pill>
        ) : (
          <Pill className="shrink-0">{row.pill}</Pill>
        )}
        {/* The recipient gives way first. How late it is stays whole, at the right edge. */}
        {who && <span className="min-w-0 truncate text-[13px] text-muted">{who}</span>}
        {row.daysLate !== undefined && (
          <span className="nums ml-auto shrink-0 whitespace-nowrap text-[13px] font-semibold text-bad">
            {row.daysLate} {row.daysLate === 1 ? 'day' : 'days'} late
          </span>
        )}
      </span>
      <span lang={row.item?.language} className="truncate text-sm text-ink">
        {row.line}
      </span>
    </span>
  )
}
