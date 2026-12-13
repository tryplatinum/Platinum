// A stand-in body for a scene, until the scene's own worker replaces it: the
// kicker, the headline and a small readout of what the engine gives the scene
// (--in, --out, --p as bars drawn by CSS; progress and step as text from
// onScroll). Delete the import from a scene once its real body is in.

import { useCallback, useRef, type ReactNode } from 'react'
import type { OnSceneScroll } from '../contract'
import './stub.css'

export function useReadout(): { onScroll: OnSceneScroll; readout: ReactNode } {
  const text = useRef<HTMLSpanElement>(null)
  // Writes the text straight into the element: no React state per frame.
  const onScroll = useCallback<OnSceneScroll>((progress, step) => {
    if (text.current) text.current.textContent = `p ${progress.toFixed(2)} · step ${step}`
  }, [])
  const readout = (
    <p className="readout" aria-hidden="true">
      <span ref={text}>p 0.00 · step 0</span>
      <i className="m in" />
      <i className="m out" />
      <i className="m p" />
    </p>
  )
  return { onScroll, readout }
}

export function StubCopy({ kicker, title, em, children }: { kicker: string; title: string; em: string; children?: ReactNode }) {
  return (
    <div className="stub">
      <p className="kicker">{kicker}</p>
      <h2>
        {title} <em>{em}</em>
      </h2>
      {children}
    </div>
  )
}
