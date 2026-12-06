// A meeting's transcript on screen:
//   * TranscriptFact: the "Transcript" row of a meeting (BriefCard): Recording,
//     Uploading, Transcribing, Ready (with Open and Draft follow-ups), Failed
//     (with Retry while the audio is kept), "Counselor's side only", or "Add a
//     recording or transcript" when there is none.
//   * TranscriptStatus: the same state in one short line, on Today's schedule.
//   * TranscriptLine: on a held meeting's record (Meetings), when it has one.
//   * TranscriptModal: the transcript itself: segments with times (and the
//     speaker when known), search inside it, the source and capture, and
//     "Delete transcript" for the firm's owner or the counselor who made it.
//     Opened at a time (`at`, seconds), it scrolls to the passage said then
//     and marks it (a time on a drafted task, or on "What was agreed").
//   * DraftFollowUps: today's drafting, fed the transcript in compact form.
// The state is read by services/transcripts.ts; nothing here records or uploads.
// Everything here is hidden while recording is off on the server.

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { CAPTURE_LABEL, SOURCE_LABEL, STATE_LABEL, canDelete, canRetry, clockText, failedLine, lengthText, markMatches, searchSegments, sideOnly, transcriptState, type TranscriptSummary, type Viewer } from '../../../shared/transcriptView'
import type { MeetingTranscript } from '../../../shared/transcripts'
import { formatDateLong, formatTimestamp } from '../../lib/dates'
import { findStudent, fullName } from '../../lib/derive'
import { meetingName } from '../../lib/meetingName'
import { draftFromTranscript, useDrafting } from '../../services/meetingDrafting'
import { retryTranscript, useRecorder } from '../../services/recorder'
import { deleteTranscript, readTranscript, useMeetingTranscript, useTranscripts } from '../../services/transcripts'
import { useData, useStore } from '../../store/store'
import type { Meeting, Student } from '../../types'
import { Button, ModalFooter, Modal, Note, Thinking, cx, searchClass, useConfirm, useToast } from '../ui'
import { AddTranscriptButton } from './AddTranscript'
import { useRecordingStatus } from './Recorder'

/** Who is looking, for Retry and Delete (the server checks again). */
export function useViewer(): Viewer {
  // Two plain values: a new object from one selector would draw the page again and again.
  const userId = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const role = useStore((s) => (s.account.status === 'ready' ? s.account.role : undefined))
  return { userId, role }
}

/** A meeting's drafts exist or are being written: its transcript has been used. */
export const drafted = (m: Pick<Meeting, 'ai' | 'recap'>) => Boolean(m.ai ?? m.recap)

const LIVE_LINE: Record<'recording' | 'uploading' | 'transcribing', string> = {
  recording: 'Recording',
  uploading: 'Uploading…',
  transcribing: 'Transcribing… This takes about a minute for each 10 minutes of audio.',
}

/** The state's word and its source, for screen readers and the short line. */
const summaryText = (t: TranscriptSummary) => {
  const state = transcriptState(t)
  if (state === 'none') return ''
  return [STATE_LABEL[state], sideOnly(t) ? CAPTURE_LABEL.mic : ''].filter(Boolean).join(' · ')
}

// ── On a meeting ────────────────────────────────────────────────────────────

/** The "Transcript" row's value. Nothing while recording is off. */
export function TranscriptFact({ meeting, student }: { meeting: Meeting; student: Student }) {
  const status = useRecordingStatus()
  const t = useMeetingTranscript(meeting.id)
  const failedRead = useTranscripts((s) => s.failed)
  const loaded = useTranscripts((s) => s.loaded)
  if (!status?.on) return null
  if (!loaded) return <span className="text-muted">Checking…</span>
  return <TranscriptState meeting={meeting} student={student} t={t} failedRead={failedRead} />
}

