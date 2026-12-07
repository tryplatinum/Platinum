// Firm → Signing out (owner): how long the app waits with no activity before
// it signs someone out, how long a sign-in lasts at most, and whether a warning
// comes a minute before. Every control saves on its own; a refusal is said in a
// toast and the control goes back to what was saved. A counselor never sees
// this section: the settings are the firm's, and only an owner changes them.

import { useEffect } from 'react'
import type { BillingSettings } from '../../../../shared/billing'
import { CheckRow, Empty, Field, Section, SkeletonRows, inputBase, useToast } from '../../../components/ui'
import { billing, useBilling } from '../../../services/billing'
import { useOwner } from '../billing/parts'

const select = `${inputBase} w-full`

const SECTION = { id: 'firm-security', title: 'Signing out', sub: 'For everyone in the firm. Nothing typed is lost: the page stays as it was behind the sign-in.', className: 'scroll-mt-20' }

export function SigningOut() {
  const owner = useOwner()
  const status = useBilling((s) => s.status)
  const settings = useBilling((s) => s.overview?.settings)
  const toast = useToast()
  // The Firm page does not read billing by itself; an overview already read is kept.
  useEffect(() => {
    if (owner) void useBilling.getState().load()
  }, [owner])
  if (!owner) return null

  if (status === 'off')
    return (
      <Section {...SECTION}>
        <Empty title="Billing is not set up yet" />
      </Section>
    )
  if (!settings)
    return (
      <Section {...SECTION}>
        <SkeletonRows rows={2} portrait={false} />
      </Section>
    )

  const set = async (patch: Partial<BillingSettings>) => {
    const result = await billing.saveSettings(patch)
    if (!result.ok) toast(result.message)
  }

  return (
    <Section {...SECTION}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Sign out after no activity for">
          <select className={select} value={String(settings.idleMinutes)} onChange={(e) => void set({ idleMinutes: Number(e.target.value) as BillingSettings['idleMinutes'] })}>
            <option value="15">15 minutes</option>
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="150">2½ hours</option>
            <option value="240">4 hours</option>
          </select>
        </Field>
        <Field label="Always ask for the password after">
          <select className={select} value={String(settings.sessionHours)} onChange={(e) => void set({ sessionHours: Number(e.target.value) as BillingSettings['sessionHours'] })}>
            <option value="12">12 hours</option>
            <option value="24">24 hours</option>
            <option value="168">7 days</option>
          </select>
        </Field>
      </div>
      <CheckRow checked={settings.warnBeforeSignOut} onChange={(warnBeforeSignOut) => void set({ warnBeforeSignOut })} hint="A meeting being logged or an essay being typed counts as activity." className="mt-2">
        Warn one minute before
      </CheckRow>
    </Section>
  )
}
