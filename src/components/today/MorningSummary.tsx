// The morning summary at the top of "Today's briefing" (docs/daily-brief/PLAN.md
// section 8): one short paragraph the assistant wrote from the counselor's own
// caseload this morning, its sentences in order, each with a link a quiet inline
// link to where to act, then "Written this morning at 8:02" and Write again. With no summary, one quiet line says why;
// with the feature off, nothing at all. The count lines follow in the same box
// (Briefing.tsx).
//
// Counselors only: it is part of Today, never of a student, parent or link page.
// While the first answer is on its way its lines of text are held (3 for a
// summary, 1 for a quiet line, as this device saw last), and the paragraph keeps
// at least that height, so nothing under the box jumps.

import { useEffect, useRef, useState } from 'react'
import { LINE_PX, PARAGRAPH_ROWS, rowsShown, summaryView, type SummaryView } from '../../lib/morningSummary'
import { briefKey, loadBrief, rememberRows, rowsToHold, useDailyBrief, writeAgain } from '../../services/dailyBrief'
import { useStore } from '../../store/store'
import { Reveal } from '../motion'
import { Button, Skeleton } from '../ui'
import { SummaryParagraph } from './SummaryParagraph'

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


export function MorningSummary({ view }: { view: SummaryView }) {
  const said = useDailyBrief((s) => s.said)
  const box = useRef<HTMLDivElement>(null)
  // The most lines of text held so far: the box never shrinks under a reader while it loads.
  const wanted = view.kind === 'loading' ? view.rows : view.kind === 'lines' ? PARAGRAPH_ROWS : 0
  const [slots, setSlots] = useState(wanted)
  if (wanted > slots) setSlots(wanted)
  const loading = view.kind === 'loading'
  const held = view.kind === 'loading' ? view.rows : 0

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
        <Reveal open={loading || view.kind === 'lines'}>
          {/* One block: a screen reader reads the paragraph through, each link by its own sentence. */}
          <div role="group" aria-label="Morning summary" aria-busy={loading || undefined} className="border-b border-line py-3" style={{ minHeight: slots * LINE_PX + 24 }}>
            {view.kind === 'lines' ? (
              <SummaryParagraph lines={view.lines} />
            ) : (
              <div aria-hidden className="flex flex-col">
                {Array.from({ length: held }, (_, i) => (
                  <div key={i} className="flex items-center" style={{ height: LINE_PX }}>
                    <Skeleton className={`h-3.5 ${i === held - 1 && held > 1 ? 'w-3/5' : i % 2 ? 'w-11/12' : 'w-full'}`} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </Reveal>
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
