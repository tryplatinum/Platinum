// PREVIEW ONLY: stories, plan pages and links kept in the page, in place of
// /api/documents, so the essay workspace can be walked with no server and no
// database. The people and the stories are invented. The rules a screen would
// show the difference of are the server's: a story the student wrote cannot be
// hidden or removed by a counselor, a suggestion is kept or dropped, saving a
// plan page links the stories named on it and builds nothing.

import { mergeIncoming } from './shared/essayMerge'
import { STAGE_LABEL, cleanText, docFromText, essayStage, type EssayDoc, type EssayPlan, type LinkGroup, type LinkGroupName, type LinkKind, type LinkRelation, type LinkTarget, type Story } from './shared/essayWorkspace'
import type { LinksBackend } from './src/services/essayLinks'
import type { PlanBackend } from './src/services/essayPlan'
import type { StoriesBackend } from './src/services/stories'

export interface PreviewEssayFacts {
  id: string
  studentId: string
  name: string
  status?: string
  promptKind?: string
  hasText: boolean
}

interface LinkRow {
  id: string
  from: { kind: LinkKind; id: string }
  to: { kind: LinkKind; id: string }
  relation: LinkRelation
}

/** `&plan=sample`: the invented plan page. */
const SAMPLE_PLAN = [
  'The team lost the regional robotics final when the arm jammed in the last ten seconds.',
  'That winter he rewrote the onboarding notes for the new programmers.',
  'Pairing every new member with someone for their first month.',
  'Avoid the trophy list, it is in the activities section already.',
  'The ending could be the first match the new team won without him at the controls.',
]

let questionsAsked = 0
/**
 * PREVIEW ONLY: fixed answers for the plan page's assistant features, with no model, so every tool can be seen
 * without a key. A page that names a lost final or competition also gets a `Common topic` note.
 */
export async function previewEssayAi(feature: string, input: Record<string, unknown>): Promise<unknown> {
  await new Promise((done) => setTimeout(done, 700))
  if (feature === 'planDig') {
    const questions = ['What happened in the minute after the arm jammed, and who was standing next to you?', 'What did you do the next morning that nobody asked you to do?', 'Why did the new programmers matter to you more than the trophy?']
    return { notes: [{ text: questions[questionsAsked++ % questions.length], from: 'A question to ask' }] }
  }
  if (feature === 'planMissing') {
    const page = String(input.page ?? '')
    const notes = [{ text: 'Neither the plan nor the draft says what changed afterwards, which the prompt asks for.', from: 'What the plan and the draft do not cover yet' }]
    const common = /\b(lost|loss|lose|competition|final)\b/i.test(page) ? [{ text: 'A lost competition is a common topic. Ask what was done the week after that nobody asked for.', from: 'Common topic' }] : []
    return { notes: [...notes, ...common] }
  }
  if (feature === 'planThreads') {
    const lines = (input.lines as { id: string }[] | undefined) ?? []
    const half = Math.ceil(lines.length / 2)
    return { threads: [{ name: 'The final and what jammed', lineIds: lines.slice(0, half).map((l) => l.id) }, { name: 'Teaching the new members', lineIds: lines.slice(half).map((l) => l.id) }].filter((t) => t.lineIds.length >= 2) }
  }
  return undefined
}

