// Offline checks of the essay page's shell: the header's order, the save
// state's fixed box, the one pill, the Linked count and list, the rail's tabs
// and its folded strip, the framed Google Doc's fallback, and the phone
// layout. The pieces are rendered to markup with react-dom/server; the source
// is read for sizes and colours off the scale. No keys, no network. Only
// invented people and schools.

import { readFileSync } from 'node:fs'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { EssayHeaderProps, EssayPageProps, EssayRailProps, GoogleDocFrameProps, StudentPhoneEssayProps } from '../src/components/essays/workspace/contract'
import type { LinkedButtonProps } from '../src/components/essays/workspace/LinkedButton'
import type { LinkGroup } from '../shared/essayWorkspace'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !detail ? '' : `  (${detail})`}`)
}

// ui.tsx reaches the store, which reads the build's settings (import.meta.env), which only Vite supplies:
// the components are loaded through Vite's own loader, with no server listening and nothing fetched.
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const page = (await vite.ssrLoadModule('/src/components/essays/workspace/EssayPage.tsx')) as typeof import('../src/components/essays/workspace/EssayPage')
const linked = (await vite.ssrLoadModule('/src/components/essays/workspace/LinkedButton.tsx')) as typeof import('../src/components/essays/workspace/LinkedButton')
const frame = (await vite.ssrLoadModule('/src/components/essays/workspace/GoogleDocFrame.tsx')) as typeof import('../src/components/essays/workspace/GoogleDocFrame')
const stage = (await vite.ssrLoadModule('/src/components/essays/workspace/stage.tsx')) as typeof import('../src/components/essays/workspace/stage')
const phone = (await vite.ssrLoadModule('/src/components/essays/workspace/StudentPhoneEssay.tsx')) as typeof import('../src/components/essays/workspace/StudentPhoneEssay')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length

const links: LinkGroup[] = [
  { name: 'Uses', items: [{ kind: 'story', id: 's1', title: 'Saturdays at the repair stall', note: 'In the draft' }, { kind: 'story', id: 's2', title: "Her grandfather's radio" }] },
  { name: 'Starting point for', items: [{ kind: 'essay', id: 'e2', title: 'Why Halden', note: 'Drafting' }] },
]

const counselorHeader: EssayHeaderProps = {
  side: 'counselor',
  back: { label: 'Back to Maya Chen, Essays', onBack: none },
  name: 'Personal statement',
  others: [
    { id: 'e1', name: 'Personal statement', stage: 'revising', current: true },
    { id: 'e2', name: 'Why Halden', stage: 'drafting' },
  ],
  onOpenOther: none,
  student: { name: 'Maya Chen', onOpen: none },
  target: 'Common App',
  stage: 'revising',
  turn: "Maya's turn · due Tue",
  save: 'Saved to Google Docs',
  links,
  onOpenLink: none,
  onAddLink: none,
  more: [{ label: 'Open in Google Docs', href: 'https://docs.google.com/document/d/abc/edit' }],
  railOpen: true,
  onToggleRail: none,
}
const studentHeader: EssayHeaderProps = { ...counselorHeader, side: 'student', back: undefined, student: undefined, turn: undefined, onAddLink: undefined, save: 'Saving…' }

const counselorTabs: EssayRailProps['tabs'] = [
  { key: 'chat', label: 'Chat' },
  { key: 'plan', label: 'Plan', count: '2/4' },
  { key: 'assistant', label: 'Assistant' },
]
const rail = (over: Partial<EssayRailProps> = {}): EssayRailProps => ({ side: 'counselor', open: true, tabs: counselorTabs, current: 'chat', onSelect: none, onOpen: none, children: createElement('div', { id: 'tab-content' }, 'The chat'), ...over })
const pageProps = (over: Partial<EssayPageProps> = {}): EssayPageProps => ({ header: counselorHeader, middle: createElement('div', { id: 'middle' }, 'The draft'), rail: rail(), ...over })

// ── The header ───────────────────────────────────────────────────────────────
{
  const c = html(page.EssayHeader, counselorHeader)
  check('the header is one <header> row, 48px, that never wraps', countOf(c, /<header/g) === 1 && /<header[^>]*class="[^"]*\bh-12\b/.test(c) && /<header[^>]*whitespace-nowrap/.test(c))
  check('…with a hairline under it and 0 12px 0 16px padding', /<header[^>]*border-b border-line[^"]*pl-4 pr-3/.test(c))
  check('the counselor header has its items in order', inOrder(c, ['aria-label="Back to Maya Chen, Essays"', 'Personal statement', 'Maya Chen · Common App · Revising', "Maya&#x27;s turn · due Tue", 'Saved to Google Docs', 'aria-label="Linked, 3"', '>More</button>', 'aria-label="Show or hide the side panel"']))
  check('the back button names where it goes, as hover text too', /aria-label="Back to Maya Chen, Essays" title="Back to Maya Chen, Essays"/.test(c))
  check('the essay name opens the menu of the other essays', /aria-haspopup="menu"[^>]*class="text-section/.test(c) || /class="text-section[^"]*"[^>]*aria-haspopup="menu"/.test(c))
  check('the student name is plain muted caption text, as the reference’s, not a link', /<span data-header-caption="true" class="text-caption min-w-0 truncate text-muted">Maya Chen · Common App · Revising<\/span>/.test(c) && !/>Maya Chen<\/button>/.test(c))
  check('no breadcrumb and no second row', !/breadcrumb/i.test(c) && !/<nav/.test(c) && countOf(c, /<header/g) === 1)
  check('the save state sits in a box at least 132px wide that a longer state may widen, right-aligned, said politely', /data-save-state="true" aria-live="polite" class="[^"]*\bmin-w-33\b[^"]*text-right/.test(c) && !/data-save-state="true"[^>]*class="[^"]*(?<![\w-])w-33\b/.test(c))
  check('the turn pill is the reference pill: caption medium, warn on warn-soft, round, 26px high (13px on a 20px line, 3px above and below), 10px each side', /<span data-turn-pill="true" class="text-caption inline-flex h-6\.5 shrink-0 leading-5 items-center rounded-full bg-warn-soft px-2\.5 font-medium text-warn">Maya&#x27;s turn · due Tue<\/span>/.test(c))
  check('…and it is the only pill on the page', countOf(html(page.EssayPage, pageProps()), /rounded-full/g) === 1)
  check('the Linked button carries the count and its hover text', /title="What this essay is linked to" aria-label="Linked, 3" aria-expanded="false"/.test(c) && />3<\/span>/.test(c))
  check('the fold button is pressed with the rail open, and names its keys', /aria-pressed="true" aria-keyshortcuts="Meta\+\\ Control\+\\"/.test(c))
  const headerButton = 'text-caption control-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 font-medium text-muted hover:bg-surface-2 hover:text-heading'
  check('More is drawn as the reference: no fill, quiet text, 32px, 10px each side', c.includes(`<button type="button" class="${headerButton}" title="Share, Open in Google Docs, Copy for the application, Name this version, Read aloud, Find and replace, Zoom, Focus" aria-haspopup="menu">More</button>`))
  check('Linked is drawn the same way, with the count after its icon, filled only while its list is open', new RegExp(`<button type="button" class="${headerButton.replace(/[.:]/g, (m) => `\\${m}`)} aria-expanded:bg-surface-2 aria-expanded:text-heading" title="What this essay is linked to" aria-label="Linked, 3" aria-expanded="false">`).test(c))
  check('neither Linked nor More has a grey fill', !/bg-surface-2 text-heading/.test(c))
  check('the header has no filled button', !c.includes('bg-primary'))

  const s = html(page.EssayHeader, studentHeader)
  check('the student header has its items in order', inOrder(s, ['Personal statement', 'Common App · Revising', 'Saving…', 'aria-label="Linked, 3"', '>More</button>', 'aria-label="Show or hide the side panel"']))
  check('…with no back button, no student link and no pill', !s.includes('Back to') && !s.includes('Maya Chen') && !s.includes('text-warn'))
  check('the student caption is the target and the stage only', /data-header-caption="true" class="[^"]*">Common App · Revising<\/span>/.test(s))

  const folded = html(page.EssayHeader, { ...counselorHeader, railOpen: false })
  check('the fold button is not pressed with the rail folded', folded.includes('aria-pressed="false"'))

  const quiet = html(page.EssayHeader, { ...counselorHeader, focus: true })
  check('in focus the caption, the pill and the save state are hidden by opacity, not removed, and only the pointer over the header brings them back', countOf(quiet, /opacity-0 transition-opacity group-hover\/header:opacity-100/g) === 3 && !quiet.includes('group-focus-within/header:opacity-100') && quiet.includes('Saved to Google Docs') && quiet.includes('Maya&#x27;s turn'))
  check('out of focus nothing is hidden', !c.includes('opacity-0'))
}

// ── The Linked list ──────────────────────────────────────────────────────────
{
  const props: LinkedButtonProps = { links, onOpenLink: none, onAddLink: none }
  const l = html(linked.LinkedList, props)
  check('the list is 280px on the float surface', /class="float w-70 /.test(l))
  check('…drawn as the reference’s .card: a 1px line, 10px corners, 10px 12px inside', /data-linked-list="true" class="float w-70 rounded-\[10px\] border border-line whitespace-normal px-3 py-2\.5 /.test(l))
  check('each group is a muted caption, then its links, in order', inOrder(l, ['>Uses</div>', 'Saturdays at the repair stall', 'In the draft', 'Her grandfather', '>Starting point for</div>', 'Why Halden', 'Link a story or an essay']))
  check('each link is a 28px row', countOf(l, /class="flex min-h-7 items-center/g) === 3)
  check('the add link sits above a hairline', /border-t border-line pt-2"><button[^>]*>Link a story or an essay/.test(l))
  const bare = html(linked.LinkedList, { links: [], onOpenLink: none, onAddLink: none })
  check('with no links: "Nothing linked yet" and the add link', bare.includes('Nothing linked yet') && bare.includes('Link a story or an essay'))
  const student = html(linked.LinkedList, { links, onOpenLink: none })
  check('without onAddLink there is no add link', !student.includes('Link a story or an essay'))
  const zero = html(linked.LinkedButton, { links: [], onOpenLink: none })
  check('the button reads 0 with nothing linked', zero.includes('aria-label="Linked, 0"'))
}

// ── The page and the rail ────────────────────────────────────────────────────
{
  const p = html(page.EssayPage, pageProps())
  check('the page is a column filling its parent', p.startsWith('<div class="flex min-h-0 flex-1 flex-col">'))
  check('the middle scrolls on its own', /<div class="min-h-0 flex-1 overflow-auto"><div id="middle">/.test(p))
  check('a normal page has no filled button', !p.includes('bg-primary'))
  check('nothing on the page is a card: no shadow, no rounded box', !/shadow|rounded-card|rounded-modal|rounded-xl|\bcard\b/.test(p))
  const flush = html(page.EssayPage, pageProps({ flush: true }))
  check('flush fills edge to edge with no scroll of its own', /<div class="flex min-h-0 flex-1 flex-col"><div id="middle">/.test(flush) && !/overflow-auto"><div id="middle"/.test(flush))
  const barred = html(page.EssayPage, pageProps({ bar: createElement('div', { id: 'bar' }, 'Plan') }))
  check('the bar sits above the middle, unwrapped', /<section[^>]*><div id="bar">Plan<\/div><div class="min-h-0 flex-1 overflow-auto"><div id="middle">/.test(barred))

  const r = html(page.EssayRail, rail())
  check('the rail is 320px with a line on its left', /<aside[^>]*class="[^"]*border-l border-line[^"]*w-80/.test(r))
  check('the fold animates its width over 160ms, not under reduced motion', /transition-\[width\] duration-\[160ms\] motion-reduce:transition-none/.test(r))
  check('the tabs are Chat, Plan 2/4, Assistant in a tablist', inOrder(r, ['role="tablist"', '>Chat</button>', 'Plan<span class="nums font-normal text-muted">2/4</span>', '>Assistant</button>']))
  check('the tabs are 36px, caption medium, underlined when selected', countOf(r, /class="text-caption inline-flex h-9 items-center gap-1 border-b-2 px-2\.5 font-medium/g) === 3 && /aria-selected="true"[^>]*class="[^"]*border-primary/.test(r))
  check('one roving tab stop', countOf(r, /tabindex="0"/g) === 1 && countOf(r, /tabindex="-1"/g) === 2)
  check('the tabs control a tabpanel around the content', /aria-controls="([^"]+)"/.test(r) && r.includes(`role="tabpanel" id="${/aria-controls="([^"]+)"/.exec(r)?.[1]}"`) && /role="tabpanel"[^>]*><div id="tab-content">/.test(r))
  check('the rail neither pads nor scrolls its content', /role="tabpanel"[^>]*class="flex min-h-0 flex-1 flex-col"/.test(r) && !/role="tabpanel"[^>]*(p-\d|overflow)/.test(r))
  const studentRail = html(page.EssayRail, rail({ side: 'student', tabs: counselorTabs.slice(0, 2) }))
  check('a student rail has two tabs', countOf(studentRail, /role="tab"/g) === 2 && !studentRail.includes('Assistant'))

  const strip = html(page.EssayRail, rail({ open: false }))
  check('folded, the rail is a 40px strip', /<aside[^>]*class="[^"]*\bw-10\b/.test(strip) && !strip.includes('role="tablist"'))
  check('…with three named 32px icon buttons', inOrder(strip, ['aria-label="Chat"', 'aria-label="Plan"', 'aria-label="Assistant"']) && countOf(strip, /control-sm w-8/g) === 3)
  check('…the plan count under the Plan icon', /data-strip="plan"[\s\S]*?<\/button><span class="text-caption nums max-w-10 truncate text-muted">2\/4<\/span>/.test(strip))
  check('…and no content', !strip.includes('tab-content'))
  check('the strip stays 40px with "2/4": the column is w-10, the count cannot grow past it, the rail clips', /data-strip-column="true" class="flex w-10 flex-col items-center/.test(strip) && /max-w-10 truncate[^"]*">2\/4</.test(strip) && /<aside[^>]*overflow-hidden[^"]*w-10"/.test(strip))
  check('the Assistant icon is the app’s Spark, not Sparkles', strip.includes('data-spark') && !readFileSync(new URL('../src/components/essays/workspace/EssayPage.tsx', import.meta.url), 'utf8').includes('Sparkles'))
}

