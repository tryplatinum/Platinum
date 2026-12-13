// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import type { FirmSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './firm.css'

export default function Firm({ sent, channel }: FirmSceneProps) {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.firm} className="firm dark" label="For the owner of a counseling firm" onScroll={onScroll}>
      <StubCopy kicker="For the firm’s owner" title="Grow the firm." em="Keep the standard.">
        <p className="small">{sent ? `Record: the parent update went out by ${channel}.` : 'Record: nothing sent yet.'}</p>
      </StubCopy>
      {readout}
    </Scene>
  )
}
