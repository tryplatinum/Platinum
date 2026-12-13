// The landing page's scroll engine. THE BROWSER PINS, THE SCRIPT ONLY DECORATES.
//
// `Theater` renders `main` (one tall element) and inside it one `.theater`,
// which is `position: sticky; top: 0; height: 100svh`. Every `Scene` is an
// absolutely stacked <section class="act"> inside it. Nothing is ever moved
// against the scroll: the browser holds the theater still on its compositor,
// and this script only writes, once an animation frame and only on the one or
// two scenes in view, the values a scene's CSS turns into motion:
//
//   --in, --out, --p (strings rounded to 3 places), data-step, data-live, data-done
//
// and the progress bar's own `transform: scaleX()`. Nothing is written on the
// root per frame. Layout (the theater's height and width, main's height and
// where main starts) is measured on mount, on resize, when fonts are ready and
// when a scene registers; never per frame, and a resize that changes neither
// the theater's height nor its width (a phone's URL bar) changes nothing, so
// the document height cannot jump mid-scroll.
//
// One rAF per scroll event at most, scheduled from a passive scroll listener;
// nothing runs while the page is idle.
//
// Arriving: a scene that becomes live again may still carry the step and values
// it had when it was last seen. In the frame it becomes live the engine sets
// `data-arriving` on it (guard.css turns every transition inside it off), writes
// its fresh values and calls its `onScroll`, and takes `data-arriving` away two
// animation frames later, after React has committed what onScroll set. So a
// scene never animates out of a stale state. A keyboard move (below) does the
// same to every live scene.
//
// Keyboard: covered and not-yet-arrived scenes stay `visibility: hidden`, so the
// browser alone would Tab from the hero straight to the footer. The engine
// carries focus instead. On Tab and Shift+Tab it finds the next (previous)
// focusable control in document order, counting controls of hidden scenes. If
// it lies in a scene, the engine scrolls instantly, only when needed, to where
// that control shows (see `data-beat` below), and focuses it without scrolling.
// A control that still does not show there is skipped. A control outside the
// scenes (header, footer) is focused as usual. Clicks are untouched, and
// nothing traps focus.
//
//   data-beat="n"        on any element in a scene: what is inside shows only at step n
//   data-beat-from="n"   ... shows from step n on
//
// A control without either shows whenever its scene is settled. The engine
// scrolls to the scene's settled position if that shows the beat, else to
// `scrollForStep` (timeline.ts).
//
// Each scene except the last ends with a visually hidden "Continue to: <next
// scene's label>" link (shown on focus), a way forward for a screen reader on a
// phone, where there are no anchors. It is not shown under reduced motion,
// where every scene is in ordinary flow.
//
// `onScroll` identity: each Scene keeps its latest `onScroll` in a ref, updated
// after every render, and the engine reads that ref when it calls. A scene can
// pass an inline arrow; changing it never re-registers the scene or re-lays
// out the page. It is called only for a live scene and only when the rounded
// progress or the step changed since the last call to that scene.
//
// Reduced motion (`prefers-reduced-motion: reduce`, followed live): nothing is
// pinned. The engine sets `data-still` on the closest `.lt`, clears main's
// height, and gives every scene --in: 1, --out: 0, --p: 1, its last data-step,
// data-live and data-done, then calls each `onScroll(1, steps.length)` once.
// Each scene carries data-arriving for two frames as it goes into (or out of)
// that layout, so no transition holds its old visibility or layout.
// Only the progress bar listens to scrolling then (plain document progress),
// and Tab is the browser's own.
//
// StrictMode-safe: everything is set up in one layout effect and torn down
// completely in its cleanup (listeners, frames, main's height, data-still and
// every value written on a scene).

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode, type RefObject } from 'react'
import type { OnSceneScroll, SceneId, SceneProps } from '../contract'
import { ease, frameAt, isSettled, layoutTimeline, scrollForStep, settledAt, type Timeline } from './timeline'
import './engine.css'
import './guard.css'

// ── Reduced motion, as React state ────────────────────────────────────────────

const REDUCE = '(prefers-reduced-motion: reduce)'
const subscribeReduce = (notify: () => void) => {
  const query = window.matchMedia(REDUCE)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}
const readReduce = () => window.matchMedia(REDUCE).matches

