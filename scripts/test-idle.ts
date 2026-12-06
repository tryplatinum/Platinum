// Offline checks for automatic sign-out (src/services/idle.ts): two tabs on one
// clock, the warning a minute before, activity putting it away, the saves
// finished before signing out, every tab going together, the longest session,
// a laptop that slept, a student's seven days, and nobody signed in. Then the
// session's side: ending it here keeps the page and what was typed, and the
// same person signing back in carries on. Fake clock, fake storage, fake
// listeners; no DOM, no network, no database.
//
//   node --import tsx scripts/test-idle.ts      (also part of npm run test:notes)

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
}

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const T0 = Date.UTC(2026, 11, 7, 15, 0, 0)

// ── A browser with no DOM: storage, a window and a document to listen on ────

class MemoryStorage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v))
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
  clear() {
    this.map.clear()
  }
}
const storage = new MemoryStorage()
const fakeWindow = Object.assign(new EventTarget(), {
  localStorage: storage,
  location: { href: 'http://localhost/app/today', origin: 'http://localhost', pathname: '/app/today', search: '', hash: '', protocol: 'http:', host: 'localhost' },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
})
// documentElement.style: the essay editor's library (prosemirror-view) reads it once when App.tsx is loaded below.
const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: { style: {} } })
Object.assign(globalThis, { localStorage: storage, sessionStorage: new MemoryStorage(), window: fakeWindow, document: fakeDocument })

// The Supabase Auth endpoints the session uses, answered here.
const USER = { id: 'user-idle-a', email: 'counselor@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date(T0).toISOString() }
const signOutScopes: string[] = []
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url.includes('/auth/v1/logout')) {
    signOutScopes.push(new URL(url).searchParams.get('scope') ?? '')
    return new Response(null, { status: 204 })
  }
  if (url.includes('/auth/v1/token')) {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    return json({ access_token: 'header.payload.signature', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, refresh_token: 'refresh-idle', user: USER })
  }
  if (url.includes('/auth/v1/user')) return json(USER)
  return json(null)
}) as typeof fetch

// Two tabs are two copies of the app: each its own modules, so its own watcher and warning.
const { createServer } = await import('vite')
const servers = await Promise.all(
  [0, 1].map(() => createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })),
)
type IdleModule = typeof import('../src/services/idle')
const [tabA, tabB] = (await Promise.all(servers.map((s) => s.ssrLoadModule('/src/services/idle.ts')))) as unknown as IdleModule[]
const settle = () => new Promise<void>((done) => setImmediate(done))
const { DEFAULT_SETTINGS: DEFAULT_BILLING } = await import('../shared/billing')

// ── One clock for every tab, and timers that only move when the test says ───

type Timer = { at: number; every?: number; fn: () => void }
class Clock {
  t = T0
  private seq = 0
  private timers = new Map<number, Timer>()
  now = () => this.t
  every = (ms: number, fn: () => void) => this.add({ at: this.t + ms, every: ms, fn })
  after = (ms: number, fn: () => void) => this.add({ at: this.t + ms, fn })
  private add(timer: Timer) {
    const id = ++this.seq
    this.timers.set(id, timer)
    return () => void this.timers.delete(id)
  }
  /** Time passes with the timers running. */
  async advance(ms: number) {
    const end = this.t + ms
    for (;;) {
      let next: [number, Timer] | undefined
      for (const entry of this.timers) if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry
      if (!next) break
      const [id, timer] = next
      this.t = Math.max(this.t, timer.at)
      if (timer.every) timer.at = this.t + timer.every
      else this.timers.delete(id)
      timer.fn()
      await settle()
    }
    this.t = end
    await settle()
  }
  /** Time passes with nothing running: a laptop asleep. */
  sleep(ms: number) {
    this.t += ms
  }
}

/**
 * This browser's storage, shared by the tabs; a write in one is heard by the
 * others as a `storage` event, delivered as a browser does: a later task in the
 * other tab (a timer on the fake clock, DELIVER_MS on), never in the same turn.
 */
const DELIVER_MS = 10
class SharedStorage {
  map = new Map<string, string>()
  writes: { tab: string; key: string; value: string | null; at: number }[] = []
  private listeners: { tab: string; target: EventTarget }[] = []
  constructor(private clock: Clock) {}
  for(tab: string) {
    const target = new EventTarget()
    this.listeners.push({ tab, target })
    const tell = (key: string) => {
      for (const l of this.listeners) if (l.tab !== tab) this.clock.after(DELIVER_MS, () => void l.target.dispatchEvent(Object.assign(new Event('storage'), { key })))
    }
    return {
      storageEvents: target,
      storage: {
        getItem: (k: string) => this.map.get(k) ?? null,
        setItem: (k: string, v: string) => {
          this.map.set(k, v)
          this.writes.push({ tab, key: k, value: v, at: this.clock.t })
          tell(k)
        },
        removeItem: (k: string) => {
          this.map.delete(k)
          this.writes.push({ tab, key: k, value: null, at: this.clock.t })
          tell(k)
        },
      },
    }
  }
}

