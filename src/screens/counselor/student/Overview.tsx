// Student overview, in two columns. Main: tasks (to do, then done) and the
// colleges. Side: the next meeting with its brief, what is coming up as a
// line, what to remember, and the family's contact details.

import { useEffect, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { MeetingFormModal, ParentFormModal } from '../../../components/forms'
import { BriefCard, NOTE_ROW, NoMeeting, TASKS_ID, showTasks } from '../../../components/meeting/BriefCard'
import { AddTaskForm, TaskItem } from '../../../components/TaskRows'
import { ApplyTemplate, TemplatePicker } from '../../../components/templates'
import { MotionList } from '../../../components/motion'
import { Menu, opensMenu, under } from '../../../components/files/browser/Menu'
import { Line } from '../../../components/Line'
import { Button, Columns, Disclosure, Empty, PhoneFold, ProgressBar, Section, cx, inputBase } from '../../../components/ui'
import { comingUp } from '../../../lib/comingUp'
import { formatDate, formatDateLong, formatTimestamp } from '../../../lib/dates'
import { eventWhen, isNotResponding, isOpen, isSlipping, nextMeeting, noteStatusLine, personalNotesByLife, sortByUrgency, summarize, tasksFor } from '../../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../../lib/language'
import { useData, useStore } from '../../../store/store'
import { notifyUndo } from '../../../lib/notify'
import { CollegeList } from './CollegeList'
import type { Parent, ParentCopySetting, PersonalNote, Student, Template } from '../../../types'

export default function Overview({ student }: { student: Student }) {
  const data = useData()
  const [scheduling, setScheduling] = useState(false)
  const upcoming = nextMeeting(data, student.id)
  const coming = comingUp(data, student.id, 6)
  return (
    <>
      <Columns
        main={
          <div className="flex min-w-0 flex-col gap-12">
            <Tasks student={student} />
            {/* Closed on a phone, the fold is still a row on a line. */}
            <div className="max-sm:border-b max-sm:border-line max-sm:pb-2">
              <PhoneFold label="Colleges" count={data.colleges.filter((c) => c.studentId === student.id).length}>
                <CollegeList student={student} />
              </PhoneFold>
            </div>
          </div>
        }
        side={
          <div className="flex min-w-0 flex-col gap-12">
            {upcoming ? <BriefCard meeting={upcoming} student={student} /> : <NoMeeting onSchedule={() => setScheduling(true)} />}
            {coming.length > 0 && (
              <Section title="Coming up">
                <Line label={`Coming up for ${student.firstName}`} entries={coming.map((c, i) => ({ key: c.key, kind: i === 0 ? 'next' : 'later', title: c.title, caption: c.when }))} />
              </Section>
            )}
            <Remember student={student} />
            <Family student={student} />
          </div>
        }
      />
      {scheduling && <MeetingFormModal studentId={student.id} onClose={() => setScheduling(false)} />}
    </>
  )
}

// ── Tasks ───────────────────────────────────────────────────────────────────

function Tasks({ student }: { student: Student }) {
  const data = useData()
  // `?task=new` opens the form: where an observation's "Add a task" lands. The address is cleaned once it is read.
  const [taskParams, setTaskParams] = useSearchParams()
  const [adding, setAdding] = useState(taskParams.get('task') === 'new')
  useEffect(() => {
    if (taskParams.get('task') !== 'new') return
    setAdding(true)
    showTasks()
    const next = new URLSearchParams(taskParams)
    next.delete('task')
    setTaskParams(next, { replace: true })
  }, [taskParams, setTaskParams])
  const [picking, setPicking] = useState(false)
  const [applying, setApplying] = useState<Template>()
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const tasks = sortByUrgency(tasksFor(data, student.id))
  const open = tasks.filter(isOpen)
  const done = tasks.filter((t) => !isOpen(t))
  const { progress } = summarize(data, student)
  // "3 late tasks" on another page or tab lands here.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === `#${TASKS_ID}`) showTasks()
  }, [hash])

  return (
    <Section
      id={TASKS_ID}
      className="scroll-mt-4 focus:outline-none"
      title="Tasks"
      count={
        tasks.length > 0 ? (
          <>
            {progress.done} of {progress.total} done
            {progress.late > 0 && <span className="text-bad"> · {progress.late} late</span>}
          </>
        ) : undefined
      }
      action={
        <button type="button" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} className="text-label inline-flex min-h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 items-center text-accent hover:underline">
          Add
        </button>
      }
    >
      {menu && (
        <Menu
          label="Add"
          at={menu}
          onClose={() => setMenu(undefined)}
          items={[
            { label: 'Add task', onChoose: () => setAdding(true) },
            { label: 'From a template', onChoose: () => setPicking(true) },
          ]}
        />
      )}
      {picking && (
        <TemplatePicker
          kinds={['task_plan', 'handout']}
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false)
            setApplying(t)
          }}
        />
      )}
      {applying && <ApplyTemplate template={applying} students={[student]} onClose={() => setApplying(undefined)} />}
      {/* The bar lies on the heading's line: the line itself fills as tasks are done. */}
      {tasks.length > 0 && <ProgressBar className="-mt-[17px] mb-4 h-0.5 rounded-none" label={`${progress.done} of ${progress.total} tasks done`} done={progress.done} total={progress.total} />}
      <div className="-mt-4 flex flex-col">
        {adding && <div className="pt-4"><AddTaskForm student={student} onDone={() => setAdding(false)} /></div>}
        {tasks.length === 0 ? (
          !adding && (
            <Empty title="No tasks yet.">
              <Button onClick={() => setAdding(true)}>Add task</Button>
            </Empty>
          )
        ) : (
          <>
            {open.length === 0 ? (
              <p className={NOTE_ROW}>Everything is done.</p>
            ) : (
              <MotionList label="To do">
                {open.map((t) => (
                  <TaskItem key={t.id} task={t} student={student} viewer="counselor" />
                ))}
              </MotionList>
            )}
            {done.length > 0 && (
              <Disclosure className="border-b border-line" label="Done" count={done.length}>
                <MotionList>
                  {done.map((t) => (
                    <TaskItem key={t.id} task={t} student={student} viewer="counselor" />
                  ))}
                </MotionList>
              </Disclosure>
            )}
          </>
        )}
      </div>
    </Section>
  )
}

