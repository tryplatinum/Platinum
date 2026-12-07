// "Summary for a handover or a parent question" (docs/meetings/PLAN.md 7.3):
// the student's meeting timeline as plain text, built in code
// (src/lib/meetingTimeline.ts timelineSummary), shown read only with Copy. No
// model is asked and nothing is sent: a person reads it, copies it, and
// decides what to share. Counselors only.

import { useId } from 'react'
import { Button, Modal, ModalFooter, textareaClass, useToast } from '../ui'

export const REVIEW_NOTE = 'Review before sharing. Promises and what changed are for counselors; take out anything the reader should not see.'

export function TimelineSummary({ text, title, onClose }: { text: string; title: string; onClose: () => void }) {
  const toast = useToast()
  const noteId = useId()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast('Summary copied. Nothing was sent.')
    } catch {
      toast('This browser did not allow the copy. Select the text and copy it instead.')
    }
  }
  return (
    <Modal title={title} onClose={onClose} wide describedBy={noteId}>
      <div className="flex flex-col gap-3">
        <p id={noteId} data-review-note className="text-body text-muted">
          {REVIEW_NOTE}
        </p>
        <textarea data-timeline-summary readOnly value={text} rows={18} aria-label="Summary text" className={`${textareaClass} font-mono text-[13px]`} onFocus={(e) => e.currentTarget.select()} />
      </div>
      <ModalFooter note="Built from Platinum’s records, with no assistant. Nothing is sent.">
        <Button onClick={onClose}>Close</Button>
        <Button variant="primary" data-autofocus onClick={() => void copy()}>
          Copy
        </Button>
      </ModalFooter>
    </Modal>
  )
}
