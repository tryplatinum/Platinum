// The preview's stand-in for stored files and for Google Drive. PREVIEW ONLY:
// preview.tsx imports this, and nothing under src/, api/, server/ or shared/ may
// (scripts/test-notes.ts checks). Everything is held in memory: no file leaves
// the page, no bucket is written to, and Google is never called.
//
// It answers what the files screens call:
//   * /api/documents: start, finish, suggest, file, file_link, move, library, give_copy, rename, open, delete, settle;
//   * the upload itself, which the app sends to storage with XMLHttpRequest;
//   * /api/google: status, picker, import, drive_check, drive_update, drive_pdf, folders, sync, link, unlink, import_removed;
//   * Google's Picker, as a small window listing three invented Drive files.
//
// Switches (in the preview's address):
//   google=none|off|connected|reconnect   no Google on the server, not connected, connected (the default), needs reconnecting
//   picker=fail                           Google's Picker fails to load
//   zoom=on|reconnect|off|fail            Zoom under Settings → Connectors: connectable, needing a reconnect, hidden (the default),
//                                         or connectable with every meeting call failing (fail)
//   meet=on|pending|fail                  the server has MEET_LINKS=on and the Calendar is connected: a Meet link is made
//                                         about two seconds after the event (on), only on the browser's second look (pending),
//                                         or never, as with Meet turned off (fail). The link is the invented calendar's own.
// The Picker also needs VITE_GOOGLE_PICKER_KEY, as the real one does: start the
// preview with `VITE_GOOGLE_PICKER_KEY=preview npx vite` to drive an import.
// Without it nothing that opens the Picker is offered.
//
// A file named with "broken" in it fails to upload, so Retry can be seen.

import { MIME, tinyPdf } from './shared/files'
import type { GoogleStatus, LinkedFolder } from './shared/google'
import type { ZoomStatus } from './shared/zoom'
import { useStore } from './src/store/store'
import type { DocumentType, StudentDocument } from './src/types'

type Row = Record<string, unknown>

const params = new URLSearchParams(location.search)
const GOOGLE = params.get('google') ?? 'connected'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (data: unknown) => json({ ok: true, data })
const refuse = (message: string, status = 400, code = 'failed') => json({ ok: false, code, message }, status)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const now = () => new Date().toISOString()
const today = () => now().slice(0, 10)
const data = () => useStore.getState().data
const find = (id: unknown) => data().documents.find((d) => d.id === id)
const folderNamed = (name: string) => data().documentTypes.find((f) => f.name === name)

/** The database row for a document: the reverse of documentFrom in shared/caseload.ts. */
function toRow(d: StudentDocument): Row {
  const n = <T,>(value: T | undefined) => value ?? null
  return {
    id: d.id, firm_id: 'f', student_id: d.studentId || null, name: d.name, kind: d.kind, category: d.category, added_on: d.addedOn, added_by: d.addedBy, url: n(d.url), task_id: n(d.taskId), note: n(d.note),
    essay_group: n(d.essayGroup), target: n(d.target), topic: n(d.topic), essay_prompt: n(d.essayPrompt), word_limit: n(d.wordLimit), status: n(d.status), drafts: n(d.drafts), feedback: n(d.feedback),
    type_id: n(d.typeId), title: n(d.title), original_filename: n(d.originalFilename), storage_path: n(d.storagePath), size_bytes: n(d.sizeBytes), mime_type: n(d.mimeType), content_hash: n(d.contentHash),
    college_id: n(d.collegeId), school_year: n(d.schoolYear), uploaded_by_kind: n(d.uploadedByKind), uploaded_by_user: n(d.uploadedByUser), student_link_id: n(d.studentLinkId), source: n(d.source),
    drive_file_id: n(d.driveFileId), drive_url: n(d.driveUrl), drive_modified_at: n(d.driveModifiedAt), file_status: n(d.fileStatus), sorted_by: n(d.sortedBy), needs_check: Boolean(d.needsCheck),
    ai_suggestion: n(d.aiSuggestion), opened_at: n(d.openedAt), shared_with_student: Boolean(d.sharedWithStudent), google_doc_owner: n(d.googleDocOwner), library: n(d.library),
    drive_state: n(d.driveState), drive_checked_at: n(d.driveCheckedAt),
  }
}

// ── The bytes ───────────────────────────────────────────────────────────────

/** What was really uploaded in this session, by storage path. */
const uploaded = new Map<string, Blob>()

