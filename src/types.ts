// Every data shape in the app lives here. Screens, the store, the seed data and
// the services all import from this file.
//
// The database mirrors these shapes (supabase/migrations). When you change one,
// add a migration and update the mapping in data/repo.ts.

import type { ISODate } from './lib/dates'
import type { DeliveryDetail } from '../shared/phoneGateway'
import type { TemplateContent, TemplateKind } from '../shared/templates'
import type { VideoProvider } from '../shared/meetingLinks'
import type { BillingNoteDue } from './lib/billingNotes'
import type { RecordingConsent } from '../shared/transcripts'

export type ID = string
/** A moment, as an ISO string ending in Z. */
export type ISODateTime = string

export type Language = 'en' | 'zh-Hans' | 'zh-Hant'
export type Channel = 'email' | 'wechat' | 'line' | 'text'

/** Who did something. Used for activity entries, attachments and completed tasks. */
export type Actor = 'student' | 'parent' | 'counselor' | 'ai' | 'system'

/** Review state of anything the AI drafted. Nothing leaves "pending" without a counselor. */
export type Review = 'pending' | 'approved' | 'dismissed'

/** Who approved an AI draft, and when. Set at the moment of approval and never without one. */
export interface Approval {
  by: string
  /** The approving account's user id. Absent on approvals recorded before accounts existed. */
  byId?: ID
  at: string
}

/**
 * Where a draft came from. 'claude' = written by the model through /api/ai.
 * 'placeholder' = prepared sample text, used when the endpoint is unreachable
 * or has no key. The interface labels placeholders clearly.
 */
export type AiSource = ({ kind: 'claude'; model: string } | { kind: 'placeholder'; reason: string }) & {
  /**
   * On a parent report or a weekly text: the text as it was drafted, kept from the
   * first time the counselor changes it. Only used to count how often their drafts
   * are approved as written. Never shown to a family and never sent.
   */
  original?: string
}

// ── People ──────────────────────────────────────────────────────────────────

export interface Parent {
  id: ID
  name: string
  /** Name in the parent's own script, used in greetings. */
  localName?: string
  relationship: 'Mother' | 'Father' | 'Guardian'
  language: Language
  /** The channel this parent prefers. Messages to them are drafted for it. */
  channel: Channel
  phone?: string
  email?: string
  wechatId?: string
  lineId?: string
  /** The family's main contact. Escalations and "remind parent" go here first. */
  isPrimary: boolean
  /** Counselor's private note, e.g. "slow to reply, prefers voice messages". */
  note?: string
}

export interface Activity {
  id: ID
  name: string
  role: string
  detail?: string
}

export interface TestScores {
  sat?: number
  act?: number
  toefl?: number
  aps: { subject: string; score: number }[]
}

/** How progress reports go out for one family. There is no scheduler in v0: the schedule is a stated intention. */
export interface ReportSettings {
  schedule: 'after_meetings' | 'every_two_weeks' | 'monthly' | 'manual'
  /** Parents who receive reports. */
  recipientIds: ID[]
}

/**
 * Whether a reminder or weekly text to the student comes with a separate short
 * message to the primary parent. 'when_slipping' = only while the student has a
 * late task or has gone quiet (see isSlipping in lib/derive.ts).
 */
export type ParentCopySetting = 'always' | 'when_slipping' | 'never'

/**
 * A small personal detail the student mentioned: "Regional robotics tournament
 * on Saturday". Saved only once a counselor approves it (or types it in), and
 * used to make texts TO THE STUDENT sound like someone who listens.
 *
 * GUARDRAIL: these never go to anything a parent reads and never to the
 * student link. See notesForDraft in lib/facts.ts and server/studentLink.ts.
 */
export interface PersonalNote {
  id: ID
  studentId: ID
  text: string
  /** The day of the event, when the student gave one. */
  eventDate?: ISODate
  /** True when the student only said roughly when ("sometime next month") and the date is an estimate. */
  eventDateApprox?: boolean
  /**
   * Each time a message that mentioned this note was sent. A note is mentioned
   * once per stage (see noteStage in lib/derive.ts), so nothing is repeated.
   */
  uses: NoteUse[]
  /** 'meeting' = suggested by the AI from a meeting's notes. 'counselor' = typed in by hand. */
  source: 'meeting' | 'counselor'
  meetingId?: ID
  createdAt: string
  /** Who approved (or wrote) it, and when. A note never exists without one. */
  approval: Approval
}

/**
 * Which task a weekly text leads with. Choosing it is the AI's one judgment in
 * that feature; the code checks the text does lead with this task, and the
 * counselor sees the choice and the reason beside the draft.
 */
