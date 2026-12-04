// A change to a student's profile that the assistant proposes and a counselor approves.
//
// The patch is the one thing that is applied. What the approval card says ("GPA: 3.8 → 3.9")
// is worked out from that same patch and the student's record by `describePatch`, on the
// server when the proposal is made and again in the browser when the card is drawn, so the
// card can never say one change while another is applied. A patch that does not fit the
// schema is refused when it is proposed and is never applied.

import { z } from 'zod'

const text = (max: number) => z.string().trim().min(1).max(max)

/** Lowest, highest, and whether it is a whole number. */
const SCORE_RANGE = { sat: [400, 1600, true], act: [1, 36, true], toefl: [0, 120, true], gpa: [0, 5, false] } as const

export const ProfilePatchSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('score'), field: z.enum(['sat', 'act', 'toefl', 'gpa']), value: z.number() })
    .strict()
    .refine((p) => {
      const [min, max, whole] = SCORE_RANGE[p.field]
      return p.value >= min && p.value <= max && (!whole || Number.isInteger(p.value))
    }, 'The score is out of range.'),
  z
    .object({
      kind: z.literal('addActivity'),
      activity: z.object({ id: z.string().max(80).optional(), name: text(120), role: z.string().trim().max(120), detail: z.string().trim().max(500).optional() }).strict(),
    })
    .strict(),
  z.object({ kind: z.literal('setMajors'), value: z.array(text(80)).min(1).max(5) }).strict(),
  z.object({ kind: z.literal('addInterest'), value: text(80) }).strict(),
])

export type ProfilePatchInput = z.infer<typeof ProfilePatchSchema>

/** The parts of a student's record a profile change can touch. */
export interface ProfileNow {
  gpa?: number | null
  tests?: { sat?: number | null; act?: number | null; toefl?: number | null } | null
  majors?: readonly string[] | null
  interests?: readonly string[] | null
}

const SCORE_LABEL = { sat: 'SAT', act: 'ACT', toefl: 'TOEFL', gpa: 'GPA' } as const

const shown = (value: number | null | undefined) => (typeof value === 'number' ? String(value) : 'none')

/** What the card says: the field, its value now, and the value the patch sets. Built only from the patch and the record. */
export function describePatch(patch: ProfilePatchInput, now: ProfileNow): { field: string; from: string; to: string } {
  switch (patch.kind) {
    case 'score': {
      const current = patch.field === 'gpa' ? now.gpa : now.tests?.[patch.field]
      return { field: SCORE_LABEL[patch.field], from: shown(current), to: String(patch.value) }
    }
    case 'addActivity':
      return { field: 'Activity', from: '', to: `${patch.activity.name}${patch.activity.role ? ` · ${patch.activity.role}` : ''}` }
    case 'setMajors':
      return { field: 'Intended majors', from: (now.majors ?? []).join(', ') || 'none', to: patch.value.join(', ') }
    case 'addInterest':
      return { field: 'Interest', from: '', to: patch.value }
  }
}

/** The patch from a stored proposal, or undefined when it does not fit. */
export function readProfilePatch(value: unknown): ProfilePatchInput | undefined {
  const parsed = ProfilePatchSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
