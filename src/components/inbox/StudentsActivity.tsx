// The Inbox's "Students" tab: what is new from students, one row a student
// (unread messages in Platinum) or an essay (its thread moved since you last
// opened it), never one a message (lib/studentActivity.ts). A message row
// opens the conversation, takes a reply in place, or is marked read. An essay
// row opens the essay, which marks it seen.
//
// A reply here is the same as in Messages: posted inside Platinum at once as
// the counselor, never sent anywhere else, and never written by the AI.

import { useState } from 'react'
import { activityWords, type StudentActivityRow } from '../../lib/studentActivity'
import { formatTimestamp } from '../../lib/dates'
import { inAppNow, markInAppRead, replyInApp } from '../../services/inAppMessages'
import { Portrait } from '../Portrait'
import { Button, Empty, LinkButton, textareaClass, useToast } from '../ui'

export function StudentsActivity({ rows }: { rows: StudentActivityRow[] }) {
  if (rows.length === 0) return <Empty title="Nothing new from students.">New messages in Platinum, and comments and edits on essays you have not opened since, show here.</Empty>
  return (
    <ul aria-label="New from students" className="flex flex-col">
      {rows.map((row) => (row.kind === 'messages' ? <MessagesRow key={row.key} row={row} /> : <EssayRow key={row.key} row={row} />))}
    </ul>
  )
}

function MessagesRow({ row }: { row: Extract<StudentActivityRow, { kind: 'messages' }> }) {
  const toast = useToast()
  const [replying, setReplying] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // The newest unread message, as the student wrote it: plain text.
  const latest = [...inAppNow()].reverse().find((m) => m.studentId === row.studentId && m.authorKind === 'student' && !m.readByFirmAt)
  return (
    <li className="flex flex-col gap-2 border-b border-line py-3">
      <div className="flex items-start gap-3">
        <Portrait name={row.name} id={row.studentId} size={28} />
        <div className="min-w-0 flex-1">
          <p className="text-row">{row.name}</p>
          <p className="text-caption text-muted">
            {activityWords(row)} · {formatTimestamp(row.at)}
          </p>
          {latest && <p className="text-body mt-1 line-clamp-3 whitespace-pre-wrap">{latest.body}</p>}
        </div>
      </div>
      {replying ? (
        <form
          className="flex flex-col gap-2 pl-10"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await replyInApp(row.studentId, text)
              await markInAppRead(row.studentId)
              setText('')
              setReplying(false)
            } catch (error) {
              toast(error instanceof Error ? error.message : 'That did not post. Try again.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <textarea className={textareaClass} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Reply to ${row.name}`} autoFocus />
          <p className="text-caption text-muted">Posted in Platinum, where {row.name.split(' ')[0]} reads it. Not sent anywhere else.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={busy} disabled={!text.trim()}>
              Post reply
            </Button>
            <Button variant="text" onClick={() => setReplying(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2 pl-10">
          <LinkButton to={row.to}>Open conversation</LinkButton>
          <Button onClick={() => setReplying(true)}>Reply</Button>
          <Button variant="text" onClick={() => void markInAppRead(row.studentId)}>
            Mark read
          </Button>
        </div>
      )}
    </li>
  )
}

function EssayRow({ row }: { row: Extract<StudentActivityRow, { kind: 'essay' }> }) {
  return (
    <li className="flex items-center gap-3 border-b border-line py-3">
      <Portrait name={row.name} id={row.studentId} size={28} />
      <div className="min-w-0 flex-1">
        <p className="text-row truncate">
          {row.name} · {row.essay}
        </p>
        <p className="text-caption text-muted">
          {activityWords(row)}
          {row.byStudent ? ` · from ${row.name.split(' ')[0]}` : ''} · {formatTimestamp(row.at)}
        </p>
      </div>
      <LinkButton to={row.to} aria-label={`Open ${row.essay} for ${row.name}`}>
        Open essay
      </LinkButton>
    </li>
  )
}
