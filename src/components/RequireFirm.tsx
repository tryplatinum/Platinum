// The gate in front of every counselor screen: a session, a firm, and that
// firm's data loaded. Sends people to sign-in and remembers the page they
// asked for. A student goes to their own page, and someone signed in with no
// firm goes to the screen that asks what they came for. Where each kind of
// account belongs is homeOf in store/session.ts; this only applies it.
//
// This is navigation, not protection: the database refuses a student, or a
// stranger, every counselor table whatever the screen does.

import { useEffect, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { homeOf, leaveStudentLink, retrySession, signOut } from '../store/session'
import { useStore } from '../store/store'
import { PageBoundary } from './ErrorBoundary'
import { SessionLapsed } from './SessionLapsed'
import { Logo } from './Logo'
import { Button, Skeleton, SkeletonRows } from './ui'

/**
 * The desk with the full logo on it, 160px wide, and whatever is said under
 * it: sign-in, loading and failures. A form or a message goes on a
 * `SPLASH_PAGE`; a line that is only waiting is plain text on the desk.
 */
export function Splash({ children }: { children: ReactNode; reveal?: boolean }) {
  return (
    <main className="flex min-h-full items-center justify-center bg-canvas px-5 py-12">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-8">
        <Logo width={160} />
        {children}
      </div>
    </main>
  )
}

/**
 * The Page at 440px, with its second sheet. On first paint it rises 12px and
 * fades in, and the second sheet slides out from under it.
 */
export const SPLASH_PAGE = 'page motion-page-rise flex w-full flex-col gap-4 p-6 text-left sm:p-8'

function Problem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Splash>
      <div className={SPLASH_PAGE}>
        <h1 className="text-title">Could not load your workspace</h1>
        <p className="text-body text-bad">{message}</p>
        <div className="flex gap-2">
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
          <Button onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
    </Splash>
  )
}

/** What the page at this address is made of, roughly: a list of people, two columns, or a list beside a reading pane. */
function shapeOf(path: string): 'today' | 'split' | 'rows' {
  if (/^\/app\/today/.test(path)) return 'today'
  if (/^\/app\/?$/.test(path) || /^\/app\/(meetings|messages)/.test(path)) return 'split'
  return 'rows'
}

/** The desk, the sidebar and the Page, before there is anything to put in them. The Page has the shape of the page asked for. */
function WorkspaceLoading({ path }: { path: string }) {
  const shape = shapeOf(path)
  return (
    <div role="status" aria-label="Loading your workspace…" className="min-h-full lg:flex">
      <div className="hidden h-dvh w-[232px] shrink-0 flex-col gap-6 p-5 pr-4 lg:flex">
        <Logo width={132} />
        <span className="flex flex-col gap-2">
          {['a', 'b', 'c', 'd', 'e', 'f'].map((k) => (
            <Skeleton key={k} className="h-10 w-full" />
          ))}
        </span>
      </div>
      <div className="page flex min-h-dvh flex-1 flex-col gap-8 px-5 pt-6 max-lg:rounded-none max-lg:shadow-none lg:my-3 lg:mr-3 lg:min-h-[calc(100dvh-24px)] lg:px-8 lg:pt-12 xl:px-14">
        <div className="flex max-w-[1040px] items-center justify-between gap-4">
          <Skeleton className={shape === 'today' ? 'h-10 w-72 max-w-[60%]' : 'h-8 w-48'} />
          <Skeleton className="h-10 w-28" />
        </div>
        {shape === 'today' ? (
          <div className="grid max-w-[1040px] gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <SkeletonRows rows={5} />
            <div className="max-lg:hidden">
              <SkeletonRows rows={3} portrait={false} />
            </div>
          </div>
        ) : shape === 'split' ? (
          <div className="grid max-w-[1040px] gap-x-8 gap-y-8 lg:grid-cols-[320px_minmax(0,1fr)]">
            <SkeletonRows rows={6} />
            <div className="flex flex-col gap-4 max-lg:hidden">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-40 w-full" />
            </div>
          </div>
        ) : (
          <div className="max-w-[1040px]">
            <SkeletonRows rows={6} />
          </div>
        )}
      </div>
    </div>
  )
}

/** The gate in front of the owner's screens. A counselor who opens one goes to Today. The server and the database refuse them regardless. */
export function RequireOwner() {
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  return owner ? <Outlet /> : <Navigate to="/app/today" replace />
}

export function RequireFirm() {
  const account = useStore((s) => s.account)
  const load = useStore((s) => s.load)
  const loadError = useStore((s) => s.loadError)
  const mode = useStore((s) => s.mode)
  const reload = useStore((s) => s.reload)
  const location = useLocation()
  const from = location.pathname + location.search

  // A counselor who opened a student link in this browser comes back to their own data.
  useEffect(() => {
    if (mode === 'student_link') leaveStudentLink()
  }, [mode])

  // Not yet known who this is: the shape of the workspace all the same, so the first paint is never an empty Page.
  // Someone who turns out to be signed out is sent to sign-in from here a moment later.
  if (account.status === 'loading') return <WorkspaceLoading path={location.pathname} />
  if (account.status === 'signed_out') return <Navigate to="/signin" replace state={{ from }} />
  // A student's home is their own page; someone with no firm is asked what they came for.
  if (account.status === 'student' || account.status === 'needs_firm') return <Navigate to={homeOf(account)!} replace />
  if (account.status === 'error') return <Problem message={account.message} onRetry={() => void retrySession()} />
  if (load === 'error') return <Problem message={loadError ?? 'Unknown error.'} onRetry={() => void reload()} />
  // Signed in, and the rows are on their way: the shape of the page, so nothing jumps when they arrive.
  if (load !== 'ready' || mode !== 'firm') return <WorkspaceLoading path={location.pathname} />
  // Each page has its own boundary inside the sidebar (Layout.tsx). This one is for a failure in the frame itself.
  return (
    <PageBoundary frame={(content) => <Splash><div className={SPLASH_PAGE}>{content}</div></Splash>}>
      <Outlet />
      {/* A session that ended by itself: the page above stays, with what was typed, behind a sign-in. */}
      <SessionLapsed />
    </PageBoundary>
  )
}
