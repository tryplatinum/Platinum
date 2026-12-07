// The plan page of one essay, as a counselor works on it: the bar that takes
// the toolbar's place and the 680px column under it. The layout is
// components/essays/workspace/PlanPage.tsx; this file reads the page, saves it
// on `Save plan`, offers the student's stories after `@`, and puts what the
// assistant returns at the end of the page as notes.
//
// What the assistant adds is a note about what the essay could draw on, with
// where it came from; it is never a sentence for the essay. A person can edit
// or delete a note like any other text. `Pull in stories` makes no model call:
// it lists the kept stories as links. Saving the page calls no model either.
// `Dig deeper` on the selection bar puts one question to ask the student
// right under the selected line's paragraph, with an empty line for the answer.
// `She lit up` marks the selected paragraphs (a bar in the margin); the build
// lists a point from a marked line before the others. `/` on an empty line
// opens a menu of exercises (lines to type into, no model call) and of the
// assistant's items, among them `Threads in this page`: a strip of pills under
// the page that tint the lines of a thread (never saved).

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { emptyParagraph, type EssayDoc, type EssayPlan, type ParagraphBlock, type Story } from '../../../../shared/essayWorkspace'
import { angleSources } from '../../../components/essays/aiSources'
import { EssaySurface } from '../../../components/essays/editor/EssaySurface'
import { SelectionBar } from '../../../components/essays/editor/SelectionBar'
import type { Box } from '../../../components/essays/editor/types'
import { useEssayEditor } from '../../../components/essays/editor/useEssayEditor'
import { PlanBar, PlanColumn } from '../../../components/essays/workspace/PlanPage'
import { SlashMenu } from '../../../components/essays/workspace/SlashMenu'
import { StoryPicker } from '../../../components/essays/workspace/StoryPicker'
import { useConfirm } from '../../../components/ui'
import { useLeaveGuard } from '../../../components/unsaved'
import { editWhen } from '../../../lib/essayProgress'
import { AiFailure, AiUnavailable, callEssayAi } from '../../../services/aiClient'
import { planBackend } from '../../../services/essayPlan'
import { readStories, storiesBackend } from '../../../services/stories'
import { useData } from '../../../store/store'
import type { Student, StudentDocument } from '../../../types'
import { LinkDialog } from './LinkDialog'
import { ASK_ITEM, THREADS_ITEM, THREADS_MIN_LINES, filterSlash, keepWordsAsStory, ownLines, slashChoice, slashGroups } from './planTools'

const LEAVE = { title: 'Leave without saving?', body: 'What you changed on the plan page since it was last saved will be lost.', action: 'Leave' }
const blockId = () => crypto.randomUUID().slice(0, 8)
/** The first `n` words, for a title. */
export const firstWords = (text: string, n: number) => text.trim().split(/\s+/).slice(0, n).join(' ')
// As the mock has it: an empty paragraph follows the notes, so the next words typed are the person's own and not part of a note.
const afterNotes = (blocks: ParagraphBlock[]): ParagraphBlock[] => (blocks.length ? [...blocks, emptyParagraph(blockId())] : blocks)
/** The caption of the note `What is missing?` adds when the page's direction is a widely used topic. */
const COMMON_TOPIC = 'Common topic'
const said = (e: unknown, fallback: string) => (e instanceof AiFailure || e instanceof AiUnavailable ? e.message : e instanceof Error && e.message ? e.message : fallback)

/** One note the assistant returned, as a paragraph of the page with where it came from. */
export function noteBlock(text: string, from: string, id: string): ParagraphBlock {
  return { ...emptyParagraph(id), noteSource: from.slice(0, 200), runs: [{ text }] } as ParagraphBlock
}

/**
 * `What is missing?` as note blocks: the missing notes, then the `Common topic` note when there is one, right
 * after them. Its own caption shows because its source differs from the note before it (schema.ts `noteHeads`).
 */
export function missingBlocks(notes: readonly { text: string; from: string }[], newId: () => string): ParagraphBlock[] {
  const common = notes.filter((n) => n.from === COMMON_TOPIC)
  const rest = notes.filter((n) => n.from !== COMMON_TOPIC)
  return [...rest, ...common].map((n) => noteBlock(n.text, n.from, newId()))
}

