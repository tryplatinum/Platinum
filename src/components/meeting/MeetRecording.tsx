// The "Meet recording" row on a meeting held on Google Meet (MEET_RECORDINGS).
// Platinum does not fetch the recording from Drive (a video of hundreds of MB,
// over Groq's limit, with no ffmpeg on the server; PLAN.md decision 3). The row
// says where the recording is, and "Get the Meet recording" gives the steps and
// hands off to "Add a recording or transcript", which takes the sound out in
// the browser. No Google API is called; Drive is a plain link.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MEET_DRIVE_URL, MEET_RECORDING_LARGE, MEET_RECORDING_LINE, MEET_RECORDING_PLAN, MEET_RECORDING_STEPS, meetRecordingStage } from '../../../shared/meetRecording'
import { recordingAllowed } from '../../../shared/transcripts'
import { findStudent } from '../../lib/derive'
import { useData } from '../../store/store'
import type { Meeting } from '../../types'
import { ExternalLink } from '../ExternalLink'
import { Button, Modal, ModalFooter, Note } from '../ui'
import { AddTranscriptModal } from './AddTranscript'
import { consentLink, useRecordingStatus } from './Recorder'

/** Whether the row shows: the switch is on and the Meet meeting has started. */
export function useMeetRecordingShown(meeting: Meeting): boolean {
  const status = useRecordingStatus()
  return meetRecordingStage(meeting, Date.now(), Boolean(status?.on && status.meet)) !== 'none'
}

/** The row's value, or null when there is nothing to say. */
export function MeetRecordingFact({ meeting }: { meeting: Meeting }) {
  const status = useRecordingStatus()
  const [open, setOpen] = useState<'steps' | 'add'>()
  const stage = meetRecordingStage(meeting, Date.now(), Boolean(status?.on && status.meet))
  if (stage === 'none') return null
  return (
    <span className="block">
      <span className="text-muted">{MEET_RECORDING_LINE[stage]}</span>{' '}
      {stage === 'after' && (
        <Button variant="text" onClick={() => setOpen('steps')}>
          Get the Meet recording
        </Button>
      )}
      {open === 'steps' && <MeetRecordingSteps meeting={meeting} onClose={() => setOpen(undefined)} onAdd={() => setOpen('add')} />}
      {open === 'add' && <AddTranscriptModal meetingId={meeting.id} onClose={() => setOpen(undefined)} />}
    </span>
  )
}

function MeetRecordingSteps({ meeting, onClose, onAdd }: { meeting: Meeting; onClose: () => void; onAdd: () => void }) {
  const data = useData()
  const student = findStudent(data, meeting.studentId)
  const consent = student?.recordingConsent
  const allowed = recordingAllowed(consent)
  return (
    <Modal title="Get the Meet recording" onClose={onClose}>
      <ol className="text-body list-decimal space-y-2 pl-5">
        {MEET_RECORDING_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <Note className="mt-3">{MEET_RECORDING_LARGE}</Note>
      <Note className="mt-1">{MEET_RECORDING_PLAN}</Note>
      {!allowed && (
        <Note tone="warn" role="note" className="mt-3">
          {consent?.optOut ? 'This family asked not to be recorded, so its recording cannot be added.' : 'This family’s recording consent is not on record. Record it before adding the recording. '}
          {!consent?.optOut && (
            <Link className="text-accent underline-offset-2 hover:underline" to={consentLink(meeting.studentId)} onClick={onClose}>
              Record consent
            </Link>
          )}
        </Note>
      )}
      <ModalFooter>
        <ExternalLink href={MEET_DRIVE_URL} className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          Open Google Drive
        </ExternalLink>
        <Button variant="primary" onClick={onAdd} disabled={!allowed}>
          Add the recording
        </Button>
      </ModalFooter>
    </Modal>
  )
}
