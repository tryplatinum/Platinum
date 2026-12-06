// Speech to text through Groq's Whisper (whisper-large-v3-turbo), server only.
//
//   transcribe(parts, { prompt, languageHint }) -> { text, segments, language, seconds }
//
// Each part is one request of at most GROQ_REQUEST_BYTES (24 MB, under Groq's
// 25 MB) and about 10 minutes: a larger part is refused as too_large, never
// cut here (the server has no ffmpeg; docs/transcripts/PLAN.md, decision 1).
// Parts are sent one after another, and part k's segment times are moved on by
// the seconds of parts 0…k-1: the seconds the browser measured when it gave
// them, else Groq's own duration, else the last segment's end.
//
// Each request: response_format verbose_json (segments with times),
// temperature 0, GROQ_CALL_MS from server/timeouts.ts. A 429 or a 5xx is tried
// twice more; a 429 waits what retry-after says when that fits in
// MAX_RETRY_WAIT_MS, and otherwise ends as `rate_limited` with the wait, so the
// caller keeps the work for later rather than failing it. A call that timed out
// is not tried again (no time is left in the route).
//
// GROQ_FAKE=1 swaps Groq for the invented transcriber in fake.ts, under `npm
// run dev` and in offline checks only. Nothing here logs audio, a prompt, a
// transcript or a file name.

import { z } from 'zod'
import type { TranscriptSegment } from '../../shared/transcripts.js'
import { MissingSetting, env, platform } from '../env.js'
import { log } from '../log.js'
import { GROQ_CALL_MS, timedFetch } from '../timeouts.js'
import { fakeGroqFetch } from './fake.js'
import { fromAudio } from './normalize.js'
import type { StandardTranscript } from '../../shared/transcripts.js'

export const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
export const GROQ_MODEL = 'whisper-large-v3-turbo'
/** One request's audio, at most: under Groq's 25 MB attachment limit. */
export const GROQ_REQUEST_BYTES = 24 * 1024 * 1024
/** Waits before the second and third try, when Groq gives no retry-after. */
export const GROQ_RETRY_DELAYS_MS = [1_000, 3_000] as const
/** A retry-after longer than this is not waited for inside the request: the work is kept for later. */
export const MAX_RETRY_WAIT_MS = 5_000

export type TranscribeErrorCode = 'too_large' | 'no_audio' | 'rate_limited' | 'groq_failed' | 'timeout'

export class TranscribeError extends Error {
  readonly code: TranscribeErrorCode
  /** For rate_limited: how long Groq asked to wait, in seconds, when it said. */
  readonly retryAfter?: number
  constructor(code: TranscribeErrorCode, message: string, retryAfter?: number) {
    super(message)
    this.code = code
    this.retryAfter = retryAfter
  }
}

/** One part of a meeting's audio, sent as one request. */
export interface AudioPart {
  bytes: Uint8Array
  /** The audio's type, from its first bytes (sniffAudio). */
  mime: AudioMime
  /** How long it is, as the browser measured it. Used to move the next part's times on. */
  seconds?: number | null
}

export interface TranscribeOptions {
  /** The meeting's prompt (prompt.ts). */
  prompt?: string
  /** ISO-639-1. Left out for a meeting in more than one language: a wrong hint translates. */
  languageHint?: string
  /** For the checks: stands in for fetch and for waiting. */
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

// ── The audio's type ────────────────────────────────────────────────────────

export const AUDIO_MIME = { webm: 'audio/webm', ogg: 'audio/ogg', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' } as const
export type AudioMime = (typeof AUDIO_MIME)[keyof typeof AUDIO_MIME]
const EXTENSION: Record<AudioMime, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }

/** The audio's type by its first bytes, or undefined when it is not audio Groq reads. MP4 video counts (Groq reads its sound). */
export function sniffAudio(bytes: Uint8Array): AudioMime | undefined {
  const at = (i: number, ...want: number[]) => want.every((b, j) => bytes[i + j] === b)
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return AUDIO_MIME.webm
  if (at(0, 0x4f, 0x67, 0x67, 0x53)) return AUDIO_MIME.ogg
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return AUDIO_MIME.mp4
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x41, 0x56, 0x45)) return AUDIO_MIME.wav
  if (at(0, 0x49, 0x44, 0x33)) return AUDIO_MIME.mp3
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return AUDIO_MIME.mp3
  return undefined
}

// ── Groq's answer ───────────────────────────────────────────────────────────

const groqAnswer = z.looseObject({
  text: z.string(),
  language: z.string().nullish(),
  duration: z.number().nonnegative().nullish(),
  segments: z.array(z.looseObject({ start: z.number(), end: z.number(), text: z.string() })).nullish(),
})

/** Whisper names a language in words ("english", "chinese"); the transcript keeps a short code. */
const LANGUAGE_CODES: Record<string, string> = { english: 'en', chinese: 'zh', mandarin: 'zh', cantonese: 'yue', japanese: 'ja', korean: 'ko', spanish: 'es' }
export function languageCode(language: string | null | undefined): string | null {
  if (!language) return null
  const lower = language.trim().toLowerCase()
  if (LANGUAGE_CODES[lower]) return LANGUAGE_CODES[lower]
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(lower) ? lower : null
}

// ── The fake switch ─────────────────────────────────────────────────────────

/**
 * True when the invented transcriber stands in. Throws when GROQ_FAKE=1 is set
 * anywhere it must not be: on Vercel, in a production build, or outside the
 * dev server. A deployment with that setting transcribes nothing.
 */
