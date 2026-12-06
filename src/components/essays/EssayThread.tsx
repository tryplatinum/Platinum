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

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { anchorIn, COMMENT_BODY_MAX, type EssayComment } from '../../../shared/essays'
import { Button, Empty, Pill, cx, useToast } from '../ui'
import { memberName, whenInChat, whenSaved } from './history'
import { mayResolve, type EssaySession } from './session'
import { ago, editLine, essayThread, type EssayView, type ThreadItem } from './thread'
import { WordDiffView } from './WordDiffView'

/** "9:22 PM". */
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** The box: one 14/20 line in a 32px field to start (44px under a finger), growing with its text to six lines, then scrolling. */
const BOX_LINE = 20
const BOX_LINES = 6
const boxClass = 'control-sm w-full min-w-0 flex-1 resize-none rounded-control border border-line-strong bg-surface px-2.5 py-1 text-sm text-ink placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_1px_var(--color-accent)] focus:outline-none disabled:bg-surface-2'

/** A plain-text box that grows with what is typed. Enter sends (so does Cmd/Ctrl+Enter); Shift+Enter is a new line; Enter that ends an IME composition never sends. */
function GrowBox({ onSend, className, value, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; onSend: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // The height follows the words at the box's width. Measured while hidden or squeezed (the rail
  // opening from its 40px strip, or coming back after Focus), the words wrap a letter a line and the
  // empty box would stay six lines high; so it is measured again whenever the width changes.
  const fit = useCallback(() => {
    const el = ref.current
    if (!el || el.clientWidth === 0) return
    el.style.height = 'auto'
    const edge = el.offsetHeight - el.clientHeight
    const css = getComputedStyle(el)
    const max = BOX_LINES * BOX_LINE + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + edge
    const want = el.scrollHeight + edge
    el.style.height = `${Math.min(want, max)}px`
    el.style.overflowY = want > max ? 'auto' : 'hidden'
  }, [])
  useLayoutEffect(fit, [value, fit])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let width = el.clientWidth
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [fit])
  return (
    <textarea
      ref={ref}
      rows={1}
      {...rest}
      value={value}
      className={cx(boxClass, className)}
      onKeyDown={(e) => {
        // Safari ends a composition with an Enter whose isComposing is already false, but whose keyCode is still 229.
        if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.nativeEvent.isComposing || e.keyCode === 229) return
        e.preventDefault()
        onSend()
      }}
    />
  )
}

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
  onCompare,
  above,
  placeholder,
  card,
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
  /** An edit line opens the two versions in the middle of the page, in place of showing them under the line. `fromVersionId` is 'first' for an essay's first version: nothing before it. */
  onCompare?: (fromVersionId: string, toVersionId: string) => void
  /** One quiet line above the box: what a counselor has not sent yet. */
  above?: ReactNode
  /** The box's faint words, when the page knows better who reads it: "Message Kevin about this essay". */
  placeholder?: string
  /** A chat row that is a sent review's card: the card to draw in the message's place. Undefined for an ordinary message. */
  card?: (commentId: string, when: string) => ReactNode | undefined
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
  const replyForm = useRef<HTMLFormElement>(null)
  const replying = useRef(false)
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
  // The newest is at the bottom: keep it in view when the thread opens and when something arrives.
  const scroller = useRef<HTMLDivElement>(null)
  const count = model.items.length
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight
  }, [count])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* In the rail only this part scrolls, and the box stays at the bottom. On a page with no fixed height it simply grows. */}
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
        {model.items.length === 0 ? (
          <Empty title="Nothing here yet.">{student ? 'Messages, comments and edits on this essay show here.' : 'Comments, messages, edits and who opened the essay show here.'}</Empty>
        ) : (
          <ol className="flex flex-col gap-3" aria-label="Thread">
            {model.items.map((item) => {
              if (item.kind === 'opened')
                return (
                  <li key={item.id} className="text-caption text-center text-muted">
                    {viewWho(item.view)} opened this · {ago(item.at, now)}
                  </li>
                )
              if (item.kind === 'edit') {
                const from = snap.versions.find((v) => v.id === item.fromVersionId)
                const to = snap.versions.find((v) => v.id === item.toVersionId)
                const shown = open === item.id
                return (
                  <li key={item.id} className="flex flex-col gap-2">
                    <p className="text-caption text-center text-muted" title={`${whenSaved(item.at)}${item.versions > 1 ? ` · ${item.versions} saves` : ''}`}>
                      {editLine(item, editWho(item))} ·{' '}
                      {/* A plain link in the line, as the reference draws it: caption size and weight, so the line stays one line. 44px only under a finger. */}
                      <button type="button" data-edit-compare aria-expanded={shown} onClick={() => (onCompare ? to && onCompare(from?.id ?? 'first', to.id) : setOpen(shown ? undefined : item.id))} className="text-caption text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                        {shown ? 'Hide' : 'Compare'}
                      </button>
                    </p>
                    {shown && to && <WordDiffView from={from?.body ?? ''} to={to.body} fromLabel={from ? 'before' : 'nothing'} toLabel="after" />}
                  </li>
                )
              }
              const c = item.comment
              const root = rootOf(c)
              const isRoot = root.id === c.id
              const anchor = item.anchored ? anchorIn(snap.base?.body ?? '', c) : undefined
              const mine = student ? c.kind === 'student' : c.kind === 'counselor' && c.authorUser === me.userId
              const review = card?.(c.id, whenInChat(c.createdAt))
              if (review) return <li key={item.id}>{review}</li>
              return (
                <li key={item.id} className={cx('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
                  <p className="text-caption text-muted">
                    {commentWho(c)} · {whenInChat(c.createdAt)}
                    {c.counselorOnly && ' · Only your firm sees this'}
                  </p>
                  <div className={cx('flex max-w-[85%] flex-col gap-1 rounded-card px-3 py-2', item.ai ? 'bg-ai-soft text-ink' : mine ? 'bg-primary text-on-primary' : 'bg-surface-2 text-ink', root.resolvedAt && 'opacity-70')}>
                    {item.anchored && (
                      <button
                        type="button"
                        disabled={anchor === 'changed'}
                        onClick={() => anchor && anchor !== 'changed' && onPick(anchor.start, anchor.end)}
                        className={cx('text-caption border-l-2 pl-2 text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11', mine && !item.ai ? 'border-current opacity-80 enabled:hover:opacity-100' : 'border-line text-muted enabled:hover:text-heading')}
                        title={anchor === 'changed' ? 'These words are no longer in the essay' : 'Select these words in the essay'}
                      >
                        {!isRoot && 'Reply on '}“{c.quote}”{c.endOffset - c.startOffset > c.quote.length ? '…' : ''}
                        {anchor === 'changed' ? ' · text changed' : ''}
                      </button>
                    )}
                    <p className="text-sm break-words whitespace-pre-wrap">{c.body}</p>
                  </div>
                  {isRoot && item.anchored && (
                    <div className="flex flex-wrap items-center gap-2">
                      {root.resolvedAt && <Pill tone="good">Resolved</Pill>}
                      {!item.ai && (
                        <Button size="sm" variant="text" onClick={() => setReplyTo({ root: c, body: '' })}>
                          Reply
                        </Button>
                      )}
                      {!student && mayResolve(c, me) && (
                        <Button
                          size="sm"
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
                      ref={replyForm}
                      className="flex w-full flex-col gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        if (replying.current) return
                        replying.current = true
                        const made = await session.reply(c, replyTo.body)
                        replying.current = false
                        if (!made) return toast('The reply was not saved. Try again.')
                        setReplyTo(undefined)
                      }}
                    >
                      <GrowBox
                        maxLength={COMMENT_BODY_MAX}
                        value={replyTo.body}
                        onChange={(e) => setReplyTo({ root: c, body: e.target.value })}
                        onSend={() => {
                          if (replyTo.body.trim()) replyForm.current?.requestSubmit()
                        }}
                        aria-label="Reply"
                        autoFocus
                      />
                      <div className="flex gap-2">
                        <Button size="sm" type="submit" disabled={!replyTo.body.trim()}>
                          Reply
                        </Button>
                        <Button size="sm" variant="text" onClick={() => setReplyTo(undefined)}>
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
            {student ? 'Your counselor has seen this' : model.seenBy.every((v) => v.viewerKind === 'student') ? `Seen ${timeOf(model.seenBy.map((v) => v.lastSeenAt).sort().at(-1) ?? '')}` : `Seen by ${[...new Set(model.seenBy.map(viewWho))].join(', ')}`}
          </p>
        )}
      </div>
      {/* The hairline sits above the unsent line when there is one, as in the reference. */}
      {above && <div className="shrink-0 border-t border-line pt-3">{above}</div>}

      <form
        className={cx('flex shrink-0 flex-col gap-2', !above && 'border-t border-line pt-3')}
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <div className="flex items-end gap-2">
          <GrowBox
            maxLength={COMMENT_BODY_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onSend={() => {
              if (!busy && text.trim() && snap.save !== 'conflict') void send()
            }}
            aria-label={student ? 'Message about this essay' : 'Message on this essay’s thread'}
            aria-describedby="thread-audience"
            placeholder={placeholder ?? (student ? 'Message your counselor' : 'Write to the chat')}
            disabled={snap.load !== 'ready'}
          />
          <Button size="sm" variant="primary" type="submit" busy={busy} disabled={!text.trim() || snap.save === 'conflict'}>
            Send
          </Button>
        </div>
        {/* With the box's own words saying who reads it, the line is only read out. */}
        <p id="thread-audience" className={placeholder ? 'sr-only' : 'text-caption text-muted'}>
          {audience ?? (student ? 'Your counselor reads this thread.' : 'Your firm reads this thread.')}
        </p>
      </form>
    </div>
  )
}
