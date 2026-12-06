// The meeting recorder on screen:
//   * RecorderBar: the bar at the top of every page. The countdown ("Recording
//     Kevin's meeting in 5", Cancel, Don't record this meeting), then the
//     Recording indicator with the time, Pause and Stop, the banner that adds
//     the call's audio for an online meeting, and what went wrong.
//   * RecordingFact: the "Recording" row on a meeting (Record, when it starts by
//     itself, or why it is off with a link to the student's consent).
//   * RecordButton: Record on a meeting of today's schedule.
// The work is in services/recorder.ts; the decisions in shared/recorder.ts.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CALL_AUDIO_HELP, CALL_AUDIO_INDICATOR, CALL_AUDIO_NOT_SHARED, CALL_AUDIO_UNSUPPORTED, elapsedText, whyNoRecording } from '../../../shared/recorder'
import { formatTime } from '../../lib/dates'
import { fullName } from '../../lib/derive'
import {
  addTabAudio,
  cancelCountdown,
  countdownSecondsLeft,
  dismissBlocked,
  forgetDeclined,
  loadRecordingStatus,
  onPhone,
  pauseRecording,
  resumeLost,
  resumeRecording,
  skipTabAudio,
  startRecording,
  stopRecording,
  useRecorder,
  type RecordingStatus,
} from '../../services/recorder'
import type { Meeting, Student } from '../../types'
import { Button, cx } from '../ui'

/** Whether recording is on, and the counselor's own switch. Undefined until the server has answered. */
export function useRecordingStatus(): RecordingStatus | undefined {
  const status = useRecorder((s) => s.status)
  useEffect(() => {
    void loadRecordingStatus()
  }, [])
  return status
}

const PHONE_LINE = 'On a phone, locking the screen or leaving this page stops the recording.'

/** The address of a student's recording consent. */
export const consentLink = (studentId: string) => `/app/students/${studentId}?tab=profile#recording-consent`

// ── The bar at the top of the page ──────────────────────────────────────────

