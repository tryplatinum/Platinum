// The assistant's tool definitions, as the model is given them: data only.
// Kept apart from the tools themselves (tools.ts) so a check or an evaluation
// can read exactly what the server offers without loading any database code.

import type Anthropic from '@anthropic-ai/sdk'
import { DRAFT_WORD_LIMIT } from './text.js'
import { ACTIVITY_TOOLS } from './activity.js'
import { EARLIER_CONVERSATION_TOOLS } from './earlierConversation.js'
import { ESSAY_TOOLS } from './essayToolDefinitions.js'
import { STUDENT_THREAD_TOOLS } from './studentThread.js'
import { TRANSCRIPT_TOOLS } from './transcriptTools.js'

export const SOURCES = {
  type: 'array',
  items: {
    type: 'object',
    properties: { type: { type: 'string' }, id: { type: 'string' }, label: { type: 'string' } },
    required: ['type', 'label'],
  },
} as const

/** Anthropic tool definitions for the assistant loop. */
export const AGENT_TOOLS = [
  {
    name: 'get_student',
    description: 'Load one student’s profile, including the language messages to the student are written in, and parents (language and channel).',
    input_schema: {
      type: 'object',
      properties: { studentId: { type: 'string', description: 'Student uuid. Defaults to this thread’s student.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks for a student. Filter by open, overdue, and/or owner.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        openOnly: { type: 'boolean' },
        overdueOnly: { type: 'boolean' },
        owner: { type: 'string', enum: ['student', 'parent', 'counselor'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_deadlines',
    description: 'Upcoming task due dates and college application deadlines for a student.',
    input_schema: {
      type: 'object',
      properties: { studentId: { type: 'string' }, withinDays: { type: 'number' } },
      additionalProperties: false,
    },
  },
  {
    name: 'search_meetings',
    description: 'Search meeting notes, transcript and recap by keyword or date.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        keyword: { type: 'string' },
        onOrAfter: { type: 'string', description: 'ISO date YYYY-MM-DD' },
        onOrBefore: { type: 'string', description: 'ISO date YYYY-MM-DD' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_recent_messages',
    description: 'Recent outbox rows for a student: status, kind, date.',
    input_schema: {
      type: 'object',
      properties: { studentId: { type: 'string' }, limit: { type: 'number' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_notes_to_remember',
    description: 'Things to remember (personal_notes) the counselor approved for this student.',
    input_schema: {
      type: 'object',
      properties: { studentId: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_students_needing_attention',
    description: 'Roster view only: students who are behind or slipping (overdue, stalled, no meeting in a while).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'find_students',
    description: 'General thread only. Find students by name: matches first, last and local name. With no query, lists every active student. Returns id, name, class year and status. Always use this to turn a name into an id before any other tool; if two students match, ask the counselor which one.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_pending_review',
    description: 'What is waiting in the Inbox for the counselor to decide, for one student or the whole firm: assistant proposals, meeting drafts, report drafts, template message drafts, weekly text drafts, reminders that are due, and files to file or check. The same list the Inbox shows.',
    input_schema: { type: 'object', properties: { studentId: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_meetings',
    description: 'Meetings in a date range across the caseload (or for one student): status and whether notes are logged. In the general thread also lists active students with no meeting scheduled.',
    input_schema: {
      type: 'object',
      properties: { studentId: { type: 'string' }, from: { type: 'string', description: 'YYYY-MM-DD. Today when left out.' }, to: { type: 'string', description: 'YYYY-MM-DD. 14 days after `from` when left out.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_reminders_due',
    description: 'The reminder queue as the Messages screen works it out: each reminder due now with its rule, its mode (waiting for approval, or sent without asking when the firm has turned on "Send reminders automatically"), the task and who it goes to; and which tasks already had a reminder go out in the last few days.',
    input_schema: { type: 'object', properties: { studentId: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_files',
    description: 'A student’s stored files: title, folder, who added it, and the date; and the tasks that expect a document and have none. Titles and folders only. File contents are never returned.',
    input_schema: { type: 'object', properties: { studentId: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_college_list',
    description: 'A student’s college list: each college with its plan, deadline, status and band, and its directory id when it has one.',
    input_schema: { type: 'object', properties: { studentId: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_essays',
    description: 'A student’s essays: prompt, word limit, status, how many drafts are saved, and whether feedback is waiting for approval. Never the essay text.',
    input_schema: { type: 'object', properties: { studentId: { type: 'string' } }, additionalProperties: false },
  },
  {
    name: 'list_templates',
    description: 'The firm’s active templates by kind (task plan, message, handout), with what each needs filled in: the blanks in a message, or whether a plan counts back from a date. Essay templates are not listed: a person uses one from New essay.',
    input_schema: { type: 'object', properties: { kind: { type: 'string', enum: ['task_plan', 'message', 'handout'] } }, additionalProperties: false },
  },
  {
    name: 'list_calendar',
    description: 'The counselor’s own Google Calendar events in a date range, for finding a free time. Only when Calendar is connected: when it is not, the result says so, and you say so rather than guess.',
    input_schema: {
      type: 'object',
      properties: { from: { type: 'string', description: 'YYYY-MM-DD. Today when left out.' }, to: { type: 'string', description: 'YYYY-MM-DD. 7 days after `from` when left out.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'propose_message',
    description: `Draft a message for the Inbox. Never sends. Put the full message only in body. Keep body to ${DRAFT_WORD_LIMIT.text} words or fewer for a text, LINE or WeChat message, and ${DRAFT_WORD_LIMIT.email} or fewer for email (in Chinese, about twice that many characters); the server refuses a longer one. Do not write the message, a translation, or a summary in your reply. Channel is optional; omit it and the server picks a channel that can send. Call this once. If the record says no sendable channel, do not call this.`,
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        recipient: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['student', 'parent'] },
            parentId: { type: 'string' },
          },
          required: ['kind'],
        },
        channel: { type: 'string', enum: ['email', 'wechat', 'line', 'text'] },
        language: { type: 'string', enum: ['en', 'zh-Hans', 'zh-Hant'], description: 'Omit this for a student: the server uses the student’s language. Pass a language only when the counselor named one. For a parent it is ignored; the parent’s language is used.' },
        body: { type: 'string' },
        taskId: { type: 'string', description: 'The task this message is about, when it is about one. The server refuses a second draft to the same person about the same task while one is waiting.' },
        rationale: { type: 'string' },
        sources: SOURCES,
      },
      required: ['recipient', 'body', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_parent_update',
    description: `Draft a parent update for the Inbox. Never sends. Put the full message only in body. Keep body to ${DRAFT_WORD_LIMIT.text} words or fewer for a text, LINE or WeChat message, and ${DRAFT_WORD_LIMIT.email} or fewer for email (in Chinese, about twice that many characters); the server refuses a longer one. Do not write a translation. Channel is optional; omit it and the server picks a channel that can send.`,
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        parentId: { type: 'string' },
        channel: { type: 'string', enum: ['email', 'wechat', 'line', 'text'] },
        language: { type: 'string', enum: ['en', 'zh-Hans', 'zh-Hant'] },
        body: { type: 'string' },
        rationale: { type: 'string' },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: { type: { type: 'string' }, id: { type: 'string' }, label: { type: 'string' } },
            required: ['type', 'label'],
          },
        },
      },
      required: ['parentId', 'language', 'body', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_task',
    description: 'Draft a new task for the Inbox. Never writes the task list directly.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        title: { type: 'string' },
        owner: { type: 'string', enum: ['student', 'parent', 'counselor'] },
        ownerParentId: { type: 'string' },
        dueDate: { type: 'string' },
        detail: { type: 'string' },
        rationale: { type: 'string' },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: { type: { type: 'string' }, id: { type: 'string' }, label: { type: 'string' } },
            required: ['type', 'label'],
          },
        },
      },
      required: ['title', 'owner', 'dueDate', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_profile_change',
    description:
      'Draft a profile change for the Inbox. Never edits the profile directly. Only the patch is applied, and the card shows the change worked out from the patch: patch is {kind:"score",field:"sat"|"act"|"toefl"|"gpa",value}, {kind:"addActivity",activity:{name,role,detail?}}, {kind:"setMajors",value:[...]} or {kind:"addInterest",value}.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        field: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        patch: { type: 'object' },
        rationale: { type: 'string' },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: { type: { type: 'string' }, id: { type: 'string' }, label: { type: 'string' } },
            required: ['type', 'label'],
          },
        },
      },
      required: ['patch', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_schedule_meeting',
    description: 'Propose a meeting for the Inbox, with one to three times for the counselor to choose from. Never writes the calendar: approving the card schedules the one they pick. Use list_calendar and list_meetings first so the times are free. Dates are YYYY-MM-DD and times are 24-hour HH:MM in the counselor’s own clock.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        title: { type: 'string' },
        durationMin: { type: 'number', description: 'Length in minutes. 45 when left out.' },
        location: { type: 'string' },
        slots: {
          type: 'array',
          items: {
            type: 'object',
            properties: { date: { type: 'string' }, time: { type: 'string' }, reason: { type: 'string' } },
            required: ['date', 'time'],
          },
        },
        rationale: { type: 'string' },
        sources: SOURCES,
      },
      required: ['title', 'slots', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_apply_template',
    description: 'Propose using one of the firm’s templates on a student. templateId comes from list_templates. A task plan’s dates are worked out by the server and shown on the card; give `date` when the plan counts back from one. A message template makes a draft the counselor still approves. An essay template cannot be proposed. Never sends.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        templateId: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD. The date a plan counts back from, or the due date a message mentions.' },
        rationale: { type: 'string' },
        sources: SOURCES,
      },
      required: ['templateId', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_task_change',
    description: 'Propose a change to one existing task: a new title, owner or due date, or marking it done. taskId comes from list_tasks. Never edits the task directly.',
    input_schema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        title: { type: 'string' },
        owner: { type: 'string', enum: ['student', 'parent', 'counselor'] },
        ownerParentId: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
        markDone: { type: 'boolean' },
        rationale: { type: 'string' },
        sources: SOURCES,
      },
      required: ['taskId', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_add_college',
    description: 'Propose adding a college to a student’s list, by its id in the shared directory (unitid). The name and every figure come from the directory; never type a college’s figures yourself. Plan and deadline are optional.',
    input_schema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        unitid: { type: 'number' },
        plan: { type: 'string', enum: ['ED', 'ED2', 'EA', 'REA', 'RD', 'Rolling', 'UC'] },
        deadline: { type: 'string', description: 'YYYY-MM-DD' },
        rationale: { type: 'string' },
        sources: SOURCES,
      },
      required: ['unitid', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'prepare_meeting_brief',
    description: 'Prepare a pre-meeting brief. Call this alone, with the meeting id from the record. The tool result is the reply. Not a proposal.',
    input_schema: {
      type: 'object',
      properties: { meetingId: { type: 'string' } },
      required: ['meetingId'],
      additionalProperties: false,
    },
  },
  {
    name: 'essay_brainstorm',
    description: 'Brainstorm essay angles. Call this alone. The tool result is the reply. Never writes essay text. The tool adds activities, interests and majors from the record.',
    input_schema: {
      type: 'object',
      properties: { prompt: { type: 'string' }, notes: { type: 'string' } },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  ...ESSAY_TOOLS,
  ...STUDENT_THREAD_TOOLS,
  ...TRANSCRIPT_TOOLS,
  ...EARLIER_CONVERSATION_TOOLS,
  ...ACTIVITY_TOOLS,
] as unknown as Anthropic.Tool[]
