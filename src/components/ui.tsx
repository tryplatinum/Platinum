// Shared UI pieces. Screens compose these instead of styling from scratch.
// "The Page and the Line": content sits on one white Page with no cards on it;
// sections are a heading and space, lists are rows between hairlines, and the
// only bordered box is Paper, which holds words written to a family. Text is
// one of ten roles (text-title, text-section, text-row, text-body, text-label,
// text-caption, text-lede, text-letter, text-numeral, text-display in
// index.css). Controls are 40px high, 44 under a finger. Status is a dot and a
// word, never colour alone. /app/styleguide renders everything in each state.

import { ATTENTION_RULE } from '../../shared/attention'
import { Bell, CalendarClock, Check, ChevronLeft, ChevronRight, CircleCheck, CircleHelp, CornerUpLeft, FileText, GraduationCap, LayoutTemplate, LoaderCircle, MessageSquare, Ellipsis, NotebookPen, Paperclip, Send, X, type LucideIcon } from 'lucide-react'
import { notify, onClearNotices, onNotify, type Notice } from '../lib/notify'
import { countdownLine, noticePlace, showing, undoneLine } from '../lib/notices'
import { focusOwner } from '../lib/menuOpener'
import { goTo } from '../lib/where'
import { onlyOne } from '../lib/oneAtATime'
import { canDeliver, messageStatusLabel } from '../lib/delivery'
import { runDispatch } from '../services/dispatch'
import { checkReplies } from '../services/replies'
import { useStore } from '../store/store'
import { undoReminderSkip } from '../data/repo'
import {
  Children,
  Fragment,
  createContext,
  cloneElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type RefObject,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { Link, useNavigate, useSearchParams, type LinkProps, type To } from 'react-router-dom'
import { Menu, opensMenu, under, type MenuItem } from './files/browser/Menu'
import { formatTimestamp } from '../lib/dates'
import type { StudentStatus } from '../lib/derive'
import type { AiSource, Approval, Review } from '../types'
import { PRODUCT_NAME } from '../brand'
import { Spark } from './Logo'
import { HoldRing, Reveal, focusNear, ghostOf, reducedMotion, useMarker, useMediaQuery, useReveal } from './motion'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

// ── Layout ──────────────────────────────────────────────────────────────────

/**
 * Only for use inside a Float (a modal, a popover). No page renders a Card:
 * pages use <Section>. It has no border and no fill of its own.
 */
export function Card({ children, className }: { children: ReactNode; className?: string; tone?: 'accent' | 'bad' }) {
  return <section className={className}>{children}</section>
}

/** A heading with an optional count and one link or control at the far right. `Section` wraps this with its content. */
export function CardHeader({
  title,
  count,
  sub,
  action,
  className,
}: {
  title: ReactNode
  count?: ReactNode
  sub?: ReactNode
  action?: ReactNode
  size?: 'section' | 'card'
  className?: string
}) {
  return (
    // The rule: every section heading sits on a line, 12px under its text. The count and the link share its baseline.
    <div data-heading-row className={cx('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3', className)}>
      <div className="min-w-0">
        <h2 className="text-section">
          {title}
          {count !== undefined && <span className="nums text-caption ml-2 text-muted">{count}</span>}
        </h2>
        {sub && <p className="text-caption text-muted">{sub}</p>}
      </div>
      {action && <div className="text-label -my-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">{action}</div>}
    </div>
  )
}

/**
 * A part of a page: a heading on a 1px line, an optional count after it, text
 * links at the far right on the same baseline, then the content 16px below.
 * No box, no background, no padding. Sections on a page are 48px apart.
 * `footer` is a row under the content with a line above it: a form's Save.
 */
export function Section({ title, count, sub, action, footer, children, className, id, label }: { title?: ReactNode; count?: ReactNode; sub?: ReactNode; action?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string; id?: string; /** Names the section when it has no heading. */ label?: string }) {
  return (
    <section id={id} aria-label={label} className={cx('min-w-0', className)}>
      {title !== undefined && <CardHeader title={title} count={count} sub={sub} action={action} className="mb-4" />}
      {children}
      {footer && <SectionFooter>{footer}</SectionFooter>}
    </section>
  )
}

/** The row under a form section: a line above, the section's Save at the right. Render it only once something changed. */
export function SectionFooter({ note, children, className }: { note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div data-section-footer className={cx('mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3', className)}>
      {note && <p className="text-caption mr-auto min-w-0 text-muted">{note}</p>}
      {children}
    </div>
  )
}

/**
 * A heading on the rule for a part of a page that is not a `Section`: the same
 * line, at `h3` when it sits under a section's own heading.
 */
export function RuledHeading({ children, count, action, level = 2, className, id }: { children: ReactNode; count?: ReactNode; action?: ReactNode; level?: 2 | 3; className?: string; id?: string }) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div data-heading-row className={cx('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3', className)}>
      <H id={id} className={cx('min-w-0', level === 2 ? 'text-section' : 'text-row font-semibold text-heading')}>
        {children}
        {count !== undefined && <span className="nums text-caption ml-2 font-normal text-muted">{count}</span>}
      </H>
      {action && <div className="text-label -my-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">{action}</div>}
    </div>
  )
}

export interface Fact {
  label: ReactNode
  value: ReactNode
  /** Leaves the row out when there is nothing to say. */
  hide?: boolean
}

/**
 * Facts about one thing, as a definition list: one row per fact, the label at
 * the left in muted caption, the value after it, a 1px line under every row,
 * each row at least 40px. `line` sets them side by side on one ruled row with
 * a dot between ("Met Tue, Dec 1 · Next Sat, Dec 5"), the last one truncating.
 */
