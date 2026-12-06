// The "Zoom recording" row on a meeting: where its Zoom cloud recording
// stands (ZOOM_RECORDINGS). Looking for it, fetched, too large to fetch (with
// the steps to add it by hand), there but not fetched for lack of consent, or
// nothing arrived within 2 days. The work is in services/zoom.ts; nothing
// here talks to Zoom.

import { Link } from 'react-router-dom'
import type { ZoomRecordingState } from '../../../shared/zoom'
import { useZoomRecordings, useZoomStatus } from '../../services/zoom'
import type { Meeting } from '../../types'
import { consentLink } from './Recorder'

const LINE: Record<Exclude<ZoomRecordingState, 'consent' | 'opt_out'>, string> = {
  looking: 'Looking for the Zoom cloud recording. It can take a few hours after the meeting to appear; Platinum looks for 2 days.',
  fetched: 'Fetched from Zoom. The audio is deleted once its transcript is saved.',
  too_large:
    'The Zoom recording’s audio is larger than 24 MB, so Platinum did not fetch it. In Zoom, open Recordings, choose this meeting, download the “Audio only” file (M4A), then use Add a recording or transcript here.',
  gave_up: 'No Zoom cloud recording arrived within 2 days. If it shows up in Zoom later, download its “Audio only” file and use Add a recording or transcript here.',
}

/** The row's value, or null when there is nothing to say about this meeting's Zoom recording. */
export function ZoomRecordingFact({ meeting }: { meeting: Meeting }) {
  const status = useZoomStatus()
  const entry = useZoomRecordings((s) => s.byMeeting[meeting.id])
  if (!status?.recordingsAvailable || meeting.videoProvider !== 'zoom' || !entry) return null
  if (status.recordings === 'reconnect' && entry.state === 'looking') {
    return (
      <span>
        <Link className="text-accent underline-offset-2 hover:underline" to="/app/settings?section=connectors">
          Reconnect Zoom to fetch recordings
        </Link>
      </span>
    )
  }
  if (entry.state === 'consent' || entry.state === 'opt_out') {
    return (
      <span>
        {entry.state === 'opt_out' ? 'A Zoom recording is available. It was not fetched: this family asked not to be recorded.' : 'A Zoom recording is available. It was not fetched: this family’s recording consent is not on record. '}
        {entry.state === 'consent' && (
          <Link className="text-accent underline-offset-2 hover:underline" to={consentLink(meeting.studentId)}>
            Record consent
          </Link>
        )}
      </span>
    )
  }
  return <span className={entry.state === 'too_large' || entry.state === 'gave_up' ? 'text-warn' : 'text-muted'}>{LINE[entry.state]}</span>
}

/** Whether the row has anything to show, for hiding it. */
export function useZoomRecordingShown(meeting: Meeting): boolean {
  const status = useZoomStatus()
  const entry = useZoomRecordings((s) => s.byMeeting[meeting.id])
  return Boolean(status?.recordingsAvailable && meeting.videoProvider === 'zoom' && entry)
}
