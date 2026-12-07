// Offline checks of the plan page's pieces and a story's view: the bar's words
// and its one filled button, the column with and without the Assistant row,
// the buttons' words with a possessive, the busy and problem states, the story
// picker, and a story on its page and in the peek (visibility, Keep and Drop,
// Used in). The pieces are rendered to markup with react-dom/server; the
// source is read for what is off the scale. No keys, no network. Only invented
// people and schools.

import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PlanBarProps, PlanColumnProps, StoryPickerProps, StoryViewProps } from '../src/components/essays/workspace/contract'
import type { LinkGroup } from '../shared/essayWorkspace'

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
const plan = (await vite.ssrLoadModule('/src/components/essays/workspace/PlanPage.tsx')) as typeof import('../src/components/essays/workspace/PlanPage')
const picker = (await vite.ssrLoadModule('/src/components/essays/workspace/StoryPicker.tsx')) as typeof import('../src/components/essays/workspace/StoryPicker')
const slash = (await vite.ssrLoadModule('/src/components/essays/workspace/SlashMenu.tsx')) as typeof import('../src/components/essays/workspace/SlashMenu')
const view = (await vite.ssrLoadModule('/src/components/essays/workspace/StoryView.tsx')) as typeof import('../src/components/essays/workspace/StoryView')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** A filled button: ui's primary look. */
const filled = (s: string) => countOf(s, /[\s"]bg-primary[\s"]/g)
const PAGE = createElement('div', { id: 'the-page' }, 'What should this essay say about Maya?')
const TEXT = createElement('div', { id: 'the-text' }, 'Four Saturdays on one capacitor.')

