// Offline checks of the essay page's Assistant tab: the opening caption, the
// counselor's bubble at the right and the assistant's plain answer, the `where`
// caption, a proposal's head, body and actions in order, its done word and its
// busy state, the peek head, the pill questions and their hiding, loading,
// thinking and problem, the foot caption and the input, nothing filled, and
// sizes by class. There is no DOM library in the repository, so Enter, pressing
// and scrolling are checked in a browser. The tab is rendered to markup with
// react-dom/server; the source is read for what is off the scale.
// No keys, no network. Only invented people.

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AssistantTabProps, AssistantTurn } from '../src/components/essays/workspace/contract'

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
const m = (await vite.ssrLoadModule('/src/components/essays/workspace/AssistantTab.tsx')) as typeof import('../src/components/essays/workspace/AssistantTab')

const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** A filled button: ui's primary look. */
const filled = (s: string) => countOf(s, /[\s"]bg-primary[\s"]/g)
/** The words of every button, in order. */
const buttons = (s: string) => [...s.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1].replace(/<[^>]+>/g, ''))
/** The opening tags of every button. */
const buttonTags = (s: string) => [...s.matchAll(/<button[^>]*>/g)].map((x) => x[0])

const OPENING = 'Working on this essay · the same assistant as on Today'
const PILLS = ['Does this answer the prompt?', 'What is missing from the plan?', 'What changed since I last read it?', 'Where is the length?']
const turns: AssistantTurn[] = [
  { id: 't1', role: 'user', text: 'We need more content. What could Maya add?', proposals: [] },
  {
    id: 't2',
    role: 'assistant',
    text: 'Two things from Maya Chen’s stories that this draft does not use yet:\nboth are from the Sep 14 meeting.',
    proposals: [
      { id: 'p1', title: 'Fixed the school PA system', body: 'The same habit, somewhere nobody thanked Maya. It could be the ending.', actions: [{ key: 'chat', label: 'Send to chat' }, { key: 'plan', label: 'Add to the plan' }], peek: true },
      { id: 'p2', title: 'Quit robotics club in 10th grade', body: 'A contrast: a team that built to win, not to understand.', actions: [{ key: 'chat', label: 'Send to chat' }, { key: 'plan', label: 'Add to the plan' }], peek: true, done: 'Added to the plan' },
      { id: 'p3', title: 'A note for the plan', body: 'Open on the radio at the Northgate repair stall.', actions: [{ key: 'plan', label: 'Add to the plan' }, { key: 'dismiss', label: 'Dismiss' }] },
    ],
  },
  { id: 't3', role: 'user', text: 'Is the Halden supplement too long?', where: 'In Why Halden', proposals: [] },
]
const props: AssistantTabProps = { turns, suggestions: PILLS, draft: '', onDraft: none, onAsk: none, onAction: none, onPeek: none }
const html = (o: Partial<AssistantTabProps> = {}) => renderToStaticMarkup(createElement(m.AssistantTab, { ...props, ...o }))
const slice = (s: string, from: string, to?: string) => s.slice(at(s, from), to ? at(s, to) : undefined)

