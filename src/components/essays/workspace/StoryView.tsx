// A story: its page (the 48px header row, the toolbar, the 680px column) and
// the same content as the body of the 480px peek (DocPeekFrame has the top
// row; here the title heads the content and the save state ends the source
// line). The text is the caller's editor surface. Layout only, to
// the contract in ./contract.ts: it holds no data, calls no service and knows
// no route. No filled button: a story's page has nothing it is for but the
// text.

import { ChevronLeft } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { Menu, opensMenu, under } from '../../files/browser/Menu'
import { useConfirm } from '../../ui'
import type { StoryViewProps } from './contract'
import { HEADER_BUTTON, LinkedButton } from './LinkedButton'
import { QUIET_SM, UNFILLED_SM } from './PlanPage'

/**
 * The title as text-section that reads as text until it has focus. A change is kept on Enter or when
 * focus leaves; Escape puts the old title back; an empty title is not kept. Under 1024px the app sets
 * every field to 16px (so iOS does not zoom); the title keeps its 18px.
 */
function Title({ title, onTitle, level }: { title: string; onTitle?: (next: string) => void; level: 1 | 2 }) {
  const [draft, setDraft] = useState<string>()
  const Heading = level === 1 ? 'h1' : 'h2'
  if (!onTitle) return <Heading className="text-section min-w-0 flex-1 truncate">{title}</Heading>
  const keep = () => {
    const next = draft?.trim()
    setDraft(undefined)
    if (next && next !== title) onTitle(next)
  }
  return (
    <input
      aria-label="Story title"
      data-story-title
      value={draft ?? title}
      onFocus={() => setDraft(title)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={keep}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          // Escape here undoes the typing; it does not close the peek.
          e.preventDefault()
          e.stopPropagation()
          setDraft(title)
          const el = e.currentTarget
          queueMicrotask(() => el.blur())
        }
      }}
      className="text-section min-w-0 flex-1 truncate rounded-control border-0 bg-transparent px-1 -mx-1 hover:bg-surface-2 focus:bg-surface max-lg:text-[18px]!"
    />
  )
}

/** The fixed caption: the save state. On the page, exactly 132px as on the essay page; in the peek, its own width. */
function SaveState({ save, fixed }: { save: string; fixed: boolean }) {
  return (
    <span data-save-state aria-live="polite" className={fixed ? 'text-caption flex w-33 shrink-0 justify-end whitespace-nowrap text-right text-muted' : 'text-caption shrink-0 whitespace-nowrap text-muted'}>
      <span className="shrink-0">{save}</span>
    </span>
  )
}

/**
 * "From the Nov 12 meeting": a place, a meeting or a list follows "From the"; "Added by Kevin" is said
 * as it is (StoriesView's suggestedLine draws the same line).
 */
const fromThe = (label: string) => !/^Added by\b/.test(label)

/**
 * Where it came from, who can see it, whether to keep it, the text, and the essays that use it. The
 * reference's spacing: the source line, 16px, the text, 20px, Used in. In the peek the save state ends
 * the source line, and the editor's own minimum height gives way to three lines so a short story
 * does not push Used in down.
 */
