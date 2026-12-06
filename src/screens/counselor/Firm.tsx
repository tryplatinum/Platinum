// The owner's page: /app/firm. Who is in the firm, who has been invited, and
// which students have a sign-in: the team and its invitations on the left, the
// students on the right, with one Invite button.
//
// Only owners are shown the link to it, and a counselor who opens the address
// is sent to Today. Neither is the protection: every action here is refused by
// the server and by the database for anyone who is not an owner of this firm.
//
// There is no student-to-counselor assignment in the data, so nothing here is
// counted per counselor.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { removalWords, type FirmMember, type FirmOverview, type NewInvitation, type PendingInvitation, type StudentSignIn } from '../../../shared/account'
import { InvitationLink, SignInActions, SignInPill, signInDetail } from '../../components/account/StudentSignIn'
import { Portrait } from '../../components/Portrait'
import { PageHelp } from '../../components/PageHelp'
import { Button, Columns, ErrorLine, Field, FilterChips, Modal, ModalFooter, Note, PageHeader, Section, SkeletonRows, cx, inputClass, useConfirm, usePageTitle, useToast } from '../../components/ui'
import { formatTimestamp } from '../../lib/dates'
import { AccountFailure, inviteCounselor, leaveFirm, loadFirm, newInvitationLink, removalSummary, removeMember, revokeInvitation, setMemberRole } from '../../services/account'
import { reenter } from '../../store/session'
import { onlyOne } from '../../lib/oneAtATime'
import { useData } from '../../store/store'
import { SigningOut } from './firm/SigningOut'

const ROW = 'flex min-h-16 flex-col gap-2 border-b border-line py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4'
/** A list with nothing in it is still a ruled row, never a loose line. */
/** The same row in the narrower column: its buttons go under the name unless the column itself is wide enough. */
const SIDE_ROW = 'flex min-h-16 flex-col gap-2 border-b border-line py-3 @[440px]:flex-row @[440px]:items-center @[440px]:justify-between @[440px]:gap-4'
const EMPTY_ROW = 'text-caption flex min-h-10 items-center border-b border-line text-muted'
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : 'That did not work. Try again.')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The page was three tabs once. A link to one of them (?tab=invitations) lands on that part. */
const PARTS = ['team', 'invitations', 'students', 'security']

