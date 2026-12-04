// Consent to texts, and the stop list, for one contact: a student or one of
// their parents. Shown in the parent form and on the student's Profile.
// Each press saves at once; nothing here is part of the surrounding form.
// When the server's consent tables are not there yet, nothing is shown.

import { useState } from 'react'
import { TEXT_CONSENT, stopValue, treatedAsMinor } from '../../shared/consent'
import { formatDate, todayISO } from '../lib/dates'
import { useConsent, type Consent } from '../services/consent'
import { useData, useStore } from '../store/store'
import { Button, Field, Section, inputClass } from './ui'

type Contact = { kind: 'student'; studentId: string; firstName: string; gradYear: number; phone?: string; email?: string } | { kind: 'parent'; studentId: string; parentId: string; name: string; phone?: string; email?: string }

const ROW = 'flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-2'

/** `title` puts it in a section of its own, which is left out with it when there is nothing to show. */
export function ContactConsent({ contact, title }: { contact: Contact; title?: string }) {
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const firmName = useData().firm.name
  const { state, record, withdraw, addStop, removeStop } = useConsent(firmId, contact.studentId)
  const [asking, setAsking] = useState<'self' | 'guardian'>()
  const [on, setOn] = useState(todayISO())
  const [problem, setProblem] = useState<string>()

  if (state === undefined || state === 'missing') return null
  if (state === 'failed') return <p className="text-caption text-muted">Consent to texts could not be read. Reload to try again.</p>

  const mine = (c: Consent) => !c.withdrawn_at && (contact.kind === 'parent' ? c.contact_kind === 'parent' && c.parent_id === contact.parentId : c.contact_kind === 'student')
  const own = state.consents.find((c) => mine(c) && c.agreed_by === 'self')
  const guardian = contact.kind === 'student' ? state.consents.find((c) => mine(c) && c.agreed_by === 'guardian') : undefined
  const minor = contact.kind === 'student' && treatedAsMinor(contact.gradYear)
  const who = contact.kind === 'student' ? contact.firstName : contact.name

  const done = (ok: boolean, failure: string) => {
    setProblem(ok ? undefined : failure)
    if (ok) setAsking(undefined)
  }
  const consentRow = (label: string, c: Consent | undefined, by: 'self' | 'guardian') => (
    <div className={ROW}>
      <div className="min-w-0">
        <p className="text-row">{label}</p>
        <p className="text-caption text-muted">{c ? `Agreed on ${formatDate(c.agreed_on)}. Wording ${c.wording_version}.` : 'Not recorded.'}</p>
      </div>
      {c ? (
        <Button variant="danger" onClick={async () => done(await withdraw(c.id), 'The consent was not withdrawn. Try again.')}>
          Withdraw
        </Button>
      ) : (
        <Button onClick={() => setAsking(by)}>Record consent</Button>
      )}
    </div>
  )
  const stopRow = (channel: 'text' | 'email', raw: string | undefined) => {
    const value = stopValue(channel, raw)
    if (!value) return null
    const stop = state.stops.find((s) => s.channel === channel && s.value === value)
    const what = channel === 'text' ? 'this number' : 'this address'
    return (
      <div className={ROW}>
        <div className="min-w-0">
          <p className="text-row">{stop ? `Stopped: ${what} asked not to be contacted` : `${channel === 'text' ? 'Texts' : 'Email'} to ${raw}`}</p>
          {stop && <p className="text-caption text-muted">Nothing is sent to it while it is on the stop list.</p>}
        </div>
        {stop ? (
          <Button onClick={async () => done(await removeStop(stop.id), 'It was not taken off the stop list. Try again.')}>Take off the stop list</Button>
        ) : (
          <Button variant="danger" onClick={async () => done(await addStop(channel, value), 'It was not added to the stop list. Try again.')}>
            Stop {channel === 'text' ? 'texts' : 'email'}
          </Button>
        )}
      </div>
    )
  }

  const body = (
    <div className={title ? '-mt-4 flex flex-col' : 'flex flex-col'} aria-label={`Consent and stop list for ${who}`} role="group">
      {consentRow(contact.kind === 'student' ? `${who} agreed to texts` : `${who} agreed to texts`, own, 'self')}
      {contact.kind === 'student' && minor && consentRow('A parent or guardian agreed to texts for them', guardian, 'guardian')}
      {asking && (
        <div className="flex flex-col gap-3 border-b border-line py-3">
          <p className="text-body">
            {asking === 'guardian' ? 'A parent or guardian agreed, for the student, to: ' : `${who} agreed to: `}“{TEXT_CONSENT.text(firmName)}”
          </p>
          <Field label="On">
            <input className={inputClass} type="date" max={todayISO()} value={on} onChange={(e) => setOn(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAsking(undefined)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () =>
                done(
                  await record({ studentId: contact.studentId, contactKind: contact.kind, parentId: contact.kind === 'parent' ? contact.parentId : undefined, agreedBy: asking, agreedOn: on || todayISO(), wordingVersion: TEXT_CONSENT.version }),
                  'The consent was not recorded. Try again.',
                )
              }
            >
              Record
            </Button>
          </div>
        </div>
      )}
      {stopRow('text', contact.phone)}
      {stopRow('email', contact.email)}
      {problem && <p className="text-caption text-bad" role="alert">{problem}</p>}
    </div>
  )
  return title ? <Section title={title}>{body}</Section> : body
}