export interface WeeklyLead {
  title: string
  /** The AI's one-sentence reason, for the counselor only. */
  reason?: string
  /** False when the AI kept the code's own order (most overdue first). */
  changedOrder: boolean
}

/** One mention of a note in a message the counselor sent. */
export interface NoteUse {
  at: string
  /** 'ahead' = before the event ("good luck"), 'after' = once it happened ("how did it go?"), 'undated' = a note with no date. */
  stage: 'ahead' | 'after' | 'undated'
  in: 'weekly_text' | 'reminder'
  /** The message that mentioned it. Undo in its 10 seconds takes the mention away again. */
  messageId?: ID
}

/** The note a draft drew on, as it read at the time. Shown beside the draft as "Used: …". */
export interface UsedNote {
  id: ID
  text: string
  /** The stage the note was at when the draft was written. Recorded on the note when the message is sent. */
  stage?: NoteUse['stage']
}

export interface Student {
  id: ID
  firstName: string
  lastName: string
  /** Name in Chinese, where the family uses one. */
  localName?: string
  gradYear: number
  school: string
  city: string
  email?: string
  phone?: string
  preferredChannel?: Channel
  gpa?: number
  gpaWeighted?: number
  tests: TestScores
  majors: string[]
  interests: string[]
  activities: Activity[]
  counselorNotes: string
  onboardedOn: ISODate
  parents: Parent[]
  reportSettings: ReportSettings
  /**
   * The language of messages Platinum writes to this student: weekly texts,
   * rule reminders, meeting notices, template messages and assistant drafts.
   * Absent means English, including a record from before the column existed.
   */
  language?: Language
  /** False leaves this student out of the weekly texts. Absent means included. */
  weeklyText?: boolean
  /** When a message to the student also goes to the primary parent. Absent means 'when_slipping'. */
  parentCopy?: ParentCopySetting
  /** Archived students keep their history but leave every list. */
  archived?: boolean
  /** The family's consent to recording meetings. Changed only through set_recording_consent; never saved with the student. */
  recordingConsent?: RecordingConsent
}

// ── Work ────────────────────────────────────────────────────────────────────

export type OwnerType = 'student' | 'parent' | 'counselor'
export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskCategory = 'essay' | 'application' | 'testing' | 'recommendation' | 'financial' | 'planning'

export interface Attachment {
  id: ID
  kind: 'file' | 'link'
  /** File name or link label. For files this is the only thing recorded. */
  name: string
  url?: string
  addedOn: ISODate
  addedBy: Actor
}

export interface Task {
  id: ID
  studentId: ID
  title: string
  detail?: string
  category: TaskCategory
  owner: OwnerType
  /** Set when owner is 'parent'. */
  ownerParentId?: ID
  dueDate: ISODate
  status: TaskStatus
  progressNote?: string
  completedOn?: ISODate
  completedBy?: Actor
  createdOn: ISODate
  /** Where the task came from. AI-sourced tasks only exist once approved. */
  source: 'counselor' | 'ai_meeting' | 'ai_notes'
  meetingId?: ID
  /** Set on tasks that began as an AI draft. */
  approval?: Approval
  /** The task asks for a document of this category. Until one is attached it counts as "requested and not received". */
  expectsDocument?: DocCategory
  attachments: Attachment[]
  /** The template this task was made from, if it was. */
  templateId?: ID
}

export type ApplicationPlan = 'ED' | 'ED2' | 'EA' | 'REA' | 'RD' | 'Rolling' | 'UC'
export type CollegeStatus =
  | 'considering'
  | 'in_progress'
  | 'submitted'
  | 'admitted'
  | 'deferred'
  | 'waitlisted'
  | 'denied'

export interface CollegeApp {
  id: ID
  studentId: ID
  name: string
  /** Not set yet on a college added from the directory or from a draft. */
  plan?: ApplicationPlan
  /** Not set yet on a college added from the directory or from a draft. */
  deadline?: ISODate
  status: CollegeStatus
  fit: CollegeFit
  note?: string
  /** The college_directory row this is linked to (the federal UNITID). Absent on free-text rows. */
  directoryUnitid?: number
  /** Why it has the band it has, in words. */
  fitReason?: string
  fitSetBy?: 'rule' | 'counselor'
  /** When it was put on the list (colleges.created_at). Read only: the database sets it. Used by the meeting timeline. */
  addedAt?: string
}

export type CollegeFit = 'Reach' | 'Target' | 'Likely'

// ── Documents and essays ────────────────────────────────────────────────────

export type DocumentKind = 'essay' | 'transcript' | 'score_report' | 'recommendation' | 'resume' | 'other'
export type DocCategory = 'academic' | 'testing' | 'application' | 'recommendation' | 'financial' | 'other'

