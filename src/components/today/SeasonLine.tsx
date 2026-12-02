// The application year as one thin line, August to May: the line's horizontal
// form. Today is the filled dot with the halo; each day in the next 60 on which
// a college on the caseload's lists is due is a hollow dot whose tooltip names
// the deadline and the students. Every position is computed (lib/today.ts).

import { formatDate, formatDateLong, todayISO } from '../../lib/dates'
import { tickStops, type Season } from '../../lib/today'
import { HorizontalLine, type LinePoint } from '../Line'
import { cx } from '../ui'

export function SeasonLine({ season, className }: { season: Season; className?: string }) {
  const today = todayISO()
  const years = `${season.start.slice(0, 4)}–${season.end.slice(2, 4)}`
  const next = season.ticks[0]
  const month = new Date(`${today}T12:00:00`).toLocaleDateString('en-US', { month: 'short' })
  const points: LinePoint[] = [
    ...tickStops(season.ticks).map((stop): LinePoint => ({
      key: stop[0].date,
      at: (stop[0].at + stop[stop.length - 1].at) / 2,
      kind: 'later',
      hint: stop.map((t) => `${formatDateLong(t.date)}: ${t.deadlines.map((d) => `${d.student}, ${d.college}`).join('; ')}`).join('\n'),
    })),
    { key: 'today', at: season.today, kind: 'now', hint: `Today, ${formatDateLong(today)}` },
  ]
  // The ends are named, and today's month where it does not sit on top of one of them.
  const labels = [{ at: 0, text: 'Aug' }, ...(season.today > 0.08 && season.today < 0.92 ? [{ at: season.today, text: month }] : []), { at: 1, text: 'May' }]
  const words = `Application year ${years}. ${next ? `Next deadline ${formatDate(next.date)}` : 'No deadline in the next 60 days'}.`
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      {next && <p className="nums text-caption self-end text-muted">Next deadline {formatDate(next.date)}</p>}
      <HorizontalLine label={words} points={points} labels={labels} />
    </div>
  )
}
