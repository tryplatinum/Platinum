// Everything the landing page shows, as data. All of it is invented: Emily Chen,
// her father, her counselor Sarah, the other students and the firm do not exist.
// The college is MIT, Emily's top choice. The sentences are the page's settled
// copy (design/reference/landing/index.html), with the changes that keep each
// claim true to what the product does (docs/BUILD_LOG.md, landing-turned-up).

/** The hold before an approved message is sent. The same number as UNDO_SECONDS in shared/outbox.ts (scripts/test-outbox.ts checks it). */
import type { SceneId, SceneSpec } from './contract'

export const UNDO_SECONDS = 10

/** The header's anchors, and the section each lands on. */
export const ANCHORS = [
  { id: 'film', label: 'The page' },
  { id: 'gate', label: 'Sending' },
  { id: 'ask', label: 'The assistant' },
  { id: 'essays', label: 'Essays' },
] as const

// ── The film: one page of notes ──────────────────────────────────────────────

/** A phrase in the notes that something was drafted from. */
export type PhraseId = 'ed2' | 'piq2' | 'piq4' | 'rec' | 'tr' | 'ps' | 'lang' | 'next'

/** The page of notes, line by line: plain words, and the phrases drafts come from. */
export const NOTES: (string | { id: PhraseId; text: string; lang?: string })[][] = [
  [{ id: 'ed2', text: 'Top choice = MIT, CS.' }],
  [{ id: 'piq2', text: 'PIQ 2 first draft done' }, ', ', { id: 'piq4', text: 'PIQ 4 still open.' }],
  [{ id: 'rec', text: 'Ask Mr. Alvarez for math rec.' }],
  [{ id: 'tr', text: 'Nov transcript not uploaded yet…' }],
  [{ id: 'ps', text: 'personal statement: revise' }, ' (2 wks)'],
  ['dad: ', { id: 'lang', text: 'updates in 中文', lang: 'zh-Hant' }],
  [{ id: 'next', text: 'next mtg Nov 29' }],
]

/** Fragments of the notes drifting behind the hero. `wide` ones are left out on a phone. */
export const BITS = [
  { text: 'PIQ 4 still open…', left: 57, top: 17, depth: -46, angle: -7 },
  { text: 'next mtg Nov 29', left: 74, top: 83, depth: 60, angle: 5, wide: true },
  { text: 'dad: updates in 中文', left: 44, top: 88, depth: -30, angle: -3, wide: true, lang: 'zh-Hant' },
  { text: 'MIT = top choice?', left: 83, top: 12, depth: 38, angle: 9 },
  { text: 'ask Alvarez, math rec', left: 3, top: 91, depth: 24, angle: -5, wide: true },
]

/** The four drafts that fly out of the notes. Each line names the phrase it came from. */
export const DRAFTS: { id: string; name: string; count: string; lines: { text: string; from: PhraseId }[] }[] = [
  {
    id: 'recap',
    name: 'Recap',
    count: '3 lines',
    lines: [
      { text: 'Top choice set: MIT, Computer Science', from: 'ed2' },
      { text: 'PIQ 2 has a first draft', from: 'piq2' },
      { text: 'PIQ 4 is still to start', from: 'piq4' },
    ],
  },
  {
    id: 'tasks',
    name: 'Tasks',
    count: '3 new',
    lines: [
      { text: 'Revise the personal statement · Dec 8', from: 'ps' },
      { text: 'Ask Mr. Alvarez for a math rec · Dec 1', from: 'rec' },
      { text: 'Upload the November transcript · Dec 4', from: 'tr' },
    ],
  },
  {
    id: 'profile',
    name: 'Profile',
    count: '2 changes',
    lines: [
      { text: 'Top choice: MIT, Regular Decision', from: 'ed2' },
      { text: 'Father reads Traditional Chinese', from: 'lang' },
    ],
  },
  {
    id: 'update',
    name: 'Parent update',
    count: '1 letter',
    lines: [
      { text: 'To Mr. Chen, in Traditional Chinese', from: 'lang' },
      { text: 'Mentions the next meeting, Nov 29', from: 'next' },
    ],
  },
]

export type Lang = 'en' | 'zh-Hant' | 'zh-Hans'

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'zh-Hant', label: '繁體中文' },
  { id: 'zh-Hans', label: '简体中文' },
]

