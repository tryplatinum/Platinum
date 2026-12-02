// Calls /api/dispatch after the undo window, and on app load. The server
// claims rows atomically, so a double trigger still sends each row once.

import { DISPATCH_ENDPOINT } from '../../shared/constants'
import { accessToken } from '../store/session'

async function post(token: string): Promise<Response> {
  return fetch(DISPATCH_ENDPOINT, {
    method: 'POST',
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  })
}

/** Ask the server to send this firm's due queued messages. Quiet on failure. Resolves to how many it sent. */
export async function runDispatch(): Promise<number> {
  try {
    const token = await accessToken()
    if (!token) return 0
    let res = await post(token)
    if (res.status === 401) {
      const fresh = await accessToken(true)
      if (fresh) res = await post(fresh)
    }
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return 0
    // Refresh local outbox after a send so status/error show up.
    const body = (await res.json()) as { ok?: boolean; processed?: number; swept?: number; sent?: number }
    if (body.ok && (body.processed ?? 0) + (body.swept ?? 0) > 0) {
      const { useStore } = await import('../store/store')
      void useStore.getState().reload(true)
    }
    return body.ok ? (body.sent ?? 0) : 0
  } catch {
    // Offline or misconfigured: the next app load retries.
    return 0
  }
}
