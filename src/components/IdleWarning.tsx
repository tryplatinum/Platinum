// The warning a minute before automatic sign-out: a float at the top of the
// page with the seconds left and "Stay signed in". The watcher in
// services/idle.ts decides when it shows; any key press, pointer move, scroll
// or touch puts it away. It takes no focus and listens to nothing itself, so
// showing it is never counted as activity.

import { useStore } from '../store/store'
import { limitsFor, useIdle, type IdleLimit, type SignedIn } from '../services/idle'
import { Button } from './ui'

/** A length of time as the warning says it: minutes, then hours, then days. */
function span(minutes: number): string {
  if (minutes < 120) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  if (minutes < 2 * 24 * 60) return `${Math.round(minutes / 60)} hours`
  return `${Math.round(minutes / (24 * 60))} days`
}

/** Why it is happening, under the countdown. */
function because(limit: IdleLimit, who: SignedIn): string {
  const limits = limitsFor(who)
  // The warning shows one minute before the limit.
  return limit === 'idle' ? `No activity for ${span(limits.idleMinutes - 1)}.` : `Signed in for ${span(limits.sessionHours * 60)}.`
}

/** The warning, a minute before. Any key or pointer movement is activity and puts it away. */
export function IdleWarning() {
  const warning = useIdle((s) => s.warning)
  const stay = useIdle((s) => s.stay)
  const who = useStore((s): SignedIn => (s.account.status === 'student' ? 'student' : 'member'))
  if (!warning) return null
  const left = warning.secondsLeft
  return (
    <div role="alertdialog" aria-label="Signing out soon" className="float-page fixed left-1/2 top-6 z-[150] flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 p-4 pl-6 shadow-float">
      <div className="min-w-0 flex-1">
        <p className="text-row">Signing you out in {left} seconds</p>
        <p className="text-caption text-muted">{because(warning.limit, who)} What you typed stays on the page.</p>
        {/* Read out every ten seconds rather than every second, without taking the focus from the page. */}
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          Signing you out in {left > 10 ? Math.ceil(left / 10) * 10 : left} seconds
        </p>
      </div>
      <Button variant="primary" onClick={stay}>
        Stay signed in
      </Button>
    </div>
  )
}