function TranscriptState({ meeting, student, t, failedRead }: { meeting: Meeting; student: Student; t: TranscriptSummary | undefined; failedRead: boolean }) {
  const toast = useToast()
  const viewer = useViewer()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // This tab is recording this meeting: the recorder's own bar has the time; the row says so.
  const here = useRecorder((s) => s.meetingId === meeting.id && (s.phase === 'recording' || s.phase === 'paused' || s.phase === 'stopping'))
  const state = transcriptState(t)

  if (!t || state === 'none')
    return (
      <span className="flex flex-col items-start gap-1">
        <span className="text-muted">{failedRead ? 'Transcripts could not be read just now.' : here ? 'Recording now. The transcript follows when you stop.' : 'None yet.'}</span>
        {!here && <AddTranscriptButton meeting={meeting} />}
      </span>
    )

  if (state === 'recording' || state === 'uploading' || state === 'transcribing')
    return (
      <span role="status" className="flex flex-col gap-1">
        <span className="flex items-center gap-2">
          <span aria-hidden className={cx('inline-block h-2 w-2 shrink-0 rounded-full', state === 'recording' ? 'animate-pulse bg-bad' : 'bg-accent')} />
          <span>{LIVE_LINE[state]}</span>
        </span>
        {t.capture === 'mic' && t.source === 'recorder' && <span className="text-caption text-muted">{CAPTURE_LABEL.mic}</span>}
      </span>
    )

  if (state === 'failed') {
    const retry = canRetry(t, viewer)
    return (
      <span className="flex flex-col items-start gap-1">
        <span className="text-bad">
          <span className="font-semibold">Failed.</span> {failedLine(t)}
        </span>
        <span className="text-caption text-muted">
          {retry ? 'The audio is kept 24 hours after a failure, so it can be tried again.' : t.source === 'upload_text' ? 'Add the file again to try once more.' : 'Add the recording or a transcript file to try again.'}
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {retry && (
            <Button
              variant="text"
              busy={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await retryTranscript(t.id, student.firstName)
                } catch (error) {
                  toast(error instanceof Error ? error.message : 'The transcript was not tried again.')
                } finally {
                  setBusy(false)
                }
              }}
            >
              Retry
            </Button>
          )}
          <AddTranscriptButton meeting={meeting} />
        </span>
      </span>
    )
  }

  // Ready.
  return (
    <span className="flex flex-col items-start gap-1">
      <span>
        <span className="font-semibold text-good">Ready</span>
        <span className="text-muted">
          {' '}
          · {SOURCE_LABEL[t.source]}
          {lengthText(t.audioSeconds) ? ` · ${lengthText(t.audioSeconds)}` : ''}
        </span>
      </span>
      {sideOnly(t) && <span className="text-caption text-muted">{CAPTURE_LABEL.mic}: the other side of the call is not in it.</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Button variant="text" onClick={() => setOpen(true)} aria-label={`Open the transcript of ${student.firstName}’s meeting`}>
          Open transcript
        </Button>
        {!drafted(meeting) && <DraftFollowUps meeting={meeting} variant="text" />}
        <AddTranscriptButton meeting={meeting} />
      </span>
      {open && <TranscriptModal transcriptId={t.id} meeting={meeting} student={student} onClose={() => setOpen(false)} />}
    </span>
  )
}

/** The state in one line, with Open when ready, for Today's schedule. "Add recording" when there is none. */
export function TranscriptStatus({ meeting, student }: { meeting: Meeting; student: Student }) {
  const status = useRecordingStatus()
  const t = useMeetingTranscript(meeting.id)
  const [open, setOpen] = useState(false)
  if (!status?.on) return null
  const state = transcriptState(t)
  if (!t || state === 'none') return <AddTranscriptButton meeting={meeting} short />
  if (state !== 'ready')
    return (
      <span role="status" className={cx('text-caption', state === 'failed' ? 'text-bad' : 'text-muted')}>
        Transcript: {summaryText(t)}
      </span>
    )
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      <span className="text-caption text-muted">Transcript ready{sideOnly(t) ? ` · ${CAPTURE_LABEL.mic}` : ''}</span>
      <Button variant="text" onClick={() => setOpen(true)} aria-label={`Open the transcript of ${fullName(student)}’s meeting`}>
        Open
      </Button>
      {open && <TranscriptModal transcriptId={t.id} meeting={meeting} student={student} onClose={() => setOpen(false)} />}
    </span>
  )
}

/** On a held meeting's record: its transcript's state, when it has one. Nothing otherwise, or while recording is off. */
export function TranscriptLine({ meeting, student }: { meeting: Meeting; student: Student }) {
  const status = useRecordingStatus()
  const t = useMeetingTranscript(meeting.id)
  const failedRead = useTranscripts((s) => s.failed)
  if (!status?.on || !t) return null
  return (
    <div data-transcript-line className="text-body flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-line py-3">
      <span className="text-label w-28 shrink-0 text-muted">Transcript</span>
      <span className="min-w-0 flex-1">
        <TranscriptState meeting={meeting} student={student} t={t} failedRead={failedRead} />
      </span>
    </div>
  )
}

