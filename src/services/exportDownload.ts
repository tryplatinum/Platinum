// "Download my data" and "Download this student's data": one zip made in the
// page. The spreadsheets come from what the page already loaded; consents and
// the stop list are read as the signed-in member; each stored file is asked
// for through /api/documents as the member (so an owner-only file comes only
// for an owner) and fetched into the zip. A file that cannot be fetched is
// listed in read-me.txt instead. Nothing here sends anything anywhere else.

import { exportFileName, exportFiles, exportMoreFiles, exportedFileName, forStudent, storedFilesForExport, studentExportFileName } from '../lib/exportData'
import { todayISO } from '../lib/dates'
import { zipFiles, type ZipEntry } from '../lib/zip'
import { useProfileStore } from './profile'
import { consentsForExport } from './consent'
import { essayBackend } from './essays'
import { useBilling } from './billing'
import { agreementsForExport, transcriptsForExport } from './transcripts'
import { promisesForExport } from './meetingPromises'
import { callDocuments } from './files'
import { useStore } from '../store/store'
import { stopValue } from '../../shared/consent'
import type { AppData } from '../types'

/** The bytes the stored files of these records add, for the sentence beside the button. */
export function storedBytes(data: Pick<AppData, 'documents'>): number {
  return storedFilesForExport(data).reduce((sum, d) => sum + (d.sizeBytes ?? 0), 0)
}

/** "about 12 MB", "under 1 MB". */
export function sizeWords(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  return mb < 1 ? 'under 1 MB' : `about ${Math.round(mb)} MB`
}

/** Makes the zip and hands it to the browser to save. Resolves with how many stored files could not be added. */
export async function downloadExport(options: { studentId?: string } = {}): Promise<{ missing: number }> {
  const state = useStore.getState()
  const all = state.data
  const data = options.studentId ? forStudent(all, options.studentId) : all
  const firmId = state.account.status === 'ready' ? state.account.firmId : undefined
  const consent = firmId ? await consentsForExport(firmId, options.studentId) : undefined
  const essays = firmId ? await essayBackend().exportRows(firmId, options.studentId) : undefined
  // Meeting transcripts as text; their audio is never kept, so never in the zip.
  const transcripts = firmId ? await transcriptsForExport(firmId, options.studentId) : undefined
  // "What was agreed" in each meeting, from its transcript (counselors' records; never sent to a family).
  const agreements = firmId ? await agreementsForExport(firmId, options.studentId) : undefined
  // Promises made from what was agreed, and where each stands (counselors' records; never sent to a family).
  const promises = firmId ? await promisesForExport(firmId, options.studentId) : undefined
  const today = todayISO()
  // The member's own profile, in the firm's download only: it is theirs, not the student's.
  const profile = !options.studentId && useProfileStore.getState().status === 'ready' ? useProfileStore.getState().profile : undefined
  // The firm's billing as the database answered it for this member: written for an owner only (billingFiles), never a counselor's.
  const isOwner = state.account.status === 'ready' && state.account.role === 'owner'
  if (isOwner) await useBilling.getState().load()
  const overview = isOwner ? useBilling.getState().overview : undefined
  const billing = overview?.role === 'owner' ? { overview, wholeFirm: !options.studentId } : undefined
  // One student's download holds only the stop-list entries for that student's and parents' own numbers and addresses.
  const stopsOfStudent = (stops: NonNullable<typeof consent>['stops']) => {
    if (!options.studentId) return stops
    const people = data.students.flatMap((s) => [s, ...s.parents])
    const theirs = new Set(people.flatMap((p) => [stopValue('text', p.phone), stopValue('email', p.email)]).filter(Boolean))
    return stops.filter((s) => theirs.has(s.value))
  }

  const entries: ZipEntry[] = [
    ...exportFiles(data),
    ...exportMoreFiles(data, { consents: consent?.consents, stops: consent ? stopsOfStudent(consent.stops) : undefined, profile: profile ? { stated: profile.stated, learned: profile.learned } : undefined, essays, billing, transcripts, agreements, promises: promises ? { list: promises, today } : undefined }),
  ]
  const missing: string[] = []
  for (const doc of storedFilesForExport(data)) {
    try {
      const opened = await callDocuments<{ url: string }>('open', { documentId: doc.id, mode: 'export' })
      const res = await fetch(opened.url)
      if (!res.ok) throw new Error('not fetched')
      entries.push({ name: `files/${exportedFileName(doc)}`, bytes: new Uint8Array(await res.arrayBuffer()) })
    } catch {
      missing.push(exportedFileName(doc))
    }
  }
  entries.push({
    name: 'read-me.txt',
    text:
      [
        'This zip holds what Platinum stores for you, as of the day it was made.',
        'The spreadsheets open in Excel, Numbers or Google Sheets. students.csv can be imported back with Import students.',
        'Uploaded files are in the files folder; files.csv lists every file and essay.',
        consent ? '' : 'Consent to texts and the stop list could not be read, so they are not in this zip.',
        essays ? '' : 'Essay versions, comments and student messages could not be read, so they are not in this zip.',
        isOwner && !billing && useBilling.getState().status !== 'off' ? 'Billing could not be read, so it is not in this zip.' : '',
        transcripts ? 'transcripts.csv holds meeting transcripts as text. Recordings are deleted once transcribed, so no audio is kept.' : 'Meeting transcripts could not be read, so they are not in this zip.',
        agreements ? 'agreements.csv holds what was agreed in each meeting, as drafted from its transcript.' : 'What was agreed in meetings could not be read, so it is not in this zip.',
        promises ? 'promises.csv holds what was agreed in meetings and where each stands.' : 'Promises from meetings could not be read, so they are not in this zip.',
        missing.length ? `These files could not be added. Download them one by one from Documents:\n${missing.map((m) => `- ${m}`).join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n') + '\n',
  })

  const name = options.studentId && data.students[0] ? studentExportFileName(data.students[0], today) : exportFileName(all.firm.name, today)
  const bytes = zipFiles(entries)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return { missing: missing.length }
}
