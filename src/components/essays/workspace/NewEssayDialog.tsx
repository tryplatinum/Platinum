// `New essay`: the app's dialog, asking in order for the name, the college,
// the prompt kind, the prompt, the limit and the deadline (and first for the
// student, when it was opened from `Essays` in the sidebar). When the student
// has another essay of the chosen kind with text, one checkbox offers to start
// from its current draft. A card of the Essays home's `Start a new essay`
// opens it with `start` filled in; every field can still be changed. Layout
// only, to the contract in ./contract.ts: it holds no data, calls no service
// and knows no route.

import { useId, useRef, useState, type FormEvent } from 'react'
import { PROMPT_KINDS, PROMPT_KIND_LABEL, type PromptKind } from '../../../../shared/essayWorkspace'
import { Button, CheckRow, Field, Modal, ModalFooter, Note, SegmentedControl, inputBase, inputClass, textareaClass } from '../../ui'
import type { NewEssayDialogProps, NewEssayInput } from './contract'

/** "Why Halden’s", "Why Lakeshore Arts’". */
export const possessive = (name: string): string => (/s$/i.test(name) ? `${name}’` : `${name}’s`)

const UNITS: { value: NewEssayInput['limitUnit']; label: string }[] = [
  { value: 'words', label: 'words' },
  { value: 'characters', label: 'characters' },
]

export function NewEssayDialog({ start, students, studentId, onStudent, colleges, collegeId, startFrom, busy, problem, onClose, onCreate }: NewEssayDialogProps) {
  const [name, setName] = useState('')
  const [college, setCollege] = useState(collegeId && colleges.some((c) => c.id === collegeId) ? collegeId : '')
  const [kind, setKind] = useState<PromptKind>(start?.promptKind ?? 'personal_statement')
  const [prompt, setPrompt] = useState(start?.prompt ?? '')
  const [limit, setLimit] = useState(start?.limit ? String(start.limit) : '')
  const [unit, setUnit] = useState<NewEssayInput['limitUnit']>(start?.limitUnit ?? 'words')
  const [deadline, setDeadline] = useState('')
  // The essay the box was ticked for: a change of kind to another essay, or to none, unticks it.
  const [tickedFor, setTickedFor] = useState<string>()
  const [unnamed, setUnnamed] = useState(false)
  const [unchosen, setUnchosen] = useState(false)
  const studentRef = useRef<HTMLSelectElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const limitId = useId()
  const offer = startFrom(kind)
  const ticked = !!offer && tickedFor === offer.id

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (students && !studentId) {
      setUnchosen(true)
      studentRef.current?.focus()
      return
    }
    const trimmed = name.trim()
    if (!trimmed) {
      setUnnamed(true)
      nameRef.current?.focus()
      return
    }
    const max = Number(limit)
    const input: NewEssayInput = {
      name: trimmed,
      promptKind: kind,
      prompt: prompt.trim(),
      limitUnit: unit,
      ...(college ? { collegeId: college } : {}),
      ...(limit.trim() && Number.isInteger(max) && max > 0 ? { limit: max } : {}),
      ...(deadline ? { deadline } : {}),
      ...(ticked && offer ? { startFromId: offer.id } : {}),
    }
    onCreate(input)
  }

  return (
    <Modal title="New essay" onClose={onClose} typed>
      <form data-new-essay onSubmit={submit} noValidate className="flex flex-col gap-4">
        {students && (
          <Field label="Student">
            <select
              ref={studentRef}
              data-autofocus
              name="student"
              required
              aria-invalid={unchosen || undefined}
              className={inputClass}
              value={studentId ?? ''}
              onChange={(e) => {
                // The colleges and the draft to start from are the student's own.
                setCollege('')
                setTickedFor(undefined)
                if (e.target.value) setUnchosen(false)
                onStudent?.(e.target.value)
              }}
            >
              <option value="">Choose a student</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {unchosen && (
          <Note tone="bad" role="alert" className="-mt-3">
            Choose the student this essay is for.
          </Note>
        )}
        <Field label="Name">
          <input
            ref={nameRef}
            data-autofocus={students ? undefined : true}
            name="name"
            required
            aria-invalid={unnamed || undefined}
            className={inputClass}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (e.target.value.trim()) setUnnamed(false)
            }}
          />
        </Field>
        {unnamed && (
          <Note tone="bad" role="alert" className="-mt-3">
            Give the essay a name.
          </Note>
        )}
        <Field label="College">
          <select name="college" className={inputClass} value={college} onChange={(e) => setCollege(e.target.value)}>
            <option value="">No college (Common App and the like)</option>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prompt kind">
          <select name="kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as PromptKind)}>
            {PROMPT_KINDS.map((k) => (
              <option key={k} value={k}>
                {PROMPT_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prompt">
          <textarea name="prompt" rows={3} className={textareaClass} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </Field>
        <div>
          <label htmlFor={limitId} className="text-label mb-1 block text-heading">
            Limit
          </label>
          <div className="flex items-center gap-2">
            <input id={limitId} name="limit" type="number" min={1} step={1} inputMode="numeric" className={`${inputBase} nums w-28`} value={limit} onChange={(e) => setLimit(e.target.value)} />
            <SegmentedControl size="sm" label="Limit in" options={UNITS} value={unit} onChange={setUnit} />
          </div>
        </div>
        <Field label="Deadline" className="self-start">
          <input name="deadline" type="date" className={inputBase} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        {offer && (
          <CheckRow checked={ticked} onChange={(on) => setTickedFor(on ? offer.id : undefined)}>
            Start from {possessive(offer.name)} current draft
          </CheckRow>
        )}
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" type="submit" variant="primary" busy={busy}>
            Create essay
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
