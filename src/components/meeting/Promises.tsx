// Meeting promises on screen (docs/meetings/PLAN.md 7.2): one promise as a row
// with who, what, when and how it stands, its task or the task it looks like,
// and what can be done with it. Used by Today ("Promises due this week"), the
// student's Meetings tab ("Open promises") and "What was agreed" in a meeting.
//
//   Done / Reopen   a linked promise marks its task (the promise follows it);
//                   an unlinked one changes itself (set_promise_status)
//   Remind          the reminder composer, drafted for the student or parent
//                   about the promise (its task, or the promise itself when it
//                   has none). It waits for approval like any reminder: the
//                   10-second hold, Undo and the allowlist. Nothing is sent by
//                   the press.
//   Open meeting    the meeting on the student's Meetings tab
//   More            Link to task…, Make a task, Unlink, Drop… (not on Today)
//
// Counselors only: never on the student page, /me, the student link, or in a
// family message except the words a counselor approves in a reminder.

import { MoreHorizontal } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { canRemind, promiseDue, promiseState, promiseWho, suggestedTask, taskForPromise, PROMISE_REASON_MAX, type MeetingPromise } from '../../../shared/meetingPromises'
import { formatDate, todayISO } from '../../lib/dates'
import { fullName, primaryParent } from '../../lib/derive'
import { meetingHref } from '../../lib/meetingHistory'
import { PROMISE_STATE_TONE, promiseAsTask, promiseCaption } from '../../lib/promiseView'
import { dropPromise, linkPromise, makeTaskForPromise, markNotSame, markPromiseDone, reopenPromise, unlinkPromise, useMeetingPromises } from '../../services/meetingPromises'
import { useData } from '../../store/store'
import type { Student, Task } from '../../types'
import { Menu, opensMenu, under, type MenuItem } from '../files/browser/Menu'
import { ReminderComposer } from '../ReminderComposer'
import { Button, Field, LinkButton, Modal, ModalFooter, cx, inputClass, textareaClass, useToast } from '../ui'

/** Promises can be shown and changed: the table exists, and the last read worked. */
export const usePromisesReady = (): boolean => useMeetingPromises((s) => s.available && s.loaded && !s.failed)

type Where = 'today' | 'student' | 'meeting'

const OWNER_WORD = { student: 'Student', parent: 'Parent', counselor: 'You' } as const

/**
 * One promise. `where` decides the actions: Today keeps to Done, Remind and
 * Open meeting; the student's tab and the meeting view add the rest. On
 * Today the student's name is shown too.
 */
