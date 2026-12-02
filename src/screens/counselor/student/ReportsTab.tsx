// Parent progress reports for one family. Drafts wait at the top for the
// counselor's approval, with the parent's language beside the English and the
// fact lines the draft was built from. Sent reports are listed below.

import { useState } from 'react'
import { ApprovalCard } from '../../../components/ApprovalCard'
import { Bilingual } from '../../../components/Bilingual'
import { MotionList } from '../../../components/motion'
import { Line, type LineEntry } from '../../../components/Line'
import { AiErrorNote, ApprovalStamp, Button, CheckRow, Disclosure, Empty, PlaceholderNote, Section, SectionLabel, Thinking, inputClass, useAi } from '../../../components/ui'
import { formatDate } from '../../../lib/dates'
import { findParent, nextMeeting, reportApproval } from '../../../lib/derive'
import { canDeliver } from '../../../lib/delivery'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../../lib/language'
import { parentReport } from '../../../services/ai'
import { useData, useStore } from '../../../store/store'
import type { ParentReport, ReportSettings, Student } from '../../../types'

const SCHEDULES: { value: ReportSettings['schedule']; label: string }[] = [
  { value: 'manual', label: 'Only when I ask' },
  // Saved, and nothing acts on them yet: there is no scheduler.
  { value: 'after_meetings', label: 'After each meeting (not active yet)' },
  { value: 'every_two_weeks', label: 'Every two weeks (not active yet)' },
  { value: 'monthly', label: 'Monthly (not active yet)' },
]

