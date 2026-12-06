// An invented Groq, for local work only (GROQ_FAKE=1 under `npm run dev`) and
// the offline checks. It answers a transcription request the way Groq's
// verbose_json does, with invented words and times worked out from the size of
// the audio (about 4,000 bytes a second, Opus at 32 kbps). It sends nothing
// anywhere and keeps nothing.

const BYTES_PER_SECOND = 4_000

/** The words the invented transcriber hears, by part. Invented, like every person in the product. */
export const FAKE_LINES = ['Thanks for coming in today. Let us look at the essay timeline.', 'The draft for the supplemental essay is due next Friday.'] as const

export const fakeGroqFetch: typeof fetch = async (_input, init) => {
  const form = init?.body
  if (!(form instanceof FormData)) return new Response(JSON.stringify({ error: { message: 'expected a form' } }), { status: 400 })
  const file = form.get('file')
  if (!(file instanceof Blob) || file.size === 0) return new Response(JSON.stringify({ error: { message: 'no file' } }), { status: 400 })
  const duration = Math.max(2, Math.round((file.size / BYTES_PER_SECOND) * 100) / 100)
  const half = Math.round((duration / 2) * 100) / 100
  const segments = [
    { id: 0, seek: 0, start: 0, end: half, text: ` ${FAKE_LINES[0]}` },
    { id: 1, seek: 0, start: half, end: duration, text: ` ${FAKE_LINES[1]}` },
  ]
  const body = { task: 'transcribe', language: 'english', duration, text: segments.map((s) => s.text).join(''), segments, x_groq: { id: 'req_fake' } }
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}
