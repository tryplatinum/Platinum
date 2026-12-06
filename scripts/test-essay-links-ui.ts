// Offline checks of the document peek and the links: the peek's frame (480px,
// the 48px top row, the caption, Open and Close, the dialog's name), an essay
// in the peek (its order, the plan's dots, the empty text), the link picker
// (its field, its two groups, the filter, the empty states), and the Linked
// list's story or essay wording and its remove button. The pieces are
// rendered to markup with react-dom/server; the source is read for what is
// off the scale. No keys, no network. Only invented people and schools.

import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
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
const frame = (await vite.ssrLoadModule('/src/components/essays/workspace/DocPeekFrame.tsx')) as typeof import('../src/components/essays/workspace/DocPeekFrame')
const essay = (await vite.ssrLoadModule('/src/components/essays/workspace/EssayPeekView.tsx')) as typeof import('../src/components/essays/workspace/EssayPeekView')
const picker = (await vite.ssrLoadModule('/src/components/essays/workspace/LinkPicker.tsx')) as typeof import('../src/components/essays/workspace/LinkPicker')
const linked = (await vite.ssrLoadModule('/src/components/essays/workspace/LinkedButton.tsx')) as typeof import('../src/components/essays/workspace/LinkedButton')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
const filled = (s: string) => countOf(s, /[\s"]bg-primary[\s"]/g)
const BODY = createElement('div', { id: 'the-body' }, 'Saturdays at the repair stall')