// ── The framed Google Doc ────────────────────────────────────────────────────
{
  const props: GoogleDocFrameProps = { url: 'https://docs.google.com/document/d/abc/edit', title: 'Personal statement', fallbackText: 'The first radio I ever opened was not mine.\nOn Saturdays I worked at the repair stall.' }
  const f = html(frame.GoogleDocFrame, props)
  check('the frame is an iframe of the address, no referrer, clipboard allowed', /<iframe src="https:\/\/docs\.google\.com\/document\/d\/abc\/edit" title="Personal statement" referrerPolicy="no-referrer" allow="clipboard-read; clipboard-write"/i.test(f))
  check('…edge to edge with no border, radius or card', /<iframe[^>]*class="block h-full w-full flex-1 border-0"/.test(f) && !/rounded|shadow/.test(f.replace(/rounded-control/g, '')))
  check('…with Having trouble? as a text link, and no filled button', f.includes('Having trouble?') && !f.includes('bg-primary'))
  const fb = html(frame.DocFallback, props)
  check('the fallback has exactly one filled button, Open in Google Docs, opening outside', countOf(fb, /(?<![\w:-])bg-primary(?![\w-])/g) === 1 && /<a href="https:\/\/docs\.google\.com\/document\/d\/abc\/edit" target="_blank" rel="noopener noreferrer" class="[^"]*bg-primary[^"]*">Open in Google Docs<\/a>/.test(fb))
  check('…says why in one caption line, by default', fb.includes('Google Docs did not open here.'))
  check('…and the copy, one paragraph a line, in text-letter in the 680px column 40px down', /max-w-170[^"]*pt-10/.test(fb) && /text-letter/.test(fb) && countOf(fb, /<p>/g) === 2)
  check('…with a given reason in place of the default', html(frame.DocFallback, { ...props, fallbackReason: 'Google blocks this frame.' }).includes('Google blocks this frame.'))
}

// ── The student on a phone ───────────────────────────────────────────────────
{
  const props: StudentPhoneEssayProps = { name: 'Personal statement', caption: 'Common App · 412 of 650 words · due Jan 1', tab: 'step', onTab: none, chatNew: 1, onBack: none, step: createElement('div', { id: 'step' }, 'Step') as ReactNode, essay: createElement('textarea', { id: 'essay', defaultValue: 'Draft' }), chat: createElement('div', { id: 'chat' }, 'Chat') }
  const m = html(phone.StudentPhoneEssay, props)
  check('the phone header: Essays as a back button, the name as h1, the caption', inOrder(m, ['>Essays</button>', '<h1 class="text-section">Personal statement</h1>', 'Common App · 412 of 650 words · due Jan 1']))
  check('three 44px tabs in order, with "Chat · 1 new"', inOrder(m, ['>Next step</button>', '>Essay</button>', '>Chat · 1 new</button>']) && countOf(m, /inline-flex h-11 items-center/g) === 3)
  check('the back control is 44px for a finger, drawn as its 18px caption line (13px taken back above and below), under the reference’s 20px top', /class="text-caption -my-3\.25 flex h-11 [^"]*">Essays<\/button>/.test(m) && /<header class="[^"]*pb-3 pt-5">/.test(m))
  check('…the current tab at weight 600 with a 2px primary line, the others 400 and muted', /aria-selected="true"[^>]*class="[^"]*border-primary font-semibold text-heading"[^>]*>Next step</.test(m) && countOf(m, /border-transparent font-normal text-muted/g) === 2)
  check('every tab stays mounted; only the current one shows', m.includes('id="step"') && m.includes('id="essay"') && m.includes('id="chat"') && countOf(m, /role="tabpanel"[^>]*hidden=""/g) === 2)
  const onChat = html(phone.StudentPhoneEssay, { ...props, tab: 'chat' })
  check('with Chat open the tab reads Chat, not "1 new", as in the reference', onChat.includes('>Chat</button>') && !onChat.includes('1 new'))
  check('without new messages the tab reads Chat', html(phone.StudentPhoneEssay, { ...props, chatNew: undefined }).includes('>Chat</button>'))
}

// ── The stage dot ────────────────────────────────────────────────────────────
{
  check('each stage has its own dot colour', new Set(Object.values(stage.STAGE_DOT)).size === 5 && stage.STAGE_DOT.not_started === 'bg-thread' && stage.STAGE_DOT.revising === 'bg-accent' && stage.STAGE_DOT.final === 'bg-good')
  const dot = html(stage.StageDot, { stage: 'revising' })
  check('a stage dot is 8px and hidden from a screen reader', /^<span aria-hidden="true" data-stage="revising" class="inline-block h-2 w-2 shrink-0 rounded-full bg-accent"><\/span>$/.test(dot))
  check('with label: the dot, 8px, then the word in muted caption', /<span class="text-caption inline-flex items-center gap-2 whitespace-nowrap text-muted"><span aria-hidden="true"[^>]*bg-silver"><\/span>Planning<\/span>/.test(html(stage.StageDot, { stage: 'planning', label: true })))
  check('the warn colour is not a stage: it means late', !Object.values(stage.STAGE_DOT).includes('bg-warn'))
}

// ── Every icon button has a name ─────────────────────────────────────────────
{
  const all = [html(page.EssayPage, pageProps()), html(page.EssayRail, rail({ open: false }))].join('')
  const buttons = all.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []
  const unnamed = buttons.filter((b) => !/aria-label="[^"]+"/.test(b) && b.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim() === '')
  check('every icon-only button is named', unnamed.length === 0, unnamed.join(' | '))
}

// ── The source keeps to the scale ────────────────────────────────────────────
{
  const files = ['EssayPage.tsx', 'LinkedButton.tsx', 'GoogleDocFrame.tsx', 'StudentPhoneEssay.tsx', 'stage.tsx'].map((f) => ({ f, src: readFileSync(new URL(`../src/components/essays/workspace/${f}`, import.meta.url), 'utf8') }))
  const code = (s: string) => s.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const bad = (re: RegExp) => files.filter(({ src }) => re.test(code(src))).map(({ f }) => f).join(', ')
  check('no text under 13px (text-xs is 13px here)', readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').includes('--text-xs: 13px;') && bad(/text-\[(\d|1[0-2])px\]|text-2xs/) === '', bad(/text-\[(\d|1[0-2])px\]/))
  check('no uppercase', bad(/\buppercase\b/) === '')
  check('no arbitrary colour', bad(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/) === '', bad(/#[0-9a-fA-F]{3,8}\b|rgba?\(/))
  // The only arbitrary values left: the rail's width transition and its 160ms, and the Linked list's
  // 10px corners (no token holds them), and ui-style `[...]` selectors none of these files use. Each one
  // is explained beside it in the source.
  const arbitrary = files.flatMap(({ f, src }) => (code(src).match(/[\w:-]+-\[[^\]]+\]/g) ?? []).map((m) => `${f}:${m}`))
  check('arbitrary values are only the rail’s 160ms width transition and the Linked list’s 10px corners', arbitrary.every((a) => /transition-\[width\]|duration-\[160ms\]|^LinkedButton\.tsx:rounded-\[10px\]$/.test(a)), arbitrary.join(' '))
  const offStep = files.flatMap(({ f, src }) => (code(src).match(/\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-(\d+(?:\.\d+)?)\b/g) ?? []).filter((m) => {
    const n = Number(m.split('-').pop())
    // From the reference, off the 4px step: 2.5 (10px) the header gap and the buttons' side padding,
    // 1.5 (6px) between Linked's icon and count, 0.5 (2px) the pill's top and bottom (3px in the reference),
    // 3.25 (13px) taken back above and below the phone's 44px "Essays" so it draws as its 18px line.
    return !(Number.isInteger(n) || n === 2.5 || n === 1.5 || n === 0.5 || n === 3.25) || (Number.isInteger(n) && ![0, 1, 2, 3, 4, 5, 6, 8, 10, 20].includes(n))
  }).map((m) => `${f}:${m}`))
  check('spacing is on the 4px step (10px only where the reference sets it)', offStep.length === 0, offStep.join(' '))
  check('no shadow class in the shell beyond the float surface', bad(/shadow-/) === '')
  check('the shell calls no service, store or route', bad(/from '[^']*(services|store|lib\/supabase|react-router)/) === '')
  check('icons are 16px at stroke 1.75, the name chevron 12px', files.every(({ src }) => (code(src).match(/size=\{(\d+)\}/g) ?? []).every((s) => s === 'size={16}' || s === 'size={12}')) && !files.some(({ src }) => /strokeWidth=\{(?!1\.75|2\})/.test(src)))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} essay shell checks passed.` : `\n${failed} of ${count} essay shell checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
