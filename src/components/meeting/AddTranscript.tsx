// "Add a recording or transcript": a file chosen or dropped, for a meeting.
//   * AddTranscriptButton: on the meeting view (BriefCard) and on today's
//     schedule, for one meeting.
//   * AddTranscriptModal: the dialog. With no meeting chosen (opened from the
//     schedule's header), it offers the meetings of the day the file was made.
// Audio needs the family's recording consent on record. A transcript file needs
// it too, or a tick that the counselor has it. The work is in
// services/transcriptUpload.ts; the limits in shared/uploads.ts.

import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { recordingAllowed } from '../../../shared/transcripts'
import { UPLOAD_ACCEPT, UPLOAD_LIMITS_TEXT, fileDay, meetingsOfDay, type UploadKind } from '../../../shared/uploads'
import { formatDateLong, formatTime, todayISO } from '../../lib/dates'
import { findStudent, fullName } from '../../lib/derive'
import { meetingName } from '../../lib/meetingName'
import { addRecordingOrTranscript, readKind, type UploadStep } from '../../services/transcriptUpload'
import { meetingsWithTranscript } from '../../services/transcripts'
import { useData, useStore } from '../../store/store'
import type { Meeting } from '../../types'
import { Button, CheckRow, Field, Modal, ModalFooter, Note, cx, inputClass, useToast } from '../ui'
import { consentLink, useRecordingStatus } from './Recorder'

