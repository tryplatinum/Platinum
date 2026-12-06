// The rail's Plan tab: blank, building, built, failed and written, for a
// counselor and for a student. Layout only, to the contract in ./contract.ts
// (Phase 4): it holds no data, calls no service and knows no route. The only
// state here is which row is being renamed and the Add-a-point input. Sizes,
// order and wording follow design/reference/essay-workspace/Main.dc.html.

import { Check, Pencil, Plus, Undo2, X } from 'lucide-react'
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { planProgress, type PlanPoint } from '../../../../shared/essayWorkspace'
import { Button, IconButton, Note, cx, inputBase } from '../../ui'
import type { PlanTabDay, PlanTabProps } from './contract'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
/** The reference's `.sec`: 14px, medium, in the heading colour. */
const SEC = 'text-label text-heading'
/** The reference's `.lnk` inside a caption: accent text, no box. */
const LINK = 'tap-link text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-45'
/** A quiet grey placeholder bar in the blank state. */
const BAR = 'h-2 rounded-full bg-surface-2'
/** The compact input of the workspace (as the find bar's). */
const INPUT = `${inputBase} control-sm text-label min-w-0 flex-1 font-normal`
/** A row's controls: off until the row is hovered or holds the focus; always there where nothing can hover. */
const ROW_ACTS = 'absolute inset-y-0 right-0 flex items-center gap-0.5 bg-surface pl-1 opacity-0 transition-opacity duration-150 group-hover/point:opacity-100 group-focus-within/point:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100 motion-reduce:transition-none'

/** A day's dot, pressed through 20px around it with a mouse and 44px under a finger. */
const DAY = `absolute -translate-x-1/2 cursor-pointer rounded-full before:absolute before:-inset-1.5 before:content-[''] pointer-coarse:before:-inset-[18px]`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-11-21" → "Nov 21", read from the string so no time zone moves it. */
const shortDate = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number)
  return m && d ? `${MONTHS[m - 1]} ${d}` : iso
}

export function PlanTab(props: PlanTabProps) {
  const { state, problem, days } = props
  return (
    <div data-plan-tab={state} className="flex flex-col gap-5">
      {problem && (
        <Note tone="warn" role="alert">
          {problem}
        </Note>
      )}
      {state === 'blank' && <Blank onWrite={props.onWritePlan} />}
      {state === 'building' && (
        <p role="status" className="text-caption flex items-center gap-2 text-muted">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
          Reading your plan and the draft…
        </p>
      )}
      {(state === 'failed' || state === 'written') && <AsWritten {...props} />}
      {state === 'built' && <Built {...props} />}
      {state !== 'building' && days.length > 0 && <Days days={days} onCompare={props.onCompareDay} />}
      {state === 'built' && props.side === 'counselor' && props.pattern && <p className="text-caption text-muted">{`Only you see this: ${props.pattern.charAt(0).toLowerCase()}${props.pattern.slice(1)}`}</p>}
      {state !== 'building' && props.onHistory && (
        <div>
          <Button variant="text" size="sm" className="-ml-1" onClick={props.onHistory}>
            Version history in Google Docs
          </Button>
        </div>
      )}
    </div>
  )
}

// ── Blank ────────────────────────────────────────────────────────────────────

function Blank({ onWrite }: { onWrite: () => void }) {
  return (
    <>
      <div>
        <p className={SEC}>No plan yet</p>
        <p className="text-label mt-1 font-normal text-ink-soft">Write down what this essay should do, in your own words. The assistant turns it into a summary and a checklist, and tracks the draft against it.</p>
        <Button size="sm" variant="primary" className="mt-3" onClick={onWrite}>
          Write the plan
        </Button>
      </div>
      {/* The shape of what will appear. */}
      <div aria-hidden data-plan-shape className="flex flex-col gap-2.5">
        <p className="text-caption text-muted">Summary</p>
        <span className={`${BAR} w-full`} />
        <span className={`${BAR} w-[72%]`} />
        <p className="text-caption mt-2 text-muted">Progress</p>
        <span className="h-1 rounded-full bg-surface-2" />
        <span className={`${BAR} w-[64%]`} />
        <span className={`${BAR} w-[52%]`} />
        <span className={`${BAR} w-[58%]`} />
        <p className="text-caption mt-2 text-muted">Next step</p>
        <span className={`${BAR} w-[80%]`} />
      </div>
    </>
  )
}

