// What the dispatcher asks before a send, when the server sets
// TEXT_CONSENT=required. With it off, dispatch.ts never calls this file and a
// send is exactly as before.
//
// It only refuses: a text with no recorded consent, a text or email to a
// number or address on the firm's stop list, and (by holding, not failing) a
// text during the firm's quiet hours. Anything it cannot read counts as a
// refusal, so a missing table never lets a text through.

import { DEFAULT_TIME_ZONE, inQuietHours, stopValue, textConsent, treatedAsMinor, type ConsentRow } from '../shared/consent.js'
import { serviceClient } from './supabase.js'

export type FirmRules = { zone: string }

type Row = { firm_id: string; student_id: string; to_kind: string; parent_id: string | null; channel: string }

/** The firm's time zone, or Pacific when it cannot be read (the column not there yet). */
export async function firmRules(firmId: string): Promise<FirmRules> {
  const { data, error } = await serviceClient().from('firms').select('time_zone').eq('id', firmId).maybeSingle()
  const zone = !error && typeof data?.time_zone === 'string' ? data.time_zone : DEFAULT_TIME_ZONE
  return { zone }
}

/** True when this row is a text and it is quiet hours where the firm is: it stays queued for a later run. */
export function heldForQuietHours(row: { channel: string }, rules: FirmRules, now: Date = new Date()): boolean {
  return row.channel === 'text' && inQuietHours(rules.zone, now)
}

/**
 * Why this message must not go, or undefined when it may. `to` is the
 * resolved address (a number for a text, an address for an email).
 */
export async function consentRefusal(row: Row, address: { channel: 'text' | 'email'; to: string }): Promise<string | undefined> {
  const db = serviceClient()
  const value = stopValue(address.channel, address.to)
  if (!value) return address.channel === 'text' ? 'The number could not be read, so nothing was sent.' : 'The address could not be read, so nothing was sent.'

  const stop = await db.from('contact_stops').select('id').eq('firm_id', row.firm_id).eq('channel', address.channel).eq('value', value).limit(1)
  if (stop.error) return 'The stop list could not be read, so nothing was sent.'
  if ((stop.data ?? []).length > 0) return address.channel === 'text' ? 'This number asked not to be texted.' : 'This address asked not to be emailed.'

  if (address.channel !== 'text') return undefined

  const consents = await db.from('contact_consents').select('contact_kind, parent_id, agreed_by, withdrawn_at').eq('firm_id', row.firm_id).eq('student_id', row.student_id)
  if (consents.error) return 'Consent records could not be read, so nothing was sent.'
  const rows = (consents.data ?? []) as ConsentRow[]

  if (row.to_kind === 'parent') {
    if (!row.parent_id) return 'No consent to texts is recorded for this parent.'
    const answer = textConsent(rows, { kind: 'parent', parentId: row.parent_id })
    return answer.ok ? undefined : answer.reason
  }
  const student = await db.from('students').select('grad_year').eq('id', row.student_id).eq('firm_id', row.firm_id).maybeSingle()
  if (student.error || !student.data) return 'Consent records could not be read, so nothing was sent.'
  const answer = textConsent(rows, { kind: 'student', minor: treatedAsMinor(Number(student.data.grad_year)) })
  return answer.ok ? undefined : answer.reason
}
