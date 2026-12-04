// Can Platinum deliver a message on this channel itself? The answer comes from
// the rule the dispatcher uses (resolveAddress in shared/dispatch.ts), so the
// screen never offers to send what the server would refuse. A channel that is
// not connected is sent by hand: the counselor copies the text and sends it
// from their own app, and the approval is still recorded.

import { resolveAddress } from '../../shared/dispatch.js'
import { outboxStatusLabel, QUEUE_CHANNELS, type QueueStatus } from '../../shared/outbox.js'
import type { Channel } from '../types'
import { CHANNEL_LABEL } from './language.js'

/** Someone with every kind of address, so only the channel decides. */
const ANYONE = { phone: '+15550100', email: 'someone@example.com' }

/** True when the dispatcher has a way to send on this channel. No channel means nothing is addressed yet. */
export const canDeliver = (channel: Channel | undefined): boolean => !channel || resolveAddress(channel, ANYONE).ok

/** True when the dispatcher could send to this person on this channel: the channel is one Platinum sends on, and they have a number or address for it. */
export const canDeliverTo = (channel: Channel, person: { phone?: string; email?: string } | undefined): boolean => Boolean(person) && resolveAddress(channel, { phone: person?.phone, email: person?.email }).ok

/**
 * Why Platinum cannot send to this person on this channel, as the screen says it, or undefined when it can.
 * The same rule as canDeliverTo: a channel that is not connected, or no number or address for it.
 */
export function deliveryReason(channel: Channel, person: { phone?: string; email?: string } | undefined): string | undefined {
  if (canDeliverTo(channel, person)) return undefined
  if (channel === 'wechat') return 'WeChat isn’t connected'
  if (channel === 'line') return 'LINE isn’t connected'
  const phone = person?.phone?.trim()
  const email = person?.email?.trim()
  if (!phone && !email) return 'No phone or email on file'
  return channel === 'text' ? 'No phone number on file' : 'No email address on file'
}

/** The channels a counselor has to send on themselves. */
export const BY_HAND_CHANNELS: readonly Channel[] = QUEUE_CHANNELS.filter((c) => !canDeliver(c))

/** A send that Platinum cannot make: its card offers Copy, never "Approve and send". */
export const sentByHand = (item: { isSend: boolean; channel?: Channel }): boolean => item.isSend && !canDeliver(item.channel)

/**
 * The status line of a logged message. On a channel Platinum cannot send on,
 * it never says queued or sending: the counselor copied the text and sends it
 * themselves. Once the hold is over the dispatcher records it as sent, with the
 * note "Sent from your own phone", as it does a weekly text sent by hand. A row
 * that failed there is one nobody copied: a rule queued it, or it is from before
 * the dispatcher recorded these.
 */
export function messageStatusLabel(message: { channel: Channel; status: QueueStatus; sendAfter: string; error?: string; detail?: string }, now = Date.now()): string {
  if (canDeliver(message.channel) || message.status === 'cancelled' || message.status === 'sent') return outboxStatusLabel(message, now)
  const left = message.status === 'queued' ? Math.ceil((Date.parse(message.sendAfter) - now) / 1000) : 0
  if (left > 0) return `Approved to send by hand. Undo for ${left}s`
  if (message.status === 'failed') return `Not sent: ${CHANNEL_LABEL[message.channel]} is not connected`
  return 'Approved to send by hand'
}
