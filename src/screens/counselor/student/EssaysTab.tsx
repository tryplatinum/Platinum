// A student's Essays tab: the whole application at a glance (`Essays`) and the
// student's material (`Stories`). This file puts the data together and says
// what a press does; the screens themselves are the layout parts in
// components/essays/workspace. Which view, the grouping and the filter are in
// the address, so Back returns to exactly the last view.
//
// Nothing here calls a model: `New essay` saves what the counselor typed, and
// "Start from" carries the other essay's own text over.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { EssayServerFacts, PromptKind, Story } from '../../../../shared/essayWorkspace'
import type { EssayGroupBy, EssayListFilter, NewEssayInput, StoryFilter } from '../../../components/essays/workspace/contract'
import { useDocPeek } from '../../../components/essays/workspace/docPeek'
import { EssaysView } from '../../../components/essays/workspace/EssaysView'
import { NewEssayDialog } from '../../../components/essays/workspace/NewEssayDialog'
import { StoriesView } from '../../../components/essays/workspace/StoriesView'
import { StudentEssaysFrame } from '../../../components/essays/workspace/StudentEssaysFrame'
import { Note } from '../../../components/ui'
import { todayISO } from '../../../lib/dates'
import { fullName } from '../../../lib/derive'
import { essayFacts } from '../../../lib/essayFacts'
import { missingColleges, stageOf } from '../../../lib/essayProgress'
import { essayFactsBackend, readEssayFacts } from '../../../services/essayFacts'
import { linksBackend, readLinks } from '../../../services/essayLinks'
import { essayBackend } from '../../../services/essays'
import { startEssayFrom } from '../../../services/essayStart'
import { readStories, storiesBackend } from '../../../services/stories'
import { useData, useStore } from '../../../store/store'
import type { Student } from '../../../types'
import { DocPeek } from '../essay/DocPeek'

const GROUPS: readonly EssayGroupBy[] = ['deadline', 'college', 'kind']
const FILTERS: readonly EssayListFilter[] = ['all', 'needs_you', 'waiting', 'stalled']
const STORY_FILTERS: readonly StoryFilter[] = ['all', 'unused', 'suggested']
const oneOf = <T extends string>(all: readonly T[], value: string | null, fallback: T): T => ((all as readonly string[]).includes(value ?? '') ? (value as T) : fallback)

/** How far along an essay is, for choosing which to start from: the furthest along first. */
const STAGE_ORDER = ['final', 'revising', 'drafting', 'planning', 'not_started']

