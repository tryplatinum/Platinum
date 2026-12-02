// A student's essays, grouped by where they are going. Selecting one opens a
// side panel with the draft, its history, and AI feedback for review.
//
// GUARDRAIL: feedback is what works, questions for the student, and what to
// work on. It never contains replacement text (the schema in
// shared/contract.ts has no field for it), and the panel says so.

import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApprovalCard } from '../../../components/ApprovalCard'
import { Spark } from '../../../components/Logo'
import {
  AiErrorNote,
  AiTag,
  ApprovalStamp,
  Button,
  Section,
  Disclosure,
  Empty,
  Field,
  FilterChips,
  Pill,
  PlaceholderNote,
  SectionLabel,
  Thinking,
  cx,
  inputBase,
  inputClass,
  textareaClass,
  useAi,
  useConfirm,
} from '../../../components/ui'
import { formatDate } from '../../../lib/dates'
import { ESSAY_STATUS, currentDraft, essayApproval, essayGroups, wordCount, type EssayGroup } from '../../../lib/derive'
import { essayFeedback } from '../../../services/ai'
import { useData, useStore } from '../../../store/store'
import { ApplyTemplate, TemplatePicker } from '../../../components/templates'
import type { EssayFeedback, EssayStatus, Student, StudentDocument, Template } from '../../../types'

type Filter = 'all' | 'college' | 'summer' | 'feedback'

const statusLabel = (status: EssayStatus, student: Student) => (status === 'waiting_on_student' ? `Waiting on ${student.firstName}` : ESSAY_STATUS[status].label)

function draftLine(doc: StudentDocument): { top: string; bottom: string } {
  const draft = currentDraft(doc)
  const limit = doc.wordLimit ? ` of ${doc.wordLimit}` : ''
  if (draft) return { top: `Draft ${draft.n} · ${formatDate(draft.savedOn)}`, bottom: `${wordCount(draft.text)}${limit} words` }
  if (doc.url) return { top: 'Draft in linked document', bottom: doc.wordLimit ? `Limit ${doc.wordLimit} words` : 'Text not pasted here' }
  return { top: 'No draft yet', bottom: doc.wordLimit ? `0 of ${doc.wordLimit} words` : '' }
}