// ── The frame ────────────────────────────────────────────────────────────────
{
  const h = html()
  check('the tab fills the height it is given', /^<div data-assistant-tab="true" class="flex min-h-0 flex-1 flex-col">/.test(h))
  check('the list scrolls, 16px in and 12px apart', /data-assistant-list="true" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"/.test(h))
  check('the opening caption comes first in the list', /data-assistant-list="true"[^>]*><p class="text-caption text-muted">Working on this essay · the same assistant as on Today<\/p>/.test(h))
  check('the foot caption and the input sit outside the list, at the foot, in that order', inOrder(h, ['data-assistant-pills', '</div></div><p data-assistant-foot', 'The assistant never writes essay text.', '<input']) && /class="text-caption text-muted px-4 pb-2">The assistant never writes essay text.</.test(h))
  check('the input: its name, the placeholder, the 8000 cap and the 32px tier, full width', /<input[^>]*aria-label="Ask the assistant"/.test(h) && h.includes('placeholder="Ask about this essay"') && h.includes('maxLength="8000"') && /<input class="[^"]*control-sm[^"]*w-full/.test(h))
  check('the input is 16px in from the sides and the foot', /<div class="px-4 pb-4"><input/.test(h))
  check('the input shows the draft', html({ draft: 'Where does it drag?' }).includes('value="Where does it drag?"'))
  check('nothing in the tab is filled', filled(h) === 0 && filled(html({ problem: 'x', onRetry: none })) === 0)
}

// ── Turns ────────────────────────────────────────────────────────────────────
{
  const h = html()
  check('the counselor’s turn is a grey bubble at the right, 85% wide at most, 12px round', /data-turn="user" class="flex min-w-0 flex-col gap-1 items-end"><p class="[^"]*max-w-\[85%\] rounded-card bg-surface-2 px-3 py-2">We need more content. What could Maya add\?<\/p>/.test(h))
  check('the assistant’s answer is plain text: no bubble, not at the right', /data-turn="assistant" class="flex min-w-0 flex-col gap-1"><p class="text-sm break-words whitespace-pre-wrap text-ink">Two things/.test(h))
  check('the answer keeps its line breaks and breaks long words', h.includes('does not use yet:\nboth are') && /data-turn="assistant"[^>]*><p class="[^"]*break-words whitespace-pre-wrap/.test(h))
  check('turns come in order', inOrder(h, [OPENING, 'What could Maya add?', 'Two things', 'Fixed the school PA system', 'Is the Halden supplement too long?']))
  check('a `where` caption sits small and muted above its turn', /data-turn="user" class="[^"]*items-end"><p class="text-caption text-muted">In Why Halden<\/p><p[^>]*>Is the Halden supplement too long\?/.test(h))
  check('no `where`, no caption', !slice(h, 'data-turn="user"', 'data-turn="assistant"').includes('text-caption'))
}

// ── Proposals ────────────────────────────────────────────────────────────────
{
  const h = html()
  const p1 = slice(h, 'data-proposal="p1"', 'data-proposal="p2"')
  const p2 = slice(h, 'data-proposal="p2"', 'data-proposal="p3"')
  const p3 = slice(h, 'data-proposal="p3"', 'data-turn="user" class="flex min-w-0 flex-col gap-1 items-end"><p class="text-caption')
  check('each proposal sits under a hairline, 10px below it', countOf(h, /data-proposal="p\d" class="min-w-0 border-t border-line pt-2\.5"/g) === 3)
  check('proposals follow their answer', inOrder(h, ['Two things', 'data-proposal="p1"', 'data-proposal="p2"', 'data-proposal="p3"']))
  check('the head, the body as a caption, then the actions', inOrder(p1, ['Fixed the school PA system', 'The same habit', 'Send to chat', 'Add to the plan']) && /<p class="text-caption text-muted mt-0\.5 mb-1[^"]*">The same habit/.test(p1))
  check('the actions are link buttons in a row 12px apart, in the order given', /data-actions="true" class="flex flex-wrap gap-x-3"/.test(p1) && JSON.stringify(buttons(p1)) === JSON.stringify(['Fixed the school PA system', 'Send to chat', 'Add to the plan']) && JSON.stringify(buttons(p3)) === JSON.stringify(['Add to the plan', 'Dismiss']))
  check('an action is accent caption text, never a box', /data-key="chat" class="text-caption min-h-6[^"]*text-accent hover:underline/.test(p1) && !/data-key="chat" class="[^"]*(?:border|bg-)/.test(p1))
  check('a peek head is a button with the medium heading text', /<button type="button" data-peek="true" class="text-label[^"]*text-heading hover:underline[^"]*">Fixed the school PA system<\/button>/.test(p1))
  check('done: the word as a muted caption, and no actions', /<p data-done="true" class="text-caption text-muted">Added to the plan<\/p>/.test(p2) && !p2.includes('data-actions') && !p2.includes('Send to chat'))
  check('a head without peek is plain medium text, not a button', /<p class="text-label break-words text-heading">A note for the plan<\/p>/.test(p3) && !p3.includes('data-peek'))
  const noPeek = html({ onPeek: undefined })
  check('peek without onPeek: plain text, no button', !noPeek.includes('data-peek') && /<p class="text-label break-words text-heading">Fixed the school PA system<\/p>/.test(noPeek))
  const busy = html({ busyId: 'p1' })
  const b1 = slice(busy, 'data-proposal="p1"', 'data-proposal="p2"')
  const b3 = slice(busy, 'data-proposal="p3"')
  check('busyId turns off that proposal’s actions only', countOf(b1, /data-key="[a-z]+"[^>]*disabled=""/g) === 2 && countOf(b3, /disabled=""/g) === 0)
  check('…and its peek head stays open', !/data-peek="true"[^>]*disabled/.test(b1))
}

