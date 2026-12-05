// Talks to /api/student for a student. Two ways in, one page behind both:
//
//   * a secret link: the token in the link is the only credential, or
//   * a student sign-in: the Supabase session's access token.
//
// Either way the server decides what may be read and changed, and it is the
// same for both.

import { STUDENT_ENDPOINT, STUDENT_TOKEN_HEADER } from '../../shared/constants'
import type { StudentErrorCode, StudentWrite } from '../../shared/student'
import { supabase } from '../lib/supabase'
import type { AppData } from '../types'
import { withRef } from '../lib/requestRef'
import { bodyOf, checkReply } from '../lib/reply'
import { homeCounts, readHome } from './studentHome'
import { z } from 'zod'

export type { StudentWrite }

// The page's data, checked for its outer shape before the page draws it: the firm, and a list
// for every kind of record. What is inside each list is written by the server from rows it has
// already checked (shared/rowContracts.ts), so a list that is missing or is not a list is the
// failure that would take the page down here.
const LISTS = ['students', 'tasks', 'meetings', 'colleges', 'documents', 'reports', 'outbox', 'replies', 'reminderRules', 'activity', 'weeklyTexts', 'personalNotes', 'documentTypes', 'collegeListDrafts', 'collegeListDraftItems', 'reminderSkips', 'agentProposals', 'templates', 'messageDrafts'] as const satisfies readonly (keyof AppData)[]
const pageData = z.looseObject({
  firm: z.looseObject({ name: z.string() }),
  ...Object.fromEntries(LISTS.map((key) => [key, z.array(z.unknown())])),
}) as unknown as z.ZodType<AppData>

/** A refusal from /api/student. `code` is set only for a student sign-in, and says which screen to show. */
export class StudentPageError extends Error {
  code?: StudentErrorCode
  /** The HTTP status, when the server answered. 404 is a link that does not open anything. */
  status?: number
  constructor(message: string, code?: StudentErrorCode, status?: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/**
 * What proves who the student is: the link's token when there is one,
 * otherwise the signed-in student's own session.
 */
export async function studentHeaders(linkToken?: string): Promise<Record<string, string>> {
  if (linkToken) return { [STUDENT_TOKEN_HEADER]: linkToken }
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new StudentPageError('Sign in again.', 'unauthorized')
  return { authorization: `Bearer ${data.session.access_token}` }
}

async function call(linkToken: string | undefined, write?: StudentWrite): Promise<AppData> {
  const who = await studentHeaders(linkToken)
  let res: Response
  try {
    res = await fetch(STUDENT_ENDPOINT, {
      method: write ? 'POST' : 'GET',
      headers: { accept: 'application/json', ...who, ...(write ? { 'content-type': 'application/json' } : {}) },
      body: write ? JSON.stringify(write) : undefined,
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new StudentPageError('There is no connection right now. Try again in a moment.')
  }
  if (!res.headers.get('content-type')?.includes('application/json')) throw new StudentPageError('This page is not available right now.')
  const raw = await bodyOf(res)
  const body = checkReply(raw, pageData)
  if (!body.ok) throw new StudentPageError(withRef(body.message, res), body.code as StudentErrorCode, res.status)
  // The page's GET also carries the Home counts. A write's answer does not, and leaves them as they were.
  if (!write) homeCounts.set(readHome(raw))
  return body.data
}

/** The student's page. With no token, the signed-in student's. Throws when the link or the sign-in does not open one. */
export const studentLinkLoad = (linkToken?: string) => call(linkToken)

/** One of the three writes. Returns the page again, as the server now has it. */
export const studentLinkWrite = (linkToken: string | undefined, write: StudentWrite) => call(linkToken, write)
