// One essay on the student's own page: the prompt, the word limit and the
// status, the text, and the Thread and History. It runs A's essay editor core
// (components/essays/session.ts, EssayThread, EssayHistory, WordDiffView)
// with a student backend (services/studentPlatform.ts), so the rules are the
// counselor editor's: a version 3 seconds after typing stops (at most one a
// minute) and on leaving, a save over a newer version refused with Compare,
// Keep mine and Use theirs, typed text kept on this device until it is saved.
//
// For a student: there is no AI tab and nothing here calls a model; an AI
// comment is never sent to the student, so none can show (EssayThread leaves
// them out again); comments cannot be resolved; status is read only. Everything is plain text: the essay is a
// textarea and every comment a text node.
//
// Under a link, typed text waits in this tab's sessionStorage, so it is gone
// with the tab like the link itself. Signed in, it waits in localStorage under
// the same prefix as the counselor's drafts, so signing out clears it.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { COMMENT_BODY_MAX, ESSAY_BODY_MAX, wordCount } from '../../../shared/essays'
import { EssayHistory } from '../essays/EssayHistory'
import { essayDraftKey } from '../essays/essayDraft'
import { EssaySession, type SaveState } from '../essays/session'
import { EssayThread } from '../essays/EssayThread'
import { WordDiffView } from '../essays/WordDiffView'
import { CHAT_POLL_MS, useChatPolling } from '../essays/workspace/useChatPolling'
import { useReviews } from '../essays/workspace/useReviews'
import { Button, Facts, Note, TabPanel, Tabs, cx, textareaClass, usePageTitle, useTab, useToast, type TabItem } from '../ui'
import type { DraftStorage } from '../../lib/unsaved'
import { studentEssayStatus } from '../../lib/studentApp'
import { onEssayMovedToDoc, studentAction, studentEssayBackend } from '../../services/studentPlatform'
import { StudentDocEssay } from './StudentDocEssay'

type Side = 'thread' | 'history'

const SAVE_WORDS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  unsaved: 'Not saved yet',
  failed: 'Not saved. Kept on this device; trying again in a minute.',
  too_long: `Not saved: an essay is kept up to ${ESSAY_BODY_MAX.toLocaleString('en-US')} characters.`,
  conflict: 'Not saved',
}

const TEXT_LINK = 'text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11'

function tabStorage(): DraftStorage | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage
  } catch {
    return undefined
  }
}

