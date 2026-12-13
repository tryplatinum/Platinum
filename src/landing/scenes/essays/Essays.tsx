// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './essays.css'

export default function Essays() {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.essays} className="ess light" label="The essay workspace" onScroll={onScroll}>
      <StubCopy kicker="The essay workspace" title="It never writes" em="the essay." />
      {readout}
    </Scene>
  )
}
