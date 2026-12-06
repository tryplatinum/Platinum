// The Assistant tab of the essay page's rail: the one assistant, opened on this
// essay. Layout only, to the contract in ./contract.ts (Phase 4): it holds no
// data, calls no service and knows no route. The only state is keeping the
// newest turn in view. Sizes, order and wording follow the `ai` panel of
// design/reference/essay-workspace/Main.dc.html. Nothing in it is filled.

import { Fragment, useEffect, useRef, type KeyboardEvent } from 'react'
import { cx, inputBase } from '../../ui'
import type { AssistantProposalView, AssistantTabProps, AssistantTurn } from './contract'

/** The longest question the box takes. */
const ASSISTANT_ASK_MAX = 8000

/** Body text in the rail, as the chat's bubbles have it: line breaks kept, long words broken. */
const TEXT = 'text-sm break-words whitespace-pre-wrap text-ink'
const CAP = 'text-caption text-muted'
/** A finger's 44px, both ways. */
const TOUCH = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11'
/** The reference's `.lnk` in a caption: accent text, no padding, underlined on hover; 24px high with a mouse. */
const LINK = `text-caption min-h-6 inline-flex items-center text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline ${TOUCH}`
/** The reference's `.sm` pill: 28px, a 1px edge on white, 13px medium, fully round. It may wrap at 320px rather than overflow. */
const PILL = `text-caption min-h-7 rounded-full border border-thread bg-surface px-2.5 py-0.5 max-w-full text-left font-medium wrap-anywhere text-heading hover:bg-surface-2 ${TOUCH}`
/** The compact input of the workspace (as the Plan tab's), full width. */
const INPUT = `${inputBase} control-sm text-label! w-full min-w-0 px-2.5! font-normal`

export function AssistantTab({ turns, loading, thinking, problem, onRetry, suggestions, draft, onDraft, onAsk, onAction, onPeek, busyId }: AssistantTabProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const newest = turns.at(-1)?.id
  // A new turn, or the line that says one is coming: bring it into view.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [newest, thinking])

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    // Safari ends a composition with an Enter whose isComposing is already false, but whose keyCode is still 229.
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    const text = draft.trim()
    if (text && !thinking) onAsk(text)
  }

  const pills = !thinking && !loading && suggestions.length > 0

  return (
    <div data-assistant-tab className="flex min-h-0 flex-1 flex-col">
      <div ref={listRef} data-assistant-list className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <p className={CAP}>Working on this essay · the same assistant as on Today</p>
        {loading && <p className={CAP}>Loading…</p>}
        {turns.map((turn) => (
          <Turn key={turn.id} turn={turn} busyId={busyId} onAction={onAction} onPeek={onPeek} />
        ))}
        {thinking && (
          <p role="status" data-assistant-thinking className={CAP}>
            {thinking}
          </p>
        )}
        {problem && (
          <div role="alert" data-assistant-problem className="flex flex-wrap items-center gap-x-3">
            <span className="text-caption min-w-0 wrap-anywhere text-warn">{problem}</span>
            {onRetry && (
              <button type="button" className={LINK} onClick={onRetry}>
                Try again
              </button>
            )}
          </div>
        )}
        {pills && (
          <div data-assistant-pills className="mt-1 flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button key={s} type="button" className={PILL} onClick={() => onAsk(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
      <p data-assistant-foot className={cx(CAP, 'px-4 pb-2')}>
        The assistant never writes essay text.
      </p>
      <div className="px-4 pb-4">
        <input className={INPUT} aria-label="Ask the assistant" placeholder="Ask about this essay" maxLength={ASSISTANT_ASK_MAX} value={draft} onChange={(e) => onDraft(e.target.value)} onKeyDown={keys} />
      </div>
    </div>
  )
}

/** One turn: the counselor's words in a grey bubble at the right, the assistant's as plain text, then what it proposed. */
function Turn({ turn, busyId, onAction, onPeek }: { turn: AssistantTurn; busyId?: string; onAction: AssistantTabProps['onAction']; onPeek?: AssistantTabProps['onPeek'] }) {
  const mine = turn.role === 'user'
  return (
    <Fragment>
      <div data-turn={turn.role} className={cx('flex min-w-0 flex-col gap-1', mine && 'items-end')}>
        {turn.where && <p className={CAP}>{turn.where}</p>}
        {/* 85% is the reference's bubble width; no token holds it. */}
        {mine ? <p className={cx(TEXT, 'max-w-[85%] rounded-card bg-surface-2 px-3 py-2')}>{turn.text}</p> : <p className={TEXT}>{turn.text}</p>}
      </div>
      {turn.proposals.map((p) => (
        <Proposal key={p.id} p={p} busy={busyId === p.id} onAction={onAction} onPeek={onPeek} />
      ))}
    </Fragment>
  )
}

/** Something proposed, under a hairline: the head, why, and link actions (or the word it was decided with). */
function Proposal({ p, busy, onAction, onPeek }: { p: AssistantProposalView; busy: boolean; onAction: AssistantTabProps['onAction']; onPeek?: AssistantTabProps['onPeek'] }) {
  return (
    <div data-proposal={p.id} className="min-w-0 border-t border-line pt-2.5">
      {p.peek && onPeek ? (
        <button type="button" data-peek className={`text-label inline-flex max-w-full min-h-5 items-center text-left wrap-anywhere text-heading hover:underline ${TOUCH}`} onClick={() => onPeek(p.id)}>
          {p.title}
        </button>
      ) : (
        <p className="text-label break-words text-heading">{p.title}</p>
      )}
      <p className={cx(CAP, 'mt-0.5 mb-1 break-words whitespace-pre-wrap')}>{p.body}</p>
      {p.done ? (
        <p data-done className={CAP}>
          {p.done}
        </p>
      ) : (
        p.actions.length > 0 && (
          <div data-actions className="flex flex-wrap gap-x-3">
            {p.actions.map((a) => (
              <button key={a.key} type="button" data-key={a.key} className={LINK} disabled={busy} onClick={() => onAction(p.id, a.key)}>
                {a.label}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  )
}
