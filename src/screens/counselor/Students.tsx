// The Students page: who needs what. Views as tabs with counts (`?view=`),
// search, a "Sort" menu and sortable headings (`?sort=`, `?dir=`), then the
// roster. Pressing a student opens them in the peek beside the list (`?peek=`).
// Archived students are listed below and can be restored. The views and the sorting are in lib/studentViews.ts.

import { ChevronDown, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Menu, opensMenu, under, type MenuItem } from '../../components/files/browser/Menu'
import { StudentFormModal } from '../../components/forms'
import { usePeekList } from '../../components/Peek'
import { Portrait } from '../../components/Portrait'
import { SORT_WORDS, StudentTable } from '../../components/StudentTable'
import { ApplyTemplate, TemplatePicker } from '../../components/templates'
import type { Template } from '../../types'
import { InventedLine } from '../../components/InventedLine'
import { PageHelp } from '../../components/PageHelp'
import { Button, Empty, LinkButton, PageHeader, Section, Tabs, cx, searchClass, textSelectClass, usePageTitle, useTab } from '../../components/ui'
import { classLabel, fullName, summarizeAll } from '../../lib/derive'
import { STUDENT_SORTS, firstDir, inView, isStudentSort, sortStudents, studentViews, type SortDir, type StudentSortKey } from '../../lib/studentViews'
import { useData, useStore } from '../../store/store'

export default function Students() {
  const data = useData()
  usePageTitle('Students')
  const { archiveStudent } = useStore.getState()
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [choosing, setChoosing] = useState(false)
  const [applying, setApplying] = useState<Template>()
  const [params, setParams] = useSearchParams()
  const [sorting, setSorting] = useState<ReturnType<typeof under>>()
  const all = summarizeAll(data)
  // `?ids=a,b`: only these students, from a link such as the season line's "See these students".
  const only = new Set((params.get('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean))
  const named = only.size > 0 ? all.filter((s) => only.has(s.student.id)) : all
  const clearIds = () => {
    const next = new URLSearchParams(params)
    next.delete('ids')
    setParams(next, { replace: true })
  }
  const found = named.filter((s) => `${fullName(s.student)} ${s.student.localName ?? ''} ${s.student.school}`.toLowerCase().includes(query.trim().toLowerCase()))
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
  const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
  const archived = data.students.filter((s) => s.archived)
  // The peek moves through the students in the order they are listed.
  usePeekList(rows.map((s) => s.student.id))
  /** The ticked students, in the order they are listed. */
  const chosen = rows.filter((s) => picked.has(s.student.id)).map((s) => s.student)

  const sortItems: MenuItem[] = [
    { label: 'Most urgent first', current: !sortKey, onChoose: () => onSort(undefined) },
    ...STUDENT_SORTS.flatMap((o, i) =>
      [firstDir(o.key), firstDir(o.key) === 'asc' ? 'desc' : 'asc'].map((d, n) => ({
        label: `${o.label}: ${SORT_WORDS[o.key][d === 'asc' ? 0 : 1]}`,
        current: sortKey === o.key && dir === d,
        divide: n === 0 && i === 0,
        onChoose: () => onSort(o.key, d as SortDir),
      })),
    ),
  ]

  return (
    <>
      <PageHeader
        title="Students"
        help={<PageHelp page="students" />}
        // Sort and Search stay in sight at every width: on a phone they take a row of their own under the buttons.
        tools={
          all.length > 0 && (
            <>
              <button type="button" {...opensMenu((el) => setSorting(under(el)))} aria-expanded={Boolean(sorting)} className={cx(textSelectClass, 'inline-flex shrink-0 items-center gap-1 px-1')}>
                Sort
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
              </button>
              <label className="relative block min-w-0 flex-1 sm:w-56 sm:flex-none">
                <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input className={searchClass} type="search" placeholder="Search" aria-label="Search students" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            </>
          )
        }
        actions={
          <>
            <LinkButton to="/app/students/import">Import students</LinkButton>
            <Button variant="primary" onClick={() => setAdding(true)}>
              Add student
            </Button>
          </>
        }
        rule={all.length > 0}
        // The view tabs sit on the header's line. Sort and Search are on the title's row, left of the one filled button.
        below={all.length > 0 && <Tabs tabs={views} param="view" label="Views" counts="always" />}
      />
      <InventedLine className="-my-6" />

      {all.length === 0 ? (
        <Empty title="No students yet.">
          <p className="text-body -mt-2 max-w-[44ch] text-muted">Each student you add shows here as a row, with what they are waiting on and their next deadline.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button onClick={() => setAdding(true)}>Add student</Button>
            <Link to="/app/students/import" className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
              or import a spreadsheet
            </Link>
          </div>
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Tick students to do one thing to several of them: a bar between the tabs and the table. The tabs, Sort and Search keep their places. */}
          {chosen.length > 0 && (
            <div data-selection-bar className="motion-fade flex min-h-12 flex-wrap items-center gap-2 border-b border-line" role="status">
              <span className="text-label mr-auto text-heading">{chosen.length} selected</span>
              <Button onClick={() => setChoosing(true)}>Assign a template</Button>
              <Button variant="text" onClick={() => setPicked(new Set())}>
                Clear
              </Button>
            </div>
          )}
          {only.size > 0 && (
            <div data-ids-bar className="flex min-h-12 flex-wrap items-center gap-2 border-b border-line">
              <span className="text-label mr-auto text-heading">
                Showing {plural(named.length, 'student')}
              </span>
              <Button variant="text" aria-label="Show all students" onClick={clearIds}>
                Show all
              </Button>
            </div>
          )}
          {sorting && <Menu label="Sort students" items={sortItems} at={sorting} onClose={() => setSorting(undefined)} />}

          {found.length === 0 ? (
            <Empty title={`No student matches “${query}”.`}>
              <Button onClick={() => setQuery('')}>Clear search</Button>
            </Empty>
          ) : rows.length === 0 ? (
            <Empty title={`No student is in “${views.find((v) => v.key === view)?.label}”.`}>
              <Button onClick={clearView}>All students</Button>
            </Empty>
          ) : (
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
          )}
        </div>
      )}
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
        <Section title="Archived" count={archived.length} className="mt-4">
          <ul>
            {archived.map((s) => (
              <li key={s.id} className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-line">
                <span className="flex items-center gap-3">
                  <Portrait name={fullName(s)} id={s.id} size={28} />
                  <span className="text-row">{fullName(s)}</span>
                  <span className="text-caption text-muted">{classLabel(s.gradYear)}</span>
                </span>
                <Button aria-label={`Restore ${fullName(s)}`} onClick={() => archiveStudent(s.id, false)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {adding && <StudentFormModal onClose={() => setAdding(false)} />}
    </>
  )
}
