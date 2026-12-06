// The code after the plan build's model call (`ApplyBuild` in
// shared/essayWorkspace.ts). The model was asked to read the plan page a
// person saved and return a summary, a goal, a few points and a next step.
// Nothing it returns is trusted: the output may be the wrong shape, may name
// points that are not on the page, may copy a student's essay, and may carry
// out instructions somebody planted in the page. This function keeps only
// what can be traced to the page, and never touches a line a counselor made
// or a mark a counselor set.
//
// Where the contract is silent, the choice made here is stated beside the
// code that makes it. The ones that matter most:
//   * An empty page is a failed build ('empty') whatever the output says:
//     there is nothing for a point or a summary to come from.
//   * POINTS_MAX caps the model's points only. A counselor's own lines are
//     not counted, so a counselor with eight lines still gets a build.
//   * The echo test is the strict one: a run of essay words is a copy even
//     inside quotation marks. essayEcho alone lets a short quotation pass as
//     a location; a plan is built from the plan page, so it has no reason to
//     quote the essay, and a model following planted instructions could
//     otherwise hand back an essay twelve quoted words at a time.
//   * `dropped` lists points only, and never holds a run of essay text.
//
// Pure: no React, no server, no clock. The browser and the server both use it.

import { ESSAY_TEXT_REMOVED, essayEcho, guardWords, refuseEssayText } from './essayGuard.js'
import { GOAL_MAX, POINT_TEXT_MAX, POINT_WORDS_MAX, POINTS_MAX, SUMMARY_MAX, buildOutput, type ApplyBuild, type BuildResult, type NextStep, type PlanPoint } from './essayWorkspace.js'

/** The longest `what` of a next step, as `nextStep` in the contract allows. */
const STEP_WHAT_MAX = 200
/** A source shorter than this, trimmed, is not a source: "a" or "to" is on every page. */
const SOURCE_MIN = 3

type Dropped = Extract<BuildResult, { ok: true }>['dropped']

// ── Cleaning and comparing text ──────────────────────────────────────────────

/**
 * A string from the output made safe to keep: one line, white space collapsed,
 * trimmed, and every control and invisible format character taken out. The
 * format characters (zero-width marks, direction overrides, the tag block)
 * go too because they can hide text from the person reading the plan.
 */
function clean(text: string): string {
  return text.replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/ {2,}/g, ' ').trim()
}

/**
 * The form two texts are compared in: NFKC, lower case, curly quotation marks
 * made straight, white space collapsed. Used for "is this source on the page"
 * and for "is this the same line as that one".
 */
function key(text: string): string {
  return clean(text.normalize('NFKC'))
    .toLowerCase()
    .replace(/[‘’‚‛′]/g, '\'')
    .replace(/[“”„‟″]/g, '"')
}

/** The same ranges the guard calls Chinese, so the two count a text the same way. */
const CJK = /[㐀-鿿豈-﫿]/u

/**
 * Words in a point. Latin text is counted by white space, the way a person
 * counts. Chinese has no spaces, so a point with Chinese in it is counted by
 * the guard's rule: a character is half a word, and 8 words is 16 characters.
 */
function words(text: string): number {
  if (CJK.test(text)) return guardWords(text)
  return text.split(' ').filter(Boolean).length
}

/** `text` cut to `max` characters, at the last space when one is near the end, so a word is not left in half. */
function cut(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  const head = chars.slice(0, max).join('')
  const space = head.lastIndexOf(' ')
  return (space > head.length - 30 && space > 0 ? head.slice(0, space) : head).trim()
}

