// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import { Jump, Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { useReadout } from '../stub'
import './hero.css'

export default function Hero() {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.top} className="hero light" label="You do the counseling. We do the rest." onScroll={onScroll}>
      <div className="stub">
        <p className="kicker">For private college counselors and counseling firms</p>
        <h1>
          You do the counseling. <em>We do the rest.</em>
        </h1>
        <div className="row">
          <Jump to="reply" className="btn">
            Request early access
          </Jump>
          <Jump to="after" className="btn line">
            Watch a meeting end
          </Jump>
        </div>
      </div>
      {readout}
    </Scene>
  )
}
