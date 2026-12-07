// The one store. Every screen reads from `data` and changes it only through
// the actions below, so the counselor view and the student view can never
// disagree.
//
// `data` is the in-memory copy of the firm's rows in the database. An action
// changes memory first, so the screen answers at once, then the difference is
// written through data/repo.ts in one transaction. If the write fails the
// change is undone and the counselor is told why.

import { create } from 'zustand'
import { withFreshIds } from '../data/ids'
import { safeHref } from '../../shared/safeUrl'
import { applyProposal } from '../lib/proposals'
import { canDeliver } from '../lib/delivery'
import { meetingName } from '../lib/meetingName'
import { essayFeedbackNotice, recapNotice, returnToDraft, settleProposals } from '../lib/undoSend'
import { AppUpdated } from '../lib/updated'
import { notesText, recapText } from '../lib/profile/learn'
import { notesApproved, reminderDecided } from '../lib/profile/signals'
import { reminderQueue } from '../lib/reminders'
import { BILLING_NOTE_KEY } from '../lib/billingNotes'
import { setReminderEdit } from '../lib/reminderEdits'
import { provideDeviceScope } from '../lib/deviceData'
import { touch } from '../services/touches'
import { ACTIVITY_LIMIT, RepoError, applyChanges, cancelMessage, outboxStatus, createStudentLink, decideAgentProposal, diffData, firstNameOf, listStudentLinks, loadAll, logMeetingDraftsReady, markReplySeen, queueMessage, revokeStudentLink, saveTogether, rotateStudentLink, skipReminder as writeSkip, stillSignedIn, undoReminderSkip, updateAgentProposalPayload, type Changes } from '../data/repo'
import { buildSeed, DEFAULT_REMINDER_RULES } from '../data/seed'
import type { ImportStudent } from '../lib/importStudents'
import { heldReason } from '../lib/held'
import { notify, notifyQueued, notifyRetry, notifySkipUndo } from '../lib/notify'
import { UNDO_SECONDS, validateQueuePayload, type QueuePayload } from '../../shared/outbox'
import { studentLinkWrite, type StudentWrite } from '../services/studentLink'
import { addDays, nowTimestamp, todayISO, type ISODate } from '../lib/dates'
import { fullName } from '../lib/derive'
import type { MeetingDrafts } from '../services/ai'
import type { OutgoingMessage } from '../services/outbox'
import type {
  ActivityEvent,
  Actor,
  AppData,
  Approval,
  CollegeApp,
  DraftParentUpdate,
  DraftPersonalNote,
  DraftTask,
  EssayFeedback,
  EssayStatus,
  Firm,
  ID,
  Meeting,
  NoteUse,
  OutboxMessage,
  Parent,
  ParentCopy,
  ParentReport,
  PersonalNote,
  MeetingAI,
  ProfilePatch,
  Recap,
  ReminderRule,
  SavedBrief,
  Student,
  StudentDocument,
  StudentLink,
  Task,
  TaskStatus,
  UsedNote,
  WeeklyText,
} from '../types'
import { CATEGORY_FOR_KIND } from './migrate'
import { RESET_REFUSED, SAMPLE_REFUSED, canLoadSample, canResetDemo, isSampleStudent } from '../lib/sample'
import { clearStoredFiles, clearStudentFiles, fileActions, type FileActions } from './files'
import { listDraftActions, type ListDraftActions } from './listDrafts'
import { templateActions, type TemplateActions } from './templates'

/** Where versions before accounts kept everything. Read once, to offer an import. */

export type Decision = 'approved' | 'dismissed'

/** The message was queued, but recording the approval failed. `messageId` is what to offer Undo for. */
export class ProposalNotDecided extends Error {
  readonly messageId: ID
  constructor(messageId: ID, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Could not record the approval.', { cause })
    this.messageId = messageId
  }
}

export type NewStudent = Pick<Student, 'firstName' | 'lastName' | 'gradYear' | 'school' | 'city'> &
  Partial<Pick<Student, 'localName' | 'email' | 'phone' | 'preferredChannel' | 'language'>>

/** What `restoreParent` needs: taken from the data just before the parent was removed (see `removedParent`). */
export interface RemovedParent {
  parent: Parent
  at: number
  wasRecipient: boolean
  taskIds: ID[]
}

/** A note of a parent about to be removed, enough to put them back. */
export function removedParent(data: AppData, studentId: ID, parentId: ID): RemovedParent | undefined {
  const student = data.students.find((s) => s.id === studentId)
  const at = student?.parents.findIndex((p) => p.id === parentId) ?? -1
  if (!student || at < 0) return undefined
  return {
    parent: student.parents[at],
    at,
    wasRecipient: student.reportSettings.recipientIds.includes(parentId),
    taskIds: data.tasks.filter((t) => t.ownerParentId === parentId && t.status !== 'done').map((t) => t.id),
  }
}

export type StudentFields = Partial<Omit<Student, 'id' | 'parents' | 'onboardedOn'>>

export type NewTask = Pick<Task, 'studentId' | 'title' | 'owner' | 'dueDate'> &
  Partial<Pick<Task, 'detail' | 'category' | 'ownerParentId' | 'expectsDocument' | 'meetingId'>>

export type NewMeeting = Pick<Meeting, 'studentId' | 'title' | 'date' | 'time'> & Partial<Pick<Meeting, 'durationMin' | 'location' | 'googleEventId' | 'googleSync' | 'videoLink' | 'videoProvider' | 'counselorId'>>

export type NewDocument = Pick<StudentDocument, 'studentId' | 'name' | 'kind' | 'addedBy'> &
  Partial<Omit<StudentDocument, 'id' | 'addedOn' | 'studentId' | 'name' | 'kind' | 'addedBy'>>

/** Who is using the app. Set by store/session.ts from the Supabase session. */
export type Account =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'error'; message: string }
  /** Signed in, and neither a member of a firm nor a student. */
  | { status: 'needs_firm'; userId: ID; email: string }
  /** A student's own sign-in. `data` is their page, as for a student link. `off`: a counselor turned the sign-in off. */
  | { status: 'student'; userId: ID; email: string; off?: boolean }
  | { status: 'ready'; userId: ID; email: string; firmId: ID; role: 'owner' | 'counselor' }

interface State {
  account: Account
  /** Whether `data` holds the firm's rows yet. */
  load: 'idle' | 'loading' | 'ready' | 'error'
  loadError?: string
  /**
   * 'firm': a signed-in counselor; changes are written to the database.
   * 'student_link': a student on their secret link, or signed in with a student
   * account (then there is no linkToken); `data` is the small slice
   * api/student.ts returned and only its three writes are possible.
   */
  mode: 'firm' | 'student_link'
  linkToken?: string
  data: AppData
  /** Active student links for the firm. Not part of AppData: only the student page uses them. */
  studentLinks: StudentLink[]
}

interface Actions {
  /** Loads the firm's data from the database. `quiet` refreshes in the background without a loading screen. */
  reload: (quiet?: boolean) => Promise<void>
  /** Adds the invented sample caseload to the firm, with dates relative to today. */
  loadSample: () => void
  /** Deletes the firm's data and loads the sample caseload again. */
  /** Resolves true once the caseload is replaced, false when it was refused or failed (nothing changed, and the person was told why). */
  resetDemo: () => Promise<boolean>
  /** Deletes the firm's data, for a counselor entering their own students. */
  /** As resetDemo: true once the caseload is cleared, false when nothing was changed. */
  startEmpty: () => Promise<boolean>
  /** Makes a secret link for a student and returns its token. The token cannot be read again later. */
  createStudentLink: (studentId: ID) => Promise<string>
  /** Replaces a link's secret. The previous token stops working. Returns the new token once. */
  rotateStudentLink: (linkId: ID) => Promise<string>
  revokeStudentLink: (linkId: ID) => Promise<void>
  /** Undoes a queued message during its 10-second window. */
  cancelQueued: (id: ID) => Promise<void>
  /** Several approvals as one press: saved together, and the messages they queue share one notice and one Undo. */
  together: (work: () => void) => void
  updateFirm: (firm: Partial<Pick<Firm, 'name' | 'counselorName' | 'weeklyTextDay' | 'sortFilesAutomatically'>>) => void
  /**
   * Takes in rows the server has already saved (a file it sorted, a draft list it made):
   * memory changes, nothing is written back. Never use it for a change the person made.
   */
  absorb: (fn: (data: AppData) => AppData) => void
  /** Marks replies as seen: the thread they are in was opened. Nothing is sent and nothing else changes. */
  markRepliesSeen: (ids: ID[]) => void

  // Students and families
  addStudent: (student: NewStudent) => ID
  updateStudent: (id: ID, fields: StudentFields, actor?: Actor, summary?: string) => void
  archiveStudent: (id: ID, archived?: boolean) => void
  addParent: (studentId: ID, parent: Omit<Parent, 'id' | 'isPrimary'> & { isPrimary?: boolean }) => void
  updateParent: (studentId: ID, parentId: ID, fields: Partial<Omit<Parent, 'id'>>) => void
  removeParent: (studentId: ID, parentId: ID) => void
  /**
   * Puts back a parent who was just removed: the same row in the same place, the main
   * contact again if they were, a report recipient again if they were, and the open
   * tasks that went to the counselor when they left (those still unassigned) theirs again.
   */
  restoreParent: (studentId: ID, removed: RemovedParent) => void
  /**
   * An import's students, a few at a time: each is added with addStudent, its profile
   * fields with updateStudent and its parents with addParent, saved together as one
   * change. Resolves once the database has them: the new ids, or undefined when the save
   * failed (it has been undone and the reason shown, as for any change). Nothing is logged.
   */
  addImportedStudents: (rows: ImportStudent[]) => Promise<ID[] | undefined>
  /** The one Activity line for a whole import, kept under its first student. */
  logImport: (studentId: ID, count: number) => void
  /**
   * Undoes an import: deletes these students, but only the ones that still have nothing
   * of their own (no task, meeting, college, file, report or message). Resolves to how
   * many were deleted, or undefined when the database refused (only an owner may delete a student).
   */
  removeImportedStudents: (ids: ID[]) => Promise<number | undefined>
  /**
   * Removes the invented sample students and everything that belongs to them, and
   * leaves every other student. Resolves to how many went, or to the reason it
   * could not be done (only an owner may delete a student).
   */
  removeSampleStudents: () => Promise<number | string>
  /**
   * Deletes these students and everything that belongs to them: parents, tasks, meetings,
   * colleges, files, notes, drafts and the record of their messages. Resolves to how many
   * went, or to the reason it could not be done (only an owner may delete a student).
   * Nothing is sent, and it cannot be undone. Archiving keeps everything.
   */
  removeStudents: (ids: ID[]) => Promise<number | string>

  // Tasks
  /** Answers the new task's id. */
  addTask: (task: NewTask) => ID
  updateTask: (id: ID, patch: Partial<Pick<Task, 'title' | 'detail' | 'owner' | 'ownerParentId' | 'dueDate' | 'expectsDocument'>>) => void
  /** Status and/or progress note. Used by both views. */
  updateTaskProgress: (id: ID, patch: { status?: TaskStatus; progressNote?: string }, actor: Actor) => void
  /** Records a file name or a link against a task, and files it under the student's documents. */
  attachToTask: (id: ID, attachment: { kind: 'file' | 'link'; name: string; url?: string }, actor: Actor) => void
  deleteTask: (id: ID) => void
  /** Puts back a task that was just deleted, as it was. Does nothing when it is already there or its student is gone. */
  restoreTask: (task: Task) => void

