// Two texts side by side in one column: words added are underlined, words
// removed are struck through. Only shows what people wrote.

import { diffCounts, wordDiff } from '../../../shared/essays'

export function WordDiffView({ from, to, fromLabel, toLabel }: { from: string; to: string; fromLabel: string; toLabel: string }) {
  const parts = wordDiff(from, to)
  const counts = diffCounts(parts)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-muted">
        From {fromLabel} to {toLabel}: +{counts.added} / −{counts.removed} words
      </p>
      <p className="text-body max-h-[60vh] overflow-y-auto whitespace-pre-wrap border-y border-line py-3" aria-label={`Changes from ${fromLabel} to ${toLabel}`}>
        {parts.map((p, i) =>
          p.kind === 'same' ? (
            <span key={i}>{p.text}</span>
          ) : p.kind === 'added' ? (
            <ins key={i} className="bg-accent-soft-2 text-heading underline decoration-accent">
              {p.text}
            </ins>
          ) : (
            <del key={i} className="text-muted line-through">
              {p.text}
            </del>
          ),
        )}
      </p>
    </div>
  )
}
