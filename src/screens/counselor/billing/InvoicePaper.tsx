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
  lines: InvoicePaperLine[]
  totalCents: number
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

export function InvoicePaper({ firmName, number, payerName, studentName, issuedOn, dueOn, paid, lines, totalCents, payText, hoursLeft }: InvoicePaperProps) {
  const dates = paperDates(issuedOn, dueOn)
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
          <tr>
            <td className="text-letter py-3 font-semibold text-heading">{paid ? 'Paid' : 'Due'}</td>
            <td className="text-letter py-3 text-right font-semibold text-heading">{money(totalCents)}</td>
          </tr>
        </tbody>
      </table>
      {hoursLeft && <p className="text-caption mt-2 text-muted">{hoursLeft}</p>}
      {payText.trim() && <p className="text-caption mt-4 text-muted">{payText}</p>}
    </Paper>
  )
}
