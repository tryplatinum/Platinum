// Every server setting, read in one place.
//
// This is the only file under api/ and server/ that reads process.env. Each
// setting is read when it is asked for, not once at start-up, so a test (or a
// developer) that changes a value is honoured by the next call, as before.
//
// Each value is checked with Zod: trimmed, at most 8,192 characters, and free
// of control characters. A value that fails the check is treated as not set,
// and the server logs the setting's NAME once (never its value).
//
// A route that cannot work without a setting answers 503 with the names of the
// settings it is missing (MissingSetting, turned into a response by
// server/http.ts). A value is never put in a response or a log.
//
// Two of the server's settings fall back to the browser's public names
// (SUPABASE_URL to VITE_SUPABASE_URL, SUPABASE_ANON_KEY to
// VITE_SUPABASE_ANON_KEY), because a deployment may set only those. Both are
// public values. No other VITE_ name is read here.
//
// .env.example lists exactly the names in SETTINGS below, plus the VITE_ names
// the browser reads and the one name only a script run by hand reads
// (SCRIPT_ONLY). scripts/test-front-door.ts fails when the two drift apart.

import { z } from 'zod'
import { log } from './log.js'

/** What each setting is for. `secret` ones must never reach the browser or a log. */
export const SETTINGS = {
  SUPABASE_URL: { secret: false, about: 'Supabase project URL for the server. Falls back to VITE_SUPABASE_URL.' },
  SUPABASE_ANON_KEY: { secret: false, about: 'Supabase anon key for the server. Falls back to VITE_SUPABASE_ANON_KEY.' },
  SUPABASE_SERVICE_ROLE_KEY: { secret: true, about: 'Service role key. Bypasses row level security.' },
  ANTHROPIC_API_KEY: { secret: true, about: 'Anthropic key for every AI feature.' },
  ANTHROPIC_MODEL: { secret: false, about: 'Model for every AI feature.' },
  AI_REFUSAL_FALLBACK: { secret: false, about: 'off stops a declined request from re-running on a fallback model.' },
  ANTHROPIC_SORT_MODEL: { secret: false, about: 'Model for sorting uploaded files.' },
  AGENT_DAILY_LIMIT: { secret: false, about: 'Assistant model calls per firm per UTC day.' },
  AI_DAILY_LIMIT: { secret: false, about: 'AI units (one per model call) per firm per UTC day, for every AI feature.' },
  AI_MEMBER_SHARE: { secret: false, about: 'Percent of the firm’s daily AI units one person may use, when the firm has more than one member.' },
  AGENT_MAX_ROUNDS: { secret: false, about: 'Assistant tool rounds per request.' },
  AGENT_FAST_MODEL: { secret: false, about: 'Faster model for the brief and the brainstorm.' },
  DAILY_BRIEF: { secret: false, about: 'off turns off the morning summary at the top of Today’s briefing. On by default.' },
  SEND_ALLOWLIST: { secret: true, about: 'The only addresses and numbers a send may go to.' },
  TRANSPORT: { secret: false, about: 'Which transport the dispatcher uses. Default log.' },
  TRANSPORT_EMAIL: { secret: false, about: 'gmail sends email from the approving counselor’s Gmail.' },
  TRANSPORT_TEXT: { secret: false, about: 'phone hands texts to the approving counselor’s iPhone.' },
  GMAIL_REPLIES: { secret: false, about: 'on lets a counselor turn on showing replies.' },
  TEXT_CONSENT: { secret: false, about: 'required: refuse texts without consent, honour the stop list, hold texts in quiet hours.' },
  ALLOW_LOG_TRANSPORT: { secret: false, about: 'Development only: true lets the log transport count as able to send.' },
  PHONE_WAKE_FAKE: { secret: false, about: 'Local work only: 1 records wake emails instead of sending them.' },
  EARLY_ACCESS_SENDER_USER_ID: { secret: false, about: 'The user id of the founder whose Gmail sends the early access notice.' },
  EARLY_ACCESS_TO: { secret: true, about: 'The founders’ inbox that gets the early access notice. Must be on SEND_ALLOWLIST too.' },
  PUBLIC_APP_URL: { secret: false, about: 'Public origin for links minted at send time.' },
  GOOGLE_CLIENT_ID: { secret: false, about: 'Google OAuth client id.' },
  GOOGLE_CLIENT_SECRET: { secret: true, about: 'Google OAuth client secret.' },
  GOOGLE_TOKEN_KEY: { secret: true, about: 'Encrypts stored Google refresh tokens and signs the sign-in state.' },
  GOOGLE_REDIRECT_URI: { secret: false, about: 'The redirect address registered with Google.' },
  GOOGLE_FAKE: { secret: false, about: 'Local work only: 1 swaps Google for an invented Drive.' },
  GOOGLE_FAKE_STATE: { secret: false, about: 'Local work only: a JSON file that changes the invented Drive.' },
  GOOGLE_SYNC_BATCH: { secret: false, about: 'At most this many files per Drive sync call.' },
  ESSAY_DOCS: { secret: false, about: 'on makes a new essay a Google Doc in the counselor’s own Drive, written through Platinum’s editor. Anything else: essays are kept in Platinum.' },
  MEET_LINKS: { secret: false, about: 'on adds a Google Meet link to a meeting’s event on the counselor’s own Google Calendar.' },
  ZOOM_LINKS: { secret: false, about: 'on lets a counselor connect their own Zoom account. Off by default.' },
  ZOOM_CLIENT_ID: { secret: false, about: 'Zoom OAuth client id.' },
  ZOOM_CLIENT_SECRET: { secret: true, about: 'Zoom OAuth client secret.' },
  ZOOM_TOKEN_KEY: { secret: true, about: 'Encrypts stored Zoom refresh tokens and signs the sign-in state.' },
  ZOOM_REDIRECT_URI: { secret: false, about: 'The redirect address registered with Zoom.' },
  ZOOM_FAKE: { secret: false, about: 'Local work only: 1 swaps Zoom for an invented account.' },
  ZOOM_FAKE_STATE: { secret: false, about: 'Local work only: refused, expired, 500, recording_none, recording_large or recording_scope, to change the invented Zoom.' },
  ZOOM_RECORDINGS: { secret: false, about: 'on lets a counselor have Platinum fetch their own Zoom cloud recordings for transcription. Needs RECORDING=on too. Off by default.' },
  MEET_RECORDINGS: { secret: false, about: 'on shows, on a meeting with a Google Meet link, where its Meet recording is and how to add its audio. Needs RECORDING=on too. Nothing is fetched from Drive. Off by default.' },
  RECORDING: { secret: false, about: 'on lets meetings be recorded and transcribed. Off by default.' },
  GROQ_API_KEY: { secret: true, about: 'Groq key for transcribing meeting audio (Whisper).' },
  GROQ_FAKE: { secret: false, about: 'Local work only: 1 swaps Groq for an invented transcriber.' },
} as const

