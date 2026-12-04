// Two small helpers kept from the reader of data saved in the browser before
// accounts. That data is no longer offered for import: nothing on the device
// says whose it was. It is removed with the rest of the device's data on sign-out.

import type { DocCategory, DocumentKind, Parent } from '../types'

export const CATEGORY_FOR_KIND: Record<DocumentKind, DocCategory> = {
  essay: 'application',
  transcript: 'academic',
  score_report: 'testing',
  recommendation: 'recommendation',
  resume: 'application',
  other: 'other',
}

/** Schema 2 kept one free-text `contact` per parent. Sort it into the right field. */
export function splitContact(contact: string | undefined): Pick<Parent, 'phone' | 'email' | 'wechatId' | 'lineId'> {
  const value = contact?.trim()
  if (!value) return {}
  const tagged = value.match(/^(wechat|line)\s*:\s*(.+)$/i)
  if (tagged) return tagged[1].toLowerCase() === 'wechat' ? { wechatId: tagged[2] } : { lineId: tagged[2] }
  return value.includes('@') ? { email: value } : { phone: value }
}
