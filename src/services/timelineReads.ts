// The two reads the student's meeting timeline makes beyond the store
// (docs/meetings/PLAN.md 8): the student's activity lines (the store keeps only
// the firm's newest 300) and the stamps of the student's essay versions (which
// essay, who saved it, when; never the text). Both as the signed-in member, so
// row level security decides: an essay in a folder the member cannot open is
// not read. Read only. A failure is quiet: the timeline is drawn from the store
// and says the rest could not be read.

import { useEffect, useState } from 'react'
import { activityFrom } from '../../shared/caseload'
import { supabase } from '../lib/supabase'
import type { VersionStamp } from '../lib/meetingTimeline'
import { useStore } from '../store/store'
import type { ActivityEvent, ID } from '../types'

/** The newest activity lines read for one student. */
const ACTIVITY_ROWS = 1_000
/** The newest essay version stamps read for one student. */
const VERSION_ROWS = 500

export interface TimelineReads {
  activity: ActivityEvent[]
  versions: VersionStamp[]
  /** Both reads have answered (or failed). */
  loaded: boolean
  /** One of them failed: the strips show what the store holds and say so. */
  failed: boolean
}

const EMPTY: TimelineReads = { activity: [], versions: [], loaded: false, failed: false }

/** Reads one student's activity lines and essay version stamps. Never throws. */
export async function readTimeline(firmId: ID, studentId: ID): Promise<Omit<TimelineReads, 'loaded'>> {
  try {
    const [a, v] = await Promise.all([
      supabase.from('activity').select('*').eq('firm_id', firmId).eq('student_id', studentId).order('at', { ascending: false }).limit(ACTIVITY_ROWS),
      supabase.from('essay_versions').select('document_id, student_id, source, created_at').eq('firm_id', firmId).eq('student_id', studentId).order('created_at', { ascending: false }).limit(VERSION_ROWS),
    ])
    type V = { document_id: string; student_id: string; source: VersionStamp['source']; created_at: string }
    return {
      activity: a.error ? [] : (a.data ?? []).map(activityFrom),
      versions: v.error ? [] : ((v.data ?? []) as V[]).map((r) => ({ documentId: r.document_id, studentId: r.student_id, source: r.source, createdAt: r.created_at })),
      failed: Boolean(a.error || v.error),
    }
  } catch {
    return { activity: [], versions: [], failed: true }
  }
}

/** The reads for the student on screen: again when the student changes. */
export function useTimelineReads(studentId: ID): TimelineReads {
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const [state, setState] = useState<TimelineReads & { key?: string }>(EMPTY)
  const key = firmId ? `${firmId}:${studentId}` : undefined
  useEffect(() => {
    if (!firmId) return
    let live = true
    void readTimeline(firmId, studentId).then((r) => {
      if (live) setState({ ...r, loaded: true, key: `${firmId}:${studentId}` })
    })
    return () => {
      live = false
    }
  }, [firmId, studentId])
  // Another student's answer is never shown while this one's is read.
  return state.key === key ? state : EMPTY
}
