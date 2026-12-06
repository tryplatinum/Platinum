// A student's own page when they have a sign-in: /me.
//
// The same screens as the student link, fed another way. The page is asked of
// /api/student with the session's token instead of a link's, and the server
// builds the very same slice of data. There is no counselor navigation here,
// and no route under /me reaches a counselor screen.
//
//   /me           the student home (src/screens/student/StudentView.tsx, shared with the link)
//   /me/essays, /me/essays/:id, /me/files, /me/messages
//                 the same tabs as the link (StudentTabsScreens.tsx)
//   /me/account   the email, change password, sign out, delete my sign-in,
//                 and what counselors can see
//
// Students will mostly use a phone app later; this page is small on purpose,
// and docs/student-api.md describes what it talks to.
//
// No analytics, trackers or third-party scripts run on this page.

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { COUNSELORS_CAN_SEE } from '../../../shared/account'
import { Splash } from '../../components/RequireFirm'
import { StudentColumn } from '../../components/StudentColumn'
import { StudentTabs } from '../../components/student/StudentTabs'
import { PageBoundary } from '../../components/ErrorBoundary'
import { Button, Field, Note, Section, Skeleton, SkeletonRows, cx, useConfirm, usePageTitle, useToast } from '../../components/ui'
import { deleteMySignIn } from '../../services/account'
import { endSessionHere, homeOf, leaveLinkForMyPage, refreshStudentAccount, setPassword, signOut, useSessionLapse } from '../../store/session'
import { browserIdleDeps, startIdleWatch } from '../../services/idle'
import { IdleWarning } from '../../components/IdleWarning'
import type { Student } from '../../types'
import { PASSWORD_HINT, PasswordInput, checkPassword } from '../counselor/SignIn'
import { useStore } from '../../store/store'
import { fromLine } from './StudentView'

function Column({ children }: { children: ReactNode }) {
  return <StudentColumn>{children}</StudentColumn>
}

const TEXT_LINK = 'text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** A counselor turned the sign-in off. Said plainly, with the way out. */
function TurnedOff({ email }: { email: string }) {
  usePageTitle('Sign-in turned off')
  return (
    <Column>
      <div className="flex flex-col gap-4">
        <h1 className="text-title">This sign-in has been turned off</h1>
        <p className="text-body">Your counselor turned it off. A link they sent you still opens your page.</p>
        <p className="text-caption break-all text-muted">Signed in as {email}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button onClick={() => void signOut()}>Sign out</Button>
          {/* Changing the password and deleting the sign-in do not depend on the page being open. */}
          <Link to="/me/account" className={TEXT_LINK}>
            Your account
          </Link>
        </div>
      </div>
    </Column>
  )
}

/** The gate and the frame for /me: a student's sign-in, and their page loaded. */
export function StudentAccountLayout() {
  const account = useStore((s) => s.account)
  const load = useStore((s) => s.load)
  const loadError = useStore((s) => s.loadError)
  const student = useStore((s) => (s.account.status === 'student' && s.mode === 'student_link' ? s.data.students[0] : undefined))
  const firmName = useStore((s) => s.data.firm.name)
  const counselorName = useStore((s) => s.data.firm.counselorName)

  const hasLink = useStore((s) => Boolean(s.linkToken))
  const onAccount = useLocation().pathname.replace(/\/$/, '').endsWith('/account')

  // Arriving from a student link opened in this tab: that link is let go of, and this is the student's own page.
  // (The page is kept current on return to the tab by store/session.ts.)
  useEffect(() => {
    if (hasLink) leaveLinkForMyPage()
  }, [hasLink])
  // Automatic sign-out: seven days with no activity for a student's own sign-in.
  useEffect(() => startIdleWatch(browserIdleDeps({ endSession: endSessionHere, lapsed: () => useSessionLapse.getState().lapsed })), [])

  if (account.status === 'loading') {
    return (
      <Splash>
        <p role="status" className="text-body text-muted">
          Loading your page…
        </p>
      </Splash>
    )
  }
  if (account.status === 'signed_out') return <Navigate to="/signin" replace />
  // A member's home is the workspace; someone with no firm is asked what they came for.
  if (account.status !== 'student') return account.status === 'error' ? <Splash><p className="text-body text-bad">{account.message}</p></Splash> : <Navigate to={homeOf(account)!} replace />
  // The Account page needs only the sign-in, so it opens even when the student's page does not.
  if ((account.off || load === 'error') && onAccount) {
    return (
      <Column>
        <Link to="/me" className={cx(TEXT_LINK, 'self-start')}>
          Back
        </Link>
        <Outlet context={undefined} />
      </Column>
    )
  }
  if (account.off) return <TurnedOff email={account.email} />

  if (load === 'error') {
    return (
      <Column>
        <div className="flex flex-col gap-4">
          <h1 className="text-title">Your page could not be loaded</h1>
          <p className="text-body text-bad">{loadError ?? 'Something went wrong.'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void refreshStudentAccount(true)}>Try again</Button>
            <Button onClick={() => void signOut()}>Sign out</Button>
            <Link to="/me/account" className={TEXT_LINK}>
              Your account
            </Link>
          </div>
        </div>
      </Column>
    )
  }

  return (
    <StudentColumn tabs={load === 'ready' && student ? <StudentTabs /> : undefined}>
      {/* Names the firm and the student. The tab bar at the bottom holds the places; there is no counselor navigation. */}
      <header>
        <p className="text-caption min-w-0 text-muted">{student ? fromLine(firmName, counselorName) : firmName}</p>
      </header>
      <IdleWarning />
      {load === 'ready' && student ? (
        <PageBoundary>
          <Outlet context={student} />
        </PageBoundary>
      ) : (
        <div role="status" aria-label="Loading…" className="flex flex-col gap-8">
          <Skeleton className="h-8 w-2/3" />
          <SkeletonRows rows={4} portrait={false} />
        </div>
      )}
    </StudentColumn>
  )
}

