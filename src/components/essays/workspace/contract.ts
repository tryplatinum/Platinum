// The props of the essay page's shell and its pieces. The shell is layout
// only: it holds no data, calls no service and knows no route. The page that
// uses it (the counselor's and the student's) passes everything in.

import type { ReactNode } from 'react'
import type { EssayStage, LinkGroup, LinkTarget, RailTab, PlanPoint, ReviewItem } from '../../../../shared/essayWorkspace'
import type { MenuItem } from '../../files/browser/Menu'

export type Side = 'counselor' | 'student'

/** The fixed 132px caption at the right of the header. */
export type SaveLine = 'Saved to Google Docs' | 'Saving…' | 'Reconnecting' | 'Saved' | 'Not saved' | (string & {})

export interface EssayHeaderProps {
  side: Side
  /** Where the person came from: "Back to Maya Chen, Essays". Absent: no back button. */
  back?: { label: string; onBack: () => void }
  /** The essay's name, in text-section. */
  name: string
  /** This student's other essays, for the menu under the name's chevron. */
  others: { id: string; name: string; stage: EssayStage; current?: boolean }[]
  onOpenOther: (id: string) => void
  /** "Maya Chen · Common App · Revising". The student's name is a link for a counselor and is left out for a student. */
  student?: { name: string; onOpen: () => void }
  target?: string
  stage: EssayStage
  /** "Maya's turn · due Tue". The one pill on the page. */
  turn?: string
  save: SaveLine
  links: LinkGroup[]
  /** A click on a link in the Linked list. */
  onOpenLink: (target: LinkTarget) => void
  /** "Link a story or an essay". Absent: not offered (a student). */
  onAddLink?: () => void
  /** Takes away a link a person made by hand. Absent: not offered. */
  onRemoveLink?: (target: LinkTarget) => void
  /** The More menu's items, in order. */
  more: MenuItem[]
  railOpen: boolean
  onToggleRail: () => void
  /** Focus: the caption, the pill and the save state are hidden until the pointer reaches the top. */
  focus?: boolean
}

export interface EssayRailProps {
  side: Side
  open: boolean
  /** Chat, Plan, Assistant for a counselor; Chat and Plan for a student. Never a fourth. */
  tabs: { key: RailTab; label: string; /** "2/4" after Plan. */ count?: string }[]
  current: RailTab
  onSelect: (tab: RailTab) => void
  onOpen: () => void
  /** The current tab's content. It scrolls inside the rail. */
  children: ReactNode
}

export interface EssayPageProps {
  header: EssayHeaderProps
  /** The row under the header: the editor's toolbar (40px), the plan page's bar (40px) or a comparison's bar (32px). Absent: no row (the framed Google Doc). */
  bar?: ReactNode
  /** What fills the middle. It scrolls on its own. `flush` is for the framed Google Doc: edge to edge, no column. */
  middle: ReactNode
  flush?: boolean
  rail: EssayRailProps
  /** Anything laid over the page: a dialog. */
  children?: ReactNode
}

/** The doc itself in a frame, for a student who has not connected Google. */
export interface GoogleDocFrameProps {
  /** The doc's /edit address. */
  url: string
  title: string
  /** The latest copy Platinum holds, shown read only when the frame does not load. */
  fallbackText: string
  /** Why the copy is shown, in one line. */
  fallbackReason?: string
}

/** Screen D: the student on a phone. */
export interface StudentPhoneEssayProps {
  name: string
  /** "Common App · 412 of 650 words · due Jan 1". */
  caption: string
  tab: 'step' | 'essay' | 'chat'
  onTab: (tab: 'step' | 'essay' | 'chat') => void
  /** "1 new" after Chat. */
  chatNew?: number
  onBack: () => void
  step: ReactNode
  essay: ReactNode
  chat: ReactNode
}

// ── Phase 3: the plan page, a story, screen B ────────────────────────────────
// Like the shell above, these hold no data, call no service and know no
// route. The page that uses them passes everything in, including the editor's
// surface, which the caller makes with `useEssayEditor({ groups: 'page' })`.

/** The 40px bar that takes the toolbar's place while the plan page fills the middle. */
export interface PlanBarProps {
  essayName: string
  /** "Maya can read and add to this": for a counselor, when the essay is shared. */
  sharedLine?: string
  /** "Not saved", "Saving…", "Saved 2 min ago". */
  save: string
  /** `Save plan` is at work. */
  busy?: boolean
  /** The caller asks first when there are unsaved changes. */
  onCancel: () => void
  onSave: () => void
}