export type EssayStatus = 'not_started' | 'drafting' | 'waiting_on_student' | 'needs_feedback' | 'revising' | 'final' | 'submitted'

export interface EssayDraft {
  n: number
  text: string
  savedOn: ISODate
}

export interface EssayFeedbackPoint {
  area: 'Structure' | 'Clarity' | 'Answers the prompt'
  /** Where in the draft, e.g. "Paragraph 2". */
  location?: string
  observation: string
  /** A question for the student to think about. Never replacement text. */
  question: string
}

export interface EssayFeedback {
  overall: string
  strengths: string[]
  points: EssayFeedbackPoint[]
  review: Review
  generatedOn: ISODate
  /** The draft number the feedback was written about. */
  draftN?: number
  source: AiSource
  approval?: Approval
  /** The essay's status when the feedback was approved, so Undo can put it back. Cleared by Undo. */
  statusBefore?: EssayStatus
}

/**
 * A stored file, a link, or an essay. `kind: 'essay'` documents carry the essay
 * fields and live in the Essays tab. A stored file has `storagePath` and
 * `fileStatus` and is filed under a folder (`typeId`).
 */
export interface StudentDocument {
  id: ID
  /** '' only on a counselor's upload that has not been given a student yet (it is waiting to be filed). */
  studentId: ID
  name: string
  kind: DocumentKind
  category: DocCategory
  addedOn: ISODate
  addedBy: Actor
  url?: string
  taskId?: ID
  note?: string

  // Essays only.
  essayGroup?: 'college' | 'summer'
  /** School, system or program the essay is for: "University of California", "NYU", "COSMOS". */
  target?: string
  /** What the essay is about, in a few words. */
  topic?: string
  essayPrompt?: string
  wordLimit?: number
  status?: EssayStatus
  /** Oldest first. The last entry is the current draft. Word count is computed from it. */
  drafts?: EssayDraft[]
  feedback?: EssayFeedback

  // Stored files only (see "Files" below). Absent on essays and on older name-or-link rows,
  // except typeId, which older rows also have so they group under a folder.
  typeId?: ID
  title?: string
  originalFilename?: string
  /** {firm_id}/{student_id or _}/{document_id}/{safe name}. Set once, never changed. */
  storagePath?: string
  sizeBytes?: number
  mimeType?: string
  /** Hex SHA-256 of the file. */
  contentHash?: string
  collegeId?: ID
  schoolYear?: string
  uploadedByKind?: 'counselor' | 'student_link'
  uploadedByUser?: ID
  /** The student link a file was dropped through. Absent on counselor uploads and on older drops. */
  studentLinkId?: ID
  /** Where a stored file came from. Absent means an upload. */
  source?: 'upload' | 'google_drive'
  /** Set on a file copied from Google Drive: which Drive file, a link that opens it there, and Drive's modified time when the copy was taken. */
  driveFileId?: string
  driveUrl?: string
  driveModifiedAt?: string
  fileStatus?: FileStatus
  sortedBy?: 'person' | 'auto'
  needsCheck?: boolean
  aiSuggestion?: FileSuggestion
  /** When a counselor first opened it. Absent shows as "New". */
  openedAt?: ISODateTime
  /**
   * A counselor shared it with the student (their page's Essays or Files). Read
   * only here: it changes through set_document_shared (services/sharing.ts), and
   * the store never writes it back.
   */
  sharedWithStudent?: boolean
  /** An essay kept as a Google Doc: the member whose Drive holds it. Read only: the server sets it, the store never writes it back. */
  googleDocOwner?: ID
  /**
   * A document that belongs to no student: in the signed-in member's own files
   * ('mine', readable by its uploader only) or the firm's ('firm'). Absent on
   * every student's document. Migration 20261215000026.
   */
  library?: 'mine' | 'firm'
  /** What Platinum last saw of the Drive file (drive_check). Server only, read only here. */
  driveState?: 'current' | 'newer' | 'gone' | 'no_access'
  driveCheckedAt?: ISODateTime
}

// ── Files ───────────────────────────────────────────────────────────────────

/** uploading: the row exists, the file is on its way. sorting: the AI is deciding. suggested: waiting for a counselor. filed: under a folder. */
export type FileStatus = 'uploading' | 'sorting' | 'suggested' | 'filed'

/** standard: any member of the firm. restricted and firm_only: the firm's owner only, once filed. */
export type FolderSensitivity = 'standard' | 'restricted' | 'firm_only'

