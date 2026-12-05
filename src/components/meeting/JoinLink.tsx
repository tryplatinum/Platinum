// A meeting's video link, for the counselor: the address, Open and Copy.
// Opened only through ExternalLink, and only when it is https.

import type { ReactNode } from 'react'
import { ExternalLink } from '../ExternalLink'
import { copyText } from '../../lib/studentLinks'
import { useToast } from '../ui'

/** `children`: more actions after Copy (Remove link, on an upcoming meeting). */
export function JoinLink({ link, children }: { link: string; children?: ReactNode }) {
  const toast = useToast()
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
      <span className="min-w-0 truncate text-muted" title={link}>
        {link}
      </span>
      <span className="flex items-center gap-x-4">
        <ExternalLink href={link} http={false} mailto={false} className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          Open
        </ExternalLink>
        <button
          type="button"
          className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          onClick={() =>
            copyText(link).then(
              () => toast('Link copied.'),
              (error: unknown) => toast(error instanceof Error ? error.message : 'Nothing was copied.'),
            )
          }
        >
          Copy
        </button>
        {children}
      </span>
    </span>
  )
}
