// Scene 3, "Send": one click, ten seconds with Undo, then sent. The hold itself
// lives in Landing.tsx (Firm and Close follow it); this scene only draws it.

import type { Channel, SendSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { Pick } from '../../parts/Pick'
import { seeded, still, vars } from '../../parts/motion'
import { SCENES, SEND, UNDO_SECONDS } from '../../story'
import './send.css'

const CHANNELS: { id: Channel; label: string }[] = SEND.channels.map((c) => ({ id: c.id, label: c.label }))

/** The burst of sparks when it is sent, worked out once. */
const SPARKS = (() => {
  const r = seeded(11)
  return Array.from({ length: 34 }, () => {
    const a = r() * Math.PI * 2
    const d = 160 + r() * 520
    return { tx: Math.round(Math.cos(a) * d), ty: Math.round(Math.sin(a) * d), z: Math.round(10 + r() * 34), delay: (r() * 0.25).toFixed(2) }
  })
})()

export default function Send({ send }: SendSceneProps) {
  const { state, channel } = send
  const sent = state === 'sent'
  const head = SEND.heads[state]
  const tail = state === 'sent' ? SEND.heads.sent.tail[channel] : SEND.heads[state].tail
  const pick = (next: Channel) => {
    send.setChannel(next)
    if (sent) send.undo()
  }
  return (
    <Scene {...SCENES.send} className="gate dark" label={SEND.label}>
      <div className="g" data-g={state} style={vars({ '--hold': `${UNDO_SECONDS}s` })}>
        <div className="porc" aria-hidden="true" />
        <div className="gnum" aria-hidden="true">
          <span>{send.left}</span>
        </div>
        <div className="burst" aria-hidden="true">
          {sent &&
            !still() &&
            SPARKS.map((s, i) => <i key={i} style={vars({ '--tx': `${s.tx}px`, '--ty': `${s.ty}px`, '--z': `${s.z}px`, animationDelay: `${s.delay}s` })} />)}
        </div>
        <div className="in">
          <p className="kicker">{SEND.kicker}</p>
          <h2>
            {head.head} <em>{tail}</em>
          </h2>
          <Pick className="chan" label={SEND.channelLabel} options={CHANNELS} value={channel} onPick={pick} />
          <div className="grow">
            <div className={`paper gsheet${channel === 'text' ? ' txt' : ''}`}>
              <b>{SEND.sheetTo[channel]}</b>
              <p lang={SEND.previewLang}>{SEND.preview}</p>
            </div>
            <button type="button" className="gbtn" onClick={state === 'draft' ? send.approve : send.undo}>
              <svg viewBox="0 0 36 36" aria-hidden="true" focusable="false">
                <circle className="t" cx="18" cy="18" r="15.915" />
                <circle className="r" cx="18" cy="18" r="15.915" pathLength={100} />
              </svg>
              <span>{SEND.buttons[state]}</span>
            </button>
          </div>
          {/* Said once a change, never once a second. */}
          <p className="gsay" role="status">
            {SEND.says[state]}
          </p>
        </div>
      </div>
    </Scene>
  )
}
