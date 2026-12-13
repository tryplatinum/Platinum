// Everything the landing page shows, as data: every word, every sample and each
// scene's place in the timeline. All of it is invented: Emily Chen, her father,
// her counselor Sarah, the other students, counselors and the firm do not exist.
// The college is MIT, Emily's top choice.
//
// The sentences are the reference's (design/reference/landing/index.html) except
// where the code does not support a claim; those are reworded to what Platinum
// does today. Each ruling is in docs/BUILD_LOG.md under "landing-outcome", and a
// note beside the data says what it rests on. No customer names, testimonials,
// counts of users, time saved, percentages or prices. The clock times belong to
// the invented story and are never a claim about speed.

import type { SceneId, SceneSpec } from './contract'

/** The hold before an approved message is sent. The same number as UNDO_SECONDS in shared/outbox.ts (scripts/test-outbox.ts checks it). */
export const UNDO_SECONDS = 10

/** The header's anchors, and the scene each lands on. */
export const ANCHORS: { id: SceneId; label: string }[] = [
  { id: 'after', label: 'After the meeting' },
  { id: 'caseload', label: 'Your caseload' },
  { id: 'essays', label: 'Essays' },
  { id: 'firm', label: 'For firms' },
]

export const FOOTER = 'Platinum is a product in development. Everyone shown on this page is invented.'

/** The words of the header, the skip link, the footer's links and the browser tab (the product's name comes from ../brand). */
export const CHROME = {
  title: (product: string) => `${product}: a workspace for private college counselors`,
  skip: 'Skip to early access',
  logoSuffix: 'back to top',
  navLabel: 'On this page',
  signIn: 'Sign in',
  earlyAccess: 'Early access',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
}

// ── 1. Hero: the desk clears ─────────────────────────────────────────────────

export const HERO = {
  label: 'You do the counseling. We do the rest.',
  kicker: 'For private college counselors and counseling firms',
  /** The headline's three lines; the last is the italic half. */
  lines: ['You do the', 'counseling.', 'We do the rest.'],
  lede: 'Platinum writes up the meeting, chases the deadlines and keeps every parent in the loop. Your hours go back to students.',
  primary: 'Request early access',
  secondary: 'Watch a meeting end',
  /** After the number of slips taken. */
  counted: 'of 8 off your desk',
  leftLabel: 'What’s left on your desk',
  left: 'Ask Emily why robotics matters to her.',
  cue: 'Scroll. Watch the desk clear.',
  sr: 'Eight chores sit around the page: the meeting write-up, a reminder, a translated parent update, an invoice and more. As you scroll, Platinum takes them one by one. What is left is the conversation with the student.',
}

export interface Slip {
  when: string
  text: string
  /** Its place on a laptop, in percent of the screen, and its resting angle in degrees. */
  left: number
  top: number
  angle: number
  /** How far it drifts with the pointer, in px at the screen's edge. */
  depth: number
  /** Left out on a phone. */
  wide?: boolean
  lang?: { text: string; lang: string }
}

/**
 * Eight chores, each something Platinum does today: the meeting recap and tasks
 * (drafted from the notes), reminder drafts, a parent update in Chinese, the
 * students needing attention, meeting briefs, an invoice draft from confirmed
 * hours (Billing), the tasks that expect a document and have none, and hours
 * (a held meeting becomes hours to confirm). A person still approves whatever leaves.
 */
export const SLIPS: Slip[] = [
  { when: 'Tonight', text: 'Write up Emily’s meeting', left: 60, top: 13, angle: -5, depth: 30 },
  { when: 'Again', text: 'Remind Priya about her draft', left: 78, top: 26, angle: 4, depth: -40 },
  { when: 'For Mr. Chen', text: 'Translate the update into 中文', left: 55, top: 34, angle: 3, depth: 22, wide: true },
  { when: 'Friday', text: 'Who is behind this week?', left: 83, top: 46, angle: -4, depth: 50, wide: true },
  { when: 'Tomorrow', text: 'Prep for four meetings', left: 54, top: 60, angle: -3, depth: -26 },
  { when: 'Month end', text: 'Invoice the Park family', left: 80, top: 68, angle: 5, depth: 36, wide: true },
  { when: 'Still missing', text: 'Chase Marcus for his transcript', left: 58, top: 80, angle: 2, depth: -34 },
  { when: 'Tuesday', text: 'Log this week’s hours', left: 82, top: 86, angle: -6, depth: 28, wide: true },
]

// ── 2. After the meeting: one page of notes ──────────────────────────────────

