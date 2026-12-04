// /phone-setup: the page a counselor opens ON THEIR PHONE, by scanning the QR
// code shown in Settings. The address holds no key. The counselor types
// the one-time code from Settings; the page exchanges it at /api/phone for
// a device key and shows that key once, for the shortcut.

import { useState } from 'react'
import { PHONE_ENDPOINT } from '../../shared/phoneGateway'
import { Button, Section, SectionLabel, inputClass, usePageTitle } from '../components/ui'
import setup from '../../docs/phone-gateway/ios-setup.md?raw'

/** The numbered lines of docs/phone-gateway/ios-setup.md. */
const STEPS = setup
  .split('\n')
  .map((line) => line.match(/^\d+\.\s+(.*)$/)?.[1])
  .filter((step): step is string => Boolean(step))

function CopyRow({ label, value, big = false }: { label: string; value: string; big?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>{label}</SectionLabel>
      <code className="text-caption block break-all rounded-control bg-surface-2 px-3 py-2">{value}</code>
      <Button
        variant={big ? 'primary' : 'quiet'}
        className={big ? 'min-h-12' : undefined}
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => setCopied(true))
        }}
      >
        {copied ? 'Copied' : big ? 'Copy key' : 'Copy'}
      </Button>
    </div>
  )
}

export default function PhoneSetup() {
  const [code, setCode] = useState('')
  const [key, setKey] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  usePageTitle('Set up this iPhone')
  const shortcut = (import.meta.env.VITE_PHONE_SHORTCUT_URL as string | undefined)?.trim()

  const pair = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const res = await fetch(PHONE_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pair', code: code.trim() }) })
      const reply = (await res.json().catch(() => undefined)) as { ok?: boolean; data?: { key: string }; message?: string } | undefined
      if (!res.ok || !reply?.ok || typeof reply.data?.key !== 'string' || !reply.data.key) throw new Error(typeof reply?.message === 'string' ? reply.message : 'That code did not work. Pair your phone again.')
      setKey(reply.data.key)
      setCode('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That code did not work. Pair your phone again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page mx-auto flex min-h-dvh max-w-[560px] flex-col gap-8 px-5 py-6 max-sm:rounded-none max-sm:shadow-none sm:my-3 sm:min-h-[calc(100dvh-24px)] sm:p-8">
      <header>
        <h1 className="text-title">Set up this iPhone</h1>
        <p className="text-body mt-2">This page is for the phone that will send your texts. Keep it open while you build the shortcut.</p>
      </header>

      <section className="flex flex-col gap-4">
        {key ? (
          <>
            <CopyRow label="Device key" value={key} big />
            <p className="text-caption text-muted">Treat this key like a password. It is shown only here and only now. It expires in 90 days, or as soon as you revoke this phone in Settings. Then pair the phone again.</p>
          </>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void pair()
            }}
          >
            <label className="flex flex-col gap-2">
              <SectionLabel>Setup code from Settings</SectionLabel>
              <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="one-time-code" maxLength={16} required />
            </label>
            <Button type="submit" variant={key ? 'quiet' : 'primary'} busy={busy} disabled={code.trim().length < 4}>
              Get the device key
            </Button>
            {error && (
              <p role="alert" className="text-body text-bad">
                {error}
              </p>
            )}
          </form>
        )}
        <CopyRow label="Site address for the shortcut" value={`${window.location.origin}${PHONE_ENDPOINT}`} />
        {shortcut ? (
          <a href={shortcut} data-press className="text-label control inline-flex items-center justify-center rounded-control bg-surface-2 px-4 text-heading hover:bg-line">
            Get the shortcut
          </a>
        ) : (
          <p className="text-caption text-muted">Shortcut link not set yet.</p>
        )}
      </section>

      <Section title="Steps">
        <ol className="text-body flex list-decimal flex-col gap-2 pl-5">
          {STEPS.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </Section>
    </main>
  )
}
