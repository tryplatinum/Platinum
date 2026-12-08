// Offline checks of the chrome around the essay editor: the toolbar and its
// folding, the mode menu, the word tracker, the selection bar, the prompt
// line, the comment box and card, and the suggestion card. The pieces are
// rendered to markup with react-dom/server; the menus' items are read from the
// functions that build them. No keys, no network. Only invented people.

import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { EditorHandle, EditorNow } from '../src/components/essays/editor/types'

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
const load = async <T>(f: string) => (await vite.ssrLoadModule(`/src/components/essays/editor/${f}`)) as T
const tb = await load<typeof import('../src/components/essays/editor/Toolbar')>('Toolbar.tsx')
const wt = await load<typeof import('../src/components/essays/editor/WordTracker')>('WordTracker.tsx')
const sb = await load<typeof import('../src/components/essays/editor/SelectionBar')>('SelectionBar.tsx')
const pl = await load<typeof import('../src/components/essays/editor/PromptLine')>('PromptLine.tsx')
const cc = await load<typeof import('../src/components/essays/editor/CommentCard')>('CommentCard.tsx')
const sc = await load<typeof import('../src/components/essays/editor/SuggestionCard')>('SuggestionCard.tsx')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
const buttonOf = (s: string, tool: string) => new RegExp(`<button[^>]*data-tool="${tool}"[^>]*>`).exec(s)?.[0] ?? ''
const disabled = (s: string, tool: string) => / disabled=""/.test(buttonOf(s, tool))
// Each <button …>…</button> in a source file, for what its props say.
const buttonsIn = (file: string) => readFileSync(new URL(`../src/components/essays/editor/${file}`, import.meta.url), 'utf8').split('<button').slice(1).map((c) => c.slice(0, c.indexOf('</button>')))

const calls: string[] = []
const handle = new Proxy({} as EditorHandle, { get: (_t, key) => (...args: unknown[]) => void calls.push(`${String(key)}(${args.map((a) => JSON.stringify(a)).join(',')})`) })

const base: EditorNow = {
  mode: 'editing',
  editable: true,
  canFormat: true,
  canUndo: true,
  canRedo: true,
  style: 'normal',
  align: 'left',
  lineSpacing: 1.5,
  spaceAfter: false,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  count: 412,
  words: 412,
  characters: 2318,
  limit: { unit: 'words', max: 650 },
  reading: 'off',
  zoom: 'fit',
}
const now = (over: Partial<EditorNow> = {}): EditorNow => ({ ...base, ...over })
const bar = (over: Partial<EditorNow> = {}, rest: Partial<Parameters<typeof tb.EssayToolbar>[0]> = {}) => html(tb.EssayToolbar, { now: now(over), handle, groups: 'essay', railOpen: false, onComment: none, onLink: none, side: 'counselor', ...rest })

