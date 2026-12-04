// The signed-in counselor's own profile, touches and observations, as the
// screens use them. Kept in a small store of its own, outside the firm's data:
// loading the firm does not read these tables and its shape does not change.
//
// Everything here is quiet. With the tables missing (the migration not pushed)
// the profile is empty, there are no observations, and every write is dropped.

import { create } from 'zustand'
import { addDays, todayISO } from '../lib/dates'
import { onDeviceCleared } from '../lib/deviceData'
import { isForgotten, learn, learnIsDue, QUIET_WINDOW_DAYS, withReminderDecision } from '../lib/profile/learn'
import { onReminderDecided } from '../lib/profile/signals'
import { mergeTouches } from '../lib/profile/touchBatch'
import { emptyProfile, emptyStated, FORGET_DAYS, type CounselorProfile, type LearnedKey, type LearnedProfile, type NewObservation, type Observation, type ObservationStatus, type ReminderDecision, type StatedProfile, type Touch } from '../lib/profile/types'
import { useStore } from '../store/store'
import type { ID } from '../types'
import { profileBackend, type Who } from './profileBackend'
import { flushTouches, setTouchesOn, waitingTouches } from './touches'
// Listens for "a meeting's notes were approved" and asks, once, what the notes say the counselor would do.
import './promises'

interface ProfileState {
  /** 'idle' until the first load for this counselor has answered. */
  status: 'idle' | 'loading' | 'ready'
  /** Whose profile this is, so a second sign-in on the same tab never sees the first one's. */
  owner?: ID
  /** Whether there is anywhere to keep a profile (see ProfileBackend.available). Unknown until the first load answers. */
  kept?: boolean
  profile: CounselorProfile
  touches: Touch[]
  observations: Observation[]
}

const blank = (): ProfileState => ({ status: 'idle', owner: undefined, profile: emptyProfile(), touches: [], observations: [] })

export const useProfileStore = create<ProfileState>(() => blank())

/** The signed-in counselor's profile. Empty until loaded, and when there is none. */
export const useProfile = (): CounselorProfile => useProfileStore((s) => s.profile)
/** The signed-in counselor's observations, newest first. */
export const useObservations = (): Observation[] => useProfileStore((s) => s.observations)
/** True once the profile has been asked for and answered. */
export const useProfileReady = (): boolean => useProfileStore((s) => s.status === 'ready')
/** Whether a profile can be kept at all: false with the tables missing, undefined until that is known. */
export const useProfileKept = (): boolean | undefined => useProfileStore((s) => (s.status === 'ready' ? (s.kept ?? true) : undefined))

function who(): Who | undefined {
  const { account, mode } = useStore.getState()
  return account.status === 'ready' && mode === 'firm' ? { firmId: account.firmId, userId: account.userId } : undefined
}

/** Touches go back far enough for every learned value that reads them. */
const touchesSince = () => addDays(todayISO(), -(QUIET_WINDOW_DAYS + 30))

let loading: Promise<void> | undefined

/**
 * Loads the counselor's profile, touches and observations, once a sign-in.
 * Then counts `learned` again when it is from before today. Call when the app
 * loads; calling again is free.
 */
export function loadProfile(): Promise<void> {
  const me = who()
  if (!me) {
    setTouchesOn(false)
    if (useProfileStore.getState().owner) useProfileStore.setState(blank())
    return Promise.resolve()
  }
  const state = useProfileStore.getState()
  if (state.owner === me.userId && state.status !== 'idle') return loading ?? Promise.resolve()
  useProfileStore.setState({ ...blank(), status: 'loading', owner: me.userId })
  setTouchesOn(true)
  loading = (async () => {
    try {
      const backend = profileBackend()
      const [profile, touches, observations, kept] = await Promise.all([backend.loadProfile(me), backend.loadTouches(me, touchesSince()), backend.loadObservations(me), backend.available ? backend.available(me).catch(() => true) : true])
      if (useProfileStore.getState().owner !== me.userId) return
      useProfileStore.setState({ status: 'ready', kept, profile: profile ?? emptyProfile(), touches, observations })
      await relearnIfDue()
    } catch {
      if (useProfileStore.getState().owner === me.userId) useProfileStore.setState({ status: 'ready' })
    }
  })()
  return loading
}

/** Counts `learned` again from the firm's records when it was last counted before today. At most once a day. */
export async function relearnIfDue(force = false): Promise<void> {
  const me = who()
  const state = useProfileStore.getState()
  if (!me || state.owner !== me.userId || state.status !== 'ready') return
  if (useStore.getState().load !== 'ready') return
  const today = todayISO()
  if (!force && !learnIsDue(state.profile.learned, today)) return
  try {
    const learned = learn({ data: useStore.getState().data, me: me.userId, touches: mergeTouches(state.touches, waitingTouches()), today, prior: state.profile.learned, forgotten: state.profile.stated.forgotten })
    const learnedAt = new Date().toISOString()
    useProfileStore.setState({ profile: { ...state.profile, learned, learnedAt } })
    await profileBackend().saveProfile(me, { learned, learnedAt })
  } catch {
    // Counted again tomorrow.
  }
}

async function saveLearned(learned: LearnedProfile): Promise<void> {
  const me = who()
  const state = useProfileStore.getState()
  if (!me || state.owner !== me.userId) return
  useProfileStore.setState({ profile: { ...state.profile, learned } })
  await profileBackend().saveProfile(me, { learned }).catch(() => false)
}