/** A built-in picture, drawn here: a sheet of paper with the file's title on it. */
function picture(title: string): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1200
  const c = canvas.getContext('2d')!
  c.fillStyle = '#eef1f6'
  c.fillRect(0, 0, 900, 1200)
  c.fillStyle = '#ffffff'
  c.fillRect(60, 60, 780, 1080)
  c.fillStyle = '#1b2a44'
  c.font = '600 36px sans-serif'
  c.fillText(title.slice(0, 36), 110, 170)
  c.font = '24px sans-serif'
  c.fillStyle = '#5a6577'
  c.fillText('Invented sample file. Not a real document.', 110, 220)
  c.fillStyle = '#d8dee8'
  for (let y = 300; y < 1040; y += 46) c.fillRect(110, y, 480 + ((y * 7) % 200), 14)
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'))
}

async function bytesOf(doc: StudentDocument): Promise<Blob> {
  const real = uploaded.get(doc.storagePath ?? '')
  if (real) return real
  const title = doc.title ?? doc.name
  if (doc.mimeType === MIME.jpeg || doc.mimeType === MIME.png) return picture(title)
  const student = data().students.find((s) => s.id === doc.studentId)
  const pdf = tinyPdf(title, [student ? `Student: ${student.firstName} ${student.lastName}` : 'No student yet', `File: ${doc.originalFilename ?? doc.name}`, '', 'Invented sample file. Not a real document.'])
  return new Blob([pdf.buffer as ArrayBuffer], { type: MIME.pdf })
}

