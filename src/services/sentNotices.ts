// "Sent to Helen Vale": said when a message this tab queued has left its ten
// seconds and the outbox, read again after the send, says how it ended. The
// rows are the ones the browser already reloads after a send; nothing is
// asked of the server for this and nothing about sending changes.
//
// The decision is sentLines in lib/notices.ts. Only messages queued in this
// tab since it opened are told: not what was there at load, and not what a
// teammate queued.

import { canDeliver } from '../lib/delivery'
import { sentLines } from '../lib/notices'
import { notify, queuedInThisTab, settleQueued } from '../lib/notify'
import { useStore } from '../store/store'

/** Starts watching the outbox. Returns how to stop. */
export function watchSentNotices(): () => void {
  let last: unknown
  return useStore.subscribe((state) => {
    const { outbox } = state.data
    if (outbox === last) return
    last = outbox
    const mine = queuedInThisTab()
    if (mine.size === 0) return
    const { lines, settled } = sentLines(
      outbox.filter((m) => mine.has(m.id)).map((m) => ({ id: m.id, status: m.status, toName: m.toName, trigger: m.trigger, detail: m.detail, delivers: canDeliver(m.channel) })),
      mine,
    )
    settleQueued(settled)
    for (const line of lines) notify(line.message, { action: line.action, alert: line.alert, ms: line.ms })
  })
}
