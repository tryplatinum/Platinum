// The essay page's shell, shared by the counselor's page and the student's:
// one 48px header row, under it the middle (an optional bar, then what fills
// it) beside the 320px rail. Layout only, to the contract in ./contract.ts: it
// holds no data, calls no service and knows no route. Nothing here is a card:
// no shadow, no rounded box, hairlines only.

import { ChevronDown, ChevronLeft, ListChecks, MessageSquare, PanelRight } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { STAGE_LABEL, type RailTab } from '../../../../shared/essayWorkspace'
import { Menu, opensMenu, under } from '../../files/browser/Menu'
import { Spark } from '../../Logo'
import { IconButton, cx } from '../../ui'
import type { EssayHeaderProps, EssayPageProps, EssayRailProps } from './contract'
import { HEADER_BUTTON, LinkedButton } from './LinkedButton'
import { StageDot } from './stage'

export function EssayPage({ header, bar, middle, flush, rail, children }: EssayPageProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EssayHeader {...header} />
      <div className="relative flex min-h-0 flex-1">
        <section aria-label={header.name} className="flex min-w-0 flex-1 flex-col">
          {/* The bar brings its own height and hairline. */}
          {bar}
          {flush ? <div className="flex min-h-0 flex-1 flex-col">{middle}</div> : <div className="min-h-0 flex-1 overflow-auto">{middle}</div>}
        </section>
        {/* Focus hides the rail altogether: no strip. */}
        {!header.focus && <EssayRail {...rail} />}
      </div>
      {children}
    </div>
  )
}

// ── The header ───────────────────────────────────────────────────────────────

/** "Maya's turn · due Tue": the one pill on the page, drawn as the reference draws it (ui's Pill is plain text). */
function TurnPill({ children, className }: { children: string; className?: string }) {
  // 26px high and 10px each side: the reference's 3px 10px around 13px text on a 20px line.
  return <span data-turn-pill className={cx('text-caption inline-flex h-6.5 shrink-0 leading-5 items-center rounded-full bg-warn-soft px-2.5 font-medium text-warn', className)}>{children}</span>
}

/** The counselor's `More` hover text, in the reference's words. A student's lists its own items. */
const MORE_TITLE = 'Share, Open in Google Docs, Copy for the application, Name this version, Read aloud, Find and replace, Zoom, Focus'

