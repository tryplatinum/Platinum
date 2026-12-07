// What is known about one file, in words: what it is, whose it is, where it is
// filed, who added it and when, where it came from, why the AI put it where it
// did, and whether the student has the same contents twice.

import { Link } from 'react-router-dom'
import { formatBytes } from '../../../../shared/files'
import { formatDate } from '../../../lib/dates'
import { fullName } from '../../../lib/derive'
import { duplicateOf, fileKind, fileTitle, folderOf, isNewFile, isStoredFile, isWaiting, needsCheck, uploadedBy } from '../../../lib/files'
import { useData, useStore } from '../../../store/store'
import type { StudentDocument } from '../../../types'
import { livesInLabel, type DocEntry } from '../../../lib/docEntries'
import { Pill } from '../../ui'
import { ShareWithStudent } from '../ShareWithStudent'
import { ExternalLink } from '../../ExternalLink'

export function FileDetails({ doc, goneFromDrive }: { doc: StudentDocument; goneFromDrive?: boolean }) {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const student = data.students.find((s) => s.id === doc.studentId)
  const folder = isWaiting(doc) ? undefined : folderOf(data, doc)
  const stored = isStoredFile(doc)
  const again = duplicateOf(data, doc.studentId || undefined, doc.contentHash, doc.id)
  const line = (label: string, value: React.ReactNode) =>
    value ? (
      <div className="flex flex-col gap-0.5">
        <dt className="text-caption text-muted">{label}</dt>
        <dd className="min-w-0 break-words text-sm">{value}</dd>
      </div>
    ) : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-line pb-3">
        <h3 className="break-words text-section">{fileTitle(doc)}</h3>
        <div className="flex flex-wrap gap-1.5 empty:hidden">
          {isNewFile(doc) && <Pill tone="accent">New</Pill>}
          {needsCheck(doc) && <Pill tone="warn">Check this</Pill>}
          {isWaiting(doc) && <Pill tone="warn">Waiting to be filed</Pill>}
          {goneFromDrive && <Pill>No longer in Drive</Pill>}
        </div>
      </div>
      <dl className="flex flex-col gap-3">
        {line('Kind', stored ? fileKind(doc) : doc.url ? 'Link: nothing is stored' : 'Name only, no file stored')}
        {line('Size', doc.sizeBytes !== undefined ? formatBytes(doc.sizeBytes) : undefined)}
        {line(
          'Student',
          student ? (
            <Link to={`/app/students/${student.id}?tab=documents`} className="tap-link font-medium text-accent underline">
              {fullName(student)}
            </Link>
          ) : (
            'No student yet'
          ),
        )}
        {line('Folder', folder ? `${folder.name}${folder.archivedAt ? ' (archived)' : ''}${folder.sensitivity !== 'standard' ? ' · only the firm’s owner can open it' : ''}` : isWaiting(doc) ? 'Not filed yet' : undefined)}
        {line('Added', `${doc.uploadedByKind === 'student_link' ? 'Through the student link' : uploadedBy(doc, student, me)} · ${formatDate(doc.addedOn)}`)}
        {line('File name', doc.originalFilename)}
        {doc.source === 'google_drive' &&
          line(
            'From Google Drive',
            doc.driveUrl ? (
              <ExternalLink href={doc.driveUrl} http={false} className="tap-link font-medium text-accent underline">
                Open it in Drive
              </ExternalLink>
            ) : (
              'Copied from Drive'
            ),
          )}
        {stored && doc.sortedBy === 'auto' && line('Sorted automatically', doc.aiSuggestion?.reason || 'Filed by the AI with no one checking first.')}
        {again && line('Same contents', `${student?.firstName ?? 'This student'} already has a file with the same contents: “${fileTitle(again)}”.`)}
        {line('Link', !stored && doc.url ? <span className="break-all">{doc.url}</span> : undefined)}
      </dl>
    </div>
  )
}

/**
 * Details for any entry of the documents list: a stored file's own details
 * (above), plus where it lives, whose Drive, when Drive was last checked and
 * who can see it; for an essay, a link to its page. A story and an invoice
 * say what they are and where they open.
 */
export function EntryDetails({ entry, studentFirstName }: { entry: DocEntry; studentFirstName?: string }) {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const doc = entry.doc
  const members = data.firm.members ?? {}
  const holderId = doc?.kind === 'essay' ? doc.googleDocOwner : entry.kind === 'google' || entry.livesIn === 'drive_copy' ? doc?.uploadedByUser : undefined
  const holder = holderId ? (holderId === me ? 'You' : (members[holderId] ?? 'A colleague')) : undefined
  const who = studentFirstName ?? 'The student'
  const line = (label: string, value: React.ReactNode) =>
    value ? (
      <div className="flex flex-col gap-0.5">
        <dt className="text-caption text-muted">{label}</dt>
        <dd className="min-w-0 break-words text-sm">{value}</dd>
      </div>
    ) : null
  const extra = (
    <dl className="flex flex-col gap-3 border-t border-line pt-3">
      {line('Lives in', [livesInLabel(entry), entry.livesNote?.text].filter(Boolean).join(' · '))}
      {line('Whose Drive', holder && (entry.livesIn === 'google' || entry.livesIn === 'drive_copy') ? (holder === 'You' ? 'Yours' : holder) : undefined)}
      {line('Last checked', doc?.driveCheckedAt ? formatDate(doc.driveCheckedAt.slice(0, 10)) : entry.livesIn === 'google' || entry.livesIn === 'drive_copy' ? 'Not checked yet' : undefined)}
      {doc?.driveState === 'no_access' &&
        line(
          'Google',
          holder === 'You' ? (
            <>
              Your Google connection can no longer open this.{' '}
              <Link to="/app/settings?section=connectors" className="tap-link font-medium text-accent underline">
                Settings, Connectors
              </Link>
            </>
          ) : (
            `${holder ?? 'A colleague'}’s Google connection can no longer open this.`
          ),
        )}
      {entry.kind === 'google' && line('Who can open it', `Opens with Google’s own sharing. ${holder === 'You' ? 'You' : (holder ?? 'A colleague')} added it.`)}
      {line('Shared with', entry.studentId ? (entry.shared ? `${who} can see this on their page` : 'Not shared') : entry.library === 'mine' ? 'Only you' : entry.library === 'firm' ? 'Everyone at the firm' : undefined)}
      {entry.kind === 'essay' &&
        line(
          'Essay',
          <Link to={entry.open.how === 'route' ? entry.open.to : '#'} className="tap-link font-medium text-accent underline">
            Open the essay’s page
          </Link>,
        )}
    </dl>
  )
  const share = doc && doc.studentId ? <ShareWithStudent doc={doc} firstName={studentFirstName} /> : null
  if (doc && entry.kind !== 'essay')
    return (
      <div className="flex flex-col gap-4">
        <FileDetails doc={doc} goneFromDrive={doc.driveState === 'gone'} />
        {extra}
        {share}
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-line pb-3">
        <h3 className="break-words text-section">{entry.title}</h3>
        <p className="text-caption text-muted">{entry.what}</p>
      </div>
      <dl className="flex flex-col gap-3">
        {line('Updated', entry.updatedAt ? formatDate(entry.updatedAt.slice(0, 10)) : undefined)}
        {entry.kind === 'invoice' && line('Billing', 'Amounts, payments and changes are in Billing.')}
        {entry.kind === 'story' && line('Folder', 'Stories stay with the essays.')}
      </dl>
      {extra}
      {share}
    </div>
  )
}
