// "Also notify", in the Schedule, Reschedule and Cancel dialogs: one row for
// the student and one for each parent. Under each ticked row is the message
// that person is sent, word for word, in their language. Someone Platinum
// cannot send to is shown with the reason, and cannot be ticked. Pressing the
// dialog's button is the approval of what is ticked (src/lib/meetingNotify.ts).

import type { NoticeRow } from '../../lib/meetingNotify'
import { CHANNEL_LABEL, LANGUAGE_LABEL } from '../../lib/language'
import { CheckRow } from '../ui'

export function AlsoNotify({ rows, ticked, onTick, preview, action }: { rows: readonly NoticeRow[]; ticked: ReadonlySet<string>; onTick: (key: string, on: boolean) => void; preview: (row: NoticeRow) => string; /** The dialog's button, as the sentence names it: "Schedule". */ action: string }) {
  const chosen = rows.filter((r) => ticked.has(r.key) && !r.reason).length
  return (
    <fieldset data-also-notify className="flex min-w-0 flex-col gap-1">
      <legend className="text-label mb-1 text-heading">Also notify</legend>
      {rows.map((row) => {
        const on = ticked.has(row.key) && !row.reason
        const how = [CHANNEL_LABEL[row.channel], row.toKind === 'parent' && LANGUAGE_LABEL[row.language]].filter(Boolean).join(' · ')
        return (
          <div key={row.key} data-notice-row={row.key} className="min-w-0">
            <CheckRow checked={on} disabled={Boolean(row.reason)} onChange={(next) => onTick(row.key, next)} hint={row.reason ?? how}>
              {row.name}
              {row.toKind === 'parent' && <span className="text-muted"> · parent</span>}
            </CheckRow>
            {on && (
              <p data-notice-preview lang={row.toKind === 'student' ? 'en' : row.language} aria-label={`What ${row.name} is sent`} className="text-body mb-2 ml-8 whitespace-pre-wrap break-words rounded-control bg-surface-2 px-3 py-2">
                {preview(row)}
              </p>
            )}
          </div>
        )
      })}
      <p className="text-caption text-muted">
        {chosen === 0 ? 'Nobody is told unless you tick them.' : `Pressing ${action} approves ${chosen === 1 ? 'this message' : `these ${chosen} messages`}. Each waits 10 seconds, with Undo.`}
      </p>
    </fieldset>
  )
}