// ── The bar ──────────────────────────────────────────────────────────────────
const bar: PlanBarProps = { essayName: 'Personal statement', sharedLine: 'Maya can read and add to this', save: 'Not saved', onCancel: none, onSave: none }
{
  const b = html(plan.PlanBar, bar)
  check('the bar is 40px with a hairline and the faint background', /data-plan-bar[^>]*class="[^"]*\bh-10\b[^"]*border-b border-line bg-canvas px-4/.test(b))
  check('the bar has its words in order', inOrder(b, ['>Plan<', 'Personal statement · Maya can read and add to this', '>Not saved<', '>Cancel<', '>Save plan<']))
  check('the bar has exactly one filled button, Save plan', filled(b) === 1 && /bg-primary[^>]*>[^<]*Save plan/.test(b) && countOf(b, /<button/g) === 2)
  check('Cancel is quiet (no fill, accent text)', /class="[^"]*text-accent[^"]*">Cancel</.test(b) && !/[\s"]bg-surface-2[\s"][^>]*>Cancel/.test(b))
  check('the save state is a caption read out politely', /aria-live="polite" class="text-caption[^"]*text-muted[^"]*">Not saved</.test(b))
  const solo = html(plan.PlanBar, { ...bar, sharedLine: undefined })
  check('without a shared line the caption is the essay name alone', solo.includes('>Personal statement</span>') && !solo.includes(' · '))
  const busy = html(plan.PlanBar, { ...bar, busy: true, save: 'Saving…' })
  check('a busy Save plan says so and cannot be pressed again', /aria-disabled="true" aria-busy="true"[^>]*>.*Save plan/.test(busy) && busy.includes('motion-spin'))
}

// ── The column ───────────────────────────────────────────────────────────────
const assistant = (over: Partial<NonNullable<PlanColumnProps['assistant']>> = {}): NonNullable<PlanColumnProps['assistant']> => ({ studentFirstName: 'Maya', onIdeas: none, onStories: none, onMissing: none, ...over })
const FIXED = 'What the assistant adds lands on the page as notes you can edit or delete. It never writes essay text.'
{
  const c = html(plan.PlanColumn, { prompt: 'Share a story about something you built.', limit: '650 words', children: PAGE, assistant: assistant() })
  check('the column is 680px, centred, 32px above, 80px below, 20px between parts', /class="mx-auto flex w-full max-w-170 flex-col gap-5 pb-20 pt-8"/.test(c))
  check('the prompt line: Prompt in the heading colour at medium, then the prompt and the limit', c.includes('<span class="font-medium text-heading">Prompt</span> · Share a story about something you built. · 650 words'))
  check('the page holds the caller’s surface at 220px or more, unrestyled', /data-plan-page="true" class="min-h-55"><div id="the-page">/.test(c))
  check('the counselor column has its parts in order', inOrder(c, ['data-plan-prompt', 'the-page', 'data-assistant-row', '>Assistant<', 'Ideas from Maya’s notes and profile', 'Pull in Maya’s stories', 'What is missing?', FIXED]))
  check('the Assistant row sits under a hairline with 12px above', /data-assistant-row="true" class="[^"]*border-t border-line pt-3/.test(c))
  check('the three buttons are unfilled, 28px, normal weight, muted', countOf(c, /data-assist="true" class="text-caption inline-flex h-7 [^"]*border border-line-strong bg-surface[^"]*text-muted/g) === 3 && !/data-assist="true" class="[^"]*font-medium/.test(c))
  check('the column has no filled button', filled(c) === 0)
  check('no problem line when there is none', !c.includes('role="alert"'))

  const student = html(plan.PlanColumn, { prompt: 'Share a story about something you built.', limit: '650 words', children: PAGE })
  check('a student sees no Assistant row', !student.includes('data-assistant-row') && !student.includes('Assistant') && !student.includes('data-assist'))
  check('…and no caption about the assistant', !student.includes('assistant') && !student.includes(FIXED))

  const james = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ studentFirstName: 'James' }) })
  check('a name ending in s takes the bare apostrophe', james.includes('Ideas from James’ notes and profile') && james.includes('Pull in James’ stories') && !james.includes('James’s'))
  check('with no prompt and no limit there is no prompt line', !james.includes('data-plan-prompt') && !james.includes('Prompt'))
  const limitOnly = html(plan.PlanColumn, { limit: '250 words', children: PAGE })
  check('with only a limit the line leaves the prompt out', limitOnly.includes('>Prompt</span> · 250 words</p>'))
  const promptOnly = html(plan.PlanColumn, { prompt: 'Why Halden?', children: PAGE })
  check('with only a prompt the line leaves the limit out', promptOnly.includes('>Prompt</span> · Why Halden?</p>'))

  const ideas = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ busy: 'ideas' }) })
  const buttons = (s: string) => s.match(/<button[^>]*data-assist[^>]*>.*?<\/button>/g) ?? []
  const [i1, i2, i3] = buttons(ideas)
  check('Ideas at work: it is busy, keeps its focus, and shows the ring', /aria-disabled="true" aria-busy="true"/.test(i1 ?? '') && !/ disabled=""/.test(i1 ?? '') && (i1 ?? '').includes('motion-spin'))
  check('…and What is missing? is disabled meanwhile', / disabled=""/.test(i3 ?? '') && !(i3 ?? '').includes('motion-spin'))
  check('…while Pull in, which makes no model call, stays pressable', !/ disabled=""/.test(i2 ?? ''))
  const missing = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ busy: 'missing' }) })
  const [m1, , m3] = buttons(missing)
  check('What is missing? at work: busy, and Ideas disabled', /aria-busy="true"/.test(m3 ?? '') && / disabled=""/.test(m1 ?? '') && !/aria-busy/.test(m1 ?? ''))

  // Plan editor tools: at rest the column is what it was; `Dig deeper` at work is one status caption in the row.
  check('at rest: still the three Assistant buttons, in the same order, and the same caption, with no status line', countOf(c, /data-assist="true"/g) === 3 && inOrder(c, ['Ideas from Maya’s notes and profile', 'Pull in Maya’s stories', 'What is missing?', FIXED]) && !c.includes('role="status"') && !c.includes('Thinking of a question'))
  const digging = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ busy: 'dig' }) })
  const [d1, d2, d3] = buttons(digging)
  check('Dig deeper at work: one caption with role=status in the Assistant row, “Thinking of a question…”', countOf(digging, /role="status"/g) === 1 && /data-assistant-row[^>]*>.*<span role="status" class="text-caption text-muted">Thinking of a question…<\/span><\/div>/.test(digging))
  check('…the two model buttons wait meanwhile, neither spinning; Pull in stays pressable', / disabled=""/.test(d1 ?? '') && / disabled=""/.test(d3 ?? '') && !digging.includes('motion-spin') && !/ disabled=""/.test(d2 ?? ''))
  check('a student’s column has no status caption either', !html(plan.PlanColumn, { children: PAGE }).includes('role="status"'))

  // Threads in this page: a quiet strip under the page, above the Assistant row, only while it is open.
  check('at rest there is no threads strip', !c.includes('data-threads'))
  const threads = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ threads: { items: [{ name: 'Saturdays at the stall', count: 3 }, { name: 'Closing time', count: 2 }], pressed: 1, onPress: none, onClose: none } }) })
  check('the threads strip sits under the page and above the Assistant row: the pills, then a small Close', inOrder(threads, ['the-page', 'data-threads', '>Saturdays at the stall · 3</button>', '>Closing time · 2</button>', '>Close</button>', 'data-assistant-row']))
  check('…each pill the saved-comment chip’s look, pressed as the toolbar’s are, 44px under a coarse pointer; one pressed', countOf(threads, /data-thread="true" aria-pressed="(?:true|false)" class="text-caption h-6 [^"]*rounded-full border border-line-strong bg-surface[^"]*aria-pressed:bg-accent-soft[^"]*pointer-coarse:h-11/g) === 2 && countOf(threads, /aria-pressed="true"/g) === 1)
  check('…and still no filled button, the three Assistant buttons unchanged', filled(threads) === 0 && countOf(threads, /data-assist="true"/g) === 3)

  const problem = html(plan.PlanColumn, { children: PAGE, assistant: assistant({ problem: 'The assistant could not be reached. Try again in a minute.' }) })
  check('a problem is one warn caption with role=alert, above the fixed line', /<div role="alert" class="text-caption text-warn">The assistant could not be reached/.test(problem) && inOrder(problem, ['role="alert"', FIXED]))
}

