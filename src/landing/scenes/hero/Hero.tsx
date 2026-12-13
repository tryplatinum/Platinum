// 1. Hero: the desk clears. "You do the counseling. We do the rest." is the
// page's one h1. Eight chore slips sit around the headline and lean with the
// pointer (useTilt). Scrolling pulls them one by one into the spark: each slip's
// path is pure CSS from its own place (--x/--y) and the spark's (--sx/--sy), in
// container units of the desk, so nothing is measured and nothing runs per
// frame. The counter's number is the only thing onScroll sets, and only when it
// changes. One slip is left: the conversation with the student.

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { OnSceneScroll } from '../../contract'
import { Jump, Scene } from '../../engine/Theater'
import { vars } from '../../parts/motion'
import { Spark } from '../../parts/Spark'
import { useTilt } from '../../parts/useTilt'
import { HERO, SCENES, SLIPS } from '../../story'
import './hero.css'

/** Where each slip starts its pull, in the scene's progress; it reaches the spark 0.2 later. */
const startOf = (i: number) => 0.04 + i * 0.07
/** A slip counts as taken a little before it has fully gone. */
const takenBy = (p: number) => SLIPS.filter((_, i) => p >= startOf(i) + 0.17).length

/**
 * On a phone the wide slips are left out and the other four sit in the desk
 * under the copy, in two staggered columns: their place there, in percent of
 * the desk. `slot` is their order among the slips a phone shows.
 */
const PHONE = [
  { x: 4, y: 3 },
  { x: 30, y: 28 },
  { x: 7, y: 53 },
  { x: 26, y: 78 },
]
const LAYOUT = SLIPS.map((s, i) => {
  const slot = s.wide ? -1 : SLIPS.slice(0, i).filter((o) => !o.wide).length
  const phone = PHONE[slot] ?? { x: 0, y: 0 }
  return {
    slip: s,
    className: s.wide ? 'slip wide' : `slip s${slot}`,
    style: vars({
      '--l': s.left,
      '--t': s.top,
      '--pl': phone.x,
      '--pt': phone.y,
      '--r': `${s.angle}deg`,
      '--d': s.depth,
      '--a': startOf(i).toFixed(2),
      // Each slip turns as it is pulled in, alternately one way and the other.
      '--spin': `${(i % 2 ? -1 : 1) * (140 + i * 14)}deg`,
    }),
  }
})

export default function Hero() {
  const inner = useRef<HTMLDivElement>(null)
  const section = useRef<HTMLElement | null>(null)
  const [taken, setTaken] = useState(0)

  // The Scene wrapper does not forward a ref: find the section once mounted, for the tilt.
  useLayoutEffect(() => {
    section.current = inner.current?.closest('section') ?? null
  }, [])
  useTilt(section)

  const last = useRef(0)
  const onScroll = useCallback<OnSceneScroll>((progress) => {
    const n = takenBy(progress)
    if (n === last.current) return
    last.current = n
    setTaken(n)
  }, [])

  return (
    <Scene {...SCENES.top} className="hero light" label={HERO.label} onScroll={onScroll}>
      <div className="hero-in" ref={inner} data-taken={taken}>
        <div className="grain" aria-hidden="true" />
        <div className="copy">
          <p className="kicker">{HERO.kicker}</p>
          <h1>
            <span className="l1">{HERO.lines[0]}</span> <span className="l2">{HERO.lines[1]}</span>{' '}
            <span className="l3">
              <em className="foil">{HERO.lines[2]}</em>
            </span>
          </h1>
          <p className="lede">{HERO.lede}</p>
          <div className="actions">
            <Jump to="reply" className="btn">
              {HERO.primary}
            </Jump>
            <Jump to="after" className="btn line">
              {HERO.secondary}
            </Jump>
          </div>
        </div>

        <div className="desk" aria-hidden="true">
          <div className="sink">
            {/* A ring that swells each time a slip is taken (keyed by the count). */}
            <i key={taken} className="gulp" />
            <Spark fill="#F9F8F6" />
          </div>
          <p className="sinkn">
            <span key={taken} className="n">
              {taken}
            </span>{' '}
            {HERO.counted}
          </p>
          {LAYOUT.map(({ slip, className, style }) => (
            <div key={slip.text} className={className} style={style}>
              <b>{slip.when}</b>
              {slip.text}
            </div>
          ))}
          <div className="paper left">
            <b>{HERO.leftLabel}</b>
            <span>{HERO.left}</span>
          </div>
        </div>

        <p className="sr">{HERO.sr}</p>
        <span className="cue" aria-hidden="true">
          <i />
          {HERO.cue}
        </span>
      </div>
    </Scene>
  )
}