// ── The toolbar, everything in the row ───────────────────────────────────────
{
  const t = bar()
  check('the toolbar is one 40px row that never wraps or scrolls sideways', /role="toolbar"[^>]*class="flex h-10 shrink-0 items-center overflow-hidden whitespace-nowrap/.test(t))
  check('…on the canvas background, a hairline under it, 12px each side', /class="[^"]*border-b border-line bg-canvas px-3"/.test(t))
  check('with the rail folded nothing is folded at first', t.includes('data-fold="0"'))
  check('every item is there, in the spec’s order', inOrder(t, [
    'aria-label="Undo"', 'aria-label="Redo"',
    'aria-label="Paragraph style: Normal text"',
    'aria-label="Font: Times New Roman"', 'aria-label="Smaller"', 'aria-label="Font size"', 'aria-label="Larger"',
    'aria-label="Bold"', 'aria-label="Italic"', 'aria-label="Underline"',
    'aria-label="Highlight"', 'aria-label="Link"', 'aria-label="More formatting"',
    'aria-label="Align"', 'aria-label="Line spacing"',
    'aria-label="Bulleted list"', 'aria-label="Numbered list"', 'aria-label="Indent less"', 'aria-label="Indent more"',
    'aria-label="Clear formatting"',
    'data-zone="right"', '>Comment</span>', '>Check</span>', '>Editing</span>', 'data-tracker=',
  ]))
  check('groups 1 to 8 in order, each after a hairline but the first', inOrder(t, ['data-group="1"', 'data-group="2"', 'data-group="3"', 'data-group="4"', 'data-group="5"', 'data-group="6"', 'data-group="7"', 'data-group="8"']) && countOf(t, /data-hairline/g) === 8)
  check('…each hairline 1 by 18px with 7px clear each side (5px margin and the row’s 2px gap)', countOf(t, /data-hairline="true" class="mx-\[5px\] h-4\.5 w-px shrink-0 bg-line"/g) === 8)
  check('the size’s number stays 13px under 1024px, past the rule that makes fields 16px there', /aria-label="Font size"[^>]*class="text-caption [^"]*max-lg:text-\[13px\]!"/.test(t))
  check('the right zone is pushed right by a spacer', /<span aria-hidden="true" class="ml-1 min-w-0 flex-1"><\/span><span data-zone="right"/.test(t))
  check('the tracker comes after a hairline', /data-hairline="true"[^>]*><\/span><span data-tracker/.test(t))
  check('hover text gives the name and keys', ['title="Undo (⌘Z)"', 'title="Redo (⇧⌘Z)"', 'title="Bold (⌘B)"', 'title="Italic (⌘I)"', 'title="Underline (⌘U)"', 'title="Link (⌘K)"', 'title="Bulleted list (⇧⌘8)"', 'title="Numbered list (⇧⌘7)"', 'title="Clear formatting (⇧⌘\\)"', 'title="Comment (⌥⌘M)"'].every((s) => t.includes(s)))
  check('toolbar buttons are 28px squares', countOf(t, /class="inline-flex h-7 shrink-0 items-center justify-center[^"]*w-7"/g) === 15)
  check('letters only for B, I and U; icons 16px at stroke 1.75', />B<\/span>/.test(t) && />I<\/span>/.test(t) && />U<\/span>/.test(t) && countOf(t, /<svg[^>]*width="16"[^>]*stroke-width="1.75"/g) === 14 && countOf(t, /<svg[^>]*width="16"/g) === 14)
  check('toggles say whether they are pressed', ['Bold', 'Italic', 'Underline', 'Highlight', 'Link', 'Bulleted list', 'Numbered list'].every((n) => buttonOf(t, n).includes('aria-pressed="false"')))
  const on = bar({ bold: true, list: 'number', highlight: 'yellow' })
  check('…and pressed ones show it', buttonOf(on, 'Bold').includes('aria-pressed="true"') && buttonOf(on, 'Numbered list').includes('aria-pressed="true"') && buttonOf(on, 'Highlight').includes('aria-pressed="true"'))
  check('every toolbar button keeps the editor’s focus (mouse down is prevented on each)', buttonsIn('Toolbar.tsx').every((b) => /onMouseDown=\{keepFocus\}|opensMenu|\{\.\.\.press\}/.test(b)))
  check('the size reads 12 and the font Times New Roman by default', /aria-label="Font size"[^>]*value="12"/.test(t) && t.includes('>Times New Roman</span>'))
  const set = bar({ font: 'Garamond', size: 14, style: 'heading' })
  check('…and the selection’s own when set', /aria-label="Font size"[^>]*value="14"/.test(set) && set.includes('>Garamond</span>') && set.includes('>Heading</span>'))
}

// ── Folding ──────────────────────────────────────────────────────────────────
{
  check('the fold thresholds step down', tb.FIT_ALL > tb.FIT_FOLDED && tb.FIT_FOLDED > tb.FIT_NO_GROUP_5 && tb.FIT_NO_GROUP_5 > tb.FIT_NO_BAR)
  check('everything from 1379 (7px clear beside each hairline); at 1440, rail folded (1332) or open (1052), groups 2, 6–8 fold', tb.foldLevel(1379) === 0 && tb.foldLevel(1378) === 1 && tb.foldLevel(1332) === 1 && tb.foldLevel(1052) === 1)
  check('then group 5, then the tracker’s bar, then the words', tb.foldLevel(960) === 2 && tb.foldLevel(920) === 3 && tb.foldLevel(800) === 4 && tb.foldLevel(400) === 4)
  const t = bar({}, { railOpen: true })
  check('with the rail open the first guess folds groups 2 and 6–8 into More', t.includes('data-fold="1"') && !t.includes('data-group="2"') && !t.includes('data-group="6"') && !t.includes('data-group="7"') && !t.includes('data-group="8"'))
  check('…and keeps groups 1, 3, 4, 5, More and the right zone', inOrder(t, ['data-group="1"', 'data-group="3"', 'data-group="4"', 'aria-label="Highlight"', 'aria-label="More formatting"', 'data-zone="right"', 'data-tracker-bar']))
  const names = (items: { label: string }[]) => items.map((i) => i.label)
  const m0 = names(tb.moreItems(now(), handle, 0, none))
  check('More holds only Strikethrough when nothing is folded', m0.length === 1 && m0[0] === 'Strikethrough (⇧⌘X)')
  const m1 = tb.moreItems(now(), handle, 1, none)
  check('folded, More holds Strikethrough then groups 2, 6, 7 and 8 in order', inOrder(names(m1).join('|'), ['Strikethrough', 'Normal text', 'Title', 'Heading', 'Align left', 'Align centre', 'Align right', 'Align justified', 'Line spacing 1|', 'Line spacing 1.15', 'Line spacing 1.5', 'Line spacing 2', 'Space after paragraph', 'Bulleted list', 'Numbered list', 'Indent less', 'Indent more', 'Clear formatting']) && !names(m1).some((n) => /highlight|^Link/i.test(n)))
  check('…a line between groups', m1.filter((i) => i.divide).length === 5)
  const m2 = names(tb.moreItems(now(), handle, 2, none))
  check('group 5 folds next: its highlights and Link join More after group 2', inOrder(m2.join('|'), ['Strikethrough', 'Heading', 'Yellow highlight', 'Green highlight', 'Pink highlight', 'Blue highlight', 'No highlight', 'Link (⌘K)', 'Align left']))
  // The deeper levels need a measured width; they are drawn from the same code, with the level forced through foldLevel's input.
}

// ── Menus ────────────────────────────────────────────────────────────────────
{
  const n = now({ mode: 'suggesting', style: 'title', align: 'center', lineSpacing: 1.15, spaceAfter: true, highlight: 'pink', font: 'Arial' })
  check('paragraph style: Normal text, Title, Heading, the current one marked', tb.styleItems(n, handle).map((i) => `${i.label}${i.current ? '*' : ''}`).join(',') === 'Normal text,Title*,Heading')
  check('font: the six, the current one marked', tb.fontItems(n, handle).map((i) => `${i.label}${i.current ? '*' : ''}`).join(',') === 'Times New Roman,Georgia,Garamond,Arial*,Calibri,Verdana')
  check('highlight: yellow, green, pink, blue, none', tb.highlightItems(n, handle).map((i) => `${i.label}${i.current ? '*' : ''}`).join(',') === 'Yellow,Green,Pink*,Blue,None')
  check('align: left, centre, right, justified', tb.alignItems(n, handle).map((i) => `${i.label}${i.current ? '*' : ''}`).join(',') === 'Left,Centre*,Right,Justified')
  check('line spacing: 1, 1.15, 1.5, 2, then space after paragraph, marked when on', tb.spacingItems(n, handle).map((i) => `${i.label}${i.current ? '*' : ''}`).join(',') === '1,1.15*,1.5,2,Space after paragraph*')
  const modes = tb.modeItems(n, handle)
  check('the mode menu: two choices, a line each on what they do', modes.map((i) => `${i.label}: ${i.hint}${i.current ? '*' : ''}`).join(' / ') === 'Editing: Your changes go into the essay. / Suggesting: Your changes are proposals to accept or reject.*')
  calls.length = 0
  modes[0].onChoose?.()
  tb.spacingItems(n, handle)[4].onChoose?.()
  tb.highlightItems(n, handle)[4].onChoose?.()
  check('a choice calls the editor, then gives it focus back', calls.join(' ') === 'setMode("editing") focus() setSpaceAfter(false) focus() setHighlight() focus()', calls.join(' '))
}

// ── The mode button and Check ────────────────────────────────────────────────
{
  const e = bar()
  check('Editing: the good-colour 8px dot, the word, a chevron, one menu button', /data-tool="Mode"[^>]*aria-haspopup="menu"[^>]*><span aria-hidden="true" data-mode-dot="editing" class="inline-block h-2 w-2 shrink-0 rounded-full bg-good"><\/span><span>Editing<\/span><svg/.test(e))
  const s = bar({ mode: 'suggesting', canFormat: false })
  check('Suggesting: the accent dot and the word', /data-mode-dot="suggesting" class="[^"]*bg-accent"><\/span><span>Suggesting<\/span>/.test(s))
  check('the mode is one button, not a two-part switch', countOf(s, /data-tool="Mode"/g) === 1 && !s.includes('>Editing<'))
  check('Check off: the word and no number', /data-tool="Check"[^>]*aria-pressed="false"[^>]*>[\s\S]*?<span>Check<\/span><\/button>/.test(e))
  const c = bar({ check: { total: 7, repeat: 4, long: 1, sameStart: 0, crutch: 2 } })
  check('Check on: pressed, its number beside the word in muted, the same hover text, the kinds as its description', /data-tool="Check" title="Mark repeated words, long sentences and crutch words" aria-description="4 repeated words · 1 long sentence · 2 crutch words" aria-pressed="true"[^>]*>[\s\S]*?<span>Check<\/span><span class="nums font-normal text-muted">7<\/span><\/button>/.test(c))
  check('Comment and Check in the muted tone, as Linked and More', /data-tool="Comment"[^>]*class="[^"]* text-muted[ "]/.test(c) && /data-tool="Check"[^>]*class="[^"]* text-muted /.test(c) && !/text-ink-soft/.test(c))
  check('tool buttons and the size box have 6px corners; − and + are 24 by 26', /data-tool="Undo"[^>]*class="[^"]*rounded-md/.test(c) && /data-size="true" class="[^"]*rounded-md/.test(c) && countOf(c, /aria-label="(Smaller|Larger)"[^>]*class="inline-flex h-6\.5 [^"]*w-6/g) === 2)
  check('Comment is off with no words selected, on with them', disabled(e, 'Comment') && !disabled(bar({ selection: { top: 300, left: 400, right: 600, bottom: 320 } }), 'Comment'))
}

// ── Disabled states ──────────────────────────────────────────────────────────
{
  const formats = ['Paragraph style', 'Font', 'Bold', 'Italic', 'Underline', 'Highlight', 'Link', 'More formatting', 'Align', 'Line spacing', 'Bulleted list', 'Numbered list', 'Indent less', 'Indent more', 'Clear formatting']
  const sel = { top: 300, left: 400, right: 600, bottom: 320 }
  const s = bar({ mode: 'suggesting', canFormat: false, selection: sel })
  check('in Suggesting every format control is off', formats.every((f) => disabled(s, f)) && /aria-label="Font size"[^>]*disabled=""/.test(s) && /aria-label="Smaller"[^>]*disabled=""/.test(s))
  check('…and Undo, Redo, Comment, Check and the mode menu are not', ['Undo', 'Redo', 'Comment', 'Check', 'Mode'].every((f) => !disabled(s, f)))
  check('…and the tracker still shows', s.includes('data-tracker-bar'))
  const r = bar({ editable: false, selection: sel })
  check('read only: every control is off', [...formats, 'Undo', 'Redo', 'Comment', 'Check', 'Mode'].every((f) => disabled(r, f)) && /aria-label="Font size"[^>]*disabled=""/.test(r))
  check('nothing to undo: Undo and Redo are off', disabled(bar({ canUndo: false, canRedo: false }), 'Undo') && disabled(bar({ canUndo: false, canRedo: false }), 'Redo'))
  check('More formatting’s items are off in Suggesting', tb.moreItems(now({ canFormat: false }), handle, 1, none).every((i) => i.disabled))
}

// ── The page variant ─────────────────────────────────────────────────────────
{
  const p = bar({}, { groups: 'page' })
  check('the plan page and a story: groups 1, 4, 5 and 7 only', inOrder(p, ['data-group="1"', 'data-group="4"', 'data-group="5"', 'data-group="7"']) && ['2', '3', '6', '8'].every((g) => !p.includes(`data-group="${g}"`)))
  check('…Undo to Indent more, in order', inOrder(p, ['aria-label="Undo"', 'aria-label="Redo"', 'aria-label="Bold"', 'aria-label="Italic"', 'aria-label="Underline"', 'aria-label="Highlight"', 'aria-label="Link"', 'aria-label="Bulleted list"', 'aria-label="Numbered list"', 'aria-label="Indent less"', 'aria-label="Indent more"']))
  check('…no right zone, no mode menu, no tracker, no More', !p.includes('data-zone="right"') && !p.includes('data-tool="Mode"') && !p.includes('data-tracker') && !p.includes('More formatting') && !p.includes('Comment'))
}

// ── The word tracker ─────────────────────────────────────────────────────────
{
  const tr = (over: Partial<EditorNow>, compact?: boolean) => html(wt.WordTracker, { now: now(over), compact })
  const text = (s: string) => s.replace(/<[^>]+>/g, '')
  const under = tr({})
  check('under: "412 / 650 words", the number in the heading colour, the bar accent', text(under) === '412 / 650 words' && /<span class="font-medium text-heading">412<\/span>/.test(under) && /bg-accent/.test(under))
  check('…a 44px bar, 4px high, 2px radius, its fill at 63%', /data-tracker-bar="true" aria-hidden="true" class="inline-block h-1 w-11 shrink-0 overflow-hidden rounded-xs bg-track"/.test(under) && under.includes('width:63%'))
  check('…the fill moves over 240ms, not under reduced motion; tabular figures', under.includes('transition-[width] duration-[240ms] motion-reduce:transition-none') && /text-caption nums/.test(under))
  check('…its hover text: characters and words left', under.includes('title="2,318 characters · 238 words left"'))
  const near = tr({ count: 600 })
  check('from 90%: the good colour', text(near) === '600 / 650 words' && /font-medium text-good/.test(near) && /bg-good-bar/.test(near))
  const over = tr({ count: 662 })
  check('over: "662 / 650 words · 12 over" in the warn colour, the bar full', text(over) === '662 / 650 words · 12 over' && /font-medium text-warn/.test(over) && /bg-warn-bar/.test(over) && over.includes('width:100%') && over.includes('0 words left'))
  const sel = tr({ selected: 38 })
  check('selected: "38 selected of 412"', text(sel) === '38 selected of 412')
  const free = tr({ limit: { unit: 'words' } })
  check('no limit: "412 words" and no bar', text(free) === '412 words' && !free.includes('data-tracker-bar') && free.includes('title="2,318 characters"'))
  const chars = tr({ limit: { unit: 'characters', max: 1500 }, count: 1204 })
  check('a limit in characters: "1,204 / 1,500 characters"', text(chars) === '1,204 / 1,500 characters' && chars.includes('title="412 words · 296 characters left"'))
  check('compact drops the bar and keeps the words', !tr({}, true).includes('data-tracker-bar') && text(tr({}, true)) === '412 / 650 words')
  const toolbarNarrow = html(wt.WordTracker, { now: now(), compact: true })
  check('one word: "1 word"', text(tr({ count: 1, limit: { unit: 'words' } })) === '1 word' && toolbarNarrow.length > 0)
}

// ── The selection bar ────────────────────────────────────────────────────────
{
  const sel = { top: 300, left: 400, right: 600, bottom: 320 }
  const b = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onComment: none, onLink: none })
  check('the bar: Bold, Italic, Underline, Highlight, Link, Comment', inOrder(b, ['aria-label="Bold"', 'aria-label="Italic"', 'aria-label="Underline"', 'aria-label="Highlight"', 'aria-label="Link"', '>Comment</span>']))
  check('…fixed over the words on the float surface (one of three shadows)', /data-selection-bar="true" class="float fixed z-40 flex items-center p-1" style="top:256px;left:374px"/.test(b))
  check('…and no button on it takes focus (mouse down prevented on each)', buttonsIn('SelectionBar.tsx').every((b) => b.includes('onMouseDown={keepFocus}')))
  const s = html(sb.SelectionBar, { now: now({ selection: sel, mode: 'suggesting', canFormat: false }), handle, onComment: none, onLink: none })
  check('in Suggesting only Comment', s.includes('>Comment</span>') && !s.includes('aria-label="Bold"') && !s.includes('aria-label="Link"'))
  check('nothing without a selection, or when read only', html(sb.SelectionBar, { now: now(), handle, onComment: none, onLink: none }) === '' && html(sb.SelectionBar, { now: now({ selection: sel, editable: false }), handle, onComment: none, onLink: none }) === '')
  // Plan editor tools: only the counselor's plan page passes `dig`.
  const page = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onLink: none, onStory: none, dig: { busy: false, onPress: none } })
  check('the plan page: Dig deeper follows Link a story, worded, in Link a story’s style, with a 16px icon', inOrder(page, ['aria-label="Link"', '>Link a story</span>', '>Dig deeper</span>']) && buttonOf(page, 'Dig deeper').includes(buttonOf(page, 'Link a story').match(/class="([^"]*)"/)?.[1] ?? 'none') && /data-tool="Dig deeper"[^>]*><svg[^>]*width="16"/.test(page))
  check('…44px under a coarse pointer', /pointer-coarse:min-h-11 pointer-coarse:min-w-11/.test(buttonOf(page, 'Dig deeper')))
  const digging = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onLink: none, onStory: none, dig: { busy: true, onPress: none } })
  check('…at work it shows the Assistant buttons’ spinner and cannot be pressed twice', /aria-disabled="true" aria-busy="true"/.test(buttonOf(digging, 'Dig deeper')) && /data-tool="Dig deeper"[^>]*><svg[^>]*motion-spin motion-busy/.test(digging))
  const story = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onLink: none })
  const draft = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onComment: none, onLink: none })
  const student = html(sb.SelectionBar, { now: now({ selection: sel }), handle, onLink: none, onStory: none })
  check('on a story, on the essay draft and on a student’s plan page there is no Dig deeper', [story, draft, student].every((h) => !h.includes('Dig deeper')))
  const lit = (pressed: boolean) => html(sb.SelectionBar, { now: now({ selection: sel, lit: pressed }), handle, onLink: none, onStory: none, dig: { busy: false, onPress: none }, lit: { studentFirstName: 'Maya' } })
  check('the plan page: She lit up sits right after Highlight, an icon ToolButton named for the student with no pronoun', inOrder(lit(false), ['aria-label="Highlight"', 'aria-label="She lit up"', 'aria-label="Link"']) && /data-tool="She lit up" title="Maya lit up here" aria-label="She lit up" aria-pressed="false"/.test(lit(false)))
  check('…pressed when the paragraph is marked, 44px under a coarse pointer', /aria-label="She lit up" aria-pressed="true"/.test(lit(true)) && /pointer-coarse:min-h-11 pointer-coarse:min-w-11/.test(buttonOf(lit(true), 'She lit up')))
  check('…pressing it calls the editor’s toggleLit', /name="She lit up"[^>]*onPress=\{\(\) => handle\.toggleLit\(\)\}/.test(readFileSync(new URL('../src/components/essays/editor/SelectionBar.tsx', import.meta.url), 'utf8')))
  check('on a story, on the essay draft and on a student’s plan page there is no She lit up', [story, draft, student].every((h) => !h.includes('She lit up') && !h.includes('lit up here')))
  const view = { width: 1280, height: 800 }
  check('kept inside the window: at the left edge, the right edge, and under the words at the top', sb.placeBar({ top: 300, left: 0, right: 20, bottom: 320 }, 252, view).left === 8 && sb.placeBar({ top: 300, left: 1260, right: 1280, bottom: 320 }, 252, view).left === 1280 - 252 - 8 && sb.placeBar({ top: 20, left: 400, right: 600, bottom: 40 }, 252, view).top === 48)
}

