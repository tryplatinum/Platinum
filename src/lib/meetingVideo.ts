// What Settings shows about how the firm meets. Pure, so
// scripts/test-meeting-links.ts can check it without a browser.

import { availableProviders, providerLabel, type FirmVideoDefault, type ProviderStatus } from '../../shared/meetingLinks'

/** Settings, Meetings: what an owner may choose, and what everyone else reads instead. */
export function meetingSettingView(role: 'owner' | 'counselor', current: FirmVideoDefault, status?: ProviderStatus) {
  const options = (['none', ...availableProviders(status)] as FirmVideoDefault[]).map((value) => ({ value, label: providerLabel(value) }))
  return role === 'owner'
    ? { editable: true as const, options, current: providerLabel(current), caption: 'Each new meeting gets its link this way once it is scheduled.' }
    : { editable: false as const, options, current: providerLabel(current), caption: 'Only the firm’s owner can change this.' }
}
