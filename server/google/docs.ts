// The server's way into shared/essayDocsApi.ts: the signed-in member's own
// Google connection, with the server's timed fetch. Every call to Google about
// an essay's doc is made by that shared file, behind the write guard.

import { DRIVE_SCOPE } from '../../shared/google.js'
import type { DocConnection } from '../../shared/essayDocsApi.js'
import { google } from './config.js'
import { accessTokenFor, dropAccessToken, type Who } from './connection.js'

export * from '../../shared/essayDocsApi.js'

/**
 * The signed-in member's own connection. `person` is who is signed in; `who`
 * is whose connection is asked for. They are the same person at every call in
 * this codebase, and the guard refuses a write where they are not.
 */
export function docConnection(person: { userId: string }, who: Who): DocConnection {
  return {
    actor: { person: { kind: 'member', userId: person.userId }, connection: { kind: 'member', userId: who.userId }, origin: 'person' },
    token: () => accessTokenFor(who, DRIVE_SCOPE),
    dropToken: () => dropAccessToken(who.userId),
    fetch: (url, init) => google.fetch(url, init),
  }
}