export function Facts({ facts, line, className, labelWidth = 'w-28' }: { facts: Fact[]; line?: boolean; className?: string; /** A width class for the label column. */ labelWidth?: string }) {
  const shown = facts.filter((f) => !f.hide)
  if (shown.length === 0) return null
  if (line)
    return (
      <dl data-facts="line" className={cx('flex min-h-10 min-w-0 items-baseline gap-x-2 overflow-hidden border-b border-line py-2', className)}>
        {shown.map((f, i) => (
          <div key={i} className={cx('flex items-baseline gap-x-1.5', i === shown.length - 1 ? 'min-w-0' : 'shrink-0')}>
            {i > 0 && (
              <span aria-hidden className="mr-0.5 text-muted">
                ·
              </span>
            )}
            {f.label && <dt className="text-caption shrink-0 text-muted">{f.label}</dt>}
            <dd className={cx('text-row text-ink', i === shown.length - 1 && 'truncate')}>{f.value}</dd>
          </div>
        ))}
      </dl>
    )
  return (
    <dl data-facts className={cx('min-w-0', className)}>
      {shown.map((f, i) => (
        <div key={i} className="flex min-h-10 items-baseline gap-x-4 border-b border-line py-2">
          <dt className={cx('text-caption shrink-0 text-muted', labelWidth)}>{f.label}</dt>
          <dd className="text-row min-w-0 flex-1 break-words text-ink">{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * A page of two columns: the main one, a 1px line, the side one. The line is
 * as tall as the shorter column and has 32px either side. The side column's
 * right edge is the Page content's right edge. Where the content is under
 * 700px wide the columns stack and there is no line.
 */
export function Columns({ main, side, sideWidth = 320, className }: { main: ReactNode; side: ReactNode; sideWidth?: number; className?: string }) {
  const a = useRef<HTMLDivElement>(null)
  const b = useRef<HTMLDivElement>(null)
  const rule = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      if (!a.current || !b.current || !rule.current) return
      rule.current.style.height = `${Math.min(a.current.offsetHeight, b.current.offsetHeight)}px`
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(fit)
    if (a.current) watch.observe(a.current)
    if (b.current) watch.observe(b.current)
    return () => watch.disconnect()
  }, [])
  return (
    // Measured against its own width, not the window's: beside the peek or the assistant the Page is narrower, and the columns stack.
    <div data-columns className={cx('@container', className)}>
      <div className="grid items-start gap-y-12 @[700px]:gap-x-8 @[700px]:[grid-template-columns:minmax(0,1fr)_1px_var(--side)]" style={{ '--side': `${sideWidth}px` } as CSSProperties}>
        <div ref={a} className="min-w-0">
          {main}
        </div>
        <div ref={rule} data-column-rule aria-hidden className="hidden w-px bg-line @[700px]:block" />
        <div ref={b} className="min-w-0">
          {side}
        </div>
      </div>
    </div>
  )
}

/**
 * The one bar where a decision is made: stuck to the bottom of its pane, a
 * line above it. The filled action first, then quiet Edit, then text Discard
 * or Skip. `note` is why the usual way is not open ("Send by hand in
 * WeChat."), inside the bar at its left.
 */
export function DecisionBar({ note, children, className, label = 'Decide' }: { note?: ReactNode; children: ReactNode; className?: string; label?: string }) {
  return (
    <div data-decision-bar role="group" aria-label={label} className={cx('sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-surface py-3 max-lg:bottom-[calc(56px+env(safe-area-inset-bottom))]', className)}>
      {note && <div className="text-caption min-w-0 basis-full text-muted sm:mr-auto sm:basis-auto">{note}</div>}
      {children}
    </div>
  )
}

/** A button that is only an icon. It always has a name: said to a screen reader and shown as a tooltip. */
export function IconButton({ label, children, className, tone, size, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & { label: string; tone?: 'bad'; size?: ControlSize; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" {...rest} aria-label={label} title={label} className={cx(size === 'sm' ? 'control-sm w-8' : 'control w-10', 'flex shrink-0 items-center justify-center rounded-control hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45', tone === 'bad' ? 'text-bad' : 'text-muted hover:text-heading', className)}>
      {children}
    </button>
  )
}

/** The link at the far right of a section heading: "All", "Calendar". */
export function SectionLink({ className, ...rest }: LinkProps) {
  return <Link {...rest} className={cx('text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11', className)} />
}

/**
 * Words written to a family, in Newsreader on the Paper surface. `to` is the
 * recipient line ("To Zhang Wei · WeChat · Simplified Chinese"). `ai` puts the
 * spark at the top right: it stands for "AI draft" and "Draft to approve".
 * Chinese falls to the system's serif.
 */
export function Paper({ to, ai, children, className, lang, arriving }: { to?: ReactNode; ai?: boolean | AiSource; children: ReactNode; className?: string; lang?: string; /** The text fades in by line: a draft that has just been asked for on this screen. */ arriving?: boolean }) {
  const sample = typeof ai === 'object' && ai.kind === 'placeholder'
  return (
    <div data-paper className={cx('paper relative max-w-[680px]', className)}>
      {(to || ai) && (
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className="text-caption min-w-0 text-muted">{to}</p>
          {ai && <Spark size={12} motion={arriving ? 'turn' : undefined} className={cx('mt-[3px]', sample && 'text-warn')} title={sample ? 'Sample text, not from the AI' : 'Drafted by the assistant'} />}
        </div>
      )}
      <div lang={lang} className="text-letter whitespace-pre-wrap break-words">
        {arriving && typeof children === 'string'
          ? children.split('\n').map((line, i) => (
              <span key={i} className="motion-line-in block min-h-7" style={{ '--i': i } as CSSProperties}>
                {line}
              </span>
            ))
          : children}
      </div>
    </div>
  )
}

/** A Paper's body while it is being edited: the same type, no border, a 2px accent rule at the left. */
export const paperEditClass = 'text-letter block w-full resize-y border-0 border-l-2 border-accent bg-transparent pl-4 text-ink focus:outline-none'

/** Names the browser tab: "Inbox · Platinum". */
export function usePageTitle(name: string): void {
  useEffect(() => {
    document.title = `${name} · ${PRODUCT_NAME}`
  }, [name])
}

/** A child and whatever it wraps in fragments, as one flat list. */
function flat(node: ReactNode): ReactNode[] {
  return Children.toArray(node).flatMap((child) => (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment ? flat(child.props.children) : [child]))
}

/** The words on a button, without its icons. */
function wordsOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(wordsOf).join('')
  return isValidElement<{ children?: ReactNode }>(node) ? wordsOf(node.props.children) : ''
}

interface ActionProps {
  variant?: Variant
  to?: To
  onClick?: (event: never) => void
  disabled?: boolean
  title?: string
  children?: ReactNode
  'aria-label'?: string
  'aria-haspopup'?: unknown
}

/**
 * The buttons at a page's top right: quiet ones first, the one filled button
 * last, then "?" for how the page works. `menu` holds what is always under a
 * "More" button.
 *
 * Below 640px three or more do not fit on a line, so the row is the filled
 * button (or the first, when none is filled), "More" and "?". "More" is a menu
 * of the others: each plain button or link becomes a line that does what the
 * button did. A control that is not one of those (a field, a button that opens
 * its own menu) stays on the row.
 */
export function HeaderActions({ children, help, menu, className, fold }: { children?: ReactNode; help?: ReactNode; menu?: MenuItem[]; className?: string; /** Shows the phone's row at any width: for the styleguide. */ fold?: boolean }) {
  const phone = useMediaQuery('(max-width: 639px)')
  const narrow = fold ?? phone
  const navigate = useNavigate()
  const [at, setAt] = useState<ReturnType<typeof under>>()
  // Children taken out of a fragment keep the fragment's own numbering, so two can share a key: number them again.
  const all = flat(children)
    .filter((child) => child !== null && child !== undefined && typeof child !== 'boolean')
    .map((child, i) => (isValidElement(child) ? cloneElement(child, { key: `action-${i}` }) : child))
  const props = (child: ReactNode) => (isValidElement<ActionProps>(child) ? child.props : undefined)
  const folds = narrow && all.length + (menu?.length ? 1 : 0) > 2
  const lead = all.find((child) => props(child)?.variant === 'primary') ?? all[0]
  const plain = (child: ReactNode) => {
    const p = props(child)
    return Boolean(p && !p['aria-haspopup'] && (p.to !== undefined || typeof p.onClick === 'function') && (p['aria-label'] || wordsOf(p.children).trim()))
  }
  const folded = folds ? all.filter((child) => child !== lead && plain(child)) : []
  const shown = folds ? all.filter((child) => child === lead || !plain(child)) : all
  const items: MenuItem[] = [
    ...folded.map((child): MenuItem => {
      const p = props(child)!
      const run = p.onClick as (() => void) | undefined
      return { label: p['aria-label'] || wordsOf(p.children).trim(), disabled: p.disabled, hint: p.disabled ? p.title : undefined, onChoose: () => (p.to !== undefined ? void navigate(p.to) : run?.()) }
    }),
    ...(menu ?? []).map((item, i) => (i === 0 && folded.length > 0 ? { ...item, divide: true } : item)),
  ]
  const more = items.length > 0 && (
    <Button key="more" {...opensMenu((el) => setAt(under(el)))} aria-expanded={Boolean(at)} aria-label="More" title={folds ? undefined : 'More'} className={folds ? undefined : 'w-10 !px-0'}>
      {folds ? 'More' : <Ellipsis size={16} strokeWidth={1.75} aria-hidden />}
    </Button>
  )
  // The filled button stays last; "More" sits just before it.
  const last = shown.at(-1)
  const leadLast = last !== undefined && props(last)?.variant === 'primary'
  if (shown.length === 0 && !more && !help) return null
  const row = [...(folds ? shown : leadLast ? shown.slice(0, -1) : shown), more, !folds && leadLast && last].filter(Boolean) as ReactNode[]
  return (
    <div data-page-actions className={cx('flex min-w-0 flex-wrap items-center gap-2', className)}>
      {/* On a phone the row starts at the left, so the filled button leads it. */}
      {row.slice(0, help ? -1 : undefined)}
      {/* The "?" keeps to the last button's side: when the row wraps it never drops to a line of its own. */}
      {help && (
        <span className="flex shrink-0 items-center gap-2">
          {row.at(-1)}
          <Help>{help}</Help>
        </span>
      )}
      {at && <Menu label="More" items={items} at={at} onClose={() => setAt(undefined)} />}
    </div>
  )
}

/**
 * A page's top: an optional breadcrumb, the title, at most one sentence, and
 * the page's buttons at the right with its one Primary. `help` is the text
 * that explains how the page works, kept behind a "?". `tools` are the page's
 * Sort and Search: left of the buttons on a laptop, a row of their own on a
 * phone, never folded away.
 */
export function PageHeader({ title, above, sub, pill, actions, help, beside, below, rule, tools, menu }: { title: ReactNode; above?: ReactNode; sub?: ReactNode; pill?: ReactNode; actions?: ReactNode; help?: ReactNode; /** On the title's row, after it: tabs at laptop width. */ beside?: ReactNode; /** Under the title, inside the header block: tabs or a toolbar. They sit on the header's line. */ below?: ReactNode; /** A 1px line under the header block: for a page with tabs or a toolbar under its title. */ rule?: boolean; /** Sort and Search. */ tools?: ReactNode; /** What is always under the header's "More". */ menu?: MenuItem[] }) {
  const buttons = Boolean(actions) || Boolean(menu?.length)
  const hasTools = Boolean(tools)
  return (
    // The buttons share the title's baseline. On a phone the title has its row, then the sentence, then the buttons.
    // The title keeps its own width and the buttons take what is left and wrap: beside the peek or the assistant the
    // Page is narrow, and a title must never be squeezed under its own buttons.
    <header data-page-header className={cx('grid grid-cols-1 items-baseline gap-x-6 gap-y-2', tools ? 'lg:grid-cols-[auto_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_auto]', rule && (below ? 'border-b border-line' : 'border-b border-line pb-4'))}>
      {/* Clear of New and Search at the top right of a phone. */}
      {above && <p className="text-caption col-span-full mb-1 text-muted max-lg:pr-24">{above}</p>}
      <div className={cx('flex min-w-0 items-baseline gap-x-2', !above && 'max-lg:pr-24')}>
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-8 gap-y-2">
          {/* Focus lands here when the page changes, so a screen reader says where it is. */}
          <h1 tabIndex={-1} className="text-title min-w-0 focus:outline-none">
            {title}
          </h1>
          {pill}
          {/* With no buttons, on a phone the "?" follows the title on its row: never a row of its own, never adrift under New and Search. */}
          {help && !buttons && (
            <div className="-ml-6 shrink-0 self-center lg:hidden">
              <Help>{help}</Help>
            </div>
          )}
          {beside}
        </div>
      </div>
      {(buttons || Boolean(help) || hasTools) && (
        <div className={cx('flex min-w-0 flex-wrap items-center gap-2 max-lg:order-3 lg:justify-end', (buttons || hasTools) && 'max-lg:mt-4', !buttons && !hasTools && 'max-lg:hidden')}>
          {hasTools && (
            <div data-page-tools className="flex min-w-0 items-center gap-2 max-sm:order-2 max-sm:basis-full">
              {tools}
            </div>
          )}
          <HeaderActions help={help} menu={menu} className={cx(!buttons && 'max-lg:hidden')}>
            {actions}
          </HeaderActions>
        </div>
      )}
      {sub && <p className="text-lede col-span-full mt-2 text-muted max-lg:order-2">{sub}</p>}
      {below && <div data-page-below className="col-span-full mt-4 min-w-0 max-lg:order-4">{below}</div>}
    </header>
  )
}

/**
 * One number a counselor reads at a glance, and the way to what it counts: a
 * numeral and a word on one baseline, no box. A row of these sits between two
 * hairlines. `note` is a second, smaller number: "4 late".
 */
export function StatTile({ to, value, label, tone, chip }: { to: string; value: number; label: string; tone?: 'warn' | 'bad'; chip?: { text: string; tone: Tone } }) {
  return (
    <Link to={to} data-press aria-label={`${value} ${label}${chip ? `, ${chip.text}` : ''}`} className="group flex min-h-16 min-w-0 items-baseline gap-2 py-4">
      <span className={cx('text-numeral', value === 0 ? 'text-muted' : tone === 'bad' && 'text-bad')}>{value}</span>
      <span className="text-label text-muted group-hover:text-heading">{label}</span>
      {chip && <span className={cx('nums text-caption whitespace-nowrap', TONE[chip.tone])}>{chip.text}</span>}
    </Link>
  )
}

/** A quiet label over a group: caption, muted, sentence case. Never uppercase. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('text-caption text-muted', className)}>{children}</div>
}

/** An empty list: one sentence, left aligned at the top of the section, and at most one quiet button. No icon. */
export function Empty({ title, children }: { title: ReactNode; children?: ReactNode; icon?: LucideIcon }) {
  return (
    <div data-empty className="flex flex-col items-start gap-4 py-2">
      <p className="text-lede text-muted">{title}</p>
      {children}
    </div>
  )
}

/** A quiet shape where content is on its way. Give it the size of what will arrive, so nothing moves. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('motion-skeleton block rounded-control bg-surface-2', className)} />
}

/** Rows on their way, shaped like the rows that will arrive: a portrait and two bars. Shown only after 200ms, so a fast load shows nothing. */
export function SkeletonRows({ rows = 4, portrait = true }: { rows?: number; portrait?: boolean }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 200)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" aria-label="Loading" className={cx('flex flex-col', !show && 'invisible')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-16 items-center gap-3 border-b border-line">
          {portrait && <Skeleton className="h-7 w-7 rounded-full" />}
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** A load that failed: one sentence saying what failed, and a way to try again. Red text on the page, no box. */
export function ErrorLine({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <p className="text-body text-bad">{children}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  )
}

/** One line that says something about what is beside it. No box: the tone colours the text. */
export function Note({ tone = 'neutral', role, className, children }: { tone?: 'neutral' | 'accent' | 'warn' | 'bad'; role?: 'alert' | 'status' | 'note'; className?: string; children: ReactNode }) {
  const look = { neutral: 'text-muted', accent: 'text-muted', warn: 'text-warn', bad: 'text-bad' }[tone]
  return (
    <div role={role} className={cx('text-caption', look, className)}>
      {children}
    </div>
  )
}

/**
 * The "?" at the far right of a page title. It holds what explains how the
 * page works, so the page itself stays short. Opens a popover; Escape and a
 * press elsewhere close it.
 */
export function Help({ children, label = 'How this page works' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  // The note opens leftward from the "?". Where the "?" is near the left of a phone, it is moved back onto the screen.
  useLayoutEffect(() => {
    const note = open ? box.current?.querySelector<HTMLElement>('[data-help]') : undefined
    if (!note) return
    note.style.right = '0px'
    const short = 12 - note.getBoundingClientRect().left
    if (short > 0) note.style.right = `${-short}px`
  }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="control flex w-10 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading">
        <CircleHelp size={16} strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <div id={id} role="note" data-help className="float motion-rise text-body absolute right-0 top-full z-30 mt-2 flex w-[min(360px,calc(100vw-2.5rem))] flex-col gap-3 p-6 text-ink">
          {children}
        </div>
      )}
    </div>
  )
}

// ── Buttons and form controls ───────────────────────────────────────────────

/**
 * Three kinds of button and no more. Primary: the one filled button of a view.
 * Quiet: a soft fill, for everything else that is a button. Text: a link-like
 * action. The older names still work: `secondary` and `remind` are Quiet,
 * `danger` is Text in red.
 */
type Variant = 'primary' | 'quiet' | 'text' | 'secondary' | 'remind' | 'danger'
/** `sm` is the compact tier of the essay workspace: 32px with a mouse, 44px under a finger, caption text. */
export type ControlSize = 'sm'

const BUTTON_BASE = 'text-label inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control transition-[color,background-color,opacity,transform] disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45'
const SOLID = 'control px-4'
const TEXT = 'min-h-8 px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11'
const QUIET = `${SOLID} bg-surface-2 text-heading hover:bg-line`
const BUTTON_VARIANT: Record<Variant, string> = {
  primary: `${SOLID} bg-primary font-semibold text-on-primary hover:bg-primary-hover`,
  quiet: QUIET,
  secondary: QUIET,
  remind: QUIET,
  text: `${TEXT} text-accent hover:underline`,
  danger: `${TEXT} text-bad hover:underline`,
}
const SM_TEXT = 'text-caption font-medium'
const SOLID_SM = `${SM_TEXT} control-sm px-2.5`
const TEXT_SM = `${SM_TEXT} min-h-6 px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11`
const QUIET_SM = `${SOLID_SM} bg-surface-2 text-heading hover:bg-line`
const BUTTON_VARIANT_SM: Record<Variant, string> = {
  primary: `${SOLID_SM} bg-primary text-on-primary hover:bg-primary-hover`,
  quiet: QUIET_SM,
  secondary: QUIET_SM,
  remind: QUIET_SM,
  text: `${TEXT_SM} text-accent hover:underline`,
  danger: `${TEXT_SM} text-bad hover:underline`,
}
const buttonClass = (variant: Variant, size: ControlSize | undefined, className: string | undefined): string =>
  size === 'sm' ? cx(BUTTON_BASE.replace('text-label ', '').replace('gap-2', 'gap-1.5'), BUTTON_VARIANT_SM[variant], className) : cx(BUTTON_BASE, BUTTON_VARIANT[variant], className)

/** A key printed on a button: "Approve ⌘↵". Read by sight only; the button's `aria-keyshortcuts` says it to a screen reader. */
export function KeyHint({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="text-caption opacity-70">
      {children}
    </span>
  )
}

/**
 * `busy` is for a button waiting on the server: the label stays, a small ring
 * appears before it after 200ms, and it cannot be pressed again. The button
 * keeps its place and focus. `keys` prints a key hint after the label.
 */
export function Button({ variant = 'quiet', className, busy, disabled, children, keys, size, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean; keys?: string; size?: ControlSize; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled && !busy}
      // Not `disabled` while it works: that would drop the focus it has.
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? (e) => e.preventDefault() : rest.onClick}
      className={buttonClass(variant, size, className)}
    >
      {busy && <LoaderCircle size={14} strokeWidth={1.75} className="motion-spin motion-busy shrink-0" aria-hidden />}
      {children}
      {keys && <KeyHint>{keys}</KeyHint>}
    </button>
  )
}

/** The label of a button that sends something: never shown on one that does not. */
export function SendLabel({ children }: { children: ReactNode }) {
  return (
    <>
      <Send size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
      <span>{children}</span>
    </>
  )
}

/** A link that looks like a button. */
export function LinkButton({ variant = 'quiet', className, size, ...rest }: LinkProps & { variant?: Variant; size?: ControlSize }) {
  return <Link {...rest} data-press className={buttonClass(variant, size, className)} />
}

/** Input styling without a width: 40px, a 1px edge, 15px text. Focus is a 2px accent ring drawn as a shadow, so nothing jumps. */
export const inputBase =
  'control rounded-control border border-line-strong bg-surface px-3 text-[15px] text-ink placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_1px_var(--color-accent)] focus:outline-none disabled:bg-surface-2'
/** Full-width input. */
export const inputClass = `${inputBase} w-full`
/** Textareas need vertical padding that a fixed-height input does not. */
export const textareaClass = `${inputClass} py-2 leading-6`
/** A search field: no border, a soft fill. Put a 16px search icon inside it at the left. */
export const searchClass =
  'control w-full rounded-control border-0 bg-surface-2 pl-9 pr-3 text-[15px] text-ink placeholder:text-faint focus:shadow-[0_0_0_2px_var(--color-accent)] focus:outline-none'
/** A choice that reads as text with a small arrow: "All students", "By student". For a native select. */
export const textSelectClass = 'text-label control cursor-pointer rounded-control border-0 bg-transparent pr-1 text-heading hover:text-accent focus:outline-none focus-visible:shadow-[0_0_0_2px_var(--color-accent)]'

/** A label above a field. A hint under it is for the few places where eight words prevent a mistake. */
export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="text-label mb-1 block text-heading">{label}</span>
      {children}
      {hint && <span className="text-caption mt-1 block text-muted">{hint}</span>}
    </label>
  )
}

