// "Write a message": a message the counselor types themselves, to one student
// or one parent. It does not send. It makes a draft that waits in the Inbox and
// in the person's conversation, exactly as a draft from a message template
// does, and goes out only when the counselor approves it there.

import { useState } from 'react'
import { templateOutboxKind } from '../../../shared/templates'
import { fullName } from '../../lib/derive'
import { notify } from '../../lib/notify'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'
import { Button, Field, Modal, ModalFooter, inputClass, textareaClass } from '../ui'
import { useAskBeforeClose, useAskBeforeUnload } from '../unsaved'

/** `onMade` is given the conversation the draft is now waiting in. */
export function WriteMessage({ studentId, startBody, onClose, onMade }: { studentId?: ID; /** Words the box starts with (a reminder's first line). The counselor edits them; nothing is saved until they press. */ startBody?: string; onClose: () => void; onMade?: (conversationId: string) => void }) {
  const data = useData()
  const addMessageDrafts = useStore((s) => s.addMessageDrafts)
  const students = data.students.filter((s) => !s.archived)
  const [chosen, setChosen] = useState(students.some((s) => s.id === studentId) ? studentId! : (students[0]?.id ?? ''))
  /** '' is the student; otherwise a parent's id. */
  const [to, setTo] = useState('')
  const [body, setBody] = useState(startBody ?? '')

  const student = students.find((s) => s.id === chosen)
  const parent = student?.parents.find((p) => p.id === to)
  const channel = parent ? parent.channel : (student?.preferredChannel ?? 'text')
  const language = parent?.language ?? 'en'
  // Closing with a message typed and not saved as a draft asks first.
  const unsaved = Boolean(body.trim()) && body.trim() !== (startBody ?? '').trim()
  const close = useAskBeforeClose(unsaved, onClose, { title: 'Discard this message?', body: 'It has not been saved as a draft. Closing now loses what you typed.', action: 'Discard' })
  useAskBeforeUnload(unsaved)

  return (
    <Modal title="Write a message" onClose={close} typed={unsaved}>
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
          notify('The draft is in the Inbox', { action: { label: 'Review', to: '/app' } })
          onMade?.(parent ? `parent:${student.id}:${parent.id}` : `student:${student.id}`)
          onClose()
        }}
      >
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
          <textarea data-autofocus required rows={6} lang={language} className={`${textareaClass} font-paper text-[17px] leading-7`} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {/* The filled button is muted only while there is nothing to save, and says why. */}
        <ModalFooter className="!mt-2" note={`${[CHANNEL_LABEL[channel], parent && language !== 'en' && `${LANGUAGE_LABEL[language]}, sent as written`].filter(Boolean).join(' · ')}. Nothing is sent until you approve.`}>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!student || !body.trim()} title={body.trim() ? undefined : 'Write the message first.'}>
            Save draft
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
