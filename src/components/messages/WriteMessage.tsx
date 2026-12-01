// "Write a message": a message the counselor types themselves, to one student
// or one parent. It does not send. It makes a draft that waits in the Inbox and
// in the person's conversation, exactly as a draft from a message template
// does, and goes out only when the counselor approves it there.

import { useState } from 'react'
import { templateOutboxKind } from '../../../shared/templates'
import { fullName } from '../../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'
import { Button, Field, Modal, inputClass, textareaClass, useToast } from '../ui'

/** `onMade` is given the conversation the draft is now waiting in. */
export function WriteMessage({ studentId, onClose, onMade }: { studentId?: ID; onClose: () => void; onMade?: (conversationId: string) => void }) {
  const data = useData()
  const addMessageDrafts = useStore((s) => s.addMessageDrafts)
  const toast = useToast()
  const students = data.students.filter((s) => !s.archived)
  const [chosen, setChosen] = useState(students.some((s) => s.id === studentId) ? studentId! : (students[0]?.id ?? ''))
  /** '' is the student; otherwise a parent's id. */
  const [to, setTo] = useState('')
  const [body, setBody] = useState('')

  const student = students.find((s) => s.id === chosen)
  const parent = student?.parents.find((p) => p.id === to)
  const channel = parent ? parent.channel : (student?.preferredChannel ?? 'text')
  const language = parent?.language ?? 'en'

  return (
    <Modal title="Write a message" onClose={onClose} typed={Boolean(body.trim())}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!student || !body.trim()) return
          addMessageDrafts([
            {
              studentId: student.id,
              toKind: parent ? 'parent' : 'student',
              parentId: parent?.id,
              toName: parent ? parent.name : fullName(student),
              channel,
              language,
              kind: templateOutboxKind(parent ? 'parent' : 'student'),
              body: body.trim(),
            },
          ])
          toast('Draft in the Inbox. Nothing was sent.')
          onMade?.(parent ? `parent:${student.id}:${parent.id}` : `student:${student.id}`)
          onClose()
        }}
      >
        <p className="text-sm text-ink-soft">
          This makes a draft. <strong className="text-ink">Nothing is sent</strong> until you approve it in the Inbox or in the conversation.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Student">
            <select
              className={inputClass}
              value={chosen}
              onChange={(e) => {
                setChosen(e.target.value)
                setTo('')
              }}
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {fullName(s)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To">
            <select className={inputClass} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">{student ? `${student.firstName} (student)` : 'Student'}</option>
              {student?.parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (parent)
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Message">
          <textarea data-autofocus required rows={6} lang={language} className={textareaClass} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <p className="text-[13px] text-muted">
          Goes by {CHANNEL_LABEL[channel]}
          {channel === 'email' ? ', under a standard subject line' : ''}
          {parent && language !== 'en' ? `. ${parent.name} reads ${LANGUAGE_LABEL[language]}, and the message is sent as you write it` : ''}. The channel is the one {parent ? 'this parent' : 'the student'} prefers, set on the student’s page.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!student || !body.trim()}>
            Put the draft in the Inbox
          </Button>
        </div>
      </form>
    </Modal>
  )
}