export default function ReportsTab({ student }: { student: Student }) {
  const data = useData()
  const { addReportDraft, updateStudent } = useStore.getState()
  const { busy, error, run } = useAi()
  const reports = data.reports.filter((r) => r.studentId === student.id)
  const drafts = reports.filter((r) => r.status === 'draft')
  const sent = reports.filter((r) => r.status === 'sent').sort((a, b) => (b.sentOn ?? '').localeCompare(a.sentOn ?? ''))
  const [showAll, setShowAll] = useState(false)
  const [viewing, setViewing] = useState<string>()
  const settings = student.reportSettings
  const recipients = student.parents.filter((p) => settings.recipientIds.includes(p.id))
  const [to, setTo] = useState(recipients[0]?.id ?? student.parents[0]?.id ?? '')
  const parent = findParent(student, to) ?? student.parents[0]
  const upcoming = nextMeeting(data, student.id)

  const draft = () =>
    run(async () => {
      if (!parent) return
      const result = await parentReport(data, student.id, parent.id)
      if (result) addReportDraft({ ...result, studentId: student.id, parentId: parent.id, language: parent.language, channel: parent.channel })
    })

  return (
    <div className="grid grid-cols-1 items-start gap-12 xl:grid-cols-[minmax(0,600px)_304px] xl:gap-16">
      <div className="flex min-w-0 flex-col gap-12">
        <MotionList as="div" itemClassName="pb-12 last:pb-0" className="empty:hidden">
          {drafts.map((r) => (
            <DraftCard key={r.id} report={r} student={student} count={drafts.length} />
          ))}
        </MotionList>

        <Section title="Sent" count={sent.length || undefined}>
          {sent.length === 0 ? (
            <Empty title={student.parents.length ? 'No reports sent yet.' : 'Add a parent first.'}>
              {parent && (
                <Button onClick={draft} busy={busy}>
                  Draft a report
                </Button>
              )}
            </Empty>
          ) : (
            <Line times label="Sent reports" entries={(showAll ? sent : sent.slice(0, 5)).map((r) => sentEntry(r, student, viewing === r.id, () => setViewing(viewing === r.id ? undefined : r.id)))} />
          )}
          {sent.length > 5 && (
            <Button variant="text" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show ${sent.length - 5} older`}
            </Button>
          )}
        </Section>
      </div>

      <div className="flex min-w-0 flex-col gap-12">
        <Section title="Next report">
          <div className="flex flex-col gap-3">
            {settings.schedule === 'after_meetings' && upcoming && <p className="text-caption text-muted">Drafted when you log the {formatDate(upcoming.date)} meeting.</p>}
            {student.parents.length > 1 && (
              <label>
                <SectionLabel className="mb-1">For</SectionLabel>
                <select className={inputClass} value={parent?.id} onChange={(e) => setTo(e.target.value)}>
                  {student.parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.relationship})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <AiErrorNote message={error} />
            {busy ? (
              <Thinking inline label="Drafting…" />
            ) : (
              <Button className="self-start" onClick={draft} disabled={!parent}>
                Draft a report
              </Button>
            )}
          </div>
        </Section>

        <Section title="Settings">
          <div className="flex flex-col gap-4">
            <label>
              <SectionLabel className="mb-1">Schedule</SectionLabel>
              <select className={inputClass} value={settings.schedule} onChange={(e) => updateStudent(student.id, { reportSettings: { ...settings, schedule: e.target.value as ReportSettings['schedule'] } })}>
                {SCHEDULES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <SectionLabel>Goes to</SectionLabel>
              {student.parents.length === 0 && <p className="text-body mt-1 text-muted">No parents yet.</p>}
              {student.parents.map((p) => (
                <CheckRow
                  key={p.id}
                  checked={settings.recipientIds.includes(p.id)}
                  onChange={(on) => updateStudent(student.id, { reportSettings: { ...settings, recipientIds: on ? [...settings.recipientIds, p.id] : settings.recipientIds.filter((x) => x !== p.id) } })}
                  hint={`${CHANNEL_LABEL[p.channel]} · ${LANGUAGE_LABEL[p.language]}`}
                >
                  {p.name}
                </CheckRow>
              ))}
            </div>
          </div>
        </Section>
      </div>
    </div>
  )
}

function DraftCard({ report, student, count }: { report: ParentReport; student: Student; count: number }) {
  const data = useData()
  const parent = findParent(student, report.parentId)
  if (!parent) return null
  return (
    <Section title={report.subject} count={count > 1 ? `${count} to review` : 'To review'}>
      <div className="flex flex-col gap-3">
        <PlaceholderNote source={report.source} />
        <ApprovalCard item={reportApproval(data, report)} compact>
          <Bilingual language={report.language} en={report.bodyEn} local={report.bodyLocal} recipient={parent.name} />
          {report.facts && report.facts.length > 0 && (
            <Disclosure className="mt-2" label="Facts used" count={report.facts.length}>
              <ul className="text-caption grid list-disc gap-x-6 gap-y-1 pl-5 text-muted sm:grid-cols-2">
                {report.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </Disclosure>
          )}
        </ApprovalCard>
      </div>
    </Section>
  )
}

/** One sent report on the line: when, the subject, who it went to, and the whole text a press away. */
function sentEntry(report: ParentReport, student: Student, open: boolean, onToggle: () => void): LineEntry {
  const parent = findParent(student, report.parentId)
  return {
    key: report.id,
    kind: 'past',
    when: formatDate(report.sentOn ?? report.createdOn),
    title: report.subject,
    caption: `${parent?.name ?? 'Parent'} · ${CHANNEL_LABEL[report.channel]}${canDeliver(report.channel) ? '' : ' · sent by hand'}`,
    action: (
      <Button variant="text" onClick={onToggle} aria-expanded={open} aria-label={`${open ? 'Hide' : 'View'}: ${report.subject}`}>
        {open ? 'Hide' : 'View'}
      </Button>
    ),
    children: open ? (
      <div className="motion-rise mt-3 flex flex-col gap-2">
        <Bilingual language={report.language} en={report.bodyEn} local={report.bodyLocal} recipient={parent?.name} />
        <p className="text-caption text-muted">
          <ApprovalStamp approval={report.approval} />
        </p>
      </div>
    ) : undefined,
  }
}
