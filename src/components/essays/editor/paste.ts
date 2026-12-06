// What a paste may bring into an essay: paragraphs, lists, bold, italic,
// underline and links. Everything else (fonts, sizes, colours, images, tables,
// scripts, styles) is dropped, so pasted words take the essay's own font and
// size. The cleaner turns any HTML into the few tags the editor's schema reads.

import { safeHref as followable } from '../../../../shared/safeUrl'

/** An address a link in an essay may hold: https, http or mailto. */
export const safeHref = (raw: unknown): string | undefined => followable(raw)

interface Marks {
  bold: boolean
  italic: boolean
  underline: boolean
  href?: string
}

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE', 'TR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'UL', 'OL', 'TABLE', 'DD', 'DT'])
const DROPPED = new Set(['SCRIPT', 'STYLE', 'IMG', 'SVG', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'CANVAS', 'PICTURE', 'FIGURE'])

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attr = (text: string) => escape(text).replace(/"/g, '&quot;')

function marksOf(el: HTMLElement, from: Marks): Marks {
  const tag = el.tagName
  const style = el.style
  const weight = style.fontWeight
  let bold = from.bold
  if (tag === 'B' || tag === 'STRONG') bold = true
  // Google Docs wraps a whole paste in <b style="font-weight:normal">.
  if (weight) bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
  let italic = from.italic || tag === 'I' || tag === 'EM'
  if (style.fontStyle) italic = style.fontStyle === 'italic' || style.fontStyle === 'oblique'
  let underline = from.underline || tag === 'U'
  const line = style.textDecorationLine || style.textDecoration
  if (line) underline = line.includes('underline')
  const href = tag === 'A' ? safeHref(el.getAttribute('href')) ?? from.href : from.href
  // A link is drawn underlined by itself.
  if (tag === 'A') underline = from.underline
  return { bold, italic, underline, href }
}

const wrap = (text: string, m: Marks): string => {
  let out = escape(text)
  if (!out) return ''
  if (m.underline) out = `<u>${out}</u>`
  if (m.italic) out = `<em>${out}</em>`
  if (m.bold) out = `<strong>${out}</strong>`
  if (m.href) out = `<a href="${attr(m.href)}">${out}</a>`
  return out
}

/** Pasted HTML as paragraphs the editor reads: `<p>` with an optional `data-list`, holding only strong, em, u and a. */
export function cleanPastedHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const paragraphs: string[] = []
  let line = ''
  let list: 'bullet' | 'number' | undefined
  let started = false

  const flush = (force = false) => {
    if (line.trim() || force) paragraphs.push(`<p${list ? ` data-list="${list}"` : ''}>${line.trim() ? line : ''}</p>`)
    line = ''
    started = false
  }

  const walk = (node: Node, marks: Marks, inList: 'bullet' | 'number' | undefined) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/[\r\n\t ]+/g, ' ')
      if (!text || (text === ' ' && !started)) return
      line += wrap(text, marks)
      started = true
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const tag = el.tagName
    if (DROPPED.has(tag)) return
    if (tag === 'BR') {
      flush(true)
      return
    }
    const block = BLOCKS.has(tag)
    const nextList = tag === 'UL' ? 'bullet' : tag === 'OL' ? 'number' : inList
    if (block) {
      flush()
      list = tag === 'LI' ? inList : undefined
    }
    const next = marksOf(el, marks)
    for (const child of Array.from(el.childNodes)) walk(child, next, nextList)
    if (block) {
      flush()
      list = undefined
    }
  }

  walk(parsed.body, { bold: false, italic: false, underline: false }, undefined)
  flush()
  return paragraphs.join('')
}

/** Pasted plain text as paragraphs: one a line, runs of blank lines kept as one empty paragraph at most. */
export function plainTextAsHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => `<p>${escape(l)}</p>`)
    .join('')
}
