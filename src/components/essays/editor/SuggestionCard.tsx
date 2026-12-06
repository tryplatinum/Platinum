// A suggested edit beside its words, in the reference's words: "Ms. Alvarez ·
// suggested edit" (the time in its hover text), then `Replace "…"`, `Add "…"`
// or `Remove "…"`, then `Accept` and `Reject`, left-aligned. `held` is an edit
// Platinum keeps until the review is sent: "Not sent yet" on a caption line,
// and `Remove` under it.
// Layout only: the page places it and says what a press does.

import type { CSSProperties } from 'react'
import { Button, cx } from '../../ui'
import { CARD, CardHead, closeOnEscape } from './CommentCard'

export interface SuggestionCardProps {
  who: string
  when: string
  removed: string
  added: string
  state: 'held' | 'open'
  onAccept?: () => void
  onReject?: () => void
  onRemove?: () => void
  onClose: () => void
  className?: string
  style?: CSSProperties
}

/** "…" around the words, cut at 60 characters as the reference cuts them. */
const quoted = (words: string) => `"${words.length > 60 ? `${words.slice(0, 60)}…` : words}"`

/** `Replace "…"` (the words that go), `Add "…"` or `Remove "…"`. */
export function suggestionLine(removed: string, added: string): string {
  if (removed && added) return `Replace ${quoted(removed)}`
  if (added) return `Add ${quoted(added)}`
  return `Remove ${quoted(removed)}`
}

export function SuggestionCard({ who, when, removed, added, state, onAccept, onReject, onRemove, onClose, className, style }: SuggestionCardProps) {
  return (
    <div data-suggestion-card data-state={state} role="dialog" aria-label={`Suggested edit from ${who}`} className={cx(CARD, className)} style={style} onKeyDown={closeOnEscape(onClose)}>
      <CardHead who={who} kind="suggested edit" when={when} onClose={onClose} />
      <p className="mt-1.5 whitespace-pre-wrap break-words">{suggestionLine(removed, added)}</p>
      {state === 'held' && <p className="text-caption mt-2.5 text-muted">Not sent yet</p>}
      <div className={cx('flex items-center gap-2', state === 'held' ? 'mt-1' : 'mt-2.5')}>
        {state === 'held' && onRemove && (
          <Button size="sm" onClick={onRemove}>
            Remove
          </Button>
        )}
        {state === 'open' && onAccept && (
          <Button size="sm" onClick={onAccept}>
            Accept
          </Button>
        )}
        {state === 'open' && onReject && (
          <Button size="sm" onClick={onReject}>
            Reject
          </Button>
        )}
      </div>
    </div>
  )
}
