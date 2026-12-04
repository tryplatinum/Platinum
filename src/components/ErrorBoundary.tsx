// What a page shows when it throws while rendering: its name, one sentence,
// Reload, and Report a problem. Nothing about the error is put on the screen,
// kept, or sent anywhere. Moving to another page clears it.
//
// There is one of these around each counselor page (inside the sidebar, so the
// way out stays on screen), one around the signed-in app as a whole, and one
// around a student's own page.

import { Component, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { pageName, reportProblemHref } from '../lib/report'
import { Button } from './ui'

interface Props {
  /** Where the visitor is. A change of place tries the page again. */
  place: string
  fallback: ReactNode
  children: ReactNode
}

class Boundary extends Component<Props, { failedAt?: string }> {
  state: { failedAt?: string } = {}

  static getDerivedStateFromError(): { failedAt: string } {
    // The place is filled in by getDerivedStateFromProps, which runs next.
    return { failedAt: '' }
  }

  static getDerivedStateFromProps(props: Props, state: { failedAt?: string }): { failedAt?: string } | null {
    if (state.failedAt === undefined) return null
    if (state.failedAt === '') return { failedAt: props.place }
    return state.failedAt === props.place ? null : { failedAt: undefined }
  }

  componentDidCatch(): void {
    // Deliberately nothing: the error is not logged from here, stored or sent.
  }

  render() {
    return this.state.failedAt === undefined ? this.props.children : this.props.fallback
  }
}

/** The screen in place of a page that failed. */
export function PageProblem({ name, pathname }: { name: string; pathname: string }) {
  const report = reportProblemHref(pathname)
  return (
    <div role="alert" data-page-problem className="flex flex-col items-start gap-4 py-2">
      <h1 className="text-title">{name}</h1>
      <p className="text-body">Something went wrong on this page.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
        {report && (
          <a href={report} className="text-label inline-flex min-h-11 items-center text-accent hover:underline">
            Report a problem
          </a>
        )}
      </div>
    </div>
  )
}

/**
 * Catches a page that throws. `name` overrides the name worked out from the
 * address; `frame` puts the message on a surface when nothing else is on screen.
 */
export function PageBoundary({ children, name, frame }: { children: ReactNode; name?: string; frame?: (content: ReactNode) => ReactNode }) {
  const { pathname } = useLocation()
  const content = <PageProblem name={name ?? pageName(pathname)} pathname={pathname} />
  return (
    <Boundary place={pathname} fallback={frame ? frame(content) : content}>
      {children}
    </Boundary>
  )
}
