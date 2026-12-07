// The reads the activity model needs beyond the store, the in-app messages and
// the essay threads (shared/studentActivity.ts): essay reviews sent and
// finished, plan pages saved, and stories added. Who and when only, never a
// body, a quote or a line. As the signed-in member, so row level security
// decides what comes back. Read when Today opens; a read that fails leaves
// that part empty and keeps the rest. The preview sets its own stand-in.

import { useEffect, useSyncExternalStore } from 'react'
import { LOOKBACK_DAYS } from '../../shared/studentActivity'
import type { ActivityExtras } from '../lib/studentActivity'
import { supabase } from '../lib/supabase'
import { useStore } from '../store/store'

export interface ActivityReadsBackend {
  /** Since `since` (ISO). Each part that cannot be read is left out. */
  read(firmId: string, since: string): Promise<Partial<ActivityExtras>>
}

/** The most rows one part reads. */
const ROWS = 5_000

export const databaseActivityReads: ActivityReadsBackend = {
  async read(firmId, since) {
    try {
      return await readAll(firmId, since)
    } catch {
      return {}
    }
  },
}

async function readAll(firmId: string, since: string): Promise<Partial<ActivityExtras>> {
  const [reviews, plans, stories] = await Promise.all([
    supabase.from('essay_reviews').select('document_id, student_id, sent_at, finished_at').eq('firm_id', firmId).or(`sent_at.gte."${since}",finished_at.gte."${since}"`).limit(ROWS),
    supabase.from('essay_plans').select('document_id, student_id, saved_at, saved_by_student_id').eq('firm_id', firmId).gte('saved_at', since).limit(ROWS),
    supabase.from('student_stories').select('id, student_id, created_at, author_student_id').eq('firm_id', firmId).gte('created_at', since).limit(ROWS),
  ])
  type R = { document_id: string; student_id: string; sent_at: string; finished_at: string | null }
  type P = { document_id: string; student_id: string; saved_at: string | null; saved_by_student_id: string | null }
  type S = { id: string; student_id: string; created_at: string; author_student_id: string | null }
  const ok = <T,>(r: { error: unknown; data?: unknown }): T[] | undefined => (r.error ? undefined : ((r.data ?? []) as T[]))
  const r = ok<R>(reviews)
  const p = ok<P>(plans)
  const s = ok<S>(stories)
  return {
    ...(r ? { reviews: r.map((x) => ({ documentId: x.document_id, studentId: x.student_id, sentAt: x.sent_at, ...(x.finished_at ? { finishedAt: x.finished_at } : {}) })) } : {}),
    ...(p ? { plans: p.flatMap((x) => (x.saved_at ? [{ documentId: x.document_id, studentId: x.student_id, savedAt: x.saved_at, byStudent: Boolean(x.saved_by_student_id) }] : [])) } : {}),
    ...(s ? { stories: s.map((x) => ({ id: x.id, studentId: x.student_id, createdAt: x.created_at, byStudent: Boolean(x.author_student_id) })) } : {}),
  }
}

let backend: ActivityReadsBackend = databaseActivityReads
/** The preview's stand-in, or a check's. */
export function setActivityReadsBackend(next: ActivityReadsBackend): void {
  backend = next
  extras = undefined
}

let extras: Partial<ActivityExtras> | undefined
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const now = () => extras

let loading: Promise<void> | undefined
export function loadActivityExtras(): Promise<void> {
  loading ??= (async () => {
    try {
      const { account } = useStore.getState()
      if (account.status !== 'ready') return
      const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString()
      extras = await backend.read(account.firmId, since)
      for (const l of listeners) l()
    } catch {
      // Kept as it was: the model is computed without these parts.
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/** The extra reads, read again each time a screen that uses them opens. Undefined until read. */
export function useActivityExtras(): Partial<ActivityExtras> | undefined {
  useEffect(() => {
    void loadActivityExtras()
  }, [])
  return useSyncExternalStore(subscribe, now, now)
}