/** A checkbox whose whole row can be pressed: at least 44px tall, with the box at 20. */
export function CheckRow({
  checked,
  onChange,
  disabled,
  children,
  hint,
  className,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  children: ReactNode
  hint?: ReactNode
  className?: string
}) {
  return (
    <label className={cx('check-row text-body', className)}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        {children}
        {hint && <span className="text-caption block text-muted">{hint}</span>}
      </span>
    </label>
  )
}

/** A heading that opens and closes what is under it. Everything in it is a real button. */
export function Disclosure({ label, children, start = false, className, count }: { label: ReactNode; children: ReactNode; start?: boolean; className?: string; count?: number }) {
  const reveal = useReveal(start)
  return (
    <div className={className}>
      <button type="button" {...reveal.button} className="text-label flex min-h-10 items-center gap-1 rounded-control text-muted hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        <ChevronRight size={16} strokeWidth={1.75} className="motion-chevron shrink-0" aria-hidden />
        {label}
        {count !== undefined && ` · ${count}`}
      </button>
      <Reveal open={reveal.open} id={reveal.id}>
        {children}
      </Reveal>
    </div>
  )
}

/**
 * A long card that starts closed on a phone, so the page is not a wall, and is
 * simply shown where there is room. Nothing is removed: one press opens it in place.
 */
