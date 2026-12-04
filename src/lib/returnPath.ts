// Where to go after signing in: the page the person was on when they were sent
// to sign in (their session ended, or they opened a link signed out). Only a
// page inside the counselor's app, on this site, is honoured; anything else is
// ignored and they land at their home.

/** `from` if it is a path inside the counselor's app (with its query), otherwise undefined. */
export function returnPath(from: unknown): string | undefined {
  if (typeof from !== 'string') return undefined
  // A path on this site only: one leading slash, no backslash, nothing a browser could read as another host.
  if (!/^\/(app|student)(\/|\?|$)/.test(from) || /[\\\s]/.test(from)) return undefined
  return from
}
