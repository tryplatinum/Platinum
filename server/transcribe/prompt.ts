// The prompt Whisper gets with each part of a meeting's audio: one sentence on
// what the meeting is, then the words it would otherwise spell wrong. Whisper
// reads at most 224 tokens of prompt; this one is kept under PROMPT_TOKENS by a
// cautious count, dropping vocabulary from the end first and never the
// sentence.
//
// The vocabulary is names only: the student's (both scripts when the record
// has them), the parents', the counselor's, the student's school and the
// colleges on the student's list. Never notes, essays or anything else.
//
// Chinese comes back Simplified unless the prompt is written in Traditional
// characters (the spike, platinum-private/notetaker-spike.md), so the sentence
// is in Traditional unless the family reads Simplified.

export type Language = 'en' | 'zh-Hans' | 'zh-Hant'

/** The most tokens the prompt may take by the count below (Whisper's limit is 224). */
export const PROMPT_TOKENS = 200

export const SENTENCE = {
  hant: 'Mixed English and Traditional Chinese (繁體中文) college counseling meeting.',
  hans: 'Mixed English and Simplified Chinese (简体中文) college counseling meeting.',
} as const

export interface PromptVocabulary {
  /** The student's own language. */
  studentLanguage: Language
  /** Each parent's language. */
  parentLanguages: readonly Language[]
  /** The student's names: first and last, and the name in their own script when known. */
  studentNames: readonly string[]
  parentNames: readonly string[]
  counselorName?: string
  school?: string
  colleges: readonly string[]
}

/**
 * Simplified when the student reads Simplified, or when every parent who reads
 * Chinese reads Simplified (and at least one does). Traditional otherwise.
 */
export function promptScript(studentLanguage: Language, parentLanguages: readonly Language[]): 'hant' | 'hans' {
  if (studentLanguage === 'zh-Hans') return 'hans'
  if (studentLanguage === 'zh-Hant') return 'hant'
  const chinese = parentLanguages.filter((l) => l !== 'en')
  return chinese.length > 0 && chinese.every((l) => l === 'zh-Hans') ? 'hans' : 'hant'
}

const CJK = /[⺀-鿿豈-﫿＀-￯\u{20000}-\u{2FFFF}]/u

/** A cautious token count: 3 for each CJK character, 1 for every 3 other characters (rounded up). */
export function promptTokens(text: string): number {
  let cjk = 0
  let other = 0
  for (const c of text) {
    if (CJK.test(c)) cjk++
    else other++
  }
  return cjk * 3 + Math.ceil(other / 3)
}

/** One vocabulary word or name: one line, no control characters, no brackets or links, at most 60 characters. */
function term(value: string | undefined): string | undefined {
  if (!value) return undefined
  const clean = value
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are what this removes
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[<>{}[\]`"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean && clean.length <= 60 ? clean : undefined
}

/**
 * The prompt for one meeting. The terms are listed in order of importance
 * (student, parents, counselor, school, colleges) and the last ones are dropped
 * until it fits.
 */
export function whisperPrompt(vocabulary: PromptVocabulary): string {
  const sentence = SENTENCE[promptScript(vocabulary.studentLanguage, vocabulary.parentLanguages)]
  const seen = new Set<string>()
  const terms: string[] = []
  for (const raw of [...vocabulary.studentNames, ...vocabulary.parentNames, vocabulary.counselorName, vocabulary.school, ...vocabulary.colleges]) {
    const t = term(raw)
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    terms.push(t)
  }
  let kept = terms.length
  const text = (n: number) => (n ? `${sentence} ${terms.slice(0, n).join(', ')}.` : sentence)
  while (kept > 0 && promptTokens(text(kept)) > PROMPT_TOKENS) kept--
  return text(kept)
}
