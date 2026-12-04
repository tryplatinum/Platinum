// The firm's time zone, for quiet hours (no text is handed over from 9 PM to
// 9 AM there). Read and written as the signed-in member: only an owner may
// change it. Without the column (migration 20261215000011 not pushed) the load
// answers 'missing' and Settings shows nothing about it. Nothing here throws.

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export interface TimeZoneBackend {
  load(firmId: string): Promise<string | 'missing'>
  save(firmId: string, zone: string): Promise<boolean>
}

export const databaseTimeZone: TimeZoneBackend = {
  async load(firmId) {
    try {
      const { data, error } = await supabase.from('firms').select('time_zone').eq('id', firmId).maybeSingle()
      return error || !data || typeof data.time_zone !== 'string' ? 'missing' : data.time_zone
    } catch {
      return 'missing'
    }
  },
  async save(firmId, zone) {
    try {
      const { data, error } = await supabase.from('firms').update({ time_zone: zone }).eq('id', firmId).select('id')
      return !error && (data ?? []).length === 1
    } catch {
      return false
    }
  },
}

let backend: TimeZoneBackend = databaseTimeZone
/** The preview has no database: it puts an in-memory one here. */
export function setTimeZoneBackend(next: TimeZoneBackend): void {
  backend = next
}

export function useFirmTimeZone(firmId: string | undefined) {
  const [zone, setZone] = useState<string | 'missing'>()
  useEffect(() => {
    let live = true
    if (!firmId) setZone('missing')
    else void backend.load(firmId).then((z) => live && setZone(z))
    return () => {
      live = false
    }
  }, [firmId])
  const save = async (next: string) => {
    if (!firmId) return false
    const ok = await backend.save(firmId, next)
    if (ok) setZone(next)
    return ok
  }
  return { zone, save }
}
