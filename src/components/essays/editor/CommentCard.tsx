// A comment beside its words, and the box for a new one. Layout only: the
// page places them, holds the comments and says what a press does.
//
// Both cards are the reference's (Main.dc.html's pop): 232px of content, 10px
// 12px inside and a hairline edge (258px in all), 10px radius, and the reference's shadow (0 6px 20px at the
// float tint, rgb(17 40 75 / .12)). The first line is who and what in
// muted caption ("Ms. Alvarez · comment"), the time in its hover text; the
// text in `text-label` at weight 400.
// `held` is a comment Platinum keeps until the review is sent: "Not sent
// yet", and `Remove` in place of `Resolve` and `Reply`.
// The actions are the reference's: left-aligned, `Resolve` then `Reply`.
// `Save this comment` is a quiet text button on its own line above them, so
// the row never wraps or runs out of the card.

import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Button, IconButton, cx } from '../../ui'

/** The card's frame, shared with the suggestion card. */
export const CARD = 'w-[258px] rounded-[10px] border border-line bg-surface shadow-[0_6px_20px_var(--shadow-float-tint)] px-3 py-2.5 text-label font-normal text-ink'

/** The textarea of a comment or a reply: grows with its text. */
function GrowingBox({ value, onChange, onPost, onCancel, label, autoFocus }: { value: string; onChange: (text: string) => void; onPost: () => void; onCancel: () => void; label: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter posts, Shift+Enter is a new line, Esc cancels. Not while a Chinese or Japanese word is being composed.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (value.trim()) onPost()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
  }
  return (
    <textarea
      ref={ref}
      rows={2}
      value={value}
      aria-label={label}
      // The box is the one place on the card that takes focus when it opens.
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      className="text-label block max-h-60 w-full resize-none overflow-y-auto rounded-control border border-line-strong bg-surface px-3 py-2 font-normal text-ink focus:border-accent focus:shadow-[0_0_0_1px_var(--color-accent)] focus:outline-none"
    />
  )
}

/**
 * A saved comment: its full sentence, and the short label its chip shows ("Be specific"). A plain
 * string has no label of its own, so its chip shows the sentence.
 */
export type SavedComment = string | { label: string; text: string }
const savedText = (c: SavedComment) => (typeof c === 'string' ? c : c.text)
const savedLabel = (c: SavedComment) => (typeof c === 'string' ? c : c.label)

/** The counselor's saved comments under a caption, as 24px pills with their short labels: a press puts the full sentence in the box, still editable. */
function SavedChips({ saved, onPick }: { saved: SavedComment[]; onPick: (text: string) => void }) {
  if (saved.length === 0) return null
  return (
    <div data-saved-comments role="group" aria-label="Saved comments" className="mt-2.5">
      <p aria-hidden className="text-caption text-muted">
        Saved comments
      </p>
      <div className="mt-1 flex flex-wrap gap-1">
        {saved.map((c) => (
          <button key={savedText(c)} type="button" data-saved-chip title={savedText(c)} onClick={() => onPick(savedText(c))} className="text-caption h-6 max-w-full truncate rounded-full border border-line-strong bg-surface px-2.5 text-heading hover:bg-surface-2 pointer-coarse:h-11 pointer-coarse:min-w-11">
            {savedLabel(c)}
          </button>
        ))}
      </div>
    </div>
  )
}

export interface CommentBoxProps {
  /** The words commented on. */
  quote: string
  saved: SavedComment[]
  onPost: (text: string) => void
  onCancel: () => void
  /** Absent: `Save this comment` is not offered (a student). */
  onSaveComment?: (text: string) => void
  className?: string
  style?: CSSProperties
}

/** `Save this comment`, a quiet text button on a line of its own, its words in line with the text above. */
function SaveLine({ onSave }: { onSave: () => void }) {
  return (
    <div data-save-line className="mt-2 flex">
      <Button size="sm" variant="text" onClick={onSave} className="-ml-1">
        Save this comment
      </Button>
    </div>
  )
}

