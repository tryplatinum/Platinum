// The student's tabs beyond Home: Essays, one essay, Files, Messages, and the
// Account tab under a link. The same screens under the link (/s) and the
// sign-in (/me); what is behind them comes from /api/student
// (services/studentPlatform.ts), and the server decides what is the student's.
//
// No AI anywhere here. Everything the student or a counselor typed is shown
// as plain text (text nodes, whitespace kept), never as HTML, and a link in it
// is not made clickable.

import { Search } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { safeHref } from '../../../shared/safeUrl'
import type { StudentEssaySummary, StudentFile, StudentThreadMessage } from '../../../shared/studentApi'
import { STUDENT_MESSAGE_MAX } from '../../../shared/essays'
import { StudentEssayEditor } from '../../components/student/StudentEssayEditor'
import { useStudentBase, useStudentToken } from '../../components/student/StudentTabs'
import { Button, Empty, Note, Pill, Section, SkeletonRows, cx, searchClass, textSelectClass, textareaClass, usePageTitle, useToast } from '../../components/ui'
import { formatDate } from '../../lib/dates'
import { ESSAY_SORTS, essayLine, essayList, filesByFolderName, threadDays, type EssaySort } from '../../lib/studentApp'
import { homeCounts } from '../../services/studentHome'
import { listStudentEssays, listStudentFiles, listStudentMessages, markStudentMessagesRead, openStudentFile, sendStudentMessage } from '../../services/studentPlatform'
import { useStore } from '../../store/store'
import type { Student } from '../../types'
import { AddFile } from './AddFile'
import { fromLine } from './StudentView'

const useStudent = () => useOutletContext<Student>()

/** A list read from /api/student when the tab opens and when the student comes back to it. */
function useLoaded<T>(read: () => Promise<T>): { value?: T; error?: string; reload: () => void } {
  const [state, setState] = useState<{ value?: T; error?: string }>({})
  const reload = useCallback(() => {
    read()
      .then((value) => setState({ value }))
      .catch((e: unknown) => setState((s) => ({ ...s, error: e instanceof Error ? e.message : 'This could not be loaded. Try again.' })))
  }, [read])
  useEffect(() => {
    reload()
    const back = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [reload])
  return { ...state, reload }
}

function Loading() {
  return (
    <div role="status" aria-label="Loading…" className="flex flex-col gap-4">
      <SkeletonRows rows={3} portrait={false} />
    </div>
  )
}

function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Note tone="bad" role="alert">
      {message}{' '}
      <button type="button" className="underline" onClick={retry}>
        Try again
      </button>
    </Note>
  )
}

const counselorOf = (firstName: string) => (firstName && firstName !== 'Your counselor' ? firstName : 'your counselor')

// ── Essays ──────────────────────────────────────────────────────────────────

