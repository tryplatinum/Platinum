// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import type { Channel, SendSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { Pick } from '../../parts/Pick'
import { StubCopy, useReadout } from '../stub'
import './send.css'

const CHANNELS: { id: Channel; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'text', label: 'Text' },
]

export default function Send({ send }: SendSceneProps) {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.send} className="gate dark" label="Approving the parent update" onScroll={onScroll}>
      <StubCopy kicker="4:34 PM" title="One click." em="It’s sent.">
        <div className="row">
          <Pick label="Send by" options={CHANNELS} value={send.channel} onPick={send.setChannel} />
          {send.state === 'holding' ? (
            <button type="button" className="btn line" onClick={send.undo}>
              Undo ({send.left})
            </button>
          ) : (
            <button type="button" className="btn" onClick={send.approve}>
              {send.state === 'sent' ? 'Sent. Send again' : 'Send'}
            </button>
          )}
          <span className="small" role="status">
            {send.state}
          </span>
        </div>
      </StubCopy>
      {readout}
    </Scene>
  )
}
