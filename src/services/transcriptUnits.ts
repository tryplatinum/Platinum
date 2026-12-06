// What recording and drafting cost the firm (Settings, owner only): the AI
// units taken for transcripts that became ready in the last 7 days, and how
// many meetings those were. Read through transcript_ai_units_week(), which
// refuses anyone but an owner; members cannot read meeting_transcripts.ai_units
// at all (a column grant, migration 20261215000022). Nothing here throws.

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { TranscriptUnits } from '../../shared/transcriptView'

export type { TranscriptUnits }

/** The week's figures, or undefined when they cannot be read (not an owner, the migration not pushed, offline, the preview). */
export async function transcriptUnitsWeek(firmId: string): Promise<TranscriptUnits | undefined> {
  try {
    const { data, error } = await supabase.rpc('transcript_ai_units_week', { p_firm: firmId })
    if (error || !data || typeof data !== 'object' || Array.isArray(data)) return undefined
    const { units, meetings } = data as Record<string, unknown>
    return typeof units === 'number' && typeof meetings === 'number' ? { units, meetings } : undefined
  } catch {
    return undefined
  }
}

/** Read once for an owner; never asked for anyone else. */
export function useTranscriptUnits(firmId: string | undefined, owner: boolean): TranscriptUnits | undefined {
  const [units, setUnits] = useState<TranscriptUnits>()
  useEffect(() => {
    let live = true
    if (firmId && owner) void transcriptUnitsWeek(firmId).then((u) => live && setUnits(u))
    else setUnits(undefined)
    return () => {
      live = false
    }
  }, [firmId, owner])
  return units
}
