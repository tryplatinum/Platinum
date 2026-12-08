// `Essays` in the sidebar: the home for every essay of the firm. The layout is
// components/essays/workspace/EssayHomeView.tsx and every row comes from
// src/lib/essayHome.ts (on the queue of src/lib/essayQueue.ts); this file
// reads the facts, keeps the search, status, menus, sort and view in the
// address, and says what each press does. Nothing here calls a model, and
// `Draft a reminder` only opens `Write a message` with a first line: what is
// written there becomes a draft that waits for Approve like any other.
// `New essay` and the cards of `Start a new essay` ask for the student in the
// dialog, then make the essay exactly as a student's Essays tab does. A card
// is one of the firm's essay templates: it fills the dialog in, and the
// essay's plan page starts with the template's starter. `New template` and
// `Save as template` open the Templates page's own form for an essay.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { EssayServerFacts, PromptKind } from '../../../shared/essayWorkspace'
import type { EssayContent } from '../../../shared/templates'
import type { NewEssayInput, NewEssayStart } from '../../components/essays/workspace/contract'
import { EssayHomeView } from '../../components/essays/workspace/EssayHomeView'
import { NewEssayDialog } from '../../components/essays/workspace/NewEssayDialog'
import { rename } from '../../components/files/browser/ops'
import { TemplateEditor, liveTemplates } from '../../components/templates'
import { WriteMessage } from '../../components/messages/WriteMessage'
import { Button, Field, Modal, ModalFooter, Note, inputClass, usePageTitle, useToast } from '../../components/ui'
import { todayISO } from '../../lib/dates'
import { fullName } from '../../lib/derive'
import { essayFacts } from '../../lib/essayFacts'
import { essayHome, readHome, templateFromEssay, type HomeFilters, type HomeRow } from '../../lib/essayHome'
import { essayQueue, reminderLine } from '../../lib/essayQueue'
import { essayFactsBackend } from '../../services/essayFacts'
import { useData, useStore } from '../../store/store'
import { createEssay, newEssayPath, startFromAmong } from './essay/newEssay'

/** List or grid, remembered on this device (lib/deviceData.ts). */
const VIEW_KEY = 'platinum.essays.view'
const savedView = (): 'list' | 'grid' => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

/** The band shows this many of the firm's essay templates; past that, `All templates`. */
const BAND_TEMPLATES = 8

/** The first line of a reminder about this essay. */
const reminderFor = (row: HomeRow) => reminderLine({ studentName: row.studentName, essayName: row.name, ...(row.due ? { when: `due ${row.due}` } : {}) })