/** The box for a new comment. */
export function CommentBox({ quote, saved, onPost, onCancel, onSaveComment, className, style }: CommentBoxProps) {
  const [text, setText] = useState('')
  const post = () => text.trim() && onPost(text.trim())
  return (
    <div data-comment-box role="dialog" aria-label="New comment" className={cx(CARD, className)} style={style}>
      {quote && <p className="text-caption mb-2 truncate text-muted">“{quote}”</p>}
      <GrowingBox value={text} onChange={setText} onPost={post} onCancel={onCancel} label="Comment" autoFocus />
      <SavedChips saved={saved} onPick={setText} />
      {onSaveComment && text.trim() && <SaveLine onSave={() => onSaveComment(text.trim())} />}
      <div className="mt-3 flex items-center justify-end gap-2">
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!text.trim()} onClick={post}>
          Comment
        </Button>
      </div>
    </div>
  )
}

export interface CommentLine {
  who: string
  when: string
  text: string
}

export interface CommentCardProps extends CommentLine {
  replies: CommentLine[]
  state: 'held' | 'open' | 'resolved'
  onReply?: (text: string) => void
  onResolve?: () => void
  onRemove?: () => void
  onSaveComment?: (text: string) => void
  onClose: () => void
  className?: string
  style?: CSSProperties
}

/** The card's top line: who and what ("Ms. Alvarez · suggested edit"), the time as its hover text, and the close button. */
export function CardHead({ who, kind, when, onClose }: { who: string; kind: string; when: string; onClose: () => void }) {
  return (
    <div className="flex items-start gap-2">
      <p className="text-caption min-w-0 flex-1 truncate pt-1 text-muted" title={when || undefined}>
        {who} · {kind}
      </p>
      <IconButton size="sm" label="Close" onClick={onClose} className="-mr-2 -mt-2">
        <X size={16} strokeWidth={1.75} aria-hidden />
      </IconButton>
    </div>
  )
}

/** Esc anywhere in a card closes it. */
export const closeOnEscape = (onClose: () => void) => (e: KeyboardEvent<HTMLElement>) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  e.preventDefault()
  onClose()
}

/** A comment shown beside its words. */
export function CommentCard({ who, when, text, replies, state, onReply, onResolve, onRemove, onSaveComment, onClose, className, style }: CommentCardProps) {
  const [reply, setReply] = useState<string | null>(null)
  const post = () => {
    if (!reply?.trim() || !onReply) return
    onReply(reply.trim())
    setReply(null)
  }
  return (
    <div data-comment-card data-state={state} role="dialog" aria-label={`Comment from ${who}`} className={cx(CARD, className)} style={style} onKeyDown={closeOnEscape(onClose)}>
      <CardHead who={who} kind="comment" when={when} onClose={onClose} />
      <p className="mt-1.5 whitespace-pre-wrap break-words">{text}</p>
      {replies.map((r, i) => (
        <div key={i} data-reply className="mt-3 border-t border-line pt-2">
          <p className="text-caption text-muted">
            {r.who} · {r.when}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words">{r.text}</p>
        </div>
      ))}
      {reply !== null ? (
        <div className="mt-3">
          <GrowingBox value={reply} onChange={setReply} onPost={post} onCancel={() => setReply(null)} label="Reply" autoFocus />
          <div className="mt-2 flex items-center justify-end gap-2">
            <Button size="sm" onClick={() => setReply(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={!reply.trim()} onClick={post}>
              Reply
            </Button>
          </div>
        </div>
      ) : (
        <>
          {state === 'held' && <p className="text-caption mt-2.5 text-muted">Not sent yet</p>}
          {state === 'resolved' && <p className="text-caption mt-2.5 text-muted">Resolved</p>}
          {state === 'held' ? (
            // Held: one row, `Save this comment` and `Remove`.
            (onSaveComment || onRemove) && (
              <div className="mt-1 flex items-center gap-2">
                {onSaveComment && (
                  <Button size="sm" variant="text" onClick={() => onSaveComment(text)} className="-ml-1">
                    Save this comment
                  </Button>
                )}
                {onRemove && (
                  <Button size="sm" onClick={onRemove}>
                    Remove
                  </Button>
                )}
              </div>
            )
          ) : (
            <>
              {onSaveComment && <SaveLine onSave={() => onSaveComment(text)} />}
              {state === 'open' && (onResolve || onReply) && (
                <div className="mt-2.5 flex items-center gap-2">
                  {onResolve && (
                    <Button size="sm" onClick={onResolve}>
                      Resolve
                    </Button>
                  )}
                  {onReply && (
                    <Button size="sm" onClick={() => setReply('')}>
                      Reply
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
