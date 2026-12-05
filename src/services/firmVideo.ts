// How the firm meets: the video link a new meeting starts with. Read and
// written as the signed-in member: any member reads it, only an owner may
// change it (row level security on firms). Without the column (migration
// 20261215000014 not pushed) the load answers 'missing', Settings does not list
// Meetings, and a new meeting starts with no link. Nothing here throws.

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { isFirmVideoDefault, type FirmVideoDefault } from '../../shared/meetingLinks'

export type FirmVideo = FirmVideoDefault | 'missing'

export interface FirmVideoBackend {
  load(firmId: string): Promise<FirmVideo>
  save(firmId: string, value: FirmVideoDefault): Promise<boolean>
}

export const databaseFirmVideo: FirmVideoBackend = {
  async load(firmId) {
    try {
      const { data, error } = await supabase.from('firms').select('default_video_provider').eq('id', firmId).maybeSingle()
      if (error || !data) return 'missing'
      return isFirmVideoDefault(data.default_video_provider) ? data.default_video_provider : 'none'
    } catch {
      return 'missing'
    }
  },
  async save(firmId, value) {
    try {
      const { data, error } = await supabase.from('firms').update({ default_video_provider: value }).eq('id', firmId).select('id')
      return !error && (data ?? []).length === 1
    } catch {
      return false
    }
  },
}

let backend: FirmVideoBackend = databaseFirmVideo
/** The preview has no database: it puts an in-memory one here. */
export function setFirmVideoBackend(next: FirmVideoBackend): void {
  backend = next
  known.clear()
}

/** What was last read or saved, by firm, so a form opened after Settings starts from it at once. */
const known = new Map<string, FirmVideo>()

/** The firm's default as last read, loading it when Settings has not yet. */
export async function firmVideoNow(firmId: string): Promise<FirmVideo> {
  const had = known.get(firmId)
  if (had) return had
  const value = await backend.load(firmId)
  known.set(firmId, value)
  return value
}

/** The firm's default, `undefined` while it is read. */
export function useFirmVideo(firmId: string | undefined) {
  const [value, setValue] = useState<FirmVideo | undefined>(() => (firmId ? known.get(firmId) : 'missing'))
  useEffect(() => {
    let live = true
    if (!firmId) setValue('missing')
    else
      void backend.load(firmId).then((v) => {
        known.set(firmId, v)
        if (live) setValue(v)
      })
    return () => {
      live = false
    }
  }, [firmId])
  const save = async (next: FirmVideoDefault) => {
    if (!firmId) return false
    const ok = await backend.save(firmId, next)
    if (ok) {
      known.set(firmId, next)
      setValue(next)
    }
    return ok
  }
  return { value, save }
}
