// Automatic sign-out. Someone signed in who has done nothing for the firm's
// idle limit, or who signed in with their password longer ago than the firm's
// longest session, is signed out on this device. One minute before, when the
// firm warns, `useIdle().warning` says how long is left (IdleWarning shows it).
//
// Every tab of Platinum in this browser shares one clock in this browser's
// storage, so work in one tab keeps the others signed in, and when the time
// runs out they all go together. Only times are kept there, never who.
//
// At zero: saves on their way are waited for (up to 5 seconds), then the
// session ends on this device only, and the page stays under the sign-in
// cover with whatever was typed (endSessionHere in store/session.ts).
//
// A page opened from a secret link has no sign-in and is not touched. Nothing
// here calls the network or writes a log line.
//
// `idleVerdict` is pure, and `startIdleWatch` takes everything that touches the
// browser as `deps`, so the checks run both on a fake clock and fake storage.

import { create } from 'zustand'
import { DEFAULT_SETTINGS, SESSION_HOURS, STUDENT_IDLE_MINUTES } from '../../shared/billing'
import { useStore } from '../store/store'
import { useBilling } from './billing'
import { IDLE_KEYS, browserStorage, type IdleStorage } from './idleClock'

// ── The pure part ───────────────────────────────────────────────────────────

export type IdleLimit = 'idle' | 'session'

export interface IdleLimits {
  /** Minutes with no activity before signing out. */
  idleMinutes: number
  /** Hours from the last password sign-in before signing out, whatever the activity. */
  sessionHours: number
  /** Whether the minute before is shown. */
  warn: boolean
}

export type IdleVerdict = { state: 'fine' } | { state: 'warn'; secondsLeft: number; limit: IdleLimit } | { state: 'out'; limit: IdleLimit }

/** How long before the limit the warning shows. */
export const WARN_SECONDS = 60
/** At most one write of the shared clock in this long. */
export const WRITE_EVERY_MS = 5_000
/** The longest wait for saves on their way before signing out. */
export const FLUSH_MS = 5_000

/**
 * Where this person stands at `now`: fine, warned (how many seconds are left,
 * and which limit comes first), or out. `signedInAt` undefined: no
 * longest-session limit is known, and only the idle limit counts.
 */
export function idleVerdict(limits: IdleLimits, lastActivity: number, signedInAt: number | undefined, now: number): IdleVerdict {
  const idleEnd = lastActivity + limits.idleMinutes * 60_000
  const sessionEnd = signedInAt === undefined ? Infinity : signedInAt + limits.sessionHours * 3_600_000
  const limit: IdleLimit = sessionEnd <= idleEnd ? 'session' : 'idle'
  const left = Math.min(idleEnd, sessionEnd) - now
  if (left <= 0) return { state: 'out', limit }
  if (limits.warn && left <= WARN_SECONDS * 1000) return { state: 'warn', secondsLeft: Math.ceil(left / 1000), limit }
  return { state: 'fine' }
}

// ── What the screens read ───────────────────────────────────────────────────

export interface IdleWarning {
  secondsLeft: number
  limit: IdleLimit
}

interface IdleState {
  /** Shown one minute before signing out. Null the rest of the time. */
  warning: IdleWarning | null
  /** "Stay signed in": counts as activity. At the longest-session limit it changes nothing: that limit cannot be put off. */
  stay(): void
}

/** The watcher that is running, for stay(). */
let running: { activity(force: boolean): void } | undefined

export const useIdle = create<IdleState>(() => ({
  warning: null,
  stay: () => running?.activity(true),
}))

// ── The watcher ─────────────────────────────────────────────────────────────

export { IDLE_KEYS, markSignIn, type IdleStorage } from './idleClock'

/** A window or a document, or a fake one: only adding and removing listeners. */
export type Listenable = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export type SignedIn = 'member' | 'student'

export interface IdleDeps {
  now(): number
  storage: IdleStorage
  /** Where key presses, pointer moves, scrolls and touches are heard (the window). */
  activity: Listenable
  /** Where other tabs' writes are heard (the window's `storage` event). */
  storageEvents: Listenable
  /** Where a tab coming back after sleep is heard (the document's `visibilitychange`). */
  wake: Listenable
  /** `fn` every `ms`, and `fn` once after `ms`; each returns its cancel. */
  every(ms: number, fn: () => void): () => void
  after(ms: number, fn: () => void): () => void
  /** Who is signed in on this tab, or null: nobody, a secret link's page, or a session that already ended. */
  who(): SignedIn | null
  /** Read at each tick. */
  limits(who: SignedIn): IdleLimits
  /** Whether a save is on its way. */
  savesInFlight(): boolean
  /** Resolves when the saves on their way are done. Waited for up to FLUSH_MS. */
  flush(): Promise<unknown>
  /** Ends the session on this device and shows the sign-in cover. */
  endSession(): Promise<void>
}

/** How often the clock is looked at. */
const TICK_MS = 1_000

