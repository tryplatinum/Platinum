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
import { Ellipsis } from 'lucide-react'
import { Menu, opensMenu, under, type MenuItem } from '../files/browser/Menu'
import { AiErrorNote, AiTag, Button, PlaceholderNote, Section, SectionLabel, Thinking, textareaClass, useAi } from '../ui'

export function BriefCard({ meeting, student, heading = 'Next meeting' }: { meeting: Meeting; student: Student; heading?: string }) {
  const data = useData()
  const { busy, error, run } = useAi()
  const [modal, setModal] = useState<'reschedule' | 'log'>()
  const [editingAgenda, setEditingAgenda] = useState(false)
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const facts = briefFacts(data, meeting, student)
  const brief = meeting.brief
  const agenda = meeting.agenda ?? brief?.agenda.map((a) => a.topic) ?? []

  // The computed lines, shortest useful form.
  const lines = [
    ...facts.overdue.slice(0, 3).map((o) => `${o.title}: ${o.daysLate} ${o.daysLate === 1 ? 'day' : 'days'} late (${o.owner})`),
    facts.overdue.length > 3 ? `${facts.overdue.length - 3} more overdue` : '',
    ...facts.deadlines
      .filter((d) => d.kind === 'college')
      .slice(0, 2)
      .map((d) => `${d.label} is due ${formatRelative(d.date)}`),
    facts.waitingOnCounselor.length ? `${facts.waitingOnCounselor.length} of your approvals waiting` : '',
  ].filter(Boolean)

  const more: MenuItem[] = [
    { label: editingAgenda ? 'Save agenda' : 'Edit agenda', onChoose: () => setEditingAgenda(!editingAgenda) },
    { label: 'Reschedule', onChoose: () => setModal('reschedule') },
    { label: 'Log this meeting', onChoose: () => setModal('log') },
  ]

  return (
    <Section
      title={heading}
      action={
        <button type="button" aria-label="More for this meeting" title="More" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} className="control flex w-10 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading">
          <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-row">
            {formatDateLong(meeting.date)} · {formatTime(meeting.time)}
          </p>
          <p className="text-caption text-muted">
            {meeting.title} · {meeting.durationMin} min{meeting.location && ` · ${meeting.location}`}
          </p>
          <CalendarLine meeting={meeting} className="mt-1" />
        </div>

        {brief && (
          <div className="flex items-start gap-2">
            <span className="mt-1.5">
              <AiTag source={brief.source} />
            </span>
            {brief.headline && <p className="text-body min-w-0">{brief.headline}</p>}
          </div>
        )}
        <PlaceholderNote source={brief?.source} />

        {lines.length > 0 && (
          <ul className="text-body flex flex-col gap-1">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}

        <div>
          <SectionLabel>{brief && !meeting.agenda ? 'Suggested agenda' : 'Agenda'}</SectionLabel>
          {editingAgenda ? (
            <>
              <textarea
                className={`${textareaClass} mt-1`}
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
            <ol className="text-body mt-1 list-decimal pl-5">
              {agenda.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ol>
          ) : (
            <p className="text-body mt-1 text-muted">No agenda yet.</p>
          )}
        </div>

        {brief && brief.questions.length > 0 && (
          <div>
            <SectionLabel>Questions</SectionLabel>
            <ul className="text-body mt-1 list-disc pl-5">
              {brief.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </div>
        )}

        <AiErrorNote message={error} />
        {busy && <Thinking inline label="Preparing the brief…" />}

        <div>
          <Button onClick={() => run(() => prepareBrief(meeting.id))} busy={busy}>
            {brief ? 'Refresh brief' : 'Prepare brief'}
          </Button>
        </div>
      </div>

      {menu && <Menu label="More for this meeting" items={more} at={menu} onClose={() => setMenu(undefined)} />}
      {modal === 'reschedule' && <MeetingFormModal meeting={meeting} onClose={() => setModal(undefined)} />}
      {modal === 'log' && <LogMeetingModal studentId={student.id} meetingId={meeting.id} onClose={() => setModal(undefined)} />}
    </Section>
  )
}