/** The 680px column under the bar: the prompt line, the page, and (a counselor only) the Assistant row. */
export interface PlanColumnProps {
  /** The essay's prompt and its limit ("650 words"), for the caption above the page. Either may be absent. */
  prompt?: string
  limit?: string
  /** The page itself: the caller's editor surface. */
  children: ReactNode
  /** Absent for a student: no Assistant row and no caption under it. */
  assistant?: {
    /** For the buttons' words: "Ideas from Maya’s notes and profile", "Pull in Maya’s stories". */
    studentFirstName: string
    /** Which model-backed ask is at work: the two buttons, or `Dig deeper` from the selection bar (one status caption in the row). */
    busy?: 'ideas' | 'missing' | 'dig' | 'threads'
    /** Why the last press brought nothing, in words. */
    problem?: string
    onIdeas: () => void
    /** No model call: lists the kept stories as links. */
    onStories: () => void
    onMissing: () => void
    /** `Threads in this page`, chosen from the `/` menu: the strip under the page, while it is open. */
    threads?: {
      /** Up to four: a thread's name and how many lines belong to it. */
      items: { name: string; count: number }[]
      /** The pill whose lines are tinted. */
      pressed?: number
      onPress: (index: number) => void
      onClose: () => void
    }
  }
}

/** The list of the student's stories offered at the caret: after `@`, or from `Link a story`. */
export interface StoryPickerProps {
  /** Where the caret is, in the window. */
  at: { top: number; left: number; bottom: number }
  stories: { id: string; title: string }[]
  onPick: (story: { id: string; title: string }) => void
  onClose: () => void
  /**
   * A counselor's plan page with words selected: a first row, `Keep these words as a new story`, that asks for a
   * title in the picker (prefilled) and makes the story. `onKeep` answers the service's sentence when it cannot.
   */
  keep?: { title: string; onKeep: (title: string) => Promise<string | undefined> }
}

/** The plan page's `/` menu, at the caret of an empty paragraph: `Exercises` and `Assistant`. A counselor's page only. */
export interface SlashMenuProps {
  /** Where the caret is, in the window. */
  at: { top: number; left: number; bottom: number }
  /** Already filtered by what was typed after the `/`. `note`: a muted word at the row's end, for a row that cannot be picked yet. */
  groups: { name: string; items: { id: string; label: string; note?: string }[] }[]
  /** The row the arrow keys are on. */
  active?: string
  onPick: (id: string) => void
  onActive: (id: string) => void
}

/** A story: its page (`where: 'page'`, with the header row) and the same content in the peek. */
export interface StoryViewProps {
  where: 'page' | 'peek'
  /** Page only: "Back to Personal statement". */
  back?: { label: string; onBack: () => void }
  title: string
  /** Absent: the title cannot be changed (a student reading a counselor's story). */
  onTitle?: (next: string) => void
  /** The story's text: the caller's editor surface. */
  children: ReactNode
  /** Page only: the editor's toolbar, cut to the page groups. */
  toolbar?: ReactNode
  /** "Saved", "Saving…", "Not saved". */
  save: string
  /** Where it came from: "Nov 30 meeting", "Activities list", "Added by Maya". A link when `onOpenSource` is given. */
  sourceLabel?: string
  onOpenSource?: () => void
  /** A story the assistant suggested and nobody has kept yet: `Keep` and `Drop` show. */
  suggested?: { onKeep: () => void; onDrop: () => void }
  /** A counselor only: whether the student can see it. `locked`: the student wrote it, so it is always theirs to see. */
  visibility?: { studentFirstName: string; canSee: boolean; locked: boolean; onChange: (canSee: boolean) => void }
  /** Each essay that uses it, and whether it is in that essay's draft yet (undefined: not known). */
  usedIn: { id: string; name: string; inDraft?: boolean }[]
  onOpenEssay: (id: string) => void
  /** Its other links, for the `Linked` button. */
  links: LinkGroup[]
  onOpenLink: (target: LinkTarget) => void
  onAddLink?: () => void
  /** Takes away a link a person made by hand. */
  onRemoveLink?: (target: LinkTarget) => void
  /** Absent: it cannot be removed here (the student wrote it, or the reader is a student). */
  onRemove?: () => void
}

/** Screen B's frame inside a student: the two views and the one filled button. */
export interface StudentEssaysFrameProps {
  view: 'essays' | 'stories'
  onView: (view: 'essays' | 'stories') => void
  onNewEssay: () => void
  children: ReactNode
}

