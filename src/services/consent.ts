// Consent to texts and the firm's stop list, read and written by the browser
// as the signed-in member (row level security decides). Without the tables
// (migration 20261215000011 not pushed) the load answers 'missing' and the
// screens show nothing about consent. Nothing here throws.

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { ConsentRow } from '../../shared/consent'
import { z } from 'zod'

export type Consent = ConsentRow & { id: string; student_id: string; agreed_on: string; wording_version: string; recorded_at: string; note: string | null }
export type Stop = { id: string; channel: 'text' | 'email'; value: string; added_at: string }

// The rows are checked before a screen shows them; one that does not fit is left out.
const consentRow = z.object({
  id: z.string(),
  student_id: z.string(),
  contact_kind: z.enum(['student', 'parent']),
  parent_id: z.string().nullable(),
  agreed_by: z.enum(['self', 'guardian']),
  agreed_on: z.string(),
  wording_version: z.string(),
  recorded_at: z.string(),
  withdrawn_at: z.string().nullable(),
  note: z.string().nullable(),
}) satisfies z.ZodType<Consent>
const stopRow = z.object({ id: z.string(), channel: z.enum(['text', 'email']), value: z.string(), added_at: z.string() }) satisfies z.ZodType<Stop>
const fitting = <T>(schema: z.ZodType<T>, rows: readonly unknown[]): T[] => rows.flatMap((row) => {
  const parsed = schema.safeParse(row)
  return parsed.success ? [parsed.data] : []
})
export type ConsentState = { consents: Consent[]; stops: Stop[] }
export type NewConsent = { studentId: string; contactKind: 'student' | 'parent'; parentId?: string; agreedBy: 'self' | 'guardian'; agreedOn: string; wordingVersion: string; note?: string }

export interface ConsentBackend {
  /** One student's consents (every student's when `studentId` is undefined) and the firm's stop list. */
  load(firmId: string, studentId?: string): Promise<ConsentState | 'missing' | 'failed'>
  record(firmId: string, c: NewConsent): Promise<boolean>
  withdraw(firmId: string, id: string): Promise<boolean>
  addStop(firmId: string, channel: 'text' | 'email', value: string): Promise<boolean>
  removeStop(firmId: string, id: string): Promise<boolean>
}

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

export const databaseConsent: ConsentBackend = {
  async load(firmId, studentId) {
    try {
      const consents = supabase.from('contact_consents').select('id, student_id, contact_kind, parent_id, agreed_by, agreed_on, wording_version, recorded_at, withdrawn_at, note').eq('firm_id', firmId)
      const [c, s] = await Promise.all([
        (studentId ? consents.eq('student_id', studentId) : consents).order('recorded_at', { ascending: false }).limit(5000),
        supabase.from('contact_stops').select('id, channel, value, added_at').eq('firm_id', firmId).limit(2000),
      ])
      if (c.error || s.error) return tableMissing(c.error ?? s.error, c.error ? c.status : s.status) ? 'missing' : 'failed'
      return { consents: fitting(consentRow, c.data ?? []), stops: fitting(stopRow, s.data ?? []) }
    } catch {
      return 'failed'
    }
  },
  async record(firmId, c) {
    try {
      const { error } = await supabase.from('contact_consents').insert({
        firm_id: firmId,
        student_id: c.studentId,
        contact_kind: c.contactKind,
        parent_id: c.contactKind === 'parent' ? (c.parentId ?? null) : null,
        agreed_by: c.agreedBy,
        agreed_on: c.agreedOn,
        wording_version: c.wordingVersion,
        note: c.note?.trim() || null,
      })
      return !error
    } catch {
      return false
    }
  },
  async withdraw(firmId, id) {
    try {
      const { error } = await supabase.from('contact_consents').update({ withdrawn_at: new Date().toISOString() }).eq('firm_id', firmId).eq('id', id)
      return !error
    } catch {
      return false
    }
  },
  async addStop(firmId, channel, value) {
    try {
      const { error } = await supabase.from('contact_stops').insert({ firm_id: firmId, channel, value })
      return !error || error.code === '23505'
    } catch {
      return false
    }
  },
  async removeStop(firmId, id) {
    try {
      const { error } = await supabase.from('contact_stops').delete().eq('firm_id', firmId).eq('id', id)
      return !error
    } catch {
      return false
    }
  },
}

let backend: ConsentBackend = databaseConsent
/** For "Download my data": every consent of the firm, or one student's, and the stop list. Undefined when they cannot be read. */
export async function consentsForExport(firmId: string, studentId?: string): Promise<ConsentState | undefined> {
  const state = await backend.load(firmId, studentId)
  return typeof state === 'object' ? state : undefined
}
/** The preview has no database: it puts an in-memory one here. */
export function setConsentBackend(next: ConsentBackend): void {
  backend = next
}

/** One student's consents and the firm's stop list, with the four actions. `state` is undefined while loading. */
export function useConsent(firmId: string | undefined, studentId: string) {
  const [state, setState] = useState<ConsentState | 'missing' | 'failed'>()
  const reload = useCallback(async () => {
    if (!firmId) return setState('missing')
    setState(await backend.load(firmId, studentId))
  }, [firmId, studentId])
  useEffect(() => {
    void reload()
  }, [reload])
  const run = async (work: (firm: string) => Promise<boolean>) => {
    if (!firmId) return false
    const ok = await work(firmId)
    await reload()
    return ok
  }
  return {
    state,
    record: (c: NewConsent) => run((f) => backend.record(f, c)),
    withdraw: (id: string) => run((f) => backend.withdraw(f, id)),
    addStop: (channel: 'text' | 'email', value: string) => run((f) => backend.addStop(f, channel, value)),
    removeStop: (id: string) => run((f) => backend.removeStop(f, id)),
  }
}