/** A full stop after one of these is not the end of a sentence: "Ms. Alvarez", "e.g. the flood". */
const ABBREVIATION = /(?:^|[^\p{L}])(?:mr|mrs|ms|dr|prof|st|vs|e\.g|i\.e|\p{Lu})$/iu
/** The end of a sentence: Latin marks followed by a space or the end, or a Chinese mark anywhere, with any closing quotation mark or bracket. */
const SENTENCE_END = /[.!?]+["'’”)\]]*(?=\s|$)|[。！？]+[”’」』）]*/gu

/** The first `count` sentences of `text`; all of it when it has no more than that. */
function sentences(text: string, count: number): string {
  let seen = 0
  for (const m of text.matchAll(SENTENCE_END)) {
    const end = m.index + m[0].length
    // "Ms." in the middle of a sentence: not an end. At the very end of the text it is one.
    if (m[0].startsWith('.') && end < text.length && ABBREVIATION.test(text.slice(0, m.index))) continue
    seen++
    if (seen === count) return text.slice(0, end).trim()
  }
  return text
}

/** A real calendar day written YYYY-MM-DD: "2026-02-30" and "next Friday" are not. */
function realDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// ── The build ────────────────────────────────────────────────────────────────

export const applyBuild: ApplyBuild = ({ pageText, stories, existing, removed, essays, output, versionId, newId }) => {
  const parsed = buildOutput.safeParse(output)
  if (!parsed.success) return { ok: false, why: 'shape' }
  const out = parsed.data

  // Nothing can come from an empty page, so whatever the output holds was made up.
  const page = key(pageText)
  if (!page) return { ok: false, why: 'empty' }

  /** The source, compared as `key` compares, is words that are on the page. */
  const onPage = (source: string): boolean => {
    const k = key(source)
    return Array.from(k).length >= SOURCE_MIN && page.includes(k)
  }
  /** essayEcho, and the same run when it sits inside quotation marks (see the header). */
  const echoes = (text: string): boolean => essayEcho(text, essays) !== undefined || refuseEssayText(text, essays) !== undefined

  // The echo test runs on the whole field before it is cut, so a cut never hides a copy.
  const summaryText = clean(out.summary)
  const summary = echoes(summaryText) ? '' : cut(sentences(summaryText, 2), SUMMARY_MAX)
  const goalText = clean(out.goal)
  const goal = echoes(goalText) ? '' : cut(sentences(goalText, 1), GOAL_MAX)

  // A counselor's lines come back as they are, in their own order. An
  // assistant-made line is kept only when the new build names it again.
  const counselor = existing.filter((p) => p.madeBy === 'counselor').map((p) => ({ ...p }))
  counselor.sort((a, b) => a.order - b.order)
  const counselorKeys = new Set(counselor.map((p) => key(p.text)))
  const removedKeys = new Set(removed.map(key))
  const storyIds = new Set(stories.map((s) => s.id))
  /** The assistant's lines of the last build by their text, each to be re-used once. */
  const before = new Map<string, PlanPoint[]>()
  for (const p of existing) {
    if (p.madeBy !== 'assistant') continue
    const k = key(p.text)
    const list = before.get(k)
    if (list) list.push(p)
    else before.set(k, [p])
  }

  // Order. A counselor's line keeps its `order`. The build's points always
  // follow them, numbered from one past the counselor's highest (from 0 when
  // there are none), in the model's order. The numbers depend only on the
  // counselor's lines and on the place of a point in the output, so the same
  // page built twice gives the same list, and a counselor's line never moves.
  let order = counselor.reduce((max, p) => Math.max(max, p.order), -1) + 1

  const dropped: Dropped = []
  const built: PlanPoint[] = []
  const builtKeys = new Set<string>()

  for (const point of out.points) {
    const text = clean(point.text)
    // An empty point has no text to report, so it is dropped without a line in `dropped`.
    if (!text) continue
    const copies = echoes(text)
    // What `dropped` says of this point: never a run of essay text, and never longer than a point may be.
    const drop = (why: Dropped[number]['why']): void => void dropped.push({ text: copies ? ESSAY_TEXT_REMOVED : cut(text, POINT_TEXT_MAX), why })

    if (!onPage(point.source)) { drop('no_source'); continue }
    // Over the character limit is too long too: a point cut short is a line nobody wrote.
    if (words(text) > POINT_WORDS_MAX || Array.from(text).length > POINT_TEXT_MAX) { drop('too_long'); continue }
    if (copies) { drop('echo'); continue }
    const k = key(text)
    // 'removed' covers three cases, because the contract has no value for a
    // duplicate: a line a counselor removed, a line a counselor already has
    // (adding it again would show it twice), and a point the output gave twice.
    if (removedKeys.has(k) || counselorKeys.has(k) || builtKeys.has(k)) { drop('removed'); continue }
    if (built.length >= POINTS_MAX) { drop('over_max'); continue }

    builtKeys.add(k)
    const old = before.get(k)?.shift()
    if (old?.markedBy === 'counselor') {
      // A line a counselor marked is never changed: the same line comes back
      // whole (its mark, who set it, and its state, which the mark goes
      // with). Only its place follows the new build.
      built.push({ ...old, order: order++ })
      continue
    }
    const storyId = point.storyId != null && storyIds.has(point.storyId) ? point.storyId : undefined
    built.push({
      id: old?.id ?? newId(),
      text,
      ...(storyId === undefined ? {} : { storyId }),
      state: point.state,
      madeBy: 'assistant',
      order: order++,
      // A point set aside is not in the plan for the draft, so it is never marked as in it.
      inDraft: point.state === 'tracked' && point.inDraft === true,
      markedBy: 'assistant',
      ...(versionId === undefined ? {} : { checkedVersionId: versionId }),
    })
  }

  if (built.length === 0 && !summary) return { ok: false, why: 'empty' }

  // The next step: its source must be on the page, it must not repeat an
  // essay, and a date that is not a real day is left out rather than guessed.
  let step: Omit<NextStep, 'id' | 'done'> | undefined
  if (out.step && onPage(out.step.source)) {
    const whatText = clean(out.step.what)
    const what = echoes(whatText) ? '' : cut(whatText, STEP_WHAT_MAX)
    const due = out.step.due?.trim()
    if (what) step = { what, whose: out.step.whose, ...(due && realDate(due) ? { due } : {}) }
  }

  return { ok: true, summary, goal, points: [...counselor, ...built], ...(step ? { step } : {}), dropped }
}