  // Colleges
  addCollege: (college: Omit<CollegeApp, 'id'>) => void
  updateCollege: (id: ID, patch: Partial<Omit<CollegeApp, 'id' | 'studentId'>>) => void
  removeCollege: (id: ID) => void
  /** Puts back a college that was just removed, as it was. */
  restoreCollege: (college: CollegeApp) => void

  // Documents and essays
  addDocument: (doc: NewDocument) => ID
  updateDocument: (docId: ID, patch: Partial<Omit<StudentDocument, 'id' | 'studentId' | 'drafts' | 'feedback'>>) => void
  removeDocument: (docId: ID) => void
  /** Puts back an essay or a listed document that was just removed (never a stored file: that is gone from storage), where it was in the list. */
  restoreDocument: (doc: StudentDocument, at: number) => void
  /** Saves essay text. `asNew` starts the next numbered draft; otherwise the current draft is replaced. */
  saveEssayDraft: (docId: ID, text: string, asNew: boolean) => void
  setEssayFeedback: (docId: ID, feedback: EssayFeedback) => void
  updateEssayFeedback: (docId: ID, patch: Partial<Pick<EssayFeedback, 'overall' | 'strengths' | 'points'>>) => void
  reviewEssayFeedback: (docId: ID, decision: Decision) => void

  // Meetings
  addMeeting: (meeting: NewMeeting) => ID
  /** Reschedule, rename, or edit the agenda. */
  updateMeeting: (id: ID, patch: Partial<Pick<Meeting, 'title' | 'date' | 'time' | 'durationMin' | 'location' | 'agenda' | 'videoLink' | 'videoProvider' | 'videoExternalId'>>) => void
  /** What a meeting remembers about its Google Calendar event, and the Meet link Google made on it. Set after Google has answered; `undefined` clears a field. */
  setMeetingCalendar: (id: ID, patch: Pick<Meeting, 'googleEventId' | 'googleSync'> | Pick<Meeting, 'googleSync'> | Required<Pick<Meeting, 'videoLink' | 'videoProvider' | 'videoExternalId'>>) => void
  /** Resolves once every change made so far has been written, or has failed and been undone. */
  whenSaved: () => Promise<void>
  /** Marks a meeting as held and stores the notes or transcript the AI will read. */
  completeMeeting: (id: ID, notes: string, heldOn?: string) => void
  deleteMeeting: (id: ID) => void
  setMeetingBrief: (id: ID, brief: SavedBrief) => void

  // Meeting drafts and their review
  setMeetingDrafts: (meetingId: ID, drafts: MeetingDrafts) => void
  reviewNotes: (meetingId: ID, decision: Decision) => void
  /** What the approved notes say the counselor would do, as quotes. Stored once a meeting; see src/services/promises.ts. */
  setMeetingPromises: (meetingId: ID, quotes: string[], askedAt: string) => void
  updateDraftTask: (meetingId: ID, draftId: ID, patch: Partial<DraftTask>) => void
  reviewDraftTask: (meetingId: ID, draftId: ID, decision: Decision) => void
  updateRecap: (meetingId: ID, patch: Partial<Recap>) => void
  reviewRecap: (meetingId: ID, decision: Decision) => void
  updateParentUpdate: (meetingId: ID, updateId: ID, patch: Partial<DraftParentUpdate>) => void
  reviewParentUpdate: (meetingId: ID, updateId: ID, decision: Decision) => void
  reviewProfileChange: (meetingId: ID, changeId: ID, decision: Decision) => void
  /** Edits the proposed value on a pending profile change (patch + display `to`). */
  updateProfileChange: (meetingId: ID, changeId: ID, next: { to: string; patch: ProfilePatch }) => void
  /** Edits the meeting-notes lists before notes are approved. */
  updateMeetingNotes: (meetingId: ID, patch: Partial<Pick<MeetingAI, 'decided' | 'progress' | 'watch' | 'notes'>>) => void
  updateDraftNote: (meetingId: ID, noteId: ID, patch: Partial<Pick<DraftPersonalNote, 'text' | 'eventDate' | 'eventDateApprox'>>) => void
  /** Approving saves the detail as a "thing to remember" for this student. Dismissing saves nothing. */
  reviewDraftNote: (meetingId: ID, noteId: ID, decision: Decision) => void
  approveAllInMeeting: (meetingId: ID) => void
  /** Skip a reminder: 'once' until tomorrow, 'until_on' until undo. */
  skipReminder: (dedupeKey: string, mode: 'once' | 'until_on', studentId: ID, taskTitle: string) => Promise<void>
  undoSkipReminder: (skipId: ID) => Promise<void>
  /** Inline edit of a pending assistant proposal payload. */
  updateAgentProposal: (id: ID, payload: Record<string, unknown>) => void
  /**
   * Approve a pending assistant proposal (queues/sends via existing paths).
   * Resolves to the id of the message it queued, or undefined when it queued none.
   * Rejects with ProposalNotDecided when a message was queued but the decision was not saved.
   */
  approveAgentProposal: (id: ID) => Promise<ID | undefined>
  discardAgentProposal: (id: ID) => Promise<void>

  // Things to remember
  /** A note the counselor types in. Writing it is the approval. */
  addPersonalNote: (studentId: ID, text: string, eventDate?: string) => void
  /** Corrects a note's wording or its date. Who approved it, and where it has been used, stay. */
  updatePersonalNote: (id: ID, patch: { text?: string; eventDate?: ISODate | undefined }) => void
  deletePersonalNote: (id: ID) => void
  /** Puts back a note that was just deleted, as it was. */
  restorePersonalNote: (note: PersonalNote) => void

  // Parent reports
  addReportDraft: (report: Omit<ParentReport, 'id' | 'createdOn' | 'status'>) => void
  updateReport: (id: ID, patch: Partial<Pick<ParentReport, 'subject' | 'bodyEn' | 'bodyLocal'>>) => void
  /** The counselor's approval. Marks the report sent and writes it to the log. */
  approveReport: (id: ID) => void
  discardReport: (id: ID) => void

  // Messages
  updateRule: (id: ReminderRule['id'], patch: Partial<Pick<ReminderRule, 'mode' | 'days'>>) => void
  /** Several rules' modes in one save: flipping "Send reminders automatically" rewrites every rule that is on. */
  setRuleModes: (modes: { id: ReminderRule['id']; mode: ReminderRule['mode'] }[]) => void
  // Weekly texts
  /** Stores this week's draft for a student, replacing an earlier draft. Nothing is sent. */
  setWeeklyDraft: (studentId: ID, weekStart: string, draft: Pick<WeeklyText, 'body' | 'facts' | 'source' | 'usedNote' | 'lead'>) => void
  updateWeeklyText: (id: ID, body: string) => void
  /**
   * The counselor pressed Copy or Open in Messages, which is their approval:
   * records who and when, logs the text, and marks this week's text sent.
   */
  sendWeeklyText: (id: ID, via: 'copy' | 'sms') => void
  skipWeeklyText: (studentId: ID, weekStart: string) => void
  /** Puts a skipped student back on this week's list. */
  unskipWeeklyText: (id: ID) => void
  /** Stores (or with `undefined`, removes) the draft of the separate message to the parent. A copy already sent stays. */
  setWeeklyParentCopy: (studentId: ID, weekStart: string, copy: Omit<ParentCopy, 'status' | 'approval'> | undefined) => void
  updateWeeklyParentCopy: (id: ID, patch: Partial<Pick<ParentCopy, 'body' | 'bodyEn'>>) => void
  /** The counselor's approval of the parent copy, on its own: records who and when, and logs it. */
  sendWeeklyParentCopy: (id: ID) => void

  /**
   * Queues one message. The database records the approval and holds it for 60
   * seconds. `usedNote` is the thing to remember the message mentioned, if any.
   * Returns the id of the queued message.
   */
  sendMessage: (message: OutgoingMessage, usedNote?: UsedNote) => ID
}

/** Stored files and folders: see store/files.ts. Their rows are changed through the server and taken in with `absorb`. */
// Declaration merge: these add FileActions and ListDraftActions onto Actions.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Actions extends FileActions {}

/** Draft college lists: see store/listDrafts.ts. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Actions extends ListDraftActions {}

/** Templates and the drafts a message template makes: see store/templates.ts. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Actions extends TemplateActions {}

// ── Pure helpers on AppData ─────────────────────────────────────────────────

/** Row ids are uuids, made here so a new row can be shown before the database confirms it. */
const newId = () => crypto.randomUUID()

function patchById<T extends { id: ID }>(list: T[], id: ID, fn: (item: T) => T): T[] {
  return list.map((item) => (item.id === id ? fn(item) : item))
}

/** The signed-in person, recorded on the counselor lines they write. */
function signedInUser(): ID | undefined {
  const { account } = useStore.getState()
  return account.status === 'ready' ? account.userId : undefined
}

/**
 * Adds a line to the activity log in memory. Only counselor lines are saved by
 * save(); any other actor is written by the database or the server.
 */
function logActivity(data: AppData, studentId: ID, actor: Actor, text: string): AppData {
  const entry: ActivityEvent = { id: newId(), at: nowTimestamp(), studentId, actor, text, ...(actor === 'counselor' ? { actorUser: signedInUser() } : {}) }
  return { ...data, activity: [entry, ...data.activity].slice(0, ACTIVITY_LIMIT) }
}

/** Adds a queued message in memory. save() asks the database to record the approval. */
function deliver(data: AppData, message: OutgoingMessage, id: ID = newId()): AppData {
  const approval = message.approval ?? approvalBy(data)
  const now = new Date()
  const row: OutboxMessage = {
    ...message,
    approval,
    id,
    sentAt: now.toISOString(),
    status: 'queued',
    sendAfter: new Date(now.getTime() + UNDO_SECONDS * 1000).toISOString(),
    approvedBy: approval.byId,
    approvedAt: now.toISOString(),
  }
  return { ...data, outbox: [row, ...data.outbox] }
}

/**
 * Records that a sent message mentioned a note, so the same thing is not said
 * twice. It goes by what the draft said it used: if the counselor cut the
 * personal line by hand before sending, the note still counts as mentioned.
 */
function markNoteUsed(data: AppData, used: UsedNote | undefined, via: NoteUse['in'], messageId: ID): AppData {
  if (!used?.stage || !data.personalNotes.some((n) => n.id === used.id)) return data
  const use: NoteUse = { at: nowTimestamp(), stage: used.stage, in: via, messageId }
  return { ...data, personalNotes: patchById(data.personalNotes, used.id, (n) => ({ ...n, uses: [...n.uses, use] })) }
}

function patchMeeting(data: AppData, meetingId: ID, fn: (m: Meeting) => Meeting): AppData {
  return { ...data, meetings: patchById(data.meetings, meetingId, fn) }
}

function patchStudent(data: AppData, studentId: ID, fn: (s: Student) => Student): AppData {
  return { ...data, students: patchById(data.students, studentId, fn) }
}

function applyProfilePatch(student: Student, patch: ProfilePatch): Student {
  switch (patch.kind) {
    case 'score':
      return patch.field === 'gpa'
        ? { ...student, gpa: patch.value }
        : { ...student, tests: { ...student.tests, [patch.field]: patch.value } }
    case 'addActivity':
      return { ...student, activities: [...student.activities, patch.activity] }
    case 'setMajors':
      return { ...student, majors: patch.value }
    case 'addInterest':
      return { ...student, interests: [...student.interests, patch.value] }
  }
}

