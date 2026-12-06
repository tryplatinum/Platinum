// The guard against essay text. Platinum's AI never writes, rewrites,
// continues or completes an essay, and a message never carries one. This
// finds the place where some output repeats a student's essay.
//
//   essayEcho(output, essays)       for what the AI says about an essay. A run
//                                   of 8 or more words in a row from any
//                                   essay is a hit, except a quoted location
//                                   of 12 words or fewer ("…", “…”, 「…」, 『…』).
//   refuseEssayText(body, essays)   for a message to a student or a parent.
//                                   The same run, quoted or not, is refused.
//
// Words are compared without case, punctuation or white space, so a copy
// with its commas moved is still a copy. Chinese has no spaces: each
// character is a token worth half a word, the rule draftWords
// (shared/draftLength.ts) uses, so 8 words is 16 characters in a row.
//
// Pure: no React, no server. The browser and the server both use it.

/** Words in a row from an essay that make an echo. */
export const ECHO_WORDS = 8
/** The longest quoted location, in words, the AI may give. */
export const QUOTE_WORDS = 12

const CJK = /[㐀-鿿豈-﫿]/u
const TOKEN = /[㐀-鿿豈-﫿]|[\p{L}\p{N}]+/gu
/** Opening and closing marks of a quotation. A plain apostrophe is not one: "don't". */
const QUOTED = /"([^"\n]*)"|“([^”\n]*)”|「([^」\n]*)」|『([^』\n]*)』/g

type Token = { word: string; weight: number }

