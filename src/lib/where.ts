// Where the counselor is now, and a way to go somewhere else, for code that is
// not inside the router: the notifications (components/ui.tsx sits outside it)
// and the services that decide whether something is already on screen.
// Layout keeps this up to date.

export interface Where {
  pathname: string
  search: string
}

let at: Where = { pathname: '', search: '' }
let go: ((to: string) => void) | undefined

export function setWhere(where: Where, navigate: (to: string) => void): void {
  at = { pathname: where.pathname, search: where.search }
  go = navigate
}

export const whereNow = (): Where => at

/** Opens a page of the app. Before the app has drawn (or outside it) the browser does it. */
export function goTo(to: string): void {
  if (go) go(to)
  else if (typeof window !== 'undefined') window.location.assign(to)
}