export function RecorderBar() {
  const r = useRecorder()
  const [, setNow] = useState(0)
  // The countdown's number changes four times a second.
  useEffect(() => {
    if (r.phase !== 'countdown') return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [r.phase])

  if (r.phase === 'idle') return null
  const name = r.studentName ?? 'the student'
  const bar = 'sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-line bg-surface px-4 py-3 shadow-sm'

  if (r.phase === 'blocked')
    return (
      <div role="alert" className={bar}>
        <span className="text-body min-w-0 flex-1 text-bad">{r.message ?? 'Recording could not start.'}</span>
        <Button variant="text" onClick={dismissBlocked}>
          Close
        </Button>
      </div>
    )

  if (r.phase === 'countdown')
    return (
      <div role="status" aria-live="assertive" className={bar}>
        <span className="text-row min-w-0 flex-1">
          Recording {name}’s meeting in <span className="nums">{countdownSecondsLeft(r.countdownFrom)}</span>
        </span>
        <Button onClick={() => cancelCountdown(false)}>Cancel</Button>
        <Button variant="text" onClick={() => cancelCountdown(true)}>
          Don’t record this meeting
        </Button>
        {onPhone() && <span className="text-caption w-full text-muted">{PHONE_LINE}</span>}
      </div>
    )

  const recording = r.phase === 'recording'
  const paused = r.phase === 'paused'
  return (
    <div className={cx(bar, 'flex-col items-stretch')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span role="status" className="text-row flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden className={cx('inline-block h-2.5 w-2.5 shrink-0 rounded-full', recording ? 'animate-pulse bg-bad' : 'bg-line-strong')} />
          <span>
            {r.phase === 'starting' ? 'Starting the recording…' : r.phase === 'stopping' ? 'Saving the recording…' : r.phase === 'lost' ? 'Recording stopped' : paused ? 'Paused' : 'Recording'}
            {r.phase !== 'starting' && (
              <>
                {' '}
                · {name}’s meeting · <span className="nums">{elapsedText(r.elapsedMs)}</span>
                {r.callAudio && (recording || paused) && <> · {CALL_AUDIO_INDICATOR[r.callAudio]}</>}
              </>
            )}
          </span>
        </span>
        {(recording || paused) && (
          <>
            <Button onClick={paused ? resumeRecording : pauseRecording}>{paused ? 'Resume' : 'Pause'}</Button>
            <Button variant="primary" onClick={() => void stopRecording()}>
              Stop
            </Button>
          </>
        )}
        {r.phase === 'lost' && (
          <>
            <Button onClick={() => void resumeLost()}>Resume</Button>
            <Button variant="primary" onClick={() => void stopRecording()}>
              Stop
            </Button>
          </>
        )}
      </div>
      {(recording || paused) && r.tabAudioOffered && !r.tabAudioAnswered && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-body min-w-0 flex-1">{CALL_AUDIO_HELP}.</span>
          <Button onClick={() => void addTabAudio()}>Add the call’s audio</Button>
          <Button variant="text" onClick={skipTabAudio}>
            Not now
          </Button>
        </div>
      )}
      {(recording || paused) && r.callAudio === 'none' && <span className="text-caption text-muted">{CALL_AUDIO_NOT_SHARED}</span>}
      {(recording || paused) && r.callAudioUnsupported && <span className="text-caption text-muted">{CALL_AUDIO_UNSUPPORTED}.</span>}
      {(recording || paused) && r.capture === 'mic' && r.callAudio === undefined && !r.callAudioUnsupported && (!r.tabAudioOffered || r.tabAudioAnswered) && <span className="text-caption text-muted">Your microphone only: the transcript will have your side of an online call.</span>}
      {r.silenceWarning && (
        <span role="alert" className="text-caption text-warn">
          It has been quiet for 9 minutes. The recording stops after 10.
        </span>
      )}
      {r.notSaving && (
        <span role="alert" className="text-caption text-warn">
          The recording is not being saved right now. Keep this page open until the connection is back.
        </span>
      )}
      {r.message && r.phase === 'lost' && <span className="text-caption text-muted">{r.message}</span>}
      {onPhone() && (recording || paused) && <span className="text-caption text-muted">{PHONE_LINE}</span>}
    </div>
  )
}

// ── On a meeting ────────────────────────────────────────────────────────────

function useRecordingView(meeting: Meeting, student: Student) {
  const status = useRecordingStatus()
  const phase = useRecorder((s) => s.phase)
  const current = useRecorder((s) => s.meetingId)
  const elapsed = useRecorder((s) => s.elapsedMs)
  const declined = useRecorder((s) => s.declined[meeting.id])
  const busy = phase !== 'idle' && phase !== 'blocked'
  const here = busy && current === meeting.id
  const why = status ? whyNoRecording(status.on, student.recordingConsent) : 'off'
  const start = () => void startRecording({ meeting, studentName: student.firstName })
  return { status, here, busy, elapsed, why, declined, start }
}

/** The "Recording" row of a meeting's facts. Hidden while recording is off on the server or the meeting is held. */
export function RecordingFact({ meeting, student }: { meeting: Meeting; student: Student }) {
  const v = useRecordingView(meeting, student)
  if (!v.status?.on || meeting.status !== 'scheduled') return null
  if (v.why === 'opt_out' || v.why === 'no_consent')
    return (
      <span className="flex flex-col gap-1">
        <span className="text-muted">{v.why === 'opt_out' ? 'Off: this family asked not to be recorded.' : `Off: ${fullName(student)}’s family has no recording consent on record.`}</span>
        <Link to={consentLink(student.id)} className="text-accent underline-offset-2 hover:underline">
          Recording consent
        </Link>
      </span>
    )
  if (v.here)
    return (
      <span className="nums">
        Recording now · {elapsedText(v.elapsed)}
      </span>
    )
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-muted">
          {v.declined === 'never'
            ? 'You chose not to record this meeting.'
            : v.status.autoRecord && v.declined !== 'cancel'
              ? `Starts by itself at ${formatTime(meeting.time)}, after 5 seconds to cancel.`
              : 'Not recorded unless you press Record.'}
        </span>
        <Button
          variant="text"
          disabled={v.busy}
          onClick={() => {
            if (v.declined === 'never') forgetDeclined(meeting.id)
            v.start()
          }}
        >
          {v.declined === 'never' ? 'Record anyway' : 'Record'}
        </Button>
      </span>
      {onPhone() && <span className="text-caption text-muted">{PHONE_LINE}</span>}
    </span>
  )
}

/** Record on a meeting in today's schedule, or the state when it is recording. Nothing while recording is off or consent is missing. */
export function RecordButton({ meeting, student }: { meeting: Meeting; student: Student }) {
  const v = useRecordingView(meeting, student)
  if (!v.status?.on || meeting.status !== 'scheduled') return null
  if (v.here) return <span className="text-caption nums text-bad">Recording · {elapsedText(v.elapsed)}</span>
  if (v.why)
    return (
      <Link to={consentLink(student.id)} className="text-caption text-muted underline-offset-2 hover:underline">
        Not recorded: no consent on record
      </Link>
    )
  return (
    <Button variant="text" disabled={v.busy} aria-label={`Record the meeting with ${fullName(student)}`} onClick={v.start}>
      Record
    </Button>
  )
}
