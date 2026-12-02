// The only place the logo is rendered. The files are crops of the master image
// with its porcelain background left in place. In the light theme that
// background is the canvas colour, so the logo sits on the canvas and its edge
// cannot be seen. In the dark theme the same image shows as a porcelain tile
// with rounded corners: the artwork is never recoloured for the dark. Width and
// height are always set, so nothing shifts when the image loads.

import { LOGO_FULL, LOGO_FULL_LIGHT, LOGO_SYMBOL, PRODUCT_NAME } from '../brand'

// ui.tsx uses the spark, so this file does not import from it.
const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/**
 * `full` is the symbol and wordmark; `symbol` is the symbol alone. `width` is
 * in CSS pixels. Pass `decorative` when the name is already in text beside it.
 */
export function Logo({ variant = 'full', width, decorative, className }: { variant?: 'full' | 'symbol'; width?: number; decorative?: boolean; className?: string }) {
  const file = variant === 'full' ? LOGO_FULL : LOGO_SYMBOL
  const w = width ?? (variant === 'full' ? 160 : 40)
  const h = Math.round(w / file.ratio)
  const alt = decorative ? '' : PRODUCT_NAME
  if (variant === 'symbol') return <img src={file.src} width={w} height={h} alt={alt} decoding="async" className={join('block shrink-0 rounded-control', className)} />
  // Two files, one shown: the supplied logo on its porcelain in the light, and the transparent light one in the dark, so it never sits on a tile.
  return (
    <>
      <img src={LOGO_FULL.src} srcSet={`${LOGO_FULL.src} 240w, ${LOGO_FULL.src2x} 480w`} sizes={`${w}px`} width={w} height={h} alt={alt} decoding="async" className={join('logo-on-light block shrink-0 rounded-control', className)} />
      <img src={LOGO_FULL_LIGHT.src} srcSet={`${LOGO_FULL_LIGHT.src} 240w, ${LOGO_FULL_LIGHT.src2x} 480w`} sizes={`${w}px`} width={w} height={h} alt={alt} decoding="async" loading="lazy" className={join('logo-on-dark shrink-0 rounded-control', className)} />
    </>
  )
}

/** The logo's four-point star, traced from `LOGO_SPARK`: the upright leans a little to the right, as it does there. */
export const SPARK_PATH = 'M14.8 0.3C14.4 12.1 14.5 9.9 23.4 12.2C13.3 13.5 13.2 15.2 10.1 23.7C10.3 12.3 10.5 14.4 0.6 12C10.3 10.7 11.4 10.4 14.8 0.3Z'

/**
 * The four-point star from the logo, drawn inline in the colour of the text
 * around it. It marks what the AI wrote and what has been approved, and is the
 * only thing that moves by itself: `turn` once when a draft arrives, `work`
 * while the assistant is working, `draw` when something is approved or a list
 * is cleared. Always decorative: a word or a title beside it carries the meaning.
 */
export function Spark({ size = 14, motion, className, title }: { size?: number; motion?: 'turn' | 'pulse' | 'work' | 'draw'; className?: string; title?: string }) {
  const mark = (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
      data-spark
      className={join(
        'inline-block shrink-0 text-primary',
        motion === 'turn' && 'motion-spark-turn',
        (motion === 'pulse' || motion === 'work') && 'motion-spark-work',
        motion === 'draw' && 'motion-spark-draw',
        className,
      )}
    >
      <path pathLength={1} d={SPARK_PATH} />
    </svg>
  )
  if (!title) return mark
  return (
    <span title={title} className="inline-flex shrink-0">
      {mark}
      <span className="sr-only">{title}</span>
    </span>
  )
}
