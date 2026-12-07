// The "Share with student" switch on a counselor's file or essay. Shared, the
// student sees it on their own page (Files, or Essays). In an owner-only
// folder there is no switch, only the reason.
//
// An essay that is a Google Doc is shared through the essay's own share
// dialog (it asks for the student's Google address and shares the doc first);
// stopping takes the doc's access away first, and only then the essay's. A
// Google file kept in Drive is listed on the student's page; who can open it
// is Google's sharing, which Platinum does not change.

import { useState } from 'react'
import { shareState } from '../../lib/sharing'
import { essayDocBackend } from '../../services/essayDoc'
import { setSharedWithStudent } from '../../services/sharing'
import { useData, useStore } from '../../store/store'
import type { Student, StudentDocument } from '../../types'
import { EssayShareDialog } from '../essays/EssayShareDialog'
import { ExternalLink } from '../ExternalLink'
import { Button, Modal, ModalFooter, Note, useToast } from '../ui'

/** Sharing a Google Doc, Sheet or Slides file kept in Drive: it is listed on the student's page. Google's sharing is the person's to change. */
export function LiveShareDialog({ doc, firstName, onClose }: { doc: StudentDocument; firstName: string; onClose: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Modal title={`Share with ${firstName}`} onClose={() => !busy && onClose()}>
      <div className="flex flex-col gap-4">
        <p className="text-body">
          {firstName} will see this in their list. To let them open it, share the file with them in Google Drive.
        </p>
        {doc.driveUrl && (
          <ExternalLink href={doc.driveUrl} http={false} className="tap-link text-label self-start text-accent underline">
            Open in Drive
          </ExternalLink>
        )}
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => {
              setBusy(true)
              setSharedWithStudent(doc.id, true).then(
                () => (toast(`Shared with ${firstName}.`), onClose()),
                (error: unknown) => (setBusy(false), setProblem(error instanceof Error ? error.message : 'That did not work. Try again.')),
              )
            }}
          >
            Share
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  )
}

export function ShareWithStudent({ doc, firstName }: { doc: StudentDocument; firstName?: string }) {
  const data = useData()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const me = useStore((st) => (st.account.status === 'ready' ? st.account.userId : undefined))
  const state = shareState(doc, data.documentTypes)
  if (state.kind === 'none') return null
  if (state.kind === 'refused') return <span className="text-caption text-muted">{state.reason}</span>
  const who = firstName ? `with ${firstName}` : 'with the student'
  const student: Student | undefined = data.students.find((s) => s.id === doc.studentId)
  const essayDoc = doc.kind === 'essay' && Boolean(doc.driveFileId)
  const live = doc.kind !== 'essay' && !doc.storagePath && doc.source === 'google_drive'
  return (
    <>
      <label className="text-label inline-flex min-h-8 cursor-pointer items-center gap-2 text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        <input
          type="checkbox"
          className="size-4"
          checked={state.on}
          disabled={busy}
          onChange={async (e) => {
            const next = e.target.checked
            // Starting to share a Google Doc essay, or a Google file kept in Drive, asks first.
            if (next && (essayDoc || live)) return setAsking(true)
            setBusy(true)
            try {
              if (essayDoc) {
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
      {asking && essayDoc && student && <EssayShareDialog essay={doc} student={student} doc={!doc.googleDocOwner || doc.googleDocOwner === me ? 'mine' : 'other'} onClose={() => setAsking(false)} />}
      {asking && live && <LiveShareDialog doc={doc} firstName={firstName ?? 'The student'} onClose={() => setAsking(false)} />}
    </>
  )
}
