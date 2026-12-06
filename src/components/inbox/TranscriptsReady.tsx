// "Transcript ready" in the Inbox (and on Today): one row a ready transcript
// whose meeting has no drafts yet, with "Draft follow-ups" (today's drafting,
// fed the transcript in compact form), Open, and "Not now". The row names the
// student, the meeting and its source; it never shows a word of the
// transcript. It leaves once the meeting has drafts, after 14 days, or when put
// aside here (remembered on this device). Nothing while recording is off.

import { useMemo, useState } from 'react'
import { transcriptsWaiting, SOURCE_LABEL, sideOnly, CAPTURE_LABEL, type TranscriptSummary } from '../../../shared/transcriptView'
import { formatDateLong, formatTimestamp } from '../../lib/dates'
import { fullName } from '../../lib/derive'
import { meetingName } from '../../lib/meetingName'
import { dismissTranscript, useTranscripts } from '../../services/transcripts'
import { useRecorder } from '../../services/recorder'
import { useData } from '../../store/store'
import { DraftFollowUps, TranscriptModal, drafted, useTranscriptMeeting } from '../meeting/Transcript'
import { Button, cx } from '../ui'
import type { ID } from '../../types'

/** The ready transcripts waiting for follow-ups, newest first (one student's when given). Empty while recording is off. */
export function useTranscriptsWaiting(studentId?: ID): TranscriptSummary[] {
  const data = useData()
  const on = useRecorder((s) => s.status?.on === true)
  const shown = useTranscripts((s) => s.byMeeting)
  const dismissed = useTranscripts((s) => s.dismissed)
  return useMemo(() => {
    if (!on) return []
    const meetings = data.meetings.filter((m) => data.students.some((s) => s.id === m.studentId && !s.archived)).map((m) => ({ id: m.id, studentId: m.studentId, drafted: drafted(m) }))
    return transcriptsWaiting(shown, meetings, dismissed).filter((t) => !studentId || t.studentId === studentId)
  }, [on, data.meetings, data.students, shown, dismissed, studentId])
}

export function TranscriptsReady({ studentId, className }: { studentId?: ID; className?: string }) {
  const rows = useTranscriptsWaiting(studentId)
  if (rows.length === 0) return null
  return (
    <ul aria-label="Transcripts ready" data-transcripts-ready className={cx('motion-fade flex flex-col', className)}>
      {rows.map((t) => (
        <ReadyRow key={t.id} t={t} />
      ))}
    </ul>
  )
}

function ReadyRow({ t }: { t: TranscriptSummary }) {
  const { meeting, student } = useTranscriptMeeting(t)
  const [open, setOpen] = useState(false)
  if (!meeting || !student) return null
  return (
    <li className="flex flex-col gap-1 border-b border-line py-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span data-row-kind className="text-caption shrink-0 font-medium text-heading">Transcript ready</span>
        <span className="text-row min-w-0 truncate">{fullName(student)}</span>
      </div>
      <p className="text-caption min-w-0 text-muted">
        {meetingName(meeting)} · {formatDateLong(meeting.date)} · {SOURCE_LABEL[t.source]}
        {sideOnly(t) ? ` · ${CAPTURE_LABEL.mic}` : ''}
        {t.readyAt ? ` · ready ${formatTimestamp(t.readyAt)}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
        <DraftFollowUps meeting={meeting} />
        <Button variant="text" onClick={() => setOpen(true)} aria-label={`Open the transcript of ${fullName(student)}’s meeting`}>
          Open
        </Button>
        <Button variant="text" onClick={() => dismissTranscript(t.id)} aria-label={`Not now: remove ${fullName(student)}’s transcript from the Inbox`}>
          Not now
        </Button>
      </div>
      {open && <TranscriptModal transcriptId={t.id} meeting={meeting} student={student} onClose={() => setOpen(false)} />}
    </li>
  )
}
