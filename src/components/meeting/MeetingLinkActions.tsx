// What a counselor can do with an upcoming meeting's link, on its card: add one
// by hand, have Google Meet make one on their own Calendar event, or remove the
// one it has. Nothing here sends anything: a link reaches a family only inside
// a meeting notice the counselor approves.

import { useState } from 'react'
import type { MeetAnswer } from '../../../shared/calendar'
import { createMeetLink } from '../../lib/calendarSync'
import { changeMeeting } from '../../lib/meetings'
import { createZoomLink } from '../../lib/zoomSync'
import { meetOffered, zoomNeedsConnect, zoomOffered } from '../../lib/meetingVideo'
import { useFirmVideo } from '../../services/firmVideo'
import { useGoogleStatus } from '../../services/google'
import { useZoomStatus } from '../../services/zoom'
import { Link } from 'react-router-dom'
import { attempt, useStore } from '../../store/store'
import type { Meeting } from '../../types'
import { AddLinkModal } from '../forms'
import { useConfirm, useToast } from '../ui'

const ACTION = 'text-label inline-flex min-h-8 items-center text-accent hover:underline disabled:text-muted disabled:no-underline pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** What "Create Meet link" says once Google has answered. */
export function meetSentence(answer: MeetAnswer): string {
  if (answer.status === 'made') return 'Meet link added.'
  if (answer.status === 'pending') return 'Google is still making the Meet link. Try again in a moment.'
  if (answer.reason === 'declined') return 'Google could not add a Meet link. Meet may be turned off for this Google account. Add a link by hand instead.'
  return 'No Meet link was added. Try again, or add a link by hand.'
}

/** For a meeting with no link: "Add link", and "Create Meet link" where Google Meet can make one. */
export function AddLinks({ meeting }: { meeting: Meeting }) {
  const [adding, setAdding] = useState(false)
  const [making, setMaking] = useState(false)
  const toast = useToast()
  const offered = meetOffered(useGoogleStatus(), meeting)
  const zoomStatus = useZoomStatus()
  const zoom = zoomOffered(zoomStatus)
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const firmVideo = useFirmVideo(firmId).value
  const connectZoom = zoomNeedsConnect(zoomStatus, firmVideo)
  return (
    <span className="flex flex-wrap items-center gap-x-4">
      <button type="button" className={ACTION} onClick={() => setAdding(true)}>
        Add link
      </button>
      {connectZoom && (
        <Link to="/app/settings?section=connectors" className={ACTION}>
          Connect your Zoom
        </Link>
      )}
      {offered && (
        <button
          type="button"
          className={ACTION}
          disabled={making}
          onClick={async () => {
            setMaking(true)
            const answer = await createMeetLink(meeting.id)
            setMaking(false)
            toast(meetSentence(answer))
          }}
        >
          {making ? 'Creating Meet link…' : 'Create Meet link'}
        </button>
      )}
      {zoom && (
        <button
          type="button"
          className={ACTION}
          disabled={making}
          onClick={async () => {
            setMaking(true)
            const answer = await createZoomLink(meeting.id)
            setMaking(false)
            toast(answer.status === 'made' ? 'Zoom link added.' : answer.reason === 'reconnect' ? 'Reconnect Zoom in Settings → Connectors, then try again.' : 'No Zoom link was added. Try again, or add a link by hand.')
          }}
        >
          {making ? 'Creating Zoom link…' : 'Create Zoom link'}
        </button>
      )}
      {adding && <AddLinkModal meeting={meeting} onClose={() => setAdding(false)} />}
    </span>
  )
}

/** For a meeting with a link: takes it off the meeting. A message already sent keeps it; a Meet stays on the Calendar event. */
export function RemoveLink({ meeting }: { meeting: Meeting }) {
  const confirm = useConfirm()
  const toast = useToast()
  return (
    <button
      type="button"
      className={ACTION}
      onClick={async () => {
        const meet = meeting.videoProvider === 'google_meet' ? ' The Meet stays on your Google Calendar event.' : ''
        const zoom = meeting.videoProvider === 'zoom' ? ' The Zoom meeting is deleted.' : ''
        if (!(await confirm({ title: 'Remove link', body: `Remove the join link from this meeting? Messages already sent still have it.${meet}${zoom}`, action: 'Remove link' }))) return
        const done = await attempt(() => changeMeeting(meeting.id, { videoLink: undefined, videoProvider: undefined, videoExternalId: undefined }))
        toast(done.ok ? 'Link removed.' : `The link was not removed. ${done.reason}`)
      }}
    >
      Remove link
    </button>
  )
}
