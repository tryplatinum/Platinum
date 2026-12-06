// One story of a student, as a counselor reads and changes it: on its own page
// (/app/students/:studentId/stories/:storyId) and, with the same content, in
// the peek. The layout is components/essays/workspace/StoryView.tsx; this file
// reads the story, keeps what the person types a moment after they stop, and
// says what each press does.
//
// A story is what a person wrote or kept. Nothing here calls a model, and a
// save never lays over a copy someone else changed since it was read: the
// server refuses it and the person is told.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { docFromText, type CameFrom, type EssayDoc, type LinkGroup, type LinkTarget, type Story } from '../../../../shared/essayWorkspace'
import { mergeIncoming } from '../../../../shared/essayMerge'
import { EssaySurface } from '../../../components/essays/editor/EssaySurface'
import { SelectionBar } from '../../../components/essays/editor/SelectionBar'
import { EssayToolbar } from '../../../components/essays/editor/Toolbar'
import { useEssayEditor } from '../../../components/essays/editor/useEssayEditor'
import { docPagePath, useDocPeek } from '../../../components/essays/workspace/docPeek'
import { LinkPicker } from '../../../components/essays/workspace/LinkPicker'
import { StoryView } from '../../../components/essays/workspace/StoryView'
import { Note } from '../../../components/ui'
import { linksBackend, readLinks } from '../../../services/essayLinks'
import { storiesBackend } from '../../../services/stories'
import { useData } from '../../../store/store'
import type { Student } from '../../../types'
import { LinkDialog } from './LinkDialog'

const SAVE_AFTER_MS = 1200
const RETRY_AFTER_MS = 8000
/** The server's refusal of a save made over a copy someone else has changed since. */
const changedElsewhere = (error: unknown) => (error as { status?: number } | null)?.status === 409 || (error instanceof Error && /changed somewhere else/i.test(error.message))
const blockId = () => crypto.randomUUID().slice(0, 8)

/** Where a link to a college or a meeting goes: its existing page. An essay or a story is the caller's (the peek). */
export function otherLinkPath(studentId: string, target: LinkTarget): string | undefined {
  if (target.kind === 'college') return `/app/students/${studentId}?tab=colleges`
  if (target.kind === 'meeting') return `/app/students/${studentId}/meetings/${target.id}`
  return undefined
}

type Saving = 'saved' | 'saving' | 'failed'
const SAVE_WORDS: Record<Saving, string> = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved' }

