// Offline checks of the plan editor tools inside the editor: where a `Dig
// deeper` question lands (by block id, after typing elsewhere, and at the end
// when its paragraph is gone) and which paragraph a selection is in. The
// editor's own schema runs on a ProseMirror state with no browser. No keys,
// no network. Only invented people.
//
//   node --import tsx scripts/test-essay-plan-tools.ts      (part of npm run test:notes)

import { readFileSync } from 'node:fs'
import { getSchema } from '@tiptap/core'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import type { EssayDoc, ParagraphBlock } from '../shared/essayWorkspace'
import { blockPos, insertAfterTr, selectedBlockIn, slashOpensIn, slashQuery, wordsAbove } from '../src/components/essays/editor/blocks'
import { PLAN_EXERCISES, exerciseDoc, filterSlash, ownLines, slashChoice, slashGroups } from '../src/screens/counselor/essay/planTools'
import { noteHeads, threadTintKey, threadTintPlugin } from '../src/components/essays/editor/schema'
import { fromEditor, toEditor } from '../src/components/essays/editor/convert'
import { essayExtensions, newBlockId } from '../src/components/essays/editor/schema'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}

const schema = getSchema(essayExtensions())
const para = (id: string, text: string, over: Partial<ParagraphBlock> = {}): ParagraphBlock => ({ type: 'paragraph', id, style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: text ? [{ text }] : [], ...over })
const stateOf = (doc: EssayDoc) => EditorState.create({ schema, doc: schema.nodeFromJSON(toEditor(doc, newBlockId)) })
const nodes = (doc: EssayDoc) => (toEditor(doc, newBlockId).content ?? []).map((b) => schema.nodeFromJSON(b))
const texts = (state: EditorState) => fromEditor(state.doc).blocks.map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : `[${b.type}]`))
const ids = (state: EditorState) => fromEditor(state.doc).blocks.map((b) => b.id)
const caretBlock = (state: EditorState) => state.selection.$from.parent.attrs.id as string
const QUESTION: EssayDoc = { blocks: [para('q1', 'What happened the first Saturday you ran it alone?', { noteSource: 'Ask Maya' }), para('a1', '')] }

// ── Which paragraph the selection is in ──────────────────────────────────────
{
  const page = stateOf({ blocks: [para('p1', 'Start at the stall.'), para('p2', 'She ran the stall alone one Saturday.'), para('p3', 'The ending is open.')] })
  const p2 = blockPos(page.doc, 'p2')!
  const selected = page.apply(page.tr.setSelection(TextSelection.create(page.doc, p2.pos + 5, blockPos(page.doc, 'p3')!.pos + 4)))
  check('selectedBlock: the paragraph that holds the start of the selection, by id, with its whole clean text', JSON.stringify(selectedBlockIn(selected)) === JSON.stringify({ id: 'p2', text: 'She ran the stall alone one Saturday.' }))
}

// ── Where a question lands ───────────────────────────────────────────────────
{
  let page = stateOf({ blocks: [para('p1', 'Start at the stall.'), para('p2', 'She ran the stall alone one Saturday.'), para('p3', 'The ending is open.')] })
  // Asked about p2; meanwhile the counselor types a new paragraph above it and words into p1.
  const p1End = blockPos(page.doc, 'p1')!.pos + 1 + 'Start at the stall.'.length
  page = page.apply(page.tr.insertText(' Her uncle opens it.', p1End))
  page = page.apply(page.tr.insert(0, schema.nodeFromJSON({ type: 'paragraph', attrs: { id: 'p0' }, content: [{ type: 'text', text: 'A new first line.' }] })))
  const tr = insertAfterTr(page, 'p2', nodes(QUESTION))!
  const after = page.apply(tr)
  check('insertAfter: the note lands right under its paragraph after text was typed above it', JSON.stringify(ids(after)) === JSON.stringify(['p0', 'p1', 'p2', 'q1', 'a1', 'p3']), ids(after))
  check('…the note keeps its caption, and the empty paragraph follows it', fromEditor(after.doc).blocks[3]?.type === 'paragraph' && (fromEditor(after.doc).blocks[3] as ParagraphBlock).noteSource === 'Ask Maya' && texts(after)[4] === '')
  check('…the caret is in the empty paragraph after the note', caretBlock(after) === 'a1' && after.selection.empty)
  check('…nothing else on the page changed', texts(after)[1] === 'Start at the stall. Her uncle opens it.' && texts(after)[5] === 'The ending is open.')

  const gone = page.apply(page.tr.delete(blockPos(page.doc, 'p2')!.pos, blockPos(page.doc, 'p2')!.pos + blockPos(page.doc, 'p2')!.node.nodeSize))
  const end = gone.apply(insertAfterTr(gone, 'p2', nodes(QUESTION))!)
  check('insertAfter: when the paragraph was deleted meanwhile, the note goes to the end of the page', JSON.stringify(ids(end).slice(-2)) === JSON.stringify(['q1', 'a1']) && ids(end).length === 5 && caretBlock(end) === 'a1')
  const blank = stateOf({ blocks: [] })
  const filled = blank.apply(insertAfterTr(blank, 'nowhere', nodes(QUESTION))!)
  check('…and on an empty page the one empty paragraph is replaced, as append does', JSON.stringify(ids(filled)) === JSON.stringify(['q1', 'a1']))
  check('insertAfter with nothing to insert does nothing', insertAfterTr(page, 'p2', []) === undefined)
}

