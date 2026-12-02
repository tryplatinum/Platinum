// Settings, Google: which Google account is
// connected, Connect, Disconnect, and what the app can do with it. The
// connection is the signed-in person's own, not the firm's. Shown only when
// the server has Google settings.

import { useLastCalendarRead } from '../../lib/calendarSync'
import { formatTimestamp } from '../../lib/dates'
import { useEffect, useState } from 'react'
import { GoogleFailure, callGoogle, loadGoogleStatus, startGoogleConnect, takeGoogleStatus, useGoogleStatus } from '../../services/google'
import type { GoogleStatus } from '../../../shared/google'
import { SettingRow } from '../settings'
import { Button, ErrorLine, Section, StateDot, useConfirm } from '../ui'

const reasonOf = (error: unknown) => (error instanceof GoogleFailure ? error.message : 'Something went wrong. Please try again.')

export function GoogleAccount() {
  const status = useGoogleStatus()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const lastRead = useLastCalendarRead()
  // Settings shows the connection as it is now, not as it was when the app loaded.
  useEffect(() => {
    void loadGoogleStatus(true)
  }, [])
  // Said once, as a caption: the server has no Google settings.
  if (!status?.available)
    return (
      <Section title="Google">
        <p className="text-caption text-muted">{status ? 'Google is not set up on this server.' : ''}</p>
      </Section>
    )

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await work()
    } catch (e) {
      setError(reasonOf(e))
      setBusy(false)
    }
  }
  // Reconnecting asks again for everything this connection had, so sending from Gmail is not lost.
  const connect = () => run(() => startGoogleConnect({ gmail: status.gmail }))
  const turnOnGmail = () => run(() => startGoogleConnect({ gmail: true }))
  // Asked for on its own, like Gmail: never part of the first Drive consent.
  const turnOnCalendar = () => run(() => startGoogleConnect({ calendar: true }))
  // The third add-on, asked for on its own like the other two, and only once sending from Gmail is on.
  const turnOnReplies = () => run(() => startGoogleConnect({ replies: true }))
  const turnOffReplies = async () => {
    const yes = await confirm({ title: 'Stop showing replies', body: 'Platinum stops reading your email conversations. Replies already shown here stay in their threads.', action: 'Stop showing replies' })
    if (!yes) return
    void run(async () => {
      takeGoogleStatus(await callGoogle<GoogleStatus>('replies_off'))
      setBusy(false)
    })
  }
  const turnOffCalendar = async () => {
    const yes = await confirm({ title: 'Turn off Google Calendar', body: 'Platinum stops reading and writing your calendar. Your meetings here are not touched, and events already on your calendar stay there.', action: 'Turn off' })
    if (!yes) return
    void run(async () => {
      takeGoogleStatus(await callGoogle<GoogleStatus>('calendar_off'))
      setBusy(false)
    })
  }
  const disconnect = async () => {
    const yes = await confirm({ title: 'Disconnect Google', body: 'Disconnect Google? Files already imported stay. Linked Drive folders stop syncing until you connect again.', action: 'Disconnect Google' })
    if (!yes) return
    void run(async () => {
      takeGoogleStatus(await callGoogle<GoogleStatus>('disconnect'))
      setBusy(false)
    })
  }

  const on = status.connected && !status.reconnect
  const driveCaption = status.connected && status.reconnect ? 'Google ended this connection. Reconnect to use it again.' : status.connected && status.driveReconnect ? 'Reconnect Drive. Imported files are not affected.' : 'Opens only files you pick. Never changes them.'

  return (
    <Section title="Google" count={status.connected ? <span className="break-all">{status.address}</span> : undefined}>
      <div className="motion-fade border-t border-line">
        <SettingRow
          label="Drive"
          state={!status.connected ? <StateDot tone="neutral">Not connected</StateDot> : status.reconnect || status.driveReconnect ? <StateDot tone="warn">Needs reconnecting</StateDot> : <StateDot tone="good">Connected</StateDot>}
          caption={driveCaption}
          tone={status.connected && (status.reconnect || status.driveReconnect) ? 'warn' : undefined}
        >
          {status.connected && status.driveReconnect && !status.reconnect && (
            <Button variant="primary" busy={busy} onClick={() => void connect()}>
              Reconnect
            </Button>
          )}
          {status.connected && status.reconnect && (
            <Button variant="primary" disabled={busy} onClick={() => void connect()}>
              Reconnect
            </Button>
          )}
          {status.connected ? (
            <Button variant="text" disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </Button>
          ) : (
            <Button variant="primary" busy={busy} onClick={() => void connect()}>
              Connect
            </Button>
          )}
        </SettingRow>
        {on && (
          <SettingRow label="Gmail" state={<StateDot tone={status.gmail ? 'good' : 'neutral'}>{status.gmail ? 'On' : 'Off'}</StateDot>} caption={status.replies ? 'Sends mail you approve. Reads only replies to it.' : 'Sends mail you approve. Cannot read your inbox.'}>
            {!status.gmail && (
              <Button busy={busy} aria-label="Turn on sending from Gmail" onClick={() => void turnOnGmail()}>
                Turn on
              </Button>
            )}
          </SettingRow>
        )}
        {on && (
          <SettingRow
            label="Calendar"
            state={
              <span title={status.calendar ? (lastRead ? `Last read ${formatTimestamp(lastRead)}` : 'Read when you open Today or the Meetings calendar') : undefined}>
                <StateDot tone={status.calendar ? 'good' : 'neutral'}>{status.calendar ? 'On' : 'Off'}</StateDot>
              </span>
            }
            caption="Shows your calendar. Adds meetings you schedule."
          >
            {status.calendar ? (
              <Button busy={busy} aria-label="Turn off Google Calendar" onClick={() => void turnOffCalendar()}>
                Turn off
              </Button>
            ) : (
              <Button busy={busy} aria-label="Turn on Google Calendar" onClick={() => void turnOnCalendar()}>
                Turn on
              </Button>
            )}
          </SettingRow>
        )}
        {/* Only where the server allows it, and only once email is sent from this account. */}
        {on && status.repliesAvailable && status.gmail && (
          <SettingRow
            label="Replies"
            state={<StateDot tone={status.replies ? 'good' : 'neutral'}>{status.replies ? 'On' : 'Off'}</StateDot>}
            caption={status.replies ? (status.repliesCheckedAt ? `Last checked ${formatTimestamp(status.repliesCheckedAt)}.` : 'Not checked yet.') : 'Google asks to view your email. Platinum opens only conversations it started.'}
          >
            {status.replies ? (
              <Button busy={busy} onClick={() => void turnOffReplies()}>
                Stop showing replies
              </Button>
            ) : (
              <Button busy={busy} onClick={() => void turnOnReplies()}>
                Show replies
              </Button>
            )}
          </SettingRow>
        )}
      </div>
      {error && (
        <div className="mt-4">
          <ErrorLine onRetry={() => void loadGoogleStatus(true)}>{error}</ErrorLine>
        </div>
      )}
    </Section>
  )
}

/** What to say when Google sends the person back to the app. */
export const GOOGLE_RETURN: Record<string, string> = {
  connected: 'Google is connected.',
  gmail_on: 'Sending from Gmail is turned on.',
  calendar_on: 'Google Calendar is turned on.',
  replies_on: 'Showing replies is turned on.',
  declined: 'Google was not connected: the request was cancelled at Google.',
  unchanged: 'Nothing was changed. Drive access has to stay ticked on Google’s screen.',
  failed: 'Google could not be connected. Please try again.',
}
