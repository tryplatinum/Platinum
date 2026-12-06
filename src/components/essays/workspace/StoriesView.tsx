// Screen B's `Stories` view inside a student: the student's material, one
// 52px row per story. Above the table, only when the assistant has suggested
// any, one line to keep them or review them; then the filters and `Add a
// story`. Layout only, to the contract in ./contract.ts: it holds no data,
// calls no service and knows no route.
//
// Sizes are the reference's (design/reference/essay-workspace/StudentEssays.dc.html).

import type { Story } from '../../../../shared/essayWorkspace'
import { FilterChips, cx } from '../../ui'
import type { StoriesViewProps, StoryFilter } from './contract'
import { QUIET_SM, UNFILLED_SM } from './PlanPage'

/** Story, From, Used in, and the reference's last column (empty on every row, as in the reference). */
export const STORY_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_180px_260px_80px] items-center gap-x-4'

/** How many essays `Used in` names before "+1". */
const USED_SHOWN = 2

const LINK = 'relative z-10 text-accent hover:underline focus-visible:underline'

/** "2 new stories from the Nov 30 meeting", "1 new story", and the keep button's words. */
export function suggestedLine(suggested: Story[]): { count: string; from?: string; keep: string } {
  const n = suggested.length
  const labels = new Set(suggested.map((s) => s.sourceLabel))
  const label = suggested[0]?.sourceLabel
  // "from the Added by Maya" would not read: only a place, a meeting or a list, follows "from the".
  const from = labels.size === 1 && label && !suggested.some((s) => s.source === 'student' || s.source === 'counselor') ? `from the ${label}` : undefined
  return { count: n === 1 ? '1 new story' : `${n} new stories`, from, keep: n === 1 ? 'Keep' : n === 2 ? 'Keep both' : `Keep all ${n}` }
}

/** The first line of a story's text. */
const firstLine = (body: string) => body.trim().split('\n')[0] ?? ''

export function StoriesView({ stories, usedIn, filter, onFilter, onOpen, onOpenSource, onOpenEssay, onKeepAll, onReview, onAdd }: StoriesViewProps) {
  if (stories.length === 0) {
    return (
      <div data-stories-view className="mt-4 flex items-center gap-3">
        <span className="text-label font-normal text-muted">No stories yet</span>
        <button type="button" className={QUIET_SM} onClick={onAdd}>
          Add a story
        </button>
      </div>
    )
  }
  const used = (s: Story) => usedIn[s.id] ?? []
  const suggested = stories.filter((s) => s.status === 'suggested')
  const unused = stories.filter((s) => used(s).length === 0)
  const shown = filter === 'suggested' ? suggested : filter === 'unused' ? unused : stories
  const line = suggestedLine(suggested)
  const filters: { value: StoryFilter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: stories.length },
    { value: 'unused', label: 'Not used', count: unused.length },
    { value: 'suggested', label: 'Suggested', count: suggested.length },
  ]
  return (
    <div data-stories-view>
      {suggested.length > 0 && (
        <div data-suggested className="mt-3 flex h-10 items-center gap-3 rounded-control bg-accent-soft px-3">
          <span className="text-label shrink-0 font-normal">
            <span className="font-medium text-heading">{line.count}</span>
            {line.from && ` ${line.from}`}
          </span>
          <span className="text-caption min-w-0 flex-1 truncate text-muted">{suggested.map((s) => s.title).join(' · ')}</span>
          {/* The reference's outlined `sm` and quiet `sm` buttons. */}
          <button type="button" className={UNFILLED_SM} onClick={() => onKeepAll(suggested.map((s) => s.id))}>
            {line.keep}
          </button>
          <button type="button" className={QUIET_SM} onClick={onReview}>
            Review
          </button>
        </div>
      )}
      <div className="mb-1 mt-3 flex items-center gap-2">
        <FilterChips size="sm" label="Show" options={filters} value={filter} onChange={onFilter} />
        <span className="flex-1" />
        <button type="button" className={QUIET_SM} onClick={onAdd}>
          Add a story
        </button>
      </div>
      {shown.length === 0 ? (
        <p data-filter-empty className="text-caption mt-3 text-muted">
          {filter === 'unused' ? 'Every story is used in an essay.' : 'No suggested stories.'}{' '}
          <button type="button" className="text-accent hover:underline" onClick={() => onFilter('all')}>
            Show all
          </button>
        </p>
      ) : (
        <div role="table" aria-label="Stories" data-story-table>
          <div role="rowgroup">
            <div role="row" className={cx(STORY_COLUMNS, 'text-caption h-7 text-muted')}>
              <span role="columnheader">Story</span>
              <span role="columnheader">From</span>
              <span role="columnheader">Used in</span>
              <span role="columnheader">
                <span className="sr-only">State</span>
              </span>
            </div>
          </div>
          <div role="rowgroup">
            {shown.map((s) => (
              <StoryRow key={s.id} story={s} used={used(s)} onOpen={onOpen} onOpenSource={onOpenSource} onOpenEssay={onOpenEssay} />
            ))}
          </div>
          <div className="border-t border-line" />
        </div>
      )}
    </div>
  )
}

function StoryRow({ story: s, used, onOpen, onOpenSource, onOpenEssay }: { story: Story; used: { id: string; name: string }[] } & Pick<StoriesViewProps, 'onOpen' | 'onOpenSource' | 'onOpenEssay'>) {
  const rest = used.slice(USED_SHOWN)
  return (
    <div role="row" data-story-row={s.id} className={cx(STORY_COLUMNS, 'group/row row h-13 border-t border-line')}>
      <span role="cell" className="min-w-0">
        {/* The whole row opens the story: this button's press area covers the row. */}
        <button type="button" data-row-open className="text-label block max-w-full truncate text-left text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-control focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-accent)]" onClick={() => onOpen(s.id)}>
          {s.title}
        </button>
        <span className="text-caption block truncate text-muted">{firstLine(s.body)}</span>
      </span>
      {/* Every source in the link colour, as the reference; only a meeting has somewhere to go, so only it is a button. */}
      <span role="cell" data-source className="text-label min-w-0 truncate font-normal text-accent">
        {s.sourceLabel &&
          (s.source === 'meeting' ? (
            <button type="button" className={LINK} onClick={() => onOpenSource(s)}>
              {s.sourceLabel}
            </button>
          ) : (
            <span>{s.sourceLabel}</span>
          ))}
      </span>
      <span role="cell" data-used-in className="text-label min-w-0 truncate font-normal">
        {used.length === 0 ? (
          <span className="text-caption text-muted">Not used</span>
        ) : (
          <>
            {used.slice(0, USED_SHOWN).map((e, i) => (
              <span key={e.id}>
                {i > 0 && ' · '}
                <button type="button" className={LINK} onClick={() => onOpenEssay(e.id)}>
                  {e.name}
                </button>
              </span>
            ))}
            {rest.length > 0 && (
              <span className="text-caption text-muted" title={rest.map((e) => e.name).join(', ')}>
                {' '}
                +{rest.length}
                <span className="sr-only"> more: {rest.map((e) => e.name).join(', ')}</span>
              </span>
            )}
          </>
        )}
      </span>
      <span role="cell" />
    </div>
  )
}
