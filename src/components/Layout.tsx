// App chrome. Counselor: a porcelain desk. The sidebar lies on the desk and
// recedes: no fill, no border, muted words, one navy dot that travels to the
// page that is open. Everything else is on one white Page beside it, with a
// second sheet showing under its left and bottom edges. Search and New sit at
// the top of the sidebar; the assistant and the account at the bottom. Below
// 1024px there is no sidebar: the Page fills the window, a bar along the
// bottom holds five places, and New and Search are icons at the Page's top right.
//
// The Inbox count is the only number in the navigation.

import { Activity, ArrowLeft, Building2, CalendarDays, ChevronRight, Clock, Ellipsis, FolderOpen, Inbox, LayoutTemplate, LifeBuoy, LogOut, PenLine, Plus, Receipt, Search, Send, Settings, Sun, Users, type LucideIcon } from 'lucide-react'
import { watchAutomaticReminders } from '../services/automaticReminders'
import { watchDraftNotices } from '../services/draftNotices'
import { watchNoticing } from '../services/noticing'
import { watchProfile } from '../services/profile'
import { watchDayChange } from '../services/dayChange'
import { watchReplies } from '../services/replies'
import { useUnreadInApp, watchInApp } from '../services/inAppMessages'
import { watchEssayActivity } from '../services/essayActivity'
import { watchSentNotices } from '../services/sentNotices'
import { IdleWarning } from './IdleWarning'
import { useBilling } from '../services/billing'
import { browserIdleDeps, startIdleWatch, type SaveSource } from '../services/idle'
import { fetchStatus } from '../services/aiClient'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom'
import { activeStudents, findStudent, fullName } from '../lib/derive'
import { inboxCount } from '../lib/inbox'
import { endSessionHere, signOut, useSessionLapse } from '../store/session'
import { reportProblemHref } from '../lib/report'
import { setWhere } from '../lib/where'
import { PageBoundary } from './ErrorBoundary'
import { unsavedWork } from './unsaved'
import { useData, useStore, writesInFlight, writesSettled } from '../store/store'
import { setAppearance, useAppearance } from '../theme'
import { NEW_ACTIONS, NewActions, runNew } from './actions'
import { GOOGLE_RETURN } from './google/GoogleAccount'
import { ZOOM_RETURN } from './zoom/YourZoom'
import { AgentPanel, useAgentPanel } from './agent/AgentPanel'
import { CommandBar, openCommandBar } from './CommandBar'
import { Menu, above, opensMenu, under, type MenuItem } from './files/browser/Menu'
import { UploadTray } from './files/Tray'
import { Logo, Spark } from './Logo'
import { Count, MOD_KEY, focusPage, useGo, useIsLaptop, useMarker } from './motion'
import { Peek } from './Peek'
import { Portrait } from './Portrait'
import { StudentColumn } from './StudentColumn'
import { IconButton, cx, textSelectClass, usePageTitle, useToast } from './ui'
import { RecorderBar } from './meeting/Recorder'
import { startArming } from '../services/recorder'
import { useZoomRecordingsCheck } from '../services/zoom'
import { watchTranscripts } from '../services/transcripts'
import { useDraftNotices, useTranscriptsWaiting } from './inbox/TranscriptsReady'
import { draftNeedsPress } from '../../shared/transcriptView'

/** Navigation icons are 20px; icons in buttons and rows are 16px. Stroke 1.75. Always beside a word. */
const NAV_ICON = { size: 20, strokeWidth: 1.75, 'aria-hidden': true } as const
const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What the dot beside "Assistant" means. */
const AI_OFF = 'The assistant is off right now. Drafts are not being written by AI.'

interface Place {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  count?: number
}

/**
 * An essay or a story open on its own page. The sidebar folds to a 56px strip
 * of icons there, and the page is not held to the content column (`page-column`): the
 * document gets the room.
 */
export const isDocumentPage = (pathname: string): boolean => /^\/app\/students\/[^/]+\/(essays|stories)\/[^/]+\/?$/.test(pathname)

/** A place in the folded sidebar: its icon, and its name on hover and to a screen reader. */
const STRIP_ROW = 'relative flex size-8 shrink-0 items-center justify-center rounded-control pointer-coarse:size-11'

