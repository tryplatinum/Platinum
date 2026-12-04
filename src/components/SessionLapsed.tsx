// When a member's session ends by itself (it expired, or they signed out of
// every device from somewhere else), the page they were on stays mounted, with
// whatever they had typed, and this covers it completely: nothing of the firm
// shows while no one is signed in. The same person signs in again and carries
// on; anyone else signs out, and the page goes. See whenSessionEnds in
// store/session.ts.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ErrorNote, PasswordInput, useSubmit, LINK_CLASS } from '../screens/counselor/SignIn'
import { signIn, signOut, useSessionLapse } from '../store/session'
import { Logo } from './Logo'
import { Button, Field } from './ui'

export function SessionLapsed() {
  const { lapsed, email } = useSessionLapse()
  const [password, setPassword] = useState('')
  const { busy, error, run } = useSubmit()
  const box = useRef<HTMLDivElement>(null)

  // Focus comes here, and the page underneath cannot be reached by Tab or by a screen reader.
  useEffect(() => {
    if (!lapsed) return
    box.current?.querySelector('input')?.focus()
    // The dialog is put straight under <body>: everything else there is the app, made inert while it shows.
    const rest = [...document.body.children].filter((el) => !el.contains(box.current))
    for (const el of rest) el.setAttribute('inert', '')
    return () => {
      for (const el of rest) el.removeAttribute('inert')
    }
  }, [lapsed])

  if (!lapsed) return null
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-canvas px-5 py-12">
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="session-lapsed-title" className="flex w-full max-w-[440px] flex-col items-center gap-8">
        <Logo width={160} />
        <form
          className="page flex w-full flex-col gap-4 p-6 text-left sm:p-8"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await signIn(email, password)
              setPassword('')
            })
          }}
        >
          <div>
            <h1 id="session-lapsed-title" className="text-title">
              Sign in again
            </h1>
            <p className="text-body mt-1">You were signed out. Sign in as {email} to carry on: what you typed is still here.</p>
          </div>
          <Field label="Password">
            <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? 'One moment…' : 'Sign in'}
          </Button>
          <button type="button" className={`${LINK_CLASS} self-start`} onClick={() => void signOut()}>
            Not you? Sign out
          </button>
        </form>
      </div>
    </div>,
    document.body,
  )
}