type Limits = { idleMinutes: number; sessionHours: number; warn: boolean }
const LIMITS: Limits = { idleMinutes: 15, sessionHours: 12, warn: true }

interface Tab {
  mod: IdleModule
  activity: EventTarget
  wake: EventTarget
  ended: number[]
  stop: () => void
  act: (type?: string) => void
  warning: () => ReturnType<IdleModule['useIdle']['getState']>['warning']
}

/** Starts a tab's watcher on the shared clock and storage. */
function startTab(
  mod: IdleModule,
  name: string,
  clock: Clock,
  shared: SharedStorage,
  options: {
    limits?: Limits | ((who: 'member' | 'student') => Limits)
    who?: () => 'member' | 'student' | null
    saves?: { pending: () => boolean; flush: () => Promise<unknown> }
    freshenLimits?: ReturnType<IdleModule['browserIdleDeps']>['freshenLimits']
  } = {},
): Tab {
  const activity = new EventTarget()
  const wake = new EventTarget()
  const ended: number[] = []
  const { storage, storageEvents } = shared.for(name)
  const limits = options.limits ?? LIMITS
  const stop = mod.startIdleWatch({
    now: clock.now,
    storage,
    activity,
    storageEvents,
    wake,
    every: clock.every,
    after: clock.after,
    who: options.who ?? (() => 'member'),
    limits: typeof limits === 'function' ? limits : () => limits,
    freshenLimits: options.freshenLimits,
    savesInFlight: options.saves?.pending ?? (() => false),
    flush: options.saves?.flush ?? (() => Promise.resolve()),
    endSession: () => {
      ended.push(clock.t)
      return Promise.resolve()
    },
  })
  return { mod, activity, wake, ended, stop, act: (type = 'keydown') => void activity.dispatchEvent(new Event(type)), warning: () => mod.useIdle.getState().warning }
}

function fresh() {
  const clock = new Clock()
  return { clock, shared: new SharedStorage(clock) }
}

// ── The pure part ───────────────────────────────────────────────────────────
{
  const v = tabA.idleVerdict
  check('fine well before the idle limit', v(LIMITS, T0, T0, T0 + 10 * MIN).state === 'fine')
  check('warned one minute before the idle limit, with the seconds left', JSON.stringify(v(LIMITS, T0, T0, T0 + 14 * MIN)) === JSON.stringify({ state: 'warn', secondsLeft: 60, limit: 'idle' }))
  check('not warned 61 seconds before', v(LIMITS, T0, T0, T0 + 14 * MIN - 1000).state === 'fine')
  check('no warning at all when "Warn one minute before" is off', v({ ...LIMITS, warn: false }, T0, T0, T0 + 14 * MIN + 30_000).state === 'fine')
  check('out at the idle limit', JSON.stringify(v(LIMITS, T0, T0, T0 + 15 * MIN)) === JSON.stringify({ state: 'out', limit: 'idle' }))
  const late = T0 + 12 * HOUR - 30_000
  check('the longest session counts from sign-in, whatever the activity', JSON.stringify(v(LIMITS, late, T0, late)) === JSON.stringify({ state: 'warn', secondsLeft: 30, limit: 'session' }))
  check('out at the longest session even with activity a second ago', v(LIMITS, T0 + 12 * HOUR - 1000, T0, T0 + 12 * HOUR).state === 'out')
}

// ── Two tabs sharing one clock ──────────────────────────────────────────────
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared)
  const b = startTab(tabB, 'b', clock, shared)
  // Work in tab A only, a key press every minute for 40 minutes.
  for (let i = 0; i < 40; i++) {
    await clock.advance(MIN)
    a.act()
  }
  check('work in one tab keeps the other signed in (40 minutes, limit 15)', b.ended.length === 0 && a.ended.length === 0, { a: a.ended, b: b.ended })
  check('and the other tab is not warned', b.warning() === null)
  // A burst of activity: 20 seconds of pointer moves every 100 ms.
  const before = shared.writes.filter((w) => w.key === tabA.IDLE_KEYS.last).length
  for (let i = 0; i < 200; i++) {
    a.act('pointermove')
    await clock.advance(100)
  }
  const burst = shared.writes.filter((w) => w.key === tabA.IDLE_KEYS.last).slice(before)
  const gaps = burst.slice(1).map((w, i) => w.at - burst[i].at)
  check('writes to the shared clock are throttled to one every 5 seconds', burst.length >= 3 && burst.length <= 5 && gaps.every((g) => g >= 5000), { writes: burst.length, gaps })
  // Then nothing anywhere: the clock runs out in both together.
  await clock.advance(14 * MIN + 30_000)
  check('with no activity in any tab, both tabs are warned', a.warning()?.limit === 'idle' && b.warning()?.limit === 'idle', { a: a.warning(), b: b.warning() })
  await clock.advance(MIN)
  check('all tabs go together', a.ended.length === 1 && b.ended.length === 1 && Math.abs(a.ended[0] - b.ended[0]) <= 1000, { a: a.ended, b: b.ended })
  check('the warning is put away once signed out', a.warning() === null && b.warning() === null)
  a.stop()
  b.stop()
}

