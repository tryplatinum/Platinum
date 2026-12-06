// The student's own view, built for a phone: one column on a Page. A student
// sees their next meeting and deadline as two dots on a line, what they have to
// do, the latest recap their counselor approved, and any approved essay
// feedback. Students never see drafts.

import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Line, type LineEntry } from '../../components/Line'
import { MotionList } from '../../components/motion'
import { Button, CheckCircle, Disclosure, Empty, Field, Late, Paper, Section, cx, inputBase, inputClass, usePageTitle, useToast } from '../../components/ui'
import { formatDate, formatDateLong, formatTime } from '../../lib/dates'
import { daysLate, dueText, essaysFor, isOpen, meetingsFor, nextApplicationDeadline, nextMeeting, ownerLabel, sortByUrgency, tasksFor } from '../../lib/derive'
import { useData, useStore } from '../../store/store'
import type { Student, Task } from '../../types'
import { AddFile } from './AddFile'
import { ExternalLink } from '../../components/ExternalLink'
import { safeHref } from '../../../shared/safeUrl'
import { useHomeCounts, useStudentBase } from '../../components/student/StudentTabs'
import { homeLines } from '../../lib/studentApp'
import { hours } from '../../../shared/billing'
import type { StudentHoursLeft } from '../../../shared/studentApi'

/** The student this view belongs to, provided by StudentLayout. */
const useStudent = () => useOutletContext<Student>()

const TEXT_LINK = 'text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** The firm and the counselor, for the top of the page. A firm with no counselor's name on record shows the firm alone. */
export const fromLine = (firmName: string, counselorName: string) => (counselorName.trim() && counselorName !== 'Your counselor' && counselorName !== firmName ? `${firmName} · ${counselorName}` : firmName)

/** "3.25 h left", "3.25 h left this month", or "0.5 h over" when past the hours. */
const hoursLeftText = ({ leftMinutes, perMonth }: StudentHoursLeft) => `${hours(Math.abs(leftMinutes))} ${leftMinutes < 0 ? 'over' : 'left'}${perMonth ? ' this month' : ''}`