/** A folder files are sorted into. The database calls it a document type; the interface always says "folder". */
export interface DocumentType {
  id: ID
  name: string
  /** One line. Shown to counselors and given to the model that sorts files. */
  description: string
  sensitivity: FolderSensitivity
  position: number
  /** Archived folders take no new files. Files already in them stay. */
  archivedAt?: ISODateTime
  /** A folder Platinum relies on: essays live in 'essays', invoices in 'billing'. It cannot be archived or made owner-only (essays) or opened up (billing). */
  systemKey?: 'essays' | 'billing'
  /** 'student': a folder every student has. 'library': a folder of My files and Firm files. Absent reads as 'student'. */
  scope?: 'student' | 'library'
}

/** What the model proposed for a file. Kept after filing. */
export interface FileSuggestion {
  typeId: ID
  title: string
  schoolYear?: string
  /** The name printed on the document, if any. The model never picks a student: code matches this to the roster. */
  studentName?: string
  reason: string
  /** Up to two other folders it could be. */
  alternatives: ID[]
  sure: boolean
  model: string
  at: ISODateTime
}

/** The last four from 20261215000026. */
export type DocumentAction = 'uploaded' | 'auto_sorted' | 'suggested' | 'approved' | 'typed' | 'renamed' | 'viewed' | 'downloaded' | 'deleted' | 'moved' | 'filed_link' | 'copy_updated' | 'drive_checked'

/** One line of a document's log. Insert only. */
export interface DocumentEvent {
  id: ID
  documentId: ID
  actorKind: 'counselor' | 'student_link' | 'system'
  actorUser?: ID
  action: DocumentAction
  detail: Record<string, unknown>
  at: ISODateTime
}

// ── College directory and list drafts ───────────────────────────────────────

export type TestPolicy = 'required' | 'optional' | 'not_required' | 'blind' | 'unknown'

/** Where a group of figures came from and which year it describes. */
export interface DataSource {
  source: string
  year: string
}

/** One institution in the shared directory. A missing figure is absent, never 0. */
export interface DirectoryCollege {
  unitid: number
  name: string
  aliases: string[]
  city?: string
  state?: string
  region?: string
  lat?: number
  lon?: number
  url?: string
  control?: 'public' | 'private_nonprofit' | 'private_for_profit'
  level?: string
  locale?: string
  undergradSize?: number
  /** 0 to 1. */
  admitRate?: number
  satEbrw25?: number
  satEbrw50?: number
  satEbrw75?: number
  satMath25?: number
  satMath50?: number
  satMath75?: number
  act25?: number
  act50?: number
  act75?: number
  pctSubmittingSat?: number
  pctSubmittingAct?: number
  testPolicy?: TestPolicy
  tuitionInState?: number
  tuitionOutOfState?: number
  avgNetPrice?: number
  /** 0 to 1. */
  completionRate?: number
  medianEarnings?: number
  openAdmissions?: boolean
  isActive: boolean
  /** Keyed by field group: admissions, tests, cost, outcomes, ... */
  sources: Record<string, DataSource>
}

/** Undergraduates: small is under 5,000, medium 5,000 to 14,999, large 15,000 or more (SIZE_BANDS in lib/collegeBands.ts). */
export type SizeBand = 'small' | 'medium' | 'large'

/** How many colleges a draft aims for in each band. */
export type ListMix = Record<CollegeFit, number>

/** A directory college named in a draft's preferences. The name is kept so the form can show it without a lookup. */
export interface CollegeRef {
  unitid: number
  name: string
}

/**
 * What the counselor asked for in a draft list. Every field is optional: an
 * empty filter means "any". normalizePreferences in lib/collegeListDraft.ts
 * fills in the defaults.
 */
export interface CollegeListPreferences {
  /** Intended majors as typed, for the AI to read. The filter itself is `programs`. */
  majors?: string[]
  /** Bachelor's programs a college must offer at least one of, by four-digit CIP code. */
  programs?: { cipCode: string; cipTitle: string }[]
  /** Two-letter state codes. A college passes when it is in one of these states or one of `regions`. */
  states?: string[]
  regions?: string[]
  control?: ('public' | 'private_nonprofit' | 'private_for_profit')[]
  sizes?: SizeBand[]
  /** Highest average net price, in dollars. Colleges with none on record are left out when set. */
  maxNetPrice?: number
  /** Open-admission colleges are left out unless this is true. */
  includeOpenAdmission?: boolean
  mix?: ListMix
  /** Always in the draft, banded by the same rules, even when they fail a filter. */
  mustInclude?: CollegeRef[]
  exclude?: CollegeRef[]
}

/** Which rule in lib/collegeBands.ts placed a college in its band. */
export type BandRule = 'admit_rate_under_reach' | 'at_or_above_75th' | 'below_25th' | 'between' | 'admit_rate_alone' | 'open_admission' | 'no_figures'

