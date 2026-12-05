// One student's text for the week, as it is read and sent: draft or redraft,
// the edit box and its length, Copy, "Open in Messages" and Skip. What the text
// was built from (the facts, which task leads and why, the note it used) and
// "Also tell parent" with its parent copy are behind one "Details" disclosure.
//
// Taken out of the old Weekly texts tab unchanged in what it does. Nothing is
// texted by Platinum: Copy and "Open in Messages" hand the text to the
// counselor, and pressing either is their approval.
//
// Also here: the parent copy on its own (it shows in the parent's conversation
// too), and the week's finished texts, where a skip can be taken back.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { STUDENT_LINK_PLACEHOLDER, STUDENT_LINK_PREVIEW, previewStudentLink } from '../../../shared/dispatch'
import { formatTimestamp } from '../../lib/dates'
import { findParent, findStudent, fullName, weeklyTextsDone, type WeeklyTextRow as Row } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { studentLanguage } from '../../lib/language'
import { weeklyTextFactLines, weeklyTextFacts } from '../../lib/reminders'
import { useData, useStore } from '../../store/store'
import type { Student, WeeklyText } from '../../types'
import { AiErrorNote, AiTag, Button, CheckRow, DecisionBar, Disclosure, Paper, RuledHeading, cx, paperEditClass, useToast } from '../ui'
import { WeeklyTextSend, WeeklyTextSendNote, weeklyTextLength, weeklyTextLimit, weeklyTextTooLong } from '../WeeklyTextSend'
import { draftWeekly, parentChoice, setTellParent, useWeeklyDrafting } from './weeklyDrafting'

/**
 * The decision bar of one message among several on a page: the same order and
 * the same place for the reason, but not stuck to the bottom and with no line
 * of its own. It sits right under its Paper, and its row ends on a line.
 */
export const ROW_BAR = '!static w-full !border-t-0 !bg-transparent !py-0'

