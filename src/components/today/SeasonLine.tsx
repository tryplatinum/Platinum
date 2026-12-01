// The application year as one thin line, August to May. Today is marked on it,
// and each day in the next 60 on which a college on the caseload's lists is due
// has a tick. A tick names the students and the college when it is pointed at
// or focused. It is information, not decoration: every position is computed
// (lib/today.ts) and the count is also written out above the line.

import { useId, useState } from 'react'
import { formatDate, formatDateLong, todayISO } from '../../lib/dates'
import { SEASON_LOOKAHEAD_DAYS, tickStops, type Season, type SeasonTick } from '../../lib/today'
import { cx } from '../ui'

const pct = (at: number) => `${(at * 100).toFixed(2)}%`

export function SeasonLine({ season, className }: { season: Season; className?: string }) {
  const count = season.ticks.reduce((n, t) => n + t.deadlines.length, 0)
  const years = `${season.start.slice(0, 4)}–${season.end.slice(2, 4)}`
  return (
    <section aria-label={`Application year ${years}`} className={cx('flex flex-col gap-1', className)}>
      <p className="flex flex-wrap justify-between gap-x-4 text-xs text-muted">
        <span>Application year {years}</span>
        <span className="nums">
          {count === 0
            ? `No college deadlines in the next ${SEASON_LOOKAHEAD_DAYS} days`
            : `${count} college ${count === 1 ? 'deadline' : 'deadlines'} in the next ${SEASON_LOOKAHEAD_DAYS} days · next ${formatDate(season.ticks[0].date)}`}
        </span>
      </p>
      <div className="relative h-11">
        {/* The year, and the part of it already gone. */}
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-silver" />
        <span aria-hidden className="absolute left-0 top-1/2 -mt-px h-0.5 bg-heading" style={{ width: pct(season.today) }} />
        {season.months.map((m) => (
          <span key={m.label} aria-hidden className="absolute top-1/2 h-1.5 w-px bg-silver" style={{ left: pct(m.at) }} />
        ))}
        {tickStops(season.ticks).map((stop) => (
          <Stop key={stop[0].date} ticks={stop} />
        ))}
        {/* Today: a small diamond on the line. */}
        <span className="absolute top-1/2 -ml-[5px] -mt-[5px] h-2.5 w-2.5 rotate-45 border-2 border-canvas bg-accent" style={{ left: pct(season.today) }}>
          <span className="sr-only">Today, {formatDateLong(todayISO())}</span>
        </span>
      </div>
      <div aria-hidden className="relative -mt-2 h-4 text-[11px] text-muted">
        {season.months.map((m) => (
          <span key={m.label} className="absolute" style={{ left: pct(m.at) }}>
            {m.label}
          </span>
        ))}
      </div>
    </section>
  )
}

/** One place on the line to point at or tab to: a deadline day, or a few days too close together to tell apart. */
function Stop({ ticks }: { ticks: SeasonTick[] }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const from = ticks[0].at
  const to = ticks[ticks.length - 1].at
  const middle = (from + to) / 2
  const count = ticks.reduce((n, t) => n + t.deadlines.length, 0)
  const days = ticks.length === 1 ? formatDate(ticks[0].date) : `${formatDate(ticks[0].date)} to ${formatDate(ticks[ticks.length - 1].date)}`
  return (
    <span className="absolute inset-y-0" style={{ left: pct(from), width: pct(to - from) }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      {ticks.map((t) => (
        <span key={t.date} aria-hidden className="absolute top-1/2 -ml-px -mt-2.5 h-5 w-0.5 rounded-full bg-heading" style={{ left: to === from ? 0 : pct((t.at - from) / (to - from)) }} />
      ))}
      <button
        type="button"
        aria-label={`${count} college ${count === 1 ? 'deadline' : 'deadlines'}, ${days}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation()
            setOpen(false)
          }
        }}
        className="absolute -inset-x-3 inset-y-0 cursor-default rounded-control"
      />
      {open && (
        <span id={id} role="tooltip" className={cx('motion-fade absolute top-full z-20 mt-1 flex w-max max-w-[min(20rem,80vw)] flex-col gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-left text-[13px] shadow-float', middle > 0.5 ? 'right-0' : 'left-0')}>
          {ticks.map((t) => (
            <span key={t.date} className="flex flex-col">
              <span className="nums font-semibold text-heading">{formatDateLong(t.date)}</span>
              {t.deadlines.map((d) => (
                <span key={`${d.studentId}:${d.college}`} className="text-ink-soft">
                  {d.student} · {d.college}
                </span>
              ))}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