/** The student's own account: the address, a new password, the way out, and deleting the sign-in. */
export function StudentAccount() {
  // Missing when the student's page could not be opened (the sign-in is off, or it failed to load).
  const student = useOutletContext<Student | undefined>()
  const email = useStore((s) => (s.account.status === 'student' ? s.account.email : ''))
  const firmName = useStore((s) => (student ? s.data.firm.name : 'Your firm'))
  const confirm = useConfirm()
  const toast = useToast()
  const [password, setPasswordValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  usePageTitle('Your account')

  const change = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setSaved(false)
    try {
      checkPassword(password)
    } catch (problem) {
      return setError(problem instanceof Error ? problem.message : 'That password is too short.')
    }
    setBusy(true)
    setPassword(password)
      .then(() => {
        setPasswordValue('')
        setSaved(true)
      })
      .catch((problem: unknown) => setError(problem instanceof Error ? problem.message : 'That did not work. Try again.'))
      .finally(() => setBusy(false))
  }

  const remove = async () => {
    const yes = await confirm({
      title: 'Delete my sign-in',
      body: `Your email address and password are removed from Platinum, and you are signed out. This cannot be undone. ${firmName} keeps its record of you: your tasks, meetings and files stay with your counselor, and a link they send you still opens your page.`,
      action: 'Delete my sign-in',
      word: 'DELETE',
      wrongWord: 'Type DELETE to delete your sign-in.',
    })
    if (!yes) return
    try {
      await deleteMySignIn()
      await signOut()
    } catch (problem) {
      toast(problem instanceof Error ? problem.message : 'That did not work. Try again.')
    }
  }

  return (
    <>
      <h1 tabIndex={-1} className="text-title focus:outline-none">
        Your account
      </h1>

      <Section title="Sign-in">
        <p className="text-body break-all">{email}</p>
        <p className="text-caption text-muted">
          {student ? `${student.firstName} at ${firmName}. ` : ''}Your email address and a password are all this account holds.
        </p>
      </Section>

      <Section title="Change password">
        <form className="flex flex-col gap-4" onSubmit={change}>
          {/* For a password manager: which account the new password belongs to. */}
          <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
          <Field label="New password" hint={PASSWORD_HINT}>
            <PasswordInput value={password} onChange={setPasswordValue} autoComplete="new-password" />
          </Field>
          {error && (
            <Note tone="bad" role="alert">
              {error}
            </Note>
          )}
          {saved && <Note role="status">Your password was changed.</Note>}
          <div>
            <Button type="submit" variant="primary" busy={busy}>
              Save password
            </Button>
          </div>
        </form>
      </Section>

      <Section title="What your counselors can see">
        <ul className="text-body list-disc space-y-1 pl-5">
          {COUNSELORS_CAN_SEE.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="text-caption mt-2 text-muted">They cannot see your password. Nothing here tracks you: this page has no analytics and no advertising.</p>
      </Section>

      <Section title="Leave">
        <div className="flex flex-col items-start gap-4">
          <Button onClick={() => void signOut()}>Sign out</Button>
          <p className="text-caption text-muted">Deleting removes your email and password. {firmName} keeps its record of you.</p>
          <Button variant="danger" onClick={() => void remove()}>
            Delete my sign-in
          </Button>
        </div>
      </Section>
    </>
  )
}