/** One parent update in three languages. A string is wording; a one-item array is a fact placed from the record, which never scrambles. */
export const UPDATE: Record<Lang, (string | [string])[]> = {
  en: ['Hello ', ['Mr. Chen'], ', this is ', ['Sarah'], ', Emily’s counselor. This week Emily finished the ', ['first draft of her second UC essay'], ' and confirmed ', ['MIT'], ' as her ', ['top-choice'], ' school. ', ['Three things'], ' are due in the next ', ['two weeks'], ': revise the personal statement, ask her math teacher for a recommendation, and upload the ', ['November'], ' transcript. We meet next on ', ['Nov 29'], '.'],
  'zh-Hant': [['陳先生'], '您好，我是 Emily 的升學顧問 ', ['Sarah'], '。跟您更新一下近況：Emily 本週完成了 ', ['UC 申請文章第二篇的初稿'], '，並確認以', ['麻省理工學院'], '作為', ['第一志願'], '。接下來', ['兩週'], '有', ['三件事'], '要完成：修改個人陳述、請數學老師寫推薦信、上傳', ['十一月'], '的成績單。下次會談是 ', ['11 月 29 日'], '。'],
  'zh-Hans': [['陈先生'], '您好，我是 Emily 的升学顾问 ', ['Sarah'], '。跟您更新一下近况：Emily 本周完成了 ', ['UC 申请文章第二篇的初稿'], '，并确认以', ['麻省理工学院'], '作为', ['第一志愿'], '。接下来', ['两周'], '有', ['三件事'], '要完成：修改个人陈述、请数学老师写推荐信、上传', ['十一月'], '的成绩单。下次会谈是 ', ['11 月 29 日'], '。'],
}

/** The update as plain text, for a screen reader. */
export const updateText = (lang: Lang) => UPDATE[lang].map((part) => (typeof part === 'string' ? part : part[0])).join('')

/** Characters a scramble draws from, per language. */
export const SCRAMBLE: Record<Lang, string> = {
  en: 'abcdefghijklmnopqrstuvwxyz',
  'zh-Hant': '的是在學請會這個們為來時後說過還對開現經點從業',
  'zh-Hans': '的是在学请会这个们为来时后说过还对开现经点从业',
}

// ── Send ─────────────────────────────────────────────────────────────────────

/** The start of the update on the sheet beside the Send button. */
export const SEND_PREVIEW = '陳先生您好，我是 Emily 的升學顧問 Sarah。跟您更新一下近況…'

// ── The assistant, slide one: the caseload ───────────────────────────────────

export const NAMES = ['Emily Chen', 'Marcus Bell', 'Priya Raman', 'Dana Whitfield', 'Jonah Park', 'Sofia Reyes', 'Theo Lindqvist', 'Amara Okafor', 'Lucas Tran', 'Nina Kowalski', 'Ravi Menon', 'Grace Liu', 'Owen Hartley', 'Maya Goldberg', 'Caleb Yoon', 'Isla Moreno', 'Felix Brandt', 'Zoe Nakamura', 'Andre Silva', 'Hana Sato', 'Miles Carter', 'Leah Abrams', 'Kai Fong', 'Ruby Castillo']

export interface Chore {
  ask: string
  /** Each student it touches: their place in NAMES, the tag shown beside them, and how many it counts. */
  touches: { name: number; tag: string; count?: number }[]
  counted: string
  /** A button offered at the end, and what the count reads after it. */
  act?: { label: string; after: string }
}

/**
 * Three things to hand the assistant, each something it does: draft a reminder
 * for each student behind (one request, one draft each, "Approve all" under the
 * reply), find the tasks that expect a document and have none (list_files), and
 * brief tomorrow's meetings (prepare_meeting_brief).
 */
export const CHORES: Chore[] = [
  {
    ask: 'Remind everyone who is late',
    touches: [
      { name: 0, tag: 'transcript' },
      { name: 1, tag: 'activity list' },
      { name: 2, tag: 'essay draft' },
      { name: 4, tag: 'rec letter' },
      { name: 6, tag: 'fee waiver' },
      { name: 9, tag: 'test scores' },
      { name: 11, tag: 'transcript' },
    ],
    counted: 'reminders drafted',
    act: { label: 'Approve all 7', after: 'reminders approved' },
  },
  {
    ask: 'Find missing documents',
    touches: [
      { name: 0, tag: 'transcript' },
      { name: 3, tag: '2 forms', count: 2 },
      { name: 5, tag: 'test scores' },
      { name: 8, tag: '2 forms', count: 2 },
      { name: 10, tag: 'transcript' },
    ],
    counted: 'documents missing',
  },
  {
    ask: 'Prep me for tomorrow',
    touches: [
      { name: 0, tag: 'brief ready' },
      { name: 2, tag: 'brief ready' },
      { name: 7, tag: 'brief ready' },
      { name: 10, tag: 'brief ready' },
    ],
    counted: 'briefs for tomorrow',
  },
]

