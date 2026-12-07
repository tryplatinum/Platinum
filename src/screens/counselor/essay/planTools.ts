// What the plan page's `/` menu offers: the exercises (no model call; each
// puts plain lines on the page under the exercise's name, for the counselor
// to type into) and the assistant's items. The lines are common coaching
// exercises described in Platinum's own words.

import { emptyParagraph, type EssayDoc, type ParagraphBlock } from '../../../../shared/essayWorkspace'
import type { SlashMenuProps } from '../../../components/essays/workspace/contract'

export interface PlanExercise {
  id: string
  name: string
  /** The lines under the name, in order. A numbered line starts a numbered list. */
  lines: { text: string; numbered?: true }[]
  /** Which line the caret goes to, counted from the first line under the name. */
  caret: number
}

export const PLAN_EXERCISES: readonly PlanExercise[] = [
  {
    id: 'essence',
    name: 'Essence objects',
    lines: [{ text: 'First object, and the story behind it: ' }, { text: 'Second object, and the story behind it: ' }, { text: 'Third object, and the story behind it: ' }],
    caret: 0,
  },
  {
    id: 'details',
    name: '21 details',
    lines: [{ text: '', numbered: true }, { text: '', numbered: true }, { text: '', numbered: true }, { text: 'Keep going to 21, then look for what repeats.' }],
    caret: 0,
  },
  {
    id: 'values',
    name: 'Values',
    lines: [{ text: 'Three values: ' }, { text: 'A time one of them cost something: ' }],
    caret: 0,
  },
  {
    id: 'feelings',
    name: 'Feelings and needs',
    lines: [{ text: 'The challenge: ' }, { text: 'What it did to daily life: ' }, { text: 'What was felt, and what was needed: ' }, { text: 'What was done about it: ' }, { text: 'What was learned: ' }],
    caret: 0,
  },
]

/** An exercise as blocks: its name as a heading, then its lines. */
export function exerciseDoc(exercise: PlanExercise, newId: () => string): EssayDoc {
  const heading: ParagraphBlock = { ...emptyParagraph(newId()), style: 'heading', runs: [{ text: exercise.name }] }
  const lines = exercise.lines.map((l): ParagraphBlock => ({ ...emptyParagraph(newId()), ...(l.numbered ? { list: 'number' as const } : {}), runs: l.text ? [{ text: l.text }] : [] }))
  return { blocks: [heading, ...lines] }
}

/** The menu's item ids for the assistant. */
export const ASK_ITEM = 'ask'

/** The groups' items whose label holds what was typed after the `/`, ignoring case; a group with none is left out. */
export function filterSlash(groups: SlashMenuProps['groups'], query: string): SlashMenuProps['groups'] {
  const q = query.trim().toLowerCase()
  if (!q) return groups
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(q)) })).filter((g) => g.items.length > 0)
}

/** The `/` menu's two groups. */
export function slashGroups(studentFirstName: string): SlashMenuProps['groups'] {
  return [
    { name: 'Exercises', items: PLAN_EXERCISES.map((e) => ({ id: e.id, label: e.name })) },
    { name: 'Assistant', items: [{ id: ASK_ITEM, label: `A question to ask ${studentFirstName}` }] },
  ]
}
