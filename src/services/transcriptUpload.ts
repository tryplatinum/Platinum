// "Add a recording or transcript" in the browser: a file chosen or dropped on a
// meeting goes to the private `recordings` bucket through one-time signed URLs
// (/api/documents upload_*), then the server transcribes it (audio) or reads it
// (a transcript file). Pasted notes on "Log a meeting" are also kept as the
// meeting's transcript (transcript_paste).
//
// Audio of at most 24 MB and 15 minutes goes up as it is. A larger or longer
// file (a Meet recording's MP4, a long phone memo) is decoded here with an
// OfflineAudioContext (it renders to memory and never plays), and cut into
// 10-minute 16 kHz mono WAV parts made one at a time. The rules are pure
// functions in shared/uploads.ts.
//
// Nothing is kept on the device. Nothing here logs.

import { RECORDINGS_BUCKET } from '../../shared/transcripts'
import {
  SNIFF_BYTES,
  TRANSCRIPT_FILE_BYTES,
  TRANSCRIPT_FILE_MIME,
  UPLOAD_AUDIO_SECONDS_MAX,
  UPLOAD_LIMITS_TEXT,
  WAV_RATE,
  mixdown,
  partRanges,
  planAudio,
  uploadKind,
  wavBytes,
  type UploadKind,
} from '../../shared/uploads'
import { supabase } from '../lib/supabase'
import { callDocuments, FileFailure } from './files'
import { driveTranscription } from './recorder'
import { refreshTranscripts } from './transcripts'
import { runDrafting } from './transcriptDrafts'

/** A phone decodes only files up to this size: it has far less memory than a computer. */
const PHONE_DECODE_BYTES = 300 * 1024 * 1024

export type UploadStep = { step: 'reading' } | { step: 'preparing' } | { step: 'uploading'; part: number; parts: number } | { step: 'finishing' }

/** What a chosen file is, read from its first bytes, or a sentence saying why it cannot be added. */
export async function readKind(file: File): Promise<UploadKind> {
  if (file.size === 0) throw new FileFailure(`“${file.name}” is empty.`)
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
  const kind = uploadKind(file.name, head)
  if (!kind) throw new FileFailure(`“${file.name}” is not a recording or transcript Platinum can read. ${UPLOAD_LIMITS_TEXT.audio} ${UPLOAD_LIMITS_TEXT.text}`)
  if (kind.kind === 'text' && file.size > TRANSCRIPT_FILE_BYTES) throw new FileFailure(`“${file.name}” is larger than 2 MB.`)
  return kind
}

/** The file's length in seconds from its own header, when the browser can read it. */
function mediaSeconds(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const el = document.createElement('audio')
    el.preload = 'metadata'
    el.muted = true
    const timer: { id?: ReturnType<typeof setTimeout> } = {}
    const done = (seconds: number | undefined) => {
      clearTimeout(timer.id)
      el.onloadedmetadata = null
      el.onerror = null
      el.removeAttribute('src')
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    timer.id = setTimeout(() => done(undefined), 8_000)
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined)
    el.onerror = () => done(undefined)
    el.src = url
  })
}

/** The file decoded in memory: at 16 kHz where the browser can, else at its own rate. */
async function decode(file: File): Promise<AudioBuffer> {
  const bytes = await file.arrayBuffer()
  let context: OfflineAudioContext
  try {
    context = new OfflineAudioContext(1, 1, WAV_RATE)
  } catch {
    context = new OfflineAudioContext(1, 1, 44_100)
  }
  try {
    return await context.decodeAudioData(bytes)
  } catch {
    throw new FileFailure(`The sound in “${file.name}” could not be read in this browser. Save the audio only (on a Mac, QuickTime Player: File › Export As › Audio Only), then add that file.`)
  }
}

interface Part {
  blob: () => Blob
  type: string
  seconds: number
}

