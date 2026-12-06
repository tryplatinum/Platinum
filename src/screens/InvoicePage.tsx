// What a parent opens from the invoice email: `/invoice#<secret>`, on their own
// phone, with no account and no sign-in. The page shows only what /api/student
// (action invoice_page) answers for that secret: the firm, the student's first name, the hours left,
// the recent time when the firm shows it, the invoice, how to pay, and the
// counselor's name.
//
// The secret is in the fragment, which a browser never sends to a server, so it
// reaches no server log and no Referer. It is read once and taken out of the
// address bar and this history entry at once, and kept only in this page's
// memory: it is never stored, so a reload asks for the link again. It goes to
// the server only in the body of one POST (src/services/invoiceLink.ts).
//
// The page is in English: the answer carries no language.

import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { clock, hours, shortDay, type ParentInvoicePage } from '../../shared/billing'
import { Logo } from '../components/Logo'
import { Button, ErrorLine, Skeleton, SkeletonRows, cx, usePageTitle } from '../components/ui'
import { invoiceSecretOf, readInvoicePage } from '../services/invoiceLink'
import { ICON } from './counselor/billing/parts'
import { InvoicePaper } from './counselor/billing/InvoicePaper'

type View = { kind: 'loading' } | { kind: 'ready'; page: ParentInvoicePage } | { kind: 'gone' } | { kind: 'failed' }

export default function InvoicePage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [secret, setSecret] = useState(() => invoiceSecretOf(location.hash) ?? '')
  const [view, setView] = useState<View>(() => (secret ? { kind: 'loading' } : { kind: 'gone' }))
  const [attempt, setAttempt] = useState(0)
  usePageTitle('Invoice')

  // Out of the address bar, and out of this history entry, before anything else happens. A second
  // link opened in the same tab arrives here too: it replaces the first, and is removed the same way.
  const arrived = location.hash
  useEffect(() => {
    if (!arrived) return
    const next = invoiceSecretOf(arrived) ?? ''
    if (next !== secret) {
      setSecret(next)
      setView(next ? { kind: 'loading' } : { kind: 'gone' })
    }
    navigate('/invoice', { replace: true })
  }, [arrived]) // eslint-disable-line react-hooks/exhaustive-deps

  // Whatever this page links to or loads is told nothing about where the visitor came from.
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'referrer'
    meta.content = 'no-referrer'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    if (!secret) return
    let live = true
    void readInvoicePage(secret).then((answer) => {
      if (live) setView(answer.ok ? { kind: 'ready', page: answer.page } : { kind: answer.reason === 'not_found' ? 'gone' : 'failed' })
    })
    return () => {
      live = false
    }
  }, [secret, attempt])

  const retry = () => {
    setView({ kind: 'loading' })
    setAttempt((n) => n + 1)
  }

  return (
    <div className="min-h-dvh bg-canvas px-4 py-10">
      <div className="mx-auto flex max-w-[560px] flex-col gap-6">
        {view.kind === 'ready' ? (
          <Ready page={view.page} />
        ) : (
          <div className="page p-6 sm:p-8">
            {view.kind === 'loading' ? (
              <div role="status" aria-label="Loading…" className="flex flex-col gap-8">
                <Skeleton className="h-8 w-2/3" />
                <SkeletonRows rows={4} portrait={false} />
              </div>
            ) : view.kind === 'gone' ? (
              <>
                <h1 className="text-title">This page is not available</h1>
                <p className="text-body mt-2 text-bad">This link does not work. Ask your counselor for a new one.</p>
              </>
            ) : (
              <>
                <h1 className="text-title">This page is not available</h1>
                <div className="mt-2">
                  <ErrorLine onRetry={retry}>It didn’t load just now.</ErrorLine>
                </div>
              </>
            )}
          </div>
        )}
        <div className="flex justify-center opacity-60">
          <Logo width={96} />
        </div>
      </div>
    </div>
  )
}

function Ready({ page }: { page: ParentInvoicePage }) {
  const { firmName, studentFirstName, counselorName, hours: plan, recent, invoice, payText } = page
  const left = plan?.leftMinutes ?? 0
  const tone = left < 0 ? 'text-bad' : plan?.low ? 'text-warn' : undefined
  const share = plan && plan.includedMinutes > 0 ? Math.min(100, Math.max(0, (plan.usedMinutes / plan.includedMinutes) * 100)) : 0
  return (
    <>
      <p className="text-caption text-muted">{firmName}</p>
      <div className="page p-6 sm:p-8">
        <h1 className="text-title">{plan || recent?.length ? `${studentFirstName}’s hours` : `${studentFirstName}’s invoice`}</h1>
        {plan && (
          <>
            <p className="mt-4 flex items-baseline gap-2">
              <span className={cx('text-numeral', tone)}>{hours(Math.abs(left))}</span>
              <span className="text-label text-muted">
                {left < 0 ? `over ${hours(plan.includedMinutes)}` : `left of ${hours(plan.includedMinutes)}`}
                {plan.perMonth && ' this month'}
              </span>
            </p>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-track">
              <div className="h-1 bg-accent" style={{ width: `${share}%` }} />
            </div>
          </>
        )}
        {recent && recent.length > 0 && (
          <>
            <h2 className="text-section mt-10 border-b border-line pb-3">Recent time</h2>
            <ul>
              {recent.map((e, n) => (
                <li key={n} className="flex min-h-12 items-center gap-4 border-b border-line">
                  <span className="text-caption nums w-[64px] text-muted">{shortDay(e.date)}</span>
                  <span className="text-body flex-1">{e.service}</span>
                  <span className="text-body nums">{clock(e.minutes)}</span>
                </li>
              ))}
            </ul>
            {plan && (
              <p className="text-caption mt-2 text-muted">
                {hours(plan.usedMinutes)} used since {shortDay(plan.since)}.
              </p>
            )}
          </>
        )}
        <h2 className="text-section mt-10 border-b border-line pb-3">Invoice</h2>
        <div className="mt-4">
          <InvoicePaper firmName={firmName} number={invoice.number} payerName={invoice.payerName} studentName={studentFirstName} issuedOn={invoice.issuedOn} dueOn={invoice.dueOn} paid={invoice.paid} lines={invoice.lines} totalCents={invoice.totalCents} paidCents={invoice.paidCents} payText={payText} />
        </div>
        <div className="mt-4 print:hidden">
          <Button onClick={() => window.print()}>
            <Printer {...ICON} />
            Print
          </Button>
        </div>
        <p className="text-caption mt-6 text-muted">
          Questions about this page go to {counselorName} at {firmName}.
        </p>
      </div>
    </>
  )
}
