// What a student or parent wrote back to an email, as an entry on the thread's
// line: a Paper set 48px further right than what was sent, with the sender's
// name on it.
//
// The text was written by someone outside the firm. It is put on the page as
// plain text and nothing else: never as HTML, and nothing in it becomes a link.
// There is nothing to approve or send here.

import { replyFromName } from '../../lib/conversations'
import { formatTimestamp } from '../../lib/dates'
import type { Reply } from '../../types'
import { KindIcon, Paper, cx } from '../ui'

export function ReplyBubble({ reply: r, mark, marked, onFile, dated }: { reply: Reply; /** What a link to this reply names (`?message=`). */ mark: string; marked?: boolean; /** The addresses on file for this person. An address that is not one of them is shown. */ onFile: readonly string[]; /** Say the day as well as the time: there is no date column beside it. */ dated?: boolean }) {
  const full = formatTimestamp(r.receivedAt)
  const time = `${dated ? `${new Date(r.receivedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ` : ''}${new Date(r.receivedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
  const name = replyFromName(r)
  const known = onFile.some((a) => a.trim().toLowerCase() === r.fromAddress.toLowerCase())
  return (
    <div data-message={mark} data-reply className="flex flex-col items-start gap-2">
      <div tabIndex={0} aria-label={`Reply from ${name} by Email, ${full}.${r.seenAt ? '' : ' New.'}`} title={full} className={cx('w-full max-w-[680px] rounded-card transition-shadow', marked && 'shadow-[0_0_0_3px_var(--color-accent-soft-2)]')}>
        <Paper
          to={
            <span className="break-words">
              <span className="text-heading">{name}</span>
              {/* Someone writing from an address Platinum does not have for them: say which. */}
              {!known && name !== r.fromAddress && ` · ${r.fromAddress}`}
              {!known && ' · not the address on file'}
            </span>
          }
        >
          {r.body ? r.body : <span className="text-muted">No text in this reply.</span>}
        </Paper>
      </div>
      <p className="text-caption flex max-w-full flex-wrap items-center gap-x-2 text-muted">
        <KindIcon kind="reply" />
        <span className="text-ink">Reply</span>
        <span>
          · Email ·{' '}
          <time dateTime={r.receivedAt} title={full}>
            {time}
          </time>
        </span>
        {r.attachments > 0 && <span>· {r.attachments === 1 ? '1 attachment in Gmail' : `${r.attachments} attachments in Gmail`}</span>}
      </p>
    </div>
  )
}
