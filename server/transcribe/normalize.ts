// Every source becomes one standard transcript: text, timed segments, language
// and seconds (shared/transcripts.ts). One function per source; nothing else
// makes a StandardTranscript.
//
//   recorder, upload_audio, zoom_cloud, meet_drive   audio, through Groq (fromAudio)
//   upload_text                                      a .txt, .vtt, .srt or .docx file (fromTranscriptFile)
//   paste                                            notes pasted on the meeting (fromPaste)
//
// All text is cleaned the same way: control characters stripped (a line break
// and a tab are kept), Unicode NFC, and at most TRANSCRIPT_BODY_MAX characters,
// with a closing mark when it was shortened. Nothing here logs.

import { TRANSCRIPT_BODY_MAX, TRANSCRIPT_SECONDS_MAX, standardTranscript, type StandardTranscript, type TranscriptSegment, type TranscriptSource } from '../../shared/transcripts.js'
import { docxFullText } from '../fileText.js'

/** The mark a shortened transcript ends with. */
export const SHORTENED_MARK = '\n[Transcript shortened]'
/** The most segments one transcript keeps (an hour of Whisper is a few hundred). */
export const SEGMENTS_MAX = 20_000
/** The largest transcript file read: 2 MB. */
export const TRANSCRIPT_FILE_BYTES = 2 * 1024 * 1024

export class NormalizeError extends Error {
  readonly code: 'unreadable' | 'too_large'
  constructor(code: 'unreadable' | 'too_large', message: string) {
    super(message)
    this.code = code
  }
}

// ── Cleaning ────────────────────────────────────────────────────────────────

/** Control characters out (line breaks and tabs stay), line endings as \n, NFC. Not capped. */
export function cleanText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- control characters are what this removes
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u2028\u2029\uFEFF]/g, '')
}

/** Cleaned and capped at TRANSCRIPT_BODY_MAX, ending with SHORTENED_MARK when it was cut. */
export function capText(text: string, max = TRANSCRIPT_BODY_MAX): string {
  if (text.length <= max) return text
  let cut = max - SHORTENED_MARK.length
  // Never split a surrogate pair.
  if (/[\uD800-\uDBFF]/.test(text[cut - 1] ?? '')) cut--
  return text.slice(0, cut) + SHORTENED_MARK
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Segments cleaned: times finite, in order, end ≥ start; empty text dropped; text, speaker and count capped. */
function cleanSegments(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  const out: TranscriptSegment[] = []
  for (const s of segments) {
    if (out.length >= SEGMENTS_MAX) break
    const text = cleanText(s.text).replace(/\s+/g, ' ').trim()
    if (!text) continue
    const start = Number.isFinite(s.start) && s.start > 0 ? round2(Math.min(s.start, TRANSCRIPT_SECONDS_MAX)) : 0
    const end = Number.isFinite(s.end) ? round2(Math.min(Math.max(s.end, start), TRANSCRIPT_SECONDS_MAX)) : start
    const speaker = s.speaker ? cleanText(s.speaker).replace(/\s+/g, ' ').trim().slice(0, 200) || null : null
    out.push({ start, end, speaker, text: text.slice(0, 20_000) })
  }
  return out
}

/** Text made from segments: one line each, "Name: " in front when the speaker is known. */
export function textOfSegments(segments: readonly TranscriptSegment[]): string {
  return segments.map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text)).join('\n')
}

