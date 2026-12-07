// One essay on its own page (/app/students/:studentId/essays/:essayId): the
// header, the toolbar, the draft in Platinum's editor, and the rail with Chat,
// Plan and Assistant. The layout is the shared shell
// (components/essays/workspace/EssayPage.tsx); this file gives it the essay.
//
// Where the essay is kept is decided underneath (useEssayDocument): a Google
// Doc the counselor's own connection writes, or Platinum's own versions. A
// comment or a suggested edit a counselor makes is held and reaches nobody
// until the review is sent. Platinum never writes or rewrites essay text:
// everything in the essay is what a person typed or pasted.
//
// A person's place is in the address: `tab` (the rail), `compare` (two
// versions in the middle), `doc` and `peek`.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { heldItems } from '../../../../shared/essayHeld'
import { diffCounts, wordDiff, type EssayVersion } from '../../../../shared/essays'
import { NOT_DOC_LINE, RAIL_TABS, essayStage, planProgress, readCompare, turnOf, type CameFrom, type EssayDoc, type EssayVersionFact, type LinkGroup, type LinkTarget, type RailTab } from '../../../../shared/essayWorkspace'
import { EssayThread } from '../../../components/essays/EssayThread'
import { WordDiffView } from '../../../components/essays/WordDiffView'
import { CommentBox, CommentCard } from '../../../components/essays/editor/CommentCard'
import { EssaySurface } from '../../../components/essays/editor/EssaySurface'
import { PromptLine } from '../../../components/essays/editor/PromptLine'
import { SelectionBar } from '../../../components/essays/editor/SelectionBar'
import { SuggestionCard } from '../../../components/essays/editor/SuggestionCard'
import { EssayToolbar } from '../../../components/essays/editor/Toolbar'
import type { Zoom } from '../../../components/essays/editor/types'
import { essayDraftKey } from '../../../components/essays/essayDraft'
import { versionAuthor, whenSaved } from '../../../components/essays/history'
import { HELD_COMMENT } from '../../../components/essays/docSync'
import { EssaySession } from '../../../components/essays/session'
import { useDocPeek } from '../../../components/essays/workspace/docPeek'
import { EssayPage } from '../../../components/essays/workspace/EssayPage'
import { LinkPicker } from '../../../components/essays/workspace/LinkPicker'
import { HeldComments, unsentLine } from '../../../components/essays/workspace/held'
import { ReviewNotSent, SendReviewDialog } from '../../../components/essays/workspace/Review'
import { safeHref } from '../../../../shared/safeUrl'
import { CHAT_POLL_MS, useChatPolling } from '../../../components/essays/workspace/useChatPolling'
import { counselorActs, reviewCounts, useReviews } from '../../../components/essays/workspace/useReviews'
import { useEssayDocument } from '../../../components/essays/workspace/useEssayDocument'
import type { MenuItem } from '../../../components/files/browser/Menu'
import { Button, Field, IconButton, Modal, ModalFooter, Note, cx, inputClass, usePageTitle, useToast } from '../../../components/ui'
import { findStudent, fullName } from '../../../lib/derive'
import { monthDay, plural } from '../../../lib/essayProgress'
import { draftScope } from '../../../lib/unsaved'
import { sawEssay } from '../../../services/essayActivity'
import { essayDocBackend } from '../../../services/essayDoc'
import { reviewsBackend } from '../../../services/essayReviews'
import { linksBackend, readLinks } from '../../../services/essayLinks'
import { essayBackend } from '../../../services/essays'
import { keepSignedInWhile } from '../../../services/idle'
import { savedCommentLabel, savedCommentsBackend } from '../../../services/savedComments'
import { setSharedWithStudent } from '../../../services/sharing'
import { readStories } from '../../../services/stories'
import { useData, useStore } from '../../../store/store'
import type { Student, StudentDocument } from '../../../types'
import { DocPeek } from './DocPeek'
import { EssayAssistant } from './EssayAssistant'
import { LinkDialog } from './LinkDialog'
import { PlanRail } from './PlanRail'
import { usePlanDoc } from './usePlanDoc'

const ZOOMS: { zoom: Zoom; label: string }[] = [
  { zoom: 'fit', label: 'Zoom: Fit' },
  { zoom: 100, label: 'Zoom: 100%' },
  { zoom: 125, label: 'Zoom: 125%' },
  { zoom: 150, label: 'Zoom: 150%' },
]

/** Between 768px and 1100px the rail starts folded. */
const railStartsOpen = () => typeof window === 'undefined' || window.innerWidth > 1100

type Dialog = 'share' | 'name' | 'link' | 'find' | 'move' | 'review'

export default function EssayWorkspace() {
  const data = useData()
  const account = useStore((s) => s.account)
  const { studentId, essayId } = useParams()
  const student = findStudent(data, studentId)
  const essay = data.documents.find((d) => d.id === essayId && d.studentId === student?.id && d.kind === 'essay')
  usePageTitle(essay ? essay.name : 'Essay')
  if (!student) return <Navigate to="/app/students" replace />
  if (!essay) return <Navigate to={`/app/students/${student.id}?tab=essays`} replace />
  if (account.status !== 'ready') return null
  return <Workspace key={essay.id} student={student} essay={essay} me={{ firmId: account.firmId, userId: account.userId, owner: account.role === 'owner' }} />
}