export function StudentEssays() {
  usePageTitle('Essays')
  const token = useStudentToken()
  const base = useStudentBase()
  const counselor = counselorOf(useStore((s) => s.data.firm.counselorFirstName))
  const read = useCallback(() => listStudentEssays(token), [token])
  const { value: essays, error, reload } = useLoaded(read)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<EssaySort>('activity')
  const shown = essays ? essayList(essays, query, sort) : []
  // What the list says is new is what the tab bar counts.
  useEffect(() => {
    if (essays) homeCounts.patch({ essaysWithNewComments: essays.filter((e) => e.newComments).length })
  }, [essays])
  return (
    <>
      <h1 tabIndex={-1} className="text-title focus:outline-none">
        Essays
      </h1>
      {error && !essays ? (
        <Failed message={error} retry={reload} />
      ) : !essays ? (
        <Loading />
      ) : essays.length === 0 ? (
        <Empty title={`Essays ${counselor} shares with you will show here.`} />
      ) : (
        <>
          {/* Search and order: shown once there is more than a screen's worth to look through. */}
          {essays.length > 3 && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative block min-w-0 flex-1">
                <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input className={cx(searchClass, 'pointer-coarse:min-h-11 pointer-coarse:min-w-11')} type="search" placeholder="Search essays" aria-label="Search essays" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <select className={cx(textSelectClass, 'pointer-coarse:min-h-11 pointer-coarse:min-w-11')} aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value as EssaySort)}>
                {ESSAY_SORTS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p role="status" className="sr-only">
            {query.trim() ? `${shown.length} ${shown.length === 1 ? 'essay' : 'essays'} found` : ''}
          </p>
          {shown.length === 0 ? (
            <Empty title={`No essay matches “${query.trim()}”.`}>
              <Button onClick={() => setQuery('')}>Clear search</Button>
            </Empty>
          ) : (
            <ul className="flex flex-col">
              {shown.map((e) => (
                <EssayRow key={e.id} essay={e} to={`${base}/essays/${e.id}`} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

function EssayRow({ essay, to }: { essay: StudentEssaySummary; to: string }) {
  return (
    <li className="border-b border-line">
      <Link to={to} className="flex min-h-16 flex-col justify-center gap-0.5 py-3 hover:bg-surface-2 focus-visible:bg-surface-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-row text-heading">{essay.name}</span>
          {essay.newComments && <Pill tone="accent">New comments</Pill>}
        </span>
        <span className="text-caption text-muted">
          {essayLine(essay)}
          {essay.target ? ` · ${essay.target}` : ''}
          {essay.lastActivityAt || essay.lastEditedAt ? ` · active ${formatDate((essay.lastActivityAt ?? essay.lastEditedAt)!.slice(0, 10))}` : ''}
        </span>
      </Link>
    </li>
  )
}

export function StudentEssay() {
  const student = useStudent()
  const token = useStudentToken()
  const base = useStudentBase()
  const { essayId = '' } = useParams()
  return <StudentEssayEditor key={essayId} essayId={essayId} studentId={student.id} firstName={student.firstName} token={token} back={`${base}/essays`} />
}

// ── Files ───────────────────────────────────────────────────────────────────

export function StudentFiles() {
  usePageTitle('Files')
  const token = useStudentToken()
  const counselorFirst = useStore((s) => s.data.firm.counselorFirstName)
  const counselor = counselorOf(counselorFirst)
  const base = useStudentBase()
  const read = useCallback(() => listStudentFiles(token), [token])
  const { value: files, error, reload } = useLoaded(read)
  // The essays shared with the student, as links to their pages: the same read as the Essays page.
  const readEssays = useCallback(() => listStudentEssays(token), [token])
  const { value: essays } = useLoaded(readEssays)
  return (
    <>
      <h1 tabIndex={-1} className="text-title focus:outline-none">
        Files
      </h1>
      <AddFile counselorName={counselorFirst} />
      {essays && essays.length > 0 && (
        <Section title="Essays and writing">
          <ul className="flex flex-col">
            {essays.map((e) => (
              <EssayRow key={e.id} essay={e} to={`${base}/essays/${e.id}`} />
            ))}
          </ul>
        </Section>
      )}
      <Section title="Your files">
        {error && !files ? (
          <Failed message={error} retry={reload} />
        ) : !files ? (
          <Loading />
        ) : files.length === 0 ? (
          <Empty title={`Files you add, and files ${counselor} shares with you, will show here.`} />
        ) : (
          <div className="flex flex-col gap-6">
            {filesByFolderName(files).map((g) => (
              <div key={g.folder} className="flex flex-col">
                <h3 className="text-label text-heading">{g.folder}</h3>
                <ul className="flex flex-col">
                  {g.files.map((f) => (
                    <FileLine key={f.id} file={f} token={token} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  )
}

function FileLine({ file, token }: { file: StudentFile; token: string | undefined }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const open = async () => {
    // A Google file opens in Google, in a new tab, from its own address: Google decides who may read it.
    if (file.href) {
      const safe = safeHref(file.href, { mailto: false })
      if (safe) window.open(safe, '_blank', 'noopener,noreferrer')
      return
    }
    // In this tab: a phone blocks a new one opened after the wait, and Back comes back here (a link's token is kept for the tab).
    // The signed address lives 60 seconds and passes the same rule as every other address before it is used.
    setBusy(true)
    try {
      const { url } = await openStudentFile(token, file.id)
      const safe = safeHref(url, { mailto: false })
      if (!safe) throw new Error('That file could not be opened. Try again.')
      window.location.assign(safe)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'That file could not be opened. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2">
      <span className="min-w-0">
        <span className="text-row block break-words">{file.name}</span>
        <span className="text-caption block text-muted">
          {file.what ? `${file.what} · ` : ''}
          {file.mine ? 'Added by you' : 'Shared with you'} · {formatDate(file.addedOn)}
        </span>
      </span>
      <Button busy={busy} onClick={() => void open()} aria-label={`${file.href || file.opensInPage ? 'Open' : 'Download'} ${file.name}`}>
        {file.href || file.opensInPage ? 'Open' : 'Download'}
      </Button>
    </li>
  )
}

// ── Messages ────────────────────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

export function StudentMessages() {
  usePageTitle('Messages')
  const token = useStudentToken()
  const firm = useStore((s) => s.data.firm)
  const counselor = counselorOf(firm.counselorFirstName)
  const toast = useToast()
  const read = useCallback(() => listStudentMessages(token), [token])
  const { value: loaded, error, reload } = useLoaded(read)
  const [sent, setSent] = useState<StudentThreadMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const messages = loaded ? [...loaded, ...sent.filter((m) => !loaded.some((l) => l.id === m.id))] : undefined

  // On screen is read: the counselor's messages are marked read, and the tab bar's count goes.
  const unread = loaded?.some((m) => m.from === 'counselor' && !m.seen) ?? false
  useEffect(() => {
    if (!unread) return
    markStudentMessagesRead(token)
      .then(() => homeCounts.patch({ unreadMessages: 0 }))
      .catch(() => undefined)
  }, [unread, token])

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const body = draft
    if (!body.trim() || busy) return
    setBusy(true)
    try {
      const made = await sendStudentMessage(token, body)
      setSent((all) => [...all, made])
      setDraft('')
    } catch (problem) {
      toast(problem instanceof Error ? problem.message : 'Not sent. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header>
        <p className="text-caption mb-1 text-muted">{fromLine(firm.name, firm.counselorName)}</p>
        <h1 tabIndex={-1} className="text-title focus:outline-none">
          Messages
        </h1>
      </header>
      {error && !messages ? (
        <Failed message={error} retry={reload} />
      ) : !messages ? (
        <Loading />
      ) : messages.length === 0 ? (
        <Empty title={`Write to ${counselor} here.`}>
          <p className="text-caption text-muted">Messages stay inside Platinum.</p>
        </Empty>
      ) : (
        <ol aria-label="Messages" className="flex flex-col gap-6">
          {threadDays(messages, (iso) => DAY.format(new Date(iso))).map((d) => (
            <li key={d.day} className="flex flex-col gap-3">
              <p className="text-caption text-center text-muted">{d.day}</p>
              <ol className="flex flex-col gap-3">
                {d.messages.map((m) => (
                  <Bubble key={m.id} message={m} />
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
      <form className="flex flex-col gap-2" onSubmit={(e) => void send(e)}>
        <label htmlFor="student-message" className="text-label text-heading">
          Message to {counselor}
        </label>
        <textarea
          id="student-message"
          className={textareaClass}
          rows={3}
          maxLength={STUDENT_MESSAGE_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(e)
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption text-muted">Only your counselors at {firm.name} read this.</p>
          <Button type="submit" variant="primary" busy={busy} disabled={!draft.trim()}>
            Send
          </Button>
        </div>
      </form>
    </>
  )
}

function Bubble({ message }: { message: StudentThreadMessage }) {
  const mine = message.from === 'student'
  return (
    <li className={cx('flex max-w-[85%] flex-col gap-1', mine ? 'self-end items-end' : 'self-start items-start')}>
      <p className={cx('text-body whitespace-pre-wrap break-words rounded-control px-3 py-2 text-ink', mine ? 'bg-accent-soft-2' : 'bg-surface-2')}>{message.body}</p>
      <p className="text-caption text-muted">
        {mine ? 'You' : message.authorName} · {TIME.format(new Date(message.createdAt))}
        {mine && message.seen ? ' · Seen' : ''}
      </p>
    </li>
  )
}

// ── Account, under a link ───────────────────────────────────────────────────

export function StudentLinkAccount() {
  usePageTitle('Account')
  const student = useStudent()
  const firm = useStore((s) => s.data.firm)
  const counselor = counselorOf(firm.counselorFirstName)
  return (
    <>
      <h1 tabIndex={-1} className="text-title focus:outline-none">
        Account
      </h1>
      <Section title="This page">
        <p className="text-body">
          {student.firstName} at {firm.name}. You opened this page from a private link {counselor} sent you. Anyone with the link can open it, so keep it to yourself.
        </p>
        <p className="text-caption mt-2 text-muted">The link stops working after 30 days, or sooner if your counselor replaces it.</p>
      </Section>
      <Section title="A sign-in of your own">
        <p className="text-body">If your firm offers sign-ins, ask {counselor} to invite you. Then you can open this page with your email and a password instead of a link.</p>
      </Section>
      <Section title="Privacy">
        <p className="text-caption text-muted">This page has no analytics and no advertising. Nothing here tracks you.</p>
      </Section>
    </>
  )
}