export function PhoneFold({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  const wide = useMediaQuery('(min-width: 40rem)')
  const reveal = useReveal(false)
  if (wide) return <>{children}</>
  return (
    <div className="min-w-0">
      <button type="button" {...reveal.button} className="text-section flex min-h-11 w-full items-center gap-1 text-left">
        <ChevronRight size={20} strokeWidth={1.75} className="motion-chevron shrink-0 text-muted" aria-hidden />
        <span className="font-display">
          {reveal.open ? `Hide ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label}
          {!reveal.open && count !== undefined && <span className="nums text-caption ml-2 text-muted">{count}</span>}
        </span>
      </button>
      <Reveal open={reveal.open} id={reveal.id}>
        <div className="pt-3">{children}</div>
      </Reveal>
    </div>
  )
}

// ── Pills, chips and tags ───────────────────────────────────────────────────

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'accent'

/** A tone colours text. Nothing is filled. */
const TONE: Record<Tone, string> = {
  good: 'text-good',
  warn: 'text-warn',
  bad: 'text-bad',
  neutral: 'text-muted',
  accent: 'text-accent',
}

/** A short word about something, as caption text in its tone. It was a filled pill once; nothing is filled now. */
export function Pill({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('text-caption inline-flex items-center gap-1 whitespace-nowrap', TONE[tone], className)}>{children}</span>
}

export const STATUS_LABEL: Record<StudentStatus, string> = { behind: 'Behind', slipping: 'Slipping', on_track: 'On track', new: 'New' }
/** The dot's colour for each status. */
export const STATUS_DOT: Record<StudentStatus, string> = { behind: 'bg-bad', slipping: 'bg-warn', on_track: 'bg-good', new: 'bg-accent' }

/** How a student is doing: an 8px dot and a word. Only "Behind" is in colour. The status itself comes from lib/derive.ts. */
export function Status({ status, className }: { status: StudentStatus; className?: string }) {
  // The rule behind the word, in the words shared/attention.ts builds from its own numbers.
  return (
    <span data-status={status} title={ATTENTION_RULE[status]} aria-description={ATTENTION_RULE[status]} className={cx('text-caption inline-flex items-center gap-2 whitespace-nowrap', status === 'behind' ? 'text-bad' : 'text-muted', className)}>
      <span aria-hidden className={cx('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[status])} />
      {STATUS_LABEL[status]}
    </span>
  )
}
/** Any state as a dot and a word: "Connected", "Off". */
export function StateDot({ tone, children }: { tone: Tone; children: ReactNode }) {
  const dot = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-line-strong', accent: 'bg-accent' }[tone]
  return (
    <span className={cx('text-caption inline-flex items-center gap-2 whitespace-nowrap', tone === 'bad' ? 'text-bad' : 'text-muted')}>
      <span aria-hidden className={cx('h-2 w-2 shrink-0 rounded-full', dot)} />
      {children}
    </span>
  )
}

/** What kind of thing a row is, as a 16px icon. The name is read out and shown as a tooltip. */
export type Kind = 'reminder' | 'report' | 'notes' | 'task' | 'reply' | 'weekly' | 'file' | 'college' | 'template' | 'times'
export const KIND: Record<Kind, { icon: LucideIcon; name: string }> = {
  reminder: { icon: Bell, name: 'Reminder' },
  report: { icon: FileText, name: 'Parent update' },
  notes: { icon: NotebookPen, name: 'Meeting notes' },
  task: { icon: CircleCheck, name: 'Task' },
  reply: { icon: CornerUpLeft, name: 'Reply' },
  weekly: { icon: MessageSquare, name: 'Weekly text' },
  file: { icon: Paperclip, name: 'File' },
  college: { icon: GraduationCap, name: 'College' },
  template: { icon: LayoutTemplate, name: 'Template' },
  times: { icon: CalendarClock, name: 'Meeting times' },
}
export function KindIcon({ kind, name, className }: { kind: Kind; /** Said in place of the kind's own name: "Recap". */ name?: string; className?: string }) {
  const { icon: Icon, name: own } = KIND[kind]
  return (
    <span title={name ?? own} data-kind={kind} className={cx('inline-flex shrink-0 text-muted', className)}>
      <Icon size={16} strokeWidth={1.75} aria-hidden />
      <span className="sr-only">{name ?? own}</span>
    </span>
  )
}

/** How late something is, in red words: "10 days late". */
export function Late({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('nums text-caption whitespace-nowrap text-bad', className)}>{children}</span>
}

/** Marks AI-written content: the spark, with where it came from as its tooltip. Sample text is never passed off as AI output: its spark is amber and says so. */
export function AiTag({ source, children }: { source?: AiSource; children?: ReactNode }) {
  const arrived = useAiArrival()
  if (source?.kind === 'placeholder') {
    return (
      <span title={source.reason} className="text-caption inline-flex items-center gap-1 whitespace-nowrap text-warn">
        <Spark size={12} className="text-warn" />
        Sample
      </span>
    )
  }
  return (
    <span className="text-caption inline-flex items-center gap-1 whitespace-nowrap text-muted">
      <Spark size={12} motion={arrived ? 'turn' : undefined} title={source ? `Drafted by the assistant · ${source.model}` : 'Drafted by the assistant'} />
      {children}
    </span>
  )
}

/** One caption that says a draft is sample text. Said once, never as a banner. */
export function PlaceholderNote({ source }: { source?: AiSource }) {
  if (source?.kind !== 'placeholder') return null
  return (
    <p title={source.reason} className="text-caption text-warn">
      Sample text, not from the AI.
    </p>
  )
}

/** The review state of an AI draft: a green check and "Approved", or "Discarded". Something still waiting says nothing: its Approve button does. */
export function ReviewTag({ review, approvedLabel = 'Approved' }: { review: Review; approvedLabel?: string }) {
  // Fades in when a draft is approved while it is on screen, not for drafts approved earlier.
  const first = useRef(review)
  if (review === 'approved')
    return (
      <span className={cx('text-caption inline-flex items-center gap-1 whitespace-nowrap text-good', first.current !== 'approved' && 'motion-fade')}>
        <Check size={16} strokeWidth={2} aria-hidden />
        {approvedLabel}
      </span>
    )
  if (review === 'dismissed') return <span className="text-caption whitespace-nowrap text-muted">Discarded</span>
  return null
}

/** "Approved by Sarah Lindqvist, Nov 22, 3:14 PM". */
export function ApprovalStamp({ approval }: { approval?: Approval }) {
  if (!approval) return null
  return (
    <span className="text-caption text-muted">
      Approved by {approval.by}, {formatTimestamp(approval.at)}
    </span>
  )
}

/** Shown when the AI endpoint answered with an error (a refusal, a cut-off draft, a rate limit). */
export function AiErrorNote({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="text-body text-bad">
      No draft was produced. {message}
    </p>
  )
}

// ── Dates, progress, check marks ────────────────────────────────────────────

/** The moving part of a progress bar. `value` is 0 to 1. */
function Fill({ value, className }: { value: number; className: string }) {
  return <div className={cx('motion-progress motion-bar-draw h-1 w-full', className)} style={{ transform: `scaleX(${Math.min(1, Math.max(0, value))})` }} />
}

/** How far something that takes a while has got. `done` of `total`, or 0 to 1 when `total` is left out. */
export function ProgressBar({ label, done, total = 1, className }: { label: string; done: number; total?: number; className?: string }) {
  const value = total ? done / total : 0
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className={cx('h-1 overflow-hidden rounded-full bg-track', className)}>
      <Fill value={value} className="bg-accent" />
    </div>
  )
}

/** Progress as a small ring: "5/15" beside it is the caller's. Draws once. */
export function ProgressRing({ done, total, size = 28, className }: { done: number; total: number; size?: number; className?: string }) {
  const share = total ? Math.min(1, done / total) : 0
  return (
    <svg role="img" aria-label={`${done} of ${total} done`} viewBox="0 0 36 36" width={size} height={size} className={cx('shrink-0 -rotate-90', className)}>
      <circle cx="18" cy="18" r="15.9155" fill="none" strokeWidth="3.5" className="stroke-track" />
      {share > 0 && <circle cx="18" cy="18" r="15.9155" fill="none" strokeWidth="3.5" strokeLinecap="round" pathLength={100} strokeDasharray={`${share * 100} 100`} className="motion-ring stroke-primary" />}
    </svg>
  )
}

/** The check mark is always there, and is drawn (see `motion-check`) when the task is ticked. */
const check = (done: boolean) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path className="motion-check" data-done={done} d="M2.5 6.5l2.5 2.5 4.5-5" />
  </svg>
)

/**
 * A task's check mark. Hollow circle when open, filled green with a check when
 * done, red outline when late. A button when `onToggle` is given.
 */
export function CheckCircle({ done, late, label, onToggle }: { done: boolean; late?: boolean; label: string; onToggle?: () => void }) {
  const circle = (
    <span
      className={cx(
        'flex h-6 w-6 items-center justify-center rounded-full border-2 text-surface',
        done ? 'border-good-bar bg-good-bar' : late ? 'border-bad-bar bg-surface' : 'border-line-strong bg-surface',
      )}
    >
      {check(done)}
    </span>
  )
  if (!onToggle) return <span className="flex h-6 w-6 shrink-0 items-center justify-center">{circle}</span>
  return (
    <button type="button" onClick={onToggle} aria-label={`${done ? 'Mark not done' : 'Mark done'}: ${label}`} aria-pressed={done} className="-m-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
      {circle}
    </button>
  )
}

// ── Tabs, segmented control, filter chips ───────────────────────────────────

/** Moves focus and selection with the arrow keys, Home and End. */
function arrowNav<T extends string>(e: KeyboardEvent, keys: T[], current: T, select: (key: T) => void) {
  const i = keys.indexOf(current)
  const next =
    e.key === 'ArrowRight' || e.key === 'ArrowDown'
      ? keys[(i + 1) % keys.length]
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
        ? keys[(i - 1 + keys.length) % keys.length]
        : e.key === 'Home'
          ? keys[0]
          : e.key === 'End'
            ? keys.at(-1)
            : undefined
  if (next === undefined) return
  e.preventDefault()
  select(next)
  const group = e.currentTarget as HTMLElement
  requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-key="${next}"]`)?.focus())
}

export interface TabItem<T extends string = string> {
  key: T
  label: string
  count?: number
}

/** Reads the current tab from the URL (`?tab=`), falling back to the first. */
export function useTab<T extends string>(tabs: TabItem<T>[], param = 'tab'): T {
  const [params] = useSearchParams()
  const value = params.get(param) as T | null
  return value && tabs.some((t) => t.key === value) ? value : tabs[0].key
}

/** What is chosen in a row of tabs, filters or section links. */
const CHOSEN = '[aria-selected="true"], [aria-current="page"], [aria-current="true"], [aria-pressed="true"]'
/** How far a cut edge fades, and how far the chosen item is kept from it. */
const FADE = 56
/** The width of the arrow at a cut edge. */
const ARROW = 28

/**
 * One row of tabs, filters or links that scrolls sideways when it does not
 * fit. An edge with more past it fades out under an arrow that scrolls that
 * way; no scrollbar is drawn. The chosen item is brought
 * clear of the fade when the row opens and whenever the choice changes, and a
 * row whose first item is chosen rests at its start, so the first is never cut.
 * `watch` is anything that changes when the choice or the items do.
 */
export function ScrollRow({ as: Tag = 'div', listRef, watch, className, outerClassName, children, ...rest }: HTMLAttributes<HTMLElement> & { as?: 'div' | 'ul' | 'nav'; listRef?: RefObject<HTMLDivElement | null>; watch?: unknown; outerClassName?: string }) {
  const own = useRef<HTMLDivElement>(null)
  const list = listRef ?? own
  const [more, setMore] = useState({ left: false, right: false })
  // The chosen item is kept clear of the arrows. Run before paint, and again when the row or an item changes size (a font arriving).
  const keep = useCallback(() => {
    const box = list.current
    const el = box?.querySelector<HTMLElement>(CHOSEN)
    if (!box || !el || box.scrollWidth <= box.clientWidth + 1) return
    // Measured from the row's own start, whatever the item is nested in.
    const start = el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft
    const end = start + el.offsetWidth
    if (start <= FADE) box.scrollLeft = 0
    else if (start < box.scrollLeft + ARROW) box.scrollLeft = start - FADE
    else if (end > box.scrollLeft + box.clientWidth - ARROW) box.scrollLeft = end - box.clientWidth + FADE
  }, [list])
  useLayoutEffect(keep, [keep, watch])
  useEffect(() => {
    const box = list.current
    if (!box) return
    const measure = () => {
      // A row that has become a column (Documents' places at laptop width) has nothing to scroll to.
      const column = getComputedStyle(box).flexDirection === 'column'
      const left = !column && box.scrollLeft > 1
      const right = !column && box.scrollLeft + box.clientWidth < box.scrollWidth - 1
      setMore((was) => (was.left === left && was.right === right ? was : { left, right }))
    }
    measure()
    box.addEventListener('scroll', measure, { passive: true })
    const size = new ResizeObserver(() => {
      keep()
      measure()
    })
    size.observe(box)
    for (const child of box.children) size.observe(child)
    return () => {
      box.removeEventListener('scroll', measure)
      size.disconnect()
    }
  }, [list, watch, keep])
  const by = (way: 1 | -1) => list.current?.scrollBy({ left: way * Math.max(120, list.current.clientWidth * 0.6), behavior: reducedMotion() ? 'auto' : 'smooth' })
  const arrow = 'absolute inset-y-0 z-[1] flex w-7 items-center text-muted hover:text-heading'
  const Row = Tag as 'div'
  return (
    <div data-scroll-row data-more={more.left && more.right ? 'both' : more.left ? 'left' : more.right ? 'right' : undefined} className={cx('relative min-w-0 max-w-full', outerClassName)}>
      <Row
        {...rest}
        ref={list}
        className={cx('relative flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', more.left && 'mask-l-from-[calc(100%-3.5rem)]', more.right && 'mask-r-from-[calc(100%-3.5rem)]', className)}
      >
        {children}
      </Row>
      {/* The sign that there is more, and a way there for a mouse. The keyboard has the arrow keys, so Tab skips these. */}
      {more.left && (
        <button type="button" tabIndex={-1} aria-label="Show earlier" title="Show earlier" onClick={() => by(-1)} className={cx(arrow, 'left-0 justify-start')}>
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
        </button>
      )}
      {more.right && (
        <button type="button" tabIndex={-1} aria-label="Show more" title="Show more" onClick={() => by(1)} className={cx(arrow, 'right-0 justify-end')}>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
        </button>
      )}
    </div>
  )
}

/** Tabs kept in the URL, so a link can point at one. Arrow keys move between them. */
export function Tabs<T extends string>({ tabs, param = 'tab', label, counts, size }: { tabs: TabItem<T>[]; param?: string; label: string; size?: ControlSize; /** `always`: every tab shows its count, and a tab with nothing in it is muted, not hidden. For tabs that sort one list. */ counts?: 'always' }) {
  const [params, setParams] = useSearchParams()
  const current = useTab(tabs, param)
  const select = (key: T) => {
    const next = new URLSearchParams(params)
    if (key === tabs[0].key) next.delete(param)
    else next.set(param, key)
    setParams(next, { replace: true })
  }
  const list = useRef<HTMLDivElement>(null)
  const marker = useMarker(list, '[aria-selected="true"]', current)
  return (
    <ScrollRow listRef={list} watch={`${current}:${tabs.length}`} role="tablist" aria-label={label} className={size === 'sm' ? 'gap-4' : 'gap-6'} onKeyDown={(e) => arrowNav(e, tabs.map((t) => t.key), current, select)}>
      {/* One underline that slides between the tabs. */}
      {marker && <span aria-hidden className="motion-marker absolute bottom-0 left-0 h-0.5 w-px bg-primary" style={{ transform: `translateX(${marker.x}px) scaleX(${marker.width})` }} />}
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          data-key={t.key}
          aria-selected={current === t.key}
          tabIndex={current === t.key ? 0 : -1}
          onClick={() => select(t.key)}
          className={cx(size === 'sm' ? 'text-caption control-sm gap-1.5 font-medium' : 'text-label control gap-2', 'inline-flex shrink-0 items-center whitespace-nowrap', current === t.key ? 'text-heading' : 'text-muted hover:text-heading')}
        >
          {t.label}
          {/* The one filled pill in the product: the count on the selected tab. Elsewhere a count is caption text. */}
          {t.count !== undefined && (t.count > 0 || counts === 'always') && (
            <span className={cx('nums text-caption', current === t.key && t.count > 0 ? 'rounded-full bg-accent-soft-2 px-2 text-accent-hover' : 'text-muted')}>{t.count}</span>
          )}
        </button>
      ))}
    </ScrollRow>
  )
}

