// The student's conversation inside Platinum, in their thread in Messages. A
// student's message is a Paper set further right, like an email reply; the
// counselor's is a Paper on the line. Both are plain text, never HTML.
//
// A typed reply posts at once and stays inside Platinum: the student reads it
// on their page. Nothing is sent outside, so there is no hold and nothing to
// approve. The assistant never writes here.

import { useState } from 'react'
import { IN_APP_CHANNEL, type InAppMessage } from '../../lib/conversations'
import { formatTimestamp } from '../../lib/dates'
import { IN_APP_BODY_MAX, replyInApp } from '../../services/inAppMessages'
import { Button, Paper, cx, textareaClass } from '../ui'

export const inAppMark = (id: string) => `inapp-${id}`

export function InAppBubble({ message: m, studentName, marked, dated }: { message: InAppMessage; studentName: string; marked?: boolean; dated?: boolean }) {
  const full = formatTimestamp(m.createdAt)
  const time = `${dated ? `${new Date(m.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ` : ''}${new Date(m.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
  const fromStudent = m.authorKind === 'student'
  const who = fromStudent ? studentName : 'Your firm'
  return (
    <div data-message={inAppMark(m.id)} data-in-app={m.authorKind} className="flex flex-col items-start gap-2">
      <div tabIndex={0} aria-label={`${fromStudent ? `Message from ${studentName}` : 'Message to the student'} in ${IN_APP_CHANNEL}, ${full}.${fromStudent && !m.readByFirmAt ? ' New.' : ''}`} title={full} className={cx('w-full max-w-[680px] rounded-card transition-shadow', marked && 'shadow-[0_0_0_3px_var(--color-accent-soft-2)]')}>
        <Paper to={<span className="text-heading">{who}</span>}>
          <span className="whitespace-pre-wrap break-words">{m.body}</span>
        </Paper>
      </div>
      <p className="text-caption flex max-w-full flex-wrap items-center gap-x-2 text-muted">
        <span className="text-ink">{fromStudent ? 'Message' : 'Posted'}</span>
        <span>
          · {IN_APP_CHANNEL} ·{' '}
          <time dateTime={m.createdAt} title={full}>
            {time}
          </time>
        </span>
        {!fromStudent && m.readByStudentAt && <span>· Read</span>}
      </p>
    </div>
  )
}

/** The counselor's reply box. Posts inside Platinum only. */
export function InAppReply({ studentId, firstName }: { studentId: string; firstName: string }) {
  const [text, setText] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<string>()
  const post = async () => {
    setPosting(true)
    setError(undefined)
    try {
      await replyInApp(studentId, text)
      setText('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not post. Try again.')
    } finally {
      setPosting(false)
    }
  }
  return (
    <form
      data-in-app-reply
      className="flex max-w-[680px] flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!posting) void post()
      }}
    >
      <label className="text-caption text-muted" htmlFor={`in-app-${studentId}`}>
        Reply to {firstName} in {IN_APP_CHANNEL}. It shows on their page and is not sent anywhere else.
      </label>
      <textarea id={`in-app-${studentId}`} className={textareaClass} rows={3} maxLength={IN_APP_BODY_MAX} value={text} onChange={(e) => setText(e.target.value)} />
      {error && (
        <p role="alert" className="text-caption text-bad">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={posting || !text.trim()}>
          {posting ? 'Posting…' : 'Post reply'}
        </Button>
      </div>
    </form>
  )
}
