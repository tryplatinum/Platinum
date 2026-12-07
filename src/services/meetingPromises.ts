// Meeting promises, read as the signed-in member (row level security: the
// firm's own only; a student reads none). Counselors' records: nothing here is
// used by the student page or a family message. Writes go only through the
// database's own functions (set_promise_status, link_promise, unlink_promise,
// claim_meeting), never a table write (docs/meetings/PLAN.md section 6).
//
// `useMeetingPromises` holds the firm's newest promises. They are read with
// the transcripts (on load, on focus, after a drafting run is shown). After
// each read and each change to the firm's tasks, the automatic links are made
// (a drafted task approved from the same moment as a promise: link_kind
// 'auto'). What a promise shows is computed from it and its task
// (shared/meetingPromises.ts promiseState): Done on a linked promise marks its
// task done; reopening its task reopens it.

import { useMemo } from 'react'
import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { onDeviceCleared, scopedKey } from '../lib/deviceData'
import { todayISO } from '../lib/dates'
import { useStore } from '../store/store'
import {
  PROMISE_COLUMNS,
  autoLinks,
  doneStep,
  notSameKey,
  promiseFrom,
  promisesFromRows,
  promisesWhere,
  reopenStep,
  taskForPromise,
  withoutTasks,
  type MeetingPromise,
  type PromiseLinkKind,
  type PromiseStatus,
  type PromiseStep,
} from '../../shared/meetingPromises'
import { ACTIVITY_LIMIT, activityFrom } from '../../shared/caseload'
import { ROW_CONTRACTS } from '../../shared/rowContracts'

/** The most promises one download holds. */
const EXPORT_ROWS = 5_000
/** Rows one read takes: the newest. */
const LIST_ROWS = 2_000
/** "Not the same" pairs kept on this device. */
const NOT_SAME_KEEP = 500

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

/**
 * The firm's promises (or one student's) for "Download my data". An empty list
 * before the table exists; undefined when they could not be read.
 */
export async function promisesForExport(firmId: string, studentId?: string): Promise<MeetingPromise[] | undefined> {
  try {
    let query = supabase.from('meeting_promises').select(PROMISE_COLUMNS).eq('firm_id', firmId)
    if (studentId) query = query.eq('student_id', studentId)
    const { data, error, status } = await query.order('created_at', { ascending: true }).limit(EXPORT_ROWS)
    if (error) return tableMissing(error, status) ? [] : undefined
    return promisesFromRows(data ?? [])
  } catch {
    return undefined
  }
}

// ── The firm's promises in memory ───────────────────────────────────────────

interface PromisesState {
  /** False until the first read answered (or failed). */
  loaded: boolean
  /** The read failed: the screens fall back to "what was agreed" as before. */
  failed: boolean
  /** False before the table exists (code ahead of the migration): the screens show agreements as before and offer no actions. */
  available: boolean
  byId: Record<string, MeetingPromise>
  /** "Not the same" on this device, as promiseId:taskId. */
  notSame: ReadonlySet<string>
}

const empty = (): PromisesState => ({ loaded: false, failed: false, available: false, byId: {}, notSame: new Set() })

export const useMeetingPromises = create<PromisesState>(() => empty())

// Signing out (or another person on this browser): nothing of the last one stays in memory.
onDeviceCleared(() => {
  attempts.clear()
  useMeetingPromises.setState(empty())
})

const put = (p: MeetingPromise) => useMeetingPromises.setState((s) => ({ byId: { ...s.byId, [p.id]: p } }))

let reading: Promise<void> | undefined

/** Reads the firm's promises again, then makes the automatic links due. Quiet: a failure keeps what was there and marks it. */
export function refreshPromises(): Promise<void> {
  const account = useStore.getState().account
  if (account.status !== 'ready') return Promise.resolve()
  const firmId = account.firmId
  reading ??= (async () => {
    try {
      const { data, error, status } = await supabase.from('meeting_promises').select(PROMISE_COLUMNS).eq('firm_id', firmId).order('created_at', { ascending: false }).limit(LIST_ROWS)
      if (error) {
        useMeetingPromises.setState(tableMissing(error, status) ? { loaded: true, failed: false, available: false, byId: {} } : { loaded: true, failed: true })
        return
      }
      const byId = Object.fromEntries(promisesFromRows(data ?? []).map((p) => [p.id, p]))
      useMeetingPromises.setState({ loaded: true, failed: false, available: true, byId })
    } catch {
      useMeetingPromises.setState({ loaded: true, failed: true })
    }
  })().finally(() => {
    reading = undefined
  })
  return reading.then(() => runAutoLinks())
}