// ── Pills, thinking, loading, problem ────────────────────────────────────────
{
  const h = html()
  check('the pills follow the last turn, in order', inOrder(h, ['Is the Halden supplement too long?', ...PILLS]) && at(h, 'data-assistant-pills') > at(h, 'data-turn="user" class="flex min-w-0 flex-col gap-1 items-end"><p class="text-caption'))
  check('a pill is 28px, fully round, a thread-coloured edge on white, 13px medium heading', countOf(h, /<button type="button" class="text-caption min-h-7 rounded-full border border-thread bg-surface px-2\.5[^"]*font-medium[^"]*text-heading/g) === 4)
  check('the pills wrap 6px apart, 4px below the last turn', /data-assistant-pills="true" class="mt-1 flex flex-wrap gap-1\.5"/.test(h))
  const fresh = html({ turns: [] })
  check('no turns: the pills alone under the opening caption', /Working on this essay · the same assistant as on Today<\/p><div data-assistant-pills/.test(fresh) && !fresh.includes('data-turn'))
  const thinking = html({ thinking: 'Reading the essay…' })
  check('thinking: a muted caption in the answer’s place, said politely', /<p role="status" data-assistant-thinking="true" class="text-caption text-muted">Reading the essay…<\/p>/.test(thinking) && inOrder(thinking, ['Is the Halden supplement too long?', 'Reading the essay…']))
  check('thinking: the pills are hidden', !thinking.includes('data-assistant-pills') && !PILLS.some((p) => thinking.includes(p)))
  check('no thinking, no status line', !h.includes('role="status"'))
  const loading = html({ turns: [], loading: true })
  check('loading: a quiet Loading… caption under the opening one', /Working on this essay · the same assistant as on Today<\/p><p class="text-caption text-muted">Loading…<\/p>/.test(loading))
  check('no loading, no Loading…', !h.includes('Loading…'))
  const bad = html({ problem: 'The assistant could not answer. Try again in a minute.', onRetry: none })
  check('problem: a warn caption read out at once, with Try again as a link', /role="alert" data-assistant-problem="true"[^>]*><span class="text-caption[^"]*text-warn">The assistant could not answer. Try again in a minute.<\/span><button type="button" class="text-caption[^"]*text-accent[^"]*">Try again<\/button>/.test(bad))
  check('problem without onRetry: no Try again button', !buttons(html({ problem: 'The assistant could not answer.' })).includes('Try again'))
  check('no problem, no alert', !h.includes('role="alert"'))
}

// ── Sizes ────────────────────────────────────────────────────────────────────
{
  const all = html({ problem: 'x', onRetry: none })
  const tags = buttonTags(all)
  check('every button is 44px under a finger, both ways', tags.length > 0 && tags.every((t) => t.includes('pointer-coarse:min-h-11') && t.includes('pointer-coarse:min-w-11')))
  check('with a mouse no button is over 32px: no 40px tier, no tall height', tags.every((t) => !/[\s"](?:control|min-h-(?:9|1[0-9])|h-(?:9|1[0-9]))[\s"]/.test(t)) && tags.every((t) => /[\s"]min-h-(?:5|6|7)[\s"]/.test(t)))
  // inputBase brings the 40px `control`; `control-sm` comes later in the CSS and wins, as in the Plan tab.
  check('the input is 32px with a mouse and 44px under a finger through the compact tier', /<input class="[^"]*control-sm/.test(all))
}

// ── The source ───────────────────────────────────────────────────────────────
{
  const src = readFileSync(new URL('../src/components/essays/workspace/AssistantTab.tsx', import.meta.url), 'utf8')
  const code = src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  check('no type under 13px and no uppercase', !/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b/.test(code))
  check('no colour outside the tokens', !/#[0-9a-fA-F]{3,6}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|blue|red|amber|green|white|black)\b/.test(code))
  check('no arbitrary px value; the one arbitrary value is the bubble’s 85%', !/-\[\d+px\]/.test(code) && JSON.stringify(code.match(/-\[[^\]]+\]/g)) === JSON.stringify(['-[85%]']))
  check('the tab calls no service, store or route', !/from '[^']*(services|store|lib\/supabase|react-router)/.test(code))
  check('no filled look in the source', !/\bbg-primary\b|variant="primary"/.test(code))
  check('a finger’s 44px tall is 44px wide too', countOf(code, /pointer-coarse:min-h-11/g) === countOf(code, /pointer-coarse:min-w-11/g))
  check('Enter asks only with words and while not thinking, and not mid-composition', /if \(text && !thinking\) onAsk\(text\)/.test(code) && /isComposing/.test(code) && /const text = draft\.trim\(\)/.test(code))
  check('a pill asks its own words', /onClick=\{\(\) => onAsk\(s\)\}/.test(code))
  check('no "her" or "his" in what is shown', !/>[^<{]*\b(?:her|his)\b[^<{]*</i.test(code) && !/`[^`]*\b(?:her|his)\b[^`]*`/i.test(code))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} assistant tab checks passed.` : `\n${failed} of ${count} assistant tab checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
