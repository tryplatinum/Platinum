// Offline checks of screen B inside a student: the frame (`Essays | Stories`
// and the one filled button), the `Essays` view (the summary, the controls,
// the groups, the rows, the reuse lines, what is missing, the empty states),
// the `Stories` view and the `New essay` dialog. The pieces are rendered to
// markup with react-dom/server and the markup is read. No keys, no network.
// Only invented people and schools.
//
// Times are written without a zone, so they are read as local time and the
// checks pass in any time zone.

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { EssaysViewProps, NewEssayDialogProps, StoriesViewProps, StudentEssaysFrameProps } from '../src/components/essays/workspace/contract'
import type { EssayFacts, EssayVersionFact, Story } from '../shared/essayWorkspace'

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
const frameMod = (await vite.ssrLoadModule('/src/components/essays/workspace/StudentEssaysFrame.tsx')) as typeof import('../src/components/essays/workspace/StudentEssaysFrame')
const essaysMod = (await vite.ssrLoadModule('/src/components/essays/workspace/EssaysView.tsx')) as typeof import('../src/components/essays/workspace/EssaysView')
const storiesMod = (await vite.ssrLoadModule('/src/components/essays/workspace/StoriesView.tsx')) as typeof import('../src/components/essays/workspace/StoriesView')
const dialogMod = (await vite.ssrLoadModule('/src/components/essays/workspace/NewEssayDialog.tsx')) as typeof import('../src/components/essays/workspace/NewEssayDialog')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** The markup as the words a person reads, one space between pieces. */
const words = (s: string) => s.replace(/<span class="sr-only">.*?<\/span>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
/** A filled button somewhere in the markup. */
const filled = (s: string) => s.includes('bg-primary')

// ── The caseload: Maya Chen's nine essays ─────────────────────────────────────
// A Saturday.
const TODAY = '2026-12-05'
const NOW = '2026-12-05T10:00:00'

let ids = 0
function v(createdAt: string, opts: Partial<EssayVersionFact> = {}): EssayVersionFact {
  ids++
  return { id: `v${ids}`, createdAt, authorKind: 'student', count: 300, added: 20, cut: 5, ...opts }
}
function essay(opts: Partial<EssayFacts> & { id: string; name: string }): EssayFacts {
  const versions = opts.versions ?? []
  return {
    studentId: 'maya',
    studentFirstName: 'Maya',
    studentName: 'Maya Chen',
    limit: { unit: 'words', max: 650 },
    count: 0,
    hasPlan: false,
    shared: true,
    // Seen by the counselor unless a check says otherwise.
    seenAt: NOW,
    seenVersionId: versions.at(-1)?.id,
    ...opts,
    versions,
  }
}

const ps = essay({ id: 'ps', name: 'Personal statement', promptKind: 'personal_statement', forName: 'Common App', prompt: 'Some students have a background, identity, interest, or talent that is so meaningful…', deadline: '2027-01-01', status: 'revising', count: 412, hasPlan: true, plan: { done: 2, total: 4 }, step: { what: 'rewrite the ending', whose: 'student', due: '2026-12-08', done: false }, versions: [v('2026-12-04T21:00:00')] })
const halden = essay({ id: 'why-halden', name: 'Why Halden', promptKind: 'why_college', collegeId: 'halden', forName: 'Halden University', prompt: 'What draws you to Halden, and what would you bring?', deadline: '2027-01-05', status: 'revising', count: 276, limit: { unit: 'words', max: 300 }, hasPlan: true, plan: { done: 3, total: 3 }, step: { what: 'read the new draft', whose: 'counselor', due: TODAY, done: false }, versions: [v('2026-12-04T22:00:00')] })
halden.seenVersionId = 'older'
const activity = essay({ id: 'activity', name: 'Activity you would continue', promptKind: 'activity', collegeId: 'halden', forName: 'Halden University', prompt: 'Which activity would you continue at Halden?', deadline: '2027-01-05', status: 'final', count: 148, limit: { unit: 'words', max: 150 }, hasPlan: true, plan: { done: 2, total: 2 }, versions: [v('2026-12-01T16:00:00')] })
const northfield = essay({ id: 'why-northfield', name: 'Why Northfield', promptKind: 'why_college', collegeId: 'northfield', forName: 'Northfield College', prompt: 'Why Northfield?', deadline: '2027-01-05', count: 0, limit: { unit: 'words', max: 250 }, step: { what: 'first draft', whose: 'student', due: '2026-12-12', done: false } })
const community = essay({ id: 'community', name: 'A community you belong to', promptKind: 'community', collegeId: 'westmark', forName: 'Westmark University', prompt: 'Tell us about a community you belong to.', deadline: '2027-01-10', status: 'drafting', count: 352, limit: { unit: 'words', max: 300 }, hasPlan: true, plan: { done: 1, total: 3 }, step: { what: 'cut 50 words', whose: 'student', due: '2026-12-01', done: false }, versions: [v('2026-11-26T10:00:00')] })
const interest = essay({ id: 'interest', name: 'An intellectual interest', promptKind: 'intellectual_interest', collegeId: 'westmark', forName: 'Westmark University', prompt: 'Describe a topic that makes you lose track of time.', deadline: '2027-01-10', count: 0, limit: { unit: 'words', max: 250 }, hasPlan: true, planSavedAt: '2026-12-02T15:00:00', question: { body: 'Can I write about tide pools?', at: '2026-12-04T18:00:00' }, step: { what: 'pick an angle', whose: 'student', due: '2026-12-10', done: false } })
const westmark = essay({ id: 'why-westmark', name: 'Why Westmark', promptKind: 'why_college', collegeId: 'westmark', forName: 'Westmark University', prompt: 'Why Westmark?', deadline: '2027-01-10', status: 'drafting', count: 120, limit: { unit: 'words', max: 250 }, startedFrom: { id: 'why-halden', name: 'Why Halden' }, versions: [v('2026-12-03T11:00:00')] })
const challenge = essay({ id: 'challenge', name: 'A challenge you faced', promptKind: 'challenge', prompt: 'Describe a challenge and what you learned.', status: 'drafting', count: 200, limit: { unit: 'words' }, reviewFinished: { at: '2026-12-04T12:00:00', handled: 3, total: 4 }, versions: [v('2026-12-04T11:00:00')] })
const ridgeway = essay({ id: 'ridgeway', name: 'Ridgeway short answer', promptKind: 'short_answer', collegeId: 'ridgeway', forName: 'Ridgeway College', prompt: 'In 100 words, a book that changed your mind.', deadline: '2026-12-15', status: 'drafting', count: 90, limit: { unit: 'words', max: 100 }, step: { what: 'read it once more', whose: 'counselor', done: false }, versions: [v('2026-12-05T08:00:00')] })

const ESSAYS = [ps, halden, activity, northfield, community, interest, westmark, challenge, ridgeway]
const MISSING = [
  { id: 'lakeshore', name: 'Lakeshore University' },
  { id: 'corbin', name: 'Corbin College' },
]

const view = (over: Partial<EssaysViewProps> = {}): EssaysViewProps => ({
  studentFirstName: 'Maya',
  essays: ESSAYS,
  today: TODAY,
  now: NOW,
  groupBy: 'deadline',
  onGroupBy: none,
  filter: 'all',
  onFilter: none,
  missing: MISSING,
  onOpen: none,
  onOpenPlan: none,
  onPeek: none,
  onNewEssay: none,
  ...over,
})
const E = essaysMod.EssaysView

/** One row's markup, from its start to the next row or group. */
function rowOf(s: string, id: string): string {
  const found = s.indexOf(`data-essay-row="${id}"`)
  if (found < 0) return ''
  const start = s.lastIndexOf('<', found)
  const ends = [s.indexOf('data-essay-row=', found + 1), s.indexOf('data-group=', found + 1), s.indexOf('<div class="border-t border-line"></div>', found)].filter((n) => n >= 0).map((n) => (s[n] === '<' ? n : s.lastIndexOf('<', n)))
  return s.slice(start, Math.min(...ends))
}
/** Each group head's two sides, in order. */
function heads(s: string): string[] {
  return [...s.matchAll(/data-group-head="true"[^>]*>(.*?)<\/div>/g)].map((m) => words(m[1]))
}

// ── The frame ─────────────────────────────────────────────────────────────────
{
  const props: StudentEssaysFrameProps = { view: 'essays', onView: none, onNewEssay: none, children: createElement('div', { id: 'child' }, 'the view') }
  const f = html(frameMod.StudentEssaysFrame, props)
  check('the frame: the segmented control, then New essay, then the view', inOrder(f, ['role="radiogroup" aria-label="View"', '>Essays</button>', '>Stories</button>', 'New essay', 'id="child"']))
  check('…Essays is the selected view', /aria-checked="true"[^>]*>Essays</.test(f))
  check('…the segmented control is the small one', /role="radiogroup"[^>]*class="[^"]*gap-0\.5 p-0\.5/.test(f))
  check('…drawn as the reference’s .seg: 12px each side, unselected at 400, the selected one a 1px line ring and no drop shadow', f.includes('<span class="inline-flex [&amp;_[role=radio]]:px-3 [&amp;_[role=radio][aria-checked=false]]:font-normal [&amp;_[role=radio][aria-checked=true]]:shadow-[0_0_0_1px_var(--color-line)]"><div role="radiogroup" aria-label="View"'))
  check('the frame has exactly one filled button, New essay', countOf(f, /bg-primary /g) === 1 && /bg-primary[^"]*">New essay<\/button>/.test(f))
  check('…and it is the small size', /control-sm[^"]*bg-primary[^"]*">New essay/.test(f))
  const s = html(frameMod.StudentEssaysFrame, { ...props, view: 'stories' })
  check('Stories is selected when the view is stories', /aria-checked="true"[^>]*>Stories</.test(s))
}

// ── The summary ───────────────────────────────────────────────────────────────
const main = html(E, view())
{
  const sum = main.slice(at(main, 'data-summary'), at(main, 'aria-label="Group by"'))
  check('the summary is one 56px row', /data-summary="true" class="[^"]*\bh-14\b/.test(main))
  check('…with no card: no border, no fill, no shadow around it', !/data-summary="true" class="[^"]*(border|bg-|shadow|rounded)/.test(main))
  check('left: "9 essays", then the 240px bar', inOrder(sum, ['9 essays', 'data-stage-bar']) && /data-stage-bar="true"[^>]*class="[^"]*\bw-60\b/.test(sum))
  check('…the caption under it names the five stages', words(sum).includes('1 not started · 1 planning · 4 drafting · 2 revising · 1 final'))
  const segs = [...sum.matchAll(/data-segment="(\w+)"[^>]*style="flex-grow:(\d+)/g)].map((m) => `${m[1]}:${m[2]}`)
  check('…the bar has one segment a stage, as wide as its count', segs.join(' ') === 'not_started:1 planning:1 drafting:4 revising:2 final:1', segs.join(' '))
  check('…the bar is 6px high in the stages’ dot colours', countOf(sum, /class="h-1\.5 [^"]*bg-(thread|silver|line-strong|accent|good)"/g) === 5)
  check('…its corners are the reference’s 3px', /data-stage-bar="true"[^>]*class="[^"]*rounded-\[3px\]/.test(sum))
  check('middle: "Next deadline Dec 15 · 10 days", "1 essay not final"', inOrder(words(sum), ['Next deadline Dec 15 · 10 days', '1 essay not final']))
  check('right: "3 need you" as a link to the filter', /data-summary-link="needs_you"[^>]*>3 need you<\/button>/.test(sum))
  check('…"4 waiting on Maya" as a muted caption, not a link (the chips filter by it), as the reference', !sum.includes('data-summary-link="waiting"') && /class="text-caption mt-1 text-muted">4 waiting on Maya/.test(sum))
  check('…then "1 stalled"', words(sum).includes('4 waiting on Maya · 1 stalled'))
  check('the summary is in order: count, deadline, need you', inOrder(words(sum), ['9 essays', 'Next deadline', 'need you', 'waiting on Maya']))
  const calm = html(E, view({ essays: [activity] }))
  check('with nothing open: "0 need you" and "0 waiting on Maya" are plain text, no stalled', words(calm).includes('0 need you') && words(calm).includes('0 waiting on Maya') && !calm.includes('data-summary-link') && !words(calm).includes('stalled ·') && !/\d stalled/.test(words(calm)))
  check('with no deadline ahead: "No deadline ahead"', words(calm).includes('No deadline ahead'))
}

// ── The controls ──────────────────────────────────────────────────────────────
{
  check('controls: "Group by", Deadline | College | Prompt kind', inOrder(main, ['>Group by</span>', 'role="radiogroup" aria-label="Group by"', '>Deadline</button>', '>College</button>', '>Prompt kind</button>']))
  check('…Deadline is chosen by default', /aria-checked="true"[^>]*>Deadline</.test(main))
  check('…then the chips All, Needs you, Waiting on Maya, Stalled', inOrder(main, ['>Prompt kind</button>', '>All</span>', '>Needs you</span>', '>Waiting on Maya</span>', '>Stalled</span>']))
  check('…All is pressed', /aria-pressed="true"[^>]*><span[^>]*>All</.test(main))
  check('the column heads, in order', inOrder(main, ['role="columnheader">Essay', 'role="columnheader">For', 'role="columnheader">Stage', 'role="columnheader">Words', 'role="columnheader">Plan', 'role="columnheader">Next', 'role="columnheader">Last change', '<span class="sr-only">Needs you</span>']))
  check('the table is a size container whose Next, then Last change, give way before the Essay column', main.includes('data-essay-table="true" class="@container"') && /grid-cols-\[minmax\(0,1fr\)_148px_104px_96px_60px_clamp\(120px,100cqw_-_840px,200px\)_clamp\(80px,100cqw_-_836px,124px\)_12px\]/.test(main))
  check('the table has a name and real table roles', main.includes('role="table" aria-label="Maya&#x27;s essays"') && countOf(main, /role="row"/g) === 1 + 5 + 9 && countOf(main, /role="cell"/g) === 9 * 8)
}

// ── The groupings ─────────────────────────────────────────────────────────────
{
  const byDeadline = heads(main)
  check('by deadline: soonest first, each with "n of m final"', byDeadline.join(' | ') === 'Dec 15 · 10 days left 0 of 1 final | Jan 1 · 27 days left 0 of 1 final | Jan 5 · 31 days left 1 of 3 final | Jan 10 · 36 days left 0 of 3 final | No deadline 0 of 1 final', byDeadline.join(' | '))
  check('…the group within 14 days and not all final has its date in the warn colour', /data-group-head="true"[^>]*><span[^>]*><span class="text-warn">Dec 15 · 10 days left<\/span>/.test(main))
  check('…and no other group does', countOf(main.slice(0, at(main, 'data-missing')).replace(/data-essay-row[\s\S]*?(?=data-essay-row|data-group=|$)/g, ''), /text-warn/g) === 1)
  check('…group heads are 32px', countOf(main, /data-group-head="true" class="[^"]*\bh-8\b/g) === 5)
  check('…rows are 52px with a hairline', countOf(main, /data-essay-row="[^"]+" class="[^"]*\bh-13 border-t border-line/g) === 9)
  check('…inside a group: by deadline, then name', inOrder(main, ['data-essay-row="activity"', 'data-essay-row="why-halden"', 'data-essay-row="why-northfield"']))

  const byCollege = html(E, view({ groupBy: 'college' }))
  const c = heads(byCollege)
  check('by college: the college, its date when they share one, "n of m final"', c.join(' | ') === 'Ridgeway College · Dec 15 0 of 1 final | Common App · Jan 1 0 of 1 final | Halden University · Jan 5 1 of 2 final | Northfield College · Jan 5 0 of 1 final | Westmark University · Jan 10 0 of 3 final | No college 0 of 1 final', c.join(' | '))
  check('…a near college warns on its date only', /Ridgeway College · <span class="text-warn">Dec 15<\/span>/.test(byCollege))
  check('…a row shows its deadline under the college when not grouped by deadline', words(rowOf(byCollege, 'ps')).includes('Common App Jan 1'))
  check('…but not when grouped by deadline', !words(rowOf(main, 'ps')).includes('Jan 1'))

  const byKind = html(E, view({ groupBy: 'kind' }))
  const k = heads(byKind)
  check('by prompt kind: the largest first, then by name', k[0] === 'Why this college 0 of 3 final' && k.length === 7 && k.includes('Activity 1 of 1 final') && k.includes('Personal statement 0 of 1 final'), k.join(' | '))
  check('…the essays of one kind sit together', inOrder(byKind, ['data-group="why_college"', 'data-essay-row="why-halden"', 'data-essay-row="why-northfield"', 'data-essay-row="why-westmark"']))
  check('…no date to colour by prompt kind', !/data-group-head="true"[^>]*><span[^>]*><span class="text-warn"/.test(byKind))
}

// ── The filters ───────────────────────────────────────────────────────────────
{
  const rowsOf = (s: string) => [...s.matchAll(/data-essay-row="([^"]+)"/g)].map((m) => m[1]).sort().join(',')
  check('Needs you: the three essays that need the counselor', rowsOf(html(E, view({ filter: 'needs_you' }))) === 'challenge,interest,why-halden')
  check('Waiting on Maya: the four with Maya’s turn', rowsOf(html(E, view({ filter: 'waiting' }))) === 'community,interest,ps,why-northfield')
  check('Stalled: the one with no edits in 9 days', rowsOf(html(E, view({ filter: 'stalled' }))) === 'community')
  check('…the chip pressed is the filter', /aria-pressed="true"[^>]*><span[^>]*>Stalled</.test(html(E, view({ filter: 'stalled' }))))
  check('All: all nine', rowsOf(main).split(',').length === 9)
  const none_ = html(E, view({ essays: [activity, ps], filter: 'stalled' }))
  check('a filter that leaves none: one muted line and a way back to All', /data-filter-empty="true" class="text-caption[^"]*text-muted"><span role="cell">No essays have stalled\. <button[^>]*>Show all<\/button>/.test(none_) && !none_.includes('data-essay-row'))
  check('…under the column heads, which stay', inOrder(none_, ['role="table"', '>Essay</span>', '>Last change</span>', 'data-filter-empty']))
  check('…the summary and controls stay', none_.includes('data-summary') && none_.includes('aria-label="Group by"'))
}

// ── The rows ──────────────────────────────────────────────────────────────────
{
  const r = rowOf(main, 'ps')
  const cells = [...r.matchAll(/role="cell"[^>]*>([\s\S]*?)(?=<span role="cell"|$)/g)].map((m) => words(m[1]))
  check('a typical row has eight cells', cells.length === 8, String(cells.length))
  check('…Essay: the name, then the prompt', cells[0]?.startsWith('Personal statement Some students have a background'), cells[0])
  check('…For: the target', cells[1] === 'Common App', cells[1])
  check('…Stage: the dot and the word', cells[2] === 'Revising' && /role="cell"[^>]*><span aria-hidden="true" data-stage="revising" class="[^"]*bg-accent/.test(r))
  check('…Words: "412 / 650" and a 4px bar', cells[3] === '412 / 650' && /class="mt-1 block h-1 rounded-xs bg-track"><span class="block h-1 rounded-xs bg-accent" style="width:63%"/.test(r))
  check('…Plan: "2 of 4"', cells[4] === '2 of 4')
  check('…Next: whose turn and the step, then when', cells[5] === 'Maya · rewrite the ending Tue', cells[5])
  check('…Last change: "Edited last night"', cells[6] === 'Edited last night')
  check('…no needs-you dot', !r.includes('data-needs-you') && !r.includes('class="sr-only"'))
  check('…the essay name is one button that covers the row', countOf(r, /data-row-open="true"/g) === 1 && /data-row-open="true" class="[^"]*after:absolute after:inset-0/.test(r))
  check('…Plan and Peek are their own buttons, not inside the row’s button', /<button type="button" aria-describedby="essay-row-ps" aria-label="Plan" title="Plan"/.test(r) && /aria-label="Peek" title="Peek"/.test(r) && !/data-row-open[^]*?<\/button>/.exec(r)?.[0].includes('aria-label="Plan"'))
  check('…they show on hover or focus, and always under a finger', /data-row-acts="true" class="[^"]*opacity-0[^"]*group-hover\/row:opacity-100 group-focus-within\/row:opacity-100 \[@media\(hover:none\)\]:opacity-100/.test(r))
  check('…the row’s hover fill is the row itself: square, not past its edges (not the app’s `row`)', /data-essay-row="ps" class="[^"]*relative isolate hover:bg-surface-2 [^"]*group\/row h-13/.test(r) && !/data-essay-row="ps" class="(?:[^"]*\s)?row[\s"]/.test(r))
  check('…Plan and Peek sit on a solid band of the row’s fill with a fade to their left, so no text is cut mid-word', /data-row-acts="true" class="absolute inset-y-0 right-0 z-10 [^"]*bg-\(--acts\) before:absolute before:inset-y-0 before:right-full before:w-6 before:bg-linear-to-r before:from-transparent before:to-\(--acts\)/.test(r) && !/data-row-acts="true" class="[^"]*rounded/.test(r))
  check('…the Stage dot is 6px from its word', /role="cell" class="text-label flex items-center gap-1\.5 /.test(r))

  const over = rowOf(main, 'community')
  check('an over-limit essay: "352 / 300" and "52 over" in the warn colour', /text-warn">352 \/ 300<\/span><span class="text-caption block text-warn">52 over<\/span>/.test(over))
  check('…no bar when over', !over.includes('bg-track'))
  check('…its step is overdue in the warn colour', /text-caption block text-warn">overdue</.test(over))
  check('a stalled essay: "No edits in 9 days" in the warn colour', /text-caption truncate text-warn">No edits in 9 days</.test(over))

  const noPlan = rowOf(main, 'interest')
  check('an essay with no plan: "No plan" muted', /role="cell" class="nums text-caption text-muted">No plan</.test(noPlan))
  check('…a planning essay says when notes were added', words(noPlan).includes('Notes added Dec 2') && words(noPlan).includes('Planning'))
  check('…its question shows as the accent dot with why in the tooltip', /data-needs-you="question" title="Question in chat" class="[^"]*bg-accent/.test(noPlan))
  check('…and for a screen reader', noPlan.includes('<span class="sr-only">Question in chat</span>'))
  check('a new draft and a finished review carry their own words', rowOf(main, 'why-halden').includes('title="New draft"') && rowOf(main, 'challenge').includes('title="Review finished"'))
  check('the good colour on a bar at 90% of the limit or more', /bg-good" style="width:92%"/.test(rowOf(main, 'why-halden')))
  check('a final essay: "Done", "Final Dec 1"', words(rowOf(main, 'activity')).includes('Halden University Final 148 / 150 2 of 2 Done Final Dec 1'))
  check('no target: "No college" muted; no limit: "200 words" and no bar', /text-caption block text-muted">No college</.test(rowOf(main, 'challenge')) && words(rowOf(main, 'challenge')).includes('200 words') && !rowOf(main, 'challenge').includes('bg-track'))
  check('a not-started essay: "0 / 250" muted, "Not started"', /text-caption text-muted">0 \/ 250</.test(rowOf(main, 'why-northfield')) && words(rowOf(main, 'why-northfield')).includes('Not started'))
  check('the counselor’s step reads "You · …"', words(rowOf(main, 'why-halden')).includes('You · read the new draft Today'))
  check('no "her" or "his" anywhere on the view', !/\b(her|his)\b/i.test(words(main)))
}

// ── Reuse ─────────────────────────────────────────────────────────────────────
{
  const started = rowOf(main, 'why-westmark')
  check('"Started from Why Halden" under the name, the name a link', /data-reuse="true"[^>]*>Started from <button type="button" class="relative z-10 text-accent[^"]*">Why Halden<\/button>/.test(started))
  check('…and it takes the place of the prompt line', !words(started).includes('Why Westmark?'))
  const same = rowOf(main, 'why-northfield')
  check('"Same kind of prompt as Why Halden (revising)", the name a link', /data-reuse="true"[^>]*>Same kind of prompt as <button[^>]*>Why Halden<\/button> \(revising\)/.test(same))
  check('an essay with text and no start shows its prompt, not a reuse line', !rowOf(main, 'ps').includes('data-reuse'))
}

// ── What is missing ───────────────────────────────────────────────────────────
{
  check('one caption line under the table: "No essays yet for:" and each college a link', /data-missing="true" class="text-caption mt-3 text-muted">No essays yet for: <span><button type="button" class="text-accent hover:underline">Lakeshore University<\/button><\/span><span> · <button[^>]*>Corbin College<\/button><\/span><\/p>/.test(main))
  check('…after the table', at(main, 'data-missing') > at(main, 'data-essay-table'))
  check('…absent when no college is missing', !html(E, view({ missing: [] })).includes('No essays yet for'))
}

// ── Empty ─────────────────────────────────────────────────────────────────────
{
  const empty = html(E, view({ essays: [] }))
  check('no essays: "No essays yet" and New essay', words(empty) === 'No essays yet New essay')
  check('…New essay is not filled there', !filled(empty) && empty.includes('bg-surface-2'))
  check('…and no summary, controls or table', !empty.includes('data-summary') && !empty.includes('role="table"'))
  check('the Essays view has no filled button at all', !filled(main) && !filled(html(E, view({ groupBy: 'kind', filter: 'waiting' }))))
}

// ── Stories ───────────────────────────────────────────────────────────────────
const story = (over: Partial<Story> & { id: string; title: string }): Story => ({ studentId: 'maya', body: 'First line.\nSecond line.', source: 'meeting', status: 'kept', studentCanSee: true, createdAt: '2026-11-01T10:00:00', ...over })
const STORIES: Story[] = [
  story({ id: 's1', title: 'Saturdays at the repair stall', body: 'Learned to solder after three months of sweeping.\nThen the radios.', sourceLabel: 'Sep 14 meeting', meetingId: 'm1' }),
  story({ id: 's2', title: 'The radio in the garage', body: 'Silent for eleven years. Four Saturdays to find a capacitor.', sourceLabel: 'Sep 14 meeting', meetingId: 'm1' }),
  story({ id: 's3', title: 'Fixed the school PA system', body: 'Found the fault the night before graduation.', source: 'profile', sourceLabel: 'Activities list' }),
  story({ id: 's4', title: 'Ran the lost-and-found table', body: 'Every Friday, sorted and labelled.', sourceLabel: 'Nov 30 meeting', meetingId: 'm2', status: 'suggested' }),
  story({ id: 's5', title: 'Translated at the clinic', body: 'Cantonese to English, two afternoons a month.', sourceLabel: 'Nov 30 meeting', meetingId: 'm2', status: 'suggested' }),
]
const USED: StoriesViewProps['usedIn'] = {
  s1: [
    { id: 'ps', name: 'Personal statement' },
    { id: 'community', name: 'A community you belong to' },
    { id: 'why-westmark', name: 'Why Westmark' },
  ],
  s2: [{ id: 'ps', name: 'Personal statement' }],
}
const sview = (over: Partial<StoriesViewProps> = {}): StoriesViewProps => ({ studentFirstName: 'Maya', stories: STORIES, usedIn: USED, filter: 'all', onFilter: none, onOpen: none, onOpenSource: none, onOpenEssay: none, onKeepAll: none, onReview: none, onAdd: none, ...over })
const S = storiesMod.StoriesView
const storyRow = (s: string, id: string) => {
  const found = s.indexOf(`data-story-row="${id}"`)
  if (found < 0) return ''
  const next = s.indexOf('data-story-row=', found + 1)
  return s.slice(s.lastIndexOf('<', found), next < 0 ? s.indexOf('<div class="border-t border-line"></div>', found) : s.lastIndexOf('<', next))
}
{
  const st = html(S, sview())
  check('stories: the suggested line, then the chips and Add a story, then the table', inOrder(st, ['data-suggested', '>All</span>', '>Not used</span>', '>Suggested</span>', 'Add a story', 'role="table" aria-label="Stories"']))
  check('…"2 new stories from the Nov 30 meeting", Keep both, Review', inOrder(words(st.slice(at(st, 'data-suggested'))), ['2 new stories from the Nov 30 meeting', 'Ran the lost-and-found table · Translated at the clinic', 'Keep both', 'Review']))
  check('…the chips carry their counts: All 5, Not used 3, Suggested 2', /All<\/span><span class="nums text-caption text-muted">5</.test(st) && /Not used<\/span><span[^>]*>3</.test(st) && /Suggested<\/span><span[^>]*>2</.test(st))
  check('…the column heads in order', inOrder(st, ['role="columnheader">Story', 'role="columnheader">From', 'role="columnheader">Used in']))
  check('…one 52px row a story, with a hairline', countOf(st, /data-story-row="[^"]+" class="[^"]*\bh-13 border-t border-line/g) === 5)
  const r1 = storyRow(st, 's1')
  check('a row: the title, then its first line', words(r1).startsWith('Saturdays at the repair stall Learned to solder after three months of sweeping.') && !words(r1).includes('Then the radios'))
  check('…the title opens the story, its press area the whole row', /data-row-open="true" class="[^"]*after:absolute after:inset-0[^"]*">Saturdays at the repair stall</.test(r1))
  check('…a meeting is a link', /data-source="true"[^>]*><button type="button" class="relative z-10 text-accent[^"]*">Sep 14 meeting<\/button>/.test(r1))
  check('…Used in: two essays as links, then "+1"', inOrder(r1, ['>Personal statement</button>', ' · ', '>A community you belong to</button>', '+1']) && countOf(r1.slice(at(r1, 'data-used-in')), /<button/g) === 2)
  check('…"+1" says the rest to a screen reader', r1.includes('<span class="sr-only"> more: Why Westmark</span>'))
  const r3 = storyRow(st, 's3')
  check('…a source that is not a meeting is link-coloured text, not a button', /data-source="true" class="[^"]*text-accent"><span>Activities list<\/span>/.test(r3) && /data-source="true" class="[^"]*text-accent"><button/.test(r1))
  check('…"Not used" muted', /data-used-in="true"[^>]*><span class="text-caption text-muted">Not used<\/span>/.test(r3))
  check('…the last column is empty on every row, a suggested one too (the line above and the chip say it)', !words(storyRow(st, 's4')).endsWith('Suggested') && countOf(st, /<span role="cell"><\/span>/g) === 5)
  check('…Keep both is the outlined small button, Review and Add a story the quiet one (32px, 10px each side)', /class="(?=[^"]*control-sm)(?=[^"]*px-2\.5)(?=[^"]*border border-line-strong bg-surface)[^"]*">Keep both</.test(st) && /class="(?=[^"]*control-sm)(?=[^"]*px-2\.5)(?=[^"]*text-accent)(?!(?:[^"]*\s)?bg-surface-2)[^"]*">Review</.test(st) && /class="(?=[^"]*control-sm)(?=[^"]*px-2\.5)(?=[^"]*text-accent)(?!(?:[^"]*\s)?bg-surface-2)[^"]*">Add a story</.test(st))
  check('the stories view has no filled button', !filled(st))

  const three = html(S, sview({ stories: [...STORIES, story({ id: 's6', title: 'Coached the debate novices', source: 'profile', sourceLabel: 'Activities list', status: 'suggested' })] }))
  check('three suggested from two places: "3 new stories" and Keep all 3', words(three).includes('3 new stories Ran the') && words(three).includes('Keep all 3') && !words(three).includes('3 new stories from'))
  const one = html(S, sview({ stories: STORIES.slice(0, 4) }))
  check('one suggested: "1 new story from the Nov 30 meeting" and Keep', words(one).includes('1 new story from the Nov 30 meeting') && /<button[^>]*>Keep<\/button>/.test(one))
  const kept = html(S, sview({ stories: STORIES.slice(0, 3) }))
  check('no suggested stories: no line above the table', !kept.includes('data-suggested'))
  const added = storiesMod.suggestedLine([story({ id: 'x', title: 'x', source: 'student', sourceLabel: 'Added by Maya', status: 'suggested' })])
  check('"Added by Maya" is not written as "from the Added by Maya"', added.from === undefined && added.count === '1 new story')

  check('Not used: the three no essay uses', words(html(S, sview({ filter: 'unused' }))).includes('Fixed the school PA system') && countOf(html(S, sview({ filter: 'unused' })), /data-story-row=/g) === 3)
  check('Suggested: the two suggested', countOf(html(S, sview({ filter: 'suggested' })), /data-story-row=/g) === 2)
  const noneLeft = html(S, sview({ stories: STORIES.slice(0, 2), filter: 'unused' }))
  check('a filter that leaves none: a muted line and a way back to All', /data-filter-empty="true"[^>]*>Every story is used in an essay\. <button[^>]*>Show all</.test(noneLeft))
  const empty = html(S, sview({ stories: [] }))
  check('no stories: "No stories yet" and Add a story', words(empty) === 'No stories yet Add a story' && !filled(empty))
}

// ── New essay ─────────────────────────────────────────────────────────────────
{
  const COLLEGES = [
    { id: 'halden', name: 'Halden University' },
    { id: 'northfield', name: 'Northfield College' },
    { id: 'lakeshore', name: 'Lakeshore University' },
  ]
  const dprops = (over: Partial<NewEssayDialogProps> = {}): NewEssayDialogProps => ({ studentFirstName: 'Maya', colleges: COLLEGES, startFrom: () => undefined, onClose: none, onCreate: none, ...over })
  const D = dialogMod.NewEssayDialog
  const d = html(D, dprops())
  check('the dialog is titled "New essay"', /<h2[^>]*>New essay<\/h2>/.test(d))
  check('its fields in order: name, college, prompt kind, prompt, limit, deadline', inOrder(d, ['>Name</span>', 'name="name"', '>College</span>', 'name="college"', '>Prompt kind</span>', 'name="kind"', '>Prompt</span>', '<textarea name="prompt"', '>Limit</label>', 'name="limit"', 'aria-label="Limit in"', '>Deadline</span>', 'name="deadline"']) && /<input id="[^"]+" type="number"/.test(d) && /<input type="date"[^>]*name="deadline"/.test(d))
  check('the name has the focus first and is required', /data-autofocus="true" required="" class="[^"]*" name="name"/.test(d))
  check('the college: first "No college (Common App and the like)", then the list', inOrder(d, ['<option value="" selected="">No college (Common App and the like)</option>', '>Halden University</option>', '>Northfield College</option>', '>Lakeshore University</option>']))
  const kinds = [...d.slice(at(d, 'name="kind"'), at(d, '</select>', ) < at(d, 'name="kind"') ? undefined : d.indexOf('</select>', at(d, 'name="kind"'))).matchAll(/<option value="(\w+)"[^>]*>([^<]+)<\/option>/g)].map((m) => `${m[1]}=${m[2]}`)
  check('the ten prompt kinds, in order, with their words', kinds.join(',') === 'personal_statement=Personal statement,why_college=Why this college,why_major=Why this major,community=Community,activity=Activity,challenge=Challenge,intellectual_interest=Intellectual interest,background=Background,short_answer=Short answer,other=Other', kinds.join(','))
  check('the limit unit: words | characters, words first', inOrder(d, ['aria-label="Limit in"', '>words</button>', '>characters</button>']) && /aria-checked="true"[^>]*>words</.test(d))
  check('no checkbox when no essay of the kind has text', !d.includes('type="checkbox"') && !d.includes('Start from'))
  check('footer: Cancel, then the one filled button Create essay', inOrder(d, ['data-modal-footer', '>Cancel</button>', 'Create essay']) && countOf(d, /bg-primary /g) === 1 && /type="submit"[^>]*class="[^"]*bg-primary[^"]*">Create essay/.test(d))
  check('opened from a student: it does not ask for the student', !d.includes('name="student"'))
  const STUDENTS = [
    { id: 'maya', name: 'Maya Chen' },
    { id: 'leo', name: 'Leo Tanaka' },
  ]
  const asking = html(D, dprops({ students: STUDENTS, colleges: [] }))
  check('opened from the sidebar’s Essays: the student is asked first, before the name', inOrder(asking, ['>Student</span>', 'name="student"', '<option value="" selected="">Choose a student</option>', '>Maya Chen</option>', '>Leo Tanaka</option>', '>Name</span>', 'name="name"']))
  check('…the student has the focus first, and the name does not', /<select[^>]*data-autofocus="true"[^>]*name="student"/.test(asking) && !/<input[^>]*data-autofocus[^>]*name="name"/.test(asking))
  const chose = html(D, dprops({ students: STUDENTS, studentId: 'leo' }))
  check('…a chosen student is selected, with that student’s colleges', chose.includes('<option value="leo" selected="">Leo Tanaka</option>') && chose.includes('>Halden University</option>'))
  const pre = html(D, dprops({ collegeId: 'northfield' }))
  check('opened from "No essays yet for": the college is filled in', pre.includes('<option value="northfield" selected="">Northfield College</option>'))
  const asked: string[] = []
  const offer = html(D, dprops({ startFrom: (kind) => (asked.push(kind), kind === 'personal_statement' ? { id: 'ps', name: 'Why Halden' } : undefined) }))
  check('the checkbox appears when startFrom answers, for the kind chosen', asked.includes('personal_statement') && offer.includes('type="checkbox"') && words(offer).includes('Start from Why Halden’s current draft'))
  check('…unticked by default', !/type="checkbox" checked=""/.test(offer))
  check('…after the deadline, before the footer', inOrder(offer, ['name="deadline"', 'type="checkbox"', 'data-modal-footer']))
  check('the possessive after an s', dialogMod.possessive('Why Lakeshore Arts') === 'Why Lakeshore Arts’' && dialogMod.possessive('Why Halden') === 'Why Halden’s')
  const busy = html(D, dprops({ busy: true, problem: 'The essay could not be made. Try again.' }))
  check('busy: Create essay says so and cannot be pressed twice', /aria-disabled="true" aria-busy="true"[^>]*>.*Create essay/.test(busy))
  check('the problem is an alert', /role="alert" class="text-caption text-bad">The essay could not be made\. Try again\.<\/div>/.test(busy))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} essay list checks passed.` : `\n${failed} of ${count} essay list checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
