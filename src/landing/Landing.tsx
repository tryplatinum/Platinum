// The landing page: "You do the counseling. We do the rest."
//
// Built from design/reference/landing/index.html. Eight scenes, each in its own
// folder under scenes/, are stacked in one pinned theater (engine/Theater.tsx):
// the browser pins, the script only decorates. The header, the skip link and
// the progress bar sit outside main; the footer follows main in ordinary flow.
//
// This file, story.ts and everything under src/landing/ import nothing from the
// workspace except ../brand: no store, no Supabase client, no router. It is its
// own chunk. No model call, no network request, no analytics, no cookie.
//
// Shared state lives here: the Send scene's hold and channel, because Firm and
// Close show whether Send was pressed, and how.

import { useEffect, useMemo, useRef, useState } from 'react'
import { LOGO_FULL, PRODUCT_NAME } from '../brand'
import type { Channel, SendState } from './contract'
import { EngineProvider, Jump, Theater } from './engine/Theater'
import { SPARK_PATH } from './parts/Spark'
import { useCursor } from './parts/useCursor'
import { useHold } from './parts/useHold'
import Hero from './scenes/hero/Hero'
import Film from './scenes/film/Film'
import Send from './scenes/send/Send'
import Caseload from './scenes/caseload/Caseload'
import Voice from './scenes/voice/Voice'
import Essays from './scenes/essays/Essays'
import Firm from './scenes/firm/Firm'
import Close from './scenes/close/Close'

import '@fontsource-variable/newsreader/opsz.css'
import '@fontsource-variable/newsreader/opsz-italic.css'
import './parts/parts.css'
import './engine/engine.css'
import './page.css'

export default function Landing() {
  const bar = useRef<HTMLDivElement>(null)
  const spark = useRef<HTMLDivElement>(null)
  const hold = useHold()
  const [channel, setChannel] = useState<Channel>('email')
  const { state, left, approve, undo } = hold
  const send = useMemo<SendState>(() => ({ state, left, approve, undo, channel, setChannel }), [state, left, approve, undo, channel])
  const sent = state === 'sent'
  useCursor(spark)

  useEffect(() => {
    const before = document.title
    document.title = `${PRODUCT_NAME}: a workspace for private college counselors`
    return () => {
      document.title = before
    }
  }, [])

  return (
    <div className="lt">
      <EngineProvider>
        <Jump to="reply" className="lt-skip">
          Skip to early access
        </Jump>
        <div className="bar" ref={bar} aria-hidden="true" />
        <header className="top">
          <Jump to="top" className="logo">
            <img src={LOGO_FULL.src} srcSet={`${LOGO_FULL.src} 240w, ${LOGO_FULL.src2x} 480w`} sizes="116px" width={116} height={30} alt={`${PRODUCT_NAME}, back to top`} />
          </Jump>
          <nav aria-label="On this page">
            <Jump to="after" className="n">
              After the meeting
            </Jump>
            <Jump to="caseload" className="n">
              Your caseload
            </Jump>
            <Jump to="essays" className="n">
              Essays
            </Jump>
            <Jump to="firm" className="n">
              For firms
            </Jump>
            <a className="n signin" href="/signin">
              Sign in
            </a>
            <Jump to="reply" className="btn">
              Early access
            </Jump>
          </nav>
        </header>

        <Theater bar={bar}>
          <Hero />
          <Film />
          <Send send={send} />
          <Caseload />
          <Voice />
          <Essays />
          <Firm sent={sent} channel={channel} />
          <Close sent={sent} />
        </Theater>

        <footer className="foot">
          <span>Platinum is a product in development. Everyone shown on this page is invented.</span>
          <span>
            <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a>
          </span>
        </footer>
        <div className="cur" ref={spark} aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d={SPARK_PATH} fill="#F9F8F6" />
          </svg>
        </div>
      </EngineProvider>
    </div>
  )
}