/**
 * A time in the meeting's transcript ("0:07"), as a button that opens the
 * transcript at that passage. Plain text when the transcript is not here to
 * open (recording off, or it was deleted).
 */
export function TranscriptTime({ meeting, student, at, label }: { meeting: Meeting; student: Student; at: number; label?: (time: string) => string }) {
  const status = useRecordingStatus()
  const t = useMeetingTranscript(meeting.id)
  const [open, setOpen] = useState(false)
  const time = clockText(at)
  const text = label ? label(time) : time
  if (!status?.on || !t || t.status !== 'ready') return <span className="nums">{text}</span>
  return (
    <>
      <button type="button" className="nums text-accent underline-offset-2 hover:underline" aria-label={`Open the transcript at ${time}`} onClick={() => setOpen(true)}>
        {text}
      </button>
      {open && <TranscriptModal transcriptId={t.id} meeting={meeting} student={student} at={at} onClose={() => setOpen(false)} />}
    </>
  )
}

// ── Draft follow-ups ────────────────────────────────────────────────────────

/**
 * Today's "Draft follow-ups", fed the meeting's ready transcript in compact
 * form (under the notes limit). A meeting still on the schedule is logged as
 * held first. The drafts open on Meetings for review, as after Log a meeting.
 */
export function DraftFollowUps({ meeting, variant = 'quiet', onStarted }: { meeting: Meeting; variant?: 'quiet' | 'text' | 'primary'; onStarted?: () => void }) {
  const navigate = useNavigate()
  const drafting = useDrafting(meeting.id)
  if (drafting?.status === 'drafting') return <Thinking inline label="Reading the transcript…" />
  return (
    <Button
      variant={variant}
      onClick={() => {
        onStarted?.()
        void draftFromTranscript(meeting.id)
        navigate(`/app/meetings?student=${meeting.studentId}`)
      }}
    >
      {drafting?.status === 'failed' ? 'Try drafting again' : 'Draft follow-ups'}
    </Button>
  )
}

// ── The transcript ──────────────────────────────────────────────────────────

/** Segments drawn at once; a longer transcript shows more on request. */
const FIRST_SEGMENTS = 400

/** The passage said at `at` seconds: the last one starting at or before it (the first when none does). */
export function segmentAt(segments: readonly { start: number }[], at: number): number {
  let found = -1
  for (let i = 0; i < segments.length; i++) if (Math.floor(segments[i].start) <= at) found = i
  return segments.length ? Math.max(0, found) : -1
}