// ── The warning a minute before, and activity putting it away ───────────────
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared)
  await clock.advance(14 * MIN - 2000)
  check('no warning 62 seconds before', a.warning() === null)
  await clock.advance(3000)
  const shown = a.warning()
  check('the warning appears one minute before, counting the seconds', shown?.limit === 'idle' && shown.secondsLeft <= 60 && shown.secondsLeft >= 58, shown)
  await clock.advance(5000)
  check('it counts down', (a.warning()?.secondsLeft ?? 0) < (shown?.secondsLeft ?? 0))
  a.act('wheel')
  check('activity dismisses the warning at once', a.warning() === null)
  await clock.advance(13 * MIN)
  check('and restarts the clock: 13 minutes later, still fine', a.warning() === null && a.ended.length === 0)
  await clock.advance(MIN + 1000)
  check('the warning comes back a minute before the new limit', a.warning()?.limit === 'idle')
  a.mod.useIdle.getState().stay()
  check('"Stay signed in" puts it away', a.warning() === null)
  await clock.advance(10 * MIN)
  check('and counts as activity', a.ended.length === 0 && a.warning() === null)
  a.stop()
  check('stopping the watcher clears the warning', a.warning() === null)
}
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared, { limits: { ...LIMITS, warn: false } })
  let seen = false
  for (let i = 0; i < 15 * 60 + 5; i++) {
    await clock.advance(1000)
    if (a.warning()) seen = true
  }
  check('with "Warn one minute before" off there is no warning', !seen)
  check('and the sign-out still comes at the limit', a.ended.length === 1 && a.ended[0] - T0 >= 15 * MIN && a.ended[0] - T0 <= 15 * MIN + 1000, a.ended.map((t) => t - T0))
  a.stop()
}

// ── Saves on their way are finished first, for at most 5 seconds ────────────
{
  const { clock, shared } = fresh()
  let pending = true
  let finish = () => undefined as void
  const saving = new Promise<void>((done) => {
    finish = () => {
      pending = false
      done()
    }
  })
  const a = startTab(tabA, 'a', clock, shared, { saves: { pending: () => pending, flush: () => saving } })
  await clock.advance(15 * MIN)
  check('at the limit with a save on its way, the session does not end yet', a.ended.length === 0)
  await clock.advance(2000)
  check('still waiting 2 seconds on', a.ended.length === 0)
  finish()
  await settle()
  await clock.advance(1000)
  check('the save done, the session ends', a.ended.length === 1, a.ended.map((t) => t - T0))
  a.stop()
}
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared, { saves: { pending: () => true, flush: () => new Promise(() => undefined) } })
  await clock.advance(15 * MIN)
  const limit = clock.t
  await clock.advance(4500)
  check('a save that never finishes holds the sign-out for less than 5 seconds…', a.ended.length === 0)
  await clock.advance(1500)
  check('…and no longer than 5 seconds', a.ended.length === 1 && a.ended[0] - limit <= 5000 + 1000, a.ended.map((t) => t - limit))
  a.stop()
}
{
  // Tab B is saving; tab A has nothing on its way. The session is shared, so A waits for B.
  const { clock, shared } = fresh()
  let pending = true
  let finish = () => undefined as void
  const saving = new Promise<void>((done) => {
    finish = () => {
      pending = false
      done()
    }
  })
  const a = startTab(tabA, 'a', clock, shared)
  // B's ticks fall half a second after A's: B hears of the limit from A's `out`, as a later task, before its own tick.
  await clock.advance(500)
  const b = startTab(tabB, 'b', clock, shared, { saves: { pending: () => pending, flush: () => saving } })
  await clock.advance(15 * MIN - 500)
  const outAt = shared.writes.find((w) => w.key === tabA.IDLE_KEYS.out)
  check('tab A reaches the limit first and says so', outAt?.tab === 'a' && outAt.at === T0 + 15 * MIN, outAt)
  await clock.advance(400)
  check('B heard it before its own tick and holds the session', shared.writes.some((w) => w.tab === 'b' && w.key === tabA.IDLE_KEYS.hold && w.value !== null && w.at < T0 + 15 * MIN + 500))
  await clock.advance(600)
  check('a tab with nothing to save waits for another tab’s save', a.ended.length === 0 && b.ended.length === 0, { a: a.ended, b: b.ended })
  finish()
  await settle()
  await clock.advance(2000)
  check('then both go', a.ended.length === 1 && b.ended.length === 1, { a: a.ended, b: b.ended })
  a.stop()
  b.stop()
}

// ── All tabs go together, whichever reaches the limit ───────────────────────
{
  const { clock, shared } = fresh()
  // Tab B was told of a longer limit (its settings not yet re-read): tab A's sign-out still takes it.
  const a = startTab(tabA, 'a', clock, shared)
  const b = startTab(tabB, 'b', clock, shared, { limits: { ...LIMITS, idleMinutes: 240 } })
  await clock.advance(15 * MIN + 1000)
  check('when one tab signs out at the limit, the others follow', a.ended.length === 1 && b.ended.length === 1, { a: a.ended, b: b.ended })
  a.stop()
  b.stop()
}

