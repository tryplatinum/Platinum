// A workspace left open past midnight moves to the new day.
//
// Pages work out "today" while they draw: the date at the top of Today, how late
// a task is, what is due tomorrow, which meetings are today. Nothing changes in
// the firm's data at midnight, so without this a page kept showing yesterday
// until something else was saved. At the next local midnight, and when the tab
// comes back after the day changed, the store's data is handed out again
// unchanged, so every page draws once more with the new date. Nothing is saved
// or sent by it.

import { todayISO, untilNextDay } from '../lib/dates'
import { useStore } from '../store/store'

/** Draw every page again, with the data as it is. */
export function redrawForNewDay(): void {
  useStore.setState((s) => ({ data: { ...s.data } }))
}

/** Started once by the signed-in layout; returns the stop. */
export function watchDayChange(): () => void {
  let day = todayISO()
  let timer: number | undefined
  const check = () => {
    const now = todayISO()
    if (now !== day) {
      day = now
      redrawForNewDay()
    }
  }
  const arm = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      check()
      arm()
    }, untilNextDay())
  }
  // A laptop that slept through midnight does not fire the timer on time: look again when the tab is seen.
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    check()
    arm()
  }
  arm()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  return () => {
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}
