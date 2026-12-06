// An essay's stage as its 8px dot, with or without its word. The essay-switch
// menu uses it; the lists of essays reuse it, so a stage has one colour
// everywhere.
//
// The reference's dots (StudentEssays.dc.html) and the token each became:
//   Not started #c9d1dc → bg-thread       (the same colour)
//   Planning    #b9a25a → bg-silver       (no khaki token; bg-warn is nearer, but warn means late)
//   Drafting    #6f93c2 → bg-line-strong  (#7f8ca0, the nearest token)
//   Revising    #355e91 → bg-accent       (the same colour)
//   Final       #28765d → bg-good         (the same colour)

import { STAGE_LABEL, type EssayStage } from '../../../../shared/essayWorkspace'
import { cx } from '../../ui'

export const STAGE_DOT: Record<EssayStage, string> = {
  not_started: 'bg-thread',
  planning: 'bg-silver',
  drafting: 'bg-line-strong',
  revising: 'bg-accent',
  final: 'bg-good',
}

export function StageDot({ stage, label }: { stage: EssayStage; /** The dot, then the stage's word. */ label?: boolean }) {
  const dot = <span aria-hidden data-stage={stage} className={cx('inline-block h-2 w-2 shrink-0 rounded-full', STAGE_DOT[stage])} />
  if (!label) return dot
  return (
    <span className="text-caption inline-flex items-center gap-2 whitespace-nowrap text-muted">
      {dot}
      {STAGE_LABEL[stage]}
    </span>
  )
}
