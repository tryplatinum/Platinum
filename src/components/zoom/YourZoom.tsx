// Settings → Connectors: connect, see and disconnect the signed-in counselor's own
// Zoom account. Shown only when the server says Zoom is turned on. No token
// is here, and nothing on this screen creates a meeting. With ZOOM_RECORDINGS
// on, "Fetch my Zoom cloud recordings" asks Zoom for one more permission.

import { useEffect, useState } from 'react'
import { formatTimestamp } from '../../lib/dates'
import { ZoomFailure, callZoom, loadZoomStatus, startZoomConnect, startZoomRecordingsConnect, stopZoomRecordings, takeZoomStatus, useZoomStatus } from '../../services/zoom'
import type { ZoomStatus } from '../../../shared/zoom'
import { SettingRow, Toggle } from '../settings'
import { Button, ErrorLine, Section, StateDot, useConfirm } from '../ui'

const SENTENCE = 'Platinum will create, change and delete meetings on your own Zoom account. It never sends Zoom invitations.'

/** What to say when Zoom sends the person back to Settings. */
export const ZOOM_RETURN: Record<string, string> = {
  connected: 'Zoom is connected.',
  failed: 'Zoom could not be connected. Please try again.',
  no_recordings: 'Zoom is connected, but it did not allow Platinum to read your cloud recordings. Reconnect Zoom to fetch recordings.',
}

const RECORDINGS_WHAT =
  'After a Zoom meeting Platinum made ends, Platinum looks for its audio-only cloud recording for up to 2 days, transcribes it, then deletes the audio. Only for families whose recording consent is on record. Nothing in your Zoom is changed or deleted.'
const RECORDINGS_CAPTION = {
  off: `${RECORDINGS_WHAT} Turning this on asks Zoom for one more permission.`,
  on: `${RECORDINGS_WHAT} Turning it off stops Platinum looking; Zoom keeps the permission until you reconnect or disconnect.`,
  reconnect: 'Zoom no longer allows Platinum to read your recordings. Reconnect Zoom to fetch recordings.',
}

const reasonOf = (error: unknown) => (error instanceof ZoomFailure ? error.message : 'Something went wrong. Please try again.')

export function YourZoom() {
  const status = useZoomStatus()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    void loadZoomStatus(true)
  }, [])
  if (!status?.zoomLinks) return null

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await work()
      setBusy(false)
    } catch (e) {
      setError(reasonOf(e))
      setBusy(false)
    }
  }
  const disconnect = async () => {
    const yes = await confirm({ title: 'Disconnect Zoom', body: 'Disconnect Zoom? Platinum will stop using this account. Meetings already on Zoom stay there.', action: 'Disconnect Zoom' })
    if (!yes) return
    void run(async () => {
      takeZoomStatus(await callZoom<ZoomStatus>('disconnect'))
    })
  }

  const since = status.connectedAt ? `Since ${formatTimestamp(status.connectedAt)}.` : undefined
  const caption = status.reconnect ? 'Zoom ended this connection.' : status.connected ? since : SENTENCE

  return (
    <Section title="Zoom" sub={status.connected || status.reconnect ? SENTENCE : undefined}>
      <div className="motion-fade">
        <SettingRow
          label="Zoom"
          state={status.reconnect ? <StateDot tone="warn">Needs reconnecting</StateDot> : status.connected ? <StateDot tone="good">Connected</StateDot> : <StateDot tone="neutral">Not connected</StateDot>}
          caption={caption}
          tone={status.reconnect ? 'warn' : undefined}
        >
          {status.connected ? (
            <>
              {status.reconnect && (
                <Button variant="primary" busy={busy} onClick={() => void run(() => startZoomConnect())}>
                  Reconnect Zoom
                </Button>
              )}
              <Button variant="text" disabled={busy} onClick={() => void disconnect()}>
                Disconnect
              </Button>
            </>
          ) : (
            <Button variant="primary" busy={busy} onClick={() => void run(() => startZoomConnect())}>
              Connect
            </Button>
          )}
        </SettingRow>
      </div>
      {status.recordingsAvailable && status.connected && !status.reconnect && (
        <div className="motion-fade">
          <SettingRow
            label="Fetch my Zoom cloud recordings"
            caption={RECORDINGS_CAPTION[status.recordings ?? 'off']}
            tone={status.recordings === 'reconnect' ? 'warn' : undefined}
          >
            {status.recordings === 'reconnect' && (
              <Button variant="primary" busy={busy} onClick={() => void run(() => startZoomRecordingsConnect())}>
                Reconnect Zoom
              </Button>
            )}
            <Toggle
              checked={status.recordings === 'on' || status.recordings === 'reconnect'}
              disabled={busy}
              label="Fetch my Zoom cloud recordings"
              onChange={(on) => void run(() => (on ? startZoomRecordingsConnect() : stopZoomRecordings()))}
            />
          </SettingRow>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <ErrorLine onRetry={() => void loadZoomStatus(true)}>{error}</ErrorLine>
        </div>
      )}
    </Section>
  )
}