// ── The longest session ─────────────────────────────────────────────────────
{
  const { clock, shared } = fresh()
  tabA.markSignIn(shared.for('signin').storage, T0)
  const a = startTab(tabA, 'a', clock, shared)
  // Busy all day: a key press every 5 minutes.
  for (let t = 5 * MIN; t <= 12 * HOUR - 10 * MIN; t += 5 * MIN) {
    await clock.advance(5 * MIN)
    a.act()
  }
  check('activity all day keeps the idle limit away', a.ended.length === 0, a.ended.map((t) => (t - T0) / MIN))
  await clock.advance(12 * HOUR - (clock.t - T0) - 30_000)
  a.act()
  check('the longest session is warned about a minute before, counted from sign-in', a.warning()?.limit === 'session', a.warning())
  a.mod.useIdle.getState().stay()
  a.act()
  check('activity does not extend it', a.warning()?.limit === 'session')
  await clock.advance(31_000)
  check('it signs out at 12 hours from sign-in', a.ended.length === 1 && a.ended[0] - T0 <= 12 * HOUR + 1000, a.ended.map((t) => (t - T0) / HOUR))
  a.stop()
}

// ── A laptop that slept past the limit ──────────────────────────────────────
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared)
  await clock.advance(5 * MIN)
  clock.sleep(2 * HOUR)
  check('nothing happens while asleep', a.ended.length === 0)
  await clock.advance(1000)
  check('a sleep past the limit signs out at the next tick', a.ended.length === 1, a.ended.map((t) => t - T0))
  a.stop()
}
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared)
  clock.sleep(3 * HOUR)
  a.wake.dispatchEvent(new Event('visibilitychange'))
  await settle()
  check('or at once when the tab is shown again (it says it is ending, with no tick)', shared.writes.some((w) => w.tab === 'a' && w.key === tabA.IDLE_KEYS.out && w.at === T0 + 3 * HOUR))
  await clock.advance(tabA.HEAR_MS)
  check('…and ends once the other tabs have had their moment to answer', a.ended.length === 1 && a.ended[0] === T0 + 3 * HOUR + tabA.HEAR_MS, a.ended.map((t) => t - T0))
  a.stop()
}

// ── A student's own sign-in: seven days ─────────────────────────────────────
{
  const student = tabA.limitsFor('student')
  check('a student’s sign-in uses 7 days idle', student.idleMinutes === 7 * 24 * 60, student)
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared, { who: () => 'student', limits: (who) => ({ ...tabA.limitsFor(who), warn: true }) })
  clock.sleep(6 * DAY)
  await clock.advance(1000)
  check('a student idle for 6 days is still signed in', a.ended.length === 0 && a.warning() === null)
  clock.sleep(DAY - 30_000)
  await clock.advance(1000)
  // Seven days idle and seven days at most from sign-in fall together here: either limit warns.
  check('and is warned in the minute before 7 days', (a.warning()?.secondsLeft ?? 0) > 0, a.warning())
  await clock.advance(30_000)
  check('and signed out at 7 days', a.ended.length === 1)
  a.stop()
  const member = tabA.limitsFor('member')
  check('a member whose firm’s settings are not read gets the shortest the firm can choose (15 minutes, 12 hours, warned), not the 30-minute default', member.idleMinutes === 15 && member.sessionHours === 12 && member.warn === true, member)
}

