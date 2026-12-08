// The model's answer to the stored lines (docs/daily-brief/PLAN.md section 3).
// Pure. At most BRIEF_LINES lines, each cut on a word; a line about a fact
// links where the fact does, never where the model says; a line about no
// single fact links to the place's own page, or nowhere.
//
// Grounding (the platform chat's M5, Dec 7): a line is dropped when its ref is
// not one of the facts given (an invented ref), or when it holds a number or a
// name that matches no fact (`unmatched`). Names are checked in Latin script
// (capitalised words) and in Han script: a run of Han characters is kept only
// when the facts hold it, or when it is made of the facts' name forms (a full
// name, a given name, any Han run in a fact) and relation words. Ordinary
// words, the place names and any word the facts hold (an essay title, "Common
// App", "UC") never drop a line. Fewer than BRIEF_MIN_LINES left after a drop:
// no summary (run.ts). Only counts are logged, never a word.
import type { FeatureOutput } from '../../shared/contract.js'
import { BRIEF_LINE_MAX, BRIEF_LINES, BRIEF_PLACES, isBriefHref, type BriefFact, type BriefPlace, type StoredBriefLine } from '../../shared/dailyBrief.js'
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

/** Words a line may use without a fact: the days, months and the like, the words that join a paragraph's sentences and start them ("Then", "Also"), the verbs a sentence may start with, relations, and the places a line links to. Not "He" or "She": the prompt never calls a student by a pronoun, so one is checked like a name. */
const COMMON = new Set(
  [
    'I You Your You’re You’ve You’ll The A An No Not Nothing None Today Tomorrow Yesterday Tonight This Next Last And Or But So Also Still Both All Each Every One Two Three Four Five Six Seven Eight Nine Ten Then After Before Later First Second Finally Plus Meanwhile Otherwise There Here That These Those It It’s They Their His Her They’re Its',
    'If When While Once Since Until With Without For From To At On In By Of As Over Under About Due Only Just Some Most Many Few Several Several Nobody Everyone Everything Anything Quiet Busy Light Worth Good',
    'Meeting Meetings Promise Promises Essay Essays Draft Drafts Check Follow Follow-up Follow-ups Prep Prepped Review Reply Confirm Remind Reminder Send Start Ask Look Make Keep Give Note Nudge Chase Book Schedule Plan Prepare Mark Finish Read Write Expect Watch Catch Hours Hour Unread Message Messages Thread Threads Deadline Deadlines Overdue Late',
    'Mom Mum Dad Mother Father Parent Parents Family Student Students Counselor',
    'Monday Tuesday Wednesday Thursday Friday Saturday Sunday Jan January Feb February Mar March Apr April May Jun June Jul July Aug August Sep Sept September Oct October Nov November Dec December AM PM Mon Tue Wed Thu Fri Sat Sun OK',
  ]
    .join(' ')
    .split(' '),
)
/** The places a line may link to, as words ("Inbox", "Billing", "Follow"). */
for (const place of BRIEF_PLACES) for (const word of place.split('_')) COMMON.add(word[0].toUpperCase() + word.slice(1))

/** Han relation and joining words a name may carry ("美玲的媽媽"). */
const HAN_RELATIONS = ['媽媽', '爸爸', '母親', '父親', '家長', '同學', '老師', '媽', '爸', '的', '和', '與', '跟']

const HAN_RUN = /\p{Script=Han}+/gu

/** Every Han name form in the facts: each Han run, and a three or four character name's given name (陳美玲 → 美玲), longest first. */
export function hanNameForms(facts: readonly BriefFact[]): string[] {
  const forms = new Set<string>()
  for (const run of JSON.stringify(facts).match(HAN_RUN) ?? []) {
    forms.add(run)
    if (run.length === 3 || run.length === 4) forms.add(run.slice(1))
  }
  return [...forms].sort((a, b) => b.length - a.length)
}

/** Runs of Han characters in a line that no fact holds and that are not made of the facts' name forms and relation words. */
export function unmatchedHan(text: string, facts: readonly BriefFact[]): string[] {
  const runs = text.match(HAN_RUN) ?? []
  if (!runs.length) return []
  const hay = JSON.stringify(facts)
  const forms = hanNameForms(facts)
  return runs.filter((run) => {
    if (hay.includes(run)) return false
    let rest = run
    for (const form of forms) rest = rest.split(form).join('')
    for (const word of HAN_RELATIONS) rest = rest.split(word).join('')
    return rest.length > 0
  })
}

/** Numbers, capitalised words and Han runs in a line that no fact holds. */
export function unmatchedWords(text: string, facts: readonly BriefFact[], today: string): string[] {
  const hay = `${JSON.stringify(facts)} ${today}`.toLowerCase()
  const words = text.match(/\p{Lu}[\p{L}'’-]+|\d+/gu) ?? []
  const latin = words.filter((w) => {
    if (COMMON.has(w) || COMMON.has(w.replace(/'/g, '’'))) return false
    if (/^\d+$/.test(w)) {
      // Small counts and clock or calendar pieces of a fact ("2 days late", "3:30", "Dec 12").
      if (hay.includes(w) || Number(w) <= 31) return false
      return true
    }
    return !hay.includes(w.toLowerCase().replace(/[’']s$/, ''))
  })
  return [...latin, ...unmatchedHan(text, facts)]
}

export interface Shaped {
  lines: StoredBriefLine[]
  /** Lines dropped for a ref that was not given. */
  dropped: number
  /** Lines dropped for a number or a name in no fact. */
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
    if (unmatchedWords(text, gathered.facts, today).length) {
      unmatched++
      continue
    }
    const href = ref ? (gathered.links[ref] ?? '') : (PLACE_PAGE[raw.to] ?? '')
    lines.push({ text, to: raw.to, ref, href: isBriefHref(href) ? href : '' })
  }
  return { lines, dropped, unmatched }
}
