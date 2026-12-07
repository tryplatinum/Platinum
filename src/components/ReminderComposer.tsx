// A reminder about one task, drafted by the AI for one person in their
// language and for their preferred channel. The counselor reads it, edits if
// needed, and approves. An approved message waits 10 seconds, then goes out
// through the allowlist. It can still be copied and sent by hand.
//
// A reminder to the student can come with a parent copy: a second, separate
// draft to the primary parent, sent (or not) on its own. Whether "Also tell
// parent" starts ticked follows the student's setting (see parentCopyChoice in
// lib/derive.ts).
//
// A meeting promise with no task (components/meeting/Promises.tsx) is reminded
// about through this same composer: it passes the promise as a task-shaped
// stand-in and `promiseId`, so the approved message carries no task id (the
// outbox only links real tasks). It drafts and waits for approval like any
// reminder; nothing is sent by opening it.

import { useEffect, useState } from 'react'
import { findParent, parentCopyChoice } from '../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../lib/language'
import { reminderDraft, type ReminderMessage, type ReminderRecipient } from '../services/ai'
import { useData, useStore } from '../store/store'
import type { Student, Task } from '../types'
import { UNDO_SECONDS } from '../../shared/outbox'
import { bodyFor, draftProblems, fillPlaceholders, type MessageContent } from '../../shared/templates'
import { TemplatePicker, placeholderValues } from './templates'
import type { Template } from '../types'
import { canDeliver } from '../lib/delivery'
import { copyText, textWithStudentLink } from '../lib/studentLinks'
import { AiErrorNote, Button, CheckRow, Paper, SendLabel, Thinking, paperEditClass, useToast } from './ui'

/** Who a reminder about this task goes to: its owner. Counselor-owned tasks have nobody to remind. */
export function reminderRecipient(student: Student, task: Task): ReminderRecipient | undefined {
  if (task.owner === 'student') return { kind: 'student' }
  if (task.owner === 'parent') {
    const parent = findParent(student, task.ownerParentId)
    return parent && { kind: 'parent', parent }
  }
  return undefined
}

type Draft = ReminderMessage & { sent?: boolean }
const sameRecipient = (a: Pick<Draft, 'toKind' | 'parentId'>, b: Pick<Draft, 'toKind' | 'parentId'>) => a.toKind === b.toKind && a.parentId === b.parentId