/** The kept stories as one note: each story's name, linked, on one line. */
export function storiesBlocks(stories: readonly Pick<Story, 'id' | 'title'>[], from: string, newId: () => string): ParagraphBlock[] {
  if (stories.length === 0) return []
  const runs = stories.flatMap((s, i) => [{ text: s.title, link: `story:${s.id}` }, { text: i === stories.length - 1 ? '.' : '. ' }])
  return [{ ...emptyParagraph(newId()), noteSource: from, runs } as ParagraphBlock]
}

export interface PlanDoc {
  /** The plan as last read or saved. Undefined until it is read, or when it cannot be. */
  plan?: EssayPlan
  /** The page has words nobody has saved. */
  dirty: boolean
  /** The bar in the toolbar's place, and the column in the middle. Only while `active`. */
  bar: ReactNode
  middle: ReactNode
  /** The assistant is reading the page and the draft: the Plan tab shows its one line. */
  building: boolean
  /** A change to a point or the step is being saved. */
  busy: boolean
  /** Why the last change to the built plan could not be saved, in words. */
  planProblem?: string
  /** `Rebuild` and `Try again`. */
  rebuild: () => void
  /** A change to the built plan: a point added, renamed, marked or removed, the step set or finished. */
  change: (run: (backend: ReturnType<typeof planBackend>) => Promise<EssayPlan>) => void
  /** A note for the end of the page, from the Assistant tab. Not saved until the person saves the plan. */
  addNote: (text: string, from: string) => void
}

