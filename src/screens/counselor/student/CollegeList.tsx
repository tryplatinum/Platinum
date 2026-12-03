// A student's college list, on the Overview. A college is found in the
// directory by typing its name, which links the row and shows the directory's
// figures under it; a college that is not in the directory can still be added
// by name. Rows from before the directory are offered a match, and are linked
// only when the counselor says so.
//
// A new row has no plan or deadline until the counselor sets them here: both
// show as "Not set". The directory holds no deadlines.

import { MoreHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CollegeSummary } from '../../../../shared/colleges'
import { CollegeFigures, CollegePicker, DirectorySourceNote, FiguresLoading, collegePlace } from '../../../components/colleges'
import { MotionList } from '../../../components/motion'
import { Menu, opensMenu, under } from '../../../components/files/browser/Menu'
import { Button, Empty, IconButton, LinkButton, Section, SectionLabel, cx, inputBase, textSelectClass, useConfirm } from '../../../components/ui'
import { daysFromToday, formatDate } from '../../../lib/dates'
import { openListDraft } from '../../../lib/collegeListDraft'
import { collegeIsPending, collegesFor, dueText } from '../../../lib/derive'
import { dismissMatch, matchDismissed, useDirectoryColleges, useSuggestedMatches, type DirectoryFigures } from '../../../services/colleges'
import { useData, useStore } from '../../../store/store'
import { notifyUndo } from '../../../lib/notify'
import type { ApplicationPlan, CollegeApp, CollegeStatus, Student } from '../../../types'

const PLANS: ApplicationPlan[] = ['ED', 'ED2', 'EA', 'REA', 'RD', 'Rolling', 'UC']
const STATUSES: { value: CollegeStatus; label: string }[] = [
  { value: 'considering', label: 'Planning' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'admitted', label: 'Admitted' },
  { value: 'deferred', label: 'Deferred' },
  { value: 'waitlisted', label: 'Waitlisted' },
  { value: 'denied', label: 'Denied' },
]
const NOT_SET = ''

function PlanSelect({ value, onChange, label }: { value?: ApplicationPlan; onChange: (plan?: ApplicationPlan) => void; label?: string }) {
  return (
    <select aria-label={label} className={cx(inputBase, !value && 'text-muted')} value={value ?? NOT_SET} onChange={(e) => onChange((e.target.value || undefined) as ApplicationPlan | undefined)}>
      <option value={NOT_SET}>Not set</option>
      {PLANS.map((p) => (
        <option key={p}>{p}</option>
      ))}
    </select>
  )
}

/** A date that may be empty. Saved when the field is left, so typing a year is one change, not four. */
function DeadlineInput({ value, onCommit, label }: { value?: string; onCommit: (date?: string) => void; label: string }) {
  const [text, setText] = useState(value ?? '')
  useEffect(() => setText(value ?? ''), [value])
  return <input type="date" aria-label={label} className={cx(inputBase, !text && 'text-muted')} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== (value ?? '') && onCommit(text || undefined)} />
}

