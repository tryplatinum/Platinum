// Turning one Gmail message into what Platinum keeps of a reply: who it is
// from, its text, and how many files came with it. Pure: no network, no
// database, no logging. Everything that comes in here was written by someone
// outside the firm and is untrusted. What goes out is plain text and nothing
// else: tags are removed, nothing is interpreted, and no file is opened.

import { MAX_REPLY_CHARS, type GmailMessage, type GmailPart } from '../../shared/google.js'

const header = (part: GmailPart | undefined, name: string): string => part?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? ''

/** Bytes as text in the charset a header names. A charset this runtime does not know is read as UTF-8. */
function decode(bytes: Uint8Array, charset: string | undefined): string {
  try {
    return new TextDecoder((charset || 'utf-8').trim().toLowerCase()).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** No NUL (the database refuses it) and no other control character but tab and line break. */
const clean = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\p{Cc}/gu, (c) => (c === '\n' || c === '\t' ? c : ''))

// ── From ────────────────────────────────────────────────────────────────────

/**
 * RFC 2047 encoded words in a header ("=?UTF-8?B?5byg5Lyf?=") as text. This is
 * how a Chinese name arrives. Words that follow one another are joined, as the
 * RFC says; anything that is not a well-formed word is left as it is.
 */
export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?\s]+\?[bBqQ]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bBqQ]\?[^?\s]*\?=)/g, '$1')
    .replace(/=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g, (whole, charset: string, how: string, text: string) => {
      try {
        const bytes =
          how.toLowerCase() === 'b'
            ? Buffer.from(text, 'base64')
            : Buffer.from(
                text.replace(/_/g, ' ').replace(/=([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))),
                'latin1',
              )
        return decode(bytes, charset.split('*')[0])
      } catch {
        return whole
      }
    })
}

const ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/

/**
 * The first sender in a From header: `Name <a@b.c>`, `"Last, First" <a@b.c>`,
 * `=?UTF-8?B?…?= <a@b.c>` or a bare address. Undefined when there is no
 * address that looks like one: such a message is not kept.
 */
export function parseFrom(value: string): { name?: string; address: string } | undefined {
  const text = value.replace(/[\r\n\t]+/g, ' ').trim()
  // The first "<" that is not inside a quoted name.
  let quoted = false
  let open = -1
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && quoted) i++
    else if (text[i] === '"') quoted = !quoted
    else if (text[i] === '<' && !quoted) {
      open = i
      break
    } else if (text[i] === ',' && !quoted) break
  }
  let address: string
  let rawName: string
  if (open >= 0) {
    const close = text.indexOf('>', open)
    if (close < 0) return undefined
    address = text.slice(open + 1, close).trim()
    rawName = text.slice(0, open).trim()
  } else {
    // A bare address, perhaps with the name after it in brackets.
    address = (text.split(/[\s,]/)[0] ?? '').trim()
    rawName = text.match(/\(([^)]*)\)/)?.[1] ?? ''
  }
  address = address.toLowerCase()
  if (address.length > 320 || !ADDRESS.test(address)) return undefined
  const unquoted = /^".*"$/.test(rawName) ? rawName.slice(1, -1).replace(/\\(.)/g, '$1') : rawName
  const name = clean(decodeWords(unquoted)).replace(/\s+/g, ' ').trim().slice(0, 200)
  return name && name.toLowerCase() !== address ? { name, address } : { address }
}

/** The sender of a message, from its From header. */
export const senderOf = (message: GmailMessage) => parseFrom(header(message.payload, 'from'))

// ── Text ────────────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

const entities = (text: string) =>
  text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (whole, what: string) => {
    if (what[0] !== '#') return ENTITIES[what.toLowerCase()] ?? whole
    const code = what[1] === 'x' || what[1] === 'X' ? Number.parseInt(what.slice(2), 16) : Number.parseInt(what.slice(1), 10)
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
  })

/** An HTML body as plain text: what is not text is dropped, a block ends a line, and every tag is removed. Nothing is rendered. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
  // Decoded after the tags are gone, so "&lt;b&gt;" stays the five characters the person typed.
  return entities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
}

/** The line a mail program puts above the message it quotes. */
const QUOTE_STARTS = [
  // "On Mon, Dec 1, 2026 at 10:02 AM Sample Parent <p@example.com> wrote:", which a mail program may wrap onto a second line.
  /^On\b[^\n]{0,300}(?:\n[^\n]{0,200})?\bwrote:[ \t]*$/m,
  // The same line in Chinese: "…写道：" and "…寫道：".
  /^[^\n]{0,300}(?:写道|寫道)[：:][ \t]*$/m,
  /^-{2,}[ \t]*(?:Original Message|Forwarded message|原始邮件|原始郵件)[ \t]*-{2,}[ \t]*$/im,
  // Outlook: a block of From, Sent, To, Subject.
  /^From:[^\n]{0,300}\n(?:Sent|Date):[^\n]{0,300}$/m,
  /^发件人[:：][^\n]{0,300}$/m,
  /^寄件者[:：][^\n]{0,300}$/m,
]

/**
 * The reply without the earlier message quoted under it: everything from the
 * line "On … wrote:" on, and any line starting with ">". When the person wrote
 * only underneath the quote, cutting there would leave nothing, so then only
 * the quoted lines themselves are taken out.
 */
export function withoutQuoted(text: string): string {
  const body = clean(text)
  const lines = (part: string) =>
    part
      .split('\n')
      .filter((line) => !/^\s*>/.test(line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  let cut = body.length
  for (const start of QUOTE_STARTS) {
    const at = body.search(start)
    if (at >= 0 && at < cut) cut = at
  }
  const above = lines(body.slice(0, cut))
  if (above || cut === body.length) return above
  // Written under the quote: keep what is not quoted, without the line that introduced the quote.
  let rest = body
  for (const start of QUOTE_STARTS) rest = rest.replace(start, '')
  return lines(rest)
}

/** Every part of a message, outermost first. A message nested too deep to be a real one is not followed. */
function* partsOf(part: GmailPart | undefined, depth = 0): Generator<GmailPart> {
  if (!part || depth > 12) return
  yield part
  for (const inner of part.parts ?? []) yield* partsOf(inner, depth + 1)
}

const charsetOf = (part: GmailPart) => header(part, 'content-type').match(/charset\s*=\s*"?([^";\s]+)/i)?.[1]

const textIn = (part: GmailPart) => decode(Buffer.from(part.body?.data ?? '', 'base64url'), charsetOf(part))

/** Not longer than the database takes, and never ending on half of a character. */
const capped = (text: string) => {
  const cut = text.slice(0, MAX_REPLY_CHARS)
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut
}

/**
 * What the person wrote: the first text/plain part; with none, the text/html
 * part with its tags removed; with neither, Gmail's own one-line summary. Then
 * the quoted earlier message is taken off. A part that is a file is never read.
 */
export function replyText(message: GmailMessage): string {
  const parts = [...partsOf(message.payload)].filter((p) => !p.filename && p.body?.data)
  const plain = parts.find((p) => p.mimeType?.toLowerCase() === 'text/plain')
  const html = plain ? undefined : parts.find((p) => p.mimeType?.toLowerCase() === 'text/html')
  const text = plain ? textIn(plain) : html ? htmlToText(textIn(html)) : entities(message.snippet ?? '')
  return capped(withoutQuoted(text))
}

/** How many files came with the message. They are counted, not downloaded. */
export const attachmentCount = (message: GmailMessage): number => [...partsOf(message.payload)].filter((p) => Boolean(p.filename?.trim())).length