export function PromiseRow({
  promise: p,
  student,
  where,
  at,
  quote,
  note,
}: {
  promise: MeetingPromise
  student: Student
  where: Where
  /** "What was agreed": the time it was said, in a column at the left. */
  at?: ReactNode
  /** "What was agreed": the words that said it. */
  quote?: string
  /** A word after the state, such as "Not decided then". */
  note?: string
}) {
  const data = useData()
  const toast = useToast()
  const notSame = useMeetingPromises((s) => s.notSame)
  const today = todayISO()
  const task = p.taskId ? data.tasks.find((t) => t.id === p.taskId) : undefined
  const state = promiseState(p, task, today)
  const due = promiseDue(p, task)
  const studentTasks = useMemo(() => data.tasks.filter((t) => t.studentId === student.id), [data.tasks, student.id])
  const suggestion = state === 'open' || state === 'overdue' ? suggestedTask(p, studentTasks, notSame) : undefined
  const [busy, setBusy] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const [open, setOpen] = useState<'remind' | 'drop' | 'link' | 'make'>()
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const composerId = useId()
  const who = promiseWho(p, student)
  const name = fullName(student)

  const run = async (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    setProblem(undefined)
    try {
      await work()
      if (done) toast(done)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work. Try again.')
    } finally {
      setBusy(undefined)
    }
  }

  const live = state === 'open' || state === 'overdue'
  // Its task when it has one for the student or a parent; else the promise itself (with its own date, or its task's).
  const remindWithTask = Boolean(task && task.owner !== 'counselor')
  const remindTask: Task | undefined = !live || !canRemind(p, task) ? undefined : remindWithTask ? task : promiseAsTask({ ...p, due: due ?? p.due }, primaryParent(student)?.id)
  const more: MenuItem[] =
    where === 'today'
      ? []
      : [
          ...(live && !task ? [{ label: 'Link to task…', onChoose: () => setOpen('link') }, { label: 'Make a task', onChoose: () => setOpen('make') }] : []),
          ...(task && state !== 'dropped' ? [{ label: 'Unlink from the task', onChoose: () => void run('unlink', () => unlinkPromise(p.id), 'Unlinked. The task stays as it is.') }] : []),
          ...(state !== 'dropped' ? [{ label: 'Drop…', danger: true, divide: true, onChoose: () => setOpen('drop') }] : []),
        ]

  return (
    <li data-promise={p.id} data-promise-state={state} className="border-b border-line py-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        {at !== undefined && <span className="text-caption w-14 shrink-0 pt-0.5 text-muted max-sm:w-full">{at}</span>}
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-body">
            <span className="font-semibold text-heading">{who}: </span>
            {p.what}
          </p>
          <p className="text-caption text-muted">
            {where === 'today' && <span>{name} · </span>}
            <span className={cx(PROMISE_STATE_TONE[state], state === 'overdue' && 'font-semibold')}>{promiseCaption(state, due, p.droppedReason)}</span>
            {note && <span> · {note}</span>}
            {task && <span> · Task: {task.title}</span>}
          </p>
          {quote && <p className="text-caption break-words text-muted">“{quote}”</p>}
          {where !== 'today' && suggestion && !task && (
            <p data-promise-suggestion className="text-caption flex flex-wrap items-center gap-x-2 text-muted">
              <span>Looks like the task “{suggestion.title}”.</span>
              <Button variant="text" busy={busy === 'suggest'} onClick={() => void run('suggest', () => linkPromise(p.id, suggestion.id, 'confirmed'), 'Linked.')} aria-label={`Link to the task ${suggestion.title}`}>
                Link
              </Button>
              <span aria-hidden>·</span>
              <Button variant="text" onClick={() => markNotSame(p.id, suggestion.id)} aria-label={`Not the same as the task ${suggestion.title}`}>
                Not the same
              </Button>
            </p>
          )}
          {problem && (
            <p role="alert" className="text-caption text-bad">
              {problem}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {state === 'done' || state === 'dropped' ? (
            <Button busy={busy === 'reopen'} onClick={() => void run('reopen', () => reopenPromise(p))} aria-label={`Reopen: ${p.what}`}>
              Reopen
            </Button>
          ) : (
            <Button busy={busy === 'done'} onClick={() => void run('done', () => markPromiseDone(p))} aria-label={`Done: ${p.what}`}>
              Done
            </Button>
          )}
          {remindTask && (
            <Button aria-expanded={open === 'remind'} aria-controls={composerId} onClick={() => setOpen(open === 'remind' ? undefined : 'remind')} aria-label={`Remind ${p.who === 'parent' ? 'parent' : 'student'}: ${p.what}`}>
              Remind
            </Button>
          )}
          {where !== 'meeting' && (
            <LinkButton to={meetingHref({ id: p.meetingId, studentId: p.studentId })} aria-label={`Open the meeting where ${who} agreed: ${p.what}`}>
              Open meeting
            </LinkButton>
          )}
          {more.length > 0 && (
            <button
              type="button"
              {...opensMenu((el) => setMenu(under(el)))}
              aria-expanded={Boolean(menu)}
              aria-label={`More for: ${p.what}`}
              className="control inline-flex h-9 w-9 items-center justify-center rounded-control text-muted hover:text-heading pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
            </button>
          )}
          {menu && <Menu label={`More for this promise`} at={menu} onClose={() => setMenu(undefined)} items={more} />}
        </div>
      </div>
      {open === 'remind' && remindTask && (
        <div id={composerId} className="motion-rise pt-3 pb-2">
          <ReminderComposer student={student} task={remindTask} promiseId={remindWithTask ? undefined : p.id} onDone={() => setOpen(undefined)} />
        </div>
      )}
      {open === 'drop' && <DropDialog promise={p} onClose={() => setOpen(undefined)} />}
      {open === 'link' && <LinkTaskDialog promise={p} tasks={studentTasks} suggested={suggestion} student={student} onClose={() => setOpen(undefined)} />}
      {open === 'make' && <MakeTaskDialog promise={p} onClose={() => setOpen(undefined)} />}
    </li>
  )
}

/** A list of promise rows, between hairlines. */
export function PromiseList({ promises, student, where, label }: { promises: readonly MeetingPromise[]; student: (p: MeetingPromise) => Student | undefined; where: Where; label: string }) {
  return (
    <ul aria-label={label} className="border-t border-line">
      {promises.map((p) => {
        const s = student(p)
        return s ? <PromiseRow key={p.id} promise={p} student={s} where={where} /> : null
      })}
    </ul>
  )
}

/** Drop, with an optional reason. Dropping unlinks it; its task stays as it is. */
function DropDialog({ promise: p, onClose }: { promise: MeetingPromise; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Modal title="Drop this promise" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setProblem(undefined)
          try {
            await dropPromise(p.id, reason)
            onClose()
          } catch (error) {
            setProblem(error instanceof Error ? error.message : 'The promise was not dropped.')
            setBusy(false)
          }
        }}
      >
        <p className="text-body">“{p.what}”</p>
        <Field label="Why (optional)" hint={`${PROMISE_REASON_MAX} characters at most.`}>
          <textarea data-autofocus className={textareaClass} rows={2} maxLength={PROMISE_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {problem && (
          <p role="alert" className="text-body text-bad">
            {problem}
          </p>
        )}
        <ModalFooter note={p.taskId ? 'It is unlinked from its task. The task stays as it is.' : 'Nothing is sent.'}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" busy={busy}>
            Drop
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

/** Link to one of the student's tasks not done, the suggested one first. */
function LinkTaskDialog({ promise: p, tasks, suggested, student, onClose }: { promise: MeetingPromise; tasks: readonly Task[]; suggested?: Task; student: Student; onClose: () => void }) {
  const choices = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done').sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    return suggested ? [suggested, ...open.filter((t) => t.id !== suggested.id)] : open
  }, [tasks, suggested])
  const [chosen, setChosen] = useState<string | undefined>(suggested?.id)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const owner = (t: Task) => (t.owner === 'parent' ? (student.parents.find((x) => x.id === t.ownerParentId)?.name ?? 'Parent') : t.owner === 'student' ? student.firstName : OWNER_WORD.counselor)
  return (
    <Modal title="Link to a task" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!chosen) return
          setBusy(true)
          setProblem(undefined)
          try {
            await linkPromise(p.id, chosen, 'manual')
            onClose()
          } catch (error) {
            setProblem(error instanceof Error ? error.message : 'The promise was not linked.')
            setBusy(false)
          }
        }}
      >
        <p className="text-body">“{p.what}”</p>
        {choices.length === 0 ? (
          <p className="text-body text-muted">{student.firstName} has no open tasks. Use Make a task instead.</p>
        ) : (
          <fieldset className="flex max-h-[50vh] flex-col overflow-y-auto">
            <legend className="sr-only">Tasks of {student.firstName}</legend>
            {choices.map((t) => (
              <label key={t.id} className="flex min-h-11 cursor-pointer items-start gap-3 border-b border-line py-2">
                <input type="radio" name="task" className="mt-1" checked={chosen === t.id} onChange={() => setChosen(t.id)} />
                <span className="min-w-0">
                  <span className="text-body block">{t.title}</span>
                  <span className="text-caption block text-muted">
                    {owner(t)} · by {formatDate(t.dueDate)}
                    {t.id === suggested?.id ? ' · looks like this one' : ''}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {problem && (
          <p role="alert" className="text-body text-bad">
            {problem}
          </p>
        )}
        <ModalFooter note="When the task is done, so is the promise.">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!chosen}>
            Link
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

/** Make a task from the promise: its person, words and date (7 days from today when none was said), linked to it. */
function MakeTaskDialog({ promise: p, onClose }: { promise: MeetingPromise; onClose: () => void }) {
  const base = taskForPromise(p, todayISO())
  const [title, setTitle] = useState(base.title)
  const [dueDate, setDueDate] = useState(base.dueDate)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Modal title="Make a task" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!title.trim() || !dueDate) return
          setBusy(true)
          setProblem(undefined)
          try {
            await makeTaskForPromise(p, { title, dueDate })
            onClose()
          } catch (error) {
            setProblem(error instanceof Error ? error.message : 'The task was not made.')
            setBusy(false)
          }
        }}
      >
        <Field label="Task">
          <input data-autofocus className={inputClass} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Due" hint={p.due ? undefined : 'No date was said, so it is a week from today.'}>
          <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
        </Field>
        <p className="text-caption text-muted">For: {OWNER_WORD[base.owner]}</p>
        {problem && (
          <p role="alert" className="text-body text-bad">
            {problem}
          </p>
        )}
        <ModalFooter note="Linked to this promise. Nothing is sent.">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!title.trim() || !dueDate}>
            Make task
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