export function CollegeList({ student }: { student: Student }) {
  const data = useData()
  const { addCollege } = useStore.getState()
  const colleges = collegesFor(data, student.id)
  const directory = useDirectoryColleges(colleges.flatMap((c) => (c.directoryUnitid === undefined ? [] : [c.directoryUnitid])))
  const suggested = useSuggestedMatches(colleges.filter((c) => c.directoryUnitid === undefined).map((c) => c.name))
  const anyLinked = colleges.some((c) => c.directoryUnitid !== undefined)

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<CollegeSummary>()
  const [plan, setPlan] = useState<ApplicationPlan>()
  const [deadline, setDeadline] = useState('')
  const alreadyListed = picked !== undefined && colleges.some((c) => c.directoryUnitid === picked.unitid)
  // A draft list waiting for review. Only counselors see it.
  const draft = openListDraft(data, student.id)
  const draftLink = (
    <LinkButton to={`/app/students/${student.id}/list-draft`} variant={draft ? 'quiet' : 'text'}>
      {draft ? 'Review draft' : 'Draft a list'}
    </LinkButton>
  )

  const close = () => {
    setAdding(false)
    setName('')
    setPicked(undefined)
    setPlan(undefined)
    setDeadline('')
  }

  return (
    <Section
      title="Colleges"
      count={colleges.length || undefined}
      action={
        !adding && (
          <>
            {draftLink}
            <Button variant="text" onClick={() => setAdding(true)}>
              Add college
            </Button>
          </>
        )
      }
    >
      {adding && (
        <form
          className="mb-4 flex flex-col gap-3 border-b border-line pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            const title = picked?.name ?? name.trim()
            if (!title || alreadyListed) return
            // No plan or deadline is assumed: both stay "Not set" until the counselor chooses.
            addCollege({ studentId: student.id, name: title, plan, deadline: deadline || undefined, status: 'considering', fit: 'Target', directoryUnitid: picked?.unitid })
            close()
          }}
        >
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <SectionLabel className="mb-1">College</SectionLabel>
              {picked ? (
                <div className="control flex items-center justify-between gap-2">
                  <span className="text-body">
                    <span className="text-row">{picked.name}</span>
                    {collegePlace(picked) && <span className="text-muted"> · {collegePlace(picked)}</span>}
                  </span>
                  <Button variant="text" className="shrink-0" onClick={() => setPicked(undefined)}>
                    Change
                  </Button>
                </div>
              ) : (
                <CollegePicker
                  label="College"
                  autoFocus
                  value={name}
                  onChange={setName}
                  onPick={(college) => {
                    setPicked(college)
                    setName(college.name)
                  }}
                />
              )}
            </div>
            <label>
              <SectionLabel className="mb-1">Plan</SectionLabel>
              <PlanSelect value={plan} onChange={setPlan} />
            </label>
            <label>
              <SectionLabel className="mb-1">Deadline</SectionLabel>
              <input type="date" className={cx(inputBase, !deadline && 'text-muted')} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </label>
          </div>
          {picked && !alreadyListed && <CollegeFigures college={picked} />}
          {alreadyListed && (
            <p role="alert" className="text-caption text-bad">
              {picked?.name} is already on the list.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="text" className="text-muted" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={picked ? alreadyListed : !name.trim()}>
              {picked ? 'Add' : 'Add it anyway'}
            </Button>
          </div>
          <DirectorySourceNote />
        </form>
      )}
      {colleges.length === 0 ? (
        !adding && (
          <Empty title="No colleges yet.">
            <Button onClick={() => setAdding(true)}>Add college</Button>
          </Empty>
        )
      ) : (
        <>
          <MotionList className={adding ? undefined : '-mt-4'}>
            {colleges.map((c) => (
              <CollegeRows key={c.id} college={c} directory={directory} suggestion={c.directoryUnitid === undefined ? suggested(c.name) : undefined} />
            ))}
          </MotionList>
          {anyLinked && <DirectorySourceNote className="flex min-h-10 items-center border-b border-line py-2" />}
        </>
      )}
    </Section>
  )
}

