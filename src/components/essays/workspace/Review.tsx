// Reviews in the essay's Chat tab: the quiet line above a counselor's chat box
// while feedback is held, the dialog that sends it, the card a sent review is
// in the chat, and the review opened inside the Chat tab. Layout only, to the
// contract in ./contract.ts (Phase 4): they hold no data, call no service and
// know no route. The only state here is the reply box, the List or One at a
// time switch, and the position in it. Sizes, order and wording follow
// design/reference/essay-workspace/Main.dc.html and StudentPhone.dc.html.

import { ArrowLeft } from 'lucide-react'
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { REVIEW_LINE_MAX, REVIEW_TEXT_MAX, reviewHandled, type ReviewItem, type ReviewItemState } from '../../../../shared/essayWorkspace'
import { Button, Field, IconButton, Modal, ModalFooter, Note, SegmentedControl, cx, inputBase, inputClass } from '../../ui'
import { UNFILLED_SM } from './PlanPage'
import type { ReviewAct, ReviewCardProps, ReviewListProps, ReviewNotSentProps, SendReviewDialogProps } from './contract'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
/** The reference's `.sec`: 14px, medium, in the heading colour. */
const SEC = 'text-label text-heading'
/** Body text in the rail, as the chat's bubbles have it. */
const TEXT = 'text-sm break-words whitespace-pre-wrap text-ink'
/** The compact input of the workspace (as the Plan tab's). */
const INPUT = `${inputBase} control-sm text-label min-w-0 flex-1 font-normal`

// ── The line above the chat box ──────────────────────────────────────────────

/** One quiet line and `Send review`. It goes in the chat's slot above the box, which draws the hairline above it. */
export function ReviewNotSent({ line, onSend }: ReviewNotSentProps) {
  return (
    <div data-review-not-sent className="flex items-center justify-between gap-3">
      <p className="text-caption min-w-0 text-muted">{line}</p>
      <Button size="sm" variant="text" className="shrink-0 font-medium" onClick={onSend}>
        Send review
      </Button>
    </div>
  )
}

// ── The dialog ───────────────────────────────────────────────────────────────

/** What sending does, in one sentence: where the items go and what the student gets. */
export const sendReviewSentence = (studentFirstName: string, inGoogleDoc: boolean): string =>
  inGoogleDoc ? `They are written into the Google Doc as comments and suggested edits under your name, and ${studentFirstName} gets one message in the chat.` : `${studentFirstName} gets one message in the chat with all of them.`