export type EssayGroupBy = 'deadline' | 'college' | 'kind'
/** The same four as `EssayFilter` in src/lib/essayProgress.ts. */
export type EssayListFilter = 'all' | 'needs_you' | 'waiting' | 'stalled'

/** The `Essays` view: the summary row, the controls, the grouped table, the reuse lines and what is missing. */
export interface EssaysViewProps {
  studentFirstName: string
  /** Every essay of the student, as src/lib/essayFacts.ts puts it together. */
  essays: import('../../../../shared/essayWorkspace').EssayFacts[]
  /** YYYY-MM-DD. */
  today: string
  /** ISO date and time, for "Edited last night". */
  now: string
  groupBy: EssayGroupBy
  onGroupBy: (by: EssayGroupBy) => void
  filter: EssayListFilter
  onFilter: (filter: EssayListFilter) => void
  /** Colleges on the student's list with no essay yet. */
  missing: { id: string; name: string }[]
  onOpen: (essayId: string) => void
  /** Opens the essay with the plan page showing. */
  onOpenPlan: (essayId: string) => void
  onPeek: (essayId: string) => void
  /** `New essay`, with a college filled in when it came from the "No essays yet for" line. */
  onNewEssay: (collegeId?: string) => void
}

export type StoryFilter = 'all' | 'unused' | 'suggested'

/** The `Stories` view: one row per story. */
export interface StoriesViewProps {
  studentFirstName: string
  stories: import('../../../../shared/essayWorkspace').Story[]
  /** The essays that use each story, by story id. */
  usedIn: Record<string, { id: string; name: string }[]>
  filter: StoryFilter
  onFilter: (filter: StoryFilter) => void
  /** A row opens the story in the peek. */
  onOpen: (storyId: string) => void
  /** A story from a meeting: opens that meeting. Absent for any other source. */
  onOpenSource: (story: import('../../../../shared/essayWorkspace').Story) => void
  onOpenEssay: (essayId: string) => void
  /** "2 new stories from the Nov 30 meeting": keeps every suggested story, or shows only them. */
  onKeepAll: (storyIds: string[]) => void
  onReview: () => void
  onAdd: () => void
}

export interface NewEssayInput {
  name: string
  /** A college on the student's list, or none (the Common App and the like). */
  collegeId?: string
  promptKind: import('../../../../shared/essayWorkspace').PromptKind
  prompt: string
  /** The limit's number; absent: no limit. */
  limit?: number
  limitUnit: 'words' | 'characters'
  /** YYYY-MM-DD. */
  deadline?: string
  /** "Start from Why Halden's current draft" was ticked: that essay's id. */
  startFromId?: string
}

/** What the dialog starts filled in with: a card of the Essays home's `Start a new essay`. Every field can still be changed. */
export interface NewEssayStart {
  promptKind?: import('../../../../shared/essayWorkspace').PromptKind
  prompt?: string
  limit?: number
  limitUnit?: 'words' | 'characters'
}

export interface NewEssayDialogProps {
  studentFirstName: string
  /** Fields filled in when it opens. */
  start?: NewEssayStart
  /**
   * Opened from `Essays` in the sidebar, where no student is given: the dialog asks for one first.
   * The colleges and `startFrom` are then those of `studentId`. Absent: the student is already known.
   */
  students?: { id: string; name: string }[]
  studentId?: string
  onStudent?: (studentId: string) => void
  colleges: { id: string; name: string }[]
  /** Filled in when the dialog was opened from the "No essays yet for" line. */
  collegeId?: string
  /** Another essay of this kind that has text, to offer the one checkbox for. Undefined: no checkbox. */
  startFrom: (kind: import('../../../../shared/essayWorkspace').PromptKind) => { id: string; name: string } | undefined
  busy?: boolean
  problem?: string
  onClose: () => void
  onCreate: (input: NewEssayInput) => void
}

// ── Phase 4: the Plan tab ────────────────────────────────────────────────────
// The rail's Plan tab in its three states, for a counselor and for a student.
// Layout only: every string that depends on a date or a count arrives worded.

/** One day of the 14-day line. */
export interface PlanTabDay {
  /** YYYY-MM-DD. */
  date: string
  /** For the dot's tooltip and for screen readers: "Dec 3: 42 words added, 11 cut". */
  label: string
  /** The essay changed that day: a dot. Otherwise a faint tick. */
  changed: boolean
  /** A named version was saved that day: a ring around the dot. */
  named?: boolean
}

