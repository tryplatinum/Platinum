// "Promises due this week" on Today (docs/meetings/PLAN.md 7.2): what was
// agreed in the counselor's own meetings that is overdue or due in the next 7
// days, overdue first. Each line: who, what, when, the student, and Done,
// Remind (for a student's or a parent's promise; it drafts and waits for
// approval, never sends) and Open meeting. Hidden when there is nothing, and
// before promises can be read. Counselors only.

import { useMemo } from 'react'
import { findStudent } from '../../lib/derive'
import { promisesDue } from '../../lib/today'
import { useMeetingPromises } from '../../services/meetingPromises'
import { useData, useStore } from '../../store/store'
import { PromiseList, usePromisesReady } from '../meeting/Promises'
import { Section } from '../ui'

/** As many as fit beside the schedule; the rest are on each student's Meetings tab. */
const SHOWN = 6

export function PromisesDueCard() {
  const data = useData()
  const ready = usePromisesReady()
  const byId = useMeetingPromises((s) => s.byId)
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const rows = useMemo(() => (ready ? promisesDue(data, Object.values(byId), me) : []), [ready, data, byId, me])
  if (rows.length === 0) return null
  const overdue = rows.filter((r) => r.state === 'overdue').length
  return (
    <div data-promises-due>
      <Section title="Promises due this week" count={rows.length} sub={overdue > 0 ? <span className="text-bad">{overdue} overdue</span> : undefined}>
        <div className="-mt-4 [&>ul]:border-t-0">
          <PromiseList promises={rows.slice(0, SHOWN).map((r) => r.promise)} student={(p) => findStudent(data, p.studentId)} where="today" label="Promises due this week" />
        </div>
      </Section>
    </div>
  )
}
