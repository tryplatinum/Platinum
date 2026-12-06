// One essay, opened from the student's Essays tab
// (/app/students/:studentId/essays/:essayId): the prompt, word limit and
// status; the text, plain with paragraphs; a live word count against the
// limit; and a column with the Thread, History and AI (below the text on a
// phone). The thread (components/essays/EssayThread.tsx) is the essay's one
// conversation: comments, messages, edits and who opened it.
//
// Saving is automatic (components/essays/session.ts): a version after 3
// seconds without typing, at most once a minute while typing, and on leaving.
// A save over a version someone else saved since is refused, and the page
// offers to compare, keep this text as a new version, or take theirs.
//
// Platinum never writes or rewrites essay text: everything in the box is
// what a person typed or pasted.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { EssayAiPanel } from '../../../components/essays/EssayAiPanel'
import { ShareWithStudent } from '../../../components/files/ShareWithStudent'
import { EssayHistory } from '../../../components/essays/EssayHistory'
import { essayDraftKey } from '../../../components/essays/essayDraft'
import { EssaySession, type SaveState } from '../../../components/essays/session'
import { EssayThread } from '../../../components/essays/EssayThread'
import { WordDiffView } from '../../../components/essays/WordDiffView'
import { Button, Facts, Modal, ModalFooter, Note, PageHeader, TabPanel, Tabs, cx, inputBase, textareaClass, usePageTitle, useTab, useToast, type TabItem } from '../../../components/ui'
import { ESSAY_STATUS, currentDraft, findStudent, fullName } from '../../../lib/derive'
import { draftScope } from '../../../lib/unsaved'
import { sawEssay } from '../../../services/essayActivity'
import { essayBackend } from '../../../services/essays'
import { useData, useStore } from '../../../store/store'
import { COMMENT_BODY_MAX, ESSAY_BODY_MAX, wordCount } from '../../../../shared/essays'
import type { EssayStatus, Student, StudentDocument } from '../../../types'

type Side = 'thread' | 'history' | 'ai'

const SAVE_WORDS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  unsaved: 'Not saved',
  failed: 'Not saved. Kept on this device; trying again in a minute.',
  too_long: `Not saved: an essay is kept up to ${ESSAY_BODY_MAX.toLocaleString('en-US')} characters.`,
  conflict: 'Not saved',
}

export default function EssayEditor() {
  const data = useData()
  const account = useStore((s) => s.account)
  const { studentId, essayId } = useParams()
  const student = findStudent(data, studentId)
  const essay = data.documents.find((d) => d.id === essayId && d.studentId === student?.id && d.kind === 'essay')
  usePageTitle(essay ? essay.name : 'Essay')
  if (!student) return <Navigate to="/app/students" replace />
  if (!essay) return <Navigate to={`/app/students/${student.id}?tab=essays`} replace />
  if (account.status !== 'ready') return null
  return <Editor key={essay.id} student={student} essay={essay} me={{ firmId: account.firmId, userId: account.userId, owner: account.role === 'owner' }} />
}