const isAt = (pathname: string, place: Place) => (place.end ? pathname === place.to || pathname === `${place.to}/` : pathname === place.to || pathname.startsWith(`${place.to}/`))

/** A row of the sidebar. The open page is in the heading colour and has the dot beside it; nothing is filled. */
const NAV_ROW = 'text-label relative flex h-10 w-full items-center gap-3 rounded-control pl-[18px] pr-2 text-left'

function NavRow({ place, active, onGo }: { place: Place; active: boolean; onGo: (to: string, e: MouseEvent) => void }) {
  const Icon = place.icon
  return (
    <Link
      to={place.to}
      aria-current={active ? 'page' : undefined}
      data-nav
      onClick={(e) => onGo(place.to, e)}
      className={cx(NAV_ROW, 'group', active ? 'text-heading' : 'text-muted hover:text-heading')}
    >
      <Icon {...NAV_ICON} className={cx('shrink-0', active ? 'text-heading' : 'text-faint group-hover:text-heading')} />
      <span className="min-w-0 flex-1 whitespace-nowrap">{place.label}</span>
      {(place.count ?? 0) > 0 && <Count value={place.count!} label={`${place.count} to review`} className="text-caption text-muted" />}
    </Link>
  )
}

/** Whether drafts are real. Says nothing until the server has answered, and nothing in a built app when the request simply failed. */
function useAiOff(): boolean {
  const [off, setOff] = useState(false)
  useEffect(() => {
    let live = true
    void fetchStatus().then((s) => {
      if (!live) return
      if (!s) setOff(!import.meta.env.PROD)
      else setOff(!(s.hasKey && s.hasAuth))
    })
    return () => {
      live = false
    }
  }, [])
  return off
}

/** What automatic sign-out waits for at the limit, up to 5 seconds: the store's writes, and the typed work unsaved.tsx tracks. */
export const IDLE_SAVES: SaveSource[] = [{ pending: writesInFlight, settle: writesSettled }, unsavedWork]

/**
 * Automatic sign-out on this page: the limits of whoever is signed in (the
 * firm's for a member, seven days for a student's own sign-in), one clock for
 * every tab. Called once per tab: by MemberIdleWatch, or by the student's /me.
 * For a member the watcher reads the firm's settings itself (browserIdleDeps'
 * freshenLimits), on /student/:id too; on /app it joins CounselorLayout's read
 * of the billing overview rather than reading it a second time.
 */
export function useIdleWatch(): void {
  useEffect(() => startIdleWatch(browserIdleDeps({ endSession: endSessionHere, lapsed: () => useSessionLapse.getState().lapsed, saves: IDLE_SAVES })), [])
}

/**
 * Every page of a signed-in member, /app/… and the student preview at
 * /student/:id, as one route around RequireFirm (App.tsx): the watcher and the
 * warning a minute before. Going from one of those pages to another keeps the
 * same watcher. The sign-in cover is RequireFirm's SessionLapsed.
 */
export function MemberIdleWatch() {
  useIdleWatch()
  return (
    <>
      <IdleWarning />
      <Outlet />
    </>
  )
}

