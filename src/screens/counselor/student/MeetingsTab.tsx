// A student's meetings. Main column: the timeline (MeetingTimeline.tsx): open
// promises from past meetings on top, then every held meeting as a card,
// newest first, with what changed between them and a summary to copy. Right
// column: the upcoming meeting with its brief. `?meeting=` (from Meetings ›
// History) opens that meeting's card and brings it into view.

import { useState } from 'react'
import { LogMeetingModal, MeetingFormModal } from '../../../components/forms'
import { BriefCard, NoMeeting } from '../../../components/meeting/BriefCard'
import { refusedWhileHeld } from '../../../lib/heldGuard'
import { changeMeeting, removeMeeting } from '../../../lib/meetings'
import { Line } from '../../../components/Line'
import { Button, Columns, Field, Modal, ModalFooter, Section, inputClass, useConfirm } from '../../../components/ui'
import { formatDate, formatDateLong, formatTime, todayISO } from '../../../lib/dates'
import { meetingName } from '../../../lib/meetingName'
import { meetingBuckets } from '../../../lib/derive'
import { attempt, useData } from '../../../store/store'
import type { Meeting, Student } from '../../../types'
import { MeetingTimeline } from './MeetingTimeline'

export default function MeetingsTab({ student }: { student: Student }) {
  const data = useData()
  const confirm = useConfirm()
  const [modal, setModal] = useState<'log' | 'schedule'>()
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
  const { upcoming, later } = meetingBuckets(data, student.id)
  const main = <MeetingTimeline student={student} held={held} onLog={() => setModal('log')} onSchedule={() => setModal('schedule')} canSchedule={!upcoming} />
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
