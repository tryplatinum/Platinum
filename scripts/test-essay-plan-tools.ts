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
import { PLAN_EXERCISES, exerciseDoc, filterSlash, slashGroups } from '../src/screens/counselor/essay/planTools'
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

  const groups = slashGroups('Maya')
  check('two groups: Exercises (the four, in order) and Assistant (A question to ask Maya)', JSON.stringify(groups.map((g) => [g.name, g.items.map((i) => i.label)])) === JSON.stringify([['Exercises', ['Essence objects', '21 details', 'Values', 'Feelings and needs']], ['Assistant', ['A question to ask Maya']]]))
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
  const studentPlan = readFileSync(new URL('../src/components/student/StudentPlan.tsx', import.meta.url), 'utf8')
  check('a student’s plan page has no menu: it passes no onSlash and draws no SlashMenu', !/onSlash|SlashMenu/.test(studentPlan))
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
  check('the Common topic note comes after the missing notes, an empty line between so its own caption shows', JSON.stringify(both.map((b) => b.noteSource ?? '')) === JSON.stringify(['What the plan and the draft do not cover yet', '', 'Common topic']))
  const alone = planDoc.missingBlocks([{ text: 'A move between schools is a common topic. Ask what she kept doing in both?', from: 'Common topic' }], next)
  check('…and alone, it is the one note', alone.length === 1 && alone[0]?.noteSource === 'Common topic')
  const plain = planDoc.missingBlocks([{ text: 'One gap.', from: 'What the plan and the draft do not cover yet' }, { text: 'Two gaps.', from: 'What the plan and the draft do not cover yet' }], next)
  check('…with no common topic the notes are as before, one run', plain.length === 2 && plain.every((b) => b.noteSource === 'What the plan and the draft do not cover yet'))
  await vite.close()
}

console.log(failed === 0 ? `\nAll ${count} plan editor tool checks passed.` : `\n${failed} of ${count} plan editor tool checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