/**
 * The figures and the rule behind a band, computed in code (bandCollege in
 * lib/collegeBands.ts), never by the model. `summary` is the "why this band"
 * line; it is copied to the list row as its fit reason when the draft is added.
 */
export interface FitBasis {
  summary?: string
  /** True when the band rests on less than the full rule: no test score on file, or figures the college did not report. */
  limitedData?: boolean
  /** What was missing, in words. */
  limitedReason?: string
  rule?: BandRule
  /** The band the rule gave. Differs from the item's band once a counselor has changed it. */
  ruleFit?: CollegeFit
  /** The rule's own "why" line, kept when a counselor changes the band. */
  ruleSummary?: string
  /** The student's figures the rule read. The GPA is recorded for context only: no rule uses it. */
  student?: { test?: 'SAT' | 'ACT'; score?: number; gpa?: number; gpaWeighted?: number }
  /** The college's figures the rule read. test25 and test75 are for the same test as the student's score. */
  college?: { admitRate?: number; openAdmissions?: boolean; test25?: number; test75?: number }
  /** The data year of each figure above. */
  years?: { admissions?: string; tests?: string }
  /** The thresholds in force when the band was set. */
  thresholds?: Record<string, number>
  /** Titles of the college's programs that matched the draft's program filter. */
  programs?: string[]
  /** Set on a college the counselor added to the draft from the directory. */
  addedBy?: 'counselor'
}

/** What a draft's `source` also records about how it was made. All counts are ours, not the model's. */
export interface ListDraftRun {
  at?: ISODateTime
  /** Colleges that passed the filters. */
  matched?: number
  /** Of those, how many were banded and shown to the model (at most 300). */
  considered?: number
  /** Model reasons thrown away by the server's check. */
  rejectedReasons?: number
  /** Colleges added with the stock reason because too few of the model's picks survived. */
  filled?: number
  /** True when the model was asked a second time. */
  askedTwice?: boolean
}

export interface CollegeListDraft {
  id: ID
  studentId: ID
  createdBy?: ID
  preferences: CollegeListPreferences
  /** The model's one overall note. */
  note?: string
  source?: AiSource
  status: 'draft' | 'approved' | 'discarded'
  approvedBy?: ID
  approvedByName?: string
  approvedAt?: ISODateTime
  createdAt: ISODateTime
}

export interface CollegeListDraftItem {
  id: ID
  draftId: ID
  unitid: number
  fit: CollegeFit
  fitBasis: FitBasis
  fitSetBy: 'rule' | 'counselor'
  reason: string
  /** False when the reason is the stock "Matches your filters", not the model's. */
  aiExplained: boolean
  kept: boolean
  position: number
}

// ── Meetings and AI drafts ──────────────────────────────────────────────────

export interface DraftTask {
  id: ID
  title: string
  detail?: string
  category: TaskCategory
  owner: OwnerType
  ownerParentId?: ID
  dueDate: ISODate
  /**
   * 'inferred' when the AI chose the date because the notes gave none.
   * 'unsaid' (drafts from a transcript): no date was said; `dueDate` is a
   * placeholder our code chose, shown as "No date said" for the counselor to set.
   */
  dueDateBasis?: 'stated' | 'inferred' | 'unsaid'
  /** Drafts from a transcript: seconds into the transcript where it was said, when known. */
  at?: number
  review: Review
  approval?: Approval
  /** The title as it was drafted, kept from the first time the counselor changes it. Never shown or sent. */
  original?: string
}

/** A change to a student's profile that the AI suggests. Plain data so it can be persisted. */
export type ProfilePatch =
  | { kind: 'score'; field: 'sat' | 'act' | 'toefl' | 'gpa'; value: number }
  | { kind: 'addActivity'; activity: Activity }
  | { kind: 'setMajors'; value: string[] }
  | { kind: 'addInterest'; value: string }

export interface ProfileChange {
  id: ID
  label: string
  from: string
  to: string
  /** The sentence in the meeting that prompted this. */
  evidence: string
  /** Drafts from a transcript: seconds into the transcript where it was said, when known. */
  at?: number
  patch: ProfilePatch
  review: Review
  approval?: Approval
}

/** A personal detail the AI picked out of a meeting's notes. It becomes a PersonalNote only when approved. */
export interface DraftPersonalNote {
  id: ID
  text: string
  /** The sentence in the meeting that prompted this. */
  evidence: string
  eventDate?: ISODate
  /** True when the date is the AI's estimate of a loose phrase such as "next month". */
  eventDateApprox?: boolean
  /** Drafts from a transcript: seconds into the transcript where it was said, when known. */
  at?: number
  review: Review
  approval?: Approval
}

