// A student's meetings. Main column: open promises from past meetings (Done,
// Remind, Link to task…, Make a task, Drop), then the most recent meeting as a
// full report (or its review, if drafts are waiting), then past meetings. Right column: the
// upcoming meeting with its brief. `?meeting=` (from Meetings › History) opens
// that meeting in place and brings it into view.

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LogMeetingModal, MeetingFormModal } from '../../../components/forms'
import { BriefCard, NoMeeting } from '../../../components/meeting/BriefCard'
import { MeetingReport, meetingHeading } from '../../../components/meeting/MeetingReport'
import { MeetingReview } from '../../../components/meeting/MeetingReview'
import { PromiseList, usePromisesReady } from '../../../components/meeting/Promises'
import { promiseState } from '../../../../shared/meetingPromises'
import { useStudentPromises } from '../../../services/meetingPromises'
import { refusedWhileHeld } from '../../../lib/heldGuard'
import { changeMeeting, removeMeeting } from '../../../lib/meetings'
import { Line } from '../../../components/Line'
import { Button, Columns, Empty, Field, Modal, ModalFooter, Section, inputClass, useConfirm } from '../../../components/ui'
import { formatDate, formatDateLong, formatTime, todayISO } from '../../../lib/dates'
import { meetingName } from '../../../lib/meetingName'
import { meetingBuckets, meetingOneLine, pendingInMeeting, taskProgress, tasksFromMeeting } from '../../../lib/derive'
import { attempt, useData } from '../../../store/store'
import type { Meeting, Student } from '../../../types'

