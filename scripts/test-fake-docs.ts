// Offline checks of the invented Google Docs in server/google/fakeDocs.ts:
// creating a doc, reading it with indexes and a revision, every write request
// and its inverse, the revision check, a batch that fails whole, a table no
// range may touch, suggestions, comments, a second person's change, a 429, an
// expired token, sharing and a share Google refuses. Everything goes through
// fakeGoogle(url, init) as the real code's calls would, plus the engine's
// hooks. No keys, no network. Only invented people and schools. Run with:
//
//   npx tsx scripts/test-fake-docs.ts

import { readFileSync } from 'node:fs'
import { FAKE_ADDRESS, fakeGoogle } from '../server/google/fakeDrive.js'
import { FAKE_DOCS_COUNSELOR, fakeDocs, resetFakeDocs } from '../server/google/fakeDocs.js'
import type { DocsRequest } from '../shared/essayWorkspace.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── The shapes a read gives, as far as these checks look ─────────────────────

interface RunJson {
  startIndex: number
  endIndex: number
  textRun: { content: string; textStyle: Record<string, unknown>; suggestedInsertionIds?: string[]; suggestedDeletionIds?: string[] }
}
interface ElJson {
  startIndex: number
  endIndex: number
  sectionBreak?: unknown
  paragraph?: { elements: RunJson[]; paragraphStyle: Record<string, unknown>; bullet?: { listId: string; nestingLevel: number } }
  table?: { rows: number; columns: number; tableRows: { tableCells: { content: ElJson[] }[] }[] }
}
type ListsJson = Record<string, { listProperties: { nestingLevels: { glyphType?: string; glyphSymbol?: string }[] } }>
interface PostJson {
  postId: string
  content: string
  contentHtml: string
  author: { displayName: string; me: boolean; anonymous: boolean; user: string }
  createTime: string
  updateTime: string
  deleted?: boolean
  commentAction?: string
  suggestionAction?: string
}
interface CommentThreadJson {
  commentId: string
  anchorId: string
  headPost: PostJson
  replies: PostJson[]
  status: 'OPEN' | 'RESOLVED'
  plainTextQuote: string
}
interface SuggestionThreadJson {
  suggestionId: string
  headPost: PostJson
  replies: PostJson[]
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED'
  summaryText: string
  summaryHtml: string
}
type AnchorsJson = Record<string, { anchorId: string; ranges: { startIndex: number; endIndex: number; tabId?: string }[] }>
interface DocJson {
  documentId: string
  title: string
  revisionId: string
  body?: { content: ElJson[] }
  lists?: ListsJson
  tabs?: { documentTab: { body: { content: ElJson[] }; lists: ListsJson; commentAnchors?: AnchorsJson } }[]
  comments?: CommentThreadJson[]
  suggestions?: SuggestionThreadJson[]
}
interface SuggestionResponseJson {
  createdSuggestionIds: string[]
  updatedSummarySuggestionIds: string[]
  deletedSuggestionIds: string[]
  acceptedSuggestionIds: string[]
  rejectedSuggestionIds: string[]
}
interface BatchJson {
  documentId: string
  replies: Record<string, unknown>[]
  writeControl: { requiredRevisionId: string }
  suggestionResponses: SuggestionResponseJson[]
  commentUpdateState?: 'NO_UPDATES_REQUESTED' | 'ALL_SAVED'
}
interface ErrorJson {
  error: { code: number; status?: string; message: string; errors?: { reason: string }[] }
}

// ── Calling the invented Google as the real code would ──────────────────────

const DOCS = 'https://docs.googleapis.com/v1/documents'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const FULL = '?suggestionsViewMode=SUGGESTIONS_INLINE&includeTabsContent=true&commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED'

const COUNSELOR = 'fake-access-token'
const MAYA = { emailAddress: 'maya.chen@family.example', displayName: 'Maya Chen' }
const ALVAREZ = { emailAddress: 'ms.alvarez@counselors.example', displayName: 'Ms. Alvarez' }
const JORDAN = { emailAddress: 'jordan.reyes@elsewhere.example', displayName: 'Jordan Reyes' }

