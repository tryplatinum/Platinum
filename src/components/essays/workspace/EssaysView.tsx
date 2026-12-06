// Screen B's `Essays` view inside a student: the whole application at a
// glance. The 56px summary row (three facts, no cards), the controls row, the
// grouped table, the reuse lines under an essay's name, and the one line of
// colleges with no essay yet. Layout only, to the contract in ./contract.ts:
// it holds no data, calls no service and knows no route. Every number, line
// and grouping comes from src/lib/essayProgress.ts; nothing is worked out here.
//
// Sizes are the reference's (design/reference/essay-workspace/StudentEssays.dc.html):
// the columns, the 56px summary, 32px group heads and 52px rows.

import { ListChecks, PanelRightOpen } from 'lucide-react'
import { ESSAY_STAGES, NEEDS_YOU_LABEL, STAGE_LABEL, type EssayFacts } from '../../../../shared/essayWorkspace'
import { countLine, filterEssays, groupEssays, lastChange, monthDay, needsYou, nextLine, overLine, planLine, reuseLine, stageOf, studentSummary, type EssayGroup } from '../../../lib/essayProgress'
import { Button, FilterChips, IconButton, SegmentedControl, cx } from '../../ui'
import type { EssayGroupBy, EssayListFilter, EssaysViewProps } from './contract'
import { STAGE_DOT, StageDot } from './stage'
import { SEGMENTED } from './StudentEssaysFrame'

/**
 * Essay, For, Stage, Words, Plan, Next, Last change, and the needs-you dot: the reference's columns.
 * The table is a size container (`@container`), so where it is narrower than the reference's 1040px
 * the Essay column keeps its 1040px width (184px) while Next gives way first, down to 120px, and then
 * Last change, down to 80px; only past both does the Essay column shrink. The fixed columns and the
 * seven 16px gaps are 532px: Next is what is left after Essay 184 and Last change 124, Last change
 * what is left after Essay 184 and Next 120.
 */
export const ESSAY_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_148px_104px_96px_60px_clamp(120px,100cqw_-_840px,200px)_clamp(80px,100cqw_-_836px,124px)_12px] items-center gap-x-4'

/**
 * A row's actions: out of sight until the row is hovered or has focus; always there under a finger.
 * They sit on a solid band of the row's own fill, with a 24px fade to its left, so the Last change
 * text under them fades out instead of being cut mid-word. `--acts` is that fill: the page's white
 * when the row is not hovered (a touch screen), the hover fill when it is.
 */
const ROW_ACTS = 'opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none'
const ACTS_BAND = "[--acts:var(--color-surface)] group-hover/row:[--acts:var(--color-surface-2)] group-focus-within/row:[--acts:var(--color-surface-2)] bg-(--acts) before:absolute before:inset-y-0 before:right-full before:w-6 before:bg-linear-to-r before:from-transparent before:to-(--acts) before:content-['']"

/** The row's hover fill: the row itself, square, no wider than the row (not the app's `row`, whose fill reaches past it). */
const ROW_FILL = 'relative isolate hover:bg-surface-2 focus-within:bg-surface-2'

/** A link inside a row: above the row's own button, so it can be pressed on its own. */
const IN_ROW_LINK = 'relative z-10 text-accent hover:underline focus-visible:underline'

const GROUP_BY: { value: EssayGroupBy; label: string }[] = [
  { value: 'deadline', label: 'Deadline' },
  { value: 'college', label: 'College' },
  { value: 'kind', label: 'Prompt kind' },
]