export function StoryDoc({ student, storyId, where, back, onGone }: { student: Student; storyId: string; where: 'page' | 'peek'; back?: { label: string; onBack: () => void }; /** The story was dropped or removed, or cannot be read. */ onGone: () => void; }) {
  const data = useData()
  const navigate = useNavigate()
  const peek = useDocPeek(student.id)
  const [story, setStory] = useState<Story>()
  const [missing, setMissing] = useState(false)
  const [links, setLinks] = useState<LinkGroup[]>([])
  const [saving, setSaving] = useState<Saving>('saved')
  const [problem, setProblem] = useState<string>()
  const [dialog, setDialog] = useState<'link'>()
  const [picking, setPicking] = useState<{ x: number; y: number }>()

  // What the server last answered: the copy a save is made over, and its text, which a save refused as changed is put together with.
  const stamp = useRef<string | undefined>(undefined)
  const base = useRef<EssayDoc | undefined>(undefined)
  /** The text as the person last changed it. Kept here, not asked of the editor: on the way out the editor is already gone. */
  const latest = useRef<EssayDoc | undefined>(undefined)
  /** There are words the server has not answered for. Cleared only by a save that held them. */
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const docNow = useRef<() => EssayDoc>(() => ({ blocks: [] }))
  const showDoc = useRef<(doc: EssayDoc) => void>(() => undefined)
  const loaded = useRef(false)
  const sent = useRef('')
  const gone = useRef(false)

  /** One save after another, each over the copy the one before it answered. `text`: the story's words go too. */
  const save = useCallback(
    (edit: { title?: string; text?: boolean }) => {
      setSaving('saving')
      chain.current = chain.current.then(async () => {
        // The words are read when the save starts, never from an editor that has been taken down, and never an empty story over a written one.
        const body = edit.text ? latest.current : undefined
        if (edit.text && (!body || body.blocks.length === 0)) return
        const send = async () => {
          const saved = await storiesBackend().edit(storyId, { ...(edit.title !== undefined ? { title: edit.title } : {}), ...(body ? { bodyRich: body } : {}), updatedAt: stamp.current })
          stamp.current = saved.updatedAt
          if (body) base.current = body
          return saved
        }
        try {
          let saved: Story
          try {
            saved = await send()
          } catch (error) {
            if (!changedElsewhere(error)) throw error
            // Someone else saved it since it was read: their paragraphs are taken in beside the person's own, and the save is made again over that copy.
            const theirs = await storiesBackend().get(storyId)
            stamp.current = theirs.updatedAt
            if (body && base.current) {
              const merged = mergeIncoming({ base: base.current, mine: latest.current ?? body, theirs: theirs.bodyRich ?? docFromText(theirs.body, blockId) }).doc
              latest.current = merged
              if (!gone.current) showDoc.current(merged)
              saved = await storiesBackend().edit(storyId, { ...(edit.title !== undefined ? { title: edit.title } : {}), bodyRich: merged, updatedAt: stamp.current })
              stamp.current = saved.updatedAt
              base.current = merged
            } else saved = await send()
          }
          if (body && JSON.stringify(latest.current?.blocks) === JSON.stringify(body.blocks)) dirty.current = false
          if (gone.current) return
          setStory((was) => (was ? { ...was, title: saved.title, updatedAt: saved.updatedAt } : was))
          setProblem(undefined)
          setSaving(dirty.current ? 'saving' : 'saved')
        } catch (error) {
          if (gone.current) return
          setSaving('failed')
          setProblem(`${error instanceof Error && error.message ? error.message : 'The story could not be saved.'} Your words are still here, and Platinum tries again in a moment.`)
          // Tried again while the page is open; leaving tries once more.
          clearTimeout(timer.current)
          timer.current = setTimeout(() => saveTextRef.current(), RETRY_AFTER_MS)
        }
      })
      return chain.current
    },
    [storyId],
  )
  const saveText = useCallback(() => {
    clearTimeout(timer.current)
    if (!dirty.current) return
    void save({ text: true })
  }, [save])
  const saveTextRef = useRef(saveText)
  saveTextRef.current = saveText

  const { editor, now, handle } = useEssayEditor({
    doc: { blocks: [] },
    groups: 'page',
    editable: Boolean(story),
    placeholder: 'What happened, in a few lines',
    onChange: (doc) => {
      // Only words that differ from the copy read or last sent are a change: opening a story saves nothing.
      const text = JSON.stringify(doc.blocks)
      if (!loaded.current || text === sent.current) return
      sent.current = text
      latest.current = doc
      dirty.current = true
      setSaving('saving')
      clearTimeout(timer.current)
      timer.current = setTimeout(saveText, SAVE_AFTER_MS)
    },
    onLinkKey: () => setDialog('link'),
  })
  docNow.current = handle.getDoc
  showDoc.current = (doc) => {
    handle.setDoc(doc)
    sent.current = JSON.stringify(handle.getDoc().blocks)
  }

  const readLinksNow = useCallback(() => void readLinks('story', storyId).then(setLinks), [storyId])
  const setDoc = handle.setDoc
  useEffect(() => {
    let live = true
    storiesBackend()
      .get(storyId)
      .then((read) => {
        if (!live) return
        stamp.current = read.updatedAt
        base.current = read.bodyRich ?? docFromText(read.body, blockId)
        setStory(read)
        setDoc(read.bodyRich ?? docFromText(read.body, blockId))
        // After the editor has drawn it: what it holds now is the copy that was read.
        queueMicrotask(() => {
          sent.current = JSON.stringify(docNow.current().blocks)
          loaded.current = true
        })
      })
      .catch(() => live && setMissing(true))
    readLinksNow()
    return () => {
      live = false
    }
  }, [storyId, setDoc, readLinksNow])

  // Leaving with words not yet kept: they are saved on the way out.
  useEffect(() => {
    gone.current = false
    return () => {
      saveText()
      gone.current = true
    }
  },
  [saveText])

  if (missing) {
    return (
      <div className="p-5">
        <Note tone="warn" role="alert">
          This story is not here any more. It may have been removed.
        </Note>
      </div>
    )
  }
  if (!story) return null

  const act = async (run: () => Promise<unknown>, failed: string) => {
    setProblem(undefined)
    try {
      await run()
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : failed)
    }
  }
  const from: CameFrom = { label: story.title, to: docPagePath(student.id, { kind: 'story', id: story.id }) }
  const openLink = (target: LinkTarget) => {
    if (target.kind === 'essay' || target.kind === 'story') return peek.open({ kind: target.kind, id: target.id }, from)
    const to = otherLinkPath(student.id, target)
    if (to) void navigate(to)
  }
  const usedIn = (links.find((g) => g.name === 'Used in')?.items ?? []).filter((t) => t.kind === 'essay').map((t) => ({ id: t.id, name: t.title, ...(t.note === 'In the draft' ? { inDraft: true } : t.note === 'Planned' ? { inDraft: false } : {}) }))
  const byStudent = story.source === 'student'
  const essays = data.documents.filter((d) => d.kind === 'essay' && d.studentId === student.id)

  return (
    <>
      <StoryView
        where={where}
        back={back}
        title={story.title}
        onTitle={(title) => void save({ title })}
        toolbar={where === 'page' ? <EssayToolbar now={now} handle={handle} groups="page" railOpen={false} onComment={() => undefined} onLink={() => setDialog('link')} side="counselor" /> : undefined}
        save={SAVE_WORDS[saving]}
        sourceLabel={story.sourceLabel}
        onOpenSource={story.source === 'meeting' && story.meetingId ? () => void navigate(`/app/students/${student.id}/meetings/${story.meetingId}`) : undefined}
        suggested={
          story.status === 'suggested'
            ? {
                onKeep: () => void act(async () => setStory(await storiesBackend().keep(story.id)), 'The story could not be kept. Try again.'),
                onDrop: () => void act(async () => (await storiesBackend().drop(story.id), onGone()), 'The story could not be dropped. Try again.'),
              }
            : undefined
        }
        visibility={{
          studentFirstName: student.firstName,
          canSee: story.studentCanSee,
          locked: byStudent,
          onChange: (canSee) =>
            void act(async () => {
              const shown = await storiesBackend().show(story.id, canSee)
              stamp.current = shown.updatedAt
              setStory((was) => (was ? { ...was, studentCanSee: shown.studentCanSee, updatedAt: shown.updatedAt } : was))
            }, 'That could not be changed. Try again.'),
        }}
        usedIn={usedIn}
        onOpenEssay={(id) => openLink({ kind: 'essay', id, title: '' })}
        links={links}
        onOpenLink={openLink}
        onAddLink={() => setPicking({ x: window.innerWidth - 320, y: 56 })}
        onRemoveLink={(target) => target.linkId && void act(async () => (await linksBackend().remove(target.linkId!), readLinksNow()), 'The link could not be removed. Try again.')}
        onRemove={byStudent ? undefined : () => void act(async () => (await storiesBackend().drop(story.id), onGone()), 'The story could not be removed. Try again.')}
      >
        {problem && (
          <div className="mb-3">
            <Note tone="warn" role="alert">
              {problem}
            </Note>
          </div>
        )}
        <EssaySurface editor={editor} groups="page" label={`${story.title}, the story`} />
        <SelectionBar now={now} handle={handle} onLink={() => setDialog('link')} />
      </StoryView>
      {dialog === 'link' && <LinkDialog current={now.link} onSet={(href) => handle.setLink(href)} onClose={() => setDialog(undefined)} />}
      {picking && (
        <LinkPicker
          at={picking}
          stories={[]}
          essays={essays.map((e) => ({ id: e.id, name: e.name }))}
          onClose={() => setPicking(undefined)}
          onPick={(target) => {
            setPicking(undefined)
            // An essay picked from a story's list uses the story.
            void act(async () => (await linksBackend().add({ kind: 'essay', id: target.id }, { kind: 'story', id: story.id }, 'uses'), readLinksNow()), 'The link could not be made. Try again.')
          }}
        />
      )}
    </>
  )
}
