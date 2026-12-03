// Settings, Your phone: connect the counselor's own iPhone
// so texts they approve are sent from their own number. The phone is the
// signed-in person's own, not the firm's.
//
// Connecting shows a one-time code and a QR code for /phone-setup. The code is
// not a device key, and the URL does not contain one. The phone exchanges the
// code for the key.

import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { PHONE_NOTICE, jobsCsv, secondsBetween, type JobStatus, type PhoneStatus } from '../../../shared/phoneGateway'
import { callPhone, phoneReason } from '../../services/phone'
import { Button, Facts, Field, RuledHeading, Section, SectionFooter, StateDot, cx, inputBase, inputClass, useConfirm, useToast, type Fact, type Tone } from '../ui'

const JOB_LABEL: Record<JobStatus, string> = {
  pending: 'Waiting for your phone',
  claimed: 'Your phone has it',
  submitted: 'Sent from your phone',
  failed: 'Failed',
  unknown: 'Not confirmed',
  expired: 'Phone did not answer',
  cancelled: 'Cancelled',
}

const STATE_TONE: Record<NonNullable<PhoneStatus['device']>['state'], Tone> = { waiting: 'neutral', connected: 'good', not_seen: 'warn', stopped: 'bad' }

/** A QR code as one SVG path. Always dark on white, with a quiet border, so a phone camera reads it in either theme. */
function QrCode({ value }: { value: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    const count = qr.getModuleCount()
    let d = ''
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) d += `M${col + 4} ${row + 4}h1v1h-1z`
    return { size: count + 8, path: d }
  }, [value])
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-48 w-48 rounded-lg" role="img" aria-label="QR code that opens the setup page on your phone" shapeRendering="crispEdges">
      {/* Black on white in both themes, so a phone camera can read it. */}
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  )
}

const seconds = (value: number | undefined) => (value === undefined ? '—' : `${value}s`)