export function EssaysView(props: EssaysViewProps) {
  const { studentFirstName: first, essays, today, groupBy, onGroupBy, filter, onFilter, missing, onNewEssay } = props
  if (essays.length === 0) {
    return (
      <div data-essays-view className="mt-4 flex items-center gap-3">
        <span className="text-label font-normal text-muted">No essays yet</span>
        {/* Not filled: the frame already has the one filled button. */}
        <Button size="sm" onClick={() => onNewEssay()}>
          New essay
        </Button>
      </div>
    )
  }
  const shown = filterEssays(essays, filter, today)
  const groups = groupEssays(shown, groupBy, today)
  const filters: { value: EssayListFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'needs_you', label: 'Needs you' },
    { value: 'waiting', label: `Waiting on ${first}` },
    { value: 'stalled', label: 'Stalled' },
  ]
  return (
    <div data-essays-view>
      <Summary {...props} />
      <div className="mb-1 mt-2 flex flex-wrap items-center gap-2">
        <span className="text-caption text-muted">Group by</span>
        <span className={SEGMENTED}>
          <SegmentedControl size="sm" label="Group by" options={GROUP_BY} value={groupBy} onChange={onGroupBy} />
        </span>
        <span className="flex-1" />
        <FilterChips size="sm" label="Show" options={filters} value={filter} onChange={onFilter} />
      </div>
      <div role="table" aria-label={`${first}'s essays`} data-essay-table className="@container">
        <div role="rowgroup">
          <div role="row" className={cx(ESSAY_COLUMNS, 'text-caption h-7 text-muted')}>
            <span role="columnheader">Essay</span>
            <span role="columnheader">For</span>
            <span role="columnheader">Stage</span>
            <span role="columnheader">Words</span>
            <span role="columnheader">Plan</span>
            <span role="columnheader">Next</span>
            <span role="columnheader">Last change</span>
            <span role="columnheader">
              <span className="sr-only">Needs you</span>
            </span>
          </div>
        </div>
        {/* A filter with no rows keeps the column heads above its line. */}
        {shown.length === 0 ? (
          <div role="rowgroup">
            <p role="row" data-filter-empty className="text-caption mt-3 text-muted">
              <span role="cell">
                {FILTER_EMPTY[filter](first)}{' '}
                <button type="button" className="text-accent hover:underline" onClick={() => onFilter('all')}>
                  Show all
                </button>
              </span>
            </p>
          </div>
        ) : (
          <>
            {groups.map((g) => (
              <Group key={g.key} group={g} by={groupBy} {...props} />
            ))}
            <div className="border-t border-line" />
          </>
        )}
      </div>
      {missing.length > 0 && (
        <p data-missing className="text-caption mt-3 text-muted">
          No essays yet for:{' '}
          {missing.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ' · '}
              <button type="button" className="text-accent hover:underline" onClick={() => onNewEssay(c.id)}>
                {c.name}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

const FILTER_EMPTY: Record<EssayListFilter, (first: string) => string> = {
  all: () => 'No essays.',
  needs_you: () => 'No essays need you.',
  waiting: (first) => `No essays are waiting on ${first}.`,
  stalled: () => 'No essays have stalled.',
}

// ── The summary: one 56px row, three facts side by side, no cards ────────────

function Summary({ studentFirstName: first, essays, today, onFilter }: EssaysViewProps) {
  const s = studentSummary(essays, today)
  const next = s.nextDeadline
  return (
    <div data-summary className="mt-2 flex h-14 items-center gap-10">
      <div>
        <div className="flex items-center gap-3">
          <span className="text-label text-heading">{s.total === 1 ? '1 essay' : `${s.total} essays`}</span>
          {/* Five segments, each as wide as the number of essays at that stage. */}
          {/* The reference's 6px bar with a 3px radius; no radius token holds 3. */}
          <div data-stage-bar aria-hidden className="flex w-60 gap-0.5 overflow-hidden rounded-[3px]">
            {ESSAY_STAGES.filter((stage) => s.byStage[stage] > 0).map((stage) => (
              <div key={stage} data-segment={stage} title={`${s.byStage[stage]} ${STAGE_LABEL[stage].toLowerCase()}`} className={cx('h-1.5 transition-[flex-grow] duration-240 motion-reduce:transition-none', STAGE_DOT[stage])} style={{ flexGrow: s.byStage[stage], flexBasis: 0 }} />
            ))}
          </div>
        </div>
        <div className="text-caption mt-1 text-muted">{s.stageLine}</div>
      </div>
      <div>
        <div className="text-label text-heading">{next ? next.line : 'No deadline ahead'}</div>
        {next && <div className="text-caption mt-1 text-muted">{next.notFinalLine}</div>}
      </div>
      <span className="flex-1" />
      {/* As the reference: "N need you" is the link to its filter (plain at 0, where it would lead nowhere); who is waiting is a caption (the chips filter by it). */}
      <div className="text-right">
        <div>
          {s.needYou > 0 ? (
            <button type="button" data-summary-link="needs_you" className="text-label text-accent hover:underline" onClick={() => onFilter('needs_you')}>
              {s.needYou} need you
            </button>
          ) : (
            <span className="text-label text-heading">0 need you</span>
          )}
        </div>
        <div className="text-caption mt-1 text-muted">
          {s.waiting} waiting on {first}
          {s.stalled > 0 && ` · ${s.stalled} stalled`}
        </div>
      </div>
    </div>
  )
}

// ── A group and its rows ─────────────────────────────────────────────────────

/** The group's name, its date in the warn colour when the group warns. By prompt kind there is no date to colour. */
function GroupName({ group, by }: { group: EssayGroup; by: EssayGroupBy }) {
  if (!group.warn || by === 'kind') return <span>{group.name}</span>
  if (by === 'deadline') return <span className="text-warn">{group.name}</span>
  const cut = group.name.lastIndexOf(' · ')
  if (cut < 0) return <span>{group.name}</span>
  return (
    <span>
      {group.name.slice(0, cut)} · <span className="text-warn">{group.name.slice(cut + 3)}</span>
    </span>
  )
}

function Group({ group, by, ...props }: EssaysViewProps & { group: EssayGroup; by: EssayGroupBy }) {
  return (
    <div role="rowgroup" data-group={group.key}>
      <div role="row" data-group-head className="mt-3 flex h-8 items-center justify-between">
        <span role="rowheader" aria-colspan={8} className="text-caption flex w-full items-center justify-between font-semibold text-heading">
          <GroupName group={group} by={by} />
          <span className="font-normal text-muted">{group.finalLine}</span>
        </span>
      </div>
      {group.essays.map((e) => (
        <Row key={e.id} essay={e} by={by} {...props} />
      ))}
    </div>
  )
}

function Row({ essay: e, by, essays, today, now, onOpen, onOpenPlan, onPeek }: EssaysViewProps & { essay: EssayFacts; by: EssayGroupBy }) {
  const nameId = `essay-row-${e.id}`
  const reuse = reuseLine(e, essays)
  const words = countLine(e.count, e.limit)
  const next = nextLine(e, today)
  const last = lastChange(e, now)
  const why = needsYou(e)
  const plan = planLine(e)
  const stage = stageOf(e)
  return (
    <div role="row" data-essay-row={e.id} className={cx(ESSAY_COLUMNS, ROW_FILL, 'group/row h-13 border-t border-line')}>
      <span role="cell" className="min-w-0">
        {/* The whole row opens the essay: this button's press area covers the row. */}
        <button type="button" id={nameId} data-row-open className="text-label block max-w-full truncate text-left text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-control focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-accent)]" onClick={() => onOpen(e.id)}>
          {e.name}
        </button>
        {reuse ? <ReuseLine text={reuse.text} essay={reuse.essay} onOpen={onOpen} /> : e.prompt ? <span className="text-caption block truncate text-muted">{e.prompt}</span> : null}
      </span>
      <span role="cell" className="min-w-0">
        {/* With no target at all, the same words as groupEssays' group: "No college". */}
        {e.forName ? <span className="text-label block truncate font-normal">{e.forName}</span> : <span className="text-caption block text-muted">No college</span>}
        {by !== 'deadline' && e.deadline && <span className="text-caption block text-muted">{monthDay(e.deadline)}</span>}
      </span>
      <span role="cell" className="text-label flex items-center gap-1.5 whitespace-nowrap font-normal">
        <StageDot stage={stage} />
        {STAGE_LABEL[stage]}
      </span>
      <span role="cell" data-words>
        <span className={cx('nums block', e.count === 0 ? 'text-caption text-muted' : 'text-label font-normal', words.over > 0 && 'text-warn')}>{words.text}</span>
        {words.over > 0 ? (
          <span className="text-caption block text-warn">{overLine(words.over)}</span>
        ) : e.limit.max ? (
          <span aria-hidden className="mt-1 block h-1 rounded-xs bg-track">
            <span className={cx('block h-1 rounded-xs', words.tone === 'good' ? 'bg-good' : 'bg-accent')} style={{ width: `${Math.round(words.ratio * 100)}%` }} />
          </span>
        ) : null}
      </span>
      <span role="cell" className={cx('nums', plan === 'No plan' ? 'text-caption text-muted' : 'text-label font-normal')}>
        {plan}
      </span>
      <span role="cell" className="min-w-0">
        {next && (next.who ? (
          <>
            <span className="text-label block truncate font-normal">
              <span className="font-medium text-heading">{next.who}</span> · {next.what}
            </span>
            {next.when && <span className={cx('text-caption block', next.late ? 'text-warn' : 'text-muted')}>{next.when}</span>}
          </>
        ) : (
          <span className="text-caption block truncate text-muted">{next.what}</span>
        ))}
      </span>
      <span role="cell" className={cx('text-caption truncate', last.late ? 'text-warn' : 'text-muted')}>
        {last.text}
      </span>
      <span role="cell">
        {why && (
          <>
            <span aria-hidden data-needs-you={why} title={NEEDS_YOU_LABEL[why]} className="relative z-10 block h-2 w-2 rounded-full bg-accent" />
            <span className="sr-only">{NEEDS_YOU_LABEL[why]}</span>
          </>
        )}
        {/* Plan and Peek at the row's right end, on hover or focus. Not inside the row's button. */}
        <span data-row-acts className={cx('absolute inset-y-0 right-0 z-10 flex items-center gap-1 pl-1', ACTS_BAND, ROW_ACTS)}>
          <IconButton size="sm" label="Plan" aria-describedby={nameId} onClick={() => onOpenPlan(e.id)}>
            <ListChecks size={16} strokeWidth={1.75} aria-hidden />
          </IconButton>
          <IconButton size="sm" label="Peek" aria-describedby={nameId} onClick={() => onPeek(e.id)}>
            <PanelRightOpen size={16} strokeWidth={1.75} aria-hidden />
          </IconButton>
        </span>
      </span>
    </div>
  )
}

/** "Started from Why Halden", "Same kind of prompt as Why Halden (revising)": the essay's name is the link. */
function ReuseLine({ text, essay, onOpen }: { text: string; essay: { id: string; name: string }; onOpen: (id: string) => void }) {
  const at = text.indexOf(essay.name)
  const link = (
    <button type="button" className={IN_ROW_LINK} onClick={() => onOpen(essay.id)}>
      {essay.name}
    </button>
  )
  return (
    <span data-reuse className="text-caption block truncate text-muted">
      {at < 0 ? (
        <>
          {text} {link}
        </>
      ) : (
        <>
          {text.slice(0, at)}
          {link}
          {text.slice(at + essay.name.length)}
        </>
      )}
    </span>
  )
}
