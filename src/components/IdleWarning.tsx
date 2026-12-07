// The warning a minute before automatic sign-out: a float at the top of the
// page with the seconds left and "Stay signed in". The watcher in
// services/idle.ts decides when it shows; any key press, pointer move, scroll
// or touch puts it away. It takes no focus and listens to nothing itself, so
// showing it is never counted as activity.

import { createPortal } from 'react-dom'
import { useIdle, type IdleWarning as Warning } from '../services/idle'
import { Button } from './ui'

/** A length of time as the warning says it: seconds under a minute, then minutes, then hours, then days. */
function span(minutes: number): string {
  if (minutes < 1) {
    const seconds = Math.max(1, Math.round(minutes * 60))
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
  }
  if (minutes < 120) {
    const whole = Math.round(minutes)
    return `${whole} ${whole === 1 ? 'minute' : 'minutes'}`
  }
  if (minutes < 2 * 24 * 60) {
    // To the half hour: 2½ hours of no activity is one of the firm's choices.
    const halves = Math.round(minutes / 30)
    return `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''} hours`
  }
  return `${Math.round(minutes / (24 * 60))} days`
}

/** Why it is happening, under the countdown: from the limits the watcher is counting with. */
export function because(warning: Pick<Warning, 'limit' | 'limits'>): string {
  // The warning shows one minute before the limit.
  return warning.limit === 'idle' ? `No activity for ${span(warning.limits.idleMinutes - 1)}.` : `Signed in for ${span(warning.limits.sessionHours * 60)}.`
}

/** The browser's own popover box taken away: the warning inside places itself, as before. */
const TOP_LAYER = { inset: 'auto', margin: 0, padding: 0, border: 0, width: 0, height: 0, overflow: 'visible', background: 'transparent' } as const

/** Puts the holder in the top layer once it is on the page. */
function showOnTop(holder: HTMLDivElement | null): void {
  if (holder?.isConnected && typeof holder.showPopover === 'function' && !holder.matches(':popover-open')) holder.showPopover()
}

/**
 * The window (Modal) open over the page, if any. An open window makes
 * everything outside it inert, so the warning goes inside it, where "Stay
 * signed in" can still be pressed; a press on the window's backdrop would
 * close the window instead. Looked at on every render: the countdown draws again each second.
 */
function openWindow(): HTMLDialogElement | undefined {
  if (typeof document === 'undefined') return undefined
  const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => {
    try {
      return d.matches(':modal')
    } catch {
      return false
    }
  })
  return open.at(-1)
}

/** The warning, a minute before. Any key or pointer movement is activity and puts it away. */
export function IdleWarning() {
  const warning = useIdle((s) => s.warning)
  const stay = useIdle((s) => s.stay)
  if (!warning) return null
  const left = warning.secondsLeft
  const host = openWindow()
  const shown = (
    // A holder in the browser's top layer, shown when the warning appears: so it is seen above a window (Modal) already open and its dimmed backdrop.
    // It has no look of its own and takes no focus (a manual popover). With a window open it is inside that window (openWindow).
    <div popover="manual" ref={showOnTop} style={TOP_LAYER}>
      <div role="alertdialog" aria-label="Signing out soon" className="float-page fixed left-1/2 top-6 z-[150] flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 p-4 pl-6 shadow-float">
        <div className="min-w-0 flex-1">
          <p className="text-row">Signing you out in {left} seconds</p>
          <p className="text-caption text-muted">{because(warning)} What you typed stays on the page.</p>
          {/* Read out every ten seconds rather than every second, without taking the focus from the page. */}
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            Signing you out in {left > 10 ? Math.ceil(left / 10) * 10 : left} seconds
          </p>
        </div>
        <Button variant="primary" onClick={stay}>
          Stay signed in
        </Button>
      </div>
    </div>
  )
  return host ? createPortal(shown, host) : shown
}
