// The application year as one thin line, August to May: the line's horizontal
// form. Today is the filled dot with the halo; each day in the next 60 on which
// a college on the caseload's lists is due is a hollow dot. Every dot is a
// button: it grows and names itself under the pointer or the keyboard, and
// opens a small page listing whose deadline it is. Days too close to tell
// apart share one dot. Every position and every row comes from data already
// loaded (lib/today.ts): nothing is asked of anyone.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { daysBetween, formatDate, formatDateLong, formatTime, todayISO, type ISODate } from '../../lib/dates'
import { meetingName } from '../../lib/meetingName'
import { activeStudents, collegeLabel, fullName, isOpen } from '../../lib/derive'
import { tickStops, type Season, type SeasonTick } from '../../lib/today'
import { useData } from '../../store/store'
import type { AppData, CollegeStatus, ID } from '../../types'
import { useIsLaptop } from '../motion'
import { usePeek } from '../Peek'
import { Portrait } from '../Portrait'
import { cx } from '../ui'

/** The words the student page uses for where an application stands. */
const STATE: Record<CollegeStatus, string> = { considering: 'Planning', in_progress: 'In progress', submitted: 'Submitted', admitted: 'Admitted', deferred: 'Deferred', waitlisted: 'Waitlisted', denied: 'Denied' }

interface Row {
  key: string
  studentId: ID
  student: string
  /** "UC Berkeley · RD", "3:00 PM · RD supplements review". */
  what: string
  /** Where the application stands, when the store says. */
  state?: string
}

interface Day {
  date: ISODate
  rows: Row[]
}

