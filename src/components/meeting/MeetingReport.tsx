// The record of a completed meeting once its drafts are settled: what was
// decided, how its tasks are going now, what went to the parents and to the
// student, what changed in the profile, and the messages sent from it (each
// linking to Messages). Read-only.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate, formatDateLong, formatTimestamp } from '../../lib/dates'
import { untitled } from '../../lib/meetingName'
import { findParent, taskProgress, tasksFromMeeting } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { SENT_STATE_LABEL, sentFromMeeting } from '../../lib/meetingHistory'
import { reportSendState } from '../../lib/undoSend'
import { useData } from '../../store/store'
import type { Meeting, Student } from '../../types'
import { TaskStateRow } from '../TaskRows'
import { ApprovalStamp, Paper, RuledHeading } from '../ui'
import { SummaryCards } from './MeetingReview'
import { TranscriptLine } from './Transcript'
import { WhatWasAgreed } from './WhatWasAgreed'

export function MeetingReport({ meeting, student }: { meeting: Meeting; student: Student }) {
  const data = useData()
  const [reading, setReading] = useState<string>()
  const tasks = tasksFromMeeting(data, meeting.id)
  const progress = taskProgress(tasks)
  const sent = data.reports.filter((r) => r.meetingId === meeting.id && r.status === 'sent')
  const applied = meeting.ai?.profileChanges.filter((c) => c.review === 'approved') ?? []
  const notesApproved = meeting.ai?.notesReview === 'approved'
  const fromIt = sentFromMeeting(data, meeting)

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        {meeting.ai && notesApproved ? (
          <SummaryCards ai={meeting.ai} />
        ) : meeting.transcript ? (
          <Paper>{meeting.transcript.slice(0, 280) + (meeting.transcript.length > 280 ? '…' : '')}</Paper>
        ) : (
          <p className="text-body text-muted">No notes.</p>
        )}
        {meeting.ai?.notesApproval && <ApprovalStamp approval={meeting.ai.notesApproval} />}
        <TranscriptLine meeting={meeting} student={student} />
      </div>

      <WhatWasAgreed meeting={meeting} student={student} />

      <div>
        <RuledHeading
          level={3}
          action={
            tasks.length > 0 && (
              <span className="nums text-caption font-normal text-muted">
                {progress.done} of {progress.total} done{progress.late > 0 && <span className="text-bad"> · {progress.late} late</span>}
              </span>
            )
          }
        >
          Tasks
        </RuledHeading>
        {tasks.length === 0 ? (
          <p className="text-body mt-3 text-muted">None.</p>
        ) : (
          <ul>
            {tasks.map((t) => (
              <TaskStateRow key={t.id} task={t} student={student} />
            ))}
          </ul>
        )}
      </div>

      <div>
        <RuledHeading level={3}>Parent update</RuledHeading>
        {sent.length === 0 ? (
          <p className="text-body mt-3 text-muted">Not sent.</p>
        ) : (
          sent.map((r) => {
            const parent = findParent(student, r.parentId)
            return (
              <div key={r.id} className="mt-3 flex flex-col items-start gap-2">
                <p className="text-body">
                  {/* The report is marked sent at approval; its message says whether it has gone yet. */}
                  {(() => {
                    const state = reportSendState(data, r)
                    const name = parent?.name ?? 'a parent'
                    if (state === 'sending') return `Approved. Sending to ${name}.`
                    if (state === 'not_sent') return <span className="text-bad">Approved, but not sent to {name}. Messages has the reason.</span>
                    return `Sent to ${name}, ${formatDate(r.sentOn ?? r.createdOn)}.`
                  })()}{' '}
                  <button type="button" className="text-label text-accent hover:underline" onClick={() => setReading(reading === r.id ? undefined : r.id)} aria-expanded={reading === r.id}>
                    {reading === r.id ? 'Hide' : 'Read'}
                  </button>
                </p>
                {reading === r.id && (
                  <Paper to={`To ${parent?.name ?? 'a parent'} · ${CHANNEL_LABEL[r.channel]} · ${LANGUAGE_LABEL[r.language]}`} lang={r.language}>
                    {r.bodyLocal ?? r.bodyEn}
                    {r.bodyLocal && (
                      <span lang="en" className="mt-4 block border-t border-paper-edge pt-4">
                        <span className="text-caption block text-muted">English</span>
                        {r.bodyEn}
                      </span>
                    )}
                  </Paper>
                )}
              </div>
            )
          })
        )}
      </div>

      {applied.length > 0 && (
        <div>
          <RuledHeading level={3}>Profile changes</RuledHeading>
          <p className="text-body mt-3">{applied.map((c) => `${c.label} → ${c.to}`).join('; ')}</p>
        </div>
      )}

      {meeting.recap?.review === 'approved' && (
        <div className="flex flex-col gap-3">
          <RuledHeading level={3}>Recap for {student.firstName}</RuledHeading>
          <Paper to={`To ${student.firstName}`}>{meeting.recap.summary}</Paper>
        </div>
      )}

      <div data-sent-from-meeting>
        <RuledHeading level={3}>Sent from this meeting</RuledHeading>
        {fromIt.length === 0 ? (
          <p className="text-body mt-3 text-muted">Nothing yet.</p>
        ) : (
          <ul className="mt-2">
            {fromIt.map((m) => (
              <li key={m.id} className="text-body flex flex-wrap items-baseline gap-x-2">
                <Link to={m.to} className="inline-flex min-h-8 items-center text-ink hover:text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                  {m.text}
                </Link>
                <span className={m.state === 'failed' ? 'text-caption text-bad' : 'text-caption text-muted'}>
                  {SENT_STATE_LABEL[m.state]}, {formatTimestamp(m.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** "Tuesday, Nov 10 · UC essays and campus list" */
/** The day and what it was about. An untitled meeting is its day alone: "Meeting on Thursday, December 3". */
export const meetingHeading = (m: Meeting) => (untitled(m) ? `Meeting on ${formatDateLong(m.date)}` : `${formatDateLong(m.date)} · ${m.title}`)
