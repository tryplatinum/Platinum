// Offline checks of screen C, the counselor's essay queue: the heading and its
// caption, the three groups in order with their 32px heads, the 52px rows and
// their lines, one `sm` button a row with the right word, no filled button,
// the 240px deadlines column, the empty line, loading and problem, and sizes
// under a finger. The view is rendered to markup with react-dom/server and the
// markup is read. No keys, no network. Only invented people and schools.

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { QueueViewProps } from '../src/components/essays/workspace/QueueView'
import type { EssayQueue } from '../src/lib/essayQueue'
import type { QueueItem } from '../shared/essayWorkspace'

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
const mod = (await vite.ssrLoadModule('/src/components/essays/workspace/QueueView.tsx')) as typeof import('../src/components/essays/workspace/QueueView')

const html = <P extends object>(c: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(c, props))
const none = () => undefined
const at = (s: string, needle: string) => s.indexOf(needle)
const inOrder = (s: string, needles: string[]) => needles.every((n, i) => at(s, n) >= 0 && (i === 0 || at(s, needles[i - 1]) < at(s, n)))
const countOf = (s: string, re: RegExp) => (s.match(re) ?? []).length
/** The markup as the words a person reads, one space between pieces. */
const words = (s: string) => s.replace(/<span class="sr-only">.*?<\/span>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
/** A filled button somewhere in the markup. */
const filled = (s: string) => s.includes('bg-primary')

// ── The queue: the reference's six essays ─────────────────────────────────────
const item = (group: QueueItem['group'], studentName: string, essayName: string, line: string, action: QueueItem['action'], when?: string, whenLate?: boolean): QueueItem => {
  const out: QueueItem = { group, essayId: `${studentName.split(' ')[0].toLowerCase()}-${essayName.split(' ').filter((w) => w.length > 2).at(-1)?.toLowerCase()}`, studentId: studentName.split(' ')[0].toLowerCase(), studentName, essayName, line, action }
  if (when !== undefined) out.when = when
  if (whenLate !== undefined) out.whenLate = whenLate
  return out
}
const QUEUE: EssayQueue = {
  read: [
    item('read', 'Maya Chen', 'Why Halden', 'New draft last night · 84 words changed', 'read', 'due Jan 5'),
    item('read', 'Leo Tanaka', 'Personal statement', 'First full draft · 52 words over the limit', 'read', 'due Jan 1'),
    item('read', 'Priya Raman', 'An intellectual interest', 'Went through your review · 8 of 8 handled', 'read', 'due Jan 10'),
  ],
  answer: [item('answer', 'Kevin Zhang', 'Personal statement', '“Should I cut the paragraph about my brother?”', 'reply', 'asked 2 days ago', true)],
  nudge: [
    item('nudge', 'Maya Chen', 'A community you belong to', 'No edits in 9 days · step overdue', 'remind', 'due Jan 10', true),
    item('nudge', 'Sofia Marin', 'Why this major', 'No next step since Nov 28', 'set_step', 'due Jan 5', false),
  ],
  heading: '6 need you today. 35 other essays are moving and are not shown.',
  deadlines: [
    { date: '2026-12-15', label: 'Dec 15', essays: 1, students: 1, soon: true },
    { date: '2027-01-01', label: 'Jan 1', essays: 12, students: 12, soon: false },
    { date: '2027-01-05', label: 'Jan 5', essays: 17, students: 9, soon: false },
    { date: '2027-01-10', label: 'Jan 10', essays: 11, students: 6, soon: false },
  ],
}
const props = (over: Partial<QueueViewProps> = {}): QueueViewProps => ({ queue: QUEUE, onOpen: none, onRemind: none, onSetStep: none, ...over })
const Q = mod.QueueView
const main = html(Q, props())

/** One row's markup, from its start to the next row or group. */
function rowOf(s: string, id: string): string {
  const found = s.indexOf(`data-queue-row="${id}"`)
  if (found < 0) return ''
  const start = s.lastIndexOf('<', found)
  const end = s.indexOf('</li>', found)
  return s.slice(start, end)
}
const rows = (s: string) => [...s.matchAll(/data-queue-row="([^"]+)"/g)].map((m) => m[1])
const list = main.slice(0, at(main, 'data-deadlines'))

// ── The heading ───────────────────────────────────────────────────────────────
{
  check('the view heading is "Essays", 15/22 semibold (text-row)', /<h1 class="text-row">Essays<\/h1>/.test(main))
  check('…then the caption "6 need you today. 35 other essays are moving and are not shown."', /data-queue-heading="true" class="text-caption mt-1 text-muted">6 need you today\. 35 other essays are moving and are not shown\.<\/p>/.test(main))
  check('…not marked empty when anything waits', !main.includes('data-queue-empty'))
  check('the page is the reference’s 1040px wide at most', /data-queue-view="true" class="[^"]*\bmax-w-260\b/.test(main))
}