export function usePlanDoc({ student, essay, active, onLeave, onStory, onSaved, fresh }: { student: Student; essay: StudentDocument; /** The plan page fills the middle. */ active: boolean; /** Back to the draft. `saved`: by `Save plan`, so the rail shows the Plan tab. */ onLeave: (saved: boolean) => void; /** A story named on the page was pressed. */ onStory: (id: string) => void; onSaved?: (plan: EssayPlan) => void; /** The essay was just made: a page it started with (an essay template's starter) is not built on opening. */ fresh?: boolean }): PlanDoc {
  const data = useData()
  const confirm = useConfirm()
  const [plan, setPlan] = useState<EssayPlan>()
  const [stories, setStories] = useState<Story[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState<'ideas' | 'missing' | 'dig' | 'threads'>()
  const [assistProblem, setAssistProblem] = useState<string>()
  const [at, setAt] = useState<Box>()
  const [reading, setReading] = useState(true)
  const [building, setBuilding] = useState(false)
  const [changing, setChanging] = useState(false)
  const [planProblem, setPlanProblem] = useState<string>()
  const [dialog, setDialog] = useState<'link'>()
  const [slash, setSlash] = useState<{ at: Box; query: string; active?: string }>()
  const [threads, setThreads] = useState<{ list: { name: string; lineIds: string[] }[]; pressed?: number }>()
  const slashKeyRef = useRef<(key: 'ArrowDown' | 'ArrowUp' | 'Enter') => boolean>(() => false)
  /** The page as it was read: what a save is put together with, so someone else's paragraphs saved since are kept. */
  const base = useRef<EssayDoc | undefined>(undefined)
  /** The page as the editor holds it right after a read or a save. */
  const clean = useRef('')
  const docNow = useRef<() => EssayDoc>(() => ({ blocks: [] }))

  const { editor, now, handle } = useEssayEditor({
    doc: { blocks: [] },
    groups: 'page',
    // Not while the page is being read: words typed then would be replaced by the read.
    editable: active && plan !== undefined && !saving && !reading,
    placeholder: `Write whatever you are thinking. What should this essay say about ${student.firstName}? Which stories, what to avoid, how it could end. No format needed: when you save, the assistant turns this into a summary and a checklist, and tracks it against the draft.`,
    // Only words that differ from the page as read or saved are a change: opening the page leaves it clean.
    onChange: (doc) => {
      setDirty(JSON.stringify(doc.blocks) !== clean.current)
      // An edit takes the threads' tint off (the editor drops it); no pill stays pressed.
      setThreads((had) => (had?.pressed === undefined ? had : { ...had, pressed: undefined }))
    },
    onStory,
    onLinkKey: () => setDialog('link'),
    onAt: (box) => setAt(box),
    // `/` on an empty line: the menu at the caret. A student's page has no menu.
    onSlash: (open) => setSlash((had) => (open ? { ...open, active: had?.active } : undefined)),
    onSlashKey: (key) => slashKeyRef.current(key),
    // `She lit up` marks are the counselor's: drawn here, never on the student's page.
    drawLit: true,
  })

  // A just-made essay is not refreshed on opening: making an essay starts no build.
  const refreshed = useRef(fresh === true)
  const buildingRef = useRef(false)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  docNow.current = handle.getDoc
  const editorSetDoc = handle.setDoc
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  // Words on the page that nobody has saved: closing the tab or going elsewhere asks first.
  useLeaveGuard(dirty, LEAVE, { samePage: true })
  const setDoc = useCallback(
    (doc: EssayDoc) => {
      editorSetDoc(doc)
      clean.current = JSON.stringify(docNow.current().blocks)
    },
    [editorSetDoc],
  )
  const read = useCallback(async () => {
    setReading(true)
    try {
      const got = await planBackend().get(essay.id)
      // Words typed while it was being read stay: the read is not laid over them.
      if (dirtyRef.current) return
      base.current = got.page
      setPlan(got)
      setDoc(got.page)
      setDirty(false)
      setProblem(undefined)
      // Opening the essay: the page is read by the assistant when it changed since the last build (a student added to it), and the points are checked when the draft has a new version.
      // Not while a build is already on its way (Save plan started one): two at once each wrote their own points.
      if (!refreshed.current && !buildingRef.current && got.pageText.trim()) {
        refreshed.current = true
        const waits = (!got.builtAt || got.changedSinceBuild) && got.buildProblem !== 'failed'
        if (waits) setBuilding(true)
        void planBackend()
          .refresh(essay.id)
          .then((next) => !dirtyRef.current && setPlan((had) => ({ ...next, page: had?.page ?? next.page })))
          .catch(() => {})
          .finally(() => setBuilding(false))
      }
    } catch {
      setProblem('The plan could not be read. Check the connection and open it again.')
    } finally {
      setReading(false)
    }
  }, [essay.id, setDoc])
  /** The build, after a save or on `Rebuild`. The page is already saved: a build that fails leaves it so. */
  const build = useCallback(() => {
    // This build reads the page as it is now: opening the tab has nothing left to refresh.
    refreshed.current = true
    buildingRef.current = true
    setBuilding(true)
    setPlanProblem(undefined)
    void planBackend()
      .build(essay.id)
      .then((next) => {
        setPlan((had) => ({ ...next, page: had?.page ?? next.page }))
        onSavedRef.current?.(next)
      })
      .catch((e: unknown) => setPlanProblem(e instanceof Error && e.message ? e.message : 'The plan could not be built. The page is saved; try again in a moment.'))
      .finally(() => {
        buildingRef.current = false
        setBuilding(false)
      })
  }, [essay.id])
  const change = useCallback((run: (backend: ReturnType<typeof planBackend>) => Promise<EssayPlan>) => {
    setChanging(true)
    setPlanProblem(undefined)
    void run(planBackend())
      .then((next) => setPlan((had) => ({ ...next, page: had?.page ?? next.page })))
      .catch((e: unknown) => setPlanProblem(e instanceof Error && e.message ? e.message : 'That could not be saved. Try again.'))
      .finally(() => setChanging(false))
  }, [])
  // Read once for the Plan tab, and again each time the page is opened, unless words are waiting on it.
  useEffect(() => {
    if (!dirtyRef.current) void read()
    if (active) void readStories(student.id).then(setStories)
  }, [active, read, student.id])

  const kept = stories.filter((s) => s.status === 'kept')

  const save = async () => {
    if (saving) return
    setSaving(true)
    setProblem(undefined)
    try {
      const saved = await planBackend().savePage(essay.id, handle.getDoc(), base.current)
      base.current = saved.page
      setPlan(saved)
      setDoc(saved.page)
      setDirty(false)
      onSaved?.(saved)
      // Saving was the yes: the assistant reads the page and the draft, and the tab shows the built plan.
      // Started before the page is left, so the read that leaving sets off does not start a second build.
      build()
      closeThreads()
      onLeave(true)
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'The plan could not be saved. Your words are still here; try again in a moment.')
    } finally {
      setSaving(false)
    }
  }
  const closeThreads = () => {
    setThreads(undefined)
    handle.tint(undefined)
  }
  const cancel = async () => {
    if (dirty) {
      const yes = await confirm(LEAVE)
      if (!yes) return
      if (base.current) setDoc(base.current)
      setDirty(false)
    }
    closeThreads()
    onLeave(false)
  }

  const assist = async (what: 'ideas' | 'missing') => {
    if (busy) return
    setBusy(what)
    setAssistProblem(undefined)
    try {
      if (what === 'ideas') {
        const reply = await callEssayAi('planIdeas', { documentId: essay.id, studentFirstName: student.firstName, sources: angleSources(data, student) })
        if (reply.notes.length === 0) setAssistProblem(`Nothing in ${student.firstName}’s notes and profile stood out for this prompt.`)
        else handle.append({ blocks: afterNotes(reply.notes.map((n) => noteBlock(n.text, n.from, blockId()))) })
      } else {
        const reply = await callEssayAi('planMissing', { documentId: essay.id, page: handle.cleanText().text.slice(0, 12_000) })
        if (reply.notes.length === 0) setAssistProblem('Nothing the prompt asks for looks missing.')
        else handle.append({ blocks: afterNotes(missingBlocks(reply.notes, blockId)) })
      }
    } catch (e) {
      setAssistProblem(said(e, 'The assistant could not answer. Try again in a moment.'))
    } finally {
      setBusy(undefined)
    }
  }
  /**
   * `Dig deeper`: one question about the selected line, as a note right under its paragraph (found by its
   * block id when it lands, so typing elsewhere meanwhile is fine), with an empty paragraph after it for the answer.
   */
  const dig = () => {
    const line = handle.selectedBlock()
    const text = line?.text.trim()
    if (line && text) void ask(line.id, text, 'after')
  }
  /** One question about `line`: under the paragraph `anchor` (`Dig deeper`), or in its place while it is still empty (the `/` menu). */
  const ask = async (anchor: string, line: string, where: 'after' | 'at') => {
    if (busy) return
    setBusy('dig')
    setAssistProblem(undefined)
    try {
      // The page as it is now holds the earlier questions, so the next one is a different one.
      const reply = await callEssayAi('planDig', { documentId: essay.id, page: handle.cleanText().text.slice(0, 12_000), line: line.slice(0, 600) })
      const question = reply.notes[0]
      const blocks = question ? { blocks: [noteBlock(question.text, `Ask ${student.firstName}`, blockId()), emptyParagraph(blockId())] } : undefined
      if (blocks) (where === 'after' ? handle.insertAfter : handle.insertAt)(anchor, blocks)
    } catch (e) {
      setAssistProblem(said(e, 'The assistant could not answer. Try again in a moment.'))
    } finally {
      setBusy(undefined)
    }
  }
  /** A row of the `/` menu was picked: an exercise's lines in place of the `/`, or a question about the nearest line above. */
  const pickSlash = (id: string) => {
    if ((id === ASK_ITEM || id === THREADS_ITEM) && busy) return
    // `Threads in this page` with too few lines of the counselor's own: the row says so, and nothing is asked.
    const lines = id === THREADS_ITEM ? ownLines(handle.getDoc()) : []
    if (id === THREADS_ITEM && lines.length < THREADS_MIN_LINES) return
    const took = handle.slashTake()
    setSlash(undefined)
    if (!took) return
    const choice = slashChoice(id, blockId)
    if (choice?.kind === 'exercise') return handle.insertAt(took.blockId, choice.doc, choice.caret)
    if (choice?.kind === 'ask') {
      // The nearest paragraph above that has words, or the whole page when there is none.
      const line = took.above ?? handle.cleanText().text.trim()
      if (line) void ask(took.blockId, line, 'at')
    }
    if (choice?.kind === 'threads') void findThreads(lines)
  }
  /** `Threads in this page`: the strip under the page. Nothing on the page is changed. */
  const findThreads = async (lines: { id: string; text: string }[]) => {
    setBusy('threads')
    setAssistProblem(undefined)
    closeThreads()
    try {
      const reply = await callEssayAi('planThreads', { documentId: essay.id, lines })
      if (reply.threads.length === 0) setAssistProblem('No threads stood out on this page yet.')
      else setThreads({ list: reply.threads })
    } catch (e) {
      setAssistProblem(said(e, 'The assistant could not answer. Try again in a moment.'))
    } finally {
      setBusy(undefined)
    }
  }
  const pressThread = (i: number) => {
    const next = threads?.pressed === i ? undefined : i
    setThreads((had) => had && { ...had, pressed: next })
    handle.tint(next === undefined ? undefined : threads?.list[next]?.lineIds)
  }
  const slashShown = slash ? filterSlash(slashGroups(student.firstName, ownLines(handle.getDoc()).length), slash.query) : []
  const slashItems = slashShown.flatMap((g) => g.items.map((i) => i.id))
  const slashActive = slash?.active && slashItems.includes(slash.active) ? slash.active : slashItems[0]
  slashKeyRef.current = (key) => {
    if (!slash || !slashActive) return false
    if (key === 'Enter') pickSlash(slashActive)
    else {
      const i = slashItems.indexOf(slashActive)
      const next = slashItems[(i + (key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length]
      setSlash({ ...slash, active: next })
    }
    return true
  }
  /**
   * `Keep these words as a new story`: a kept story with the selected words as its body, through the same
   * service as the Stories view, then linked as picking a story links it (the link row is written on `Save plan`).
   * The words are a person's own; no model is asked. Answers the service's sentence when it cannot be saved.
   */
  const keepAsStory = async (title: string, words: string): Promise<string | undefined> => {
    const made = await keepWordsAsStory(
      {
        add: async (studentId, story) => {
          const saved = await storiesBackend().add(studentId, story)
          setStories((had) => [...had, saved])
          return saved
        },
        link: (story) => {
          setAt(undefined)
          handle.linkStory(story)
        },
      },
      student.id,
      title,
      words,
    )
    return made.problem
  }
  // Words selected when the picker opened from `Link a story`; `@` opens it with none.
  const keepWords = at ? handle.selectedQuote()?.quote.trim() || undefined : undefined
  const pullStories = () => {
    setAssistProblem(undefined)
    if (kept.length === 0) return setAssistProblem(`${student.firstName} has no kept stories yet. Add one from the Stories view.`)
    handle.append({ blocks: afterNotes(storiesBlocks(kept, `From ${student.firstName}’s stories`, blockId)) })
  }

  const limit = essay.wordLimit ? `${essay.wordLimit} words` : undefined
  const state = saving ? 'Saving…' : dirty ? 'Not saved' : plan?.savedAt ? `Saved ${editWhen(plan.savedAt, new Date().toISOString()).replace(/^Edited /, '')}` : 'Not saved'

  const addNote = (text: string, from: string) => handle.append({ blocks: afterNotes([noteBlock(text, from, blockId())]) })
  const rest = { building, busy: changing, planProblem, rebuild: build, change, addNote }
  if (!active) return { plan, dirty, bar: null, middle: null, ...rest }
  return {
    plan,
    dirty,
    ...rest,
    bar: <PlanBar essayName={essay.name} sharedLine={essay.sharedWithStudent ? `${student.firstName} can read and add to this` : undefined} save={problem ? 'Not saved' : state} busy={saving} onCancel={() => void cancel()} onSave={() => void save()} />,
    middle: (
      <>
        <PlanColumn prompt={essay.essayPrompt} limit={limit} assistant={{ studentFirstName: student.firstName, busy, problem: assistProblem ?? problem, onIdeas: () => void assist('ideas'), onStories: pullStories, onMissing: () => void assist('missing'), ...(threads ? { threads: { items: threads.list.map((t) => ({ name: t.name, count: t.lineIds.length })), pressed: threads.pressed, onPress: pressThread, onClose: closeThreads } } : {}) }}>
          <EssaySurface editor={editor} groups="page" label={`${essay.name}, the plan`} />
          <SelectionBar now={now} handle={handle} onLink={() => setDialog('link')} onStory={(box) => setAt(box)} dig={{ busy: busy === 'dig', disabled: busy !== undefined && busy !== 'dig', onPress: () => void dig() }} lit={{ studentFirstName: student.firstName }} />
        </PlanColumn>
        {slash && slashActive && <SlashMenu at={slash.at} groups={slashShown} active={slashActive} onPick={pickSlash} onActive={(id) => setSlash((had) => had && { ...had, active: id })} />}
        {at && <StoryPicker at={at} stories={kept.map((s) => ({ id: s.id, title: s.title }))} onPick={(story) => (setAt(undefined), handle.linkStory(story))} onClose={() => setAt(undefined)} {...(keepWords ? { keep: { title: firstWords(keepWords, 6), onKeep: (title: string) => keepAsStory(title, keepWords) } } : {})} />}
        {dialog === 'link' && <LinkDialog current={now.link} onSet={(href) => handle.setLink(href)} onClose={() => setDialog(undefined)} />}
      </>
    ),
  }
}