// ── Automatic links ─────────────────────────────────────────────────────────

/** Tries per promise and task this session, so a link the database refuses is not asked for again and again. */
const attempts = new Map<string, number>()
let linking: Promise<void> | undefined

/**
 * Makes the automatic links due: once the store's writes are saved (the task
 * must exist in the database first), each approved drafted task of the same
 * moment as an open, untouched promise is linked ('auto'). Idempotent.
 */
export function runAutoLinks(): Promise<void> {
  const { loaded, available } = useMeetingPromises.getState()
  if (!loaded || !available) return Promise.resolve()
  linking ??= (async () => {
    await useStore.getState().whenSaved().catch(() => undefined)
    const { data } = useStore.getState()
    const due = autoLinks(Object.values(useMeetingPromises.getState().byId), data.meetings, data.tasks).filter((l) => (attempts.get(notSameKey(l.promiseId, l.taskId)) ?? 0) < 3)
    for (const l of due) {
      const key = notSameKey(l.promiseId, l.taskId)
      attempts.set(key, (attempts.get(key) ?? 0) + 1)
      await linkPromise(l.promiseId, l.taskId, 'auto').catch(() => undefined)
    }
  })().finally(() => {
    linking = undefined
  })
  return linking
}

let watching: (() => void) | undefined

/**
 * Follows the firm's tasks: a task deleted here leaves its promises unlinked
 * (as the database does), and a new or changed task may complete an automatic
 * link. Reads the device's "Not the same" list. Returns the stop. Started with
 * the transcripts' watch.
 */
export function watchPromises(): () => void {
  watching?.()
  useMeetingPromises.setState({ notSame: readNotSame() })
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = useStore.subscribe((state, prev) => {
    if (state.data.tasks === prev.data.tasks) return
    const now = new Set(state.data.tasks.map((t) => t.id))
    const gone = new Set(prev.data.tasks.filter((t) => !now.has(t.id)).map((t) => t.id))
    if (gone.size) useMeetingPromises.setState((s) => ({ byId: withoutTasks(s.byId, gone) }))
    clearTimeout(timer)
    timer = setTimeout(() => void runAutoLinks(), 500)
  })
  watching = () => {
    clearTimeout(timer)
    stop()
    watching = undefined
  }
  return watching
}

// ── Changes, through the database's own functions ───────────────────────────

const signedIn = () => {
  if (useStore.getState().account.status !== 'ready') throw new Error('Sign in again to change this promise.')
}

const sentence = (error: { message?: string } | null, fallback: string): Error =>
  new Error(error?.message && /not in your firm|Mark its task done|Reopen this promise first|Choose a task of this student|already has a counselor|200 characters|Sign in first/i.test(error.message) ? error.message : fallback)

type RpcAnswer = PromiseLike<{ data: unknown; error: { message?: string } | null }>

/**
 * The Activity line the database wrote with a change (a claim, a status, a
 * link or an unlink by hand), shown at once. It is already saved, so it goes
 * straight into the store and is never written again.
 */
function showLine(answer: unknown): void {
  const row = answer && typeof answer === 'object' ? (answer as { activity?: unknown }).activity : undefined
  const parsed = ROW_CONTRACTS.activity.safeParse(row)
  if (!parsed.success) return
  const entry = activityFrom(row as Parameters<typeof activityFrom>[0])
  useStore.setState((s) => (s.data.activity.some((e) => e.id === entry.id) ? s : { data: { ...s.data, activity: [entry, ...s.data.activity].slice(0, ACTIVITY_LIMIT) } }))
}

async function call(run: () => RpcAnswer, fallback: string): Promise<MeetingPromise> {
  signedIn()
  const { data, error } = await run()
  if (error) throw sentence(error, fallback)
  const p = promiseFrom(data)
  if (!p) throw new Error(fallback)
  put(p)
  showLine(data)
  return p
}

/** Marks a promise open, done or dropped (with an optional reason; dropping unlinks it). Throws a sentence fit to show. */
export const setPromiseStatus = (id: string, status: PromiseStatus, reason?: string): Promise<MeetingPromise> =>
  call(() => supabase.rpc('set_promise_status', { p_promise: id, p_status: status, p_reason: reason?.trim() || null }), 'The promise was not changed. Check your connection and try again.')