// ── The groups ────────────────────────────────────────────────────────────────
{
  check('three groups in order: Read, Answer, Nudge', inOrder(main, ['data-queue-group="read"', 'data-queue-group="answer"', 'data-queue-group="nudge"']) && countOf(main, /data-queue-group=/g) === 3)
  const heads = [...list.matchAll(/data-group-head="true"[^>]*>(.*?)<\/div>/g)].map((m) => words(m[1]))
  check('…each head its name and count: Read 3, Answer 1, Nudge 2', heads.join(' | ') === 'Read 3 | Answer 1 | Nudge 2', heads.join(' | '))
  check('…group heads are 32px, 12px below what is above', countOf(list, /data-group-head="true" class="mt-3 flex h-8 items-center justify-between"/g) === 3)
  check('…a group’s name is a heading in text-row, its count a muted caption', countOf(list, /<h2 id="queue-head-(read|answer|nudge)" class="text-row">(Read|Answer|Nudge)<\/h2><span class="nums text-caption text-muted">\d<\/span>/g) === 3)
  check('…each group is a section named by its head', countOf(main, /<section data-queue-group="(\w+)" aria-labelledby="queue-head-\1">/g) === 3)
  check('rows in the order given: three to read, one to answer, two to nudge', rows(main).join(',') === 'maya-halden,leo-statement,priya-interest,kevin-statement,maya-belong,sofia-major', rows(main).join(','))
  check('…a hairline closes the list', list.includes('<div class="border-t border-line"></div>'))
  const noAnswer = html(Q, props({ queue: { ...QUEUE, answer: [] } }))
  check('a group with nothing in it is left out', !noAnswer.includes('data-queue-group="answer"') && inOrder(noAnswer, ['data-queue-group="read"', 'data-queue-group="nudge"']))
}