// ── She lit up ───────────────────────────────────────────────────────────────
{
  const marked: EssayDoc = { blocks: [para('p1', 'Start at the stall.'), para('p2', 'She ran the stall alone one Saturday.', { lit: true }), para('p3', 'The ending is open.')] }
  const round = fromEditor(stateOf(marked).doc)
  check('lit survives setDoc and getDoc (the editor’s document and back)', JSON.stringify(round.blocks.map((b) => (b.type === 'paragraph' ? b.lit === true : false))) === JSON.stringify([false, true, false]) && !('lit' in (round.blocks[0] as object)))
  check('…and a paragraph with no mark carries no attribute at all, so an essay page is unchanged', JSON.stringify(fromEditor(stateOf({ blocks: [para('e1', 'An essay line.')] }).doc).blocks[0]) === JSON.stringify(para('e1', 'An essay line.')))
  const attrs = schema.nodes.paragraph.spec.attrs as Record<string, { default?: unknown }>
  check('lit is a paragraph attribute that defaults to off', attrs.lit?.default === false)
  const source = readFileSync(new URL('../src/components/essays/editor/schema.ts', import.meta.url), 'utf8')
  check('…never rendered as an HTML attribute nor read from one, so a paste cannot bring it in, and a split does not copy it', /lit: \{ default: false, \.\.\.quiet, keepOnSplit: false, parseHTML: \(\) => false \}/.test(source) && !/'data-lit'/.test(source))
  check('…and the bar is a view decoration, drawn only when the page asks for it', /Decoration\.node\(pos, pos \+ node\.nodeSize, \{ class: 'essay-lit' \}\)/.test(source) && /if \(!options\.draw\(\)\) return null/.test(source))
}