/** What a tab shows. It cross-fades when the tab changes. */
export function TabPanel({ tab, label, children }: { tab: string; label: string; children: ReactNode }) {
  return (
    <div key={tab} role="tabpanel" aria-label={label} className="motion-page flex min-w-0 flex-col gap-6">
      {children}
    </div>
  )
}

/** A small set of exclusive choices. Arrow keys move between them. */
/** `disabled`: an option shown but not choosable (greyed out, skipped by the arrow keys). Say why beside the control. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, size }: { options: { value: T; label: string; disabled?: boolean }[]; value: T; onChange: (value: T) => void; label: string; size?: ControlSize }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex rounded-control bg-surface-2', size === 'sm' ? 'gap-0.5 p-0.5' : 'p-1')} onKeyDown={(e) => arrowNav(e, options.filter((o) => !o.disabled).map((o) => o.value), value, onChange)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          data-key={o.value}
          aria-checked={value === o.value}
          tabIndex={value === o.value ? 0 : -1}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(size === 'sm' ? 'text-caption min-h-7 rounded-md px-2.5 font-medium pointer-coarse:min-h-11 pointer-coarse:min-w-11' : 'text-label min-h-8 rounded-md px-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11', 'disabled:cursor-not-allowed disabled:opacity-45', value === o.value ? 'bg-surface text-heading shadow-float-sm' : 'text-muted enabled:hover:text-heading')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A row of text filters with caption counts. One is always selected: it is in the heading colour and underlined. */
