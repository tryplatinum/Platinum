// Settings → Connectors: connect, see and disconnect the signed-in counselor's own
// Zoom account. Shown only when the server says Zoom is turned on. No token
// is here, and nothing on this screen creates a meeting.

import { useEffect, useState } from 'react'
import { formatTimestamp } from '../../lib/dates'
import { ZoomFailure, callZoom, loadZoomStatus, startZoomConnect, takeZoomStatus, useZoomStatus } from '../../services/zoom'
import type { ZoomStatus } from '../../../shared/zoom'
import { SettingRow } from '../settings'
import { Button, ErrorLine, Section, StateDot, useConfirm } from '../ui'

const SENTENCE = 'Platinum will create, change and delete meetings on your own Zoom account. It never sends Zoom invitations.'

/** What to say when Zoom sends the person back to Settings. */
export const ZOOM_RETURN: Record<string, string> = {
  connected: 'Zoom is connected.',
  failed: 'Zoom could not be connected. Please try again.',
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
      {error && (
        <div className="mt-4">
          <ErrorLine onRetry={() => void loadZoomStatus(true)}>{error}</ErrorLine>
        </div>
      )}
    </Section>
  )
}