async function call<T>(method: string, url: string, token: string, body?: unknown): Promise<{ status: number; headers: Headers; json: T }> {
  const res = await fakeGoogle(url, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const text = await res.text()
  return { status: res.status, headers: res.headers, json: (text ? JSON.parse(text) : undefined) as T }
}
const read = async (id: string, token = COUNSELOR) => (await call<DocJson>('GET', `${DOCS}/${id}${FULL}`, token)).json
const batch = (id: string, token: string, requests: DocsRequest[] | unknown[], writeControl?: Record<string, unknown>) => call<BatchJson & ErrorJson>('POST', `${DOCS}/${id}:batchUpdate`, token, { requests, ...(writeControl ? { writeControl } : {}) })
const content = (d: DocJson) => d.tabs?.[0]?.documentTab.body.content ?? d.body?.content ?? []
const paras = (d: DocJson) => content(d).filter((e) => e.paragraph)
const paraText = (e: ElJson) => e.paragraph?.elements.map((r) => r.textRun.content).join('') ?? ''
const runs = (d: DocJson) => paras(d).flatMap((p) => p.paragraph!.elements)
const open = (d: DocJson) => (d.suggestions ?? []).filter((s) => s.status === 'OPEN')
const anchorOf = (d: DocJson, c: CommentThreadJson | undefined) => (c ? d.tabs?.[0]?.documentTab.commentAnchors?.[c.anchorId] : undefined)

/** The index where `needle` starts in the doc as read, counted from the runs' own indexes. */
function indexOf(d: DocJson, needle: string): number {
  const chars: { c: string; i: number }[] = []
  for (const r of runs(d)) r.textRun.content.split('').forEach((c, k) => chars.push({ c, i: r.startIndex + k }))
  const at = chars.map((x) => x.c).join('').indexOf(needle)
  if (at < 0) throw new Error(`"${needle}" is not in the doc.`)
  return chars[at]!.i
}
const range = (d: DocJson, needle: string) => ({ startIndex: indexOf(d, needle), endIndex: indexOf(d, needle) + needle.length })
/** The run holding the start of `needle`. */
const runAt = (d: DocJson, needle: string) => {
  const i = indexOf(d, needle)
  return runs(d).find((r) => r.startIndex <= i && i < r.endIndex)!
}

/** Every element starts where the one before ended, every run inside its paragraph does too, and each run's length is its text's. */
function contiguous(d: DocJson): string {
  const all = content(d)
  if (all[0]?.sectionBreak === undefined || all[0].startIndex !== 0 || all[0].endIndex !== 1) return 'no section break at 0 to 1'
  for (let k = 1; k < all.length; k++) {
    const e = all[k]!
    if (e.startIndex !== all[k - 1]!.endIndex) return `element ${k} starts at ${e.startIndex}, not ${all[k - 1]!.endIndex}`
    if (!e.paragraph) continue
    let at = e.startIndex
    for (const r of e.paragraph.elements) {
      if (r.startIndex !== at) return `a run starts at ${r.startIndex}, not ${at}`
      if (r.endIndex - r.startIndex !== r.textRun.content.length) return `a run's range is not its text's length`
      at = r.endIndex
    }
    if (at !== e.endIndex) return 'a paragraph ends past its runs'
    if (!paraText(e).endsWith('\n')) return 'a paragraph does not end with a newline'
  }
  return ''
}

resetFakeDocs()
fakeDocs.person('maya-token', MAYA)
fakeDocs.person('alvarez-token', ALVAREZ)
fakeDocs.person('jordan-token', JORDAN)

// ── The engine is pure, and the counselor is the invented Drive's ───────────
{
  const source = readFileSync(new URL('../server/google/fakeDocs.ts', import.meta.url), 'utf8')
  const imports = [...source.matchAll(/^import[^\n]*from '([^']+)'/gm)].map((m) => m[1])
  check('the engine imports nothing but the essay contracts', imports.length === 1 && imports[0] === '../../shared/essayWorkspace.js', imports.join(', '))
  // Comments may name what the engine avoids; the code may not use it.
  const code = source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  check('the engine uses no Node: no node:, fs, process or Buffer', !/node:|\bprocess\b|\bBuffer\b|from 'fs'|require\(/.test(code))
  check("the engine's counselor is the invented Drive's address", FAKE_DOCS_COUNSELOR === FAKE_ADDRESS)
}

// ── Create ───────────────────────────────────────────────────────────────────
{
  const made = await call<DocJson>('POST', DOCS, COUNSELOR, { title: 'Personal statement' })
  check('a doc is created', made.status === 200 && made.json.title === 'Personal statement' && /^[A-Za-z0-9_-]{20,}$/.test(made.json.documentId) && typeof made.json.revisionId === 'string')
  const id = made.json.documentId
  const doc = await read(id)
  check('a new doc has one empty paragraph at 1 to 2', paras(doc).length === 1 && paraText(paras(doc)[0]!) === '\n' && paras(doc)[0]!.startIndex === 1 && paras(doc)[0]!.endIndex === 2)
  check('a new doc has the revision the create gave', doc.revisionId === made.json.revisionId)
  const meta = await call<Record<string, unknown>>('GET', `${DRIVE}/${id}?fields=id,name,mimeType,version,modifiedTime,lastModifyingUser,webViewLink,capabilities`, COUNSELOR)
  const m = meta.json as { mimeType: string; name: string; version: string; webViewLink: string; capabilities: { canEdit: boolean }; lastModifyingUser: { emailAddress: string } }
  check('Drive finds the new doc, owned by the caller', meta.status === 200 && m.mimeType === 'application/vnd.google-apps.document' && m.name === 'Personal statement' && m.capabilities.canEdit && m.lastModifyingUser.emailAddress === FAKE_ADDRESS)
  check("Drive gives a version as a string of a number, and the doc's link", /^\d+$/.test(m.version) && m.webViewLink === `https://docs.google.com/document/d/${id}/edit`)
  const plain = (await call<DocJson>('GET', `${DOCS}/${id}`, COUNSELOR)).json
  check('without includeTabsContent the body is at the top level', plain.body !== undefined && plain.tabs === undefined && plain.comments === undefined && plain.suggestions === undefined)
  const tabsOnly = (await call<DocJson>('GET', `${DOCS}/${id}?includeTabsContent=true&suggestionsViewMode=SUGGESTIONS_INLINE`, COUNSELOR)).json
  check('without the comments view there are no comments, suggestion threads or anchors', tabsOnly.tabs?.length === 1 && tabsOnly.comments === undefined && tabsOnly.suggestions === undefined && tabsOnly.tabs[0]!.documentTab.commentAnchors === undefined)
  const refused = await call<ErrorJson>('GET', `${DOCS}/${id}?commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED`, COUNSELOR)
  const half = await call<ErrorJson>('GET', `${DOCS}/${id}?commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED&includeTabsContent=true`, COUNSELOR)
  check('the comments view without the other two parameters is refused', refused.status === 400 && half.status === 400)
  const existing = await call<{ id: string }>('GET', `${DRIVE}/kevin-essay-doc?fields=id`, COUNSELOR)
  check("the invented Drive's own files answer as before", existing.status === 200 && existing.json.id === 'kevin-essay-doc')
}

// ── Read with indexes ────────────────────────────────────────────────────────
const essay = fakeDocs.seed({
  title: 'Personal statement',
  owner: FAKE_ADDRESS,
  sharedWith: [MAYA.emailAddress],
  paragraphs: ['Personal statement', 'The robotics lab 🤖 smelled of solder the first night I stayed late.', 'By spring I could fix the arm myself.', 'Cedar Mesa High taught me to ask.'],
})
{
  const doc = await read(essay)
  check('the read has tabs, lists, comments and suggestions', doc.tabs?.length === 1 && doc.tabs[0]!.documentTab.lists !== undefined && Array.isArray(doc.comments) && Array.isArray(doc.suggestions))
  const gap = contiguous(doc)
  check('indexes are contiguous and each run is as long as its text', gap === '', gap)
  const emoji = paras(doc)[1]!
  check('an emoji counts two UTF-16 code units', emoji.endIndex - emoji.startIndex === 'The robotics lab 🤖 smelled of solder the first night I stayed late.\n'.length && indexOf(doc, ' smelled') - indexOf(doc, '🤖') === 2)
  check('a paragraph style has all six fields', ['namedStyleType', 'alignment', 'lineSpacing', 'spaceBelow', 'indentFirstLine', 'indentStart'].every((k) => k in emoji.paragraph!.paragraphStyle))
  check('text() gives the plain text', fakeDocs.text(essay) === 'Personal statement\nThe robotics lab 🤖 smelled of solder the first night I stayed late.\nBy spring I could fix the arm myself.\nCedar Mesa High taught me to ask.')
  const split = await batch(essay, COUNSELOR, [{ insertText: { location: { index: indexOf(doc, '🤖') + 1 }, text: 'x' } }])
  check('an index inside an emoji is refused', split.status === 400)
}

// ── Insert and delete, and what inserted text inherits ──────────────────────
{
  let doc = await read(essay)
  const before = fakeDocs.text(essay)
  const rev = doc.revisionId
  const at = indexOf(doc, ' smelled')
  const ins = await batch(essay, COUNSELOR, [{ insertText: { location: { index: at }, text: ' always' } }])
  check('insertText is applied, with a new revision in the answer', ins.status === 200 && fakeDocs.text(essay).includes('lab 🤖 always smelled') && ins.json.writeControl.requiredRevisionId !== rev && ins.json.replies.length === 1)
  const sr = ins.json.suggestionResponses
  check('an EDIT batch still answers one empty suggestion response per request, and no comment updates', sr.length === 1 && Object.values(sr[0]!).every((v) => Array.isArray(v) && v.length === 0) && Object.keys(sr[0]!).length === 5 && ins.json.commentUpdateState === 'NO_UPDATES_REQUESTED' && JSON.stringify(ins.json.replies) === '[{}]')
  doc = await read(essay)
  check('the read gives the new revision', doc.revisionId === ins.json.writeControl.requiredRevisionId && contiguous(doc) === '')
  const del = await batch(essay, COUNSELOR, [{ deleteContentRange: { range: range(doc, ' always') } }], { requiredRevisionId: doc.revisionId })
  check('deleteContentRange undoes it', del.status === 200 && fakeDocs.text(essay) === before)

  doc = await read(essay)
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: range(doc, 'solder'), textStyle: { bold: true }, fields: 'bold' } }])
  doc = await read(essay)
  await batch(essay, COUNSELOR, [{ insertText: { location: { index: indexOf(doc, 'solder') + 6 }, text: 'ing' } }])
  doc = await read(essay)
  check('inserted text takes the style of the character before it', runAt(doc, 'soldering').textRun.content.includes('soldering') && runAt(doc, 'soldering').textRun.textStyle.bold === true)
  await batch(essay, COUNSELOR, [{ insertText: { location: { index: indexOf(doc, 'soldering') }, text: 'hot ' } }])
  doc = await read(essay)
  check('at a run start mid-paragraph it takes the character before', runAt(doc, 'hot ').textRun.textStyle.bold !== true)
  const p3 = paras(doc)[2]!
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: { startIndex: p3.startIndex, endIndex: p3.startIndex + 2 }, textStyle: { italic: true }, fields: 'italic' } }])
  doc = await read(essay)
  await batch(essay, COUNSELOR, [{ insertText: { location: { index: paras(doc)[2]!.startIndex }, text: 'And ' } }])
  doc = await read(essay)
  check("at a paragraph's start it takes the character after", runAt(doc, 'And ').textRun.textStyle.italic === true)
  // Put the text back as it was, for the checks below: from the end of the doc to the start, so earlier indexes stay true.
  const ing = indexOf(doc, 'soldering') + 6
  await batch(essay, COUNSELOR, [
    { deleteContentRange: { range: range(doc, 'And ') } },
    { deleteContentRange: { range: { startIndex: ing, endIndex: ing + 3 } } },
    { deleteContentRange: { range: range(doc, 'hot ') } },
  ])
  doc = await read(essay)
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: { startIndex: 1, endIndex: paras(doc).at(-1)!.endIndex }, textStyle: {}, fields: 'bold,italic' } }])
  check('the text is back as it was', fakeDocs.text(essay) === before)
}

