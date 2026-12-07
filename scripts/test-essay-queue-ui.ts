// Offline checks of `Essays` in the sidebar, the Essays home
// (components/essays/workspace/EssayHomeView.tsx): the heading line, the band
// `Start a new essay` and what each card opens, the one row of controls in
// order (the five status parts with their counts and pressed state, the three
// menus, `Clear`, `Sort`, `List | Grid`), the five columns, rows that hold no
// button but `⋮`, no chip and no word count, the default order and its three
// group lines, each sort, the grid, the row menu's six items, each filter and
// two together, both empty states, loading and problem, the stacked row under
// 40rem, and that the word "Nudge" is nowhere a person reads. The view is
// rendered to markup with react-dom/server and the markup is read; the rows
// come from src/lib/essayHome.ts. No keys, no network. Only invented people.

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { EssayHomeViewProps } from '../src/components/essays/workspace/contract'
import { essayHome, type HomeFilters, type HomeRow, type HomeSort } from '../src/lib/essayHome'
import { essayQueue } from '../src/lib/essayQueue'
import type { EssayFacts, EssayVersionFact } from '../shared/essayWorkspace'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !detail ? '' : `  (${detail})`}`)
}

// ui.tsx reaches the store, which reads the build's settings (import.meta.env), which only Vite supplies:
// the component is loaded through Vite's own loader, with no server listening and nothing fetched.
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const mod = (await vite.ssrLoadModule('/src/components/essays/workspace/EssayHomeView.tsx')) as typeof import('../src/components/essays/workspace/EssayHomeView')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** The markup as the words a person reads, one space between pieces. Hidden descriptions are not read on screen. */
const words = (s: string) =>
  s
    .replace(/<span class="sr-only">.*?<\/span>/g, ' ')
    .replace(/<span id="[^"]*" hidden="">.*?<\/span>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()

// ── The essays: invented, three students' worth ──────────────────────────────
const TODAY = '2026-12-05'
const NOW = '2026-12-05T10:00:00'
const time = (day: string, hhmm = '10:00') => `${day}T${hhmm}:00`
let n = 0
const v = (day: string, o: Partial<EssayVersionFact> = {}): EssayVersionFact => ({ id: `v${++n}`, createdAt: time(day), authorKind: 'counselor', count: 300, added: 20, cut: 5, ...o })
const essay = (o: Partial<EssayFacts> & { id: string; studentId: string; studentName: string }): EssayFacts => ({ studentFirstName: o.studentName.split(' ')[0], name: 'Personal statement', limit: { unit: 'words', max: 650 }, count: 0, hasPlan: false, versions: [], shared: true, ...o })
const maya = { studentId: 'maya', studentName: 'Maya Chen' }
const leo = { studentId: 'leo', studentName: 'Leo Tanaka' }
const ana = { studentId: 'ana', studentName: 'Ana Ortiz' }
const seen = v('2026-11-20')
const ESSAYS: EssayFacts[] = [
  essay({ id: 'maya-ps', ...maya, count: 612, deadline: '2026-12-12', versions: [seen, v('2026-12-05', { createdAt: time('2026-12-05', '08:00'), authorKind: 'student', added: 84, cut: 0 })], seenAt: time('2026-11-21'), seenVersionId: seen.id }),
  essay({ id: 'leo-halden', ...leo, name: 'Why Halden', forName: 'Halden University', count: 200, deadline: '2027-02-25', versions: [v('2026-12-02')], seenAt: NOW, question: { body: 'Is it okay that my ending is a question?', at: time('2026-12-04') } }),
  essay({ id: 'ana-activity', ...ana, name: 'Activity essay', forName: 'Marlow College', count: 140, versions: [v('2026-11-20')], seenAt: NOW }),
  essay({ id: 'leo-community', ...leo, name: 'Community essay', forName: 'Marlow College', count: 100, deadline: '2027-01-07', versions: [v('2026-12-03')], seenAt: NOW, step: { what: 'Read it aloud', whose: 'student', done: false } }),
  essay({ id: 'ana-brainstorm', ...ana, name: 'Roommate letter', forName: 'Stoneleigh College' }),
  essay({ id: 'ana-final', ...ana, name: 'Early statement', count: 600, status: 'final', versions: [v('2026-11-01', { id: 'fv' })], seenAt: NOW, seenVersionId: 'fv' }),
]
const QUEUE = essayQueue(ESSAYS, TODAY, NOW)
const homeOf = (filters: HomeFilters = {}, sort: HomeSort = 'edit', essays = ESSAYS) => essayHome(essays, essays === ESSAYS ? QUEUE : essayQueue(essays, TODAY, NOW), filters, sort, TODAY, NOW)
const STARTS = [
  { id: 'tpl-ps', name: 'Personal statement' },
  { id: 'tpl-why', name: 'Why this college' },
]
const props = (over: Partial<EssayHomeViewProps> = {}): EssayHomeViewProps => ({
  home: homeOf(over.filters ?? {}, over.sort ?? 'edit'),
  filters: {},
  sort: 'edit',
  view: 'list',
  starts: STARTS,
  onSearch: none,
  onStatus: none,
  onStudent: none,
  onCollege: none,
  onDue: none,
  onClear: none,
  onSort: none,
  onView: none,
  onOpen: none,
  onNewEssay: none,
  onStart: none,
  onNewTemplate: none,
  onOpenPlan: none,
  onGoToStudent: none,
  onRename: none,
  onSaveTemplate: none,
  onRemind: none,
  ...over,
})
const V = mod.EssayHomeView
const main = html(V, props())

/** One row's markup. */
function rowOf(s: string, id: string): string {
  const found = s.indexOf(`data-home-row="${id}"`)
  if (found < 0) return ''
  return s.slice(s.lastIndexOf('<', found), s.indexOf('</li>', found))
}
const rows = (s: string) => [...s.matchAll(/data-home-row="([^"]+)"/g)].map((m) => m[1])
/** From the tag that holds `from` to the tag that holds `to`. */
const slice = (s: string, from: string, to?: string) => s.slice(s.lastIndexOf('<', at(s, from)), to ? s.lastIndexOf('<', at(s, to)) : undefined)
const groupLines = (s: string) => [...s.matchAll(/<h2 class="[^"]*">([^<]+)<\/h2>/g)].map((m) => m[1]).join()

// ── The heading line ──────────────────────────────────────────────────────────
{
  const top = slice(main, 'data-home-top', 'data-home-band')
  check('the top line: `Essays`, the search, then `New essay`, in that order', inOrder(top, ['<h1 class="text-section">Essays</h1>', 'data-home-search', '>New essay</button>']))
  check('…the search is wide and rounded, with its placeholder', /data-home-search="true" class="[^"]*rounded-full[^"]*" type="search" placeholder="Search essays, students and colleges"/.test(top) && /class="relative mx-auto block [^"]*max-w-160 flex-1"/.test(top))
  check('…`New essay` is the page’s one filled button', /data-home-new="true"[^>]*class="[^"]*bg-primary/.test(top) && countOf(main, /(?<![\w:-])bg-primary(?![\w-])/g) === 1)
  check('…and nothing else on the line: one heading, one field, one button', countOf(top, /<button/g) === 1 && countOf(top, /<input/g) === 1 && countOf(top, /<h1/g) === 1)
  check('…clear of New and Search at the top right of a phone', /data-home-top="true" class="[^"]*max-lg:pr-24/.test(top))
  check('without a student to make one for: no `New essay`', !html(V, props({ onNewEssay: undefined })).includes('New essay'))
}

// ── Start a new essay ─────────────────────────────────────────────────────────
{
  const band = slice(main, 'data-home-band', 'data-home-controls')
  const cards = [...band.matchAll(/data-home-start="([^"]+)"/g)].map((m) => m[1])
  check('the band has one caption, `Start a new essay`', countOf(band, /<p /g) === 1 && band.includes('<p class="text-caption text-muted">Start a new essay</p>'))
  check('…`Blank essay` first, the templates, then the dashed `New template` last', cards.join() === 'blank,tpl-ps,tpl-why,new-template', cards.join())
  check('…a name under each card, and nothing else', words(band) === 'Start a new essay Blank essay Personal statement Why this college New template', words(band))
  check('…small page cards, 96px wide, on the paper colours', countOf(band, /class="group flex w-24 shrink-0 flex-col/g) === 4 && countOf(band, /border-paper-edge bg-paper/g) === 4)
  check('…the last card is dashed', /data-home-start="new-template"[^>]*><span class="[^"]*border-dashed/.test(band) && countOf(band, /border-dashed/g) === 1)
  check('…the row scrolls sideways on a narrow screen', band.includes('flex gap-4 overflow-x-auto'))
  check('a firm with no essay template sees `Blank essay` and `New template` only', [...html(V, props({ starts: [] })).matchAll(/data-home-start="([^"]+)"/g)].map((m) => m[1]).join() === 'blank,new-template')
  check('`All templates` is a ninth card only when the page gives it', !main.includes('All templates') && inOrder(html(V, props({ onAllTemplates: none })), ['data-home-start="tpl-why"', '>All templates<', 'data-home-start="new-template"']))
  const calls: string[] = []
  const pressed = html(V, props({ onNewEssay: () => void calls.push('blank'), onStart: (id) => void calls.push(id), onNewTemplate: () => void calls.push('template') }))
  check('rendering the band presses nothing', calls.length === 0 && pressed.includes('data-home-band'))
}

// ── The row of controls ───────────────────────────────────────────────────────
{
  const bar = slice(main, 'data-home-controls', 'data-home-list')
  check('one row, in order: Status, Student, College, Due, then Sort and View at the right', inOrder(bar, ['aria-label="Status"', 'data-home-menu="student"', 'data-home-menu="college"', 'data-home-menu="due"', 'ml-auto', 'data-home-menu="sort"', 'aria-label="View"']))
  check('…wrapping only when it must', /data-home-controls="true" class="flex flex-wrap items-center gap-2"/.test(bar))
  const parts = [...slice(bar, 'aria-label="Status"', 'data-home-menu="student"').matchAll(/role="radio"[^>]*aria-checked="(true|false)"[^>]*>([^<]+)</g)].map((m) => `${m[2]}${m[1] === 'true' ? '*' : ''}`)
  check('the status has five parts; the middle three show their count when above zero; All is pressed', parts.join(' | ') === 'All* | To read 1 | To answer 1 | Follow up 1 | Finished', parts.join(' | '))
  check('…pressing Finished presses it', /aria-checked="true"[^>]*>Finished</.test(html(V, props({ filters: { status: 'final' } }))))
  check('…a count of zero shows the word alone', /role="radio"[^>]*>To answer</.test(html(V, props({ filters: { student: 'maya' } }))))
  check('…32px (`control-sm`): the three menus and Sort', countOf(bar, /data-home-menu="\w+"[^>]*class="[^"]*control-sm/g) === 4)
  check('an unset menu shows its one word', /<span class="truncate">Student<\/span>/.test(bar) && !bar.includes('data-set'))
  const set = html(V, props({ filters: { student: 'leo', college: 'none', due: 'past' } }))
  check('a set menu shows its value and the accent-soft fill', /data-home-menu="student" data-set="true"[^>]*aria-label="Student: Leo Tanaka" class="[^"]*border-accent bg-accent-soft[^"]*"><span class="truncate">Leo Tanaka</.test(set) && /<span class="truncate">No college</.test(set) && /<span class="truncate">Past due</.test(set))
  check('`Clear` only when the search, the status or a menu is set', !main.includes('data-home-clear') && html(V, props({ filters: { q: 'hal' } })).includes('>Clear</button>') && html(V, props({ filters: { status: 'read' } })).includes('data-home-clear') && set.includes('data-home-clear'))
  const source = (await import('node:fs')).readFileSync(new URL('../src/components/essays/workspace/EssayHomeView.tsx', import.meta.url), 'utf8')
  check('each menu’s first, unsetting line is its bare word, as the prototype’s first option: Student, College, Due', /label: 'Student', current: !filters\.student/.test(source) && /label: 'College', current: !filters\.college/.test(source) && /label: 'Due', current: !filters\.due/.test(source) && !/All students|All colleges|Any time/.test(source))
  check('Sort names its order; List | Grid is a two-part switch', /data-home-menu="sort"[^>]*>Sort: Last edit/.test(bar) && /aria-label="View"[\s\S]*aria-checked="true"[^>]*>List<[\s\S]*aria-checked="false"[^>]*>Grid</.test(bar))
}

// ── The list: five columns and the menu ───────────────────────────────────────
{
  const heads = [...slice(main, 'data-home-heads', 'data-home-group').matchAll(/<span>([^<]*)<\/span>|<span><\/span>/g)].map((m) => m[1] ?? '')
  check('the heads: Essay, Student, Status, Due, Last edit and the menu’s column, plain', heads.join('|') === 'Essay|Student|Status|Due|Last edit|', heads.join('|'))
  check('…not drawn under 40rem of list', /data-home-heads="true" aria-hidden="true" class="[^"]*hidden h-8[^"]*@min-\[40rem\]:grid/.test(main))
  check('Last edit is the default, newest first, under Today, Previous 7 days and Earlier', groupLines(main) === 'Today,Previous 7 days,Earlier' && rows(main).join() === 'maya-ps,leo-community,leo-halden,ana-activity,ana-brainstorm', `${groupLines(main)} / ${rows(main).join()}`)
  const r = rowOf(main, 'maya-ps')
  check('a row: the name, the student, the status, the due date, the last edit', words(r) === 'Personal statement MC Maya Chen To read Dec 12 Today', words(r))
  check('…52px, with the queue’s hover and the row’s hairline', /data-home-row="maya-ps" data-open="draft" class="[^"]*relative isolate hover:bg-surface-2 focus-within:bg-surface-2 min-h-13 [^"]*@min-\[40rem\]:h-13 border-b border-line"/.test(r))
  check('…the name is the row’s button and its press area the whole row', /data-row-open="true" aria-label="Maya Chen, Personal statement"[^>]*class="text-label [^"]*after:absolute after:inset-0/.test(r))
  check('…the college under the name in the caption style, when there is one', /<span class="text-caption block truncate text-muted">Halden University<\/span>/.test(rowOf(main, 'leo-halden')) && !/text-caption block truncate text-muted/.test(r))
  check('…the student: the small initials circle and the full name', /data-portrait="true"[^>]*style="width:24px;height:24px[^"]*">MC<\/span><span class="text-caption truncate text-ink">Maya Chen<\/span>/.test(r))
  check('a waiting essay: an amber dot and the status in medium weight; the queue’s line is the title and the row’s description, not printed', /data-status="read" title="New draft today · 84 words changed" class="text-caption [^"]*font-medium text-heading"><span aria-hidden="true" class="size-2 shrink-0 rounded-full bg-warn"><\/span>To read<span id="[^"]+" hidden="">New draft today · 84 words changed<\/span>/.test(r) && /aria-describedby="[^"]+"/.test(r) && !words(r).includes('84 words'), r)
  check('…To answer and Follow up likewise', words(rowOf(main, 'leo-halden')).includes('To answer') && words(rowOf(main, 'ana-activity')).includes('Follow up'))
  check('another essay: its stage label in muted text', /data-status="stage" class="text-caption truncate text-muted">Drafting</.test(rowOf(main, 'leo-community')) && /data-status="stage"[^>]*>Not started</.test(rowOf(main, 'ana-brainstorm')))
  check('due: within SOON_DAYS in the warn colour; further off plain; a dash when none', /data-due="true" class="nums text-caption whitespace-nowrap text-warn">Dec 12</.test(r) && /text-ink">Feb 25</.test(rowOf(main, 'leo-halden')) && /data-due="true"[^>]*>—</.test(rowOf(main, 'ana-activity')))
  check('last edit: editWhen’s words; a dash with no text yet', /data-edit="true"[^>]*>3 days ago</.test(rowOf(main, 'leo-halden')) && /data-edit="true"[^>]*>—</.test(rowOf(main, 'ana-brainstorm')))
  check('every row holds one button besides its own press: `⋮`', rows(main).every((id) => countOf(rowOf(main, id), /<button/g) === 2 && countOf(rowOf(main, id), /data-row-more="true"/g) === 1))
  check('…named for its essay, above the row’s press, opening a menu', /aria-label="More for Personal statement"/.test(r) && /data-row-more="true"/.test(r) && /aria-haspopup="menu"/.test(r) && /relative z-10/.test(r))
  const bare = (id: string) => rowOf(main, id).replace(/title="[^"]*"/g, '').replace(/<span id="[^"]*" hidden="">.*?<\/span>/g, '')
  const chip = rows(main).find((id) => /bg-accent-soft|\/ 650|\bwords?\b|rounded-full(?! bg-warn)/.test(bare(id)))
  check('no chip, no pill and no word count in any row', chip === undefined, chip && bare(chip))
  check('the only colour in a row is the amber dot or a warn date', rows(main).every((id) => !/text-(good|bad|accent)\b|bg-(good|bad|accent)\b/.test(rowOf(main, id))) && countOf(r, /bg-warn|text-warn/g) === 2)
  check('at most two lines of text a row at laptop width: the name and its college', rows(main).every((id) => countOf(rowOf(main, id), /text-caption block truncate/g) <= 1))
  check('a press opens it where its status points: To answer on Chat, Follow up on the Plan tab, else the draft', /data-home-row="leo-halden" data-open="chat"/.test(main) && /data-home-row="ana-activity" data-open="plan"/.test(main) && /data-home-row="maya-ps" data-open="draft"/.test(main) && /data-home-row="leo-community" data-open="draft"/.test(main))
}

// ── Each sort ─────────────────────────────────────────────────────────────────
{
  const by = (sort: HomeSort) => html(V, props({ sort }))
  check('Student groups the rows under each student’s name', groupLines(by('student')) === 'Ana Ortiz,Leo Tanaka,Maya Chen' && rows(by('student')).join() === 'ana-activity,ana-brainstorm,leo-community,leo-halden,maya-ps', rows(by('student')).join())
  check('Due date is a flat list, soonest first, none last', groupLines(by('due')) === '' && rows(by('due')).join() === 'maya-ps,leo-community,leo-halden,ana-activity,ana-brainstorm', rows(by('due')).join())
  check('Essay name is a flat list by name', groupLines(by('name')) === '' && rows(by('name')).join() === 'ana-activity,leo-community,maya-ps,ana-brainstorm,leo-halden', rows(by('name')).join())
  check('the Sort button says the order in force', /Sort: Due date/.test(by('due')) && /Sort: Student/.test(by('student')) && /Sort: Essay name/.test(by('name')))
}

// ── Filters, alone and together; the status parts ─────────────────────────────
{
  const with_ = (filters: HomeFilters) => rows(html(V, props({ filters })))
  check('To read, To answer, Follow up and Finished each narrow the list; All restores it', with_({ status: 'read' }).join() === 'maya-ps' && with_({ status: 'answer' }).join() === 'leo-halden' && with_({ status: 'follow' }).join() === 'ana-activity' && with_({ status: 'final' }).join() === 'ana-final' && with_({ status: 'all' }).length === 5)
  check('the search narrows by essay, student or college', with_({ q: 'marlow' }).join() === 'leo-community,ana-activity' && with_({ q: 'Maya' }).join() === 'maya-ps')
  check('each menu alone', with_({ student: 'leo' }).length === 2 && with_({ college: 'Halden University' }).join() === 'leo-halden' && with_({ due: 'none' }).join() === 'ana-activity,ana-brainstorm')
  check('two together', with_({ student: 'ana', college: 'Stoneleigh College' }).join() === 'ana-brainstorm' && with_({ status: 'follow', student: 'leo' }).length === 0)
  check('`Showing 2 of 6 essays` when a filter hides some, in the caption style', /<p data-home-showing="true" class="text-caption mt-3 text-muted">Showing 2 of 6 essays<\/p>/.test(html(V, props({ filters: { student: 'leo' } }))))
}

// ── The grid ──────────────────────────────────────────────────────────────────
{
  const grid = html(V, props({ view: 'grid' }))
  const cards = [...grid.matchAll(/data-home-card="([^"]+)"/g)].map((m) => m[1])
  check('Grid: one card an essay, in the same order', cards.join() === rows(main).join(), cards.join())
  check('…no list heads and no rows', !grid.includes('data-home-heads') && !grid.includes('data-home-row'))
  const card = slice(grid, 'data-home-card="maya-ps"', 'data-home-card="leo-community"')
  check('…a page-shaped preview, then the name with the amber dot, then one caption line', words(card) === 'Personal statement Maya Chen · Today' && /h-50/.test(card) && /size-2 shrink-0 rounded-full bg-warn/.test(card), words(card))
  check('…ruled lines for a draft (the list read carries no text), `No draft yet` without one', /bg-thread/.test(card) && words(slice(grid, 'data-home-card="ana-brainstorm"')).startsWith('No draft yet Roommate letter Ana Ortiz'))
  check('…no dot on an essay that waits on nobody', !/bg-warn/.test(slice(grid, 'data-home-card="leo-community"', 'data-home-card="leo-halden"')))
}

// ── The row menu ──────────────────────────────────────────────────────────────
{
  const row = homeOf().rows[0]
  const calls: string[] = []
  const on = { onOpen: (r: HomeRow, tab?: string) => void calls.push(`open:${r.essayId}${tab ? `:${tab}` : ''}`), onOpenPlan: (r: HomeRow) => void calls.push(`plan:${r.essayId}`), onGoToStudent: (r: HomeRow) => void calls.push(`student:${r.studentId}`), onRename: (r: HomeRow) => void calls.push(`rename:${r.essayId}`), onSaveTemplate: (r: HomeRow) => void calls.push(`template:${r.essayId}`), onRemind: (r: HomeRow) => void calls.push(`remind:${r.essayId}`) }
  const items = mod.rowMenuItems(row, on)
  check('`⋮` has six items in this order', items.map((i) => i.label).join(' | ') === 'Open | Open the plan | Go to the student | Rename | Save as template | Draft a reminder', items.map((i) => i.label).join(' | '))
  for (const i of items) i.onChoose?.()
  check('…each calls its own action', calls.join(' ') === 'open:maya-ps plan:maya-ps student:maya rename:maya-ps template:maya-ps remind:maya-ps', calls.join(' '))
  check('…`Save as template` only when the page gives it', mod.rowMenuItems(row, { ...on, onSaveTemplate: undefined }).length === 5)
  check('rendering calls nothing', (() => {
    const before = calls.length
    html(V, props({ ...on }))
    return calls.length === before
  })())
}

// ── Empty, loading and problem ────────────────────────────────────────────────
{
  const empty = html(V, props({ home: homeOf({}, 'edit', []) }))
  check('no essays at all: `No essays yet.` with `New essay`, and no controls or list', /data-home-empty="true"[^>]*><p class="text-body text-muted">No essays yet\.<\/p><button[^>]*>New essay<\/button>/.test(empty) && !empty.includes('data-home-controls') && !empty.includes('data-home-list'))
  check('…the band stays, to start one', empty.includes('data-home-band'))
  const nothing = html(V, props({ filters: { q: 'nobody' } }))
  check('nothing passing: `No essays match.` with `Clear`', /data-home-none="true"[^>]*><p class="text-body text-muted">No essays match\.<\/p><button[^>]*>Clear<\/button>/.test(nothing) && !nothing.includes('data-home-row') && !nothing.includes('data-home-showing'))
  const loading = html(V, props({ loading: true }))
  check('loading: the heading line, then a status shaped like the rows', /data-home-loading="true"/.test(loading) && countOf(loading, /class="flex h-13 items-center gap-4 border-b border-line"/g) === 3 && !loading.includes('data-home-row') && loading.includes('>Essays</h1>'))
  const problem = html(V, props({ problem: 'The essays could not be read.', onRetry: none }))
  check('a problem: one line as an alert, with Try again', /role="alert" data-home-problem="true"[^>]*><p class="text-caption text-bad">The essays could not be read\.<\/p><button[^>]*>Try again<\/button>/.test(problem) && !problem.includes('data-home-row'))
  check('…a problem wins over loading', html(V, props({ problem: 'x', loading: true })).includes('data-home-problem') && !html(V, props({ problem: 'x', loading: true })).includes('data-home-loading'))
}

// ── A phone: the stacked row ──────────────────────────────────────────────────
{
  const r = rowOf(main, 'maya-ps')
  check('under 40rem the row is two columns: the stack on the left, `⋮` on the right', mod.HOME_COLUMNS.startsWith('grid grid-cols-[minmax(0,1fr)_auto] @min-[40rem]:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_9rem_6rem_7.5rem_2rem]'))
  check('…the student on the second line, the status and due date together on the third', r.includes(`data-student="true" class="flex min-w-0 items-center gap-2 ${mod.HOME_NARROW.student}"`) && r.includes(`data-status-due="true" class="${mod.HOME_NARROW.status}"`) && mod.HOME_NARROW.status.includes('@min-[40rem]:contents') && mod.HOME_NARROW.status.includes('row-start-3'))
  check('…last edit is left out and `⋮` spans the three lines', r.includes(`class="text-caption truncate text-muted ${mod.HOME_NARROW.edit}"`) && mod.HOME_NARROW.more.includes('row-span-3'))
  check('…the list is a size container', main.includes('class="@container min-w-0"'))
  check('…the status control scrolls sideways rather than break its words', main.includes('max-w-full overflow-x-auto whitespace-nowrap'))
}

// ── Words, and sizes under a finger ───────────────────────────────────────────
{
  const all = [main, html(V, props({ view: 'grid' })), html(V, props({ sort: 'student' })), html(V, props({ filters: { status: 'final' } })), html(V, props({ home: homeOf({}, 'edit', []) })), html(V, props({ problem: 'x', onRetry: none }))].join('')
  check('the word "Nudge" is nowhere a person reads', !/nudge/i.test(words(all)) && !/title="[^"]*nudge/i.test(all))
  check('…nor `Read` or `Answer` as group names: the statuses are `To read`, `To answer`, `Follow up`', !/<h2[^>]*>(Read|Answer|Nudge)</.test(all))
  check('no "her" or "his": the names in the data', !/\b(her|his)\b/i.test(words(all)))
  const buttons = [...all.matchAll(/<button [^>]*class="([^"]*)"/g)].map((m) => m[1])
  const big = (c: string) => /\bcontrol-sm\b/.test(c) || (/pointer-coarse:min-h-11/.test(c) && /pointer-coarse:min-w-11/.test(c)) || /after:absolute after:inset-0/.test(c) || /\bgroup flex w-(24|full)\b/.test(c)
  check('every button is `sm` (44px under a finger), presses through its row, or is a card', buttons.length > 0 && buttons.every(big), buttons.filter((c) => !big(c)).join(' / '))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} essays home checks passed.` : `\n${failed} of ${count} essays home checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
