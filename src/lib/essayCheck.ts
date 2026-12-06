// The editor's `Check` toggle: four marks worked out by code, never by a
// model. It marks; it suggests nothing. Offsets are UTF-16 indexes into the
// text, the same as a JavaScript string, so an emoji takes two.
//
// The text is the essay's clean text: one paragraph a line, so every line
// break is a paragraph break and ends a sentence.

export type CheckKind = 'repeat' | 'long' | 'same_start' | 'crutch'
export interface CheckMark {
  kind: CheckKind
  start: number
  end: number
  reason: string
  /** On a repeat: the word, lower case, so the repeats of one word can be told apart. */
  word?: string
}

/** Phrases essays lean on. Matched whole, case-insensitively, on word boundaries, within one line. */
export const CRUTCH_WORDS: readonly string[] = [
  'very',
  'really',
  'passion',
  'passionate',
  'ever since I was',
  'always',
  'truly',
  'incredibly',
  'unique',
  'journey',
  'I learned that',
  'taught me',
  'in conclusion',
  'from a young age',
  'a lot',
  'extremely',
  'literally',
  'make a difference',
]

/** Words too small to count as repeats. */
export const SMALL_WORDS: ReadonlySet<string> = new Set([
  // articles and determiners
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'each', 'every', 'some', 'any', 'all', 'both', 'such', 'other', 'another', 'own', 'same', 'more', 'most', 'much', 'many', 'few', 'less', 'no',
  // pronouns
  'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'yourself', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself', 'it', 'its', 'itself', 'we', 'us', 'our', 'ours', 'ourselves', 'they', 'them', 'their', 'theirs', 'themselves', 'who', 'whom', 'whose', 'which', 'what',
  // prepositions
  'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'about', 'into', 'onto', 'over', 'under', 'after', 'before', 'between', 'through', 'during', 'without', 'within', 'around', 'against', 'across', 'behind', 'up', 'down', 'out', 'off', 'than', 'like', 'until', 'toward', 'towards', 'upon',
  // conjunctions and the like
  'and', 'but', 'or', 'nor', 'so', 'yet', 'if', 'because', 'while', 'when', 'where', 'then', 'as', 'though', 'although', 'whether', 'once', 'also', 'just', 'only', 'even', 'there', 'here', 'how', 'why', 'now', 'too',
  // auxiliaries and a few common verbs
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did', 'done', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'not', 'said', 'says', 'get', 'got',
  // contractions as words
  "don't", "didn't", "doesn't", "can't", "couldn't", "wasn't", "isn't", "won't", "wouldn't", "i'm", "it's", "i've", "i'd",
])

// A word: letters, with apostrophes inside ("didn't", "Liao's").
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu
const ABBREVIATIONS = new Set(['Mr', 'Mrs', 'Ms', 'Dr', 'St'])
const CLOSERS = new Set(['"', '”', '’', "'", ')', ']'])

interface Span {
  start: number
  end: number
}
interface Word extends Span {
  /** Lower case, without a possessive 's. */
  key: string
  text: string
  sentence: number
  first: boolean
}

/** Sentences as spans, trimmed of white space. */
export function sentences(text: string): Span[] {
  const out: Span[] = []
  let start = -1
  const close = (end: number) => {
    let e = end
    while (e > start && /\s/.test(text[e - 1])) e--
    if (start >= 0 && e > start) out.push({ start, end: e })
    start = -1
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\n') {
      close(i)
      continue
    }
    if (start < 0) {
      if (!/\s/.test(ch)) start = i
      else continue
    }
    if (ch !== '.' && ch !== '!' && ch !== '?') continue
    let j = i
    while (j + 1 < text.length && '.!?'.includes(text[j + 1])) j++
    while (j + 1 < text.length && CLOSERS.has(text[j + 1])) j++
    if (j + 1 < text.length && !/\s/.test(text[j + 1])) continue
    if (ch === '.' && j === i) {
      // "Mr." and "J." do not end a sentence.
      const before = /[\p{L}]+$/u.exec(text.slice(start, i))?.[0] ?? ''
      if (ABBREVIATIONS.has(before) || /^\p{Lu}$/u.test(before)) continue
    }
    close(j + 1)
    i = j
  }
  close(text.length)
  return out
}

