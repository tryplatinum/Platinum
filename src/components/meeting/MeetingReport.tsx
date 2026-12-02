// The record of a completed meeting once its drafts are settled: what was
// decided, how its tasks are going now, what went to the parents and to the
// student, and what changed in the profile. Read-only.

import { useState } from 'react'
import { formatDate, formatDateLong } from '../../lib/dates'
import { findParent, taskProgress, tasksFromMeeting } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { useData } from '../../store/store'
import type { Meeting, Student } from '../../types'
import { TaskStateRow } from '../TaskRows'
import { ApprovalStamp, Paper } from '../ui'
import { SummaryCards } from './MeetingReview'

export function MeetingReport({ meeting, student }: { meeting: Meeting; student: Student }) {
  const data = useData()
  const [reading, setReading] = useState<string>()
  const tasks = tasksFromMeeting(data, meeting.id)
  const progress = taskProgress(tasks)
  const sent = data.reports.filter((r) => r.meetingId === meeting.id && r.status === 'sent')
  const applied = meeting.ai?.profileChanges.filter((c) => c.review === 'approved') ?? []
  const notesApproved = meeting.ai?.notesReview === 'approved'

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
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-label font-sans text-heading">Tasks</h3>
          {tasks.length > 0 && (
            <span className="nums text-caption text-muted">
              {progress.done} of {progress.total} done{progress.late > 0 && <span className="text-bad"> · {progress.late} late</span>}
            </span>
          )}
        </div>
        {tasks.length === 0 ? (
          <p className="text-body mt-1 text-muted">None.</p>
        ) : (
          <ul className="mt-1">
            {tasks.map((t) => (
              <TaskStateRow key={t.id} task={t} student={student} />
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="text-label font-sans text-heading">Parent update</h3>
        {sent.length === 0 ? (
          <p className="text-body mt-1 text-muted">Not sent.</p>
        ) : (
          sent.map((r) => {
            const parent = findParent(student, r.parentId)
            return (
              <div key={r.id} className="mt-1 flex flex-col items-start gap-2">
                <p className="text-body">
                  Sent to {parent?.name ?? 'a parent'}, {formatDate(r.sentOn ?? r.createdOn)}.{' '}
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
          <h3 className="text-label font-sans text-heading">Profile changes</h3>
          <p className="text-body mt-1">{applied.map((c) => `${c.label} → ${c.to}`).join('; ')}</p>
        </div>
      )}

      {meeting.recap?.review === 'approved' && (
        <div className="flex flex-col gap-2">
          <h3 className="text-label font-sans text-heading">Recap for {student.firstName}</h3>
          <Paper to={`To ${student.firstName}`}>{meeting.recap.summary}</Paper>
        </div>
      )}
    </div>
  )
}

/** "Tuesday, Nov 10 · UC essays and campus list" */
export const meetingHeading = (m: Meeting) => `${formatDateLong(m.date)} · ${m.title}`
