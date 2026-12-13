// Offline checks for the landing page's timeline (src/landing/engine/timeline.ts):
// where every scene starts, its entrance and its body, what each scene shows at
// any scroll position, and where "go to" lands. Pure functions only: no DOM, no
// network.
//
//   node --import tsx scripts/test-landing-timeline.ts      (also part of npm run test:notes)

import { readFileSync } from 'node:fs'
import { ENTER, ease, frameAt, layoutTimeline, settledAt, stepOf } from '../src/landing/engine/timeline.js'
import { SCENES, SCENE_ORDER } from '../src/landing/story.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps
const specs = SCENE_ORDER.map((id) => SCENES[id])

// ── Order ──────────────────────────────────────────────────────────────────
check('SCENE_ORDER is the eight scenes, top to bottom', SCENE_ORDER.join() === 'top,after,send,caseload,voice,essays,firm,reply')
check('every scene in SCENES is in SCENE_ORDER once', Object.keys(SCENES).length === 8 && new Set(SCENE_ORDER).size === 8 && SCENE_ORDER.every((id) => SCENES[id].id === id))
check('the first scene has no transition, every other one has one', SCENES.top.transition === 'none' && specs.slice(1).every((s) => s.transition !== 'none'))
check('step thresholds are ascending and within 0 … 1', specs.every((s) => s.steps.every((t, i) => t >= 0 && t <= 1 && (i === 0 || t > s.steps[i - 1]))))
{
  // The page renders the scenes in SCENE_ORDER.
  const page = readFileSync(new URL('../src/landing/Landing.tsx', import.meta.url), 'utf8')
  const theater = page.slice(page.indexOf('<Theater'), page.indexOf('</Theater>'))
  const rendered = [...theater.matchAll(/<(\w+)[\s/>]/g)].map((m) => m[1]).filter((n) => n !== 'Theater')
  const names: Record<string, string> = { top: 'Hero', after: 'Film', send: 'Send', caseload: 'Caseload', voice: 'Voice', essays: 'Essays', firm: 'Firm', reply: 'Close' }
  check('Landing.tsx renders the scenes in SCENE_ORDER', rendered.join() === SCENE_ORDER.map((id) => names[id]).join(), rendered.join())
}

