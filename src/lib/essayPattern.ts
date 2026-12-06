// The counselor-only writing-pattern note on the Plan tab: one fact about how
// the words arrived, when a single student edit brought in a large share of
// them. Facts only: a date and a number. It never judges, and the screen adds
// "Only you see this:" itself.

import type { EssayVersionFact } from '../../shared/essayWorkspace.js'
import { monthDay } from './essayProgress.js'

/** One edit this large is noted whatever the essay's length. */
export const PATTERN_WORDS = 250
/** In an essay under SHORT_ESSAY words, an edit that brought SHARE of it and at least SHORT_WORDS words is noted. */
export const SHORT_ESSAY = 500
export const SHARE = 0.6
export const SHORT_WORDS = 150
/** A first version under this many words is a start, not an edit. */
export const FIRST_VERSION_MIN = 100

/** "On Nov 30, 380 words arrived in one edit." for the largest such edit, or undefined. */
export function essayPattern(versions: EssayVersionFact[], count: number): { text: string; versionId: string } | undefined {
  let best: EssayVersionFact | undefined
  versions.forEach((v, i) => {
    if (v.authorKind !== 'student') return
    if (i === 0 && v.count < FIRST_VERSION_MIN) return
    const large = v.added >= PATTERN_WORDS || (count < SHORT_ESSAY && v.added >= SHARE * count && v.added >= SHORT_WORDS)
    if (large && (!best || v.added > best.added)) best = v
  })
  if (!best) return undefined
  return { text: `On ${monthDay(best.createdAt)}, ${best.added} words arrived in one edit.`, versionId: best.id }
}
