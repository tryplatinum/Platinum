// The peek for an essay or a story: which document is in the address
// (`?peek=story:<id>`, `?peek=essay:<id>`), so Back and Esc close it and a
// reload keeps it. Under 1024px there is no peek: the link goes to the
// document's page. The pattern is the student peek's (components/Peek.tsx).
//
// A link from inside one document to another carries where the person came
// from in router state (`CameFrom`), so the page it opens can say "Back to
// Personal statement".

import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { peekValue, readPeek, type CameFrom, type LinkKind } from '../../../../shared/essayWorkspace'
import { useIsLaptop } from '../../motion'

export interface DocTarget {
  kind: LinkKind
  id: string
}

/** The page of an essay or a story of this student. */
export const docPagePath = (studentId: string, target: DocTarget): string => `/app/students/${studentId}/${target.kind === 'essay' ? 'essays' : 'stories'}/${target.id}`

export interface DocPeek {
  /** The document showing in the peek, when there is room for one. */
  target?: DocTarget
  /** Shows a document in the peek, or goes to its page where there is no room. `from` says where the person is now. */
  open: (target: DocTarget, from?: CameFrom) => void
  /** Goes to the document's own page. */
  openPage: (target: DocTarget, from?: CameFrom) => void
  close: () => void
}

export function useDocPeek(studentId: string): DocPeek {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const laptop = useIsLaptop()
  const read = readPeek(params.get('peek'))
  const target = laptop && read && read.kind !== 'student' ? { kind: read.kind, id: read.id } : undefined
  const withPeek = (next?: DocTarget): string => {
    const query = new URLSearchParams(location.search)
    if (next) query.set('peek', peekValue(next.kind, next.id))
    else query.delete('peek')
    const text = query.toString()
    return `${location.pathname}${text ? `?${text}` : ''}`
  }
  const openPage = (next: DocTarget, from?: CameFrom) => void navigate(docPagePath(studentId, next), from ? { state: { from } } : undefined)
  return {
    target,
    openPage,
    open: (next, from) => {
      if (!laptop) return openPage(next, from)
      // Moving from one document to the next replaces, so one Back closes the peek.
      void navigate(withPeek(next), { replace: Boolean(target), state: target ? location.state : { ...(location.state as object | null), docPeek: true } })
    },
    close: () => {
      if (!target) return
      // Opened from this page: going back is closing, so Back and Esc agree. Opened by a link or a reload: take it out of the address.
      if ((location.state as { docPeek?: boolean } | null)?.docPeek) void navigate(-1)
      else void navigate(withPeek(undefined), { replace: true })
    },
  }
}