export interface PlanTabProps {
  side: 'counselor' | 'student'
  studentFirstName: string
  /**
   * `blank`: no plan page saved. `building`: the one line with an accent dot.
   * `built`: the plan. `failed`: the build made nothing, so the first lines of
   * the page as written and `Try again`. `written`: a page is saved and nothing
   * is built from it yet (a student's side before a counselor opens the essay):
   * the first lines of the page and `Open the plan`.
   */
  state: 'blank' | 'building' | 'built' | 'failed' | 'written'
  /** The page's first lines, for `failed` and `written`. */
  pageText?: string
  /** `built` only. */
  summary?: string
  /** "Built by the assistant from your plan · saved Dec 2 · checked against last night’s draft". */
  builtLine?: string
  /** The page changed after the last build: "Maya added to the plan Dec 4", in the warn colour, with `Rebuild` for a counselor. */
  changedLine?: string
  points: PlanPoint[]
  /** Titles of the stories the points come from, by story id: a point with one is a link. */
  storyTitles?: Record<string, string>
  /** "139 / 650", "Jan 1" and "27 days left", "Last night". Any may be absent. */
  facts: { words?: string; due?: string; dueIn?: string; lastEdit?: string }
  step?: { what: string; whose: string; due?: string; late: boolean }
  /** Fourteen days, oldest first. Empty: the essay has no edits, and the line is not shown. */
  days: PlanTabDay[]
  /** A counselor only: "Most of this essay (412 of 520 words) arrived in one edit on Dec 3." */
  pattern?: string
  /** Something is being saved: the row controls are off. */
  busy?: boolean
  /** Why the last change could not be saved, in words. */
  problem?: string

  onWritePlan: () => void
  /** `Edit plan` and `Open the plan`: the plan page in the middle. */
  onOpenPlan: () => void
  /** `Rebuild` and `Try again`. A counselor only. */
  onRebuild?: () => void
  onStory: (storyId: string) => void
  /** A counselor only, each on a row's hover or focus. */
  onRename?: (pointId: string, text: string) => void
  onRemove?: (pointId: string) => void
  onFlip?: (pointId: string, inDraft: boolean) => void
  onAddPoint?: (text: string) => void
  /** `Set a step`, and changing the one there. A counselor only. */
  onSetStep?: () => void
  /** `I finished this step`, a student's own step only. */
  onFinishStep?: () => void
  /** A day with a change was pressed: compare it with the day before. */
  onCompareDay: (date: string) => void
  /** `Version history in Google Docs`. Absent: the essay is not a Google Doc, and the line is not shown. */
  onHistory?: () => void
}

// ── Phase 4: reviews in the Chat tab ─────────────────────────────────────────
// A sent review is one card in the chat; pressing it opens the review inside
// the Chat tab. Layout only: counts and names arrive worded.

/** What a person may do to one item, in the order the buttons show. */
export type ReviewAct = 'accept' | 'reject' | 'reply' | 'resolve' | 'drop'

/** The one quiet line above a counselor's chat box while feedback is held. */
export interface ReviewNotSentProps {
  /** "5 comments and 3 suggested edits not sent yet". */
  line: string
  onSend: () => void
}

/** The dialog `Send review` opens: one optional line, and the one filled button. (`Send review` above the chat box is a medium-weight link, as the reference draws it.) */
export interface SendReviewDialogProps {
  /** "5 comments, 3 suggested edits". */
  counts: string
  studentFirstName: string
  /** Where they go: true when the essay is a Google Doc (the dialog says they are written into the doc under the counselor's name). */
  inGoogleDoc: boolean
  busy?: boolean
  problem?: string
  onSend: (line: string) => void
  onClose: () => void
}

/** The card a sent review is in the chat, on both sides. */
export interface ReviewCardProps {
  /** "Review from Ms. Alvarez". */
  title: string
  /** "5 comments, 3 suggested edits". */
  counts: string
  /** The counselor's own line, when they wrote one. */
  line?: string
  done: number
  total: number
  /** "Dec 4" or "2 min ago". */
  when?: string
  /** A counselor only: items that were not written because the words changed ("2 were not sent: the text changed"). */
  notSent?: string
  /** The button's word: "Open" for the counselor who sent it, "Go through them" for the student. */
  openLabel: string
  onOpen: () => void
}

