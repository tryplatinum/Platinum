// "What was agreed" in a held meeting, listed by automatic drafting from its
// transcript (transcripts part 2, phase 5): who, what, by when, still open or
// not, each with the time it was said (a button that opens the transcript at
// that passage) and the words that said it. Copy as text puts the list on the
// clipboard, without the quotes.
//
// Counselors only: it sits on the counselor's Meetings screen and the
// student's Meetings tab. It is never on the student page, /me, or in a
// message to a family; nothing here drafts or sends.
// Hidden while recording is off, like every transcript on screen.

import { agreementsText, whoText } from '../../../shared/agreements'
import { formatDate, formatDateLong } from '../../lib/dates'
import { meetingName } from '../../lib/meetingName'
import { copyText } from '../../lib/studentLinks'
import { useMeetingTranscript } from '../../services/transcripts'
import type { Meeting, Student } from '../../types'
import { Button, RuledHeading, useToast } from '../ui'
import { useRecordingStatus } from './Recorder'
import { TranscriptTime } from './Transcript'

export function WhatWasAgreed({ meeting, student }: { meeting: Meeting; student: Student }) {
  const toast = useToast()
  const status = useRecordingStatus()
  const t = useMeetingTranscript(meeting.id)
  const items = t?.status === 'ready' ? (t.agreements ?? []) : []
  if (!status?.on || items.length === 0) return null

  const copy = () => {
    copyText(agreementsText(items, `What was agreed: ${meetingName(meeting)}, ${formatDateLong(meeting.date)}`, formatDate)).then(
      () => toast('Copied.'),
      (error: unknown) => toast(error instanceof Error ? error.message : 'Nothing was copied.'),
    )
  }

  return (
    <div data-what-was-agreed className="flex flex-col">
      <RuledHeading
        level={3}
        action={
          <Button variant="text" onClick={copy}>
            Copy as text
          </Button>
        }
      >
        What was agreed
      </RuledHeading>
      <ul>
        {items.map((a, i) => (
          <li key={`${i}-${a.what}`} className="text-body flex gap-3 border-b border-line py-2 max-sm:flex-col max-sm:gap-0.5">
            <span className="text-caption w-14 shrink-0 pt-0.5 text-muted">{typeof a.at_seconds === 'number' ? <TranscriptTime meeting={meeting} student={student} at={a.at_seconds} /> : '—'}</span>
            <span className="min-w-0 flex-1">
              <span className="block">
                <span className="font-semibold text-heading">{whoText(a)}: </span>
                {a.what}
              </span>
              <span className="text-caption block text-muted">
                {[a.due ? `By ${formatDate(a.due)}` : 'No date said', a.decided ? '' : 'Still open'].filter(Boolean).join(' · ')}
              </span>
              <span className="text-caption block break-words text-muted">“{a.quote}”</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
