// The essay's thread: one conversation on the essay, beside the text (a
// "Thread" tab on a phone), read like a chat with the newest at the bottom and
// a box to write in under it. It holds, in time order (thread.ts): comments
// (one about chosen words shows them in a small block that selects them in the
// text), plain messages, a line for each run of edits ("Kevin edited · +42
// words", which opens the word diff), "opened this" lines, and "Seen by" under
// the newest.
//
// The same component on both sides (`viewer`). The counselor also sees the
// AI's margin notes, marked "AI suggestion"; the student never receives one
// (the server leaves them out, and thread.ts again). The AI never writes here:
// every message is typed by a person. No attachments, no formatting: plain text.

import { useMemo, useState } from 'react'
import { anchorIn, COMMENT_BODY_MAX, type EssayComment } from '../../../shared/essays'
import { Button, Empty, Pill, cx, textareaClass, useToast } from '../ui'
import { memberName, whenSaved } from './history'
import { mayResolve, type EssaySession } from './session'
import { ago, editLine, essayThread, type EssayView, type ThreadItem } from './thread'
import { WordDiffView } from './WordDiffView'

export interface ThreadNames {
  /** A member's name by id (counselor side), or by the server's key (student side). */
  members: Readonly<Record<string, string>> | undefined
  studentFirstName: string
}

