// 4. The caseload, then the assistant, in one room. One step at 0.52.
//
// Beat one (step 0): "More students. Nobody slips." Names arrive around the
// screen as the count runs from 12 to 36 over the first part of the scene,
// while today's briefing stays three lines. Clicking a line marks its student
// in the field (one at a time).
//
// Beat two (step 1), the same students: "Hand it the busywork." The query bar
// types the chore, the students it touches light up with their tags, the count
// runs, "Approve all 7" turns the drafts into approved reminders, and the
// student's own page shows the task to tick. The first arrival at step 1 starts
// the first chore by itself, once.
//
// Which beat shows is CSS on the engine's data-step, so a fast scroll lands on
// a whole beat. onScroll sets state only when the count or the step changes.
// Results are announced once per change, never per tick of a timer.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnSceneScroll } from '../../contract'
import { Scene, useReducedMotion } from '../../engine/Theater'
import { clamp, seeded, vars } from '../../parts/motion'
import { Pick } from '../../parts/Pick'
import { Spark } from '../../parts/Spark'
import { ASSISTANT, BRIEFING, CASELOAD_FROM, CASELOAD_TO, CHORES, NAMES, SCENES } from '../../story'
import './caseload.css'

/** The count reaches every student by this much of the scene's progress. */
const FILLED_BY = 0.36
const countAt = (p: number) => CASELOAD_FROM + Math.round(clamp(p / FILLED_BY) * (CASELOAD_TO - CASELOAD_FROM))

/** Each name's place on a laptop: alternately in a left and a right column at the screen's edges. */
const FIELD = (() => {
  const r = seeded(7)
  return NAMES.map((name, i) => {
    const side = r() * 7
    const t = 14 + Math.floor(i / 2) * 4.55 + r() * 1.2
    return { name, left: i % 2 === 0, style: vars({ '--e': `${(1 + side).toFixed(1)}vw`, '--t': `${t.toFixed(1)}%` }) }
  })
})()

/** The students today's briefing is about. */
const BRIEFED = new Set(BRIEFING.lines.map((l) => l.name))

