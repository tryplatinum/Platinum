// Import students: a caseload from a spreadsheet, in three steps. Choose a
// .csv or .tsv file or paste the rows; match each column to the field it fills;
// review every row in one table and fix what is marked; then save. The sheet is
// read in this browser and never uploaded or stored, and nothing in it goes to a
// model. Saving goes through the store's own addStudent, updateStudent and
// addParent (store.addImportedStudents), a few students at a time. An import
// drafts, queues and sends nothing. The reading and checking are in lib/importStudents.ts.

import { memo, useCallback, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import sampleSheet from '../../../docs/first-hour/sample-caseload.csv?raw'
import { Button, DecisionBar, ErrorLine, LinkButton, PageHeader, Section, cx, inputBase, textareaClass, useConfirm, usePageTitle } from '../../components/ui'
import {
  FIELD_KEYS,
  LANGUAGE_LABEL,
  MAX_BYTES,
  MAX_ROWS,
  buildRows,
  checkRows,
  columnLabel,
  fieldLabel,
  gradYearFrom,
  inBatches,
  matchHeaders,
  missingRequired,
  readSheet,
  reviewColumns,
  reviewSummary,
  toImportStudent,
  type CheckedRow,
  type FieldKey,
  type Matching,
  type Problems,
  type ReviewKey,
  type ReviewRow,
  type Sheet,
} from '../../lib/importStudents'
import { useData, useStore } from '../../store/store'
import { useLeaveGuard } from '../../components/unsaved'
import type { ID } from '../../types'

/** Students saved in one change. Small, so a failure partway loses little and the count moves. */
const BATCH = 10

const plural = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`
const megabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
const NOT_A_SHEET = /\.(xlsx|xlsm|xls|numbers|ods)$/i

type Step = 'start' | 'match' | 'review'

export default function ImportStudents() {
  usePageTitle('Import students')
  const data = useData()
  const role = useStore((s) => (s.account.status === 'ready' ? s.account.role : undefined))
  const confirm = useConfirm()
  const [step, setStep] = useState<Step>('start')
  const [source, setSource] = useState('')
  const [sheet, setSheet] = useState<Sheet>()
  const [matching, setMatching] = useState<Matching>({ columns: [], relationships: {} })
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [edited, setEdited] = useState(false)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState<{ done: number; total: number }>()
  const [failure, setFailure] = useState<string>()
  /** The students this page has added, for "See them" and "Undo import". Gone when the page is left. */
  const [made, setMade] = useState<ID[]>([])
  const [undone, setUndone] = useState<string>()
  const [undoing, setUndoing] = useState(false)
  // Read once, so a row does not change its year at midnight while it is being reviewed.
  const today = useMemo(() => new Date(), [])

  const columns = useMemo(() => reviewColumns(matching), [matching])
  const checked = useMemo(() => checkRows(rows, data.students, today), [rows, data.students, today])
  const ticked = checked.filter((c) => c.ticked)
  /** Work that leaving the page would lose: a sheet that has been read and not yet imported. */
  const dirty = step !== 'start' && rows.length > 0

  // Leaving with a sheet open asks first: a link or button to another page, a reload, a closed tab.
  useLeaveGuard(dirty || Boolean(saving), {
    title: 'Leave the import?',
    body: 'The sheet you are reviewing has not all been imported. Leaving clears it, with the changes you made to it. Students already added stay.',
    action: 'Leave',
  })

  const take = (text: string, from: string) => {
    const read = readSheet(text)
    if ('error' in read) return setError(read.error)
    const found = matchHeaders(read.sheet.headers)
    setError(undefined)
    setSource(from)
    setSheet(read.sheet)
    setMatching(found)
    setRows([])
    setEdited(false)
    setFailure(undefined)
    setStep('match')
  }

  const takeFile = async (file: File | undefined) => {
    if (!file) return
    if (NOT_A_SHEET.test(file.name)) return setError(`“${file.name}” is a spreadsheet file, not text. Save it as CSV, or copy the rows and paste them below.`)
    if (file.size > MAX_BYTES) return setError(`“${file.name}” is ${megabytes(file.size)}. An import takes ${megabytes(MAX_BYTES)} at most.`)
    let text: string
    try {
      text = await file.text()
    } catch {
      return setError(`“${file.name}” could not be read. Choose it again.`)
    }
    // An Excel file renamed to .csv still starts with a zip's two letters.
    if (text.startsWith('PK')) return setError(`“${file.name}” is an Excel file. Save it as CSV, or copy the rows and paste them below.`)
    take(text, file.name)
  }

  const startOver = async () => {
    if (rows.length > 0 && edited && !(await confirm({ title: 'Start over?', body: 'The sheet you are reviewing is cleared, with the changes you made to it. Students already added stay.', action: 'Start over' }))) return
    setStep('start')
    setSheet(undefined)
    setRows([])
    setEdited(false)
    setFailure(undefined)
    setError(undefined)
  }

  const setCell = useCallback((id: number, key: ReviewKey, value: string) => {
    setEdited(true)
    setRows((all) => all.map((row) => (row.id === id ? { ...row, values: { ...row.values, [key]: value } } : row)))
  }, [])
  const setTick = useCallback((id: number, on: boolean) => {
    setEdited(true)
    setRows((all) => all.map((row) => (row.id === id ? { ...row, ticked: on } : row)))
  }, [])

  const run = async () => {
    const { addImportedStudents, logImport } = useStore.getState()
    const going = ticked
    setFailure(undefined)
    setUndone(undefined)
    setSaving({ done: 0, total: going.length })
    const added: ID[] = []
    let failed = false
    for (const group of inBatches(going, BATCH)) {
      const ids = await addImportedStudents(group.map((c) => toImportStudent(c.row.values, today)))
      if (!ids) {
        failed = true
        break
      }
      added.push(...ids)
      const saved = new Set(group.map((c) => c.row.id))
      setRows((all) => all.filter((row) => !saved.has(row.id)))
      setSaving({ done: added.length, total: going.length })
    }
    // One line in Activity for the whole import, however many saves it took.
    if (added.length > 0) logImport(added[0], added.length)
    setMade((before) => [...before, ...added])
    setSaving(undefined)
    if (failed) {
      const left = going.length - added.length
      setFailure(`${added.length === 0 ? 'No students were saved' : `${added.length} of ${going.length} students were saved`}. ${left === 1 ? 'The other one is' : `The other ${left} are`} still in the table.`)
    }
  }

  const undo = async () => {
    if (!(await confirm({ title: 'Undo this import?', body: `This deletes the ${plural(made.length)} this import added, with their parents. A student you have since given a task, a meeting or a file is kept.`, action: `Delete ${plural(made.length)}` }))) return
    setUndoing(true)
    const removed = await useStore.getState().removeImportedStudents(made)
    setUndoing(false)
    if (removed === undefined) return setUndone('The import could not be undone. The students are still here.')
    const kept = made.length - removed
    setMade([])
    setUndone(`The import was undone: ${plural(removed)} removed.${kept > 0 ? ` ${plural(kept)} ${kept === 1 ? 'was' : 'were'} kept.` : ''}`)
  }

  const missing = missingRequired(matching.columns)
  const sampleHref = useMemo(() => `data:text/csv;charset=utf-8,${encodeURIComponent(sampleSheet)}`, [])
  const crumb = (
    <>
      <Link to="/app/students" className="tap-link font-medium text-accent hover:underline">
        Students
      </Link>{' '}
      / Import
    </>
  )

  return (
    <div data-import data-dirty={dirty || undefined} className="flex min-h-full flex-col gap-6">
      <PageHeader
        above={crumb}
        title="Import students"
        sub={step === 'start' ? 'Bring your students in from a spreadsheet. The sheet is read in this browser: it is not uploaded or stored.' : undefined}
        help={
          <>
            <p>Choose a .csv or .tsv file, or copy the rows in Google Sheets or Excel and paste them.</p>
            <p>Match each column to a field, fix what the review marks, then import.</p>
            <p>An import only adds students and parents. Nothing is drafted or sent.</p>
          </>
        }
      />

      {made.length > 0 && (
        <div data-import-done role="status" className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-3">
          <p className="text-row mr-auto text-heading">{plural(made.length)} added.</p>
          {role === 'owner' ? (
            <Button variant="text" busy={undoing} onClick={() => void undo()}>
              Undo import
            </Button>
          ) : (
            <span className="text-caption text-muted">Only the firm’s owner can undo an import.</span>
          )}
          <LinkButton variant={rows.length === 0 ? 'primary' : 'quiet'} to={`/app/students?ids=${made.join(',')}`}>
            See them
          </LinkButton>
        </div>
      )}
      {undone && (
        <p role="status" className="text-body text-muted">
          {undone}
        </p>
      )}

      {step === 'start' && <Start error={error} onFile={(file) => void takeFile(file)} onText={(text) => take(text, 'the pasted rows')} sampleHref={sampleHref} />}

      {step === 'match' && sheet && (
        <>
          <Section title="Match the columns" sub={`${plural(sheet.rows.length)} in ${source}. Choose what each column fills. A column left on “Do not import” is skipped.`}>
            <ul data-match className="flex flex-col">
              {sheet.headers.map((header, column) => (
                <li key={column} className="grid min-h-14 grid-cols-1 items-center gap-x-6 gap-y-1 border-b border-line py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_16rem]">
                  <span className="text-row min-w-0 truncate text-heading">{header}</span>
                  <span className="text-caption min-w-0 truncate text-muted">
                    {sheet.rows
                      .map((row) => row[column])
                      .filter(Boolean)
                      .slice(0, 3)
                      .map((value) => value.replace(/\s+/g, ' '))
                      .join(' · ') || 'Empty'}
                  </span>
                  <select
                    aria-label={`What “${header}” fills`}
                    className={cx(inputBase, 'w-full', !matching.columns[column] && 'text-muted')}
                    value={matching.columns[column] ?? ''}
                    onChange={(e) => {
                      const field = e.target.value as FieldKey | ''
                      // A field is filled by one column: choosing it here takes it from the column that had it.
                      setMatching((m) => ({ ...m, columns: m.columns.map((f, i) => (i === column ? field : field !== '' && f === field ? '' : f)) }))
                    }}
                  >
                    <option value="">Do not import</option>
                    {FIELD_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {fieldLabel(key)}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </Section>
          <DecisionBar label="Continue to the review" note={missing.length > 0 ? `Still needed: ${missing.join(', ')}.` : 'A grade such as “11” or “Junior” becomes a graduation year.'}>
            <Button variant="text" onClick={() => void startOver()}>
              Start over
            </Button>
            <Button
              variant="primary"
              disabled={missing.length > 0}
              onClick={() => {
                setRows(buildRows(sheet, matching))
                setEdited(false)
                setStep('review')
              }}
            >
              Continue
            </Button>
          </DecisionBar>
        </>
      )}

      {step === 'review' && (
        <>
          {rows.length > 0 ? (
            <Section title="Review" sub={<span data-import-summary>{reviewSummary(checked)}</span>}>
              <p className="text-caption mb-3 text-muted">Every cell can be changed here. A row with something marked cannot be ticked until it is fixed.</p>
              <ReviewTable checked={checked} columns={columns} today={today} onCell={setCell} onTick={setTick} disabled={Boolean(saving)} />
            </Section>
          ) : (
            made.length === 0 && <p className="text-lede text-muted">Nothing is left in this sheet.</p>
          )}
          <DecisionBar
            label="Import"
            note={
              saving ? (
                <span role="status">
                  Saving: {saving.done} of {saving.total}
                </span>
              ) : failure ? (
                <span role="alert" className="text-bad">
                  {failure}
                </span>
              ) : rows.length > 0 ? (
                'Nothing is drafted or sent by an import.'
              ) : undefined
            }
          >
            <Button variant="text" disabled={Boolean(saving)} onClick={() => void startOver()}>
              {rows.length > 0 ? 'Start over' : 'Import another sheet'}
            </Button>
            {rows.length > 0 && (
              <Button variant="primary" busy={Boolean(saving)} disabled={ticked.length === 0} onClick={() => void run()}>
                {failure ? 'Try the rest again' : `Import ${plural(ticked.length)}`}
              </Button>
            )}
          </DecisionBar>
        </>
      )}
    </div>
  )
}

// ── Step 1: the sheet ───────────────────────────────────────────────────────

function Start({ error, onFile, onText, sampleHref }: { error?: string; onFile: (file: File | undefined) => void; onText: (text: string) => void; sampleHref: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [text, setText] = useState('')
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    onFile(event.dataTransfer.files[0])
  }
  return (
    <>
      {error && <ErrorLine>{error}</ErrorLine>}
      <Section title="A file">
        <div
          data-drop
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={cx('flex flex-col items-start gap-3 rounded-control border border-dashed px-4 py-6', over ? 'border-accent bg-surface-2' : 'border-line-strong')}
        >
          <p className="text-body text-ink">Drop a .csv or .tsv file here, or choose one. Up to {MAX_ROWS} students and {megabytes(MAX_BYTES)}.</p>
          <input
            ref={input}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant="primary" onClick={() => input.current?.click()}>
              Choose a file
            </Button>
            <a href={sampleHref} download="sample-caseload.csv" className="tap-link text-label text-accent hover:underline">
              See an example sheet
            </a>
          </div>
        </div>
      </Section>
      <Section title="Or paste the rows">
        <label className="block">
          <span className="text-body mb-2 block text-muted">In Google Sheets or Excel, select the rows with their header row, copy, and paste here.</span>
          <textarea
            aria-label="Rows pasted from a spreadsheet"
            className={cx(textareaClass, 'min-h-28 whitespace-pre font-mono')}
            value={text}
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text')
              // A paste into the empty box goes straight to the next step.
              if (text.trim() === '' && pasted.trim() !== '') {
                e.preventDefault()
                setText(pasted)
                onText(pasted)
              }
            }}
          />
        </label>
        {text.trim() !== '' && (
          <div className="mt-3">
            <Button onClick={() => onText(text)}>Read these rows</Button>
          </div>
        )}
      </Section>
    </>
  )
}

// ── Step 2: the review table ────────────────────────────────────────────────

/** How wide each column's field is, in characters, so a name is not cut and a score is not lost in a wide box. */
const WIDTH: Partial<Record<string, string>> = { gradYear: 'w-28', gpa: 'w-20', gpaWeighted: 'w-20', sat: 'w-20', act: 'w-20', school: 'w-56', email: 'w-60', notes: 'w-72', majors: 'w-56', relationship: 'w-32', language: 'w-48' }
const widthOf = (key: ReviewKey) => WIDTH[key.includes('.') ? key.slice(3) : key] ?? 'w-40'
const CELL = 'control rounded-control border bg-surface px-2 text-[15px] text-ink focus:border-accent focus:shadow-[0_0_0_1px_var(--color-accent)] focus:outline-none disabled:bg-surface-2'

function ReviewTable({ checked, columns, today, onCell, onTick, disabled }: { checked: CheckedRow[]; columns: ReviewKey[]; today: Date; onCell: (id: number, key: ReviewKey, value: string) => void; onTick: (id: number, on: boolean) => void; disabled: boolean }) {
  return (
    // The table scrolls sideways inside its own box, so the page never does.
    <div data-review role="region" aria-label="Students to import" tabIndex={0} className="max-w-full overflow-x-auto rounded-control border border-line focus-visible:outline-2 focus-visible:outline-accent">
      <table className="w-max min-w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="text-caption w-11 px-3 py-2 font-normal text-muted">
              <span className="sr-only">Import this row</span>
            </th>
            <th scope="col" className="text-caption whitespace-nowrap px-2 py-2 font-normal text-muted">
              Row
            </th>
            {columns.map((key) => (
              <th key={key} scope="col" className="text-caption whitespace-nowrap px-2 py-2 font-normal text-muted">
                {columnLabel(key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {checked.map((c) => (
            <Row key={c.row.id} row={c.row} problems={c.problems} marks={JSON.stringify(c.problems)} alreadyHere={c.alreadyHere} ticked={c.ticked} columns={columns} today={today} onCell={onCell} onTick={onTick} disabled={disabled} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface RowProps {
  row: ReviewRow
  problems: Problems
  /** The problems as text, so a row is drawn again only when what is marked changes. */
  marks: string
  alreadyHere: boolean
  ticked: boolean
  columns: ReviewKey[]
  today: Date
  onCell: (id: number, key: ReviewKey, value: string) => void
  onTick: (id: number, on: boolean) => void
  disabled: boolean
}

const Row = memo(
  function Row({ row, problems, alreadyHere, ticked, columns, today, onCell, onTick, disabled }: RowProps) {
    const blocked = Object.keys(problems).length > 0
    const name = `${row.values.firstName} ${row.values.lastName}`.trim() || `row ${row.id}`
    return (
      <tr data-import-row={row.id} data-blocked={blocked || undefined} className="border-b border-line align-top last:border-b-0">
        <td className="px-3 py-2">
          <input
            type="checkbox"
            className="mt-2.5 size-5"
            aria-label={`Import ${name}`}
            title={blocked ? 'Fix what is marked in this row first.' : undefined}
            checked={ticked}
            disabled={blocked || disabled}
            onChange={(e) => onTick(row.id, e.target.checked)}
          />
        </td>
        <td className="whitespace-nowrap px-2 py-2">
          <span className="text-caption flex min-h-10 flex-col justify-center text-muted">
            {row.id}
            {alreadyHere && !blocked && <span className="text-warn">Already here</span>}
            {blocked && <span className="text-bad">Needs a look</span>}
          </span>
        </td>
        {columns.map((key) => {
          const problem = problems[key]
          const label = `${columnLabel(key)}, ${name}`
          const look = cx(CELL, widthOf(key), problem ? 'border-bad' : 'border-line-strong')
          const field = key.includes('.') ? key.slice(3) : key
          const grade = key === 'gradYear' && !problem ? gradYearFrom(row.values.gradYear, today) : undefined
          return (
            <td key={key} className="px-2 py-2">
              {field === 'relationship' ? (
                <select aria-label={label} className={look} value={row.values[key] || 'Guardian'} disabled={disabled} onChange={(e) => onCell(row.id, key, e.target.value)}>
                  <option>Guardian</option>
                  <option>Mother</option>
                  <option>Father</option>
                </select>
              ) : field === 'language' ? (
                <select aria-label={label} aria-invalid={problem ? true : undefined} className={look} value={row.values[key] in LANGUAGE_LABEL ? row.values[key] : problem ? '?' : 'en'} disabled={disabled} onChange={(e) => onCell(row.id, key, e.target.value)}>
                  {problem && <option value="?">{row.values[key]}</option>}
                  <option value="en">English</option>
                  <option value="zh-Hans">{LANGUAGE_LABEL['zh-Hans']}</option>
                  <option value="zh-Hant">{LANGUAGE_LABEL['zh-Hant']}</option>
                </select>
              ) : (
                <input aria-label={label} aria-invalid={problem ? true : undefined} className={look} value={row.values[key]} disabled={disabled} onChange={(e) => onCell(row.id, key, e.target.value)} />
              )}
              {problem && <span className="text-caption mt-1 block text-bad">{problem}</span>}
              {grade?.fromGrade && <span className="text-caption mt-1 block text-muted">Class of {grade.year}</span>}
            </td>
          )
        })}
      </tr>
    )
  },
  (a, b) => a.row === b.row && a.marks === b.marks && a.alreadyHere === b.alreadyHere && a.ticked === b.ticked && a.columns === b.columns && a.disabled === b.disabled,
)