export type SettingName = keyof typeof SETTINGS

/** Set by the platform or by the dev server, never by hand in .env. */
export const PLATFORM = ['VERCEL', 'VERCEL_ENV', 'VERCEL_GIT_COMMIT_SHA', 'NODE_ENV', 'PLATINUM_DEV_SERVER'] as const
type PlatformName = (typeof PLATFORM)[number]

/** Public browser names the server falls back to. */
const FALLBACK = { SUPABASE_URL: 'VITE_SUPABASE_URL', SUPABASE_ANON_KEY: 'VITE_SUPABASE_ANON_KEY' } as const

/** Read only by a script run by hand (npm run import:colleges), never by a server function. */
export const SCRIPT_ONLY = ['SCORECARD_API_KEY'] as const

/** Every value: trimmed, bounded, no control characters. A value that fails is treated as not set. */
const VALUE = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .max(8192)
      .refine((value) => ![...value].some((c) => { const code = c.charCodeAt(0); return (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127 })),
  )

const warned = new Set<string>()

/** The one read of process.env under api/ and server/. */
function read(name: SettingName | PlatformName | (typeof FALLBACK)[keyof typeof FALLBACK]): string {
  const raw = process.env[name]
  if (raw === undefined) return ''
  const checked = VALUE.safeParse(raw)
  if (checked.success) return checked.data
  if (!warned.has(name)) {
    warned.add(name)
    // The name only. The value may be a secret.
    log.warn('setting is not a valid value and is treated as not set', { setting: name })
  }
  return ''
}

