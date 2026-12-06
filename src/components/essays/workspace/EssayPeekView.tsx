// An essay in the peek, read only: its name, the line under it, the plan's
// summary and points (when it has a plan), the current text in the letter
// type, and the last change. The body for DocPeekFrame. No buttons and no
// editor: `Open` in the frame goes to the page for that. Layout only.

export interface EssayPeekPoint {
  id: string
  text: string
  state: 'in_draft' | 'planned' | 'set_aside'
}

export interface EssayPeekViewProps {
  title: string
  /** "Halden · Drafting · 412 of 650 words". */
  line?: string
  /** The current text; paragraphs are split on blank lines. */
  text: string
  plan?: { summary?: string; points: EssayPeekPoint[] }
  /** "Maya added 40 words on Dec 3". */
  lastChange?: string
  /** Said when there is no text. Default "No text yet". */
  empty?: string
}

/** Paragraphs of the text: split on blank lines, empty ones left out. */
export const paragraphs = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

export function EssayPeekView({ title, line, text, plan, lastChange, empty = 'No text yet' }: EssayPeekViewProps) {
  const paras = paragraphs(text)
  const points = plan?.points.filter((p) => p.state !== 'set_aside') ?? []
  return (
    <div data-essay-peek className="flex flex-col gap-5">
      <div>
        <h2 className="text-section">{title}</h2>
        {line && <p className="text-caption mt-1 text-muted">{line}</p>}
      </div>
      {plan && (
        <section aria-label="Plan" data-essay-peek-plan>
          {/* The reference's `.sec`: 14px, medium, in the heading colour. */}
          <h3 className="text-label text-heading">Plan</h3>
          {plan.summary && <p className="mt-1 text-sm text-ink">{plan.summary}</p>}
          {points.length > 0 && (
            <ul className="mt-2 border-b border-line">
              {points.map((p) => {
                const inDraft = p.state === 'in_draft'
                return (
                  <li key={p.id} data-point={p.state} className="flex min-h-10 items-center gap-2 border-t border-line">
                    {/* The reference's 8px dot: filled in the good colour when in the draft, hollow when only planned. */}
                    <span aria-hidden className={inDraft ? 'size-2 shrink-0 rounded-full bg-good' : 'size-2 shrink-0 rounded-full border border-line-strong'} />
                    <span className="min-w-0 flex-1 text-sm text-ink">{p.text}</span>
                    <span className={inDraft ? 'text-caption shrink-0 text-good' : 'text-caption shrink-0 text-muted'}>{inDraft ? 'In the draft' : 'Not yet'}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
      <section aria-label="Draft" data-essay-peek-draft>
        <h3 className="text-label text-heading">Draft</h3>
        {paras.length === 0 ? (
          <p className="mt-1 text-sm text-muted">{empty}</p>
        ) : (
          <div className="text-letter mt-2 flex flex-col gap-3.5 text-ink">
            {paras.map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
          </div>
        )}
      </section>
      {lastChange && <p className="text-caption text-muted">{lastChange}</p>}
    </div>
  )
}