export interface DraftParentUpdate {
  id: ID
  parentId: ID
  bodyEn: string
  /** In the parent's language. Absent when the parent reads English. */
  bodyLocal?: string
  review: Review
  approval?: Approval
  /** The text as it was drafted (the parent's language when there is one), kept from the first change. Never shown or sent. */
  original?: string
}

export interface Recap {
  /** In the student's language (`language`, English when absent). */
  summary: string
  nextSteps: string[]
  /** Drafts from a transcript: the language the recap is written in. */
  language?: Language
  /** The same recap in English, for the counselor, when `language` is not English. Never sent. */
  summaryEn?: string
  nextStepsEn?: string[]
  /** The student sees the recap only once this is 'approved'. */
  review: Review
  approval?: Approval
  /** The summary and next steps as they were drafted, kept from the first change. Never shown or sent. */
  original?: string
}

/** Everything the AI drafted from one meeting. Each part is reviewed by the counselor. */
export interface MeetingAI {
  /** The meeting in three short lists. Becomes the meeting's record once approved. */
  decided: string[]
  progress: string[]
  watch: string[]
  /** Fuller notes for the counselor. Never shared. */
  notes: string[]
  notesReview: Review
  notesApproval?: Approval
  /** The three lists and the notes as they were drafted, kept from the first change. Never shown or sent. */
  notesOriginal?: string
  draftTasks: DraftTask[]
  parentUpdates: DraftParentUpdate[]
  profileChanges: ProfileChange[]
  /** "Things to remember". Absent on drafts made before the feature existed. */
  personalNotes?: DraftPersonalNote[]
  /**
   * Things the notes say the counselor would do, each an exact quote from the
   * approved notes. Asked of the model once, when the notes are approved. Read
   * only by the counselor's own observations: never a draft, never shown to a
   * family, never sent.
   */
  promises?: { quote: string; askedAt: string }[]
  /** Set once the question was answered, so it is asked once a meeting. */
  promisesAsked?: true
  source: AiSource
  /**
   * Set on drafts the server wrote by itself from a ready transcript
   * (server/transcriptDrafts/run.ts). The database keeps them from a save by a
   * page holding an older copy (meetings_keep_server_drafts), so every edit
   * carries this unchanged.
   */
  auto?: MeetingAutoDrafts
}

/** Where a meeting's automatic drafts came from. */
export interface MeetingAutoDrafts {
  /** The transcript they were drafted from. */
  transcriptId: ID
  /** When the server wrote them (ISO time). A new run writes a new one. */
  at: string
  /**
   * Messages to the family were left out: 'old_meeting' (more than 14 days
   * before the run), 'essay_text' (a draft repeated the student's essay). The
   * review offers "Draft messages too".
   */
  familyLeftOut?: 'old_meeting' | 'essay_text'
  /** Each draft as written, by id ('notes' and 'recap' for those parts): a draft that no longer matches was edited. */
  fingerprints: Record<string, string>
  /** The counselor redrafted from their notes afterwards: these are no longer the transcript's drafts. */
  notesRedraft?: true
}

/** The AI's part of a pre-meeting brief, kept on the meeting once prepared. */
export interface SavedBrief {
  headline?: string
  agenda: { topic: string; why: string }[]
  questions: string[]
  source: AiSource
  preparedOn: ISODate
}

export interface Meeting {
  id: ID
  studentId: ID
  title: string
  date: ISODate
  /** 24h local time, "16:00". */
  time: string
  durationMin: number
  /** "Zoom", "In person", a room. */
  location?: string
  status: 'scheduled' | 'completed'
  /** Notes or a transcript, pasted or typed by the counselor. The AI drafts from this. */
  transcript?: string
  /** The counselor's agenda for an upcoming meeting. */
  agenda?: string[]
  brief?: SavedBrief
  ai?: MeetingAI
  recap?: Recap
  /** The event on the counselor's own Google Calendar that goes with this meeting, if there is one. */
  googleEventId?: string
  /** Where that event stands: see CalendarSync in shared/calendar.ts. */
  googleSync?: string
  /** The video link, https only (shared/meetingLinks.ts). For the firm's members alone: never on the student page, to the assistant, in a log or on the calendar. */
  videoLink?: string
  /** Who made the link: 'manual' is one the counselor pasted. */
  videoProvider?: VideoProvider
  /** The provider's own id for the meeting, once Meet or Zoom make links. */
  videoExternalId?: string
  /** The member who scheduled it. Automatic recording and Zoom recording fetches are theirs only. Kept by the database on every later save. */
  counselorId?: ID
}

// ── Parent reports, sending, reminders ──────────────────────────────────────