/** A setting's value, trimmed, or '' when it is not set. */
export function setting(name: SettingName): string {
  const value = read(name)
  if (value || !(name in FALLBACK)) return value
  return read(FALLBACK[name as keyof typeof FALLBACK])
}

/** A whole number above zero, or the fallback. The same rule the assistant used before. */
function positive(name: SettingName, fallback: number): number {
  const n = Number(setting(name))
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

/** Answers 503: the server cannot do this without these settings. Names only, never values. */
export class MissingSetting extends Error {
  readonly names: string[]
  constructor(names: string[]) {
    super(`The server is missing a setting: ${names.join(', ')}.`)
    this.names = names
  }
}

/** Throws MissingSetting naming every one of these that is not set. */
export function requireSettings(...names: SettingName[]): void {
  const missing = names.filter((name) => !setting(name))
  if (missing.length) throw new MissingSetting(missing)
}

/** The platform's own settings. */
export const platform = {
  /** On Vercel, or a production build. */
  deployed: () => Boolean(read('VERCEL')) || read('NODE_ENV') === 'production',
  onVercel: () => Boolean(read('VERCEL')),
  /** Running under `npm run dev` (set by vite.config.ts). */
  devServer: () => read('PLATINUM_DEV_SERVER') === '1',
  /** Vercel's production deployment (not a preview deployment). */
  production: () => read('VERCEL_ENV') === 'production',
  /** The deployed commit, seven characters, or '' when the platform did not say. */
  commit: () => (/^[0-9a-f]{7,40}$/i.test(read('VERCEL_GIT_COMMIT_SHA')) ? read('VERCEL_GIT_COMMIT_SHA').slice(0, 7) : ''),
}

/** Every setting the server reads, by what it is for. */
export const env = {
  supabaseUrl: () => setting('SUPABASE_URL'),
  supabaseAnonKey: () => setting('SUPABASE_ANON_KEY'),
  serviceRoleKey: () => setting('SUPABASE_SERVICE_ROLE_KEY'),

  anthropicKey: () => setting('ANTHROPIC_API_KEY'),
  anthropicModel: () => setting('ANTHROPIC_MODEL'),
  sortModel: () => setting('ANTHROPIC_SORT_MODEL'),
  fastModel: () => setting('AGENT_FAST_MODEL'),
  /** True unless AI_REFUSAL_FALLBACK is exactly off. */
  refusalFallback: () => setting('AI_REFUSAL_FALLBACK') !== 'off',
  agentDailyLimit: () => positive('AGENT_DAILY_LIMIT', 200),
  aiDailyLimit: () => positive('AI_DAILY_LIMIT', 600),
  aiMemberShare: () => Math.min(100, positive('AI_MEMBER_SHARE', 60)),
  agentMaxRounds: () => positive('AGENT_MAX_ROUNDS', 8),
  /** True unless DAILY_BRIEF is exactly off: the morning summary on Today. */
  dailyBrief: () => setting('DAILY_BRIEF') !== 'off',

  /** The raw list; server/../shared parseAllowlist reads it. Empty means nothing sends. */
  sendAllowlist: () => setting('SEND_ALLOWLIST'),
  /** The dispatcher's transport name, lower case. Empty means log. */
  transport: () => setting('TRANSPORT').toLowerCase(),
  emailViaGmail: () => setting('TRANSPORT_EMAIL').toLowerCase() === 'gmail',
  textViaPhone: () => setting('TRANSPORT_TEXT').toLowerCase() === 'phone',
  /** Exactly on. */
  gmailReplies: () => setting('GMAIL_REPLIES') === 'on',
  /** Exactly required. Off by default, and then sending is exactly as before. */
  textConsentRequired: () => setting('TEXT_CONSENT').toLowerCase() === 'required',
  /**
   * Development only: the log transport counts as able to send. Never on Vercel's production
   * deployment, where it would mark a message sent that never left: there it is refused, and the
   * name is logged once.
   */
  logTransportAllowed: () => {
    if (setting('ALLOW_LOG_TRANSPORT').toLowerCase() !== 'true') return false
    if (!platform.production()) return true
    if (!warned.has('ALLOW_LOG_TRANSPORT:production')) {
      warned.add('ALLOW_LOG_TRANSPORT:production')
      log.warn('setting is ignored on the production deployment', { setting: 'ALLOW_LOG_TRANSPORT' })
    }
    return false
  },
  phoneWakeFake: () => setting('PHONE_WAKE_FAKE') === '1',
  /** The founder whose Gmail sends the early access notice. Empty: the request is saved and no notice is sent. */
  earlyAccessSenderUserId: () => setting('EARLY_ACCESS_SENDER_USER_ID'),
  /** The one address the early access notice goes to, and only while it is on SEND_ALLOWLIST. Empty: saved, no notice. */
  earlyAccessTo: () => setting('EARLY_ACCESS_TO'),
  /** Without a trailing slash. Empty when not set. */
  publicAppUrl: () => setting('PUBLIC_APP_URL').replace(/\/$/, ''),

  googleClientId: () => setting('GOOGLE_CLIENT_ID'),
  googleClientSecret: () => setting('GOOGLE_CLIENT_SECRET'),
  googleTokenKey: () => setting('GOOGLE_TOKEN_KEY'),
  googleRedirectUri: () => setting('GOOGLE_REDIRECT_URI'),
  googleFake: () => setting('GOOGLE_FAKE') === '1',
  googleFakeState: () => setting('GOOGLE_FAKE_STATE'),
  /** At most this many files per sync call; 50 when not set, and never more than 200. */
  googleSyncBatch: () => {
    const n = Number.parseInt(setting('GOOGLE_SYNC_BATCH'), 10)
    return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 50
  },
  /** Exactly on. Off by default, and then no Meet is ever asked for and the calendar event is written as before. */
  meetLinks: () => setting('MEET_LINKS') === 'on',
  /** Exactly on. Off by default, and then an essay is kept in Platinum and no doc is ever made, read or written. */
  essayDocs: () => setting('ESSAY_DOCS') === 'on',

  /** Exactly on. Off by default, and then every Zoom action is refused and the screen shows nothing. */
  zoomLinks: () => setting('ZOOM_LINKS') === 'on',
  zoomClientId: () => setting('ZOOM_CLIENT_ID'),
  zoomClientSecret: () => setting('ZOOM_CLIENT_SECRET'),
  zoomTokenKey: () => setting('ZOOM_TOKEN_KEY'),
  zoomRedirectUri: () => setting('ZOOM_REDIRECT_URI'),
  zoomFake: () => setting('ZOOM_FAKE') === '1',
  /** `refused`, `expired` or `500`. Empty means the invented Zoom accepts the exchange and rotates on refresh. */
  zoomFakeState: () => setting('ZOOM_FAKE_STATE'),
  /** Exactly on (and RECORDING on as well). Off by default, and then no cloud recording is looked for or fetched. */
  zoomRecordings: () => setting('ZOOM_RECORDINGS') === 'on',

  /** Exactly on (and RECORDING on as well). Off by default, and then no Meet recording guidance is shown. */
  meetRecordings: () => setting('MEET_RECORDINGS') === 'on',

  /** Exactly on. Off by default, and then nothing is recorded, uploaded or transcribed. */
  recording: () => setting('RECORDING') === 'on',
  groqKey: () => setting('GROQ_API_KEY'),
  groqFake: () => setting('GROQ_FAKE') === '1',
}
