// What an observation's button does. Each kind of action maps to something the
// app already has: a page, a form, the assistant's box with the request in it,
// the store's own "add a task", the brief the Meetings page prepares.
//
// Nothing here approves anything and nothing here puts a message on its way.
// A draft or a proposal that comes of an action waits for approval like any other.

import { todayISO, addDays } from '../lib/dates'
import type { ActionSpec } from '../lib/profile/notice'
import { notify, notifyUndo } from '../lib/notify'
import { attempt, useStore } from '../store/store'
import { prepareBrief } from './workflows'

export interface ActEnv {
  /** Opens a page of the app. */
  go: (to: string) => void
  /** Opens the assistant with these words in its box. The counselor presses send. */
  ask: (text: string) => void
}

/** `ok: false` leaves the observation where it is, with `reason` beside it. */
export type ActResult = { ok: true } | { ok: false; reason: string }

type Handler<K extends ActionSpec['type']> = (spec: Extract<ActionSpec, { type: K }>, env: ActEnv) => Promise<ActResult> | ActResult

const DONE: ActResult = { ok: true }
const firstNameOf = (studentId: string) => useStore.getState().data.students.find((s) => s.id === studentId)?.firstName

/** The assistant on that student's thread: the page first, so the words land in that student's box. */
function askAbout(studentId: string, text: string, env: ActEnv): ActResult {
  if (!firstNameOf(studentId)) return { ok: false, reason: 'That student is no longer here.' }
  env.go(`/app/students/${studentId}`)
  window.setTimeout(() => env.ask(text), 400)
  return DONE
}

export const ACTIONS: { [K in ActionSpec['type']]: Handler<K> } = {
  propose_times: (spec, env) => askAbout(spec.studentId, spec.ask, env),
  draft_checkin: (spec, env) => askAbout(spec.studentId, spec.ask, env),

  // The Parent reports tab, drafting at once: `draft=` presses "Draft a report" there. The draft waits in the
  // Inbox like any other; nothing is approved or sent by opening it.
  draft_parent_update: (spec, env) => {
    env.go(withDraftParam(spec.to, spec.meetingId))
    return DONE
  },

  add_task: async (spec, env) => {
    // With no title there is nothing ready to add: the student's own "Add task" form, open.
    if (!spec.title) {
      env.go(`${spec.to}?task=new`)
      return DONE
    }
    const name = firstNameOf(spec.studentId)
    if (!name) return { ok: false, reason: 'That student is no longer here.' }
    const title = spec.title
    const tomorrow = addDays(todayISO(), 1)
    const dueDate = spec.dueOn && spec.dueOn >= tomorrow ? spec.dueOn : tomorrow
    const before = new Set(useStore.getState().data.tasks.map((t) => t.id))
    const saved = await attempt(() => useStore.getState().addTask({ studentId: spec.studentId, title, owner: spec.owner, dueDate, ...(spec.meetingId ? { meetingId: spec.meetingId } : {}) }))
    if (!saved.ok) return { ok: false, reason: `The task was not added. ${saved.reason}` }
    const added = useStore.getState().data.tasks.find((t) => !before.has(t.id) && t.studentId === spec.studentId && t.title === title)
    if (added) notifyUndo(`Task added for ${name}`, () => useStore.getState().deleteTask(added.id))
    else notify(`Task added for ${name}`, { action: { label: 'View', to: spec.to } })
    return DONE
  },

  // "Prepare brief", one meeting after another, and one line when they are done.
  prepare_briefs: async (spec) => {
    const meetings = () => useStore.getState().data.meetings
    const want = spec.meetingIds.filter((id) => meetings().some((m) => m.id === id && !m.brief))
    if (!want.length) return DONE
    let ready = 0
    for (const id of want) {
      try {
        await prepareBrief(id)
        if (meetings().find((m) => m.id === id)?.brief) ready++
      } catch {
        // Counted below.
      }
    }
    const missed = want.length - ready
    if (ready === 0) return { ok: false, reason: want.length === 1 ? 'The brief could not be written. Try again in a moment.' : 'The briefs could not be written. Try again in a moment.' }
    const said = `${ready} ${ready === 1 ? 'brief is' : 'briefs are'} ready`
    notify(missed ? `${said}; ${missed} could not be written` : said, { action: { label: 'View', to: '/app/meetings' } })
    return DONE
  },

  open_students: (spec, env) => (env.go(spec.to), DONE),
  open_inbox: (spec, env) => (env.go(spec.to), DONE),
  open_conversation: (spec, env) => (env.go(spec.to), DONE),
  open_reminder_switch: (spec, env) => (env.go(spec.to), DONE),
}

/** Carries out one action. Never throws. */
export async function act(spec: ActionSpec, env: ActEnv): Promise<ActResult> {
  try {
    return await (ACTIONS[spec.type] as Handler<typeof spec.type>)(spec as never, env)
  } catch {
    return { ok: false, reason: 'That did not work. Try again in a moment.' }
  }
}

/** The Parent reports address with `draft=<meeting>`, which drafts an update once on arrival. */
export const withDraftParam = (to: string, meetingId: string): string => `${to}${to.includes('?') ? '&' : '?'}draft=${encodeURIComponent(meetingId)}`
