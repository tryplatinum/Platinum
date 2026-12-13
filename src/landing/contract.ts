// The scene contract. Every scene on the landing page is written against this
// file, so eight scenes built by different hands fit one engine.
//
// The one rule: THE BROWSER PINS, THE SCRIPT ONLY DECORATES. `main` is one tall
// element; inside it one `.theater` is `position: sticky; top: 0; height: 100svh`
// and every scene is stacked absolutely inside it. No element is ever moved
// against the scroll: no transform, margin or top anywhere may depend on the
// scroll position in a way that cancels scrolling. A late frame can then only
// show a slightly old animation, never a displaced page.
//
// What the engine (src/landing/engine/) gives a scene, on the scene's own
// <section> and only while the scene is live (arriving, resting or being covered):
//
//   --in        0 → 1, eased: how far the scene has arrived
//   --out       0 → 1: how far the next scene has covered it
//   --p         0 → 1: how far through its own body (after its entrance)
//   data-step   how many of its `steps` thresholds --p has passed (0 … steps.length)
//   data-live   present while visible; absent means `visibility: hidden`
//   data-done   present once the entrance is over (--in is 1)
//
// How a scene uses them:
//   - Continuous beats read --in or --p in CSS (`calc`, `clamp`), on transform,
//     opacity or clip-path only.
//   - Discrete beats switch on `[data-step="n"]` with a CSS transition. EVERY
//     data-step must be a complete, good-looking state by itself: a fast scroll
//     lands on a step without playing the ones before it.
//   - `onScroll(progress, step)` is for what CSS cannot do (a counter's text,
//     starting a scripted demo). It is called from the engine's one animation
//     frame, only for a live scene, only when progress or step changed. Do not
//     set React state per call: derive a discrete value and set state only when
//     that value changes. A scene never adds its own scroll listener.
//   - `will-change` only on what is moving, and removed after.
//
// With reduced motion the engine does not pin. The root carries `data-still`,
// scenes are ordinary sections in document order (position static, height
// auto, at least one screen is NOT required), and every scene has --in: 1,
// --out: 0, --p: 1 and its last data-step. Each scene's own CSS, under
// `.lt[data-still]`, lays its contents out in ordinary flow showing the final
// state of every beat (stacked, nothing hidden that a beat would have shown),
// with no scramble, sparks, drift, dodge or tilt. Every control still works.
//
// CSS rules for every file under src/landing/:
//   - Every selector starts with `.lt` and every keyframe is named `lt-…`
//     (the app can render this page inside itself).
//   - A scene's rules are also scoped by its own class (`.lt .hero …`).
//   - Sizes come from `--u` (set on .lt: min(1vw, 1.6vh) on a laptop,
//     min(2.35vw, 1.16vh) at 900px and narrower), so a scene fits one screen at
//     any size. Every scene fits 100svh at 1440×900, 1280×720, 390×844 and
//     360×640 with no scrolling inside it and no type under 12px; simplify the
//     contents on a small screen before shrinking type.
//   - No horizontal overflow from 360 to 1920 wide.
//   - Brand: navy #11284B, silver #ADB7C7, porcelain #F9F8F6, midnight #09182F,
//     focus #355E91 (as --navy, --silver, --porc, --mid, --focus); Newsreader
//     (--serif) for headlines with the italic second half, Manrope (--sans)
//     for everything else; paper sheets with the offset silver shadow; the
//     spark is the only thing that moves by itself.
//
// Files: one folder per scene under src/landing/scenes/ with its component and
// its CSS (imported by the component). Shared pieces are in src/landing/parts/.
// All words and sample data are in src/landing/story.ts. A scene imports
// nothing from the workspace (no store, no Supabase client, no router).

/** The eight scenes, top to bottom. Also each section's element id and anchor. */
export type SceneId = 'top' | 'after' | 'send' | 'caseload' | 'voice' | 'essays' | 'firm' | 'reply'

/** How a scene arrives over the one before it. `none` is the first scene, which is simply there. */
export type Transition = 'none' | 'iris' | 'iris2' | 'wipe' | 'flip' | 'side' | 'zoom' | 'box'

/** One scene's place in the timeline. The values live in story.ts (SCENES). */
export interface SceneSpec {
  id: SceneId
  /** Its length in screens of scrolling, entrance included. */
  length: number
  /** Thresholds of its own progress (0 to 1), ascending. `data-step` is how many have been passed. */
  steps: readonly number[]
  transition: Transition
  /** Where an anchor lands, as progress through its body (0 to 1). Default: just past its first step, or 0.15. */
  rest?: number
}

/** Called from the engine's animation frame while the scene is live, when either value changed. */
export type OnSceneScroll = (progress: number, step: number) => void

/** What the engine's `Scene` wrapper takes. It renders the <section> and the `.fit` box inside it. */
export interface SceneProps extends SceneSpec {
  /** Classes for the section: the scene's own class, and `dark` or `light`. */
  className: string
  /** The section's accessible name. */
  label: string
  onScroll?: OnSceneScroll
  children: import('react').ReactNode
}

/** How the parent update goes out in the Send scene. */
export type Channel = 'email' | 'text'

/**
 * The Send scene's hold, kept in Landing.tsx because two later scenes read it:
 * Firm's record line and Close's P.S. follow whether Send was pressed, and how.
 */
export interface SendState {
  state: 'draft' | 'holding' | 'sent'
  /** Whole seconds left of the hold. */
  left: number
  approve: () => void
  undo: () => void
  channel: Channel
  setChannel: (channel: Channel) => void
}

/** Props of the scenes that take any. The other five take none. */
export interface SendSceneProps {
  send: SendState
}
export interface FirmSceneProps {
  sent: boolean
  channel: Channel
}
export interface CloseSceneProps {
  sent: boolean
}