/** True while the visitor asks for reduced motion; follows a change in settings. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduce, readReduce, () => false)
}

// ── The registry scenes join ─────────────────────────────────────────────────

interface Next {
  id: SceneId
  label: string
}

interface Entry {
  id: SceneId
  el: HTMLElement
  length: number
  steps: readonly number[]
  rest?: number
  label: string
  onScroll: RefObject<OnSceneScroll | undefined>
  /** Tells the Scene which scene follows it, for its "Continue to" link. */
  setNext: (next: Next | null) => void
}

interface Registry {
  entries: Map<SceneId, Entry>
  /** Set by the running engine: re-measure after a scene joins or leaves. */
  changed: (() => void) | null
  /** Set by the running engine. */
  goTo: ((id: SceneId) => void) | null
}

const EngineContext = createContext<Registry | null>(null)

/** Scenes in document order, whatever order they registered in. */
const ordered = (registry: Registry) =>
  [...registry.entries.values()].sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))

const newRegistry = (): Registry => ({ entries: new Map(), changed: null, goTo: null })

// ── Focusable controls ───────────────────────────────────────────────────────

const FOCUSABLE = 'a[href],button,input,select,textarea,summary,iframe,[contenteditable=""],[contenteditable="true"],[tabindex]'

/** Every control Tab could reach in `root`, in document order, including those of hidden scenes. */
function candidates(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && !(el instanceof HTMLInputElement && el.type === 'hidden') && !el.closest('[inert]') && el.getClientRects().length > 0,
  )
}

/** The candidate after (or before) `from` in document order; `from` need not be a candidate. */
function neighbour(list: HTMLElement[], from: Element, back: boolean): HTMLElement | null {
  if (back) {
    for (let i = list.length - 1; i >= 0; i--) {
      const rel = from.compareDocumentPosition(list[i])
      if (rel & Node.DOCUMENT_POSITION_PRECEDING && !(rel & Node.DOCUMENT_POSITION_CONTAINS)) return list[i]
    }
    return null
  }
  for (const el of list) if (from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) return el
  return null
}

/** Shown now: not hidden by any CSS, and laid out. */
const shows = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'

/** What a control's nearest beat container asks of its scene's step. */
function beatOf(el: HTMLElement, scene: HTMLElement): { step: number; from: boolean } | null {
  const beat = el.closest<HTMLElement>('[data-beat],[data-beat-from]')
  if (!beat || !scene.contains(beat)) return null
  const exact = beat.getAttribute('data-beat')
  if (exact !== null) return { step: Number(exact), from: false }
  return { step: Number(beat.getAttribute('data-beat-from')), from: true }
}

// ── Theater ──────────────────────────────────────────────────────────────────

/**
 * Wraps the whole page so links outside the Theater (the header, the skip link)
 * can use `useGoTo` / `Jump`. A Theater without one makes its own.
 */
export function EngineProvider({ children }: { children: ReactNode }) {
  const registry = useMemo(newRegistry, [])
  return <EngineContext.Provider value={registry}>{children}</EngineContext.Provider>
}

export interface TheaterProps {
  /** The progress bar, rendered by the page outside main (fixed at the top). The engine sets only its transform. */
  bar?: RefObject<HTMLElement | null>
  children: ReactNode
}

/** What the engine last wrote on one scene, as strings, so it writes only what changed. */
interface Written {
  live?: boolean
  done?: boolean
  in?: string
  out?: string
  p?: string
  step?: string
  /** What onScroll was last called with. */
  calledP?: number
  calledStep?: number
}

const VALUES = ['--in', '--out', '--p'] as const
const ATTRS = ['data-live', 'data-done', 'data-step', 'data-arriving'] as const

