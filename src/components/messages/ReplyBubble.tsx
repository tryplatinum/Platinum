// What a student or parent wrote back to an email, as a bubble on the left of
// the thread. Sent messages are filled and on the right; things not sent yet
// are dashed; a reply is neither: left, outlined, on the page's own surface.
//
// The text was written by someone outside the firm. It is put on the page as
// plain text and nothing else: never as HTML, and nothing in it becomes a link.
// There is nothing to approve or send here.

import { replyFromName } from '../../lib/conversations'
import { formatTimestamp } from '../../lib/dates'
import type { Reply } from '../../types'
import { cx } from '../ui'

export function ReplyBubble({ reply: r, mark, marked, onFile }: { reply: Reply; /** What a link to this reply names (`?message=`). */ mark: string; marked?: boolean; /** The addresses on file for this person. An address that is not one of them is shown. */ onFile: readonly string[] }) {
  const full = formatTimestamp(r.receivedAt)
  const time = new Date(r.receivedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const name = replyFromName(r)
  const known = onFile.some((a) => a.trim().toLowerCase() === r.fromAddress.toLowerCase())
  return (
    <li data-message={mark} data-reply className="flex flex-col items-start gap-1">
      <p className="max-w-full break-words text-[13px] font-semibold text-heading">
        {name}
        {/* Someone writing from an address Platinum does not have for them: say which. */}
        {!known && name !== r.fromAddress && <span className="font-normal text-muted"> · {r.fromAddress}</span>}
        {!known && <span className="font-normal text-muted"> · not the address on file</span>}
      </p>
      <div
        tabIndex={0}
        aria-label={`Reply from ${name} by Email, ${full}.${r.seenAt ? '' : ' New.'}`}
        title={full}
        className={cx('min-w-0 max-w-[min(70%,40rem)] rounded-2xl rounded-bl-md border border-line-strong bg-surface px-4 py-2.5 text-sm leading-relaxed text-ink transition-shadow', marked && 'ring-4 ring-accent-soft-2')}
      >
        {r.body ? <p className="whitespace-pre-wrap break-words">{r.body}</p> : <p className="text-muted">No text in this reply.</p>}
      </div>
      <p className="max-w-full text-[13px] text-muted">
        Email · <span className="font-semibold text-ink">Reply</span>
        {' · '}
        <time dateTime={r.receivedAt} title={full}>
          {time}
        </time>
        {r.attachments > 0 && ` · ${r.attachments} ${r.attachments === 1 ? 'attachment' : 'attachments'}, open ${r.attachments === 1 ? 'it' : 'them'} in Gmail`}
      </p>
    </li>
  )
}