export function FilterChips<T extends string>({ options, value, onChange, label, size }: { options: { value: T; label: string; count?: number }[]; value: T; onChange: (value: T) => void; label: string; size?: ControlSize }) {
  return (
    <div role="group" aria-label={label} className={cx('flex flex-wrap', size === 'sm' ? 'gap-x-3' : 'gap-x-4')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(size === 'sm' ? 'text-caption control-sm font-medium' : 'text-label min-h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11', 'inline-flex items-center gap-1 whitespace-nowrap', value === o.value ? 'text-heading' : 'text-muted hover:text-heading')}
        >
          <span className={value === o.value ? 'underline decoration-primary decoration-2 underline-offset-8' : undefined}>{o.label}</span>
          {o.count !== undefined && <span className="nums text-caption text-muted">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

// ── Notifications ───────────────────────────────────────────────────────────

const ToastContext = createContext<(message: string) => void>(() => {})

/** Call with a message to confirm what just happened. */
export const useToast = () => useContext(ToastContext)

/**
 * The one small notification. One line: 32px tall with a mouse, 36px under a
 * finger, at most 320px wide. A longer sentence is cut with an ellipsis and
 * opens in full on hover and on focus; a screen reader always gets all of it.
 */
const NOTICE =
  'group/notice text-caption pointer-events-auto relative flex min-h-8 w-fit max-w-[320px] items-start gap-2 rounded-control px-3 py-[7px] shadow-float outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface pointer-coarse:min-h-9 pointer-coarse:py-[9px]'
const NOTICE_TONE = { plain: 'bg-primary text-on-primary', alert: 'bg-bad text-on-primary' } as const
/** The sentence: one line, cut, and whole while the notification is hovered or holds the focus. */
const NOTICE_TEXT = 'nums min-w-0 flex-1 truncate group-hover/notice:whitespace-normal group-hover/notice:[overflow-wrap:anywhere] group-focus-within/notice:whitespace-normal group-focus-within/notice:[overflow-wrap:anywhere]'
/** The action is a text link at the right, never a button shape. Under a finger its target is 44px tall. */
const NOTICE_ACTION =
  'relative shrink-0 whitespace-nowrap font-semibold underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-on-primary rounded-[2px] disabled:opacity-60 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-[""]'

/**
 * One notification. `stays` puts a close button on it; a passing one leaves by
 * itself after `ms`, and waits while it is hovered or holds the focus so a
 * sentence being read is not taken away.
 */
export function NoticeLine({
  children,
  tone = 'plain',
  stays,
  ms,
  onClose,
  leaving,
  lead,
  action,
}: {
  children: ReactNode
  tone?: keyof typeof NOTICE_TONE
  stays?: boolean
  ms?: number
  onClose?: () => void
  leaving?: boolean
  /** The countdown ring. */
  lead?: ReactNode
  action?: { label: string; onPress: () => void; disabled?: boolean }
}) {
  const text = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState(false)
  const [held, setHeld] = useState(false)
  // A press on a cut sentence opens it in place, for a touch screen that has no hover; a second press closes it.
  const [opened, setOpened] = useState(false)
  useLayoutEffect(() => {
    const el = text.current
    if (el && !opened) setCut(el.scrollWidth > el.clientWidth + 1)
  }, [children, opened])
  useEffect(() => {
    if (stays || !ms || held || opened || !onClose) return
    const timer = setTimeout(onClose, ms)
    return () => clearTimeout(timer)
  }, [stays, ms, held, opened]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      data-notice={tone}
      role={tone === 'alert' ? 'alert' : undefined}
      inert={leaving}
      // A cut sentence can be read in full from the keyboard: the line takes the focus and opens.
      tabIndex={cut && !action && !stays ? 0 : undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cx(NOTICE, NOTICE_TONE[tone], leaving ? 'motion-toast-out' : 'motion-toast')}
    >
      {lead}
      <span ref={text} data-opened={opened || undefined} className={cx(NOTICE_TEXT, opened && 'whitespace-normal [overflow-wrap:anywhere]', (cut || opened) && 'cursor-pointer')} onClick={cut || opened ? () => setOpened(!opened) : undefined}>
        {children}
      </span>
      {action && (
        <button type="button" disabled={action.disabled} className={NOTICE_ACTION} onClick={action.onPress}>
          {action.label}
        </button>
      )}
      {stays && onClose && (
        <button type="button" aria-label="Close" title="Close" className={cx(NOTICE_ACTION, '-mr-1 flex size-[18px] items-center justify-center no-underline')} onClick={onClose}>
          <X size={14} strokeWidth={2} aria-hidden />
        </button>
      )}
    </div>
  )
}

/** The ten seconds of a queued message, or of all the messages one press queued: it runs the send when they end. Draws nothing. */
function HoldRunner({ messageId, sendAfter, also, onDone }: { messageId: string; sendAfter: string; also?: string[]; onDone: () => void }) {
  const ids = also ? [messageId, ...also] : [messageId]
  // Undone somewhere else, on the approval card.
  const cancelled = useStore((s) => ids.every((id) => s.data.outbox.some((m) => m.id === id && m.status === 'cancelled')))
  useEffect(() => {
    if (cancelled) {
      onDone()
      return
    }
    const timer = setTimeout(
      () => {
        // An email that has just gone has a conversation to watch for replies.
        void runDispatch().then((sent) => {
          if (sent > 0) void checkReplies()
        })
        setTimeout(onDone, 1500)
      },
      Math.max(0, Date.parse(sendAfter) - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [cancelled, sendAfter]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

/**
 * The countdown of one message, or of every message one press queued (`also`):
 * then it is one notice, "2 messages, sending in 9s", and its Undo cancels them all.
 */
function QueueToast({ messageId, sendAfter, also, kept, link, onClose, leaving }: { messageId: string; sendAfter: string; also?: string[]; kept?: boolean; link?: 'with' | 'zoom' | 'without'; onClose: () => void; leaving?: boolean }) {
  const [now, setNow] = useState(Date.now())
  const [opened] = useState(() => new Date().toISOString())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const open = Date.parse(sendAfter) > now
  // With several, the ones still going are counted.
  const ids = also ? [messageId, ...also] : [messageId]
  const going = useStore((s) => ids.filter((id) => !s.data.outbox.some((m) => m.id === id && m.status === 'cancelled')).join())
  const left = going ? going.split(',') : []
  // On a channel that is not connected, the notice says it was approved to send by hand, never that it is being sent.
  const channel = useStore((s) => s.data.outbox.find((m) => m.id === messageId)?.channel) ?? 'text'
  // Reminders the owner's switch queued name who they go to: nobody pressed anything for them.
  const automaticTo = useStore((s) => {
    const rows = left.map((id) => s.data.outbox.find((m) => m.id === id))
    return rows.length > 0 && rows.every((m) => m?.trigger === 'automatic') ? rows.map((m) => m!.toName).join('\n') : ''
  })
  const seconds = Math.max(0, Math.ceil((Date.parse(sendAfter) - now) / 1000))
  const label = canDeliver(channel) ? countdownLine(left.length, seconds, automaticTo ? automaticTo.split('\n') : undefined, link) : messageStatusLabel({ channel, status: 'queued', sendAfter }, now)
  return (
    <NoticeLine
      leaving={leaving}
      lead={open ? <HoldRing from={opened} until={sendAfter} size={14} className="mt-0.5" /> : undefined}
      action={
        open
          ? {
              label: 'Undo',
              disabled: busy,
              onPress: () => {
                setBusy(true)
                // Every message of the press, one after another: each is cancelled in the database and its draft comes back.
                void (async () => {
                  for (const id of left) await useStore.getState().cancelQueued(id)
                })()
                  .then(() => {
                    // The press also approved notes or tasks: they stay approved, and that is said, so it does not read as if everything was undone.
                    const said = undoneLine(kept === true)
                    if (said) notify(said)
                    onClose()
                  })
                  .catch((error: unknown) => {
                    setBusy(false)
                    notify(error instanceof Error ? error.message : 'Could not undo the message.')
                  })
              },
            }
          : undefined
      }
    >
      {label}
    </NoticeLine>
  )
}

function SkipUndoToast({ skipId, message, onClose, leaving }: { skipId: string; message: string; onClose: () => void; leaving?: boolean }) {
  const [busy, setBusy] = useState(false)
  return (
    <NoticeLine
      leaving={leaving}
      ms={10_000}
      onClose={onClose}
      action={{
        label: 'Undo',
        disabled: busy,
        onPress: () => {
          setBusy(true)
          void undoReminderSkip(skipId)
            .then(() => {
              useStore.setState((s) => ({ data: { ...s.data, reminderSkips: s.data.reminderSkips.filter((x) => x.id !== skipId) } }))
              onClose()
            })
            .catch((error: unknown) => {
              setBusy(false)
              notify(error instanceof Error ? error.message : 'Could not undo the skip.')
            })
        },
      }}
    >
      {message}
    </NoticeLine>
  )
}

/** What a notification must never cover: a decision bar, the phone's bottom bar, a filled button. */
const NOTICE_KEEP_CLEAR = '[data-decision-bar], [data-bottom-bar], button.bg-primary, a.bg-primary'

/**
 * Where the stack sits (lib/notices.ts has the rule). Measured while there is
 * something to show: the page area changes width beside the assistant and the
 * peek, and a decision bar comes and goes with the page.
 */
function useNoticePlace(stack: RefObject<HTMLDivElement | null>, active: boolean): CSSProperties | undefined {
  const [place, setPlace] = useState<{ left: number; bottom: number }>()
  useEffect(() => {
    if (!active) return
    const measure = () => {
      const el = stack.current
      if (!el) return
      const box = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
      const main = document.getElementById('main')
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const obstacles = [...document.querySelectorAll<HTMLElement>(NOTICE_KEEP_CLEAR)]
        .filter((o) => !o.closest('[data-notices], [data-sidebar], [data-styleguide-notices]'))
        .map((o) => o.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < viewport.height)
        .map(box)
      const next = noticePlace({
        viewport,
        page: main ? box(main.getBoundingClientRect()) : null,
        stack: { width: el.offsetWidth, height: el.offsetHeight },
        obstacles,
        laptop: window.matchMedia('(min-width: 1024px)').matches && Boolean(document.querySelector('[data-sidebar]')),
      })
      setPlace((was) => (was && was.left === next.left && was.bottom === next.bottom ? was : next))
    }
    measure()
    const timer = setInterval(measure, 200)
    window.addEventListener('resize', measure)
    return () => {
      clearInterval(timer)
      window.removeEventListener('resize', measure)
    }
  }, [stack, active])
  return active && place ? { left: place.left, bottom: place.bottom } : undefined
}

/** How long a closed notification is kept to be seen leaving. */
const TOAST_LEAVE_MS = 120

type Shown = { id: number; leaving?: boolean } & Notice

/** A countdown, a failed save and a message that was not sent are not pushed out by passing ones. */
const heldNotice = (n: Notice) => n.kind === 'queue' || n.kind === 'retry' || (n.kind === 'text' && n.alert === true)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Shown[]>([])
  const close = useCallback((id: number) => {
    setToasts((all) => all.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    // Kept for the moment it takes to leave. With reduced motion that is a plain fade, not a slide.
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), TOAST_LEAVE_MS)
  }, [])
  const push = useCallback((notice: Notice) => {
    const id = Date.now() + Math.random()
    setToasts((was) => {
      // A field that saves as it is typed in fails once a letter: the newest holds everything typed, so it replaces the others.
      // The same sentence twice is one notification.
      const all = [...was.filter((old) => !(old.kind === notice.kind && 'message' in old && 'message' in notice && old.message === notice.message)), { id, ...notice }]
      // At most three show. Passing ones that no longer fit leave; a held one that does not fit waits.
      const gone = new Set(showing(all.map((t) => ({ id: t.id, held: heldNotice(t) }))).gone.map((g) => g.id))
      return all.filter((t) => !gone.has(t.id))
    })
  }, [])
  const show = useCallback((message: string) => push({ kind: 'text', message }), [push])
  // The store reports failed saves and queued messages through lib/notify.
  useEffect(() => onNotify(push, true), [push])
  // Someone signed out: a line naming their families, or one that would act in their name, goes. A countdown ends by itself.
  useEffect(() => onClearNotices(() => setToasts((all) => all.filter((t) => t.kind === 'queue'))), [])
  const visible = new Set(showing(toasts.map((t) => ({ id: t.id, held: heldNotice(t) }))).show.map((t) => t.id))
  const stack = useRef<HTMLDivElement>(null)
  const place = useNoticePlace(stack, toasts.length > 0)
  return (
    <ToastContext.Provider value={show}>
      <ConfirmProvider>{children}</ConfirmProvider>
      {toasts.map((t) => t.kind === 'queue' && <HoldRunner key={t.id} messageId={t.messageId} sendAfter={t.sendAfter} also={t.also} onDone={() => close(t.id)} />)}
      {/* Bottom left of the page area, never over the sidebar; on a phone above the decision bar or the bottom bar. The first paint uses the classes, then useNoticePlace measures. */}
      <div
        ref={stack}
        data-notices
        role="status"
        aria-live="polite"
        style={place}
        className="pointer-events-none fixed bottom-4 left-4 z-[70] flex max-w-[calc(100vw-32px)] flex-col items-start gap-2 max-lg:bottom-[calc(64px+env(safe-area-inset-bottom))] lg:left-[264px]"
      >
        {toasts
          .filter((t) => visible.has(t.id))
          .map((t) =>
            t.kind === 'text' ? (
              <NoticeLine
                key={t.id}
                leaving={t.leaving}
                tone={t.alert ? 'alert' : 'plain'}
                stays={t.alert}
                // One with something to press is given longer to be pressed.
                ms={t.ms ?? (t.action ? 8000 : 5000)}
                onClose={() => close(t.id)}
                action={
                  t.action
                    ? {
                        label: t.action.label,
                        onPress: () => {
                          const { to, run } = t.action!
                          close(t.id)
                          run?.()
                          if (to) goTo(to)
                        },
                      }
                    : undefined
                }
              >
                {t.message}
              </NoticeLine>
            ) : t.kind === 'retry' ? (
              // A failed save stays until it is tried again or closed: it is the only place the change still is.
              <NoticeLine
                key={t.id}
                leaving={t.leaving}
                tone="alert"
                stays
                onClose={() => close(t.id)}
                action={{
                  label: 'Try again',
                  onPress: () => {
                    close(t.id)
                    t.retry()
                  },
                }}
              >
                {t.message}
              </NoticeLine>
            ) : t.kind === 'undo' ? (
              // Something was removed: what went, and "Undo" until the notification closes.
              <NoticeLine
                key={t.id}
                leaving={t.leaving}
                ms={10_000}
                onClose={() => close(t.id)}
                action={{
                  label: 'Undo',
                  onPress: () => {
                    close(t.id)
                    t.undo()
                  },
                }}
              >
                {t.message}
              </NoticeLine>
            ) : t.kind === 'skip_undo' ? (
              <SkipUndoToast key={t.id} leaving={t.leaving} skipId={t.skipId} message={t.message} onClose={() => close(t.id)} />
            ) : (
              <QueueToast key={t.id} leaving={t.leaving} messageId={t.messageId} sendAfter={t.sendAfter} also={t.also} kept={t.kept} link={t.link} onClose={() => close(t.id)} />
            ),
          )}
      </div>
    </ToastContext.Provider>
  )
}

/**
 * A text field that saves as it is typed in. While it has the focus it shows
 * what was typed, whatever the store holds: when a save fails the store undoes
 * its own copy, and without this each failure would take the typing with it.
 * The next letter sends the whole text again, and so does "Try again" on the
 * toast. Once the focus leaves, it shows what is saved.
 */
function useTyped<E extends HTMLTextAreaElement | HTMLInputElement>(value: string, onChange: ((event: ChangeEvent<E>) => void) | undefined, onBlur: ((event: FocusEvent<E>) => void) | undefined, onKeyDown: ((event: KeyboardEvent<E>) => void) | undefined) {
  const [typed, setTyped] = useState<string>()
  return {
    value: typed ?? value,
    onChange: (event: ChangeEvent<E>) => {
      setTyped(event.target.value)
      onChange?.(event)
    },
    onBlur: (event: FocusEvent<E>) => {
      setTyped(undefined)
      onBlur?.(event)
    },
    // Cmd/Ctrl+Enter approves from inside the field. What is approved is what the store holds, so if a failed
    // save left the store behind what is on screen, the text on screen is handed over first.
    onKeyDown: (event: KeyboardEvent<E>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && typed !== undefined && typed !== value) onChange?.({ ...event, target: event.currentTarget } as unknown as ChangeEvent<E>)
      onKeyDown?.(event)
    },
  }
}

export function TypedTextarea({ value, onChange, onBlur, onKeyDown, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: string }) {
  return <textarea {...rest} {...useTyped<HTMLTextAreaElement>(value, onChange, onBlur, onKeyDown)} />
}

export function TypedInput({ value, onChange, onBlur, onKeyDown, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string }) {
  return <input {...rest} {...useTyped<HTMLInputElement>(value, onChange, onBlur, onKeyDown)} />
}

// ── Modal ───────────────────────────────────────────────────────────────────

/**
 * A dialog for a form. Uses the native <dialog>, so focus is trapped and Escape
 * closes it. Focus starts on the element marked `data-autofocus`, and goes back
 * to what opened the dialog, or near it if that is gone. With `typed`, a press
 * outside does not close it, so what has been typed is not lost by a slip.
 */
export function Modal({ title, onClose, children, wide, typed, describedBy }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; typed?: boolean; describedBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const opener = useRef<Element>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    // Opened from a menu item, focus goes back to the menu's own button: the item will be gone.
    opener.current ??= focusOwner(document.activeElement)
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])
  useLayoutEffect(() => {
    const dialog = ref.current
    return () => {
      if (!dialog?.open) return
      const leave = reducedMotion() ? undefined : ghostOf(dialog)
      // After the dialog is really gone. In development React runs this once more while it is still there.
      queueMicrotask(() => {
        if (dialog.isConnected) return
        leave?.()
        if (!document.activeElement || document.activeElement === document.body) focusNear(opener.current)
      })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // Closed by whoever opened it, like every other way out.
      onCancel={(e) => {
        if (e.target !== ref.current) return
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && !typed && onClose()}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      className={cx('float m-auto w-[calc(100%-2rem)] p-0 text-ink', wide ? 'max-w-[720px]' : 'max-w-[520px]')}
    >
      <div className="flex items-center justify-between gap-3 px-6 pt-5">
        <h2 id={titleId} className="text-section min-w-0">
          {title}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-10 w-10 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading">
          <X size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      <div className="p-6 pt-4">{children}</div>
    </dialog>
  )
}

/**
 * The last row of a dialog: a line above, the one-line note at the left
 * ("Nothing is sent until you approve."), then Cancel and the filled action at
 * the bottom right.
 */
export function ModalFooter({ note, children, className }: { note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div data-modal-footer className={cx('-mx-6 -mb-6 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4', className)}>
      {note && <p className="text-caption mr-auto min-w-0 text-muted">{note}</p>}
      {children}
    </div>
  )
}

// ── Asking before something is lost ─────────────────────────────────────────

export interface ConfirmRequest {
  title: string
  /** What is lost, in words. */
  body: string
  /** The button: the action itself, such as "Delete file". */
  action: string
  /** A word that has to be typed first, and what is said when it is not right. */
  word?: string
  wrongWord?: string
}

/** Cancel has the focus, so pressing Enter by habit changes nothing. */
export function ConfirmDialog({ title, body, action, word, wrongWord, onAnswer }: ConfirmRequest & { onAnswer: (yes: boolean) => void }) {
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const bodyId = useId()
  const ready = !word || typed.trim() === word
  return (
    <Modal title={title} describedBy={bodyId} onClose={() => onAnswer(false)}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onAnswer(true)
        }}
      >
        <p id={bodyId} className="text-body text-ink">
          {body}
        </p>
        {word && (
          <Field label={`Type ${word} to confirm.`}>
            <input
              className={inputClass}
              value={typed}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={wrong && !ready}
              onChange={(e) => {
                setTyped(e.target.value)
                setWrong(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !ready) setWrong(true)
              }}
            />
          </Field>
        )}
        {wrong && !ready && (
          <p role="alert" className="text-caption text-bad">
            {wrongWord}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button data-autofocus onClick={() => onAnswer(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {action}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const ConfirmContext = createContext<(request: ConfirmRequest) => Promise<boolean>>(() => Promise.resolve(false))

/** Asks, and resolves to true when the person says yes: `if (!(await confirm({ … }))) return`. */
export const useConfirm = () => useContext(ConfirmContext)

function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<ConfirmRequest & { answer: (yes: boolean) => void }>()
  const confirm = useCallback((request: ConfirmRequest) => new Promise<boolean>((answer) => setAsking({ ...request, answer })), [])
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asking && (
        <ConfirmDialog
          {...asking}
          onAnswer={(yes) => {
            asking.answer(yes)
            setAsking(undefined)
          }}
        />
      )}
    </ConfirmContext.Provider>
  )
}

// ── AI helpers ──────────────────────────────────────────────────────────────

/** When the AI last finished. A draft that appears just after this has "arrived". */
let aiFinishedAt = 0
const ARRIVAL_MS = 1500

/**
 * True for a piece mounted just after the AI finished: the panel fades in and
 * the spark turns once. A draft that was already there when the page opened
 * does not animate.
 */
function useAiArrival(): boolean {
  const [arrived, setArrived] = useState(false)
  useLayoutEffect(() => {
    if (Date.now() - aiFinishedAt < ARRIVAL_MS) setArrived(true)
  }, [])
  return arrived
}

/**
 * Shown while the AI works: the spark pulsing slowly, and what it is doing in
 * words. `inline` is the small version for a line inside a row.
 */
export function Thinking({ label = 'AI is drafting…', inline }: { label?: string; inline?: boolean }) {
  useLayoutEffect(
    () => () => {
      aiFinishedAt = Date.now()
    },
    [],
  )
  return (
    <div role="status" className={cx('text-caption flex items-center gap-2 text-muted', !inline && 'py-3')}>
      <Spark size={inline ? 12 : 16} motion="work" />
      {label}
    </div>
  )
}

/**
 * Runs one of the async AI functions. Tracks whether it is in flight and keeps
 * the error message if it fails, for <AiErrorNote>.
 */
export function useAi(): { busy: boolean; error?: string; run: (work: () => Promise<void>) => Promise<void> } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // A second press while the first is still running (Enter twice, a double click) starts nothing.
  const [guard] = useState(onlyOne)
  const run = (work: () => Promise<void>) =>
    guard(async () => {
      setBusy(true)
      setError(undefined)
      try {
        await work()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
      } finally {
        aiFinishedAt = Date.now()
        setBusy(false)
      }
    }).then(() => undefined)
  return { busy, error, run }
}
