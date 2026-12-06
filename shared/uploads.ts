// "Add a recording or transcript": the rules both the browser and the server
// apply to an uploaded file. Pure functions, no I/O, so they are checked offline
// (scripts/test-uploads.ts).
//
//   * What a file is, by its first bytes (and its name for a transcript file):
//     audio Groq reads (M4A/MP4, MP3, WAV, WebM, Ogg) or a transcript file
//     (.txt, .vtt, .srt, .docx).
//   * How an audio file goes up: as it is (one part, one Groq request) when it
//     is at most 24 MB and 15 minutes, otherwise decoded in the browser and cut
//     into 10-minute 16 kHz mono WAV parts (19.2 MB each), with no dependency.
//   * The WAV bytes of one part.
//
// Nothing here reads, keeps or logs a file.

/** The largest audio or video file the browser takes: 1 GB. */
export const UPLOAD_AUDIO_BYTES_MAX = 1024 * 1024 * 1024
/** The longest audio file: 2 hours (decoded in memory; see PROGRESS.md, phase 5). */
export const UPLOAD_AUDIO_SECONDS_MAX = 2 * 60 * 60
/** A file at most this large and this long goes up as it is: one Groq request. */
export const AS_IS_BYTES_MAX = 24 * 1024 * 1024
export const AS_IS_SECONDS_MAX = 15 * 60
/** A decoded file is cut into parts of 10 minutes of 16 kHz mono 16-bit WAV. */
export const WAV_RATE = 16_000
export const UPLOAD_PART_SECONDS = 10 * 60
/** At most 12 parts: 2 hours. */
export const UPLOAD_PARTS_MAX = Math.ceil(UPLOAD_AUDIO_SECONDS_MAX / UPLOAD_PART_SECONDS)
/** The largest transcript file: 2 MB. */
export const TRANSCRIPT_FILE_BYTES = 2 * 1024 * 1024
/** Bytes of a file read to tell what it is. */
export const SNIFF_BYTES = 16

/** The limits as a counselor reads them, on the screen. */
export const UPLOAD_LIMITS_TEXT = {
  audio: 'Audio or video: M4A, MP3, WAV, WebM, MP4 or Ogg, up to 1 GB and 2 hours.',
  text: 'Transcript: .txt, .vtt, .srt or .docx, up to 2 MB.',
}

/** What the file picker offers. The first bytes decide; this only narrows the list. */
export const UPLOAD_ACCEPT = '.m4a,.mp3,.wav,.webm,.mp4,.ogg,.oga,.opus,.txt,.vtt,.srt,.docx,audio/*,video/mp4,video/webm'

// ── What a file is ──────────────────────────────────────────────────────────

