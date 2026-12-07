// `Essays` in the sidebar: a home for every essay of the firm, in the pattern
// of a documents home (design/reference/essays-home/essays-home-prototype.html).
// Top to bottom: the heading line (`Essays`, the search, `New essay`), the
// band `Start a new essay`, one row of controls (the five-part status, the
// `Student`, `College` and `Due` menus, `Clear`, then `Sort` and `List | Grid`),
// the list or the grid, and the `Showing` line. J and K move through the rows
// and Enter opens one. Layout only, to the contract in ./contract.ts: it holds
// no data, calls no service and knows no route. Every row, count and choice
// comes from src/lib/essayHome.ts.
//
// Kept quiet on purpose: a row has at most two lines of text and one coloured
// thing (the amber dot, or a due date in the warn colour), and no button but `⋮`.

import { ChevronDown, ChevronRight, EllipsisVertical, Plus, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { HOME_DUES, HOME_DUE_LABEL, HOME_NEED_LABEL, HOME_SORTS, HOME_SORT_LABEL, HOME_STATUS_LABEL, NO_COLLEGE, NO_COLLEGE_LABEL, homeFiltered, type HomeRow, type HomeStatus } from '../../../lib/essayHome'
import { Menu, opensMenu, under, type MenuItem } from '../../files/browser/Menu'
import { Portrait } from '../../Portrait'
import { Button, IconButton, SegmentedControl, Skeleton, cx, searchClass } from '../../ui'
import type { EssayHomeViewProps } from './contract'

/**
 * The five columns and the menu: the essay takes most of what is left, the student the rest; status,
 * due, last edit and `⋮` keep their sizes. The list is a size container: under 40rem (a phone) the
 * row stacks and the heads are not drawn.
 */
export const HOME_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_auto] @min-[40rem]:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_9rem_6rem_7.5rem_2rem] items-center gap-x-4'

/** Under 40rem of list: the name and college, then the student, then the status and the due date on one line, `⋮` on the right. */
export const HOME_NARROW = {
  row: 'min-h-13 @max-[40rem]:gap-y-0.5 @max-[40rem]:py-2 @min-[40rem]:h-13',
  student: '@max-[40rem]:col-start-1 @max-[40rem]:row-start-2',
  status: 'flex items-center gap-3 @max-[40rem]:col-start-1 @max-[40rem]:row-start-3 @min-[40rem]:contents',
  edit: '@max-[40rem]:hidden',
  more: 'flex justify-end @max-[40rem]:col-start-2 @max-[40rem]:row-start-1 @max-[40rem]:row-span-3',
}

/** The row's hover fill: the row itself, square, no wider than the row. */
const ROW_FILL = 'relative isolate hover:bg-surface-2 focus-within:bg-surface-2'

/** The row J and K have reached: the app's selected row (`row`'s accent-soft fill and 2px primary edge), drawn square on the row itself. */
const ROW_REACHED = 'relative isolate bg-accent-soft shadow-[inset_2px_0_0_var(--color-primary)]'

/** A control of the row under the band: 32px, outlined, caption text. A menu that is set takes the accent-soft fill. */
const CONTROL = 'text-caption control-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border px-2.5 font-medium text-heading'
const UNSET = `${CONTROL} border-line-strong bg-surface hover:bg-surface-2`
const SET = `${CONTROL} border-accent bg-accent-soft`

/** A quiet group line: `Today`, `Previous 7 days`, `Earlier`, or a student's name. */
const GROUP_LINE = 'text-caption pb-1 pt-4 font-medium text-muted'

/** The page-shaped sheet of a card. */
const SHEET = 'flex flex-col gap-1 overflow-hidden rounded-control border border-paper-edge bg-paper transition-[border-color,box-shadow] group-hover:border-accent group-hover:shadow-[0_0_0_1px_var(--color-accent)] group-focus-visible:border-accent group-focus-visible:shadow-[0_0_0_1px_var(--color-accent)]'

const STATUS_PARTS: HomeStatus[] = ['all', 'read', 'answer', 'follow', 'final']

/** Focus is in a place that takes typing: J, K and Enter are its own there. */
function typing(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}