export function Theater({ bar, children }: TheaterProps) {
  const mainRef = useRef<HTMLElement>(null)
  const theaterRef = useRef<HTMLDivElement>(null)
  const outer = useContext(EngineContext)
  const own = useMemo(newRegistry, [])
  const registry = outer ?? own
  const reduce = useReducedMotion()

  useLayoutEffect(() => {
    const main = mainRef.current
    const theater = theaterRef.current
    if (!main || !theater) return
    const reg = registry
    let alive = true
    const root = main.closest<HTMLElement>('.lt')
    const smooth = !reduce

    let scenes: Entry[] = []
    let written = new Map<SceneId, Written>()
    let timeline: Timeline | null = null
    let mainTop = 0
    let measured = { h: -1, w: -1, n: -1 }
    let raf = 0
    let barWas = ''
    let pending: { id: SceneId; until: number } | null = null

    const barEl = bar?.current ?? null
    const setBar = (fraction: number) => {
      const value = `scaleX(${Math.min(1, Math.max(0, fraction)).toFixed(4)})`
      if (value === barWas || !barEl) return
      barWas = value
      barEl.style.transform = value
    }

    const focusScene = (entry: Entry) => {
      // A hidden scene cannot take focus; this is called once it is live.
      entry.el.focus({ preventScroll: true })
    }

    // ── Arriving: no transitions while a scene takes up fresh values ──
    const arriving = new Set<HTMLElement>()
    let arrivalRaf = 0
    const releaseLater = () => {
      cancelAnimationFrame(arrivalRaf)
      // Two frames: the one that paints the fresh state, then one after React has committed what onScroll set.
      arrivalRaf = requestAnimationFrame(() => {
        arrivalRaf = requestAnimationFrame(() => {
          arrivalRaf = 0
          for (const el of arriving) el.removeAttribute('data-arriving')
          arriving.clear()
        })
      })
    }
    const markArriving = (el: HTMLElement) => {
      if (!arriving.has(el)) {
        arriving.add(el)
        el.setAttribute('data-arriving', '')
      }
      releaseLater()
    }

    // ── Pinned: one frame ──
    /** `snap`: a keyboard move; every live scene takes its values with transitions off. */
    const frame = (snap = false) => {
      cancelAnimationFrame(raf)
      raf = 0
      if (!timeline) return
      const local = window.scrollY - mainTop
      setBar(timeline.total > 0 ? local / timeline.total : 0)
      const states = frameAt(timeline, local)
      scenes.forEach((entry, i) => {
        const state = states[i]
        const was = written.get(entry.id) ?? {}
        written.set(entry.id, was)
        const node = entry.el
        if (state.live && (snap || !was.live)) markArriving(node)
        if (was.live !== state.live) {
          was.live = state.live
          node.toggleAttribute('data-live', state.live)
        }
        if (!state.live) return
        const vIn = ease(state.arrived).toFixed(3)
        const vOut = state.covered.toFixed(3)
        const vP = state.progress.toFixed(3)
        const vStep = String(state.step)
        const done = state.arrived >= 1
        if (was.in !== vIn) node.style.setProperty('--in', (was.in = vIn))
        if (was.out !== vOut) node.style.setProperty('--out', (was.out = vOut))
        if (was.p !== vP) node.style.setProperty('--p', (was.p = vP))
        if (was.step !== vStep) node.setAttribute('data-step', (was.step = vStep))
        if (was.done !== done) node.toggleAttribute('data-done', (was.done = done))
        const p = Number(vP)
        if (was.calledP !== p || was.calledStep !== state.step) {
          was.calledP = p
          was.calledStep = state.step
          entry.onScroll.current?.(p, state.step)
        }
      })
      if (pending) {
        const target = scenes.find((s) => s.id === pending?.id)
        if (!target || performance.now() > pending.until) pending = null
        else if (written.get(target.id)?.live) {
          pending = null
          focusScene(target)
        }
      }
    }
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(() => frame())
    }

    // ── Which scene follows which, for the "Continue to" links ──
    const tellNext = () => {
      scenes.forEach((s, i) => {
        const next = scenes[i + 1]
        s.setNext(next ? { id: next.id, label: next.label } : null)
      })
    }

    // ── Pinned: layout ──
    const layout = (force = false) => {
      const h = theater.offsetHeight
      const w = theater.clientWidth
      scenes = ordered(reg)
      if (!force && h === measured.h && w === measured.w && scenes.length === measured.n) return
      measured = { h, w, n: scenes.length }
      timeline = layoutTimeline(
        scenes.map((s) => ({ id: s.id, length: s.length, steps: s.steps, rest: s.rest })),
        h,
      )
      main.style.height = `${Math.round(timeline.total + h)}px`
      mainTop = main.getBoundingClientRect().top + window.scrollY
      // A scene that joined starts from a clean slate.
      const next = new Map<SceneId, Written>()
      for (const s of scenes) {
        const was = written.get(s.id)
        if (was) next.set(s.id, was)
        else if (!s.el.hasAttribute('data-step')) s.el.setAttribute('data-step', '0')
      }
      written = next
      tellNext()
      ask()
    }

    // ── Still: everything in its final state, in document order ──
    const settleAll = () => {
      scenes = ordered(reg)
      tellNext()
      for (const s of scenes) {
        const was = written.get(s.id) ?? {}
        written.set(s.id, was)
        const last = s.steps.length
        if (was.calledStep === last && was.calledP === 1) continue
        // Into ordinary flow at once: no transition from the pinned state (see guard.css).
        markArriving(s.el)
        s.el.style.setProperty('--in', '1')
        s.el.style.setProperty('--out', '0')
        s.el.style.setProperty('--p', '1')
        s.el.setAttribute('data-step', String(last))
        s.el.setAttribute('data-live', '')
        s.el.setAttribute('data-done', '')
        was.calledP = 1
        was.calledStep = last
        s.onScroll.current?.(1, last)
      }
    }
    const stillBar = () => {
      raf = 0
      const room = document.documentElement.scrollHeight - window.innerHeight
      setBar(room > 0 ? window.scrollY / room : 0)
    }
    const askStill = () => {
      if (!raf) raf = requestAnimationFrame(stillBar)
    }

    // ── goTo ──
    /** `now`: jump without smooth scrolling (a hash in the address on load). */
    const goTo = (id: SceneId, now = false) => {
      const index = scenes.findIndex((s) => s.id === id)
      const entry = scenes[index]
      if (!entry) return
      if (reduce) {
        const top = entry.el.getBoundingClientRect().top + window.scrollY
        window.scrollTo({ top, behavior: 'auto' })
        focusScene(entry)
        return
      }
      if (!timeline) layout(true)
      if (!timeline) return
      const top = Math.round(mainTop + settledAt(timeline, index))
      const instant = now || !smooth || Math.abs(top - window.scrollY) < 2
      window.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' })
      // Focus follows once the scene is visible (a hidden section cannot take focus).
      pending = { id, until: performance.now() + 4000 }
      if (written.get(id)?.live && instant) {
        pending = null
        focusScene(entry)
      } else ask()
    }

    const fromHash = (now = false) => {
      const id = decodeURIComponent(window.location.hash.slice(1)) as SceneId
      if (id && reg.entries.has(id)) goTo(id, now)
    }
    const onHash = () => fromHash()
    const onLoad = () => fromHash(true)

    // ── Keyboard: Tab carries focus through hidden scenes and beats ──
    /** Scrolls, only if needed, to where `el` (in scene `index`) shows. */
    const bringOut = (el: HTMLElement, index: number) => {
      if (!timeline) return
      const t = timeline
      const entry = scenes[index]
      const beat = beatOf(el, entry.el)
      const fits = (step: number) => !beat || (beat.from ? step >= beat.step : step === beat.step)
      const local = window.scrollY - mainTop
      if (isSettled(t, index, local) && fits(frameAt(t, local)[index].step)) return
      const rest = settledAt(t, index)
      const top = fits(frameAt(t, rest)[index].step) ? rest : scrollForStep(t, index, beat?.step ?? 0)
      window.scrollTo({ top: Math.round(mainTop + top), behavior: 'instant' })
      frame(true)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || !root || !timeline) return
      const active = document.activeElement
      if (!active || !root.contains(active)) return
      const back = e.shiftKey
      const list = candidates(root)
      const fromScene = Boolean(active.closest('.act'))
      let cand = neighbour(list, active, back)
      while (cand) {
        const sceneEl = cand.closest<HTMLElement>('.act')
        const index = sceneEl ? scenes.findIndex((s) => s.el === sceneEl) : -1
        if (index < 0) {
          // Outside the scenes: the browser's own move is the same, unless focus is leaving a scene.
          if (fromScene && shows(cand)) {
            e.preventDefault()
            cand.focus()
          }
          return
        }
        bringOut(cand, index)
        if (shows(cand)) {
          e.preventDefault()
          cand.focus({ preventScroll: true })
          return
        }
        cand = neighbour(list, cand, back)
      }
    }

    // ── Wire up ──
    if (reduce) {
      root?.setAttribute('data-still', '')
      main.style.height = ''
      reg.changed = () => {
        settleAll()
        askStill()
      }
      settleAll()
      stillBar()
      window.addEventListener('scroll', askStill, { passive: true })
      window.addEventListener('resize', askStill)
    } else {
      root?.removeAttribute('data-still')
      reg.changed = () => layout(true)
      layout(true)
      frame()
      window.addEventListener('scroll', ask, { passive: true })
      window.addEventListener('resize', onResize)
      document.addEventListener('keydown', onKey)
      document.fonts?.ready.then(() => alive && layout()).catch(() => undefined)
    }
    function onResize() {
      layout()
    }
    reg.goTo = (id) => goTo(id)
    window.addEventListener('hashchange', onHash)
    if (window.location.hash) {
      fromHash(true)
      if (document.readyState !== 'complete') window.addEventListener('load', onLoad, { once: true })
    }

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      cancelAnimationFrame(arrivalRaf)
      arriving.clear()
      window.removeEventListener('scroll', ask)
      window.removeEventListener('scroll', askStill)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('resize', askStill)
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('load', onLoad)
      document.removeEventListener('keydown', onKey)
      reg.changed = null
      reg.goTo = null
      main.style.height = ''
      root?.removeAttribute('data-still')
      for (const s of reg.entries.values()) {
        for (const v of VALUES) s.el.style.removeProperty(v)
        for (const a of ATTRS) s.el.removeAttribute(a)
      }
      if (barEl) barEl.style.transform = ''
    }
  }, [reduce, bar, registry])

  return (
    <EngineContext.Provider value={registry}>
      <main ref={mainRef} className="show">
        <div ref={theaterRef} className="theater">
          {children}
        </div>
      </main>
    </EngineContext.Provider>
  )
}