export default function EssayQueue() {
  usePageTitle('Essays')
  const data = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [server, setServer] = useState<EssayServerFacts[]>()
  const [more, setMore] = useState(false)
  const [problem, setProblem] = useState<string>()
  const [round, setRound] = useState(0)
  const [remind, setRemind] = useState<HomeRow>()
  const [renaming, setRenaming] = useState<{ row: HomeRow; name: string }>()

  useEffect(() => {
    let live = true
    essayFactsBackend()
      .forAll()
      .then((read) => {
        if (!live) return
        setServer(read.facts)
        setMore(read.more)
        setProblem(undefined)
      })
      .catch(() => live && setProblem('The essays could not be read.'))
    return () => {
      live = false
    }
  }, [round])

  const asked = readHome(params)
  const view = asked.view ?? savedView()
  const essays = useMemo(() => data.students.filter((s) => !s.archived).flatMap((student) => essayFacts({ student, documents: data.documents, colleges: data.colleges, server: server ?? [] })), [data.students, data.documents, data.colleges, server])
  const queue = useMemo(() => essayQueue(essays, todayISO(), new Date().toISOString()), [essays])
  const home = essayHome(essays, queue, asked.filters, asked.sort, todayISO(), new Date().toISOString())

  /** One value of the address changed; the rest kept. */
  const set = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const clear = () => {
    const next = new URLSearchParams(params)
    for (const key of ['q', 'status', 'student', 'college', 'due'] satisfies (keyof HomeFilters)[]) next.delete(key)
    setParams(next, { replace: true })
  }
  const chooseView = (next: 'list' | 'grid') => {
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Private mode: the address still holds it.
    }
    set('view', next)
  }

  // ── New essay: the student is chosen in the dialog ──
  const account = useStore((s) => s.account)
  const addDocument = useStore((s) => s.addDocument)
  const [creating, setCreating] = useState<{ studentId?: string; start?: NewEssayStart; planStarter?: string }>()
  const [busy, setBusy] = useState(false)
  const [told, setTold] = useState<string>()
  const students = useMemo(() => data.students.filter((s) => !s.archived).map((s) => ({ id: s.id, name: fullName(s) })).sort((a, b) => a.name.localeCompare(b.name)), [data.students])
  const chosen = creating?.studentId ? data.students.find((s) => s.id === creating.studentId) : undefined
  const colleges = useMemo(() => (chosen ? data.colleges.filter((c) => c.studentId === chosen.id).map((c) => ({ id: c.id, name: c.name })) : []), [data.colleges, chosen])
  const chosenEssays = useMemo(() => (chosen ? essayFacts({ student: chosen, documents: data.documents, colleges: data.colleges, server: server ?? [] }) : []), [chosen, data.documents, data.colleges, server])
  const create = async (input: NewEssayInput) => {
    if (account.status !== 'ready' || !chosen) return
    setBusy(true)
    const made = await createEssay({ studentId: chosen.id, who: { firmId: account.firmId, userId: account.userId }, colleges: data.colleges, addDocument, input, ...(creating?.planStarter ? { planStarter: creating.planStarter } : {}) })
    setBusy(false)
    setCreating(undefined)
    if (made.note) {
      setTold(made.note)
      setRound((n) => n + 1)
      return
    }
    void navigate(newEssayPath(chosen.id, made.id))
  }
  const startNew = (start?: NewEssayStart, planStarter?: string) => {
    setTold(undefined)
    setCreating({ ...(start ? { start } : {}), ...(planStarter ? { planStarter } : {}) })
  }

  // `Start a new essay`: the firm's essay templates in the library's order (nothing records a template's use), at most eight.
  const [editing, setEditing] = useState<{ start?: EssayContent }>()
  const essayTemplates = liveTemplates(data, ['essay'])
  const starts = essayTemplates.slice(0, BAND_TEMPLATES).map((t) => ({ id: t.id, name: t.name }))
  const startFrom = (id: string) => {
    const t = essayTemplates.find((x) => x.id === id)
    if (!t || students.length === 0) return
    const c = t.content as EssayContent
    startNew({ promptKind: c.promptKind, ...(c.prompt ? { prompt: c.prompt } : {}), ...(c.limit ? { limit: c.limit.max, limitUnit: c.limit.unit } : {}) }, c.planStarter)
  }

  const open = useCallback((row: HomeRow, tab?: 'chat' | 'plan') => void navigate(`/app/students/${row.studentId}/essays/${row.essayId}${tab ? `?tab=${tab}` : ''}`), [navigate])

  return (
    <>
      {told && (
        <Note tone="warn" role="alert">
          {told}
        </Note>
      )}
      <EssayHomeView
        home={home}
        filters={asked.filters}
        sort={asked.sort}
        view={view}
        starts={starts}
        loading={!server && !problem}
        problem={problem}
        onRetry={() => (setProblem(undefined), setRound((n) => n + 1))}
        onSearch={(q) => set('q', q || undefined)}
        onStatus={(s) => set('status', s === 'all' ? undefined : s)}
        onStudent={(id) => set('student', id)}
        onCollege={(c) => set('college', c)}
        onDue={(d) => set('due', d)}
        onClear={clear}
        onSort={(s) => set('sort', s === 'edit' ? undefined : s)}
        onView={chooseView}
        onOpen={open}
        onNewEssay={students.length > 0 ? () => startNew() : undefined}
        onStart={startFrom}
        onNewTemplate={() => setEditing({})}
        onAllTemplates={essayTemplates.length > BAND_TEMPLATES ? () => void navigate('/app/templates?kind=essay') : undefined}
        onSaveTemplate={(row) => setEditing({ start: templateFromEssay(row) })}
        onOpenPlan={(row) => void navigate(`/app/students/${row.studentId}/essays/${row.essayId}?doc=plan`)}
        onGoToStudent={(row) => void navigate(`/app/students/${row.studentId}`)}
        onRename={(row) => setRenaming({ row, name: row.name })}
        onRemind={setRemind}
      />
      {more && <p className="text-caption text-muted">Only the first students’ essays are shown.</p>}
      {creating && (
        <NewEssayDialog
          start={creating.start}
          studentFirstName={chosen?.firstName ?? ''}
          students={students}
          studentId={creating.studentId}
          onStudent={(studentId) => setCreating({ ...creating, studentId: studentId || undefined })}
          colleges={colleges}
          startFrom={(kind: PromptKind) => startFromAmong(chosenEssays, kind)}
          busy={busy}
          onClose={() => !busy && setCreating(undefined)}
          onCreate={(input) => void create(input)}
        />
      )}
      {renaming && (
        <Modal title={`Rename “${renaming.row.name}”`} onClose={() => setRenaming(undefined)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const doc = data.documents.find((d) => d.id === renaming.row.essayId)
              const name = renaming.name
              setRenaming(undefined)
              if (!doc) return
              rename(doc, name).then(
                () => toast('Renamed.'),
                (err: unknown) => toast(err instanceof Error ? err.message : 'It could not be renamed.'),
              )
            }}
          >
            <Field label="Title">
              <input className={inputClass} data-autofocus maxLength={200} value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
            </Field>
            <ModalFooter className="mt-2">
              <Button onClick={() => setRenaming(undefined)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!renaming.name.trim()}>
                Save
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {editing && <TemplateEditor kind="essay" {...(editing.start ? { start: editing.start } : {})} onClose={() => setEditing(undefined)} />}
      {remind && <WriteMessage studentId={remind.studentId} startBody={reminderFor(remind)} onClose={() => setRemind(undefined)} onMade={(c) => void navigate(`/app/messages?c=${encodeURIComponent(c)}`)} />}
    </>
  )
}