/** Links a promise to a task of its student. Throws a sentence fit to show. */
export const linkPromise = (id: string, taskId: string, kind: PromiseLinkKind): Promise<MeetingPromise> =>
  call(() => supabase.rpc('link_promise', { p_promise: id, p_task: taskId, p_kind: kind }), 'The promise was not linked. Check your connection and try again.')

/** Takes a promise off its task; it stays open. Throws a sentence fit to show. */
export const unlinkPromise = (id: string): Promise<MeetingPromise> => call(() => supabase.rpc('unlink_promise', { p_promise: id }), 'The promise was not unlinked. Check your connection and try again.')

/** Drop, with an optional reason (200 characters at most). Unlinks it; its task stays as it is. */
export const dropPromise = (id: string, reason?: string): Promise<MeetingPromise> => setPromiseStatus(id, 'dropped', reason)

const taskOf = (id: string | undefined) => (id ? useStore.getState().data.tasks.find((t) => t.id === id) : undefined)

async function doStep(p: MeetingPromise, step: PromiseStep): Promise<void> {
  if (step.kind === 'task') {
    useStore.getState().updateTaskProgress(step.taskId, { status: step.status }, 'counselor')
    return
  }
  if (step.kind === 'promise') await setPromiseStatus(p.id, step.status)
}

/** Done: a linked promise marks its task done (the promise follows it); an unlinked one is marked done. */
export const markPromiseDone = (p: MeetingPromise): Promise<void> => doStep(p, doneStep(p, taskOf(p.taskId)))

/** Reopen: a linked promise reopens its task; an unlinked one is opened again. */
export const reopenPromise = (p: MeetingPromise): Promise<void> => doStep(p, reopenStep(p, taskOf(p.taskId)))

/**
 * Make a task: a task with the promise's owner, words and date (or 7 days from
 * today, unless the screen gives another), then linked to it ('manual').
 * Answers the task's id. When the link fails the task stays (and is offered as
 * the suggestion); the error says so.
 */
export async function makeTaskForPromise(p: MeetingPromise, given: { title?: string; dueDate?: string } = {}): Promise<string> {
  signedIn()
  const base = taskForPromise(p, todayISO())
  const store = useStore.getState()
  const taskId = store.addTask({ ...base, title: given.title?.trim() || base.title, dueDate: given.dueDate || base.dueDate })
  try {
    await store.whenSaved()
    await linkPromise(p.id, taskId, 'manual')
  } catch {
    throw new Error('The task was made but not linked to the promise. Use Link to task to link it.')
  }
  return taskId
}

/** Claims a meeting with no counselor for the signed-in member. Throws a sentence fit to show ("already has a counselor" when someone was first). */
export async function claimMeeting(meetingId: string): Promise<void> {
  if (useStore.getState().account.status !== 'ready') throw new Error('Sign in again to claim this meeting.')
  const { error } = await supabase.rpc('claim_meeting', { p_meeting: meetingId })
  if (error) {
    void useStore.getState().reload(true)
    throw sentence(error, 'The meeting was not claimed. Check your connection and try again.')
  }
  await useStore.getState().reload(true)
}

// ── "Not the same", on this device ──────────────────────────────────────────

const notSameStorageKey = () => scopedKey('platinum.promises.notSame.')

function readNotSame(): Set<string> {
  const key = notSameStorageKey()
  if (!key) return new Set()
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** "Not the same": this task is no longer suggested for this promise, on this device. */
export function markNotSame(promiseId: string, taskId: string): void {
  const next = [...useMeetingPromises.getState().notSame, notSameKey(promiseId, taskId)].slice(-NOT_SAME_KEEP)
  try {
    const key = notSameStorageKey()
    if (key) localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // Storage is full or off: this tab still remembers.
  }
  useMeetingPromises.setState({ notSame: new Set(next) })
}

// ── Lists for the screens ───────────────────────────────────────────────────

/** One student's promises, in reading order. */
export function useStudentPromises(studentId: string | undefined): MeetingPromise[] {
  const byId = useMeetingPromises((s) => s.byId)
  return useMemo(() => (studentId ? promisesWhere(byId, (p) => p.studentId === studentId) : []), [byId, studentId])
}

/** One meeting's promises, in the order they were said. */
export function useMeetingPromisesOf(meetingId: string | undefined): MeetingPromise[] {
  const byId = useMeetingPromises((s) => s.byId)
  return useMemo(() => (meetingId ? promisesWhere(byId, (p) => p.meetingId === meetingId) : []), [byId, meetingId])
}
