// The model's answer to the stored lines (docs/daily-brief/PLAN.md section 3).
// Pure. At most BRIEF_LINES lines, each cut on a word; a line whose ref is
// not one of the facts given is dropped (an invented ref); a line about a fact
// links where the fact does, never where the model says; a line about no
// single fact links to the place's own page, or nowhere.
//
// The text check: a number or a capitalised word that appears in no fact
// keeps its line but loses the link, and is counted (`unmatched`), never
// logged as text (Q7: log only for now).

import type { FeatureOutput } from '../../shared/contract.js'
import { BRIEF_LINE_MAX, BRIEF_LINES, isBriefHref, type BriefFact, type BriefPlace, type StoredBriefLine } from '../../shared/dailyBrief.js'
import type { Gathered } from './facts.js'

/** A line about no single fact: the place's own page, where it has one. */
export const PLACE_PAGE: Record<BriefPlace, string> = {
  meeting: '/app/meetings',
  promise: '/app/today#promises-due',
  student: '/app/students',
  essay: '/app/essays',
  inbox: '/app',
  follow_ups: '/app/students?sort=waiting',
  billing: '/app/billing',
}

/** One line of text: single spaces, no control characters, cut on a word with an ellipsis. */
export function lineText(text: string, max = BRIEF_LINE_MAX): string {
  const one = String(text ?? '')
    .replace(/[^\P{Cc}]|[\u2028\u2029]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (one.length <= max) return one
  const head = one.slice(0, max - 1)
  const space = head.lastIndexOf(' ')
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:.–-]+$/, '')}…`
}

/** Words a line may use without a fact: the days, months and the like, and the words that join a paragraph's sentences and start them ("Then", "Also"). Not "He" or "She": the prompt never calls a student by a pronoun, so one is checked like a name. */
const COMMON = new Set(
  'I You Your The A An No Not Nothing Today Tomorrow Yesterday This Next Last And Or But Also Still Both All Each One Two Three Four Five Six Seven Eight Nine Ten Then After Before Later First Finally Plus Meanwhile Otherwise There That These Those It It’s They Their His Her They’re Its Meeting Meetings Promise Promises Essay Essays Draft Check Follow Prep Review Reply Confirm Remind Monday Tuesday Wednesday Thursday Friday Saturday Sunday Jan January Feb February Mar March Apr April May Jun June Jul July Aug August Sep Sept September Oct October Nov November Dec December AM PM Mon Tue Wed Thu Fri Sat Sun OK'.split(' '),
)

/** Numbers and capitalised words in a line that no fact holds. */
export function unmatchedWords(text: string, facts: readonly BriefFact[], today: string): string[] {
  const hay = `${JSON.stringify(facts)} ${today}`.toLowerCase()
  const words = text.match(/\p{Lu}[\p{L}'’-]+|\d+/gu) ?? []
  return words.filter((w) => {
    if (COMMON.has(w) || COMMON.has(w.replace(/'/g, '’'))) return false
    if (/^\d+$/.test(w)) {
      // Small counts and clock or calendar pieces of a fact ("2 days late", "3:30", "Dec 12").
      if (hay.includes(w) || Number(w) <= 31) return false
      return true
    }
    return !hay.includes(w.toLowerCase().replace(/[’']s$/, ''))
  })
}

export interface Shaped {
  lines: StoredBriefLine[]
  /** Lines dropped for a ref that was not given. */
  dropped: number
  /** Lines kept without a link: a number or name in no fact. */
  unmatched: number
}

export function shapeBriefLines(output: FeatureOutput<'dailyBrief'>, gathered: Gathered, today: string): Shaped {
  const byId = new Map(gathered.facts.map((f) => [f.id, f]))
  const lines: StoredBriefLine[] = []
  let dropped = 0
  let unmatched = 0
  for (const raw of output.lines ?? []) {
    if (lines.length >= BRIEF_LINES) break
    const text = lineText(raw.text)
    if (!text) continue
    const ref = String(raw.ref ?? '').trim()
    if (ref && !byId.has(ref)) {
      dropped++
      continue
    }
    let href = ref ? (gathered.links[ref] ?? '') : (PLACE_PAGE[raw.to] ?? '')
    if (unmatchedWords(text, gathered.facts, today).length) {
      unmatched++
      href = ''
    }
    lines.push({ text, to: raw.to, ref, href: isBriefHref(href) ? href : '' })
  }
  return { lines, dropped, unmatched }
}