export interface ParentReport {
  id: ID
  studentId: ID
  parentId: ID
  createdOn: ISODate
  status: 'draft' | 'sent'
  language: Language
  channel: Channel
  subject: string
  bodyEn: string
  bodyLocal?: string
  sentOn?: ISODate
  meetingId?: ID
  /** Fact lines computed by our code that the draft was written around. Shown beside the draft. */
  facts?: string[]
  /** Absent on reports the counselor wrote by hand. */
  source?: AiSource
  approval?: Approval
}

export type OutboxKind = 'parent_report' | 'reminder_upcoming' | 'reminder_late' | 'meeting_recap' | 'essay_feedback' | 'weekly_text' | 'meeting_notice' | 'invoice' | 'billing_note'

/** Where a queued message is. Delivery itself arrives in M1. */
export type OutboxStatus = 'queued' | 'cancelled' | 'sending' | 'sent' | 'failed'

/**
 * One outbound message. A new row is queued by the database, with the counselor
 * who approved it, and waits 10 seconds before a sender may deliver it.
 */
export interface OutboxMessage {
  id: ID
  sentAt: string
  studentId: ID
  toKind: 'student' | 'parent'
  toName: string
  parentId?: ID
  channel: Channel
  language: Language
  kind: OutboxKind
  body: string
  /** English version, when body is in another language. */
  bodyEn?: string
  /** 'automatic' = a rule reminder queued without a press, because the firm turned on "Send reminders automatically". 'approved' = someone pressed the button. */
  trigger: 'automatic' | 'approved'
  taskId?: ID
  /** How it went out, when that is worth saying: "Sent from your own phone". */
  note?: string
  /** Who approved it, and when. Set on every message. */
  approval?: Approval
  /** Lets the reminder queue know this reminder has already gone out. */
  dedupeKey?: string
  status: OutboxStatus
  /** The sender may deliver it only after this instant. Undo is allowed until then. */
  sendAfter: string
  approvedBy?: ID
  approvedAt?: string
  providerMessageId?: string
  error?: string
  /** Where a text handed to the counselor's own phone stands (outbox.delivery_detail). Unset for every other message. */
  detail?: DeliveryDetail
  /** The meeting a meeting notice is about. Unset for every other kind, and once the meeting is deleted. */
  meetingId?: ID
}

/**
 * What a student or parent wrote back to an email Platinum sent, read from the
 * approving counselor's own Gmail when "Show replies" is on. Email only.
 *
 * `body` is whatever the sender wrote. It is shown as plain text and nothing
 * else, and is never given to the assistant.
 */
export interface Reply {
  id: ID
  studentId: ID
  /** The email it answers. Which conversation it belongs to comes from that message. */
  outboxId: ID
  fromAddress: string
  fromName?: string
  body: string
  /** How many files came with it. They stay in Gmail. */
  attachments: number
  receivedAt: string
  /** Set once someone in the firm has opened the thread it is in. */
  seenAt?: string
}

export type ReminderMode = 'automatic' | 'needs_approval' | 'off'

export interface ReminderRule {
  id: 'student_upcoming' | 'student_late' | 'parent_upcoming' | 'parent_late' | 'parent_escalation'
  label: string
  description: string
  /** Days before the due date (upcoming rules) or days late (escalation). */
  days: number
  mode: ReminderMode
}

export interface ActivityEvent {
  id: ID
  at: string
  studentId: ID
  actor: Actor
  text: string
  /** The signed-in person who wrote a counselor line. The database requires it to be the writer. */
  actorUser?: ID
}

/**
 * The weekly text for one student for one week: the draft, then whether the
 * counselor sent it (from their own phone) or skipped it.
 */
export interface WeeklyText {
  id: ID
  studentId: ID
  /** The first day of the week it belongs to: the firm's weekly text day. */
  weekStart: ISODate
  status: 'draft' | 'sent' | 'skipped'
  body: string
  /** Fact lines computed by our code that the text was built from. Shown beside the draft. */
  facts?: string[]
  source?: AiSource
  /** Set when the counselor pressed Copy or Open in Messages. */
  approval?: Approval
  sentVia?: 'copy' | 'sms'
  /** The "thing to remember" the draft drew on, if any. */
  usedNote?: UsedNote
  /** The task the AI chose to put first as most urgent, and why. Set only when the text really leads with it. */
  lead?: WeeklyLead
  /** The separate short message to the primary parent, when "Also tell parent" is ticked. */
  parentCopy?: ParentCopy
}

/**
 * A short message to the primary parent that goes alongside a text to the
 * student: its own draft, in the parent's language and for their channel, with
 * its own approval and its own log entry. Written by the reminder feature about
 * one task. It never contains a "thing to remember".
 */
