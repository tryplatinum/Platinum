// A person's monogram on a leaf: pointed at the top left and bottom right,
// round on the other two corners, like the page in the logo. The colour is one
// of six pairs, picked by a hash of the id, so the same student is always the
// same colour on every screen.

/** The sizes a portrait comes in: command bar and group headings 24, rows 28, the roster 40, the peek 48, a page header 64. */
export type PortraitSize = 24 | 28 | 40 | 48 | 64

/** 1 to 6, the same for the same id every time. */
export function portraitTone(id: string): number {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return (hash % 6) + 1
}

/** Two letters for a name in Latin script; the first character of a name that is not. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const first = [...words[0]][0] ?? ''
  if (!/[A-Za-z]/.test(first)) return first
  const last = words.length > 1 ? ([...words.at(-1)!][0] ?? '') : ''
  return (first + last).toUpperCase()
}

/**
 * `decorative` (the default) is for a portrait with the name beside it. Pass
 * `decorative={false}` where the portrait stands alone, and it is named.
 * `shared` gives it the name that lets it travel from a row to the page header.
 */
export function Portrait({ name, id, size = 28, decorative = true, shared, className }: { name: string; id: string; size?: PortraitSize; decorative?: boolean; shared?: boolean; className?: string }) {
  return (
    <span
      data-portrait
      data-tone={portraitTone(id)}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name}
      className={`portrait inline-flex shrink-0 select-none items-center justify-center ${className ?? ''}`}
      // 13px is the smallest text there is: the two smallest portraits hold it there, and the smallest shows one letter.
      style={{ width: size, height: size, fontSize: Math.max(13, Math.round(size * 0.4)), lineHeight: 1, viewTransitionName: shared ? 'portrait' : undefined }}
    >
      {size < 28 ? [...initials(name)][0] : initials(name)}
    </span>
  )
}
