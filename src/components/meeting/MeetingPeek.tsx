// A scheduled meeting, opened in place from the Calendar: when it is, what it
// is about, its length and place, its join link, and its brief, agenda and
// questions, with the card's own More (Reschedule, Log this meeting). The same
// card the student's page shows; nothing here is new state.

import { Link } from 'react-router-dom'
import { fullName } from '../../lib/derive'
import { meetingName } from '../../lib/meetingName'
import { useData } from '../../store/store'
import type { ID } from '../../types'
import { Modal, ModalFooter } from '../ui'
import { BriefCard } from './BriefCard'

export function MeetingPeek({ meetingId, onClose }: { meetingId: ID; onClose: () => void }) {
  const data = useData()
  const meeting = data.meetings.find((m) => m.id === meetingId)
  const student = meeting && data.students.find((s) => s.id === meeting.studentId)
  // Cancelled or deleted while open: there is nothing left to show.
  if (!meeting || !student) return null
  return (
    <Modal title={meetingName(meeting)} onClose={onClose} wide>
      <div data-meeting-peek={meeting.id}>
        <BriefCard meeting={meeting} student={student} heading={`With ${fullName(student)}`} linkRow="always" />
      </div>
      <ModalFooter className="mt-2">
        <Link to={`/app/meetings?student=${student.id}`} onClick={onClose} className="text-label inline-flex min-h-10 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          All of {student.firstName}’s meetings
        </Link>
      </ModalFooter>
    </Modal>
  )
}
