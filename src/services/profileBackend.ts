// Where a counselor's profile, touches and observations are kept: the three
// tables of migration 20261214000001, read and written as the signed-in person,
// so row level security gives each counselor their own rows and nobody else's.
//
// Every call here is quiet. The tables are not there until the migration is
// pushed, and nothing else in the app may depend on them: a read that fails is
// "nothing", a write that fails is dropped, and none of them throws.
//
// The preview has no database: it sets its own backend with setProfileBackend.

import { readLearned, readStated } from '../../shared/profile'
import type { Json } from '../lib/database.types'
import type { ISODate } from '../lib/dates'
import { OBSERVATION_KINDS, OBSERVATION_STATUSES, TOUCH_KINDS, type CounselorProfile, type LearnedProfile, type NewObservation, type Observation, type ObservationKind, type ObservationStatus, type StatedProfile, type Touch, type TouchKind } from '../lib/profile/types'
import { supabase, supabaseConfigured } from '../lib/supabase'
import type { ID } from '../types'

/** The signed-in counselor and their firm. */
export interface Who {
  firmId: ID
  userId: ID
}

export interface ProfileBackend {
  /**
   * False when there is nowhere to keep a profile: the tables are not there (the
   * migration is not pushed) or the build has no database. True otherwise, also
   * when it could not be asked. A backend without it is taken as true.
   */
  available?(who: Who): Promise<boolean>
  /** The counselor's own profile, or undefined when there is none yet (or no table). */
  loadProfile(who: Who): Promise<CounselorProfile | undefined>
  /** Writes the parts given and leaves the rest. */
  saveProfile(who: Who, patch: { stated?: StatedProfile; learned?: LearnedProfile; learnedAt?: string }): Promise<boolean>
  /** The counselor's own touches on or after `since`. */
  loadTouches(who: Who, since: ISODate): Promise<Touch[]>
  recordTouches(touches: Touch[]): Promise<boolean>
  loadObservations(who: Who): Promise<Observation[]>
  /** Stores new observations; one whose key is already there is left as it is. Returns the stored rows. */
  addObservations(who: Who, list: NewObservation[]): Promise<Observation[]>
  updateObservation(id: ID, patch: { status: ObservationStatus; snoozeUntil?: string | null; decidedAt?: string | null }): Promise<boolean>
  /** Removes observations whose cause is gone. */
  removeObservations(ids: ID[]): Promise<boolean>
  /** Deletes everything kept about how this counselor works: the learned values, the touches and the observations. What they typed stays unless `stated` is given. */
  forgetEverything(who: Who): Promise<boolean>
}

type ObservationRow = { id: string; student_id: string | null; kind: string; fact: unknown; key: string; status: string; snooze_until: string | null; created_at: string; decided_at: string | null }

const observationFrom = (r: ObservationRow): Observation | undefined => {
  if (!(OBSERVATION_KINDS as readonly string[]).includes(r.kind) || !(OBSERVATION_STATUSES as readonly string[]).includes(r.status)) return undefined
  return {
    id: r.id,
    studentId: r.student_id ?? undefined,
    kind: r.kind as ObservationKind,
    fact: r.fact && typeof r.fact === 'object' && !Array.isArray(r.fact) ? (r.fact as Record<string, unknown>) : {},
    key: r.key,
    status: r.status as ObservationStatus,
    snoozeUntil: r.snooze_until ?? undefined,
    createdAt: r.created_at,
    decidedAt: r.decided_at ?? undefined,
  }
}

/** Runs one database call. Anything that goes wrong (no table, no connection, signed out) is the fallback. */
async function quiet<T>(work: () => PromiseLike<{ data: T | null; error: unknown }>, fallback: T): Promise<T> {
  try {
    const { data, error } = await work()
    return error || data === null ? fallback : data
  } catch {
    return fallback
  }
}
const done = async (work: () => PromiseLike<{ error: unknown }>): Promise<boolean> => {
  try {
    return !(await work()).error
  } catch {
    return false
  }
}

const OBSERVATION_COLUMNS = 'id, student_id, kind, fact, key, status, snooze_until, created_at, decided_at'

/** PostgREST and Postgres for "there is no such table". */
const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