/**
 * The film's three beats. Beat one says "your notes" only: starting from a
 * recording or transcript needs a setting that is off by default (RECORDING).
 */
export const FILM = {
  /** The big clock behind the sheets reads this, then the beat number (4:31, 4:32, 4:33). */
  clockPrefix: '4:3',
  /** Screen-reader text after a draft line: the phrase of the notes it came from. */
  fromNotes: ', from the notes: ',
  label: 'One page of meeting notes becomes the recap, the tasks and the parent update',
  student: 'Emily Chen',
  meeting: 'Check-in · Nov 24',
  notesLabel: 'The counselor’s notes from the meeting',
  beats: [
    { kicker: '4:31 PM · your notes', head: 'The meeting ends.', tail: 'So does the paperwork.' },
    { kicker: '4:32 PM · hover a line to see where it came from', kickerTouch: '4:32 PM · tap a line to see where it came from', head: 'One page in.', tail: 'Four drafts out.' },
    { kicker: '4:33 PM', head: 'Every parent,', tail: 'in their language.' },
  ],
  letterTo: 'To Mr. Chen · parent update',
  langLabel: 'Language of the update',
  /** Facts are worked out by Platinum's own code and the draft is written around them; nothing checks them after, so the promise made is the approval, not that they cannot change. */
  letterFoot: 'Shaded words are facts from Emily’s record. You approve every word before it goes.',
}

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

// ── 3. Send ──────────────────────────────────────────────────────────────────

/**
 * Email goes through the approving counselor's own Gmail and a text through
 * their own iPhone (where the firm's deployment has those turned on), after a
 * ten second hold that Undo cancels.
 */
export const SEND = {
  label: 'Approving the parent update',
  kicker: '4:34 PM',
  channelLabel: 'Send as',
  channels: [
    { id: 'email', label: 'Your email' },
    { id: 'text', label: 'Your texts' },
  ],
  sheetTo: { email: 'Email to Mr. Chen', text: 'Text to Mr. Chen' },
  /** The start of the update on the sheet beside the Send button. */
  preview: '陳先生您好，我是 Emily 的升學顧問 Sarah。跟您更新一下近況…',
  previewLang: 'zh-Hant',
  heads: {
    draft: { head: 'One click.', tail: 'It’s sent.' },
    holding: { head: 'Sending.', tail: 'Or undo.' },
    sent: { head: 'Sent.', tail: { email: 'From your own Gmail.', text: 'From your own iPhone.' } },
  },
  buttons: { draft: 'Send', holding: 'Undo', sent: 'Start over' },
  says: {
    draft: 'From your own Gmail or your own phone. Nothing leaves until you click.',
    holding: 'Ten seconds to change your mind.',
    sent: 'Demo only. Nothing left this page.',
  },
} as const

// ── 4. The caseload, then the assistant ──────────────────────────────────────

export const NAMES = ['Emily Chen', 'Marcus Bell', 'Priya Raman', 'Dana Whitfield', 'Jonah Park', 'Sofia Reyes', 'Theo Lindqvist', 'Amara Okafor', 'Lucas Tran', 'Nina Kowalski', 'Ravi Menon', 'Grace Liu', 'Owen Hartley', 'Maya Goldberg', 'Caleb Yoon', 'Isla Moreno', 'Felix Brandt', 'Zoe Nakamura', 'Andre Silva', 'Hana Sato', 'Miles Carter', 'Leah Abrams', 'Kai Fong', 'Ruby Castillo', 'Noah Petrov', 'Ines Duarte', 'Samir Haddad', 'Tessa Quinn', 'Leo Marchetti', 'Aisha Rahman', 'Cole Bennett', 'Yuna Kim', 'Diego Alvarez', 'Freya Olsen', 'Jude Ibarra', 'Mina Zhao']

/** The count runs between these as the scene is scrolled. */
export const CASELOAD_FROM = 12
export const CASELOAD_TO = NAMES.length

/**
 * Today's briefing. Each line is a kind the briefing really shows: a student
 * gone quiet ("nothing in N days", with what waits on them; quiet means seven
 * days or more with nothing done by the student), a promise that is overdue,
 * and an essay that grew by a number of words. `name` is the student's place in NAMES.
 */
