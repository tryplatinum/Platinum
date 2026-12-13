// The footer follows `main` in ordinary flow.

import { FOOTER } from '../story'
import './chrome.css'

export function Footer() {
  return (
    <footer className="foot">
      <span>{FOOTER}</span>
      <span>
        <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a>
      </span>
    </footer>
  )
}
