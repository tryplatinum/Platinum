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
import { WEEKLY_TEXT_MAX, weeklyTextFactLines, weeklyTextFacts } from '../../lib/reminders'
import { useData, useStore } from '../../store/store'
import type { Student, WeeklyText } from '../../types'
import { AiErrorNote, AiTag, Button, CheckRow, Disclosure, Note, Pill, cx, textareaClass, useToast } from '../ui'
import { WeeklyTextSend, WeeklyTextSendNote, weeklyTextLength, weeklyTextTooLong } from '../WeeklyTextSend'
import { draftWeekly, parentChoice, setTellParent, useWeeklyDrafting } from './weeklyDrafting'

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
  const over = weeklyTextTooLong(text)

  const skip = (
    <Button variant="quiet" aria-label={`Skip ${student.firstName} this week`} onClick={() => skipWeeklyText(student.id, row.weekStart)}>
      Skip this week
    </Button>
  )
  const tell = parent.offered && parent.parent && (
    <CheckRow
      checked={parent.ticked}
      disabled={busy || draft?.parentCopy?.status === 'sent'}
      onChange={(checked) => setTellParent(row, checked)}
      hint={draft ? `${parent.parent.name}, by ${CHANNEL_LABEL[parent.parent.channel]}. A separate short message, approved on its own.` : `${parent.parent.name}, by ${CHANNEL_LABEL[parent.parent.channel]}`}
    >
      Also tell parent
    </CheckRow>
  )
  const factsUsed = (
    <div>
      <p className="text-xs font-semibold text-muted">Facts used, computed by Platinum · {facts.length}</p>
      <ul className="mt-1 space-y-0.5 rounded-control border border-line p-3 text-[13px] leading-relaxed text-ink-soft">
        {facts.map((line) => (
          <li key={line} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  )
  const to = (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      <span>
        Text to{' '}
        <Link to={`/app/students/${student.id}`} className="tap-link font-semibold text-accent hover:underline">
          {fullName(student)}
        </Link>
        {' · '}
        {phone || 'no phone number'}
      </span>
      {draft?.source && <AiTag source={draft.source} />}
    </p>
  )

  // Nothing to read yet: draft it, or skip the week. The facts are a press away.
  if (!draft) {
    return (
      <div className="flex flex-col gap-2">
        {to}
        <p className="text-sm text-ink-soft">Not drafted yet.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => onDraft()} busy={busy} aria-label={`Draft the text to ${student.firstName}`}>
            {busy ? 'Drafting…' : 'Draft'}
          </Button>
          {skip}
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
    <div className="motion-fade flex flex-col gap-2">
      {to}
      <textarea
        className={cx(textareaClass, 'min-h-32')}
        aria-label={`Text to ${student.firstName}`}
        value={previewStudentLink(text)}
        onChange={(e) => setText(e.target.value.split(STUDENT_LINK_PREVIEW).join(STUDENT_LINK_PLACEHOLDER))}
        onBlur={() => updateWeeklyText(draft.id, text)}
      />
      <p className={cx('nums text-[13px]', over ? 'font-semibold text-bad' : 'text-muted')} aria-live="polite">
        {weeklyTextLength(text)} of {WEEKLY_TEXT_MAX} characters{over && '. Too long for one text: shorten it.'}
      </p>
      {draft.source?.kind === 'placeholder' && (
        <Note tone="warn">
          <strong>Fixed template, not AI wording.</strong> {draft.source.reason}
        </Note>
      )}
      <AiErrorNote message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <WeeklyTextSend draft={draft} student={student} text={text}>
          <Button variant="quiet" onClick={() => onDraft()} busy={busy}>
            {busy ? 'Drafting…' : 'Draft again'}
          </Button>
        </WeeklyTextSend>
        {skip}
      </div>
      <Disclosure label={draft.parentCopy ? 'Details and the parent copy' : 'Details'}>
        <div className="flex flex-col gap-3 pb-1">
          {factsUsed}
          {draft.lead && (
            <p className="text-[13px] text-ink-soft">
              <strong>Leads with:</strong> {draft.lead.title}
              <span className="text-muted">
                {' '}
                · the AI’s choice of the most urgent task{draft.lead.changedOrder ? ', ahead of one that is more overdue' : ', which is also the most overdue'}
                {draft.lead.reason && `. Its reason: ${draft.lead.reason}`}
              </span>
            </p>
          )}
          {draft.usedNote && (
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
              <span>
                <strong>Used:</strong> {draft.usedNote.text}
              </span>
              <Button variant="quiet" className="-my-2" disabled={busy} onClick={() => onDraft({ useNotes: false })}>
                Redraft without it
              </Button>
            </p>
          )}
          <WeeklyTextSendNote student={student} />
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
    <section aria-label="Done this week" className="border-t border-line">
      <h3 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Done this week · {done.length}</h3>
      <ul>
        {done.map((w) => {
          const student = findStudent(data, w.studentId)
          return (
            <li key={w.id} className="flex flex-col gap-2 px-4 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <span className="font-semibold">{student ? fullName(student) : 'Removed student'}</span>
                <span className="flex flex-wrap items-center gap-2">
                  {w.status === 'sent' ? (
                    <Pill tone="good">Sent from your phone</Pill>
                  ) : (
                    <>
                      <Pill>Skipped</Pill>
                      <Button variant="quiet" aria-label={`Undo skipping ${student?.firstName ?? 'this student'}`} onClick={() => unskip(w.id)}>
                        Undo
                      </Button>
                    </>
                  )}
                </span>
              </div>
              {w.status === 'sent' && w.approval && (
                <span className="text-[13px] text-muted">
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
    <div className={cx('flex flex-col gap-2', !bare && 'rounded-lg bg-canvas p-3')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-muted">
          Parent copy · {channel} to {parent.name}
          {copy.language !== 'en' && ` · ${LANGUAGE_LABEL[copy.language]}`}
        </span>
        <AiTag source={copy.source} />
        {sent && <Pill tone="good">Logged as sent</Pill>}
        {sent && copy.approval && (
          <span className="text-[13px] text-muted">
            Approved by {copy.approval.by}, {formatTimestamp(copy.approval.at)}
          </span>
        )}
      </div>
      {task && <p className="text-[13px] text-muted">About: {task.title}</p>}
      {!sent && copy.source.kind === 'placeholder' && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
          <strong>Fixed template, not AI wording.</strong> {copy.source.reason}
        </p>
      )}
      {!sent &&
        copy.warnings?.map((w) => (
          <p key={w} role="alert" className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
            Check before sending: {w}
          </p>
        ))}
      {sent ? (
        <>
          <p lang={copy.language} className="whitespace-pre-wrap rounded-lg bg-surface px-3 py-2.5 text-sm leading-relaxed">
            {copy.body}
          </p>
          {copy.bodyEn && <p className="whitespace-pre-wrap px-1 text-[13px] leading-relaxed text-muted">English: {copy.bodyEn}</p>}
        </>
      ) : (
        <>
          <textarea
            className={cx(textareaClass, 'min-h-24')}
            lang={copy.language}
            aria-label={`Message to ${parent.name}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onBlur={() => updateWeeklyParentCopy(text.id, { body })}
          />
          {bodyEn !== undefined && (
            <textarea className={textareaClass} rows={3} aria-label="English version, for your records" value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} onBlur={() => updateWeeklyParentCopy(text.id, { bodyEn })} />
          )}
          <div className="flex flex-wrap items-center gap-2">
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
            <span className="text-[13px] text-muted">Copying is your approval of this message on its own. Untick “Also tell parent” to drop it.</span>
          </div>
        </>
      )}
    </div>
  )
}