export const BRIEFING = {
  label: 'A growing caseload, and the assistant that works across it',
  kicker: 'Your caseload',
  head: 'More students.',
  tail: 'Nobody slips.',
  title: 'Today’s briefing',
  written: 'Written this morning at 8:02',
  lines: [
    { name: 4, text: 'Jonah has gone quiet: nothing in 9 days, 2 tasks waiting.' },
    { name: 7, text: 'Amara promised her activity list by Monday. It is overdue.' },
    { name: 2, text: 'Priya’s essay grew by 180 words.' },
  ],
  hint: 'Click a line to find the student',
  source: 'Written from the record',
  /** After the count. */
  tag: 'students on your list. Still three lines to read.',
}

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
 * brief tomorrow's meetings (prepare_meeting_brief). After "Approve all" the
 * count reads "approved", not "sent": each still waits its ten seconds.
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

/** Beat two, and the student's side: a page opened from a link, with a task she can tick; the counselor sees it done. */
export const ASSISTANT = {
  kicker: 'The assistant',
  head: 'Hand it',
  tail: 'the busywork.',
  choresLabel: 'Things to hand over',
  phone: {
    hello: 'Hi Emily',
    message: 'Your November transcript is due tomorrow.',
    task: 'Upload the November transcript',
    before: 'Her side: a link, no app. Tick it.',
    after: 'Sarah sees it done.',
  },
}

// ── 5. Voice ─────────────────────────────────────────────────────────────────

/**
 * What the counselor profile really holds and the drafts really use
 * (shared/profile.ts, server/profilePrompt.ts): the tone and length of up to
 * three messages the counselor pastes in, what they told it in their own words,
 * the lead they usually give a task (learned from their past tasks), and how
 * often they edit a kind of draft.
 */
export const HABITS = ['Your tone, from messages you wrote', '“Good news first,” you said', 'A week’s lead on tasks', 'You edit reminders']

export const VOICE = {
  label: 'The assistant learns how you work',
  kicker: 'Not a generic chatbot',
  head: 'It sounds',
  tail: 'like you.',
  pickLabel: 'Whose voice',
}

export const VOICES = [
  { label: 'Any AI', to: 'Draft to Emily', text: 'Dear Emily, I hope this message finds you well. I am writing to remind you that your November transcript has not yet been uploaded. Please upload it at your earliest convenience. Best regards, Sarah' },
  { label: 'Yours', to: 'Text to Emily', text: 'Emily! PIQ 2 draft looked great. One thing: can you upload the November transcript tonight? Talk soon, Sarah' },
]

// ── 6. Essays ────────────────────────────────────────────────────────────────

export const ESSAYS = {
  label: 'The essay workspace',
  kicker: 'The essay workspace',
  /** "It never [writes] the essay.", with the middle word struck through. */
  head: ['It never', 'writes', 'the essay.'],
  lede: 'You coach. The student writes. Your name stays clean.',
  docTitle: 'Emily Chen · UC essay 2',
  docMeta: 'Google Doc · draft 1',
  toolsLabel: 'What the assistant tells you about an essay',
  ghostHead: 'For you, not on her draft',
  ghost: 'Try the buttons under the essay.',
  dodge: 'Write it for me',
  refused: 'No such button exists. Her sentences stay hers.',
  planHead: 'Plan',
  onThePage: (done: number, total: number) => `${done} of ${total} on the page`,
}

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
 * What the assistant gives the counselor about an essay: what is missing
 * (planMissing), a question to ask the student (planDig), something from her
 * record (planIdeas). Notes to the counselor, never a comment on the draft, a
 * suggested edit or a sentence of the essay.
 */
export const ESSAY_NOTES = [
  { tool: 'What is missing?', head: 'Missing', sentence: 2, text: 'The first of those forty minutes is not on the page yet.' },
  { tool: 'A question to ask', head: 'Ask Emily', sentence: 3, text: 'What did your grandfather say the first time he let you near the iron?' },
  { tool: 'From her record', head: 'From her activities', sentence: 0, text: 'Robotics captain, two seasons. She rebuilt the arm twice.' },
]

// ── 7. The firm ──────────────────────────────────────────────────────────────

/**
 * The owner's ledger. An owner invites a counselor; templates and reminder
 * rules are the firm's; a held meeting becomes hours to confirm; confirmed
 * hours reach an invoice draft; Activity records who approved a message; "Send
 * reminders automatically" is the owner's and covers rule reminders only; the
 * idle sign-out is one setting the owner makes for the whole firm (a length of
 * time, never off, so it is shown as a choice of the real lengths and not as a
 * switch); a spreadsheet of students can be imported; every member can
 * download a copy of the firm's data.
 */
