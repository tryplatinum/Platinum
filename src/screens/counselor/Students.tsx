// The Students page: a line about the whole caseload, views as tabs with
// counts (`?view=`), then the student table with search, sortable headings
// (`?sort=`, `?dir=`) and "Add student". Archived students are listed below and
// can be restored. The views and the sorting are in lib/studentViews.ts.

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { StudentFormModal } from '../../components/forms'
import { StudentTable } from '../../components/StudentTable'
import { ApplyTemplate, TemplatePicker } from '../../components/templates'
import type { Template } from '../../types'
import { Button, Card, Empty, PageHeader, Tabs, cx, inputBase, usePageTitle, useTab } from '../../components/ui'
import { formatDateLong, todayISO } from '../../lib/dates'
import { classLabel, fullName, summarizeAll } from '../../lib/derive'
import { inboxCount } from '../../lib/inbox'
import { STUDENT_SORTS, firstDir, inView, isStudentSort, sortStudents, studentViews, type SortDir, type StudentSortKey } from '../../lib/studentViews'
import { useData, useStore } from '../../store/store'

export default function Students() {
  const data = useData()
  usePageTitle('Students')
  const { archiveStudent, loadSample } = useStore.getState()
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [choosing, setChoosing] = useState(false)
  const [applying, setApplying] = useState<Template>()
  const [params, setParams] = useSearchParams()
  const all = summarizeAll(data)
  const found = all.filter((s) => `${fullName(s.student)} ${s.student.localName ?? ''} ${s.student.school}`.toLowerCase().includes(query.trim().toLowerCase()))
  // The views count what the search has left, so a tab's number is what pressing it shows.
  const views = studentViews(found)
  const view = useTab(views, 'view')
  const askedSort = params.get('sort')
  const sortKey = isStudentSort(askedSort) ? askedSort : undefined
  const dir: SortDir = sortKey ? (params.get('dir') === 'desc' ? 'desc' : params.get('dir') === 'asc' ? 'asc' : firstDir(sortKey)) : 'asc'
  const rows = sortStudents(
    found.filter((s) => inView(s, view)),
    sortKey,
    dir,
  )
  const onSort = (key: StudentSortKey | undefined, to?: SortDir) => {
    const next = new URLSearchParams(params)
    next.delete('sort')
    next.delete('dir')
    if (key) {
      next.set('sort', key)
      // The direction a column starts in is left out of the address.
      if (to && to !== firstDir(key)) next.set('dir', to)
    }
    setParams(next, { replace: true })
  }
  const clearView = () => {
    const next = new URLSearchParams(params)
    next.delete('view')
    setParams(next, { replace: true })
  }
  const behind = all.filter((s) => s.status === 'behind').length
  const late = all.reduce((n, s) => n + s.progress.late, 0)
  const waiting = inboxCount(data)
  const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
  const archived = data.students.filter((s) => s.archived)
  /** The ticked students, in the order they are listed. */
  const chosen = rows.filter((s) => picked.has(s.student.id)).map((s) => s.student)

  return (
    <>
      <PageHeader
        above={
          <>
            {formatDateLong(todayISO())} · {plural(all.length, 'student')} · {behind} behind · {plural(late, 'late task')} ·{' '}
            <Link to="/app" className="tap-link font-medium text-accent hover:underline">
              {waiting} to review
            </Link>
          </>
        }
        title="Students"
        sub={
          all.length === 0 ? undefined : sortKey ? (
            <>
              Sorted by {STUDENT_SORTS.find((s) => s.key === sortKey)?.label.toLowerCase()}.{' '}
              <button type="button" className="tap-link font-medium text-accent hover:underline" onClick={() => onSort(undefined)}>
                Most urgent first
              </button>
            </>
          ) : (
            'Most urgent first: behind, then by next deadline.'
          )
        }
        actions={
          <>
            <input className={cx(inputBase, 'min-w-0 flex-1 sm:w-56 sm:flex-none')} type="search" placeholder="Search by name or school" aria-label="Search students" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Button variant="primary" onClick={() => setAdding(true)}>
              Add student
            </Button>
          </>
        }
      />

      {all.length > 0 && <Tabs tabs={views} param="view" label="Views" counts="always" />}

      <Card>
        {all.length === 0 ? (
          <Empty title="No students yet. Add your first student to start, or load the invented sample caseload to look around.">
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setAdding(true)}>
                Add student
              </Button>
              <Button onClick={loadSample}>Load the sample caseload</Button>
            </div>
          </Empty>
        ) : found.length === 0 ? (
          <Empty title={`No student matches “${query}”.`}>
            <Button onClick={() => setQuery('')}>Clear search</Button>
          </Empty>
        ) : rows.length === 0 ? (
          <Empty title={`No student is in “${views.find((v) => v.key === view)?.label}”${query.trim() ? ` and matches “${query.trim()}”` : ''}.`}>
            <Button onClick={clearView}>All students</Button>
          </Empty>
        ) : (
          <>
            {/* Tick students to do one thing to several of them. */}
            {chosen.length > 0 && (
              <div className="motion-fade flex flex-wrap items-center gap-2 border-b border-line bg-accent-soft px-4 py-2 sm:px-5" role="status">
                <span className="mr-auto text-sm font-semibold text-heading">
                  {chosen.length} {chosen.length === 1 ? 'student' : 'students'} selected
                </span>
                <Button onClick={() => setChoosing(true)}>Assign a template</Button>
                <Button variant="quiet" onClick={() => setPicked(new Set())}>
                  Clear
                </Button>
              </div>
            )}
            <StudentTable
              rows={rows}
              sort={{ key: sortKey, dir, onSort }}
              select={{
                ids: picked,
                toggle: (id) =>
                  setPicked((was) => {
                    const next = new Set(was)
                    if (!next.delete(id)) next.add(id)
                    return next
                  }),
              }}
            />
          </>
        )}
      </Card>
      {choosing && (
        <TemplatePicker
          kinds={['task_plan', 'handout', 'message']}
          title={`Assign a template to ${chosen.length} ${chosen.length === 1 ? 'student' : 'students'}`}
          onClose={() => setChoosing(false)}
          onPick={(t) => {
            setChoosing(false)
            setApplying(t)
          }}
        />
      )}
      {applying && (
        <ApplyTemplate
          template={applying}
          students={chosen}
          onClose={() => {
            setApplying(undefined)
            setPicked(new Set())
          }}
        />
      )}
      {/* Read out as the list narrows; the rows themselves are on screen. */}
      <p role="status" className="sr-only">
        {query.trim() ? `${plural(rows.length, 'student')} found` : ''}
      </p>

      {archived.length > 0 && (
        <Card className="p-5">
          <h2 className="text-base font-semibold">Archived · {archived.length}</h2>
          <ul className="mt-2">
            {archived.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
                <span className="text-sm">
                  <span className="font-semibold">{fullName(s)}</span> <span className="text-muted">· {classLabel(s.gradYear)}</span>
                </span>
                <Button aria-label={`Restore ${fullName(s)}`} onClick={() => archiveStudent(s.id, false)}>Restore</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {adding && <StudentFormModal onClose={() => setAdding(false)} />}
    </>
  )
}