// ── The `/` menu ─────────────────────────────────────────────────────────────
{
  const page = stateOf({ blocks: [para('p1', 'Start at the stall.'), para('p2', ''), { ...para('n1', 'What happened the first Saturday?'), noteSource: 'Ask Maya' }, para('p3', '')] })
  const inside = (id: string, offset = 0) => blockPos(page.doc, id)!.pos + 1 + offset
  check('/ opens the menu as the first character of an empty paragraph', slashOpensIn(page, inside('p2'), inside('p2'), '/') === 'p2')
  check('…and not after words, not over a selection, and no other character does', slashOpensIn(page, inside('p1', 5), inside('p1', 5), '/') === undefined && slashOpensIn(page, inside('p1', 0), inside('p1', 0), '/') === undefined && slashOpensIn(page, inside('p2'), inside('p2'), '@') === undefined && slashOpensIn(page, inside('p1', 0), inside('p1', 4), '/') === undefined)
  const typing = page.tr.insertText('/ess', inside('p2'))
  const typed = page.apply(typing.setSelection(TextSelection.create(typing.doc, inside('p2', 4))))
  check('what is typed after the / filters the menu', slashQuery(typed, 'p2') === 'ess')
  const moved = typed.apply(typed.tr.setSelection(TextSelection.create(typed.doc, inside('p1', 2))))
  const unslashed = typed.apply(typed.tr.delete(blockPos(typed.doc, 'p2')!.pos + 1, blockPos(typed.doc, 'p2')!.pos + 2))
  check('…and the menu closes when the caret leaves the line or the / is gone', slashQuery(moved, 'p2') === undefined && slashQuery(unslashed, 'p2') === undefined)
  check('the line for a question: the nearest paragraph above with words, a note left out', wordsAbove(page.doc, 'p3') === 'Start at the stall.' && wordsAbove(page.doc, 'p1') === undefined)

  const groups = slashGroups('Maya', 4)
  check('two groups: Exercises (the four, in order) and Assistant (A question to ask Maya, Threads in this page)', JSON.stringify(groups.map((g) => [g.name, g.items.map((i) => i.label)])) === JSON.stringify([['Exercises', ['Essence objects', '21 details', 'Values', 'Feelings and needs']], ['Assistant', ['A question to ask Maya', 'Threads in this page']]]) && groups[1].items.every((i) => i.note === undefined))
  check('with fewer than four lines of the counselor’s own words, Threads in this page says “Write a little more first”', slashGroups('Maya', 3)[1].items[1]?.note === 'Write a little more first')
  const own = ownLines({ blocks: [para('o1', 'Start at the stall.'), { ...para('o2', 'A question?'), noteSource: 'Ask Maya' }, para('o3', '   '), para('o4', 'x'.repeat(700))] })
  check('the lines sent for threads: own paragraphs by block id, notes and empty lines left out, 600 characters each at most', JSON.stringify(own.map((l) => [l.id, l.text.length])) === JSON.stringify([['o1', 19], ['o4', 600]]) && ownLines({ blocks: Array.from({ length: 90 }, (_, i) => para(`l${i}`, `Line ${i}.`)) }).length === 80)
  const plan = readFileSync(new URL('../src/screens/counselor/essay/usePlanDoc.tsx', import.meta.url), 'utf8')
  check('…and the page asks nothing then: the threads call comes after the line count', /if \(id === THREADS_ITEM && lines\.length < THREADS_MIN_LINES\) return/.test(plan) && plan.indexOf('lines.length < THREADS_MIN_LINES') < plan.indexOf("callEssayAi('planThreads'"))
  check('filtering keeps the matching rows and drops an empty group', JSON.stringify(filterSlash(groups, 'VAL').map((g) => g.items.map((i) => i.id))) === JSON.stringify([['values']]) && filterSlash(groups, 'zzz').length === 0 && filterSlash(groups, '  ').length === 2)
  const n2 = (() => {
    let n = 0
    return () => `x${++n}`
  })()
  const linesOf = (doc: EssayDoc) => doc.blocks.map((b) => (b.type === 'paragraph' ? `${b.style === 'heading' ? '# ' : ''}${b.list === 'number' ? '1. ' : ''}${b.runs.map((r) => r.text).join('')}` : ''))
  const sheets = Object.fromEntries(PLAN_EXERCISES.map((e) => [e.id, linesOf(exerciseDoc(e, n2))]))
  check('Essence objects: its name as a heading, then three lines, each an object and the story behind it', sheets.essence.length === 4 && sheets.essence[0] === '# Essence objects' && sheets.essence.slice(1).every((l) => /object, and the story behind it/.test(l)))
  check('21 details: a numbered start, then a last line to keep going to 21 and look for what repeats', sheets.details[0] === '# 21 details' && sheets.details.slice(1, -1).every((l) => l === '1. ') && /21.*repeats/.test(sheets.details.at(-1) ?? ''))
  check('Values: “Three values”, then “A time one of them cost something”', JSON.stringify(sheets.values.map((l) => l.trim())) === JSON.stringify(['# Values', 'Three values:', 'A time one of them cost something:']))
  check('Feelings and needs: the challenge, daily life, felt and needed, what was done, what was learned', sheets.feelings.length === 6 && sheets.feelings[0] === '# Feelings and needs' && /challenge/.test(sheets.feelings[1]) && /daily life/.test(sheets.feelings[2]) && /felt.*needed/.test(sheets.feelings[3]) && /done about it/.test(sheets.feelings[4]) && /learned/.test(sheets.feelings[5]))
  const emptied = page.apply(page.tr.delete(0, 0))
  const sheet = exerciseDoc(PLAN_EXERCISES.find((e) => e.id === 'values')!, n2)
  const placed = emptied.apply(insertAfterTr(emptied, 'p2', nodes(sheet), { replaceEmpty: true, caret: 1 })!)
  check('an exercise takes the place of the emptied / line, and the caret goes to its first line', JSON.stringify(texts(placed)) === JSON.stringify(['Start at the stall.', 'Values', 'Three values: ', 'A time one of them cost something: ', 'What happened the first Saturday?', '']) && placed.selection.$from.parent.textContent === 'Three values: ')
  const asked = emptied.apply(insertAfterTr(emptied, 'p2', nodes(QUESTION), { replaceEmpty: true })!)
  check('a question from the menu lands where the / was typed, the empty line after it', JSON.stringify(ids(asked)) === JSON.stringify(['p1', 'q1', 'a1', 'n1', 'p3']) && caretBlock(asked) === 'a1')
  const tools = readFileSync(new URL('../src/screens/counselor/essay/planTools.ts', import.meta.url), 'utf8')
  check('the exercises make no model call: their file reaches no service', !/from '[^']*(services|aiClient|store)/.test(tools))
  // Choosing each exercise, with every request watched: nothing reaches /api/ai (or anywhere).
  const realFetch = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input instanceof Request ? input.url : input))
    throw new Error('no request expected')
  }) as typeof fetch
  const chosen = PLAN_EXERCISES.map((e) => {
    const choice = slashChoice(e.id, n2)
    const at = choice?.kind === 'exercise' ? emptied.apply(insertAfterTr(emptied, 'p2', nodes(choice.doc), { replaceEmpty: true, caret: choice.caret })!) : undefined
    return choice?.kind === 'exercise' && at !== undefined && texts(at)[1] === e.name
  })
  globalThis.fetch = realFetch
  check('choosing each exercise puts its lines on the page and makes no model call (no request at all)', chosen.length === 4 && chosen.every(Boolean) && requests.length === 0, requests)
  check('…and the page runs an exercise with insertAt alone, before any ask', /if \(choice\?\.kind === 'exercise'\) return handle\.insertAt\(took\.blockId, choice\.doc, choice\.caret\)/.test(plan) && plan.indexOf("choice?.kind === 'exercise'") < plan.indexOf("choice?.kind === 'ask'"))
  check('the assistant’s two rows are asks, not exercises', slashChoice('ask', n2)?.kind === 'ask' && slashChoice('threads', n2)?.kind === 'threads' && slashChoice('nope', n2) === undefined)
  const studentPlan = readFileSync(new URL('../src/components/student/StudentPlan.tsx', import.meta.url), 'utf8')
  check('a student’s plan page has no menu: it passes no onSlash and draws no SlashMenu', !/onSlash|SlashMenu/.test(studentPlan))
}

