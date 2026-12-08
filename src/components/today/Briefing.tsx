// "Today's briefing" on Today, one box: at the top the morning summary the
// assistant wrote on the server for this counselor (MorningSummary.tsx, read
// once a day; this file makes no AI call), then up to six count lines, each
// linking to where to act on it (lib/briefing.ts), then the students part: up
// to five students with what changed since the counselor's last working day,
// and a quieter group of students who have gone quiet, each name linking to
// their page. The lines and students are worked out on load from the data
// already in the page, the essays' version dates and word counts, and a few
// who-and-when reads, through the one activity model (shared/studentActivity.ts).
// "N promises overdue" is a count line only when there is no summary to say
// it. "Brief me" opens the assistant's general thread and asks it for the day,
// which it answers from the same model (its student_activity tool).
//
// Not shown on an empty firm or while Getting started shows (Today decides).

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { addDays, toISODate, todayISO } from '../../lib/dates'
import { briefing, briefingStudents, QUIET_DAYS, type BriefingStudent, type EssayChange } from '../../lib/briefing'
import { showOverdueCount } from '../../lib/morningSummary'
import { BRIEF_QUIET_LINE } from '../../../shared/dailyBrief'
import { LOOKBACK_DAYS, lastWorkingDay, studentActivityReport } from '../../../shared/studentActivity'
import { summarizeAll } from '../../lib/derive'
import { inboxContents, inboxSize } from '../../lib/inbox'
import { followUps, meetingsForToday, promisesDue, slippingStudents } from '../../lib/today'
import { essayBackend } from '../../services/essays'
import { useBilling } from '../../services/billing'
import { useActivityExtras } from '../../services/activityReads'
import { useActivityRecords, useStudentActivity } from '../../services/essayActivity'
import { useUnreadInApp } from '../../services/inAppMessages'
import { useMeetingPromises } from '../../services/meetingPromises'
import { useData, useStore } from '../../store/store'
import { openAssistant } from '../agent/AgentPanel'
import { Button, RuledHeading, Section, SectionLink } from '../ui'
import { useDraftNotices, useTranscriptsWaiting } from '../inbox/TranscriptsReady'
import { usePromisesReady } from '../meeting/Promises'
import { MorningSummary, useMorningSummary } from './MorningSummary'
import { draftNeedsPress } from '../../../shared/transcriptView'

export const BRIEF_ME = 'Brief me on today'

/** The firm's essay version dates for the last week, read once when the page opens. Undefined until read, or when they cannot be. */
function useEssayChanges(): readonly EssayChange[] | undefined {
  const account = useStore((s) => s.account)
  const firmId = account.status === 'ready' ? account.firmId : undefined
  const [changes, setChanges] = useState<readonly EssayChange[]>()
  useEffect(() => {
    if (!firmId) return
    let live = true
    const since = `${addDays(todayISO(), -QUIET_DAYS - 1)}T00:00:00Z`
    void essayBackend()
      .changes?.(firmId, since)
      .then((rows) => live && setChanges(rows))
    return () => {
      live = false
    }
  }, [firmId])
  return changes
}

