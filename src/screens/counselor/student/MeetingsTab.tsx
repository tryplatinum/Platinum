// A student's meetings. Main column: the most recent meeting as a full report
// (or its review, if drafts are waiting), then past meetings. Right column: the
// upcoming meeting with its brief.

import { useState } from 'react'
import { LogMeetingModal, MeetingFormModal } from '../../../components/forms'
import { BriefCard } from '../../../components/meeting/BriefCard'
import { MeetingReport, meetingHeading } from '../../../components/meeting/MeetingReport'
import { MeetingReview } from '../../../components/meeting/MeetingReview'
import { removeMeeting } from '../../../lib/meetings'
import { Line } from '../../../components/Line'
import { Button, Empty, Section, useConfirm } from '../../../components/ui'
import { formatDate, formatDateLong, formatTime } from '../../../lib/dates'
import { meetingBuckets, meetingOneLine, pendingInMeeting, taskProgress, tasksFromMeeting } from '../../../lib/derive'
import { useData } from '../../../store/store'
import type { Student } from '../../../types'

export default function MeetingsTab({ student }: { student: Student }) {
  const data = useData()
  const confirm = useConfirm()
  const [modal, setModal] = useState<'log' | 'schedule'>()
  const [viewing, setViewing] = useState<string>()
  const [showAll, setShowAll] = useState(false)
  const { upcoming, later, recent, past } = meetingBuckets(data, student.id)
  const needsDrafting = recent && !recent.ai && !recent.recap
  const reviewing = recent && (pendingInMeeting(recent) > 0 || (needsDrafting && recent.transcript))

  const shown = showAll ? past : past.slice(0, 4)
  return (
    <div className="grid grid-cols-1 items-start gap-12 xl:grid-cols-[minmax(0,600px)_304px] xl:gap-16">
      <div className="flex min-w-0 flex-col gap-12">
        {recent ? (
          <Section title={meetingHeading(recent)}>
            <p className="text-caption -mt-3 mb-4 text-muted">
              {recent.durationMin} min{recent.location && ` · ${recent.location}`}
              {recent.ai?.notesApproval && ` · notes approved by ${recent.ai.notesApproval.by}, ${formatDate(recent.ai.notesApproval.at.slice(0, 10))}`}
            </p>
            {reviewing ? <MeetingReview meeting={recent} student={student} /> : <MeetingReport meeting={recent} student={student} />}
          </Section>
        ) : (
          <Empty title="No meetings yet.">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setModal('log')}>Log a meeting</Button>
              {!upcoming && (
                <Button variant="text" onClick={() => setModal('schedule')}>
                  Schedule
                </Button>
              )}
            </div>
          </Empty>
        )}

        {past.length > 0 && (
          <Section title="Past meetings" count={past.length}>
            <Line
              times
              label="Past meetings"
              entries={shown.map((m) => {
                const progress = taskProgress(tasksFromMeeting(data, m.id))
                const open = viewing === m.id
                // An older meeting can still have drafts waiting: its row says so and opens the review, not the report.
                const waiting = pendingInMeeting(m)
                return {
                  key: m.id,
                  kind: waiting > 0 ? 'ai' : 'past',
                  when: formatDate(m.date),
                  title: m.title,
                  caption: waiting > 0 ? <span className="text-accent">{waiting} to review</span> : `${meetingOneLine(m)}${progress.total ? ` · ${progress.done} of ${progress.total} tasks done` : ''}`,
                  action: (
                    <Button variant="text" onClick={() => setViewing(open ? undefined : m.id)} aria-expanded={open} aria-label={`${open ? 'Hide' : waiting > 0 ? 'Review' : 'View report of'} the ${formatDate(m.date)} meeting`}>
                      {open ? 'Hide' : waiting > 0 ? 'Review' : 'View'}
                    </Button>
                  ),
                  children: open ? (
                    <div className="motion-rise mt-3 flex flex-col gap-3">
                      {waiting > 0 ? <MeetingReview meeting={m} student={student} /> : <MeetingReport meeting={m} student={student} />}
                      <Button
                        variant="danger"
                        className="self-start"
                        onClick={async () => {
                          if (await confirm({ title: 'Delete meeting', body: 'Delete this meeting and its notes? Tasks that came from it are kept.', action: 'Delete meeting' })) {
                            removeMeeting(m)
                          }
                        }}
                      >
                        Delete meeting
                      </Button>
                    </div>
                  ) : undefined,
                }
              })}
            />
            {past.length > 4 && (
              <Button variant="text" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show ${past.length - 4} older`}
              </Button>
            )}
          </Section>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-12">
        {upcoming ? (
          <BriefCard meeting={upcoming} student={student} />
        ) : (
          <Section title="Next meeting">
            <div className="flex items-center justify-between gap-3">
              <p className="text-body text-muted">No meeting scheduled.</p>
              <Button onClick={() => setModal('schedule')}>Schedule</Button>
            </div>
          </Section>
        )}
        {later.length > 0 && (
          <Section title="Also scheduled">
            <Line label="Also scheduled" entries={later.map((m) => ({ key: m.id, kind: 'later' as const, title: m.title, caption: `${formatDateLong(m.date)} · ${formatTime(m.time)}` }))} />
          </Section>
        )}
      </div>

      {modal === 'log' && <LogMeetingModal studentId={student.id} onClose={() => setModal(undefined)} />}
      {modal === 'schedule' && <MeetingFormModal studentId={student.id} onClose={() => setModal(undefined)} />}
    </div>
  )
}
