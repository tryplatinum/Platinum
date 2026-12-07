// An upcoming meeting with its pre-meeting brief. The facts (what is overdue,
// what changed, which deadlines are close) are computed by lib/facts.ts and are
// always shown. The AI adds a headline, a suggested agenda and questions when
// the counselor asks for them; that part is kept on the meeting.
// Only the counselor reads this, so there is nothing to approve.
// "Last time you agreed" (transcripts part 2): the previous meeting's
// agreements from its transcript, done or still open where a task matches
// (shared/agreements.ts). Counselors only, like the rest of the brief. Once
// promises can be read, each line says how its promise stands (Done, Open,
// Overdue, Dropped) instead, and a promise kept from an earlier draft is
// added.

import { CalendarLine } from '../google/CalendarBits'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate, formatDateLong, formatRelative, formatTime, todayISO } from '../../lib/dates'
import { meetingName } from '../../lib/meetingName'
import { briefFacts } from '../../lib/facts'
import { prepareBrief } from '../../services/workflows'
import { useData, useStore } from '../../store/store'
import { changeMeeting } from '../../lib/meetings'
import { refusedWhileHeld } from '../../lib/heldGuard'
import { useFirmTimeZone } from '../../services/firmTimeZone'
import { useMeetingNoticesOffered } from '../../services/meetingNotices'
import type { Meeting, Student } from '../../types'
import { CancelMeetingModal, LogMeetingModal, MeetingFormModal } from '../forms'
import { JoinLink } from './JoinLink'
import { RecordingFact, useRecordingStatus } from './Recorder'
import { TranscriptFact, TranscriptTime } from './Transcript'
import { WHO_LABEL, lastTimeAgreed, type AgreedLine } from '../../../shared/agreements'
import { PROMISE_STATE_LABEL, promiseDue, promiseState, promisesForAgreements, type PromiseState } from '../../../shared/meetingPromises'
import { useMeetingPromisesOf } from '../../services/meetingPromises'
import { usePromisesReady } from './Promises'
import { useMeetingTranscript } from '../../services/transcripts'
import { ZoomRecordingFact, useZoomRecordingShown } from './ZoomRecording'
import { MeetRecordingFact, useMeetRecordingShown } from './MeetRecording'
import { AddLinks, RemoveLink } from './MeetingLinkActions'
import { meetingAhead } from '../../lib/meetingVideo'
import { Menu, opensMenu, under, type MenuItem } from '../files/browser/Menu'
import { AiErrorNote, AiTag, Button, Facts, PlaceholderNote, Section, Thinking, textareaClass, useAi } from '../ui'

/** The id of the Tasks section on a student's Overview. */
export const TASKS_ID = 'tasks'

/** Bring the Tasks section into view and put focus on it. False when it is not on this page. */
export function showTasks(): boolean {
  const el = document.getElementById(TASKS_ID)
  if (!el) return false
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
  el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
  return true
}