export function previewWorkspace(options: { studentId: string; studentFirstName: string; counselorFirstName: string; essays: () => PreviewEssayFacts[]; empty?: boolean; /** `&plan=sample`: each essay's plan page starts with an invented page, one line marked She lit up. */ samplePlan?: boolean }) {
  let n = 0
  const id = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`
  const blockId = () => `w${(++n).toString(36)}`
  const now = () => new Date().toISOString()
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString()
  const story = (title: string, body: string, over: Partial<Story> = {}): Story => ({ id: id(), studentId: options.studentId, title, body, source: 'counselor', sourceLabel: `Added by ${options.counselorFirstName}`, status: 'kept', studentCanSee: false, createdAt: day(20), updatedAt: day(20), ...over })
  const stories: Story[] = options.empty
    ? []
    : [
        story('Rebuilding the software team', 'Half the programmers graduated at once. Kevin wrote the onboarding notes himself and paired every new member with someone for their first month.', { source: 'meeting', sourceLabel: 'Nov 12 meeting', studentCanSee: true, createdAt: day(24) }),
        story('The path-planning library', 'Built over a summer, after the regional loss. Three other teams use it now, and he answers their questions on weekends.', { source: 'profile', sourceLabel: 'Activities list', studentCanSee: true, createdAt: day(22) }),
        story('The match that froze', 'A null pointer in the autonomous routine stopped the robot in front of four hundred people. He found the line that night.', { source: 'student', sourceLabel: `Added by ${options.studentFirstName}`, studentCanSee: true, createdAt: day(9) }),
        story('Tutoring in Python', 'Two ninth graders, every Thursday. One of them joined the team this year.', { source: 'meeting', sourceLabel: 'Nov 30 meeting', status: 'suggested', createdAt: day(6) }),
        story('Treasurer of the math club', 'He rebuilt the budget sheet so that the next treasurer could read it.', { source: 'meeting', sourceLabel: 'Nov 30 meeting', status: 'suggested', createdAt: day(6) }),
      ]
  const plans = new Map<string, EssayPlan>()
  const links: LinkRow[] = []

  const found = (storyId: string): Story => {
    const s = stories.find((x) => x.id === storyId)
    if (!s) throw new Error('That story was not found.')
    return s
  }
  const text = (edit: { title?: string; body?: string; bodyRich?: EssayDoc }): Partial<Story> => ({
    ...(edit.title !== undefined ? { title: edit.title.trim() } : {}),
    ...(edit.bodyRich !== undefined ? { body: cleanText(edit.bodyRich), bodyRich: edit.bodyRich } : edit.body !== undefined ? { body: edit.body, bodyRich: undefined } : {}),
  })

  const storiesBackend: StoriesBackend = {
    list: async (studentId) => stories.filter((s) => s.studentId === studentId).map((s) => ({ ...s })),
    get: async (storyId) => ({ ...found(storyId) }),
    async add(studentId, input) {
      if (!input.title.trim()) throw new Error('A story’s title is 1 to 120 characters.')
      const made = story(input.title.trim(), '', { studentId, ...text(input), studentCanSee: input.studentCanSee === true, createdAt: now(), updatedAt: now() })
      stories.push(made)
      return { ...made }
    },
    async edit(storyId, edit) {
      const s = found(storyId)
      if (edit.updatedAt && edit.updatedAt !== s.updatedAt) throw new Error('This story was changed somewhere else. Reload it before saving again.')
      Object.assign(s, text(edit), { updatedAt: now() })
      return { ...s }
    },
    async keep(storyId) {
      const s = found(storyId)
      s.status = 'kept'
      return { ...s }
    },
    async drop(storyId) {
      const i = stories.findIndex((s) => s.id === storyId)
      if (i < 0) return
      if (stories[i].source === 'student') throw new Error('The student wrote this story, so it is theirs to remove.')
      stories.splice(i, 1)
      for (let k = links.length - 1; k >= 0; k--) if ([links[k].from, links[k].to].some((end) => end.kind === 'story' && end.id === storyId)) links.splice(k, 1)
    },
    async show(storyId, studentCanSee) {
      const s = found(storyId)
      if (s.source === 'student' && !studentCanSee) throw new Error('The student wrote this story, so they always see it.')
      s.studentCanSee = studentCanSee
      return { ...s }
    },
  }

  const link = (from: LinkRow['from'], to: LinkRow['to'], relation: LinkRelation) => {
    if (!links.some((l) => l.from.kind === from.kind && l.from.id === from.id && l.to.kind === to.kind && l.to.id === to.id && l.relation === relation)) links.push({ id: id(), from, to, relation })
  }
  const emptyPlan = (essayId: string): EssayPlan => {
    if (!options.samplePlan) return { essayId, page: docFromText('', blockId), pageText: '', changedSinceBuild: false, points: [] }
    // An invented page on a lost robotics final (a common topic), with one line marked She lit up.
    const page = docFromText(SAMPLE_PLAN.join('\n'), blockId)
    const lit = page.blocks[2]
    if (lit?.type === 'paragraph') lit.lit = true
    const plan: EssayPlan = { essayId, page, pageText: cleanText(page), savedAt: day(1), savedBy: options.counselorFirstName, savedByKind: 'counselor', changedSinceBuild: true, points: [] }
    plans.set(essayId, plan)
    return plan
  }

  const planBackend: PlanBackend = {
    get: async (essayId) => structuredClone(plans.get(essayId) ?? emptyPlan(essayId)),
    async savePage(essayId, page, base) {
      const had = plans.get(essayId)
      const stored = had && base && JSON.stringify(had.page.blocks) !== JSON.stringify(base.blocks) ? mergeIncoming({ base, mine: page, theirs: had.page }).doc : page
      const pageText = cleanText(stored)
      if (pageText.length > 12_000) throw new Error('A plan page is kept up to 12,000 characters.')
      const plan: EssayPlan = { ...(had ?? emptyPlan(essayId)), page: stored, pageText, savedAt: now(), savedBy: options.counselorFirstName, savedByKind: 'counselor', changedSinceBuild: Boolean(had?.builtAt) }
      plans.set(essayId, plan)
      for (const block of stored.blocks) {
        if (block.type !== 'paragraph') continue
        for (const run of block.runs) if (run.link?.startsWith('story:') && stories.some((s) => s.id === run.link!.slice(6))) link({ kind: 'essay', id: essayId }, { kind: 'story', id: run.link.slice(6) }, 'uses')
      }
      return structuredClone(plan)
    },
    // PREVIEW ONLY: no model here. The stand-in reads the page line by line so the tab has something to show: a line that says to avoid something is set aside, a line with a story linked is that story's point.
    async build(essayId) {
      const had = plans.get(essayId)
      if (!had?.pageText.trim()) throw new Error('Write the plan first: there is nothing on the page to read.')
      await new Promise((done) => setTimeout(done, 900))
      const kept = had.points.filter((p) => p.madeBy === 'counselor')
      // A line the counselor marked `She lit up` comes first, as the real build is asked to list it.
      const lines = had.page.blocks
        .flatMap((b) => (b.type === 'paragraph' && !b.noteSource ? b.runs.map((r) => r.text).join('').split(/(?<=[.!?])\s+/).map((text) => ({ text: text.trim(), lit: b.lit === true, storyId: b.runs.find((r) => r.link?.startsWith('story:') && text.includes(r.text))?.link?.slice(6) })) : []))
        .filter((l) => l.text.split(/\s+/).length >= 3)
        .sort((a, b) => Number(b.lit) - Number(a.lit))
      const short = (text: string) => text.replace(/[.!?]+$/, '').split(/\s+/).slice(0, 8).join(' ')
      const made = lines.slice(0, 6).map((l, i) => {
        const aside = /\b(avoid|leave out|skip|not the|don’t|do not)\b/i.test(l.text)
        const text = l.storyId ? (stories.find((x) => x.id === l.storyId)?.title ?? short(l.text)) : short(l.text)
        const old = had.points.find((p) => p.madeBy === 'assistant' && p.text === text)
        return { id: old?.id ?? id(), text, ...(l.storyId ? { storyId: l.storyId } : {}), state: aside ? ('set_aside' as const) : ('tracked' as const), madeBy: 'assistant' as const, order: kept.length + i, inDraft: old?.markedBy === 'counselor' ? old.inDraft : !aside && i === 0, markedBy: old?.markedBy ?? ('assistant' as const) }
      })
      const tracked = made.filter((p) => p.state === 'tracked').length + kept.filter((p) => p.state === 'tracked').length
      const plan: EssayPlan = { ...had, summary: `The plan names ${tracked} ${tracked === 1 ? 'thing' : 'things'} for this essay to cover. The draft has the first of them so far.`, goal: 'What the reader should know by the end.', builtAt: now(), checkedAt: now(), changedSinceBuild: false, buildProblem: undefined, points: [...kept, ...made] }
      plans.set(essayId, plan)
      return structuredClone(plan)
    },
    async refresh(essayId) {
      const had = plans.get(essayId)
      return had?.pageText.trim() && (!had.builtAt || had.changedSinceBuild) ? planBackend.build(essayId) : structuredClone(had ?? emptyPlan(essayId))
    },
    async addPoint(essayId, text) {
      const had = plans.get(essayId) ?? emptyPlan(essayId)
      const plan = { ...had, points: [...had.points, { id: id(), text: text.trim(), state: 'tracked' as const, madeBy: 'counselor' as const, order: had.points.length, inDraft: false, markedBy: 'counselor' as const }] }
      plans.set(essayId, plan)
      return structuredClone(plan)
    },
    async editPoint(pointId, change) {
      const plan = planOfPoint(pointId)
      plan.points = plan.points.map((p) => (p.id !== pointId ? p : { ...p, ...(change.text !== undefined ? { text: change.text.trim(), madeBy: 'counselor' as const } : {}), ...(change.inDraft !== undefined ? { inDraft: change.inDraft, markedBy: 'counselor' as const } : {}), ...(change.state ? { state: change.state, madeBy: 'counselor' as const } : {}) }))
      return structuredClone(plan)
    },
    async removePoint(pointId) {
      const plan = planOfPoint(pointId)
      plan.points = plan.points.filter((p) => p.id !== pointId)
      return structuredClone(plan)
    },
    async setStep(essayId, step) {
      const plan = { ...(plans.get(essayId) ?? emptyPlan(essayId)), step: { id: id(), ...step, done: false } }
      plans.set(essayId, plan)
      return structuredClone(plan)
    },
    async finishStep(essayId) {
      const plan = { ...(plans.get(essayId) ?? emptyPlan(essayId)), step: undefined }
      plans.set(essayId, plan)
      return structuredClone(plan)
    },
  }
  const planOfPoint = (pointId: string): EssayPlan => {
    const plan = [...plans.values()].find((p) => p.points.some((x) => x.id === pointId))
    if (!plan) throw new Error('That point was not found.')
    return plan
  }

  const linksBackend: LinksBackend = {
    async linksFor(kind, docId) {
      const essays = options.essays()
      const essay = kind === 'essay' ? essays.find((e) => e.id === docId) : undefined
      const stage = (e: PreviewEssayFacts) => STAGE_LABEL[essayStage({ status: e.status, hasText: e.hasText, hasPlan: Boolean(plans.get(e.id)?.pageText.trim()) })]
      const groups = new Map<LinkGroupName, LinkTarget[]>()
      const add = (name: LinkGroupName, item: LinkTarget | undefined) => {
        if (!item) return
        const list = groups.get(name) ?? []
        if (!list.some((x) => x.kind === item.kind && x.id === item.id)) list.push(item)
        groups.set(name, list)
      }
      const target = (end: { kind: LinkKind; id: string }, linkId: string, note?: string): LinkTarget | undefined => {
        if (end.kind === 'essay') {
          const e = essays.find((x) => x.id === end.id)
          return e && { kind: 'essay', id: e.id, title: e.name, note: note ?? stage(e), linkId }
        }
        const s = stories.find((x) => x.id === end.id)
        return s && { kind: 'story', id: s.id, title: s.title, note, linkId }
      }
      for (const l of links) {
        const from = l.from.kind === kind && l.from.id === docId
        const to = l.to.kind === kind && l.to.id === docId
        if (!from && !to) continue
        if (l.relation === 'uses') add(from ? 'Uses' : 'Used in', from ? target(l.to, l.id, 'Planned') : target(l.from, l.id, 'Planned'))
        else if (l.relation === 'started_from') add(from ? 'Started from' : 'Starting point for', target(from ? l.to : l.from, l.id))
        else add('Related', target(from ? l.to : l.from, l.id))
      }
      if (essay?.promptKind) for (const other of essays) if (other.id !== essay.id && other.studentId === essay.studentId && other.promptKind === essay.promptKind) add('Same kind of prompt', { kind: 'essay', id: other.id, title: other.name, note: stage(other) })
      const ORDER: LinkGroupName[] = ['Uses', 'Used in', 'Started from', 'Starting point for', 'Same kind of prompt', 'Related', 'College', 'From meeting']
      return ORDER.filter((name) => groups.has(name)).map((name): LinkGroup => ({ name, items: groups.get(name)! }))
    },
    async add(from, to, relation) {
      if (relation === 'related' && `${from.kind}|${from.id}` > `${to.kind}|${to.id}`) link(to, from, relation)
      else link(from, to, relation)
    },
    async remove(linkId) {
      const i = links.findIndex((l) => l.id === linkId)
      if (i >= 0) links.splice(i, 1)
    },
  }

  return { stories: storiesBackend, plans: planBackend, links: linksBackend, state: { stories, plans, links } }
}
