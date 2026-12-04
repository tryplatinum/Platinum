// Noticing, wired up. The detectors and every rule about what may be said are
// pure (lib/profile/notice.ts). This file runs them when the firm's records
// change, stores what they find, closes what is no longer so, and remembers on
// the device what was already said today.
//
// Saying nothing is the usual result. With no profile tables (the migration not
// pushed), or before the profile has loaded, nothing here does anything at all.
// Nothing here blocks a page, and nothing here shows an error.

import { toISODate, todayISO } from '../lib/dates'
import { onDeviceCleared } from '../lib/deviceData'
import { NOTICE, afterResponse, forAssistant, forNotification, nextToShow, notice, sentenceFor, toClose, type NoticeInput, type NoticeResponse } from '../lib/profile/notice'
import { readShown, saidToday, shownKey, withShown, withTold, withWaiting, withoutWaiting, type ShownDay } from '../lib/profile/shown'
import type { Observation, StoppedKind } from '../lib/profile/types'
import { notify, notifyUndo, type NoticeAction } from '../lib/notify'
import { goTo, whereNow } from '../lib/where'
import { useStore } from '../store/store'
import type { ID } from '../types'
import { act, type ActEnv, type ActResult } from './noticeActions'
import { addObservations, closeObservations, decideObservation, saveStated, useProfileStore } from './profile'

const dayOf = (at: string) => toISODate(new Date(at))

type Ctx = Omit<NoticeInput, 'observations'>

/** Who is asking and what they can see, or nothing when there is no profile to notice from. */
export function noticeContext(): (Ctx & { firmId: ID }) | undefined {
  const { account, mode, load, data } = useStore.getState()
  const state = useProfileStore.getState()
  if (account.status !== 'ready' || mode !== 'firm' || load !== 'ready') return undefined
  if (state.status !== 'ready' || state.kept === false || state.owner !== account.userId) return undefined
  const now = new Date()
  return { data, profile: state.profile, me: account.userId, today: todayISO(), now, owner: account.role === 'owner', firmId: account.firmId }
}

// ── What the device remembers of today ──────────────────────────────────────

function shown(ctx: { firmId: ID; me: ID; today: string }): ShownDay {
  try {
    return readShown(localStorage.getItem(shownKey(ctx.firmId, ctx.me)), ctx.today)
  } catch {
    return readShown(null, ctx.today)
  }
}

function keep(ctx: { firmId: ID; me: ID }, next: ShownDay): void {
  try {
    localStorage.setItem(shownKey(ctx.firmId, ctx.me), JSON.stringify(next))
  } catch {
    // Private mode: the day's count starts again after a reload.
  }
}

/** The observations Today's line has shown this counselor today, on this device. */
export function shownTodayIds(): ID[] {
  const ctx = noticeContext()
  return ctx ? shown(ctx).ids : []
}

// ── Today's one line ────────────────────────────────────────────────────────

/** At most one a load: chosen the first time Today has something to say, and not replaced when it is answered or closed. */
let chosen: ID | undefined
// Someone else signed in, or this person signed out: nothing chosen for one is kept for the next.
onDeviceCleared(() => {
  chosen = undefined
})

/**
 * The observation for Today's line on this load, or nothing. Choosing it marks
 * it shown and counts it against the day (three a day at most).
 */
export function lineForToday(observations: readonly Observation[]): Observation | undefined {
  const ctx = noticeContext()
  if (!ctx) return undefined
  if (chosen !== undefined) return observations.find((o) => o.id === chosen && (o.status === 'new' || o.status === 'shown'))
  // Nothing stored yet: this may be the moment before the runner has looked. Ask again on the next change.
  if (!observations.length) return undefined
  const day = shown(ctx)
  // One budget a day for the line, the small notifications and what the assistant brought up; and not a kind already said as a notification today.
  const sayable = observations.filter((o) => day.ids.includes(o.id) || !day.told.includes(o.kind))
  const next = nextToShow(sayable, ctx, { today: saidToday(day, observations, ctx.today, dayOf), ids: day.ids })
  // Nothing to say yet: left open, so the first thing noticed on this load can still be the one.
  if (!next) return undefined
  chosen = next.id
  keep(ctx, withShown(day, next.id))
  if (next.status !== 'shown') void decideObservation(next.id, 'shown')
  return next
}

/** For checks, and for a new sign-in on the same tab. */
export function resetNoticing(): void {
  chosen = undefined
  started = false
}

// ── Responses ───────────────────────────────────────────────────────────────

async function store(ctx: { firmId: ID; me: ID; today: string }, id: ID, status: Observation['status'], snoozeUntil?: string, stopped?: StoppedKind[]): Promise<void> {
  const landed = await decideObservation(id, status, snoozeUntil)
  const told = stopped ? await saveStated({ stopped }) : true
  // Not saved: kept on the device and tried once more on the next load, so the answer is not lost.
  keep(ctx, landed && told ? withoutWaiting(shown(ctx), id) : withWaiting(shown(ctx), { id, status, snoozeUntil, stopped }))
}

