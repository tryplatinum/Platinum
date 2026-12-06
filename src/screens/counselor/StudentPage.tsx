// One student: everything about them, with the next action obvious. A header
// with the portrait, status and one line of facts; "Schedule a meeting" beside
// "Log a meeting", the one filled button; then seven tabs kept in the URL. A
// reminder starts from the task itself.

import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { StudentSignInModal } from '../../components/account/StudentSignIn'
import type { MenuItem } from '../../components/files/browser/Menu'
import { LogMeetingModal, MeetingFormModal } from '../../components/forms'
import { Portrait } from '../../components/Portrait'
import { StudentLinkModal } from '../../components/StudentLinkModal'
import { PageHelp } from '../../components/PageHelp'
import { Button, HeaderActions, LinkButton, Status, TabPanel, Tabs, usePageTitle, useTab, type TabItem } from '../../components/ui'
import { MEETING_APPROVAL_KINDS, essaysFor, findStudent, fullName, summarize } from '../../lib/derive'
import { inboxContents, inboxSize } from '../../lib/inbox'
import { todayISO } from '../../lib/dates'
import { lastMetText } from '../../lib/meetingHistory'
import { touch } from '../../services/touches'
import { useData } from '../../store/store'
import DocumentsTab from './student/DocumentsTab'
import EssaysTab from './student/EssaysTab'
import MeetingsTab from './student/MeetingsTab'
import Overview from './student/Overview'
import ProfileTab from './student/ProfileTab'
import ReportsTab from './student/ReportsTab'
import BillingTab from './student/BillingTab'

type TabKey = 'overview' | 'meetings' | 'documents' | 'essays' | 'reports' | 'billing' | 'profile'

export default function StudentPage() {
  const data = useData()
  const navigate = useNavigate()
  const { studentId } = useParams()
  const student = findStudent(data, studentId)
  const [modal, setModal] = useState<'log' | 'schedule' | 'link' | 'signin'>()
  // Opening a student's page counts as working on them, once a day.
  const openedId = student?.id
  useEffect(() => touch(openedId, 'opened'), [openedId])

  const inbox = inboxContents(data, studentId)
  const approvals = student ? inbox.approvals : []
  const tabs: TabItem<TabKey>[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'meetings', label: 'Meetings', count: approvals.filter((a) => MEETING_APPROVAL_KINDS.includes(a.kind)).length },
    { key: 'documents', label: 'Documents' },
    { key: 'essays', label: 'Essays', count: student ? essaysFor(data, student.id).filter((e) => e.status === 'needs_feedback' || e.feedback?.review === 'pending').length : 0 },
    { key: 'reports', label: 'Parent reports', count: approvals.filter((a) => a.kind === 'report').length },
    { key: 'billing', label: 'Billing' },
    { key: 'profile', label: 'Profile' },
  ]
  const tab = useTab(tabs)
  usePageTitle(student ? fullName(student) : 'Students')
  if (!student) return <Navigate to="/app/students" replace />

  const name = fullName(student)
  const summary = summarize(data, student)
  // What the Inbox shows when it is filtered to this student.
  const waiting = inboxSize(inbox)
  const facts = [`Class of ${student.gradYear}`, student.school, student.gpa ? `GPA ${student.gpa.toFixed(2)}` : '', student.tests.sat ? `SAT ${student.tests.sat}` : student.tests.act ? `ACT ${student.tests.act}` : '', lastMetText(summary.lastMeeting?.date, todayISO())].filter(Boolean)
  const more: MenuItem[] = [
    { label: 'Student link', onChoose: () => setModal('link') },
    { label: 'Sign-in', onChoose: () => setModal('signin') },
    { label: 'Preview student page', onChoose: () => void navigate(`/student/${student.id}`) },
  ]

  return (
    <>
      {/* The header block: the name, its buttons, then the tabs, which sit on the block's line. */}
      <div data-page-header className="flex flex-col gap-6 border-b border-line">
      <header>
        <p className="text-caption mb-2 text-muted max-lg:pr-24">
          <Link to="/app/students" className="tap-link text-accent hover:underline">
            Students
          </Link>
          {student.archived && ' · archived'}
        </p>
        {/* The buttons start level with the name, so their words share its line. */}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-4">
            <Portrait name={name} id={student.id} size={64} shared />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3">
                {/* Focus lands here when the page changes, so a screen reader says where it is. */}
                <h1 tabIndex={-1} className="text-title focus:outline-none" style={{ viewTransitionName: 'student-name' }}>
                  {name}
                </h1>
                {student.localName && <span className="text-section text-muted">{student.localName}</span>}
                <Status status={summary.status} />
              </div>
              <p className="text-caption mt-1 text-muted">{facts.join(' · ')}</p>
            </div>
          </div>
          {/* Student link, Sign-in and the preview are always under "More"; below 640px the quiet buttons join them. */}
          <HeaderActions
            menu={more}
            help={<PageHelp page="student" name={student.firstName} />}
          >
            {waiting > 0 && <LinkButton to={`/app?student=${student.id}`}>To review ({waiting})</LinkButton>}
            <LinkButton to={`/app/messages?student=${student.id}`}>Message</LinkButton>
            <Button onClick={() => setModal('schedule')}>Schedule a meeting</Button>
            <Button variant="primary" onClick={() => setModal('log')}>
              Log a meeting
            </Button>
          </HeaderActions>
        </div>
      </header>
      <Tabs tabs={tabs} label={`${student.firstName}’s pages`} />
      </div>

      <TabPanel tab={tab} label={tabs.find((t) => t.key === tab)?.label ?? ''}>
        {tab === 'overview' && <Overview student={student} />}
        {tab === 'meetings' && <MeetingsTab student={student} />}
        {tab === 'documents' && <DocumentsTab student={student} />}
        {tab === 'essays' && <EssaysTab student={student} />}
        {tab === 'reports' && <ReportsTab student={student} />}
        {tab === 'billing' && <BillingTab student={student} />}
        {tab === 'profile' && <ProfileTab student={student} />}
      </TabPanel>

      {modal === 'link' && <StudentLinkModal student={student} onClose={() => setModal(undefined)} />}
      {modal === 'signin' && <StudentSignInModal student={student} onClose={() => setModal(undefined)} />}
      {modal === 'log' && <LogMeetingModal studentId={student.id} onClose={() => setModal(undefined)} />}
      {modal === 'schedule' && <MeetingFormModal studentId={student.id} onClose={() => setModal(undefined)} />}
    </>
  )
}