export function Briefing({ unreadStudentMessages: given }: { /** Unread student messages in Platinum. Read from the in-app messages when not given. */ unreadStudentMessages?: number }) {
  const data = useData()
  const inAppUnread = useUnreadInApp()
  const unreadStudentMessages = given ?? inAppUnread
  const essayChanges = useEssayChanges()
  const essaysWithActivity = useStudentActivity().filter((r) => r.kind === 'essay').length
  // The signed-in person's meetings still to confirm as hours. Nothing while billing is not read, or is off.
  const billingOverview = useBilling((s) => s.overview)
  const userId = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const meetingsToConfirm = billingOverview && userId ? billingOverview.entries.filter((e) => e.state === 'to_confirm' && e.source === 'meeting' && e.counselorId === userId).length : undefined
  const transcriptsReady = useTranscriptsWaiting().length
  const notices = useDraftNotices()
  const draftsReady = useMemo(
    () =>
      notices.flatMap((n) => {
        const meeting = data.meetings.find((m) => m.id === n.t.meetingId)
        const student = data.students.find((s) => s.id === n.t.studentId)
        return n.kind === 'ready' && meeting && student ? [{ meetingId: meeting.id, studentId: student.id, firstName: student.firstName }] : []
      }),
    [notices, data.meetings, data.students],
  )
  const draftsStuck = useMemo(
    () =>
      notices.flatMap((n) => {
        const student = data.students.find((s) => s.id === n.t.studentId)
        return draftNeedsPress(n.kind) && student ? [{ meetingId: n.t.meetingId, firstName: student.firstName, kind: n.kind }] : []
      }),
    [notices, data.students],
  )
  const summary = useMorningSummary()
  // Overdue promises, as the "Promises due this week" card counts them; a count line only when no summary says it.
  const promisesReady = usePromisesReady()
  const promisesById = useMeetingPromises((s) => s.byId)
  const withoutSummary = showOverdueCount(summary)
  const promisesOverdue = useMemo(
    () => (withoutSummary && promisesReady ? promisesDue(data, Object.values(promisesById), userId).filter((r) => r.state === 'overdue').length : undefined),
    [withoutSummary, promisesReady, data, promisesById, userId],
  )
  const lines = useMemo(() => {
    const all = summarizeAll(data)
    const today = todayISO()
    return briefing({
      data,
      today,
      meetingsToday: meetingsForToday(data).list.filter((m) => m.when === 'today'),
      draftsWaiting: inboxSize(inboxContents(data)),
      meetingsToConfirm,
      transcriptsReady,
      draftsReady,
      draftsStuck,
      unreadStudentMessages,
      essaysWithActivity,
      essayChanges,
      attention: slippingStudents(all).length,
      followUps: followUps(data, all, today),
      promisesOverdue,
    })
  }, [data, essayChanges, unreadStudentMessages, essaysWithActivity, meetingsToConfirm, transcriptsReady, draftsReady, draftsStuck, promisesOverdue])
  const students = useBriefingStudents()

  return (
    <Section title="Today’s briefing" className="mt-6" action={<Button variant="text" onClick={() => openAssistant(BRIEF_ME)}>Brief me</Button>}>
      <div className="-mt-4">
        <MorningSummary view={summary} />
        {lines.length === 0 ? (
          // Under a summary, "Nothing to summarise", or the students part, the box already says it.
          !students &&
          (summary.kind === 'hidden' || (summary.kind === 'quiet' && summary.text !== BRIEF_QUIET_LINE.no_facts)) && <p className="text-row flex min-h-12 items-center border-b border-line text-muted">Nothing needs you right now.</p>
        ) : (
          <ul aria-label={summary.kind === 'hidden' ? undefined : 'Counts'}>
            {lines.map((line) => (
              <li key={line.key} className="border-b border-line">
                <Link to={line.to} data-briefing={line.key} className="row text-row flex min-h-12 items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                  {line.text}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {students && (
        <div data-briefing-students className={lines.length || summary.kind !== 'hidden' ? 'mt-6' : ''}>
          <RuledHeading level={3} action={<SectionLink to="/app/students" aria-label="More: all students">More</SectionLink>}>
            {students.heading}
          </RuledHeading>
          {students.moved.length > 0 && <StudentLines rows={students.moved} kind="moved" />}
          {students.quiet.length > 0 && (
            <>
              <p className="text-caption mt-4 text-muted" id="briefing-quiet">
                Gone quiet
              </p>
              <StudentLines rows={students.quiet} kind="quiet" labelledBy="briefing-quiet" />
            </>
          )}
        </div>
      )}
    </Section>
  )
}

/** The students part: the one activity model over the records the page holds, since the last working day. No model call. */
function useBriefingStudents() {
  const extras = useActivityExtras()
  const records = useActivityRecords(extras)
  return useMemo(() => {
    const today = todayISO()
    const report = studentActivityReport(records, { since: lastWorkingDay(today), today, dayOf: (at) => toISODate(new Date(at)), lookbackDays: LOOKBACK_DAYS })
    return briefingStudents(report)
  }, [records])
}

function StudentLines({ rows, kind, labelledBy }: { rows: BriefingStudent[]; kind: 'moved' | 'quiet'; labelledBy?: string }) {
  return (
    <ul aria-labelledby={labelledBy} className={kind === 'quiet' ? 'border-t border-line' : undefined}>
      {rows.map((row) => (
        <li key={row.studentId} data-briefing-student={kind} className="flex min-h-12 flex-wrap items-baseline gap-x-2 border-b border-line py-3">
          <Link to={row.to} className="text-row hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center">
            {row.name}
          </Link>
          <span className={kind === 'quiet' ? 'text-body text-muted' : 'text-body'}>{row.words}</span>
        </li>
      ))}
    </ul>
  )
}
