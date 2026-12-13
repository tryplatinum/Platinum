// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './caseload.css'

export default function Caseload() {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.caseload} className="load dark" label="A growing caseload, and the assistant that works across it" onScroll={onScroll}>
      <StubCopy kicker="Your caseload" title="More students." em="Nobody slips." />
      {readout}
    </Scene>
  )
}