/** The parts an audio file goes up as: the file itself, or 10-minute WAV parts made when each is sent. */
async function audioParts(file: File, kind: Extract<UploadKind, { kind: 'audio' }>, onStep: (s: UploadStep) => void): Promise<Part[]> {
  const seconds = await mediaSeconds(file)
  const plan = planAudio({ bytes: file.size, seconds })
  if (plan.plan === 'refuse')
    throw new FileFailure(
      plan.reason === 'too_large'
        ? `“${file.name}” is larger than 1 GB. Save the audio only (QuickTime Player: File › Export As › Audio Only), then add that file.`
        : plan.reason === 'too_long'
          ? `“${file.name}” is longer than 2 hours. Platinum transcribes up to 2 hours from a file.`
          : `“${file.name}” is empty.`,
    )
  if (plan.plan === 'as_is') return [{ blob: () => file, type: kind.mime, seconds: Math.round(seconds ?? 0) }]
  const onPhone = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  if (onPhone && file.size > PHONE_DECODE_BYTES) throw new FileFailure(`“${file.name}” is too large to prepare on a phone. Add it from a computer.`)
  onStep({ step: 'preparing' })
  const audio = await decode(file)
  if (audio.duration > UPLOAD_AUDIO_SECONDS_MAX) throw new FileFailure(`“${file.name}” is longer than 2 hours. Platinum transcribes up to 2 hours from a file.`)
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const total = Math.round(audio.duration * WAV_RATE)
  return partRanges(total).map(({ from, to }) => ({
    seconds: Math.round((to - from) / WAV_RATE),
    type: 'audio/wav',
    blob: () => {
      const mono = mixdown(channels, audio.sampleRate, from, to)
      return new Blob([wavBytes([mono], 0, mono.length) as BlobPart], { type: 'audio/wav' })
    },
  }))
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** One object to the bucket, tried three times. */
async function send(transcriptId: string, part: number, blob: Blob, contentType: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      const ticket = await callDocuments<{ path: string; token: string }>('upload_chunk', { transcriptId, part, size: blob.size })
      const { error } = await supabase.storage.from(RECORDINGS_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType, upsert: true })
      if (error) throw new FileFailure('The upload failed. Check your connection and try again.')
      return
    } catch (error) {
      // A refusal (too large, the firm's space full, the upload ended) is not tried again.
      if (tries >= 3 || (error instanceof FileFailure && error.status >= 400 && error.status < 500)) throw error
      await wait(2_000 * tries)
    }
  }
}

/**
 * Adds a recording or transcript file to a meeting. Answers 'ready' (a
 * transcript file, saved) or 'transcribing' (audio: the server transcribes it,
 * driven from here in the background, with a notice when it is ready). Throws a
 * FileFailure with a sentence fit to show.
 */
export async function addRecordingOrTranscript(input: { file: File; meetingId: string; studentName: string; consentTicked: boolean; onStep?: (s: UploadStep) => void }): Promise<'ready' | 'transcribing'> {
  const onStep = input.onStep ?? (() => undefined)
  onStep({ step: 'reading' })
  const kind = await readKind(input.file)
  const parts = kind.kind === 'audio' ? await audioParts(input.file, kind, onStep) : undefined
  const { transcriptId } = await callDocuments<{ transcriptId: string }>('upload_start', { meetingId: input.meetingId, kind: kind.kind, ...(kind.kind === 'text' ? { consentTicked: input.consentTicked } : {}) })
  // The meeting's card says "Uploading" while the file goes.
  void refreshTranscripts()
  try {
    if (kind.kind === 'text') {
      onStep({ step: 'uploading', part: 1, parts: 1 })
      await send(transcriptId, 0, input.file, TRANSCRIPT_FILE_MIME[kind.file])
      onStep({ step: 'finishing' })
      await callDocuments('upload_finish', { transcriptId, filename: input.file.name.slice(-400) })
      // Ready: its follow-ups are drafted by themselves (transcripts part 2), started from here.
      void refreshTranscripts().then(() => runDrafting(transcriptId))
      return 'ready'
    }
    const list = parts ?? []
    for (let i = 0; i < list.length; i++) {
      onStep({ step: 'uploading', part: i + 1, parts: list.length })
      await send(transcriptId, i, list[i].blob(), list[i].type)
    }
    onStep({ step: 'finishing' })
    await callDocuments('upload_finish', { transcriptId, parts: list.map((p) => ({ seconds: Math.min(900, p.seconds) })) })
  } catch (error) {
    // Whatever arrived is removed; the row is cancelled. A refusal at finish has done this already.
    await callDocuments('rec_cancel', { transcriptId }).catch(() => undefined)
    void refreshTranscripts()
    throw error
  }
  void refreshTranscripts()
  void driveTranscription(transcriptId, input.studentName)
  return 'transcribing'
}

/**
 * Notes pasted on "Log a meeting", kept as the meeting's transcript as well
 * (the server leaves it when the meeting has one already). Best effort: the
 * notes are saved on the meeting either way. Answers the transcript's id when
 * it was kept, so the page can wait on its automatic drafting; `draft` false
 * ("Tasks only") keeps it without queueing drafting.
 */
export async function keepPastedTranscript(meetingId: string, text: string, draft = true): Promise<string | undefined> {
  if (!text.trim()) return undefined
  try {
    const answer = await callDocuments<{ status: string; transcriptId?: string }>('transcript_paste', { meetingId, text, draft })
    await refreshTranscripts()
    return answer.status === 'ready' ? answer.transcriptId : undefined
  } catch {
    return undefined
  }
}
