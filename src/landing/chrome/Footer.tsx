// The footer follows `main` in ordinary flow.

import { CHROME, FOOTER } from '../story'
import './chrome.css'

export function Footer() {
  return (
    <footer className="foot">
      <span>{FOOTER}</span>
      <span>
        <a href="/privacy">{CHROME.privacy}</a> · <a href="/terms">{CHROME.terms}</a>
      </span>
    </footer>
  )
}
