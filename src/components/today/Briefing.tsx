// "Today's briefing" on Today: up to six lines, each a count that links to
// where to act on it (lib/briefing.ts). Worked out on load from the data
// already in the page and the essays' version dates; no AI call. "Brief me"
// opens the assistant's general thread and asks it for the day.
//
// Not shown on an empty firm or while Getting started shows (Today decides).

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { addDays, todayISO } from '../../lib/dates'
import { briefing, QUIET_DAYS, type EssayChange } from '../../lib/briefing'
import { summarizeAll } from '../../lib/derive'
import { inboxContents, inboxSize } from '../../lib/inbox'
import { followUps, meetingsForToday, slippingStudents } from '../../lib/today'
import { essayBackend } from '../../services/essays'
import { useBilling } from '../../services/billing'
import { useStudentActivity } from '../../services/essayActivity'
import { useUnreadInApp } from '../../services/inAppMessages'
import { useData, useStore } from '../../store/store'
import { openAssistant } from '../agent/AgentPanel'
import { Button, Section } from '../ui'
import { useDraftNotices, useTranscriptsWaiting } from '../inbox/TranscriptsReady'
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
    })
  }, [data, essayChanges, unreadStudentMessages, essaysWithActivity, meetingsToConfirm, transcriptsReady, draftsReady, draftsStuck])

  return (
    <Section title="Today’s briefing" className="mt-6" action={<Button variant="text" onClick={() => openAssistant(BRIEF_ME)}>Brief me</Button>}>
      {lines.length === 0 ? (
        <p className="text-row -mt-4 flex min-h-12 items-center border-b border-line text-muted">Nothing needs you right now.</p>
      ) : (
        <ul className="-mt-4">
          {lines.map((line) => (
            <li key={line.key} className="border-b border-line">
              <Link to={line.to} data-briefing={line.key} className="row text-row flex min-h-12 items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                {line.text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