export interface ParentCopy {
  parentId: ID
  /** The task it is about: the student's most overdue task, or the next one due. */
  taskId: ID
  channel: Channel
  language: Language
  kind: 'reminder_upcoming' | 'reminder_late'
  /** What the parent reads, in their language. */
  body: string
  /** English, when body is in another language. */
  bodyEn?: string
  source: AiSource
  /** Fixed facts the draft did not carry as given. Shown to the counselor. */
  warnings?: string[]
  status: 'draft' | 'sent'
  approval?: Approval
}

/** A secret link that opens one student's page without a login. The token itself is not stored. */
export interface StudentLink {
  id: ID
  studentId: ID
  createdAt: string
  revokedAt?: string
}

/**
 * A counselor skipped a reminder queue item. `until` null means until they undo
 * it; a date means the skip ends on that calendar day (still active while today < until).
 */
export interface ReminderSkip {
  id: ID
  dedupeKey: string
  skippedAt: string
  until?: ISODate
  skippedBy?: ID
}

/** A draft from the server assistant waiting in the Inbox. */
export type AgentProposalKind = 'message' | 'parent_update' | 'task' | 'profile_change' | 'meeting_times' | 'schedule_meeting' | 'apply_template' | 'task_change' | 'add_college' | 'student_reply'
export type AgentProposalStatus = 'pending' | 'approved' | 'discarded'

export interface AgentProposalSource {
  type: string
  id?: string
  label: string
}

export interface AgentProposal {
  id: ID
  studentId: ID
  threadId: ID
  kind: AgentProposalKind
  payload: Record<string, unknown>
  rationale: string
  sources: AgentProposalSource[]
  status: AgentProposalStatus
  createdAt: string
  decidedBy?: ID
  decidedAt?: string
}

// ── Root ────────────────────────────────────────────────────────────────────

export interface Firm {
  name: string
  /** The day each week's texts to students start: 0 = Sunday … 6 = Saturday. */
  weeklyTextDay: number
  /** "Sort files automatically". Off: uploads land under Other to be checked, and nothing is sent to the model. */
  sortFilesAutomatically: boolean
  counselorName: string
  counselorFirstName: string
  /**
   * The name of every member of the firm, by their sign-in id, so a line one member wrote is
   * shown under that member's name to everyone else. Absent when it could not be read.
   */
  members?: Readonly<Record<ID, string>>
}

/** One reusable thing in the firm's library. `content` has the shape for its kind (shared/templates.ts). */
export interface Template {
  id: ID
  kind: TemplateKind
  name: string
  content: TemplateContent
  archived: boolean
  /** The account that made it. */
  createdBy?: ID
}

/**
 * What a message template made for one recipient. It is a draft, not a
 * message: it waits in the Inbox, and only a counselor's approval queues it.
 */
export interface MessageDraft {
  id: ID
  studentId: ID
  templateId?: ID
  /** Drafts made in one go share this and are shown as one group. */
  batchId: ID
  toKind: 'student' | 'parent'
  parentId?: ID
  toName: string
  channel: Channel
  language: Language
  /** The outbox kind it is queued as when approved. */
  kind: 'parent_report' | 'weekly_text'
  subject?: string
  body: string
  /** The template had no body in the recipient's language, so this is the English one. */
  untranslated?: boolean
  status: 'draft' | 'approved' | 'discarded'
  approval?: Approval
  createdAt: string
}

/** Everything the app knows. The store holds exactly one of these. */
export interface AppData {
  firm: Firm
  students: Student[]
  tasks: Task[]
  meetings: Meeting[]
  colleges: CollegeApp[]
  documents: StudentDocument[]
  reports: ParentReport[]
  outbox: OutboxMessage[]
  /** Replies to emails sent from Platinum, oldest first. Empty unless a counselor turned "Show replies" on. */
  replies: Reply[]
  reminderRules: ReminderRule[]
  activity: ActivityEvent[]
  weeklyTexts: WeeklyText[]
  /** Oldest first. */
  personalNotes: PersonalNote[]
  /** The firm's folders, in the firm's order. */
  documentTypes: DocumentType[]
  /** Oldest first. */
  collegeListDrafts: CollegeListDraft[]
  collegeListDraftItems: CollegeListDraftItem[]
  /** Active and recent reminder skips for this firm. */
  reminderSkips: ReminderSkip[]
  /** Pending (and recent) drafts from the server assistant. */
  agentProposals: AgentProposal[]
  templates: Template[]
  messageDrafts: MessageDraft[]
  /**
   * Billing's notes that are due (a package running low, an invoice past due),
   * for an owner only. Not stored and not loaded with the firm: put here by
   * services/billing.ts from the owner's billing overview, and turned into
   * Inbox drafts by reminderQueue (lib/billingNotes.ts).
   */
  billingNotes?: BillingNoteDue[]
}
