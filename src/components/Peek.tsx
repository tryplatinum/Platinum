// The peek: a student opened on a second page that slides over the right side
// while the list stays where it is. Which student is in the address
// (?peek=<studentId>), so Back closes it and a reload keeps it. Below 1024px
// there is no peek: a row goes to the student page.

import { useEffect, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useIsLaptop } from './motion'
import type { ID } from '../types'

// ── The list behind ─────────────────────────────────────────────────────────
// The page that opened the peek says which students it is showing, in order,
// so J and K can move through them and the peek can say "3 of 10".

let list: ID[] = []
const listeners = new Set<() => void>()

/** Called by a page with the students it lists, in the order shown. */
export function usePeekList(ids: ID[]): void {
  const key = ids.join(' ')
  useEffect(() => {
    list = key ? key.split(' ') : []
    listeners.forEach((l) => l())
    return () => {
      list = []
      listeners.forEach((l) => l())
    }
  }, [key])
}

export function usePeekOrder(): ID[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => list,
  )
}

/**
 * `open(id)` shows a student in the peek, or goes to their page where there is
 * no room for one. `id` is the student showing now. `close()` goes back if the
 * peek was opened from this page, so Back and Escape agree.
 */
export function usePeek(): { id?: ID; open: (id: ID, options?: { replace?: boolean }) => void; close: () => void; href: (id: ID) => string } {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const laptop = useIsLaptop()
  const id = params.get('peek') ?? undefined
  const withPeek = (student?: ID) => {
    const next = new URLSearchParams(location.search)
    if (student) next.set('peek', student)
    else next.delete('peek')
    const query = next.toString()
    return `${location.pathname}${query ? `?${query}` : ''}`
  }
  return {
    id: laptop ? id : undefined,
    href: (student) => (laptop ? withPeek(student) : `/app/students/${student}`),
    open: (student, options) => {
      if (!laptop) void navigate(`/app/students/${student}`)
      // Moving from one student to the next replaces, so one Back closes the peek.
      else void navigate(withPeek(student), { replace: options?.replace ?? Boolean(id), state: id ? location.state : { peek: true } })
    },
    close: () => {
      if (!id) return
      // Opened from this page: going back is closing, so Back and Escape agree. Opened by a link or a reload: take it out of the address.
      if ((location.state as { peek?: boolean } | null)?.peek) void navigate(-1)
      else void navigate(withPeek(undefined), { replace: true })
    },
  }
}

/** Mounted once in the layout. */
export function Peek() {
  return null
}
