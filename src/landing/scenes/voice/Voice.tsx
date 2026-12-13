// 5. Voice (silver): "It sounds like you." Any AI against Yours; the draft's
// text scrambles to the other voice; the four habits light one after another
// when "Yours" shows. Arriving at step 1 turns the card to "Yours" by itself
// unless the visitor has chosen by hand. The entrance (headline, habits, card)
// is CSS on --in, transform only.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Scene } from '../../engine/Theater'
import { still, vars } from '../../parts/motion'
import { Pick } from '../../parts/Pick'
import { scramble } from '../../parts/scramble'
import { HABITS, SCENES, SCRAMBLE, VOICE, VOICES } from '../../story'
import './voice.css'

export default function Voice() {
  const [v, setV] = useState(0)
  const chosen = useRef(false)
  // What a screen reader hears: only a voice the visitor picked by hand. The scroll turns the card by itself, and
  // announcing that would re-read the whole draft each time the page is scrolled across the step.
  const [said, setSaid] = useState('')
  const text = useRef<HTMLSpanElement>(null)
  const shown = useRef(v)

  // The scroll turns the card by itself, until the visitor chooses.
  const onScroll = useCallback((_progress: number, step: number) => {
    if (!chosen.current) setV(step >= 1 ? 1 : 0)
  }, [])

  // A change of voice scrambles the draft's text to the other one (not with reduced motion).
  useEffect(() => {
    if (shown.current === v) return
    shown.current = v
    if (still() || !text.current) return
    return scramble([text.current], SCRAMBLE.en, 700)
  }, [v])

  const pick = (id: number) => {
    chosen.current = true
    setV(id)
    setSaid(VOICES[id].text)
  }

  const voice = VOICES[v]
  return (
    <Scene {...SCENES.voice} className="voice light" label={VOICE.label} onScroll={onScroll}>
      <div className="in">
        <div>
          <p className="kicker">{VOICE.kicker}</p>
          <h2>
            {VOICE.head} <em>{VOICE.tail}</em>
          </h2>
        </div>
        <div className="vrow">
          <ul className="traits" role="list">
            {HABITS.map((h, i) => (
              <li key={h} data-on={v === 1 ? '' : undefined} style={vars({ '--i': i })}>
                {h}
              </li>
            ))}
          </ul>
          <div className="paper vcard">
            <div className="head">
              <b>{voice.to}</b>
              <Pick className="voices" label={VOICE.pickLabel} options={VOICES.map((o, i) => ({ id: i, label: o.label }))} value={v} onPick={pick} />
            </div>
            <p className="vtext">
              <span key={v} ref={text} data-t={voice.text} aria-hidden="true">
                {voice.text}
              </span>
              <span className="sr">{voice.text}</span>
              <span className="sr" role="status">
                {said}
              </span>
            </p>
          </div>
        </div>
      </div>
    </Scene>
  )
}