// ── The prompt line ──────────────────────────────────────────────────────────
{
  const prompt = 'Some students have a background, identity, interest, or talent that is so meaningful they believe their application would be incomplete without it.'
  const p = html(pl.PromptLine, { prompt })
  check('the prompt: one muted caption line, cut to one line, a button that opens it', /<button type="button" data-prompt-line="true" aria-expanded="false" class="text-caption [^"]*text-muted[^"]*truncate/.test(p) && p.includes(prompt))
  check('…"Prompt" before it, above a hairline', /<span class="font-medium text-heading">Prompt<\/span> · Some students/.test(p) && p.includes('border-b border-line pb-3'))
  check('an empty prompt shows nothing', html(pl.PromptLine, { prompt: '' }) === '' && html(pl.PromptLine, { prompt: '   ' }) === '')
}

// ── The comment box and card ─────────────────────────────────────────────────
{
  const saved = [{ label: 'Be specific', text: 'Be specific: what did you actually do?' }, { label: 'So what?', text: 'So what? Why does this matter to you?' }]
  const box = html(cc.CommentBox, { quote: 'You learn a thing by taking it apart', saved, onPost: none, onCancel: none, onSaveComment: none })
  check('the box: the words, a textarea, "Saved comments" over the chips with their short labels, Cancel and Comment', inOrder(box, ['“You learn a thing by taking it apart”', '<textarea', 'aria-label="Saved comments"', '>Saved comments</p>', '>Be specific</button>', '>So what?</button>', '>Cancel</button>', '>Comment</button>']))
  check('…each chip a 24px pill that carries its whole sentence as hover text', countOf(box, /data-saved-chip="true" title="[^"]{20,}" class="text-caption h-6 [^"]*rounded-full/g) === 2)
  check('…a saved comment with no label shows its sentence', html(cc.CommentBox, { quote: 'x', saved: ['Say this in fewer words.'], onPost: none, onCancel: none }).includes('>Say this in fewer words.</button>'))
  check('…Cancel and Comment right-aligned in a row of their own', /<div class="mt-3 flex items-center justify-end gap-2"><button[^>]*>Cancel<\/button><button[^>]*>Comment<\/button><\/div>/.test(box))
  check('…Comment is off until there is text; Save this comment waits for text too', /disabled=""[^>]*>Comment<\/button>/.test(box) && !box.includes('Save this comment'))
  check('no saved comments: no chips', !html(cc.CommentBox, { quote: 'x', saved: [], onPost: none, onCancel: none }).includes('data-saved-chip'))
  check('the box is the reference’s card: 232px inside 10px by 12px and a hairline (258px), 10px radius, its 0 6px 20px shadow', /data-comment-box="true" role="dialog" aria-label="New comment" class="w-\[258px\] rounded-\[10px\] border border-line bg-surface shadow-\[0_6px_20px_var\(--shadow-float-tint\)\] px-3 py-2\.5 text-label font-normal text-ink"/.test(box) && !/(?<!--)shadow-(?!\[0_0_0_1px|\[0_6px_20px_var\(--shadow-float-tint\)\])/.test(box))

  const card = { who: 'Ms. Alvarez', when: '8:05 AM', text: 'Be specific: what did you actually do?', replies: [{ who: 'Maya Chen', when: '9:12 AM', text: 'I rebuilt the tuner.' }], onClose: none }
  const open = html(cc.CommentCard, { ...card, state: 'open', onReply: none, onResolve: none, onSaveComment: none })
  check('an open comment: who · comment, the comment, its replies, Save this comment, then Resolve and Reply', inOrder(open, ['Ms. Alvarez · comment', 'Be specific: what did you actually do?', 'Maya Chen · 9:12 AM', 'I rebuilt the tuner.', 'Save this comment', '>Resolve</button>', '>Reply</button>']) && !open.includes('Not sent yet'))
  check('…Save this comment on its own line above a left-aligned row of Resolve and Reply, nothing pushing them right', /data-save-line="true" class="mt-2 flex"><button[^>]*>Save this comment<\/button><\/div><div class="mt-2\.5 flex items-center gap-2"><button[^>]*>Resolve<\/button><button[^>]*>Reply<\/button><\/div>/.test(open) && !open.includes('flex-1"></span>'))
  check('…who and what in muted caption with the time as its hover text; 258px card with the reference’s shadow', /<p class="text-caption min-w-0 flex-1 truncate pt-1 text-muted" title="8:05 AM">Ms. Alvarez · comment<\/p>/.test(open) && /data-comment-card="true" data-state="open"[^>]*class="w-\[258px\] rounded-\[10px\] border border-line bg-surface shadow-\[0_6px_20px_var\(--shadow-float-tint\)\] px-3 py-2\.5 text-label font-normal/.test(open))
  const held = html(cc.CommentCard, { ...card, replies: [], state: 'held', onRemove: none, onReply: none, onResolve: none })
  check('a held comment: "Not sent yet" and Remove, no Reply or Resolve', held.includes('Not sent yet') && held.includes('>Remove</button>') && !held.includes('>Reply</button>') && !held.includes('>Resolve</button>'))
  const heldSave = html(cc.CommentCard, { ...card, replies: [], state: 'held', onRemove: none, onSaveComment: none })
  check('…one caption line, then one row: Save this comment and Remove', /<p class="text-caption mt-2\.5 text-muted">Not sent yet<\/p><div class="mt-1 flex items-center gap-2"><button[^>]*>Save this comment<\/button><button[^>]*>Remove<\/button><\/div>/.test(heldSave))
  const resolved = html(cc.CommentCard, { ...card, state: 'resolved', onReply: none, onResolve: none })
  check('a resolved comment says so and offers neither', resolved.includes('Resolved') && !resolved.includes('>Reply</button>') && !resolved.includes('>Resolve</button>'))

  const sug = { who: 'Ms. Alvarez', when: '8:05 AM', removed: 'and I think that is very true', added: 'and then he handed me a radio', onClose: none }
  const s = html(sc.SuggestionCard, { ...sug, state: 'open', onAccept: none, onReject: none })
  check('a suggestion: who · suggested edit, Replace and the words that go, Accept, Reject', inOrder(s, ['title="8:05 AM">Ms. Alvarez · suggested edit', 'Replace &quot;and I think that is very true&quot;', '>Accept</button>', '>Reject</button>']))
  check('…Accept and Reject left-aligned, unfilled', /<div class="flex items-center gap-2 mt-2\.5"><button[^>]*>Accept<\/button><button[^>]*>Reject<\/button><\/div>/.test(s) && !s.includes('flex-1"></span>'))
  check('…words only added read Add, words only cut read Remove', html(sc.SuggestionCard, { ...sug, removed: '', state: 'open', onAccept: none, onReject: none }).includes('Add &quot;and then he handed me a radio&quot;') && html(sc.SuggestionCard, { ...sug, added: '', state: 'open', onAccept: none, onReject: none }).includes('Remove &quot;and I think that is very true&quot;'))
  const sh = html(sc.SuggestionCard, { ...sug, state: 'held', onRemove: none, onAccept: none, onReject: none })
  check('a held suggestion: "Not sent yet" and Remove, no Accept or Reject', sh.includes('Not sent yet') && sh.includes('>Remove</button>') && !sh.includes('>Accept</button>') && !sh.includes('>Reject</button>'))
  check('the cards take a style and a class from the page', html(sc.SuggestionCard, { ...sug, state: 'open', style: { top: 120 }, className: 'absolute' }).includes('style="top:120px"') && html(cc.CommentCard, { ...card, state: 'open', className: 'absolute' }).includes('text-ink absolute'))
}

// ── Across all of them ───────────────────────────────────────────────────────
{
  const sel = { top: 300, left: 400, right: 600, bottom: 320 }
  const all = [
    bar(),
    bar({ check: { total: 3, repeat: 3, long: 0, sameStart: 0, crutch: 0 }, selection: sel }),
    bar({}, { railOpen: true }),
    bar({}, { groups: 'page' }),
    html(wt.WordTracker, { now: now({ count: 662 }) }),
    html(sb.SelectionBar, { now: now({ selection: sel }), handle, onComment: none, onLink: none }),
    html(pl.PromptLine, { prompt: 'Why this college?' }),
    html(cc.CommentBox, { quote: 'a', saved: ['So what?'], onPost: none, onCancel: none, onSaveComment: none }),
    html(cc.CommentCard, { who: 'Ms. Alvarez', when: 'now', text: 't', replies: [], state: 'open', onReply: none, onResolve: none, onSaveComment: none, onClose: none }),
    html(sc.SuggestionCard, { who: 'Ms. Alvarez', when: 'now', removed: 'a', added: 'b', state: 'held', onRemove: none, onClose: none }),
  ].join('')
  const buttons = all.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []
  const unnamed = buttons.filter((b) => !/aria-label="[^"]+"/.test(b) && b.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim() === '')
  check('every button has an accessible name', buttons.length > 40 && unnamed.length === 0, unnamed.join(' | '))
  check('no filled button in any of them: the page holds its one', !/(?<![\w:-])bg-primary(?![\w-])/.test(all))
  check('no text under 13px in the markup', !/text-xs|text-2xs|text-\[(\d|1[0-2])px\]/.test(all))
  check('no uppercase in the markup', !/uppercase/.test(all))

  const files = ['Toolbar.tsx', 'WordTracker.tsx', 'SelectionBar.tsx', 'PromptLine.tsx', 'CommentCard.tsx', 'SuggestionCard.tsx'].map((f) => ({ f, src: readFileSync(new URL(`../src/components/essays/editor/${f}`, import.meta.url), 'utf8') }))
  const code = (s: string) => s.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const bad = (re: RegExp) => files.filter(({ src }) => re.test(code(src))).map(({ f }) => f).join(', ')
  check('the source: no text under 13px and no uppercase', bad(/text-xs|text-2xs|text-\[(\d|1[0-2])px\]|\buppercase\b/) === '')
  check('the source: no arbitrary colour', bad(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/) === '')
  check('the source: no shadow but the float surface and the cards’ reference shadow', bad(/(?<!--)shadow-(?!\[0_0_0_1px_var\(--color-accent\)\]|\[0_6px_20px_var\(--shadow-float-tint\)\])/) === '')
  check('the source: icons 16px at stroke 1.75, chevrons and − + at 12px, the busy ring ui’s 14px', files.every(({ src }) => (code(src).match(/size=\{(\d+)\}/g) ?? []).every((s) => s === 'size={16}' || s === 'size={12}' || (s === 'size={14}' && /LoaderCircle size=\{14\}/.test(src)))) && !files.some(({ src }) => /strokeWidth=\{(?!1\.75|2\})/.test(src)))
  check('the chrome calls no service, store or route', bad(/from '[^']*(services|store|lib\/supabase|react-router)/) === '')
  check('the types come from the contract, not redefined', files.every(({ src }) => !/interface EditorNow|interface EditorHandle|type ToolbarGroups =/.test(src)))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} essay chrome checks passed.` : `\n${failed} of ${count} essay chrome checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
