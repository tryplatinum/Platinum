// The "Share with student" switch on a counselor's file or essay. Shared, the
// student sees it on their own page (Files, or Essays). In an owner-only
// folder there is no switch, only the reason. An essay that is a Google Doc
// is shared from its own page; stopping here stops the doc's sharing too.

import { useState } from 'react'
import { shareState } from '../../lib/sharing'
import { essayDocBackend } from '../../services/essayDoc'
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
            // An essay that is a Google Doc is shared in two places. Starting is done on the essay's page, which asks for
            // the student's Google address; stopping here takes the doc's access away first, and only then the essay's.
            if (doc.kind === 'essay' && doc.driveFileId) {
              if (next) {
                toast(`This essay is a Google Doc. Share it from the essay’s page, so the doc is shared ${who} too.`)
                return
              }
              try {
                await essayDocBackend().share(doc.id, '', false)
              } catch (problem) {
                toast(`${problem instanceof Error && problem.message ? problem.message : 'The Google Doc’s sharing could not be stopped.'} The essay is still shared.`)
                return
              }
            }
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