const ACTIVITY_EVENTS = ['keydown', 'pointermove', 'pointerdown', 'wheel', 'scroll', 'touchstart'] as const
const LISTEN = { capture: true, passive: true } as const

function readTime(storage: IdleStorage, key: string): number | undefined {
  try {
    const value = Number(storage.getItem(key))
    return Number.isFinite(value) && value > 0 ? value : undefined
  } catch {
    return undefined
  }
}
function writeTime(storage: IdleStorage, key: string, value: number): void {
  try {
    storage.setItem(key, String(value))
  } catch {
    // No storage: this tab keeps its own clock.
  }
}
function remove(storage: IdleStorage, key: string): void {
  try {
    storage.removeItem(key)
  } catch {
    // Nothing to remove.
  }
}

/** Starts watching; returns the stop. Started once per tab, by useIdleWatch (components/Layout.tsx): MemberIdleWatch for a member, /me for a student. */
export function startIdleWatch(deps: IdleDeps): () => void {
  const { storage } = deps
  /** When this tab last saw someone signed in come on; a sign-out at the limit older than this is someone else's. */
  let activeSince: number | undefined
  /** This tab's own last activity, which may not be written yet. */
  let mine = 0
  /** When this tab last wrote the shared clock. */
  let wrote = 0
  let ending: { flushed: boolean; hold?: string } | undefined
  /** Signed out here at the limit, and the session has not been seen to go yet: nothing starts again until it has. */
  let ended = false
  /** When this tab last saw nobody signed in. Whoever signs in after that has a new session: a clock older than it is not theirs. */
  let offSince: number | undefined
  let stopped = false

  const setWarning = (next: IdleWarning | null) => {
    const now = useIdle.getState().warning
    if (now === next || (now && next && now.secondsLeft === next.secondsLeft && now.limit === next.limit)) return
    useIdle.setState({ warning: next })
  }

  const writeLast = (at: number) => {
    // The throttle counts from when the write happened, which for held-back activity is later than `at`.
    wrote = deps.now()
    writeTime(storage, IDLE_KEYS.last, at)
  }

  /** The limit is reached in this tab, or another tab reached it: finish the saves, then end the session. */
  const beginEnding = () => {
    if (ending) return
    const now = deps.now()
    ending = { flushed: false }
    // A tab with saves on its way says so first, so the others wait for it before the shared session ends.
    if (deps.savesInFlight()) {
      const until = now + FLUSH_MS
      const held = readTime(storage, IDLE_KEYS.hold)
      if (held === undefined || held < until) {
        writeTime(storage, IDLE_KEYS.hold, until)
        ending.hold = String(until)
      }
    }
    writeTime(storage, IDLE_KEYS.out, now)
    const mineNow = ending
    let cancel: () => void = () => undefined
    const capped = new Promise<void>((done) => {
      cancel = deps.after(FLUSH_MS, done)
    })
    void Promise.race([deps.flush().catch(() => undefined), capped]).then(() => {
      cancel()
      if (ending !== mineNow) return
      mineNow.flushed = true
      try {
        if (mineNow.hold && storage.getItem(IDLE_KEYS.hold) === mineNow.hold) storage.removeItem(IDLE_KEYS.hold)
      } catch {
        // Nothing to release.
      }
      carryOnEnding()
    })
  }

  /** Once this tab's saves are done and no other tab is still finishing its own, the session ends. */
  const carryOnEnding = () => {
    if (!ending?.flushed || stopped) return
    const held = readTime(storage, IDLE_KEYS.hold)
    if (held !== undefined && held > deps.now()) return
    ending = undefined
    ended = true
    activeSince = undefined
    remove(storage, IDLE_KEYS.last)
    remove(storage, IDLE_KEYS.since)
    setWarning(null)
    void deps.endSession().catch(() => undefined)
  }

  /** Looks at the clock: on every tick, on waking, and when another tab writes it. */
  const look = () => {
    if (stopped) return
    if (ending) return carryOnEnding()
    const who = deps.who()
    if (ended) {
      if (!who) {
        ended = false
        offSince = deps.now()
      }
      return
    }
    if (!who) {
      // Signed in here before and not now (a page still loading who it is does not count).
      if (activeSince !== undefined) offSince = deps.now()
      activeSince = undefined
      setWarning(null)
      return
    }
    const now = deps.now()
    if (activeSince === undefined) {
      // Someone is signed in here now. What was kept from before stands (a browser closed past the limit signs out at once); what is missing starts now.
      activeSince = now
      mine = 0
    }
    const out = readTime(storage, IDLE_KEYS.out)
    if (out !== undefined && out >= activeSince) return beginEnding()
    let last = readTime(storage, IDLE_KEYS.last)
    if (last === undefined || (offSince !== undefined && last < offSince)) {
      last = now
      writeLast(now)
    }
    let since = readTime(storage, IDLE_KEYS.since)
    if (since === undefined || (offSince !== undefined && since < offSince)) {
      since = now
      writeTime(storage, IDLE_KEYS.since, now)
    }
    // Activity here the throttle held back is written now.
    if (mine > last && now - wrote >= WRITE_EVERY_MS) writeLast(mine)
    const verdict = idleVerdict(deps.limits(who), Math.max(last, mine), since, now)
    if (verdict.state === 'out') return beginEnding()
    setWarning(verdict.state === 'warn' ? { secondsLeft: verdict.secondsLeft, limit: verdict.limit } : null)
  }

  const activity = (force: boolean) => {
    if (stopped || ending || ended || activeSince === undefined) return
    const now = deps.now()
    mine = now
    const warned = useIdle.getState().warning
    // While warned, at once, so the warning goes in every tab together.
    if (force || warned || now - wrote >= WRITE_EVERY_MS) writeLast(now)
    if (warned) look()
  }

  const onActivity = () => activity(false)
  const onStorage = (event: Event) => {
    const key = (event as Partial<StorageEvent>).key
    if (key === IDLE_KEYS.last || key === IDLE_KEYS.out || key === IDLE_KEYS.hold) look()
  }
  // A laptop that slept: no timer fired while it did. The clock says whether the limit passed meanwhile.
  const onWake = () => look()

  for (const type of ACTIVITY_EVENTS) deps.activity.addEventListener(type, onActivity, LISTEN)
  deps.activity.addEventListener('focus', onWake)
  deps.storageEvents.addEventListener('storage', onStorage)
  deps.wake.addEventListener('visibilitychange', onWake)
  const stopTicking = deps.every(TICK_MS, look)
  const me = { activity }
  running = me
  look()

  return () => {
    stopped = true
    stopTicking()
    for (const type of ACTIVITY_EVENTS) deps.activity.removeEventListener(type, onActivity, LISTEN)
    deps.activity.removeEventListener('focus', onWake)
    deps.storageEvents.removeEventListener('storage', onStorage)
    deps.wake.removeEventListener('visibilitychange', onWake)
    if (running === me) running = undefined
    useIdle.setState({ warning: null })
  }
}

