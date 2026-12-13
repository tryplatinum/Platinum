// The landing page's timeline, as pure functions: no DOM, no React. The engine
// (Theater.tsx) measures the theater once, asks `layoutTimeline` where every
// scene starts, and once an animation frame asks `frameAt` what each scene
// should show at the current scroll position. scripts/test-landing-timeline.ts
// checks all of it offline.
//
// Positions are in pixels of scroll, measured from the top of `main`. A scene
// of length L screens owns L × vh of scrolling. The first `ENTER` × vh of that
// (not for the first scene, which is simply there) is its entrance, while it
// arrives over the scene before it; the rest is its body, through which its
// own progress runs 0 → 1. The next scene's entrance starts where this body
// ends, and while it arrives this scene is "covered".

/** How long an entrance lasts, in screens of scrolling. */
export const ENTER = 0.7

/** What the timeline needs of a scene: its length in screens and its step thresholds. */
export interface TimelineSpec {
  id: string
  length: number
  steps: readonly number[]
  /** Where the scene settles, as progress through its body. */
  rest?: number
}

export interface SceneWindow {
  id: string
  /** Where the scene's scrolling starts (its entrance, if it has one). */
  start: number
  /** Where its entrance ends and its body starts. Equal to `start` for the first scene. */
  bodyStart: number
  /** Where its body ends: the next scene's `start`. */
  end: number
  steps: readonly number[]
  rest?: number
}

export interface Timeline {
  /** The viewport (theater) height the layout was made for. */
  vh: number
  scenes: SceneWindow[]
  /** The sum of every scene's length, in pixels. `main` is this plus one screen tall. */
  total: number
}

/** What one scene shows at one scroll position. */
export interface SceneFrame {
  /** 0 → 1, linear: how far its entrance has gone. Always 1 for the first scene. */
  arrived: number
  /** The next scene's `arrived`; 0 for the last scene. */
  covered: number
  /** 0 → 1 through its own body. */
  progress: number
  /** How many of its step thresholds `progress` has reached. */
  step: number
  /** Visible: it has started to arrive and is not yet fully covered. */
  live: boolean
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** A threshold counts as passed at the threshold itself; the tolerance absorbs floating point. */
const EPS = 1e-9

/** The eased arrival written as --in: 1 − (1 − t)³. */
export const ease = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)

export function layoutTimeline(specs: readonly TimelineSpec[], vh: number): Timeline {
  let y = 0
  const scenes = specs.map((spec, i) => {
    const size = Math.max(0, spec.length) * vh
    const enter = i === 0 ? 0 : Math.min(ENTER * vh, size)
    const window: SceneWindow = { id: spec.id, start: y, bodyStart: y + enter, end: y + size, steps: spec.steps, rest: spec.rest }
    y += size
    return window
  })
  return { vh, scenes, total: y }
}

/** How many thresholds a progress value has reached. */
export const stepOf = (steps: readonly number[], progress: number) => steps.filter((s) => progress + EPS >= s).length

/** Every scene's state at a scroll position (pixels from the top of main). Clamped to 0 … total. */
export function frameAt(timeline: Timeline, scroll: number): SceneFrame[] {
  const { scenes } = timeline
  const y = Math.min(timeline.total, Math.max(0, Number.isFinite(scroll) ? scroll : 0))
  const arrived = scenes.map((s, i) => (i === 0 ? 1 : s.bodyStart > s.start ? clamp01((y - s.start) / (s.bodyStart - s.start)) : y >= s.start ? 1 : 0))
  return scenes.map((s, i) => {
    const covered = i + 1 < scenes.length ? arrived[i + 1] : 0
    const body = s.end - s.bodyStart
    const progress = body > 0 ? clamp01((y - s.bodyStart) / body) : y >= s.end ? 1 : 0
    return { arrived: arrived[i], covered, progress, step: stepOf(s.steps, progress), live: arrived[i] > 0 && covered < 1 }
  })
}

/**
 * Where a scene sits in a settled, good state: at its `rest` when it has one,
 * else just past its first step, or 15% in without steps; 0 for the first scene
 * unless it has a `rest`.
 */
export function settledAt(timeline: Timeline, index: number): number {
  const s = timeline.scenes[index]
  if (!s) return 0
  if (s.rest !== undefined) return s.bodyStart + (s.end - s.bodyStart) * clamp01(s.rest)
  if (index === 0) return 0
  const rest = s.steps.length ? Math.min(1, s.steps[0] + 0.03) : 0.15
  return s.bodyStart + (s.end - s.bodyStart) * rest
}

/** The lowest step a scene can show: 1 when its first threshold is 0 (it is passed as soon as the body starts). */
export const firstStep = (steps: readonly number[]) => (steps.length && steps[0] <= 0 ? 1 : 0)

/**
 * The scroll position where scene `index` shows `step`, settled: mid-way between
 * that step's threshold and the next one, or just past the threshold for the
 * last step. A step the scene cannot show is moved to the nearest it can. For a
 * scene without steps this is its settled position.
 */
export function scrollForStep(timeline: Timeline, index: number, step: number): number {
  const s = timeline.scenes[index]
  if (!s) return 0
  const n = s.steps.length
  if (n === 0) return settledAt(timeline, index)
  const k = Math.min(n, Math.max(firstStep(s.steps), Math.round(step)))
  const lo = k === 0 ? 0 : s.steps[k - 1]
  const progress = k < n ? (lo + s.steps[k]) / 2 : Math.min(1, lo + 0.03)
  return s.bodyStart + (s.end - s.bodyStart) * progress
}

/** Whether scene `index` is fully in view at `scroll`: arrived, not covered at all, and main still pinned. */
export function isSettled(timeline: Timeline, index: number, scroll: number): boolean {
  if (scroll < 0 || scroll > timeline.total) return false
  const f = frameAt(timeline, scroll)[index]
  return Boolean(f && f.live && f.arrived >= 1 && f.covered <= 0)
}