// ── The assistant, slide two: how you work ───────────────────────────────────

/**
 * What the counselor profile really holds and the drafts really use
 * (shared/profile.ts, server/profilePrompt.ts): the tone and length of the
 * counselor's own sample messages, what they told it in their own words, the
 * lead they usually give a task, and how often they edit a kind of draft.
 */
export const HABITS = ['Your tone, from your messages', '“Good news first,” you said', 'A week’s lead on tasks', 'You edit reminders']

export const VOICES = [
  { label: 'Any AI', to: 'Draft to Emily', text: 'Dear Emily, I hope this message finds you well. I am writing to remind you that your November transcript has not yet been uploaded. Please upload it at your earliest convenience. Best regards, Sarah' },
  { label: 'Yours', to: 'Text to Emily', text: 'Emily! PIQ 2 draft looked great. One thing: can you upload the November transcript tonight? Talk soon, Sarah' },
]

// ── Essays ───────────────────────────────────────────────────────────────────

export const PLAN = {
  essay: 'UC essay 2',
  goal: 'Show how I fix things under pressure, and who taught me to.',
  points: [
    { text: 'Open in the gym, mid-failure', on: true },
    { text: 'Grandfather’s soldering iron', on: true },
    { text: 'What I rebuilt, and why', on: false },
    { text: 'What I would not do again', on: false },
    { text: 'End on the next competition', on: false },
  ],
}

/** The draft, sentence by sentence. The student wrote every word of it. */
export const DRAFT = [
  'The gym smelled like solder smoke the morning our robot stopped moving.',
  'I was nervous, more nervous than I had ever been.',
  'I had forty minutes and one spare motor controller.',
  'My grandfather fixed radios in Tainan with a soldering iron older than my mother, and he never once let me hold it.',
]

/**
 * What the assistant gives the counselor about an essay: what is missing, a
 * question to ask the student, ideas from her record. Notes to the counselor,
 * never a comment on the draft, a suggested edit or a sentence of the essay.
 */
export const ESSAY_NOTES = [
  { tool: 'What is missing?', head: 'Missing', sentence: 2, text: 'The first of those forty minutes is not on the page yet.' },
  { tool: 'Dig deeper', head: 'Ask Emily', sentence: 3, text: 'What did your grandfather say the first time he let you near the iron?' },
  { tool: 'Ideas', head: 'From her activities', sentence: 0, text: 'Robotics captain, two seasons. She rebuilt the arm twice.' },
]

// ── The reel ─────────────────────────────────────────────────────────────────

export const STUDENT_TASKS = ['Upload the November transcript', 'Ask Mr. Alvarez for a math rec', 'Revise the personal statement']

/** What the owner's switch sends: rule reminders for tasks that are due, nothing else. */
export const AUTO_REMINDERS = [
  { text: 'Hi Emily, your November transcript is due tomorrow.', meta: 'To Emily · 9:00 AM' },
  { text: 'Hi Marcus, your activity list is due Thursday.', meta: 'To Marcus · 9:00 AM' },
  { text: 'Hi Priya, your essay draft is due Friday.', meta: 'To Priya · 9:00 AM' },
]

// ── The eight scenes ─────────────────────────────────────────────────────────

/**
 * Each scene's place in the timeline: its length in screens of scrolling (its
 * entrance included), the thresholds of its own progress that switch its beats,
 * and how it arrives. About 13 screens in all.
 */
export const SCENES = {
  top: { id: 'top', length: 1.4, steps: [], transition: 'none' },
  after: { id: 'after', length: 2.8, steps: [0, 0.36, 0.68], transition: 'iris' },
  send: { id: 'send', length: 1.2, steps: [], transition: 'iris2' },
  caseload: { id: 'caseload', length: 2.4, steps: [0.52], transition: 'wipe' },
  voice: { id: 'voice', length: 1.2, steps: [0.2], transition: 'flip' },
  essays: { id: 'essays', length: 1.3, steps: [0.12], transition: 'side' },
  firm: { id: 'firm', length: 1.9, steps: [0, 0.3, 0.6], transition: 'zoom' },
  reply: { id: 'reply', length: 1, steps: [], transition: 'box' },
} as const satisfies Record<SceneId, SceneSpec>

/** Top to bottom. */
export const SCENE_ORDER: readonly SceneId[] = ['top', 'after', 'send', 'caseload', 'voice', 'essays', 'firm', 'reply']
