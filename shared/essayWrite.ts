// The write guard. Every write to a Google Doc or to Drive on an essay's
// behalf passes `assertOwnWrite` first (server/google/docs.ts calls it on
// every request it sends; it is checked offline in scripts/test-essay-workspace.ts).
//
// It refuses:
//   * a write with no acting person;
//   * a write through anyone's Google connection but the acting person's own,
//     so Google's history always names the real writer;
//   * a write whose content did not come from that person's hands (anything
//     the assistant produced, anything the system made up);
//   * a request type Platinum has no business sending (a whole-document
//     replace, a table, an image, a named range, a tab);
//   * a write whose mode does not match its kind;
//   * a share that would let Google send an email.

import type { DocActor, DocWrite, DocsRequest } from './essayWorkspace.js'

export class WriteRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WriteRefused'
  }
}

/** What a person's typing may become. */
const EDIT_REQUESTS = ['insertText', 'deleteContentRange', 'updateTextStyle', 'updateParagraphStyle', 'createParagraphBullets', 'deleteParagraphBullets'] as const
/** What sending a review may write: comments, and suggested edits made of text only. */
const REVIEW_REQUESTS = ['insertComment', 'insertText', 'deleteContentRange'] as const
/** What a person's own comment may write. */
const COMMENT_REQUESTS = ['insertComment'] as const
/** What settling an item may write. */
const SETTLE_REQUESTS = ['acceptSuggestion', 'rejectSuggestion', 'addCommentReply'] as const

const requestName = (r: DocsRequest): string => {
  const keys = r && typeof r === 'object' ? Object.keys(r) : []
  if (keys.length !== 1) throw new WriteRefused('A write request is one request.')
  return keys[0]
}

const samePerson = (a: DocActor['person'], b: DocActor['connection']): boolean =>
  a.kind === 'member' && b.kind === 'member' ? !!a.userId && a.userId === b.userId : a.kind === 'student' && b.kind === 'student' ? !!a.studentId && a.studentId === b.studentId : false

/** Throws `WriteRefused` unless this is the signed-in person's own change going out on their own Google connection. */
export function assertOwnWrite(actor: DocActor | undefined, write: DocWrite): void {
  if (!actor?.person || !actor.connection) throw new WriteRefused('A write names the person who made it.')
  const id = actor.person.kind === 'member' ? actor.person.userId : actor.person.studentId
  if (!id) throw new WriteRefused('A write names the person who made it.')
  if (!samePerson(actor.person, actor.connection)) throw new WriteRefused('A write goes out on the acting person’s own Google connection, never on someone else’s.')
  if (actor.origin !== 'person') throw new WriteRefused('Only what a person did is written to a doc. The assistant never writes essay text, a comment or a suggested edit.')

  if (write.kind === 'share') {
    if (write.sendNotificationEmail !== false) throw new WriteRefused('Sharing a doc must pass sendNotificationEmail=false.')
    if (actor.person.kind !== 'member') throw new WriteRefused('Only a counselor shares a doc.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(write.address)) throw new WriteRefused('A doc is shared with one address.')
    return
  }
  if (write.kind === 'unshare' || write.kind === 'create' || write.kind === 'discard') {
    if (actor.person.kind !== 'member') throw new WriteRefused('Only a counselor makes, unshares or discards a doc.')
    return
  }

  const allowed: readonly string[] | undefined = write.kind === 'edit' ? EDIT_REQUESTS : write.kind === 'review' ? REVIEW_REQUESTS : write.kind === 'comment' ? COMMENT_REQUESTS : write.kind === 'settle' ? SETTLE_REQUESTS : undefined
  if (!allowed) throw new WriteRefused('That is not a write Platinum makes.')
  if (write.kind === 'edit' && write.mode !== 'EDIT' && write.mode !== 'SUGGEST') throw new WriteRefused('An edit is written as an edit or as a suggestion.')
  // A suggestion is made of words only: a style change is never sent as one.
  if (write.kind === 'edit' && write.mode === 'SUGGEST' && write.requests?.some((r) => !('insertText' in r) && !('deleteContentRange' in r))) throw new WriteRefused('A suggested edit is made of words only.')
  if (write.kind === 'review' && write.mode !== 'SUGGEST') throw new WriteRefused('A review’s edits go out as suggestions, never as edits.')
  if (write.kind === 'review' && actor.person.kind !== 'member') throw new WriteRefused('Only a counselor sends a review.')
  if (!Array.isArray(write.requests) || write.requests.length === 0) throw new WriteRefused('A write holds at least one request.')
  for (const r of write.requests) {
    const name = requestName(r)
    if (!allowed.includes(name)) throw new WriteRefused(`A ${write.kind} must not contain “${name}”.`)
  }
}

/** The address a share goes to, for the URL check: permissions.create with the silent flag and nothing else that notifies. */
export function assertSilentShare(url: string): void {
  const at = new URL(url)
  // Only Drive v3's permissions.create: an older version spells the flag another way and would send the email.
  if (at.protocol !== 'https:' || at.hostname !== 'www.googleapis.com' || !/^\/drive\/v3\/files\/[A-Za-z0-9_-]+\/permissions$/.test(at.pathname)) throw new WriteRefused('A doc is shared through Drive’s own permissions call and no other.')
  const params = at.searchParams
  if (params.getAll('sendNotificationEmail').length !== 1 || params.get('sendNotificationEmail') !== 'false') throw new WriteRefused('Sharing a doc must pass sendNotificationEmail=false.')
  if (params.has('emailMessage') || params.has('transferOwnership') || params.has('moveToNewOwnersRoot')) throw new WriteRefused('A share carries no message and moves no ownership.')
}
