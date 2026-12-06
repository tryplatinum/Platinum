// An invoice as the family reads it: the firm, who it is for, the dates, the
// lines and the total, and how to pay. Plain data in, nothing read from a
// store, so the owner's invoice window and the parent's own page show the
// same paper. No note of an entry is ever on it.

import { money, shortDay } from '../../../../shared/billing'
import { Paper } from '../../../components/ui'

export interface InvoicePaperLine {
  label: string
  detail?: string
  cents: number
}

export interface InvoicePaperProps {
  firmName: string
  /** "INV-0041". A draft that was never approved has none and reads "Draft". */
  number?: string
  /** The payer's name as printed. */
  payerName: string
  /** The student's full name. */
  studentName: string
  /** 'YYYY-MM-DD'. */
  issuedOn?: string
  /** 'YYYY-MM-DD'. */
  dueOn?: string
  /** The last row reads "Paid" instead of "Due". */
  paid: boolean
  /** A void invoice (the owner's window only): the last row reads "Void" instead of "Due". */
  voided?: boolean
  lines: InvoicePaperLine[]
  totalCents: number
  /** What was paid so far, in whole cents. With some paid and some still owed, the last rows read the total, what was paid, and what is still due. */
  paidCents?: number
  /** The firm's "How to pay". Nothing is printed when it is empty. */
  payText: string
  /** One line under the total, such as the hours left on a package. */
  hoursLeft?: string
}

/** "Issued Dec 1 · due Dec 15", or the part of it that is known. */
export function paperDates(issuedOn: string | undefined, dueOn: string | undefined): string {
  if (issuedOn && dueOn) return `Issued ${shortDay(issuedOn)} · due ${shortDay(dueOn)}`
  if (issuedOn) return `Issued ${shortDay(issuedOn)}`
  return dueOn ? `Due ${shortDay(dueOn)}` : ''
}

/** Some paid and some still owed: the paper adds "Total" and "Paid" rows over "Due". Unpaid or paid in full, it reads as before. */
export function partPaid({ paid, paidCents = 0, totalCents }: Pick<InvoicePaperProps, 'paid' | 'paidCents' | 'totalCents'>): boolean {
  return !paid && paidCents > 0 && paidCents < totalCents
}

export function InvoicePaper({ firmName, number, payerName, studentName, issuedOn, dueOn, paid, voided, lines, totalCents, paidCents = 0, payText, hoursLeft }: InvoicePaperProps) {
  const dates = paperDates(issuedOn, dueOn)
  // The rows over the last one: the total and what was paid, in the lines' own row classes.
  const above = partPaid({ paid, paidCents, totalCents })
    ? [
        { label: 'Total', cents: totalCents },
        { label: 'Paid', cents: paidCents },
      ]
    : []
  return (
    <Paper>
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-letter font-semibold text-heading">{firmName}</p>
        <p className="text-caption nums shrink-0 whitespace-nowrap text-muted">{number ?? 'Draft'}</p>
      </div>
      <p className="text-letter mt-4">
        For {payerName}, for {studentName}
      </p>
      {dates && <p className="text-caption mt-1 text-muted">{dates}</p>}
      <table className="mt-6 w-full">
        <tbody>
          {lines.map((l, n) => (
            <tr key={n} className="border-b border-paper-edge">
              <td className="text-letter py-2 pr-4">
                {l.label}
                {l.detail && <span className="text-caption block text-muted">{l.detail}</span>}
              </td>
              <td className="text-letter py-2 text-right align-top">{money(l.cents)}</td>
            </tr>
          ))}
          {above.map((r) => (
            <tr key={r.label} className="border-b border-paper-edge">
              <td className="text-letter py-2 pr-4">{r.label}</td>
              <td className="text-letter py-2 text-right align-top">{money(r.cents)}</td>
            </tr>
          ))}
          <tr>
            <td className="text-letter py-3 font-semibold text-heading">{paid ? 'Paid' : voided ? 'Void' : 'Due'}</td>
            <td className="text-letter py-3 text-right font-semibold text-heading">{money(above.length ? totalCents - paidCents : totalCents)}</td>
          </tr>
        </tbody>
      </table>
      {hoursLeft && <p className="text-caption mt-2 text-muted">{hoursLeft}</p>}
      {payText.trim() && <p className="text-caption mt-4 text-muted">{payText}</p>}
    </Paper>
  )
}
