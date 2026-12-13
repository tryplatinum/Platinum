// 8. Close (porcelain): "Your turn." and the early access form. The page never
// says "sent" unless requestEarlyAccess answered `sent: true`; a thrown or
// rejected promise is `failed`. The fields are cleared only on sent. One hidden
// field (`website`) is for software, never for a person; its value is sent as is.
// The entrance is CSS on --in, transform only, and ends when --in is 1.

import { useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { CloseSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { checkEarlyAccess, requestEarlyAccess, type EarlyAccessRequest } from '../../../services/earlyAccess'
import { CLOSE, SCENES } from '../../story'
import './close.css'

type Answer = keyof typeof CLOSE.says
type Text = 'name' | 'email' | 'practice'

const EMPTY: EarlyAccessRequest = { name: '', email: '', practice: '', counselors: CLOSE.counselors[0], website: '' }
const FIELDS: { key: Text; label: string; type: string; autoComplete: string }[] = [
  { key: 'name', label: CLOSE.fields.name, type: 'text', autoComplete: 'name' },
  { key: 'email', label: CLOSE.fields.email, type: 'email', autoComplete: 'email' },
  { key: 'practice', label: CLOSE.fields.practice, type: 'text', autoComplete: 'organization' },
]

export default function Close({ sent }: CloseSceneProps) {
  const [form, setForm] = useState(EMPTY)
  const [problems, setProblems] = useState<ReturnType<typeof checkEarlyAccess>>({})
  const [state, setState] = useState<Answer>('idle')
  const box = useRef<HTMLFormElement>(null)
  const busy = useRef(false)
  const id = useId()

  /** Typing changes the request; an answer already shown goes back to the idle line (but never while sending). */
  const edit = <K extends keyof EarlyAccessRequest>(key: K, value: EarlyAccessRequest[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setState((s) => (s === 'sending' ? s : 'idle'))
  }
  const onText = (key: Text | 'website') => (e: ChangeEvent<HTMLInputElement>) => edit(key, e.target.value)
  const onCounselors = (e: ChangeEvent<HTMLSelectElement>) => {
    const next = CLOSE.counselors.find((c) => c === e.target.value)
    if (next) edit('counselors', next)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy.current) return
    const found = checkEarlyAccess(form)
    setProblems(found)
    const first = FIELDS.find((f) => found[f.key])
    if (first) {
      setState('idle')
      box.current?.querySelector<HTMLElement>(`[name="${first.key}"]`)?.focus()
      return
    }
    busy.current = true
    setState('sending')
    requestEarlyAccess(form).then(
      (result) => {
        busy.current = false
        if (result.sent) {
          setForm(EMPTY)
          setState('sent')
        } else setState(result.reason)
      },
      () => {
        busy.current = false
        setState('failed')
      },
    )
  }

  return (
    <Scene {...SCENES.reply} className="close light" label={CLOSE.label}>
      <div className="say">
        <p className="kicker">{CLOSE.kicker}</p>
        <h2 id={`${id}-title`}>
          {CLOSE.head} <em className="foil">{CLOSE.tail}</em>
        </h2>
        <div className="from">
          <p>{CLOSE.from}</p>
          <p className="ps" role="status">
            {sent ? CLOSE.ps.sent : CLOSE.ps.waiting}
          </p>
        </div>
      </div>
      <form ref={box} onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
        {FIELDS.map((f) => (
          <div className="fld" key={f.key}>
            <label htmlFor={`${id}-${f.key}`}>{f.label}</label>
            <input
              id={`${id}-${f.key}`}
              name={f.key}
              type={f.type}
              autoComplete={f.autoComplete}
              value={form[f.key]}
              onChange={onText(f.key)}
              aria-invalid={Boolean(problems[f.key])}
              aria-describedby={problems[f.key] ? `${id}-${f.key}-error` : undefined}
            />
            {problems[f.key] && (
              <span id={`${id}-${f.key}-error`} className="err" role="alert">
                {problems[f.key]}
              </span>
            )}
          </div>
        ))}
        <div className="fld">
          <label htmlFor={`${id}-counselors`}>{CLOSE.fields.counselors}</label>
          <select id={`${id}-counselors`} name="counselors" value={form.counselors} onChange={onCounselors}>
            {CLOSE.counselors.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="hp" aria-hidden="true">
          <input name="website" type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={onText('website')} />
        </div>
        <button type="submit" className="btn" aria-disabled={state === 'sending'}>
          {CLOSE.submit}
        </button>
        <p className="small" role="status">
          {CLOSE.says[state]}
        </p>
      </form>
    </Scene>
  )
}