/** The record of a counselor's approval: their name, their account, and when. Every approved AI draft carries one. */
function approvalBy(data: AppData): Approval {
  const { account } = useStore.getState()
  return { by: data.firm.counselorName, byId: account.status === 'ready' ? account.userId : undefined, at: nowTimestamp() }
}
const stamp = (data: AppData, decision: Decision) => (decision === 'approved' ? approvalBy(data) : undefined)

function taskFromDraft(studentId: ID, draft: DraftTask, source: Task['source'], approval: Approval, meetingId?: ID): Task {
  return {
    id: newId(),
    studentId,
    title: draft.title,
    detail: draft.detail,
    category: draft.category,
    owner: draft.owner,
    ownerParentId: draft.owner === 'parent' ? draft.ownerParentId : undefined,
    dueDate: draft.dueDate,
    status: 'todo',
    createdOn: todayISO(),
    source,
    meetingId,
    approval,
    attachments: [],
  }
}

const actorName = (data: AppData, studentId: ID, actor: Actor) =>
  actor === 'student'
    ? (data.students.find((s) => s.id === studentId)?.firstName ?? 'Student')
    : actor === 'counselor'
      ? data.firm.counselorFirstName
      : actor === 'parent'
        ? 'A parent'
        : 'AI'

function toStudent(student: Student): Pick<OutgoingMessage, 'studentId' | 'toKind' | 'toName' | 'channel' | 'language'> {
  return { studentId: student.id, toKind: 'student', toName: fullName(student), channel: student.preferredChannel ?? 'text', language: 'en' }
}

function emptyData(firm: Firm): AppData {
  return {
    firm,
    students: [],
    tasks: [],
    meetings: [],
    colleges: [],
    documents: [],
    reports: [],
    outbox: [],
    replies: [],
    reminderRules: DEFAULT_REMINDER_RULES.map((r) => ({ ...r })),
    activity: [],
    weeklyTexts: [],
    personalNotes: [],
    documentTypes: [],
    collegeListDrafts: [],
    collegeListDraftItems: [],
    reminderSkips: [],
    agentProposals: [],
    templates: [],
    messageDrafts: [],
  }
}

/** `add` joined onto `base`, keeping each list's order convention (see diffData in data/repo.ts). */
function merged(base: AppData, add: AppData): AppData {
  return {
    ...base,
    students: [...base.students, ...add.students],
    tasks: [...base.tasks, ...add.tasks],
    meetings: [...base.meetings, ...add.meetings],
    colleges: [...base.colleges, ...add.colleges],
    documents: [...add.documents, ...base.documents],
    reports: [...add.reports, ...base.reports],
    outbox: [...add.outbox, ...base.outbox],
    activity: [...add.activity, ...base.activity].slice(0, ACTIVITY_LIMIT),
    weeklyTexts: [...base.weeklyTexts, ...add.weeklyTexts],
    templates: [...(base.templates ?? []), ...(add.templates ?? [])],
    personalNotes: [...base.personalNotes, ...add.personalNotes],
  }
}

/** Why the caseload was not cleared. A refusal over owner-only files already says nothing was changed. */
const notCleared = (error: unknown) => (/Nothing was changed\.$/.test(reasonOf(error)) ? reasonOf(error) : `Nothing was changed: the stored files could not be removed. ${reasonOf(error)}`)

const NO_FIRM: Firm = { name: '', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: '', counselorFirstName: '' }

// ── Writing changes to the database ─────────────────────────────────────────
// Writes run one at a time, in the order the changes were made.

let writes: Promise<void> = Promise.resolve()
let pendingWrites = 0
/** Whether the database saves a press's edits and messages together (save_changes). Learned on the first save. */
let atomicSave = true
/** Goes up when a write fails, so changes queued behind it (and already undone with it) are skipped. */
let failures = 0
/** Goes up on every change, so a background refresh that raced with one is thrown away. */
let revision = 0

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error.')

// ── When a save fails ───────────────────────────────────────────────────────
// The change is undone, and the counselor is told what did not happen and how
// to try again. A form that waits for its own save (`attempt`) says so beside
// its button and keeps what was typed; everything else gets a toast, with
// "Try again" when doing the same thing again is safe.

/** Above zero while a form is making a change it will report on itself. */
let attempting = 0
/** Why the most recent save failed, in a sentence fit to show. */
let lastFailure = ''

/** The result of `attempt`: the value the work returned, or why it was not saved. */
export type Attempt<T> = { ok: true; value: T } | { ok: false; reason: string }

/**
 * Runs `work` (one or more store actions, called straight away) and resolves
 * once the database has the change. On failure the change has been undone, no
 * toast is shown, and `reason` is a sentence for the form to show beside its
 * button: the form stays open with what was typed.
 */
export async function attempt<T>(work: () => T | Promise<T>): Promise<Attempt<Awaited<T>>> {
  const failedBefore = failures
  let value: Awaited<T>
  attempting++
  try {
    value = await work()
  } finally {
    attempting--
  }
  await writes
  return failures === failedBefore ? { ok: true, value } : { ok: false, reason: lastFailure || NOT_SAVED }
}

const NOT_SAVED = 'The server did not accept it. Try again.'
const CONFLICT = 'Someone else changed it just before you, and their version is shown now. Press again to save yours over it.'
const SIGNED_OUT = 'You were signed out, so that was not saved. Sign in again: what you typed is still here.'

/** A database's own words are not shown: only a sentence written for a counselor is. */
const DEVELOPER_WORDS = /row-level security|violates|constraint|permission denied|PGRST|\bJWT\b|relation |column |function |schema|syntax|null value|duplicate key|statement|timeout|unexpected|JSON|apply_changes|queue_message|\bfetch\b|status \d|^\d{3}\b|Unknown error/i

/** Why a save failed, in a sentence a counselor can act on. */
export function plainReason(error: unknown): string {
  const text = reasonOf(error).replace(/^Could not save:\s*/, '')
  if (/no connection/i.test(text)) return 'There is no connection right now. Check it and try again.'
  if (!text || DEVELOPER_WORDS.test(text)) return NOT_SAVED
  return /[.!?]$/.test(text) ? text : `${text}.`
}

const NOUN: Partial<Record<string, string>> = {
  students: 'student',
  parents: 'parent',
  meetings: 'meeting',
  tasks: 'task',
  colleges: 'college',
  documents: 'essay',
  reports: 'parent update',
  weekly_texts: 'weekly text',
  personal_notes: 'note',
  templates: 'template',
  message_drafts: 'draft',
  college_list_drafts: 'college list',
  college_list_draft_items: 'college list',
  reminder_rules: 'reminder rule',
  document_types: 'folder',
}

/** Every id the firm's data held, to tell a new row from a changed one. */
function idsIn(data: AppData): Set<ID> {
  const lists: { id: ID }[][] = [data.students, data.students.flatMap((s) => s.parents), data.tasks, data.meetings, data.colleges, data.documents, data.reports, data.weeklyTexts, data.personalNotes, data.templates ?? [], data.messageDrafts ?? [], data.collegeListDrafts, data.collegeListDraftItems, data.documentTypes]
  return new Set(lists.flatMap((list) => list.map((row) => row.id)))
}

/**
 * What a failed save was, in the counselor's words: "The task was not added.",
 * "Your change to the meeting was not saved.", "The college was not removed."
 */
export function whatWasNotSaved(changes: Changes | undefined, approving: boolean, before?: AppData): string {
  if (approving) return 'The message was not approved, and nothing was sent.'
  const touched = (side: Changes['upsert'] | Changes['delete'] | undefined) => Object.entries(side ?? {}).filter(([table, rows]) => table !== 'activity' && (rows?.length ?? 0) > 0)
  const put = touched(changes?.upsert)
  const gone = touched(changes?.delete)
  const tables = [...new Set([...put, ...gone].map(([table]) => table))]
  // A parent is saved beside their student, so a change to both is about the parent.
  const table = tables.length === 1 ? tables[0] : tables.length === 2 && tables.includes('students') ? tables.find((t) => t !== 'students') : undefined
  const noun = table ? NOUN[table] : undefined
  if (!noun) return changes?.firm && tables.length === 0 ? 'The firm’s settings were not saved.' : 'That change was not saved.'
  const rows = put.filter(([t]) => t === table).flatMap(([, list]) => list as { id?: ID }[])
  const removed = gone.filter(([t]) => t === table).flatMap(([, list]) => list as ID[])
  const many = rows.length + removed.length > 1
  const nouns = many ? (noun === 'essay' ? 'essays' : noun === 'college list' ? 'college list' : `${noun}s`) : noun
  if (rows.length === 0) return many ? `Those ${nouns} were not removed.` : `The ${noun} was not removed.`
  const known = before ? idsIn(before) : undefined
  const fresh = known !== undefined && rows.every((row) => row.id !== undefined && !known.has(row.id))
  if (fresh) return many ? `Those ${nouns} were not added.` : `The ${noun} was not added.`
  return many ? `Your changes to those ${nouns} were not saved.` : `Your change to the ${noun} was not saved.`
}

/**
 * After a failed save: true when the reason is that the session has ended. The
 * session is then let go of, which sends the counselor to sign in; the gate
 * remembers the page they were on (RequireFirm) and sign-in brings them back.
 */
async function sessionEnded(error: unknown): Promise<boolean> {
  try {
    return !(await stillSignedIn(error instanceof RepoError && error.session === true))
  } catch {
    return false
  }
}