export function StudentHome() {
  const data = useData()
  const student = useStudent()
  // The profile form is part of the counselor's preview only; the student link allows three writes, all on tasks.
  const onLink = useStore((s) => s.mode === 'student_link')
  // Signed in with a student account: the bar above already names the firm.
  const signedIn = useStore((s) => s.account.status === 'student')
  // Only when the firm shows students their hours.
  const hoursLeft = useHomeCounts()?.hoursLeft
  usePageTitle(onLink ? 'Your page' : `${student.firstName}’s page`)
  const all = tasksFor(data, student.id)
  const mine = sortByUrgency(all.filter((t) => t.owner === 'student'))
  const open = mine.filter(isOpen)
  const done = mine.filter((t) => !isOpen(t))
  const others = sortByUrgency(all.filter((t) => t.owner !== 'student' && isOpen(t)))
  const meeting = nextMeeting(data, student.id)
  const deadline = nextApplicationDeadline(data, student.id)
  // Only what the counselor has approved.
  const recap = meetingsFor(data, student.id).find((m) => m.status === 'completed' && m.recap?.review === 'approved')
  const feedback = essaysFor(data, student.id).filter((d) => d.feedback?.review === 'approved')
  // The counselor by first name, or "your counselor" when the firm has not given one.
  const counselor = data.firm.counselorFirstName && data.firm.counselorFirstName !== 'Your counselor' ? data.firm.counselorFirstName : 'your counselor'

  const coming: LineEntry[] = [
    {
      key: 'meeting',
      kind: meeting ? 'next' : 'later',
      title: meeting ? formatDateLong(meeting.date) : 'Your next meeting will show here',
      caption: meeting ? `Next meeting · ${formatTime(meeting.time)}${meeting.location ? `, ${meeting.location}` : ''}` : 'Nothing is scheduled yet',
    },
    {
      key: 'deadline',
      kind: 'later',
      title: deadline ? deadline.label : 'Your next application deadline will show here',
      caption: deadline ? `Next deadline · ${formatDate(deadline.date)}, ${dueText(deadline.date)}` : 'No college on your list has a deadline yet',
    },
  ]

  return (
    <>
      <header>
        {/* Who this page is from. Signed in, the bar above says it. */}
        {!signedIn && <p className="text-caption mb-1 text-muted">{fromLine(data.firm.name, data.firm.counselorName)}</p>}
        <h1 tabIndex={-1} className="text-title focus:outline-none">
          Hi {student.firstName}
        </h1>
        {onLink && hoursLeft && <p className="text-caption nums mt-1 text-muted">{hoursLeftText(hoursLeft)}</p>}
      </header>

      <Line entries={coming} label="Coming up" />

      {onLink && <HomeLines />}

      <Section title="To do" count={open.length > 0 ? open.length : undefined}>
        {mine.length === 0 ? (
          <Empty title={`Tasks from ${counselor} will show here.`} />
        ) : open.length === 0 ? (
          <Empty title="All caught up. New tasks will show here." />
        ) : (
          <MotionList itemClassName="border-b border-line">
            {open.map((t) => (
              <StudentTask key={t.id} task={t} />
            ))}
          </MotionList>
        )}
        {done.length > 0 && (
          <Disclosure label="Done" count={done.length} className="mt-2">
            <MotionList itemClassName="border-b border-line last:border-b-0">
              {done.map((t) => (
                <StudentTask key={t.id} task={t} />
              ))}
            </MotionList>
          </Disclosure>
        )}
      </Section>

      {/* The student adds files on their Files tab. The counselor's preview keeps the place, and says so. */}
      {!onLink && <AddFile counselorName={data.firm.counselorFirstName} />}

      {!recap?.recap && (
        <Section title="Recap">
          <Empty title={`After a meeting, a recap from ${counselor} will show here.`} />
        </Section>
      )}
      {recap?.recap && (
        <Section title="Recap">
          <Paper to={`${formatDateLong(recap.date)} · From ${data.firm.counselorName}`}>
            <p>{recap.recap.summary}</p>
            {recap.recap.nextSteps.length > 0 && (
              <ol className="mt-3 list-decimal space-y-1 pl-6">
                {recap.recap.nextSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
          </Paper>
        </Section>
      )}

      {feedback.length === 0 && (
        <Section title="Essay feedback">
          <Empty title={`Feedback on your essays will show here when ${counselor} shares it.`} />
        </Section>
      )}
      {feedback.map((d) => (
        <Section key={d.id} title={`Feedback on ${d.name}`}>
          <Paper>
            <p>{d.feedback!.overall}</p>
            {d.feedback!.strengths.length > 0 && (
              <>
                <p className="text-label mt-4 text-heading">What works</p>
                <ul className="mt-1 list-disc space-y-1 pl-6">
                  {d.feedback!.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </>
            )}
            <p className="text-label mt-4 text-heading">Questions to think about</p>
            <ul className="mt-1 list-disc space-y-2 pl-6">
              {d.feedback!.points.map((p, i) => (
                <li key={i}>
                  {p.question}
                  <span className="text-caption block text-muted">
                    {p.location ? `${p.location}: ` : ''}
                    {p.observation}
                  </span>
                </li>
              ))}
            </ul>
          </Paper>
          <p className="text-caption mt-2 text-muted">The writing is always yours.</p>
        </Section>
      ))}

      {others.length > 0 && (
        <Section title="Waiting on others">
          <ul>
            {others.map((t) => (
              <li key={t.id} className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2">
                <span className="min-w-0">
                  <span className="text-row block">{t.title}</span>
                  <span className="text-caption block text-muted">{ownerLabel(t, student) === 'You' ? data.firm.counselorFirstName : ownerLabel(t, student)}</span>
                </span>
                <span className="nums text-caption shrink-0 text-muted">{formatDate(t.dueDate)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {!onLink && (
        <Link to="profile" className={cx(TEXT_LINK, 'self-start')}>
          Update my scores and activities
        </Link>
      )}
    </>
  )
}

/** Essays with new comments, unread messages, files asked for: one line each, to its tab. Nothing when there is nothing new. */
function HomeLines() {
  const base = useStudentBase()
  const lines = homeLines(base, useHomeCounts())
  if (lines.length === 0) return null
  return (
    <Section title="New for you">
      <ul>
        {lines.map((l) => (
          <li key={l.key} className="border-b border-line">
            <Link to={l.to} className="text-row flex min-h-12 items-center text-heading hover:text-accent">
              {l.text}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// ── One thing to do ─────────────────────────────────────────────────────────

/**
 * A task as the student sees it: the check circle, the title, the due date at
 * the right, and "Add file" under the title, which opens the place to attach a
 * link or a file name and leave a note. The same three writes the counselor's
 * row makes, as the student.
 */
function StudentTask({ task }: { task: Task }) {
  const student = useStudent()
  const { updateTaskProgress, attachToTask } = useStore.getState()
  // A student on their secret link can attach a link, not a file.
  const onLink = useStore((s) => s.mode === 'student_link')
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(task.progressNote ?? '')
  const [url, setUrl] = useState('')
  const [linkProblem, setLinkProblem] = useState('')
  const late = daysLate(task)
  const done = !isOpen(task)
  const toggle = () => updateTaskProgress(task.id, { status: done ? 'todo' : 'done' }, 'student')

  if (done) {
    return (
      <div className="flex min-h-14 items-center gap-3 py-2">
        <CheckCircle done label={task.title} onToggle={toggle} />
        <span className="text-body min-w-0 flex-1 text-muted line-through">{task.title}</span>
        {task.completedOn && <span className="nums text-caption shrink-0 text-muted">{formatDate(task.completedOn)}</span>}
      </div>
    )
  }

  const addLink = () => {
    const link = url.trim()
    if (!link) return
    // The student's page takes https links only, as the field says.
    const href = safeHref(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`, { http: false, mailto: false })
    if (!href) return setLinkProblem('That does not look like a link. It should start with https://')
    setLinkProblem('')
    attachToTask(task.id, { kind: 'link', name: link.includes('docs.google.com') ? `${task.title} (Google Doc)` : link.replace(/^https?:\/\//, '').slice(0, 60), url: href }, 'student')
    setUrl('')
  }
  const facts = [task.owner === 'student' ? undefined : ownerLabel(task, student), task.status === 'in_progress' ? 'In progress' : undefined, task.attachments.length ? `${task.attachments.length} attached` : undefined].filter(Boolean)

  return (
    <div data-task className="py-1">
      <div className="flex min-h-12 items-start gap-3">
        <span className="pt-1">
          <CheckCircle done={false} late={late > 0} label={task.title} onToggle={toggle} />
        </span>
        <div className="min-w-0 flex-1 pt-1">
          <p className="text-row">{task.title}</p>
          <p className="text-caption flex flex-wrap items-center gap-x-2 text-muted">
            {facts.length > 0 && <span>{facts.join(' · ')}</span>}
            <button type="button" className="tap-link text-label text-accent hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
              Add file
            </button>
          </p>
        </div>
        <span className="shrink-0 pt-[6px]">{late > 0 ? <Late>{late} {late === 1 ? 'day' : 'days'} late</Late> : <span className="nums text-caption whitespace-nowrap text-muted">{formatDate(task.dueDate)}</span>}</span>
      </div>
      {open && (
        <div className="motion-rise flex flex-col gap-3 pb-2 pl-9 pt-2">
          {/* A handout written in Platinum is the task's own text: kept line for line. */}
          {task.detail && <p className="text-body whitespace-pre-wrap">{task.detail}</p>}
          {task.attachments.length > 0 && (
            <ul className="flex flex-col gap-1">
              {task.attachments.map((a) => (
                <li key={a.id} className="text-body">
                  {a.url ? (
                    <ExternalLink href={a.url} http={false} mailto={false} className="tap-link text-accent underline">
                      {a.name}
                    </ExternalLink>
                  ) : (
                    <span>{a.name}</span>
                  )}
                  <span className="text-caption text-muted"> · {formatDate(a.addedOn)}</span>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              addLink()
            }}
          >
            <input className={cx(inputBase, 'min-w-[12rem] flex-1')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link" aria-label="Link" aria-describedby={linkProblem ? `link-problem-${task.id}` : undefined} />
            <Button type="submit" disabled={!url.trim()}>
              Add link
            </Button>
            {linkProblem && (
              <p id={`link-problem-${task.id}`} role="alert" className="text-caption w-full text-bad">
                {linkProblem}
              </p>
            )}
            {!onLink && (
              <label className="text-label control inline-flex cursor-pointer items-center rounded-control bg-surface-2 px-4 text-heading hover:bg-line has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    // Only the file name is recorded. v0 has no file storage.
                    if (file) attachToTask(task.id, { kind: 'file', name: file.name }, 'student')
                    e.target.value = ''
                  }}
                />
                Add a file
              </label>
            )}
          </form>
          {!onLink && <p className="text-caption text-muted">Only the file’s name is kept.</p>}
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              updateTaskProgress(task.id, { progressNote: note.trim(), status: task.status === 'todo' && note.trim() ? 'in_progress' : task.status }, 'student')
            }}
          >
            <input className={cx(inputBase, 'min-w-[12rem] flex-1')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Progress note" />
            <Button type="submit" disabled={note.trim() === (task.progressNote ?? '')}>
              Save note
            </Button>
          </form>
        </div>
      )}
    </div>
  )
}

// ── Profile update form ─────────────────────────────────────────────────────

const toList = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
const toNumber = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? undefined : Number(s))

export function StudentProfile() {
  const student = useStudent()
  const updateStudent = useStore((s) => s.updateStudent)
  const toast = useToast()
  const [f, setF] = useState({
    gpa: student.gpa?.toString() ?? '',
    sat: student.tests.sat?.toString() ?? '',
    act: student.tests.act?.toString() ?? '',
    toefl: student.tests.toefl?.toString() ?? '',
    majors: student.majors.join(', '),
    interests: student.interests.join(', '),
  })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const [activity, setActivity] = useState({ name: '', role: '' })

  const save = () => {
    const changed = [
      toNumber(f.gpa) !== student.gpa && 'GPA',
      toNumber(f.sat) !== student.tests.sat && 'SAT',
      toNumber(f.act) !== student.tests.act && 'ACT',
      toNumber(f.toefl) !== student.tests.toefl && 'TOEFL',
      f.majors !== student.majors.join(', ') && 'majors',
      f.interests !== student.interests.join(', ') && 'interests',
    ].filter(Boolean)
    if (changed.length === 0) return toast('Nothing changed.')
    updateStudent(
      student.id,
      { gpa: toNumber(f.gpa), tests: { ...student.tests, sat: toNumber(f.sat), act: toNumber(f.act), toefl: toNumber(f.toefl) }, majors: toList(f.majors), interests: toList(f.interests) },
      'student',
      changed.join(', '),
    )
    toast('Saved. Your counselor can see it.')
  }

  return (
    <>
      <header>
        <Link to=".." className={cx(TEXT_LINK, 'gap-2')}>
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden /> Back
        </Link>
        <h1 className="text-title">My profile</h1>
        <p className="text-caption mt-1 text-muted">
          {student.school} · Class of {student.gradYear}
        </p>
      </header>

      <Section label="Scores and interests">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="grid grid-cols-2 gap-4">
            <Field label="GPA">
              <input className={inputClass} inputMode="decimal" value={f.gpa} onChange={(e) => set({ gpa: e.target.value })} />
            </Field>
            <Field label="SAT">
              <input className={inputClass} inputMode="numeric" value={f.sat} onChange={(e) => set({ sat: e.target.value })} placeholder="None" />
            </Field>
            <Field label="ACT">
              <input className={inputClass} inputMode="numeric" value={f.act} onChange={(e) => set({ act: e.target.value })} placeholder="None" />
            </Field>
            <Field label="TOEFL">
              <input className={inputClass} inputMode="numeric" value={f.toefl} onChange={(e) => set({ toefl: e.target.value })} placeholder="None" />
            </Field>
          </div>
          <Field label="Intended majors" hint="Separate with commas.">
            <input className={inputClass} value={f.majors} onChange={(e) => set({ majors: e.target.value })} />
          </Field>
          <Field label="Interests" hint="Separate with commas.">
            <input className={inputClass} value={f.interests} onChange={(e) => set({ interests: e.target.value })} />
          </Field>
          <Button type="submit" variant="primary" className="self-start">
            Save
          </Button>
        </form>
      </Section>

      <Section title="Activities">
        {student.activities.length === 0 && <Empty title="No activities yet." />}
        <ul>
          {student.activities.map((a) => (
            <li key={a.id} className="flex min-h-14 flex-col justify-center border-b border-line py-2">
              <span className="text-row">{a.name}</span>
              <span className="text-caption text-muted">
                {a.role}
                {a.detail && ` · ${a.detail}`}
              </span>
            </li>
          ))}
        </ul>
        <form
          className="mt-4 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!activity.name.trim()) return
            updateStudent(
              student.id,
              { activities: [...student.activities, { id: `act-${Date.now()}`, name: activity.name.trim(), role: activity.role.trim() || 'Member' }] },
              'student',
              `new activity “${activity.name.trim()}”`,
            )
            setActivity({ name: '', role: '' })
            toast('Activity added.')
          }}
        >
          <input className={inputClass} placeholder="Activity" aria-label="Activity" value={activity.name} onChange={(e) => setActivity({ ...activity, name: e.target.value })} />
          <input className={inputClass} placeholder="Role" aria-label="Role" value={activity.role} onChange={(e) => setActivity({ ...activity, role: e.target.value })} />
          <Button type="submit" className="self-start" disabled={!activity.name.trim()}>
            Add activity
          </Button>
        </form>
      </Section>
    </>
  )
}