function StoryBody({ where, save, children, sourceLabel, onOpenSource, suggested, visibility, usedIn, onOpenEssay }: StoryViewProps) {
  const hintId = useId()
  const first = visibility?.studentFirstName
  const peek = where === 'peek'
  return (
    <div className="flex flex-col">
      {(sourceLabel || visibility || peek) && (
        <p data-story-source className="text-caption flex flex-wrap items-center text-muted">
          {sourceLabel && fromThe(sourceLabel) && <span className="whitespace-pre">From the </span>}
          {/* The source in the link colour, as the reference; a button only when it has somewhere to go. */}
          {sourceLabel &&
            (onOpenSource ? (
              <button type="button" className="tap-link text-accent hover:underline" onClick={onOpenSource}>
                {sourceLabel}
              </button>
            ) : (
              <span className="text-accent">{sourceLabel}</span>
            ))}
          {sourceLabel && visibility && <span className="whitespace-pre"> · </span>}
          {visibility && (
            <label data-story-visibility className="inline-flex cursor-pointer items-center gap-1.5 has-[:disabled]:cursor-default pointer-coarse:min-h-11 pointer-coarse:min-w-11" title={visibility.locked ? `${first} wrote this story` : undefined}>
              <input
                type="checkbox"
                className="size-4 shrink-0"
                checked={visibility.locked || visibility.canSee}
                disabled={visibility.locked}
                aria-describedby={visibility.locked ? hintId : undefined}
                onChange={(e) => visibility.onChange(e.target.checked)}
              />
              {`${first} can see this`}
              {visibility.locked && (
                <span id={hintId} className="sr-only">
                  {`${first} wrote this story`}
                </span>
              )}
            </label>
          )}
          {peek && (
            <span className="ml-auto pl-3">
              <SaveState save={save} fixed={false} />
            </span>
          )}
        </p>
      )}
      {suggested && (
        <div role="group" aria-label="Suggested by the assistant" data-story-suggested className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-caption mr-1 text-muted" aria-hidden>
            Suggested by the assistant
          </span>
          <button type="button" className={UNFILLED_SM} onClick={suggested.onKeep}>
            Keep
          </button>
          <button type="button" className={QUIET_SM} onClick={suggested.onDrop}>
            Drop
          </button>
        </div>
      )}
      {/* 3 lines of the letter type (28px each) in the peek, in place of the editor's 12rem. */}
      <div data-story-text className={peek ? 'mt-4 [&_.essay-text]:min-h-21!' : 'mt-4'}>
        {children}
      </div>
      {/* The reference's rows: 40px, a hairline above each and under the last, the name taking the rest, the state at the right. */}
      <section aria-label="Used in" data-story-used-in className="mt-5">
        <h2 className="text-label text-heading">Used in</h2>
        {usedIn.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Not used</p>
        ) : (
          <ul>
            {usedIn.map((essay) => (
              <li key={essay.id} className="flex min-h-10 items-center gap-2 border-t border-line last:border-b">
                <button type="button" className="tap-link min-w-0 flex-1 text-left text-sm text-accent hover:underline" onClick={() => onOpenEssay(essay.id)}>
                  {essay.name}
                </button>
                {essay.inDraft !== undefined && <span className={essay.inDraft ? 'text-caption shrink-0 text-good' : 'text-caption shrink-0 text-muted'}>{essay.inDraft ? 'In the draft' : 'Planned'}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function StoryView(props: StoryViewProps) {
  const { where, back, title, onTitle, toolbar, save, links, onOpenLink, onAddLink, onRemoveLink, onRemove } = props
  const [menu, setMenu] = useState<{ x: number; y: number; right: number }>()
  const confirm = useConfirm()

  const remove = async () => {
    if (!onRemove) return
    const yes = await confirm({ title: 'Remove this story?', body: `“${title}” is taken out of the stories.`, action: 'Remove story' })
    if (yes) onRemove()
  }

  if (where === 'peek') {
    // The body for DocPeekFrame, which has the caption, Open, Close and Esc: here the title heads the content, 4px above the source line.
    return (
      <div data-story-view="peek" className="flex flex-col gap-1">
        <div data-story-peek-title className="flex min-w-0 items-center">
          <Title title={title} onTitle={onTitle} level={2} />
        </div>
        <StoryBody {...props} />
      </div>
    )
  }

  return (
    <div data-story-view="page" className="flex min-h-0 flex-1 flex-col">
      {/* The essay page's header row: 48px, 16px left and 12px right, 10px between, a hairline under it. */}
      <header className="flex h-12 shrink-0 items-center gap-2.5 whitespace-nowrap border-b border-line pl-4 pr-3">
        {back && (
          <button type="button" aria-label={back.label} title={back.label} onClick={back.onBack} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
        <Title title={title} onTitle={onTitle} level={1} />
        <div className="flex shrink-0 items-center gap-2.5">
          <SaveState save={save} fixed />
          <LinkedButton what="story" links={links} onOpenLink={onOpenLink} onAddLink={onAddLink} onRemoveLink={onRemoveLink} />
          {onRemove && (
            <button type="button" className={HEADER_BUTTON} {...opensMenu((el) => setMenu(under(el)))}>
              More
            </button>
          )}
        </div>
        {menu && onRemove && <Menu label="More" at={menu} onClose={() => setMenu(undefined)} items={[{ label: 'Remove story', danger: true, onChoose: () => void remove() }]} />}
      </header>
      {toolbar}
      <div className="min-h-0 flex-1 overflow-auto px-5">
        <div className="mx-auto w-full max-w-170 pb-20 pt-10">
          <StoryBody {...props} />
        </div>
      </div>
    </div>
  )
}