function words(text: string, spans: Span[]): Word[] {
  const out: Word[] = []
  spans.forEach((s, n) => {
    let first = true
    for (const m of text.slice(s.start, s.end).matchAll(WORD)) {
      const raw = m[0].replace(/['’][sS]$/, '')
      const start = s.start + (m.index ?? 0)
      out.push({ start, end: start + raw.length, key: raw.toLowerCase(), text: raw, sentence: n, first })
      first = false
    }
  })
  return out
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
// Words in a phrase are joined by spaces or tabs only, so a phrase never runs across a line.
const CRUTCH = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}'’])(?:${[...CRUTCH_WORDS].sort((a, b) => b.length - a.length).map((p) => p.split(' ').map(escape).join('[ \\t]+')).join('|')})(?![\\p{L}\\p{M}\\p{N}'’])`, 'giu')

const KIND_ORDER: Record<CheckKind, number> = { long: 0, same_start: 1, repeat: 2, crutch: 3 }

export function essayCheck(text: string): CheckMark[] {
  const marks: CheckMark[] = []
  const spans = sentences(text)
  const all = words(text, spans)

  // Repeats. A capitalised word that is not the first of its sentence is a
  // name, and every use of it is left out.
  const names = new Set(all.filter((w) => !w.first && /^\p{Lu}/u.test(w.text)).map((w) => w.key))
  const counts = new Map<string, Word[]>()
  for (const w of all) {
    if (w.key.replace(/['’]/g, '').length < 3 || SMALL_WORDS.has(w.key) || names.has(w.key)) continue
    counts.set(w.key, [...(counts.get(w.key) ?? []), w])
  }
  for (const [word, list] of counts) {
    if (list.length < 4) continue
    for (const w of list) marks.push({ kind: 'repeat', start: w.start, end: w.end, reason: `Used ${list.length} times`, word })
  }

  // Long sentences, counted the way the word count counts: runs of non-space.
  for (const s of spans) {
    const n = text.slice(s.start, s.end).split(/\s+/).filter(Boolean).length
    if (n > 35) marks.push({ kind: 'long', start: s.start, end: s.end, reason: `Long sentence: ${n} words. Consider two.` })
  }

  // Two sentences in a row that start alike.
  const firsts = spans.map((_, n) => all.find((w) => w.sentence === n && w.first))
  for (let n = 1; n < firsts.length; n++) {
    const a = firsts[n - 1]
    const b = firsts[n]
    if (a && b && a.text.toLowerCase() === b.text.toLowerCase()) {
      marks.push({ kind: 'same_start', start: b.start, end: b.start + b.text.length, reason: 'Starts like the sentence before' })
    }
  }

  for (const m of text.matchAll(CRUTCH)) {
    const start = m.index ?? 0
    marks.push({ kind: 'crutch', start, end: start + m[0].length, reason: 'Essays lean on this' })
  }

  return marks.sort((a, b) => a.start - b.start || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.end - b.end)
}

export interface CheckCounts {
  total: number
  repeat: number
  long: number
  sameStart: number
  crutch: number
}

/** The number beside `Check`: every mark. */
export const checkTotal = (marks: CheckMark[]): number => marks.length

/** Repeats count distinct words ("radio" five times is one); the rest count marks. */
export function checkCounts(marks: CheckMark[]): CheckCounts {
  const n = (kind: CheckKind) => marks.filter((m) => m.kind === kind).length
  const repeat = new Set(marks.filter((m) => m.kind === 'repeat').map((m) => m.word)).size
  return { total: checkTotal(marks), repeat, long: n('long'), sameStart: n('same_start'), crutch: n('crutch') }
}

/** "4 repeated words · 1 long sentence · 2 crutch words": only the kinds that occur. */
export function checkSummary(counts: CheckCounts): string {
  const parts: string[] = []
  const add = (n: number, one: string, many: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`)
  }
  add(counts.repeat, 'repeated word', 'repeated words')
  add(counts.long, 'long sentence', 'long sentences')
  add(counts.sameStart, 'repeated start', 'repeated starts')
  add(counts.crutch, 'crutch word', 'crutch words')
  return parts.join(' · ')
}