export const AUDIO_MIME = { webm: 'audio/webm', ogg: 'audio/ogg', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' } as const
export type AudioMime = (typeof AUDIO_MIME)[keyof typeof AUDIO_MIME]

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

export type TranscriptFileKind = 'txt' | 'vtt' | 'srt' | 'docx'

/** The kind of transcript file, by name and first bytes. Undefined when it is none of them. */
export function transcriptFileKind(name: string, bytes: Uint8Array): TranscriptFileKind | undefined {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
  if (ext === 'docx') return zip ? 'docx' : undefined
  if (zip) return undefined
  if (ext === 'vtt' || ext === 'srt' || ext === 'txt') {
    // Text: no NUL byte in the first 8 KB.
    if (bytes.subarray(0, 8192).includes(0)) return undefined
    return ext
  }
  return undefined
}

/** The type a transcript file is stored as in the bucket (one of the bucket's allowed types). */
export const TRANSCRIPT_FILE_MIME: Record<TranscriptFileKind, string> = {
  txt: 'text/plain',
  vtt: 'text/vtt',
  srt: 'application/x-subrip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

export type UploadKind = { kind: 'audio'; mime: AudioMime } | { kind: 'text'; file: TranscriptFileKind }

/** What an uploaded file is, from its name and first bytes (a transcript file's name decides first; audio by bytes alone). */
export function uploadKind(name: string, head: Uint8Array): UploadKind | undefined {
  const file = transcriptFileKind(name, head)
  if (file) return { kind: 'text', file }
  const mime = sniffAudio(head)
  return mime ? { kind: 'audio', mime } : undefined
}

// ── How an audio file goes up ───────────────────────────────────────────────

export type AudioPlan = { plan: 'as_is' } | { plan: 'decode' } | { plan: 'refuse'; reason: 'empty' | 'too_large' | 'too_long' }

/**
 * As it is, decoded into WAV parts, or refused. `seconds` is the length the
 * browser read from the file's own header, when it could.
 */
export function planAudio(input: { bytes: number; seconds: number | undefined }): AudioPlan {
  if (input.bytes <= 0) return { plan: 'refuse', reason: 'empty' }
  if (input.bytes > UPLOAD_AUDIO_BYTES_MAX) return { plan: 'refuse', reason: 'too_large' }
  const s = input.seconds !== undefined && Number.isFinite(input.seconds) && input.seconds > 0 ? input.seconds : undefined
  if (s !== undefined && s > UPLOAD_AUDIO_SECONDS_MAX) return { plan: 'refuse', reason: 'too_long' }
  if (s !== undefined && s <= AS_IS_SECONDS_MAX && input.bytes <= AS_IS_BYTES_MAX) return { plan: 'as_is' }
  return { plan: 'decode' }
}

/** The sample ranges [from, to) of each 10-minute part of a decoded file. */
export function partRanges(samples: number, rate = WAV_RATE): { from: number; to: number }[] {
  const size = UPLOAD_PART_SECONDS * rate
  const out: { from: number; to: number }[] = []
  for (let from = 0; from < samples; from += size) out.push({ from, to: Math.min(samples, from + size) })
  return out
}

/**
 * Output samples [from, to) at `rate`, mono: the channels averaged, read from
 * `sourceRate` by linear interpolation (a browser that decoded at its own rate).
 */
export function mixdown(channels: readonly ArrayLike<number>[], sourceRate: number, from: number, to: number, rate = WAV_RATE): Float32Array {
  const out = new Float32Array(Math.max(0, to - from))
  const n = channels.length || 1
  const step = sourceRate / rate
  const length = channels[0]?.length ?? 0
  for (let i = 0; i < out.length; i++) {
    const at = (from + i) * step
    const a = Math.floor(at)
    if (a >= length) break
    const b = Math.min(length - 1, a + 1)
    const f = at - a
    let sum = 0
    for (const ch of channels) sum += Number(ch[a]) * (1 - f) + Number(ch[b]) * f
    out[i] = sum / n
  }
  return out
}

/** One part as 16-bit mono WAV: the channels averaged, clipped to [-1, 1]. */
export function wavBytes(channels: readonly ArrayLike<number>[], from: number, to: number, rate = WAV_RATE): Uint8Array {
  const count = Math.max(0, to - from)
  const out = new Uint8Array(44 + count * 2)
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + count * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // the fmt chunk's size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true) // bytes a second
  view.setUint16(32, 2, true) // bytes a frame
  view.setUint16(34, 16, true) // bits a sample
  text(36, 'data')
  view.setUint32(40, count * 2, true)
  const n = channels.length || 1
  for (let i = 0; i < count; i++) {
    let sum = 0
    for (const ch of channels) sum += Number(ch[from + i] ?? 0)
    const v = Math.max(-1, Math.min(1, sum / n))
    view.setInt16(44 + i * 2, v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff), true)
  }
  return out
}

/**
 * The browser's memory while a file is decoded, in bytes, estimated: the file
 * itself, the decoded 32-bit float samples at 16 kHz for each channel, and one
 * WAV part. Used to word the limits; see PROGRESS.md, phase 5.
 */
export function decodeMemoryBytes(fileBytes: number, seconds: number, channels = 2): number {
  return fileBytes + seconds * WAV_RATE * 4 * channels + UPLOAD_PART_SECONDS * WAV_RATE * 2 + 44
}

/** The day a file was last changed, YYYY-MM-DD in local time: the day its meeting most likely was. */
export function fileDay(lastModified: number): string | undefined {
  if (!Number.isFinite(lastModified) || lastModified <= 0) return undefined
  const d = new Date(lastModified)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The meetings on `day` a dropped file may be from: the signed-in counselor's
 * own first (those whose counselorId is `me`), then everyone else's, each in
 * time order.
 */
export function meetingsOfDay<M extends { date: string; time: string; counselorId?: string }>(meetings: readonly M[], day: string, me: string | undefined): M[] {
  const mine = (m: M) => (me && m.counselorId === me ? 0 : 1)
  return meetings.filter((m) => m.date === day).sort((a, b) => mine(a) - mine(b) || a.time.localeCompare(b.time))
}