export function ReminderComposer({ student, task, onDone, promiseId }: { student: Student; task: Task; onDone: () => void; /** Set when `task` stands in for a meeting promise with no task: the message then names no task. */ promiseId?: string }) {
  const data = useData()
  const sendMessage = useStore((s) => s.sendMessage)
  const toast = useToast()
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [loading, setLoading] = useState(0)
  const [error, setError] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const to = reminderRecipient(student, task)
  // The parent copy only applies to a reminder that goes to the student.
  const choice = to?.kind === 'student' ? parentCopyChoice(data, student) : { offered: false, ticked: false, parent: undefined }
  const [tellParent, setTellParent] = useState(choice.ticked)
  const parentDraft = drafts.find((d) => d.toKind === 'parent' && to?.kind === 'student')

  const draft = (recipient: ReminderRecipient, { replace = false, useNotes = true } = {}) => {
    setLoading((n) => n + 1)
    setError(undefined)
    reminderDraft(data, student, task, recipient, { useNotes })
      // One draft per recipient, even if the request ran twice. A redraft takes the old one's place.
      .then((message) => setDrafts((d) => (d.some((x) => sameRecipient(x, message)) ? (replace ? d.map((x) => (sameRecipient(x, message) && !x.sent ? message : x)) : d) : [...d, message])))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong.'))
      .finally(() => setLoading((n) => n - 1))
  }

  // Draft once when the composer opens: the reminder, and the parent copy if it starts ticked.
  useEffect(() => {
    if (!to) return
    draft(to)
    if (choice.offered && choice.ticked && choice.parent) draft({ kind: 'parent', parent: choice.parent })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id])

  if (!to) return <p className="text-body text-muted">This task is yours.</p>
  /** A blank a template left in the text. It blocks approval, as it does in the Inbox. */
  const blank = (d: ReminderMessage) => (d.body.includes('{{') ? draftProblems(d.body, d.toKind === 'student')[0] : undefined)

  const toggleParent = (checked: boolean) => {
    setTellParent(checked)
    if (checked && !parentDraft && choice.parent) draft({ kind: 'parent', parent: choice.parent })
    // A copy already sent is in the log and stays on screen.
    if (!checked) setDrafts((d) => d.filter((x) => x.toKind !== 'parent' || x.sent))
  }

  /** Each message is approved and logged on its own. */
  const send = (i: number) => {
    const d = drafts[i]
    sendMessage({
      studentId: student.id,
      toKind: d.toKind,
      toName: d.toName,
      parentId: d.parentId,
      channel: d.channel,
      language: d.language,
      kind: d.kind,
      body: d.body,
      bodyEn: d.bodyEn,
      trigger: 'approved',
      taskId: promiseId ? undefined : task.id,
      note: d.toKind === 'parent' && to.kind === 'student' ? 'Parent copy of a reminder' : undefined,
    }, d.toKind === 'student' ? d.usedNote : undefined)
    // One that Platinum sends says so itself, with its countdown and Undo.
    if (!canDeliver(d.channel)) toast(`Copied. Paste it into ${CHANNEL_LABEL[d.channel]} to ${d.toName}.`)
    const left = drafts.filter((x, j) => j !== i && !x.sent).length
    if (left === 0 && loading === 0) onDone()
    else setDrafts((all) => all.map((x, j) => (j === i ? { ...x, sent: true } : x)))
  }

  /** On a channel that is not connected: nothing is approved or logged unless the text reached the clipboard. */
  const copyThenSend = (i: number) => {
    const d = drafts[i]
    setError(undefined)
    void copyText(d.toKind === 'student' ? textWithStudentLink(student.id, d.body) : d.body)
      .then(() => send(i))
      .catch((e: unknown) => setError(`${e instanceof Error ? e.message : 'Nothing was copied.'} This message is not marked approved.`))
  }

  /** "Use a template": the template's text, with its blanks filled from this student's record, takes the place of the draft. Nothing is sent. */
  const useTemplate = (template: Template) => {
    setPicking(false)
    const i = drafts.findIndex((d) => !d.sent && d.toKind === to.kind)
    if (i < 0) return
    const content = template.content as MessageContent
    const parent = to.kind === 'parent' ? to.parent : undefined
    const chosen = bodyFor(content, drafts[i].language)
    const filled = fillPlaceholders(chosen.body, placeholderValues(data, student, parent, task.dueDate), to.kind === 'student')
    setDrafts((all) => all.map((x, j) => (j === i ? { ...x, body: filled.text, bodyEn: undefined, usedNote: undefined, warnings: chosen.missing ? [`“${template.name}” has no ${LANGUAGE_LABEL[drafts[i].language]} version, so this is the English text.`] : [] } : x)))
    setEditing(true)
  }

  const patch = (i: number, fields: Partial<ReminderMessage>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...fields } : x)))

  const allSent = drafts.length > 0 && drafts.every((d) => d.sent)
  return (
    <div className="flex flex-col gap-4" data-reminder-composer>
      {drafts.map((d, i) => {
        const isCopy = d.toKind === 'parent' && to.kind === 'student'
        const line = `${isCopy ? 'Parent copy to' : 'To'} ${d.toName} · ${CHANNEL_LABEL[d.channel]}${d.language !== 'en' ? ` · ${LANGUAGE_LABEL[d.language]}` : ''}`
        return (
          <div key={d.toKind + (d.parentId ?? '')} className="motion-fade flex flex-col gap-2">
            {d.warnings.map((w) => (
              <p key={w} role="alert" className="text-caption text-warn">
                Check: {w}
              </p>
            ))}
            <Paper to={line} ai={d.source ?? true}>
              {editing && !d.sent ? (
                <>
                  <textarea aria-label={`Message to ${d.toName}`} lang={d.language} className={paperEditClass} rows={4} value={d.body} onChange={(e) => patch(i, { body: e.target.value })} />
                  {d.bodyEn !== undefined && (
                    <>
                      <span className="text-caption mt-3 block border-t border-line pt-3 text-muted">English, for your records</span>
                      <textarea aria-label="English version, for your records" className={paperEditClass} rows={3} value={d.bodyEn} onChange={(e) => patch(i, { bodyEn: e.target.value })} />
                    </>
                  )}
                </>
              ) : (
                <>
                  <span lang={d.language}>{d.body}</span>
                  {d.bodyEn && (
                    <>
                      <span className="text-caption mt-3 block border-t border-line pt-3 text-muted">English</span>
                      <span lang="en" className="block">
                        {d.bodyEn}
                      </span>
                    </>
                  )}
                </>
              )}
            </Paper>
            {d.usedNote && !d.sent && (
              <p className="text-caption flex flex-wrap items-center gap-2 text-muted">
                <span>Used: {d.usedNote.text}</span>
                <Button variant="text" disabled={loading > 0} onClick={() => draft({ kind: 'student' }, { replace: true, useNotes: false })}>
                  Redraft without it
                </Button>
              </p>
            )}
            {!d.sent && blank(d) && (
              <p role="alert" className="text-caption text-bad">
                {blank(d)} It cannot be approved until then.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {d.sent ? (
                <span className="motion-fade text-caption text-good">{canDeliver(d.channel) ? `Approved. Sending in ${UNDO_SECONDS} seconds.` : `Copied. Paste it into ${CHANNEL_LABEL[d.channel]}.`}</span>
              ) : !canDeliver(d.channel) ? (
                <>
                  <Button aria-label={`Copy for ${CHANNEL_LABEL[d.channel]}, to ${d.toName}`} onClick={() => copyThenSend(i)} disabled={loading > 0 || !d.body.trim() || blank(d) !== undefined}>
                    Copy for {CHANNEL_LABEL[d.channel]}
                  </Button>
                  <span className="text-caption text-warn">Send by hand in {CHANNEL_LABEL[d.channel]}.</span>
                </>
              ) : (
                <Button aria-label={`Approve and send to ${d.toName}`} onClick={() => send(i)} disabled={loading > 0 || !d.body.trim() || blank(d) !== undefined}>
                  <SendLabel>Approve and send</SendLabel>
                </Button>
              )}
            </div>
          </div>
        )
      })}

      {loading > 0 && <Thinking inline label="Drafting…" />}
      <AiErrorNote message={error} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {choice.offered && choice.parent && (
          <CheckRow checked={tellParent} disabled={loading > 0 || Boolean(parentDraft?.sent)} onChange={toggleParent}>
            <span title={`${choice.parent.name}, by ${CHANNEL_LABEL[choice.parent.channel]}`}>Also tell parent</span>
          </CheckRow>
        )}
        <Button variant="text" onClick={() => setEditing(!editing)} disabled={drafts.length === 0 || allSent}>
          {editing ? 'Done editing' : 'Edit'}
        </Button>
        <Button variant="text" onClick={() => setPicking(true)} disabled={loading > 0 || drafts.length === 0 || allSent}>
          Use a template
        </Button>
        {picking && <TemplatePicker kinds={['message']} title="Use a template" only={(t) => (t.content as MessageContent).to === to.kind} onPick={useTemplate} onClose={() => setPicking(false)} />}
        {error && drafts.length === 0 && <Button onClick={() => draft(to)}>Try again</Button>}
        <Button variant="text" className="text-muted" onClick={onDone}>
          {drafts.some((d) => d.sent) ? 'Close' : 'Cancel'}
        </Button>
      </div>
    </div>
  )
}