export function EssayThread({
  session,
  names,
  me,
  onPick,
  viewer = 'counselor',
  audience,
  draft,
  onDraft,
}: {
  session: EssaySession
  names: ThreadNames
  me: { userId: string; owner: boolean }
  onPick: (start: number, end: number) => void
  viewer?: 'counselor' | 'student'
  /** Under the box: who reads the thread. */
  audience?: string
  /** The box's text, when the page keeps it (the AI tab can put an angle here for the counselor to send). */
  draft?: string
  onDraft?: (text: string) => void
}) {
  const toast = useToast()
  const snap = session.snapshot
  const student = viewer === 'student'
  const model = useMemo(() => essayThread({ versions: snap.versions, comments: snap.comments, views: snap.views, viewer, me: me.userId || undefined }), [snap.versions, snap.comments, snap.views, viewer, me.userId])
  const [ownDraft, setOwnDraft] = useState('')
  const text = draft ?? ownDraft
  const setText = onDraft ?? setOwnDraft
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string>()
  const [replyTo, setReplyTo] = useState<{ root: EssayComment; body: string }>()
  const now = Date.now()

  const member = (id: string | undefined) => (id && id === me.userId && !student ? 'You' : student ? (id && names.members?.[id]) || 'Your counselor' : memberName(id, names.members))
  const commentWho = (c: EssayComment) => (c.kind === 'ai' ? 'AI suggestion' : c.kind === 'student' ? (student ? 'You' : names.studentFirstName) : member(c.authorUser))
  const editWho = (e: Extract<ThreadItem, { kind: 'edit' }>) => (e.author.source === 'student' ? (student ? 'You' : names.studentFirstName) : member(e.author.authorUser))
  const viewWho = (v: EssayView) => (student ? 'Your counselor' : v.viewerKind === 'student' ? names.studentFirstName : member(v.viewerUser))
  const roots = new Map<string, EssayComment>()
  for (const c of [...snap.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = `${c.versionId}:${c.startOffset}:${c.endOffset}:${c.quote}`
    if (!roots.has(key)) roots.set(key, c)
  }
  const rootOf = (c: EssayComment) => roots.get(`${c.versionId}:${c.startOffset}:${c.endOffset}:${c.quote}`) ?? c

  const send = async () => {
    if (!text.trim()) return
    setBusy(true)
    const made = await session.note(text)
    setBusy(false)
    if (made === 'not_saved') return toast(snap.versions.length ? 'Not sent: the essay could not be saved first. Try again.' : 'The thread opens once the essay has a first version.')
    if (!made) return toast('Not sent. Try again.')
    setText('')
  }

  const latest = model.items.at(-1)
  return (
    <div className="flex flex-col gap-4">
      {model.items.length === 0 ? (
        <Empty title="Nothing here yet.">{student ? 'Messages, comments and edits on this essay show here.' : 'Comments, messages, edits and who opened the essay show here.'}</Empty>
      ) : (
        <ol className="flex flex-col gap-3" aria-label="Thread">
          {model.items.map((item) => {
            if (item.kind === 'opened')
              return (
                <li key={item.id} className="text-caption text-muted">
                  {viewWho(item.view)} opened this · {ago(item.at, now)}
                </li>
              )
            if (item.kind === 'edit') {
              const from = snap.versions.find((v) => v.id === item.fromVersionId)
              const to = snap.versions.find((v) => v.id === item.toVersionId)
              const shown = open === item.id
              return (
                <li key={item.id} className="flex flex-col gap-2">
                  <button
                    type="button"
                    aria-expanded={shown}
                    onClick={() => setOpen(shown ? undefined : item.id)}
                    className="text-caption control min-h-8 self-start text-left text-muted hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                  >
                    {editLine(item, editWho(item))}
                    {item.versions > 1 ? ` · ${item.versions} saves` : ''} · {whenSaved(item.at)}
                  </button>
                  {shown && to && <WordDiffView from={from?.body ?? ''} to={to.body} fromLabel={from ? 'before' : 'nothing'} toLabel="after" />}
                </li>
              )
            }
            const c = item.comment
            const root = rootOf(c)
            const isRoot = root.id === c.id
            const anchor = item.anchored ? anchorIn(snap.base?.body ?? '', c) : undefined
            const mine = student ? c.kind === 'student' : c.kind === 'counselor' && c.authorUser === me.userId
            return (
              <li key={item.id} className={cx('flex flex-col gap-1', mine && 'items-end')}>
                <div className={cx('flex max-w-[92%] flex-col gap-1 rounded-control px-3 py-2', item.ai ? 'bg-ai-soft' : mine ? 'bg-accent-soft-2' : 'bg-surface-2', root.resolvedAt && 'opacity-70')}>
                  {item.anchored && (
                    <button
                      type="button"
                      disabled={anchor === 'changed'}
                      onClick={() => anchor && anchor !== 'changed' && onPick(anchor.start, anchor.end)}
                      className="text-caption border-l-2 border-line pl-2 text-left text-muted enabled:hover:text-heading"
                      title={anchor === 'changed' ? 'These words are no longer in the essay' : 'Select these words in the essay'}
                    >
                      {!isRoot && 'Reply on '}“{c.quote}”{c.endOffset - c.startOffset > c.quote.length ? '…' : ''}
                      {anchor === 'changed' ? ' · text changed' : ''}
                    </button>
                  )}
                  <p className="text-body whitespace-pre-wrap">{c.body}</p>
                  <p className="text-caption text-muted">
                    {commentWho(c)} · {whenSaved(c.createdAt)}
                    {c.counselorOnly && ' · Only your firm sees this'}
                  </p>
                </div>
                {isRoot && item.anchored && (
                  <div className="flex flex-wrap items-center gap-2">
                    {root.resolvedAt && <Pill tone="good">Resolved</Pill>}
                    {!item.ai && (
                      <Button variant="text" onClick={() => setReplyTo({ root: c, body: '' })}>
                        Reply
                      </Button>
                    )}
                    {!student && mayResolve(c, me) && (
                      <Button
                        variant="text"
                        onClick={async () => {
                          if (!(await session.resolve(c.id, !c.resolvedAt))) toast('Only the person who wrote it, or an owner, can resolve this comment.')
                        }}
                      >
                        {c.resolvedAt ? 'Reopen' : 'Resolve'}
                      </Button>
                    )}
                  </div>
                )}
                {replyTo?.root.id === c.id && (
                  <form
                    className="flex w-full flex-col gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const made = await session.reply(c, replyTo.body)
                      if (!made) return toast('The reply was not saved. Try again.')
                      setReplyTo(undefined)
                    }}
                  >
                    <textarea className={textareaClass} rows={2} maxLength={COMMENT_BODY_MAX} value={replyTo.body} onChange={(e) => setReplyTo({ root: c, body: e.target.value })} aria-label="Reply" autoFocus />
                    <div className="flex gap-2">
                      <Button type="submit" disabled={!replyTo.body.trim()}>
                        Reply
                      </Button>
                      <Button variant="text" onClick={() => setReplyTo(undefined)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {latest && model.seenBy.length > 0 && (
        <p className="text-caption text-right text-muted" aria-live="polite">
          {student ? 'Your counselor has seen this' : `Seen by ${[...new Set(model.seenBy.map(viewWho))].join(', ')}`}
        </p>
      )}

      <form
        className="flex flex-col gap-2 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <textarea
          className={textareaClass}
          rows={2}
          maxLength={COMMENT_BODY_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void send()
            }
          }}
          aria-label={student ? 'Message about this essay' : 'Message on this essay’s thread'}
          aria-describedby="thread-audience"
          placeholder={student ? 'Ask or say something about this essay' : 'Write to the thread'}
          disabled={snap.load !== 'ready'}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id="thread-audience" className="text-caption min-w-0 flex-1 text-muted">
            {audience ?? (student ? 'Your counselor reads this thread.' : 'Your firm reads this thread.')}
          </p>
          <Button type="submit" busy={busy} disabled={!text.trim() || snap.save === 'conflict'}>
            Send
          </Button>
        </div>
      </form>
    </div>
  )
}