const database: ProfileBackend = {
  async available(who) {
    try {
      const { error, status } = await supabase.from('counselor_profiles').select('user_id', { head: true, count: 'exact' }).eq('firm_id', who.firmId).eq('user_id', who.userId)
      return !(error && tableMissing(error, status))
    } catch {
      return true
    }
  },
  async loadProfile(who) {
    const row = await quiet<{ stated: Json; learned: Json; learned_at: string | null } | null>(() => supabase.from('counselor_profiles').select('stated, learned, learned_at').eq('firm_id', who.firmId).eq('user_id', who.userId).maybeSingle(), null)
    if (!row) return undefined
    return { stated: readStated(row.stated) as StatedProfile, learned: readLearned(row.learned) as LearnedProfile, learnedAt: row.learned_at ?? undefined }
  },
  saveProfile(who, patch) {
    const row = {
      firm_id: who.firmId,
      user_id: who.userId,
      ...(patch.stated ? { stated: patch.stated as unknown as Json } : {}),
      ...(patch.learned ? { learned: patch.learned as unknown as Json } : {}),
      ...(patch.learnedAt ? { learned_at: patch.learnedAt } : {}),
    }
    return done(() => supabase.from('counselor_profiles').upsert(row, { onConflict: 'firm_id,user_id' }))
  },
  async loadTouches(who, since) {
    const rows = await quiet(() => supabase.from('counselor_touches').select('student_id, day, kind, count').eq('firm_id', who.firmId).eq('user_id', who.userId).gte('day', since).limit(20000), [])
    return rows.filter((r) => (TOUCH_KINDS as readonly string[]).includes(r.kind)).map((r) => ({ studentId: r.student_id, day: r.day, kind: r.kind as TouchKind, count: r.count }))
  },
  recordTouches(touches) {
    if (!touches.length) return Promise.resolve(true)
    const list = touches.map((t) => ({ student_id: t.studentId, day: t.day, kind: t.kind, count: t.count }))
    return done(() => supabase.rpc('record_touches', { touches: list as unknown as Json }))
  },
  async loadObservations(who) {
    const rows = await quiet(() => supabase.from('observations').select(OBSERVATION_COLUMNS).eq('firm_id', who.firmId).eq('user_id', who.userId).order('created_at', { ascending: false }).limit(500), [])
    return rows.flatMap((r) => observationFrom(r) ?? [])
  },
  async addObservations(who, list) {
    if (!list.length) return []
    const rows = list.map((o) => ({ firm_id: who.firmId, user_id: who.userId, student_id: o.studentId ?? null, kind: o.kind, fact: o.fact as unknown as Json, key: o.key }))
    const made = await quiet(() => supabase.from('observations').upsert(rows, { onConflict: 'firm_id,user_id,key', ignoreDuplicates: true }).select(OBSERVATION_COLUMNS), [])
    return made.flatMap((r) => observationFrom(r) ?? [])
  },
  updateObservation(id, patch) {
    return done(() => supabase.from('observations').update({ status: patch.status, ...(patch.snoozeUntil !== undefined ? { snooze_until: patch.snoozeUntil } : {}), ...(patch.decidedAt !== undefined ? { decided_at: patch.decidedAt } : {}) }).eq('id', id))
  },
  removeObservations(ids) {
    if (!ids.length) return Promise.resolve(true)
    return done(() => supabase.from('observations').delete().in('id', ids))
  },
  async forgetEverything(who) {
    const mine = <T extends { eq: (column: string, value: string) => T }>(q: T) => q.eq('firm_id', who.firmId).eq('user_id', who.userId)
    const results = await Promise.all([
      done(() => mine(supabase.from('counselor_touches').delete())),
      done(() => mine(supabase.from('observations').delete())),
      done(() => mine(supabase.from('counselor_profiles').update({ learned: {}, learned_at: null }))),
    ])
    return results.every(Boolean)
  },
}

/** No database at all (a build with no Supabase settings): nothing is kept and nothing is asked. */
export const noBackend: ProfileBackend = {
  available: async () => false,
  loadProfile: async () => undefined,
  saveProfile: async () => false,
  loadTouches: async () => [],
  recordTouches: async () => false,
  loadObservations: async () => [],
  addObservations: async () => [],
  updateObservation: async () => false,
  removeObservations: async () => false,
  forgetEverything: async () => false,
}

let backend: ProfileBackend = supabaseConfigured ? database : noBackend

export const profileBackend = (): ProfileBackend => backend
/** The preview and the offline checks put their own in place. */
export function setProfileBackend(next: ProfileBackend): void {
  backend = next
}
/** The database-backed one, whatever the build's settings. For the offline checks. */
export const databaseBackend = database
