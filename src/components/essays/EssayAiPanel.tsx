// The AI tab of the essay editor: Brainstorm, Guide and What changed.
//
// Whatever arrives here only comments, asks or summarises. It never writes,
// rewrites or completes essay text: the server's schemas have no field for it,
// and every answer is checked against the student's essays before it is shown
// or saved (shared/essayGuard.ts). Each request spends from the firm's daily
// AI allowance (server/essays/ai.ts).
//
//   Brainstorm     angles for the prompt from the student's record, each with
//                  its sources. "Use in the thread" puts one in the thread's
//                  box for the counselor to edit and send, or not: the AI
//                  never posts to the thread itself.
//   Guide          margin notes on the current version, saved as AI comments,
//                  placed by their quote. Resolve or delete each.
//   What changed   the words added and cut between two versions, counted by
//                  our code; the AI only words a short summary.

import { useState } from 'react'
import { ESSAY_ECHO_MESSAGE, type EssayAiReply } from '../../../shared/essayAi'
import { essayCommentFrom, type EssayComment } from '../../../shared/essays'
import { AiFailure, AiUnavailable, callEssayAi } from '../../services/aiClient'
import { useData, useStore } from '../../store/store'
import type { Student, StudentDocument } from '../../types'
import { Button, Field, Note, Pill, RuledHeading, Thinking, TypedTextarea, inputBase, textareaClass, useToast } from '../ui'
import { SOURCE_KIND_LABEL, angleSources } from './aiSources'
import { mayResolve, type EssaySession } from './session'

type Busy = 'angles' | 'guide' | 'changes' | undefined

/** What a failure says. The guard's refusal is said as the server gives it. */
function said(error: unknown): string {
  if (error instanceof AiUnavailable) return 'The AI is not available here. Everything else on this page works.'
  if (error instanceof AiFailure) return error.message
  return ESSAY_ECHO_MESSAGE
}