export default function EssaysTab({ student }: { student: Student }) {
  const data = useData()
  const account = useStore((s) => s.account)
  const addDocument = useStore((s) => s.addDocument)
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const peek = useDocPeek(student.id)

  const view = params.get('view') === 'stories' ? 'stories' : 'essays'
  const groupBy = oneOf(GROUPS, params.get('group'), 'deadline')
  const filter = oneOf(FILTERS, params.get('filter'), 'all')
  const storyFilter = oneOf(STORY_FILTERS, params.get('stories'), 'all')
  /** A choice the person makes is a step Back undoes; the default leaves the address clean. */
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) next.delete(key)
      else next.set(key, value)
    }
    setParams(next)
  }

  // An old link to one essay in this tab goes to the essay's page.
  const old = params.get('essay')
  useEffect(() => {
    if (old) void navigate(`/app/students/${student.id}/essays/${old}`, { replace: true })
  }, [old, navigate, student.id])

  // ── What only the server knows, read again when the tab is opened or something here changed it ──
  const [server, setServer] = useState<EssayServerFacts[]>([])
  const [stories, setStories] = useState<Story[]>([])
  const [usedIn, setUsedIn] = useState<Record<string, { id: string; name: string }[]>>({})
  const [turn, setTurn] = useState(0)
  const reload = useCallback(() => setTurn((n) => n + 1), [])
  const essayCount = data.documents.filter((d) => d.kind === 'essay' && d.studentId === student.id).length
  useEffect(() => {
    let live = true
    void readEssayFacts(student.id).then((facts) => live && setServer(facts))
    return () => {
      live = false
    }
  }, [student.id, turn, essayCount])
  // The stories are read again when the peek closes: a story may have been changed, kept or removed in it.
  const peeking = peek.target?.kind === 'story' ? peek.target.id : undefined
  useEffect(() => {
    if (peeking) return
    let live = true
    void (async () => {
      const list = await readStories(student.id)
      if (!live) return
      setStories(list)
      const uses = await Promise.all(
        list.map(async (s) => {
          const groups = await readLinks('story', s.id)
          return [s.id, (groups.find((g) => g.name === 'Used in')?.items ?? []).filter((t) => t.kind === 'essay').map((t) => ({ id: t.id, name: t.title }))] as const
        }),
      )
      if (live) setUsedIn(Object.fromEntries(uses))
    })()
    return () => {
      live = false
    }
  }, [student.id, turn, peeking])

  const essays = useMemo(() => essayFacts({ student, documents: data.documents, colleges: data.colleges, server }), [student, data.documents, data.colleges, server])
  const colleges = useMemo(() => data.colleges.filter((c) => c.studentId === student.id).map((c) => ({ id: c.id, name: c.name })), [data.colleges, student.id])
  const today = todayISO()

  // ── New essay ──
  const [creating, setCreating] = useState<{ collegeId?: string }>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [told, setTold] = useState<string>()
  const startFrom = (kind: PromptKind) => {
    const same = essays.filter((e) => e.promptKind === kind && e.count > 0).sort((a, b) => STAGE_ORDER.indexOf(stageOf(a)) - STAGE_ORDER.indexOf(stageOf(b)))
    return same[0] && { id: same[0].id, name: same[0].name }
  }
  const create = async (input: NewEssayInput) => {
    if (account.status !== 'ready') return
    setBusy(true)
    setProblem(undefined)
    const college = input.collegeId ? data.colleges.find((c) => c.id === input.collegeId && c.studentId === student.id) : undefined
    const id = addDocument({
      studentId: student.id,
      name: input.name,
      kind: 'essay',
      addedBy: 'counselor',
      essayGroup: 'college',
      ...(college ? { collegeId: college.id, target: college.name } : {}),
      essayPrompt: input.prompt || undefined,
      wordLimit: input.limit,
    })
    let note: string | undefined
    try {
      await essayFactsBackend().setDetails(id, { promptKind: input.promptKind, limitUnit: input.limitUnit, ...(input.deadline ? { deadline: input.deadline } : {}) })
    } catch {
      note = 'The essay was made. Its prompt kind and deadline could not be saved; set them again from the essay.'
    }
    if (input.startFromId) {
      const started = await startEssayFrom(essayBackend(), linksBackend(), { firmId: account.firmId, userId: account.userId }, { studentId: student.id, essayId: id, fromEssayId: input.startFromId })
      if (started.kind === 'failed') note = 'The essay was made, but the other essay’s draft could not be carried over. Open it and paste the text in.'
      else if (started.kind === 'nothing_to_start_from') note = 'The essay was made empty: the other essay has no text now.'
    }
    setBusy(false)
    setCreating(undefined)
    if (note) {
      setTold(note)
      reload()
      return
    }
    // A new essay opens on its own page: the empty draft, the rail on Plan, and its Google Doc made.
    void navigate(`/app/students/${student.id}/essays/${id}?tab=plan&new=1`)
  }

  // ── Stories ──
  const act = async (run: () => Promise<unknown>, failed: string) => {
    setTold(undefined)
    try {
      await run()
    } catch (error) {
      setTold(error instanceof Error && error.message ? error.message : failed)
    }
    reload()
  }
  // Where a document opened from here goes back to: this tab as it is now.
  const here = { label: `${fullName(student)}, Essays`, to: `${location.pathname}${location.search}` }

  return (
    <>
      <StudentEssaysFrame view={view} onView={(next) => set({ view: next === 'stories' ? 'stories' : undefined })} onNewEssay={() => (setProblem(undefined), setCreating({}))}>
        {told && (
          <div className="mt-4">
            <Note tone="warn" role="alert">
              {told}
            </Note>
          </div>
        )}
        <div className="mt-4">
          {view === 'essays' ? (
            <EssaysView
              studentFirstName={student.firstName}
              essays={essays}
              today={today}
              now={new Date().toISOString()}
              groupBy={groupBy}
              onGroupBy={(by) => set({ group: by === 'deadline' ? undefined : by })}
              filter={filter}
              onFilter={(f) => set({ filter: f === 'all' ? undefined : f })}
              missing={missingColleges(essays, colleges)}
              onOpen={(id) => void navigate(`/app/students/${student.id}/essays/${id}`)}
              onOpenPlan={(id) => void navigate(`/app/students/${student.id}/essays/${id}?doc=plan`)}
              onPeek={(id) => peek.open({ kind: 'essay', id }, here)}
              onNewEssay={(collegeId) => (setProblem(undefined), setCreating({ collegeId }))}
            />
          ) : (
            <StoriesView
              studentFirstName={student.firstName}
              stories={stories}
              usedIn={usedIn}
              filter={storyFilter}
              onFilter={(f) => set({ stories: f === 'all' ? undefined : f })}
              onOpen={(id) => peek.open({ kind: 'story', id }, here)}
              onOpenSource={(story) => story.meetingId && void navigate(`/app/students/${student.id}/meetings/${story.meetingId}`)}
              onOpenEssay={(id) => void navigate(`/app/students/${student.id}/essays/${id}`)}
              onKeepAll={(ids) => void act(() => Promise.all(ids.map((id) => storiesBackend().keep(id))), 'The stories could not be kept. Try again.')}
              onReview={() => set({ stories: 'suggested' })}
              onAdd={() =>
                void act(async () => {
                  const made = await storiesBackend().add(student.id, { title: 'New story' })
                  peek.open({ kind: 'story', id: made.id }, here)
                }, 'The story could not be added. Try again.')
              }
            />
          )}
        </div>
      </StudentEssaysFrame>
      {creating && <NewEssayDialog studentFirstName={student.firstName} colleges={colleges} collegeId={creating.collegeId} startFrom={startFrom} busy={busy} problem={problem} onClose={() => !busy && setCreating(undefined)} onCreate={(input) => void create(input)} />}
      <DocPeek student={student} from={here} />
    </>
  )
}