export function groqFakeMode(): boolean {
  if (!env.groqFake()) return false
  if (platform.deployed() || !platform.devServer()) {
    throw new Error('GROQ_FAKE=1 is only for `npm run dev`. Remove it from this environment.')
  }
  return true
}

/** Whether audio can be transcribed on this server at all. The switch is separate (env.recording). */
export const groqConfigured = () => groqFakeMode() || Boolean(env.groqKey())

// ── One request ─────────────────────────────────────────────────────────────

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const timedOut = (error: unknown) => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')

function retryAfterSeconds(res: Response): number | undefined {
  const value = res.headers.get('retry-after')
  if (!value) return undefined
  const n = Number(value)
  if (Number.isFinite(n) && n >= 0) return n
  const at = Date.parse(value)
  return Number.isNaN(at) ? undefined : Math.max(0, (at - Date.now()) / 1000)
}

async function requestOnce(part: AudioPart, index: number, options: TranscribeOptions, send: typeof fetch): Promise<z.infer<typeof groqAnswer>> {
  const sleep = options.sleep ?? wait
  for (let attempt = 0; ; attempt++) {
    const form = new FormData()
    form.append('file', new Blob([part.bytes as BlobPart], { type: part.mime }), `part-${index}.${EXTENSION[part.mime]}`)
    form.append('model', GROQ_MODEL)
    form.append('response_format', 'verbose_json')
    form.append('timestamp_granularities[]', 'segment')
    form.append('temperature', '0')
    if (options.prompt) form.append('prompt', options.prompt)
    if (options.languageHint) form.append('language', options.languageHint)

    let res: Response
    try {
      res = await send(GROQ_URL, { method: 'POST', headers: { authorization: `Bearer ${env.groqKey()}` }, body: form })
    } catch (error) {
      if (timedOut(error)) throw new TranscribeError('timeout', 'Transcription took too long.')
      if (attempt >= GROQ_RETRY_DELAYS_MS.length) throw new TranscribeError('groq_failed', 'Transcription could not be reached.')
      await sleep(GROQ_RETRY_DELAYS_MS[attempt])
      continue
    }
    if (res.ok) {
      const parsed = groqAnswer.safeParse(await res.json().catch(() => undefined))
      if (!parsed.success) throw new TranscribeError('groq_failed', 'Transcription answered in a way that could not be read.')
      return parsed.data
    }
    // The body may quote the request: never read into a log.
    await res.body?.cancel().catch(() => undefined)
    const retryable = res.status === 429 || res.status >= 500
    if (res.status === 413) throw new TranscribeError('too_large', 'That audio is too large to transcribe in one piece.')
    if (!retryable) {
      log.warn('transcription refused', { status: res.status, attempt })
      throw new TranscribeError('groq_failed', 'Transcription refused this audio.')
    }
    const after = res.status === 429 ? retryAfterSeconds(res) : undefined
    const delay = after === undefined ? GROQ_RETRY_DELAYS_MS[attempt] : after * 1000
    log.warn('transcription will be tried again', { status: res.status, attempt })
    if (attempt >= GROQ_RETRY_DELAYS_MS.length || delay > MAX_RETRY_WAIT_MS) {
      if (res.status === 429) throw new TranscribeError('rate_limited', 'Transcription is busy. It will be tried again.', after)
      throw new TranscribeError('groq_failed', 'Transcription failed.')
    }
    await sleep(delay)
  }
}

// ── Parts, merged ───────────────────────────────────────────────────────────

/**
 * The parts transcribed in order and merged into one standard transcript.
 * `offset` moves the first part's times on (a part after earlier ones that were
 * transcribed in an earlier call).
 */
export async function transcribe(parts: AudioPart | readonly AudioPart[], options: TranscribeOptions = {}, offset = 0): Promise<StandardTranscript & { partSeconds: number[] }> {
  const list = Array.isArray(parts) ? (parts as readonly AudioPart[]) : [parts as AudioPart]
  if (list.length === 0) throw new TranscribeError('no_audio', 'There is no audio to transcribe.')
  for (const part of list) {
    if (part.bytes.byteLength === 0) throw new TranscribeError('no_audio', 'There is no audio to transcribe.')
    if (part.bytes.byteLength > GROQ_REQUEST_BYTES) throw new TranscribeError('too_large', 'That audio is larger than 24 MB.')
  }
  const fake = groqFakeMode()
  if (!fake && !env.groqKey()) throw new MissingSetting(['GROQ_API_KEY'])
  // Every request has the time limit; a POST is sent once by timedFetch, and retried only here.
  const send = timedFetch(GROQ_CALL_MS, options.fetch ?? (fake ? fakeGroqFetch : undefined))

  const segments: TranscriptSegment[] = []
  const texts: string[] = []
  const partSeconds: number[] = []
  const languages = new Map<string, number>()
  let at = offset
  for (const [index, part] of list.entries()) {
    const answer = await requestOnce(part, index, options, send)
    const own = (answer.segments ?? []).map((s) => ({ start: s.start + at, end: s.end + at, speaker: null, text: s.text }))
    segments.push(...own)
    texts.push(answer.text.trim())
    const code = languageCode(answer.language)
    if (code) languages.set(code, (languages.get(code) ?? 0) + (answer.duration ?? 1))
    const lastEnd = answer.segments?.length ? Math.max(...answer.segments.map((s) => s.end)) : 0
    const seconds = part.seconds && part.seconds > 0 ? part.seconds : (answer.duration ?? lastEnd)
    partSeconds.push(seconds)
    at += seconds
  }
  // The language heard longest.
  const language = [...languages.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  const standard = fromAudio({ text: texts.filter(Boolean).join('\n'), segments, language, seconds: at })
  return { ...standard, partSeconds }
}