// ── Remember ────────────────────────────────────────────────────────────────

/**
 * What the counselor is keeping track of about this student: things they
 * mentioned in passing, saved from meetings once approved or typed in here.
 * One line each. Notes that are over, or from an earlier meeting cycle, drop
 * into "No longer used". How a note is used is behind the page's "?".
 */
function Remember({ student }: { student: Student }) {
  const data = useData()
  const { addPersonalNote, deletePersonalNote, updatePersonalNote, restorePersonalNote } = useStore.getState()
  const [editing, setEditing] = useState<{ id: string; text: string; date: string }>()
  const { live, finished } = personalNotesByLife(data, student.id)
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const row = (note: PersonalNote) =>
    editing?.id === note.id ? (
      <form
        key={note.id}
        className="flex flex-wrap items-center gap-2 border-b border-line py-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!editing.text.trim()) return
          updatePersonalNote(note.id, { text: editing.text, eventDate: editing.date || undefined })
          setEditing(undefined)
        }}
      >
        <input autoFocus className={cx(inputBase, 'min-w-[10rem] flex-1 basis-full')} maxLength={300} aria-label="The thing to remember" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
        <input type="date" className={cx(inputBase, 'min-w-0 flex-1')} aria-label="Date of the event, if there is one" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} />
        <Button type="submit" disabled={!editing.text.trim()}>
          Save
        </Button>
        <Button variant="text" onClick={() => setEditing(undefined)}>
          Cancel
        </Button>
      </form>
    ) : (
      <div key={note.id} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1" title={`${noteStatusLine(data, note)} · ${note.source === 'meeting' ? 'From a meeting' : 'Added by hand'}, ${note.approval.by}, ${formatTimestamp(note.approval.at)}`}>
        <p className="text-body min-w-0 break-words">
          {note.text}
          {note.eventDate && <span className="text-caption ml-2 whitespace-nowrap text-muted">{note.eventDateApprox ? `around ${formatDate(note.eventDate)}` : `${formatDateLong(note.eventDate)}, ${eventWhen(note.eventDate)}`}</span>}
        </p>
        <span className="flex shrink-0 items-center gap-x-3">
          <Button variant="text" aria-label={`Edit: ${note.text}`} onClick={() => setEditing({ id: note.id, text: note.text, date: note.eventDate ?? '' })}>
            Edit
          </Button>
          <Button
            variant="danger"
            aria-label={`Delete: ${note.text}`}
            onClick={() => {
              deletePersonalNote(note.id)
              notifyUndo('Note deleted.', () => restorePersonalNote(note))
            }}
          >
            Delete
          </Button>
        </span>
      </div>
    )
  return (
    <Section title="Remember" count={live.length || undefined}>
      <div className="-mt-4 flex flex-col">
        {live.length === 0 ? <p className={NOTE_ROW}>Nothing current.</p> : <MotionList>{live.map(row)}</MotionList>}
        <form
          className="flex flex-wrap gap-2 py-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            addPersonalNote(student.id, text, date || undefined)
            setText('')
            setDate('')
          }}
        >
          <input className={cx(inputBase, 'min-w-[10rem] flex-1 basis-full')} maxLength={300} placeholder="Add" aria-label="Add a thing to remember" value={text} onChange={(e) => setText(e.target.value)} />
          <input type="date" className={cx(inputBase, 'min-w-0 flex-1')} aria-label="Date of the event, if there is one" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button type="submit" disabled={!text.trim()}>
            Add
          </Button>
        </form>
        {finished.length > 0 && (
          <Disclosure className="border-y border-line" label="No longer used" count={finished.length}>
            <MotionList>{finished.map(row)}</MotionList>
          </Disclosure>
        )}
      </div>
    </Section>
  )
}