export function CounselorLayout() {
  const data = useData()
  const email = useStore((s) => (s.account.status === 'ready' ? s.account.email : ''))
  // The link is shown to owners only. That is tidiness: the server and the database refuse everyone else.
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const location = useLocation()
  const go = useGo()
  const panel = useAgentPanel()
  const laptop = useIsLaptop()
  const aiOff = useAiOff()
  // Any open Platinum page can start a meeting's recording; one tab records at a time.
  useEffect(() => startArming(), [])
  // Zoom cloud recordings of meetings that ended (ZOOM_RECORDINGS; nothing unless the counselor turned it on).
  useZoomRecordingsCheck()
  const { appearance } = useAppearance()
  const rail = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ kind: 'new' | 'more' | 'account'; at: ReturnType<typeof under> | ReturnType<typeof above> }>()
  const [sheet, setSheet] = useState(false)
  useGoogleReturn()
  useZoomReturn()
  useArrival()
  useEffect(() => setSheet(false), [location.pathname, location.search])
  // The notifications sit outside the router: this tells them where the counselor is and how to open a page.
  useEffect(() => setWhere(location, (to) => go(to)), [location, go])
  // Replies to emails sent from here are looked for once a minute while the app is open. It does nothing unless the counselor turned it on.
  useEffect(() => watchReplies(), [])
  useEffect(() => watchInApp(), [])
  useEffect(() => watchEssayActivity(), [])
  // With "Send reminders automatically" on, due reminders are queued when the app loads and once an hour. Off, this does nothing.
  useEffect(() => watchAutomaticReminders(), [])
  // One line when reminders became due as drafts, and one when a reply arrives.
  useEffect(() => watchDraftNotices(), [])
  // "Sent to …" once a message queued here has gone, and "Not sent to …" when it has not.
  useEffect(() => watchSentNotices(), [])
  // The counselor's own profile: loaded once the firm is, counted again at most once a day. Quiet when its tables are not there.
  useEffect(() => watchProfile(), [])
  // What is worth saying to this counselor, looked at when the records change. Silent, and nothing without a profile.
  useEffect(() => watchNoticing(), [])
  // Billing: the overview, then a time entry for each meeting that has ended. Quiet, and nothing when billing is off.
  useEffect(() => void useBilling.getState().load().then(() => useBilling.getState().sync()), [])
  // Past midnight every page draws again with the new date. Nothing is saved by it.
  useEffect(() => watchDayChange(), [])
  // Automatic sign-out is MemberIdleWatch, the route around this layout and the student preview (App.tsx).
  // Each meeting's transcript state (no text): on load, on focus, and every 15 seconds while one is under way.
  const firmReady = useStore((s) => (s.account.status === 'ready' && s.mode === 'firm' ? s.account.firmId : undefined))
  useEffect(() => (firmReady ? watchTranscripts() : undefined), [firmReady])

  // The only count in the navigation, so nothing is counted twice.
  // Student messages in Platinum nobody has read count too: they leave once their thread is opened.
  const inAppUnread = useUnreadInApp()
  // Ready transcripts waiting for follow-ups count too: they leave once their meeting has drafts.
  const transcriptsWaiting = useTranscriptsWaiting().length
  // Automatic drafting that failed or waits on the allowance needs a press (Try again, Draft follow-ups): it counts until pressed or put aside.
  const draftsStuck = useDraftNotices().filter((n) => draftNeedsPress(n.kind)).length
  const waiting = useMemo(() => inboxCount(data), [data]) + inAppUnread + transcriptsWaiting + draftsStuck
  const places: Place[] = [
    { to: '/app/today', label: 'Today', icon: Sun },
    { to: '/app', label: 'Inbox', icon: Inbox, end: true, count: waiting },
    { to: '/app/students', label: 'Students', icon: Users },
    { to: '/app/meetings', label: 'Meetings', icon: CalendarDays },
    { to: '/app/messages', label: 'Messages', icon: Send },
    { to: '/app/essays', label: 'Essays', icon: PenLine },
    { to: '/app/documents', label: 'Documents', icon: FolderOpen },
    owner ? { to: '/app/billing', label: 'Billing', icon: Receipt } : { to: '/app/billing', label: 'Hours', icon: Clock },
  ]
  const more: Place[] = [
    { to: '/app/templates', label: 'Templates', icon: LayoutTemplate },
    { to: '/app/activity', label: 'Activity', icon: Activity },
  ]
  const inMore = more.find((p) => isAt(location.pathname, p))
  const marker = useMarker(rail, '[aria-current="page"]', `${location.pathname}${laptop}`)
  // On a narrow screen the open assistant is a dialog: the page behind it is out of reach.
  const covered = panel.open && !laptop
  const documentPage = isDocumentPage(location.pathname)

  // A plain press goes with the page transition; a press that asks for a new tab is left to the browser.
  const onGo = (to: string, e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    go(to)
  }

  const first = data.firm.counselorFirstName.trim() || data.firm.counselorName
  const report = reportProblemHref(location.pathname)
  const newItems: MenuItem[] = NEW_ACTIONS.map((a) => ({ label: a.label, icon: <a.icon {...ICON} />, onChoose: () => runNew(a.key) }))
  const moreItems: MenuItem[] = more.map((p) => ({ label: p.label, icon: <p.icon {...ICON} />, current: inMore === p, onChoose: () => go(p.to) }))
  const accountItems: MenuItem[] = [
    { label: 'Settings', icon: <Settings {...ICON} />, onChoose: () => go('/app/settings') },
    ...(owner ? [{ label: 'Firm', icon: <Building2 {...ICON} />, onChoose: () => go('/app/firm') }] : []),
    { label: 'Light', divide: true, current: appearance === 'light', onChoose: () => setAppearance('light') },
    { label: 'Dark', current: appearance === 'dark', onChoose: () => setAppearance('dark') },
    { label: 'Match device', current: appearance === 'auto', onChoose: () => setAppearance('auto') },
    { label: 'Sign out', divide: true, icon: <LogOut {...ICON} />, onChoose: () => void signOut() },
    // Only when the deployment names an address to write to (VITE_CONTACT_EMAIL).
    ...(report ? [{ label: 'Report a problem', icon: <LifeBuoy {...ICON} />, href: report }] : []),
  ]
  const assistant = (
    <>
      <Spark size={20} />
      <span className="flex min-w-0 flex-1 items-center gap-2">
        Assistant
        {/* The amber dot: the assistant cannot write just now. It says so on hover and to a screen reader. */}
        {aiOff && <span role="img" aria-label={AI_OFF} title={AI_OFF} data-assistant-off className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />}
      </span>
    </>
  )
  const aiTitle = aiOff ? AI_OFF : undefined

  return (
    <div className="min-h-full lg:flex">
      <a
        href="#main"
        inert={covered}
        className="text-label sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:flex focus:min-h-10 focus:items-center focus:rounded-control focus:bg-primary focus:px-4 focus:font-semibold focus:text-on-primary"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Skip to the page
      </a>

      {laptop && documentPage && (
        <nav aria-label="Main" data-sidebar data-folded className="sticky top-0 flex h-dvh w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto px-3 py-4">
          <Link to="/app/today" onClick={(e) => onGo('/app/today', e)} aria-label="Today" title="Platinum" className={cx(STRIP_ROW, 'mb-3')}>
            <Logo variant="symbol" width={28} />
          </Link>
          <button type="button" data-search-row onClick={openCommandBar} aria-label="Search or do" title={`Search or do (${MOD_KEY}K)`} aria-keyshortcuts="Meta+K Control+K" className={cx(STRIP_ROW, 'text-muted hover:bg-surface-2 hover:text-heading')}>
            <Search {...ICON} />
          </button>
          {places.map((p) => {
            const active = isAt(location.pathname, p)
            return (
              <Link key={p.to} to={p.to} data-nav aria-current={active ? 'page' : undefined} aria-label={p.label} title={(p.count ?? 0) > 0 ? `${p.label} · ${p.count} to review` : p.label} onClick={(e) => onGo(p.to, e)} className={cx(STRIP_ROW, active ? 'bg-accent-soft text-heading' : 'text-muted hover:bg-surface-2 hover:text-heading')}>
                <p.icon {...ICON} />
                {(p.count ?? 0) > 0 && <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />}
              </Link>
            )
          })}
          <button type="button" aria-label="More" title="More" {...opensMenu((el) => setMenu({ kind: 'more', at: under(el) }))} aria-expanded={menu?.kind === 'more'} className={cx(STRIP_ROW, 'text-muted hover:bg-surface-2 hover:text-heading')}>
            <Ellipsis {...ICON} />
          </button>
          <div className="mt-auto flex flex-col items-center gap-1 pt-4">
            <button type="button" id="assistant-button" aria-label="Assistant" title={aiTitle ?? `Assistant (${MOD_KEY}J)`} aria-expanded={panel.open} aria-controls="agent-panel" aria-keyshortcuts="Meta+J Control+J" onClick={panel.toggle} className={cx(STRIP_ROW, panel.open ? 'text-heading' : 'text-muted hover:bg-surface-2 hover:text-heading')}>
              <Spark size={16} />
            </button>
            <button type="button" data-account aria-label="Account" title={first} {...opensMenu((el) => setMenu({ kind: 'account', at: above(el) }))} aria-expanded={menu?.kind === 'account'} className={STRIP_ROW}>
              <Portrait name={data.firm.counselorName} id={email || data.firm.counselorName} size={28} />
            </button>
          </div>
        </nav>
      )}
      {laptop && !documentPage && (
        <nav aria-label="Main" data-sidebar className="sticky top-0 flex h-dvh w-[232px] shrink-0 flex-col overflow-y-auto p-5 pr-4">
          <Link to="/app/today" onClick={(e) => onGo('/app/today', e)} className="flex shrink-0 items-center rounded-control" aria-label="Today">
            <Logo width={132} />
          </Link>

          <div className="mt-6 flex flex-col gap-2">
            <button type="button" data-search-row onClick={openCommandBar} aria-keyshortcuts="Meta+K Control+K" className="text-label flex h-10 w-full items-center gap-2 rounded-control bg-surface-2 px-3 text-left text-muted hover:text-heading">
              <Search {...ICON} className="shrink-0" />
              <span className="flex-1 truncate">Search or do…</span>
              <span aria-hidden className="text-caption">
                {MOD_KEY}K
              </span>
            </button>
            {/* The one filled button that is always there. */}
            <button type="button" data-new {...opensMenu((el) => setMenu({ kind: 'new', at: under(el) }))} aria-expanded={menu?.kind === 'new'} className="text-label flex h-10 w-full items-center justify-center gap-2 rounded-control bg-primary font-semibold text-on-primary hover:bg-primary-hover">
              <Plus {...ICON} />
              New
            </button>
          </div>

          <div ref={rail} className="relative -ml-5 mt-6 flex flex-col pl-5">
            {/* One dot, the line's dot, that travels to the page that is open. */}
            {marker && <span aria-hidden data-nav-dot className="motion-marker pointer-events-none absolute left-5 top-0 h-1.5 w-1.5 rounded-full bg-primary" style={{ transform: `translateY(${marker.y + marker.height / 2 - 3}px)` }} />}
            {places.map((p) => (
              <NavRow key={p.to} place={p} active={isAt(location.pathname, p)} onGo={onGo} />
            ))}
            <button
              type="button"
              {...opensMenu((el) => setMenu({ kind: 'more', at: under(el) }))}
              aria-expanded={menu?.kind === 'more'}
              aria-current={inMore ? 'page' : undefined}
              className={cx(NAV_ROW, 'group', inMore ? 'text-heading' : 'text-muted hover:text-heading')}
            >
              {inMore ? <inMore.icon {...NAV_ICON} className="shrink-0" /> : <Ellipsis {...NAV_ICON} className="shrink-0 text-faint group-hover:text-heading" />}
              <span className="flex-1">{inMore ? inMore.label : 'More'}</span>
              <ChevronRight {...ICON} className="shrink-0 text-faint" />
            </button>
          </div>

          <div className="mt-auto flex flex-col pt-6">
            <button
              type="button"
              id="assistant-button"
              title={aiTitle}
              className={cx(NAV_ROW, 'pl-0', panel.open ? 'text-heading' : 'text-muted hover:text-heading')}
              aria-expanded={panel.open}
              aria-controls="agent-panel"
              aria-keyshortcuts="Meta+J Control+J"
              onClick={panel.toggle}
            >
              {assistant}
              <span aria-hidden className="text-caption text-muted">
                {MOD_KEY}J
              </span>
            </button>
            <button type="button" data-account {...opensMenu((el) => setMenu({ kind: 'account', at: above(el) }))} aria-expanded={menu?.kind === 'account'} className={cx(NAV_ROW, 'h-12 pl-0 text-muted hover:text-heading')}>
              <Portrait name={data.firm.counselorName} id={email || data.firm.counselorName} size={28} />
              <span className="min-w-0 flex-1 truncate">{first}</span>
              <ChevronRight {...ICON} className="shrink-0 text-faint" />
            </button>
          </div>
        </nav>
      )}

      <main
        id="main"
        tabIndex={-1}
        inert={covered}
        data-document-page={documentPage || undefined}
        className={cx(
          'page relative min-w-0 flex-1 focus:outline-none max-lg:rounded-none max-lg:shadow-none lg:my-3 lg:mr-3',
          documentPage
            ? 'flex flex-col overflow-hidden max-lg:h-dvh max-lg:pb-[calc(56px+env(safe-area-inset-bottom))] lg:h-[calc(100dvh-24px)]'
            : 'px-5 pb-[calc(88px+env(safe-area-inset-bottom))] pt-6 max-lg:min-h-dvh lg:min-h-[calc(100dvh-24px)] lg:px-8 lg:pb-16 lg:pt-12 xl:px-14',
        )}
      >
        {/* On a phone New and Search sit at the top right of every page, beside its title. */}
        {!laptop && !documentPage && (
          <div data-page-quick className="absolute right-2 top-4 z-10 flex items-center">
            <IconButton label="New" data-new {...opensMenu((el) => setMenu({ kind: 'new', at: under(el) }))} aria-expanded={menu?.kind === 'new'} className="h-11 w-11">
              <Plus {...NAV_ICON} />
            </IconButton>
            <IconButton label="Search" onClick={openCommandBar} className="h-11 w-11">
              <Search {...NAV_ICON} />
            </IconButton>
          </div>
        )}
        {documentPage ? (
          <>
            {/* The meeting recorder stays in reach on a document too; the holder takes no room while nothing is recording. */}
            <div className="shrink-0 px-5 pt-3 empty:hidden">
              <RecorderBar />
            </div>
            {/* A document fills the page: its own header, toolbar, column and rail, each scrolling on its own. */}
            <div key={location.pathname} className="flex min-h-0 min-w-0 flex-1 flex-col">
              <PageBoundary>
                <Outlet />
              </PageBoundary>
            </div>
          </>
        ) : (
          <div className="page-content page-column flex flex-col gap-8">
            {/* The meeting recorder: its countdown, then Recording with Pause and Stop, on every page. */}
            <RecorderBar />
            {/* A new page rises in. Filters and tabs change only the query, and do not. */}
            <div key={location.pathname} className="motion-page flex min-w-0 flex-col gap-8">
              <PageBoundary>
                <Outlet />
              </PageBoundary>
            </div>
          </div>
        )}
      </main>

      {/* The student opened beside the list. The assistant takes its place when both would be open. */}
      {laptop && !panel.open && <Peek />}
      {/* Stays mounted while closed so each thread survives a toggle. */}
      <AgentPanel open={panel.open} onClose={panel.close} />
      {/* Files on their way in: uploads and Drive imports carry on from screen to screen. */}
      <UploadTray />
      <CommandBar />
      <NewActions />

      {!laptop && (
        <>
          <nav aria-label="Main" data-bottom-bar inert={covered} className="fixed inset-x-0 bottom-0 z-20 flex h-[calc(56px+env(safe-area-inset-bottom))] items-start border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
            {/* Meetings is where a counselor logs from, so it has the place in the bar. Messages is first under More. */}
            {[places[0], places[1], places[2], places[3]].map((p) => {
              const active = isAt(location.pathname, p)
              return (
                <Link key={p.to} to={p.to} aria-current={active ? 'page' : undefined} className={cx('text-caption relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5', active ? 'text-heading' : 'text-muted')}>
                  {active && <span aria-hidden className="absolute top-1 h-1.5 w-1.5 rounded-full bg-primary" />}
                  <p.icon {...NAV_ICON} />
                  <span>
                    {p.label}
                    {(p.count ?? 0) > 0 && <span className="nums"> {p.count}</span>}
                  </span>
                </Link>
              )
            })}
            <button type="button" aria-expanded={sheet} onClick={() => setSheet(true)} className="text-caption flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-muted">
              <Ellipsis {...NAV_ICON} />
              More
            </button>
          </nav>
          {sheet && (
            <Sheet label="More" onClose={() => setSheet(false)}>
              {[...places.slice(4), ...more, { to: '/app/settings', label: 'Settings', icon: Settings }, ...(owner ? [{ to: '/app/firm', label: 'Firm', icon: Building2 }] : [])].map((p) => (
                <Link key={p.to} to={p.to} className="text-label flex min-h-12 items-center gap-3 px-2 text-heading" onClick={() => setSheet(false)}>
                  <p.icon {...NAV_ICON} className="text-muted" />
                  {p.label}
                </Link>
              ))}
              <button
                type="button"
                title={aiTitle}
                className="text-label flex min-h-12 w-full items-center gap-3 px-2 text-left text-heading"
                onClick={() => {
                  setSheet(false)
                  panel.toggle()
                }}
              >
                {assistant}
              </button>
              <button type="button" className="text-label flex min-h-12 w-full items-center gap-3 px-2 text-left text-heading" onClick={() => void signOut()}>
                <LogOut {...NAV_ICON} className="text-muted" />
                Sign out
              </button>
              {report && (
                <a href={report} className="text-label flex min-h-12 w-full items-center gap-3 px-2 text-left text-heading">
                  <LifeBuoy {...NAV_ICON} className="text-muted" />
                  Report a problem
                </a>
              )}
            </Sheet>
          )}
        </>
      )}

      {menu?.kind === 'new' && <Menu label="New" items={newItems} at={menu.at} onClose={() => setMenu(undefined)} />}
      {menu?.kind === 'more' && <Menu label="More" items={moreItems} at={menu.at} onClose={() => setMenu(undefined)} />}
      {menu?.kind === 'account' && (
        <Menu
          label="Account"
          items={accountItems}
          at={menu.at}
          onClose={() => setMenu(undefined)}
          header={
            <>
              <span className="block text-heading">{data.firm.name}</span>
              <span className="block break-all">{email}</span>
            </>
          }
        />
      )}
    </div>
  )
}