export const FIRM = {
  label: 'For the owner of a counseling firm',
  kicker: 'For the firm’s owner',
  head: 'Grow the firm.',
  tail: 'Keep the standard.',
  team: {
    label: 'Your counselors',
    people: [
      { initial: 'S', name: 'Sarah', note: 'owner' },
      { initial: 'D', name: 'David' },
    ],
    invite: 'Invite a counselor',
    invited: { initial: 'M', name: 'Mei', note: 'joined just now' },
    before: 'Each one works from the firm’s templates, reminder rules and approval step.',
    after: 'Mei starts with the firm’s templates, reminder rules and approval step. Nothing to set up twice.',
  },
  flow: {
    label: 'One meeting, followed',
    meeting: { head: 'Tue · 4:30 PM', text: 'Emily’s check-in with Sarah' },
    hours: { head: 'Hours', value: '0.75 h', confirm: 'Confirm', confirmed: 'Confirmed' },
    invoice: { head: 'Invoice · Chen family', before: '3.50 h', after: '4.25 h', text: 'December, draft' },
    record: {
      head: 'On the record',
      waiting: 'The update to Mr. Chen is waiting for Sarah’s click.',
      sent: { email: 'Sarah approved the update to Mr. Chen. Sent by email, 4:34 PM.', text: 'Sarah approved the update to Mr. Chen. Sent by text, 4:34 PM.' },
    },
  },
  switches: {
    label: 'Your switches',
    auto: 'Send reminders automatically',
    autoOn: 'On. Reminders for due tasks now go out by themselves. Everything else still waits for a click.',
    autoOff: 'Off. Every reminder waits for a click.',
    idle: 'Sign out when idle',
    /** The lengths the owner can choose; the second is shown first. */
    idleChoices: ['15 min', '30 min', '1 h', '2½ h', '4 h'],
    idleStart: 1,
    importLabel: 'Bring a spreadsheet',
    importBefore: 'Coming from a spreadsheet? Your students come with you.',
    imported: ['Noah', 'Ines', 'Samir', 'Tessa', 'Leo'],
    importAfter: '5 students in, from one file.',
  },
  under: 'Only your firm sees your firm’s students. Export a copy whenever you like.',
}

// ── 8. Close ─────────────────────────────────────────────────────────────────

export const CLOSE = {
  label: 'Request early access',
  kicker: 'Early access',
  head: 'Your',
  tail: 'turn.',
  from: 'Two Berkeley students who went through college counseling ourselves. We are building this with working counselors, a few at a time.',
  ps: { waiting: 'P.S. Emily’s update is still waiting for your click.', sent: 'P.S. Emily’s update went out. One click.' },
  fields: { name: 'Your name', email: 'Work email', practice: 'Practice', counselors: 'Counselors in your practice' },
  counselors: ['Just me', '2 to 5', '6 to 10', 'More than 10'],
  submit: 'Request early access',
  /** The line under the button, by state. "sent" is shown only when the server answered that the request was saved. */
  says: {
    idle: 'We read every request ourselves.',
    sending: 'Sending your request…',
    sent: 'Your request was sent. We will write to you at the address you gave.',
    not_open: 'Nothing was saved. Early access requests are not open yet, so your details were not stored. Please come back soon.',
    failed: 'Your request was not sent. Please try again in a moment.',
  },
} as const

// ── The eight scenes ─────────────────────────────────────────────────────────

/**
 * Each scene's place in the timeline: its length in screens of scrolling (its
 * entrance included), the thresholds of its own progress that switch its beats,
 * and how it arrives. About 13 screens in all. `rest` is where an anchor lands
 * when the default (just past the first step) is not the state the anchor
 * names: the caseload before its second beat, the firm with its ledger built.
 */
export const SCENES = {
  top: { id: 'top', length: 1.4, steps: [], transition: 'none' },
  after: { id: 'after', length: 2.8, steps: [0, 0.36, 0.68], transition: 'iris' },
  send: { id: 'send', length: 1.2, steps: [], transition: 'iris2' },
  caseload: { id: 'caseload', length: 2.4, steps: [0.52], transition: 'wipe', rest: 0.4 },
  voice: { id: 'voice', length: 1.2, steps: [0.2], transition: 'flip' },
  essays: { id: 'essays', length: 1.3, steps: [0.12], transition: 'side' },
  firm: { id: 'firm', length: 1.9, steps: [0, 0.15, 0.3], transition: 'zoom', rest: 0.4 },
  reply: { id: 'reply', length: 1, steps: [], transition: 'box' },
} as const satisfies Record<SceneId, SceneSpec>

/** Top to bottom. */
export const SCENE_ORDER: readonly SceneId[] = ['top', 'after', 'send', 'caseload', 'voice', 'essays', 'firm', 'reply']