// ── Threads in this page: the tint ───────────────────────────────────────────
{
  const doc: EssayDoc = { blocks: [para('t1', 'The stall on Saturdays.'), para('t2', 'Her uncle hands her the keys.'), para('t3', 'The bell at closing.')] }
  const page = EditorState.create({ schema, doc: schema.nodeFromJSON(toEditor(doc, newBlockId)), plugins: [threadTintPlugin()] })
  const before = JSON.stringify(fromEditor(page.doc))
  const tinted = page.apply(page.tr.setMeta(threadTintKey, new Set(['t1', 't3'])))
  const deco = threadTintKey.getState(tinted)
  check('a pressed thread tints its paragraphs, by block id', deco?.size === 2 && deco.has('t1') && deco.has('t3'))
  check('…and the tint is not in getDoc: the document is unchanged', JSON.stringify(fromEditor(tinted.doc)) === before)
  const edited = tinted.apply(tinted.tr.insertText('!', blockPos(tinted.doc, 't2')!.pos + 2))
  check('…it is gone when the page is edited', threadTintKey.getState(edited)?.size === 0)
  check('…and when the strip closes (an empty set)', threadTintKey.getState(tinted.apply(tinted.tr.setMeta(threadTintKey, new Set())))?.size === 0)
}

// ── What is missing? with a common topic ─────────────────────────────────────
{
  // usePlanDoc reaches the store, which reads the build's settings (import.meta.env), which only Vite supplies.
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const planDoc = (await vite.ssrLoadModule('/src/screens/counselor/essay/usePlanDoc.tsx')) as typeof import('../src/screens/counselor/essay/usePlanDoc')
  let n = 0
  const next = () => `m${++n}`
  const both = planDoc.missingBlocks([{ text: 'Neither says what changed afterwards.', from: 'What the plan and the draft do not cover yet' }, { text: 'A competition loss is a common topic. Ask what she did the week after?', from: 'Common topic' }], next)
  check('the Common topic note comes right after the missing notes, no empty line added to the page', JSON.stringify(both.map((b) => b.noteSource ?? '')) === JSON.stringify(['What the plan and the draft do not cover yet', 'Common topic']))
  const notes = stateOf({ blocks: [para('p1', 'Start at the stall.'), ...both, para('p2', '')] })
  check('…and its caption is drawn: a note whose source differs from the note before it heads a run', JSON.stringify(noteHeads(notes.doc).map((pos) => notes.doc.nodeAt(pos)?.attrs.noteSource)) === JSON.stringify(['What the plan and the draft do not cover yet', 'Common topic']))
  const run = stateOf({ blocks: [{ ...para('n1', 'One.'), noteSource: 'Ask Maya' }, { ...para('n2', 'Two.'), noteSource: 'Ask Maya' }, para('x', 'Mine.'), { ...para('n3', 'Three.'), noteSource: 'Ask Maya' }] })
  check('…notes with the same source one after another are one run with one caption, as before', JSON.stringify(noteHeads(run.doc).map((pos) => run.doc.nodeAt(pos)?.attrs.id)) === JSON.stringify(['n1', 'n3']))
  const css = readFileSync(new URL('../src/components/essays/editor/editor.css', import.meta.url), 'utf8')
  check('…the caption follows that mark (a view decoration, never in the document)', css.includes('.essay-text p[data-note][data-note-head]::before') && !css.includes(':not([data-note] + [data-note])') && !JSON.stringify(fromEditor(notes.doc)).includes('note-head'))
  const alone = planDoc.missingBlocks([{ text: 'A move between schools is a common topic. Ask what she kept doing in both?', from: 'Common topic' }], next)
  check('…and alone, it is the one note', alone.length === 1 && alone[0]?.noteSource === 'Common topic')
  const plain = planDoc.missingBlocks([{ text: 'One gap.', from: 'What the plan and the draft do not cover yet' }, { text: 'Two gaps.', from: 'What the plan and the draft do not cover yet' }], next)
  check('…with no common topic the notes are as before, one run', plain.length === 2 && plain.every((b) => b.noteSource === 'What the plan and the draft do not cover yet'))
  check('Keep these words as a new story: the title is prefilled with the first six words', planDoc.firstWords('  Her uncle hands her   the keys on the first Saturday.', 6) === 'Her uncle hands her the keys')
  await vite.close()
}

