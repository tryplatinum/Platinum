// What each page's "?" says: what to do here, in three lines at most. Plain
// sentences, kept in one place so they can be read together and checked
// (scripts/test-screens.ts: three lines at most, and each names only what the
// page shows). `name` is the student's first name on a student's pages.

import { UNDO_SECONDS } from '../../shared/outbox'

export type HelpPage = 'today' | 'inbox' | 'students' | 'import' | 'student' | 'listDraft' | 'meetings' | 'messages' | 'documents' | 'templates' | 'activity' | 'firm' | 'settings'

/** ⌘ on a Mac, Ctrl elsewhere: passed in, because this file is also read where there is no browser. */
export function pageHelp(page: HelpPage, { name = 'the student', mod = 'Ctrl ' }: { name?: string; mod?: string } = {}): readonly string[] {
  switch (page) {
    case 'today':
      return [
        'This page is what needs you today: students waiting on someone, today’s meetings, and drafts to review. Press Review to read a draft in full; nothing is sent until you approve it.',
        'Now and then one line under the greeting points out something counted from your records, with the next step ready. Later puts it off a week; “…” stops that kind.',
        `To find a student or start something new, press / or ${mod}K, or the search at the top.`,
      ]
    case 'inbox':
      return [
        'Everything drafted for you waits here. Open a row to read it in full, then approve, edit or discard it.',
        `A message you approve waits ${UNDO_SECONDS} seconds, with Undo, and is then sent.`,
        `Keys: J and K move, ${mod}↵ approves, E edits, X ticks a row, / searches.`,
      ]
    case 'students':
      return [
        'Add a student, or import many at once from a spreadsheet.',
        'Press a row to see that student beside the list. Their own page has their tasks, colleges, meetings and files.',
        'Remind opens a reminder about the task a row is waiting on, for you to read and approve.',
      ]
    case 'import':
      return [
        'Choose a .csv or .tsv file, or copy the rows in Google Sheets or Excel and paste them.',
        'Match each column to a field, fix what the review marks, then import.',
        'An import only adds students and parents. Nothing is drafted or sent.',
      ]
    case 'student':
      return [
        `After a meeting with ${name}, press Log a meeting and paste your notes. Notes, tasks and a parent update are drafted for you to approve.`,
        'Add a parent under Family on the Overview. The tabs hold meetings, documents, essays, parent reports and the profile.',
        `Things to remember are for you. One may be brought up once in a text to ${name}; a parent never reads them.`,
      ]
    case 'listDraft':
      return [
        `Say what ${name} is looking for and draft a list. An empty filter means “any”.`,
        `Our code finds the colleges that fit from public figures; the AI chooses among them and writes a reason for each. It is not sent ${name}’s name, scores, grades or parent details.`,
        `Keep the ones you want and press Add to list. They go on ${name}’s list as Planning.`,
      ]
    case 'meetings':
      return [
        'After a meeting, press Log meeting and paste your notes. The notes, tasks, parent update and recap are drafted for you.',
        'Read the parent update and the recap, then press Approve all. You can edit or discard any part first. Nothing reaches a student or a family before you approve, and Undo gives a message back for 10 seconds.',
        `Schedule adds a meeting that has not happened yet. History lists your past meetings, newest first; Claim takes one with no counselor set. In a review, J and K move, Enter opens a part and ${mod}↵ approves it.`,
      ]
    case 'messages':
      return [
        'Each row is one person. Open it to see what was sent and what is waiting, or press Write a message.',
        `A message you approve waits ${UNDO_SECONDS} seconds, with Undo, and is then sent. Nothing goes out on a timer.`,
        'Queue lists what is waiting to go, with the weekly texts you send from your own phone.',
      ]
    case 'documents':
      return [
        'Press New, or drop files on a student. Essays, stories, files and Google Docs are all listed, under the firm’s folders.',
        'Unsorted holds what still needs a student or a folder: accept the suggestion, or choose.',
        'My files are yours alone; Firm files are for everyone at the firm. Press a student to open their documents here; press again to close them.',
      ]
    case 'templates':
      return [
        'A template is something you reuse: a task plan, a message or a handout.',
        'Press New template to write one. Use it from a student’s page, or tick students on Students and assign it.',
        'A message made from a template still waits in your Inbox for approval.',
      ]
    case 'activity':
      return [
        'A record of what happened in the firm: what was added, approved, sent or changed, and by whom.',
        'Use the two menus to see one student or one kind of action.',
        'Nothing here can be changed.',
      ]
    case 'firm':
      return [
        'Team lists the people who work in the firm. Press Invite to make a link for a new counselor.',
        'An owner can make someone else an owner or remove them. Counselors do not see this page.',
        'Student sign-ins let a student open their own page with a password. Invite a student from their row.',
      ]
    case 'settings':
      return [
        'Each section is one group of settings: your name, folders, reminders, how you work, how the app looks, and your data.',
        'Reminders decides which reminders are drafted. Each waits for you, unless the firm’s owner turns on Send reminders automatically.',
        'Data has Download my data, and for an owner Delete all data.',
      ]
  }
}

export const HELP_PAGES: readonly HelpPage[] = ['today', 'inbox', 'students', 'import', 'student', 'listDraft', 'meetings', 'messages', 'documents', 'templates', 'activity', 'firm', 'settings']