function Editor({ student, essay, me }: { student: Student; essay: StudentDocument; me: { firmId: string; userId: string; owner: boolean } }) {
  const data = useData()
  const updateDocument = useStore((s) => s.updateDocument)
  const toast = useToast()
  // The signed-in member is named even where the firm's list lacks them (the preview).
  const firmMembers = data.firm.members
  // Undefined when the firm's list could not be read: then nobody is called "Former counselor".
  const members = useMemo(() => (firmMembers ? { ...firmMembers, [me.userId]: firmMembers[me.userId] ?? 'You' } : undefined), [firmMembers, me.userId])
  const session = useMemo(
    () =>
      new EssaySession({
        backend: essayBackend(),
        writer: { firmId: me.firmId, userId: me.userId },
        studentId: student.id,
        documentId: essay.id,
        draftKey: essayDraftKey(draftScope(me.firmId, me.userId), essay.id),
      }),
    [me.firmId, me.userId, student.id, essay.id],
  )
  const snap = useSyncExternalStore(session.subscribe, () => session.snapshot)
  const box = useRef<HTMLTextAreaElement>(null)
  const [selection, setSelection] = useState<{ start: number; end: number }>()
  const [commenting, setCommenting] = useState<{ start: number; end: number; body: string }>()
  const [comparing, setComparing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [threadDraft, setThreadDraft] = useState('')
  const [params, setParams] = useSearchParams()
  const names = useMemo(() => ({ members, studentFirstName: student.firstName }), [members, student.firstName])

  // Load, save when due, and save on leaving: the route, the tab, or the window.
  useEffect(() => {
    // Opened: no longer new in the Inbox's Students tab.
    void session.load().then(() => session.snapshot.load === 'ready' && sawEssay(essay.id))
    const timer = window.setInterval(() => void session.tick(), 1000)
    const hidden = () => document.visibilityState === 'hidden' && void session.leave()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', hidden)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', hidden)
      void session.leave()
    }
  }, [session, essay.id])

  const tabs: TabItem<Side>[] = [
    { key: 'thread', label: 'Thread', count: session.threads().filter((t) => !t.root.resolvedAt && t.root.endOffset > t.root.startOffset).length },
    { key: 'history', label: 'History', count: snap.versions.length },
    { key: 'ai', label: 'AI' },
  ]
  const side = useTab(tabs, 'side')
  const words = wordCount(snap.text)
  const over = essay.wordLimit !== undefined && essay.wordLimit > 0 && words > essay.wordLimit
  const status = essay.status ?? 'not_started'
  const legacy = currentDraft(essay)
  const pick = (start: number, end: number) => {
    const el = box.current
    if (!el) return
    el.focus()
    el.setSelectionRange(start, end)
    setSelection({ start, end })
  }
  const readSelection = () => {
    const el = box.current
    if (!el) return
    setSelection(el.selectionEnd > el.selectionStart ? { start: el.selectionStart, end: el.selectionEnd } : undefined)
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        above={
          <>
            <Link to={`/app/students/${student.id}?tab=essays`} className="tap-link underline-offset-2 hover:underline">
              {fullName(student)} · Essays
            </Link>
          </>
        }
        title={essay.name}
        actions={
          <>
            {/* Shared, the student opens it on their own page and writes in it there. */}
            <ShareWithStudent doc={essay} firstName={student.firstName} />
            <Button onClick={() => setImporting(true)} disabled={snap.load !== 'ready' || snap.save === 'conflict'}>
              Import text
            </Button>
            <Button variant="primary" onClick={() => void session.save()} disabled={snap.load !== 'ready' || !session.dirty || snap.save === 'conflict' || snap.save === 'saving'}>
              Save now
            </Button>
          </>
        }
      />

      <Facts
        labelWidth="w-28"
        facts={[
          { label: 'For', hide: !essay.target, value: essay.target },
          { label: 'Prompt', hide: !essay.essayPrompt, value: <span className="whitespace-pre-wrap">{essay.essayPrompt}</span> },
          { label: 'Word limit', value: essay.wordLimit ? `${essay.wordLimit} words` : 'None set' },
          {
            label: 'Status',
            value: (
              <select aria-label="Status" className={inputBase} value={status} onChange={(e) => updateDocument(essay.id, { status: e.target.value as EssayStatus })}>
                {(Object.keys(ESSAY_STATUS) as EssayStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {s === 'waiting_on_student' ? `Waiting on ${student.firstName}` : ESSAY_STATUS[s].label}
                  </option>
                ))}
              </select>
            ),
          },
        ]}
      />

      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Essay text" className="flex min-w-0 flex-col gap-3">
          {snap.load === 'loading' && <p className="text-body text-muted">Opening the essay…</p>}
          {snap.load === 'missing' && <Note tone="warn">Essay versions are not on the database yet. Until they are, use the essay panel on the Essays tab.</Note>}
          {snap.load === 'failed' && (
            <Note tone="bad" role="alert">
              The essay could not be opened. <button type="button" className="underline" onClick={() => void session.load()}>Try again</button>
            </Note>
          )}

          {snap.load === 'ready' && (
            <>
              {snap.save === 'conflict' && (
                <div role="alert" className="flex flex-col gap-3 border-y border-warn py-3">
                  <p className="text-body text-warn">Someone saved a newer version. Your text is not saved yet, and it is kept on this device.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => setComparing(!comparing)} aria-expanded={comparing}>
                      {comparing ? 'Hide comparison' : 'Compare'}
                    </Button>
                    <Button
                      variant="primary"
                      onClick={async () => {
                        const answer = await session.keepMine()
                        if (answer?.kind !== 'saved') toast('Not saved. Try again.')
                        else setComparing(false)
                      }}
                    >
                      Keep mine as a new version
                    </Button>
                    <Button variant="text" onClick={() => (session.takeTheirs(), setComparing(false))}>
                      Use theirs
                    </Button>
                  </div>
                  {comparing && <WordDiffView from={snap.conflict?.theirs?.body ?? ''} to={snap.text} fromLabel="theirs" toLabel="yours" />}
                </div>
              )}
              {snap.restored && snap.save !== 'conflict' && <Note>Restored what you typed on this device and had not saved.</Note>}
              {snap.versions.length === 0 && legacy && !snap.text && (
                <div className="flex flex-wrap items-center gap-3 border-y border-line py-3">
                  <p className="text-body min-w-0 flex-1">Draft {legacy.n} was pasted in the essay panel before the editor.</p>
                  <Button onClick={() => void session.importText(legacy.text)}>Start from draft {legacy.n}</Button>
                </div>
              )}
              <textarea
                ref={box}
                className={cx(textareaClass, 'min-h-[60vh] font-[inherit] text-body')}
                value={snap.text}
                onChange={(e) => session.edit(e.target.value)}
                onSelect={readSelection}
                onKeyUp={readSelection}
                onMouseUp={readSelection}
                aria-label={`${student.firstName}’s essay`}
                aria-describedby="essay-count"
                spellCheck
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p id="essay-count" className={cx('text-caption nums', over ? 'text-bad' : 'text-muted')} aria-live="polite">
                  {words}
                  {essay.wordLimit ? ` of ${essay.wordLimit}` : ''} words{over ? ` · ${words - (essay.wordLimit ?? 0)} over` : ''}
                </p>
                <p className={cx('text-caption', snap.save === 'saved' || snap.save === 'saving' ? 'text-muted' : 'text-warn')} role="status">
                  {SAVE_WORDS[snap.save]}
                </p>
              </div>
              {commenting ? (
                <form
                  className="flex flex-col gap-2 border-y border-line py-3"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const made = await session.comment(commenting.start, commenting.end, commenting.body)
                    if (made === 'not_saved' || !made) return toast('The comment was not saved. Try again.')
                    setCommenting(undefined)
                  }}
                >
                  <p className="text-caption text-muted">On “{snap.text.slice(commenting.start, commenting.end).slice(0, 120)}”</p>
                  <textarea className={textareaClass} rows={3} maxLength={COMMENT_BODY_MAX} autoFocus aria-label="Comment" value={commenting.body} onChange={(e) => setCommenting({ ...commenting, body: e.target.value })} />
                  <div className="flex gap-2">
                    <Button type="submit" variant="primary" disabled={!commenting.body.trim()}>
                      Comment
                    </Button>
                    <Button onClick={() => setCommenting(undefined)}>Cancel</Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={!selection || snap.save === 'conflict'} onClick={() => selection && setCommenting({ ...selection, body: '' })}>
                    Comment
                  </Button>
                  <p className="text-caption text-muted">{selection ? 'On the selected words.' : 'Select words in the essay to comment on them.'}</p>
                </div>
              )}
              <p className="text-caption text-muted">Platinum never writes or rewrites essay text.</p>
            </>
          )}
        </section>

        <aside aria-label="Thread, history and AI" className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <Tabs tabs={tabs} param="side" label="Essay tools" />
          {snap.load === 'ready' && (
            <TabPanel tab={side} label={tabs.find((t) => t.key === side)?.label ?? ''}>
              {side === 'thread' && (
                <EssayThread
                  session={session}
                  names={names}
                  me={me}
                  onPick={pick}
                  draft={threadDraft}
                  onDraft={setThreadDraft}
                  audience={essay.sharedWithStudent ? `${student.firstName} reads this thread, except AI suggestions.` : `Only your firm reads this thread. Share the essay and ${student.firstName} reads it too, except AI suggestions.`}
                />
              )}
              {side === 'history' && <EssayHistory session={session} members={members} studentFirstName={student.firstName} />}
              {side === 'ai' && (
                <EssayAiPanel
                  essay={essay}
                  student={student}
                  versionId={snap.base?.id}
                  session={session}
                  onUseInThread={(text) => {
                    setThreadDraft(text)
                    const next = new URLSearchParams(params)
                    next.delete('side')
                    setParams(next, { replace: true })
                  }}
                />
              )}
            </TabPanel>
          )}
        </aside>
      </div>

      {importing && (
        <ImportModal
          onClose={() => setImporting(false)}
          onImport={async (text) => {
            const answer = await session.importText(text)
            if (answer?.kind === 'saved') setImporting(false)
            else toast(answer?.kind === 'conflict' ? 'Someone saved a newer version. Nothing was imported.' : 'Not imported. Try again.')
          }}
        />
      )}
    </div>
  )
}

function ImportModal({ onClose, onImport }: { onClose: () => void; onImport: (text: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Import text" onClose={onClose} wide>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await onImport(text)
          setBusy(false)
        }}
      >
        <p className="text-body text-muted">Paste the essay. It becomes a new version marked Imported; every earlier version stays in the history. Reading a file from the student’s Documents is not available yet.</p>
        <textarea className={textareaClass} rows={12} maxLength={ESSAY_BODY_MAX} data-autofocus aria-label="Essay text to import" value={text} onChange={(e) => setText(e.target.value)} />
        <ModalFooter note={`${wordCount(text)} words`}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!text.trim()}>
            Import
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
