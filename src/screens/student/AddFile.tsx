// "Add a file" on the student's own page: drop, pick, or take a photo. No
// login and no questions: the file goes straight to storage with a one-time
// token and the counselor's side sorts it. The student sees a confirmation and
// the names of the files added in this visit. The link can never list, open or
// download anything, so that list lives only in this page's memory.

import { useRef, useState } from 'react'
import { FILE_ACCEPT, FILE_TYPES_LABEL } from '../../../shared/files'
import { useFileDrop } from '../../components/files/useFileDrop'
import { Button, ProgressBar, Section, cx } from '../../components/ui'
import { studentLinkUpload } from '../../services/files'
import { useStore } from '../../store/store'

interface Item {
  key: string
  file: File
  stage: 'sending' | 'added' | 'failed'
  progress: number
  name?: string
  error?: string
}

export function AddFile({ counselorName }: { counselorName: string }) {
  // On the student's own page: by their link (a token), or signed in (no token; their session is the credential).
  const own = useStore((s) => s.mode === 'student_link')
  const token = useStore((s) => (s.mode === 'student_link' ? s.linkToken : undefined))
  const [items, setItems] = useState<Item[]>([])
  const pick = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const patch = (key: string, change: Partial<Item>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)))

  const send = async (key: string, file: File) => {
    if (!own) return
    patch(key, { stage: 'sending', progress: 0, error: undefined })
    try {
      const name = await studentLinkUpload(token, file, (progress) => patch(key, { progress }))
      patch(key, { stage: 'added', name })
    } catch (e) {
      patch(key, { stage: 'failed', error: e instanceof Error ? e.message : 'That did not work. Try again.' })
    }
  }
  const add = (files: File[]) => {
    for (const file of files) {
      const key = crypto.randomUUID()
      setItems((all) => [...all, { key, file, stage: 'sending', progress: 0 }])
      void send(key, file)
    }
  }
  const drop = useFileDrop(add)
  const added = items.filter((i) => i.stage === 'added')

  return (
    <Section title="Add a file">
      {!own ? (
        // The counselor's preview of this page: there is no link to upload through.
        <p className="text-caption text-muted">Students add files here from their own link.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {/* The whole block takes a dropped file. It is tinted only while one is over it. */}
          <div {...drop.handlers} className={cx('-mx-3 flex flex-col gap-3 rounded-control p-3', drop.over && 'bg-accent-soft')}>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => pick.current?.click()}>
                Choose a file
              </Button>
              <Button onClick={() => camera.current?.click()}>Take a photo</Button>
            </div>
            <p className="text-caption text-muted">
              Anything {counselorName} asked for. {FILE_TYPES_LABEL}. Up to 25 MB.
            </p>
            <input
              ref={pick}
              type="file"
              multiple
              accept={FILE_ACCEPT}
              className="sr-only"
              aria-label="Choose a file to add"
              onChange={(e) => {
                add([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
            <input
              ref={camera}
              type="file"
              accept="image/jpeg,image/png"
              capture="environment"
              className="sr-only"
              aria-label="Take a photo to add"
              onChange={(e) => {
                add([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
          </div>

          {items
            .filter((i) => i.stage !== 'added')
            .map((item) => (
              <div key={item.key} className="flex flex-col gap-1">
                <span className="text-row break-all">{item.file.name}</span>
                {item.stage === 'sending' ? (
                  <>
                    <ProgressBar label={`Sending ${item.file.name}`} done={item.progress} />
                    <span className="text-caption text-muted">{item.progress >= 1 ? 'Almost done…' : `Sending… ${Math.round(item.progress * 100)}%`}</span>
                  </>
                ) : (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-body min-w-0 flex-1 text-bad">Not added. {item.error}</p>
                    <div className="flex gap-2">
                      <Button onClick={() => void send(item.key, item.file)}>Try again</Button>
                      <Button variant="text" onClick={() => setItems((all) => all.filter((i) => i.key !== item.key))}>
                        Remove
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}

          {added.length > 0 && (
            <div role="status" className="text-body text-good">
              <p>
                {added.length === 1 ? 'Added. ' : `${added.length} files added. `}
                {counselorName} has {added.length === 1 ? 'it' : 'them'} now.
              </p>
              <ul className="text-caption mt-1 list-disc pl-5">
                {added.map((i) => (
                  <li key={i.key} className="break-all">
                    {i.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  )
}