/** The tokens of a text: lower case, apostrophes inside words dropped, every other mark a break. */
function tokens(text: string): Token[] {
  const plain = text.normalize('NFKC').toLowerCase().replace(/(\p{L})['’](\p{L})/gu, '$1$2')
  return (plain.match(TOKEN) ?? []).map((word) => ({ word, weight: CJK.test(word) ? 0.5 : 1 }))
}

/** Words in a text, by the same rule: a Chinese character is half a word. */
export function guardWords(text: string): number {
  return tokens(text).reduce((sum, t) => sum + t.weight, 0)
}

/** The text with each short quotation taken out (a break in its place), so a quoted location never counts. */
function withoutShortQuotes(text: string): string {
  return text.replace(QUOTED, (whole, a?: string, b?: string, c?: string, d?: string) => {
    const inside = a ?? b ?? c ?? d ?? ''
    return guardWords(inside) <= QUOTE_WORDS ? ' \u0000 ' : whole
  })
}

/** The first run of `min` words or more that `output` shares with any essay, as its normalised words; undefined when none. */
function sharedRun(output: string, essays: readonly string[], min: number): string | undefined {
  // A break (a removed quote) is a token no essay has.
  const out = output.split('\u0000').flatMap((part, i) => (i === 0 ? tokens(part) : [{ word: '\u0000', weight: 0 }, ...tokens(part)]))
  if (!out.length) return undefined
  for (const essay of essays) {
    const es = tokens(essay)
    if (!es.length) continue
    const at = new Map<string, number[]>()
    es.forEach((t, j) => {
      const list = at.get(t.word)
      if (list) list.push(j)
      else at.set(t.word, [j])
    })
    for (let i = 0; i < out.length; i++) {
      for (const j of at.get(out[i].word) ?? []) {
        // Only from the start of a run: the one before it differs.
        if (i > 0 && j > 0 && out[i - 1].word === es[j - 1].word) continue
        let k = 0
        let weight = 0
        while (i + k < out.length && j + k < es.length && out[i + k].word === es[j + k].word) {
          weight += out[i + k].weight
          k++
        }
        if (weight >= min) return out.slice(i, i + k).map((t) => t.word).join(CJK.test(out[i].word) ? '' : ' ')
      }
    }
  }
  return undefined
}

/**
 * The run of 8 or more words in a row that `output` copies from one of
 * `essays`, compared without case, punctuation or white space; undefined when
 * there is none. A quotation of 12 words or fewer, marked with quotation
 * marks, is a location and does not count.
 */
export function essayEcho(output: string, essays: readonly string[]): string | undefined {
  return sharedRun(withoutShortQuotes(output), essays, ECHO_WORDS)
}

/**
 * The first run of `min` words or more in a row that `body` shares with any of
 * `texts`, by the same comparison as the essay guard (case, punctuation and
 * white space ignored; a Chinese character is half a word), quoted or not;
 * undefined when none. The assistant's transcript guard uses it with 12.
 */
export function sharedWordRun(body: string, texts: readonly string[], min: number): string | undefined {
  return sharedRun(body, texts, min)
}

/** Said when a message carries essay text. */
export const ESSAY_TEXT_REFUSAL = 'This message repeats the student’s essay. Messages never carry essay text: point to the essay instead.'

/** Said when a draft cannot be checked because the student's essays could not be read. The draft is refused (fail closed). */
export const ESSAY_CHECK_FAILED = 'Couldn’t check this draft against the student’s essays. Try again.'

/**
 * For a message: the refusal when `body` carries 8 or more words in a row of
 * any of the student's essays, quoted or not; undefined when it does not.
 */
export function refuseEssayText(body: string, essays: readonly string[]): string | undefined {
  return sharedRun(body, essays, ECHO_WORDS) ? ESSAY_TEXT_REFUSAL : undefined
}

// ── Taking an echo out of a reply ───────────────────────────────────────────

/** Put where a run of essay text was taken out of the assistant's reply. */
export const ESSAY_TEXT_REMOVED = '[essay text removed]'
/** Added once to a reply that had essay text taken out. */
export const ESSAY_ECHO_NOTE = 'I can’t quote the student’s essay, so I took out the part of my answer that repeated it.'

type Placed = { word: string; weight: number; start: number; end: number }
/** As TOKEN, matched on the text as written so each token keeps its place: an apostrophe inside a word stays in the match. */
const PLACED_TOKEN = /[㐀-鿿豈-﫿]|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu
const BREAK = '\u0000'

/** The tokens of `text` with where each sits in it. A token inside a short quotation is a break, as in essayEcho. */
function placedTokens(text: string): Placed[] {
  const quoted: [number, number][] = []
  for (const m of text.matchAll(QUOTED)) {
    const inside = m[1] ?? m[2] ?? m[3] ?? m[4] ?? ''
    if (guardWords(inside) <= QUOTE_WORDS) quoted.push([m.index, m.index + m[0].length])
  }
  const out: Placed[] = []
  for (const m of text.matchAll(PLACED_TOKEN)) {
    const start = m.index
    const end = start + m[0].length
    if (quoted.some(([a, b]) => start >= a && start < b)) {
      if (out.at(-1)?.word !== BREAK) out.push({ word: BREAK, weight: 0, start, end })
      continue
    }
    // The same token, compared the same way: tokens() of the one match.
    const parts = tokens(m[0])
    if (parts.length === 1) out.push({ ...parts[0], start, end })
    // An apostrophe between digits splits in tokens(): keep each piece, all placed on the whole match.
    else for (const p of parts) out.push({ ...p, start, end })
  }
  return out
}

/** Where in `output` the first run of ECHO_WORDS or more shared with an essay lies; undefined when none is found. */
function echoSpan(output: string, essays: readonly string[]): { start: number; end: number } | undefined {
  const out = placedTokens(output)
  for (const essay of essays) {
    const es = tokens(essay)
    if (!es.length) continue
    const at = new Map<string, number[]>()
    es.forEach((t, j) => (at.get(t.word) ?? at.set(t.word, []).get(t.word)!).push(j))
    for (let i = 0; i < out.length; i++) {
      for (const j of at.get(out[i].word) ?? []) {
        if (i > 0 && j > 0 && out[i - 1].word === es[j - 1].word) continue
        let k = 0
        let weight = 0
        while (i + k < out.length && j + k < es.length && out[i + k].word === es[j + k].word) {
          weight += out[i + k].weight
          k++
        }
        if (weight >= ECHO_WORDS) return { start: out[i].start, end: out[i + k - 1].end }
      }
    }
  }
  return undefined
}

/**
 * The assistant's own reply, with each run that essayEcho finds replaced by
 * "[essay text removed]". When a run is found but cannot be placed in the
 * text, the whole reply is dropped: nothing that repeats an essay is returned.
 */
export function removeEssayEcho(output: string, essays: readonly string[]): { text: string; removed: boolean } {
  let text = output
  let removed = false
  for (let n = 0; n < 50; n++) {
    if (essayEcho(text, essays) === undefined) return { text, removed }
    const span = echoSpan(text, essays)
    if (!span) break
    text = `${text.slice(0, span.start)}${ESSAY_TEXT_REMOVED}${text.slice(span.end)}`
    removed = true
  }
  return { text: '', removed: true }
}