export function SendReviewDialog({ counts, studentFirstName, inGoogleDoc, busy, problem, onSend, onClose }: SendReviewDialogProps) {
  const [line, setLine] = useState('')
  const sentenceId = useId()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    onSend(line.trim())
  }
  return (
    <Modal title="Send review" onClose={onClose} typed describedBy={sentenceId}>
      <form data-send-review onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p data-review-counts className="text-label font-normal text-ink">
          {counts}
        </p>
        <Field label={`A line for ${studentFirstName} (optional)`}>
          <input data-autofocus name="line" className={inputClass} placeholder="Look these over before Thursday" maxLength={REVIEW_LINE_MAX} value={line} disabled={busy} onChange={(e) => setLine(e.target.value)} />
        </Field>
        <p id={sentenceId} className="text-caption text-muted">
          {sendReviewSentence(studentFirstName, inGoogleDoc)}
        </p>
        {problem && (
          <Note tone="warn" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          <Button size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" type="submit" variant="primary" busy={busy}>
            {busy ? 'Sending…' : 'Send review'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

// ── The card in the chat ─────────────────────────────────────────────────────

/** How much is handled: a done part in the good colour and the rest on the track, 3px apart. Never one mark per item. */
function Handled({ done, total, className }: { done: number; total: number; className?: string }) {
  const rest = Math.max(0, total - done)
  return (
    <div role="progressbar" aria-label="Handled" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} handled`} data-review-bar className={cx('flex gap-0.75', className)}>
      {done > 0 && <span className="h-1 rounded-full bg-good" style={{ flexGrow: done }} />}
      {(rest > 0 || total === 0) && <span className="h-1 rounded-full bg-track" style={{ flexGrow: rest || 1 }} />}
    </div>
  )
}

/** A sent review as one card in the chat, on both sides: one caption, the counselor's line, the bar, the count and one quiet button. */
export function ReviewCard({ title, counts, line, done, total, when, notSent, openLabel, quiet, onOpen }: ReviewCardProps & { /** The counselor's card: `Open` is the mock's plain link. The student's is an outlined button, a finger high on a phone. */ quiet?: boolean }) {
  const titleId = useId()
  return (
    <article data-review-card aria-labelledby={titleId} className="rounded-card border border-line bg-surface px-3 py-2.5">
      <p id={titleId} className="text-caption text-muted">
        {[title, when, counts].filter(Boolean).join(' · ')}
      </p>
      {line && <p className={cx(TEXT, 'mt-1')}>{line}</p>}
      <Handled done={done} total={total} className="mt-2" />
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-caption nums text-muted">{`${done} of ${total} handled`}</span>
        {quiet ? (
          <button type="button" data-review-open className="text-label inline-flex min-h-6 items-center font-normal text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onOpen}>
            {openLabel}
          </button>
        ) : (
          <button type="button" data-review-open className={cx(UNFILLED_SM, 'pointer-coarse:text-label pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:px-3.5 pointer-coarse:font-normal')} onClick={onOpen}>
            {openLabel}
          </button>
        )}
      </div>
      {notSent && <p className="text-caption mt-1 text-warn">{notSent}</p>}
    </article>
  )
}

// ── The review opened in the Chat tab ────────────────────────────────────────

const STATE_WORD: Record<ReviewItemState, string> = {
  open: 'Open',
  replied: 'Replied',
  resolved: 'Resolved',
  accepted: 'Accepted',
  rejected: 'Rejected',
  text_changed: 'The text changed',
}
const STATE_TONE: Record<ReviewItemState, string> = {
  open: 'text-muted',
  replied: 'text-muted',
  resolved: 'text-good',
  accepted: 'text-good',
  rejected: 'text-muted',
  text_changed: 'text-warn',
}
const ACT_WORD: Record<Exclude<ReviewAct, 'drop'>, string> = { accept: 'Accept', reject: 'Reject', reply: 'Reply', resolve: 'Resolve' }

type View = 'list' | 'one'
const VIEWS: { value: View; label: string }[] = [
  { value: 'list', label: 'List' },
  { value: 'one', label: 'One at a time' },
]

export function ReviewList({ side, title, line, items, acts, elsewhere, busyId, problem, onBack, onShow, onAct }: ReviewListProps) {
  const [view, setView] = useState<View>('list')
  const [at, setAt] = useState(0)
  // One reply box open at a time, across the list.
  const [replyFor, setReplyFor] = useState<string>()
  const { done, total } = reviewHandled(items)
  // The list can shrink under the reader (a counselor dropped one): stay on the last item.
  const pos = Math.min(at, Math.max(0, items.length - 1))
  const one = (item: ReviewItem) => <Item key={item.id} item={item} acts={acts(item)} busy={busyId === item.id} replying={replyFor === item.id} onReplying={(on) => setReplyFor(on ? item.id : undefined)} onShow={onShow} onAct={onAct} />
  return (
    <section data-review-list={view} data-side={side} aria-label={title} className="flex flex-col gap-4">
      <div className="-ml-2 flex items-center gap-1">
        <IconButton size="sm" label="Back to the chat" onClick={onBack}>
          <ArrowLeft {...ICON} />
        </IconButton>
        <h2 className={cx(SEC, 'min-w-0')}>{title}</h2>
      </div>
      {line && <p className={TEXT}>{line}</p>}
      {problem && (
        <Note tone="warn" role="alert">
          {problem}
        </Note>
      )}
      {items.length === 0 ? (
        <p className="text-caption text-muted">Nothing in this review.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Handled done={done} total={total} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption nums text-muted">{`${done} of ${total} handled`}</span>
              <SegmentedControl size="sm" label="Show" options={VIEWS} value={view} onChange={setView} />
            </div>
          </div>
          {view === 'list' ? (
            <ul className="flex flex-col">{items.map(one)}</ul>
          ) : (
            <div className="flex flex-col">
              {/* Above the item, so the buttons stay put while items of different lengths come and go. */}
              <div data-review-pager className="flex items-center justify-between gap-2">
                <Button size="sm" disabled={pos === 0} onClick={() => setAt(pos - 1)}>
                  Previous
                </Button>
                <span aria-live="polite" className="text-caption nums text-muted">{`${pos + 1} of ${items.length}`}</span>
                <Button size="sm" disabled={pos >= items.length - 1} onClick={() => setAt(pos + 1)}>
                  Next
                </Button>
              </div>
              <ul className="mt-1 flex flex-col">{one(items[pos])}</ul>
            </div>
          )}
        </>
      )}
      {elsewhere && <p className="text-caption text-muted">{elsewhere}</p>}
    </section>
  )
}

/** A suggested edit in words a screen reader can say: the struck and underlined text alone is not read as an edit. */
const editKind = (item: ReviewItem): 'insert' | 'remove' | 'replace' => (!item.quote ? 'insert' : !item.replacement ? 'remove' : 'replace')
const EDIT_WORD = { insert: 'Suggested insertion', remove: 'Suggested removal', replace: 'Suggested edit' } as const

/** One comment or suggested edit: the words, what is said or proposed, its state, and this person's buttons in the order given. */
function Item({ item, acts, busy, replying, onReplying, onShow, onAct }: { item: ReviewItem; acts: ReviewAct[]; busy: boolean; replying: boolean; onReplying: (on: boolean) => void; onShow?: (id: string) => void; onAct: ReviewListProps['onAct'] }) {
  const wordsId = useId()
  const [reply, setReply] = useState('')
  const edit = item.kind === 'suggestion' ? editKind(item) : undefined
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && reply.trim()) {
      e.preventDefault()
      onAct(item.id, 'reply', reply.trim())
      setReply('')
      onReplying(false)
    }
    if (e.key === 'Escape') {
      // The reply box closes, not the dialog or panel around it.
      e.stopPropagation()
      setReply('')
      onReplying(false)
    }
  }
  return (
    <li data-review-item={item.kind} data-state={item.state} className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0">
      {edit && <p className="text-caption text-muted">{EDIT_WORD[edit]}</p>}
      {/* The essay's words in the paper font, at most three lines. */}
      {item.kind === 'comment' ? (
        item.quote && (
          <blockquote id={wordsId} className="line-clamp-3 border-l-2 border-line pl-2 font-paper text-base text-ink">
            “{item.quote}”
          </blockquote>
        )
      ) : (
        <blockquote id={wordsId} className="line-clamp-3 border-l-2 border-line pl-2 font-paper text-base text-ink">
          {/* An insertion has no words of its own: the few before it say where it goes. */}
          {!item.quote && item.before && <span className="text-muted">{`…${item.before} `}</span>}
          {item.quote && <del className="text-muted line-through">{item.quote}</del>}
          {item.quote && item.replacement ? ' ' : ''}
          {item.replacement && <ins className="text-accent underline decoration-accent">{item.replacement}</ins>}
        </blockquote>
      )}
      {/* What is said, with who said it and where it stands on one caption under it. */}
      <div>
        {item.kind === 'comment' && item.comment && <p className={TEXT}>{item.comment}</p>}
        <p className="text-caption text-muted">
          {item.author && `${item.author} · `}
          <span data-review-state className={STATE_TONE[item.state]}>
            {STATE_WORD[item.state]}
          </span>
        </p>
      </div>
      {item.replies.length > 0 && (
        <ul aria-label="Replies" className="flex flex-col gap-2 border-l-2 border-line pl-2">
          {item.replies.map((r, i) => (
            <li key={`${r.at}-${i}`}>
              <p className={TEXT}>{r.body}</p>
              {r.author && <p className="text-caption text-muted">{r.author}</p>}
            </li>
          ))}
        </ul>
      )}
      {(onShow || acts.length > 0) && (
        <div data-review-acts className="-ml-1 flex flex-wrap items-center gap-2">
          {onShow && (
            <Button size="sm" variant="text" disabled={busy} aria-describedby={wordsId} onClick={() => onShow(item.id)}>
              Show in the essay
            </Button>
          )}
          {acts.map((act) =>
            act === 'drop' ? (
              <Button key={act} size="sm" variant="text" data-act={act} disabled={busy} aria-describedby={wordsId} onClick={() => onAct(item.id, 'drop')}>
                Drop
              </Button>
            ) : (
              <Button key={act} size="sm" data-act={act} disabled={busy} aria-describedby={wordsId} aria-expanded={act === 'reply' ? replying : undefined} onClick={() => (act === 'reply' ? onReplying(!replying) : onAct(item.id, act))}>
                {ACT_WORD[act]}
              </Button>
            ),
          )}
        </div>
      )}
      {replying && acts.includes('reply') && (
        <div className="flex">
          <input className={INPUT} aria-label="Reply" placeholder="Reply, then press Enter" autoFocus maxLength={REVIEW_TEXT_MAX} value={reply} disabled={busy} onChange={(e) => setReply(e.target.value)} onKeyDown={keys} />
        </div>
      )}
    </li>
  )
}
