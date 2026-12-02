// Create, copy and replace the secret link that opens a student's own page.
// The token is shown once, right after it is generated. It is not stored.
// Replacing a link changes the hash, so the previous address stops working.

import { useState } from 'react'
import { studentLinkUrl } from '../../shared/dispatch'
import { formatTimestamp } from '../lib/dates'
import { forgetStudentLink } from '../lib/studentLinks'
import { useStore } from '../store/store'
import type { Student } from '../types'
import { Button, LinkButton, Modal, ModalFooter, RuledHeading, inputClass, useToast } from './ui'

export function StudentLinkModal({ student, onClose }: { student: Student; onClose: () => void }) {
  const links = useStore((s) => s.studentLinks).filter((l) => l.studentId === student.id)
  const { createStudentLink, rotateStudentLink, revokeStudentLink } = useStore.getState()
  const toast = useToast()
  const [fresh, setFresh] = useState('')
  const [busy, setBusy] = useState(false)

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That did not work. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const copy = (url: string) =>
    attempt(async () => {
      await navigator.clipboard.writeText(url)
      toast('Link copied. Send it to the student yourself.')
    })

  return (
    <Modal title={`${student.firstName}’s link`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-body">
          Opens {student.firstName}’s page with no login. Send it only to {student.firstName}.
        </p>

        <div>
          <LinkButton to={`/student/${student.id}`}>Preview as student</LinkButton>
        </div>

        {fresh && (
          <div className="flex flex-col gap-3">
            <RuledHeading level={3}>New link</RuledHeading>
            <input className={inputClass} readOnly value={fresh} aria-label="Student link" onFocus={(e) => e.target.select()} />
          </div>
        )}

        <div>
          <RuledHeading level={3} count={links.length || undefined}>
            Active links
          </RuledHeading>
          {links.length === 0 ? (
            <p className="text-row mt-3 text-muted">None yet.</p>
          ) : (
            <ul>
              {links.map((link) => (
                <li key={link.id} className="text-body flex min-h-12 flex-wrap items-center gap-3 border-b border-line py-1">
                  <span className="mr-auto">Created {formatTimestamp(link.createdAt)}</span>
                  <Button
                    disabled={busy}
                    title="The old link stops working"
                    onClick={() =>
                      void attempt(async () => {
                        const token = await rotateStudentLink(link.id)
                        forgetStudentLink(student.id)
                        setFresh(studentLinkUrl(window.location.origin, token))
                        toast('New link ready. The previous one has stopped working.')
                      })
                    }
                  >
                    New link
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      void attempt(async () => {
                        await revokeStudentLink(link.id)
                        forgetStudentLink(student.id)
                        toast('Link revoked. It no longer opens anything.')
                      })
                    }
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {/* Close, then the one filled action, at the bottom right. */}
      <ModalFooter>
        <Button onClick={onClose}>Close</Button>
        {fresh ? (
          <Button variant="primary" onClick={() => void copy(fresh)} disabled={busy}>
            Copy link
          </Button>
        ) : (
          links.length === 0 && (
            <Button
              variant="primary"
              onClick={() =>
                void attempt(async () => {
                  const token = await createStudentLink(student.id)
                  setFresh(studentLinkUrl(window.location.origin, token))
                })
              }
              disabled={busy}
            >
              Create link
            </Button>
          )
        )}
      </ModalFooter>
    </Modal>
  )
}
