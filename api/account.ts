// /api/account: invitations and the firm's members.
//
//   POST { action, ... }      (shared/account.ts has every shape)
//
// Three kinds of caller, told apart by the action:
//
//   * nobody ("preview"): someone holding an invitation link, before they sign
//     in. Rate limited by address. Unknown, expired, revoked and used
//     invitations all get the same 404.
//   * a signed-in person who is not a member of a firm ("accept", and a
//     student's "delete_my_signin"): Authorization: Bearer <Supabase access
//     token>, verified with Supabase.
//   * a member of a firm (everything else), through identify(). The firm id and
//     the user id always come from there, never from the body. A student has
//     no membership, so identify() refuses them here as on every counselor route.
//
// The front door (server/http.ts) caps the body, checks it is JSON and shapes
// every refusal. The body is checked against shared/account.ts, and a key an
// action does not take is refused.
//
// This file is only the HTTP handler. What each action does is in
// server/account.ts, and the rules are in the database. Nothing here sends a
// message: an invitation is a link a person copies.

import { ACCOUNT_REQUEST, type AccountRequest } from '../shared/account.js'
import { AccountError, DEAD_INVITATION, acceptInvitation, deleteAccount, deleteFirm, deleteMySignIn, firmOverview, inviteCounselor, inviteStudent, leaveFirm, newLink, previewInvitation, removalSummary, removeMember, revokeInvitation, setRole, setStudentSignIn, studentSignIn } from '../server/account.js'
import { HttpError, failure, limit, member, ok, person, route, unknownKeys, type Member } from '../server/http.js'
import { identify } from '../server/supabase.js'

/** Previews per address per five minutes. Nobody is signed in, so this is the only brake on guessing. */
const MAX_PREVIEWS = 30
/** Every other request, per address and per person, per five minutes. */
const MAX_PER_ADDRESS = 240
const MAX_PER_USER = 120
/** Invitations made per person per hour: each is a working link. */
const MAX_INVITES_PER_HOUR = 30
const MAX_BODY_BYTES = 4_000

const INVALID: [string, string] = ['invalid', 'The request was not valid.']

type Action<K extends AccountRequest['action']> = Extract<AccountRequest, { action: K }>

/** What a member of a firm may ask for. Who may do which is decided in server/account.ts and again in the database. */
const MEMBER: { [K in Exclude<AccountRequest['action'], 'preview' | 'accept' | 'delete_my_signin' | 'delete_account'>]: (caller: Member, body: Action<K>) => Promise<unknown> } = {
  firm: (caller) => firmOverview(caller),
  invite_counselor: (caller, body) => inviteCounselor(caller, body.email),
  new_link: (caller, body) => newLink(caller, body.invitationId),
  revoke_invitation: (caller, body) => revokeInvitation(caller, body.invitationId),
  set_role: (caller, body) => setRole(caller, body.userId, body.role),
  removal_summary: (caller, body) => removalSummary(caller, body.userId),
  remove_member: (caller, body) => removeMember(caller, body.userId),
  leave: (caller) => leaveFirm(caller),
  invite_student: (caller, body) => inviteStudent(caller, body),
  student_signin: (caller, body) => studentSignIn(caller, body.studentId),
  set_student_signin: (caller, body) => setStudentSignIn(caller, body.studentId, body.on),
  delete_firm: (caller, body) => deleteFirm(caller, body.confirm),
}

const INVITES = new Set<AccountRequest['action']>(['invite_counselor', 'new_link', 'invite_student'])

export const POST = route(
  {
    name: 'account',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    needs: ['auth', 'service'],
    messages: {
      tooLarge: ['invalid', 'That request is too large.'],
      badJson: INVALID,
      badType: INVALID,
      invalid: INVALID,
      notConfigured: ['not_configured', 'Accounts are not set up on this server.'],
      server: ['server', 'Something went wrong. Try again.'],
    },
    errors: (error) => (error instanceof AccountError ? failure(error.status, error.code, error.message) : undefined),
  },
  async (ctx) => {
    const parsed = ACCOUNT_REQUEST.safeParse(ctx.raw)
    const strict = parsed.success && unknownKeys(ctx.raw, parsed.data).length === 0

    if ((ctx.raw as { action?: unknown } | null)?.action === 'preview') {
      await limit(ctx, `account-preview:${ctx.address}`, MAX_PREVIEWS)
      // A secret of the wrong shape cannot be an invitation. It gets the answer a dead one gets.
      if (!strict || parsed.data.action !== 'preview') throw new HttpError(404, 'dead_invitation', DEAD_INVITATION)
      return ok({ ok: true, data: await previewInvitation(parsed.data.secret) })
    }

    await limit(ctx, `account-addr:${ctx.address}`, MAX_PER_ADDRESS)
    if (!strict) throw new HttpError(400, ...INVALID)
    const body = parsed.data

    if (body.action === 'delete_account') {
      // Anyone signed in, about their own account: a member leaves their firm first, under Leave's rules.
      const who = await person(ctx, { perUser: MAX_PER_USER, userKey: 'account-user', unauthorized: 'Sign in first.' })
      const asMember = await identify(ctx.request)
      await deleteAccount(who, asMember.ok && asMember.userId === who.userId ? asMember : undefined, body.confirm)
      return ok({ ok: true, data: null })
    }
    if (body.action === 'accept' || body.action === 'delete_my_signin') {
      const who = await person(ctx, { perUser: MAX_PER_USER, userKey: 'account-user', unauthorized: 'Sign in first.' })
      if (body.action === 'accept') return ok({ ok: true, data: await acceptInvitation(who, body) })
      // A student, about their own sign-in. Who they are comes from the verified sign-in alone.
      await deleteMySignIn(who)
      return ok({ ok: true, data: null })
    }
    if (body.action === 'preview') throw new HttpError(400, ...INVALID)

    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'account-user', unauthorized: 'Sign in again.', noFirm: 'This account does not belong to a firm.' })
    if (INVITES.has(body.action)) await limit(ctx, `account-invite:${caller.userId}`, MAX_INVITES_PER_HOUR, 3600)
    const run = MEMBER[body.action] as (caller: Member, body: AccountRequest) => Promise<unknown>
    return ok({ ok: true, data: (await run(caller, body)) ?? null })
  },
)
