// Offline checks of reviews in the essay's Chat tab: the line above the chat
// box, the Send review dialog and its two sentences, the card in the chat, and
// the review opened in the Chat tab (every state of both kinds, the handled
// count, the buttons `acts` decides and their order, nothing filled, the back
// button's name, the empty review). There is no DOM library in the repository,
// so pressing, the reply box's keys and One at a time are checked in a browser. The pieces are rendered to
// markup with react-dom/server; the source is read for what is off the scale.
// No keys, no network. Only invented people.

import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReviewAct, ReviewCardProps, ReviewListProps, SendReviewDialogProps } from '../src/components/essays/workspace/contract'
import { REVIEW_LINE_MAX, type ReviewItem } from '../shared/essayWorkspace'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !detail ? '' : `  (${detail})`}`)
}

// ui.tsx reaches the store, which reads the build's settings (import.meta.env), which only Vite supplies.
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const r = (await vite.ssrLoadModule('/src/components/essays/workspace/Review.tsx')) as typeof import('../src/components/essays/workspace/Review')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** A filled button: ui's primary look. */
const filled = (s: string) => countOf(s, /[\s"]bg-primary[\s"]/g)
/** The words of every button, in order. */
const buttons = (s: string) => [...s.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''))
const ACT_WORDS = ['Accept', 'Reject', 'Reply', 'Resolve', 'Drop']
const actButtons = (s: string) => buttons(s).filter((b) => ACT_WORDS.includes(b))

// ── The line above the chat box ──────────────────────────────────────────────
{
  const n = html(r.ReviewNotSent, { line: '5 comments and 3 suggested edits not sent yet', onSend: none })
  check('the line is a quiet caption', /class="text-caption[^"]*text-muted">5 comments and 3 suggested edits not sent yet</.test(n))
  check('Send review is a medium-weight link as the reference draws it, never a second filled button beside Send', filled(n) === 0 && /font-medium[^>]*>Send review</.test(n) && countOf(n, /<button/g) === 1)
  check('the line comes before the button', inOrder(n, ['not sent yet', 'Send review']))
}

// ── The dialog ───────────────────────────────────────────────────────────────
const dialog: SendReviewDialogProps = { counts: '5 comments, 3 suggested edits', studentFirstName: 'Maya', inGoogleDoc: true, onSend: none, onClose: none }
const DOC = 'They are written into the Google Doc as comments and suggested edits under your name, and Maya gets one message in the chat.'
const CHAT = 'Maya gets one message in the chat with all of them.'
{
  const d = html(r.SendReviewDialog, dialog)
  check('the dialog is titled Send review', d.includes('>Send review</h2>'))
  check('it shows the counts', d.includes('>5 comments, 3 suggested edits</p>'))
  check('one optional single-line input with the placeholder and the cap', countOf(d, /<input/g) === 1 && !d.includes('<textarea') && d.includes('placeholder="Look these over before Thursday"') && d.includes(`maxLength="${REVIEW_LINE_MAX}"`))
  check('the input has a name that says it is optional, with the first name', d.includes('A line for Maya (optional)'))
  check('in a Google Doc: the sentence about the doc and the one message', d.includes(DOC) && !d.includes(CHAT))
  check('the sentence describes the dialog', (() => { const id = d.match(/aria-describedby="([^"]+)"/)?.[1]; return !!id && d.includes(`id="${id}" class="text-caption`) })())
  const chat = html(r.SendReviewDialog, { ...dialog, inGoogleDoc: false })
  check('not a Google Doc: the one message with all of them', chat.includes(CHAT) && !chat.includes('Google Doc'))
  check('the sentence uses the first name, never her or his', r.sendReviewSentence('James', true).includes('James gets one message') && !/\b(her|his)\b/.test(r.sendReviewSentence('James', true) + r.sendReviewSentence('James', false)))
  check('Cancel then the filled Send review, and only one filled', inOrder(d, ['>Cancel<', '>Send review</button>']) && filled(d) === 1 && /type="submit"[^>]*bg-primary[^>]*>Send review</.test(d))
  check('no problem line when there is none', !d.includes('role="alert"'))
  const busy = html(r.SendReviewDialog, { ...dialog, busy: true })
  check('busy: it says Sending… and cannot be pressed again', /aria-disabled="true" aria-busy="true"[^>]*>.*Sending…/.test(busy) && !busy.includes('>Send review</button>'))
  check('busy: the input and Cancel are off', /<input[^>]*disabled=""/.test(busy) && /disabled=""[^>]*>Cancel</.test(busy))
  const bad = html(r.SendReviewDialog, { ...dialog, problem: 'The review was not sent. Try again.' })
  check('a problem is a warn line read out at once', /role="alert" class="text-caption text-warn">The review was not sent. Try again.</.test(bad))
}

