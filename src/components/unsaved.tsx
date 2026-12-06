// Asking before typed work is lost.
//
// `useAskBeforeClose` wraps a window's `onClose`: with nothing changed it
// closes at once, otherwise it asks with the app's own confirm dialog. Every
// way out of a Modal (Escape, the X, a press outside, Cancel) goes through the
// one `onClose`, so wrapping it covers them all.
//
// `useLeaveGuard` is for a page: it asks before a link or a button inside the
// app goes somewhere else, and lets the browser ask before a reload or a
// closed tab. The app uses the plain BrowserRouter, which has no blocker of its
// own, so this holds the router's push and replace while the page is unsaved.
// The browser's own Back button is not held: it cannot be, short of rewriting
// history.

import { useCallback, useContext, useEffect, useRef } from 'react'
import { UNSAFE_NavigationContext as NavigationContext, useLocation } from 'react-router-dom'
import { useConfirm, type ConfirmRequest } from './ui'

export const DISCARD_TYPED: ConfirmRequest = { title: 'Discard what you typed?', body: 'It has not been saved. Closing now loses it.', action: 'Discard' }

// ── Typed work, for automatic sign-out ──────────────────────────────────────
//
// Every window and page that asks before losing typed work counts here while
// it has some. Automatic sign-out (services/idle.ts) waits for the count to
// reach zero, up to 5 seconds, so a save already on its way can finish. The
// page stays under the sign-in cover in any case, with what was typed.

let unsavedHeld = 0
let unsavedWaiters: (() => void)[] = []

/** Counts typed work that is not saved yet; returns the release. Used by the hooks below. */
export function holdUnsaved(): () => void {
  unsavedHeld++
  let released = false
  return () => {
    if (released) return
    released = true
    unsavedHeld--
    if (unsavedHeld > 0) return
    const waiting = unsavedWaiters
    unsavedWaiters = []
    for (const done of waiting) done()
  }
}

/** A save source for automatic sign-out: whether any typed work is unsaved, and a promise that settles once none is. */
export const unsavedWork = {
  pending: (): boolean => unsavedHeld > 0,
  settle: (): Promise<void> => (unsavedHeld === 0 ? Promise.resolve() : new Promise<void>((done) => void unsavedWaiters.push(done))),
}

function useHoldUnsaved(dirty: boolean): void {
  useEffect(() => (dirty ? holdUnsaved() : undefined), [dirty])
}

/** `onClose`, asked about first while `dirty`. Stable, and it never asks twice at once. */
export function useAskBeforeClose(dirty: boolean, onClose: () => void, request: ConfirmRequest = DISCARD_TYPED): () => void {
  useHoldUnsaved(dirty)
  const confirm = useConfirm()
  const asking = useRef(false)
  const latest = useRef({ dirty, onClose, request })
  useEffect(() => {
    latest.current = { dirty, onClose, request }
  })
  return useCallback(() => {
    const now = latest.current
    if (!now.dirty) return now.onClose()
    if (asking.current) return
    asking.current = true
    void confirm(now.request)
      .then((yes) => {
        if (yes) latest.current.onClose()
      })
      .finally(() => {
        asking.current = false
      })
  }, [confirm])
}

/** The browser's own question on reload or a closed tab, while `dirty`. */
export function useAskBeforeUnload(dirty: boolean): void {
  useHoldUnsaved(dirty)
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])
}

/** While `dirty`, going anywhere else inside the app asks first. Reload and close ask through the browser. */
export function useLeaveGuard(dirty: boolean, request: ConfirmRequest, options: { /** A change of the address on the same page (a tab, a peek) is not leaving. */ samePage?: boolean } = {}): void {
  const confirm = useConfirm()
  const { navigator } = useContext(NavigationContext)
  const latest = useRef(request)
  const samePage = options.samePage === true
  const here = useRef('')
  here.current = useLocation().pathname
  useEffect(() => {
    latest.current = request
  })
  useAskBeforeUnload(dirty)
  useEffect(() => {
    if (!dirty) return
    const held = navigator as { push: (...args: never[]) => void; replace: (...args: never[]) => void }
    const { push, replace } = held
    let asking = false
    let released = false
    // Where a navigation goes: a string, or an object with a pathname. One with no pathname of its own stays on this page.
    const staysHere = (to: unknown): boolean => {
      const path = typeof to === 'string' ? to.split(/[?#]/)[0] : (to as { pathname?: string } | null)?.pathname
      return !path || path === here.current
    }
    const guard =
      (go: (...args: never[]) => void) =>
      (...args: never[]) => {
        if (released) return go.apply(held, args)
        if (samePage && staysHere(args[0])) return go.apply(held, args)
        if (asking) return
        asking = true
        void confirm(latest.current)
          .then((yes) => {
            if (!yes) return
            released = true
            go.apply(held, args)
          })
          .finally(() => {
            asking = false
          })
      }
    held.push = guard(push)
    held.replace = guard(replace)
    return () => {
      held.push = push
      held.replace = replace
    }
  }, [dirty, navigator, confirm, samePage])
}