export function WeeklyTextRow({ row }: { row: Row }) {
  const { student, draft } = row
  const data = useData()
  const firm = data.firm
  const { updateWeeklyText, skipWeeklyText } = useStore.getState()
  const error = useWeeklyDrafting((s) => s.errors[student.id])
  const busy = useWeeklyDrafting((s) => Boolean(s.busy[student.id]))
  const tellState = useWeeklyDrafting((s) => s.tell)
  const parent = parentChoice(data, row, tellState)
  const onDraft = (options?: Parameters<typeof draftWeekly>[1]) => void draftWeekly(row, options)
  const [text, setText] = useState(draft?.body ?? '')
  // A new or redrafted text replaces what is in the box.
  useEffect(() => setText(draft?.body ?? ''), [draft?.id, draft?.body])

  // Before a draft exists, show the facts it would be built from (link filled at send).
  const facts = draft?.facts ?? weeklyTextFactLines(weeklyTextFacts(student, firm.counselorFirstName, row.items, STUDENT_LINK_PLACEHOLDER))
  const phone = student.phone?.trim()
  const language = studentLanguage(student)
  const over = weeklyTextTooLong(text, language)

  const skip = (
    <Button variant="text" aria-label={`Skip ${student.firstName} this week`} onClick={() => skipWeeklyText(student.id, row.weekStart)}>
      Skip
    </Button>
  )
  const tell = parent.offered && parent.parent && (
    <CheckRow
      checked={parent.ticked}
      disabled={busy || draft?.parentCopy?.status === 'sent'}
      onChange={(checked) => setTellParent(row, checked)}
      hint={`${parent.parent.name} · ${CHANNEL_LABEL[parent.parent.channel]}`}
    >
      Also tell parent
    </CheckRow>
  )
  const factsUsed = (
    <div>
      <p className="text-caption text-muted">Facts used</p>
      <ul className="text-caption text-muted">
        {facts.map((line) => (
          <li key={line} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  )
  const to = (
    <span>
      To{' '}
      <Link to={`/app/students/${student.id}`} className="text-accent hover:underline">
        {fullName(student)}
      </Link>
      {' · '}
      {phone || 'no phone number'}
    </span>
  )

  // Nothing to read yet: draft it, or skip the week. The facts are a press away.
  if (!draft) {
    return (
      <div className="flex flex-col items-start gap-1">
        {/* One row: who it is to at the left, Draft and Skip at the far right. */}
        <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-caption min-w-0 text-muted">{to} · Not drafted</p>
          <div role="group" aria-label={`Text to ${student.firstName}`} className="flex shrink-0 items-center gap-3">
            <Button onClick={() => onDraft()} busy={busy} aria-label={`Draft the text to ${student.firstName}`}>
              {busy ? 'Drafting…' : 'Draft'}
            </Button>
            {skip}
          </div>
        </div>
        <AiErrorNote message={error} />
        <Disclosure label="Details">
          <div className="flex flex-col gap-3 pb-1">
            {factsUsed}
            {tell}
          </div>
        </Disclosure>
      </div>
    )
  }

  return (
    <div className="motion-fade flex max-w-[680px] flex-col gap-2">
      <Paper to={to} ai={draft.source ?? false} className="w-full">
        <textarea
          className={cx(paperEditClass, 'min-h-32')}
          aria-label={`Text to ${student.firstName}`}
          value={previewStudentLink(text)}
          onChange={(e) => setText(e.target.value.split(STUDENT_LINK_PREVIEW).join(STUDENT_LINK_PLACEHOLDER))}
          onBlur={() => updateWeeklyText(draft.id, text)}
        />
        {/* How long it is, inside the Paper at its bottom right. */}
        <span className={cx('nums text-caption mt-1 block text-right font-sans', over ? 'text-bad' : 'text-muted')} aria-live="polite">
          {weeklyTextLength(text, language)} of {weeklyTextLimit(language)}
          {over && '. Too long for one text.'}
        </span>
      </Paper>
      <AiErrorNote message={error} />
      {/* Copy or Open in Messages first, then Redraft, then Skip. With no number on file the bar says so. */}
      <DecisionBar label={`Text to ${student.firstName}`} className={ROW_BAR} note={phone ? undefined : `${student.firstName} has no phone number.`}>
        <WeeklyTextSend draft={draft} student={student} text={text}>
          <Button variant="text" onClick={() => onDraft()} busy={busy}>
            {busy ? 'Drafting' : 'Redraft'}
          </Button>
        </WeeklyTextSend>
        {skip}
      </DecisionBar>
      <Disclosure label={draft.parentCopy ? 'Details and parent copy' : 'Details'}>
        <div className="flex flex-col gap-3 pb-1">
          {factsUsed}
          {draft.lead && (
            <p className="text-caption text-muted">
              Leads with: {draft.lead.title}
              {draft.lead.changedOrder && ', ahead of one more overdue'}
              {draft.lead.reason && `. ${draft.lead.reason}`}
            </p>
          )}
          {draft.usedNote && (
            <p className="text-caption flex flex-wrap items-center gap-2 text-muted">
              <span>Used: {draft.usedNote.text}</span>
              <Button variant="text" disabled={busy} onClick={() => onDraft({ useNotes: false })}>
                Redraft without it
              </Button>
            </p>
          )}
          {phone && <WeeklyTextSendNote student={student} />}
          {tell}
          {draft.parentCopy && <ParentCopyBlock text={draft} student={student} />}
        </div>
      </Disclosure>
    </div>
  )
}

/** This week's texts that are finished with, so a skip can be taken back. */
export function WeeklyDone() {
  const data = useData()
  const unskip = useStore((s) => s.unskipWeeklyText)
  const done = weeklyTextsDone(data)
  if (done.length === 0) return null
  return (
    <section aria-label="Done this week" className="mt-8">
      <RuledHeading level={3} count={done.length}>
        Done this week
      </RuledHeading>
      <ul>
        {done.map((w) => {
          const student = findStudent(data, w.studentId)
          return (
            <li key={w.id} className="flex flex-col gap-2 border-b border-line py-2">
              <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-2">
                <span className="text-row">{student ? fullName(student) : 'Removed student'}</span>
                <span className="flex flex-wrap items-center gap-3">
                  {w.status === 'sent' ? (
                    <span className="text-caption text-good">Sent from your phone</span>
                  ) : (
                    <>
                      <span className="text-caption text-muted">Skipped</span>
                      <Button variant="text" aria-label={`Undo skipping ${student?.firstName ?? 'this student'}`} onClick={() => unskip(w.id)}>
                        Undo
                      </Button>
                    </>
                  )}
                </span>
              </div>
              {w.status === 'sent' && w.approval && (
                <span className="text-caption text-muted">
                  Approved by {w.approval.by}, {formatTimestamp(w.approval.at)}
                </span>
              )}
              {/* A parent copy still waiting for approval stays within reach after the student's text is done. */}
              {student && w.parentCopy && <ParentCopyBlock text={w} student={student} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * The parent copy that goes with a weekly text: its own short draft to the
 * primary parent about one task, in their language and for their channel.
 * "Copy" is the counselor's approval of this message alone; it is logged
 * separately from the student's text. It never contains a "thing to remember".
 */
export function ParentCopyBlock({ text, student, bare }: { text: WeeklyText; student: Student; /** Inside a bubble of its own: no panel around it. */ bare?: boolean }) {
  const data = useData()
  const { updateWeeklyParentCopy, sendWeeklyParentCopy } = useStore.getState()
  const toast = useToast()
  const copy = text.parentCopy!
  const parent = findParent(student, copy.parentId)
  const task = data.tasks.find((t) => t.id === copy.taskId)
  const [body, setBody] = useState(copy.body)
  const [bodyEn, setBodyEn] = useState(copy.bodyEn)
  useEffect(() => {
    setBody(copy.body)
    setBodyEn(copy.bodyEn)
  }, [copy.body, copy.bodyEn])
  if (!parent) return null
  const sent = copy.status === 'sent'
  const channel = CHANNEL_LABEL[copy.channel]

  return (
    <div data-bare={bare || undefined} className="flex max-w-[680px] flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-caption text-muted">
          To {parent.name} · {channel}
          {copy.language !== 'en' && ` · ${LANGUAGE_LABEL[copy.language]}`}
        </span>
        <AiTag source={copy.source} />
        {sent && <span className="text-caption text-good">Logged as sent</span>}
        {sent && copy.approval && (
          <span className="text-caption text-muted">
            Approved by {copy.approval.by}, {formatTimestamp(copy.approval.at)}
          </span>
        )}
      </div>
      {task && <p className="text-caption text-muted">About: {task.title}</p>}
      {!sent &&
        copy.warnings?.map((w) => (
          <p key={w} role="alert" className="text-caption text-warn">
            Check: {w}
          </p>
        ))}
      {sent ? (
        <>
          <Paper lang={copy.language}>
            {copy.body}
            {copy.bodyEn && (
              <span lang="en" className="mt-4 block border-t border-paper-edge pt-4">
                <span className="text-caption block text-muted">English</span>
                {copy.bodyEn}
              </span>
            )}
          </Paper>
        </>
      ) : (
        <>
          <div className="paper flex flex-col gap-4">
            <textarea
              className={cx(paperEditClass, 'min-h-24')}
              lang={copy.language}
              aria-label={`Message to ${parent.name}`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onBlur={() => updateWeeklyParentCopy(text.id, { body })}
            />
            {bodyEn !== undefined && (
              <div className="border-t border-paper-edge pt-4">
                <span className="text-caption block text-muted">English</span>
                <textarea className={paperEditClass} rows={3} aria-label="English version, for your records" value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} onBlur={() => updateWeeklyParentCopy(text.id, { bodyEn })} />
              </div>
            )}
          </div>
          <DecisionBar label={`Message to ${parent.name}`} className={ROW_BAR} note="Copying approves this message.">
            <Button
              disabled={!body.trim()}
              onClick={() => {
                void navigator.clipboard?.writeText(body)
                updateWeeklyParentCopy(text.id, { body, bodyEn })
                sendWeeklyParentCopy(text.id)
                toast(`Copied. Paste it into ${channel} to ${parent.name}.`)
              }}
            >
              Copy for {channel}
            </Button>
          </DecisionBar>
        </>
      )}
    </div>
  )
}
