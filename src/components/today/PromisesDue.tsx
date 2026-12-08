// "Promises due this week" on Today (docs/meetings/PLAN.md 7.2): what was
// agreed in the counselor's own meetings that is overdue or due in the next 7
// days, overdue first. Each line: who, what, when, the student, and Done,
// Remind (for a student's or a parent's promise; it drafts and waits for
// approval, never sends) and Open meeting. Hidden when there is nothing, and
// before promises can be read. Counselors only.

import { useEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { findStudent } from '../../lib/derive'
import { promisesDue } from '../../lib/today'
import { useMeetingPromises } from '../../services/meetingPromises'
import { useData, useStore } from '../../store/store'
import { PromiseList, usePromisesReady } from '../meeting/Promises'
import { focusNear, reducedMotion } from '../motion'
import { Section } from '../ui'

/** The card's id: a briefing or summary line about promises links to `/app/today#promises-due`. */
export const PROMISES_DUE_ID = 'promises-due'

/** As many as fit beside the schedule; the rest are on each student's Meetings tab. */
const SHOWN = 6

export function PromisesDueCard() {
  const data = useData()
  const ready = usePromisesReady()
  const byId = useMeetingPromises((s) => s.byId)
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const rows = useMemo(() => (ready ? promisesDue(data, Object.values(byId), me) : []), [ready, data, byId, me])
  const box = useRef<HTMLDivElement>(null)
  // Arrived from a line that links here (on this page, so the browser does not scroll by itself): scroll to the card and move focus to it.
  const { hash, key } = useLocation()
  const shown = rows.length > 0
  useEffect(() => {
    if (hash !== `#${PROMISES_DUE_ID}` || !shown || !box.current) return
    box.current.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
    focusNear(box.current)
  }, [hash, key, shown])
  if (!shown) return null
  const overdue = rows.filter((r) => r.state === 'overdue').length
  return (
    <div data-promises-due ref={box} tabIndex={-1} className="scroll-mt-6 outline-none">
      <Section id={PROMISES_DUE_ID} title="Promises due this week" count={rows.length} sub={overdue > 0 ? <span className="text-bad">{overdue} overdue</span> : undefined}>
        <div className="-mt-4 [&>ul]:border-t-0">
          <PromiseList promises={rows.slice(0, SHOWN).map((r) => r.promise)} student={(p) => findStudent(data, p.studentId)} where="today" label="Promises due this week" />
        </div>
      </Section>
    </div>
  )
}
