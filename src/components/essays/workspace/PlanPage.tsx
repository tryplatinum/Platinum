// The plan page: the 40px bar that takes the toolbar's place while the plan
// fills the middle, and the 680px column under it (the prompt line, the page,
// and for a counselor the Assistant row). Layout only, to the contract in
// ./contract.ts: it holds no data, calls no service and knows no route. The
// page itself is the caller's editor surface, which brings its own type.

import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Note } from '../../ui'
import type { PlanBarProps, PlanColumnProps } from './contract'

/** "Maya’s", "James’". */
export const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`)

/**
 * The reference's quiet small button (`.sm.q`): no fill, accent text, 32px, 10px each side. ui's
 * `text` variant is 24px with 4px each side, so it is drawn here.
 */
export const QUIET_SM = 'text-caption control-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 font-medium text-accent hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45'

/**
 * The reference's unfilled small button (`.sm`): a 1px edge on the page's white, 32px. The edge is
 * the token the toolbar's Mode button uses for the same look.
 */
export const UNFILLED_SM = 'text-caption control-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-line-strong bg-surface px-2.5 font-medium text-heading hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45'

/** A thread's pill: the saved-comment chip's look (CommentBox), pressed as the toolbar's buttons are. */
const PILL = 'text-caption h-6 max-w-full truncate rounded-full border border-line-strong bg-surface px-2.5 text-heading hover:bg-surface-2 aria-pressed:bg-accent-soft aria-pressed:text-accent pointer-coarse:h-11 pointer-coarse:min-w-11'

/** The Assistant row's buttons: unfilled, 28px, normal weight, muted text (reference line 112). */
const ASSIST = 'text-caption inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-line-strong bg-surface px-2.5 text-muted hover:bg-surface-2 hover:text-heading disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 pointer-coarse:min-h-11 pointer-coarse:min-w-11'

export function PlanBar({ essayName, sharedLine, save, busy, onCancel, onSave }: PlanBarProps) {
  return (
    // The toolbar's own row: 40px, its side padding, its hairline and its faint background.
    <div data-plan-bar className="flex h-10 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap border-b border-line bg-canvas px-4">
      {/* The reference's `.sec`: 14px, medium, in the heading colour. */}
      <span className="text-label shrink-0 text-heading">Plan</span>
      <span className="text-caption min-w-0 truncate text-muted">
        {essayName}
        {sharedLine && ` · ${sharedLine}`}
      </span>
      <span className="flex-1" />
      <span data-save-state aria-live="polite" className="text-caption shrink-0 text-muted">
        {save}
      </span>
      <button type="button" className={QUIET_SM} onClick={onCancel}>
        Cancel
      </button>
      <Button variant="primary" size="sm" busy={busy} onClick={onSave}>
        Save plan
      </Button>
    </div>
  )
}

/** One of the Assistant's buttons. While it works it keeps its focus: not `disabled`, as ui's Button does. */
function AssistButton({ busy, disabled, onClick, children }: { busy?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-assist className={ASSIST} disabled={disabled && !busy} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={busy ? undefined : onClick}>
      {busy && <LoaderCircle size={14} strokeWidth={1.75} className="motion-spin motion-busy shrink-0" aria-hidden />}
      {children}
    </button>
  )
}

export function PlanColumn({ prompt, limit, children, assistant }: PlanColumnProps) {
  const promptText = prompt?.trim()
  const limitText = limit?.trim()
  const working = assistant?.busy !== undefined
  const owner = assistant ? possessive(assistant.studentFirstName) : ''
  return (
    // 20px from the edges where the space is narrower than the column, as the framed doc's fallback is.
    <div data-plan-column className="min-h-0 flex-1 overflow-auto px-5">
      <div className="mx-auto flex w-full max-w-170 flex-col gap-5 pb-20 pt-8">
        {(promptText || limitText) && (
          <p data-plan-prompt className="text-caption text-muted">
            <span className="font-medium text-heading">Prompt</span>
            {promptText && ` · ${promptText}`}
            {limitText && ` · ${limitText}`}
          </p>
        )}
        <div data-plan-page className="min-h-55">
          {children}
        </div>
        {assistant?.threads && (
          <div role="group" aria-label="Threads in this page" data-threads className="flex flex-wrap items-center gap-2">
            {assistant.threads.items.map((t, i) => (
              <button key={`${i}-${t.name}`} type="button" data-thread aria-pressed={assistant.threads?.pressed === i} className={PILL} onClick={() => assistant.threads?.onPress(i)}>
                {`${t.name} · ${t.count}`}
              </button>
            ))}
            <button type="button" className={`${QUIET_SM} pointer-coarse:min-h-11 pointer-coarse:min-w-11`} onClick={assistant.threads.onClose}>
              Close
            </button>
          </div>
        )}
        {assistant && (
          <>
            <div role="group" aria-label="Assistant" data-assistant-row className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="text-caption mr-1 text-muted" aria-hidden>
                Assistant
              </span>
              <AssistButton busy={assistant.busy === 'ideas'} disabled={working} onClick={assistant.onIdeas}>
                {`Ideas from ${owner} notes and profile`}
              </AssistButton>
              <AssistButton onClick={assistant.onStories}>{`Pull in ${owner} stories`}</AssistButton>
              <AssistButton busy={assistant.busy === 'missing'} disabled={working} onClick={assistant.onMissing}>
                What is missing?
              </AssistButton>
              {assistant.busy === 'dig' && (
                <span role="status" className="text-caption text-muted">
                  Thinking of a question…
                </span>
              )}
            </div>
            {assistant.problem && (
              <Note tone="warn" role="alert">
                {assistant.problem}
              </Note>
            )}
            <p className="text-caption text-muted">What the assistant adds lands on the page as notes you can edit or delete. It never writes essay text.</p>
          </>
        )}
      </div>
    </div>
  )
}