export default function MeetingsTab({ student }: { student: Student }) {
  const data = useData()
  const confirm = useConfirm()
  const [modal, setModal] = useState<'log' | 'schedule'>()
  const [viewing, setViewing] = useState<string>()
  const [editing, setEditing] = useState<Meeting>()
  // A meeting that was held: its name and day can be corrected, and it can be deleted. Nothing is sent by either.
  const held = (m: Meeting) => (
    <>
      <Button variant="text" aria-label={`Edit the ${formatDate(m.date)} meeting`} onClick={() => setEditing(m)}>
        Edit
      </Button>
      <Button
        variant="danger"
        aria-label={`Delete the ${formatDate(m.date)} meeting`}
        onClick={async () => {
          if (refusedWhileHeld({ meeting: m.id }, 'this meeting')) return
          if (await confirm({ title: 'Delete meeting', body: `Delete “${m.title}” and its notes? Drafts from it that are still waiting go with it. Tasks that came from it are kept, and nothing already sent is changed.`, action: 'Delete meeting' })) removeMeeting(m)
        }}
      >
        Delete
      </Button>
    </>
  )
  const [showAll, setShowAll] = useState(false)
  const { upcoming, later, recent, past } = meetingBuckets(data, student.id)
  // A meeting asked for by the address: an older one is opened in the list, and the page goes to it.
  const [params] = useSearchParams()
  const asked = params.get('meeting')
  const present = Boolean(asked && (recent?.id === asked || past.some((m) => m.id === asked)))
  const handled = useRef<string>(undefined)
  useEffect(() => {
    if (!asked || !present || handled.current === asked) return
    handled.current = asked
    const index = past.findIndex((m) => m.id === asked)
    if (index >= 0) {
      setViewing(asked)
      if (index >= 4) setShowAll(true)
    }
    // After the opened meeting is drawn: two frames.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-meeting-card="${CSS.escape(asked)}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      el.focus({ preventScroll: true })
    })))
    return () => cancelAnimationFrame(frame)
    // Once for each meeting asked for, as soon as the store holds it: the lists themselves change as the store saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, present])
  const needsDrafting = recent && !recent.ai && !recent.recap
  const reviewing = recent && (pendingInMeeting(recent) > 0 || (needsDrafting && recent.transcript))

  const shown = showAll ? past : past.slice(0, 4)
  // Open and overdue promises of this student, overdue first: what is still owed from earlier meetings.
  const promisesReady = usePromisesReady()
  const studentPromises = useStudentPromises(student.id)
  const today = todayISO()
  const openPromises = promisesReady
    ? studentPromises
        .map((p) => ({ p, state: promiseState(p, p.taskId ? data.tasks.find((t) => t.id === p.taskId) : undefined, today) }))
        .filter((x) => x.state === 'open' || x.state === 'overdue')
        .sort((a, b) => (a.state === b.state ? 0 : a.state === 'overdue' ? -1 : 1))
        .map((x) => x.p)
    : []
  const main = (
      <div className="flex min-w-0 flex-col gap-12">
        {openPromises.length > 0 && (
          <div data-open-promises>
            <Section title="Open promises" count={openPromises.length}>
              <div className="-mt-4 [&>ul]:border-t-0">
                <PromiseList promises={openPromises} student={() => student} where="student" label={`Open promises of ${student.firstName}`} />
              </div>
            </Section>
          </div>
        )}
        {recent ? (
          <div data-meeting-card={recent.id} tabIndex={-1} className="focus:outline-none">
          <Section
            title={meetingHeading(recent)}
            count={
              <>
                {recent.durationMin} min{recent.location && ` · ${recent.location}`}
                {recent.ai?.notesApproval && ` · notes approved by ${recent.ai.notesApproval.by}, ${formatDate(recent.ai.notesApproval.at.slice(0, 10))}`}
              </>
            }
            action={held(recent)}
          >
            {reviewing ? <MeetingReview meeting={recent} student={student} /> : <MeetingReport meeting={recent} student={student} />}
          </Section>
          </div>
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
          <Section
            title="Past meetings"
            count={past.length}
            action={
              past.length > 4 && (
                <button type="button" className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                  {showAll ? 'Fewer' : `All (${past.length})`}
                </button>
              )
            }
          >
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
                  title: meetingName(m),
                  caption: waiting > 0 ? <span className="text-accent">{waiting} to review</span> : `${meetingOneLine(m)}${progress.total ? ` · ${progress.done} of ${progress.total} tasks done` : ''}`,
                  action: (
                    <Button variant="text" onClick={() => setViewing(open ? undefined : m.id)} aria-expanded={open} aria-label={`${open ? 'Hide' : waiting > 0 ? 'Review' : 'View report of'} the ${formatDate(m.date)} meeting`}>
                      {open ? 'Hide' : waiting > 0 ? 'Review' : 'View'}
                    </Button>
                  ),
                  children: open ? (
                    <div data-meeting-card={m.id} tabIndex={-1} className="motion-rise mt-3 flex scroll-mt-6 flex-col gap-3 focus:outline-none">
                      {waiting > 0 ? <MeetingReview meeting={m} student={student} /> : <MeetingReport meeting={m} student={student} />}
                      <div className="flex flex-wrap items-center gap-x-4">{held(m)}</div>
                    </div>
                  ) : undefined,
                }
              })}
            />
          </Section>
        )}
      </div>
  )
  const side = (
      <div className="flex min-w-0 flex-col gap-12">
        {upcoming ? <BriefCard meeting={upcoming} student={student} linkActions /> : <NoMeeting onSchedule={() => setModal('schedule')} />}
        {later.length > 0 && (
          <Section title="Also scheduled">
            <Line label="Also scheduled" entries={later.map((m) => ({ key: m.id, kind: 'later' as const, title: meetingName(m), caption: `${formatDateLong(m.date)} · ${formatTime(m.time)}` }))} />
          </Section>
        )}
      </div>
  )
  return (
    <>
      <Columns main={main} side={side} />
      {modal === 'log' && <LogMeetingModal studentId={student.id} onClose={() => setModal(undefined)} />}
      {modal === 'schedule' && <MeetingFormModal studentId={student.id} onClose={() => setModal(undefined)} />}
      {editing && <EditHeldMeeting meeting={editing} onClose={() => setEditing(undefined)} />}
    </>
  )
}

/** Corrects the name or the day of a meeting that was held. The notes and what was drafted from them stay as they are. */
function EditHeldMeeting({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const [title, setTitle] = useState(meeting.title)
  const [date, setDate] = useState(meeting.date)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const changed = title.trim() !== meeting.title || date !== meeting.date
  return (
    <Modal title="Edit meeting" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!title.trim() || !date || busy) return
          setBusy(true)
          setProblem(undefined)
          const saved = await attempt(() => changeMeeting(meeting.id, { title: title.trim(), date }))
          setBusy(false)
          if (saved.ok) onClose()
          else setProblem(`Your changes to the meeting were not saved. ${saved.reason}`)
        }}
      >
        <Field label="About">
          <input className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Held on">
          <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        {problem && (
          <p role="alert" data-not-saved className="text-body text-bad">
            {problem}
          </p>
        )}
        <ModalFooter note="The notes stay as they are.">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!changed || !title.trim() || !date}>
            Save
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
