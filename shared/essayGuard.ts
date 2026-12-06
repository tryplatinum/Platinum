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