// ── The card in the chat ─────────────────────────────────────────────────────
const card: ReviewCardProps = { title: 'Review from Ms. Alvarez', counts: '5 comments, 3 suggested edits', line: 'Look these over before Thursday.', done: 3, total: 8, when: 'Dec 4', openLabel: 'Go through them', onOpen: none }
{
  const c = html(r.ReviewCard, card)
  check('one caption: the title, when and the counts', c.includes('>Review from Ms. Alvarez · Dec 4 · 5 comments, 3 suggested edits</p>'))
  check('the card is named by that caption', (() => { const id = c.match(/aria-labelledby="([^"]+)"/)?.[1]; return !!id && c.includes(`id="${id}"`) })())
  check('the counselor’s line under it', inOrder(c, ['5 comments, 3 suggested edits', 'Look these over before Thursday.']))
  check('a thin bar, 3 done and 5 to go, said as a count', /role="progressbar"[^>]*aria-valuemax="8" aria-valuenow="3" aria-valuetext="3 of 8 handled"/.test(c) && c.includes('flex-grow:3') && c.includes('flex-grow:5') && countOf(c, /class="h-1 rounded-full/g) === 2)
  check('"3 of 8 handled" and the quiet Go through them', c.includes('>3 of 8 handled<') && /bg-surface-2[^>]*>Go through them</.test(c) && filled(c) === 0)
  check('the card is a card: a hairline and the card radius, never a row per comment', /data-review-card="true"[^>]*class="rounded-card border border-line bg-surface px-3 py-2.5"/.test(c) && !c.includes('<li'))
  check('no warn caption without notSent', !c.includes('text-warn'))
  const plain = html(r.ReviewCard, { ...card, line: undefined, when: undefined, done: 0 })
  check('without a line or a time: title and counts only, and 0 handled', plain.includes('>Review from Ms. Alvarez · 5 comments, 3 suggested edits</p>') && plain.includes('>0 of 8 handled<') && !plain.includes('bg-good'))
  const warn = html(r.ReviewCard, { ...card, notSent: '2 were not sent: the text changed' })
  check('notSent is a warn caption at the foot', /class="text-caption mt-1 text-warn">2 were not sent: the text changed</.test(warn) && inOrder(warn, ['Go through them', '2 were not sent']))
  const all = html(r.ReviewCard, { ...card, done: 8 })
  check('all handled: the bar is all done', all.includes('>8 of 8 handled<') && !all.includes('bg-track'))
}

// ── The review in the Chat tab ───────────────────────────────────────────────
const base = { essayId: 'e1', reviewId: 'r1', where: 'doc' as const, before: '', replies: [], createdAt: '2026-12-04T08:05:00Z' }
const comment = (id: string, o: Partial<ReviewItem> = {}): ReviewItem => ({ ...base, id, kind: 'comment', author: 'Ms. Alvarez', authorKind: 'counselor', quote: 'He was a very good teacher.', comment: 'Show us one thing he taught you.', state: 'open', ...o })
const edit = (id: string, o: Partial<ReviewItem> = {}): ReviewItem => ({ ...base, id, kind: 'suggestion', author: 'Ms. Alvarez', authorKind: 'counselor', quote: 'very', replacement: 'patient', state: 'open', ...o })
const items: ReviewItem[] = [
  comment('c1'),
  comment('c2', { state: 'replied', replies: [{ author: 'Maya', authorKind: 'student', body: 'I added the soldering iron.', at: '2026-12-04T21:00:00Z' }] }),
  comment('c3', { state: 'resolved' }),
  edit('s1'),
  edit('s2', { state: 'accepted' }),
  edit('s3', { state: 'rejected', replacement: '' }),
  edit('s4', { state: 'text_changed', quote: '', before: 'I still have', replacement: ' the mark' }),
]
const studentActs = (i: ReviewItem): ReviewAct[] => (i.state !== 'open' ? [] : i.kind === 'suggestion' ? ['accept', 'reject', 'reply'] : ['reply', 'resolve'])
const list: ReviewListProps = { side: 'student', title: 'Review from Ms. Alvarez', line: 'Look these over before Thursday.', items, acts: studentActs, onBack: none, onShow: none, onAct: none }
{
  const l = html(r.ReviewList, list)
  check('the back arrow is named Back to the chat', /<button[^>]*aria-label="Back to the chat" title="Back to the chat"[^>]*><svg[^>]*lucide-arrow-left/.test(l))
  check('the header: back arrow, then the title as a heading', inOrder(l, ['Back to the chat', '<h2 class="text-label text-heading min-w-0">Review from Ms. Alvarez</h2>']))
  check('the line, then the handled count (text-changed items are not counted)', inOrder(l, ['Review from Ms. Alvarez</h2>', 'Look these over before Thursday.', '>4 of 6 handled<']))
  check('the switch: List and One at a time, List chosen', /role="radiogroup" aria-label="Show"/.test(l) && /aria-checked="true"[^>]*>List</.test(l) && /aria-checked="false"[^>]*>One at a time</.test(l))
  check('every item is listed', countOf(l, /data-review-item=/g) === items.length)
  check('nothing in the list is filled', filled(l) === 0)
  check('the quote is in the paper font, quoted, clamped to 3 lines', /<blockquote[^>]*class="line-clamp-3[^"]*font-paper[^"]*">“He was a very good teacher.”<\/blockquote>/.test(l))
  check('a comment: its text, then its author', inOrder(l, ['“He was a very good teacher.”', 'Show us one thing he taught you.', '>Ms. Alvarez · <span data-review-state="true" class="text-muted">Open<']))
  check('a reply shows under its comment and its state, with its author', inOrder(l.slice(at(l, 'data-state="replied"')), ['Show us one thing', '>Ms. Alvarez · ', '>Replied<', 'aria-label="Replies"', 'I added the soldering iron.', '>Maya<']))
  for (const [state, word] of [['open', 'Open'], ['replied', 'Replied'], ['resolved', 'Resolved'], ['accepted', 'Accepted'], ['rejected', 'Rejected']] as const) check(`the ${state} state reads ${word}`, new RegExp(`data-review-state="true" class="text-[a-z]+">${word}<`).test(l))
  check('"The text changed" is a warn caption', /data-review-state="true" class="text-warn">The text changed</.test(l))
  check('a suggested edit: the words before struck and muted, after underlined in the accent', /<del class="text-muted line-through">very<\/del> <ins class="text-accent underline decoration-accent">patient<\/ins>/.test(l))
  check('…labelled Suggested edit', inOrder(l, ['data-review-item="suggestion" data-state="open"', 'Suggested edit<', '<del']))
  const s3 = l.slice(at(l, 'data-state="rejected"'))
  check('an empty replacement reads as a removal', /Suggested removal<\/p><blockquote[^>]*><del class="text-muted line-through">very<\/del><\/blockquote>/.test(s3) && !s3.slice(0, at(s3, '</li>')).includes('<ins'))
  const s4 = l.slice(at(l, 'data-state="text_changed"'))
  check('an empty quote reads as an insertion, after the words before it', /Suggested insertion<\/p><blockquote[^>]*><span class="text-muted">…I still have <\/span><ins[^>]*> the mark<\/ins><\/blockquote>/.test(s4) && !s4.slice(0, at(s4, '</li>')).includes('<del'))
  check('Show in the essay on every item when onShow is given, as a text button', countOf(l, />Show in the essay</g) === items.length && /text-accent[^"]*"[^>]*>Show in the essay</.test(l))
  check('without onShow there is no Show in the essay', !html(r.ReviewList, { ...list, onShow: undefined }).includes('Show in the essay'))
  const open = l.slice(at(l, 'data-state="open"'), at(l, 'data-state="replied"'))
  check('acts decides a comment’s buttons and their order: Reply, Resolve', JSON.stringify(actButtons(open)) === JSON.stringify(['Reply', 'Resolve']))
  const s1 = l.slice(at(l, 'data-review-item="suggestion" data-state="open"'), at(l, 'data-state="accepted"'))
  check('…and a suggested edit’s: Accept, Reject, Reply', JSON.stringify(actButtons(s1)) === JSON.stringify(['Accept', 'Reject', 'Reply']))
  check('Show in the essay comes before the acts', inOrder(s1, ['Show in the essay', '>Accept<']))
  check('a settled item has no act buttons', actButtons(l.slice(at(l, 'data-state="resolved"'), at(l, 'data-review-item="suggestion"'))).length === 0)
  const reversed = html(r.ReviewList, { ...list, items: [edit('s1')], acts: () => ['resolve', 'reply', 'reject', 'accept'] })
  check('the order is the order acts gives', JSON.stringify(actButtons(reversed)) === JSON.stringify(['Resolve', 'Reply', 'Reject', 'Accept']))
  check('the act buttons are quiet, at the sm size', countOf(reversed, /data-act="[a-z]+"[^>]*class="[^"]*control-sm px-2\.5 bg-surface-2 text-heading/g) === 4)
  check('each act button is described by the item’s words', (() => { const id = reversed.match(/<blockquote id="([^"]+)"/)?.[1]; return !!id && countOf(reversed, new RegExp(`aria-describedby="${id}"`, 'g')) === 5 })())
  check('Reply is a toggle for its box, closed at first', /aria-expanded="false"[^>]*>Reply</.test(reversed) && !reversed.includes('aria-label="Reply"'))
  check('without acts the item has no act buttons at all', actButtons(html(r.ReviewList, { ...list, acts: () => [] })).length === 0)
}
{
  const mine = html(r.ReviewList, { ...list, side: 'counselor', items: [comment('c9', { where: 'held', state: 'text_changed' })], acts: () => ['drop'] })
  check('drop is the text button Drop', /data-act="drop"[^>]*class="[^"]*min-h-6[^"]*text-accent[^"]*">Drop</.test(mine) && filled(mine) === 0)
  check('the counselor side is marked', mine.includes('data-side="counselor"'))
  const busy = html(r.ReviewList, { ...list, busyId: 'c1' })
  const c1 = busy.slice(at(busy, 'data-state="open"'), at(busy, 'data-state="replied"'))
  const s1 = busy.slice(at(busy, 'data-review-item="suggestion" data-state="open"'), at(busy, 'data-state="accepted"'))
  check('busyId turns off that item’s buttons only', countOf(c1, /<button[^>]*disabled=""/g) === 3 && countOf(s1, /<button[^>]*disabled=""/g) === 0)
  const elsewhere = html(r.ReviewList, { ...list, elsewhere: 'Accept, reject and reply in the Google Doc. What you do there shows here.' })
  check('elsewhere is one caption at the foot', /class="text-caption text-muted">Accept, reject and reply in the Google Doc. What you do there shows here.<\/p><\/section>$/.test(elsewhere))
  const problem = html(r.ReviewList, { ...list, problem: 'The reply was not saved. Try again.' })
  check('a problem is a warn line', /role="alert" class="text-caption text-warn">The reply was not saved. Try again.</.test(problem))
  const empty = html(r.ReviewList, { ...list, items: [] })
  check('an empty review says Nothing in this review.', empty.includes('>Nothing in this review.<') && !empty.includes('handled') && !empty.includes('radiogroup') && empty.includes('Back to the chat'))
  const noLine = html(r.ReviewList, { ...list, line: undefined })
  check('without a line, no line', !noLine.includes('Look these over'))
  check('the list is a section named by its title', /<section data-review-list="list"[^>]*aria-label="Review from Ms. Alvarez"/.test(html(r.ReviewList, list)))
}

// ── The source ───────────────────────────────────────────────────────────────
{
  const src = readFileSync(new URL('../src/components/essays/workspace/Review.tsx', import.meta.url), 'utf8')
  const code = src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  check('no type under 13px and no uppercase', !/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b/.test(code))
  check('no colour outside the tokens', !/#[0-9a-fA-F]{3,6}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|blue|red|amber|green|white|black)\b/.test(code))
  check('no arbitrary px value', !/-\[\d+px\]/.test(code))
  check('the pieces call no service, store or route', !/from '[^']*(services|store|lib\/supabase|react-router)/.test(code))
  check('icons are 16px at stroke 1.75', /size: 16, strokeWidth: 1\.75/.test(code) && !/size=\{(?!16\})/.test(code))
  check('a finger’s 44px tall is 44px wide too', (code.match(/pointer-coarse:min-h-11/g) ?? []).length === (code.match(/pointer-coarse:min-w-11/g) ?? []).length)
  check('no "her" or "his" in what is shown', !/>[^<{]*\b(?:her|his)\b[^<{]*</i.test(code) && !/`[^`]*\b(?:her|his)\b[^`]*`/i.test(code))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} review checks passed.` : `\n${failed} of ${count} review checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
