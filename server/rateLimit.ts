// Rate limits.
//
// limited(key, max, windowSeconds) counts one request against `key` and answers
// true once `key` has made more than `max` requests in the current window.
//
// The count is kept in the database (public.take_rate_limit, migration
// 20261215000002_rate_limits), so every server instance shares it and a fresh
// instance does not start from zero. The key is hashed before it leaves this
// file: no address or user id is stored.
//
// When the database cannot count (the migration is not applied yet, or the
// service role is not configured, or the call fails), the request is counted in
// this instance's memory instead, exactly as before: that still slows abuse
// down, and a missing function is logged once.

import { createHash } from 'node:crypto'
import { ipAddress } from '@vercel/functions'
import { platform } from './env.js'
import { serviceClient, serviceConfigured } from './supabase.js'
import { log } from './log.js'

/** The window every route used before windows could differ: five minutes. */
export const DEFAULT_WINDOW_SECONDS = 300

const hits = new Map<string, number[]>()

/** The memory count: true when `key` already made `max` requests in the last `windowSeconds`. Counts this one otherwise. */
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

/** How long the database is left alone after it said the function does not exist. */
const RETRY_MISSING_MS = 10 * 60_000
let missingSince = 0
let warned = false

/** PostgREST and Postgres codes for a function or table that is not there. */
const MISSING = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

/** The key as stored: a hash, so the table never holds an address or a user id. */
export const hashedKey = (key: string) => createHash('sha256').update(key).digest('base64url').slice(0, 43)

/** Tests can swap the database call, and forget that the function was missing. */
export const limiter = {
  forget() {
    missingSince = 0
    warned = false
    hits.clear()
  },
  async take(key: string, max: number, windowSeconds: number): Promise<boolean | undefined> {
    const { data, error } = await serviceClient().rpc('take_rate_limit', { rate_key: hashedKey(key), max_hits: max, window_seconds: windowSeconds })
    if (error) {
      if (error.code && MISSING.has(error.code)) {
        missingSince = Date.now()
        if (!warned) {
          warned = true
          log.warn('rate limit counting in memory: take_rate_limit is not in the database yet')
        }
      }
      return undefined
    }
    return typeof data === 'boolean' ? data : undefined
  },
}

/**
 * Counts one request against `key`. True when the caller is over the limit and
 * must be refused. Never throws: when the database cannot count, memory does.
 */
export async function limited(key: string, max: number, windowSeconds = DEFAULT_WINDOW_SECONDS): Promise<boolean> {
  const useDatabase = serviceConfigured() && Date.now() - missingSince > RETRY_MISSING_MS
  if (useDatabase) {
    try {
      const allowed = await limiter.take(key, max, windowSeconds)
      if (allowed !== undefined) return !allowed
    } catch {
      // A network failure counts in memory below.
    }
  }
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
