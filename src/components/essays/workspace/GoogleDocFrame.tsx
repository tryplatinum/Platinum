// The Google Doc itself in a frame, for a student who has not connected
// Google: edge to edge, with Google's own tools and no Platinum toolbar. When
// the frame has not loaded in 6 seconds, or the person presses `Having
// trouble?`, the latest copy Platinum holds is shown read only instead, with
// the one filled button on the screen, `Open in Google Docs`.

import { useEffect, useState } from 'react'
import { ExternalLink } from '../../ExternalLink'
import { Button } from '../../ui'
// The copy's phone size (16/26) is set beside the editor's own, in editor.css: no text role holds it.
import '../editor/editor.css'
import type { GoogleDocFrameProps } from './contract'

const WAIT_MS = 6000

/**
 * `LinkButton variant="primary" size="sm"`, for an address outside Platinum.
 * LinkButton is a router link, and ui.tsx keeps its class builder to itself.
 * Its 6px icon gap is left out: this button has no icon.
 */
const PRIMARY_SM = 'text-caption control-sm inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-control bg-primary px-2.5 font-medium text-on-primary hover:bg-primary-hover'

export function GoogleDocFrame({ url, title, fallbackText, fallbackReason }: GoogleDocFrameProps) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (loaded || failed) return
    const timer = window.setTimeout(() => setFailed(true), WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [loaded, failed])

  if (failed) return <DocFallback url={url} fallbackText={fallbackText} fallbackReason={fallbackReason} />

  return (
    <div className="relative flex min-h-0 flex-1">
      <iframe src={url} title={title} referrerPolicy="no-referrer" allow="clipboard-read; clipboard-write" className="block h-full w-full flex-1 border-0" onLoad={() => setLoaded(true)} />
      <Button variant="text" size="sm" className="absolute bottom-3 right-4 bg-surface" onClick={() => setFailed(true)}>
        Having trouble?
      </Button>
    </div>
  )
}

/**
 * The latest copy, read only. Under 768px: 20px from the edges, 16/26 (StudentPhone.dc.html). From
 * 768px: a 680px text column, still 20px from the edges where the space is narrower. Exported for the
 * offline checks.
 */
export function DocFallback({ url, fallbackText, fallbackReason = 'Google Docs did not open here.' }: Omit<GoogleDocFrameProps, 'title'>) {
  const lines = fallbackText.split('\n').filter((line) => line.trim() !== '')
  return (
    <div className="min-h-0 flex-1 overflow-auto px-5">
      <div className="mx-auto w-full max-w-170 pb-20 pt-5 md:pt-10">
        <div className="flex items-center justify-between gap-4">
          <p role="status" className="text-caption text-muted">
            {fallbackReason}
          </p>
          <ExternalLink href={url} className={PRIMARY_SM}>
            Open in Google Docs
          </ExternalLink>
        </div>
        <div data-fallback-copy className="text-letter mt-6 flex flex-col gap-4 text-ink">
          {lines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      </div>
    </div>
  )
}