// ── The frame ────────────────────────────────────────────────────────────────
{
  const f = html(frame.DocPeekFrame, { kind: 'story', onOpenPage: none, onClose: none, children: BODY })
  check('the frame is a dialog named by its caption, not modal', /<aside tabindex="-1" role="dialog" aria-labelledby="([^"]+)"/.test(f) && f.includes(`id="${/aria-labelledby="([^"]+)"/.exec(f)?.[1]}" class="text-caption text-muted">Story</span>`) && !f.includes('aria-modal'))
  check('…480px, fixed to the right, full height, on the student peek’s floating page and slide, with a 1px line on its left', /class="float-page motion-peek fixed bottom-3 right-3 top-3 z-30 flex w-\[480px\] flex-col border-l border-line"/.test(f))
  check('the top row: 48px, 20px left, 16px right, 8px gaps, a hairline under', /data-doc-peek-top="true" class="flex h-12 shrink-0 items-center gap-2 border-b border-line pl-5 pr-4"/.test(f))
  check('…in order: the caption, a spacer, Open, Close', inOrder(f, ['>Story</span>', '<span class="flex-1"></span>', '>Open</button>', '>Close</button>', 'id="the-body"']))
  check('Open is the quiet small button (no fill, no line, accent text), and nothing is filled', /class="(?=[^"]*control-sm)(?=[^"]*text-accent)(?![^"]*border-line-strong)[^"]*">Open</.test(f) && filled(f) === 0)
  check('Close is the outlined small button with the word', /class="(?=[^"]*control-sm)(?=[^"]*border border-line-strong bg-surface)[^"]*">Close<\/button>/.test(f) && !f.includes('<svg'))
  check('the body scrolls, padded 24px 28px', /data-doc-peek-body="true" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6"><div id="the-body">/.test(f))
  const e = html(frame.DocPeekFrame, { kind: 'essay', onOpenPage: none, onClose: none, children: BODY })
  check('an essay’s caption says Essay', e.includes('text-muted">Essay</span>') && !e.includes('>Story<'))
  const leaving = html(frame.DocPeekFrame, { kind: 'essay', onOpenPage: none, onClose: none, leaving: true, children: BODY })
  check('leaving: marked for the slide out and inert', leaving.includes('data-leaving="true"') && leaving.includes('inert=""'))
  const src = readFileSync(new URL('../src/components/essays/workspace/DocPeekFrame.tsx', import.meta.url), 'utf8')
  check('Esc: a key already handled (defaultPrevented), an open menu or dialog, are left alone', src.includes('e.defaultPrevented') && src.includes(`dialog[open], [data-command-bar], [role="menu"]`) && src.includes("window.addEventListener('keydown', onKey)"))
  check('focus moves in on open and goes back on close', src.includes('box.current?.focus({ preventScroll: true })') && src.includes('from.focus({ preventScroll: true })'))
}

// ── An essay in the peek ─────────────────────────────────────────────────────
const plan = {
  summary: 'An essay about learning by taking things apart, and what Maya does differently now.',
  points: [
    { id: 'p1', text: 'The repair stall and Mr. Liao', state: 'in_draft' as const },
    { id: 'p2', text: 'What Maya does differently now', state: 'planned' as const },
    { id: 'p3', text: 'The robotics trophy', state: 'set_aside' as const },
  ],
}
const TEXT = 'Since ninth grade I have spent Saturdays at a repair stall.\n\nMr. Liao let me solder after three months.\n\n\n'
{
  const v = html(essay.EssayPeekView, { title: 'Why Halden', line: 'Halden · Drafting · 412 of 650 words', text: TEXT, plan, lastChange: 'Maya added 40 words on Dec 3' })
  check('in order: title, line, Plan, Draft, last change', inOrder(v, ['>Why Halden</h2>', 'Halden · Drafting · 412 of 650 words', '>Plan</h3>', 'An essay about learning', 'The repair stall and Mr. Liao', 'What Maya does differently now', '>Draft</h3>', 'Since ninth grade', 'Maya added 40 words on Dec 3']))
  check('the title is the 18px section heading, the line a muted caption', v.includes('<h2 class="text-section">Why Halden</h2>') && v.includes('<p class="text-caption mt-1 text-muted">Halden · Drafting · 412 of 650 words</p>'))
  check('the section names are the reference’s .sec: 14px medium heading colour', countOf(v, /<h3 class="text-label text-heading">/g) === 2)
  check('a point in the draft: a filled good dot and "In the draft"', /data-point="in_draft"[^>]*><span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-good"><\/span>.*?text-good">In the draft</.test(v))
  check('a planned point: a hollow dot and "Not yet"', /data-point="planned"[^>]*><span aria-hidden="true" class="size-2 shrink-0 rounded-full border border-line-strong"><\/span>.*?text-muted">Not yet</.test(v))
  check('set-aside points are left out', !v.includes('robotics') && countOf(v, /data-point=/g) === 2)
  check('point rows are 40px with hairlines, as the reference’s .row', countOf(v, /class="flex min-h-10 items-center gap-2 border-t border-line"/g) === 2 && v.includes('<ul class="mt-2 border-b border-line">'))
  check('the text is in the letter type, one paragraph per blank line, empty ones dropped', /class="text-letter mt-2 flex flex-col gap-3.5 text-ink"/.test(v) && countOf(v, /<p class="whitespace-pre-line">/g) === 2)
  check('read only: no button, no field, no editor', !v.includes('<button') && !v.includes('<input') && !v.includes('<textarea') && !v.includes('contenteditable'))
  const bare = html(essay.EssayPeekView, { title: 'Why Halden', text: '  \n\n ' })
  check('no plan given: no Plan section', !bare.includes('Plan'))
  check('no text: "No text yet", muted', bare.includes('<p class="mt-1 text-sm text-muted">No text yet</p>') && !bare.includes('text-letter'))
  check('no line and no last change: neither shows', !bare.includes('text-caption'))
  const own = html(essay.EssayPeekView, { title: 'Why Halden', text: '', empty: 'Maya has not started' })
  check('the empty words can be the caller’s', own.includes('>Maya has not started</p>') && !own.includes('No text yet'))
  const noSummary = html(essay.EssayPeekView, { title: 'Why Halden', text: TEXT, plan: { points: [] } })
  check('a plan with no summary and no points: just the section name', noSummary.includes('>Plan</h3></section>'))
  check('paragraphs() splits on blank lines', JSON.stringify(essay.paragraphs('a\n\n b \n \n\nc\nd')) === JSON.stringify(['a', 'b', 'c\nd']))
}

// ── The link picker ──────────────────────────────────────────────────────────
const stories = [
  { id: 's1', title: 'Saturdays at the repair stall' },
  { id: 's2', title: 'The radio on the shelf' },
]
const essays = [
  { id: 'e1', name: 'Why Halden', note: 'Halden · Drafting' },
  { id: 'e2', name: 'A community you belong to', note: 'Northfield · Planning' },
]
const pickerProps = { at: { top: 200, left: 300, bottom: 232 }, stories, essays, onPick: none, onClose: none }
{
  const p = html(picker.LinkPicker, pickerProps)
  check('the picker is 280px on the menu’s float, placed just under what opened it', /data-link-picker="true" class="float motion-menu fixed z-\[60\] flex w-70 flex-col gap-1 p-2" style="left:300px;top:236px"/.test(p))
  check('a small field at the top, named "Find a story or an essay"', /<input type="text" role="combobox" aria-label="Find a story or an essay" placeholder="Find a story or an essay"[^>]*class="control-sm /.test(p) && at(p, '<input') < at(p, 'role="listbox"'))
  check('the field points at the list and its active row', /aria-controls="([^"]+)"/.test(p) && p.includes(`id="${/aria-controls="([^"]+)"/.exec(p)?.[1]}" role="listbox"`) && /aria-activedescendant="[^"]+-option-0"/.test(p))
  check('two muted groups in order: Stories, then Essays', inOrder(p, ['text-muted">Stories</div>', 'Saturdays at the repair stall', 'The radio on the shelf', 'text-muted">Essays</div>', 'Why Halden', 'A community you belong to']) && countOf(p, /role="group"/g) === 2)
  check('32px rows, one per story and essay, the first active', countOf(p, /role="option"/g) === 4 && countOf(p, /class="text-label flex min-h-8 cursor-pointer/g) === 4 && /aria-selected="true" data-link-option="story"[^>]*><span[^>]*>Saturdays at the repair stall/.test(p))
  check('an essay’s note follows its name, muted', /Why Halden<\/span><span class="text-caption ml-auto shrink-0 font-normal text-muted">Halden · Drafting<\/span>/.test(p))
  check('about eight rows tall, then it scrolls', /role="listbox" aria-label="Stories and essays" class="max-h-64 overflow-y-auto/.test(p))
  const point = html(picker.LinkPicker, { ...pickerProps, at: { x: 900, y: 56, right: 1180 } })
  check('…or at a point, as the menu takes, its right edge on `right`', point.includes('style="left:900px;top:60px"'))
  const plain = html(picker.LinkPicker, { ...pickerProps, at: { x: 640, y: 56 } })
  check('…or at a bare point, its left edge on `x`', plain.includes('style="left:640px;top:60px"'))
  const nothing = html(picker.LinkPicker, { ...pickerProps, stories: [], essays: [] })
  check('with nothing at all: "Nothing to link yet", and no groups', /text-muted">Nothing to link yet</.test(nothing) && !nothing.includes('role="group"'))
  const onlyEssays = html(picker.LinkPicker, { ...pickerProps, stories: [] })
  check('a group with nothing in it is left out', !onlyEssays.includes('>Stories<') && onlyEssays.includes('>Essays<'))

  const f = picker.filterTargets
  check('the filter: nothing typed keeps everything', f('  ', stories, essays).stories.length === 2 && f('', stories, essays).essays.length === 2)
  check('…matches a story title, ignoring case', JSON.stringify(f('RADIO', stories, essays)) === JSON.stringify({ stories: [stories[1]], essays: [] }))
  check('…matches an essay by its name or its note', f('halden', stories, essays).essays.map((e) => e.id).join() === 'e1' && f('northfield', stories, essays).essays.map((e) => e.id).join() === 'e2')
  check('…matches across both lists', f('the', stories, essays).stories.length === 2 && f('the', stories, essays).essays.length === 0 && f('a', stories, essays).essays.length === 2)
  check('…no match gives two empty lists', JSON.stringify(f('zebra', stories, essays)) === JSON.stringify({ stories: [], essays: [] }))
  const src = readFileSync(new URL('../src/components/essays/workspace/LinkPicker.tsx', import.meta.url), 'utf8')
  check('"No match" is what an empty filter shows; Esc and Tab close; Enter picks with the kind', src.includes("line('No match')") && src.includes("e.key === 'Escape' || e.key === 'Tab'") && src.includes('onPick({ kind: row.kind, id: row.id })'))
  check('it goes in a portal, and focus goes back to what opened it', src.includes('createPortal(box, document.body)') && src.includes('from.focus()'))
}

// ── The Linked list: story or essay, and removing a link ─────────────────────
const links: LinkGroup[] = [
  {
    name: 'Uses',
    items: [
      { kind: 'story', id: 's1', title: 'Saturdays at the repair stall', note: 'In the draft' },
      { kind: 'story', id: 's2', title: 'The radio on the shelf', linkId: 'l2' },
    ],
  },
  { name: 'Related', items: [{ kind: 'essay', id: 'e1', title: 'Why Halden', note: 'Drafting', linkId: 'l3' }] },
]
{
  const essayList = html(linked.LinkedList, { links, onOpenLink: none })
  const storyList = html(linked.LinkedList, { links, onOpenLink: none, what: 'story' })
  check('the list is named for an essay by default', essayList.includes('role="dialog" aria-label="What this essay is linked to"'))
  check('…and for a story when it is one', storyList.includes('role="dialog" aria-label="What this story is linked to"') && !storyList.includes('this essay'))
  const essayButton = html(linked.LinkedButton, { links, onOpenLink: none })
  const storyButton = html(linked.LinkedButton, { links, onOpenLink: none, what: 'story' })
  check('the button’s hover text follows the same wording', essayButton.includes('title="What this essay is linked to"') && storyButton.includes('title="What this story is linked to"'))
  check('without onRemoveLink: no remove button, rows unchanged', !essayList.includes('Remove link') && countOf(essayList, /<li[^>]*class="flex min-h-7 items-center gap-2">/g) === 3)
  const removable = html(linked.LinkedList, { links, onOpenLink: none, onRemoveLink: none })
  check('with onRemoveLink: a remove button only on rows with a linkId', countOf(removable, /data-linked-remove/g) === 2 && removable.includes('aria-label="Remove link to The radio on the shelf"') && removable.includes('aria-label="Remove link to Why Halden"') && !removable.includes('Remove link to Saturdays'))
  check('…at the row’s right end, after the note', /Why Halden<\/button><span class="text-caption ml-auto shrink-0 text-muted">Drafting<\/span><button type="button" data-linked-remove/.test(removable))
  check('…pushed right when the row has no note', /The radio on the shelf<\/button><button[^>]*class="-mr-1 ml-auto /.test(removable))
  check('…quiet, seen on hover or focus within the row (and always on touch)', /<li[^>]*class="group flex min-h-7/.test(removable) && /data-linked-remove[^>]*class="[^"]*opacity-0[^"]*group-hover:opacity-100 group-focus-within:opacity-100[^"]*pointer-coarse:opacity-100/.test(removable) && !/data-linked-remove[^>]*class="[^"]*text-accent/.test(removable))
  check('…with a 16px X', /data-linked-remove[^>]*>(<svg[^>]*width="16" height="16")/.test(removable))
  const linkedSrc = readFileSync(new URL('../src/components/essays/workspace/LinkedButton.tsx', import.meta.url), 'utf8')
  check('…and it is not one of the arrow keys’ items', !/data-linked-remove[^>]*data-linked-item/.test(linkedSrc) && !/data-linked-item[^>]*data-linked-remove/.test(linkedSrc))
}

// ── The source ───────────────────────────────────────────────────────────────
{
  const files = ['DocPeekFrame.tsx', 'EssayPeekView.tsx', 'LinkPicker.tsx', 'LinkedButton.tsx', 'StoryView.tsx'].map((f) => ({ f, src: readFileSync(new URL(`../src/components/essays/workspace/${f}`, import.meta.url), 'utf8') }))
  const code = (src: string) => src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  const bad = (re: RegExp) => files.filter(({ src }) => re.test(code(src))).map(({ f }) => f).join(' ')
  check('no type under 13px and no uppercase', bad(/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b/) === '', bad(/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b/))
  check('no colour outside the tokens', bad(/#[0-9a-fA-F]{3,6}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|blue|red|amber|green|white|black)\b/) === '')
  check('no shadow class beyond the float surfaces', bad(/shadow-/) === '')
  check('the pieces call no service, store or route', bad(/from '[^']*(services|store|lib\/supabase|react-router)/) === '')
  check('a coarse-pointer height always comes with a width', files.every(({ src }) => (src.match(/"[^"]*pointer-coarse:min-h-11[^"]*"|'[^']*pointer-coarse:min-h-11[^']*'/g) ?? []).every((c) => /pointer-coarse:(?:min-w-11|w-11)/.test(c))))
  check('icons are 16px at stroke 1.75', files.every(({ src }) => (code(src).match(/size=\{(\d+)\}/g) ?? []).every((s) => s === 'size={16}')) && !files.some(({ src }) => /strokeWidth=\{(?!1\.75\})/.test(src)))
  check('no "her" or "his" in what is shown', bad(/>[^<{]*\b(?:her|his)\b[^<{]*</i) === '' && bad(/`[^`]*\b(?:her|his)\b[^`]*`/i) === '' && bad(/'[^'\n]*\b(?:her|his)\b[^'\n]*'/i) === '')
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} peek and link checks passed.` : `\n${failed} of ${count} peek and link checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