export default function EssaysTab({ student }: { student: Student }) {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<Filter>('all')
  const [adding, setAdding] = useState(false)
  const [picking, setPicking] = useState(false)
  const [giving, setGiving] = useState<Template>()
  const { college, summer, counts } = essayGroups(data, student.id)
  const selectedId = params.get('essay')
  const selected = data.documents.find((d) => d.id === selectedId && d.studentId === student.id && d.kind === 'essay')
  const [pressed, setPressed] = useState<string>()
  const select = (id?: string) => {
    setPressed(id)
    // Back to the row it was opened from.
    if (!id && selectedId) requestAnimationFrame(() => document.getElementById(`essay-${selectedId}`)?.focus())
    const next = new URLSearchParams(params)
    if (id) next.set('essay', id)
    else next.delete('essay')
    setParams(next, { replace: true })
  }
  const keep = (e: StudentDocument) => filter !== 'feedback' || e.status === 'needs_feedback' || e.feedback?.review === 'pending'
  const visible = (groups: EssayGroup[]) => groups.map((g) => ({ ...g, essays: g.essays.filter(keep) })).filter((g) => g.essays.length > 0)
  const collegeGroups = filter === 'summer' ? [] : visible(college)
  const summerGroups = filter === 'college' ? [] : visible(summer)

  const group = (g: EssayGroup, prefix: string) => (
    <Section key={g.key} title={g.title} count={`${prefix}${g.deadline ? ` · due ${formatDate(g.deadline)}` : ''}`}>
      <ul>
        {g.essays.map((e) => {
          const line = draftLine(e)
          const status = e.status ?? 'not_started'
          return (
            <li key={e.id} className="border-b border-line">
              <button
                type="button"
                id={`essay-${e.id}`}
                aria-current={selected?.id === e.id}
                onClick={() => select(e.id)}
                className="row flex min-h-16 w-full flex-wrap items-center gap-x-4 gap-y-1 py-2 text-left"
              >
                <span className="min-w-[10rem] flex-1">
                  <span className="text-row block">{e.name}</span>
                  <span className="text-caption block text-muted">{[e.topic, line.top, line.bottom].filter(Boolean).slice(0, 2).join(' · ')}</span>
                </span>
                <Pill tone={ESSAY_STATUS[status].tone}>{statusLabel(status, student)}</Pill>
                {e.feedback?.review === 'pending' && <Spark size={12} title="Feedback to approve" />}
              </button>
            </li>
          )
        })}
      </ul>
    </Section>
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips
          label="Filter essays"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'college', label: 'College', count: counts.college },
            { value: 'summer', label: 'Summer', count: counts.summer },
            { value: 'feedback', label: 'Needs your feedback', count: counts.needsFeedback },
          ]}
        />
        <span className="flex flex-wrap gap-2">
          <Button variant="text" onClick={() => setPicking(true)}>
            From a template
          </Button>
          <Button onClick={() => setAdding(true)}>Add essay</Button>
        </span>
      </div>
      {picking && (
        <TemplatePicker
          kinds={['handout']}
          title="Give a handout"
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false)
            setGiving(t)
          }}
        />
      )}
      {giving && <ApplyTemplate template={giving} students={[student]} onClose={() => setGiving(undefined)} />}

      {adding && <AddEssayForm student={student} onDone={(id) => (setAdding(false), id && select(id))} />}

      <div className={cx('grid grid-cols-1 items-start gap-12', selected && 'xl:grid-cols-[minmax(0,1fr)_420px] xl:gap-16')}>
        <div className="flex min-w-0 flex-col gap-12">
          {counts.all === 0 && !adding ? (
            <Empty title="No essays yet.">
              <Button onClick={() => setAdding(true)}>Add essay</Button>
            </Empty>
          ) : counts.all === 0 ? null : collegeGroups.length + summerGroups.length === 0 ? (
            <Empty title="No essays match.">
              <Button onClick={() => setFilter('all')}>Show all</Button>
            </Empty>
          ) : (
            <>
              {collegeGroups.map((g) => group(g, 'College'))}
              {summerGroups.map((g) => group(g, 'Summer'))}
            </>
          )}
        </div>
        {selected && <EssayPanel key={selected.id} doc={selected} student={student} pressed={pressed === selected.id} onClose={() => select()} />}
      </div>
    </>
  )
}

// ── Add an essay ────────────────────────────────────────────────────────────