export default function Firm() {
  const firmName = useData().firm.name
  const [firm, setFirm] = useState<FirmOverview>()
  const [error, setError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [params] = useSearchParams()
  usePageTitle('Firm')

  const load = useCallback(
    () =>
      loadFirm()
        .then((found) => {
          setFirm(found)
          setError('')
        })
        .catch((e: unknown) => setError(reasonOf(e))),
    [],
  )
  useEffect(() => void load(), [load])

  const part = params.get('tab')
  const loaded = Boolean(firm)
  useEffect(() => {
    if (loaded && part && PARTS.includes(part)) document.getElementById(`firm-${part}`)?.scrollIntoView()
  }, [loaded, part])

  const counselorInvitations = firm?.invitations.filter((i) => i.kind === 'counselor') ?? []

  return (
    <>
      <PageHeader
        title="Firm"
        above={firmName}
        help={<PageHelp page="firm" />}
        actions={
          <Button variant="primary" disabled={!firm} onClick={() => setInviting(true)}>
            Invite
          </Button>
        }
      />
      {error && !firm ? (
        <ErrorLine onRetry={() => void load()}>{error}</ErrorLine>
      ) : !firm ? (
        <SkeletonRows rows={4} />
      ) : (
        // The people who work here on the left, the students' own sign-ins on the right.
        <Columns
          sideWidth={400}
          main={
            <div className="flex flex-col gap-12">
              <Team members={firm.members} firmName={firmName} reload={load} />
              <Invitations invitations={counselorInvitations} reload={load} inviting={inviting} onInvited={() => setInviting(false)} />
              <SigningOut />
            </div>
          }
          side={<StudentSignIns students={firm.students} onChange={(next) => setFirm((now) => now && { ...now, students: now.students.map((s) => (s.studentId === next.studentId ? next : s)) })} />}
        />
      )}
    </>
  )
}

// ── Team ────────────────────────────────────────────────────────────────────

function Team({ members, firmName, reload }: { members: FirmMember[]; firmName: string; reload: () => Promise<void> }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [busy, setBusy] = useState('')
  /** What the server said when the only owner tried to step down or leave. */
  const [stuck, setStuck] = useState('')
  const owners = members.filter((m) => m.role === 'owner').length

  const act = async (key: string, work: () => Promise<void>) => {
    setBusy(key)
    setStuck('')
    try {
      await work()
    } catch (e) {
      if (e instanceof AccountFailure && e.code === 'last_owner') setStuck(e.message)
      else toast(reasonOf(e))
    } finally {
      setBusy('')
    }
  }

  const makeOwner = (m: FirmMember) =>
    act(m.userId, async () => {
      if (!(await confirm({ title: `Make ${m.name} an owner`, body: `${m.name} will be able to invite and remove counselors, change roles, delete students, and open owner-only files. Only they can undo this, by stepping down themselves.`, action: 'Make owner' }))) return
      await setMemberRole(m.userId, 'owner')
      await reload()
      toast(`${m.name} is now an owner.`)
    })

  const stepDown = (m: FirmMember) =>
    act(m.userId, async () => {
      if (!(await confirm({ title: 'Step down to counselor', body: 'You will no longer be able to open this page, invite or remove counselors, delete students, or open owner-only files. Another owner can make you an owner again.', action: 'Step down' }))) return
      await setMemberRole(m.userId, 'counselor')
      toast('You are now a counselor.')
      // The role is part of the session: look again, and this page closes itself.
      await reenter()
    })

  const leave = (m: FirmMember) =>
    act(m.userId, async () => {
      if (!(await confirm({ title: `Leave ${firmName}`, body: 'You will no longer be able to open this firm. Your Google and Zoom connections are disconnected, your phone is revoked, messages of yours still queued are cancelled, and your assistant conversations are emptied. Your sign-in is not deleted, and what you approved keeps your name.', action: 'Leave firm', word: firmName, wrongWord: `Type the firm’s name, ${firmName}, to leave it.` }))) return
      await leaveFirm()
      await reenter()
    })

  const remove = (m: FirmMember) =>
    act(m.userId, async () => {
      const summary = await removalSummary(m.userId)
      if (!(await confirm({ title: `Remove ${m.name}`, body: `${m.name} will no longer be able to open ${firmName}. ${removalWords(summary)} Their sign-in is not deleted, and what they approved and logged keeps their name.`, action: 'Remove' }))) return
      const done = await removeMember(m.userId)
      await reload()
      toast(`${m.name} was removed.${done.cancelled ? ` ${plural(done.cancelled, 'queued message')} cancelled.` : ''}`)
    })

  return (
    <Section id="firm-team" title="Team" count={members.length} sub={owners === 1 ? 'You are the only owner, so you cannot step down or leave.' : undefined} className="scroll-mt-20">
      {stuck && (
        <Note tone="warn" role="alert" className="mb-3">
          {stuck} Make a counselor an owner first.
        </Note>
      )}
      <ul>
        {members.map((m) => (
          <li key={m.userId} className={ROW}>
            <div className="flex min-w-0 items-center gap-3">
              <Portrait name={m.name} id={m.userId} size={40} />
              <div className="min-w-0">
                <p className="text-row">
                  {m.name}
                  {m.you && <span className="text-caption ml-2 text-muted">You</span>}
                </p>
                <p className="text-caption break-all text-muted">
                  {m.role === 'owner' ? 'Owner' : 'Counselor'} · {m.email}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {m.you ? (
                <>
                  <Button busy={busy === m.userId} onClick={() => void stepDown(m)}>
                    Step down
                  </Button>
                  <Button variant="danger" disabled={busy === m.userId} onClick={() => void leave(m)}>
                    Leave firm
                  </Button>
                </>
              ) : m.role === 'counselor' ? (
                <>
                  <Button busy={busy === m.userId} aria-label={`Make ${m.name} an owner`} onClick={() => void makeOwner(m)}>
                    Make owner
                  </Button>
                  <Button variant="danger" disabled={busy === m.userId} aria-label={`Remove ${m.name}`} onClick={() => void remove(m)}>
                    Remove
                  </Button>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// ── Invitations ─────────────────────────────────────────────────────────────

function Invitations({ invitations, reload, inviting, onInvited }: { invitations: PendingInvitation[]; reload: () => Promise<void>; /** The page's Invite button was pressed: the form is open. */ inviting: boolean; onInvited: () => void }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  /** Shown once, right after it is made. */
  const [fresh, setFresh] = useState<NewInvitation>()
  /** The invitation an address already has waiting, when the owner asked for a second. */
  const [waiting, setWaiting] = useState<PendingInvitation>()

  // Enter pressed twice makes one invitation; the database also keeps one waiting invitation an address.
  const [guard] = useState(onlyOne)
  const invite = (e: FormEvent) => {
    e.preventDefault()
    const address = email.trim().toLowerCase()
    void guard(() => sendInvite(address))
  }
  const sendInvite = (address: string) => {
    setBusy('new')
    setError('')
    setWaiting(undefined)
    return inviteCounselor(address)
      .then(async (made) => {
        setFresh(made)
        setEmail('')
        onInvited()
        await reload()
      })
      .catch((problem: unknown) => {
        if (problem instanceof AccountFailure && problem.code === 'pending_exists') setWaiting(invitations.find((i) => i.email === address) ?? { id: '', kind: 'counselor', email: address, createdAt: '', expiresAt: '', expired: false })
        else setError(problem instanceof AccountFailure && problem.code === 'invalid' ? 'That does not look like an email address.' : reasonOf(problem))
      })
      .finally(() => setBusy(''))
  }

  const renew = (i: PendingInvitation) => {
    setBusy(i.id)
    setWaiting(undefined)
    newInvitationLink(i.id)
      .then(async (made) => {
        setFresh(made)
        await reload()
      })
      .catch((e: unknown) => toast(reasonOf(e)))
      .finally(() => setBusy(''))
  }

  const revoke = async (i: PendingInvitation) => {
    if (!(await confirm({ title: 'Revoke the invitation', body: `The link sent to ${i.email} stops working. You can invite them again later.`, action: 'Revoke' }))) return
    setBusy(i.id)
    try {
      await revokeInvitation(i.id)
      await reload()
      toast('Invitation revoked.')
    } catch (e) {
      toast(reasonOf(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <Section id="firm-invitations" title="Invitations" count={invitations.length || undefined} className="scroll-mt-20">
      {invitations.length === 0 ? (
        <p className={EMPTY_ROW}>None waiting.</p>
      ) : (
        <ul>
          {invitations.map((i) => (
            <li key={i.id} className={ROW}>
              <div className="min-w-0">
                <p className="text-row break-all">{i.email}</p>
                <p className={cx('text-caption', i.expired ? 'text-warn' : 'text-muted')}>
                  {i.expired ? 'Expired' : 'Expires'} {formatTimestamp(i.expiresAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-3">
                <Button busy={busy === i.id} aria-label={`New link for ${i.email}`} onClick={() => renew(i)}>
                  New link
                </Button>
                <Button variant="danger" disabled={busy === i.id} aria-label={`Revoke the invitation for ${i.email}`} onClick={() => void revoke(i)}>
                  Revoke
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {inviting && (
        <Modal title="Invite a counselor" typed={Boolean(email)} onClose={onInvited}>
          <form className="flex flex-col gap-4" onSubmit={invite}>
            <Field label="Work email" hint="You get a link to send yourself.">
              <input data-autofocus className={inputClass} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="name@yourfirm.com" />
            </Field>
            {error && (
              <Note tone="bad" role="alert">
                {error}
              </Note>
            )}
            {waiting && (
              <Note tone="warn" role="alert" className="flex flex-wrap items-center justify-between gap-3">
                <span>{waiting.email} already has an invitation. A new link replaces it.</span>
                {waiting.id && (
                  <Button
                    busy={busy === waiting.id}
                    onClick={() => {
                      onInvited()
                      renew(waiting)
                    }}
                  >
                    New link
                  </Button>
                )}
              </Note>
            )}
            <ModalFooter className="mt-2">
              <Button onClick={onInvited}>Cancel</Button>
              <Button type="submit" variant="primary" busy={busy === 'new'}>
                Make invitation link
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {fresh && (
        <Modal title="Invitation link" typed onClose={() => setFresh(undefined)}>
          <InvitationLink made={fresh} />
          <ModalFooter>
            <Button variant="primary" onClick={() => setFresh(undefined)}>
              Done
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </Section>
  )
}

// ── Student sign-ins ────────────────────────────────────────────────────────

type Filter = 'all' | StudentSignIn['state']

function StudentSignIns({ students, onChange }: { students: StudentSignIn[]; onChange: (next: StudentSignIn) => void }) {
  const [filter, setFilter] = useState<Filter>('all')
  const count = (state: StudentSignIn['state']) => students.filter((s) => s.state === state).length
  const shown = useMemo(() => (filter === 'all' ? students : students.filter((s) => s.state === filter)), [students, filter])
  return (
    <Section id="firm-students" title="Student sign-ins" className="@container scroll-mt-20">
      <div className="mb-3">
        <FilterChips<Filter>
          label="Filter by sign-in"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: students.length },
            { value: 'none', label: 'No sign-in', count: count('none') },
            { value: 'invited', label: 'Invited', count: count('invited') },
            { value: 'on', label: 'On', count: count('on') },
            { value: 'off', label: 'Turned off', count: count('off') },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className={EMPTY_ROW}>{students.length === 0 ? 'No students yet. Each student you add shows here, to invite to their own page.' : 'No student matches.'}</p>
      ) : (
        <ul>
          {shown.map((s) => (
            <li key={s.studentId} className={SIDE_ROW}>
              <div className="flex min-w-0 items-center gap-3">
                <Portrait name={s.name} id={s.studentId} size={28} />
                <div className="min-w-0">
                  <p className="text-row flex flex-wrap items-center gap-x-3">
                    {s.name}
                    <SignInPill signIn={s} />
                  </p>
                  {signInDetail(s) && <p className="text-caption break-all text-muted">{signInDetail(s)}</p>}
                </div>
              </div>
              <SignInActions signIn={s} firstName={s.name.split(' ')[0]} onChange={onChange} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
