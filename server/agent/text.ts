// Join the assistant's text blocks. A newline, never an empty string: otherwise
// "Approvals." and "Nothing" become "Approvals.Nothing". A period already glued
// to the next sentence is split the same way, including inside one block.

/** True when a sentence runs into the next word with no space, as in "Approvals.Nothing". */
export const hasGluedSentence = (text: string) => /[a-z]\.[A-Z]/.test(text)

export function joinAssistantText(parts: readonly string[]): string {
  const joined = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n')
  return joined.replace(/([a-z])\.([A-Z])/g, '$1.\n$2').trim()
}

/** The longest drafted message, in words, before the signature. Email may run longer than a text. */
export const DRAFT_WORD_LIMIT = { text: 120, email: 200 } as const

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/g

/**
 * Length in English-word terms. Chinese has no spaces, so two characters count
 * as one word: 120 words is about 240 characters.
 */
export function draftWords(body: string): number {
  const characters = body.match(CJK)?.length ?? 0
  const words = body.replace(CJK, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
  return words + Math.ceil(characters / 2)
}

/** Null when the draft fits its channel. Otherwise the sentence the model gets back. */
export function draftTooLong(body: string, channel: string): string | null {
  const limit = channel === 'email' ? DRAFT_WORD_LIMIT.email : DRAFT_WORD_LIMIT.text
  const words = draftWords(body)
  if (words <= limit) return null
  return `The ${channel === 'email' ? 'email' : 'message'} is about ${words} words. Keep it to ${limit} words or fewer (for Chinese, about ${limit * 2} characters) and call the tool again.`
}

const COUNSELOR_INTRO = /(?:(?:i['’]m|i am)\b[^.!?。！？]*\bcounselor\b|升学顾问|升學顧問)/i

// One sentence with the space after it, or the unpunctuated end of a paragraph.
const SENTENCE = /[^.!?。！？]*[.!?。！？]+\s*|[^.!?。！？]+$/g

const TITLE = /\b(?:Mr|Mrs|Ms|Dr|Prof)\.\s*$/

/**
 * Drop an opening that introduces the writer as the student's counselor. The
 * rest is kept as written: the space between sentences and the blank lines
 * between paragraphs are the writer's own.
 */
export function withoutCounselorIntro(body: string): string {
  // Odd entries are the line breaks between paragraphs, kept as they were.
  const pieces = body.trim().split(/(\n+)/)
  let out = ''
  let gap = ''
  for (let i = 0; i < pieces.length; i += 2) {
    const sentences: string[] = []
    for (const part of pieces[i]!.match(SENTENCE) ?? []) {
      // "Mrs. Chen" is one sentence: a title's period does not end it.
      if (sentences.length > 0 && TITLE.test(sentences[sentences.length - 1]!)) sentences[sentences.length - 1] += part
      else sentences.push(part)
    }
    const kept = sentences.filter((sentence, index) => index > 1 || !COUNSELOR_INTRO.test(sentence)).join('').trim()
    if (kept) {
      out += (out ? gap : '') + kept
      gap = pieces[i + 1] ?? ''
    } else if (out && (pieces[i + 1]?.length ?? 0) > gap.length) {
      gap = pieces[i + 1]!
    }
  }
  return out
}

function peelTrailing(text: string, token: string): string {
  if (!token) return text
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(`(?:\\s|\\n)*${escaped}\\s*$`), '').trim()
}

/** Drop a "I'm the college counselor" opening and sign with the counselor's name. */
export function signMessage(body: string, counselorName: string, firmName: string): string {
  const name = counselorName.trim()
  const firm = firmName.trim()
  let text = withoutCounselorIntro(body)
  text = peelTrailing(peelTrailing(text, firm), name)
  text = peelTrailing(peelTrailing(text, name), firm)
  const sign = [name, firm].filter(Boolean).join('\n')
  return sign ? `${text}\n\n${sign}`.trim() : text
}
