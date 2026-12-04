// Reminders a counselor skipped that are still held back. A skip "until you
// turn it back on" had no way back once its toast closed: this is the way back.
// Turning one back on sends nothing: the reminder returns to the Inbox as a
// draft (or to its rule), to be approved like any other.

import { useState } from 'react'
import { formatDate } from '../lib/dates'
import { skippedReminders } from '../lib/reminders'
import { useData, useStore } from '../store/store'
import { Button, RuledHeading, useToast } from './ui'

export function SkippedReminders() {
  const data = useData()
  const toast = useToast()
  const [busy, setBusy] = useState<string>()
  const skipped = skippedReminders(data)
  if (skipped.length === 0) return null
  return (
    <div className="mt-8">
      <RuledHeading level={3} count={skipped.length}>
        Skipped reminders
      </RuledHeading>
      <ul>
        {skipped.map(({ skip, about, to, rule }) => (
          <li key={skip.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-2">
            <p className="text-body min-w-0">
              <span className="break-words">{about}</span>
              <span className="text-caption block text-muted">
                {rule} · to {to} · {skip.until ? `skipped until ${formatDate(skip.until)}` : 'skipped until turned back on'}
              </span>
            </p>
            <Button
              variant="text"
              busy={busy === skip.id}
              aria-label={`Turn back on: ${about}`}
              onClick={() => {
                setBusy(skip.id)
                useStore
                  .getState()
                  .undoSkipReminder(skip.id)
                  .then(
                    () => toast('The reminder is back. Nothing was sent.'),
                    () => toast('The reminder was not turned back on. Try again.'),
                  )
                  .finally(() => setBusy(undefined))
              }}
            >
              Turn back on
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
