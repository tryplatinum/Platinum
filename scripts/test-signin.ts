// Offline checks for signing in and out (item 3.2): a reset request answers
// the same way and takes about the same time whether or not the address has an
// account; changing a password asks for the current one; "Sign out of all
// devices" ends every session; and a member whose session ends by itself keeps
// the page and what was typed on it, behind a sign-in for the same person.
// Supabase's auth calls are stood in for here; nothing leaves the machine.
//
//   node --import tsx scripts/test-signin.ts      (part of npm run test:notes)

import { readFileSync } from 'node:fs'

globalThis.fetch = (async () => {
  throw new TypeError('An offline test tried to reach the network')
}) as typeof fetch
// The session code listens for the window coming back into view; a stand-in is enough.
const g = globalThis as unknown as Record<string, unknown>
g.window ??= { addEventListener: () => undefined, location: { origin: 'http://app.test' } }
g.document ??= { addEventListener: () => undefined, visibilityState: 'visible' }

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { supabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase')
const { emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const session = (await vite.ssrLoadModule('/src/store/session.ts')) as typeof import('../src/store/session')

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const tick = () => new Promise((done) => setTimeout(done, 5))

// ── Supabase Auth, stood in for ─────────────────────────────────────────────
type Listener = (event: string, s: unknown) => void
let listener: Listener | undefined
const calls: string[] = []
const auth = supabase.auth as unknown as Record<string, unknown>
const me = { user: { id: 'u-sarah', email: 'sarah@alderandvine.example' } }
auth.onAuthStateChange = (cb: Listener) => {
  listener = cb
  return { data: { subscription: { unsubscribe: () => undefined } } }
}
auth.getSession = async () => ({ data: { session: null }, error: null })
const passwords: Record<string, string> = { 'sarah@alderandvine.example': 'old-password-1' }
auth.signInWithPassword = async ({ email, password }: { email: string; password: string }) => {
  calls.push(`signin ${email}`)
  return passwords[email] === password ? { data: { session: me }, error: null } : { data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid login credentials' } }
}
auth.updateUser = async ({ password }: { password: string }) => {
  calls.push('update')
  passwords['sarah@alderandvine.example'] = password
  return { data: {}, error: null }
}
auth.signOut = async (options?: { scope?: string }) => {
  calls.push(`signout ${options?.scope ?? 'default'}`)
  listener?.('SIGNED_OUT', null)
  return { error: null }
}
const resets: number[] = []
auth.resetPasswordForEmail = async (email: string) => {
  resets.push(Date.now())
  // A known address answers slowly, an unknown one at once: the difference must not show.
  if (email.startsWith('known')) await new Promise((done) => setTimeout(done, 400))
  return { data: {}, error: null }
}

session.startSession()

// ── A reset request ─────────────────────────────────────────────────────────
{
  // Timed on a clock of the check's own, so a busy machine cannot stretch it: each timer moves the clock
  // by exactly its delay. The jitter is still random, so the two may differ by at most its 250 ms.
  const realNow = Date.now
  const realTimeout = globalThis.setTimeout
  let clock = realNow()
  Date.now = () => clock
  globalThis.setTimeout = ((done: () => void, ms = 0) => {
    clock += ms
    queueMicrotask(done)
    return 0
  }) as unknown as typeof setTimeout
  let known: number
  let unknown: number
  try {
    const t0 = Date.now()
    await session.sendPasswordReset('known@firm.example')
    known = Date.now() - t0
    const t1 = Date.now()
    await session.sendPasswordReset('nobody@firm.example')
    unknown = Date.now() - t1
  } finally {
    Date.now = realNow
    globalThis.setTimeout = realTimeout
  }
  check('a reset request for an address with an account and one without take about the same time', Math.abs(known - unknown) <= 250 && known >= session.RESET_MIN_MS && unknown >= session.RESET_MIN_MS, { known, unknown })
  check('…every request waits at least the floor, plus a little jitter', session.resetWait(0, 0) === session.RESET_MIN_MS && session.resetWait(5_000, 0) === 0 && session.resetWait(0, 1) <= session.RESET_MIN_MS + 250)
  const screen = source('src/screens/counselor/SignIn.tsx')
  check('…and the screen says the same sentence either way', /If \$\{address\} has an account, a link to choose a new password is on its way\./.test(screen) && !/no account|not found|does not exist/i.test(screen.slice(screen.indexOf("mode === 'forgot'"), screen.indexOf("mode === 'forgot'") + 600)))
}

// ── A member whose session ends by itself ──────────────────────────────────
const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
const workspace = () => useStore.setState({ account: { status: 'ready', userId: me.user.id, email: me.user.email, firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), firm, students: [{ id: 's1', firstName: 'Rosa' } as never] } })
{
  check('the rule: a member’s workspace keeps its page when the session ends by itself', session.whenSessionEnds({ status: 'ready', userId: 'u', email: 'e', firmId: 'f', role: 'owner' }, { onPurpose: false, onLink: false }) === 'keep_page')
  check('…but not when they signed out on purpose, on a student link, or with no workspace open', session.whenSessionEnds({ status: 'ready', userId: 'u', email: 'e', firmId: 'f', role: 'owner' }, { onPurpose: true, onLink: false }) === 'sign_out' && session.whenSessionEnds({ status: 'ready', userId: 'u', email: 'e', firmId: 'f', role: 'owner' }, { onPurpose: false, onLink: true }) === 'sign_out' && session.whenSessionEnds({ status: 'student', userId: 'u', email: 'e' }, { onPurpose: false, onLink: false }) === 'sign_out')

  workspace()
  listener?.('SIGNED_OUT', null)
  await tick()
  const s = useStore.getState()
  check('a session that ended by itself leaves the workspace, its data and the page where they were', s.account.status === 'ready' && s.load === 'ready' && s.data.students.length === 1)
  check('…and asks the same person to sign in again', session.useSessionLapse.getState().lapsed && session.useSessionLapse.getState().email === me.user.email)

  listener?.('SIGNED_IN', me)
  await tick()
  check('the same person signing back in carries on: the sign-in goes, the data stays', !session.useSessionLapse.getState().lapsed && useStore.getState().data.students.length === 1 && useStore.getState().account.status === 'ready')

  // While lapsed, "Not you? Sign out" lets the page go.
  listener?.('SIGNED_OUT', null)
  await tick()
  await session.signOut()
  await tick()
  check('signing out from the lapsed screen lets the page and its data go', useStore.getState().account.status === 'signed_out' && useStore.getState().data.students.length === 0 && !session.useSessionLapse.getState().lapsed)

  workspace()
  await session.signOut()
  await tick()
  check('signing out on purpose lets everything go at once, with no sign-in screen over it', useStore.getState().account.status === 'signed_out' && !session.useSessionLapse.getState().lapsed)

  const gate = source('src/components/RequireFirm.tsx')
  const screen = source('src/components/SessionLapsed.tsx')
  check('the gate in front of every counselor screen puts the sign-in over the page, not in place of it', /<Outlet \/>[\s\S]{0,200}<SessionLapsed \/>/.test(gate))
  check('…which covers the whole window, makes the page underneath inert, and asks only for the password', /fixed inset-0/.test(screen) && /bg-canvas/.test(screen) && /setAttribute\('inert'/.test(screen) && /createPortal/.test(screen) && /signIn\(email, password\)/.test(screen))
  check('the toast after a refused save says what was typed is still there', /Sign in again: what you typed is still here\./.test(source('src/store/store.ts')))
}

// ── Changing the password ──────────────────────────────────────────────────
{
  workspace()
  calls.length = 0
  let said = ''
  try {
    await session.changePassword('wrong-password', 'new-password-2')
  } catch (e) {
    said = (e as Error).message
  }
  check('changing the password with the wrong current one is refused and changes nothing', said === 'That is not your current password.' && !calls.includes('update'), { said, calls })
  try {
    said = ''
    await session.changePassword('old-password-1', 'short')
  } catch (e) {
    said = (e as Error).message
  }
  check('…a new one under the sign-up minimum is refused before anything is asked', /at least 8 characters/.test(said) && !calls.includes('update'), { said, calls })
  await session.changePassword('old-password-1', 'new-password-2')
  check('…with the right current password the new one is set', calls.includes('update') && passwords['sarah@alderandvine.example'] === 'new-password-2', calls)
  check('Settings, You has the password change and the sign-out of every device', /<SignInSecurity \/>/.test(source('src/screens/counselor/Settings.tsx')) && /Current password/.test(source('src/components/account/SignInSecurity.tsx')))
}

// ── Signing out of every device ────────────────────────────────────────────
{
  workspace()
  calls.length = 0
  await session.signOutEverywhere()
  await tick()
  check('"Sign out of all devices" ends every session, not only this one', calls.includes('signout global'), calls)
  check('…and this tab lets go of everything, with no sign-in screen over it', useStore.getState().account.status === 'signed_out' && !session.useSessionLapse.getState().lapsed)
}

await vite.close()
console.log(failed === 0 ? `\nAll ${count} sign-in checks passed.` : `\n${failed} of ${count} sign-in checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
