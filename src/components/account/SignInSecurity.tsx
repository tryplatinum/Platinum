// Settings, You: the signed-in person's own password, and signing out of every
// device. Both act on the person, not the firm, so any member has them.

import { useState } from 'react'
import { ErrorNote, PASSWORD_HINT, PasswordInput, useSubmit } from '../../screens/counselor/SignIn'
import { changePassword, signOutEverywhere } from '../../store/session'
import { SettingRow } from '../settings'
import { Button, Field, Section, useConfirm, useToast } from '../ui'

export function SignInSecurity() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const change = useSubmit()
  const everywhere = useSubmit()
  const toast = useToast()
  const confirm = useConfirm()
  const close = () => {
    setOpen(false)
    setCurrent('')
    setNext('')
    change.clear()
  }

  return (
    <Section title="Signing in" className="mt-10">
      <SettingRow label="Password" caption={open ? undefined : 'Asks for the one you have now first.'}>
        {!open && <Button onClick={() => setOpen(true)}>Change password</Button>}
      </SettingRow>
      {open && (
        <form
          className="flex flex-col gap-4 pb-6"
          onSubmit={(e) => {
            e.preventDefault()
            void change.run(async () => {
              await changePassword(current, next)
              close()
              toast('Your password was changed.')
            })
          }}
        >
          <Field label="Current password">
            <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" />
          </Field>
          <Field label="New password" hint={PASSWORD_HINT}>
            <PasswordInput value={next} onChange={setNext} autoComplete="new-password" />
          </Field>
          <ErrorNote>{change.error}</ErrorNote>
          <div className="flex flex-wrap gap-2">
            <Button onClick={close}>Cancel</Button>
            <Button type="submit" variant="primary" busy={change.busy}>
              {change.busy ? 'Saving…' : 'Save password'}
            </Button>
          </div>
        </form>
      )}
      <SettingRow label="Every device" caption="Signs you out here and on every other phone and computer. Each asks for your password again.">
        <Button
          busy={everywhere.busy}
          onClick={() =>
            void everywhere.run(async () => {
              const yes = await confirm({ title: 'Sign out of all devices', body: 'You will be signed out here and everywhere else you use Platinum. Anything not saved on another device is lost there.', action: 'Sign out everywhere' })
              if (yes) await signOutEverywhere()
            })
          }
        >
          Sign out of all devices
        </Button>
      </SettingRow>
      <ErrorNote>{everywhere.error}</ErrorNote>
    </Section>
  )
}
