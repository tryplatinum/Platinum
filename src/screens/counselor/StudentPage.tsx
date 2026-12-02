// One student: everything about them, with the next action obvious. A header
// with the portrait, status and one line of facts; "Log a meeting" as the one
// filled button; then six tabs kept in the URL. A reminder starts from the
// task itself.

import { Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { StudentSignInModal } from '../../components/account/StudentSignIn'
import { Menu, opensMenu, under, type MenuItem } from '../../components/files/browser/Menu'
import { LogMeetingModal } from '../../components/forms'
import { Portrait } from '../../components/Portrait'
import { StudentLinkModal } from '../../components/StudentLinkModal'
import { Button, Help, LinkButton, Status, TabPanel, Tabs, usePageTitle, useTab, type TabItem } from '../../components/ui'
import { MEETING_APPROVAL_KINDS, essaysFor, findStudent, fullName, summarize } from '../../lib/derive'
import { inboxContents, inboxSize } from '../../lib/inbox'
import { useData } from '../../store/store'
import DocumentsTab from './student/DocumentsTab'
import EssaysTab from './student/EssaysTab'
import MeetingsTab from './student/MeetingsTab'
import Overview from './student/Overview'
import ProfileTab from './student/ProfileTab'
import ReportsTab from './student/ReportsTab'

type TabKey = 'overview' | 'meetings' | 'documents' | 'essays' | 'reports' | 'profile'

export default function StudentPage() {
  const data = useData()
  const navigate = useNavigate()
  const { studentId } = useParams()
  const student = findStudent(data, studentId)
  const [modal, setModal] = useState<'log' | 'link' | 'signin'>()
  const [menu, setMenu] = useState<ReturnType<typeof under>>()

  const inbox = inboxContents(data, studentId)
  const approvals = student ? inbox.approvals : []
  const tabs: TabItem<TabKey>[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'meetings', label: 'Meetings', count: approvals.filter((a) => MEETING_APPROVAL_KINDS.includes(a.kind)).length },
    { key: 'documents', label: 'Documents' },
    { key: 'essays', label: 'Essays', count: student ? essaysFor(data, student.id).filter((e) => e.status === 'needs_feedback' || e.feedback?.review === 'pending').length : 0 },
    { key: 'reports', label: 'Parent reports', count: approvals.filter((a) => a.kind === 'report').length },
    { key: 'profile', label: 'Profile' },
  ]
  const tab = useTab(tabs)
  usePageTitle(student ? fullName(student) : 'Students')
  if (!student) return <Navigate to="/app/students" replace />

  const name = fullName(student)
  const summary = summarize(data, student)
  // What the Inbox shows when it is filtered to this student.
  const waiting = inboxSize(inbox)
  const facts = [`Class of ${student.gradYear}`, student.school, student.gpa ? `GPA ${student.gpa.toFixed(2)}` : '', student.tests.sat ? `SAT ${student.tests.sat}` : student.tests.act ? `ACT ${student.tests.act}` : ''].filter(Boolean)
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
        <p className="text-caption mb-2 text-muted">
          <Link to="/app/students" className="tap-link text-accent hover:underline">
            Students
          </Link>
          {student.archived && ' · archived'}
        </p>
        {/* The buttons start level with the name, so their words share its line. */}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-4 max-lg:pr-10">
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
              <p className="text-caption mt-1 text-muted">
                {facts.join(' · ')}
                {waiting > 0 && (
                  <>
                    {' · '}
                    <Link to={`/app?student=${student.id}`} className="tap-link text-accent hover:underline">
                      To review ({waiting})
                    </Link>
                  </>
                )}
              </p>
            </div>
          </div>
          <div data-page-actions className="flex min-w-0 flex-wrap items-center gap-2">
            <LinkButton to={`/app/messages?student=${student.id}`}>Message</LinkButton>
            <button type="button" aria-label="More" title="More" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} className="control flex w-10 items-center justify-center rounded-control bg-surface-2 text-heading hover:bg-line">
              <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
            </button>
            <Button variant="primary" onClick={() => setModal('log')}>
              Log a meeting
            </Button>
          <Help label="How this page works">
            <p>Things to remember: a text to {student.firstName} brings one up once, good luck beforehand or “how did it go?” afterwards, and then not again.</p>
            <p>With a date, a note is kept until a week after the day. Without one, it is dropped when you log the next meeting.</p>
            <p>Notes are never used in anything a parent reads, and {student.firstName} cannot see them.</p>
            <p>“Also tell a parent” decides whether a reminder or weekly text to {student.firstName} starts with a parent copy ticked. The copy is its own draft, approved separately. Parents never sign in.</p>
            <p>After a meeting, “Log a meeting” drafts notes, tasks and a parent update from what you paste. Nothing is sent until you approve.</p>
          </Help>
          </div>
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
        {tab === 'profile' && <ProfileTab student={student} />}
      </TabPanel>

      {menu && <Menu label="More" items={more} at={menu} onClose={() => setMenu(undefined)} />}
      {modal === 'link' && <StudentLinkModal student={student} onClose={() => setModal(undefined)} />}
      {modal === 'signin' && <StudentSignInModal student={student} onClose={() => setModal(undefined)} />}
      {modal === 'log' && <LogMeetingModal studentId={student.id} onClose={() => setModal(undefined)} />}
    </>
  )
}