function save(before: AppData, after: AppData, given?: Changes, redo?: () => void) {
  const { account } = useStore.getState()
  if (account.status !== 'ready') return
  const changes = given ?? diffData(before, after)
  const fresh = after.outbox.filter((m) => m.status === 'queued' && !before.outbox.some((o) => o.id === m.id))
  if (!changes && fresh.length === 0) return
  const firmId = account.firmId
  const counselorName = after.firm.counselorName
  const queuedAt = failures
  // A form that waits for this save says what happened itself.
  const quiet = attempting > 0
  pendingWrites++
  writes = writes
    .then(async () => {
      if (queuedAt !== failures) return
      const queued: Awaited<ReturnType<typeof queueMessage>>[] = []
      // The same reminder already queued or being sent, by another tab or a teammate: theirs is the one that goes.
      const alreadyThere: ID[] = []
      // Every message this press queues, by its own id: after a failure each one is undone, even one whose answer was lost.
      const tried: ID[] = []
      try {
        const payloads: QueuePayload[] = []
        for (const message of fresh) {
          const payload = validateQueuePayload({
            id: message.id,
            studentId: message.studentId,
            toKind: message.toKind,
            toName: message.toName,
            parentId: message.parentId,
            channel: message.channel,
            language: message.language,
            kind: message.kind,
            body: message.body,
            bodyEn: message.bodyEn,
            trigger: message.trigger,
            taskId: message.taskId,
            note: message.note,
            dedupeKey: message.dedupeKey,
            approvedBy: message.approval?.by ?? counselorName,
            meetingId: message.meetingId,
          })
          if (!payload.ok) throw new Error(payload.message)
          payloads.push(payload.value)
        }
        tried.push(...payloads.map((p) => p.id).filter((id): id is ID => Boolean(id)))
        // One transaction for the edits and the messages, when the database has it. A meeting notice names its meeting,
        // which save_changes cannot pass on: a press that queues notices calls queue_message itself, after its meeting is saved.
        const notices = payloads.some((p) => p.meetingId)
        const together = atomicSave && !notices ? await saveTogether(firmId, changes, payloads) : undefined
        if (together) {
          queued.push(...together.queued)
          alreadyThere.push(...together.already)
        } else {
          if (!notices) atomicSave = false
          for (const payload of payloads) {
            try {
              queued.push(await queueMessage(payload))
            } catch (error) {
              // Not a failure and not retried: nothing is said, and the reload below shows the one that is going.
              if (!(error instanceof RepoError && error.alreadyQueued)) throw error
              alreadyThere.push(payload.id as ID)
            }
          }
          if (changes) await applyChanges(firmId, changes)
        }
        if (alreadyThere.length > 0) {
          const gone = new Set(alreadyThere)
          useStore.setState((s) => ({ data: { ...s.data, outbox: s.data.outbox.filter((m) => !gone.has(m.id)) } }))
          void useStore.getState().reload(true)
        }
        if (queued.length > 0) {
          const byId = new Map(queued.map((q) => [q.message.id, q.message]))
          useStore.setState((s) => ({
            data: {
              ...s.data,
              outbox: s.data.outbox.map((m) => byId.get(m.id) ?? m),
              activity: [...queued.flatMap((q) => (q.activity ? [q.activity] : [])).reverse(), ...s.data.activity].slice(0, ACTIVITY_LIMIT),
            },
          }))
          // Messages queued by one press are one notice with one Undo. One copied to send by hand has its own.
          notifyQueued(queued.map((q) => ({ id: q.message.id, sendAfter: q.message.sendAfter, byHand: !canDeliver(q.message.channel) })))
        }
      } catch (error) {
        // In one transaction nothing was saved, unless the answer was lost after it was: then the messages are
        // on their way while this page says they are not. Each is undone, as the separate calls always did.
        for (const id of new Set([...queued.map((q) => q.message.id), ...tried])) {
          try {
            await cancelMessage(id)
          } catch {
            // Never queued, or already gone. The reload below is the source of truth.
          }
        }
        failures++
        revision++
        // Undo this change and everything made on top of it, then check against the database.
        useStore.setState({ data: before })
        if (await sessionEnded(error)) {
          lastFailure = SIGNED_OUT
          // Said even to a form that reports on itself: the form is gone with the page.
          notify(SIGNED_OUT, { alert: true })
          return
        }
        // Someone else saved a change to the same record first. Theirs is kept, and the reload below shows it.
        lastFailure = error instanceof RepoError && error.conflict ? CONFLICT : plainReason(error)
        if (!quiet) {
          const what = whatWasNotSaved(changes, fresh.length > 0, before)
          // An approval is never repeated from a toast: the draft is back in the Inbox, with its full text, to approve again.
          if (redo && fresh.length === 0) notifyRetry(`${what} ${lastFailure}`, redo)
          else notify(`${what} ${lastFailure}${fresh.length > 0 ? ' The draft is back where it was.' : ''}`, { alert: true })
        }
        void useStore.getState().reload(true)
      }
    })
    .finally(() => {
      pendingWrites--
    })
}

/** For automatic sign-out (services/idle.ts): whether a save is on its way, and a promise that settles once every save queued so far is done. */
export const writesInFlight = (): boolean => pendingWrites > 0
export const writesSettled = (): Promise<void> => writes

/** Assistant drafts whose message is inside its 10 seconds: message id to proposal id. Undo takes one out. */
const held = new Map<ID, ID>()

/** Tells the database an assistant draft was approved. Quiet: a later load records it if this one does not arrive. */
async function recordApproved(proposalId: ID): Promise<void> {
  try {
    await decideAgentProposal(proposalId, 'approved')
  } catch {
    // settleProposals finds it again on the next load, from the message in the outbox.
  }
}

/**
 * Records the approval when the message's 10 seconds are over, unless it was
 * undone or never queued. It may have been undone in another tab, which this
 * tab's copy does not know: the database is asked first, and when it cannot
 * be asked nothing is recorded (the next load settles it from the outbox).
 */
function recordAfterHold(proposalId: ID, messageId: ID, until: string): void {
  if (held.has(messageId)) return
  held.set(messageId, proposalId)
  setTimeout(
    () => {
      void writes.then(async () => {
        if (!held.delete(messageId)) return
        const message = useStore.getState().data.outbox.find((m) => m.id === messageId)
        if (!message || message.status === 'cancelled') return
        const stored = await outboxStatus(messageId).catch(() => undefined)
        if (stored === undefined || stored === 'cancelled') return
        void recordApproved(proposalId)
      })
    },
    Math.max(0, Date.parse(until) - Date.now()) + 1000,
  )
}

/** Runs after every write queued so far, so the rows it relies on are already saved. */
function afterWrites(work: () => Promise<unknown>, doing: string) {
  if (useStore.getState().account.status !== 'ready') return
  pendingWrites++
  writes = writes
    .then(work)
    .then(
      () => undefined,
      (error) => notify(`${doing} ${reasonOf(error)}`),
    )
    .finally(() => {
      pendingWrites--
    })
}

// Leaving or reloading the page cancels a save that is still on its way, so the
// browser asks first. Saves take well under a second; this only shows in that window.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (pendingWrites > 0) event.preventDefault()
  })
}

/** Inside a batch, several actions are saved as one transaction. */
let batchDepth = 0
let batchBefore: AppData | undefined

// ── Store ───────────────────────────────────────────────────────────────────

/**
 * lib/meetings hands over its scheduleMeeting when the app loads (src/appMain.tsx).
 * It imports this store, so the store cannot import it back. Approving must not
 * fetch it: a tab left open across a deploy would ask for a file that is gone.
 */
// services/inAppMessages reads the store, so it hands its reply over as it loads (Layout loads it).
let replyFromInApp: ((studentId: ID, body: string, proposalId?: ID) => Promise<void>) | undefined
export const provideInAppReply = (reply: NonNullable<typeof replyFromInApp>): void => {
  replyFromInApp = reply
}
let scheduleFromMeetings: ((meeting: NewMeeting, options?: { calendar?: boolean }) => ID) | undefined
export const provideScheduleMeeting = (schedule: NonNullable<typeof scheduleFromMeetings>): void => {
  scheduleFromMeetings = schedule
}

