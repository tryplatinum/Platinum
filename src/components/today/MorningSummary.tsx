// The morning summary at the top of "Today's briefing" (docs/daily-brief/PLAN.md
// section 8): up to five short lines the assistant wrote from the counselor's
// own caseload this morning, each a link to where to act, then "Written this
// morning at 8:02" and Write again. With no summary, one quiet line says why;
// with the feature off, nothing at all. The count lines follow in the same box
// (Briefing.tsx).
//
// Counselors only: it is part of Today, never of a student, parent or link page.
// While the first answer is on its way the rows it needs are held (as many as
// this device saw last), and rows it does not need close by height, so nothing
// under the box jumps.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { rowsShown, summaryView, type SummaryLine, type SummaryView } from '../../lib/morningSummary'
import { briefKey, loadBrief, rememberRows, rowsToHold, useDailyBrief, writeAgain } from '../../services/dailyBrief'
import { useStore } from '../../store/store'
import { Spark } from '../Logo'
import { Reveal } from '../motion'
import { Button, Skeleton } from '../ui'

/** The summary as the page should show it now; asks the server on the first open of the day. */
export function useMorningSummary(): SummaryView {
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const userId = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const key = briefKey(firmId, userId)
  const [reserve] = useState(() => rowsToHold(firmId, userId))
  const state = useDailyBrief()
  useEffect(() => {
    if (key) void loadBrief(key)
  }, [key])
  const fresh = Boolean(key) && state.key === key
  const view = summaryView({ answer: fresh ? state.answer : undefined, pending: fresh ? state.pending : Boolean(key), rewriting: fresh && state.rewriting, reserve })
  const shown = rowsShown(view)
  useEffect(() => {
    if (shown !== undefined) rememberRows(shown, firmId, userId)
  }, [shown, firmId, userId])
  return view
}

const BAR_WIDTHS = ['w-3/5', 'w-4/5', 'w-1/2', 'w-2/3', 'w-2/5']

function Line({ line, first }: { line: SummaryLine; first: boolean }) {
  const body = (
    <>
      {first && <Spark size={14} />}
      {/* Two lines at most on a phone, one on a laptop; the whole line is still the link's name. */}
      <span className="min-w-0 line-clamp-2 lg:line-clamp-1">{line.text}</span>
    </>
  )
  return line.to ? (
    <Link to={line.to} title={line.text} data-summary-line className="row text-row flex min-h-12 items-center gap-2 py-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
      {body}
    </Link>
  ) : (
    <span title={line.text} data-summary-line className="text-row flex min-h-12 items-center gap-2 py-2">
      {body}
    </span>
  )
}

export function MorningSummary({ view }: { view: SummaryView }) {
  const said = useDailyBrief((s) => s.said)
  const box = useRef<HTMLDivElement>(null)
  // The most rows held so far: a row no longer needed closes by height instead of vanishing.
  const wanted = view.kind === 'loading' ? view.rows : view.kind === 'lines' ? view.lines.length : 0
  const [slots, setSlots] = useState(wanted)
  if (wanted > slots) setSlots(wanted)
  const loading = view.kind === 'loading'

  const again = async () => {
    await writeAgain()
    // Write again stays focused while it works; if it is gone now (none left), focus stays in the summary.
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) box.current?.focus({ preventScroll: true })
    })
  }
  const button = view.kind === 'lines' || view.kind === 'quiet' ? view.again : undefined
  const againButton = button?.show ? (
    <Button variant="text" busy={button.busy} aria-label={button.aria} onClick={() => void again()}>
      {button.label}
    </Button>
  ) : null

  return (
    <div ref={box} tabIndex={-1} data-morning-summary={view.kind} className="outline-none">
      {slots > 0 && (
        <ul aria-label="Morning summary" aria-busy={loading || undefined}>
          {Array.from({ length: slots }, (_, i) => {
            const line = view.kind === 'lines' ? view.lines[i] : undefined
            const open = loading ? i < view.rows : Boolean(line)
            return (
              <li key={i} aria-hidden={open ? undefined : true}>
                <Reveal open={open}>
                  <div className="border-b border-line">
                    {line ? (
                      <Line line={line} first={i === 0} />
                    ) : (
                      <div className="flex min-h-12 items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                        <Skeleton className={`h-3.5 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
                      </div>
                    )}
                  </div>
                </Reveal>
              </li>
            )
          })}
        </ul>
      )}
      {(loading || view.kind === 'lines') && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line py-1">
          {view.kind === 'lines' ? (
            <>
              {view.written && <p className="text-caption text-muted">{view.written}</p>}
              {againButton}
            </>
          ) : (
            <Skeleton className="h-3 w-44" />
          )}
        </div>
      )}
      {view.kind === 'lines' && view.note && <p className="text-caption flex min-h-10 items-center border-b border-line py-1 text-muted">{view.note}</p>}
      {view.kind === 'quiet' && (
        <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line py-1">
          <p className="text-row text-muted">{view.text}</p>
          {againButton}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  )
}
