// Whether meeting notices can be queued here: the database has outbox.meeting_id
// and the queue_message that takes a meeting (migration 20261215000015). Until
// it does, the meeting dialogs offer no "Also notify", so nothing is promised
// that the database would refuse. Read once per firm; nothing here throws.

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const known = new Map<string, boolean>()
const asking = new Map<string, Promise<boolean>>()

async function offered(firmId: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('outbox').select('meeting_id').eq('firm_id', firmId).limit(1)
    return !error
  } catch {
    return false
  }
}

/** True once it is known the firm's database takes meeting notices; undefined while that is asked. */
export function useMeetingNoticesOffered(firmId: string | undefined): boolean | undefined {
  const [value, setValue] = useState<boolean | undefined>(() => (firmId ? known.get(firmId) : false))
  useEffect(() => {
    let live = true
    if (!firmId) {
      setValue(false)
      return
    }
    if (known.has(firmId)) {
      setValue(known.get(firmId))
      return
    }
    const pending = asking.get(firmId) ?? offered(firmId)
    asking.set(firmId, pending)
    void pending.then((v) => {
      known.set(firmId, v)
      asking.delete(firmId)
      if (live) setValue(v)
    })
    return () => {
      live = false
    }
  }, [firmId])
  return value
}