/** The review opened inside the Chat tab, with a back arrow: every item, or one at a time. */
export interface ReviewListProps {
  side: 'counselor' | 'student'
  /** "Review from Ms. Alvarez". */
  title: string
  line?: string
  items: ReviewItem[]
  /** What this person may do to an item, in order. Empty: nothing (it is settled, or it is settled in Google Docs). */
  acts: (item: ReviewItem) => ReviewAct[]
  /** One line under the list when this person settles items somewhere else: "Accept, reject and reply in the Google Doc. What you do there shows here." */
  elsewhere?: string
  /** The item being saved. */
  busyId?: string
  problem?: string
  onBack: () => void
  /** `Show in the essay`. Absent: the essay cannot be moved to the place from here. */
  onShow?: (itemId: string) => void
  onAct: (itemId: string, act: ReviewAct, body?: string) => void
}

// ── Phase 4: the Assistant tab ───────────────────────────────────────────────
// The one assistant, opened on an essay. Layout only: the turns arrive worded,
// and a proposal is something the counselor accepts here, never a change.

/** Something the assistant proposed, as one bordered item under its answer. */
export interface AssistantProposalView {
  id: string
  /** The head: a story's title ("Fixed the school PA system"), or "A note for the plan", "Next step", "A message for the chat", "A task for Today". */
  title: string
  /** The words proposed, or why: a caption under the head. */
  body: string
  /** Link-style actions in order: `Send to chat`, `Add to the plan`, `Set this step`, `Keep this story`, `Add to Today`, `Dismiss`. */
  actions: { key: string; label: string }[]
  /** Once decided: "Added to the plan", "Dismissed". No actions show then. */
  done?: string
  /** The head opens something to look at (a story's peek). */
  peek?: boolean
}

export interface AssistantTurn {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** Where a turn was sent when it was not here: "On Today", "In Why Halden". A small caption above it. */
  where?: string
  proposals: AssistantProposalView[]
}

export interface AssistantTabProps {
  turns: AssistantTurn[]
  /** The history is being read. */
  loading?: boolean
  /** An answer is on its way, in words: "Reading the essay…". */
  thinking?: string
  problem?: string
  onRetry?: () => void
  /** The pill questions under the last answer: "Does this answer the prompt?". */
  suggestions: string[]
  draft: string
  onDraft: (text: string) => void
  /** Enter in the box, or a press on a pill. */
  onAsk: (text: string) => void
  onAction: (proposalId: string, key: string) => void
  onPeek?: (proposalId: string) => void
  /** The proposal being saved. */
  busyId?: string
}

// ── The Essays home (`Essays` in the sidebar) ────────────────────────────────
// Every essay of the firm in one list or grid. Layout only: the rows, the
// counts and the menus' choices arrive worked out (src/lib/essayHome.ts).

export interface EssayHomeViewProps {
  home: import('../../../lib/essayHome').EssayHome
  filters: import('../../../lib/essayHome').HomeFilters
  sort: import('../../../lib/essayHome').HomeSort
  view: 'list' | 'grid'
  /** The cards after `Blank essay` in `Start a new essay`, each with its name under it. */
  starts: { id: string; name: string }[]
  /** `New template`, the dashed last card. Absent: no such card. */
  onNewTemplate?: () => void
  /** A ninth card, `All templates`, when the firm has more than the band shows. Absent: none. */
  onAllTemplates?: () => void
  /** The data is still being read. */
  loading?: boolean
  /** It could not be read: one line, with Try again. */
  problem?: string
  onRetry?: () => void
  onSearch: (q: string) => void
  onStatus: (status: import('../../../lib/essayHome').HomeStatus) => void
  onStudent: (studentId: string | undefined) => void
  onCollege: (college: string | undefined) => void
  onDue: (due: import('../../../lib/essayHome').HomeDue | undefined) => void
  onClear: () => void
  onSort: (sort: import('../../../lib/essayHome').HomeSort) => void
  onView: (view: 'list' | 'grid') => void
  /** A press on a row or a card, Enter on the row reached, or the menu's `Open`. `tab` is where its status points. */
  onOpen: (row: import('../../../lib/essayHome').HomeRow, tab?: 'chat' | 'plan') => void
  /** `New essay`, on the heading's line, and `Blank essay`. Absent: no students to make one for. */
  onNewEssay?: () => void
  /** A card of `Start a new essay` after `Blank essay`. */
  onStart: (startId: string) => void
  /** The row menu's other five. */
  onOpenPlan: (row: import('../../../lib/essayHome').HomeRow) => void
  onGoToStudent: (row: import('../../../lib/essayHome').HomeRow) => void
  onRename: (row: import('../../../lib/essayHome').HomeRow) => void
  /** Absent: the item is not in the menu. */
  onSaveTemplate?: (row: import('../../../lib/essayHome').HomeRow) => void
  onRemind: (row: import('../../../lib/essayHome').HomeRow) => void
}
