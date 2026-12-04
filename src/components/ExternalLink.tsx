import type { ReactNode } from 'react'
import { safeHref, type SafeUrlOptions } from '../../shared/safeUrl'

/**
 * A link to somewhere outside Platinum, from an address someone saved. It opens
 * in a new tab with no opener and no referrer. An address that may not be
 * followed (see `shared/safeUrl.ts`) is shown as its text, not as a link.
 */
export function ExternalLink({ href, className, children, ...options }: { href: string | undefined; className?: string; children: ReactNode } & SafeUrlOptions) {
  const safe = safeHref(href, options)
  if (!safe) return <span>{children}</span>
  const mail = safe.startsWith('mailto:')
  return (
    <a href={safe} target={mail ? undefined : '_blank'} rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
}
