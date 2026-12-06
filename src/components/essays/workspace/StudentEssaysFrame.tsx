// Screen B's frame inside a student: the small segmented control `Essays |
// Stories` on the left, the one filled button `New essay` on the right, then
// the view. Layout only, to the contract in ./contract.ts: it holds no data,
// calls no service and knows no route.

import { Button, SegmentedControl } from '../../ui'
import type { StudentEssaysFrameProps } from './contract'

/**
 * Wraps a small SegmentedControl to draw it as the reference's `.seg`: 12px each side, the unselected
 * options in the regular weight, the selected one on white with a 1px ring in the line colour and no
 * drop shadow. ui.tsx's control takes no class, so this reaches its radios from a wrapper.
 */
export const SEGMENTED =
  'inline-flex [&_[role=radio]]:px-3 [&_[role=radio][aria-checked=false]]:font-normal [&_[role=radio][aria-checked=true]]:shadow-[0_0_0_1px_var(--color-line)]'

const VIEWS: { value: 'essays' | 'stories'; label: string }[] = [
  { value: 'essays', label: 'Essays' },
  { value: 'stories', label: 'Stories' },
]

export function StudentEssaysFrame({ view, onView, onNewEssay, children }: StudentEssaysFrameProps) {
  return (
    <div data-student-essays>
      <div className="flex items-center gap-3">
        <span className={SEGMENTED}>
          <SegmentedControl size="sm" label="View" options={VIEWS} value={view} onChange={onView} />
        </span>
        <span className="flex-1" />
        {/* The one filled button on the screen. */}
        <Button size="sm" variant="primary" onClick={() => onNewEssay()}>
          New essay
        </Button>
      </div>
      {children}
    </div>
  )
}