export function StudentEssayEditor({ essayId, studentId, firstName, token, back }: { essayId: string; studentId: string; firstName: string; token: string | undefined; back: string }) {
  const toast = useToast()
  const backend = useMemo(() => studentEssayBackend(token), [token])
  const session = useMemo(
    () =>
      new EssaySession({
        backend,
        // A student is not a member: the server takes who they are from the link or the sign-in.
        writer: { firmId: '', userId: '' },
        studentId,
        documentId: essayId,
        draftKey: essayDraftKey(`student.${studentId}`, essayId),
        storage: token ? tabStorage() : undefined,
      }),
    [backend, studentId, essayId, token],
  )
  const snap = useSyncExternalStore(session.subscribe, () => session.snapshot)
  // A review of an essay kept in Platinum: its comments and suggested edits are read here, and answered in the thread.
  const reviews = useReviews({ side: 'student', essayId, load: () => studentAction(token, { action: 'reviews_list', essayId }).catch(() => undefined), acts: () => [], elsewhere: 'Answer your counselor in the thread.', tick: snap.comments.length })
  const pollChat = useCallback(() => session.poll(), [session])
  useChatPolling(pollChat, CHAT_POLL_MS.student, snap.load === 'ready')
  const meta = snap.load === 'ready' ? backend.meta(essayId) : undefined
  usePageTitle(meta?.name ?? 'Essay')
  const box = useRef<HTMLTextAreaElement>(null)
  // The counselor moved the essay to a Google Doc while it was open here: it cannot be saved here any more.
  const [moved, setMoved] = useState(false)
  useEffect(() => onEssayMovedToDoc((id) => id === essayId && setMoved(true)), [essayId])
  const [selection, setSelection] = useState<{ start: number; end: number }>()
  const [commenting, setCommenting] = useState<{ start: number; end: number; body: string }>()
  const [comparing, setComparing] = useState(false)

  useEffect(() => {
    void session.load()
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
  }, [session])

  const tabs: TabItem<Side>[] = [
    { key: 'thread', label: 'Thread', count: session.threads().filter((t) => !t.root.resolvedAt && t.root.endOffset > t.root.startOffset).length },
    { key: 'history', label: 'History', count: snap.versions.length },
  ]
  const side = useTab(tabs, 'side')
  const words = wordCount(snap.text)
  const limit = meta?.wordLimit
  const over = limit !== undefined && limit > 0 && words > limit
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

  // A Google Doc essay is written in the doc, shown in a frame: none of the page below applies.
  if (snap.load === 'ready' && meta?.doc) return <StudentDocEssay session={session} snap={snap} meta={meta} doc={meta.doc} firstName={firstName} token={token} back={back} />

  return (
    <>
      <header className="flex flex-col gap-1">
        <Link to={back} className={cx(TEXT_LINK, 'self-start')}>
          Essays
        </Link>
        <h1 tabIndex={-1} className="text-title focus:outline-none">
          {meta?.name ?? 'Essay'}
        </h1>
      </header>

      {snap.load === 'loading' && <p className="text-body text-muted">Opening the essay…</p>}
      {snap.load === 'missing' && (
        <Note tone="warn" role="alert">
          This essay is not on your list any more. <Link to={back} className="underline">Back to your essays</Link>
        </Note>
      )}
      {snap.load === 'failed' && (
        <Note tone="bad" role="alert">
          The essay could not be opened.{' '}
          <button type="button" className="underline" onClick={() => void session.load()}>
            Try again
          </button>
        </Note>
      )}

      {snap.load === 'ready' && meta && (
        <>
          <Facts
            labelWidth="w-24"
            facts={[
              { label: 'For', hide: !meta.target, value: meta.target },
              { label: 'Prompt', hide: !meta.prompt, value: <span className="whitespace-pre-wrap">{meta.prompt}</span> },
              { label: 'Word limit', value: limit ? `${limit} words` : 'None set' },
              { label: 'Status', value: studentEssayStatus(meta.status) },
            ]}
          />

          <section aria-label="Your essay" className="flex min-w-0 flex-col gap-3">
            {snap.save === 'conflict' && (
              <div role="alert" className="flex flex-col gap-3 border-y border-warn py-3">
                <p className="text-body text-warn">A newer version was saved, maybe on another device or by your counselor. Your text is not saved yet, and it is kept on this device.</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setComparing(!comparing)} aria-expanded={comparing}>
                    {comparing ? 'Hide comparison' : 'Compare'}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={async () => {
                      const answer = await session.keepMine()
                      if (answer?.kind !== 'saved') toast('Not saved. Try again in a few seconds.')
                      else setComparing(false)
                    }}
                  >
                    Keep mine as a new version
                  </Button>
                  <Button variant="text" onClick={() => (session.takeTheirs(), setComparing(false))}>
                    Use the newer one
                  </Button>
                </div>
                {comparing && <WordDiffView from={snap.conflict?.theirs?.body ?? ''} to={snap.text} fromLabel="the newer version" toLabel="yours" />}
              </div>
            )}
            {moved && (
              <Note tone="warn" role="alert">
                Your counselor moved this essay to a Google Doc, so it is no longer saved here. Copy what you typed since your last save, then reload this page and paste it into the doc.
              </Note>
            )}
            {snap.restored && snap.save !== 'conflict' && <Note>Brought back what you typed on this device and had not saved.</Note>}
            <textarea
              ref={box}
              className={cx(textareaClass, 'min-h-[50vh] font-[inherit] text-body')}
              value={snap.text}
              onChange={(e) => session.edit(e.target.value)}
              onSelect={readSelection}
              onKeyUp={readSelection}
              onMouseUp={readSelection}
              onTouchEnd={readSelection}
              aria-label="Your essay"
              aria-describedby="student-essay-count"
              placeholder="Start writing here. It saves as you go."
              spellCheck
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p id="student-essay-count" className={cx('text-caption nums', over ? 'text-bad' : 'text-muted')} aria-live="polite">
                {words}
                {limit ? ` of ${limit}` : ''} words{over ? ` · ${words - (limit ?? 0)} over` : ''}
              </p>
              <p className={cx('text-caption', snap.save === 'saved' || snap.save === 'saving' || snap.save === 'unsaved' ? 'text-muted' : 'text-warn')} role="status">
                {SAVE_WORDS[snap.save]}
              </p>
            </div>
            {commenting ? (
              <form
                className="flex flex-col gap-2 border-y border-line py-3"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const made = await session.comment(commenting.start, commenting.end, commenting.body)
                  if (made === 'not_saved' || !made) return toast('The comment was not saved. Try again in a few seconds.')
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
                <p className="text-caption text-muted">{selection ? 'On the selected words.' : 'Select words to ask about them.'}</p>
              </div>
            )}
            <p className="text-caption text-muted">The writing is always yours. Platinum never writes or changes your essay.</p>
          </section>

          <section aria-label="Thread and history" className="flex min-w-0 flex-col gap-4">
            <Tabs tabs={tabs} param="side" label="Essay tools" />
            <TabPanel tab={side} label={tabs.find((t) => t.key === side)?.label ?? ''}>
              {side === 'thread' && (reviews.list ?? <EssayThread card={reviews.card} session={session} names={{ members: meta.people, studentFirstName: firstName }} me={{ userId: '', owner: false }} onPick={pick} viewer="student" audience="Your counselor reads this thread." />)}
              {side === 'history' && <EssayHistory session={session} members={meta.people} studentFirstName={firstName} viewer="student" />}
            </TabPanel>
          </section>
        </>
      )}
    </>
  )
}
