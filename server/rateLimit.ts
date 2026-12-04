// A simple rate limit, in memory, per server instance. Serverless instances do
// not share memory and are recycled often, so this slows abuse down; it does
// not stop a determined caller. Replace with a shared store (a database table
// or Redis) before relying on it.

import { ipAddress } from '@vercel/functions'
import { platform } from './env.js'

/** The window every route used before windows could differ: five minutes. */
export const DEFAULT_WINDOW_SECONDS = 300

const hits = new Map<string, number[]>()

/** True when `key` already made `max` requests in the last `windowSeconds`. Counts this request otherwise. */
export function rateLimited(key: string, max: number, windowSeconds = DEFAULT_WINDOW_SECONDS): boolean {
  const now = Date.now()
  const windowMs = windowSeconds * 1000
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= max) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5_000) hits.clear()
  return false
}

/** Tests can forget every count. */
export const limiter = {
  forget() {
    hits.clear()
  },
}

/** Counts one request against `key`. True when the caller is over the limit and must be refused. */
export async function limited(key: string, max: number, windowSeconds = DEFAULT_WINDOW_SECONDS): Promise<boolean> {
  return rateLimited(key, max, windowSeconds)
}

/**
 * The caller's address for the per-address limit. When deployed, this is the
 * platform's client address (`ipAddress` reads the header the platform sets
 * itself). In local development there is no platform, so the first
 * `x-forwarded-for` value is used as before.
 */
export function addressOf(request: Request): string {
  if (platform.deployed()) return ipAddress(request)?.trim() || 'unknown'
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
}