export default function Caseload() {
  const reduce = useReducedMotion()
  const [here, setHere] = useState(CASELOAD_FROM)
  const [flagged, setFlagged] = useState<number | null>(null)

  // Beat two: the chore handed over, and how far its demo has got.
  const [job, setJob] = useState<number | null>(null)
  const [run, setRun] = useState(0)
  const [typed, setTyped] = useState(0)
  const [shown, setShown] = useState(0)
  const [acted, setActed] = useState(false)
  const [ticked, setTicked] = useState(false)
  const tick = useRef<HTMLButtonElement>(null)
  const focusTick = useRef(false)

  const hand = useCallback((i: number) => {
    setJob(i)
    setRun((n) => n + 1)
    setTyped(0)
    setShown(0)
    setActed(false)
    setTicked(false)
  }, [])

  const seen = useRef({ here: CASELOAD_FROM, started: false })
  const onScroll = useCallback<OnSceneScroll>(
    (progress, step) => {
      const n = countAt(progress)
      if (n !== seen.current.here) {
        seen.current.here = n
        setHere(n)
      }
      if (step >= 1 && !seen.current.started) {
        seen.current.started = true
        hand(0)
      }
    },
    [hand],
  )

  // Types the request, then lights the students one by one. Not with reduced motion: then it is all there at once.
  useEffect(() => {
    if (job === null || reduce) return
    const chore = CHORES[job]
    let n = 0
    let lighting: ReturnType<typeof setInterval> | undefined
    const typing = setInterval(() => {
      n += 2
      setTyped(n)
      if (n >= chore.ask.length) {
        clearInterval(typing)
        let k = 0
        lighting = setInterval(() => {
          k += 1
          setShown(k)
          if (k >= chore.touches.length) clearInterval(lighting)
        }, 240)
      }
    }, 22)
    return () => {
      clearInterval(typing)
      clearInterval(lighting)
    }
  }, [job, run, reduce])

  // After "Approve all" the button is gone: focus moves on to the student's task.
  useEffect(() => {
    if (acted && focusTick.current) {
      focusTick.current = false
      tick.current?.focus({ preventScroll: true })
    }
  }, [acted])

  const chore = job === null ? null : CHORES[job]
  const typedNow = chore ? (reduce ? chore.ask.length : Math.min(typed, chore.ask.length)) : 0
  const shownNow = chore ? (reduce ? chore.touches.length : shown) : 0
  const lit = chore ? chore.touches.slice(0, shownNow) : []
  const count = lit.reduce((sum, t) => sum + (t.count ?? 1), 0)
  const done = Boolean(chore && shownNow >= chore.touches.length)
  const approved = Boolean(acted && chore?.act)
  const label = chore ? (approved && chore.act ? chore.act.after : chore.counted) : CHORES[0].counted
  const said = chore && done ? (approved ? `${count} ${label}.` : `${count} ${label}: ${chore.touches.map((t) => `${NAMES[t.name]}, ${t.tag}`).join('; ')}.`) : ''

  return (
    <Scene {...SCENES.caseload} className="load dark" label={BRIEFING.label} onScroll={onScroll}>
      <div className="load-in" data-typing={chore && typedNow < chore.ask.length ? '' : undefined}>
        <div className="bign" aria-hidden="true">
          <span>{here}</span>
        </div>

        <div className="field" aria-hidden="true">
          {FIELD.map((f, i) => {
            const touch = lit.find((t) => t.name === i)
            const flag = flagged === null ? BRIEFED.has(i) : flagged === i
            return (
              <span key={f.name} className={f.left ? 'l' : 'r'} style={f.style} data-here={i < here ? '' : undefined} data-flag={flag ? '' : undefined} data-pick={flagged === i ? '' : undefined} data-on={touch ? '' : undefined} data-ok={touch && approved ? '' : undefined}>
                {f.name}
                <small>{touch?.tag}</small>
              </span>
            )
          })}
        </div>

        <div className="stage">
          <div className="beat b1" data-beat="0">
            <div className="in">
              <p className="kicker">{BRIEFING.kicker}</p>
              <h2>
                {BRIEFING.head} <em>{BRIEFING.tail}</em>
              </h2>
              <div className="paper brief">
                <div className="head">
                  <h3>{BRIEFING.title}</h3>
                  <span>{BRIEFING.written}</span>
                </div>
                <ul>
                  {BRIEFING.lines.map((line) => (
                    <li key={line.name}>
                      <button type="button" aria-pressed={flagged === line.name} onClick={() => setFlagged((f) => (f === line.name ? null : line.name))}>
                        <i aria-hidden="true" />
                        <span>{line.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="foot">
                  <span>{BRIEFING.hint}</span>
                  <span>{BRIEFING.source}</span>
                </div>
              </div>
              <p className="tag">
                <b>{here}</b> {BRIEFING.tag}
              </p>
            </div>
          </div>

          <div className="beat b2" data-beat="1">
            <div className="in">
              <p className="kicker">{ASSISTANT.kicker}</p>
              <h2>
                {ASSISTANT.head} <em>{ASSISTANT.tail}</em>
              </h2>
              <div className="qbar" aria-hidden="true">
                <Spark />
                <span>{chore ? chore.ask.slice(0, typedNow) : CHORES[0].ask}</span>
              </div>
              <Pick className="chores" label={ASSISTANT.choresLabel} options={CHORES.map((c, i) => ({ id: i, label: c.ask }))} value={job} onPick={hand} />
              <div className="result" data-acted={approved ? '' : undefined}>
                <div className="count" aria-hidden="true" data-wait={count ? undefined : ''}>
                  <b key={`${run}-${count}`}>{count}</b>
                  <span>{label}</span>
                </div>
                {done && chore?.act && !acted && (
                  <button
                    type="button"
                    className="btn approve"
                    onClick={() => {
                      focusTick.current = true
                      setActed(true)
                    }}
                  >
                    {chore.act.label}
                  </button>
                )}
                {approved && (
                  <div className="phone">
                    <b>{ASSISTANT.phone.hello}</b>
                    <p className="bub">{ASSISTANT.phone.message}</p>
                    <button type="button" ref={tick} className="chk" aria-pressed={ticked} onClick={() => setTicked((t) => !t)}>
                      <i aria-hidden="true">
                        <svg viewBox="0 0 16 16">
                          <path d="M3.5 8.5l3 3 6-7" />
                        </svg>
                      </i>
                      <span>{ASSISTANT.phone.task}</span>
                    </button>
                    <p className="say" role="status">
                      {ticked ? ASSISTANT.phone.after : ASSISTANT.phone.before}
                    </p>
                  </div>
                )}
              </div>
              <p className="sr" role="status">
                {said}
              </p>
            </div>
          </div>
        </div>
      </div>
    </Scene>
  )
}
