// What the browser and the server agree on about a counselor's profile: the
// shape of what they told the assistant (`stated`) and of what the app's code
// counted (`learned`), as they are stored in counselor_profiles. Both are read
// through these, so a row written by an older or newer build never breaks a
// page: anything that does not fit is dropped, and the rest is kept.
//
// No secrets and no network here. The TypeScript types are in
// src/lib/profile/types.ts; the limits below are the same numbers.

import { z } from 'zod'

export const STATED_WORDS_MAX = 1500
export const SAMPLE_TEXT_MAX = 2000
export const SAMPLES_MAX = 3

const language = z.enum(['en', 'zh-Hans', 'zh-Hant'])
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const observationKind = z.enum(['rhythm', 'quiet', 'promise', 'update_missed', 'usual_task', 'deadline_cluster', 'heavy_day', 'waiting', 'reply_waiting', 'trusted'])

const sample = z.object({ text: z.string().trim().min(1).max(SAMPLE_TEXT_MAX), to: z.enum(['parent', 'student']), language })
const stopped = z.object({ kind: observationKind, studentId: z.string().optional(), auto: z.boolean().optional() })
const forgotten = z.object({ key: z.string().min(1).max(120), until: day })

/** Keeps the items of a list that fit and drops the ones that do not. */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((items) => items.flatMap((x) => { const r = item.safeParse(x); return r.success ? [r.data as z.infer<T>] : [] }).slice(0, max))

export const statedSchema = z.object({
  words: z.string().catch('').transform((w) => w.slice(0, STATED_WORDS_MAX)),
  samples: listOf(sample, SAMPLES_MAX),
  stopped: listOf(stopped, 200),
  forgotten: listOf(forgotten, 400),
  offered: z.boolean().optional().catch(undefined),
})
export type StatedShape = z.infer<typeof statedSchema>

const counted = <T extends z.ZodType>(value: T) => z.object({ value, n: z.number().int().nonnegative() })
const tally = z.object({ unchanged: z.number().int().nonnegative(), edited: z.number().int().nonnegative(), discarded: z.number().int().nonnegative(), n: z.number().int().nonnegative() })
const rhythm = z.object({ lastTouchOn: day.optional(), lastMeetingOn: day.optional(), meetings: z.number().int().nonnegative(), usualGapDays: counted(z.number()).optional() })
const usualTask = z.object({ title: z.string().max(300), key: z.string().max(300), n: z.number().int(), meetings: z.number().int() })
const reminderDecision = z.object({ kind: z.enum(['reminder_upcoming', 'reminder_late']), outcome: z.enum(['unchanged', 'edited', 'discarded']), at: z.string() })

/** One learned value: kept when it fits, absent when it does not. */
const maybe = <T extends z.ZodType>(value: T) => value.optional().catch(undefined)

export const learnedSchema = z.object({
  asOf: maybe(day),
  students: maybe(z.record(z.string(), rhythm)),
  longestQuietDays: maybe(counted(z.number())),
  meetingMinutes: maybe(counted(z.number())),
  workDays: maybe(counted(z.array(z.number().int().min(0).max(6)))),
  workHours: maybe(counted(z.object({ from: z.number().int().min(0).max(24), to: z.number().int().min(0).max(24) }))),
  draftWaitHours: maybe(counted(z.number())),
  usualTasks: maybe(z.array(usualTask)),
  taskLeadDays: maybe(counted(z.number())),
  parentUpdateShare: maybe(counted(z.number().min(0).max(1))),
  drafts: maybe(z.record(z.string(), tally)),
  reminderLog: maybe(z.array(reminderDecision)),
})
export type LearnedShape = z.infer<typeof learnedSchema>

/** A stored `stated` value as the app uses it. Anything unreadable is the empty profile. */
export function readStated(value: unknown): StatedShape {
  const parsed = statedSchema.safeParse(value && typeof value === 'object' ? value : {})
  return parsed.success ? parsed.data : { words: '', samples: [], stopped: [], forgotten: [] }
}

/** A stored `learned` value as the app uses it. Anything unreadable is nothing learned. */
export function readLearned(value: unknown): LearnedShape {
  const parsed = learnedSchema.safeParse(value && typeof value === 'object' ? value : {})
  if (!parsed.success) return {}
  // Absent means absent: no keys holding undefined.
  return Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined)) as LearnedShape
}
