// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './voice.css'

export default function Voice() {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.voice} className="voice light" label="The assistant learns how you work" onScroll={onScroll}>
      <StubCopy kicker="Not a generic chatbot" title="It sounds" em="like you." />
      {readout}
    </Scene>
  )
}
