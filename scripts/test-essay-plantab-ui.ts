// Offline checks of the rail's Plan tab in every state, for a counselor and a
// student: blank (its words, its one filled button and the shape of what will
// appear), building, built (summary, the segment bar and its count, the rows,
// set aside, the three facts, the next step, the 14-day line and its names,
// the pattern note, Version history), changed, failed, written, problem and
// busy; that a student gets none of a counselor's controls whatever arrives;
// and the source, for what is off the scale. The tab is rendered to markup
// with react-dom/server. No keys, no network. Only invented people and schools.

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PlanTabDay, PlanTabProps } from '../src/components/essays/workspace/contract'
import type { PlanPoint } from '../shared/essayWorkspace'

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
const tab = (await vite.ssrLoadModule('/src/components/essays/workspace/PlanTab.tsx')) as typeof import('../src/components/essays/workspace/PlanTab')

const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** A filled button: ui's primary look. */
const filled = (s: string) => countOf(s, /[\s"]bg-primary[\s"]/g)

const point = (id: string, text: string, over: Partial<PlanPoint> = {}): PlanPoint => ({ id, text, state: 'tracked', madeBy: 'assistant', order: Number(id.slice(1)), inDraft: false, markedBy: 'assistant', ...over })
const POINTS: PlanPoint[] = [
  point('p1', 'The repair stall and Mr. Liao', { inDraft: true, storyId: 's1' }),
  point('p2', 'The radio from Grandpa Chen', { inDraft: true }),
  point('p3', 'What Maya does differently now'),
  point('p4', 'The PA system, as an ending', { storyId: 's2' }),
  point('p5', 'the robotics trophy', { state: 'set_aside' }),
]
const day = (n: number, over: Partial<PlanTabDay> = {}): PlanTabDay => {
  const d = new Date(Date.UTC(2026, 10, 21 + n)).toISOString().slice(0, 10)
  return { date: d, label: `Day ${n}: no change`, changed: false, ...over }
}
const DAYS: PlanTabDay[] = Array.from({ length: 14 }, (_, i) => day(i))
DAYS[1] = day(1, { changed: true, label: 'Nov 22: 120 words added' })
DAYS[9] = day(9, { changed: true, named: true, label: 'Nov 30: Sent to Ms. Alvarez' })
DAYS[12] = day(12, { changed: true, label: 'Dec 3: 42 words added, 11 cut' })

const base = (over: Partial<PlanTabProps> = {}): PlanTabProps => ({
  side: 'counselor',
  studentFirstName: 'Maya',
  state: 'built',
  summary: 'An essay about learning by taking things apart: the repair stall, the radio, and what Maya does differently now.',
  builtLine: 'Built by the assistant from your plan · saved Dec 2 · checked against last night’s draft',
  points: POINTS,
  storyTitles: { s1: 'Saturdays at the repair stall', s2: 'Fixed the school PA system' },
  facts: { words: '139 / 650', due: 'Jan 1', dueIn: '27 days left', lastEdit: 'Last night' },
  step: { what: 'Rewrite the ending: what do you do differently now?', whose: 'Maya', due: 'Tue', late: false },
  days: DAYS,
  pattern: 'Most of this essay (412 of 520 words) arrived in one edit on Dec 3.',
  onWritePlan: none,
  onOpenPlan: none,
  onRebuild: none,
  onStory: none,
  onRename: none,
  onRemove: none,
  onFlip: none,
  onAddPoint: none,
  onSetStep: none,
  onCompareDay: none,
  onHistory: none,
  ...over,
})
const html = (over: Partial<PlanTabProps> = {}) => renderToStaticMarkup(createElement(tab.PlanTab, base(over)))
/** Everything a counselor alone may be given, handed to a student anyway. */
const studentOver = (over: Partial<PlanTabProps> = {}): Partial<PlanTabProps> => ({ side: 'student', ...over })
const COUNSELOR_ONLY = [/Rename “/, /Remove “/, /Mark as /, />Add a point</, />Rebuild</, />Set a step</, /Only you see this/, />Try again</, />Change</, /data-row-acts/]
const counselorBits = (s: string) => COUNSELOR_ONLY.filter((re) => re.test(s)).map(String).join(' ')

