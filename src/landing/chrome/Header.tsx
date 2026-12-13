// The page's own chrome outside the theater: the skip link, the progress bar
// and the fixed header pill. None of it animates with scroll; the engine writes
// only the bar's transform, through the ref the page passes in.

import type { Ref } from 'react'
import { LOGO_FULL, PRODUCT_NAME } from '../../brand'
import { Jump } from '../engine/Theater'
import { ANCHORS, CHROME } from '../story'
import './chrome.css'

/** The first thing a keyboard reaches; visible only while it has focus. */
export function SkipLink() {
  return (
    <Jump to="reply" className="lt-skip">
      {CHROME.skip}
    </Jump>
  )
}

/** The reading progress: fixed, decorative. The engine sets only its `transform`. */
export function ProgressBar({ barRef }: { barRef: Ref<HTMLDivElement> }) {
  return <div className="bar" ref={barRef} aria-hidden="true" />
}

export function Header() {
  return (
    <header className="top">
      <Jump to="top" className="logo">
        <img src={LOGO_FULL.src} srcSet={`${LOGO_FULL.src} 240w, ${LOGO_FULL.src2x} 480w`} sizes="116px" width={116} height={30} alt={`${PRODUCT_NAME}, ${CHROME.logoSuffix}`} />
      </Jump>
      <nav aria-label={CHROME.navLabel}>
        {ANCHORS.map((a) => (
          <Jump key={a.id} to={a.id} className="n">
            {a.label}
          </Jump>
        ))}
        <a className="n signin" href="/signin">
          {CHROME.signIn}
        </a>
        <Jump to="reply" className="btn">
          {CHROME.earlyAccess}
        </Jump>
      </nav>
    </header>
  )
}
