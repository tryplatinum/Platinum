// 6. Essays (porcelain): "It never writes the essay." The plan, the draft, the
// three notes the assistant gives the counselor (never a line on the draft),
// and a button that dodges a mouse three times and then refuses. The strike
// through "writes" is CSS on data-step; the entrance is CSS on --in.

import { useRef, useState, type PointerEvent } from 'react'
import { Scene } from '../../engine/Theater'
import { still, vars } from '../../parts/motion'
import { DRAFT, ESSAY_NOTES, ESSAYS, PLAN, SCENES } from '../../story'
import './essays.css'

export default function Essays() {
  const [marks, setMarks] = useState(() => PLAN.points.map((p) => p.on))
  const [notes, setNotes] = useState(() => ESSAY_NOTES.map(() => false))
  const [refused, setRefused] = useState(false)
  const [offset, setOffset] = useState({ dx: 0, dy: 0, dr: 0 })
  const dodges = useRef(0)

  const refuse = () => {
    setRefused(true)
    setOffset({ dx: 0, dy: 0, dr: 0 })
  }
  const away = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || refused) return
    if (still() || ++dodges.current > 3) return refuse()
    const a = Math.random() * Math.PI * 2
    setOffset({ dx: Math.round(Math.cos(a) * 120), dy: Math.round(-Math.abs(Math.sin(a)) * 90 - 20), dr: Math.round((Math.random() - 0.5) * 24) })
  }

  const done = marks.filter(Boolean).length
  const hot = new Set(ESSAY_NOTES.filter((_, i) => notes[i]).map((n) => n.sentence))
  const shown = ESSAY_NOTES.filter((_, i) => notes[i])
  const [before, struck, after] = ESSAYS.head
  return (
    <Scene {...SCENES.essays} className="ess light" label={ESSAYS.label}>
      <p className="kicker">{ESSAYS.kicker}</p>
      <h2>
        {before} <span className="strike">{struck}</span> <em>{after}</em>
      </h2>
      <p className="lede">{ESSAYS.lede}</p>
      <div className="room">
        <div className="paper plan">
          <h4>
            {ESSAYS.planHead} <i>{PLAN.essay}</i>
          </h4>
          <p className="goal">{PLAN.goal}</p>
          {PLAN.points.map((p, i) => (
            <button key={p.text} type="button" className="chk" aria-pressed={marks[i]} onClick={() => setMarks((m) => m.map((x, j) => (j === i ? !x : x)))}>
              <i aria-hidden="true" />
              <span>{p.text}</span>
            </button>
          ))}
          <div className="prog" aria-hidden="true">
            <i style={{ width: `${(done / PLAN.points.length) * 100}%` }} />
          </div>
          <span className="small" role="status">
            {ESSAYS.onThePage(done, PLAN.points.length)}
          </span>
        </div>
        <div className="paper doc">
          <div className="dochead">
            <b>{ESSAYS.docTitle}</b>
            <span>{ESSAYS.docMeta}</span>
          </div>
          <p className="essay">
            {DRAFT.map((s, i) => (
              <span key={s}>
                <span data-hot={hot.has(i) ? '' : undefined}>{s}</span>{' '}
              </span>
            ))}
          </p>
          <div className="tools pick" role="group" aria-label={ESSAYS.toolsLabel}>
            {ESSAY_NOTES.map((n, i) => (
              <button key={n.tool} type="button" className="btn sm" aria-pressed={notes[i]} onClick={() => setNotes((all) => all.map((x, j) => (j === i ? !x : x)))}>
                {n.tool}
              </button>
            ))}
            <button
              type="button"
              className="btn sm dodge"
              data-done={refused ? '' : undefined}
              aria-disabled={refused || undefined}
              aria-describedby="lt-dodge-say"
              style={vars({ '--dx': `${offset.dx}px`, '--dy': `${offset.dy}px`, '--dr': `${offset.dr}deg` })}
              onPointerEnter={away}
              onClick={refuse}
            >
              {ESSAYS.dodge}
            </button>
          </div>
          <span className="small" id="lt-dodge-say" role="status">
            {refused ? ESSAYS.refused : ''}
          </span>
        </div>
        <div className="margin">
          {/* Announces only a note that was added; a removed note says nothing. The hint is outside it, so it is not announced when the last note goes. */}
          <div className="notes" aria-live="polite" aria-atomic="false" aria-relevant="additions">
            {shown.map((n) => (
              <p key={n.tool} className="mnote">
                <b>{n.head}</b>
                {n.text}
              </p>
            ))}
          </div>
          {shown.length ? null : (
            <p className="mnote ghost">
              <b>{ESSAYS.ghostHead}</b>
              {ESSAYS.ghost}
            </p>
          )}
        </div>
      </div>
    </Scene>
  )
}