/** One college: its row, and under it either the directory's figures or the offer to link it. */
function CollegeRows({ college: c, directory, suggestion }: { college: CollegeApp; directory: DirectoryFigures; suggestion?: CollegeSummary }) {
  const { updateCollege, removeCollege } = useStore.getState()
  const confirm = useConfirm()
  const [finding, setFinding] = useState<string>()
  const linked = c.directoryUnitid === undefined ? undefined : directory.college(c.directoryUnitid)
  const offer = suggestion && !matchDismissed(c.id, suggestion.unitid) ? suggestion : undefined

  const link = (found: CollegeSummary) => {
    updateCollege(c.id, { directoryUnitid: found.unitid })
    setFinding(undefined)
  }
  const unlink = () => {
    // Do not offer the same match straight back.
    if (c.directoryUnitid !== undefined) dismissMatch(c.id, c.directoryUnitid)
    updateCollege(c.id, { directoryUnitid: undefined })
  }

  const [open, setOpen] = useState(false)
  const [figures, setFigures] = useState(false)
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const pending = collegeIsPending(c)
  const near = pending && c.deadline !== undefined && daysFromToday(c.deadline) <= 10
  const more =
    c.directoryUnitid !== undefined ? (
      !(open || figures) ? null : (
      <div className="flex flex-col gap-2">
        {linked ? (
          <CollegeFigures college={linked} />
        ) : directory.missing(c.directoryUnitid) ? (
          <p className="text-caption text-muted">The directory has no record for this link.</p>
        ) : directory.error ? (
          <p role="alert" className="text-caption text-bad">
            {directory.error}
          </p>
        ) : (
          <FiguresLoading />
        )}
        <p className="text-caption flex flex-wrap items-center gap-x-2 text-muted">
          {linked && (
            <span>
              Linked to {linked.name}
              {collegePlace(linked) && `, ${collegePlace(linked)}`}
              {!linked.isActive && ' · no longer listed as operating'}
            </span>
          )}
          <Button variant="text" aria-label={`Unlink ${c.name} from the directory`} onClick={unlink}>
            Unlink
          </Button>
        </p>
      </div>
      )
    ) : finding !== undefined ? (
      <div className="flex flex-wrap items-start gap-2">
        <CollegePicker className="min-w-0 flex-1 basis-64" label={`Find ${c.name} in the directory`} autoFocus value={finding} onChange={setFinding} onPick={link} />
        <Button variant="text" className="text-muted" onClick={() => setFinding(undefined)}>
          Cancel
        </Button>
      </div>
    ) : offer ? (
      <div className="text-caption flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-muted">
        <span>
          Possible match: <span className="text-heading">{offer.name}</span>
          {collegePlace(offer) && `, ${collegePlace(offer)}`}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Button aria-label={`Link ${c.name} to ${offer.name}`} onClick={() => link(offer)}>
            Link
          </Button>
          <Button variant="text" aria-label={`${offer.name} is not ${c.name}`} onClick={() => dismissMatch(c.id, offer.unitid)}>
            Not this one
          </Button>
          <Button variant="text" aria-label={`Search the directory for ${c.name}`} onClick={() => setFinding(c.name)}>
            Search
          </Button>
        </span>
      </div>
    ) : null

  return (
    <div className="border-b border-line" data-college={c.id}>
      <div className="flex min-h-14 flex-wrap items-center gap-x-2 py-1 sm:gap-x-3">
        <div className="min-w-24 flex-1 sm:min-w-[9rem]">
          <p className="text-row truncate">{c.name}</p>
          <p className="text-caption truncate text-muted">
            {c.plan ?? 'No plan'} · <span className={cx('nums', near && 'text-bad')}>{c.deadline ? `${formatDate(c.deadline)}${pending ? `, ${dueText(c.deadline)}` : ''}` : 'no deadline'}</span>
          </p>
        </div>
        <select aria-label={`Status of ${c.name}`} className={cx(textSelectClass, 'shrink-0')} value={c.status} onChange={(e) => updateCollege(c.id, { status: e.target.value as CollegeStatus })}>
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <Button className="shrink-0" aria-expanded={open} aria-label={`${open ? 'Close' : 'Edit'} ${c.name}`} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Edit'}
        </Button>
        {/* The rest are in the row's menu, the one that removes last and red. */}
        <IconButton label={`More for ${c.name}`} aria-expanded={Boolean(menu)} {...opensMenu((el) => setMenu(under(el)))}>
          <MoreHorizontal size={18} aria-hidden />
        </IconButton>
        {menu && (
          <Menu
            label={`More for ${c.name}`}
            at={menu}
            onClose={() => setMenu(undefined)}
            items={[
              c.directoryUnitid !== undefined
                ? { label: figures ? 'Hide figures' : 'Figures', onChoose: () => setFigures(!figures) }
                : { label: finding === undefined ? 'Find in the directory' : 'Stop finding', onChoose: () => setFinding(finding === undefined ? c.name : undefined) },
              {
                label: 'Remove',
                danger: true,
                divide: true,
                onChoose: async () => {
                  if (!(await confirm({ title: 'Remove college', body: `Remove ${c.name} from the list?`, action: 'Remove college' }))) return
                  removeCollege(c.id)
                  notifyUndo(`${c.name} removed.`, () => useStore.getState().restoreCollege(c))
                },
              },
            ]}
          />
        )}
      </div>
      {(open || figures || finding !== undefined || offer) && (
        <div className="motion-rise flex flex-col gap-3 pb-4">
          {open && (
            <>
              {c.note && <p className="text-caption text-muted">{c.note}</p>}
              {c.fitReason && (
                <p className="text-caption text-muted">
                  {c.fit}. {c.fitReason}
                </p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <label>
                  <SectionLabel className="mb-1">Plan</SectionLabel>
                  <PlanSelect label={`Plan for ${c.name}`} value={c.plan} onChange={(next) => updateCollege(c.id, { plan: next })} />
                </label>
                <label>
                  <SectionLabel className="mb-1">Deadline</SectionLabel>
                  <DeadlineInput label={`Deadline for ${c.name}`} value={c.deadline} onCommit={(next) => updateCollege(c.id, { deadline: next })} />
                </label>
              </div>
            </>
          )}
          {more}
        </div>
      )}
    </div>
  )
}