/** "Add a recording or transcript" for one meeting. Nothing while recording is off on the server. */
export function AddTranscriptButton({ meeting, short }: { meeting: Meeting; short?: boolean }) {
  const status = useRecordingStatus()
  const [open, setOpen] = useState(false)
  if (!status?.on) return null
  return (
    <>
      <Button variant="text" onClick={() => setOpen(true)} aria-label={short ? 'Add a recording or transcript for this meeting' : undefined}>
        {short ? 'Add recording' : 'Add a recording or transcript'}
      </Button>
      {open && <AddTranscriptModal meetingId={meeting.id} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The same from a section header, with no meeting chosen yet. Nothing while recording is off. */
export function AddTranscriptAnyButton() {
  const status = useRecordingStatus()
  const [open, setOpen] = useState(false)
  if (!status?.on) return null
  return (
    <>
      <Button variant="text" onClick={() => setOpen(true)} aria-label="Add a recording or transcript">
        Add recording
      </Button>
      {open && <AddTranscriptModal onClose={() => setOpen(false)} />}
    </>
  )
}

const STEP_TEXT = (s: UploadStep): string =>
  s.step === 'reading' ? 'Reading the file…' : s.step === 'preparing' ? 'Preparing the audio. A long recording takes a minute…' : s.step === 'uploading' ? (s.parts > 1 ? `Uploading part ${s.part} of ${s.parts}…` : 'Uploading…') : 'Finishing…'

export function AddTranscriptModal({ meetingId, onClose }: { meetingId?: string; onClose: () => void }) {
  const data = useData()
  const toast = useToast()
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const [file, setFile] = useState<File>()
  const [kind, setKind] = useState<UploadKind>()
  const [problem, setProblem] = useState<string>()
  const [chosen, setChosen] = useState<string | undefined>(meetingId)
  const [day, setDay] = useState(todayISO())
  const [ticked, setTicked] = useState(false)
  const [step, setStep] = useState<UploadStep>()
  const [hasOne, setHasOne] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const dayId = useId()
  const busy = step !== undefined

  const meeting = data.meetings.find((m) => m.id === chosen)
  const student = meeting ? findStudent(data, meeting.studentId) : undefined
  const consent = student?.recordingConsent
  const onRecord = recordingAllowed(consent)
  // The counselor's own meetings that day first, then colleagues'.
  const sameDay = meetingsOfDay(data.meetings, day, me).filter((m) => findStudent(data, m.studentId))

  // A meeting with a transcript already: the new one replaces it.
  useEffect(() => {
    if (!firmId || !chosen) return setHasOne(false)
    let live = true
    void meetingsWithTranscript(firmId, [chosen]).then((set) => live && setHasOne(set.has(chosen)))
    return () => {
      live = false
    }
  }, [firmId, chosen])

  const take = async (next: File | undefined) => {
    setProblem(undefined)
    setKind(undefined)
    setFile(next)
    if (!next) return
    if (!meetingId) {
      const made = fileDay(next.lastModified)
      if (made && made <= todayISO()) setDay(made)
      setChosen(undefined)
    }
    try {
      setKind(await readKind(next))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That file cannot be added.')
    }
  }

  const blocked = !kind || !meeting || !student ? 'choose' : consent?.optOut ? 'opt_out' : kind.kind === 'audio' && !onRecord ? 'consent' : kind.kind === 'text' && !onRecord && !ticked ? 'tick' : undefined

  const submit = async () => {
    if (!file || !kind || !meeting || !student || blocked) return
    setProblem(undefined)
    try {
      const done = await addRecordingOrTranscript({ file, meetingId: meeting.id, studentName: student.firstName, consentTicked: ticked, onStep: setStep })
      toast(done === 'ready' ? `Transcript saved for ${student.firstName}’s meeting.` : `Uploaded. Transcribing ${student.firstName}’s meeting; you will see a notice when it is ready.`)
      onClose()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The file was not added. Try again.')
    } finally {
      setStep(undefined)
    }
  }

  return (
    <Modal title="Add a recording or transcript" onClose={busy ? () => undefined : onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div
          data-drop-zone
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            if (!busy) void take(e.dataTransfer.files[0])
          }}
          className={cx('flex flex-col items-start gap-2 rounded-control border border-dashed px-4 py-4', over ? 'border-accent bg-surface-2' : 'border-line')}
        >
          <span className="text-body">{file ? <span className="break-all">{file.name}</span> : 'Drop a file here, or choose one.'}</span>
          <input ref={input} type="file" accept={UPLOAD_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void take(e.target.files?.[0])} />
          <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
            {file ? 'Choose another file' : 'Choose a file'}
          </Button>
          <span className="text-caption text-muted">{UPLOAD_LIMITS_TEXT.audio}</span>
          <span className="text-caption text-muted">{UPLOAD_LIMITS_TEXT.text}</span>
        </div>

        {!meetingId && file && (
          <div className="flex flex-col gap-2">
            <Field label="Which day was the meeting?">
              <input id={dayId} type="date" className={inputClass} value={day} max={todayISO()} disabled={busy} onChange={(e) => e.target.value && setDay(e.target.value)} />
            </Field>
            {sameDay.length === 0 ? (
              <p className="text-body text-muted">No meetings on {formatDateLong(day)}. Choose another day.</p>
            ) : (
              <fieldset className="flex flex-col">
                <legend className="text-label mb-1 text-heading">Which meeting is it from?</legend>
                {sameDay.map((m) => {
                  const s = findStudent(data, m.studentId)
                  return (
                    <label key={m.id} className="check-row text-body">
                      <input type="radio" name="meeting" checked={chosen === m.id} disabled={busy} onChange={() => setChosen(m.id)} />
                      <span className="min-w-0">
                        {formatTime(m.time)} · {s ? fullName(s) : ''} · {meetingName(m)}
                        {me && m.counselorId === me ? <span className="text-muted"> · Yours</span> : null}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
          </div>
        )}

        {meetingId && meeting && student && (
          <p className="text-body text-muted">
            {fullName(student)} · {meetingName(meeting)} · {formatDateLong(meeting.date)}
          </p>
        )}

        {kind && student && consent?.optOut && (
          <Note tone="warn">
            This family asked not to be recorded, so no recording or transcript is kept for them.{' '}
            <Link to={consentLink(student.id)} className="text-accent underline-offset-2 hover:underline">
              Recording consent
            </Link>
          </Note>
        )}
        {kind?.kind === 'audio' && student && !consent?.optOut && !onRecord && (
          <Note tone="warn">
            {fullName(student)}’s family has no recording consent on record, so this audio cannot be transcribed. Record the family’s consent first.{' '}
            <Link to={consentLink(student.id)} className="text-accent underline-offset-2 hover:underline">
              Recording consent
            </Link>
          </Note>
        )}
        {kind?.kind === 'text' && student && !consent?.optOut && !onRecord && (
          <CheckRow checked={ticked} onChange={setTicked} disabled={busy} hint="No recording consent is on record for this family. The transcript is kept with the meeting.">
            I have the family’s consent to keep this transcript
          </CheckRow>
        )}
        {kind && meeting && hasOne && !blocked && <p className="text-caption text-muted">This meeting already has a transcript. The new one replaces it when it is ready.</p>}
        {kind?.kind === 'audio' && !blocked && <p className="text-caption text-muted">The audio is transcribed, then deleted. Only the transcript is kept.</p>}

        {problem && (
          <p role="alert" className="text-caption text-bad">
            {problem}
          </p>
        )}
        {step && (
          <p role="status" className="text-caption text-muted">
            {STEP_TEXT(step)}
          </p>
        )}

        <ModalFooter>
          <Button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={Boolean(blocked)}>
            {kind?.kind === 'text' ? 'Add transcript' : 'Add and transcribe'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
