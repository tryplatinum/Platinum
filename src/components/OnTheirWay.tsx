// What has been approved and has not gone yet: one row for each message, only
// while it can still be undone or is waiting for the phone. The hold is the
// line closed into a ring that empties around the spark; Undo is beside it.
// The Inbox and Today show the same rows.

import { useEffect, useState } from 'react'
import { messageOnItsWay } from '../lib/inbox'
import { CHANNEL_LABEL } from '../lib/language'
import { notify } from '../lib/notify'
import { useData, useStore } from '../store/store'
import type { OutboxMessage } from '../types'
import { Spark } from './Logo'
import { HoldRing } from './motion'
import { Button, cx } from './ui'

export function OnTheirWay({ className }: { className?: string }) {
  const outbox = useData().outbox
  const [now, setNow] = useState(() => Date.now())
  const going = outbox.filter((m) => messageOnItsWay(m, now))
  const count = going.length
  useEffect(() => {
    // A message queued since the last tick is measured from now, not from then.
    setNow(Date.now())
  }, [outbox])
  useEffect(() => {
    if (count === 0) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [count])
  if (count === 0) return null
  return (
    <ul aria-label="On their way" data-on-their-way className={cx('motion-fade flex flex-col', className)}>
      {going.map((m) => (
        <Going key={m.id} message={m} now={now} />
      ))}
    </ul>
  )
}

function Going({ message: m, now }: { message: OutboxMessage; now: number }) {
  const [busy, setBusy] = useState(false)
  const held = m.status === 'queued'
  const left = Math.max(0, Math.ceil((Date.parse(m.sendAfter) - now) / 1000))
  return (
    <li className="flex min-h-12 items-center gap-3 border-b border-line">
      {held ? <HoldRing from={m.approvedAt ?? m.sentAt} until={m.sendAfter} className="text-primary" /> : <Spark size={12} className="mx-1" />}
      <span className="text-caption min-w-0 flex-1 truncate text-muted">
        To {m.toName} · {CHANNEL_LABEL[m.channel]}
      </span>
      <span role="status" className="nums text-caption shrink-0 text-muted">
        {held ? `${left}s` : 'On your phone'}
      </span>
      {held && (
        <Button
          variant="text"
          busy={busy}
          aria-label={`Undo the message to ${m.toName}`}
          onClick={() => {
            setBusy(true)
            void useStore
              .getState()
              .cancelQueued(m.id)
              .catch((error: unknown) => notify(error instanceof Error ? error.message : 'Could not undo the message.'))
              .finally(() => setBusy(false))
          }}
        >
          Undo
        </Button>
      )}
    </li>
  )
}