for (const vh of [900, 844, 640, 720]) {
  const t = layoutTimeline(specs, vh)
  const tag = `vh ${vh}`

  // ── Windows ────────────────────────────────────────────────────────────
  const sum = specs.reduce((s, x) => s + x.length, 0)
  check(`${tag}: total is the sum of the lengths, about 13 screens`, close(t.total, sum * vh) && sum > 12.5 && sum < 13.8, `${sum.toFixed(2)} screens`)
  check(`${tag}: the first scene starts at 0 with no entrance`, t.scenes[0].start === 0 && t.scenes[0].bodyStart === 0)
  check(
    `${tag}: starts are cumulative; each entrance starts where the previous body ends`,
    t.scenes.every((s, i) => (i === 0 ? s.start === 0 : close(s.start, t.scenes[i - 1].end)) && close(s.end - s.start, specs[i].length * vh)),
  )
  check(`${tag}: each entrance is ENTER screens, inside its own length; the body follows it`, t.scenes.slice(1).every((s) => close(s.bodyStart - s.start, ENTER * vh) && s.bodyStart < s.end))
  check(`${tag}: the last scene ends at the total`, close(t.scenes[t.scenes.length - 1].end, t.total))

  // ── Every scroll position ──────────────────────────────────────────────
  let liveOk = true
  let coveredOk = true
  let rangeOk = true
  let bad = ''
  for (let y = -200; y <= t.total + 400; y += 3) {
    const f = frameAt(t, y)
    const live = f.filter((s) => s.live).length
    if (live < 1 || live > 2) {
      liveOk = false
      bad ||= `y ${y}: ${live} live`
    }
    if (!f.every((s, i) => s.covered === (i + 1 < f.length ? f[i + 1].arrived : 0))) coveredOk = false
    if (!f.every((s) => [s.arrived, s.covered, s.progress].every((v) => v >= 0 && v <= 1))) rangeOk = false
    // Two live scenes are neighbours: the one arriving and the one it covers.
    const idx = f.map((s, i) => (s.live ? i : -1)).filter((i) => i >= 0)
    if (idx.length === 2 && idx[1] - idx[0] !== 1) {
      liveOk = false
      bad ||= `y ${y}: live ${idx.join()}`
    }
  }
  check(`${tag}: at any position one or two scenes are live, and two are neighbours`, liveOk, bad)
  check(`${tag}: covered is always the next scene’s arrived (0 for the last)`, coveredOk)
  check(`${tag}: arrived, covered and progress stay within 0 … 1`, rangeOk)

  // ── Steps at each threshold ────────────────────────────────────────────
  let stepsOk = true
  let stepBad = ''
  t.scenes.forEach((s, i) => {
    const body = s.end - s.bodyStart
    s.steps.forEach((th, k) => {
      const at = s.bodyStart + th * body
      const probe = (y: number, want: number, what: string) => {
        const got = frameAt(t, y)[i].step
        if (got !== want) {
          stepsOk = false
          stepBad ||= `${s.id} threshold ${th} ${what}: step ${got}, want ${want}`
        }
      }
      if (th > 0) probe(at - 1, k, 'just below')
      probe(at, k + 1, 'at')
      probe(at + 1, k + 1, 'just above')
    })
    if (s.steps.length) {
      const last = frameAt(t, s.end)[i]
      if (last.step !== s.steps.length) {
        stepsOk = false
        stepBad ||= `${s.id} at its end: step ${last.step}`
      }
    }
  })
  check(`${tag}: step is right just below, at and just above every threshold`, stepsOk, stepBad)
  check(`${tag}: a scene without steps is always step 0`, t.scenes.every((s, i) => s.steps.length > 0 || [0, t.total / 2, t.total].every((y) => frameAt(t, y)[i].step === 0)))

  // ── Clamping ───────────────────────────────────────────────────────────
  const below = frameAt(t, -5000)
  const top = frameAt(t, 0)
  check(`${tag}: below zero is the same as zero: only the first scene, progress 0`, JSON.stringify(below) === JSON.stringify(top) && below[0].live && below.filter((s) => s.live).length === 1 && below[0].progress === 0)
  const past = frameAt(t, t.total + 5000)
  const last = past[past.length - 1]
  check(`${tag}: past the end the last scene alone is live, arrived and settled at progress 1`, JSON.stringify(past) === JSON.stringify(frameAt(t, t.total)) && last.live && last.arrived === 1 && last.progress === 1 && past.filter((s) => s.live).length === 1)
  check(`${tag}: NaN is treated as 0`, JSON.stringify(frameAt(t, Number.NaN)) === JSON.stringify(top))

  // ── Settled positions ──────────────────────────────────────────────────
  let settleOk = true
  let settleBad = ''
  t.scenes.forEach((s, i) => {
    const y = settledAt(t, i)
    const f = frameAt(t, y)
    const me = f[i]
    const inBody = i === 0 ? y === 0 : y > s.bodyStart && y < s.end
    const wantStep = s.steps.length ? 1 : 0
    if (!inBody || me.arrived !== 1 || !me.live || me.covered !== 0 || me.step !== wantStep || f.filter((x) => x.live).length !== 1) {
      settleOk = false
      settleBad ||= `${s.id}: y ${y.toFixed(0)} arrived ${me.arrived} covered ${me.covered} step ${me.step}`
    }
  })
  check(`${tag}: every scene’s settled position is in its body, arrived, alone and just past its first step`, settleOk, settleBad)
  check(`${tag}: settledAt of an unknown index is 0`, settledAt(t, 99) === 0)
}

// ── Small pieces ─────────────────────────────────────────────────────────
check('ease is 1 − (1 − t)³, clamped', ease(0) === 0 && ease(1) === 1 && close(ease(0.5), 0.875) && ease(-1) === 0 && ease(2) === 1)
check('stepOf counts thresholds reached, the threshold itself included', stepOf([0, 0.36, 0.68], 0) === 1 && stepOf([0, 0.36, 0.68], 0.36) === 2 && stepOf([0, 0.36, 0.68], 0.3599) === 1 && stepOf([], 1) === 0)
check('ENTER is 0.7 of a screen', ENTER === 0.7)
check('a zero-height viewport does not divide by zero', frameAt(layoutTimeline(specs, 0), 0).every((s) => [s.arrived, s.covered, s.progress].every(Number.isFinite)))

console.log(failed === 0 ? `\nAll ${count} landing timeline checks passed.` : `\n${failed} of ${count} landing timeline checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