/** A sheet that rises from the bottom of a phone. Escape and a press outside close it. */
function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={label} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="float mb-0 mt-auto w-full max-w-none rounded-b-none p-3 pb-[calc(12px+env(safe-area-inset-bottom))] text-ink">
      {children}
    </dialog>
  )
}

/**
 * Moving to another page moves focus to its heading and starts it at the top.
 * Going back keeps the place the browser restores. A change of filter or tab is
 * the same page, and does neither.
 */
function useArrival() {
  const { pathname, hash } = useLocation()
  const how = useNavigationType()
  const first = useRef(true)
  const last = useRef(pathname)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (last.current === pathname) return
    last.current = pathname
    if (how !== 'POP' && !hash) window.scrollTo(0, 0)
    // Not while a window is open over the page: focus belongs to it.
    if (!document.querySelector('dialog[open]')) focusPage()
  }, [pathname, how, hash])
}

/**
 * Back from Google's consent screen (/app?google=connected and its other
 * values): say how it went and land on Settings, where the connection is.
 */
function useGoogleReturn() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const returned = params.get('google')
  const told = useRef(false)
  useEffect(() => {
    // Once, even when React runs the effect twice in development.
    if (!returned || told.current) return
    told.current = true
    navigate('/app/settings?section=connectors', { replace: true })
    toast(GOOGLE_RETURN[returned] ?? GOOGLE_RETURN.failed)
  }, [returned]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Back from Zoom's consent screen (/app/settings?section=connectors&zoom=connected or =failed). */
function useZoomReturn() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const returned = params.get('zoom')
  const told = useRef(false)
  useEffect(() => {
    if (returned !== 'connected' && returned !== 'failed') return
    if (told.current) return
    told.current = true
    navigate('/app/settings?section=connectors', { replace: true })
    toast(ZOOM_RETURN[returned] ?? ZOOM_RETURN.failed)
  }, [returned]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** The counselor's preview of a student's own view: a slim bar for getting back, and a phone-width column. */
export function StudentLayout() {
  const data = useData()
  const navigate = useNavigate()
  const { studentId } = useParams()
  const student = findStudent(data, studentId)
  usePageTitle(student ? `${fullName(student)}, as they see it` : 'Student view')
  if (!student) return <Navigate to="/app" replace />

  return (
    <StudentColumn
      bar={
        <div data-preview-bar className="text-caption flex flex-wrap items-center justify-between gap-x-4 px-5 pb-2 text-muted sm:px-2">
          <label className="flex min-w-0 items-center gap-2">
            <span className="shrink-0">Student view</span>
            <select aria-label="Which student" className={cx(textSelectClass, 'min-w-0')} value={student.id} onChange={(e) => navigate(`/student/${e.target.value}`)}>
              {activeStudents(data).map((s) => (
                <option key={s.id} value={s.id}>
                  {fullName(s)}
                </option>
              ))}
            </select>
          </label>
          <Link to={`/app/students/${student.id}`} className="text-label inline-flex min-h-8 items-center gap-2 text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            <ArrowLeft {...ICON} />
            Counselor view
          </Link>
        </div>
      }
    >
      <Outlet context={student} />
    </StudentColumn>
  )
}