// ── Text style, and the mask that resets ─────────────────────────────────────
{
  let doc = await read(essay)
  const r = range(doc, 'robotics lab')
  await batch(essay, COUNSELOR, [
    {
      updateTextStyle: {
        range: r,
        textStyle: { bold: true, italic: true, underline: true, strikethrough: true, backgroundColor: { color: { rgbColor: { red: 1, green: 0.95, blue: 0.6 } } }, link: { url: 'https://cedar-mesa.example/robotics' }, weightedFontFamily: { fontFamily: 'Georgia' }, fontSize: { magnitude: 14, unit: 'PT' } },
        fields: 'bold,italic,underline,strikethrough,backgroundColor,link,weightedFontFamily,fontSize',
      },
    },
  ])
  doc = await read(essay)
  const s = runAt(doc, 'robotics lab').textRun
  check('updateTextStyle sets every field Google names', s.content === 'robotics lab' && s.textStyle.bold === true && s.textStyle.italic === true && s.textStyle.underline === true && s.textStyle.strikethrough === true && (s.textStyle.link as { url: string }).url === 'https://cedar-mesa.example/robotics' && (s.textStyle.weightedFontFamily as { fontFamily: string }).fontFamily === 'Georgia' && (s.textStyle.fontSize as { magnitude: number }).magnitude === 14 && (s.textStyle.backgroundColor as { color: { rgbColor: { red: number } } }).color.rgbColor.red === 1)
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: r, textStyle: { italic: true }, fields: 'bold,italic' } }])
  doc = await read(essay)
  const t = runAt(doc, 'robotics lab').textRun.textStyle
  check('a field in the mask and absent from the style is reset; one outside the mask stays', t.bold === undefined && t.italic === true && t.underline === true)
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: r, textStyle: { backgroundColor: {} }, fields: 'backgroundColor' } }])
  doc = await read(essay)
  check('an empty background colour takes the highlight off', runAt(doc, 'robotics lab').textRun.textStyle.backgroundColor === undefined)
  await batch(essay, COUNSELOR, [{ updateTextStyle: { range: r, textStyle: {}, fields: '*' } }])
  doc = await read(essay)
  check('the inverse leaves no style at all', Object.keys(runAt(doc, 'robotics lab').textRun.textStyle).length === 0 && runAt(doc, 'robotics lab').textRun.content.startsWith('The robotics lab'))
  const bad = await batch(essay, COUNSELOR, [{ updateTextStyle: { range: r, textStyle: { bold: true }, fields: 'boldness' } }])
  check('an unknown field in the mask is refused', bad.status === 400)
}

