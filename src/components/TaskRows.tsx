// Task rows, used in the counselor's student page, meeting reports and the
// student's own view. A row is a check circle, the title with who owns it
// under it, and the due date at the right, red when late. No boxes: a hairline
// under each row. For the counselor a bell reminds and "⋯" opens the details.

import { Bell, Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { refusedWhileHeld } from '../lib/heldGuard'
import { formatDate } from '../lib/dates'
import { DOC_CATEGORIES, daysLate, isLate, isOpen, ownerLabel } from '../lib/derive'
import { useData, useStore } from '../store/store'
import { notifyUndo } from '../lib/notify'
import type { Actor, DocCategory, Student, Task } from '../types'
import { ReminderComposer, reminderRecipient } from './ReminderComposer'
import { Button, CheckCircle, Late, SectionLabel, cx, inputBase, inputClass, useConfirm } from './ui'
import { ExternalLink } from './ExternalLink'

type Viewer = Extract<Actor, 'student' | 'counselor'>

const WHO: Record<Actor, (s: Student) => string> = {
  student: (s) => s.firstName,
  parent: () => 'a parent',
  counselor: () => 'you',
  ai: () => 'AI',
  system: () => 'the system',
}

/** The due date at the right of a row: red and in days when it is late. */
function Due({ task }: { task: Task }) {
  const late = daysLate(task)
  if (late > 0) return <Late>{late} {late === 1 ? 'day' : 'days'} late</Late>
  return <span className="nums text-caption whitespace-nowrap text-muted">{formatDate(task.dueDate)}</span>
}

/** Where a task came from, e.g. "from the Nov 10 meeting". */
function useSourceText(task: Task): string | undefined {
  const data = useData()
  const meeting = data.meetings.find((m) => m.id === task.meetingId)
  if (meeting) return `from the ${formatDate(meeting.date)} meeting`
  const template = task.templateId ? data.templates?.find((t) => t.id === task.templateId) : undefined
  if (template) return `from the ${template.name} template`
  return task.source === 'ai_notes' ? 'from your notes' : undefined
}

/** One task. `viewer` is who is looking: it changes the wording and what can be edited. */
export function TaskItem({ task, student, viewer }: { task: Task; student: Student; viewer: Viewer }) {
  const updateTaskProgress = useStore((s) => s.updateTaskProgress)
  const [open, setOpen] = useState(false)
  const [reminding, setReminding] = useState(false)
  const source = useSourceText(task)
  const late = isLate(task)
  const toggle = () => updateTaskProgress(task.id, { status: isOpen(task) ? 'done' : 'todo' }, viewer)
  const owner = viewer === 'student' && task.owner === 'student' ? undefined : ownerLabel(task, student)

  const ICON_BUTTON = 'control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading'

  if (!isOpen(task)) {
    return (
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 border-b border-line">
        <CheckCircle done label={task.title} onToggle={toggle} />
        <span className="text-body min-w-0 flex-1 text-muted line-through">{task.title}</span>
        <span className="text-caption text-muted">
          {task.completedOn && formatDate(task.completedOn)}
          {task.completedBy && ` · ${WHO[task.completedBy](student)}`}
        </span>
      </div>
    )
  }

  const facts = [owner, source, task.status === 'in_progress' ? 'in progress' : undefined, task.attachments.length ? `${task.attachments.length} attached` : undefined].filter(Boolean)
  return (
    <div className="border-b border-line" data-task={task.id}>
      <div className="flex min-h-14 items-center gap-3 py-1">
        <CheckCircle done={false} late={late} label={task.title} onToggle={toggle} />
        <div className="min-w-0 flex-1">
          {/* On a phone the title keeps to two lines, and the date goes under it with the owner. */}
          <button type="button" className="text-row block w-full text-left max-sm:line-clamp-2" title={task.title} onClick={() => setOpen(!open)} aria-expanded={open}>
            {task.title}
          </button>
          {viewer === 'student' ? (
            <p className="text-caption flex flex-wrap items-center gap-x-1.5">
              <button type="button" className="text-accent hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
                Add file
              </button>
              <span className="sm:hidden">
                <span aria-hidden className="text-muted">· </span>
                <Due task={task} />
              </span>
            </p>
          ) : (
            <p className={cx('text-caption truncate text-muted', facts.length === 0 && 'sm:hidden')} title={facts.join(' · ') || undefined}>
              {facts.slice(0, 2).join(' · ')}
              <span className="sm:hidden">
                {facts.length > 0 && ' · '}
                <Due task={task} />
              </span>
            </p>
          )}
        </div>
        <span className="max-sm:hidden">
          <Due task={task} />
        </span>
        {viewer === 'counselor' && reminderRecipient(student, task) && (
          <button type="button" className={ICON_BUTTON} title="Remind" onClick={() => setReminding(!reminding)} aria-expanded={reminding} aria-label={`Remind about ${task.title}`}>
            <Bell size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
        {viewer === 'counselor' && (
          <button type="button" className={cx(ICON_BUTTON, '-ml-2')} title="Details" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Details of ${task.title}`}>
            <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>
      {reminding && (
        <div className="motion-rise pb-4 pl-9">
          <ReminderComposer student={student} task={task} onDone={() => setReminding(false)} />
        </div>
      )}
      {open && (
        <div className="motion-rise">
          <TaskDetails task={task} student={student} viewer={viewer} onDeleted={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}

function TaskDetails({ task, student, viewer, onDeleted }: { task: Task; student: Student; viewer: Viewer; onDeleted: () => void }) {
  const { updateTaskProgress, updateTask, attachToTask, deleteTask } = useStore.getState()
  const confirm = useConfirm()
  // A student on their secret link can attach a link, not a file.
  const onLink = useStore((s) => s.mode === 'student_link')
  const [note, setNote] = useState(task.progressNote ?? '')
  const [url, setUrl] = useState('')

  const addLink = () => {
    const link = url.trim()
    if (!link) return
    const href = /^https?:\/\//i.test(link) ? link : `https://${link}`
    attachToTask(task.id, { kind: 'link', name: link.includes('docs.google.com') ? `${task.title} (Google Doc)` : link.replace(/^https?:\/\//, '').slice(0, 60), url: href }, viewer)
    setUrl('')
  }

  return (
    <div className="flex flex-col gap-3 pb-4 pl-9">
      {/* A handout written in Platinum is the task's own text: kept line for line. */}
      {task.detail && <p className="text-body whitespace-pre-wrap">{task.detail}</p>}
      {task.progressNote && viewer === 'counselor' && <p className="text-body text-muted">“{task.progressNote}”</p>}

      {task.attachments.length > 0 && (
        <ul className="flex flex-col gap-1">
          {task.attachments.map((a) => (
            <li key={a.id} className="text-body">
              {a.url ? (
                <ExternalLink href={a.url} className="tap-link text-accent underline">
                  {a.name}
                </ExternalLink>
              ) : (
                <span>{a.name}</span>
              )}
              <span className="text-caption text-muted">
                {' '}
                · {a.kind === 'link' ? 'link' : 'file name only'} · {WHO[a.addedBy](student)}, {formatDate(a.addedOn)}
              </span>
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
        <input className={cx(inputBase, 'min-w-[12rem] flex-1')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link" aria-label="Link" />
        <Button type="submit" disabled={!url.trim()}>
          Add link
        </Button>
        {!onLink && <label className="text-label control inline-flex cursor-pointer items-center rounded-control bg-surface-2 px-4 text-heading hover:bg-line has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
          <input
            type="file"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Only the file name is recorded. v0 has no file storage.
              if (file) attachToTask(task.id, { kind: 'file', name: file.name }, viewer)
              e.target.value = ''
            }}
          />
          Add a file
        </label>}
      </form>
      {!onLink && <p className="text-caption -mt-1 text-muted">Only the file’s name is kept.</p>}

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          updateTaskProgress(task.id, { progressNote: note.trim(), status: task.status === 'todo' && note.trim() ? 'in_progress' : task.status }, viewer)
        }}
      >
        <input
          className={cx(inputBase, 'min-w-[12rem] flex-1')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={viewer === 'student' ? 'Where are you with this?' : 'Note'}
          aria-label="Progress note"
        />
        <Button type="submit" disabled={note.trim() === (task.progressNote ?? '')}>
          Save note
        </Button>
      </form>

      {viewer === 'counselor' && (
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <SectionLabel className="mb-1">Due</SectionLabel>
            <input type="date" className={inputBase} value={task.dueDate} onChange={(e) => e.target.value && updateTask(task.id, { dueDate: e.target.value })} />
          </label>
          <label>
            <SectionLabel className="mb-1">Asks for a document</SectionLabel>
            <select className={inputBase} value={task.expectsDocument ?? ''} onChange={(e) => updateTask(task.id, { expectsDocument: (e.target.value || undefined) as DocCategory | undefined })}>
              <option value="">No</option>
              {DOC_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="danger"
            onClick={async () => {
              if (refusedWhileHeld({ task: task.id }, 'this task')) return
              if (!(await confirm({ title: 'Delete task', body: `Delete “${task.title}”?`, action: 'Delete task' }))) return
              if (refusedWhileHeld({ task: task.id }, 'this task')) return
              deleteTask(task.id)
              onDeleted()
              notifyUndo('Task deleted.', () => useStore.getState().restoreTask(task))
            }}
          >
            Delete task
          </Button>
        </div>
      )}
    </div>
  )
}

/** A compact, read-only line showing a task's current state. For meeting reports. */
export function TaskStateRow({ task, student }: { task: Task; student: Student }) {
  const late = daysLate(task)
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 border-b border-line last:border-b-0">
      <CheckCircle done={!isOpen(task)} late={late > 0} label={task.title} />
      <span className={cx('text-body min-w-0 flex-1', !isOpen(task) && 'text-muted line-through')}>
        {task.title} <span className="text-caption text-muted no-underline">· {ownerLabel(task, student)}</span>
      </span>
      {!isOpen(task) ? (
        <span className="nums text-caption whitespace-nowrap text-good">Done{task.completedOn && ` ${formatDate(task.completedOn)}`}</span>
      ) : (
        <Due task={task} />
      )}
    </li>
  )
}

/** The add-a-task form. */
export function AddTaskForm({ student, onDone }: { student: Student; onDone: () => void }) {
  const addTask = useStore((s) => s.addTask)
  const [title, setTitle] = useState('')
  const [ownerKey, setOwnerKey] = useState('student')
  const [due, setDue] = useState('')
  const [expects, setExpects] = useState('')
  return (
    <form
      className="flex flex-col gap-3 border-b border-line pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim() || !due) return
        const isParent = ownerKey.startsWith('parent:')
        addTask({
          studentId: student.id,
          title: title.trim(),
          owner: isParent ? 'parent' : (ownerKey as 'student' | 'counselor'),
          ownerParentId: isParent ? ownerKey.slice(7) : undefined,
          dueDate: due,
          expectsDocument: (expects || undefined) as DocCategory | undefined,
        })
        onDone()
      }}
    >
      <input className={inputClass} autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task" aria-label="Task" />
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <SectionLabel className="mb-1">Owner</SectionLabel>
          <select className={inputBase} value={ownerKey} onChange={(e) => setOwnerKey(e.target.value)}>
            <option value="student">{student.firstName}</option>
            {student.parents.map((p) => (
              <option key={p.id} value={`parent:${p.id}`}>
                {p.name} ({p.relationship})
              </option>
            ))}
            <option value="counselor">You</option>
          </select>
        </label>
        <label>
          <SectionLabel className="mb-1">Due</SectionLabel>
          <input type="date" required className={inputBase} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label>
          <SectionLabel className="mb-1">Asks for a document</SectionLabel>
          <select className={inputBase} value={expects} onChange={(e) => setExpects(e.target.value)}>
            <option value="">No</option>
            {DOC_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex gap-2">
          <Button onClick={onDone}>Cancel</Button>
          <Button type="submit" variant="primary">
            Add task
          </Button>
        </div>
      </div>
    </form>
  )
}