// ── The firm's limits, read by the watcher on every member page ────────────
//
// The real pieces (browserIdleDeps' limits and freshenLimits, the billing
// store) with a billing backend answered here, on the fake clock.
{
  const billingMod = (await servers[0].ssrLoadModule('/src/services/billing.ts')) as typeof import('../src/services/billing')
  const backendMod = (await servers[0].ssrLoadModule('/src/services/billingBackend.ts')) as typeof import('../src/services/billingBackend')
  const storeMod = (await servers[0].ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
  const before = { account: storeMod.useStore.getState().account, mode: storeMod.useStore.getState().mode }
  const firm = { idleMinutes: 240, sessionHours: 24, ok: true }
  let reads = 0
  const overviewWith = (idleMinutes: number, sessionHours: number) => ({ role: 'counselor', amounts: false, today: '2026-12-07', settings: { ...DEFAULT_BILLING, idleMinutes, sessionHours }, services: [], entries: [], plans: [] })
  backendMod.setBillingBackend({
    available: async () => true,
    overview: async () => {
      reads++
      await new Promise((done) => setTimeout(done, 5))
      return firm.ok ? overviewWith(firm.idleMinutes, firm.sessionHours) : undefined
    },
    syncMeetings: async () => 0,
  } as never)
  storeMod.useStore.setState({ account: { status: 'ready', userId: 'user-idle-a', email: 'counselor@example.com', firmId: 'firm-idle', role: 'counselor' } as never, mode: 'firm' })
  const wait = () => new Promise((done) => setTimeout(done, 30))
  const memberTab = (clock: Clock, shared: SharedStorage) => {
    const real = tabA.browserIdleDeps({ endSession: () => Promise.resolve(), lapsed: () => false })
    return startTab(tabA, 'a', clock, shared, { limits: real.limits, freshenLimits: real.freshenLimits })
  }

  // (a) A tab opened at /student/:id: nothing but the watcher reads the overview.
  {
    billingMod.resetBilling()
    reads = 0
    const { clock, shared } = fresh()
    const a = memberTab(clock, shared)
    await wait()
    check('a member’s watcher reads the firm’s settings itself (a tab opened at /student/:id, no layout reading them)', reads === 1 && tabA.limitsFor('member').idleMinutes === 240, { reads, limits: tabA.limitsFor('member') })
    a.stop()
  }
  // (a) On /app the layout reads the same overview: one read between them, whichever starts first.
  for (const layoutFirst of [true, false]) {
    billingMod.resetBilling()
    reads = 0
    const { clock, shared } = fresh()
    const layoutRead = () => void billingMod.useBilling.getState().load().then(() => billingMod.useBilling.getState().sync())
    if (layoutFirst) layoutRead()
    const a = memberTab(clock, shared)
    if (!layoutFirst) layoutRead()
    await wait()
    await clock.advance(10_000)
    await wait()
    check(`on /app the overview is read once, not twice (${layoutFirst ? 'the layout' : 'the watcher'} first)`, reads === 1, { reads })
    a.stop()
  }
  // (b) An owner shortens the limit from 4 hours to 15 minutes: an open tab takes it when it comes back, at most every few minutes.
  {
    billingMod.resetBilling()
    reads = 0
    firm.idleMinutes = 240
    const { clock, shared } = fresh()
    const a = memberTab(clock, shared)
    await wait()
    firm.idleMinutes = 15
    await clock.advance(2 * MIN)
    a.activity.dispatchEvent(new Event('focus'))
    await wait()
    check('focus soon after a read does not read again', reads === 1 && tabA.limitsFor('member').idleMinutes === 240, { reads })
    await clock.advance(tabA.LIMITS_REREAD_MS - 2 * MIN)
    const lastWrites = shared.writes.filter((w) => w.key === tabA.IDLE_KEYS.last).length
    a.wake.dispatchEvent(new Event('visibilitychange'))
    await wait()
    check('coming back into view a few minutes on reads the settings again: the shortened limit applies in the open tab', reads === 2 && tabA.limitsFor('member').idleMinutes === 15, { reads, limits: tabA.limitsFor('member') })
    check('reading the settings is not activity (nothing written to the shared clock)', shared.writes.filter((w) => w.key === tabA.IDLE_KEYS.last).length === lastWrites)
    await clock.advance(15 * MIN - (clock.t - T0) + 1000)
    check('…and the open tab is signed out 15 minutes after its last activity, not 4 hours', a.ended.length === 1 && a.ended[0] - T0 <= 15 * MIN + 1000, a.ended.map((t) => (t - T0) / MIN))
    a.stop()
  }
  // (b) A read that fails is tried again later, not left to the tab's life.
  {
    billingMod.resetBilling()
    reads = 0
    firm.ok = false
    firm.idleMinutes = 60
    const { clock, shared } = fresh()
    const a = memberTab(clock, shared)
    await wait()
    check('a failed read leaves the shortest limits meanwhile', reads === 1 && tabA.limitsFor('member').idleMinutes === 15, { reads, limits: tabA.limitsFor('member') })
    firm.ok = true
    a.act()
    await clock.advance(tabA.LIMITS_RETRY_MS + 1000)
    await wait()
    check('…and is tried again a minute on: the firm’s own limit then applies', reads === 2 && tabA.limitsFor('member').idleMinutes === 60, { reads, limits: tabA.limitsFor('member') })
    a.stop()
  }
  // (c) While not known, the shortest; a firm with nowhere to keep billing has the defaults as its settings; a student keeps 7 days.
  {
    billingMod.resetBilling()
    check('nothing read yet: 15 minutes and 12 hours', JSON.stringify(tabA.limitsFor('member')) === JSON.stringify({ idleMinutes: 15, sessionHours: 12, warn: true }), tabA.limitsFor('member'))
    billingMod.useBilling.setState({ status: 'off', owner: 'user-idle-a', overview: undefined })
    check('billing not set up at all (no tables): the defaults, 30 minutes and 12 hours', tabA.limitsFor('member').idleMinutes === 30)
    billingMod.useBilling.setState({ status: 'ready', owner: 'someone-else', overview: overviewWith(240, 168) as never })
    check('another person’s overview left on the tab is not this member’s settings', tabA.limitsFor('member').idleMinutes === 15)
    check('a student’s own sign-in keeps its 7 days', tabA.limitsFor('student').idleMinutes === 7 * 24 * 60)
  }
  billingMod.resetBilling()
  backendMod.setBillingBackend(backendMod.noBillingBackend)
  storeMod.useStore.setState(before)
}

// ── The warning's sentence reads the limits the watcher counts with ────────
{
  const { clock, shared } = fresh()
  // The preview's 90 seconds: warned at 30 seconds of no activity.
  const a = startTab(tabA, 'a', clock, shared, { limits: { idleMinutes: 1.5, sessionHours: 12, warn: true } })
  await clock.advance(31_000)
  const shown = a.warning()
  check('the warning carries the limits the watcher is using', shown?.limits.idleMinutes === 1.5, shown)
  const warningMod = (await servers[0].ssrLoadModule('/src/components/IdleWarning.tsx')) as typeof import('../src/components/IdleWarning')
  check('under a minute it reads in seconds: "No activity for 30 seconds."', shown !== null && warningMod.because(shown) === 'No activity for 30 seconds.', shown && warningMod.because(shown))
  check('the firm’s 15 minutes read "No activity for 14 minutes."', warningMod.because({ limit: 'idle', limits: LIMITS }) === 'No activity for 14 minutes.')
  check('the longest session reads "Signed in for 12 hours."', warningMod.because({ limit: 'session', limits: LIMITS }) === 'Signed in for 12 hours.')
  check('a student’s seven days read "No activity for 7 days."', warningMod.because({ limit: 'idle', limits: tabA.limitsFor('student') }) === 'No activity for 7 days.')
  a.stop()
}

// ── Nobody signed in: nothing happens ───────────────────────────────────────
{
  const { clock, shared } = fresh()
  const a = startTab(tabA, 'a', clock, shared, { who: () => null })
  a.act()
  await clock.advance(20 * MIN)
  clock.sleep(10 * DAY)
  await clock.advance(1000)
  check('with no session (or a secret link’s page), nothing is written, warned or ended', shared.writes.length === 0 && a.ended.length === 0 && a.warning() === null, { writes: shared.writes.length, ended: a.ended.length })
  a.stop()
}

// ── Every signed-in page has one watcher, wherever it is mounted ────────────
//
// The app's own route table (App.tsx), matched as the router would: on every
// page a signed-in member or student can be on, exactly one route in the
// chain starts a watcher; on a secret link's page and the public pages, none.

const root = new URL('..', import.meta.url).pathname
const layout = (await servers[0].ssrLoadModule('/src/components/Layout.tsx')) as typeof import('../src/components/Layout')
const appModule = (await servers[0].ssrLoadModule('/src/App.tsx')) as typeof import('../src/App')
const meModule = (await servers[0].ssrLoadModule('/src/screens/student/Me.tsx')) as typeof import('../src/screens/student/Me')
const unsaved = (await servers[0].ssrLoadModule('/src/components/unsaved.tsx')) as typeof import('../src/components/unsaved')
const { createRoutesFromChildren, matchRoutes } = await import('react-router-dom')
{
  const tree = appModule.default() as unknown as { props: { children: Parameters<typeof createRoutesFromChildren>[0] } }
  const routes = createRoutesFromChildren(tree.props.children)
  /** The components that start a watcher: the member's route, and the student's own /me. */
  const WATCHERS = new Set<unknown>([layout.MemberIdleWatch, meModule.StudentAccountLayout])
  const watchersOn = (path: string) => (matchRoutes(routes, path) ?? []).filter((m) => WATCHERS.has((m.route.element as { type?: unknown } | undefined)?.type))
  const signedIn = ['/app', '/app/today', '/app/students', '/app/students/s-kevin', '/app/students/s-kevin/essays/e-1', '/app/billing', '/app/firm', '/app/settings', '/student/s-kevin', '/student/s-kevin/profile', '/me', '/me/essays', '/me/account']
  const wrong = signedIn.filter((p) => watchersOn(p).length !== 1)
  check('every page a signed-in member or student can be on has exactly one watcher (including /student/:id)', wrong.length === 0, wrong.map((p) => [p, watchersOn(p).length]))
  check('the member’s student page at /student/:id has the watcher', watchersOn('/student/s-kevin').length === 1)
  const open = ['/', '/signin', '/signup', '/s', '/s/essays', '/s/old-secret', '/invoice', '/privacy', '/terms', '/phone-setup', '/join']
  const watched = open.filter((p) => watchersOn(p).length !== 0)
  check('a secret link’s page, the invoice and the public pages have no watcher', watched.length === 0, watched)
  const onApp = watchersOn('/app/today')[0]?.route
  const onStudent = watchersOn('/student/s-kevin')[0]?.route
  check('going from /app to /student/:id keeps the same watcher (one route above both)', onApp !== undefined && onApp === onStudent)

  // Only useIdleWatch starts a watcher, and only the two routes above call it: never two in one tab.
  const srcFiles: string[] = []
  const walkSrc = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walkSrc(p)
      else if (/\.(ts|tsx)$/.test(name)) srcFiles.push(p)
    }
  }
  walkSrc(join(root, 'src'))
  const calls = (pattern: RegExp) => srcFiles.flatMap((f) => (readFileSync(f, 'utf8').match(pattern) ?? []).map(() => f.slice(root.length)))
  check('startIdleWatch is started in one place only (useIdleWatch)', JSON.stringify(calls(/startIdleWatch\(browserIdleDeps/g)) === JSON.stringify(['src/components/Layout.tsx']), calls(/startIdleWatch\(browserIdleDeps/g))
  check('useIdleWatch is called by MemberIdleWatch and the student’s /me only', JSON.stringify(calls(/(?<!function )\buseIdleWatch\(\)/g).sort()) === JSON.stringify(['src/components/Layout.tsx', 'src/screens/student/Me.tsx']), calls(/(?<!function )\buseIdleWatch\(\)/g))
  check('the warning is shown by MemberIdleWatch, not by a layout under it', /function MemberIdleWatch\(\)[\s\S]*?<IdleWarning \/>/.test(readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8')) && calls(/<IdleWarning \/>/g).sort().join() === 'src/components/Layout.tsx,src/screens/student/Me.tsx', calls(/<IdleWarning \/>/g))

  // Failure A: the only Platinum tab is on /student/:id. Its watcher signs out at the limit.
  {
    const { clock, shared } = fresh()
    const only = watchersOn('/student/s-kevin').length === 1 ? startTab(tabA, 'a', clock, shared) : undefined
    await clock.advance(14 * MIN + 30_000)
    check('alone on /student/:id: warned a minute before', only?.warning()?.limit === 'idle', only?.warning())
    await clock.advance(MIN)
    check('alone on /student/:id: signed out at the limit', only?.ended.length === 1, only?.ended)
    only?.stop()
  }
  // Failure B: one tab on /app/today, another on /student/:id where the person types. Neither signs out.
  {
    const { clock, shared } = fresh()
    const onAppTab = watchersOn('/app/today').length === 1 ? startTab(tabA, 'a', clock, shared) : undefined
    const onStudentTab = watchersOn('/student/s-kevin').length === 1 ? startTab(tabB, 'b', clock, shared) : undefined
    for (let i = 0; i < 40; i++) {
      await clock.advance(MIN)
      onStudentTab?.act()
    }
    check('typing on /student/:id keeps a tab on /app signed in (40 minutes, limit 15)', onAppTab !== undefined && onStudentTab !== undefined && onAppTab.ended.length === 0 && onStudentTab.ended.length === 0, { app: onAppTab?.ended, student: onStudentTab?.ended })
    onAppTab?.stop()
    onStudentTab?.stop()
  }
}

// ── Typed work unsaved.tsx tracks is waited for, up to 5 seconds ────────────
//
// The member's watcher's own save list (IDLE_SAVES) through the real
// browserIdleDeps, on the fake clock.
{
  check('the watcher waits for the store’s writes and for what unsaved.tsx tracks', layout.IDLE_SAVES.includes(unsaved.unsavedWork) && layout.IDLE_SAVES.length === 2)
  const real = tabA.browserIdleDeps({ endSession: () => Promise.resolve(), lapsed: () => false, saves: layout.IDLE_SAVES })
  const saves = { pending: real.savesInFlight, flush: real.flush }
  {
    const { clock, shared } = fresh()
    const release = unsaved.holdUnsaved()
    check('a dirty form counts as unsaved work', unsaved.unsavedWork.pending() && real.savesInFlight())
    const a = startTab(tabA, 'a', clock, shared, { saves })
    await clock.advance(15 * MIN)
    check('at the limit with unsaved typed work, the session does not end yet', a.ended.length === 0)
    await clock.advance(2000)
    check('still waiting 2 seconds on', a.ended.length === 0)
    release()
    await settle()
    await clock.advance(1000)
    check('once it is saved (no longer dirty), the session ends', a.ended.length === 1, a.ended.map((t) => t - T0))
    a.stop()
  }
  {
    const { clock, shared } = fresh()
    const release = unsaved.holdUnsaved()
    const a = startTab(tabA, 'a', clock, shared, { saves })
    await clock.advance(15 * MIN)
    const limit = clock.t
    await clock.advance(4500)
    check('typed work never saved holds the sign-out for less than 5 seconds…', a.ended.length === 0)
    await clock.advance(1500)
    check('…and no longer than 5 seconds', a.ended.length === 1 && a.ended[0] - limit <= 5000 + 1000, a.ended.map((t) => t - limit))
    a.stop()
    release()
    release()
    check('a release counts once, and nothing is left held', !unsaved.unsavedWork.pending())
  }
}

// ── Source: the prototype's own controls are not built ──────────────────────

const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(name)) files.push(p)
  }
}
walk(join(root, 'src'))
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')
for (const word of ['ProtoBar', 'proto:idle', 'stopFor', 'See the warning']) {
  const found = files.filter((f) => readFileSync(f, 'utf8').includes(word)).map((f) => f.slice(root.length))
  check(`nothing in src/ has the prototype’s "${word}"`, found.length === 0, found)
}
{
  const warning = read('src/components/IdleWarning.tsx')
  check('the warning listens to nothing and starts no timer of its own (showing it is not activity)', !/addEventListener|setTimeout|setInterval|useEffect|\.focus\(/.test(warning))
  check('the warning reads the watcher and calls stay()', /useIdle\(/.test(warning) && /stay/.test(warning))
  check('the countdown is in a polite live region', /aria-live="polite"/.test(warning))
  check('the warning keeps the appendix’s words', ['Signing you out in', 'Stay signed in', 'What you typed stays on the page.'].every((w) => warning.includes(w)))
  // A window (Modal) is a native <dialog> opened with showModal(): in the browser's top layer, above any z-index, with the rest of the page inert.
  check('the warning is held in the top layer (a manual popover, shown when it appears), so it is seen above an open window', /popover="manual"/.test(warning) && /showPopover\(\)/.test(warning))
  check('…and with a window open it is put inside that window, where it can still be pressed', /dialog\[open\]/.test(warning) && /:modal/.test(warning) && /createPortal\(shown, host\)/.test(warning))
  check('…and the warning itself keeps its classes', warning.includes('className="float-page fixed left-1/2 top-6 z-[150] flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 p-4 pl-6 shadow-float"'))
  const cover = read('src/components/SessionLapsed.tsx')
  check('the sign-in cover is a dialog opened with showModal() when the session lapses: above any open window, and the one that takes the keys and the pointer', /<dialog\b/.test(cover) && /\.showModal\?\.\(\)/.test(cover))
  check('…Escape does not close it, and if the browser closes it anyway while lapsed it opens again', /onCancel=\{\(e\) => e\.preventDefault\(\)\}/.test(cover) && /onClose=\{[\s\S]{0,120}lapsed\) e\.currentTarget\.showModal\(\)/.test(cover))
  check('…and the cover keeps its look', cover.includes('className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-canvas px-5 py-12"') && cover.includes('Sign in as {email} to carry on: what you typed is still here.'))
  const section = read('src/screens/counselor/firm/SigningOut.tsx')
  check('the Signing out section saves through billing.saveSettings', /billing\.saveSettings\(/.test(section))
  check('the Signing out section is shown to owners only', /useOwner\(\)/.test(section) && /if \(!owner\) return null/.test(section))
  check(
    'the Signing out section has every choice of the appendix, in order',
    ['Signing out', 'Sign out after no activity for', '15 minutes', '30 minutes', '1 hour', '4 hours', 'Always ask for the password after', '12 hours', '24 hours', '7 days', 'Warn one minute before'].every((w, i, all) => section.indexOf(w) >= 0 && (i === 0 || section.indexOf(w) > section.indexOf(all[i - 1]))),
  )
}

// ── Signing back in finds the page as it was ────────────────────────────────
//
// Without a DOM, "what was typed is still there" is shown where the code keeps
// it: ending the session here takes the local path only (no sign-out on
// purpose, no clearing of the device or the store, no navigation), the store's
// data is the same object afterwards, the cover shows, and the same person
// signing in takes the cover away.

const sessionFile = read('src/store/session.ts')
const endHere = /export (?:async )?function endSessionHere\b[^{]*\{([\s\S]*?)\n\}/.exec(sessionFile)?.[1]
check('store/session.ts has endSessionHere (the session change from the sign-out work)', endHere !== undefined)
if (endHere !== undefined) {
  check('ending the session here signs out on this device only', /scope: 'local'/.test(endHere) && !/scope: 'global'/.test(endHere))
  check('ending the session here is not a sign-out on purpose: nothing is cleared and nothing navigates', !/leaving = true|releaseDevice|emptyAppData|resetBilling|navigate|location|reload\(/.test(endHere), endHere)

  const session = (await servers[0].ssrLoadModule('/src/store/session.ts')) as typeof import('../src/store/session')
  const { useStore } = (await servers[0].ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
  const { buildSeed } = (await servers[0].ssrLoadModule('/src/data/seed.ts')) as typeof import('../src/data/seed')
  session.startSession()
  // The first word from Supabase (no session yet) passes before the workspace is open.
  await new Promise((done) => setTimeout(done, 50))
  const data = buildSeed()
  useStore.setState({ account: { status: 'ready', userId: USER.id, email: USER.email, firmId: 'firm-idle', role: 'owner' } as never, mode: 'firm', data, load: 'ready' })
  session.useSessionLapse.setState({ lapsed: false, email: '' })
  const end = (session as unknown as { endSessionHere: () => Promise<void> }).endSessionHere
  await end()
  await new Promise((done) => setTimeout(done, 50))
  const after = useStore.getState()
  check('after ending the session here the sign-in cover shows for the same person', session.useSessionLapse.getState().lapsed && session.useSessionLapse.getState().email === USER.email, session.useSessionLapse.getState())
  check('the store keeps the page’s data (the same object, not emptied) and the account', after.data === data && after.account.status === 'ready' && after.load === 'ready')
  check('the session ended on this device only', signOutScopes.every((s) => s === 'local'), signOutScopes)
  await session.signIn(USER.email, 'a password long enough')
  await new Promise((done) => setTimeout(done, 50))
  check('signing back in as the same person removes the cover and keeps the data', !session.useSessionLapse.getState().lapsed && useStore.getState().data === data && useStore.getState().account.status === 'ready')
  const since = Number(localStorage.getItem(tabA.IDLE_KEYS.since))
  check('a password sign-in restarts the longest-session clock', since > 0 && Math.abs(since - Date.now()) < 5000, since)
}

await Promise.all(servers.map((s) => s.close()))
console.log(`\n${count - failed}/${count} passed`)
process.exit(failed === 0 ? 0 : 1)