function Workspace({ student, essay, me }: { student: Student; essay: StudentDocument; me: { firmId: string; userId: string; owner: boolean } }) {
  const data = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const peek = useDocPeek(student.id)
  const firmMembers = data.firm.members
  const members = useMemo(() => (firmMembers ? { ...firmMembers, [me.userId]: firmMembers[me.userId] ?? 'You' } : undefined), [firmMembers, me.userId])
  const myName = firmMembers?.[me.userId]
  const draftKey = essayDraftKey(draftScope(me.firmId, me.userId), essay.id)

  const session = useMemo(
    () => new EssaySession({ backend: essayBackend(), writer: { firmId: me.firmId, userId: me.userId }, studentId: student.id, documentId: essay.id, draftKey }),
    [me.firmId, me.userId, student.id, essay.id, draftKey],
  )
  const snap = useSyncExternalStore(session.subscribe, () => session.snapshot)
  const held = useMemo(() => new HeldComments(`${draftKey}.held`), [draftKey])
  const heldComments = useSyncExternalStore(held.subscribe, () => held.all)

  // The session: the versions and the chat for every essay, and the saving of one kept in Platinum.
  useEffect(() => {
    void session.load().then(() => session.snapshot.load === 'ready' && sawEssay(essay.id))
    const timer = window.setInterval(() => void session.tick(), 1000)
    // Signing out at the idle limit waits for an essay save that is on its way (services/idle.ts).
    const release = keepSignedInWhile({ pending: () => session.dirty || session.snapshot.save === 'saving', settle: () => session.leave() })
    const hidden = () => document.visibilityState === 'hidden' && void session.leave()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', hidden)
    return () => {
      window.clearInterval(timer)
      release()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', hidden)
      void session.leave()
    }
  }, [session, essay.id])

  // ── The person's place ─────────────────────────────────────────────────────
  const tabParam = params.get('tab') as RailTab | null
  const tab: RailTab = tabParam && RAIL_TABS.includes(tabParam) ? tabParam : 'chat'
  const compare = readCompare(params.get('compare'))
  const setParam = useCallback(
    (name: string, value: string | undefined) => {
      const next = new URLSearchParams(params)
      if (value === undefined) next.delete(name)
      else next.set(name, value)
      setParams(next, { replace: true })
    },
    [params, setParams],
  )
  const [railOpen, setRailOpen] = useState(railStartsOpen)
  // New chat items every 5 seconds while the Chat tab is on screen; none while it is not.
  const pollChat = useCallback(() => session.poll(), [session])
  useChatPolling(pollChat, CHAT_POLL_MS.counselor, railOpen && tab === 'chat')
  const [focus, setFocus] = useState(false)
  const [dialog, setDialog] = useState<Dialog>()
  const [commenting, setCommenting] = useState<{ quote: string; before: string; top: number }>()
  const [threadDraft, setThreadDraft] = useState('')
  const [saved, setSaved] = useState<string[]>([])
  const [links, setLinks] = useState<LinkGroup[]>([])
  const [linksTurn, setLinksTurn] = useState(0)
  const [linking, setLinking] = useState<{ stories: { id: string; title: string }[] }>()
  const savedChips = useMemo(() => saved.map((text) => ({ label: savedCommentLabel(text), text })), [saved])

  useEffect(() => {
    let live = true
    void savedCommentsBackend()
      .list()
      .then((list) => live && setSaved(list))
    void readLinks('essay', essay.id).then((groups) => live && setLinks(groups))
    return () => {
      live = false
    }
  }, [essay.id, linksTurn])

  // ── The essay ──────────────────────────────────────────────────────────────
  const [mode, setMode] = useState<'editing' | 'suggesting'>('suggesting')
  const openComment = useRef<() => void>(() => {})
  const doc = useEssayDocument({
    documentId: essay.id,
    draftKey,
    session,
    limit: { unit: 'words', ...(essay.wordLimit ? { max: essay.wordLimit } : {}) },
    who: myName,
    mode,
    canWrite: !compare,
    onLinkKey: () => setDialog('link'),
    onCommentKey: () => openComment.current(),
    onFindKey: () => setDialog('find'),
  })
  const { now, handle, kept } = doc
  // The toolbar's mode menu changes the editor; the page keeps what was chosen.
  useEffect(() => setMode(now.mode), [now.mode])
  // A counselor opens a student's essay in Suggesting, wherever it is kept. What they suggest is held on
  // this device until the review is sent.

  // A new essay: its Google Doc is made in the counselor's Drive, once. If it cannot be, the essay stays in Platinum.
  const making = useRef(false)
  const [notDoc, setNotDoc] = useState<string>()
  useEffect(() => {
    if (params.get('new') !== '1' || !kept || making.current) return
    making.current = true
    const done = () => setParam('new', undefined)
    if (kept.where !== 'platinum') return done()
    // It cannot be a Google Doc: the page says why, once, instead of keeping it in Platinum without a word.
    if (!kept.canMove) {
      setNotDoc(NOT_DOC_LINE[kept.whyNot ?? 'connect'])
      return done()
    }
    void essayDocBackend()
      .make(essay.id)
      .then(() => doc.reload())
      .catch((error: unknown) => setNotDoc(`The Google Doc could not be made, so this essay is kept in Platinum for now. ${error instanceof Error && error.message ? error.message : ''} You can try again from More, Move to Google Doc.`.replace(/\s+/g, ' ')))
      .finally(done)
    // Once, when the place is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept?.where])

  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocus(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus])

  // Where a card sits: beside the words, in the space to the right of the column.
  const scroller = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ top: number; right: number; shift: number; width?: number }>()
  const openBox = now.open?.box
  const anchorTop = commenting ? undefined : openBox?.top
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || (anchorTop === undefined && !commenting)) return setPlace(undefined)
    const rect = el.getBoundingClientRect()
    const top = commenting ? commenting.top : anchorTop! - rect.top + el.scrollTop - 8
    // 258px of card (232 and its padding) and 20px from the column, as in the reference. Where the margin is narrower than that, the column
    // moves left for as long as the card is open, as far as its own margin allows, so the card is beside the words and not on them.
    // At Fit the column is also drawn smaller, to the room there is and down to 360px, so the card is never on the words
    // and every line still breaks where it does in the doc.
    const paper = now.zoom === 'fit' ? Math.min(680, Math.max(360, el.clientWidth - 306)) : (624 * now.zoom) / 100
    const margin = Math.max(0, (el.clientWidth - paper) / 2)
    const shift = Math.min(Math.max(0, 290 - margin), Math.max(0, margin - 16))
    setPlace({ top: Math.max(8, top), right: Math.max(12, margin + shift - 278), shift, ...(now.zoom === 'fit' && paper < 680 ? { width: paper } : {}) })
  }, [anchorTop, commenting, now.zoom])

  // The column moved: the editor works out again where the selection and the open card are.
  const shifted = place?.shift ?? 0
  useEffect(() => {
    window.dispatchEvent(new Event('resize'))
  }, [shifted, place?.width])

  const startComment = useCallback(() => {
    const picked = handle.selectedQuote()
    const el = scroller.current
    if (!picked || !el || !now.selection) return
    setCommenting({ ...picked, top: now.selection.top - el.getBoundingClientRect().top + el.scrollTop - 8 })
  }, [handle, now.selection])
  openComment.current = startComment

  const postComment = async (body: string) => {
    if (!commenting) return
    if (kept?.where === 'platinum') {
      // An essay kept in Platinum: the comment is PR 81's, on the saved text.
      const text = handle.cleanText().text
      const at = text.indexOf(commenting.before + commenting.quote)
      const start = at >= 0 ? at + commenting.before.length : text.indexOf(commenting.quote)
      const made = start >= 0 ? await session.comment(start, start + commenting.quote.length, body) : undefined
      if (!made || made === 'not_saved') return toast('The comment was not saved. Try again.')
      handle.anchorComment(made.id)
    } else {
      const id = `${HELD_COMMENT}${crypto.randomUUID()}`
      if (!handle.anchorComment(id)) return
      held.add({ id, quote: commenting.quote, before: commenting.before, body, at: new Date().toISOString() })
      setCommenting(undefined)
      handle.show('comment', id)
      return
    }
    setCommenting(undefined)
  }

  const saveComment = async (text: string) => {
    try {
      await savedCommentsBackend().add(me.firmId, me.userId, text.slice(0, 300))
      setSaved(await savedCommentsBackend().list())
    } catch (problem) {
      toast(problem instanceof Error ? problem.message : 'The comment was not saved. Try again.')
    }
  }

  // What the open card shows.
  const editorDoc: EssayDoc | undefined = now.open || heldComments.length > 0 ? handle.getDoc() : undefined
  const heldEdits = useMemo(() => {
    const ids = new Set<string>()
    for (const b of editorDoc?.blocks ?? []) if (b.type === 'paragraph') for (const r of b.runs) if (r.suggestion?.held) ids.add(r.suggestion.id)
    return ids.size
    // Counted again whenever the editor's count or its open card moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now.count, now.open, heldComments.length])
  const card = (() => {
    if (!now.open || !place || commenting) return null
    const style = { top: place.top, right: place.right }
    const id = now.open.ids[0]
    if (now.open.kind === 'suggestion') {
      let removed = ''
      let added = ''
      let mark: { who?: string; at?: string; held?: boolean } | undefined
      for (const b of editorDoc?.blocks ?? []) {
        if (b.type !== 'paragraph') continue
        for (const r of b.runs) {
          if (r.suggestion?.id !== id) continue
          mark = r.suggestion
          if (r.suggestion.kind === 'insert') added += r.text
          else removed += r.text
        }
      }
      if (!mark) return null
      const thread = doc.sync.threads.find((t) => t.kind === 'suggestion' && t.googleId === id)
      return (
        <SuggestionCard
          className="absolute z-10"
          style={style}
          who={mark.held ? 'You' : (thread?.authorIsReader ? 'You' : (mark.who ?? thread?.authorName ?? 'Someone'))}
          when={mark.at ? whenSaved(mark.at) : ''}
          removed={removed}
          added={added}
          state={mark.held ? 'held' : 'open'}
          onRemove={mark.held ? () => (handle.dropSuggestion(id), handle.closeCard()) : undefined}
          onClose={handle.closeCard}
        />
      )
    }
    const mine = heldComments.find((c) => now.open!.ids.includes(c.id))
    if (mine) {
      return (
        <CommentCard
          className="absolute z-10"
          style={style}
          who="You"
          when={whenSaved(mine.at)}
          text={mine.body}
          replies={[]}
          state="held"
          onRemove={() => {
            handle.dropComment(mine.id)
            held.remove(mine.id)
            handle.closeCard()
          }}
          onSaveComment={(text) => void saveComment(text)}
          onClose={handle.closeCard}
        />
      )
    }
    const thread = doc.sync.threads.find((t) => t.kind === 'comment' && now.open!.ids.includes(t.googleId))
    if (thread) {
      const name = (t: { authorIsReader?: boolean; authorName?: string }) => (t.authorIsReader ? 'You' : (t.authorName ?? 'Someone'))
      return (
        <CommentCard
          className="absolute z-10"
          style={style}
          who={name(thread)}
          when={thread.createdAt ? whenSaved(thread.createdAt) : ''}
          text={thread.comment ?? ''}
          replies={thread.replies.map((r) => ({ who: name(r), when: whenSaved(r.at), text: r.body }))}
          state={thread.resolved ? 'resolved' : 'open'}
          onSaveComment={(text) => void saveComment(text)}
          onClose={handle.closeCard}
        />
      )
    }
    const own = session.threads().find((t) => now.open!.ids.includes(t.root.id))
    if (!own) return null
    const who = (c: { kind: string; authorUser?: string }) => (c.kind === 'student' ? student.firstName : c.authorUser === me.userId ? 'You' : ((c.authorUser && members?.[c.authorUser]) ?? 'A counselor'))
    return (
      <CommentCard
        className="absolute z-10"
        style={style}
        who={who(own.root)}
        when={whenSaved(own.root.createdAt)}
        text={own.root.body}
        replies={own.replies.map((r) => ({ who: who(r), when: whenSaved(r.createdAt), text: r.body }))}
        state={own.root.resolvedAt ? 'resolved' : 'open'}
        onReply={(text) => void session.reply(own.root, text)}
        onResolve={() => void session.resolve(own.root.id, true)}
        onSaveComment={(text) => void saveComment(text)}
        onClose={handle.closeCard}
      />
    )
  })()

  // ── The header ─────────────────────────────────────────────────────────────
  const stage = essayStage({ status: essay.status, hasText: now.count > 0 || snap.versions.length > 0, hasPlan: false })
  const turn = turnOf(essay.status)
  const others = data.documents
    .filter((d) => d.studentId === student.id && d.kind === 'essay')
    .map((d) => ({ id: d.id, name: d.name, stage: essayStage({ status: d.status, hasText: Boolean(d.drafts?.length) || d.id === essay.id, hasPlan: false }), current: d.id === essay.id }))
  const google = kept?.where === 'google' ? kept : undefined
  // The address the doc was shared with in this sitting: the dialog opens on it again. Empty: sharing was stopped.
  const [sharedTo, setSharedTo] = useState<string>()
  const more: MenuItem[] = [
    { label: essay.sharedWithStudent ? `Shared with ${student.firstName}` : `Share with ${student.firstName}`, onChoose: () => setDialog('share') },
    ...(google ? [{ label: 'Open in Google Docs', href: google.url }, { label: 'Version history in Google Docs', href: google.url, hint: 'In the doc: File, then Version history.' }] : []),
    {
      label: 'Copy for the application',
      divide: true,
      onChoose: async () => {
        const { text, count } = handle.cleanText()
        try {
          await navigator.clipboard.writeText(text)
          toast(`Copied ${count.toLocaleString('en-US')} ${plural(count, now.limit.unit === 'words' ? 'word' : 'character')}.`)
        } catch {
          toast('The browser did not allow copying. Select the essay and copy it.')
        }
      },
    },
    { label: 'Name this version', disabled: !snap.base, onChoose: () => setDialog('name') },
    { label: now.reading === 'off' ? 'Read aloud' : 'Stop reading', hint: now.reading === 'off' ? undefined : 'Space pauses.', onChoose: () => (now.reading === 'off' ? handle.readAloud() : handle.stopReading()) },
    { label: 'Find and replace', onChoose: () => setDialog('find') },
    ...ZOOMS.map((z, i) => ({ label: z.label, current: now.zoom === z.zoom, divide: i === 0, onChoose: () => handle.setZoom(z.zoom) })),
    { label: focus ? 'Leave focus' : 'Focus', hint: focus ? undefined : 'Esc leaves it.', divide: true, onChoose: () => setFocus(!focus) },
    ...(kept?.where === 'platinum' ? [{ label: 'Move to Google Doc', divide: true, disabled: !kept.canMove, hint: kept.canMove ? undefined : kept.whyNot === 'off' ? 'Google Docs are switched off for this Platinum.' : kept.whyNot === 'setup' ? 'Google Docs are not set up for this Platinum yet.' : 'Connect Google Drive in Settings first.', onChoose: () => setDialog('move') }] : []),
  ]

  // From inside the essay a link opens in the peek, so the person keeps their place.
  const here: CameFrom = { label: essay.name, to: `${location.pathname}${location.search}` }
  const openLink = (target: LinkTarget) => {
    if (target.kind === 'essay' || target.kind === 'story') peek.open({ kind: target.kind, id: target.id }, here)
    else if (target.kind === 'college') navigate(`/app/colleges/${target.id}`)
    else navigate(`/app/meetings/${target.id}`)
  }
  const changeLinks = async (run: () => Promise<unknown>, failed: string) => {
    try {
      await run()
    } catch (error) {
      toast(error instanceof Error && error.message ? error.message : failed)
    }
    setLinksTurn((n) => n + 1)
  }

  // ── The plan page: it takes the middle while `doc=plan` is in the address, so Back returns to the draft ──
  const planOpen = params.get('doc') === 'plan'
  const showPlan = (open: boolean, saved = false) => {
    const next = new URLSearchParams(params)
    if (open) next.set('doc', 'plan')
    else next.delete('doc')
    next.delete('compare')
    // After `Save plan` the rail is on Plan, where what was saved shows.
    if (saved) {
      next.set('tab', 'plan')
      setRailOpen(true)
    }
    setParams(next)
  }
  const plan = usePlanDoc({ student, essay, active: planOpen, onLeave: (saved) => showPlan(false, saved), onStory: (id) => peek.open({ kind: 'story', id }, here), onSaved: () => setLinksTurn((n) => n + 1), fresh: params.get('new') === '1' })

  // The pill follows the open step when there is one (whose it is, and when), and the essay's status otherwise.
  const openStep = plan.plan?.step && !plan.plan.step.done ? plan.plan.step : undefined
  const whose = openStep?.whose ?? turn
  const turnDue = openStep?.due ? ` · due ${monthDay(openStep.due)}` : ''
  const planCount = planProgress(plan.plan?.builtAt ? plan.plan.points : [])

  // ── A comparison of two versions ───────────────────────────────────────────
  const ordered = useMemo(() => [...snap.versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [snap.versions])
  const pair = compare ? { from: ordered.find((v) => v.id === compare.from), to: ordered.find((v) => v.id === compare.to) } : undefined
  const comparing = pair?.to ? { from: pair.from, to: pair.to, at: ordered.indexOf(pair.to) } : undefined
  const stepCompare = (by: 1 | -1) => {
    if (!comparing) return
    const to = ordered[comparing.at + by]
    const from = ordered[comparing.at + by - 1]
    if (to && from) setParam('compare', `${from.id}..${to.id}`)
  }
  const compareBar = comparing && (
    <div className="flex h-9 shrink-0 items-center gap-3 whitespace-nowrap border-b border-line bg-surface-2 px-5">
      <span className="text-label text-heading">
        {comparing.from ? `${monthDay(comparing.from.createdAt)} compared with ${monthDay(comparing.to.createdAt)}` : monthDay(comparing.to.createdAt)}
      </span>
      <span className="text-caption min-w-0 truncate text-muted">
        {(() => {
          const c = diffCounts(wordDiff(comparing.from?.body ?? '', comparing.to.body))
          const to = comparing.to
          return `${c.added} added, ${c.removed} cut · ${to.source === 'import' ? 'imported' : `by ${to.source === 'student' ? student.firstName : versionAuthor(to, members, student.firstName)}`}`
        })()}
      </span>
      <span className="flex-1" />
      <IconButton size="sm" className="size-7!" label="Version before" disabled={comparing.at < 2} onClick={() => stepCompare(-1)}>
        <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
      </IconButton>
      <IconButton size="sm" className="size-7!" label="Version after" disabled={comparing.at >= ordered.length - 1} onClick={() => stepCompare(1)}>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
      </IconButton>
      <Button size="sm" onClick={() => setParam('compare', undefined)}>
        Back to the draft
      </Button>
    </div>
  )

  // The doc's own address, opened in a new tab only once it has passed the rule for a followable address.
  const docHref = google ? safeHref(google.url) : undefined
  const unsent = unsentLine(heldComments.length, heldEdits)
  // Sent reviews: a card in the chat, opened in the Chat tab's place.
  const reviews = useReviews({
    side: 'counselor',
    essayId: essay.id,
    load: () => reviewsBackend().list(essay.id).then((r) => r.reviews, () => undefined),
    settle: (itemId, act, body) => reviewsBackend().settle(itemId, act, body).then((item) => (act === 'drop' ? undefined : item)),
    acts: counselorActs,
    onShow: (item) => void (item.googleId && handle.show(item.kind, item.googleId)),
    tick: `${snap.comments.length}:${doc.sync.threads.length}`,
  })
  const [sending, setSending] = useState(false)
  const [sendProblem, setSendProblem] = useState<string>()
  const toSend = () => heldItems(handle.getDoc(), heldComments)
  // `Send review`: the held comments and suggested edits leave this device in the one request the counselor pressed.
  const sendReview = async (line: string) => {
    const { ids, items } = toSend()
    if (items.length === 0 || sending) return
    setSending(true)
    setSendProblem(undefined)
    try {
      const sent = await reviewsBackend().send(essay.id, items, line || undefined)
      const comments = heldComments.length
      for (const c of heldComments) {
        handle.dropComment(c.id)
        held.remove(c.id)
      }
      for (const id of ids.slice(comments)) handle.dropSuggestion(id)
      handle.closeCard()
      reviews.add(sent)
      const went = sent.items.filter((i) => i.state !== 'text_changed')
      if (went.length > 0) session.took([{ id: sent.id, studentId: student.id, documentId: essay.id, versionId: snap.base?.id ?? '', startOffset: 0, endOffset: 0, quote: '', body: sent.line ?? reviewCounts(went), kind: 'counselor', authorUser: me.userId, createdAt: sent.sentAt }])
      setDialog(undefined)
      const lost = sent.items.length - went.length
      toast(lost > 0 ? `Review sent. ${lost} ${lost === 1 ? 'item was' : 'items were'} not written because the text changed.` : 'Review sent.')
    } catch (problem) {
      setSendProblem(problem instanceof Error && problem.message ? problem.message : 'The review was not sent. Try again.')
    } finally {
      setSending(false)
    }
  }
  const names = useMemo(() => ({ members, studentFirstName: student.firstName }), [members, student.firstName])
  const readOnly = google && !google.write
  // Reached from another document: Back names it and returns to it.
  const cameFrom = (location.state as { from?: CameFrom } | null)?.from

  return (
    <EssayPage
      header={{
        side: 'counselor',
        back: cameFrom ? { label: `Back to ${cameFrom.label}`, onBack: () => navigate(cameFrom.to) } : { label: `Back to ${fullName(student)}, Essays`, onBack: () => navigate(`/app/students/${student.id}?tab=essays`) },
        name: essay.name,
        others,
        onOpenOther: (id) => navigate(`/app/students/${student.id}/essays/${id}`),
        student: { name: fullName(student), onOpen: () => navigate(`/app/students/${student.id}`) },
        target: essay.target,
        stage,
        turn: whose === 'student' ? `${student.firstName}${student.firstName.endsWith('s') ? '’' : '’s'} turn${turnDue}` : whose === 'counselor' ? `Your turn${turnDue}` : undefined,
        save: doc.save,
        links,
        onOpenLink: openLink,
        onAddLink: () => void readStories(student.id).then((all) => setLinking({ stories: all.filter((x) => x.status === 'kept').map((x) => ({ id: x.id, title: x.title })) })),
        onRemoveLink: (target) => target.linkId && void changeLinks(() => linksBackend().remove(target.linkId!), 'The link could not be removed. Try again.'),
        more,
        railOpen: railOpen && !focus,
        onToggleRail: () => (focus ? setFocus(false) : setRailOpen(!railOpen)),
        focus,
      }}
      bar={compareBar || (planOpen && plan.bar) || <EssayToolbar now={now} handle={handle} groups="essay" railOpen={railOpen && !focus} onComment={startComment} onLink={() => setDialog('link')} side="counselor" />}
      middle={
        comparing ? (
          <div className="mx-auto w-full max-w-170 px-4 pb-20 pt-10 md:px-0">
            <WordDiffView paper from={comparing.from?.body ?? ''} to={comparing.to.body} fromLabel={comparing.from ? monthDay(comparing.from.createdAt) : 'nothing'} toLabel={monthDay(comparing.to.createdAt)} />
          </div>
        ) : planOpen ? (
          plan.middle
        ) : (
          <div ref={scroller} className="relative h-full overflow-auto">
            <div className="mx-auto w-full max-w-170 px-4 pb-20 pt-10 md:px-0" style={place?.shift ? (place.width ? { zoom: place.width / 680, transform: `translateX(-${(place.shift * 680) / place.width}px)` } : { transform: `translateX(-${place.shift}px)` }) : undefined}>
              {doc.load === 'loading' && <p className="text-caption text-muted">Opening the essay…</p>}
              {doc.load === 'failed' && (
                <Note tone="bad" role="alert">
                  {doc.problem ?? 'The essay could not be opened.'}{' '}
                  <button type="button" className="underline" onClick={doc.reload}>
                    Try again
                  </button>
                </Note>
              )}
              {doc.load === 'ready' && notDoc && kept?.where === 'platinum' && (
                <Note tone="warn" className="mb-5" data-not-doc>
                  {notDoc}
                </Note>
              )}
              {doc.load === 'ready' && readOnly && (
                <Note tone="warn" className="mb-5">
                  {google.why === 'reconnect' ? 'Google is not connected. This is Platinum’s last copy; reconnect Google in Settings to write.' : google.why === 'not_yours' ? 'This doc is in another counselor’s Google Drive. This is Platinum’s last copy; open it in Google Docs to write.' : google.why === 'gone' ? 'Google cannot open this doc: it may be in the trash, or no longer yours to open. This is Platinum’s last copy.' : 'Google Docs are switched off. This is Platinum’s last copy.'}
                </Note>
              )}
              {doc.load === 'ready' && snap.save === 'conflict' && kept?.where === 'platinum' && (
                <div role="alert" className="mb-5 flex flex-col gap-3 border-y border-warn py-3">
                  <p className="text-label font-normal text-warn">Someone saved a newer version. Yours is not saved yet, and it is kept on this device.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={async () => (await session.keepMine())?.kind !== 'saved' && toast('Not saved. Try again.')}>
                      Keep mine as a new version
                    </Button>
                    <Button size="sm" variant="text" onClick={() => (session.takeTheirs(), doc.reload())}>
                      Use theirs
                    </Button>
                  </div>
                </div>
              )}
              {doc.load === 'ready' && essay.essayPrompt && <PromptLine prompt={essay.essayPrompt} />}
              {doc.sync.conflicts.map((c) => (
                <div key={c.blockId} role="alert" className="mb-5 flex flex-col gap-2 border-l-2 border-warn pl-3">
                  <p className="text-caption text-warn">{doc.sync.other ? `${doc.sync.other.split(' ')[0]} changed this paragraph too.` : 'This paragraph was changed in the doc too.'} Pick one; the other is not kept.</p>
                  <p className="text-caption text-muted">Theirs</p>
                  <p className="text-label font-normal">{c.theirs?.type === 'paragraph' ? c.theirs.runs.map((r) => r.text).join('') || 'An empty paragraph' : 'They deleted it.'}</p>
                  <p className="text-caption text-muted">Yours</p>
                  <p className="text-label font-normal">{c.mine.type === 'paragraph' ? c.mine.runs.map((r) => r.text).join('') : ''}</p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => doc.resolve(c.blockId, 'mine')}>
                      Keep mine
                    </Button>
                    <Button size="sm" onClick={() => doc.resolve(c.blockId, 'theirs')}>
                      Use theirs
                    </Button>
                  </div>
                </div>
              ))}
              <div hidden={doc.load !== 'ready'}>
                <EssaySurface editor={doc.editor} groups="essay" zoom={now.zoom} label={`${student.firstName}’s essay`} defaults={doc.defaults} />
              </div>
            </div>
            {commenting && place && <CommentBox className="absolute z-10" style={{ top: place.top, right: place.right }} quote={commenting.quote} saved={savedChips} onPost={(text) => void postComment(text)} onCancel={() => setCommenting(undefined)} onSaveComment={(text) => void saveComment(text)} />}
            {card}
            {!commenting && <SelectionBar now={now} handle={handle} onComment={startComment} onLink={() => setDialog('link')} />}
            {dialog === 'find' && <FindBar now={now} handle={handle} onClose={() => (handle.find(''), setDialog(undefined))} />}
          </div>
        )
      }
      rail={{
        side: 'counselor',
        open: railOpen && !focus,
        tabs: [
          { key: 'chat', label: 'Chat' },
          { key: 'plan', label: 'Plan', ...(planCount.total ? { count: `${planCount.done}/${planCount.total}` } : {}) },
          { key: 'assistant', label: 'Assistant' },
        ],
        current: tab,
        onSelect: (key) => setParam('tab', key === 'chat' ? undefined : key),
        onOpen: () => (setFocus(false), setRailOpen(true)),
        children: (
          <div className={cx('flex min-h-0 flex-1 flex-col gap-5', tab === 'assistant' ? 'p-0' : 'p-4', tab === 'plan' && 'overflow-auto')}>
            {tab === 'chat' && snap.load === 'ready' && reviews.list}
            {tab === 'chat' && snap.load === 'ready' && !reviews.list && (
              <>
                <EssayThread
                  card={reviews.card}
                  placeholder={essay.sharedWithStudent ? `Message ${student.firstName} about this essay` : 'A note for your firm'}
                  above={unsent ? <ReviewNotSent line={unsent} onSend={() => (setSendProblem(undefined), setDialog('review'))} /> : undefined}
                  session={session}
                  names={names}
                  me={me}
                  onPick={() => {}}
                  onCompare={(from, to) => setParam('compare', `${from}..${to}`)}
                  draft={threadDraft}
                  onDraft={setThreadDraft}
                  audience={essay.sharedWithStudent ? `${student.firstName} reads this chat, except the assistant’s notes.` : `Only your firm reads this chat until the essay is shared with ${student.firstName}.`}
                />
              </>
            )}
            {tab === 'plan' && (
              <PlanRail
                student={student}
                essay={essay}
                plan={plan}
                versions={versionFacts(ordered)}
                count={now.count}
                onOpenPlan={() => showPlan(true)}
                onStory={(id) => peek.open({ kind: 'story', id }, here)}
                onCompare={(from, to) => setParam('compare', `${from ?? 'first'}..${to}`)}
                onHistory={docHref ? () => window.open(docHref, '_blank', 'noopener,noreferrer') : undefined}
              />
            )}
            {tab === 'assistant' && (
              <EssayAssistant
                student={student}
                essay={essay}
                selection={() => {
                  const picked = handle.selectedQuote()
                  if (!picked?.quote.trim()) return undefined
                  // The paragraph the selected words are in, as the essay has it.
                  const paragraph = handle.cleanText().text.split('\n').find((p) => p.includes(picked.quote)) ?? picked.quote
                  return { text: picked.quote.slice(0, 4000), paragraph: paragraph.slice(0, 12_000) }
                }}
                onChat={(text) => {
                  setThreadDraft(text)
                  setParam('tab', undefined)
                }}
                onPlanNote={(text) => {
                  showPlan(true)
                  // The note goes onto the page once the page is there; the counselor saves it.
                  window.setTimeout(() => plan.addNote(text, 'assistant'), 400)
                }}
                onChanged={() => plan.change((b) => b.get(essay.id))}
              />
            )}
          </div>
        ),
      }}
    >
      {dialog === 'share' && <ShareDialog essay={essay} student={student} doc={!google ? undefined : google.write ? 'mine' : 'other'} sharedWith={sharedTo ?? (google?.write ? google.sharedWith : undefined)} onShared={setSharedTo} onClose={() => setDialog(undefined)} />}
      {dialog === 'review' && <SendReviewDialog counts={reviewCounts(toSend().items)} studentFirstName={student.firstName} inGoogleDoc={Boolean(google)} busy={sending} problem={sendProblem} onSend={(line) => void sendReview(line)} onClose={() => !sending && setDialog(undefined)} />}
      {dialog === 'name' && snap.base && <NameDialog versionId={snap.base.id} onClose={() => setDialog(undefined)} />}
      {linking && (
        <LinkPicker
          at={{ x: window.innerWidth - 300, y: 56, right: window.innerWidth - 16 }}
          stories={linking.stories.filter((x) => !links.some((g) => g.items.some((t) => t.kind === 'story' && t.id === x.id)))}
          essays={others.filter((o) => !o.current).map((o) => ({ id: o.id, name: o.name }))}
          onClose={() => setLinking(undefined)}
          onPick={(target) => {
            setLinking(undefined)
            // A story linked by hand is one the essay uses; another essay is related.
            void changeLinks(() => linksBackend().add({ kind: 'essay', id: essay.id }, target, target.kind === 'story' ? 'uses' : 'related'), 'The link could not be made. Try again.')
          }}
        />
      )}
      <DocPeek student={student} from={here} />
      {dialog === 'link' && <LinkDialog current={now.link} onSet={(href) => handle.setLink(href)} onClose={() => setDialog(undefined)} />}
      {dialog === 'move' && (
        <MoveDialog
          essay={essay}
          saveFirst={async () => {
            await session.leave()
            return session.snapshot.save === 'saved'
          }}
          onClose={() => setDialog(undefined)}
          onMoved={() => {
            setDialog(undefined)
            doc.reload()
          }}
        />
      )}
    </EssayPage>
  )
}

/** The versions as the progress helpers read them: each with its words added and cut against the one before. */
function versionFacts(ordered: readonly EssayVersion[]): EssayVersionFact[] {
  return ordered.map((v, i) => {
    const before = ordered[i - 1]
    const counts = before ? diffCounts(wordDiff(before.body, v.body)) : { added: v.wordCount, removed: 0 }
    return { id: v.id, createdAt: v.createdAt, authorKind: v.authorUser ? 'counselor' : v.authorStudentId ? 'student' : 'other', count: v.wordCount, added: counts.added, cut: counts.removed }
  })
}


// ── Find and replace ─────────────────────────────────────────────────────────

function FindBar({ now, handle, onClose }: { now: ReturnType<typeof useEssayDocument>['now']; handle: ReturnType<typeof useEssayDocument>['handle']; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [next, setNext] = useState('')
  const small = `${inputClass} control-sm text-label font-normal`
  return (
    <div role="search" aria-label="Find and replace" className="absolute right-3 top-3 z-10 flex w-70 flex-col gap-2 rounded-control border border-line bg-surface p-3" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <input
        className={small}
        aria-label="Find"
        placeholder="Find"
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          handle.find(e.target.value)
        }}
        onKeyDown={(e) => e.key === 'Enter' && handle.findNext(e.shiftKey ? -1 : 1)}
      />
      <input className={small} aria-label="Replace with" placeholder="Replace with" value={next} onChange={(e) => setNext(e.target.value)} disabled={!now.editable} />
      <div className="flex items-center gap-2">
        <span className="text-caption nums flex-1 text-muted">{query ? (now.found?.total ? `${now.found.at + 1} of ${now.found.total}` : 'None found') : ''}</span>
        <Button size="sm" variant="text" disabled={!now.found?.total || !now.editable} onClick={() => handle.replace(next)}>
          Replace
        </Button>
        <Button size="sm" variant="text" disabled={!now.found?.total || !now.editable} onClick={() => handle.replaceAll(next)}>
          All
        </Button>
        <Button size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}

// ── The dialogs ──────────────────────────────────────────────────────────────

function ShareDialog({ essay, student, doc, sharedWith, onShared, onClose }: { essay: StudentDocument; student: Student; /** The essay is a Google Doc: one this counselor's connection writes, or one it cannot. */ doc?: 'mine' | 'other'; /** The address the doc was last shared with. */ sharedWith?: string; onShared: (address: string) => void; onClose: () => void }) {
  const google = doc === 'mine'
  const [address, setAddress] = useState(sharedWith || student.email || '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const shared = Boolean(essay.sharedWithStudent)
  const set = async (share: boolean) => {
    setBusy(true)
    setProblem(undefined)
    try {
      // The doc first: if Google refuses, nothing is shared at all. Stopping takes away the access of the
      // address the doc was shared with, which the server remembers, whatever the box says now.
      if (google) await essayDocBackend().share(essay.id, address.trim(), share)
      try {
        await setSharedWithStudent(essay.id, share)
      } catch (error) {
        // The doc was shared but the essay could not be: the doc's share is taken back, so the two agree.
        if (google && share) await essayDocBackend().share(essay.id, address.trim(), false).catch(() => {})
        throw error
      }
      if (google) onShared(share ? address.trim() : '')
      onClose()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={shared ? `Shared with ${student.firstName}` : `Share with ${student.firstName}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void set(true)
        }}
      >
        <p className="text-label font-normal text-muted">{student.firstName} opens this essay on their own page and writes in it there.</p>
        {google && (
          <Field label={`${student.firstName}’s Google address`} hint="The doc is shared with this address so they can edit it. Google will not email them.">
            <input className={`${inputClass} control-sm text-label font-normal`} type="email" required value={address} onChange={(e) => setAddress(e.target.value)} data-autofocus />
          </Field>
        )}
        {doc === 'other' && <Note>This essay is a Google Doc that your Google connection cannot change. The counselor whose Google Drive holds it shares it and stops sharing it.</Note>}
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          {shared && (
            <Button size="sm" variant="text" className="mr-auto" disabled={busy || doc === 'other'} onClick={() => void set(false)}>
              Stop sharing
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" type="submit" variant="primary" busy={busy} disabled={doc === 'other'}>
            {shared ? 'Share again' : 'Share'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

function NameDialog({ versionId, onClose }: { versionId: string; onClose: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Name this version" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          const ok = await essayBackend().nameVersion?.(versionId, name.trim())
          setBusy(false)
          if (ok) onClose()
          else toast('The name was not saved. Try again.')
        }}
      >
        <Field label="Name" hint="Shown in place of the date on the Plan tab and in comparisons.">
          <input className={inputClass} maxLength={80} placeholder="Sent to Ms. Alvarez" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        </Field>
        <ModalFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!name.trim()}>
            Save name
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

function MoveDialog({ essay, saveFirst, onClose, onMoved }: { essay: StudentDocument; /** Saves what is typed and not yet saved. False: it could not be, so the doc would be made without it. */ saveFirst: () => Promise<boolean>; onClose: () => void; onMoved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Modal title="Move to Google Doc" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-label font-normal text-muted">A Google Doc is made in your Drive with this essay’s text, and the essay is written there from now on. Every version saved so far stays in Platinum. The doc is not shared with anyone yet: share it from Share, with the student’s Google address.</p>
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
        <ModalFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true)
              setProblem(undefined)
              try {
                // The doc is made from the last saved version, so what is typed is saved first.
                if (!(await saveFirst())) {
                  setProblem('What you typed since the last save could not be saved, so it would not be in the doc. Sort that out first, then move the essay.')
                  setBusy(false)
                  return
                }
                await essayDocBackend().make(essay.id)
                onMoved()
              } catch (error) {
                setProblem(error instanceof Error ? error.message : 'The doc was not made. Try again.')
                setBusy(false)
              }
            }}
          >
            Move
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  )
}
