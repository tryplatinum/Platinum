// The student's own page, opened from their secret link on their own phone.
// No login: the token is exchanged with /api/student for the small slice of
// data a student may see, and the usual phone view renders it. The tab bar
// (Home, Essays, Files, Messages, Account) leads to /s/essays, /s/files and so
// on; the secret is never in any of those addresses.
//
// The address is /s#<secret>. The secret is in the fragment, which a browser
// never sends to a server, so it reaches no server log and no Referer. It is
// read once and removed from the address bar at once. Links sent long ago were
// /s/<secret>, with the secret in the path, where it does reach server logs:
// those open nothing (OldStudentLink, below), and the page asks for a new link
// without saying whether the old one would have worked.
//
// So that the page survives a reload (a phone reloads a tab it has put to
// sleep), the token is kept for this tab only, in sessionStorage, and is gone
// when the tab closes. It is never put in localStorage or a cookie.

import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { STUDENT_TOKEN } from '../../../shared/student'
import { PageBoundary } from '../../components/ErrorBoundary'
import { StudentColumn } from '../../components/StudentColumn'
import { StudentTabs } from '../../components/student/StudentTabs'
import { Skeleton, SkeletonRows } from '../../components/ui'
import { StudentPageError } from '../../services/studentLink'
import { openStudentLink } from '../../store/session'
import { useStore } from '../../store/store'

const KEPT = 'student-link'

const keep = (token: string) => {
  try {
    sessionStorage.setItem(KEPT, token)
  } catch {
    // No storage: the page works until it is reloaded.
  }
}
const forget = () => {
  try {
    sessionStorage.removeItem(KEPT)
  } catch {
    // Nothing to forget.
  }
}
const kept = () => {
  try {
    return sessionStorage.getItem(KEPT) ?? ''
  } catch {
    return ''
  }
}

export function StudentLinkLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  // From the fragment, or this tab's own memory after a reload.
  const [token, setToken] = useState(() => {
    const arrived = location.hash.slice(1)
    if (STUDENT_TOKEN.safeParse(arrived).success) keep(arrived)
    return arrived || kept()
  })
  const ready = useStore((s) => s.mode === 'student_link' && s.linkToken === token)
  const student = useStore((s) => s.data.students[0])
  const [error, setError] = useState('')

  // Out of the address bar, and out of this history entry, before anything else happens. A second
  // link pasted into the same tab arrives here too: it replaces the first, and is removed the same way.
  const arrived = location.hash.slice(1)
  useEffect(() => {
    if (!arrived) return
    if (arrived !== token) {
      if (STUDENT_TOKEN.safeParse(arrived).success) keep(arrived)
      setToken(arrived)
    }
    navigate('/s', { replace: true })
  }, [arrived]) // eslint-disable-line react-hooks/exhaustive-deps

  // Whatever this page links to or loads is told nothing about where the visitor came from.
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'referrer'
    meta.content = 'no-referrer'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    let live = true
    setError('')
    if (!token) {
      setError('This link does not work. Ask your counselor for a new one.')
      return
    }
    openStudentLink(token).catch((e) => {
      // A link the server does not know is not kept for the next reload.
      if (e instanceof StudentPageError && e.status === 404 && kept() === token) forget()
      if (live) setError(e instanceof Error ? e.message : 'This page is not available right now.')
    })
    return () => {
      live = false
    }
  }, [token])

  // Keep the page current when the student comes back to it.
  useEffect(() => {
    const refresh = () => {
      if (token && document.visibilityState === 'visible' && useStore.getState().linkToken === token) openStudentLink(token).catch(() => {})
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [token])

  return (
    <StudentColumn tabs={!error && ready && student ? <StudentTabs /> : undefined}>
      {error ? (
        <div>
          <h1 className="text-title">This page is not available</h1>
          <p className="text-body mt-2 text-bad">{error}</p>
        </div>
      ) : ready && student ? (
        <PageBoundary>
          <Outlet context={student} />
        </PageBoundary>
      ) : (
        <div role="status" aria-label="Loading…" className="flex flex-col gap-8">
          <Skeleton className="h-8 w-2/3" />
          <SkeletonRows rows={4} portrait={false} />
        </div>
      )}
    </StudentColumn>
  )
}

/** /s/<anything>: a link of the old form, with the secret in the path. It opens nothing and is not sent to the server. */
export function OldStudentLink() {
  const navigate = useNavigate()
  const location = useLocation()
  // The secret goes out of the address bar and this history entry. The page that is left says only what an unknown link says.
  useEffect(() => {
    if (location.pathname !== OLD_LINK_PATH) navigate(OLD_LINK_PATH, { replace: true })
  }, [location.pathname, navigate])
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'referrer'
    meta.content = 'no-referrer'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
  return (
    <StudentColumn>
      <div>
        <h1 className="text-title">This page is not available</h1>
        <p className="text-body mt-2 text-bad">{OLD_LINK}</p>
      </div>
    </StudentColumn>
  )
}

const OLD_LINK = 'This link does not work. Ask your counselor for a new one.'
/** Still under /s/, so this page stays, with nothing secret left in the address. */
const OLD_LINK_PATH = '/s/old-link'