// ── Paragraph style, split and join ──────────────────────────────────────────
{
  let doc = await read(essay)
  const [, second, third] = paras(doc)
  await batch(essay, COUNSELOR, [{ updateParagraphStyle: { range: { startIndex: second!.endIndex - 3, endIndex: third!.startIndex + 2 }, paragraphStyle: { alignment: 'CENTER', lineSpacing: 200, spaceBelow: { magnitude: 8, unit: 'PT' }, indentFirstLine: { magnitude: 36, unit: 'PT' }, indentStart: { magnitude: 18, unit: 'PT' }, namedStyleType: 'HEADING_1' }, fields: 'alignment,lineSpacing,spaceBelow,indentFirstLine,indentStart,namedStyleType' } }])
  doc = await read(essay)
  const [first, p2, p3, p4] = paras(doc).map((p) => p.paragraph!.paragraphStyle)
  check('a paragraph style applies to every paragraph the range overlaps, and no other', p2!.alignment === 'CENTER' && p3!.alignment === 'CENTER' && p3!.lineSpacing === 200 && (p3!.indentStart as { magnitude: number }).magnitude === 18 && p3!.namedStyleType === 'HEADING_1' && first!.alignment === 'START' && p4!.alignment === 'START')
  await batch(essay, COUNSELOR, [{ updateParagraphStyle: { range: { startIndex: paras(doc)[2]!.startIndex, endIndex: paras(doc)[2]!.startIndex + 1 }, paragraphStyle: {}, fields: 'alignment,lineSpacing,spaceBelow,indentFirstLine,indentStart,namedStyleType' } }])
  doc = await read(essay)
  check('the mask resets the third paragraph and leaves the second', paras(doc)[2]!.paragraph!.paragraphStyle.alignment === 'START' && paras(doc)[2]!.paragraph!.paragraphStyle.lineSpacing === 100 && paras(doc)[1]!.paragraph!.paragraphStyle.alignment === 'CENTER')

  // Split: a newline in the text makes a new paragraph with the same style.
  const at = indexOf(doc, ' smelled')
  await batch(essay, COUNSELOR, [{ insertText: { location: { index: at }, text: '\n' } }])
  doc = await read(essay)
  check('a newline splits the paragraph, and the new one keeps its style', paras(doc).length === 5 && paraText(paras(doc)[1]!) === 'The robotics lab 🤖\n' && paraText(paras(doc)[2]!) === ' smelled of solder the first night I stayed late.\n' && paras(doc)[2]!.paragraph!.paragraphStyle.alignment === 'CENTER' && contiguous(doc) === '')
  // Join: deleting that newline joins them, keeping the first one's style.
  await batch(essay, COUNSELOR, [{ updateParagraphStyle: { range: { startIndex: paras(doc)[2]!.startIndex, endIndex: paras(doc)[2]!.startIndex + 1 }, paragraphStyle: { alignment: 'END' }, fields: 'alignment' } }])
  doc = await read(essay)
  const nl = paras(doc)[1]!.endIndex - 1
  await batch(essay, COUNSELOR, [{ deleteContentRange: { range: { startIndex: nl, endIndex: nl + 1 } } }])
  doc = await read(essay)
  check("deleting a newline joins two paragraphs, keeping the first one's style", paras(doc).length === 4 && paraText(paras(doc)[1]!) === 'The robotics lab 🤖 smelled of solder the first night I stayed late.\n' && paras(doc)[1]!.paragraph!.paragraphStyle.alignment === 'CENTER')
  await batch(essay, COUNSELOR, [{ updateParagraphStyle: { range: { startIndex: 1, endIndex: paras(doc).at(-1)!.endIndex }, paragraphStyle: {}, fields: '*' } }])
  doc = await read(essay)
  check('the inverse puts every paragraph back to normal text', paras(doc).every((p) => p.paragraph!.paragraphStyle.alignment === 'START' && p.paragraph!.paragraphStyle.namedStyleType === 'NORMAL_TEXT'))
}

