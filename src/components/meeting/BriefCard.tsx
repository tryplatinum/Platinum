// An upcoming meeting with its pre-meeting brief. The facts (what is overdue,
// what changed, which deadlines are close) are computed by lib/facts.ts and are
// always shown. The AI adds a headline, a suggested agenda and questions when
// the counselor asks for them; that part is kept on the meeting.
// Only the counselor reads this, so there is nothing to approve.

import { CalendarLine } from '../google/CalendarBits'
import { useState } from 'react'
import { formatDateLong, formatRelative, formatTime } from '../../lib/dates'
import { briefFacts } from '../../lib/facts'
import { prepareBrief } from '../../services/workflows'
import { useData } from '../../store/store'
import { changeMeeting } from '../../lib/meetings'
import type { Meeting, Student } from '../../types'
import { LogMeetingModal, MeetingFormModal } from '../forms'
import { Menu, opensMenu, under, type MenuItem } from '../files/browser/Menu'
import { AiErrorNote, AiTag, Button, Facts, PlaceholderNote, Section, Thinking, textareaClass, useAi } from '../ui'

export function BriefCard({ meeting, student, heading = 'Next meeting' }: { meeting: Meeting; student: Student; heading?: string }) {
  const data = useData()
  const { busy, error, run } = useAi()
  const [modal, setModal] = useState<'reschedule' | 'log'>()
  const [editingAgenda, setEditingAgenda] = useState(false)
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const facts = briefFacts(data, meeting, student)
  const brief = meeting.brief
  const agenda = meeting.agenda ?? brief?.agenda.map((a) => a.topic) ?? []

  // The computed facts, shortest useful form.
  const late = [...facts.overdue.slice(0, 3).map((o) => `${o.title}: ${o.daysLate} ${o.daysLate === 1 ? 'day' : 'days'} late (${o.owner})`), facts.overdue.length > 3 ? `${facts.overdue.length - 3} more overdue` : ''].filter(Boolean)
  const due = facts.deadlines
    .filter((d) => d.kind === 'college')
    .slice(0, 2)
    .map((d) => `${d.label}, ${formatRelative(d.date)}`)
  const stack = (lines: string[]) => (
    <ul className="flex flex-col gap-1">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  )

  const more: MenuItem[] = [
    { label: editingAgenda ? 'Save agenda' : 'Edit agenda', onChoose: () => setEditingAgenda(!editingAgenda) },
    { label: 'Reschedule', onChoose: () => setModal('reschedule') },
    { label: 'Log this meeting', onChoose: () => setModal('log') },
  ]

  return (
    <Section
      title={heading}
      action={
        <button type="button" aria-label="More for this meeting" title="More for this meeting" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11">
          More
        </button>
      }
    >
      <Facts
        className="-mt-4"
        facts={[
          {
            label: 'When',
            value: (
              <>
                {formatDateLong(meeting.date)} · {formatTime(meeting.time)}
                <CalendarLine meeting={meeting} className="mt-1" />
              </>
            ),
          },
          { label: 'About', value: meeting.title },
          { label: 'Length and place', value: `${meeting.durationMin} min${meeting.location ? ` · ${meeting.location}` : ''}` },
          { label: 'Late', value: stack(late), hide: late.length === 0 },
          { label: 'Due next', value: stack(due), hide: due.length === 0 },
          { label: 'Waiting on you', value: `${facts.waitingOnCounselor.length} ${facts.waitingOnCounselor.length === 1 ? 'approval' : 'approvals'}`, hide: facts.waitingOnCounselor.length === 0 },
          {
            label: 'Brief',
            hide: !brief,
            value: brief && (
              <div className="flex flex-col gap-1">
                <div className="flex items-start gap-2">
                  <span className="mt-1.5">
                    <AiTag source={brief.source} />
                  </span>
                  {brief.headline && <span className="min-w-0">{brief.headline}</span>}
                </div>
                <PlaceholderNote source={brief.source} />
              </div>
            ),
          },
          {
            label: brief && !meeting.agenda ? 'Suggested agenda' : 'Agenda',
            value: editingAgenda ? (
              <>
                <textarea
                  className={textareaClass}
                  rows={Math.max(3, agenda.length + 1)}
                  aria-label="Agenda, one item per line"
                  defaultValue={agenda.join('\n')}
                  placeholder="One item per line"
                  autoFocus
                  onBlur={(e) => changeMeeting(meeting.id, { agenda: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })}
                />
                <Button className="mt-2" onClick={() => setEditingAgenda(false)}>
                  Save agenda
                </Button>
              </>
            ) : agenda.length ? (
              <ol className="list-decimal pl-5">
                {agenda.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ol>
            ) : (
              <span className="text-muted">None yet</span>
            ),
          },
          {
            label: 'Questions',
            hide: !brief || brief.questions.length === 0,
            value: (
              <ul className="list-disc pl-5">
                {brief?.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            ),
          },
        ]}
      />
      <AiErrorNote message={error} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={() => run(() => prepareBrief(meeting.id))} busy={busy}>
          {brief ? 'Refresh brief' : 'Prepare brief'}
        </Button>
        {busy && <Thinking inline label="Preparing the brief…" />}
      </div>

      {menu && <Menu label="More for this meeting" items={more} at={menu} onClose={() => setMenu(undefined)} />}
      {modal === 'reschedule' && <MeetingFormModal meeting={meeting} onClose={() => setModal(undefined)} />}
      {modal === 'log' && <LogMeetingModal studentId={student.id} meetingId={meeting.id} onClose={() => setModal(undefined)} />}
    </Section>
  )
}

/** A ruled row that says there is nothing here: "None scheduled." */
export const NOTE_ROW = 'text-body flex min-h-12 items-center border-b border-line text-muted'

/** The same section when no meeting is ahead: one ruled row, and "Schedule" on the heading row. */
export function NoMeeting({ onSchedule }: { onSchedule: () => void }) {
  return (
    <Section
      title="Next meeting"
      action={
        <button type="button" className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11" onClick={onSchedule}>
          Schedule
        </button>
      }
    >
      <p className={`${NOTE_ROW} -mt-4`}>None scheduled.</p>
    </Section>
  )
}