// ── The way to try the prompts ───────────────────────────────────────────────
{
  const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  const evalSrc = readFileSync(new URL('./eval-plan-tools.ts', import.meta.url), 'utf8')
  check('eval:plan-tools is its own command and never part of test:notes', /"eval:plan-tools": "node --import tsx scripts\/eval-plan-tools\.ts"/.test(pkg) && !/"test:notes": "[^"]*eval-plan-tools/.test(pkg))
  check('…it removes every Supabase setting before loading anything, reads only ANTHROPIC_API_KEY, and never prints the key', evalSrc.indexOf('/SUPABASE/i.test(name)') < evalSrc.indexOf("await import('../server/claude.js')") && (evalSrc.match(/process\.env\.[A-Z_]+/g) ?? []).every((v) => v === 'process.env.ANTHROPIC_API_KEY' || v === 'process.env.AI_REFUSAL_FALLBACK') && !/console\.\w+\([^)]*\bkey\b/.test(evalSrc))
  check('…it runs planDig, planMissing with common and planThreads over six invented pages: two thin, two rich, one common topic, one Chinese', ['planDig', 'planMissing', 'planThreads', "out.common"].every((t) => evalSrc.includes(t)) && (evalSrc.match(/name: 'thin/g) ?? []).length === 2 && (evalSrc.match(/name: 'rich/g) ?? []).length === 2 && evalSrc.includes("name: 'a common topic") && evalSrc.includes("name: 'in Chinese'"))
  check('…and checks each answer with the server’s own checks', ['checkPlanDig(', 'checkPlanMissing(', 'checkPlanThreads('].every((t) => evalSrc.includes(t)))
}

console.log(failed === 0 ? `\nAll ${count} plan editor tool checks passed.` : `\n${failed} of ${count} plan editor tool checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