export function EssayAiPanel({ essay, student, versionId, session, onUseInThread }: { essay: StudentDocument; student: Student; versionId?: string; session?: EssaySession; /** Puts text in the thread's box and shows the thread. */ onUseInThread?: (text: string) => void }) {
  const data = useData()
  const account = useStore((s) => s.account)
  const toast = useToast()
  const [busy, setBusy] = useState<Busy>()
  const [error, setError] = useState<{ part: Busy; text: string }>()
  const [prompt, setPrompt] = useState(essay.essayPrompt ?? '')
  const [angles, setAngles] = useState<EssayAiReply<'essayAngles'>['angles']>()
  const [saved, setSaved] = useState<Record<number, true>>({})
  const [kept, setKept] = useState<Record<number, 'saving' | true>>({})
  const versions = session?.snapshot.versions ?? []
  const [from, setFrom] = useState<string>()
  const [to, setTo] = useState<string>()
  const [summary, setSummary] = useState<EssayAiReply<'essayChanges'>>()
  const me = account.status === 'ready' ? { userId: account.userId, owner: account.role === 'owner' } : undefined
  const aiComments = (session?.snapshot.comments ?? []).filter((c) => c.kind === 'ai')

  async function run<T>(part: Exclude<Busy, undefined>, work: () => Promise<T>): Promise<T | undefined> {
    setBusy(part)
    setError(undefined)
    try {
      return await work()
    } catch (e) {
      setError({ part, text: said(e) })
      return undefined
    } finally {
      setBusy(undefined)
    }
  }

  const sources = angleSources(data, student)
  const brainstorm = () =>
    run('angles', async () => {
      const reply = await callEssayAi('essayAngles', { documentId: essay.id, prompt: prompt.trim(), studentFirstName: student.firstName, sources })
      setAngles(reply.angles)
      setSaved({})
      setKept({})
    })

  // Not posted: the counselor reads it in the thread's box, changes it or not, and sends it themselves.
  const angleToThread = (i: number) => {
    const angle = angles?.[i]
    if (!angle || !onUseInThread) return
    onUseInThread(`Angle to explore: ${angle.title}. ${angle.why}`)
    setSaved((s) => ({ ...s, [i]: true }))
  }

  // Kept for the firm only: a counselor-only note on the thread, never shown to the student and never read by anything that drafts a message.
  const keepForMe = async (i: number) => {
    const angle = angles?.[i]
    if (!angle || !session || kept[i]) return
    setKept((k) => ({ ...k, [i]: 'saving' }))
    const made = await session.note(`Angle to explore: ${angle.title}. ${angle.why}`, { counselorOnly: true })
    if (made && made !== 'not_saved') {
      setKept((k) => ({ ...k, [i]: true }))
      toast('Saved on the thread, for your firm only.')
    } else {
      setKept((k) => {
        const next = { ...k }
        delete next[i]
        return next
      })
      toast(made === 'not_saved' ? 'Save the essay first, then try again.' : 'Not saved. Try again.')
    }
  }

  const guide = () =>
    run('guide', async () => {
      if (!versionId) return
      const reply = await callEssayAi('essayGuide', { documentId: essay.id, versionId })
      const made: EssayComment[] = reply.comments.map((c) => essayCommentFrom(c))
      session?.took(made)
      toast(`${made.length} AI ${made.length === 1 ? 'comment' : 'comments'} added.${reply.dropped ? ` ${reply.dropped} could not be placed in the text and were left out.` : ''}`)
    })

  const dismiss = async (c: EssayComment) => {
    try {
      await callEssayAi('essayDismiss', { commentId: c.id })
      session?.forget(c.id)
    } catch (e) {
      toast(said(e))
    }
  }

  const pickFrom = from ?? versions.at(-2)?.id
  const pickTo = to ?? versions.at(-1)?.id
  const changes = () =>
    run('changes', async () => {
      if (!pickFrom || !pickTo || pickFrom === pickTo) return
      setSummary(await callEssayAi('essayChanges', { documentId: essay.id, fromVersionId: pickFrom, toVersionId: pickTo }))
    })
  const versionLabel = (id: string) => `Version ${versions.findIndex((v) => v.id === id) + 1}`

  return (
    <div className="flex flex-col gap-8">
      <Note tone="accent">The AI comments and asks. It never writes or rewrites essay text.</Note>

      <section className="flex flex-col gap-3" aria-labelledby="ai-brainstorm">
        <RuledHeading level={3} id="ai-brainstorm">
          Brainstorm
        </RuledHeading>
        <Field label="Prompt">
          <TypedTextarea className={textareaClass} rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000} />
        </Field>
        <p className="text-caption text-muted">
          Draws on {sources.length} {sources.length === 1 ? 'item' : 'items'} from {student.firstName}’s record: activities, things to remember and approved meeting recaps.
        </p>
        <div>
          <Button onClick={() => void brainstorm()} busy={busy === 'angles'} disabled={Boolean(busy) || !prompt.trim()}>
            Brainstorm angles
          </Button>
        </div>
        {busy === 'angles' && <Thinking label="Brainstorming…" inline />}
        {error?.part === 'angles' && <Note tone="bad" role="alert">{error.text}</Note>}
        {angles && angles.length === 0 && <p className="text-body text-muted">No angles came back. Try again.</p>}
        {angles && angles.length > 0 && (
          <ul className="flex flex-col">
            {angles.map((a, i) => (
              <li key={i} className="flex flex-col gap-1 border-b border-line py-3">
                <span className="text-row">{a.title}</span>
                <span className="text-body text-muted">{a.why}</span>
                {a.sources.length > 0 && (
                  <span className="flex flex-wrap gap-1">
                    {a.sources.map((s) => (
                      <Pill key={s.id}>
                        {SOURCE_KIND_LABEL[s.kind]}: {s.label}
                      </Pill>
                    ))}
                  </span>
                )}
                <span className="flex flex-wrap gap-2">
                  {saved[i] ? (
                    <span className="text-caption text-muted">In the thread’s box, not sent.</span>
                  ) : (
                    <Button variant="text" onClick={() => angleToThread(i)} disabled={!onUseInThread}>
                      Use in the thread
                    </Button>
                  )}
                  {kept[i] === true ? (
                    <span className="text-caption text-muted">Saved for your firm only.</span>
                  ) : (
                    <Button variant="text" onClick={() => void keepForMe(i)} disabled={!session || !versionId || kept[i] === 'saving'} title="A note on the thread that only your firm sees. Never sent to the student or a parent.">
                      Save for me
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="ai-guide">
        <RuledHeading level={3} id="ai-guide" count={aiComments.length || undefined}>
          Guide
        </RuledHeading>
        <p className="text-caption text-muted">Margin notes on the current version: what is on the page, and a question for {student.firstName}. Each is saved as a comment.</p>
        <div>
          <Button onClick={() => void guide()} busy={busy === 'guide'} disabled={Boolean(busy) || !versionId}>
            Get feedback on this version
          </Button>
        </div>
        {!versionId && <p className="text-caption text-muted">Feedback needs a saved version.</p>}
        {busy === 'guide' && <Thinking label="Reading the draft…" inline />}
        {error?.part === 'guide' && <Note tone="bad" role="alert">{error.text}</Note>}
        {aiComments.length > 0 && (
          <ul className="flex flex-col">
            {aiComments.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 border-b border-line py-3">
                {c.quote && <span className="text-caption text-muted">“{c.quote}”</span>}
                <span className="text-body whitespace-pre-line">{c.body}</span>
                <span className="flex flex-wrap items-center gap-2">
                  {c.resolvedAt ? <Pill tone="good">Resolved</Pill> : null}
                  {me && mayResolve(c, me) && (
                    <Button variant="text" onClick={() => void session?.resolve(c.id, !c.resolvedAt)}>
                      {c.resolvedAt ? 'Reopen' : 'Resolve'}
                    </Button>
                  )}
                  {me && mayResolve(c, me) && (
                    <Button variant="text" onClick={() => void dismiss(c)}>
                      Delete
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="ai-changes">
        <RuledHeading level={3} id="ai-changes">
          What changed
        </RuledHeading>
        {versions.length < 2 ? (
          <p className="text-caption text-muted">Two versions are needed to compare.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <Field label="From">
                <select className={inputBase} value={pickFrom} onChange={(e) => setFrom(e.target.value)}>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {versionLabel(v.id)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="To">
                <select className={inputBase} value={pickTo} onChange={(e) => setTo(e.target.value)}>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {versionLabel(v.id)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div>
              <Button onClick={() => void changes()} busy={busy === 'changes'} disabled={Boolean(busy) || !pickFrom || !pickTo || pickFrom === pickTo}>
                Summarise the changes
              </Button>
            </div>
            {busy === 'changes' && <Thinking label="Comparing…" inline />}
            {error?.part === 'changes' && <Note tone="bad" role="alert">{error.text}</Note>}
            {summary && (
              <div className="flex flex-col gap-1">
                <p className="text-caption text-muted">
                  {summary.added} words added · {summary.removed} cut{summary.moved ? ` · ${summary.moved} moved` : ''} (counted, not AI)
                </p>
                <p className="text-body">{summary.summary}</p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