async function hashOf(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ── What a suggestion looks like here: a guess from the filename ────────────

const GUESSES: [RegExp, string, string][] = [
  [/transcript|grade|report.?card/i, 'Transcripts and grades', 'The filename says it is a transcript or a grade report.'],
  [/sat|act|score|toefl|\bap\b/i, 'Test scores', 'The filename says it is a score report.'],
  [/resume|activit|certificate|award|portfolio/i, 'Activities and resume', 'The filename says it is about activities or an award.'],
  [/essay|statement|writing|draft/i, 'Essays and writing', 'The filename says it is a piece of writing.'],
  [/rec|brag/i, 'Recommendations', 'The filename says it is about a recommendation.'],
  [/application|confirm|waiver/i, 'Applications', 'The filename says it is part of an application.'],
  [/tax|fafsa|aid|budget|w-?2/i, 'Financial aid', 'The filename says it is about family finances.'],
  [/passport|visa|id\b/i, 'Identity and visa', 'The filename says it is an identity document.'],
]

function suggestionFor(doc: StudentDocument): StudentDocument['aiSuggestion'] {
  const name = doc.originalFilename ?? doc.name
  const guess = GUESSES.find(([pattern]) => pattern.test(name))
  const folder = folderNamed(guess?.[1] ?? 'Other')
  if (!folder) return undefined
  const title = name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  const others = ['Test scores', 'Applications'].map((n) => folderNamed(n)?.id).filter((id): id is string => Boolean(id) && id !== folder.id)
  return { typeId: folder.id, title, reason: guess?.[2] ?? 'Nothing in the filename says what it is, so it would go under Other.', alternatives: others, sure: Boolean(guess), model: 'preview', at: now() }
}

// ── /api/documents ──────────────────────────────────────────────────────────

async function documents(body: Row): Promise<Response> {
  const doc = find(body.documentId)
  switch (body.action) {
    case 'start': {
      const filename = String(body.filename)
      const id = crypto.randomUUID()
      const studentId = typeof body.studentId === 'string' ? body.studentId : ''
      const made: StudentDocument = {
        id, studentId, name: filename, kind: 'other', category: 'other', addedOn: today(), addedBy: 'counselor', title: filename.replace(/\.[a-z0-9]+$/i, ''), originalFilename: filename,
        storagePath: `f/${studentId || '_'}/${id}/${filename}`, sizeBytes: Number(body.size), mimeType: String(body.type), uploadedByKind: 'counselor', uploadedByUser: 'u', source: 'upload', fileStatus: 'uploading',
      }
      return ok(toRow(made))
    }
    case 'finish': {
      if (!doc) return refuse('That file is no longer there.', 404)
      const blob = uploaded.get(doc.storagePath ?? '')
      return ok(toRow({ ...doc, fileStatus: 'sorting', contentHash: blob ? await hashOf(blob) : undefined }))
    }
    case 'suggest': {
      await wait(1400)
      const current = find(body.documentId)
      if (!current) return refuse('That file is no longer there.', 404)
      return ok(toRow({ ...current, fileStatus: 'suggested', aiSuggestion: data().firm.sortFilesAutomatically ? suggestionFor(current) : undefined }))
    }
    case 'file': {
      if (!doc) return refuse('That file is no longer there.', 404)
      const folder = data().documentTypes.find((f: DocumentType) => f.id === body.typeId)
      if (!folder) return refuse('That folder is no longer there.')
      const library = body.library === 'mine' || body.library === 'firm' ? body.library : undefined
      const studentId = library ? '' : typeof body.studentId === 'string' && body.studentId ? body.studentId : doc.studentId
      if (!studentId && !library) return refuse('Choose a student first.')
      const account = useStore.getState().account
      const hidden = folder.sensitivity !== 'standard' && !(account.status === 'ready' && account.role === 'owner')
      const filed: StudentDocument = { ...doc, studentId, library, typeId: folder.id, title: String(body.title), fileStatus: 'filed', sortedBy: 'person', needsCheck: undefined }
      return ok({ document: hidden ? null : toRow(filed), hidden, folderName: folder.name })
    }
    case 'file_link': {
      // A Google Doc, Sheet or Slides file kept in Drive, filed: a student's folder, or a library's.
      if (!doc) return refuse('That document is no longer there.', 404)
      const folder = data().documentTypes.find((f: DocumentType) => f.id === body.typeId)
      if (!folder) return refuse('That folder is no longer there.')
      const library = body.library === 'mine' || body.library === 'firm' ? body.library : undefined
      const studentId = library ? '' : typeof body.studentId === 'string' && body.studentId ? body.studentId : doc.studentId
      if (!studentId && !library) return refuse('Choose a student first.')
      if ((folder.scope === 'library') !== Boolean(library)) return refuse('That folder is not for this kind of document.')
      return ok({ document: toRow({ ...doc, studentId, library, typeId: folder.id, title: String(body.title), fileStatus: 'filed', sortedBy: 'person', needsCheck: undefined }), hidden: false, folderName: folder.name })
    }
    case 'move': {
      // move_document: any filed row, to a folder of the same kind. A stored file not yet filed is refused.
      if (!doc) return refuse('That document is no longer there.', 404)
      const folder = data().documentTypes.find((f: DocumentType) => f.id === body.typeId)
      if (!folder) return refuse('That folder is no longer there.')
      if (doc.storagePath && doc.fileStatus !== 'filed') return refuse('File it first.')
      if ((folder.scope === 'library') !== Boolean(doc.library)) return refuse('That folder is not for this kind of document.')
      if (folder.archivedAt && folder.id !== doc.typeId) return refuse(`“${folder.name}” is archived and takes no new files.`)
      const account = useStore.getState().account
      const hidden = folder.sensitivity !== 'standard' && !(account.status === 'ready' && account.role === 'owner')
      const moved = { ...doc, typeId: folder.id, ...(folder.sensitivity !== 'standard' ? { sharedWithStudent: undefined } : {}) }
      return ok({ document: hidden ? null : toRow(moved), hidden, folderName: folder.name })
    }
    case 'give_copy': {
      // A My files or Firm files document becomes a new one of a student's, filed.
      if (!doc) return refuse('That document is no longer there.', 404)
      const folder = data().documentTypes.find((f: DocumentType) => f.id === body.typeId)
      const studentId = String(body.studentId ?? '')
      if (!folder || !studentId) return refuse('Choose a student and a folder.')
      const id = crypto.randomUUID()
      const copy: StudentDocument = { ...doc, id, studentId, library: undefined, typeId: folder.id, fileStatus: doc.storagePath || doc.driveFileId ? 'filed' : undefined, addedOn: today(), openedAt: undefined, uploadedByUser: 'u', ...(doc.storagePath ? { storagePath: `f/${studentId}/${id}/${doc.originalFilename ?? doc.name}` } : {}) }
      const blob = doc.storagePath ? uploaded.get(doc.storagePath) : undefined
      if (blob && copy.storagePath) uploaded.set(copy.storagePath, blob)
      return ok({ document: toRow(copy), hidden: false, folderName: folder.name })
    }
    case 'library': {
      if (!doc) return refuse('That document is no longer there.', 404)
      return ok(toRow({ ...doc, library: body.library === 'mine' ? 'mine' : 'firm' }))
    }
    case 'rename':
      if (!doc) return refuse('That file is no longer there.', 404)
      return ok(toRow({ ...doc, title: String(body.title) }))
    case 'open': {
      if (!doc) return refuse('That file is no longer there.', 404)
      const blob = await bytesOf(doc)
      // A download must not replace the page: a type the browser cannot show is saved instead.
      const url = URL.createObjectURL(body.mode === 'download' ? new Blob([blob], { type: 'application/octet-stream' }) : blob)
      return ok({ url, document: toRow({ ...doc, openedAt: doc.openedAt ?? now() }) })
    }
    case 'delete':
      return ok(null)
    case 'settle': {
      // A student's upload the AI was sorting: filed here after a few seconds, for a person to check.
      const ids = Array.isArray(body.ids) ? (body.ids as string[]) : []
      const other = folderNamed('Other')
      const settled = ids.flatMap((id) => {
        const d = find(id)
        if (!d || d.fileStatus !== 'sorting' || d.uploadedByKind !== 'student_link' || !other) return []
        return [toRow({ ...d, fileStatus: 'filed', typeId: other.id, sortedBy: 'auto', needsCheck: true, aiSuggestion: { typeId: other.id, title: d.title ?? d.name, reason: 'The preview files a student’s upload under Other for you to check.', alternatives: [], sure: false, model: 'preview', at: now() } })]
      })
      return ok({ documents: settled, missing: [] })
    }
    default:
      return refuse('The preview has no stand-in for that.')
  }
}

// ── The upload itself ───────────────────────────────────────────────────────
// The app sends a file's bytes to storage with XMLHttpRequest, to show progress.
// Here the request goes nowhere: progress is counted out and the bytes are kept in memory.

class PreviewUpload {
  upload: { onprogress: ((event: { loaded: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  status = 0
  responseText = ''
  private method = 'GET'
  private url = ''
  private headers: Record<string, string> = {}
  private answer: Record<string, string> = {}
  open(method: string, url: string): void {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string): void {
    this.headers[name.toLowerCase()] = value
  }
  getResponseHeader(name: string): string | null {
    return this.answer[name.toLowerCase()] ?? null
  }
  send(body: Blob | null): void {
    void (async () => {
      const size = body?.size ?? 0
      for (let step = 1; step <= 5 && body; step++) {
        await wait(220)
        this.upload.onprogress?.({ loaded: (size * step) / 5 })
      }
      if (/broken/i.test(decodeURIComponent(this.url))) {
        this.status = 500
        this.responseText = '{}'
      } else if (this.url.endsWith('/upload/resumable')) {
        this.status = 201
        this.answer.location = `${this.url}/${crypto.randomUUID()}`
      } else if (this.method === 'PATCH') {
        this.status = 204
        this.answer['upload-offset'] = String(Number(this.headers['upload-offset'] ?? 0) + size)
      } else {
        this.status = 200
        this.responseText = '{}'
        const path = decodeURIComponent(this.url.split('/object/documents/')[1] ?? '')
        if (path && body) uploaded.set(path, body.slice(0, size, this.headers['content-type']))
      }
      this.onload?.()
    })()
  }
}

// ── /api/google ─────────────────────────────────────────────────────────────

/** `replies=off`: the server allows replies and the counselor has not turned them on. `replies=on`: they are on. Anything else: no such feature, as before. */
const REPLIES = GOOGLE === 'connected' ? params.get('replies') : null
const MEET = GOOGLE === 'connected' ? params.get('meet') : null
const STATUS: GoogleStatus = {
  available: GOOGLE !== 'none',
  connected: GOOGLE === 'connected' || GOOGLE === 'reconnect',
  address: GOOGLE === 'connected' || GOOGLE === 'reconnect' ? 'sarah@alderandvine.example' : undefined,
  drive: GOOGLE === 'connected' || GOOGLE === 'reconnect',
  gmail: REPLIES === 'on' || REPLIES === 'off',
  calendar: Boolean(MEET),
  meetLinks: Boolean(MEET),
  repliesAvailable: REPLIES === 'on' || REPLIES === 'off',
  replies: REPLIES === 'on',
  ...(REPLIES === 'on' ? { repliesCheckedAt: new Date(Date.now() - 40_000).toISOString() } : {}),
  driveReconnect: false,
  reconnect: GOOGLE === 'reconnect',
}

/** The three invented files, and the one folder, the stand-in Picker offers. */
const DRIVE_FILES = [
  { id: 'preview-pick-1', name: 'Counselor letter draft', mimeType: 'application/vnd.google-apps.document' },
  { id: 'preview-pick-2', name: 'ap-scores-may.pdf', mimeType: MIME.pdf },
  { id: 'preview-pick-3', name: 'award-photo.jpg', mimeType: MIME.jpeg },
]
const DRIVE_FOLDER = { id: 'preview-folder-1', name: 'College documents (shared with Sarah)', mimeType: 'application/vnd.google-apps.folder' }

const linked = new Map<string, LinkedFolder>()
let seededFolders = false
function seedFolders(): void {
  if (seededFolders) return
  seededFolders = true
  const kevin = data().students.find((s) => s.firstName === 'Kevin')
  if (!kevin) return
  const gone = data().documents.find((d) => d.studentId === kevin.id && d.driveFileId)?.driveFileId
  linked.set('preview-linked-1', {
    id: '00000000-0000-4000-8000-000000000001', studentId: kevin.id, name: 'Kevin Zhang, college documents', url: 'https://drive.google.com/drive/folders/preview-linked-1',
    status: GOOGLE === 'reconnect' ? 'reconnect' : 'idle', lastSyncedAt: new Date(Date.now() - 5 * 60_000).toISOString(), done: 0, total: 0,
    skipped: [{ name: 'budget.numbers', reason: 'This kind of file cannot be stored.' }], skippedCount: 1, missingFileIds: gone ? [gone] : [], removedHere: 1, mine: true,
  })
}
const folderById = (id: unknown) => [...linked.values()].find((f) => f.id === id)

// ── The calendar, with `meet=` ──────────────────────────────────────────────
// Answers calendar_put as server/google/calendar.ts does against the invented
// calendar: a new event for a firm that meets on Google Meet (or "Create Meet
// link") gets the invented Meet link. Nothing is stored past the page.

let firmMeets: () => string = () => 'none'
/** preview.tsx says how the firm meets, which the server would read from the firm. */
export function previewFirmMeets(read: () => string): void {
  firmMeets = read
}
const PREVIEW_MEET = 'https://meet.google.com/aaa-bbbb-ccc'
const previewEvents = new Map<string, { conference?: 'pending' | 'success' | 'failure'; looks: number }>()

async function putPreviewEvent(body: Row): Promise<Response> {
  const meetingId = String(body.meetingId)
  const meeting = data().meetings.find((m) => m.id === meetingId)
  if (!meeting) return refuse('That meeting was not found.', 404, 'refused')
  const eventId = `preview${meetingId.replaceAll('-', '').slice(0, 16)}`
  const known = previewEvents.get(meetingId)
  const event = known ?? { looks: 0 }
  previewEvents.set(meetingId, event)
  if (meeting.googleSync === 'linked') return ok({ eventId, sync: 'linked' })
  const wanted = Boolean(MEET) && !meeting.videoLink && body.meet !== false && (body.meet === true || (!known && firmMeets() === 'google_meet'))
  if (!wanted) return ok({ eventId, sync: 'synced' })
  if (!event.conference || event.conference === 'failure') event.conference = MEET === 'fail' ? 'failure' : 'pending'
  // The server's own second look, two seconds later.
  await wait(2000)
  event.looks++
  if (event.conference === 'pending' && (MEET === 'on' || event.looks > 1)) event.conference = 'success'
  const meet = event.conference === 'success' ? { status: 'made', link: PREVIEW_MEET, conferenceId: 'aaa-bbbb-ccc' } : event.conference === 'pending' ? { status: 'pending' } : { status: 'failed', reason: 'declined' }
  return ok({ eventId, sync: 'synced', meet })
}

async function google(body: Row): Promise<Response> {
  if (!STATUS.available) return new Response('Not found', { status: 404 })
  seedFolders()
  if (MEET && body.action === 'calendar_events') return ok({ events: [], timeZone: 'America/Los_Angeles', readAt: now() })
  if (MEET && body.action === 'calendar_put') return putPreviewEvent(body)
  if (MEET && body.action === 'calendar_remove') return ok({ removed: true })
  switch (body.action) {
    case 'status':
      return ok(STATUS)
    // The preview's two replies are in the sample already: a check finds nothing new.
    case 'replies_check':
      return ok({ added: 0 })
    case 'replies_off':
      return ok({ ...STATUS, replies: false, repliesCheckedAt: undefined })
    case 'picker':
      if (STATUS.reconnect) return refuse('Google has ended the connection. Reconnect it in Settings.', 409, 'reconnect')
      return ok({ token: 'preview' })
    case 'import': {
      await wait(900)
      const picked = DRIVE_FILES.find((f) => f.id === body.fileId)
      if (!picked) return refuse('That file could not be read from Drive.')
      const studentId = typeof body.studentId === 'string' ? body.studentId : ''
      // Already here for this student (or, with no student, for anyone): where it is, never a second row.
      const held = data().documents.filter((d) => d.driveFileId === picked.id)
      const already = held.find((d) => (studentId ? d.studentId === studentId : true))
      if (already) {
        const student = data().students.find((s) => s.id === already.studentId)
        const where = already.kind === 'essay' ? { kind: 'essay', essayId: already.id, studentId: already.studentId, studentName: student?.firstName, title: already.name } : { kind: already.storagePath ? 'file' : 'google', documentId: already.id, studentId: already.studentId || undefined, studentName: student?.firstName, title: already.title ?? already.name, folderName: data().documentTypes.find((f) => f.id === already.typeId)?.name }
        return ok({ document: toRow(already), already: true, where })
      }
      const essay = held.find((d) => d.kind === 'essay')
      if (essay) return refuse(`This is ${data().students.find((s) => s.id === essay.studentId)?.firstName ?? 'another student'}’s essay “${essay.name}”. An essay belongs to one student.`, 409, 'refused')
      // A Google Doc, Sheet or Slides file stays in Drive: a row that links to it, nothing stored.
      if (picked.mimeType.startsWith('application/vnd.google-apps.')) {
        const live: StudentDocument = {
          id: crypto.randomUUID(), studentId, name: picked.name, title: picked.name, kind: 'other', category: 'other', addedOn: today(), addedBy: 'counselor', mimeType: picked.mimeType, uploadedByKind: 'counselor', uploadedByUser: 'u',
          source: 'google_drive', driveFileId: picked.id, driveUrl: `https://docs.google.com/document/d/${picked.id}/edit`, driveModifiedAt: now(), fileStatus: 'sorting',
        }
        return ok({ document: toRow(live), already: false })
      }
      const filename = picked.name
      const id = crypto.randomUUID()
      const mimeType = picked.mimeType
      const made: StudentDocument = {
        id, studentId, name: filename, kind: 'other', category: 'other', addedOn: today(), addedBy: 'counselor', title: filename.replace(/\.[a-z0-9]+$/i, ''), originalFilename: filename, storagePath: `f/${studentId || '_'}/${id}/${filename}`,
        sizeBytes: 120_000 + picked.name.length * 9_000, mimeType, contentHash: id.replaceAll('-', ''), uploadedByKind: 'counselor', uploadedByUser: 'u', source: 'google_drive', driveFileId: picked.id,
        driveUrl: `https://drive.google.com/file/d/${picked.id}/view`, driveModifiedAt: now(), fileStatus: 'sorting',
      }
      return ok({ document: toRow(made), already: false })
    }
    // How Drive files stand: the preview's Drive has them as the sample says (driveState), checked now.
    case 'drive_check': {
      const ids = Array.isArray(body.ids) ? (body.ids as string[]) : []
      const rows = ids.flatMap((id) => find(id) ?? []).filter((d) => d.uploadedByUser === 'u' || d.googleDocOwner === 'u')
      return ok({ documents: rows.map((d) => toRow({ ...d, driveState: d.driveState ?? 'current', driveCheckedAt: now() })) })
    }
    case 'drive_update': {
      const d = find(body.documentId)
      if (!d || !d.storagePath) return refuse('That document is no longer there.', 404)
      await wait(800)
      return ok(toRow({ ...d, driveState: 'current', driveCheckedAt: now(), driveModifiedAt: now(), openedAt: undefined }))
    }
    case 'drive_pdf': {
      const d = find(body.documentId)
      if (!d || d.storagePath) return refuse('Only a Google Doc, Sheet or Slides file kept in Drive can be saved as a PDF here.')
      await wait(800)
      const id = crypto.randomUUID()
      const title = `${d.title ?? d.name} (PDF, ${today()})`
      const folder = data().documentTypes.find((f) => f.id === d.typeId)
      const copy: StudentDocument = { ...d, id, title, name: `${d.title ?? d.name}.pdf`, originalFilename: `${d.title ?? d.name}.pdf`, mimeType: MIME.pdf, source: 'upload', driveFileId: undefined, driveUrl: undefined, driveModifiedAt: undefined, driveState: undefined, driveCheckedAt: undefined, storagePath: `f/${d.studentId || '_'}/${id}/copy.pdf`, sizeBytes: 84_000, addedOn: today(), openedAt: undefined, fileStatus: 'filed' }
      return ok({ document: toRow(copy), hidden: false, folderName: folder?.name ?? 'Other' })
    }
    case 'folders':
      return ok([...linked.values()].filter((f) => f.studentId === body.studentId))
    case 'sync': {
      const folder = folderById(body.id)
      if (!folder) return refuse('That folder is no longer linked.', 404)
      await wait(700)
      if (folder.status !== 'reconnect') Object.assign(folder, { status: 'idle', lastSyncedAt: now() })
      return ok({ folder, more: false, busy: false, documents: [] })
    }
    case 'link': {
      const made: LinkedFolder = { id: crypto.randomUUID(), studentId: String(body.studentId), name: DRIVE_FOLDER.name, url: `https://drive.google.com/drive/folders/${String(body.folderId)}`, status: 'idle', done: 0, total: 0, skipped: [], skippedCount: 0, missingFileIds: [], removedHere: 0, mine: true }
      linked.set(made.id, made)
      return ok(made)
    }
    case 'unlink': {
      for (const [key, folder] of linked) if (folder.id === body.id) linked.delete(key)
      return ok(null)
    }
    case 'import_removed': {
      const folder = folderById(body.id)
      if (!folder) return refuse('That folder is no longer linked.', 404)
      folder.removedHere = 0
      return ok(folder)
    }
    default:
      return refuse('The preview cannot do that with Google.', 400, 'not_available')
  }
}

// ── /api/zoom ───────────────────────────────────────────────────────────────
// `&zoom=on` shows Connect. Connecting lands on Connected, in this page.
// `&zoom=reconnect` shows Reconnect Zoom. Anything else, including off, hides it.

type ZoomPhase = 'off' | 'ready' | 'connected' | 'reconnect'
const zoomAsked = params.get('zoom')
const zoomFail = zoomAsked === 'fail'
let zoomPhase: ZoomPhase = zoomAsked === 'reconnect' ? 'reconnect' : zoomAsked === 'connected' ? 'connected' : zoomAsked === 'on' || zoomFail ? 'ready' : 'off'
let zoomConnectedAt = new Date(Date.now() - 3 * 86_400_000).toISOString()
/** Zoom meetings this page has made, by Platinum meeting id. Cancel removes one. The host start URL is never here. */
const zoomMeetings = new Map<string, { id: string; join: string }>()
let zoomSerial = 90_000_000_001
Object.assign(window, { zoomMeetings: () => [...zoomMeetings.values()] })

function zoomStatus(): ZoomStatus {
  if (zoomPhase === 'ready' || zoomPhase === 'off') return { zoomLinks: zoomPhase !== 'off', connected: false, reconnect: false }
  return { zoomLinks: true, connected: true, reconnect: zoomPhase === 'reconnect', connectedAt: zoomConnectedAt }
}

function zoom(body: Row): Response {
  if (zoomPhase === 'off') return json({ ok: false, code: 'zoom_off', message: 'Zoom is not turned on.' }, 404)
  if (body.action === 'status') return ok(zoomStatus())
  if (body.action === 'connect') {
    zoomPhase = 'connected'
    zoomConnectedAt = now()
    const back = new URL('/app/settings', location.origin)
    back.searchParams.set('section', 'connectors')
    back.searchParams.set('zoom', 'connected')
    return ok({ url: back.toString() })
  }
  if (body.action === 'disconnect') {
    zoomPhase = 'ready'
    return ok(zoomStatus())
  }
  if (body.action === 'meeting_put') {
    const meetingId = String(body.meetingId ?? '')
    const meeting = data().meetings.find((m) => m.id === meetingId)
    if (!meeting) return ok({ status: 'failed', reason: 'refused' })
    if (zoomFail) return ok({ status: 'failed', reason: 'zoom' })
    if (zoomPhase !== 'connected') return ok({ status: 'failed', reason: 'reconnect' })
    const had = zoomMeetings.get(meetingId)
    if (had) return ok({ status: 'made', link: had.join, meetingId: had.id })
    if (body.create !== true && !(meeting.videoProvider === 'zoom' && meeting.videoExternalId)) return ok({ status: 'failed', reason: 'refused' })
    const id = meeting.videoProvider === 'zoom' && meeting.videoExternalId ? meeting.videoExternalId : String(zoomSerial++)
    const join = meeting.videoProvider === 'zoom' && meeting.videoLink ? meeting.videoLink : `https://us02web.zoom.us/j/${id}?pwd=fakepassword`
    zoomMeetings.set(meetingId, { id, join })
    return ok({ status: 'made', link: join, meetingId: id })
  }
  if (body.action === 'meeting_remove') {
    const meetingId = String(body.meetingId ?? '')
    const meeting = data().meetings.find((m) => m.id === meetingId)
    if (!meeting || meeting.videoProvider !== 'zoom' || !meeting.videoExternalId) return ok({ status: 'failed', reason: 'refused' })
    zoomMeetings.delete(meetingId)
    return ok({ status: 'made' })
  }
  return refuse('That request was not understood.', 400, 'bad_request')
}

// ── Google's Picker, stood in for ───────────────────────────────────────────

type Picked = { action: string; docs?: { id: string; name: string; mimeType?: string }[] }

function showPicker(title: string, folders: boolean, many: boolean, callback: (data: Picked) => void): void {
  const dialog = document.createElement('dialog')
  dialog.dataset.previewPicker = ''
  dialog.style.cssText = 'padding:20px;border:1px solid #c9d1dd;border-radius:12px;max-width:440px;width:calc(100% - 32px);font:14px/1.5 Inter,system-ui,sans-serif;color:#1b2a44;background:#fff'
  const choices = folders ? [DRIVE_FOLDER] : DRIVE_FILES
  dialog.innerHTML = `
    <form method="dialog" style="display:flex;flex-direction:column;gap:12px">
      <strong style="font-size:16px"></strong>
      <p style="margin:0;color:#5a6577">Preview stand-in for Google’s Picker. These Drive files are invented, and Google is not called.</p>
      <div data-list style="display:flex;flex-direction:column;gap:4px"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button value="cancel" style="min-height:44px;padding:0 16px;border:1px solid #c9d1dd;border-radius:8px;background:#fff;font:inherit;font-weight:600">Cancel</button>
        <button value="pick" data-pick style="min-height:44px;padding:0 16px;border:0;border-radius:8px;background:#1b2a44;color:#fff;font:inherit;font-weight:600">Select</button>
      </div>
    </form>`
  dialog.querySelector('strong')!.textContent = title
  const list = dialog.querySelector('[data-list]')!
  for (const choice of choices) {
    const label = document.createElement('label')
    label.style.cssText = 'display:flex;align-items:center;gap:10px;min-height:44px'
    const input = document.createElement('input')
    input.type = many ? 'checkbox' : 'radio'
    input.name = 'choice'
    input.value = choice.id
    input.checked = true
    label.append(input, choice.name)
    list.append(label)
  }
  dialog.addEventListener('close', () => {
    const chosen = [...dialog.querySelectorAll<HTMLInputElement>('input:checked')].map((input) => choices.find((c) => c.id === input.value)!)
    dialog.remove()
    callback(dialog.returnValue === 'pick' && chosen.length ? { action: 'picked', docs: chosen } : { action: 'cancel' })
  })
  document.body.append(dialog)
  dialog.showModal()
}

function installPicker(): void {
  class DocsView {
    folders: boolean
    constructor(viewId: string) {
      this.folders = viewId === 'folders'
    }
    setIncludeFolders() {
      return this
    }
    setSelectFolderEnabled() {
      return this
    }
    setMimeTypes() {
      return this
    }
  }
  class PickerBuilder {
    private view?: DocsView
    private title = 'Choose from Google Drive'
    private many = false
    private callback: (data: Picked) => void = () => {}
    addView(view: DocsView) {
      this.view = view
      return this
    }
    setOAuthToken() {
      return this
    }
    setDeveloperKey() {
      return this
    }
    setAppId() {
      return this
    }
    setTitle(title: string) {
      this.title = title
      return this
    }
    setCallback(callback: (data: Picked) => void) {
      this.callback = callback
      return this
    }
    enableFeature() {
      this.many = true
      return this
    }
    build() {
      return { setVisible: (visible: boolean) => visible && showPicker(this.title, Boolean(this.view?.folders), this.many, this.callback) }
    }
  }
  const globals = window as unknown as Record<string, unknown>
  globals.gapi = { load: (_name: string, options: { callback: () => void; onerror?: () => void }) => (params.get('picker') === 'fail' ? options.onerror?.() : options.callback()) }
  globals.google = { picker: { PickerBuilder, DocsView, ViewId: { DOCS: 'docs', FOLDERS: 'folders' }, Feature: { MULTISELECT_ENABLED: 'multi' }, Action: { PICKED: 'picked', CANCEL: 'cancel' } } }
}

// ── What preview.tsx uses ───────────────────────────────────────────────────

/** Puts the stand-ins for the upload request and for Google's Picker in place. */
export function installPreviewFiles(): void {
  ;(window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = PreviewUpload
  installPicker()
}

/** An answer for a request the files screens make, or undefined for anything else. */
export function previewFiles(url: string, init?: RequestInit): Promise<Response> | undefined {
  const which = url.includes('/api/documents') ? documents : url.includes('/api/google') ? google : url.includes('/api/zoom') ? zoom : undefined
  if (!which) return undefined
  let body: Row = {}
  try {
    body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Row
  } catch {
    // Not JSON: an empty request.
  }
  return Promise.resolve(which(body))
}
