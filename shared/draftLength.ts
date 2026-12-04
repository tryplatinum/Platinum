// How long a message may be, in words, for its channel. Shared, so a message
// written in the browser (a meeting notice) is measured as the assistant's
// drafts are (server/agent/text.ts).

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

/** The limit for a channel: email's, or a text's for every other. */
export const wordLimitFor = (channel: string): number => (channel === 'email' ? DRAFT_WORD_LIMIT.email : DRAFT_WORD_LIMIT.text)