interface Stop {
  key: string
  /** 0 to 1 along the line. */
  at: number
  today?: boolean
  days: Day[]
  /** "Dec 8, 4 deadlines". */
  name: string
  /** What the small label says over the dot: the date, then the count. */
  date: string
  count: string
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** "in 6 days", "tomorrow", "today". */
const away = (date: ISODate, today: ISODate) => {
  const n = daysBetween(today, date)
  return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
}

/** A deadline's row: the college and its plan apart, and where the application stands. */
function deadlineRows(data: AppData, tick: SeasonTick): Row[] {
  return tick.deadlines.map((d, i) => {
    const college = data.colleges.find((c) => c.studentId === d.studentId && c.deadline === tick.date && collegeLabel(c) === d.college)
    return { key: `${tick.date}:${d.studentId}:${i}`, studentId: d.studentId, student: d.student, what: college?.plan && college.plan !== 'UC' ? `${college.name} · ${college.plan}` : (college?.name ?? d.college), state: college ? STATE[college.status] : undefined }
  })
}

/** Today's dot: the day's meetings in time order, then anything due today. */
function todayRows(data: AppData, today: ISODate, due: SeasonTick | undefined): Row[] {
  const students = new Map(activeStudents(data).map((s) => [s.id, s]))
  const meetings = data.meetings
    .filter((m) => m.date === today && students.has(m.studentId))
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((m): Row => ({ key: `m:${m.id}`, studentId: m.studentId, student: fullName(students.get(m.studentId)!), what: `${formatTime(m.time)} · ${meetingName(m)}`, state: m.status === 'completed' ? 'Held' : 'Meeting' }))
  const tasks = data.tasks
    .filter((t) => t.dueDate === today && isOpen(t) && students.has(t.studentId))
    .map((t): Row => ({ key: `t:${t.id}`, studentId: t.studentId, student: fullName(students.get(t.studentId)!), what: t.title, state: 'Task due' }))
  return [...meetings, ...(due ? deadlineRows(data, due) : []), ...tasks]
}

export function SeasonLine({ season, className }: { season: Season; className?: string }) {
  const data = useData()
  const today = todayISO()
  const laptop = useIsLaptop()
  const [hover, setHover] = useState<string>()
  const [open, setOpen] = useState<string>()
  const dots = useRef(new Map<string, HTMLButtonElement>())
  const line = useRef<HTMLDivElement>(null)
  // Days whose dots would sit closer than 12px share one dot, so it goes by how wide the line really is.
  const [width, setWidth] = useState(1040)
  useLayoutEffect(() => {
    const el = line.current
    if (!el) return
    const fit = () => el.offsetWidth > 0 && setWidth(el.offsetWidth)
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const years = `${season.start.slice(0, 4)}–${season.end.slice(2, 4)}`
  const month = new Date(`${today}T12:00:00`).toLocaleDateString('en-US', { month: 'short' })

  const stops = useMemo((): Stop[] => {
    const dueToday = season.ticks.find((t) => t.date === today)
    const rows = todayRows(data, today, dueToday)
    const now: Stop = { key: 'today', at: season.today, today: true, days: [{ date: today, rows }], name: `Today, ${formatDateLong(today)}${rows.length > 0 ? `, ${rows.length} due or meeting` : ', nothing due'}`, date: `Today, ${formatDate(today)}`, count: rows.length > 0 ? plural(rows.length, 'item') : 'Nothing due' }
    const later = tickStops(season.ticks.filter((t) => t.date !== today), 12 / width).map((stop): Stop => {
      const deadlines = stop.reduce((n, t) => n + t.deadlines.length, 0)
      const students = new Set(stop.flatMap((t) => t.deadlines.map((d) => d.studentId))).size
      const first = formatDate(stop[0].date)
      const last = formatDate(stop[stop.length - 1].date)
      return {
        key: stop[0].date,
        // Never on top of today's dot: a deadline tomorrow sits just after it.
        at: Math.max((stop[0].at + stop[stop.length - 1].at) / 2, season.today + 12 / width),
        days: stop.map((t) => ({ date: t.date, rows: deadlineRows(data, t) })),
        name: `${stop.length > 1 ? `${first} to ${last}` : first}, ${plural(deadlines, 'deadline')}`,
        date: stop.length > 1 ? `${first} – ${last}` : first,
        count: `${plural(deadlines, 'deadline')} · ${plural(students, 'student')}`,
      }
    })
    return [now, ...later]
  }, [data, season, today, width])

  const next = stops.find((s) => !s.today)
  // The next deadline's date is under its dot, always. Where it sits close to today, the two labels open away from each other.
  const close = next !== undefined && next.at - season.today < 0.1
  const labels: { at: number; text: string; anchor?: 'start' | 'end' }[] = [
    { at: 0, text: 'Aug' },
    // On a narrow line the month would run into the date beside it, and the date already says the month.
    ...(season.today > 0.08 && season.today < 0.92 && !(close && width < 500) ? [{ at: season.today, text: month, anchor: close ? ('end' as const) : undefined }] : []),
    ...(next && next.at < 0.92 ? [{ at: next.at, text: formatDate(next.days[0].date), anchor: close ? ('start' as const) : undefined }] : []),
    { at: 1, text: 'May' },
  ]
  const words = `Application year ${years}. ${next ? `Next deadline ${formatDate(next.days[0].date)}` : 'No deadline in the next 60 days'}.`

  const shut = (focus: 'dot' | 'free' | 'none' = 'dot') => {
    const dot = open ? dots.current.get(open) : undefined
    setOpen(undefined)
    if (focus === 'dot') dot?.focus()
    // A press outside: the dot has the focus again unless the press put it on something else.
    else if (focus === 'free') setTimeout(() => !document.activeElement?.matches('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])') && dot?.focus(), 0)
  }
  const move = (e: KeyboardEvent, i: number) => {
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? stops.length - 1 : -1
    if (to < 0 || to >= stops.length || to === i) return
    e.preventDefault()
    dots.current.get(stops[to].key)?.focus()
  }
  const opened = stops.find((s) => s.key === open)

  return (
    <div ref={line} role="group" aria-label={words} data-line="horizontal" data-season-line className={cx('relative h-12', className)}>
      <span aria-hidden data-orientation="horizontal" className="line-thread absolute inset-x-0 top-3 h-[1.5px]" />
      {stops.map((stop, i) => {
        const active = hover === stop.key || open === stop.key
        const merged = stop.days.length > 1
        const left = `${Math.min(1, Math.max(0, stop.at)) * 100}%`
        return (
          <span key={stop.key} className={cx('absolute top-3 -translate-x-1/2 -translate-y-1/2', active ? 'z-20' : stop.today ? 'z-10' : '')} style={{ left }}>
            <button
              ref={(el) => {
                if (el) dots.current.set(stop.key, el)
                else dots.current.delete(stop.key)
              }}
              type="button"
              data-season-dot={stop.today ? 'today' : merged ? 'merged' : 'day'}
              aria-label={stop.name}
              aria-haspopup="dialog"
              aria-expanded={open === stop.key}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(stop.key)}
              onPointerLeave={() => setHover((k) => (k === stop.key ? undefined : k))}
              onFocus={() => setHover(stop.key)}
              onBlur={() => setHover((k) => (k === stop.key ? undefined : k))}
              onKeyDown={(e) => move(e, i)}
              onClick={() => setOpen(open === stop.key ? undefined : stop.key)}
              className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full pointer-coarse:before:absolute pointer-coarse:before:-inset-[10px] pointer-coarse:before:content-['']"
            >
              <span
                aria-hidden
                style={{ transitionDuration: 'var(--duration-press)', ['--i' as string]: Math.min(i, 12) }}
                className={cx(
                  'line-dot block shrink-0 rounded-full transition-[width,height,background-color,box-shadow] motion-reduce:transition-none',
                  stop.today ? 'bg-primary ring-[3px] ring-accent-soft' : active ? 'bg-primary' : 'bg-surface ring-[1.5px] ring-inset ring-line-strong',
                  // 8px to 12px under the pointer or the keys; a dot that holds several days starts a little larger. With reduced motion only the fill changes.
                  stop.today ? (active ? 'h-3 w-3 motion-reduce:h-[9px] motion-reduce:w-[9px]' : 'h-[9px] w-[9px]') : merged ? (active ? 'h-3.5 w-3.5 motion-reduce:h-2.5 motion-reduce:w-2.5' : 'h-2.5 w-2.5') : active ? 'h-3 w-3 motion-reduce:h-2 motion-reduce:w-2' : 'h-2 w-2',
                )}
              />
            </button>
            {/* How many days this dot holds, beside it while it is pointed at. */}
            {merged && hover === stop.key && (
              <span aria-hidden className="nums text-caption pointer-events-none absolute left-full top-1/2 -translate-y-1/2 text-heading">
                {stop.days.length}
              </span>
            )}
            {hover === stop.key && open !== stop.key && (
              <span aria-hidden data-season-label className={cx('float text-caption pointer-events-none absolute bottom-full mb-1 flex flex-col whitespace-nowrap px-3 py-2 text-muted', stop.at < 0.15 ? 'left-0' : stop.at > 0.85 ? 'right-0' : 'left-1/2 -translate-x-1/2')}>
                <span className="nums text-label text-heading">{stop.date}</span>
                <span className="nums">{stop.count}</span>
              </span>
            )}
          </span>
        )
      })}
      {labels.map((l) => (
        <span key={`${l.at}:${l.text}`} aria-hidden className={cx('nums text-caption absolute top-7 whitespace-nowrap text-muted', l.anchor === 'start' ? '-ml-1' : l.anchor === 'end' ? 'ml-1 -translate-x-full' : l.at <= 0.02 ? '' : l.at >= 0.98 ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: `${l.at * 100}%` }}>
          {l.text}
        </span>
      ))}
      {opened && <SeasonPopover stop={opened} today={today} sheet={!laptop} onClose={shut} />}
    </div>
  )
}

/**
 * What a dot opens: on a laptop a small Float page under the dot, on a phone
 * a sheet from the bottom. A heading for each date, one ruled row for each
 * deadline, and the way to those students. Escape or a press outside closes
 * it and gives the focus back to the dot.
 */
function SeasonPopover({ stop, today, sheet, onClose }: { stop: Stop; today: ISODate; sheet: boolean; onClose: (focus?: 'dot' | 'free' | 'none') => void }) {
  const peek = usePeek()
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const rows = stop.days.flatMap((d) => d.rows)
  const students = [...new Set(rows.map((r) => r.studentId))]

  useEffect(() => {
    const el = box.current
    if (!el) return
    ;(el.querySelector<HTMLElement>('[data-season-row]') ?? el).focus({ preventScroll: true })
    const key = (e: globalThis.KeyboardEvent) => {
      // The sheet covers the page on a phone, so Tab stays inside it, as in every other dialog.
      if (e.key === 'Tab' && sheet) {
        const stops = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        e.preventDefault()
        if (stops.length === 0) return el.focus()
        const at = stops.indexOf(document.activeElement as HTMLElement)
        const to = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at === -1 || at === stops.length - 1 ? 0 : at + 1
        stops[to].focus()
        return
      }
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    const away = (e: PointerEvent) => {
      const target = e.target as HTMLElement
      // The dot's own press closes it by its click.
      if (el.contains(target) || target.closest?.('[data-season-dot]')) return
      onClose('free')
    }
    // On a laptop the popover is not modal: when Tab takes the focus out of it, it closes, so it never sits over what has the focus.
    const left = (e: FocusEvent) => {
      const to = e.relatedTarget as HTMLElement | null
      if (sheet || !to || el.contains(to) || to.closest?.('[data-season-dot]')) return
      onClose('none')
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', away, true)
    el.addEventListener('focusout', left)
    return () => {
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('pointerdown', away, true)
      el.removeEventListener('focusout', left)
    }
    // Opened once for this dot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop.key])

  const body: ReactNode = (
    <>
      {stop.days.map((day, i) => (
        <section key={day.date} aria-labelledby={`${id}-${i}`} className={cx(i > 0 && 'mt-4')}>
          <h3 id={`${id}-${i}`} className="nums text-label border-b border-line pb-2 text-heading">
            {stop.today ? 'Today' : formatDateLong(day.date)}
            <span className="font-normal text-muted"> · {stop.today ? formatDateLong(day.date) : away(day.date, today)}</span>
          </h3>
          {day.rows.length === 0 ? (
            <p className="text-row flex min-h-11 items-center border-b border-line text-muted">Nothing due today.</p>
          ) : (
            <ul>
              {day.rows.map((row) => (
                <li key={row.key} className="border-b border-line">
                  <button
                    type="button"
                    data-season-row
                    onClick={() => {
                      onClose('none')
                      peek.open(row.studentId)
                    }}
                    className="row flex min-h-12 w-full items-center gap-3 py-1 text-left"
                  >
                    <Portrait name={row.student} id={row.studentId} size={24} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-row truncate">{row.student}</span>
                      <span className="text-caption truncate text-muted">{row.what}</span>
                    </span>
                    {row.state && <span className="text-caption shrink-0 whitespace-nowrap text-muted">{row.state}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {students.length > 0 && (
        <p className="pt-3">
          {/* Students has no filter for a set of people yet: it opens in deadline order, where these come first, and carries who was asked for. */}
          <Link to={`/app/students?sort=deadline&ids=${students.join(',')}`} className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            See these students
          </Link>
        </p>
      )}
    </>
  )

  if (sheet)
    return createPortal(
      <div className="fixed inset-0 z-50 flex flex-col justify-end">
        <div aria-hidden className="motion-fade absolute inset-0" style={{ background: 'var(--backdrop)' }} />
        <div ref={box} role="dialog" aria-modal aria-label={stop.name} tabIndex={-1} data-season-popover="sheet" className="motion-rise relative max-h-[75dvh] overflow-y-auto overscroll-contain rounded-t-modal bg-surface px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 text-ink shadow-[var(--shadow-float)] focus:outline-none">
          {body}
        </div>
      </div>,
      document.body,
    )
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={stop.name}
      tabIndex={-1}
      data-season-popover
      className="float motion-menu absolute top-8 z-30 max-h-[min(28rem,60dvh)] w-80 overflow-y-auto overscroll-contain p-4 text-ink focus:outline-none"
      style={{ left: `clamp(0px, calc(${stop.at * 100}% - 160px), calc(100% - 320px))` }}
    >
      {body}
    </div>
  )
}
