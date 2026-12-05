// The Comments tab: each thread with the words it is about, where those words
// are in the text now ("text changed" when they are gone), its replies,
// Resolve or Reopen, and a reply box. A student's comment shows the student's
// first name. Picking a thread selects its words in the editor.
//
// `viewer: 'student'` is the same list on the student's own page: their own
// comments say "You", and there is no Resolve (a student cannot resolve). The
// student is never sent an AI comment, so none can show there.

import { useState } from 'react'
import type { EssayComment } from '../../../shared/essays'
import { Button, Empty, Pill, cx, textareaClass, useToast } from '../ui'
import { commentAuthor, whenSaved } from './history'
import { mayResolve, type EssaySession } from './session'

export function EssayComments({
  session,
  members,
  studentFirstName,
  me,
  onPick,
  viewer = 'counselor',
}: {
  session: EssaySession
  members: Readonly<Record<string, string>> | undefined
  studentFirstName: string
  me: { userId: string; owner: boolean }
  onPick: (start: number, end: number) => void
  viewer?: 'counselor' | 'student'
}) {
  const [showResolved, setShowResolved] = useState(false)
  const threads = session.threads()
  const open = threads.filter((t) => !t.root.resolvedAt)
  const resolved = threads.filter((t) => t.root.resolvedAt)
  const shown = showResolved ? [...open, ...resolved] : open
  if (threads.length === 0) return <Empty title="No comments yet.">Select words in the essay, then Comment.</Empty>
  return (
    <div className="flex flex-col gap-4">
      {shown.length === 0 && <p className="text-body text-muted">Every comment is resolved.</p>}
      <ul className="flex flex-col gap-4">
        {shown.map((t) => (
          <Thread key={t.root.id} session={session} root={t.root} replies={t.replies} anchor={t.anchor} members={members} studentFirstName={studentFirstName} me={me} onPick={onPick} viewer={viewer} />
        ))}
      </ul>
      {resolved.length > 0 && (
        <Button variant="text" onClick={() => setShowResolved(!showResolved)} aria-expanded={showResolved}>
          {showResolved ? 'Hide resolved' : `Show resolved (${resolved.length})`}
        </Button>
      )}
    </div>
  )
}

function Thread({
  session,
  root,
  replies,
  anchor,
  members,
  studentFirstName,
  me,
  onPick,
  viewer,
}: {
  session: EssaySession
  root: EssayComment
  replies: EssayComment[]
  anchor: ReturnType<EssaySession['threads']>[number]['anchor']
  members: Readonly<Record<string, string>> | undefined
  studentFirstName: string
  me: { userId: string; owner: boolean }
  onPick: (start: number, end: number) => void
  viewer: 'counselor' | 'student'
}) {
  const toast = useToast()
  const [reply, setReply] = useState('')
  const [replying, setReplying] = useState(false)
  const [busy, setBusy] = useState(false)
  const changed = anchor === 'changed'
  const student = viewer === 'student'
  const canResolve = !student && mayResolve(root, me)
  const line = (c: EssayComment) => (
    <div key={c.id} className="flex flex-col gap-0.5">
      <p className="text-caption text-muted">
        {student && c.kind === 'student' ? 'You' : commentAuthor(c, members, studentFirstName)} · {whenSaved(c.createdAt)}
      </p>
      <p className="text-body whitespace-pre-wrap">{c.body}</p>
    </div>
  )
  return (
    <li className={cx('flex flex-col gap-2 border-b border-line pb-4', root.resolvedAt && 'opacity-70')}>
      <button
        type="button"
        disabled={changed}
        onClick={() => anchor !== 'changed' && onPick(anchor.start, anchor.end)}
        className="text-caption text-left text-muted enabled:hover:text-heading"
        title={changed ? undefined : 'Select these words in the essay'}
      >
        “{root.quote}”{root.endOffset - root.startOffset > root.quote.length ? '…' : ''}
      </button>
      <div className="flex flex-wrap gap-2">
        {changed && <Pill tone="warn">Text changed</Pill>}
        {root.resolvedAt && <Pill tone="good">Resolved</Pill>}
        {root.kind === 'student' && !student && <Pill tone="accent">From {studentFirstName}</Pill>}
      </div>
      {line(root)}
      {replies.map(line)}
      {replying ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            const made = await session.reply(root, reply)
            setBusy(false)
            if (!made) return toast('The reply was not saved. Try again.')
            setReply('')
            setReplying(false)
          }}
        >
          <textarea className={textareaClass} rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Reply" autoFocus />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={busy} disabled={!reply.trim()}>
              Reply
            </Button>
            <Button onClick={() => setReplying(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="text" onClick={() => setReplying(true)}>
            Reply
          </Button>
          {canResolve && (
            <Button
              variant="text"
              onClick={async () => {
                const ok = await session.resolve(root.id, !root.resolvedAt)
                if (!ok) toast('Only the person who wrote it, or an owner, can resolve this comment.')
              }}
            >
              {root.resolvedAt ? 'Reopen' : 'Resolve'}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