function finish(text: string, segments: TranscriptSegment[], language: string | null, seconds: number | null): StandardTranscript {
  const body = capText(cleanText(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
  const lang = language ? cleanText(language).trim().toLowerCase().slice(0, 20) || null : null
  const secs = seconds === null || !Number.isFinite(seconds) ? null : Math.min(TRANSCRIPT_SECONDS_MAX, Math.max(0, Math.round(seconds)))
  // One last check of the shape every caller relies on.
  return standardTranscript.parse({ text: body, segments, language: lang, seconds: secs })
}

const lastEnd = (segments: readonly TranscriptSegment[]): number | null => (segments.length ? Math.max(...segments.map((s) => s.end)) : null)

// ── Audio (recorder, upload_audio, zoom_cloud, meet_drive) ──────────────────

/** What Groq's answers, merged across parts (server/transcribe/groq.ts), come to. */
export interface HeardAudio {
  text: string
  segments: TranscriptSegment[]
  language: string | null
  seconds: number | null
}

/** Audio heard by Groq. The text is the segments, one a line, when there are segments. */
export function fromAudio(heard: HeardAudio): StandardTranscript {
  const segments = cleanSegments(heard.segments)
  const text = segments.length ? textOfSegments(segments) : heard.text
  return finish(text, segments, heard.language, heard.seconds ?? lastEnd(segments))
}

// ── Paste ───────────────────────────────────────────────────────────────────

/** Notes or a transcript pasted on the meeting: text only, no times. */
export function fromPaste(text: string): StandardTranscript {
  return finish(text, [], null, null)
}

// ── Transcript files (upload_text) ──────────────────────────────────────────

export type TranscriptFileKind = 'txt' | 'vtt' | 'srt' | 'docx'

/** A cue time: "01:02:03.450", "02:03,450" or "02:03". Seconds, or undefined. */
function cueSeconds(stamp: string): number | undefined {
  const m = stamp.trim().match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/)
  if (!m) return undefined
  const [, h, min, s, frac] = m
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + (frac ? Number(frac.padEnd(3, '0')) / 1000 : 0)
}

const ARROW = /^\s*(\S+)\s+-->\s+(\S+)/

/** "Name: words" at the start of a line, with a short name. */
const SPEAKER_PREFIX = /^([^:：\n]{1,40})[:：]\s+(.+)$/s

/**
 * WebVTT and SubRip cues as segments. A `<v Name>` voice tag (VTT) or a short
 * "Name:" prefix names the speaker; other tags are dropped. Cues with no times
 * are skipped. SubRip's cue numbers are not text.
 */
export function cuesToSegments(text: string): TranscriptSegment[] {
  const blocks = cleanText(text).split(/\n\s*\n/)
  const out: TranscriptSegment[] = []
  for (const block of blocks) {
    const lines = block.split('\n')
    const at = lines.findIndex((line) => ARROW.test(line))
    if (at < 0) continue
    const [, from, to] = lines[at].match(ARROW)!
    const start = cueSeconds(from)
    const end = cueSeconds(to)
    if (start === undefined || end === undefined) continue
    let speaker: string | null = null
    let words = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, (_, name: string) => {
        speaker ??= name.trim()
        return ''
      })
      .replace(/<[^>]*>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim()
    if (!speaker) {
      const named = words.match(SPEAKER_PREFIX)
      if (named) {
        speaker = named[1].trim()
        words = named[2].trim()
      }
    }
    if (words) out.push({ start, end, speaker, text: words })
  }
  return out
}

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

/** A .txt, .vtt, .srt or .docx transcript file. Times kept from VTT and SRT. */
export function fromTranscriptFile(name: string, bytes: Uint8Array): StandardTranscript {
  if (bytes.byteLength > TRANSCRIPT_FILE_BYTES) throw new NormalizeError('too_large', 'That transcript file is larger than 2 MB.')
  const kind = transcriptFileKind(name, bytes)
  if (!kind) throw new NormalizeError('unreadable', 'Use a .txt, .vtt, .srt or .docx transcript file.')
  if (kind === 'docx') {
    const text = docxFullText(bytes)
    if (!text) throw new NormalizeError('unreadable', 'That Word file could not be read.')
    return finish(text, [], null, null)
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  if (kind === 'txt') return finish(text, [], null, null)
  const segments = cleanSegments(cuesToSegments(text))
  if (segments.length === 0) throw new NormalizeError('unreadable', `That .${kind} file has no captions with times.`)
  return finish(textOfSegments(segments), segments, null, lastEnd(segments))
}

/** Which function each source goes through. */
export const NORMALIZE_BY_SOURCE: Record<TranscriptSource, 'audio' | 'file' | 'paste'> = {
  recorder: 'audio',
  upload_audio: 'audio',
  zoom_cloud: 'audio',
  meet_drive: 'audio',
  upload_text: 'file',
  paste: 'paste',
}