const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`)

/** True under 768px, where the phone layout is used and the rail is not. False when rendered on the server. */
function useNarrow(): boolean {
  // motion.tsx's useMediaQuery has no server snapshot, so it cannot be rendered by the offline checks.
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia('(max-width: 767px)')
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => window.matchMedia('(max-width: 767px)').matches,
    () => false,
  )
}

export function EssayHeader({ side, back, name, others, onOpenOther, student, target, stage, turn, save, links, onOpenLink, onAddLink, onRemoveLink, more, railOpen, onToggleRail, focus }: EssayHeaderProps) {
  const [menu, setMenu] = useState<{ kind: 'essays' | 'more'; at: { x: number; y: number; right: number } }>()
  const toggle = useRef(onToggleRail)
  useEffect(() => {
    toggle.current = onToggleRail
  }, [onToggleRail])

  // Cmd+\ (Ctrl+\ elsewhere) folds and opens the rail. Cmd+Shift+\ is the editor's clear formatting.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '\\' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      e.preventDefault()
      toggle.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // In focus, these wait out of sight until the pointer reaches the header, hidden straight away even
  // while the keyboard is still on `More`. Still read out.
  const quiet = focus ? 'opacity-0 transition-opacity group-hover/header:opacity-100 motion-reduce:transition-none' : undefined
  const owner = side === 'counselor' && student ? possessive(student.name.split(' ')[0]) : undefined
  const caption = [target, STAGE_LABEL[stage]].filter(Boolean).join(' · ')

  return (
    // 10px gap and 10px-wide spacing are the reference's (Main.dc.html's header) and the `sm` controls' own side padding.
    <header className="group/header flex h-12 shrink-0 items-center gap-2.5 whitespace-nowrap border-b border-line pl-4 pr-3">
      {back && (
        // 28px, the reference's toolbar-sized button (`.tb`); IconButton's smallest is 32.
        <button type="button" aria-label={back.label} title={back.label} onClick={back.onBack} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
        </button>
      )}
      <div className="flex min-w-0 items-baseline gap-2.5">
        {/* The name gives way first, down to a few letters; then the caption. */}
        <button
          type="button"
          title={`Switch to another of ${owner ?? 'your'} essays`}
          className="text-section inline-flex min-w-24 shrink-1000 items-center gap-1 rounded-control"
          {...opensMenu((el) => setMenu({ kind: 'essays', at: under(el) }))}
        >
          <span className="truncate">{name}</span>
          <ChevronDown size={12} strokeWidth={2} className="shrink-0 text-muted" aria-hidden />
        </button>
        <span data-header-caption className={cx('text-caption min-w-0 truncate text-muted', quiet)}>
          {side === 'counselor' && student && (
            <>
              {/* Plain caption, as the reference's: the back button already goes to the student. */}
              {student.name}
              {caption && ' · '}
            </>
          )}
          {caption}
        </span>
      </div>
      <span className="flex-1" />
      <div className="flex shrink-0 items-center gap-2.5">
        {turn && (
          <TurnPill className={quiet}>{turn}</TurnPill>
        )}
        {/* At least 132px, as the reference's min-width, so the pill does not move for the usual states. The words
            sit against the right edge, and a longer state ("Saved to Google Docs") widens the box, whole and uncut. */}
        <span data-save-state aria-live="polite" className={cx('text-caption min-w-33 shrink-0 whitespace-nowrap text-right text-muted', quiet)}>
          {save}
        </span>
        <LinkedButton links={links} onOpenLink={onOpenLink} onAddLink={onAddLink} onRemoveLink={onRemoveLink} />
        <button type="button" className={HEADER_BUTTON} title={side === 'counselor' ? MORE_TITLE : more.map((m) => m.label).join(', ')} {...opensMenu((el) => setMenu({ kind: 'more', at: under(el) }))}>
          More
        </button>
        <IconButton size="sm" label="Show or hide the side panel" aria-pressed={railOpen} aria-keyshortcuts="Meta+\ Control+\" onClick={onToggleRail}>
          <PanelRight size={16} strokeWidth={1.75} aria-hidden />
        </IconButton>
      </div>
      {menu?.kind === 'essays' && (
        <Menu
          label={owner ? `${owner} essays` : 'Your essays'}
          at={menu.at}
          onClose={() => setMenu(undefined)}
          items={others.map((o) => ({
            label: o.name,
            current: o.current,
            icon: <StageDot stage={o.stage} />,
            onChoose: () => onOpenOther(o.id),
          }))}
        />
      )}
      {menu?.kind === 'more' && <Menu label="More" at={menu.at} onClose={() => setMenu(undefined)} items={more} />}
    </header>
  )
}

// ── The rail ─────────────────────────────────────────────────────────────────

const TAB_ICON: Record<RailTab, ReactNode> = {
  chat: <MessageSquare size={16} strokeWidth={1.75} aria-hidden />,
  plan: <ListChecks size={16} strokeWidth={1.75} aria-hidden />,
  assistant: <Spark size={16} />,
}

export function EssayRail({ open, tabs, current, onSelect, onOpen, children }: EssayRailProps) {
  const narrow = useNarrow()
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  if (narrow) return null

  const tabId = (key: RailTab) => `${id}-tab-${key}`
  const panelId = `${id}-panel`

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = tabs.map((t) => t.key)
    const i = keys.indexOf(current)
    const next = e.key === 'ArrowRight' ? keys[(i + 1) % keys.length] : e.key === 'ArrowLeft' ? keys[(i - 1 + keys.length) % keys.length] : e.key === 'Home' ? keys[0] : e.key === 'End' ? keys.at(-1) : undefined
    if (next === undefined) return
    e.preventDefault()
    onSelect(next)
    list.current?.querySelector<HTMLElement>(`[data-key="${next}"]`)?.focus()
  }

  return (
    // 160ms is the rail's fold in "Sizes"; no duration token holds it. Under 1024px there is no room for the open
    // rail beside the toolbar's parts that never fold: it opens over the middle's right side, and the middle keeps
    // the width it has with the rail folded.
    <>
    {open && <div aria-hidden className="hidden w-10 shrink-0 max-lg:block" />}
    <aside aria-label="Side panel" data-rail={open ? 'open' : 'folded'} className={cx('flex shrink-0 flex-col overflow-hidden border-l border-line bg-surface transition-[width] duration-[160ms] motion-reduce:transition-none', open ? 'w-80 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-10' : 'w-10')}>
      {open ? (
        <>
          <div ref={list} role="tablist" aria-label="Side panel" className="flex shrink-0 gap-1 border-b border-line px-3" onKeyDown={onKeyDown}>
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={tabId(t.key)}
                data-key={t.key}
                aria-selected={current === t.key}
                aria-controls={panelId}
                tabIndex={current === t.key ? 0 : -1}
                onClick={() => onSelect(t.key)}
                className={cx('text-caption inline-flex h-9 items-center gap-1 border-b-2 px-2.5 font-medium', current === t.key ? 'border-primary text-heading' : 'border-transparent text-muted hover:text-heading')}
              >
                {t.label}
                {t.count && <span className="nums font-normal text-muted">{t.count}</span>}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={panelId} aria-labelledby={tabId(current)} className="flex min-h-0 flex-1 flex-col">
            {children}
          </div>
        </>
      ) : (
        // The strip holds its 40px: a 32px button, and the plan count ("2/4", about 24px of caption) under it.
        <div data-strip-column className="flex w-10 flex-col items-center gap-1 py-2">
          {tabs.map((t) => (
            <div key={t.key} className="flex flex-col items-center">
              <IconButton
                size="sm"
                label={t.label}
                data-strip={t.key}
                onClick={() => {
                  onSelect(t.key)
                  onOpen()
                }}
              >
                {TAB_ICON[t.key]}
              </IconButton>
              {t.key === 'plan' && t.count && <span className="text-caption nums max-w-10 truncate text-muted">{t.count}</span>}
            </div>
          ))}
        </div>
      )}
    </aside>
    </>
  )
}