/** `Later`, `Not useful` or `Stop these`. The line leaves at once; nothing is shown if the save fails. */
export function respond(o: Observation, response: Exclude<NoticeResponse, 'acted'>): void {
  const ctx = noticeContext()
  if (!ctx) return
  const state = useProfileStore.getState()
  const before = state.profile.stated.stopped
  const result = afterResponse(o, response, { stated: state.profile.stated, observations: state.observations, now: ctx.now })
  void store(ctx, o.id, result.status, result.snoozeUntil, result.stopped)
  if (response === 'stop' || result.stoppedByItself) {
    notifyUndo('Stopped. Turn it back on in Settings, How I work.', () => {
      void saveStated({ stopped: before })
      void decideObservation(o.id, 'shown')
    })
  }
}

/** The observation's own button. It is marked acted only once the action has begun; a failure leaves it, with the reason. */
export async function actOn(o: Observation, env: ActEnv): Promise<ActResult> {
  const ctx = noticeContext()
  const said = ctx && sentenceFor(o, ctx.data)
  if (!ctx || !said) return { ok: false, reason: 'This is no longer so.' }
  const result = await act(said.action.do, env)
  if (result.ok) void store(ctx, o.id, 'acted')
  return result
}

// ── The assistant ───────────────────────────────────────────────────────────

/** The ids of the three highest observations the assistant may be given: not what Today already showed today. */
export function noticedForAssistant(): ID[] {
  const ctx = noticeContext()
  if (!ctx) return []
  // The server takes database ids only; anything else (the preview's stand-ins) is left out.
  return forAssistant(useProfileStore.getState().observations, ctx, shown(ctx).ids)
    .map((o) => o.id)
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
}

// ── The runner ──────────────────────────────────────────────────────────────

let started = false

/** A response that did not land last time: once more, then let go. */
async function retryWaiting(ctx: { firmId: ID; me: ID; today: string }): Promise<void> {
  const day = shown(ctx)
  if (!day.waiting.length) return
  keep(ctx, { ...day, waiting: [] })
  for (const w of day.waiting) {
    if (!useProfileStore.getState().observations.some((o) => o.id === w.id)) continue
    await decideObservation(w.id, w.status, w.snoozeUntil)
    if (w.stopped) await saveStated({ stopped: w.stopped })
  }
}

/** The two kinds that may be a small notification, once each a day, and never for what the page already shows. */
function tell(ctx: Ctx & { firmId: ID }): void {
  let day = shown(ctx)
  const where = whereNow()
  // One a look: two at once would be the app talking over itself. The other waits for the next load.
  let told = false
  const observations = useProfileStore.getState().observations
  for (const o of forNotification(observations, ctx)) {
    if (told) break
    // Not past the day's budget, and never what Today's line already said today (on any load).
    if (saidToday(day, observations, ctx.today, dayOf) >= NOTICE.perDay) break
    if (day.told.includes(o.kind) || o.id === chosen || day.ids.includes(o.id)) continue
    const said = sentenceFor(o, ctx.data)
    if (!said) continue
    const spec = said.action.do
    // Not on the page the action would open, and not on Today, whose own line is the place for it.
    if (where.pathname === '/app/today' || ('to' in spec && where.pathname === spec.to.split('?')[0])) continue
    day = withTold(day, o.kind)
    keep(ctx, day)
    told = true
    notify(said.text, {
      ms: 10_000,
      action: {
        label: said.action.label as NoticeAction['label'],
        run: () => void actOn(o, { go: goTo, ask: () => undefined }).then((r) => !r.ok && notify(r.reason)),
      },
    })
  }
}

/** One pass: store what the records now support, and close what is no longer so, without a word. */
export async function lookNow(): Promise<void> {
  const ctx = noticeContext()
  if (!ctx) return
  try {
    if (!started) {
      started = true
      await retryWaiting(ctx)
    }
    const have = useProfileStore.getState().observations
    const gone = toClose(have, ctx)
    if (gone.length) await closeObservations(gone)
    const fresh = notice({ ...ctx, observations: useProfileStore.getState().observations })
    if (fresh.length) await addObservations(fresh)
    tell(ctx)
  } catch {
    // Looked at again when the records next change.
  }
}

/**
 * Looks once the firm and the profile are loaded, and again a moment after the
 * firm's records or the profile change. Call once when the counselor's app
 * mounts; returns how to stop.
 */
export function watchNoticing(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (ms: number) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void lookNow(), ms)
  }
  soon(600)
  const stopFirm = useStore.subscribe((state, before) => {
    if (state.account !== before.account) resetNoticing()
    if (state.data !== before.data || state.load !== before.load || state.account !== before.account) soon(1500)
  })
  const stopProfile = useProfileStore.subscribe((state, before) => {
    if (state.status !== before.status || state.profile.learned !== before.profile.learned || state.profile.stated.stopped !== before.profile.stated.stopped) soon(400)
  })
  return () => {
    if (timer) clearTimeout(timer)
    stopFirm()
    stopProfile()
  }
}