/** The row's `⋮` menu: these six, in this order, and nothing else. `Save as template` only when the page gives it a press. */
export function rowMenuItems(row: HomeRow, on: Pick<EssayHomeViewProps, 'onOpen' | 'onOpenPlan' | 'onGoToStudent' | 'onRename' | 'onSaveTemplate' | 'onRemind'>): MenuItem[] {
  const save = on.onSaveTemplate
  return [
    { label: 'Open', onChoose: () => on.onOpen(row) },
    { label: 'Open the plan', onChoose: () => on.onOpenPlan(row) },
    { label: 'Go to the student', onChoose: () => on.onGoToStudent(row) },
    { label: 'Rename', onChoose: () => on.onRename(row) },
    ...(save ? [{ label: 'Save as template', onChoose: () => save(row) }] : []),
    { label: 'Draft a reminder', onChoose: () => on.onRemind(row) },
  ]
}

/** Ruled lines in the shape of a page: a heading line, then `lines` lines of text. */
function Ruled({ lines }: { lines: number }) {
  return (
    <>
      <i aria-hidden className="mb-1 block h-1 w-3/5 shrink-0 rounded-full bg-line-strong" />
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} aria-hidden className="block h-0.5 shrink-0 rounded-full bg-thread" style={{ width: `${[100, 94, 88, 97, 72][i % 5]}%` }} />
      ))}
    </>
  )
}

/** One card of `Start a new essay`: a small page and its name under it. */
function StartCard({ id, name, onPress, children, dashed }: { id: string; name: string; onPress: () => void; children: ReactNode; dashed?: boolean }) {
  return (
    <button type="button" data-home-start={id} className="group flex w-24 shrink-0 flex-col gap-1.5 text-left focus-visible:outline-none!" onClick={onPress}>
      <span className={cx(SHEET, 'h-28 px-3 py-3.5', dashed && 'border-dashed bg-transparent')}>{children}</span>
      <span className="text-caption font-medium text-heading">{name}</span>
    </button>
  )
}

type Open = { kind: 'student' | 'college' | 'due' | 'sort'; at: ReturnType<typeof under> } | { kind: 'row'; at: ReturnType<typeof under>; row: HomeRow }