// ── Failed and written: the page as written ──────────────────────────────────

function AsWritten({ state, side, pageText, onOpenPlan, onRebuild }: PlanTabProps) {
  const counselor = side === 'counselor'
  return (
    <div>
      <Head title="The plan" action={state === 'failed' ? <EditPlan onClick={onOpenPlan} /> : undefined} />
      {pageText?.trim() && <p className="text-label mt-1 line-clamp-6 whitespace-pre-line font-normal text-muted">{pageText.trim()}</p>}
      {state === 'failed' && counselor && onRebuild && (
        <Button size="sm" className="mt-3" onClick={onRebuild}>
          Try again
        </Button>
      )}
      {state === 'written' && (
        <Button size="sm" className="mt-3" onClick={onOpenPlan}>
          Open the plan
        </Button>
      )}
    </div>
  )
}

/** A part's name with, at most, one quiet control at its right. */
function Head({ title, action, aside }: { title: string; action?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={SEC}>{title}</span>
      {action}
      {aside && <span className="text-caption text-muted">{aside}</span>}
    </div>
  )
}

function EditPlan({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="text" size="sm" onClick={onClick}>
      Edit plan
    </Button>
  )
}

// ── Built ────────────────────────────────────────────────────────────────────

function Built(props: PlanTabProps) {
  const { side, summary, builtLine, changedLine, facts, onOpenPlan } = props
  const counselor = side === 'counselor'
  const rebuild = counselor ? props.onRebuild : undefined
  const due = facts.due ? `Due${facts.dueIn ? ` · ${facts.dueIn}` : ''}` : undefined
  const shown = [
    facts.words && { label: 'Words', value: facts.words },
    due && facts.due && { label: due, value: facts.due },
    facts.lastEdit && { label: 'Last edit', value: facts.lastEdit },
  ].filter((f): f is { label: string; value: string } => !!f)
  return (
    <>
      <div>
        <Head title="The plan" action={<EditPlan onClick={onOpenPlan} />} />
        {summary && <p className="text-label mt-1 font-normal text-ink">{summary}</p>}
        {builtLine && <p className="text-caption mt-1 text-muted">{builtLine}</p>}
        {changedLine && (
          <p data-plan-changed className="text-caption mt-1 text-warn">
            {changedLine}
            {rebuild && (
              <>
                {' · '}
                <button type="button" className={LINK} onClick={rebuild}>
                  Rebuild
                </button>
              </>
            )}
          </p>
        )}
      </div>
      <Progress {...props} />
      {shown.length > 0 && (
        <dl data-plan-facts className="flex justify-between gap-2 whitespace-nowrap">
          {shown.map((f) => (
            <div key={f.label}>
              <dt className="text-caption text-muted">{f.label}</dt>
              <dd className={cx(SEC, 'nums')}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Step {...props} />
    </>
  )
}

function Progress({ side, points, storyTitles, busy, onStory, onOpenPlan, onRename, onRemove, onFlip, onAddPoint }: PlanTabProps) {
  const counselor = side === 'counselor'
  const tracked = points.filter((p) => p.state === 'tracked').sort((a, b) => a.order - b.order)
  const aside = points.filter((p) => p.state === 'set_aside').sort((a, b) => a.order - b.order)
  const { done, total } = planProgress(points)
  const edit = counselor && onRename && onRemove && onFlip ? { onRename, onRemove, onFlip } : undefined
  return (
    <div data-plan-progress>
      <Head title="Progress" aside={total > 0 ? `${done} of ${total} in the draft` : undefined} />
      {total > 0 && (
        <>
          <div aria-hidden data-plan-bar className="my-2 flex gap-0.75">
            {tracked.map((p) => (
              <span key={p.id} data-segment={p.inDraft ? 'in' : 'out'} className={cx('h-1 flex-1 rounded-full', p.inDraft ? 'bg-good' : 'bg-track')} />
            ))}
          </div>
          <ul className="border-b border-line">
            {tracked.map((p) => (
              <PointRow key={p.id} point={p} title={p.storyId ? storyTitles?.[p.storyId] : undefined} busy={busy} onStory={onStory} edit={edit} />
            ))}
          </ul>
        </>
      )}
      {counselor && onAddPoint && <AddPoint busy={busy} onAdd={onAddPoint} />}
      {aside.length > 0 && (
        <p className="text-caption mt-2 text-muted">
          {`Set aside: ${aside.map((p) => p.text).join(', ')} · `}
          <button type="button" className={LINK} onClick={onOpenPlan}>
            Open the plan
          </button>
        </p>
      )}
    </div>
  )
}

type RowEdit = Required<Pick<PlanTabProps, 'onRename' | 'onRemove' | 'onFlip'>>

/** One tracked point on a 40px row. A counselor's controls come up over the mark on hover or focus. */
function PointRow({ point, title, busy, onStory, edit }: { point: PlanPoint; title?: string; busy?: boolean; onStory: (id: string) => void; edit?: RowEdit }) {
  const [renaming, setRenaming] = useState<string>()
  const storyId = point.storyId
  const save = () => {
    const text = renaming?.trim()
    if (edit && text && text !== point.text) edit.onRename(point.id, text)
    setRenaming(undefined)
  }
  if (edit && renaming !== undefined) {
    return (
      <li className="flex min-h-10 items-center gap-2 border-t border-line py-1">
        <Dot inDraft={point.inDraft} />
        <input
          className={INPUT}
          aria-label="Point"
          autoFocus
          value={renaming}
          disabled={busy}
          onChange={(e) => setRenaming(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') setRenaming(undefined)
          }}
          // Leaving the field is not a save: only Enter is.
          onBlur={() => setRenaming(undefined)}
        />
      </li>
    )
  }
  return (
    <li data-point={point.inDraft ? 'in' : 'out'} className="group/point relative flex min-h-10 items-center gap-2 border-t border-line">
      <Dot inDraft={point.inDraft} />
      {storyId ? (
        <button type="button" title={title} className="tap-link min-w-0 flex-1 text-left text-label font-normal text-ink hover:underline" onClick={() => onStory(storyId)}>
          {point.text}
        </button>
      ) : (
        <span className="text-label min-w-0 flex-1 font-normal text-ink">{point.text}</span>
      )}
      <span className={cx('text-caption shrink-0', point.inDraft ? 'text-good' : 'text-muted')}>{point.inDraft ? 'In the draft' : 'Not yet'}</span>
      {edit && (
        <span data-row-acts className={ROW_ACTS}>
          <IconButton size="sm" label={`Rename “${point.text}”`} disabled={busy} onClick={() => setRenaming(point.text)}>
            <Pencil {...ICON} />
          </IconButton>
          <IconButton size="sm" label={point.inDraft ? 'Mark as not yet in the draft' : 'Mark as in the draft'} disabled={busy} onClick={() => edit.onFlip(point.id, !point.inDraft)}>
            {point.inDraft ? <Undo2 {...ICON} /> : <Check {...ICON} />}
          </IconButton>
          <IconButton size="sm" label={`Remove “${point.text}”`} disabled={busy} onClick={() => edit.onRemove(point.id)}>
            <X {...ICON} />
          </IconButton>
        </span>
      )}
    </li>
  )
}

/** 8px: filled when the point is in the draft, an empty ring when not. */
function Dot({ inDraft }: { inDraft: boolean }) {
  return <span aria-hidden className={cx('size-2 shrink-0 rounded-full', inDraft ? 'bg-good' : 'border border-line-strong')} />
}

/** A quiet button that becomes one inline input: Enter adds, Esc puts the button back. */
function AddPoint({ busy, onAdd }: { busy?: boolean; onAdd: (text: string) => void }) {
  const [text, setText] = useState<string>()
  if (text === undefined) {
    return (
      <Button variant="text" size="sm" className="-ml-1 mt-1" disabled={busy} onClick={() => setText('')}>
        <Plus {...ICON} />
        Add a point
      </Button>
    )
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && text.trim()) {
      onAdd(text.trim())
      setText(undefined)
    }
    if (e.key === 'Escape') setText(undefined)
  }
  return (
    <div className="mt-1 flex">
      <input className={INPUT} aria-label="New point" placeholder="Add a point" autoFocus value={text} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={keys} onBlur={() => !text.trim() && setText(undefined)} />
    </div>
  )
}

/** The next step: what, whose and due, on two lines, with a left edge that turns warn when it is late. Not a card. */
function Step({ side, step, onSetStep, onFinishStep }: PlanTabProps) {
  const counselor = side === 'counselor'
  const set = counselor ? onSetStep : undefined
  const finish = counselor ? undefined : onFinishStep
  if (!step) {
    return set ? (
      <div>
        <Button size="sm" onClick={set}>
          Set a step
        </Button>
      </div>
    ) : null
  }
  return (
    <div data-plan-step={step.late ? 'late' : 'on-time'} className={cx('border-l-2 pl-2.5', step.late ? 'border-warn' : 'border-thread')}>
      <div className="flex items-center justify-between gap-2">
        <p className={SEC}>
          Next step{' '}
          <span className={cx('text-caption font-normal', step.late ? 'text-warn' : 'text-muted')}>
            {`· ${step.whose}`}
            {step.due && ` · due ${step.due}`}
          </span>
        </p>
        {set && (
          <Button variant="text" size="sm" onClick={set}>
            Change
          </Button>
        )}
      </div>
      <p className="text-label font-normal text-ink">{step.what}</p>
      {finish && (
        <Button size="sm" className="mt-2" onClick={finish}>
          I finished this step
        </Button>
      )}
    </div>
  )
}

// ── The 14-day line ──────────────────────────────────────────────────────────

/** One dot per day with a change, a ring on a day with a named version. Each is a button that compares that day with the one before. */
function Days({ days, onCompare }: { days: PlanTabDay[]; onCompare: (date: string) => void }) {
  const last = days.length - 1
  const latest = days.reduce((at, d, i) => (d.changed ? i : at), -1)
  return (
    <div data-plan-days>
      <p className={SEC}>Last 14 days</p>
      {/* 6px in from each end, so the first and last dots stay inside the rail. */}
      <div className="relative mx-1.5 mt-2 h-5">
        <span aria-hidden className="absolute inset-x-0 top-2.25 h-px bg-thread" />
        {days.map((d, i) =>
          d.changed || d.named ? (
            <button
              key={d.date}
              type="button"
              aria-label={d.label}
              title={d.label}
              data-day={d.named ? 'named' : 'changed'}
              style={{ left: `${last > 0 ? (i / last) * 100 : 0}%` }}
              className={cx(
                DAY,
                d.named ? 'top-1 size-3 border-2 border-accent bg-surface' : cx('top-1.5 size-2', i === latest ? 'bg-heading' : 'bg-accent'),
              )}
              onClick={() => onCompare(d.date)}
            />
          ) : null,
        )}
      </div>
      <p aria-hidden className="text-caption mt-1 flex justify-between text-muted">
        <span>{shortDate(days[0].date)}</span>
        <span>Today</span>
      </p>
    </div>
  )
}
