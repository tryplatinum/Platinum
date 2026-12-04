// The one quiet line that says the students on screen are invented, on Today
// and on Students, with the way to remove them. It is on the page only while
// the firm holds sample students (lib/sample.ts), and nowhere on a firm with none.
//
// "Remove them" removes exactly the invented students and what belongs to
// them. A student the counselor added stays. Only an owner may delete a
// student, so anyone else is told who can.

import { useState } from 'react'
import { isSampleStudent, removeInventedQuestion } from '../lib/sample'
import { useData, useStore } from '../store/store'
import { cx, useConfirm, useToast } from './ui'

export function InventedLine({ className }: { className?: string }) {
  const students = useData().students
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const confirm = useConfirm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const invented = students.filter(isSampleStudent).length
  if (invented === 0) return null

  const remove = async () => {
    const yes = await confirm({ title: 'Remove the invented students', body: removeInventedQuestion(invented, students.length - invented), action: 'Remove them' })
    if (!yes) return
    setBusy(true)
    const result = await useStore.getState().removeSampleStudents()
    setBusy(false)
    toast(typeof result === 'number' ? `${result} invented ${result === 1 ? 'student' : 'students'} removed.` : `The invented students were not removed. ${result}`)
  }

  return (
    <p data-invented-line className={cx('text-caption flex flex-wrap items-baseline gap-x-2 text-muted', className)}>
      <span>{invented === students.length ? 'These are invented students.' : invented === 1 ? '1 of these students is invented.' : `${invented} of these students are invented.`}</span>
      {owner ? (
        <button type="button" disabled={busy} onClick={() => void remove()} className="tap-link text-accent hover:underline disabled:opacity-45">
          {busy ? 'Removing…' : 'Remove them'}
        </button>
      ) : (
        <span>The firm’s owner can remove them.</span>
      )}
    </p>
  )
}