// ── The story picker ─────────────────────────────────────────────────────────
const pickerProps: StoryPickerProps = {
  at: { top: 200, left: 300, bottom: 220 },
  stories: [
    { id: 's1', title: 'Saturdays at the repair stall' },
    { id: 's2', title: 'The radio on the shelf' },
    { id: 's3', title: 'Fixing the PA the night before graduation' },
  ],
  onPick: none,
  onClose: none,
}
{
  const p = html(picker.StoryPicker, pickerProps)
  check('the picker is a listbox named Link a story', /role="listbox" aria-label="Link a story"/.test(p))
  check('…240px wide, six 32px rows then it scrolls, in the menu’s float', /class="float motion-menu fixed z-\[60\] max-h-52 w-60 overflow-y-auto/.test(p))
  check('…one option per story, 32px each, the first active', countOf(p, /role="option"/g) === 3 && countOf(p, /min-h-8/g) === 3 && /aria-selected="true"[^>]*>.*?Saturdays at the repair stall/.test(p))
  check('…placed just under the caret', p.includes('left:300px;top:224px'))
  // Keep these words as a new story: only with words selected on a counselor's page.
  check('without words selected there is no keep row', !p.includes('Keep these words as a new story'))
  const keep = html(picker.StoryPicker, { ...pickerProps, keep: { title: 'Her uncle hands her the keys', onKeep: async () => undefined } })
  check('with words selected the first row is “Keep these words as a new story”, active, a row like the others', inOrder(keep, ['data-keep-option', 'Keep these words as a new story', 'Saturdays at the repair stall']) && /aria-selected="true" data-keep-option="true" class="text-label flex min-h-8 cursor-pointer items-center rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11 py-1.5 bg-surface-2"/.test(keep) && !/data-keep-option[^>]*>[^<]*<span class="[^"]*truncate/.test(keep) && countOf(keep, /role="option"/g) === 4)
  const pickerSrc = readFileSync(new URL('../src/components/essays/workspace/StoryPicker.tsx', import.meta.url), 'utf8')
  check('…pressing it asks for a title in the picker itself, prefilled, and saves on Enter', /if \(keep && i === 0\) return setTitle\(keep\.title\)/.test(pickerSrc) && /aria-label="Title of the new story"/.test(pickerSrc) && /void save\(\)/.test(pickerSrc))
  check('…a refusal shows the service’s own sentence in the picker', /if \(said\) setProblem\(said\)/.test(pickerSrc) && /role="alert" className="text-caption px-1 text-warn"/.test(pickerSrc))
  const studentPlan = readFileSync(new URL('../src/components/student/StudentPlan.tsx', import.meta.url), 'utf8')
  check('a student’s picker has no keep row', !/keep=|keep: \{/.test(studentPlan))
  const empty = html(picker.StoryPicker, { ...pickerProps, stories: [] })
  check('with no stories: one muted line', countOf(empty, /role="option"/g) === 1 && /text-muted">No stories yet</.test(empty))
}

// ── The `/` menu ─────────────────────────────────────────────────────────────
{
  const groups = [
    { name: 'Exercises', items: [{ id: 'essence', label: 'Essence objects' }, { id: 'values', label: 'Values' }] },
    { name: 'Assistant', items: [{ id: 'ask', label: 'A question to ask Maya' }] },
  ]
  const m = html(slash.SlashMenu, { at: { top: 200, left: 300, bottom: 220 }, groups, active: 'values', onPick: none, onActive: none })
  const p = html(picker.StoryPicker, pickerProps)
  const surface = (s: string) => /class="(float motion-menu fixed z-\[60\] max-h-52 w-60 [^"]*)"/.exec(s)?.[1]
  check('the / menu sits on the story picker’s float surface, at its size (240px, so it fits a 390px screen)', surface(m) !== undefined && surface(m) === surface(p) && m.includes('left:300px;top:224px'))
  check('…two groups, each a muted caption then its rows, in order', inOrder(m, ['role="group" aria-label="Exercises"', '>Exercises</div>', '>Essence objects<', '>Values<', 'role="group" aria-label="Assistant"', '>Assistant</div>', '>A question to ask Maya<']))
  check('…rows as the picker’s: 32px, 44px under a coarse pointer, the active one shaded', countOf(m, /role="option"[^>]*class="text-label flex min-h-8 cursor-pointer items-center rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11/g) === 3 && /aria-selected="true" data-slash-option="values" class="[^"]*bg-surface-2/.test(m))
  const few = html(slash.SlashMenu, { at: { top: 200, left: 300, bottom: 220 }, groups: [{ name: 'Assistant', items: [{ id: 'threads', label: 'Threads in this page', note: 'Write a little more first' }] }], active: 'threads', onPick: none, onActive: none })
  check('a row that cannot be picked yet says why on a line under its label, muted', /Threads in this page<\/span><span class="text-caption basis-full text-muted">Write a little more first<\/span>/.test(few))
  check('…and a press on it keeps the caret in the page (it takes no focus)', !/tabindex/i.test(m) && /onMouseDown=\{\(e\) => e\.preventDefault\(\)\}/.test(readFileSync(new URL('../src/components/essays/workspace/SlashMenu.tsx', import.meta.url), 'utf8')))
}

// ── A story ──────────────────────────────────────────────────────────────────
const links: LinkGroup[] = [{ name: 'From meeting', items: [{ kind: 'meeting', id: 'm1', title: 'Nov 30 meeting' }] }]
const story = (over: Partial<StoryViewProps> = {}): StoryViewProps => ({
  where: 'page',
  back: { label: 'Back to Personal statement', onBack: none },
  title: 'Saturdays at the repair stall',
  onTitle: none,
  children: TEXT,
  toolbar: createElement('div', { id: 'the-toolbar' }),
  save: 'Saved',
  sourceLabel: 'Nov 30 meeting',
  onOpenSource: none,
  visibility: { studentFirstName: 'Maya', canSee: true, locked: false, onChange: none },
  usedIn: [
    { id: 'e1', name: 'Personal statement', inDraft: true },
    { id: 'e2', name: 'Why Halden', inDraft: false },
    { id: 'e3', name: 'Community essay' },
  ],
  onOpenEssay: none,
  links,
  onOpenLink: none,
  onAddLink: none,
  onRemove: none,
  ...over,
})
{
  const s = html(view.StoryView, story())
  check('the page: one 48px header row like the essay page’s', countOf(s, /<header/g) === 1 && /<header class="flex h-12 shrink-0 items-center gap-2.5 whitespace-nowrap border-b border-line pl-4 pr-3">/.test(s))
  check('the header in order: back, title, save state, Linked, More', inOrder(s, ['aria-label="Back to Personal statement" title="Back to Personal statement"', 'aria-label="Story title"', '>Saved<', 'aria-label="Linked, 1"', '>More</button>']))
  check('the title is an input in section text that reads as text', /<input aria-label="Story title"[^>]*class="text-section[^"]*border-0 bg-transparent[^>]*value="Saturdays at the repair stall"/.test(s))
  check('the save state sits in the fixed 132px box', /data-save-state[^>]*class="[^"]*\bw-33\b/.test(s))
  check('the toolbar comes under the header, then the 680px column 40px down and 80px to the end', inOrder(s, ['</header>', 'id="the-toolbar"', 'class="mx-auto w-full max-w-170 pb-20 pt-10"']))
  check('the column in order: source, visibility, text, Used in', inOrder(s, ['>Nov 30 meeting</button>', ' · ', 'Maya can see this', 'id="the-text"', '>Used in</h2>']))
  check('the source is a link when it can be opened', /<button type="button" class="tap-link text-accent hover:underline">Nov 30 meeting<\/button>/.test(s))
  check('the visibility box is checked and can be changed', /<input type="checkbox"[^>]*checked=""/.test(s) && !/type="checkbox"[^>]*disabled/.test(s))
  check('the three Used in states: "In the draft" in the good colour, "Planned", none when not known', inOrder(s, ['>Personal statement</button><span class="text-caption shrink-0 text-good">In the draft</span>', '>Why Halden</button><span class="text-caption shrink-0 text-muted">Planned</span>', '>Community essay</button></li>']) && !s.includes('not in the draft yet'))
  check('…rows as the reference’s .row: 40px, a hairline above each and under the last, the name taking the rest', countOf(s, /<li class="flex min-h-10 items-center gap-2 border-t border-line last:border-b">/g) === 3 && countOf(s, /class="tap-link min-w-0 flex-1 text-left text-sm text-accent/g) === 3)
  check('…20px under the text, with no line of its own', /data-story-used-in="true" class="mt-5"/.test(s))
  check('the source line reads "From the Nov 30 meeting", the meeting the link', /<span class="whitespace-pre">From the <\/span><button type="button" class="tap-link text-accent hover:underline">Nov 30 meeting<\/button>/.test(s))
  check('a story’s page has no filled button', filled(s) === 0)
  check('no Keep or Drop on a kept story', !s.includes('>Keep<') && !s.includes('>Drop<'))

  const locked = html(view.StoryView, story({ visibility: { studentFirstName: 'Maya', canSee: false, locked: true, onChange: none } }))
  check('a story Maya wrote: the box is checked and disabled, with the hint', /<input type="checkbox"[^>]*disabled=""[^>]*checked=""/.test(locked) && locked.includes('title="Maya wrote this story"') && locked.includes('>Maya wrote this story</span>'))

  const suggested = html(view.StoryView, story({ suggested: { onKeep: none, onDrop: none } }))
  check('a suggested story: one row above the text with the caption, Keep (unfilled) and Drop (quiet)', inOrder(suggested, ['Suggested by the assistant', '>Keep</button>', '>Drop</button>', 'id="the-text"']) && /border-line-strong bg-surface[^"]*">Keep</.test(suggested) && /text-accent[^"]*">Drop</.test(suggested))
  check('…and still no filled button', filled(suggested) === 0)

  const unused = html(view.StoryView, story({ usedIn: [] }))
  check('no essays: "Not used", muted', /<p class="mt-1 text-sm text-muted">Not used<\/p>/.test(unused))

  const reader = html(view.StoryView, story({ onTitle: undefined, onRemove: undefined, onAddLink: undefined, visibility: undefined, onOpenSource: undefined, sourceLabel: 'Added by Ms. Alvarez', back: undefined }))
  check('a reader who cannot change it: plain title, no More, no back, the source as text, no visibility', reader.includes('<h1 class="text-section min-w-0 flex-1 truncate">Saturdays at the repair stall</h1>') && !reader.includes('>More<') && !reader.includes('Back to') && reader.includes('<span class="text-accent">Added by Ms. Alvarez</span>') && !reader.includes('From the') && !reader.includes('can see this') && !reader.includes(' · '))
  const bare = html(view.StoryView, story({ sourceLabel: undefined, visibility: undefined }))
  check('no source and no visibility: no caption line', !bare.includes('data-story-source'))
  const visOnly = html(view.StoryView, story({ sourceLabel: undefined }))
  check('visibility without a source: no leading separator', visOnly.includes('data-story-source') && !/data-story-source[^>]*>\s*<span[^>]*> · /.test(visOnly))

  const peek = html(view.StoryView, story({ where: 'peek' }))
  check('the peek: no page header, no toolbar, no back button', !peek.includes('<header') && !peek.includes('the-toolbar') && !peek.includes('Back to'))
  check('the peek body has no top row of its own: no 48px row, no Open, no Close (DocPeekFrame has them)', !peek.includes('h-12') && !peek.includes('>Open</button>') && !peek.includes('aria-label="Close"'))
  check('the peek body starts with the title alone; the save state ends the source line', /data-story-view="peek"[^>]*><div data-story-peek-title="true" class="flex min-w-0 items-center"><input aria-label="Story title"[^>]*><\/div>/.test(peek) && inOrder(peek, ['aria-label="Story title"', 'Nov 30 meeting', 'Maya can see this', '>Saved<', '</p>', 'id="the-text"']))
  check('…the title does not take the focus', !/autofocus|autoFocus/i.test(peek) && !/\.focus\(/.test(readFileSync(new URL('../src/components/essays/workspace/StoryView.tsx', import.meta.url), 'utf8')))
  check('…in the peek the editor’s minimum gives way to three lines, so Used in follows 20px under a short text', /data-story-text="true" class="mt-4 \[&amp;_\.essay-text\]:min-h-21!"/.test(peek))
  check('the peek’s save state is a muted caption of its own width', /data-save-state[^>]*class="text-caption shrink-0 whitespace-nowrap text-muted"/.test(peek) && !/data-save-state[^>]*\bw-33\b/.test(peek))
  check('the peek body neither scrolls nor pads itself (the frame does both) and has no 680px column', !peek.includes('overflow-auto') && !peek.includes('px-5') && !peek.includes('max-w-170'))
  check('the peek has the same content', inOrder(peek, ['Nov 30 meeting', 'Maya can see this', 'id="the-text"', 'Used in', 'In the draft']))
  check('the peek has no filled button', filled(peek) === 0 && /data-story-view="peek" class="flex flex-col gap-1"/.test(peek))
  check('the peek has no Linked or More (they are the page header’s)', !peek.includes('Linked,') && !peek.includes('>More<'))
  const peekReader = html(view.StoryView, story({ where: 'peek', onTitle: undefined }))
  check('a reader’s peek: the title is a plain h2', peekReader.includes('<h2 class="text-section min-w-0 flex-1 truncate">Saturdays at the repair stall</h2>') && !peekReader.includes('aria-label="Story title"'))
  check('the peek handles no keys itself (the frame owns Esc)', !/\bonClose\(\)/.test(readFileSync(new URL('../src/components/essays/workspace/StoryView.tsx', import.meta.url), 'utf8')))
}

// ── The source ───────────────────────────────────────────────────────────────
{
  const files = ['PlanPage.tsx', 'StoryPicker.tsx', 'StoryView.tsx', 'SlashMenu.tsx'].map((f) => ({ f, src: readFileSync(new URL(`../src/components/essays/workspace/${f}`, import.meta.url), 'utf8') }))
  const code = (src: string) => src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  const bad = (re: RegExp) => files.filter(({ src }) => re.test(code(src))).map(({ f }) => f).join(' ')
  check('no type under 13px and no uppercase', bad(/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b/) === '')
  check('no colour outside the tokens', bad(/#[0-9a-fA-F]{3,6}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|blue|red|amber|green|white|black)\b/) === '')
  check('no shadow class beyond the float surface', bad(/shadow-/) === '')
  check('the pieces call no service, store or route', bad(/from '[^']*(services|store|lib\/supabase|react-router)/) === '')
  check('icons are 16px at stroke 1.75 (the busy ring is ui’s 14px)', files.every(({ src }) => (code(src).match(/size=\{(\d+)\}/g) ?? []).every((s) => s === 'size={16}' || s === 'size={14}')) && !files.some(({ src }) => /strokeWidth=\{(?!1\.75\})/.test(src)))
  check('no "her" or "his" in what is shown', bad(/>[^<{]*\b(?:her|his)\b[^<{]*</i) === '' && bad(/`[^`]*\b(?:her|his)\b[^`]*`/i) === '')
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} plan page and story checks passed.` : `\n${failed} of ${count} plan page and story checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
