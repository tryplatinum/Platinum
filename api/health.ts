// GET /api/health — is this deployment able to work.
//
// Who may call it: anyone, with no sign-in, so an uptime check can. It answers
// only what an uptime check needs and nothing a stranger could use:
//
//   * database: whether the server reached the database just now. The read is
//     made with the public (anon) key, under row level security, so it can see
//     no row; it only shows that the database answered. Two seconds at most.
//   * settings: whether each part of the app is configured, as true or false by
//     group. Never a setting's name, never a value.
//   * commit: the deployed commit's first seven characters, when the platform
//     gives one.
//
// 200 when the database answered, 503 when it did not. Limited by address.

import { createClient } from '@supabase/supabase-js'
import { env, platform } from '../server/env.js'
import { ok, route } from '../server/http.js'
import { authConfigured, serviceConfigured } from '../server/supabase.js'

export const config = { maxDuration: 10 }

/** An uptime check polls once a minute or so; this leaves room for several. */
const MAX_PER_ADDRESS = 60
const DATABASE_TIMEOUT_MS = 2_000

/** True when the database answered a read as someone not signed in. */
async function databaseAnswers(): Promise<boolean> {
  if (!authConfigured()) return false
  const client = createClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(DATABASE_TIMEOUT_MS) }) },
  })
  try {
    const { error } = await client.from('firms').select('id').limit(1)
    return !error
  } catch {
    return false
  }
}

export const GET = route({ name: 'health', method: 'GET', limit: { address: MAX_PER_ADDRESS } }, async () => {
  const database = await databaseAnswers()
  const settings = {
    database: authConfigured() && serviceConfigured(),
    ai: Boolean(env.anthropicKey()),
    google: Boolean(env.googleClientId() && env.googleClientSecret() && env.googleTokenKey()),
    email: env.emailViaGmail(),
    text: env.textViaPhone(),
  }
  return ok({ ok: database, database, settings, commit: platform.commit() || null }, database ? 200 : 503)
})
