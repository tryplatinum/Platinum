// Two texts side by side in one column: words added are underlined, words
// removed are struck through. Only shows what people wrote.
// `paper`: the body alone in the reference's paper type (Times New Roman at
// 18px on a 28px line, as the draft's `.paper`), for the middle of the page: no
// caption line, no hairlines. Added words on the good tint, cut words struck
// through on the bad tint, neither underlined.

import { diffCounts, wordDiff } from '../../../shared/essays'

export function WordDiffView({ from, to, fromLabel, toLabel, paper }: { from: string; to: string; fromLabel: string; toLabel: string; paper?: boolean }) {
  const parts = wordDiff(from, to)
  const counts = diffCounts(parts)
  const body = (
    <p className={paper ? "whitespace-pre-wrap font-['Times_New_Roman',Times,serif] text-[18px] font-normal leading-7 text-ink" : 'text-body max-h-[60vh] overflow-y-auto whitespace-pre-wrap border-y border-line py-3'} aria-label={`Changes from ${fromLabel} to ${toLabel}`}>
      {parts.map((p, i) =>
        p.kind === 'same' ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === 'added' ? (
          <ins key={i} className={paper ? 'bg-good-soft no-underline' : 'bg-accent-soft-2 text-heading underline decoration-accent'}>
            {p.text}
          </ins>
        ) : (
          <del key={i} className={paper ? 'bg-bad-soft text-[color-mix(in_srgb,var(--color-bad)_75%,var(--color-ink))] line-through' : 'text-muted line-through'}>
            {p.text}
          </del>
        ),
      )}
    </p>
  )
  if (paper) return body
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-muted">
        From {fromLabel} to {toLabel}: +{counts.added} / −{counts.removed} words
      </p>
      {body}
    </div>
  )
}
