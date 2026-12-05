// The "Share with student" switch on a counselor's file or essay. Shared, the
// student sees it on their own page (Files, or Essays). In an owner-only
// folder there is no switch, only the reason.

import { useState } from 'react'
import { shareState } from '../../lib/sharing'
import { setSharedWithStudent } from '../../services/sharing'
import { useData } from '../../store/store'
import type { StudentDocument } from '../../types'
import { useToast } from '../ui'

export function ShareWithStudent({ doc, firstName }: { doc: StudentDocument; firstName?: string }) {
  const data = useData()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const state = shareState(doc, data.documentTypes)
  if (state.kind === 'none') return null
  if (state.kind === 'refused') return <span className="text-caption text-muted">{state.reason}</span>
  const who = firstName ? `with ${firstName}` : 'with the student'
  return (
    <label className="text-label inline-flex min-h-8 cursor-pointer items-center gap-2 text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
      <input
        type="checkbox"
        className="size-4"
        checked={state.on}
        disabled={busy}
        onChange={async (e) => {
          const next = e.target.checked
          setBusy(true)
          try {
            await setSharedWithStudent(doc.id, next)
            toast(next ? `Shared ${who}.` : `No longer shared ${who}.`)
          } catch (problem) {
            toast(problem instanceof Error ? problem.message : 'That did not work. Try again.')
          } finally {
            setBusy(false)
          }
        }}
      />
      Share {who}
    </label>
  )
}
