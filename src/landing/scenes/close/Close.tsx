// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import type { CloseSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './close.css'

export default function Close({ sent }: CloseSceneProps) {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.reply} className="close light" label="Request early access" onScroll={onScroll}>
      <StubCopy kicker="Early access" title="Your" em="turn.">
        <p className="small" role="status">
          {sent ? 'P.S. Emily’s update went out.' : 'P.S. Emily’s update is still waiting for your click.'}
        </p>
        <form className="row" onSubmit={(e) => e.preventDefault()} noValidate>
          <label>
            Work email <input name="email" type="email" autoComplete="email" />
          </label>
          <button className="btn" type="submit">
            Request early access
          </button>
        </form>
      </StubCopy>
      {readout}
    </Scene>
  )
}