// ── Scene ────────────────────────────────────────────────────────────────────

/** One scene: <section class="act …"> with the `.fit` box inside. Must be rendered inside a Theater. */
export function Scene({ id, length, steps, rest, transition, className, label, onScroll, children }: SceneProps) {
  const registry = useContext(EngineContext)
  const el = useRef<HTMLElement>(null)
  const latest = useRef<OnSceneScroll | undefined>(onScroll)
  const [next, setNextState] = useState<Next | null>(null)
  const setNext = useCallback((n: Next | null) => setNextState((was) => (was?.id === n?.id && was?.label === n?.label ? was : n)), [])
  useLayoutEffect(() => {
    latest.current = onScroll
  })
  // Steps by value, so a new array with the same thresholds does not re-register.
  const stepsKey = steps.join(',')
  useLayoutEffect(() => {
    const node = el.current
    if (!registry || !node) return
    const entry: Entry = { id, el: node, length, rest, label, steps: stepsKey ? stepsKey.split(',').map(Number) : [], onScroll: latest, setNext }
    registry.entries.set(id, entry)
    registry.changed?.()
    return () => {
      if (registry.entries.get(id) === entry) registry.entries.delete(id)
      registry.changed?.()
    }
  }, [registry, id, length, rest, label, stepsKey, setNext])
  return (
    <section ref={el} className={`act ${className}`} id={id} tabIndex={-1} aria-label={label} data-tr={transition === 'none' ? undefined : transition}>
      <div className="fit">{children}</div>
      {next && (
        <Jump to={next.id} className="lt-next">
          Continue to: {next.label}
        </Jump>
      )}
    </section>
  )
}

// ── Going to a scene ─────────────────────────────────────────────────────────

/** `(id) => void`: scroll to the scene's settled state (smoothly unless reduced motion) and move focus to it. */
export function useGoTo(): (id: SceneId) => void {
  const registry = useContext(EngineContext)
  return useCallback((id: SceneId) => registry?.goTo?.(id), [registry])
}

/** An in-page link to a scene: a real `#id` link that goes through `goTo`. Inside a Theater or an EngineProvider. */
export function Jump({ to, className, children }: { to: SceneId; className?: string; children: ReactNode }) {
  const goTo = useGoTo()
  const onClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      goTo(to)
    },
    [goTo, to],
  )
  return (
    <a href={`#${to}`} className={className} onClick={onClick}>
      {children}
    </a>
  )
}
