// "Report a problem": a mailto link to the address in VITE_CONTACT_EMAIL, with
// the page's path and the app's version already in the message. When that
// value is unset there is no link anywhere. No address is kept in this
// repository.
//
// Only the path goes in. The query string and the fragment are left out, and
// so is anything after /s/ or /join: a student's link and an invitation carry
// their secret there.

/** The path as it may be written into an email: no query, no fragment, no secret. */
export function reportPath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || '/'
  const secret = /^\/(s|join|phone-setup|reset-password)(\/|$)/.exec(path)
  return secret ? `/${secret[1]}` : path.slice(0, 200)
}

const PAGES: [RegExp, string][] = [
  [/^\/app\/?$/, 'Inbox'],
  [/^\/app\/today/, 'Today'],
  [/^\/app\/activity/, 'Activity'],
  [/^\/app\/students\/import/, 'Import students'],
  [/^\/app\/students\/[^/]+\/list-draft/, 'College list draft'],
  [/^\/app\/students\/[^/]+/, 'Student'],
  [/^\/app\/students/, 'Students'],
  [/^\/app\/meetings/, 'Meetings'],
  [/^\/app\/messages/, 'Messages'],
  [/^\/app\/documents/, 'Documents'],
  [/^\/app\/templates/, 'Templates'],
  [/^\/app\/settings/, 'Settings'],
  [/^\/app\/firm/, 'Firm'],
  [/^\/student\//, 'Student view'],
  [/^\/me\/account/, 'Account'],
  [/^\/(me|s)(\/|$)/, 'Your page'],
]

/** The name of the page at a path, for a screen that cannot ask the page itself. */
export function pageName(pathname: string, fallback = 'Platinum'): string {
  return PAGES.find(([pattern]) => pattern.test(pathname))?.[1] ?? fallback
}

/** The link, or undefined when there is no address to write to (or it is not a plain address). */
export function reportHref(to: string | undefined, pathname: string, version: string): string | undefined {
  const address = to?.trim()
  if (!address || !/^[^\s@?&#,;:<>"]+@[^\s@?&#,;:<>"]+\.[^\s@?&#,;:<>"]+$/.test(address)) return undefined
  const path = reportPath(pathname)
  const subject = `A problem on ${pageName(pathname)}`
  const body = ['What happened:', '', '', '', `Page: ${path}`, `Version: ${version || 'unknown'}`].join('\n')
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** The link for this build, read from what Vite was given. Undefined when VITE_CONTACT_EMAIL is unset. */
export function reportProblemHref(pathname: string): string | undefined {
  const env = import.meta.env as Record<string, string | undefined>
  return reportHref(env.VITE_CONTACT_EMAIL, pathname, env.VITE_APP_VERSION ?? 'dev')
}
