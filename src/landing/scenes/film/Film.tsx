// STUB: the engine's stand-in for this scene. Its worker replaces the body; the
// import path and the default export are the contract.

import { Scene } from '../../engine/Theater'
import { SCENES } from '../../story'
import { StubCopy, useReadout } from '../stub'
import './film.css'

export default function Film() {
  const { onScroll, readout } = useReadout()
  return (
    <Scene {...SCENES.after} className="film dark" label="One page of meeting notes becomes the recap, the tasks and the parent update" onScroll={onScroll}>
      <StubCopy kicker="4:31 PM · your notes, or the recording" title="The meeting ends." em="So does the paperwork." />
      {readout}
    </Scene>
  )
}
