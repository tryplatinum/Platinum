// "Share with <first name>" for an essay: the one dialog, used on the essay's
// page and from a row of the Documents list. An essay kept in Platinum is
// shared through set_document_shared. An essay that is a Google Doc asks for
// the student's Google address and shares the doc first (essay_doc_share),
// then the essay; stopping runs the reverse order. Only the counselor whose
// Drive holds the doc can start or stop it.

import { useState } from 'react'
import { essayDocBackend } from '../../services/essayDoc'
import { setSharedWithStudent } from '../../services/sharing'
import type { Student, StudentDocument } from '../../types'
import { Button, Field, Modal, ModalFooter, Note, inputClass } from '../ui'

export function EssayShareDialog({ essay, student, doc, sharedWith, onShared, onClose }: { essay: StudentDocument; student: Student; /** The essay is a Google Doc: one this counselor's connection writes, or one it cannot. */ doc?: 'mine' | 'other'; /** The address the doc was last shared with. */ sharedWith?: string; onShared?: (address: string) => void; onClose: () => void }) {
  const google = doc === 'mine'
  const [address, setAddress] = useState(sharedWith || student.email || '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const shared = Boolean(essay.sharedWithStudent)
  const set = async (share: boolean) => {
    setBusy(true)
    setProblem(undefined)
    try {
      // The doc first: if Google refuses, nothing is shared at all. Stopping takes away the access of the
      // address the doc was shared with, which the server remembers, whatever the box says now.
      if (google) await essayDocBackend().share(essay.id, address.trim(), share)
      try {
        await setSharedWithStudent(essay.id, share)
      } catch (error) {
        // The doc was shared but the essay could not be: the doc's share is taken back, so the two agree.
        if (google && share) await essayDocBackend().share(essay.id, address.trim(), false).catch(() => {})
        throw error
      }
      if (google) onShared?.(share ? address.trim() : '')
      onClose()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={shared ? `Shared with ${student.firstName}` : `Share with ${student.firstName}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void set(true)
        }}
      >
        <p className="text-label font-normal text-muted">{student.firstName} opens this essay on their own page and writes in it there.</p>
        {google && (
          <Field label={`${student.firstName}’s Google address`} hint="The doc is shared with this address so they can edit it. Google will not email them.">
            <input className={`${inputClass} control-sm text-label font-normal`} type="email" required value={address} onChange={(e) => setAddress(e.target.value)} data-autofocus />
          </Field>
        )}
        {doc === 'other' && <Note>This essay is a Google Doc that your Google connection cannot change. The counselor whose Google Drive holds it shares it and stops sharing it.</Note>}
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          {shared && (
            <Button size="sm" variant="text" className="mr-auto" disabled={busy || doc === 'other'} onClick={() => void set(false)}>
              Stop sharing
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" type="submit" variant="primary" busy={busy} disabled={doc === 'other'}>
            {shared ? 'Share again' : 'Share'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
