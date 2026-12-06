// The pieces every Billing tab shares: the row and icon shapes, who is signed
// in, a student's portrait and name, and the numerals over a list.

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { INVOICE_STATUS_LABEL, type InvoiceStatus } from '../../../../shared/billing'
import { Portrait } from '../../../components/Portrait'
import { cx, type Tone } from '../../../components/ui'
import { useData, useStore } from '../../../store/store'
import type { ID } from '../../../types'

export const ROW = 'flex min-h-16 items-center gap-4 border-b border-line py-3'
export const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** Whether the signed-in person is an owner of the firm. */
export const useOwner = () => useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')

/** The signed-in person's user id. */
export const useMe = (): ID | undefined => useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))

/** A member's display name, or '' when the firm's names could not be read. */
export const memberName = (members: Readonly<Record<ID, string>> | undefined, id: string): string => members?.[id] ?? ''

/** What a calendar entry with no note says, on Hours and on a student's Billing tab: it keeps no title. */
export const FROM_CALENDAR = 'From your Google Calendar'

/** An invoice status's tone, the one source for Invoices and a student's Billing tab. */
export const STATUS_TONE: Record<InvoiceStatus, Tone> = { draft: 'accent', sending: 'neutral', failed: 'bad', sent: 'neutral', overdue: 'bad', part_paid: 'warn', paid: 'good', void: 'neutral' }

/** An invoice status as both lists show it: its label and its tone. */
export const statusLook = (status: InvoiceStatus): { label: string; tone: Tone } => ({ label: INVOICE_STATUS_LABEL[status], tone: STATUS_TONE[status] })

/** The colour of what confirming does: bad, warn, or muted. */
export const tone = (what: { tone?: 'warn' | 'bad' }) => (what.tone === 'bad' ? 'text-bad' : what.tone === 'warn' ? 'text-warn' : 'text-muted')

/** A student's portrait and name, linking to their Billing tab, with one line under it. */
export function Who({ studentId, sub }: { studentId: string; sub?: ReactNode }) {
  const student = useData().students.find((s) => s.id === studentId)
  const name = student ? `${student.firstName} ${student.lastName}` : ''
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Portrait name={name} id={studentId} size={28} />
      <div className="min-w-0">
        <Link to={`/app/students/${studentId}?tab=billing`} className="text-row block truncate hover:underline">
          {name}
        </Link>
        {sub && <p className="text-caption truncate text-muted">{sub}</p>}
      </div>
    </div>
  )
}

export function Numeral({ value, label, tone, note }: { value: string; label: string; tone?: 'bad' | 'muted'; note?: string }) {
  return (
    <div className="flex min-h-16 min-w-0 items-baseline gap-2 py-4">
      {/* A value never breaks inside itself ("2.5 h"). */}
      <span className={cx('text-numeral whitespace-nowrap', tone === 'bad' && 'text-bad', tone === 'muted' && 'text-muted')}>{value}</span>
      <span className="text-label text-muted">{label}</span>
      {note && <span className="text-caption text-bad">{note}</span>}
    </div>
  )
}
