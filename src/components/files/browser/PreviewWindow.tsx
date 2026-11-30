// A file, shown large, with Previous and Next through the list it was opened
// from ("3 of 12"). A PDF or an image is shown; anything else (Word, Excel,
// HEIC, a link, a name) shows what is known about it and, for a stored file, a
// Download button. A file that is waiting to be filed has its filing controls
// beside it (under it on a phone), so it can be filed without closing.
//
// The signed URL is made when a file is shown and lives 60 seconds, so the file
// is fetched once, straight away, and shown from memory. No thumbnails are fetched.

import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MIME } from '../../../../shared/files'
import { canPreview, fileTitle, isStoredFile, isWaiting, needsCheck } from '../../../lib/files'
import { useStore } from '../../../store/store'
import type { ID, StudentDocument } from '../../../types'
import { FilingRow } from '../FilingRow'
import { Button, Skeleton } from '../../ui'
import { FileDetails } from './DetailsPanel'
import { downloadFile, reasonOf } from './ops'

function Shown({ doc }: { doc: StudentDocument }) {
  const { openFile } = useStore.getState()
  const [src, setSrc] = useState<string>()
  const [error, setError] = useState<string>()
  // One request per opening, even when React runs the effect twice in development: a view is logged once.
  const loading = useRef<Promise<string>>(undefined)
  useEffect(() => {
    let cancelled = false
    loading.current ??= (async () => {
      const res = await fetch(await openFile(doc.id, 'view'))
      if (!res.ok) throw new Error('The file could not be loaded.')
      return URL.createObjectURL(await res.blob())
    })()
    const mine = loading.current
    mine.then(
      (local) => !cancelled && setSrc(local),
      (e) => !cancelled && setError(reasonOf(e)),
    )
    return () => {
      cancelled = true
    }
  }, [doc.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // The copy in memory is let go once the file is no longer shown. Not at once: in development React takes
  // a component down and puts it straight back, and the copy must still be there when it does.
  const letGo = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    clearTimeout(letGo.current)
    const mine = loading
    return () => {
      letGo.current = setTimeout(() => void mine.current?.then((local) => URL.revokeObjectURL(local)).catch(() => undefined), 1000)
    }
  }, [])

  if (error)
    return (
      <p role="alert" className="m-4 rounded-lg border border-bad-line bg-bad-tint px-3 py-2 text-sm text-bad">
        {error}
      </p>
    )
  if (!src)
    return (
      <div role="status" aria-label="Opening…" className="h-full p-4">
        <Skeleton className="h-full min-h-[40dvh] w-full" />
      </div>
    )
  return doc.mimeType === MIME.pdf ? <iframe title={fileTitle(doc)} src={src} className="h-full min-h-[50dvh] w-full" /> : <img alt={fileTitle(doc)} src={src} className="h-full max-h-full min-h-[40dvh] w-full object-contain" />
}

export function PreviewWindow({ list, openId, onOpen, onClose, lockStudent, goneFromDrive }: { /** The list the file was opened from, in the order shown. */ list: StudentDocument[]; openId: ID; onOpen: (id: ID) => void; onClose: () => void; /** Inside a student: a waiting file can only be filed for them. */ lockStudent?: boolean; goneFromDrive?: (doc: StudentDocument) => boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef<Element | null>(null)
  const [problem, setProblem] = useState<string>()
  const at = list.findIndex((d) => d.id === openId)
  const doc = list[at]

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    opener.current = document.activeElement
    dialog.showModal()
    return () => {
      const from = opener.current
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])
  // A file that was filed, moved out of this list or deleted while open: the next one takes its place, or the window closes.
  const was = useRef(at)
  useEffect(() => {
    if (doc) {
      was.current = at
      return
    }
    const next = list[Math.min(was.current, list.length - 1)]
    if (next) onOpen(next.id)
    else onClose()
  }, [doc, at, list, onOpen, onClose])
  useEffect(() => setProblem(undefined), [openId])
  if (!doc) return null

  const go = (by: number) => list[at + by] && onOpen(list[at + by].id)
  const stored = isStoredFile(doc)
  const filing = isWaiting(doc)

  return (
    <dialog
      ref={ref}
      aria-label={`${fileTitle(doc)}, ${at + 1} of ${list.length}`}
      className="m-auto h-[min(92dvh,60rem)] w-[min(96vw,80rem)] max-w-none overflow-hidden rounded-card border border-line-strong bg-surface p-0 text-ink shadow-float backdrop:bg-black/50"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        // Arrow keys turn the page, except while typing in a field of the filing controls.
        if ((e.target as HTMLElement).closest('input, select, textarea')) return
        if (e.key === 'ArrowLeft') go(-1)
        if (e.key === 'ArrowRight') go(1)
      }}
    >
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
          <h2 className="min-w-0 flex-1 basis-40 truncate text-base font-semibold text-heading">{fileTitle(doc)}</h2>
          <span className="nums text-[13px] text-muted" aria-live="polite">
            {at + 1} of {list.length}
          </span>
          <Button variant="quiet" className="min-w-11 justify-center px-3" aria-label="Previous file" disabled={at === 0} onClick={() => go(-1)}>
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden />
            <span className="hidden sm:inline">Previous</span>
          </Button>
          <Button variant="quiet" className="min-w-11 justify-center px-3" aria-label="Next file" disabled={at === list.length - 1} onClick={() => go(1)}>
            <span className="hidden sm:inline">Next</span>
            <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
          </Button>
          {stored && <Button onClick={() => void downloadFile(doc).catch((e) => setProblem(reasonOf(e)))}>Download</Button>}
          <Button variant="quiet" className="min-w-11 justify-center px-3" aria-label="Close the preview" data-autofocus onClick={onClose}>
            <X size={20} strokeWidth={1.75} aria-hidden />
          </Button>
        </header>
        {problem && (
          <p role="alert" className="border-b border-line px-4 py-2 text-[13px] text-bad">
            {problem}
          </p>
        )}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <div className="min-h-[45dvh] min-w-0 flex-1 bg-surface-2 lg:min-h-0">
            {stored && canPreview(doc) ? (
              <Shown key={doc.id} doc={doc} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="max-w-sm text-sm text-ink-soft">
                  {stored ? 'This kind of file cannot be shown here. Download it to open it.' : doc.url ? 'This is a link. Nothing is stored for it.' : 'This is a name only. No file is stored for it.'}
                </p>
                {stored && (
                  <Button variant="primary" onClick={() => void downloadFile(doc).catch((e) => setProblem(reasonOf(e)))}>
                    Download
                  </Button>
                )}
                {!stored && doc.url && (
                  <a href={doc.url} target="_blank" rel="noreferrer" className="tap-link text-sm font-semibold text-accent underline">
                    Open the link
                  </a>
                )}
              </div>
            )}
          </div>
          <aside className="flex w-full shrink-0 flex-col gap-4 border-t border-line p-4 lg:w-[26rem] lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label={filing ? 'File it' : 'Details'}>
            {filing && (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-heading">File it</h3>
                <FilingRow key={doc.id} doc={doc} lockStudent={lockStudent && Boolean(doc.studentId)} />
              </section>
            )}
            {needsCheck(doc) && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">Filed without a person choosing the folder. Close this to move it, or to say it is in the right place.</p>}
            <FileDetails doc={doc} goneFromDrive={goneFromDrive?.(doc)} />
          </aside>
        </div>
      </div>
    </dialog>
  )
}
