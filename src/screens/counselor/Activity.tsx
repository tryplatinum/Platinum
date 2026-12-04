// Activity log for the firm: one line for each day, newest first, filterable,
// with Load more beyond the 300 rows kept in memory.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Line, type LineEntry } from '../../components/Line'
import { PageHelp } from '../../components/PageHelp'
import { Button, Empty, PageHeader, RuledHeading, Section, textSelectClass, usePageTitle } from '../../components/ui'
import { ACTIVITY_LIMIT, loadOlderActivity } from '../../data/repo'
import { formatDateLong, toISODate, type ISODate } from '../../lib/dates'
import { activeStudents, findStudent, fullName } from '../../lib/derive'
import { useData, useStore } from '../../store/store'
import type { ActivityEvent, Actor, AppData, ID } from '../../types'

const PAGE = 50

type ActionFilter = 'all' | 'approved' | 'discarded' | 'sent' | 'failed' | 'other'

const ACTION_OPTIONS: { value: ActionFilter; label: string }[] = [
  { value: 'all', label: 'All actions' },
  { value: 'approved', label: 'Approvals' },
  { value: 'discarded', label: 'Discards / cancels' },
  { value: 'sent', label: 'Sends' },
  { value: 'failed', label: 'Failures' },
  { value: 'other', label: 'Other' },
]

function actionOf(text: string): ActionFilter {
  const t = text.toLowerCase()
  if (t.startsWith('approved') || t.includes('approved a ')) return 'approved'
  if (t.startsWith('cancelled') || t.startsWith('canceled') || t.includes('discard')) return 'discarded'
  if (t.startsWith('sent a ') || t.startsWith('sent ')) return 'sent'
  if (t.startsWith('failed')) return 'failed'
  return 'other'
}

function whoDidIt(actor: Actor, counselorName: string): string {
  if (actor === 'system') return 'System'
  if (actor === 'counselor') return counselorName || 'Counselor'
  if (actor === 'ai') return 'AI'
  if (actor === 'student') return 'Student'
  if (actor === 'parent') return 'Parent'
  return actor
}

export default function Activity() {
  const data = useData()
  const account = useStore((s) => s.account)
  const firmId = account.status === 'ready' ? account.firmId : undefined
  const [studentId, setStudentId] = useState('')
  const [action, setAction] = useState<ActionFilter>('all')
  const [extra, setExtra] = useState<ActivityEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [exhausted, setExhausted] = useState(false)
  const [failed, setFailed] = useState(false)
  usePageTitle('Activity')
  const [shown, setShown] = useState(PAGE)

  const merged = useMemo(() => {
    const byId = new Map<string, ActivityEvent>()
    for (const e of [...extra, ...data.activity]) byId.set(e.id, e)
    return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at))
  }, [data.activity, extra])

  const filtered = useMemo(() => {
    return merged.filter((e) => {
      if (studentId && e.studentId !== studentId) return false
      if (action !== 'all' && actionOf(e.text) !== action) return false
      return true
    })
  }, [merged, studentId, action])

  const visible = filtered.slice(0, shown)
  const canShowMoreInMemory = shown < filtered.length
  // The server can only hold older entries when this page was given as many as it loads at once.
  const mayHaveOlder = data.activity.length >= ACTIVITY_LIMIT

  const loadMore = async () => {
    if (canShowMoreInMemory) {
      setShown((n) => n + PAGE)
      return
    }
    if (!firmId || exhausted || busy) return
    const oldest = merged[merged.length - 1]
    if (!oldest) {
      setExhausted(true)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      const rows = await loadOlderActivity(firmId, oldest.at, PAGE, studentId || undefined)
      if (rows.length === 0) setExhausted(true)
      else {
        setExtra((prev) => [...prev, ...rows])
        setShown((n) => n + PAGE)
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // One line for each day, newest day first.
  const days: { day: string; events: ActivityEvent[] }[] = []
  for (const e of visible) {
    // The day as the counselor's clock has it, not the server's.
    const day = toISODate(new Date(e.at))
    if (days.at(-1)?.day === day) days.at(-1)!.events.push(e)
    else days.push({ day, events: [e] })
  }
  const filtering = Boolean(studentId) || action !== 'all'

  return (
    <>
      <PageHeader title="Activity" help={<PageHelp page="activity" />} />
      <Section
        label="Log"
        className="max-w-[680px]"
      >
        {/* The filters and how many entries pass them, on one ruled row. */}
        <div className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line pb-3">
          <select aria-label="Filter by student" className={textSelectClass} value={studentId} onChange={(e) => { setStudentId(e.target.value); setShown(PAGE); setExhausted(false) }}>
            <option value="">All students</option>
            {activeStudents(data).map((s) => (
              <option key={s.id} value={s.id}>
                {fullName(s)}
              </option>
            ))}
          </select>
          <select aria-label="Filter by action" className={textSelectClass} value={action} onChange={(e) => { setAction(e.target.value as ActionFilter); setShown(PAGE) }}>
            {ACTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="nums text-caption ml-auto text-muted" role="status">
            {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>
        {visible.length === 0 ? (
          <Empty title={filtering ? 'Nothing matches.' : 'Nothing has happened yet. What you and your team add, approve and send will be listed here.'}>
            {filtering && (
              <Button
                onClick={() => {
                  setStudentId('')
                  setAction('all')
                  setShown(PAGE)
                }}
              >
                Clear filters
              </Button>
            )}
          </Empty>
        ) : (
          <div className="flex flex-col gap-8">
            {days.map((d) => (
              <div key={d.day}>
                <RuledHeading count={d.events.length}>{formatDateLong(d.day as ISODate)}</RuledHeading>
                <Line times label={formatDateLong(d.day as ISODate)} entries={d.events.map((e) => entryOf(e, data, data.firm.counselorName))} />
              </div>
            ))}
          </div>
        )}
        {(canShowMoreInMemory || (mayHaveOlder && !exhausted && firmId)) && visible.length > 0 && (
          <div className="mt-6">
            <Button onClick={() => void loadMore()} busy={busy}>
              Load more
            </Button>
            {failed && (
              <p role="alert" className="text-body mt-2 text-bad">
                Older activity could not be loaded.
              </p>
            )}
          </div>
        )}
      </Section>
    </>
  )
}

/** One thing that happened, on one line: the time, who did it and the sentence, the student. */
const IMPORT_LINE = / imported \d+ students? from a spreadsheet$/

function entryOf(event: ActivityEvent, data: AppData, counselorName: string): LineEntry {
  const student = findStudent(data, event.studentId as ID)
  return {
    key: event.id,
    kind: 'past',
    when: new Date(event.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    title: (
      <span className="text-body font-normal text-ink">
        <span className="text-caption mr-2 text-muted">{whoDidIt(event.actor, counselorName)}</span>
        {event.text}
      </span>
    ),
    // An import is about many students: it is stored under the first of them, and naming that one here misleads.
    action: student && !IMPORT_LINE.test(event.text) && (
      <Link to={`/app/students/${student.id}`} className="text-label text-accent hover:underline">
        {fullName(student)}
      </Link>
    ),
  }
}