export function BriefCard({
  meeting,
  student,
  heading = 'Next meeting',
  linkRow = 'when_set',
  cancel = true,
  linkActions = false,
}: {
  meeting: Meeting
  student: Student
  heading?: string
  /** 'always': the Join link row shows even before there is a link, and says so. */
  linkRow?: 'when_set' | 'always'
  /** "Cancel this meeting" beside More. Off where the page has its own button for it (the Calendar's dialog). */
  cancel?: boolean
  /** Add link, Create Meet link and Remove link, on a meeting that has not ended. The Join link row then always shows. */
  linkActions?: boolean
}) {
  const data = useData()
  const actions = linkActions && meetingAhead(meeting)
  const recording = useRecordingStatus()
  const zoomRecording = useZoomRecordingShown(meeting)
  const meetRecording = useMeetRecordingShown(meeting)
  const { busy, error, run } = useAi()
  const [modal, setModal] = useState<'reschedule' | 'log' | 'cancel'>()
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const noticesOffered = useMeetingNoticesOffered(firmId)
  const { zone } = useFirmTimeZone(firmId)
  const [editingAgenda, setEditingAgenda] = useState(false)
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const facts = briefFacts(data, meeting, student)
  const previous = facts.previous
  const lastTranscript = useMeetingTranscript(previous?.id)
  const promisesReady = usePromisesReady()
  const previousPromises = useMeetingPromisesOf(previous?.id)
  const agreedLines =
    recording?.on && previous && lastTranscript?.status === 'ready' && lastTranscript.agreements?.length
      ? lastTimeAgreed(
          lastTranscript.agreements,
          data.tasks.filter((t) => t.studentId === student.id),
          previous,
        )
      : []
  // With promises: each line's state is its promise's (a linked one follows its task), and kept ones are added.
  const agreed: (AgreedLine & { promise?: PromiseState })[] = (() => {
    if (!promisesReady || !previousPromises.length || !recording?.on) return agreedLines
    const today = todayISO()
    const taskOf = (id: string | undefined) => (id ? data.tasks.find((t) => t.id === id) : undefined)
    const matched = promisesForAgreements(lastTranscript?.status === 'ready' ? (lastTranscript.agreements ?? []) : [], lastTranscript?.id, previousPromises)
    const lines = agreedLines.map((line, i) => {
      const p = matched.lines[i]
      if (!p) return line
      const due = promiseDue(p, taskOf(p.taskId))
      return { ...line, ...(due ? { due } : {}), promise: promiseState(p, taskOf(p.taskId), today) }
    })
    const kept = matched.kept.map((p) => {
      const due = promiseDue(p, taskOf(p.taskId))
      return { who: p.name?.trim() || WHO_LABEL[p.who], what: p.what, ...(due ? { due } : {}), decided: true, ...(typeof p.atSeconds === 'number' ? { atSeconds: p.atSeconds } : {}), promise: promiseState(p, taskOf(p.taskId), today) }
    })
    return [...lines, ...kept]
  })()
  const brief = meeting.brief
  const agenda = meeting.agenda ?? brief?.agenda.map((a) => a.topic) ?? []

  // The computed facts, shortest useful form.
  // How many tasks are late, as one link to the Tasks list: the list itself says which and by how long.
  const lateCount = facts.overdue.length
  const late = lateCount > 0 && (
    <Link
      to={`/app/students/${student.id}#${TASKS_ID}`}
      className="text-bad underline-offset-2 hover:underline"
      onClick={(e) => {
        if (showTasks()) e.preventDefault()
      }}
    >
      {lateCount} late {lateCount === 1 ? 'task' : 'tasks'}
    </Link>
  )
  const due = facts.deadlines
    .filter((d) => d.kind === 'college')
    .slice(0, 2)
    .map((d) => `${d.label}, ${formatRelative(d.date)}`)
  const stack = (lines: string[]) => (
    <ul className="flex flex-col gap-1">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  )

  const more: MenuItem[] = [
    { label: editingAgenda ? 'Save agenda' : 'Edit agenda', onChoose: () => setEditingAgenda(!editingAgenda) },
    { label: 'Reschedule', onChoose: () => setModal('reschedule') },
    { label: 'Log this meeting', onChoose: () => setModal('log') },
  ]

  return (
    <Section
      title={heading}
      action={
        <span className="flex items-center gap-4">
          {cancel && (
            <button
              type="button"
              onClick={() => {
                // A recap or parent update from this meeting still in its 10 seconds holds it, as everywhere else.
                if (!refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) setModal('cancel')
              }}
              className="text-label inline-flex min-h-8 items-center text-bad hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              Cancel this meeting
            </button>
          )}
          <button type="button" aria-label="More for this meeting" title="More for this meeting" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            More
          </button>
        </span>
      }
    >
      <Facts
        className="-mt-4"
        facts={[
          {
            label: 'When',
            value: (
              <>
                {formatDateLong(meeting.date)} · {formatTime(meeting.time)}
                <CalendarLine meeting={meeting} className="mt-1" />
              </>
            ),
          },
          { label: 'About', value: meetingName(meeting) },
          { label: 'Length and place', value: `${meeting.durationMin} min${meeting.location ? ` · ${meeting.location}` : ''}` },
          {
            label: 'Join link',
            value: meeting.videoLink ? (
              <JoinLink link={meeting.videoLink}>{actions && <RemoveLink meeting={meeting} />}</JoinLink>
            ) : (
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-muted">No link yet</span>
                {actions && <AddLinks meeting={meeting} />}
              </span>
            ),
            hide: !meeting.videoLink && !actions && linkRow !== 'always',
          },
          { label: 'Recording', value: <RecordingFact meeting={meeting} student={student} />, hide: !recording?.on || meeting.status !== 'scheduled' },
          { label: 'Transcript', value: <TranscriptFact meeting={meeting} student={student} />, hide: !recording?.on },
          { label: 'Zoom recording', value: <ZoomRecordingFact meeting={meeting} />, hide: !recording?.on || !zoomRecording },
          { label: 'Meet recording', value: <MeetRecordingFact meeting={meeting} />, hide: !recording?.on || !meetRecording },
          { label: 'Late', value: late, hide: !late },
          { label: 'Due next', value: stack(due), hide: due.length === 0 },
          {
            label: 'Last time you agreed',
            hide: agreed.length === 0,
            value: previous && (
              <ul data-last-agreed className="flex flex-col gap-1">
                {agreed.map((a, i) => (
                  <li key={`${i}-${a.what}`}>
                    <span className="font-semibold text-heading">{a.who}: </span>
                    {a.what}
                    {a.due && <span className="text-muted"> · by {formatDate(a.due)}</span>}
                    {a.promise ? (
                      <span data-promise-state={a.promise} className={a.promise === 'done' ? 'text-good' : a.promise === 'overdue' ? 'font-semibold text-bad' : a.promise === 'open' ? 'text-warn' : 'text-muted'}>
                        {' '}
                        · {PROMISE_STATE_LABEL[a.promise]}
                      </span>
                    ) : a.state === 'done' ? (
                      <span className="text-good"> · Done</span>
                    ) : a.state === 'open' ? (
                      <span className="text-warn"> · Still open</span>
                    ) : (
                      !a.decided && <span className="text-muted"> · Not decided then</span>
                    )}
                    {a.atSeconds !== undefined && (
                      <span className="text-caption text-muted">
                        {' '}
                        · <TranscriptTime meeting={previous} student={student} at={a.atSeconds} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ),
          },
          { label: 'Waiting on you', value: `${facts.waitingOnCounselor.length} ${facts.waitingOnCounselor.length === 1 ? 'approval' : 'approvals'}`, hide: facts.waitingOnCounselor.length === 0 },
          {
            label: 'Brief',
            hide: !brief,
            value: brief && (
              <div className="flex flex-col gap-1">
                <div className="flex items-start gap-2">
                  <span className="mt-1.5">
                    <AiTag source={brief.source} />
                  </span>
                  {brief.headline && <span className="min-w-0">{brief.headline}</span>}
                </div>
                <PlaceholderNote source={brief.source} />
              </div>
            ),
          },
          {
            label: brief && !meeting.agenda ? 'Suggested agenda' : 'Agenda',
            value: editingAgenda ? (
              <>
                <textarea
                  className={textareaClass}
                  rows={Math.max(3, agenda.length + 1)}
                  aria-label="Agenda, one item per line"
                  defaultValue={agenda.join('\n')}
                  placeholder="One item per line"
                  autoFocus
                  onBlur={(e) => changeMeeting(meeting.id, { agenda: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })}
                />
                <Button className="mt-2" onClick={() => setEditingAgenda(false)}>
                  Save agenda
                </Button>
              </>
            ) : agenda.length ? (
              <ol className="list-decimal pl-5">
                {agenda.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ol>
            ) : (
              <span className="text-muted">None yet</span>
            ),
          },
          {
            label: 'Questions',
            hide: !brief || brief.questions.length === 0,
            value: (
              <ul className="list-disc pl-5">
                {brief?.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            ),
          },
        ]}
      />
      <AiErrorNote message={error} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={() => run(() => prepareBrief(meeting.id))} busy={busy}>
          {brief ? 'Refresh brief' : 'Prepare brief'}
        </Button>
        {busy && <Thinking inline label="Preparing the brief…" />}
      </div>

      {menu && <Menu label="More for this meeting" items={more} at={menu} onClose={() => setMenu(undefined)} />}
      {modal === 'reschedule' && <MeetingFormModal meeting={meeting} onClose={() => setModal(undefined)} />}
      {modal === 'log' && <LogMeetingModal studentId={student.id} meetingId={meeting.id} onClose={() => setModal(undefined)} />}
      {modal === 'cancel' && <CancelMeetingModal meeting={meeting} zone={zone === 'missing' ? undefined : zone} offered={noticesOffered === true} onBack={() => setModal(undefined)} onDone={() => setModal(undefined)} />}
    </Section>
  )
}

/** A ruled row that says there is nothing here: "None scheduled." */
export const NOTE_ROW = 'text-body flex min-h-12 items-center border-b border-line text-muted'

/** The same section when no meeting is ahead: one ruled row, and "Schedule" on the heading row. */
export function NoMeeting({ onSchedule }: { onSchedule: () => void }) {
  return (
    <Section
      title="Next meeting"
      action={
        <button type="button" className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onSchedule}>
          Schedule
        </button>
      }
    >
      <p className={`${NOTE_ROW} -mt-4`}>None scheduled.</p>
    </Section>
  )
}