// ── Family ──────────────────────────────────────────────────────────────────

const PARENT_COPY_OPTIONS: { value: ParentCopySetting; label: string }[] = [
  { value: 'always', label: 'Always' },
  { value: 'when_slipping', label: 'Only when slipping' },
  { value: 'never', label: 'Never' },
]

/** When a reminder or weekly text to the student also gets a short, separate message to the main contact. */
function ParentCopyRow({ student }: { student: Student }) {
  const data = useData()
  const updateStudent = useStore((s) => s.updateStudent)
  const setting = student.parentCopy ?? 'when_slipping'
  const slipping = isSlipping(data, student)
  const quiet = isNotResponding(data, student)
  return (
    <label className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line py-1" title={setting === 'when_slipping' ? `Right now: ${slipping ? (quiet ? 'slipping (not responding)' : 'slipping (late task)') : 'not slipping'}` : undefined}>
      <span className="text-label text-heading">Also tell a parent</span>
      <select className={inputBase} value={setting} onChange={(e) => updateStudent(student.id, { parentCopy: e.target.value === 'when_slipping' ? undefined : (e.target.value as ParentCopySetting) })}>
        {PARENT_COPY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Family({ student }: { student: Student }) {
  // `?parent=new` opens the form: where Today's "Add a parent to them" lands. The address is cleaned when it closes.
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Parent | 'new' | undefined>(params.get('parent') === 'new' ? 'new' : undefined)
  const closeForm = () => {
    setEditing(undefined)
    if (params.has('parent')) {
      const next = new URLSearchParams(params)
      next.delete('parent')
      setParams(next, { replace: true })
    }
  }
  const line = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ')
  return (
    <Section
      title="Family"
      action={
        <Button variant="text" onClick={() => setEditing('new')}>
          Add parent
        </Button>
      }
    >
      <div className="-mt-4">
      {student.parents.length === 0 && <p className={NOTE_ROW}>No parent yet.</p>}
      {student.parents.map((p) => (
        <div key={p.id} className="flex min-h-14 items-start justify-between gap-2 border-b border-line py-2">
          <div className="min-w-0">
            <p className="text-row">
              {p.name}
              {p.localName && <span className="text-caption ml-2 text-muted">{p.localName}</span>}
            </p>
            <p className="text-caption text-muted">{line([p.relationship, p.isPrimary && 'main contact', LANGUAGE_LABEL[p.language], CHANNEL_LABEL[p.channel]])}</p>
            {(p.wechatId || p.lineId || p.phone || p.email) && <p className="text-caption break-words text-muted">{line([p.wechatId && `WeChat: ${p.wechatId}`, p.lineId && `LINE: ${p.lineId}`, p.phone, p.email])}</p>}
            {p.note && <p className="text-caption text-muted">{p.note}</p>}
          </div>
          <Button variant="text" className="shrink-0" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
            Edit
          </Button>
        </div>
      ))}
      <div className="border-b border-line py-2">
        <p className="text-row">{student.firstName}</p>
        <p className="text-caption break-words text-muted">{line(['Student', CHANNEL_LABEL[student.preferredChannel ?? 'text'], student.phone, student.email])}</p>
      </div>
      {student.parents.length > 0 && <ParentCopyRow student={student} />}
      </div>
      {editing && <ParentFormModal studentId={student.id} parent={editing === 'new' ? undefined : editing} onClose={closeForm} />}
    </Section>
  )
}
