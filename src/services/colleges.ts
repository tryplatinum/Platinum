// The browser side of the college directory. Screens look colleges up through
// here; it calls /api/colleges with the signed-in person's access token, the
// same way services/aiClient.ts calls /api/ai. Nothing here touches a table.
//
// The directory is not part of the store: it is public reference data, the
// same for every firm. What has been looked up is remembered here for as long
// as the page is open, so a student's list shows its figures at once the second
// time. Figures are never copied onto a student's list rows.

import { useEffect, useSyncExternalStore } from 'react'
import { COLLEGES_ENDPOINT, type CollegeSearchFilters, type CollegeSearchResult, type CollegeSummary } from '../../shared/colleges'
import { onDeviceCleared, scopedKey } from '../lib/deviceData'
import { accessToken } from '../store/session'
import type { CollegeFit, CollegeListPreferences, FitBasis, ID } from '../types'
import { withRef } from '../lib/requestRef'

const TIMEOUT_MS = 20_000

/** The directory could not be asked. Screens show `message`. */
export class DirectoryFailure extends Error {}

const NO_ENDPOINT = 'The college directory is not available here.'

async function call<T>(body: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<T> {
  const token = await accessToken()
  if (!token) throw new DirectoryFailure('Sign in again to look up colleges.')
  const post = (bearer: string) =>
    fetch(COLLEGES_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  let res: Response
  try {
    res = await post(token)
    // The token may have expired since the page loaded: get a fresh one and try once more.
    if (res.status === 401) {
      const fresh = await accessToken(true)
      if (fresh) res = await post(fresh)
    }
  } catch {
    throw new DirectoryFailure('The college directory could not be reached. Check your connection and try again.')
  }
  // A static host answers with the app's HTML (or a 404): there is no endpoint.
  if (!res.headers.get('content-type')?.includes('application/json')) throw new DirectoryFailure(NO_ENDPOINT)
  const answer = (await res.json()) as { ok: true; data: T } | { ok: false; message: string }
  if (!answer.ok) throw new DirectoryFailure(withRef(answer.message, res, answer))
  return answer.data
}

// ── What has been looked up ─────────────────────────────────────────────────

/** By UNITID. null means the directory has no such row. */
const known = new Map<number, CollegeSummary | null>()
const asking = new Set<number>()
/** By lower-cased name: the closest directory match, or null when there is none. */
const matches = new Map<string, CollegeSummary | null>()
const matching = new Set<string>()
let problem: string | undefined
let version = 0
const listeners = new Set<() => void>()

function changed(): void {
  version++
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const useVersion = () => useSyncExternalStore(subscribe, () => version)

function remember(colleges: CollegeSummary[]): void {
  for (const college of colleges) known.set(college.unitid, college)
}

/** Type-ahead and filtered search. Throws DirectoryFailure. */
export async function searchDirectory(filters: CollegeSearchFilters): Promise<CollegeSearchResult> {
  const result = await call<CollegeSearchResult>({ action: 'search', filters })
  remember(result.colleges)
  problem = undefined
  return result
}

async function load(unitids: number[]): Promise<void> {
  for (const id of unitids) asking.add(id)
  try {
    for (let i = 0; i < unitids.length; i += 100) {
      const batch = unitids.slice(i, i + 100)
      const found = await call<CollegeSearchResult>({ action: 'search', filters: { unitids: batch, limit: 100 } })
      remember(found.colleges)
      for (const id of batch) if (!known.has(id)) known.set(id, null)
    }
    problem = undefined
  } catch (error) {
    problem = error instanceof DirectoryFailure ? error.message : 'The college directory could not be read.'
  } finally {
    for (const id of unitids) asking.delete(id)
    changed()
  }
}

export interface DirectoryFigures {
  /** The directory row, once it has arrived. */
  college: (unitid: number) => CollegeSummary | undefined
  /** True when the directory answered and has no such row. */
  missing: (unitid: number) => boolean
  loading: boolean
  /** Why figures could not be fetched, when they could not. */
  error?: string
}

/** The directory rows for these UNITIDs, fetched once and then remembered. */
export function useDirectoryColleges(unitids: number[]): DirectoryFigures {
  useVersion()
  const wanted = [...new Set(unitids)].sort((a, b) => a - b)
  const key = wanted.join(',')
  useEffect(() => {
    const need = wanted.filter((id) => !known.has(id) && !asking.has(id))
    if (need.length) void load(need)
    // `key` stands for `wanted`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return {
    college: (unitid) => known.get(unitid) ?? undefined,
    missing: (unitid) => known.get(unitid) === null,
    loading: wanted.some((id) => asking.has(id)),
    error: wanted.some((id) => !known.has(id)) ? problem : undefined,
  }
}

async function match(name: string): Promise<void> {
  const key = name.trim().toLowerCase()
  matching.add(key)
  try {
    const found = await call<CollegeSearchResult>({ action: 'search', filters: { name, limit: 1 } })
    remember(found.colleges)
    matches.set(key, found.colleges[0] ?? null)
  } catch {
    // No suggestion this time. The counselor can still search by hand.
  } finally {
    matching.delete(key)
    changed()
  }
}

/**
 * The closest directory match for each of these names, to offer as a
 * suggestion. It is only ever a suggestion: the counselor confirms each link.
 */
export function useSuggestedMatches(names: string[]): (name: string) => CollegeSummary | undefined {
  useVersion()
  const wanted = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
  const key = wanted.join('\n').toLowerCase()
  useEffect(() => {
    for (const name of wanted) {
      const k = name.toLowerCase()
      if (!matches.has(k) && !matching.has(k)) void match(name)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return (name) => matches.get(name.trim().toLowerCase()) ?? undefined
}

// ── Suggestions the counselor turned down ───────────────────────────────────
// Kept in this browser only, as "list row : UNITID", so the same suggestion is
// not offered again on every visit. It is a convenience, not data.

// Under the firm and the person (lib/deviceData.ts), and read again when either changes.
const DISMISSED_PREFIX = 'platinum.collegeMatchesDismissed.'
const MAX_DISMISSED = 500

function readDismissed(key: string | undefined): string[] {
  if (!key) return []
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
let dismissedFor: string | undefined
let dismissed = new Set<string>()
function dismissedNow(): Set<string> {
  const key = scopedKey(DISMISSED_PREFIX)
  if (key !== dismissedFor) {
    dismissedFor = key
    dismissed = new Set(readDismissed(key))
  }
  return dismissed
}
onDeviceCleared(() => {
  dismissedFor = undefined
  dismissed = new Set()
})

export const matchDismissed = (collegeId: ID, unitid: number) => dismissedNow().has(`${collegeId}:${unitid}`)

export function dismissMatch(collegeId: ID, unitid: number): void {
  dismissed = new Set([...dismissedNow(), `${collegeId}:${unitid}`].slice(-MAX_DISMISSED))
  try {
    if (dismissedFor) localStorage.setItem(dismissedFor, JSON.stringify([...dismissed]))
  } catch {
    // Private browsing or a full disk: it is remembered until the page closes.
  }
  changed()
}

// ── Drafting a list ─────────────────────────────────────────────────────────
// Both go to the server: it reads the candidates from the directory, sets the
// bands by the rules and (for a draft) asks the model, then checks the answer.

/** A draft is one or two model calls. The server gives up on the model before this. */
const DRAFT_TIMEOUT_MS = 125_000

export interface DraftedList {
  draftId: ID
  items: number
  /** False when the AI step did not run and the draft is the banded candidates to pick from. */
  byModel: boolean
}

/** Asks the server to draft a list and save it as a draft. Nothing is added to the student's list. Throws DirectoryFailure. */
export const requestListDraft = (studentId: ID, preferences: CollegeListPreferences) => call<DraftedList>({ action: 'draft', studentId, preferences }, DRAFT_TIMEOUT_MS)

export interface BandedCollege {
  unitid: number
  name: string
  state?: string
  fit: CollegeFit
  basis: FitBasis
}

/** Reach, Target or Likely for this student at these colleges, by the rules. No model is involved. Throws DirectoryFailure. */
export const bandColleges = (studentId: ID, unitids: number[]) => call<BandedCollege[]>({ action: 'band', studentId, unitids })