/** Saves what the counselor told the assistant. Resolves false when it did not land (the screen says so); the page keeps what was typed. */
export async function saveStated(patch: Partial<StatedProfile>): Promise<boolean> {
  const me = who()
  const state = useProfileStore.getState()
  if (!me || state.owner !== me.userId) return false
  const stated: StatedProfile = { ...emptyStated(), ...state.profile.stated, ...patch }
  useProfileStore.setState({ profile: { ...state.profile, stated } })
  try {
    return await profileBackend().saveProfile(me, { stated })
  } catch {
    return false
  }
}

/** Removes one learned value now and keeps it from being learned again for 30 days. */
export async function forget(key: LearnedKey): Promise<boolean> {
  const state = useProfileStore.getState()
  const today = todayISO()
  const forgotten = [...state.profile.stated.forgotten.filter((f) => f.key !== key && f.until > today), { key, until: addDays(today, FORGET_DAYS) }]
  const ok = await saveStated({ forgotten })
  await relearnIfDue(true)
  return ok
}

/** True when a learned value is inside its 30 forgotten days. */
export const forgottenNow = (key: LearnedKey): boolean => isForgotten(useProfileStore.getState().profile.stated.forgotten, key, todayISO())

/** Deletes everything counted about how this counselor works: learned values, touches and observations. What they typed stays. Nothing is counted again until tomorrow. */
export async function forgetEverything(): Promise<boolean> {
  const me = who()
  const state = useProfileStore.getState()
  if (!me || state.owner !== me.userId) return false
  await flushTouches()
  const ok = await profileBackend().forgetEverything(me).catch(() => false)
  if (!ok) return false
  const learned: LearnedProfile = { asOf: todayISO() }
  useProfileStore.setState({ profile: { ...state.profile, learned, learnedAt: undefined }, touches: [], observations: [] })
  await profileBackend().saveProfile(me, { learned }).catch(() => false)
  return true
}

/** One rule reminder was approved as written, approved after a change, or skipped. */
export function noteReminderDecision(decision: Omit<ReminderDecision, 'at'>): void {
  try {
    const state = useProfileStore.getState()
    if (!who() || state.status !== 'ready') return
    void saveLearned(withReminderDecision(state.profile.learned, { ...decision, at: new Date().toISOString() }))
  } catch {
    // Never worth an error.
  }
}

// ── Observations ────────────────────────────────────────────────────────────

/** Stores observations that are not there yet (by key) and returns every one the counselor now has. */
export async function addObservations(list: NewObservation[]): Promise<Observation[]> {
  const me = who()
  const state = useProfileStore.getState()
  if (!me || state.owner !== me.userId) return []
  const have = new Set(state.observations.map((o) => o.key))
  const fresh = list.filter((o) => !have.has(o.key))
  if (!fresh.length) return state.observations
  const made = await profileBackend().addObservations(me, fresh).catch((): Observation[] => [])
  const now = useProfileStore.getState()
  const known = new Set(now.observations.map((o) => o.key))
  const observations = [...made.filter((o) => !known.has(o.key)), ...now.observations]
  useProfileStore.setState({ observations })
  return observations
}

/** Marks one observation: shown, acted on, put off (with a day to come back), or dismissed. */
export async function decideObservation(id: ID, status: ObservationStatus, snoozeUntil?: string): Promise<boolean> {
  const state = useProfileStore.getState()
  // Shown by Today, or put back as new, carries no time: a shown row with a time is one the assistant brought up (server/observations.ts).
  const decidedAt = status === 'shown' || status === 'new' ? null : new Date().toISOString()
  useProfileStore.setState({ observations: state.observations.map((o) => (o.id === id ? { ...o, status, snoozeUntil, decidedAt: decidedAt ?? undefined } : o)) })
  try {
    return await profileBackend().updateObservation(id, { status, snoozeUntil: snoozeUntil ?? null, decidedAt })
  } catch {
    return false
  }
}

/** Reads this counselor's observations again, after the assistant may have brought one up. Quiet on failure. */
export async function reloadObservations(): Promise<void> {
  const me = who()
  if (!me || useProfileStore.getState().owner !== me.userId) return
  try {
    const observations = await profileBackend().loadObservations(me)
    if (useProfileStore.getState().owner === me.userId) useProfileStore.setState({ observations })
  } catch {
    // The next load reads them.
  }
}

/** Removes observations whose cause is gone, without a word. */
export async function closeObservations(ids: ID[]): Promise<void> {
  if (!ids.length) return
  const gone = new Set(ids)
  useProfileStore.setState({ observations: useProfileStore.getState().observations.filter((o) => !gone.has(o.id)) })
  try {
    await profileBackend().removeObservations(ids)
  } catch {
    // Left for the next load.
  }
}

/** For sign-out and for checks: back to nothing. */
export function resetProfile(): void {
  loading = undefined
  setTouchesOn(false)
  useProfileStore.setState(blank())
}

// Signing out, or someone else signing in: one person's profile, touches and observations are not kept for the next.
onDeviceCleared(resetProfile)

// ── Wiring ──────────────────────────────────────────────────────────────────

// The store says when a rule reminder was decided; this is where it is counted.
onReminderDecided((signal) => noteReminderDecision(signal))

/**
 * Follows the session: loads the profile once a counselor's firm is loaded, and
 * forgets it when they sign out. Call once when the counselor's app mounts;
 * returns how to stop.
 */
export function watchProfile(): () => void {
  const follow = () => {
    const state = useStore.getState()
    if (state.account.status === 'ready' && state.mode === 'firm') {
      if (state.load === 'ready') void loadProfile()
    } else if (useProfileStore.getState().owner) {
      resetProfile()
    }
  }
  follow()
  return useStore.subscribe((state, before) => {
    if (state.account !== before.account || state.load !== before.load || state.mode !== before.mode) follow()
  })
}
