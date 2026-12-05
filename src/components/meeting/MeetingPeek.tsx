// A scheduled meeting, opened in place from the Calendar: when it is, what it
// is about, its length and place, its join link, and its brief, agenda and
// questions, with the card's own More (Reschedule, Log this meeting), and a
// way to cancel it. The same card the student's page shows, and the same
// cancel step the Reschedule dialog has; nothing here is new state.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { refusedWhileHeld } from '../../lib/heldGuard'
import { fullName } from '../../lib/derive'
import { meetingName } from '../../lib/meetingName'
import { useFirmTimeZone } from '../../services/firmTimeZone'
import { useMeetingNoticesOffered } from '../../services/meetingNotices'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'
import { CancelMeetingModal } from '../forms'
import { Button, Modal, ModalFooter } from '../ui'
import { BriefCard } from './BriefCard'

export function MeetingPeek({ meetingId, onClose }: { meetingId: ID; onClose: () => void }) {
  const data = useData()
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const offered = useMeetingNoticesOffered(firmId)
  const { zone } = useFirmTimeZone(firmId)
  const [cancelling, setCancelling] = useState(false)
  const meeting = data.meetings.find((m) => m.id === meetingId)
  const student = meeting && data.students.find((s) => s.id === meeting.studentId)
  // Cancelled or deleted while open: there is nothing left to show.
  if (!meeting || !student) return null
  // Asks first, with "Also notify" and nobody ticked; Keep it comes back here.
  if (cancelling) return <CancelMeetingModal meeting={meeting} zone={zone === 'missing' ? undefined : zone} offered={offered === true} onBack={() => setCancelling(false)} onDone={onClose} />
  return (
    <Modal title={`${fullName(student)}: ${meetingName(meeting)}`} onClose={onClose} wide>
      <div data-meeting-peek={meeting.id}>
        <BriefCard meeting={meeting} student={student} heading={`With ${fullName(student)}`} linkRow="always" cancel={false} linkActions />
      </div>
      <ModalFooter
        className="mt-2"
        note={
          <Button
            variant="danger"
            onClick={() => {
              if (refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) return
              setCancelling(true)
            }}
          >
            Cancel this meeting
          </Button>
        }
      >
        <Link to={`/app/meetings?student=${student.id}`} onClick={onClose} className="text-label inline-flex min-h-10 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          All of {student.firstName}’s meetings
        </Link>
      </ModalFooter>
    </Modal>
  )
}
