// "Recording consent" on a student's profile: whether the family agreed to
// meetings being recorded and transcribed, when, how (written, verbal, email),
// and "No recording for this family". Saved through set_recording_consent,
// which records the member who saved it. Without consent on record, nothing
// arms and no audio of this family is transcribed. Shown only while recording
// is on on the server.

import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { RECORDING_CONSENT_METHODS, type RecordingConsentMethod } from '../../../shared/transcripts'
import { formatDateLong, todayISO } from '../../lib/dates'
import { saveRecordingConsent } from '../../services/transcripts'
import { useStore } from '../../store/store'
import type { Student } from '../../types'
import { useRecordingStatus } from '../meeting/Recorder'
import { SettingRow, Toggle } from '../settings'
import { Button, Field, Section, SegmentedControl, cx, inputBase, useToast } from '../ui'

const METHOD_LABEL: Record<RecordingConsentMethod, string> = { written: 'Written', verbal: 'Verbal', email: 'Email' }

export const RECORDING_CONSENT_ID = 'recording-consent'

export function RecordingConsentSection({ student }: { student: Student }) {
  const status = useRecordingStatus()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const absorb = useStore((s) => s.absorb)
  const toast = useToast()
  const { hash } = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const consent = student.recordingConsent
  const agreed = Boolean(consent?.at && consent.method)
  const [editing, setEditing] = useState(false)
  const [method, setMethod] = useState<RecordingConsentMethod>(consent?.method ?? 'written')
  const [day, setDay] = useState(consent?.at?.slice(0, 10) ?? todayISO())
  const [busy, setBusy] = useState(false)

  // The meeting card's link lands here.
  useEffect(() => {
    if (hash === `#${RECORDING_CONSENT_ID}` && status?.on) box.current?.scrollIntoView({ block: 'start' })
  }, [hash, status?.on])

  if (!status?.on) return null

  const save = async (next: { method?: RecordingConsentMethod; at?: string; optOut: boolean }, said: string) => {
    setBusy(true)
    try {
      const saved = await saveRecordingConsent(student.id, next)
      absorb((data) => ({ ...data, students: data.students.map((s) => (s.id === student.id ? { ...s, recordingConsent: saved } : s)) }))
      setEditing(false)
      toast(said)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Not saved. Try again.')
    } finally {
      setBusy(false)
    }
  }
  // A day the counselor picked, read as noon there, so it stays that day in any time zone.
  const atOf = (d: string) => new Date(`${d}T12:00:00`).toISOString()

  return (
    <div ref={box} id={RECORDING_CONSENT_ID} className="scroll-mt-24">
      <Section title="Recording consent">
        <div className="-mt-4 flex flex-col">
          {agreed && !editing ? (
            <SettingRow
              label={`${METHOD_LABEL[consent!.method!]} consent, ${formatDateLong(consent!.at!.slice(0, 10))}`}
              caption={consent!.by && consent!.by === me ? 'Recorded by you.' : 'Recorded by a member of your firm.'}
            >
              <Button variant="text" onClick={() => setEditing(true)}>
                Change
              </Button>
              <Button variant="text" busy={busy} onClick={() => void save({ optOut: Boolean(consent?.optOut) }, 'Recording consent removed.')}>
                Remove
              </Button>
            </SettingRow>
          ) : (
            <form
              className="flex flex-col gap-4 border-b border-line py-3"
              onSubmit={(e) => {
                e.preventDefault()
                void save({ method, at: atOf(day), optOut: Boolean(consent?.optOut) }, 'Recording consent saved.')
              }}
            >
              <p className="text-caption text-muted">{agreed ? 'Change how and when the family agreed.' : 'No consent on record: meetings with this family are not recorded and no audio of them is transcribed.'}</p>
              <SegmentedControl label="How the family agreed" options={RECORDING_CONSENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] }))} value={method} onChange={setMethod} />
              <Field label="The day they agreed">
                <input type="date" className={cx(inputBase, 'w-48')} value={day} max={todayISO()} onChange={(e) => setDay(e.target.value)} required />
              </Field>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" variant="primary" busy={busy}>
                  Save consent
                </Button>
                {editing && <Button onClick={() => setEditing(false)}>Cancel</Button>}
              </div>
            </form>
          )}
          <SettingRow label="No recording for this family" caption="Wins over any consent: nothing is recorded or transcribed for them.">
            <Toggle
              checked={Boolean(consent?.optOut)}
              disabled={busy}
              label="No recording for this family"
              onChange={(optOut) => void save({ method: consent?.method, at: consent?.at, optOut }, optOut ? 'This family won’t be recorded.' : 'Recording follows the consent on record again.')}
            />
          </SettingRow>
        </div>
      </Section>
    </div>
  )
}