export const useStore = create<State & Actions>()((set, get) => {
  /**
   * Every action goes through here: take the data, return the new data.
   * `asStudent` describes the same change as one of the three writes a
   * student link may make; actions without it do nothing on a student link.
   */
  const change = (fn: (data: AppData) => AppData, asStudent?: StudentWrite) => {
    const state = get()
    const before = state.data
    if (state.mode === 'student_link') {
      // A link's token, or a signed-in student's session. Anything else on this page changes nothing.
      if (!asStudent || !(state.linkToken || state.account.status === 'student')) return
      set({ data: fn(before) })
      // The answer is kept only if the same student, by the same way in, is still the one on screen.
      const who = 'userId' in state.account ? state.account.userId : undefined
      const still = () => get().mode === 'student_link' && get().linkToken === state.linkToken && ('userId' in get().account ? (get().account as { userId: ID }).userId : undefined) === who
      studentLinkWrite(state.linkToken, asStudent)
        .then((data) => still() && set({ data }))
        .catch((error) => {
          if (!still()) return
          set({ data: before })
          notify(`That was not saved. ${reasonOf(error)}`, { alert: true })
        })
      return
    }
    const after = fn(before)
    if (after === before) return
    revision++
    set({ data: after })
    // "Try again" on a failed save does the same thing again, on the data as it is then.
    if (batchDepth === 0) save(before, after, undefined, () => change(fn))
  }

  const batch = (work: () => void) => {
    if (batchDepth++ === 0) batchBefore = get().data
    try {
      work()
    } finally {
      if (--batchDepth === 0) {
        save(batchBefore!, get().data, undefined, () => batch(work))
        batchBefore = undefined
      }
    }
  }

  /** Replaces or extends the firm's data in one transaction. */
  const install = (add: AppData | undefined, clear: boolean) => {
    const before = get().data
    // Clearing removes the caseload. The firm's folders are settings and stay.
    // Sample history is not written into the outbox. New messages are queued on approval.
    const base = clear ? { ...emptyData(before.firm), documentTypes: before.documentTypes } : before
    // Only the sample's counselor lines are saved, as the person loading it. The
    // student, parent, AI and system lines stay in memory until the next reload.
    const userId = signedInUser()
    const added = add ? { ...add, outbox: [], activity: add.activity.map((e) => (e.actor === 'counselor' ? { ...e, actorUser: userId } : e)) } : undefined
    const after = added ? { ...merged(base, added), outbox: base.outbox } : base
    const changes: Changes = (added && diffData(emptyData(before.firm), merged(emptyData(before.firm), added))) || { upsert: {}, delete: {} }
    changes.clear = clear
    revision++
    set((s) => ({ data: after, studentLinks: clear ? [] : s.studentLinks }))
    save(before, after, changes)
  }

  const sample = () => withFreshIds(buildSeed())

  return {
    account: { status: 'loading' },
    load: 'idle',
    mode: 'firm',
    data: emptyData(NO_FIRM),
    studentLinks: [],

    reload: async (quiet = false) => {
      const { account } = get()
      if (account.status !== 'ready') return
      if (quiet && pendingWrites > 0) return
      if (!quiet) set({ load: 'loading', loadError: undefined })
      const startedAt = revision
      try {
        const [data, studentLinks] = await Promise.all([loadAll(account.firmId, account.userId), listStudentLinks(account.firmId)])
        // A change made while this was loading is newer than what came back.
        if (quiet && (startedAt !== revision || pendingWrites > 0)) return
        if (get().account.status !== 'ready' || get().mode !== 'firm') return
        // An assistant draft whose message is in the outbox reads as approved, and is recorded so once its 10 seconds are over.
        // Recorded only by the member who pressed Approve: the database writes the decision under whoever records it.
        const settled = settleProposals(data, Date.now(), account.userId)
        set({ data: settled.data, studentLinks, load: 'ready', loadError: undefined })
        for (const proposalId of settled.record) void recordApproved(proposalId)
        for (const h of settled.held) recordAfterHold(h.proposalId, h.messageId, h.until)
        // Files still being sorted when this loaded: bring them up to date, and let the server finish any it was cut off on.
        void get().refreshFiles()
      } catch (error) {
        if (!quiet) set({ load: 'error', loadError: reasonOf(error) })
      }
    },

    // The sample's invented PDFs are uploaded once its students are saved. Clearing the
    // caseload first removes every stored file through the server (objects, then rows):
    // apply_changes removes rows only and would leave the objects behind.
    loadSample: () => {
      // Never into a firm that has anything of its own: whatever screen offered it.
      if (!canLoadSample(get().data)) {
        notify(SAMPLE_REFUSED)
        return
      }
      const data = sample()
      install(data, false)
      void writes.then(() => get().addSampleFiles(data.students))
    },
    resetDemo: () => {
      // It deletes everything: refused unless every student is an invented one, whatever screen offered it.
      if (!canResetDemo(get().data)) {
        notify(RESET_REFUSED)
        return Promise.resolve(false)
      }
      return clearStoredFiles(get()).then(
        () => {
          const data = sample()
          install(data, true)
          void writes.then(() => get().addSampleFiles(data.students))
          return true
        },
        (error) => {
          notify(notCleared(error))
          return false
        },
      )
    },
    startEmpty: () =>
      clearStoredFiles(get()).then(
        () => {
          install(undefined, true)
          return true
        },
        (error) => {
          notify(notCleared(error))
          return false
        },
      ),

    createStudentLink: async (studentId) => {
      const { account } = get()
      if (account.status !== 'ready') throw new Error('Sign in first.')
      const { link, token } = await createStudentLink(account.firmId, studentId, account.userId)
      set((s) => ({ studentLinks: [link, ...s.studentLinks] }))
      return token
    },
    rotateStudentLink: async (linkId) => {
      const { link, token } = await rotateStudentLink(linkId)
      set((s) => ({ studentLinks: s.studentLinks.map((l) => (l.id === linkId ? link : l)) }))
      return token
    },
    together: (work) => batch(work),

    cancelQueued: async (id) => {
      const result = await cancelMessage(id)
      set((s) => ({
        data: {
          ...s.data,
          outbox: s.data.outbox.map((m) => (m.id === id ? result.message : m)),
          activity: [...(result.activity ? [result.activity] : []), ...s.data.activity].slice(0, ACTIVITY_LIMIT),
        },
      }))
      // The database has cancelled the send. What was approved is a pending draft again (src/lib/undoSend.ts).
      held.delete(id)
      change((d) => returnToDraft(d, result.message))
    },
    revokeStudentLink: async (linkId) => {
      await revokeStudentLink(linkId)
      set((s) => ({ studentLinks: s.studentLinks.filter((l) => l.id !== linkId) }))
    },

    absorb: (fn) => {
      const before = get().data
      const after = fn(before)
      if (after === before || get().mode === 'student_link') return
      revision++
      set({ data: after })
    },
    markRepliesSeen: (ids) => {
      const unseen = get().data.replies.filter((r) => !r.seenAt && ids.includes(r.id))
      if (unseen.length === 0) return
      const at = nowTimestamp()
      get().absorb((d) => ({ ...d, replies: d.replies.map((r) => (unseen.some((x) => x.id === r.id) ? { ...r, seenAt: at } : r)) }))
      if (get().account.status === 'ready') for (const r of unseen) void markReplySeen(r.id).catch(() => undefined)
    },

    updateFirm: (firm) =>
      change((data) => {
        const next = { ...data.firm, ...firm }
        return { ...data, firm: { ...next, counselorFirstName: firstNameOf(next.counselorName) } }
      }),

    // ── Students and families ──
    addStudent: (student) => {
      const id = newId()
      change((data) => ({
        ...data,
        students: [
          ...data.students,
          {
            tests: { aps: [] },
            majors: [],
            interests: [],
            activities: [],
            counselorNotes: '',
            parents: [],
            reportSettings: { schedule: 'after_meetings', recipientIds: [] },
            preferredChannel: 'text',
            language: 'en' as const,
            ...student,
            id,
            onboardedOn: todayISO(),
          },
        ],
      }))
      return id
    },

    updateStudent: (id, fields, actor = 'counselor', summary) =>
      change((data) => {
        const next = patchStudent(data, id, (s) => ({ ...s, ...fields }))
        if (!summary) return next
        return logActivity(next, id, actor, `${actorName(data, id, actor)} updated the profile: ${summary}`)
      }),

    archiveStudent: (id, archived = true) => change((data) => patchStudent(data, id, (s) => ({ ...s, archived }))),

    addParent: (studentId, parent) =>
      change((data) =>
        patchStudent(data, studentId, (s) => {
          const id = newId()
          // The first parent added is the main contact.
          const isPrimary = Boolean(parent.isPrimary) || s.parents.length === 0
          const parents = [...s.parents.map((p) => (isPrimary ? { ...p, isPrimary: false } : p)), { ...parent, id, isPrimary }]
          return { ...s, parents, reportSettings: { ...s.reportSettings, recipientIds: [...s.reportSettings.recipientIds, id] } }
        }),
      ),

    addImportedStudents: async (rows) => {
      const failedBefore = failures
      const ids: ID[] = []
      batch(() => {
        for (const row of rows) {
          const id = get().addStudent(row.student)
          ids.push(id)
          if (Object.keys(row.profile).length > 0) get().updateStudent(id, row.profile)
          for (const parent of row.parents) get().addParent(id, parent)
        }
      })
      await writes
      return failures === failedBefore ? ids : undefined
    },

    // About the firm, not its first student, so undoing the import (which deletes the
    // students and their own lines) leaves the record that it happened.
    logImport: (_studentId, count) =>
      change((data) => logActivity(data, '', 'counselor', `${data.firm.counselorFirstName} imported ${count} ${count === 1 ? 'student' : 'students'} from a spreadsheet`)),

    removeImportedStudents: async (ids) => {
      const failedBefore = failures
      const data = get().data
      const used = new Set<ID>([...data.tasks, ...data.meetings, ...data.colleges, ...data.documents, ...data.reports, ...data.outbox, ...data.weeklyTexts, ...data.personalNotes, ...(data.messageDrafts ?? [])].map((item) => item.studentId))
      const gone = new Set(ids.filter((id) => !used.has(id) && data.students.some((s) => s.id === id)))
      if (gone.size === 0) return 0
      change((d) => ({ ...d, students: d.students.filter((s) => !gone.has(s.id)), activity: d.activity.filter((e) => !gone.has(e.studentId)) }))
      await writes
      return failures === failedBefore ? gone.size : undefined
    },

    removeSampleStudents: () => get().removeStudents(get().data.students.filter(isSampleStudent).map((s) => s.id)),

    removeStudents: async (ids) => {
      const gone = new Set(ids.filter((id) => get().data.students.some((s) => s.id === id)))
      if (gone.size === 0) return 0
      // A message still on its way is undone or let go first: a delete never decides whether something is sent.
      for (const id of gone) {
        const held = heldReason(get().data, { student: id }, get().data.students.find((s) => s.id === id)?.firstName ?? 'this student')
        if (held) return held
      }
      // Their stored files first, through the server (objects, then rows), as clearing the firm does.
      try {
        await clearStudentFiles(get().data, [...gone])
      } catch (error) {
        return plainReason(error)
      }
      const of = <T extends { studentId: ID }>(list: T[]) => (list.some((item) => gone.has(item.studentId)) ? list.filter((item) => !gone.has(item.studentId)) : list)
      const done = await attempt(() =>
        change((d) => {
          const drafts = of(d.collegeListDrafts)
          const keptDrafts = new Set(drafts.map((draft) => draft.id))
          return {
            ...d,
            students: d.students.filter((s) => !gone.has(s.id)),
            tasks: of(d.tasks),
            meetings: of(d.meetings),
            colleges: of(d.colleges),
            documents: of(d.documents),
            reports: of(d.reports),
            outbox: of(d.outbox),
            replies: of(d.replies),
            activity: of(d.activity),
            weeklyTexts: of(d.weeklyTexts),
            personalNotes: of(d.personalNotes),
            collegeListDrafts: drafts,
            collegeListDraftItems: drafts === d.collegeListDrafts ? d.collegeListDraftItems : d.collegeListDraftItems.filter((item) => keptDrafts.has(item.draftId)),
            agentProposals: of(d.agentProposals),
            messageDrafts: of(d.messageDrafts ?? []),
          }
        }),
      )
      if (!done.ok) return done.reason
      set((s) => ({ studentLinks: s.studentLinks.filter((link) => !gone.has(link.studentId)) }))
      return gone.size
    },

    updateParent: (studentId, parentId, fields) =>
      change((data) =>
        patchStudent(data, studentId, (s) => ({
          ...s,
          // Only one parent is the main contact.
          parents: s.parents.map((p) => (p.id === parentId ? { ...p, ...fields } : fields.isPrimary ? { ...p, isPrimary: false } : p)),
        })),
      ),

    removeParent: (studentId, parentId) =>
      change((data) => {
        const held = heldReason(data, { parent: parentId }, data.students.find((s) => s.id === studentId)?.parents.find((p) => p.id === parentId)?.name ?? 'this parent')
        if (held) {
          notify(held)
          return data
        }
        const next = patchStudent(data, studentId, (s) => {
          const parents = s.parents.filter((p) => p.id !== parentId)
          if (parents.length && !parents.some((p) => p.isPrimary)) parents[0] = { ...parents[0], isPrimary: true }
          return { ...s, parents, reportSettings: { ...s.reportSettings, recipientIds: s.reportSettings.recipientIds.filter((x) => x !== parentId) } }
        })
        // Their open tasks go to the counselor to reassign; nothing is silently lost.
        return {
          ...next,
          tasks: next.tasks.map((t) => (t.ownerParentId === parentId && t.status !== 'done' ? { ...t, owner: 'counselor' as const, ownerParentId: undefined } : t)),
        }
      }),

    restoreParent: (studentId, removed) =>
      change((data) => {
        const student = data.students.find((s) => s.id === studentId)
        if (!student || student.parents.some((p) => p.id === removed.parent.id)) return data
        const next = patchStudent(data, studentId, (s) => {
          const others = removed.parent.isPrimary ? s.parents.map((p) => ({ ...p, isPrimary: false })) : s.parents
          const parents = [...others.slice(0, removed.at), removed.parent, ...others.slice(removed.at)]
          const recipientIds = removed.wasRecipient && !s.reportSettings.recipientIds.includes(removed.parent.id) ? [...s.reportSettings.recipientIds, removed.parent.id] : s.reportSettings.recipientIds
          return { ...s, parents, reportSettings: { ...s.reportSettings, recipientIds } }
        })
        const theirs = new Set(removed.taskIds)
        return { ...next, tasks: next.tasks.map((t) => (theirs.has(t.id) && t.owner === 'counselor' && !t.ownerParentId && t.status !== 'done' ? { ...t, owner: 'parent' as const, ownerParentId: removed.parent.id } : t)) }
      }),

    // ── Tasks ──
    addTask: (task) => {
      const id = newId()
      touch(task.studentId, 'task')
      change((data) => ({
        ...data,
        tasks: [...data.tasks, { category: 'planning', ...task, id, source: 'counselor', status: 'todo', createdOn: todayISO(), attachments: [] }],
      }))
      return id
    },

    updateTask: (id, patch) => {
      touch(get().data.tasks.find((t) => t.id === id)?.studentId, 'task')
      change((data) => ({ ...data, tasks: patchById(data.tasks, id, (t) => ({ ...t, ...patch })) }))
    },

    updateTaskProgress: (id, patch, actor) =>
      change((data) => {
        const before = data.tasks.find((t) => t.id === id)
        if (!before) return data
        if (actor === 'counselor') touch(before.studentId, 'task')
        const status = patch.status ?? before.status
        const done = status === 'done'
        const after: Task = {
          ...before,
          ...patch,
          status,
          completedOn: done ? (before.completedOn ?? todayISO()) : undefined,
          completedBy: done ? (before.completedBy ?? actor) : undefined,
        }
        const who = actorName(data, before.studentId, actor)
        let text = `${who} updated “${before.title}”`
        if (status !== before.status) {
          text = done ? `${who} marked “${before.title}” done` : status === 'in_progress' ? `${who} started “${before.title}”` : `${who} reopened “${before.title}”`
        } else if (patch.progressNote) {
          text += `: ${patch.progressNote}`
        }
        return logActivity({ ...data, tasks: patchById(data.tasks, id, () => after) }, before.studentId, actor, text)
      }, { action: 'progress', taskId: id, status: patch.status, progressNote: patch.progressNote, today: todayISO() }),

    attachToTask: (id, given, actor) =>
      change((data) => {
        const task = data.tasks.find((t) => t.id === id)
        if (!task) return data
        // A link is kept only when it may be followed; otherwise nothing is attached.
        // A student's own page takes https links only.
        const rule = actor === 'student' ? { http: false, mailto: false } : {}
        const attachment = given.url === undefined ? given : { ...given, url: safeHref(given.url, rule) }
        if (given.url !== undefined && !attachment.url) return data
        const today = todayISO()
        const tasks = patchById(data.tasks, id, (t) => ({
          ...t,
          status: t.status === 'todo' ? ('in_progress' as const) : t.status,
          attachments: [...t.attachments, { ...attachment, id: newId(), addedOn: today, addedBy: actor }],
        }))
        // Filed under the category the task asked for, or by the kind of task.
        const document: StudentDocument = {
          id: newId(),
          studentId: task.studentId,
          name: attachment.name,
          kind: 'other',
          category: task.expectsDocument ?? (task.category === 'financial' ? 'financial' : task.category === 'testing' ? 'testing' : task.category === 'recommendation' ? 'recommendation' : 'application'),
          addedOn: today,
          addedBy: actor,
          url: attachment.url,
          taskId: task.id,
        }
        const who = actorName(data, task.studentId, actor)
        return logActivity(
          { ...data, tasks, documents: [document, ...data.documents] },
          task.studentId,
          actor,
          `${who} ${attachment.kind === 'link' ? 'linked' : 'uploaded'} “${attachment.name}” on “${task.title}”`,
        )
      }, given.kind === 'link' && safeHref(given.url, { http: false, mailto: false }) ? { action: 'attach_link', taskId: id, name: given.name, url: safeHref(given.url, { http: false, mailto: false }) as string, today: todayISO() } : undefined),

    deleteTask: (id) =>
      change((data) => {
        const held = heldReason(data, { task: id }, 'this task')
        if (held) {
          notify(held)
          return data
        }
        return { ...data, tasks: data.tasks.filter((t) => t.id !== id) }
      }),
    restoreTask: (task) =>
      change((data) => {
        const student = data.students.find((s) => s.id === task.studentId)
        if (!student || data.tasks.some((t) => t.id === task.id)) return data
        // A parent or meeting that has gone since is not pointed at.
        const parent = task.ownerParentId && student.parents.some((p) => p.id === task.ownerParentId)
        const meeting = task.meetingId && data.meetings.some((m) => m.id === task.meetingId)
        return { ...data, tasks: [...data.tasks, { ...task, ...(parent ? {} : { ownerParentId: undefined, owner: task.owner === 'parent' ? ('counselor' as const) : task.owner }), ...(meeting ? {} : { meetingId: undefined }) }] }
      }),

    // ── Colleges ──
    addCollege: (college) => change((data) => ({ ...data, colleges: [...data.colleges, { addedAt: new Date().toISOString(), ...college, id: newId() }] })),
    updateCollege: (id, patch) => change((data) => ({ ...data, colleges: patchById(data.colleges, id, (c) => ({ ...c, ...patch })) })),
    removeCollege: (id) => change((data) => ({ ...data, colleges: data.colleges.filter((c) => c.id !== id) })),
    restoreCollege: (college) =>
      change((data) => (data.colleges.some((c) => c.id === college.id) || !data.students.some((s) => s.id === college.studentId) ? data : { ...data, colleges: [...data.colleges, college] })),

    // ── Documents and essays ──
    addDocument: (given) => {
      const id = newId()
      // A document saved as a link keeps the address only when it may be followed.
      const doc = given.url === undefined ? given : { ...given, url: safeHref(given.url) }
      change((data) => ({
        ...data,
        documents: [{ category: CATEGORY_FOR_KIND[doc.kind], ...(doc.kind === 'essay' ? { essayGroup: 'college' as const, status: 'not_started' as EssayStatus, drafts: [] } : {}), ...doc, id, addedOn: todayISO() }, ...data.documents],
      }))
      return id
    },

    updateDocument: (docId, patch) => change((data) => ({ ...data, documents: patchById(data.documents, docId, (d) => ({ ...d, ...patch })) })),

    restoreDocument: (doc, at) =>
      change((data) => {
        if (doc.storagePath || data.documents.some((d) => d.id === doc.id) || !data.students.some((s) => s.id === doc.studentId)) return data
        const place = Math.max(0, Math.min(at, data.documents.length))
        return { ...data, documents: [...data.documents.slice(0, place), doc, ...data.documents.slice(place)] }
      }),

    removeDocument: (docId) => {
      // A stored file goes through the server, which removes the object and the row together.
      if (get().data.documents.find((d) => d.id === docId)?.storagePath) {
        get().deleteFile(docId).catch((error) => notify(`That file was not deleted. ${reasonOf(error)}`))
        return
      }
      change((data) => ({ ...data, documents: data.documents.filter((d) => d.id !== docId) }))
    },

    saveEssayDraft: (docId, text, asNew) =>
      change((data) => ({
        ...data,
        documents: patchById(data.documents, docId, (d) => {
          const drafts = d.drafts ?? []
          const today = todayISO()
          const next =
            asNew || drafts.length === 0
              ? [...drafts, { n: (drafts.at(-1)?.n ?? 0) + 1, text, savedOn: today }]
              : [...drafts.slice(0, -1), { ...drafts.at(-1)!, text, savedOn: today }]
          // A new draft arriving means it is the counselor's turn.
          const status: EssayStatus = d.status === 'not_started' || d.status === 'waiting_on_student' || (asNew && d.status === 'revising') ? 'needs_feedback' : (d.status ?? 'drafting')
          return { ...d, drafts: next, status }
        }),
      })),

    setEssayFeedback: (docId, feedback) => change((data) => ({ ...data, documents: patchById(data.documents, docId, (d) => ({ ...d, feedback })) })),

    updateEssayFeedback: (docId, patch) =>
      change((data) => ({
        ...data,
        documents: patchById(data.documents, docId, (d) => (d.feedback ? { ...d, feedback: { ...d.feedback, ...patch } } : d)),
      })),

    reviewEssayFeedback: (docId, decision) =>
      change((data) => {
        const doc = data.documents.find((d) => d.id === docId)
        const student = data.students.find((s) => s.id === doc?.studentId)
        if (!doc?.feedback || !student || doc.feedback.review !== 'pending') return data
        let next: AppData = {
          ...data,
          documents: patchById(data.documents, docId, (d) => ({
            ...d,
            status: decision === 'approved' ? 'revising' : d.status,
            feedback: { ...d.feedback!, review: decision, approval: stamp(data, decision), ...(decision === 'approved' ? { statusBefore: d.status } : {}) },
          })),
        }
        if (decision === 'approved') {
          next = deliver(next, {
            ...toStudent(student),
            kind: 'essay_feedback',
            body: essayFeedbackNotice(student, data.firm.counselorFirstName, doc.name),
            trigger: 'approved',
          })
        }
        return next
      }),

    // ── Meetings ──
    addMeeting: (meeting) => {
      const id = newId()
      change((data) => ({ ...data, meetings: [...data.meetings, { durationMin: 45, ...meeting, id, status: 'scheduled' }] }))
      return id
    },

    updateMeeting: (id, patch) => change((data) => patchMeeting(data, id, (m) => ({ ...m, ...patch }))),

    setMeetingCalendar: (id, patch) => change((data) => (data.meetings.some((m) => m.id === id) ? patchMeeting(data, id, (m) => ({ ...m, ...patch })) : data)),

    whenSaved: () => writes,

    completeMeeting: (id, notes, heldOn) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === id)
        if (!meeting) return data
        touch(meeting.studentId, 'met')
        const next = patchMeeting(data, id, (m) => ({ ...m, status: 'completed', date: heldOn ?? (m.date > todayISO() ? todayISO() : m.date), transcript: notes.trim() || m.transcript }))
        return logActivity(next, meeting.studentId, 'counselor', `${data.firm.counselorFirstName} logged the meeting “${meetingName(meeting)}”`)
      }),

    deleteMeeting: (id) =>
      change((data) => {
        const held = heldReason(data, { meeting: id }, 'this meeting')
        if (held) {
          notify(held)
          return data
        }
        return {
          ...data,
          meetings: data.meetings.filter((m) => m.id !== id),
          // Notes saved from the meeting stay; they just no longer point at it.
          personalNotes: data.personalNotes.map((n) => (n.meetingId === id ? { ...n, meetingId: undefined } : n)),
        }
      }),

    setMeetingBrief: (id, brief) => change((data) => patchMeeting(data, id, (m) => ({ ...m, brief, agenda: m.agenda ?? brief.agenda.map((a) => a.topic) }))),

    // ── Meeting drafts and their review ──
    setMeetingDrafts: (meetingId, drafts) => {
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        if (!meeting) return data
        // Drafts the server wrote from a transcript are guarded by the database against a save without their
        // ai.auto (meetings_keep_server_drafts). A redraft here from the notes keeps it, marked as the notes'
        // own, with no fingerprints: an automatic run will not replace these.
        const auto = meeting.ai?.auto ? { ...meeting.ai.auto, fingerprints: {}, notesRedraft: true as const } : undefined
        const next = patchMeeting(data, meetingId, (m) => ({ ...m, ai: auto ? { ...drafts.ai, auto } : drafts.ai, recap: drafts.recap }))
        return logActivity(next, meeting.studentId, 'ai', `Drafts from “${meetingName(meeting)}” are ready for review`)
      })
      // The line above is shown at once. The saved one is written by the database.
      if (get().data.meetings.some((m) => m.id === meetingId)) afterWrites(() => logMeetingDraftsReady(meetingId), 'The activity log was not updated.')
    },

    reviewNotes: (meetingId, decision) => {
      const wasPending = get().data.meetings.some((m) => m.id === meetingId && m.ai?.notesReview === 'pending')
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai && m.ai.notesReview === 'pending' ? { ...m, ai: { ...m.ai, notesReview: decision, notesApproval: stamp(data, decision) } } : m,
        ),
      )
      // Said after the approval is in place, to whoever listens. It never waits and never fails the approval.
      if (wasPending && decision === 'approved') notesApproved(meetingId)
    },

    // Kept with the meeting's drafts. Not a draft: nothing here is reviewed, shown to a family or sent.
    setMeetingPromises: (meetingId, quotes, askedAt) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai && m.ai.notesReview === 'approved' && !m.ai.promisesAsked ? { ...m, ai: { ...m.ai, promisesAsked: true, promises: quotes.slice(0, 3).map((quote) => ({ quote, askedAt })) } } : m,
        ),
      ),

    updateDraftTask: (meetingId, draftId, patch) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai
            ? {
                ...m,
                // The title as drafted is kept from the first change, to count how often drafts are approved as written.
                ai: { ...m.ai, draftTasks: patchById(m.ai.draftTasks, draftId, (t) => ({ ...t, ...patch, original: t.original ?? (patch.title !== undefined && patch.title !== t.title ? t.title : undefined) })) },
              }
            : m,
        ),
      ),

    reviewDraftTask: (meetingId, draftId, decision) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        const draft = meeting?.ai?.draftTasks.find((t) => t.id === draftId)
        if (!meeting || !draft || draft.review !== 'pending') return data
        const approval = approvalBy(data)
        let next = patchMeeting(data, meetingId, (m) => ({
          ...m,
          ai: { ...m.ai!, draftTasks: patchById(m.ai!.draftTasks, draftId, (t) => ({ ...t, review: decision, approval: decision === 'approved' ? approval : undefined })) },
        }))
        if (decision === 'approved') {
          next = { ...next, tasks: [...next.tasks, taskFromDraft(meeting.studentId, draft, 'ai_meeting', approval, meetingId)] }
          next = logActivity(next, meeting.studentId, 'counselor', `${data.firm.counselorFirstName} approved a new task: ${draft.title}`)
        }
        return next
      }),

    updateRecap: (meetingId, patch) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) => {
          if (!m.recap) return m
          const next = { ...m.recap, ...patch }
          return { ...m, recap: { ...next, original: m.recap.original ?? (recapText(next) !== recapText(m.recap) ? recapText(m.recap) : undefined) } }
        }),
      ),

    reviewRecap: (meetingId, decision) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        const student = data.students.find((s) => s.id === meeting?.studentId)
        if (!meeting?.recap || !student || meeting.recap.review !== 'pending') return data
        let next = patchMeeting(data, meetingId, (m) => ({ ...m, recap: { ...m.recap!, review: decision, approval: stamp(data, decision) } }))
        if (decision === 'approved') {
          next = deliver(next, {
            ...toStudent(student),
            kind: 'meeting_recap',
            body: recapNotice(student, meeting),
            trigger: 'approved',
          })
        }
        return next
      }),

    updateParentUpdate: (meetingId, updateId, patch) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai
            ? {
                ...m,
                ai: {
                  ...m.ai,
                  parentUpdates: patchById(m.ai.parentUpdates, updateId, (u) => {
                    const next = { ...u, ...patch }
                    const was = u.bodyLocal ?? u.bodyEn
                    return { ...next, original: u.original ?? ((next.bodyLocal ?? next.bodyEn) !== was ? was : undefined) }
                  }),
                },
              }
            : m,
        ),
      ),

    reviewParentUpdate: (meetingId, updateId, decision) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        const update = meeting?.ai?.parentUpdates.find((u) => u.id === updateId)
        const student = data.students.find((s) => s.id === meeting?.studentId)
        const parent = student?.parents.find((p) => p.id === update?.parentId)
        if (!meeting || !update || !student || !parent || update.review !== 'pending') return data
        const approval = approvalBy(data)
        let next = patchMeeting(data, meetingId, (m) => ({
          ...m,
          ai: { ...m.ai!, parentUpdates: patchById(m.ai!.parentUpdates, updateId, (u) => ({ ...u, review: decision, approval: decision === 'approved' ? approval : undefined })) },
        }))
        if (decision === 'approved') {
          const today = todayISO()
          const report: ParentReport = {
            id: newId(),
            studentId: student.id,
            parentId: parent.id,
            createdOn: today,
            status: 'sent',
            language: parent.language,
            channel: parent.channel,
            subject: `Update after “${meetingName(meeting)}”`,
            bodyEn: update.bodyEn,
            bodyLocal: update.bodyLocal,
            sentOn: today,
            meetingId,
            source: meeting.ai?.source,
            approval,
          }
          next = { ...next, reports: [report, ...next.reports] }
          next = deliver(next, {
            studentId: student.id,
            toKind: 'parent',
            toName: parent.name,
            parentId: parent.id,
            channel: parent.channel,
            language: parent.language,
            kind: 'parent_report',
            body: update.bodyLocal ?? update.bodyEn,
            bodyEn: update.bodyLocal ? update.bodyEn : undefined,
            trigger: 'approved',
          })
        }
        return next
      }),

    reviewProfileChange: (meetingId, changeId, decision) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        const item = meeting?.ai?.profileChanges.find((c) => c.id === changeId)
        if (!meeting || !item || item.review !== 'pending') return data
        let next = patchMeeting(data, meetingId, (m) => ({
          ...m,
          ai: { ...m.ai!, profileChanges: patchById(m.ai!.profileChanges, changeId, (c) => ({ ...c, review: decision, approval: stamp(data, decision) })) },
        }))
        if (decision === 'approved') {
          // Re-read after patch in case the counselor edited the proposed value.
          const edited = next.meetings.find((m) => m.id === meetingId)?.ai?.profileChanges.find((c) => c.id === changeId) ?? item
          next = patchStudent(next, meeting.studentId, (s) => applyProfilePatch(s, edited.patch))
          next = logActivity(next, meeting.studentId, 'counselor', `Profile updated: ${edited.label} → ${edited.to}`)
        }
        return next
      }),

    updateProfileChange: (meetingId, changeId, next) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai
            ? {
                ...m,
                ai: {
                  ...m.ai,
                  profileChanges: patchById(m.ai.profileChanges, changeId, (c) => (c.review === 'pending' ? { ...c, to: next.to, patch: next.patch } : c)),
                },
              }
            : m,
        ),
      ),

    updateMeetingNotes: (meetingId, patch) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai && m.ai.notesReview === 'pending' ? { ...m, ai: { ...m.ai, ...patch, notesOriginal: m.ai.notesOriginal ?? (notesText({ ...m.ai, ...patch }) !== notesText(m.ai) ? notesText(m.ai) : undefined) } } : m,
        ),
      ),

    skipReminder: async (dedupeKey, mode, studentId, taskTitle) => {
      const { account } = get()
      if (account.status !== 'ready') throw new Error('Sign in first.')
      const until: ISODate | null = mode === 'once' ? addDays(todayISO(), 1) : null
      // Which kind of reminder this is, read before the skip takes it out of the queue.
      const waiting = reminderQueue(get().data).find((r) => r.key === dedupeKey)?.message.kind
      const skipped = waiting === 'reminder_upcoming' || waiting === 'reminder_late' ? waiting : undefined
      const skip = await writeSkip(account.firmId, dedupeKey, account.userId, until)
      const text =
        mode === 'once'
          ? `Skipped reminder about “${taskTitle}” until ${until}.`
          : `Skipped reminder about “${taskTitle}” until turned back on.`
      change((d) => {
        let next = { ...d, reminderSkips: [skip, ...d.reminderSkips.filter((s) => s.dedupeKey !== dedupeKey)] }
        // Every member reads Activity; a skipped billing note is the owner's alone, so it writes no line.
        if (!dedupeKey.startsWith(BILLING_NOTE_KEY)) next = logActivity(next, studentId, 'counselor', text)
        return next
      })
      notifySkipUndo(skip.id, mode === 'once' ? 'Reminder skipped for now.' : 'Reminder skipped until you turn it back on.')
      if (skipped) reminderDecided({ kind: skipped, outcome: 'discarded' })
      // A skipped reminder's reworded text is finished with.
      setReminderEdit(dedupeKey, undefined)
    },

    undoSkipReminder: async (skipId) => {
      await undoReminderSkip(skipId)
      set((s) => ({ data: { ...s.data, reminderSkips: s.data.reminderSkips.filter((x) => x.id !== skipId) } }))
    },

    updateAgentProposal: (id, payload) => {
      const before = get().data
      const row = before.agentProposals.find((p) => p.id === id && p.status === 'pending')
      if (!row) return
      const after = {
        ...before,
        agentProposals: before.agentProposals.map((p) => (p.id === id ? { ...p, payload } : p)),
      }
      set({ data: after })
      void updateAgentProposalPayload(id, payload).catch((error: unknown) => {
        set({ data: before })
        notify(error instanceof Error ? error.message : 'Could not update the proposal.')
      })
    },

    approveAgentProposal: async (id) => {
      const { account, data } = get()
      if (account.status !== 'ready') throw new Error('Sign in first.')
      const proposal = data.agentProposals.find((p) => p.id === id && p.status === 'pending')
      if (!proposal) return undefined
      // The meeting path keeps the calendar in step. The app registers it as it loads.
      // A page that never did is older than the deploy: say so before anything is approved, so the draft stays pending.
      if (proposal.kind === 'schedule_meeting' && !scheduleFromMeetings) throw new AppUpdated()
      if (proposal.kind === 'student_reply' && !replyFromInApp) throw new AppUpdated()
      const scheduleMeeting = scheduleFromMeetings ?? (() => {
        throw new AppUpdated()
      })
      // Every kind is carried out in one place (src/lib/proposals.ts), by the actions the screens already use.
      const { messageId, posted } = applyProposal(proposal, data, {
        sendMessage: (message) => get().sendMessage(message),
        addTask: (task) => get().addTask(task),
        changeProfile: (studentId, patch, field) =>
          change((d) => logActivity(patchStudent(d, studentId, (s) => applyProfilePatch(s, patch)), studentId, 'counselor', `Approved profile change from the assistant: ${field}`)),
        noteMeetingTimes: (studentId, times) => change((d) => logActivity(d, studentId, 'counselor', `Recorded meeting times from the assistant: ${times.join(', ') || 'slots'}`)),
        scheduleMeeting,
        addTemplateTasks: (templateId, tasks) => get().addTemplateTasks(templateId, tasks),
        addMessageDrafts: (drafts) => get().addMessageDrafts(drafts),
        updateTask: (taskId, patch) => get().updateTask(taskId, patch),
        markTaskDone: (taskId) => get().updateTaskProgress(taskId, { status: 'done' }, 'counselor'),
        addCollege: (college) => get().addCollege(college),
        postInApp: (studentId, body, proposalId) => (replyFromInApp ?? (() => Promise.reject(new AppUpdated())))(studentId, body, proposalId),
      })

      // A reply in Platinum: posted first, so one that did not post stays pending.
      if (posted) await posted
      if (messageId) {
        // A draft that sends is recorded as approved once its 10 seconds are over, so Undo can give it back.
        const queued = get().data.outbox.find((m) => m.id === messageId)
        recordAfterHold(id, messageId, queued?.sendAfter ?? new Date(Date.now() + UNDO_SECONDS * 1000).toISOString())
      } else {
        await decideAgentProposal(id, 'approved')
      }
      change((d) => {
        const next = {
          ...d,
          agentProposals: d.agentProposals.map((p) =>
            p.id === id ? { ...p, status: 'approved' as const, decidedBy: account.userId, decidedAt: nowTimestamp() } : p,
          ),
        }
        return logActivity(next, proposal.studentId, 'counselor', `Approved assistant draft (${proposal.kind})`)
      })
      return messageId
    },

    discardAgentProposal: async (id) => {
      const { account, data } = get()
      if (account.status !== 'ready') throw new Error('Sign in first.')
      const proposal = data.agentProposals.find((p) => p.id === id && p.status === 'pending')
      if (!proposal) return
      await decideAgentProposal(id, 'discarded')
      change((d) => {
        const next = {
          ...d,
          agentProposals: d.agentProposals.map((p) =>
            p.id === id ? { ...p, status: 'discarded' as const, decidedBy: account.userId, decidedAt: nowTimestamp() } : p,
          ),
        }
        return logActivity(next, proposal.studentId, 'counselor', `Discarded assistant draft (${proposal.kind})`)
      })
    },

    updateDraftNote: (meetingId, noteId, patch) =>
      change((data) =>
        patchMeeting(data, meetingId, (m) =>
          m.ai?.personalNotes ? { ...m, ai: { ...m.ai, personalNotes: patchById(m.ai.personalNotes, noteId, (n) => (n.review === 'pending' ? { ...n, ...patch } : n)) } } : m,
        ),
      ),

    reviewDraftNote: (meetingId, noteId, decision) =>
      change((data) => {
        const meeting = data.meetings.find((m) => m.id === meetingId)
        const draft = meeting?.ai?.personalNotes?.find((n) => n.id === noteId)
        if (!meeting || !draft || draft.review !== 'pending') return data
        const text = draft.text.trim()
        // Nothing to save: an emptied note can only be dismissed.
        if (decision === 'approved' && !text) return data
        const approval = approvalBy(data)
        let next = patchMeeting(data, meetingId, (m) => ({
          ...m,
          ai: { ...m.ai!, personalNotes: patchById(m.ai!.personalNotes!, noteId, (n) => ({ ...n, review: decision, approval: decision === 'approved' ? approval : undefined })) },
        }))
        if (decision === 'approved') {
          next = {
            ...next,
            personalNotes: [...next.personalNotes, { id: newId(), studentId: meeting.studentId, text, eventDate: draft.eventDate, eventDateApprox: draft.eventDate ? draft.eventDateApprox : undefined, uses: [], source: 'meeting', meetingId, createdAt: approval.at, approval }],
          }
          // The log says that something was saved, not what: it is the student's own detail.
          next = logActivity(next, meeting.studentId, 'counselor', `${data.firm.counselorFirstName} saved something to remember from “${meetingName(meeting)}”`)
        }
        return next
      }),

    approveAllInMeeting: (meetingId) => {
      const meeting = get().data.meetings.find((m) => m.id === meetingId)
      if (!meeting) return
      const a = get()
      // One transaction: the new tasks, profile changes, reports and log entries land together or not at all.
      batch(() => {
        a.reviewNotes(meetingId, 'approved')
        meeting.ai?.draftTasks.forEach((t) => a.reviewDraftTask(meetingId, t.id, 'approved'))
        meeting.ai?.profileChanges.forEach((c) => a.reviewProfileChange(meetingId, c.id, 'approved'))
        meeting.ai?.personalNotes?.forEach((n) => a.reviewDraftNote(meetingId, n.id, 'approved'))
        meeting.ai?.parentUpdates.forEach((u) => a.reviewParentUpdate(meetingId, u.id, 'approved'))
        a.reviewRecap(meetingId, 'approved')
      })
    },

    // ── Things to remember ──
    addPersonalNote: (studentId, text, eventDate) =>
      change((data) => {
        const note = text.trim().slice(0, 300)
        if (!note || !data.students.some((s) => s.id === studentId)) return data
        const approval = approvalBy(data)
        return { ...data, personalNotes: [...data.personalNotes, { id: newId(), studentId, text: note, eventDate: eventDate || undefined, uses: [], source: 'counselor', createdAt: approval.at, approval }] }
      }),

    updatePersonalNote: (id, patch) =>
      change((data) => {
        const note = data.personalNotes.find((n) => n.id === id)
        if (!note) return data
        const text = patch.text === undefined ? note.text : patch.text.trim().slice(0, 300)
        const next = { ...note, text: text || note.text, ...('eventDate' in patch ? { eventDate: patch.eventDate || undefined, eventDateApprox: patch.eventDate && patch.eventDate === note.eventDate ? note.eventDateApprox : undefined } : {}) }
        if (next.text === note.text && next.eventDate === note.eventDate) return data
        return { ...data, personalNotes: patchById(data.personalNotes, id, () => next) }
      }),

    deletePersonalNote: (id) => change((data) => ({ ...data, personalNotes: data.personalNotes.filter((n) => n.id !== id) })),
    restorePersonalNote: (note) =>
      change((data) => {
        if (data.personalNotes.some((n) => n.id === note.id) || !data.students.some((s) => s.id === note.studentId)) return data
        return { ...data, personalNotes: [...data.personalNotes, { ...note, meetingId: note.meetingId && data.meetings.some((m) => m.id === note.meetingId) ? note.meetingId : undefined }] }
      }),

    // ── Parent reports ──
    addReportDraft: (report) =>
      change((data) => ({ ...data, reports: [{ ...report, id: newId(), createdOn: todayISO(), status: 'draft' }, ...data.reports] })),

    updateReport: (id, patch) =>
      change((data) => ({
        ...data,
        reports: patchById(data.reports, id, (r) => {
          const next = { ...r, ...patch }
          const was = r.bodyLocal ?? r.bodyEn
          // A drafted report keeps its text as drafted from the first change. One the counselor wrote by hand has no source and keeps nothing.
          const source = r.source && r.source.original === undefined && (next.bodyLocal ?? next.bodyEn) !== was ? { ...r.source, original: was } : r.source
          return { ...next, source }
        }),
      })),

    approveReport: (id) =>
      change((data) => {
        const report = data.reports.find((r) => r.id === id)
        const student = data.students.find((s) => s.id === report?.studentId)
        const parent = student?.parents.find((p) => p.id === report?.parentId)
        if (!report || !student || !parent || report.status !== 'draft') return data
        let next: AppData = { ...data, reports: patchById(data.reports, id, (r) => ({ ...r, status: 'sent', sentOn: todayISO(), approval: approvalBy(data) })) }
        next = deliver(next, {
          studentId: student.id,
          toKind: 'parent',
          toName: parent.name,
          parentId: parent.id,
          channel: report.channel,
          language: report.language,
          kind: 'parent_report',
          body: report.bodyLocal ?? report.bodyEn,
          bodyEn: report.bodyLocal ? report.bodyEn : undefined,
          trigger: 'approved',
        })
        return next
      }),

    discardReport: (id) => change((data) => ({ ...data, reports: data.reports.filter((r) => r.id !== id || r.status !== 'draft') })),

    // ── Messages ──
    updateRule: (id, patch) => change((data) => ({ ...data, reminderRules: data.reminderRules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    setRuleModes: (modes) => {
      const next = new Map(modes.map((m) => [m.id, m.mode]))
      change((data) => ({ ...data, reminderRules: data.reminderRules.map((r) => (next.has(r.id) ? { ...r, mode: next.get(r.id)! } : r)) }))
    },

    // ── Weekly texts ──
    setWeeklyDraft: (studentId, weekStart, draft) =>
      change((data) => {
        const existing = data.weeklyTexts.find((w) => w.studentId === studentId && w.weekStart === weekStart)
        // A text already sent or skipped this week is not redrafted.
        if (existing && existing.status !== 'draft') return data
        // A redraft replaces the wording and which note it used; the parent copy is its own draft and stays.
        const fields = { body: draft.body, facts: draft.facts, source: draft.source, usedNote: draft.usedNote, lead: draft.lead }
        return existing
          ? { ...data, weeklyTexts: patchById(data.weeklyTexts, existing.id, (w) => ({ ...w, ...fields })) }
          : { ...data, weeklyTexts: [...data.weeklyTexts, { id: newId(), studentId, weekStart, status: 'draft', ...fields }] }
      }),

    updateWeeklyText: (id, body) =>
      change((data) => {
        const text = data.weeklyTexts.find((w) => w.id === id)
        if (!text || text.status !== 'draft' || text.body === body) return data
        return { ...data, weeklyTexts: patchById(data.weeklyTexts, id, (w) => ({ ...w, body, source: w.source && w.source.original === undefined ? { ...w.source, original: w.body } : w.source })) }
      }),

    sendWeeklyText: (id, via) =>
      change((data) => {
        const text = data.weeklyTexts.find((w) => w.id === id)
        const student = data.students.find((s) => s.id === text?.studentId)
        if (!text || !student || text.status !== 'draft' || !text.body.trim()) return data
        let next: AppData = { ...data, weeklyTexts: patchById(data.weeklyTexts, id, (w) => ({ ...w, status: 'sent', approval: approvalBy(data), sentVia: via })) }
        const messageId = newId()
        next = deliver(next, { ...toStudent(student), channel: 'text', language: student.language ?? 'en', kind: 'weekly_text', body: text.body, trigger: 'approved', note: 'Sent from your own phone' }, messageId)
        return markNoteUsed(next, text.usedNote, 'weekly_text', messageId)
      }),

    skipWeeklyText: (studentId, weekStart) =>
      change((data) => {
        const existing = data.weeklyTexts.find((w) => w.studentId === studentId && w.weekStart === weekStart)
        if (existing?.status === 'sent') return data
        return existing
          ? { ...data, weeklyTexts: patchById(data.weeklyTexts, existing.id, (w) => ({ ...w, status: 'skipped' })) }
          : { ...data, weeklyTexts: [...data.weeklyTexts, { id: newId(), studentId, weekStart, status: 'skipped', body: '' }] }
      }),

    unskipWeeklyText: (id) =>
      change((data) => {
        const text = data.weeklyTexts.find((w) => w.id === id)
        if (text?.status !== 'skipped') return data
        // Back to a draft if there was one; otherwise the row is simply removed.
        return text.body
          ? { ...data, weeklyTexts: patchById(data.weeklyTexts, id, (w) => ({ ...w, status: 'draft' })) }
          : { ...data, weeklyTexts: data.weeklyTexts.filter((w) => w.id !== id) }
      }),

    setWeeklyParentCopy: (studentId, weekStart, copy) =>
      change((data) => {
        const existing = data.weeklyTexts.find((w) => w.studentId === studentId && w.weekStart === weekStart)
        // A copy the counselor already approved is a record; it is not replaced or removed.
        if (!existing || existing.parentCopy?.status === 'sent') return data
        if (!copy && !existing.parentCopy) return data
        return { ...data, weeklyTexts: patchById(data.weeklyTexts, existing.id, (w) => ({ ...w, parentCopy: copy && { ...copy, status: 'draft' as const } })) }
      }),

    updateWeeklyParentCopy: (id, patch) =>
      change((data) => {
        const copy = data.weeklyTexts.find((w) => w.id === id)?.parentCopy
        if (!copy || copy.status !== 'draft') return data
        if ((patch.body ?? copy.body) === copy.body && (patch.bodyEn ?? copy.bodyEn) === copy.bodyEn) return data
        return { ...data, weeklyTexts: patchById(data.weeklyTexts, id, (w) => ({ ...w, parentCopy: { ...copy, ...patch } })) }
      }),

    sendWeeklyParentCopy: (id) =>
      change((data) => {
        const text = data.weeklyTexts.find((w) => w.id === id)
        const copy = text?.parentCopy
        const student = data.students.find((s) => s.id === text?.studentId)
        const parent = student?.parents.find((p) => p.id === copy?.parentId)
        if (!text || !copy || !student || !parent || copy.status !== 'draft' || !copy.body.trim()) return data
        const approval = approvalBy(data)
        let next: AppData = { ...data, weeklyTexts: patchById(data.weeklyTexts, id, (w) => ({ ...w, parentCopy: { ...copy, status: 'sent' as const, approval } })) }
        next = deliver(next, {
          studentId: student.id,
          toKind: 'parent',
          toName: parent.name,
          parentId: parent.id,
          channel: copy.channel,
          language: copy.language,
          kind: copy.kind,
          body: copy.body,
          bodyEn: copy.bodyEn,
          trigger: 'approved',
          // Only if the task is still there: the log row points at it.
          taskId: data.tasks.some((t) => t.id === copy.taskId) ? copy.taskId : undefined,
          note: 'Parent copy of the weekly text',
          approval,
        })
        return next
      }),

    sendMessage: (message, usedNote) => {
      const id = newId()
      touch(message.studentId, 'messaged')
      // A rule reminder a person approved: was it sent as drafted, or changed first? One sent by the switch is not a decision.
      if ((message.kind === 'reminder_upcoming' || message.kind === 'reminder_late') && message.dedupeKey && message.trigger === 'approved') {
        const drafted = reminderQueue(get().data).find((r) => r.key === message.dedupeKey)
        if (drafted && !drafted.typed) reminderDecided({ kind: message.kind, outcome: (drafted.ruleBody ?? drafted.message.body).trim() === message.body.trim() ? 'unchanged' : 'edited' })
      }
      change((data) => markNoteUsed(deliver(data, message, id), usedNote, 'reminder', id))
      return id
    },

    ...fileActions({ get, absorb: (fn) => get().absorb(fn), change }),

    ...listDraftActions({ get, absorb: (fn) => get().absorb(fn), change, saved: () => writes }),

    ...templateActions({ get, change, batch, log: (data, studentId, text) => logActivity(data, studentId, 'counselor', text) }),
  }
})

// What is kept in this browser is kept for the firm and the person signed in now (lib/deviceData.ts).
provideDeviceScope(() => {
  const { account } = useStore.getState()
  return account.status === 'ready' ? { firmId: account.firmId, userId: account.userId } : {}
})

/** An empty dataset, for when nobody is signed in. */
export const emptyAppData = () => emptyData(NO_FIRM)

/** The whole dataset. Screens call this, then use lib/derive.ts for anything computed. */
export const useData = () => useStore((s) => s.data)