// ── In the browser ──────────────────────────────────────────────────────────

/** Something that saves in the background, and how to wait for it. */
export interface SaveSource {
  pending(): boolean
  settle(): Promise<unknown>
}

const sources = new Set<SaveSource>()

/** Code that saves in the background registers here, so signing out at the limit waits for it (up to 5 seconds). Returns the release. */
export function keepSignedInWhile(source: SaveSource): () => void {
  sources.add(source)
  return () => sources.delete(source)
}

/** Storage that keeps nothing, when the browser has none: each tab then keeps its own clock in memory. */
function memoryStorage(): IdleStorage {
  const kept = new Map<string, string>()
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) }
}

/** The firm's settings for a member; seven days idle for a student's own sign-in, who cannot read the firm's settings. */
export function limitsFor(who: SignedIn): IdleLimits {
  if (who === 'student') return { idleMinutes: STUDENT_IDLE_MINUTES, sessionHours: SESSION_HOURS[SESSION_HOURS.length - 1], warn: DEFAULT_SETTINGS.warnBeforeSignOut }
  const settings = useBilling.getState().overview?.settings ?? DEFAULT_SETTINGS
  return { idleMinutes: settings.idleMinutes, sessionHours: settings.sessionHours, warn: settings.warnBeforeSignOut }
}

/** A member of a firm or a student, signed in with a session. A secret link's page has none: its account is signed out. */
function signedIn(): SignedIn | null {
  const { status } = useStore.getState().account
  return status === 'ready' ? 'member' : status === 'student' ? 'student' : null
}

/** Replaced pieces for every watcher started after this: a demonstration with a short limit sets `limits` here. */
let overrides: Partial<IdleDeps> = {}
export function overrideIdleDeps(over: Partial<IdleDeps>): void {
  overrides = over
}

/**
 * The watcher's pieces in a browser. `endSession` and `lapsed` come from the
 * session (store/session.ts), which imports this file and so is not imported
 * here. `saves` are waited for along with anything registered through
 * keepSignedInWhile.
 */
export function browserIdleDeps(from: { endSession(): Promise<void>; lapsed(): boolean; saves?: SaveSource[] }): IdleDeps {
  const all = () => [...(from.saves ?? []), ...sources]
  return {
    now: () => Date.now(),
    storage: browserStorage() ?? memoryStorage(),
    activity: window,
    storageEvents: window,
    wake: document,
    every: (ms, fn) => {
      const id = window.setInterval(fn, ms)
      return () => window.clearInterval(id)
    },
    after: (ms, fn) => {
      const id = window.setTimeout(fn, ms)
      return () => window.clearTimeout(id)
    },
    who: () => (from.lapsed() ? null : signedIn()),
    limits: limitsFor,
    savesInFlight: () => all().some((s) => s.pending()),
    flush: () => Promise.all(all().filter((s) => s.pending()).map((s) => s.settle().catch(() => undefined))),
    endSession: from.endSession,
    ...overrides,
  }
}