export function YourPhone() {
  const toast = useToast()
  const confirm = useConfirm()
  const [status, setStatus] = useState<PhoneStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [connecting, setConnecting] = useState(false)
  const [label, setLabel] = useState('My iPhone')
  const [setup, setSetup] = useState<{ code: string; expiresAt: string }>()
  const [number, setNumber] = useState('')

  useEffect(() => {
    let live = true
    callPhone('status').then(
      (s) => {
        if (!live) return
        setStatus(s)
        setNumber(s.device?.ownPhone ?? '')
      },
      // No server functions, or nothing configured: the section is not shown.
      () => live && setStatus(undefined),
    )
    return () => {
      live = false
    }
  }, [])

  // Said once, as a caption: the server has no phone gateway.
  if (!status?.available)
    return (
      <Section title="Phone">
        <Facts facts={[{ label: 'iPhone', value: 'Texting from a phone is not set up on this server.' }]} />
      </Section>
    )

  /** Runs one action and shows the phone as the server now has it. */
  const run = async (work: () => Promise<PhoneStatus>, done?: string) => {
    setBusy(true)
    setError(undefined)
    try {
      setStatus(await work())
      if (done) toast(done)
    } catch (e) {
      setError(phoneReason(e))
    } finally {
      setBusy(false)
    }
  }

  const connect = () =>
    run(async () => {
      const fresh = await callPhone<{ code: string; expiresAt: string }>('connect', { label: label.trim(), noticeShown: true })
      setSetup(fresh)
      setConnecting(false)
      return callPhone('status')
    })

  const disconnect = async () => {
    const yes = await confirm({
      title: 'Revoke this phone',
      body: 'Revoke this phone? The shortcut stops working immediately. Texts you approve go back to “Open in Messages” until you pair a phone again.',
      action: 'Revoke this phone',
    })
    if (!yes) return
    setSetup(undefined)
    void run(() => callPhone('disconnect'), 'Phone revoked.')
  }

  const { device, gmail } = status
  const setupUrl = setup ? `${window.location.origin}/phone-setup` : undefined
  const canConnect = gmail.connected && gmail.allowed

  const split = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2'
  // Every fact about the phone is a row: what it is, how it wakes, the number the test goes to, when it was last used.
  const facts: Fact[] = [
    {
      label: 'iPhone',
      value: (
        <span className={split}>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3">
            {device && <span className="min-w-0 break-words">{device.label}</span>}
            {device ? <StateDot tone={STATE_TONE[device.state]}>{device.stateLabel}</StateDot> : <StateDot tone="neutral">Not connected</StateDot>}
          </span>
          {!device && !connecting && (
            <Button variant="primary" disabled={busy} onClick={() => setConnecting(true)}>
              Connect an iPhone
            </Button>
          )}
          {device && (
            <Button variant="danger" disabled={busy} onClick={() => void disconnect()}>
              Revoke this phone
            </Button>
          )}
        </span>
      ),
    },
    { label: 'Texting', value: <span className="text-warn">Texting from a phone is off on this server.</span>, hide: status.on },
    { label: 'Texts', value: 'Texts you approve are sent by hand.', hide: !status.on || Boolean(device) },
    { label: 'Needs a test', value: <span className="text-warn">Three texts got no answer.</span>, hide: !status.on || device?.state !== 'stopped' },
    { label: 'Wakes by', value: <span className="break-all">Email to {device?.wakeEmail}</span>, hide: !device },
    {
      label: <label htmlFor="settings-own-number">Your number</label>,
      hide: !device,
      value: (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => callPhone('number', { phone: number }), 'Number saved.')
          }}
        >
          <input id="settings-own-number" className={cx(inputBase, 'w-44 max-w-full')} type="tel" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="+1 555 000 0000" />
          {/* Shown only once the number changed. */}
          {number.trim() !== (device?.ownPhone ?? '') && (
            <Button type="submit" disabled={busy}>
              Save number
            </Button>
          )}
        </form>
      ),
    },
    { label: 'Last used', hide: !device, value: device?.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not used yet.' },
  ]

  return (
    <Section title="Phone">
      <div className="motion-fade">
        <Facts labelWidth="w-28 self-center" facts={facts} />

        {connecting && !device && (
          <form
            className="flex flex-col gap-4 border-b border-line py-4"
            onSubmit={(e) => {
              e.preventDefault()
              void connect()
            }}
          >
            <Field label="Name">
              <input className={inputClass} required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <p className={cx('text-caption', gmail.connected && gmail.allowed ? 'text-muted' : 'text-warn')}>
              {gmail.connected ? (
                <>
                  Wake emails go to <span className="break-all">{gmail.address}</span>. Add it to Mail on the phone.
                  {!gmail.allowed && ' That address is not on the allowed list.'}
                </>
              ) : (
                'Turn on Gmail under Google first.'
              )}
            </p>
            {!status.noticeShown && (
              <p role="note" className="text-caption text-warn">
                {PHONE_NOTICE}
              </p>
            )}
            <SectionFooter className="mt-0">
              <Button disabled={busy} onClick={() => setConnecting(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" busy={busy} disabled={!canConnect || !label.trim()}>
                Connect
              </Button>
            </SectionFooter>
          </form>
        )}

        {setup && setupUrl && (
          <div className="flex flex-col gap-4 border-b border-line py-4">
            <p className="text-row">Scan with the iPhone’s camera, then type the code</p>
            <div className="flex flex-wrap items-start gap-6">
              <QrCode value={setupUrl} />
              <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
                <code className="nums text-section block break-all tracking-widest">{setup.code}</code>
                <p className="text-caption text-muted">Works once and expires in 10 minutes.</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => {
                      void navigator.clipboard?.writeText(setup.code)
                      toast('Code copied.')
                    }}
                  >
                    Copy code
                  </Button>
                  <Button variant="text" onClick={() => setSetup(undefined)}>
                    Hide the code
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {device && (
          <div className="flex flex-wrap gap-2 border-b border-line py-3">
            <Button disabled={busy || !status.on || !device.ownPhone} onClick={() => void run(() => callPhone('test'), 'Test queued. Your phone should text you within a minute.')}>
              Send a test to my own number
            </Button>
            <Button disabled={busy || !status.on} onClick={() => void run(() => callPhone('wake'), 'Wake email sent.')}>
              Wake my phone
            </Button>
            <Button variant="text" disabled={busy} onClick={() => void run(() => callPhone('status'))}>
              Refresh
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-body mt-4 text-bad">
          {error}
        </p>
      )}

      {status.jobs.length > 0 && (
        <div className="mt-8">
          <RuledHeading
            level={3}
            count={status.jobs.length}
            action={
              <Button
                variant="text"
                onClick={() => {
                  void navigator.clipboard?.writeText(jobsCsv(status.jobs))
                  toast('Copied as CSV.')
                }}
              >
                Copy as CSV
              </Button>
            }
          >
            <span title="“To phone”: from the text being made to your phone taking it. “To report”: from then until your phone said how it went.">Recent texts</span>
          </RuledHeading>
          {/* One list at every width: the labels sit with the numbers, so nothing is off the side of a phone. */}
          <ul className="text-caption">
            {status.jobs.map((job) => (
              <li key={job.id} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2">
                <span className="nums w-24 text-heading">{job.to}</span>
                <span className="min-w-36 flex-1">{JOB_LABEL[job.status]}</span>
                <span className="nums text-muted">{new Date(job.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>
                <span className="nums text-muted">To phone {seconds(secondsBetween(job.createdAt, job.claimedAt))}</span>
                <span className="nums text-muted">To report {seconds(secondsBetween(job.claimedAt, job.reportedAt))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  )
}