const BLANK_TEXT = 'Write down what this essay should do, in your own words. The assistant turns it into a summary and a checklist, and tracks the draft against it.'

// ── Blank ────────────────────────────────────────────────────────────────────
{
  const b = html({ state: 'blank' })
  check('blank: No plan yet, the sentence, then Write the plan', inOrder(b, ['>No plan yet<', BLANK_TEXT, 'Write the plan']))
  check('blank: Write the plan is the one filled button, at the sm size', filled(b) === 1 && /control-sm[^"]*bg-primary[^>]*>Write the plan</.test(b))
  check('blank: the shape of what will appear is hidden from screen readers, captions in order', /aria-hidden="true" data-plan-shape/.test(b) && inOrder(b, ['data-plan-shape', '>Summary<', '>Progress<', '>Next step<']))
  check('blank: the shape is quiet grey bars, seven of them', countOf(b, /class="h-2 rounded-full bg-surface-2/g) === 6 && countOf(b, /class="h-1 rounded-full bg-surface-2"/g) === 1)
  check('blank: the 14-day line still shows when there are days', b.includes('>Last 14 days<') && b.includes('data-plan-days'))
  const fresh = html({ state: 'blank', days: [] })
  check('blank with no edits: no 14-day line', !fresh.includes('Last 14 days') && !fresh.includes('data-day'))
  check('blank: no built parts (no summary, no facts, no step)', !b.includes('data-plan-progress') && !b.includes('data-plan-facts') && !b.includes('data-plan-step') && !b.includes('Edit plan'))
  const sb = html(studentOver({ state: 'blank' }))
  check('blank for a student: the same words and button', inOrder(sb, ['>No plan yet<', BLANK_TEXT, 'Write the plan']) && filled(sb) === 1)
}

// ── Building ─────────────────────────────────────────────────────────────────
{
  const b = html({ state: 'building' })
  check('building: one line with an accent dot', /role="status" class="text-caption flex items-center gap-2 text-muted"><span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-accent"><\/span>Reading your plan and the draft…<\/p>/.test(b))
  check('building: nothing else (no plan, no 14-day line, no buttons)', countOf(b, /<button/g) === 0 && !b.includes('The plan') && !b.includes('Last 14 days'))
}

// ── Built, a counselor ───────────────────────────────────────────────────────
const c = html()
{
  check('built: the parts in order', inOrder(c, ['>The plan<', 'Edit plan', 'An essay about learning', 'Built by the assistant from your plan', '>Progress<', 'data-plan-bar', 'The repair stall', 'Set aside:', 'data-plan-facts', 'data-plan-step', '>Last 14 days<', 'Only you see this', 'Version history in Google Docs']))
  check('built: Edit plan is quiet text at the sm size, beside The plan', /<span class="text-label text-heading">The plan<\/span><button[^>]*class="[^"]*min-h-6[^"]*text-accent[^"]*">Edit plan<\/button>/.test(c))
  check('built: the summary is body ink and the built line a muted caption', /<p class="text-label mt-1 font-normal text-ink">An essay about learning/.test(c) && /<p class="text-caption mt-1 text-muted">Built by the assistant/.test(c))
  check('built: no filled button', filled(c) === 0)
  check('built: one segment per tracked point, filled when in the draft', countOf(c, /data-segment="in" class="h-1 flex-1 rounded-full bg-good"/g) === 2 && countOf(c, /data-segment="out" class="h-1 flex-1 rounded-full bg-track"/g) === 2)
  check('built: the count reads "2 of 4 in the draft"', c.includes('>2 of 4 in the draft<'))
  check('built: four 40px rows with a hairline above each and one under the list', countOf(c, /<li data-point="(?:in|out)" class="group\/point relative flex min-h-10 items-center gap-2 border-t border-line">/g) === 4 && c.includes('<ul class="border-b border-line">'))
  check('built: an 8px dot per row, filled in the draft and a ring when not', countOf(c, /class="size-2 shrink-0 rounded-full bg-good"/g) === 2 && countOf(c, /class="size-2 shrink-0 rounded-full border border-line-strong"/g) === 2)
  check('built: "In the draft" in the good colour, "Not yet" muted', countOf(c, /text-good">In the draft</g) === 2 && countOf(c, /text-muted">Not yet</g) === 2)
  check('built: a point with a story is a link with the story’s title', /<button type="button" title="Saturdays at the repair stall" class="tap-link[^"]*">The repair stall and Mr. Liao<\/button>/.test(c) && /title="Fixed the school PA system"[^>]*>The PA system, as an ending</.test(c))
  check('built: a point without a story is plain text', /<span class="text-label min-w-0 flex-1 font-normal text-ink">The radio from Grandpa Chen<\/span>/.test(c))
  check('built: set-aside points are not rows and not counted', !/<li[^>]*>(?:(?!<\/li>).)*the robotics trophy/.test(c) && countOf(c, /<li /g) === 4)
  check('built: one set-aside caption with Open the plan', /Set aside: the robotics trophy · <button type="button" class="tap-link text-accent[^"]*">Open the plan<\/button>/.test(c))
  check('built: each row has Rename, Mark and Remove for a counselor', countOf(c, /aria-label="Rename “/g) === 4 && countOf(c, /aria-label="Remove “/g) === 4 && countOf(c, /aria-label="Mark as in the draft"/g) === 2 && countOf(c, /aria-label="Mark as not yet in the draft"/g) === 2)
  check('built: the row controls come up on hover or keyboard focus only', countOf(c, /data-row-acts="true" class="[^"]*opacity-0[^"]*group-hover\/point:opacity-100[^"]*group-focus-within\/point:opacity-100/g) === 4)
  check('built: the row controls are sm icon buttons with names and tooltips', countOf(c, /aria-label="Rename “The repair stall and Mr. Liao”" title="Rename “The repair stall and Mr. Liao”" class="control-sm w-8/g) === 1)
  check('built: Add a point is a quiet button under the list', inOrder(c, ['</ul>', '>Add a point</button>', 'Set aside:']) && /class="[^"]*min-h-6[^"]*text-accent[^"]*"><svg[^>]*lucide-plus[\s\S]*?Add a point/.test(c))
  check('built: three facts in one row, label above value', /<dl data-plan-facts="true" class="flex justify-between gap-2 whitespace-nowrap">/.test(c) && inOrder(c, ['>Words</dt>', '>139 / 650</dd>', '>Due · 27 days left</dt>', '>Jan 1</dd>', '>Last edit</dt>', '>Last night</dd>']))
  check('built: a fact that is absent is left out', !html({ facts: { words: '139 / 650' } }).includes('Last edit') && !html({ facts: {} }).includes('data-plan-facts'))
  check('built: the next step on two lines: Next step · whose · due, then what', inOrder(c, ['>Next step', '· Maya · due Tue', 'Rewrite the ending: what do you do differently now?']))
  check('built: a step on time has a quiet left edge and a muted caption, not a card', /data-plan-step="on-time" class="border-l-2 pl-2.5 border-thread"/.test(c) && !/data-plan-step[^>]*(?:bg-|rounded)/.test(c))
  const late = html({ step: { what: 'Send the draft to Ms. Alvarez', whose: 'Maya', due: 'Dec 1', late: true } })
  check('built: a late step has a warn left edge and warn caption', /data-plan-step="late" class="border-l-2 pl-2.5 border-warn"/.test(late) && /text-caption font-normal text-warn">· Maya · due Dec 1</.test(late))
  check('built: a counselor can change the step there', /data-plan-step[\s\S]*>Change<\/button>/.test(c))
  const noStep = html({ step: undefined })
  check('built: with no step, a counselor gets Set a step (quiet)', /class="[^"]*bg-surface-2[^"]*">Set a step<\/button>/.test(noStep) && !noStep.includes('data-plan-step'))
  check('built: with no step and no onSetStep, nothing', !html({ step: undefined, onSetStep: undefined }).includes('Set a step'))
  check('built: the pattern is a quiet note for a counselor', c.includes('<p class="text-caption text-muted">Only you see this: most of this essay (412 of 520 words) arrived in one edit on Dec 3.</p>'))
  check('built: Version history is a quiet link-style button, absent without onHistory', /min-h-6[^"]*text-accent[^"]*">Version history in Google Docs</.test(c) && !html({ onHistory: undefined }).includes('Version history'))
}

// ── The 14-day line ──────────────────────────────────────────────────────────
{
  check('days: one button per day with a change, none for a quiet day', countOf(c, /data-day=/g) === 3 && !c.includes('no change'))
  check('days: each dot’s label is its accessible name and tooltip', c.includes('aria-label="Nov 22: 120 words added" title="Nov 22: 120 words added"') && c.includes('aria-label="Dec 3: 42 words added, 11 cut" title="Dec 3: 42 words added, 11 cut"'))
  check('days: a named version is a 12px ring', /aria-label="Nov 30: Sent to Ms. Alvarez"[^>]*data-day="named"[^>]*class="[^"]*top-1 size-3 border-2 border-accent bg-surface"/.test(c))
  check('days: a plain change is an 8px dot, the latest in the heading colour', /data-day="changed"[^>]*class="[^"]*top-1.5 size-2 bg-accent"/.test(c) && /aria-label="Dec 3[^>]*class="[^"]*size-2 bg-heading"/.test(c))
  check('days: placed along the line, oldest at the left', /aria-label="Nov 22[^>]*style="left:7.69/.test(c) && /aria-label="Dec 3[^>]*style="left:92.3/.test(c))
  check('days: pressed through 44px under a finger', /data-day="changed"[^>]*class="[^"]*pointer-coarse:before:-inset-\[18px\]/.test(c))
  check('days: the ends read the first day and Today', /<span>Nov 21<\/span><span>Today<\/span>/.test(c))
}

// ── Changed, failed, written ─────────────────────────────────────────────────
{
  const ch = html({ changedLine: 'Maya added to the plan Dec 4' })
  check('changed: a warn line right under the built line, with Rebuild', inOrder(ch, ['Built by the assistant', 'data-plan-changed']) && /data-plan-changed="true" class="text-caption mt-1 text-warn">Maya added to the plan Dec 4 · <button[^>]*>Rebuild<\/button>/.test(ch))
  check('changed: without onRebuild, the line alone', /text-warn">Maya added to the plan Dec 4<\/p>/.test(html({ changedLine: 'Maya added to the plan Dec 4', onRebuild: undefined })))

  const page = 'What should this essay say about Maya?\nThe repair stall. The radio.\nNot the robotics trophy.'
  const f = html({ state: 'failed', pageText: page })
  check('failed: the page as written, clamped to six lines, then Try again', /line-clamp-6 whitespace-pre-line[^"]*">What should this essay say about Maya\?\nThe repair stall/.test(f) && inOrder(f, ['>The plan<', 'Edit plan', 'What should this essay', '>Try again<']))
  check('failed: Edit plan beside the name, Try again quiet, no filled button', /The plan<\/span><button[^>]*>Edit plan</.test(f) && /bg-surface-2[^"]*">Try again</.test(f) && filled(f) === 0)
  check('failed: no built parts', !f.includes('data-plan-progress') && !f.includes('data-plan-step') && !f.includes('Only you see this'))
  const w = html({ state: 'written', pageText: page })
  check('written: the page as written and Open the plan', inOrder(w, ['>The plan<', 'What should this essay', '>Open the plan<']) && !w.includes('Edit plan') && !w.includes('Try again') && filled(w) === 0)
}

// ── Problem and busy ─────────────────────────────────────────────────────────
{
  const p = html({ problem: 'The point could not be saved. Try again.' })
  check('problem: one warn line at the top', /^<div data-plan-tab="built" class="flex flex-col gap-5"><div role="alert" class="text-caption text-warn">The point could not be saved. Try again.<\/div>/.test(p))
  const b = html({ busy: true })
  check('busy: every row control and Add a point is off', countOf(b, /<button[^>]*disabled=""[^>]*aria-label="(?:Rename|Remove|Mark)/g) === 12 && /disabled=""[^>]*>[^]*?Add a point/.test(b))
  check('busy: links to stories still open', !/disabled=""[^>]*title="Saturdays/.test(b))
}

// ── A student ────────────────────────────────────────────────────────────────
{
  const s = html(studentOver())
  check('student, built: none of a counselor’s controls even when they are passed', counselorBits(s) === '', counselorBits(s))
  check('student, built: still sees the plan, the rows, the facts, the step and the days', inOrder(s, ['>The plan<', '2 of 4 in the draft', 'The repair stall', 'data-plan-facts', 'data-plan-step', 'data-day=']))
  check('student, built: Edit plan and Open the plan stay (a student can add to the plan)', s.includes('>Edit plan<') && s.includes('>Open the plan<'))
  const ch = html(studentOver({ changedLine: 'Ms. Alvarez changed the plan Dec 4' }))
  check('student, changed: the line without Rebuild', ch.includes('Ms. Alvarez changed the plan Dec 4</p>') && !ch.includes('Rebuild'))
  const fin = html(studentOver({ onFinishStep: none }))
  check('student, own step: I finished this step, quiet, not filled', /bg-surface-2[^"]*">I finished this step</.test(fin) && filled(fin) === 0)
  check('counselor: never I finished this step', !html({ onFinishStep: none }).includes('I finished this step'))
  check('student, no step: no Set a step', !html(studentOver({ step: undefined })).includes('Set a step'))
  const sf = html(studentOver({ state: 'failed', pageText: 'The repair stall.' }))
  check('student, failed: no Try again, but Edit plan', counselorBits(sf) === '' && sf.includes('Edit plan'))
  check('student, written: Open the plan', html(studentOver({ state: 'written', pageText: 'The repair stall.' })).includes('>Open the plan<'))
}

// ── One filled button at most, in every state on both sides ──────────────────
{
  const states: PlanTabProps['state'][] = ['blank', 'building', 'built', 'failed', 'written']
  const counts = states.flatMap((state) => (['counselor', 'student'] as const).map((side) => ({ state, side, n: filled(html({ state, side, pageText: 'The repair stall.', onFinishStep: none })) })))
  check('at most one filled button, and only in blank', counts.every(({ state, n }) => n === (state === 'blank' ? 1 : 0)), JSON.stringify(counts))
}

// ── The source ───────────────────────────────────────────────────────────────
{
  const src = readFileSync(new URL('../src/components/essays/workspace/PlanTab.tsx', import.meta.url), 'utf8')
  const code = src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  check('no type under 13px, no uppercase, nothing over the section role', !/text-\[(?:[0-9]|1[0-2])px\]|text-xs|\buppercase\b|text-(?:title|display|lede|numeral|lg|xl|2xl)\b/.test(code))
  check('no colour outside the tokens', !/#[0-9a-fA-F]{3,6}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|blue|red|amber|green|white|black)\b/.test(code))
  check('the tab calls no service, store or route', !/from '[^']*(services|store|lib\/supabase|react-router)/.test(code))
  check('every control is the sm size (no full-size Button or IconButton)', countOf(code, /<(?:Button|IconButton)\b/g) === countOf(code, /<(?:Button|IconButton)\b[^>]*size="sm"/g))
  check('icons are 16px at stroke 1.75', /size: 16, strokeWidth: 1.75/.test(code) && !/size=\{(?!16\})/.test(code))
  check('no "her" or "his" in what is shown', !/>[^<{]*\b(?:her|his)\b[^<{]*</i.test(code) && !/`[^`]*\b(?:her|his)\b[^`]*`/i.test(code) && !/\b(?:her|his)\b/i.test(c))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} Plan tab checks passed.` : `\n${failed} of ${count} Plan tab checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