export function TranscriptModal({ transcriptId, meeting, student, onClose, at }: { transcriptId: string; meeting: Meeting; student: Student; onClose: () => void; at?: number }) {
  const toast = useToast()
  const confirm = useConfirm()
  const viewer = useViewer()
  const searchId = useId()
  const [t, setT] = useState<MeetingTranscript>()
  const [problem, setProblem] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    let live = true
    setProblem(undefined)
    readTranscript(transcriptId).then(
      (found) => live && setT(found),
      (error: unknown) => live && setProblem(error instanceof Error ? error.message : 'The transcript could not be read.'),
    )
    return () => {
      live = false
    }
  }, [transcriptId, attempt])

  // Offline after it opened: what is on screen stays; the line says why nothing new comes.
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    addEventListener('online', on)
    addEventListener('offline', off)
    return () => {
      removeEventListener('online', on)
      removeEventListener('offline', off)
    }
  }, [])

  const segments = useMemo(() => t?.segments ?? [], [t])
  const found = useMemo(() => (query.trim() ? searchSegments(segments, query) : undefined), [segments, query])
  const shown = found ?? segments.map((_, i) => i)
  const drawn = all || found ? shown : shown.slice(0, FIRST_SEGMENTS)
  const mayDelete = t ? canDelete(t, viewer) : false

  // Opened at a time: that passage is drawn, scrolled to and marked, once the transcript is here.
  const target = useMemo(() => (at === undefined ? -1 : segmentAt(segments, at)), [segments, at])
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (target < 0 || found) return
    if (target >= FIRST_SEGMENTS && !all) {
      setAll(true)
      return
    }
    const frame = requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-segment="${target}"]`)?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [target, found, all])

  const remove = async () => {
    if (!t) return
    const ok = await confirm({
      title: 'Delete this transcript?',
      body: `The transcript of ${student.firstName}’s meeting is deleted for everyone in the firm, with any audio still kept for it. Drafts already written from it stay. This cannot be undone.`,
      action: 'Delete transcript',
    })
    if (!ok) return
    setDeleting(true)
    try {
      await deleteTranscript(t.id)
      toast('Transcript deleted.')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The transcript was not deleted.')
      setDeleting(false)
    }
  }

  return (
    <Modal title={`Transcript, ${fullName(student)}`} onClose={onClose} wide>
      <p className="text-caption -mt-2 mb-4 text-muted">
        {meetingName(meeting)} · {formatDateLong(meeting.date)}
      </p>
      {!online && (
        <Note tone="warn" role="status" className="mb-4">
          You are offline. What is shown stays; deleting waits for the connection.
        </Note>
      )}
      {problem ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-body text-bad">{problem}</p>
          <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      ) : !t ? (
        <Thinking label="Opening the transcript…" />
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="text-caption grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="text-muted">Source</dt>
            <dd>{SOURCE_LABEL[t.source]}</dd>
            {t.capture && (
              <>
                <dt className="text-muted">Captured</dt>
                <dd>{sideOnly(t) ? `${CAPTURE_LABEL.mic}: the other side of the call is not in it` : CAPTURE_LABEL[t.capture]}</dd>
              </>
            )}
            {lengthText(t.audioSeconds) && (
              <>
                <dt className="text-muted">Length</dt>
                <dd>{lengthText(t.audioSeconds)}</dd>
              </>
            )}
            {t.readyAt && (
              <>
                <dt className="text-muted">Ready</dt>
                <dd>{formatTimestamp(t.readyAt)}</dd>
              </>
            )}
          </dl>

          {segments.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="relative">
                <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input id={searchId} type="search" aria-label="Search this transcript" placeholder="Search this transcript" className={searchClass} value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              {found && (
                <p role="status" className="nums text-caption text-muted">
                  {found.length === 0 ? 'Nothing matches.' : `${found.length} ${found.length === 1 ? 'passage' : 'passages'}`}
                </p>
              )}
            </div>
          )}

          {segments.length === 0 ? (
            t.body ? (
              <div className="paper max-h-[55dvh] overflow-y-auto whitespace-pre-wrap text-body">{t.body}</div>
            ) : (
              <p className="text-body text-muted">This transcript is empty.</p>
            )
          ) : (
            <ol ref={list} aria-label="What was said" className="max-h-[55dvh] overflow-y-auto overscroll-contain">
              {drawn.map((i) => {
                const s = segments[i]
                return (
                  <li key={i} data-segment={i} aria-current={i === target ? 'true' : undefined} className={cx('flex gap-3 border-b border-line py-2 max-sm:flex-col max-sm:gap-0.5', i === target && 'bg-accent-soft')}>
                    <span className="nums text-caption w-16 shrink-0 pt-0.5 text-muted">{clockText(s.start)}</span>
                    <span className="text-body min-w-0 flex-1 break-words">
                      {s.speaker && <span className="font-semibold text-heading">{s.speaker}: </span>}
                      {markMatches(s.text, found ? query : '').map((piece, k) =>
                        piece.match ? (
                          <mark key={k} className="rounded-sm bg-accent-soft text-ink">
                            {piece.text}
                          </mark>
                        ) : (
                          <span key={k}>{piece.text}</span>
                        ),
                      )}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
          {!all && !found && shown.length > FIRST_SEGMENTS && (
            <Button variant="text" className="self-start" onClick={() => setAll(true)}>
              Show all {shown.length} passages
            </Button>
          )}
        </div>
      )}
      <ModalFooter note={t && !mayDelete ? 'Only the firm’s owner or the person who added it can delete it.' : undefined}>
        {t && mayDelete && (
          <Button variant="text" className="mr-auto text-bad" busy={deleting} disabled={!online} onClick={() => void remove()}>
            Delete transcript
          </Button>
        )}
        {t && !drafted(meeting) && <DraftFollowUps meeting={meeting} onStarted={onClose} />}
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </ModalFooter>
    </Modal>
  )
}

// ── The Inbox ───────────────────────────────────────────────────────────────

/** The meeting and student of a transcript, when both are still here. */
export function useTranscriptMeeting(t: Pick<TranscriptSummary, 'meetingId'>): { meeting?: Meeting; student?: Student } {
  const data = useData()
  const meeting = data.meetings.find((m) => m.id === t.meetingId)
  const student = meeting ? findStudent(data, meeting.studentId) : undefined
  return { meeting, student }
}