export function EssayHomeView(props: EssayHomeViewProps) {
  const { home, filters, sort, view, starts, loading, problem, onRetry, onOpen } = props
  const [reached, setReached] = useState(-1)
  const [menu, setMenu] = useState<Open>()
  const opens = useRef<(HTMLButtonElement | null)[]>([])
  const rows = home.rows
  const at = reached < rows.length ? reached : rows.length - 1
  const live = !loading && !problem
  const status = filters.status ?? 'all'
  const pressRow = (row: HomeRow) => onOpen(row, row.open === 'draft' ? undefined : row.open)

  // J and K move through the rows in the order they are listed; Enter opens the row reached.
  useEffect(() => {
    if (!live || rows.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return
      if (document.querySelector('dialog[open], [data-command-bar], [role="menu"]')) return
      const key = e.key.toLowerCase()
      if (key === 'j' || key === 'k') {
        e.preventDefault()
        const to = at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (key === 'j' ? 1 : -1)))
        setReached(to)
        opens.current[to]?.focus()
      } else if (e.key === 'Enter' && at >= 0 && (e.target === document.body || e.target === document.documentElement)) {
        // On a button, Enter is the button's own press.
        e.preventDefault()
        pressRow(rows[at])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // Subscribed again on every render: the handler reads what is on screen now.

  const heading = (
    // On a phone the line stays clear of New and Search at the top right, as every page's title does.
    <div data-home-top className="flex flex-wrap items-center gap-x-4 gap-y-3 max-lg:pr-24">
      <h1 className="text-section">Essays</h1>
      <label className="relative mx-auto block min-w-[min(100%,14rem)] max-w-160 flex-1">
        <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input data-home-search className={cx(searchClass, 'rounded-full')} type="search" placeholder="Search essays, students and colleges" aria-label="Search essays" value={filters.q ?? ''} onChange={(e) => props.onSearch(e.target.value)} />
      </label>
      {props.onNewEssay && (
        <Button data-home-new size="sm" variant="primary" onClick={props.onNewEssay}>
          New essay
        </Button>
      )}
    </div>
  )

  if (problem) {
    return (
      <div data-home-view className="flex flex-col gap-5">
        {heading}
        <div role="alert" data-home-problem className="flex flex-wrap items-center gap-3">
          <p className="text-caption text-bad">{problem}</p>
          {onRetry && (
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div data-home-view className="flex flex-col gap-5">
        {heading}
        <div role="status" aria-label="Loading" data-home-loading>
          {/* Shaped like what will arrive: the row of controls and three rows. */}
          <Skeleton className="h-8 w-96 max-w-full" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-13 items-center gap-4 border-b border-line">
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-3 w-1/5" />
              </div>
              <Skeleton className="h-3.5 w-28" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  const filtered = homeFiltered(filters)
  const studentName = filters.student ? home.students.find((s) => s.id === filters.student)?.name : undefined
  const collegeName = filters.college === NO_COLLEGE ? NO_COLLEGE_LABEL : filters.college
  const close = () => setMenu(undefined)

  const menuItems = (open: Open): MenuItem[] => {
    switch (open.kind) {
      case 'student':
        return [{ label: 'All students', current: !filters.student, onChoose: () => props.onStudent(undefined) }, ...home.students.map((s) => ({ label: s.name, current: s.id === filters.student, onChoose: () => props.onStudent(s.id) }))]
      case 'college':
        return [{ label: 'All colleges', current: !filters.college, onChoose: () => props.onCollege(undefined) }, ...home.colleges.map((c) => ({ label: c, current: c === filters.college, onChoose: () => props.onCollege(c) })), { label: NO_COLLEGE_LABEL, current: filters.college === NO_COLLEGE, onChoose: () => props.onCollege(NO_COLLEGE) }]
      case 'due':
        return [{ label: 'Any time', current: !filters.due, onChoose: () => props.onDue(undefined) }, ...HOME_DUES.map((d) => ({ label: HOME_DUE_LABEL[d], current: d === filters.due, onChoose: () => props.onDue(d) }))]
      case 'sort':
        return HOME_SORTS.map((s) => ({ label: HOME_SORT_LABEL[s], current: s === sort, onChoose: () => props.onSort(s) }))
      case 'row':
        return rowMenuItems(open.row, props)
    }
  }
  const menuLabel = (open: Open) => (open.kind === 'row' ? `More for ${open.row.name}` : open.kind === 'sort' ? 'Sort' : open.kind === 'student' ? 'Student' : open.kind === 'college' ? 'College' : 'Due')

  /** `Student`, `College`, `Due`: the one word unset, the value and the accent-soft fill when set. */
  const filterMenu = (kind: 'student' | 'college' | 'due', word: string, value: string | undefined) => (
    <button type="button" data-home-menu={kind} data-set={value ? true : undefined} {...opensMenu((el) => setMenu({ kind, at: under(el) }))} aria-expanded={menu?.kind === kind} aria-label={value ? `${word}: ${value}` : word} className={cx(value ? SET : UNSET, 'max-w-48')}>
      <span className="truncate">{value ?? word}</span>
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
    </button>
  )

  let index = 0
  const shown = rows.length
  return (
    <div data-home-view className="flex flex-col gap-5">
      {heading}

      <section data-home-band aria-label="Start a new essay" className="rounded-card bg-canvas px-4 py-3">
        <p className="text-caption text-muted">Start a new essay</p>
        <div className="flex gap-4 overflow-x-auto px-0.5 pb-0.5 pt-2.5">
          {props.onNewEssay && (
            <StartCard id="blank" name="Blank essay" onPress={props.onNewEssay}>
              <Plus size={28} strokeWidth={1.5} aria-hidden className="m-auto text-accent" />
            </StartCard>
          )}
          {starts.map((s) => (
            <StartCard key={s.id} id={s.id} name={s.name} onPress={() => props.onStart(s.id)}>
              <Ruled lines={12} />
            </StartCard>
          ))}
          {props.onAllTemplates && (
            <StartCard id="all-templates" name="All templates" onPress={props.onAllTemplates}>
              <ChevronRight size={20} strokeWidth={1.75} aria-hidden className="m-auto text-muted" />
            </StartCard>
          )}
          {props.onNewTemplate && (
            <StartCard id="new-template" name="New template" onPress={props.onNewTemplate} dashed>
              <Plus size={20} strokeWidth={1.5} aria-hidden className="m-auto text-accent" />
            </StartCard>
          )}
        </div>
      </section>

      {home.total === 0 ? (
        <div data-home-empty className="flex flex-wrap items-center gap-3 py-6">
          <p className="text-body text-muted">No essays yet.</p>
          {props.onNewEssay && (
            <Button size="sm" onClick={props.onNewEssay}>
              New essay
            </Button>
          )}
        </div>
      ) : (
        <div className="@container min-w-0">
          <div data-home-controls className="flex flex-wrap items-center gap-2">
            {/* On a phone the five parts keep their words whole and the control scrolls sideways. */}
            <div className="max-w-full overflow-x-auto whitespace-nowrap">
              <SegmentedControl size="sm" label="Status" value={status} onChange={props.onStatus} options={STATUS_PARTS.map((s) => ({ value: s, label: s === 'all' || s === 'final' || home.counts[s] === 0 ? HOME_STATUS_LABEL[s] : `${HOME_STATUS_LABEL[s]} ${home.counts[s]}` }))} />
            </div>
            {filterMenu('student', 'Student', studentName)}
            {filterMenu('college', 'College', collegeName)}
            {filterMenu('due', 'Due', filters.due ? HOME_DUE_LABEL[filters.due] : undefined)}
            {filtered && (
              <button type="button" data-home-clear className="text-caption control-sm inline-flex shrink-0 items-center px-2.5 font-medium text-accent hover:underline" onClick={props.onClear}>
                Clear
              </button>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <button type="button" data-home-menu="sort" {...opensMenu((el) => setMenu({ kind: 'sort', at: under(el) }))} aria-expanded={menu?.kind === 'sort'} className={UNSET}>
                Sort: {HOME_SORT_LABEL[sort]}
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
              </button>
              <SegmentedControl
                size="sm"
                label="View"
                value={view}
                onChange={props.onView}
                options={[
                  { value: 'list', label: 'List' },
                  { value: 'grid', label: 'Grid' },
                ]}
              />
            </div>
          </div>

          {shown === 0 ? (
            <div data-home-none className="flex flex-wrap items-center gap-3 py-6">
              <p className="text-body text-muted">No essays match.</p>
              <Button size="sm" onClick={props.onClear}>
                Clear
              </Button>
            </div>
          ) : view === 'grid' ? (
            <ul data-home-grid className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-5 pt-4">
              {rows.map((row) => {
                const i = index++
                return (
                  <li key={row.essayId}>
                    <button
                      ref={(el) => {
                        opens.current[i] = el
                      }}
                      type="button"
                      data-home-card={row.essayId}
                      aria-label={`${row.studentName}, ${row.name}`}
                      title={row.needLine}
                      className="group flex w-full flex-col gap-2 text-left focus-visible:outline-none!"
                      onFocus={() => setReached(i)}
                      onClick={() => pressRow(row)}
                    >
                      <span className={cx(SHEET, 'h-50 px-4 py-4.5')}>{row.count > 0 ? <Ruled lines={18} /> : <span className="text-caption text-muted">No draft yet</span>}</span>
                      <span className="flex min-w-0 items-center gap-1.5">
                        {row.need && <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />}
                        <span className="text-label truncate text-heading">{row.name}</span>
                      </span>
                      <span className="text-caption -mt-1.5 truncate text-muted">{row.lastEdit ? `${row.studentName} · ${row.lastEdit}` : row.studentName}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div data-home-list className="pt-2">
              <div data-home-heads aria-hidden className={cx(HOME_COLUMNS, 'text-caption hidden h-8 border-b border-line text-muted @min-[40rem]:grid')}>
                <span>Essay</span>
                <span>Student</span>
                <span>Status</span>
                <span>Due</span>
                <span>Last edit</span>
                <span />
              </div>
              {home.groups.map((g, gi) => (
                <section key={g.label ?? gi} data-home-group={g.label ?? ''} aria-label={g.label}>
                  {g.label && <h2 className={GROUP_LINE}>{g.label}</h2>}
                  <ul>
                    {g.rows.map((row) => {
                      const i = index++
                      return (
                        <Row
                          key={row.essayId}
                          row={row}
                          reached={i === at}
                          buttonRef={(el) => {
                            opens.current[i] = el
                          }}
                          onFocus={() => setReached(i)}
                          onPress={() => pressRow(row)}
                          onMore={(el) => setMenu({ kind: 'row', at: under(el), row })}
                          menuOpen={menu?.kind === 'row' && menu.row.essayId === row.essayId}
                        />
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          {shown > 0 && shown < home.total && (
            <p data-home-showing className="text-caption mt-3 text-muted">
              Showing {shown} of {home.total} essays
            </p>
          )}
        </div>
      )}
      {menu && <Menu label={menuLabel(menu)} items={menuItems(menu)} at={menu.at} onClose={close} search={menu.kind === 'student' && home.students.length > 8 ? 'Search students' : undefined} />}
    </div>
  )
}

function Row({ row, reached, buttonRef, onFocus, onPress, onMore, menuOpen }: { row: HomeRow; reached: boolean; buttonRef: (el: HTMLButtonElement | null) => void; onFocus: () => void; onPress: () => void; onMore: (el: HTMLElement) => void; menuOpen: boolean }) {
  const described = useId()
  return (
    <li data-home-row={row.essayId} data-open={row.open} data-selected={reached || undefined} className={cx(HOME_COLUMNS, reached ? ROW_REACHED : ROW_FILL, HOME_NARROW.row, 'border-b border-line')}>
      <span className="min-w-0">
        {/* The whole row opens the essay: this button's press area covers the row, and its ring is the row's. */}
        {/* `outline-none!`: index.css's unlayered :focus-visible outline would otherwise draw a second ring round the name. */}
        <button
          ref={buttonRef}
          type="button"
          data-row-open
          aria-label={`${row.studentName}, ${row.name}`}
          aria-describedby={row.needLine ? described : undefined}
          aria-current={reached || undefined}
          className="text-label block min-w-0 max-w-full truncate text-left text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none! focus-visible:after:rounded-control focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-accent)]"
          onFocus={onFocus}
          onClick={onPress}
        >
          {row.name}
        </button>
        {row.college && <span className="text-caption block truncate text-muted">{row.college}</span>}
      </span>
      <span data-student className={cx('flex min-w-0 items-center gap-2', HOME_NARROW.student)}>
        <Portrait name={row.studentName} id={row.studentId} size={24} />
        <span className="text-caption truncate text-ink">{row.studentName}</span>
      </span>
      <span data-status-due className={HOME_NARROW.status}>
        {row.need ? (
          // The queue's full line is the value's title and its row's description; it is not printed.
          <span data-status={row.need} title={row.needLine} className="text-caption inline-flex min-w-0 items-center gap-1.5 font-medium text-heading">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
            {HOME_NEED_LABEL[row.need]}
            {row.needLine && (
              <span id={described} hidden>
                {row.needLine}
              </span>
            )}
          </span>
        ) : (
          <span data-status="stage" className="text-caption truncate text-muted">
            {row.stage}
          </span>
        )}
        <span data-due className={cx('nums text-caption whitespace-nowrap', row.due ? (row.dueSoon ? 'text-warn' : 'text-ink') : 'text-muted @max-[40rem]:hidden')}>
          {row.due ?? '—'}
        </span>
      </span>
      <span data-edit className={cx('text-caption truncate text-muted', HOME_NARROW.edit)}>
        {row.lastEdit ?? '—'}
      </span>
      <span className={HOME_NARROW.more}>
        {/* Above the row's own button, so it can be pressed on its own. */}
        <IconButton size="sm" label={`More for ${row.name}`} data-row-more {...opensMenu(onMore)} aria-expanded={menuOpen} className="relative z-10">
          <EllipsisVertical size={16} strokeWidth={1.75} aria-hidden />
        </IconButton>
      </span>
    </li>
  )
}