// ── The rows ──────────────────────────────────────────────────────────────────
{
  check('rows are 52px with a hairline, on the reference’s four columns where the list is 576px or wider', countOf(main, /data-queue-row="[^"]+" data-action="\w+" class="grid grid-cols-\[minmax\(0,1fr\)_auto\] @xl:grid-cols-\[clamp\(120px,100cqw_-_552px,200px\)_minmax\(0,1fr\)_120px_140px\] items-center gap-x-4 [^"]*min-h-13 @max-xl:py-2 @xl:h-13 border-t border-line/g) === 6)
  check('…and on a phone the name, the line and the date stack beside the button', countOf(main, /class="min-w-0 @max-xl:col-start-1 @max-xl:row-start-2"/g) === 6 && countOf(main, /class="flex justify-end @max-xl:col-start-2 @max-xl:row-start-1 @max-xl:row-span-3"/g) === 6)
  check('…the list is a size container, so the student column gives way first', /class="@container min-w-0 flex-1"/.test(main))
  const r = rowOf(main, 'maya-halden')
  check('a row: the student, then what changed over the essay, then when, then the button', words(r) === 'Maya Chen New draft last night · 84 words changed Why Halden due Jan 5 Read', words(r))
  check('…the student is the row’s button, 14px medium, its press area the whole row', /data-row-open="true" aria-label="Maya Chen, Why Halden"[^>]*class="text-label [^"]*truncate[^"]*after:absolute after:inset-0/.test(r))
  check('…what changed is 14px regular, the essay a muted caption, both cut to one line', /data-line="true" class="text-label block truncate font-normal">New draft last night/.test(r) && /data-essay="true" class="text-caption block truncate text-muted">Why Halden</.test(r))
  check('…when is a muted caption', /data-when="true" class="text-caption truncate @max-xl:col-start-1 @max-xl:row-start-3 text-muted">due Jan 5</.test(r))
  check('…the row’s hover fill is the row itself', /data-queue-row="maya-halden"[^>]*class="[^"]*relative isolate hover:bg-surface-2/.test(r))
  check('an answer: the question in quotes, "asked 2 days ago" in the warn colour', words(rowOf(main, 'kevin-statement')).includes('Kevin Zhang “Should I cut the paragraph about my brother?” Personal statement asked 2 days ago Reply') && /data-when="true" class="text-caption truncate @max-xl:col-start-1 @max-xl:row-start-3 text-warn">asked 2 days ago</.test(rowOf(main, 'kevin-statement')))
  check('a nudge near its deadline: "due Jan 10" in the warn colour', /text-warn">due Jan 10</.test(rowOf(main, 'maya-belong')))
  check('…one further off is muted', /text-muted">due Jan 5</.test(rowOf(main, 'sofia-major')))
  check('no "her" or "his" anywhere: the names in the data', !/\b(her|his)\b/i.test(words(main)) && words(main).includes('Maya Chen') && words(main).includes('Sofia Marin'))
}

// ── The buttons ───────────────────────────────────────────────────────────────
{
  const word = (id: string) => /data-row-action="\w+"[^>]*>([^<]+)<\/button>/.exec(rowOf(main, id))?.[1]
  check('exactly one action button a row', rows(main).every((id) => countOf(rowOf(main, id), /data-row-action=/g) === 1))
  check('Read on the three to read', ['maya-halden', 'leo-statement', 'priya-interest'].every((id) => word(id) === 'Read'))
  check('Reply on the question', word('kevin-statement') === 'Reply')
  check('Draft a reminder on a stalled step, Set a step on no next step', word('maya-belong') === 'Draft a reminder' && word('sofia-major') === 'Set a step')
  check('…each the reference’s outlined `sm` button: 32px, 10px each side, a 1px edge on white', countOf(main, /data-row-action="\w+" aria-describedby="queue-row-[^"]+" class="(?=[^"]*control-sm)(?=[^"]*px-2\.5)(?=[^"]*border border-line-strong bg-surface)(?=[^"]*text-caption)[^"]*"/g) === 6)
  check('…above the row’s own button, so it is pressed on its own', countOf(main, /data-row-action="\w+"[^>]*class="[^"]*relative z-10/g) === 6)
  check('…named with its row for a screen reader', /data-row-action="read" aria-describedby="queue-row-read-maya-halden"/.test(main) && main.includes('id="queue-row-read-maya-halden"'))
  check('no filled button on the page', !filled(main))
  check('no button in the queue larger than `sm`', !/class="(?:[^"]*\s)?control[\s"]/.test(main))
  check('no New essay button unless the page gives it a press', !main.includes('New essay'))
  const adding = html(mod.QueueView, { queue: QUEUE, onOpen: none, onRemind: none, onSetStep: none, onNewEssay: none })
  check('New essay sits on the heading’s line, before the caption', inOrder(adding, ['>Essays</h1>', 'data-queue-new', '>New essay</button>', 'data-queue-heading']))
  check('…the outlined `sm` button, not a filled one', /data-queue-new="true" class="(?=[^"]*control-sm)(?=[^"]*border border-line-strong bg-surface)[^"]*"/.test(adding) && !filled(adding))
  const emptyAdding = html(mod.QueueView, { queue: { ...QUEUE, read: [], answer: [], nudge: [] }, onOpen: none, onRemind: none, onSetStep: none, onNewEssay: none })
  check('…and it is there with an empty queue', emptyAdding.includes('>New essay</button>'))
}

// ── The presses ───────────────────────────────────────────────────────────────
{
  const calls: string[] = []
  const on = { onOpen: (i: QueueItem, tab?: 'chat' | 'plan') => void calls.push(`open:${i.essayId}${tab ? `:${tab}` : ''}`), onRemind: (i: QueueItem) => void calls.push(`remind:${i.essayId}`), onSetStep: (i: QueueItem) => void calls.push(`step:${i.essayId}`) }
  for (const i of [...QUEUE.read.slice(0, 1), ...QUEUE.answer, ...QUEUE.nudge]) mod.pressAction(i, on)
  check('Read opens the essay, Reply opens it on Chat, Draft a reminder and Set a step call their own', calls.join(' ') === 'open:maya-halden open:kevin-statement:chat remind:maya-belong step:sofia-major', calls.join(' '))
  check('rendering calls nothing', (() => {
    const before = calls.length
    html(Q, props({ ...on }))
    return calls.length === before
  })())
}

// ── The deadlines ─────────────────────────────────────────────────────────────
{
  const d = main.slice(at(main, 'data-deadlines'))
  check('a 240px column on the right of the list at laptop width, below it under 1024px', /data-queue-view="true" class="flex max-w-260 flex-col gap-8 lg:flex-row lg:gap-12"/.test(main) && /<aside data-deadlines="true"[^>]*class="w-full flex-none lg:w-60 lg:pt-14"/.test(main) && at(main, 'data-deadlines') > at(main, 'data-queue-group="nudge"'))
  check('…headed "Deadlines" in a 32px head', /data-group-head="true" class="flex h-8 items-center justify-between"><h2 id="queue-head-deadlines" class="text-row">Deadlines<\/h2>/.test(d))
  const lines = [...d.matchAll(/<li data-deadline="[^"]+"[^>]*>(.*?)<\/li>/g)].map((m) => words(m[1]))
  check('…one line a date, soonest first, with counts', lines.join(' | ') === 'Dec 15 1 essay | Jan 1 12 essays · 12 students | Jan 5 17 essays · 9 students | Jan 10 11 essays · 6 students', lines.join(' | '))
  check('…40px rows with hairlines, the last closed below', countOf(d, /<li data-deadline="[^"]+" class="grid h-10 grid-cols-\[1fr_auto\] items-center gap-x-4 border-t border-line">/g) === 4 && d.includes('<ul class="border-b border-line">'))
  check('…a near date in the warn colour and weight, and said for a screen reader', /data-deadline="2026-12-15"[^>]*><span class="text-label font-medium text-warn">Dec 15<span class="sr-only"> \(soon\)<\/span>/.test(d) && countOf(d, /text-warn/g) === 1)
  check('…the counts are muted captions', countOf(d, /class="nums text-caption whitespace-nowrap text-muted"/g) === 4)
  check('…plain text when there is no onDeadline', !/data-deadline="[^"]+"[^>]*><button/.test(d))
  const linked = html(Q, props({ onDeadline: none }))
  const ld = linked.slice(at(linked, 'data-deadlines'))
  check('with onDeadline each date is a button, 44px each way under a finger', countOf(ld, /<button type="button" class="text-label inline-flex min-h-8 [^"]*pointer-coarse:min-h-11 pointer-coarse:min-w-11[^"]*">/g) === 4)
  const noDates = html(Q, props({ queue: { ...QUEUE, deadlines: [] } }))
  check('no deadlines ahead: one muted line', /data-deadlines-empty="true" class="text-caption[^"]*text-muted">No deadlines ahead\.<\/p>/.test(noDates))
}

// ── Empty ─────────────────────────────────────────────────────────────────────
{
  const empty = html(Q, props({ queue: { read: [], answer: [], nudge: [], heading: 'Nothing needs you today. 41 essays are moving.', deadlines: QUEUE.deadlines } }))
  check('an empty queue says so in one line', /data-queue-heading="true" data-queue-empty="true" class="text-caption mt-1 text-muted">Nothing needs you today\. 41 essays are moving\.<\/p>/.test(empty))
  check('…no groups, rows or buttons in the list', !empty.includes('data-queue-group') && !empty.includes('data-queue-row') && countOf(empty.slice(0, at(empty, 'data-deadlines')), /<button/g) === 0)
  check('…the deadlines stay', empty.includes('data-deadline="2027-01-01"'))
}

// ── Loading and problem ───────────────────────────────────────────────────────
{
  const loading = html(Q, props({ loading: true }))
  check('loading: the heading, then a status shaped like the rows', /<h1 class="text-row">Essays<\/h1><div role="status" aria-label="Loading" data-queue-loading="true"/.test(loading) && countOf(loading, /class="flex h-13 items-center gap-4 border-t border-line"/g) === 3)
  check('…no rows, no lines and no buttons yet', !loading.includes('data-queue-row') && !loading.includes('6 need you') && !loading.includes('<button'))
  const problem = html(Q, props({ problem: 'The essays could not be read.', onRetry: none }))
  check('a problem: one line as an alert, with Try again', /role="alert" data-queue-problem="true"[^>]*><p class="text-caption text-bad">The essays could not be read\.<\/p><button type="button" class="[^"]*control-sm[^"]*border border-line-strong[^"]*">Try again<\/button>/.test(problem))
  check('…Try again is not filled, and nothing else shows', !filled(problem) && !problem.includes('data-queue-row') && !problem.includes('data-deadlines'))
  check('…without onRetry, the line alone', !html(Q, props({ problem: 'The essays could not be read.' })).includes('Try again'))
  check('a problem wins over loading', html(Q, props({ problem: 'x', loading: true })).includes('data-queue-problem') && !html(Q, props({ problem: 'x', loading: true })).includes('data-queue-loading'))
}

// ── Under a finger ────────────────────────────────────────────────────────────
{
  const css = (await import('node:fs')).readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const sm = css.slice(at(css, '@utility control-sm {'), at(css, '@utility control-sm {') + 200)
  check('`control-sm` is 32px with a mouse and 44px each way under a finger', /min-height: 32px;[\s\S]*pointer: coarse\)[^}]*min-height: 44px;[^}]*min-width: 44px;/.test(sm))
  const all = [main, html(Q, props({ onDeadline: none })), html(Q, props({ problem: 'x', onRetry: none }))].join('')
  const buttons = [...all.matchAll(/<button [^>]*class="([^"]*)"/g)].map((m) => m[1])
  const small = (c: string) => /\bcontrol-sm\b/.test(c) || (/pointer-coarse:min-h-11/.test(c) && /pointer-coarse:min-w-11/.test(c)) || /after:absolute after:inset-0/.test(c)
  check('every button is `sm` (44px under a finger) or presses through its whole 52px row', buttons.length > 0 && buttons.every(small), buttons.filter((c) => !small(c)).join(' / '))
  check('pointer-coarse:min-h-11 never without pointer-coarse:min-w-11', buttons.every((c) => !c.includes('pointer-coarse:min-h-11') || c.includes('pointer-coarse:min-w-11')))
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} essay queue checks passed.` : `\n${failed} of ${count} essay queue checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
