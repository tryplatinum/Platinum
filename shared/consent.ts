// Consent to be texted, the stop list and quiet hours: the rules, with no I/O.
//
// Used by the browser (recording consent, the stop toggle) and by the
// dispatcher, which applies them only when the server sets
// TEXT_CONSENT=required. With that setting off, nothing here changes a send.

import { normalizeEmail, normalizePhone } from './dispatch.js'

/**
 * The sentence a person agrees to. The version is stored with each consent;
 * change it whenever the words change, and old consents keep the version they
 * were given under.
 */
export const TEXT_CONSENT = {
  version: 'texts-2026-12-04',
  text: (firm: string) => `I agree to get text messages from ${firm.trim() || 'my counselor'} about college counseling. Message frequency varies. Reply STOP to stop at any time.`,
} as const

export type ConsentRow = {
  contact_kind: 'student' | 'parent'
  parent_id: string | null
  agreed_by: 'self' | 'guardian'
  withdrawn_at: string | null
}

/**
 * Whether a student is treated as under 18. The date of birth is not stored,
 * so a student still in high school (graduating this school year or later) is
 * treated as a minor, and a parent or guardian's agreement is needed as well
 * as their own. A student whose class has graduated is not.
 */
export function treatedAsMinor(gradYear: number, today: Date = new Date()): boolean {
  // The school year turns in August: from August, "this year's class" is next year's.
  const classOfThisYear = today.getUTCMonth() >= 7 ? today.getUTCFullYear() + 1 : today.getUTCFullYear()
  return gradYear >= classOfThisYear
}

export type ConsentAnswer = { ok: true } | { ok: false; reason: string }

/**
 * Whether texts to this contact are agreed to. A parent needs their own
 * agreement. A student needs their own, and while treated as a minor, a
 * parent or guardian's as well. Withdrawn rows do not count.
 */
export function textConsent(rows: readonly ConsentRow[], to: { kind: 'student'; minor: boolean } | { kind: 'parent'; parentId: string }): ConsentAnswer {
  const live = rows.filter((r) => !r.withdrawn_at)
  if (to.kind === 'parent') {
    return live.some((r) => r.contact_kind === 'parent' && r.parent_id === to.parentId && r.agreed_by === 'self') ? { ok: true } : { ok: false, reason: 'No consent to texts is recorded for this parent.' }
  }
  const own = live.some((r) => r.contact_kind === 'student' && r.agreed_by === 'self')
  const guardian = live.some((r) => r.contact_kind === 'student' && r.agreed_by === 'guardian')
  if (!own) return { ok: false, reason: 'No consent to texts is recorded for this student.' }
  if (to.minor && !guardian) return { ok: false, reason: 'No parent or guardian consent to texts is recorded for this student.' }
  return { ok: true }
}

/** The value a stop-list row holds for an address: '+digits' for a number, lower case for an email. */
export function stopValue(channel: 'text' | 'email', raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const value = channel === 'text' ? normalizePhone(raw) : normalizeEmail(raw)
  if (!value) return undefined
  if (channel === 'text' && !/^\+[0-9]{8,15}$/.test(value)) return undefined
  return value
}

/** The firm's time zones. The same list the database allows. */
export const FIRM_TIME_ZONES = [
  { zone: 'America/New_York', label: 'Eastern' },
  { zone: 'America/Detroit', label: 'Eastern (Michigan)' },
  { zone: 'America/Chicago', label: 'Central' },
  { zone: 'America/Denver', label: 'Mountain' },
  { zone: 'America/Phoenix', label: 'Arizona' },
  { zone: 'America/Los_Angeles', label: 'Pacific' },
  { zone: 'America/Anchorage', label: 'Alaska' },
  { zone: 'Pacific/Honolulu', label: 'Hawaii' },
  { zone: 'America/Puerto_Rico', label: 'Puerto Rico' },
] as const
export const DEFAULT_TIME_ZONE = 'America/Los_Angeles'

/** Texts are handed over from 9 AM up to 9 PM, the firm's time. */
export const QUIET = { from: 21, until: 9 } as const

/** The hour (0 to 23) it is in a zone. An unknown zone counts as the default one. */
export function hourIn(zone: string, at: Date): number {
  const ok = FIRM_TIME_ZONES.some((z) => z.zone === zone)
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: ok ? zone : DEFAULT_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(at)
  return Number(hour) % 24
}

/**
 * The date ("2026-12-04") it is in a zone at `at`. The server runs in UTC, so a US
 * firm's evening is already tomorrow there: "today" for a firm is this, not the UTC date.
 * An unknown zone counts as the default one.
 */
export function dayIn(zone: string, at: Date = new Date()): string {
  const ok = FIRM_TIME_ZONES.some((z) => z.zone === zone)
  return new Intl.DateTimeFormat('en-CA', { timeZone: ok ? zone : DEFAULT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

/** True from 9 PM until 9 AM in the firm's time zone: no text is handed over then. */
export function inQuietHours(zone: string, at: Date): boolean {
  const hour = hourIn(zone, at)
  return hour >= QUIET.from || hour < QUIET.until
}