function AddEssayForm({ student, onDone }: { student: Student; onDone: (id?: string) => void }) {
  const addDocument = useStore((s) => s.addDocument)
  const [f, setF] = useState({ name: '', target: '', essayGroup: 'college' as 'college' | 'summer', wordLimit: '', topic: '', essayPrompt: '', url: '' })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  return (
    <Section title="New essay">
      <form
        className="flex flex-col gap-4 border-b border-line pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          const id = addDocument({
            studentId: student.id,
            name: f.name.trim(),
            kind: 'essay',
            addedBy: 'counselor',
            essayGroup: f.essayGroup,
            target: f.target.trim(),
            topic: f.topic.trim() || undefined,
            essayPrompt: f.essayPrompt.trim() || undefined,
            wordLimit: Number(f.wordLimit) || undefined,
            url: f.url.trim() || undefined,
          })
          onDone(id)
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Essay">
            <input className={inputClass} required autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name" />
          </Field>
          <Field label="For" hint="School or program. Same ones are grouped.">
            <input className={inputClass} required value={f.target} onChange={(e) => set({ target: e.target.value })} placeholder="School" />
          </Field>
          <Field label="Kind">
            <select className={inputClass} value={f.essayGroup} onChange={(e) => set({ essayGroup: e.target.value as 'college' | 'summer' })}>
              <option value="college">College application</option>
              <option value="summer">Summer program</option>
            </select>
          </Field>
          <Field label="Word limit">
            <input className={inputClass} inputMode="numeric" value={f.wordLimit} onChange={(e) => set({ wordLimit: e.target.value })} placeholder="350" />
          </Field>
          <Field label="Topic">
            <input className={inputClass} value={f.topic} onChange={(e) => set({ topic: e.target.value })} />
          </Field>
          <Field label="Link to draft">
            <input className={inputClass} type="url" value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="Link" />
          </Field>
        </div>
        <Field label="Prompt">
          <textarea className={textareaClass} rows={2} value={f.essayPrompt} onChange={(e) => set({ essayPrompt: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="text" className="text-muted" onClick={() => onDone()}>
            Cancel
          </Button>
          <Button type="submit">
            Add essay
          </Button>
        </div>
      </form>
    </Section>
  )
}

// ── The selected essay ──────────────────────────────────────────────────────

function EssayPanel({ doc, student, pressed, onClose }: { doc: StudentDocument; student: Student; /** Opened by a press just now, not by the address. */ pressed: boolean; onClose: () => void }) {
  const { saveEssayDraft, updateDocument, removeDocument, setEssayFeedback } = useStore.getState()
  const data = useData()
  const confirm = useConfirm()
  const { busy, error, run } = useAi()
  const draft = currentDraft(doc)
  const [text, setText] = useState(draft?.text ?? '')
  const [showDraft, setShowDraft] = useState(!draft)
  const [showHistory, setShowHistory] = useState(false)
  // Keep the editor in step when the saved draft changes underneath it.
  useEffect(() => setText(draft?.text ?? ''), [draft?.n, draft?.text])

  // On a phone the panel opens under the list, out of sight: go to it. Not when the page opened with it.
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!pressed || window.innerWidth >= 1280) return
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'start' })
  }, [pressed])

  const feedback = doc.feedback
  const pending = feedback?.review === 'pending'
  const dirty = text !== (draft?.text ?? '')
  const status = doc.status ?? 'not_started'
  const stale = feedback && draft && feedback.draftN !== undefined && feedback.draftN !== draft.n
  const getFeedback = () => run(async () => setEssayFeedback(doc.id, await essayFeedback(doc, student)))

  return (
    <aside ref={panel} tabIndex={-1} aria-label="Selected essay" className="motion-rise flex min-w-0 flex-col gap-4 focus:outline-none xl:sticky xl:top-6">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-section">{doc.name}</h2>
          <p className="text-caption text-muted">
            {doc.target} · {draft ? `Draft ${draft.n} · ${wordCount(draft.text)}${doc.wordLimit ? ` of ${doc.wordLimit}` : ''} words · saved ${formatDate(draft.savedOn)}` : 'no draft pasted yet'}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close essay panel" className="control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading">
          <X size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label>
          <SectionLabel className="mb-1">Status</SectionLabel>
          <select className={inputBase} value={status} onChange={(e) => updateDocument(doc.id, { status: e.target.value as EssayStatus })}>
            {(Object.keys(ESSAY_STATUS) as EssayStatus[]).map((s) => (
              <option key={s} value={s}>
                {statusLabel(s, student)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <SectionLabel className="mb-1">Word limit</SectionLabel>
          <input className={cx(inputBase, 'w-24')} inputMode="numeric" defaultValue={doc.wordLimit ?? ''} onBlur={(e) => updateDocument(doc.id, { wordLimit: Number(e.target.value) || undefined })} />
        </label>
        {doc.url && (
          <a href={doc.url} target="_blank" rel="noreferrer" className="text-label flex min-h-10 items-center text-accent underline">
            Open linked document
          </a>
        )}
      </div>

      {doc.essayPrompt && <p className="text-caption text-muted">{doc.essayPrompt}</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setShowDraft(!showDraft)} aria-expanded={showDraft}>
          {showDraft ? 'Hide draft' : draft ? 'Open draft' : 'Paste a draft'}
        </Button>
        {(doc.drafts?.length ?? 0) > 1 && (
          <Button onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory}>
            Draft history
          </Button>
        )}
      </div>

      {showDraft && (
        <div className="flex flex-col gap-2">
          <textarea
            className={textareaClass}
            rows={14}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={`${student.firstName}’s draft`}
            placeholder="Draft"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => saveEssayDraft(doc.id, text, false)} disabled={!dirty || !draft}>
              Save over draft {draft?.n ?? 1}
            </Button>
            <Button onClick={() => saveEssayDraft(doc.id, text, true)} disabled={!dirty || !text.trim()}>
              Save as draft {(draft?.n ?? 0) + 1}
            </Button>
            <span className="text-caption text-muted">
              {wordCount(text)}
              {doc.wordLimit ? ` of ${doc.wordLimit}` : ''} words
            </span>
          </div>
        </div>
      )}

      {showHistory && (
        <ul className="flex flex-col gap-2">
          {[...(doc.drafts ?? [])].reverse().map((d) => (
            <li key={d.n}>
              <Disclosure label={`Draft ${d.n} · ${formatDate(d.savedOn)} · ${wordCount(d.text)} words`}>
                <p className="text-body max-w-prose whitespace-pre-wrap">{d.text}</p>
              </Disclosure>
            </li>
          ))}
        </ul>
      )}

      {/* Feedback */}
      <div tabIndex={-1} data-focus-home className="flex flex-col gap-3 focus:outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-row">Feedback</h3>
          {feedback && (pending ? <AiTag source={feedback.source} /> : <Pill tone={feedback.review === 'approved' ? 'good' : 'neutral'}>{feedback.review === 'approved' ? `Shared with ${student.firstName}` : 'Discarded'}</Pill>)}
        </div>
        <AiErrorNote message={error} />
        {busy && <Thinking inline label="Reading the draft…" />}

        {!feedback && !busy && <p className="text-body text-muted">{draft ? 'No feedback yet.' : 'Paste a draft first.'}</p>}

        {feedback && !busy && (
          <>
            <PlaceholderNote source={feedback.source} />
            {stale && <p className="text-caption text-warn">About draft {feedback.draftN}. The current draft is {draft.n}.</p>}
            {pending ? (
              <ApprovalCard item={essayApproval(data, doc)} compact>
                <Feedback feedback={feedback} student={student} />
              </ApprovalCard>
            ) : (
              <Feedback feedback={feedback} student={student} />
            )}
            <ApprovalStamp approval={feedback.approval} />
          </>
        )}

        <div className="flex flex-wrap gap-2">
          {!busy && (!feedback || !pending || stale) && (
            <Button onClick={getFeedback} disabled={!draft?.text.trim()}>
              {feedback ? 'Refresh feedback' : 'Get feedback'}
            </Button>
          )}
        </div>
      </div>

      <p className="text-caption text-muted">Feedback only. Essay text is never rewritten.</p>

      <Button
        variant="danger"
        className="self-start"
        onClick={async () => {
          if (!(await confirm({ title: 'Delete essay', body: `Delete “${doc.name}” and its drafts?`, action: 'Delete essay' }))) return
          removeDocument(doc.id)
          onClose()
        }}
      >
        Delete essay
      </Button>
    </aside>
  )
}

function Feedback({ feedback, student }: { feedback: EssayFeedback; student: Student }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body">{feedback.overall}</p>
      <div>
        <SectionLabel>What works</SectionLabel>
        <ul className="text-body mt-1 list-disc space-y-1 pl-5">
          {feedback.strengths.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
      <div>
        <SectionLabel>Questions for {student.firstName}</SectionLabel>
        <ul className="text-body mt-1 list-disc space-y-1 pl-5">
          {feedback.points.map((p, i) => (
            <li key={i}>{p.question}</li>
          ))}
        </ul>
      </div>
      <div>
        <SectionLabel>To work on</SectionLabel>
        <ul className="text-body mt-1 list-disc space-y-1 pl-5">
          {feedback.points.map((p, i) => (
            <li key={i}>
              <span className="font-semibold">
                {p.area}
                {p.location && ` · ${p.location}`}:
              </span>{' '}
              {p.observation}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
