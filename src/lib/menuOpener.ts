// What opened each menu. A dialog opened from a menu item gives the focus back to the
// button that opened the menu when it closes: by then the item is gone, and the menu
// may already have closed, leaving the focus nowhere for a moment.

const openers = new WeakMap<Element, Element>()
let lastClosed: { opener: Element; at: number } | undefined

/** Called by a menu while it is open. */
export function rememberMenuOpener(menu: Element, opener: Element | null): void {
  if (opener) openers.set(menu, opener)
}

/** Called by a menu as it closes. */
export function menuClosed(opener: Element | null): void {
  lastClosed = opener ? { opener, at: Date.now() } : undefined
}

/**
 * What should get the focus back for `active`: the menu's opener when `active` is inside a
 * menu, or when nothing has the focus because a menu closed a moment ago.
 */
export function focusOwner(active: Element | null, now = Date.now()): Element | null {
  const menu = active?.closest('[role="menu"]')
  if (menu && openers.get(menu)) return openers.get(menu)!
  const nowhere = !active || (typeof document !== 'undefined' && (active === document.body || active === document.documentElement))
  if (nowhere && lastClosed && now - lastClosed.at < 1000 && lastClosed.opener.isConnected) return lastClosed.opener
  return active
}