// ── Bullets ──────────────────────────────────────────────────────────────────
{
  let doc = await read(essay)
  const [, b, c, d] = paras(doc)
  await batch(essay, COUNSELOR, [
    { createParagraphBullets: { range: { startIndex: b!.startIndex, endIndex: c!.startIndex + 1 }, bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN' } },
    { createParagraphBullets: { range: { startIndex: d!.startIndex, endIndex: d!.startIndex + 1 }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } },
  ])
  doc = await read(essay)
  const lists = doc.tabs![0]!.documentTab.lists
  const [, nb, nc, nd] = paras(doc).map((p) => p.paragraph!.bullet)
  check('createParagraphBullets puts both paragraphs in one numbered list', nb !== undefined && nb.listId === nc?.listId && nb.nestingLevel === 0 && lists[nb.listId]?.listProperties.nestingLevels[0]?.glyphType === 'DECIMAL')
  check('a bulleted list has the disc glyph', nd !== undefined && lists[nd.listId]?.listProperties.nestingLevels[0]?.glyphSymbol === '●' && paras(doc)[0]!.paragraph!.bullet === undefined)
  await batch(essay, COUNSELOR, [{ deleteParagraphBullets: { range: { startIndex: 1, endIndex: paras(doc).at(-1)!.endIndex } } }])
  doc = await read(essay)
  check('deleteParagraphBullets takes them off', paras(doc).every((p) => p.paragraph!.bullet === undefined))
}

// ── The revision check, and a batch that fails whole ────────────────────────
{
  const doc = await read(essay)
  const text = fakeDocs.text(essay)
  await batch(essay, COUNSELOR, [{ insertText: { location: { index: 1 }, text: 'A ' } }])
  const stale = await batch(essay, COUNSELOR, [{ insertText: { location: { index: 1 }, text: 'B ' } }], { requiredRevisionId: doc.revisionId })
  check('a stale requiredRevisionId is refused with FAILED_PRECONDITION', stale.status === 400 && stale.json.error.status === 'FAILED_PRECONDITION' && stale.json.error.code === 400)
  check('and nothing of it is applied', fakeDocs.text(essay) === `A ${text}`)
  const now = await read(essay)
  await batch(essay, COUNSELOR, [{ deleteContentRange: { range: { startIndex: 1, endIndex: 3 } } }])
  const after = await read(essay)
  const end = paras(after).at(-1)!.endIndex
  const cases: [string, unknown[]][] = [
    ['an index out of range', [{ insertText: { location: { index: 1 }, text: 'Z' } }, { insertText: { location: { index: end + 50 }, text: 'Y' } }]],
    ["deleting the doc's final newline", [{ insertText: { location: { index: 1 }, text: 'Z' } }, { deleteContentRange: { range: { startIndex: end - 2, endIndex: end + 1 } } }]],
    ['an unknown request type', [{ insertText: { location: { index: 1 }, text: 'Z' } }, { replaceAllText: { containsText: { text: 'lab' }, replaceText: 'shop' } }]],
    ['an empty range', [{ insertText: { location: { index: 1 }, text: 'Z' } }, { deleteContentRange: { range: { startIndex: 4, endIndex: 4 } } }]],
    ['an unknown suggestion', [{ insertText: { location: { index: 1 }, text: 'Z' } }, { acceptSuggestion: { suggestionId: 'suggest.none' } }]],
  ]
  for (const [what, requests] of cases) {
    const res = await batch(essay, COUNSELOR, requests)
    const doc2 = await read(essay)
    check(`${what} fails the whole batch and applies nothing`, res.status === 400 && res.json.error.code === 400 && fakeDocs.text(essay) === text && doc2.revisionId === after.revisionId, `${res.status}`)
  }
  check('the revision moved on each successful write only', now.revisionId !== after.revisionId)
}

// ── A table no range may touch ───────────────────────────────────────────────
{
  fakeDocs.addTable(essay, 1)
  let doc = await read(essay)
  const table = content(doc).find((e) => e.table)!
  check('a table sits in the body after the second paragraph', table !== undefined && content(doc).indexOf(table) === 3 && table.table!.rows === 2 && table.table!.columns === 2 && contiguous(doc) === '')
  const cell = table.table!.tableRows[0]!.tableCells[0]!.content[0]!
  check("a table's cells have indexes inside the table", cell.startIndex > table.startIndex && cell.endIndex < table.endIndex)
  const text = fakeDocs.text(essay)
  const before = paras(doc)[1]!
  const after = paras(doc)[2]!
  const tries: [string, unknown][] = [
    ['a deletion across the table', { deleteContentRange: { range: { startIndex: before.endIndex - 3, endIndex: after.startIndex + 2 } } }],
    ['a deletion inside the table', { deleteContentRange: { range: { startIndex: cell.startIndex, endIndex: cell.startIndex + 2 } } }],
    ['deleting the newline before the table', { deleteContentRange: { range: { startIndex: before.endIndex - 1, endIndex: before.endIndex } } }],
    ['a style over the table', { updateTextStyle: { range: { startIndex: before.startIndex, endIndex: after.endIndex }, textStyle: { bold: true }, fields: 'bold' } }],
    ['a paragraph style over the table', { updateParagraphStyle: { range: { startIndex: table.startIndex, endIndex: table.startIndex + 1 }, paragraphStyle: { alignment: 'CENTER' }, fields: 'alignment' } }],
    ['text inserted in the table', { insertText: { location: { index: cell.startIndex }, text: 'x' } }],
    ['a comment over the table', { insertComment: { range: { startIndex: before.startIndex, endIndex: after.startIndex + 1 }, content: 'Look here.' } }],
  ]
  for (const [what, request] of tries) {
    const res = await batch(essay, COUNSELOR, [request])
    check(`${what} is refused`, res.status === 400 && fakeDocs.text(essay) === text)
  }
  const ok = await batch(essay, COUNSELOR, [
    { insertText: { location: { index: after.startIndex }, text: 'Then ' } },
    { insertText: { location: { index: before.endIndex - 1 }, text: '!' } },
  ])
  doc = await read(essay)
  check('the text either side of the table can still be edited', ok.status === 200 && paraText(paras(doc)[2]!).startsWith('Then By spring') && paraText(paras(doc)[1]!).endsWith('late.!\n') && contiguous(doc) === '')
  const raw = fakeDocs.raw(essay)
  check('raw() shows the table in the internal state', raw.body.some((el) => el.kind === 'table'))
}

// ── Suggested edits ─────────────────────────────────────────────────────────
const draft = fakeDocs.seed({ title: 'Why Cedar Mesa', owner: FAKE_ADDRESS, sharedWith: [MAYA.emailAddress], paragraphs: ['I stayed late in the lab every night.', 'My teacher noticed.'] })
{
  let doc = await read(draft)
  const word = range(doc, 'late')
  const far = range(doc, 'My teacher')
  // Each request applies to the result of the one before, so the far one goes first.
  const res = await batch(draft, 'maya-token', [
    { deleteContentRange: { range: far } },
    { insertText: { location: { index: word.endIndex }, text: ' and later' } },
    { deleteContentRange: { range: { startIndex: word.startIndex - 1, endIndex: word.endIndex } } },
  ], { writeMode: 'SUGGEST' })
  const responses = res.json.suggestionResponses ?? []
  const [farId, nearId] = responses.flatMap((r) => r.createdSuggestionIds)
  const ids = [nearId, farId]
  check('a SUGGEST batch answers one suggestion response per request, with the ids each made', res.status === 200 && responses.length === 3 && responses[0]!.createdSuggestionIds.length === 1 && responses[1]!.createdSuggestionIds.length === 1)
  check('a request joining a suggestion made earlier in the batch creates nothing and updates its summary', responses[2]!.createdSuggestionIds.length === 0 && responses[2]!.updatedSummarySuggestionIds.join() === nearId)
  doc = await read(draft)
  const insRun = runAt(doc, ' and later')
  const delRun = runAt(doc, ' late')
  const farRun = runAt(doc, 'My teacher')
  check('inserted text is in the doc carrying its suggestion id', insRun.textRun.content === ' and later' && insRun.textRun.suggestedInsertionIds?.[0] === ids[0])
  check('deleted text stays in the doc carrying its suggestion id', delRun.textRun.content === ' late' && delRun.textRun.suggestedDeletionIds?.[0] === ids[0])
  check('requests next to each other share an id; one far away has its own', farRun.textRun.suggestedDeletionIds?.[0] === ids[1] && ids[0] !== ids[1])
  check('the read lists both suggestion threads, open, headed by the caller', doc.suggestions?.length === 2 && doc.suggestions.every((s) => s.status === 'OPEN' && s.headPost.author.user === fakeDocs.userOf(MAYA.emailAddress) && s.headPost.author.displayName === 'Maya Chen' && s.headPost.author.me === false && s.headPost.createTime && s.replies.length === 0))
  const near = doc.suggestions?.find((s) => s.suggestionId === ids[0])
  const farThread = doc.suggestions?.find((s) => s.suggestionId === ids[1])
  check('a suggestion thread describes itself from its characters', near?.summaryText === 'Replace: " late" with " and later"' && farThread?.summaryText === 'Delete: "My teacher"' && near.summaryHtml === 'Replace: &quot; late&quot; with &quot; and later&quot;')
  const mayaRead = await read(draft, 'maya-token')
  check('`me` is true when the author is the one reading', mayaRead.suggestions?.every((s) => s.headPost.author.me === true) === true)
  check('text() leaves suggested insertions out and keeps suggested deletions', fakeDocs.text(draft) === 'I stayed late in the lab every night.\nMy teacher noticed.')
  check('indexes stay contiguous with suggestions in', contiguous(doc) === '')

  const styled = await batch(draft, 'maya-token', [{ updateTextStyle: { range: far, textStyle: { bold: true }, fields: 'bold' } }], { writeMode: 'SUGGEST' })
  check('a style request in SUGGEST mode is refused', styled.status === 400)
  const commented = await batch(draft, 'maya-token', [{ insertComment: { range: range(doc, 'lab'), content: 'Is this the right word?' } }], { writeMode: 'SUGGEST' })
  doc = await read(draft)
  check('insertComment in a SUGGEST batch is a plain comment', commented.status === 200 && commented.json.suggestionResponses[0]!.createdSuggestionIds.length === 0 && commented.json.commentUpdateState === 'ALL_SAVED' && doc.comments?.length === 1 && doc.suggestions?.length === 2)

  // A reply on a suggestion's thread, named by suggestionId.
  const replied = await batch(draft, COUNSELOR, [{ addCommentReply: { suggestionId: ids[0]!, post: { content: 'I like this change.' } } }])
  doc = await read(draft)
  const replyPost = (replied.json.replies[0] as { addCommentReply?: { post: PostJson } }).addCommentReply?.post
  check("a reply to a suggestion id lands on that suggestion's thread", doc.suggestions?.find((s) => s.suggestionId === ids[0])?.replies[0]?.content === 'I like this change.' && replyPost?.content === 'I like this change.' && replyPost.author.me === true && replied.json.commentUpdateState === 'ALL_SAVED')
  const viaComment = await batch(draft, COUNSELOR, [{ addCommentReply: { commentId: ids[0]!, post: { content: 'Wrong door.' } } }])
  const both = await batch(draft, COUNSELOR, [{ addCommentReply: { commentId: ids[0]!, suggestionId: ids[0]!, post: { content: 'Both.' } } }])
  check('a suggestion is not found through commentId, and a reply naming both ids is refused', viaComment.status === 400 && both.status === 400)

  // Accept the first, reject the second.
  const accepted = await batch(draft, COUNSELOR, [{ acceptSuggestion: { suggestionId: ids[0]! } }])
  check('accepting keeps the insertion and takes out the deletion', fakeDocs.text(draft) === 'I stayed and later in the lab every night.\nMy teacher noticed.' && accepted.json.suggestionResponses[0]!.acceptedSuggestionIds.join() === ids[0] && accepted.json.suggestionResponses[0]!.deletedSuggestionIds.length === 0)
  const rejected = await batch(draft, COUNSELOR, [{ rejectSuggestion: { suggestionId: ids[1]! } }])
  doc = await read(draft)
  check('rejecting a deletion keeps the text as plain text', fakeDocs.text(draft) === 'I stayed and later in the lab every night.\nMy teacher noticed.' && runs(doc).every((r) => !r.textRun.suggestedDeletionIds && !r.textRun.suggestedInsertionIds) && open(doc).length === 0 && rejected.json.suggestionResponses[0]!.rejectedSuggestionIds.join() === ids[1])
  const ended = doc.suggestions ?? []
  check('a settled thread stays in the read, saying how it ended and what it was', ended.find((s) => s.suggestionId === ids[0])?.status === 'ACCEPTED' && ended.find((s) => s.suggestionId === ids[0])?.summaryText === 'Replace: " late" with " and later"' && ended.find((s) => s.suggestionId === ids[1])?.status === 'REJECTED' && ended.find((s) => s.suggestionId === ids[1])?.summaryText === 'Delete: "My teacher"')
  const twice = await batch(draft, COUNSELOR, [{ acceptSuggestion: { suggestionId: ids[0]! } }])
  check('a settled suggestion cannot be accepted again', twice.status === 400)

  // A suggested insertion rejected, a suggested deletion accepted, and a suggested new paragraph.
  const two = await batch(draft, 'maya-token', [{ insertText: { location: { index: indexOf(doc, 'noticed') }, text: 'finally\n' } }], { writeMode: 'SUGGEST' })
  doc = await read(draft)
  check('a suggested newline makes a suggested paragraph', paras(doc).length === 3 && fakeDocs.text(draft).endsWith('My teacher noticed.'))
  await batch(draft, COUNSELOR, [{ rejectSuggestion: { suggestionId: two.json.suggestionResponses[0]!.createdSuggestionIds[0]! } }])
  doc = await read(draft)
  check('rejecting an insertion takes it out, newline and all', paras(doc).length === 2 && paraText(paras(doc)[1]!) === 'My teacher noticed.\n')
  const three = await batch(draft, 'maya-token', [{ deleteContentRange: { range: range(doc, ' every night') } }], { writeMode: 'SUGGEST' })
  check('a suggested deletion is described as one', (await read(draft)).suggestions?.find((s) => s.suggestionId === three.json.suggestionResponses[0]!.createdSuggestionIds[0])?.summaryText === 'Delete: " every night"')
  // The same as acceptSuggestion, through a reply that carries the action.
  const viaReply = await batch(draft, COUNSELOR, [{ addCommentReply: { suggestionId: three.json.suggestionResponses[0]!.createdSuggestionIds[0]!, post: { content: 'Tighter.', suggestionAction: 'ACCEPT' } } }])
  check('accepting a deletion takes the text out', fakeDocs.text(draft) === 'I stayed and later in the lab.\nMy teacher noticed.')
  const viaPost = (viaReply.json.replies[0] as { addCommentReply?: { post: PostJson } }).addCommentReply?.post
  check('a reply with suggestionAction ACCEPT accepts it, carries the action and is listed as accepted', viaReply.status === 200 && viaPost?.suggestionAction === 'ACCEPT' && viaReply.json.suggestionResponses[0]!.acceptedSuggestionIds.join() === three.json.suggestionResponses[0]!.createdSuggestionIds[0] && (await read(draft)).suggestions?.find((s) => s.suggestionId === three.json.suggestionResponses[0]!.createdSuggestionIds[0])?.replies[0]?.suggestionAction === 'ACCEPT')
  doc = await read(draft)
  const own = await batch(draft, 'maya-token', [{ insertText: { location: { index: indexOf(doc, '.') }, text: ' alone' } }], { writeMode: 'SUGGEST' })
  doc = await read(draft)
  const undo = await batch(draft, 'maya-token', [{ deleteContentRange: { range: range(doc, ' alone') } }], { writeMode: 'SUGGEST' })
  doc = await read(draft)
  const ownId = own.json.suggestionResponses[0]!.createdSuggestionIds[0]
  check('deleting your own suggested insertion in SUGGEST mode takes it out', own.status === 200 && !paraText(paras(doc)[0]!).includes('alone') && open(doc).length === 0 && !doc.suggestions?.some((s) => s.suggestionId === ownId))
  check('and answers it as deleted, creating nothing', undo.json.suggestionResponses[0]!.deletedSuggestionIds.join() === ownId && undo.json.suggestionResponses[0]!.createdSuggestionIds.length === 0)
}

// ── Comments, a reply, resolve and reopen ───────────────────────────────────
{
  let doc = await read(draft)
  const res = await batch(draft, COUNSELOR, [{ insertComment: { range: range(doc, 'My teacher'), content: 'Name the teacher.' } }])
  const thread = (res.json.replies[0] as { insertComment?: { commentThread: CommentThreadJson } }).insertComment?.commentThread
  const commentId = thread?.commentId
  check('insertComment answers with the comment thread', res.status === 200 && typeof commentId === 'string' && thread!.headPost.content === 'Name the teacher.' && thread!.status === 'OPEN' && thread!.plainTextQuote === 'My teacher' && thread!.replies.length === 0 && res.json.commentUpdateState === 'ALL_SAVED')
  check('its anchor id is not its comment id', typeof thread?.anchorId === 'string' && thread.anchorId !== commentId)
  await batch(draft, 'maya-token', [{ addCommentReply: { commentId: commentId!, post: { content: 'Ms. Alvarez, my physics teacher.' } } }])
  await batch(draft, COUNSELOR, [{ addCommentReply: { commentId: commentId!, post: { content: 'Good.', commentAction: 'RESOLVE' } } }])
  doc = await read(draft)
  const c = doc.comments?.find((x) => x.commentId === commentId)
  const a = anchorOf(doc, c)
  check('the read has the comment, its quoted text, and its anchor in the tab', c !== undefined && c.plainTextQuote === 'My teacher' && a?.anchorId === c.anchorId && a.ranges.length === 1 && a.ranges[0]!.startIndex === indexOf(doc, 'My teacher') && a.ranges[0]!.endIndex === indexOf(doc, 'My teacher') + 10)
  const posts = c ? [c.headPost, ...c.replies] : []
  check('the head post is the comment and the replies follow, each with its author', c?.replies.length === 2 && c.headPost.content === 'Name the teacher.' && c.headPost.author.user === fakeDocs.userOf(FAKE_ADDRESS) && c.headPost.author.me === true && c.replies[0]!.author.displayName === 'Maya Chen' && c.replies[0]!.author.me === false && posts.every((p) => p.postId && p.createTime && p.updateTime && p.author.anonymous === false && p.contentHtml === p.content))
  check('a RESOLVE reply resolves it and carries the action', c?.status === 'RESOLVED' && c.replies[1]!.commentAction === 'RESOLVE' && c.headPost.commentAction === undefined && c.headPost.suggestionAction === undefined)
  check('no post names an email address', !JSON.stringify([doc.comments, doc.suggestions]).includes('@') && posts.every((p) => !('emailAddress' in p.author)))
  await batch(draft, 'maya-token', [{ addCommentReply: { commentId: commentId!, post: { commentAction: 'REOPEN' } } }])
  doc = await read(draft)
  check('a REOPEN reply reopens it', doc.comments?.find((x) => x.commentId === commentId)?.status === 'OPEN')
  await batch(draft, COUNSELOR, [{ insertText: { location: { index: 1 }, text: 'Today ' } }])
  doc = await read(draft)
  check('an anchor moves with its text', anchorOf(doc, doc.comments?.find((x) => x.commentId === commentId))?.ranges[0]?.startIndex === indexOf(doc, 'My teacher'))
  const unknown = await batch(draft, COUNSELOR, [{ addCommentReply: { commentId: 'AAAAnone', post: { content: 'Hello.' } } }])
  const neither = await batch(draft, COUNSELOR, [{ addCommentReply: { post: { content: 'Hello.' } } }])
  const wrongAction = await batch(draft, COUNSELOR, [{ addCommentReply: { commentId: commentId!, post: { suggestionAction: 'ACCEPT' } } }])
  check('a reply to an unknown comment, to no thread, or with a suggestion action on a comment is refused', unknown.status === 400 && neither.status === 400 && wrongAction.status === 400)
  // A comment whose every character is deleted keeps its thread, with an anchor that has no ranges.
  const gone = await batch(draft, COUNSELOR, [{ insertComment: { range: range(doc, 'Today'), content: 'Cut this.' } }])
  const goneId = (gone.json.replies[0] as { insertComment: { commentThread: CommentThreadJson } }).insertComment.commentThread.commentId
  doc = await read(draft)
  await batch(draft, COUNSELOR, [{ deleteContentRange: { range: range(doc, 'Today ') } }])
  doc = await read(draft)
  const orphan = doc.comments?.find((x) => x.commentId === goneId)
  check('a comment whose text is all gone keeps its thread, and its anchor has no ranges', orphan?.plainTextQuote === 'Today' && anchorOf(doc, orphan)?.ranges.length === 0)
}

// ── A second person changes the doc between reads ───────────────────────────
{
  const doc = await read(draft)
  const metaBefore = (await call<{ version: string }>('GET', `${DRIVE}/${draft}?fields=version`, COUNSELOR)).json
  fakeDocs.other(draft, MAYA, [{ insertText: { location: { index: indexOf(doc, 'noticed') }, text: 'quietly ' } }])
  const after = await read(draft)
  const meta = (await call<{ version: string; lastModifyingUser: { displayName: string; emailAddress: string }; modifiedTime: string }>('GET', `${DRIVE}/${draft}?fields=version,lastModifyingUser,modifiedTime`, COUNSELOR)).json
  check("the second person's change is in the next read, with a new revision", fakeDocs.text(draft).endsWith('My teacher quietly noticed.') && after.revisionId !== doc.revisionId)
  check('Drive shows them as the last to modify it, with a higher version', meta.lastModifyingUser.emailAddress === MAYA.emailAddress && meta.lastModifyingUser.displayName === 'Maya Chen' && Number(meta.version) > Number(metaBefore.version))
  const stale = await batch(draft, COUNSELOR, [{ insertText: { location: { index: 1 }, text: 'X' } }], { requiredRevisionId: doc.revisionId })
  check('a write made against the read before their change is refused', stale.status === 400 && stale.json.error.status === 'FAILED_PRECONDITION')
  const theirs = fakeDocs.other(draft, MAYA, [{ deleteContentRange: { range: range(after, ' quietly') } }], 'SUGGEST')
  const sugg = await read(draft)
  check('a second person can suggest too', open(sugg).some((s) => s.headPost.author.user === fakeDocs.userOf(MAYA.emailAddress)) && fakeDocs.text(draft).endsWith('My teacher quietly noticed.'))
  check('other() answers replies and one suggestion response per request', theirs.replies.length === 1 && theirs.suggestionResponses.length === 1 && theirs.suggestionResponses[0]!.createdSuggestionIds.length === 1)
  let threw = false
  try {
    fakeDocs.other(draft, MAYA, [{ insertText: { location: { index: 9999 }, text: 'x' } }])
  } catch {
    threw = true
  }
  check('other() throws on a batch Google would refuse', threw)
}

// ── User ids ────────────────────────────────────────────────────────────────
{
  const id = fakeDocs.userOf(MAYA.emailAddress)
  check('a user id is users/ and digits, the same for the same address however written, and different per person', /^users\/\d+$/.test(id) && fakeDocs.userOf(' Maya.Chen@Family.example ') === id && fakeDocs.userOf(JORDAN.emailAddress) !== id)
}

// ── A 429, a 500, an expired token, an unknown token ────────────────────────
{
  fakeDocs.failNext('429')
  const busy = await call<ErrorJson>('GET', `${DOCS}/${draft}${FULL}`, COUNSELOR)
  check('a 429 answers RESOURCE_EXHAUSTED with retry-after 1', busy.status === 429 && busy.json.error.status === 'RESOURCE_EXHAUSTED' && busy.json.error.code === 429 && busy.headers.get('retry-after') === '1')
  const again = await call<DocJson>('GET', `${DOCS}/${draft}${FULL}`, COUNSELOR)
  check('the next call succeeds', again.status === 200)
  fakeDocs.failNext('500', 2)
  const one = await call<ErrorJson>('GET', `${DOCS}/${draft}`, COUNSELOR)
  const two = await call<ErrorJson>('GET', `${DOCS}/${draft}`, COUNSELOR)
  const three = await call<DocJson>('GET', `${DOCS}/${draft}`, COUNSELOR)
  check('failNext with times fails that many calls, then answers', one.status === 500 && two.status === 500 && three.status === 200)
  fakeDocs.failNext('expired')
  const expired = await call<ErrorJson>('POST', `${DOCS}/${draft}:batchUpdate`, COUNSELOR, { requests: [{ insertText: { location: { index: 1 }, text: 'X' } }] })
  check('an expired token answers 401 and writes nothing', expired.status === 401 && !fakeDocs.text(draft).startsWith('X'))
  const stranger = await call<ErrorJson>('GET', `${DOCS}/${draft}`, 'nobody-token')
  check('an unknown token answers 401', stranger.status === 401)
}

// ── Sharing ──────────────────────────────────────────────────────────────────
{
  const id = fakeDocs.seed({ title: 'Activity essay', owner: ALVAREZ.emailAddress, paragraphs: ['Robotics, three years.'] })
  const outsiderDocs = await call<ErrorJson>('GET', `${DOCS}/${id}${FULL}`, 'maya-token')
  const outsiderDrive = await call<ErrorJson>('GET', `${DRIVE}/${id}?fields=id`, 'maya-token')
  check('someone the doc is not shared with gets 403 on Docs and 404 on Drive', outsiderDocs.status === 403 && outsiderDrive.status === 404)
  const write = await batch(id, 'jordan-token', [{ insertText: { location: { index: 1 }, text: 'X' } }])
  check('and cannot write to it', write.status === 403 && fakeDocs.text(id) === 'Robotics, three years.')

  const silent = await call<{ id: string; type: string; role: string; emailAddress: string }>('POST', `${DRIVE}/${id}/permissions?sendNotificationEmail=false`, 'alvarez-token', { type: 'user', role: 'writer', emailAddress: MAYA.emailAddress })
  check('a share answers with the permission', silent.status === 200 && silent.json.type === 'user' && silent.json.role === 'writer' && silent.json.emailAddress === MAYA.emailAddress && typeof silent.json.id === 'string')
  const loud = await call<{ id: string }>('POST', `${DRIVE}/${id}/permissions`, 'alvarez-token', { type: 'user', role: 'writer', emailAddress: JORDAN.emailAddress })
  const shares = fakeDocs.shares()
  check('a share with sendNotificationEmail=false is recorded as silent', shares.find((s) => s.emailAddress === MAYA.emailAddress)?.silent === true)
  check('a share without the flag is recorded as not silent', loud.status === 200 && shares.find((s) => s.emailAddress === JORDAN.emailAddress)?.silent === false)
  const shared = await call<DocJson>('GET', `${DOCS}/${id}${FULL}`, 'maya-token')
  const sharedMeta = await call<{ capabilities: { canEdit: boolean } }>('GET', `${DRIVE}/${id}?fields=capabilities`, 'maya-token')
  check('the person shared with can read it and edit it', shared.status === 200 && sharedMeta.status === 200 && sharedMeta.json.capabilities.canEdit)

  fakeDocs.refuseShare('someone@outside.example')
  const refused = await call<ErrorJson>('POST', `${DRIVE}/${id}/permissions?sendNotificationEmail=false`, 'alvarez-token', { type: 'user', role: 'writer', emailAddress: 'someone@outside.example' })
  check('a refused share answers 400 cannotShareOutsideDomain', refused.status === 400 && refused.json.error.message === 'Sharing is not allowed with this address.' && refused.json.error.errors?.[0]?.reason === 'cannotShareOutsideDomain')
  check('and is recorded as refused', fakeDocs.shares().find((s) => s.emailAddress === 'someone@outside.example')?.refused === true)

  const list = await call<{ permissions: { id: string; role: string; emailAddress: string }[] }>('GET', `${DRIVE}/${id}/permissions?fields=permissions(id,role,emailAddress)`, 'alvarez-token')
  check('the permissions list has the owner and both shares', list.status === 200 && list.json.permissions.length === 3 && list.json.permissions.some((p) => p.role === 'owner' && p.emailAddress === ALVAREZ.emailAddress))
  const gone = await call<unknown>('DELETE', `${DRIVE}/${id}/permissions/${silent.json.id}`, 'alvarez-token')
  const afterDocs = await call<ErrorJson>('GET', `${DOCS}/${id}${FULL}`, 'maya-token')
  const afterDrive = await call<ErrorJson>('GET', `${DRIVE}/${id}?fields=id`, 'maya-token')
  check('unsharing removes the permission and the person loses the doc', gone.status === 204 && afterDocs.status === 403 && afterDrive.status === 404)
  const ownerGone = await call<ErrorJson>('DELETE', `${DRIVE}/${id}/permissions/${list.json.permissions.find((p) => p.role === 'owner')!.id}`, 'alvarez-token')
  check("the owner's permission cannot be removed", ownerGone.status === 403)
}

// ── What the engine kept: calls and counts ──────────────────────────────────
{
  const calls = fakeDocs.calls()
  check('calls() lists every call with method, address, who and status', calls.length > 50 && calls.every((c) => typeof c.method === 'string' && c.url.startsWith('https://') && typeof c.status === 'number') && calls.some((c) => c.status === 429) && calls.some((c) => c.who === undefined && c.status === 401))
  check('calls() keeps no body', calls.every((c) => Object.keys(c).sort().join() === 'method,status,url,who'))
  const mine = fakeDocs.counts(FAKE_ADDRESS)
  const reads = calls.filter((c) => c.who === FAKE_ADDRESS && c.method === 'GET').length
  const writes = calls.filter((c) => c.who === FAKE_ADDRESS && c.method !== 'GET').length
  check("counts() gives this minute's reads and writes for one person", mine.reads === reads && mine.writes === writes && mine.reads > 0 && mine.writes > 0, JSON.stringify(mine))
  check("counts() keeps people apart", fakeDocs.counts(MAYA).writes > 0 && fakeDocs.counts(MAYA).writes < mine.writes)
  resetFakeDocs()
  check('resetFakeDocs starts again', fakeDocs.calls().length === 0 && fakeDocs.shares().length === 0 && (await call<ErrorJson>('GET', `${DOCS}/${draft}`, COUNSELOR)).status === 404 && (await call<ErrorJson>('GET', `${DOCS}/${draft}`, 'maya-token')).status === 401)
}

console.log(failed === 0 ? `\nAll ${count} invented Google Docs checks passed.` : `\n${failed} of ${count} invented Google Docs checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
