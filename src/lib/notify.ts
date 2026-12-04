// Lets code outside React (the store, the session) show a toast. ToastProvider
// in components/ui.tsx listens; screens keep using useToast().

export type Notice =
  | { kind: 'text'; message: string }
  | { kind: 'queue'; messageId: string; sendAfter: string; /** The other messages queued by the same press. One notice and one Undo cover them all. */ also?: string[] }
  | { kind: 'skip_undo'; skipId: string; message: string }
  | { kind: 'retry'; message: string; retry: () => void }
  | { kind: 'undo'; message: string; undo: () => void }

type Listener = (notice: Notice) => void

const listeners = new Set<Listener>()

export function notify(message: string): void {
  listeners.forEach((listener) => listener({ kind: 'text', message }))
}

/** An undo toast for a message the database just queued, or for all the messages one press queued. */
export function notifyQueued(messageId: string, sendAfter: string, also?: string[]): void {
  listeners.forEach((listener) => listener({ kind: 'queue', messageId, sendAfter, ...(also && also.length > 0 ? { also } : {}) }))
}

/** Toast with an Undo skip link after a reminder is skipped. */
export function notifySkipUndo(skipId: string, message: string): void {
  listeners.forEach((listener) => listener({ kind: 'skip_undo', skipId, message }))
}

/** A save that failed: what did not happen, with "Try again". It stays until it is pressed or closed. */
export function notifyRetry(message: string, retry: () => void): void {
  listeners.forEach((listener) => listener({ kind: 'retry', message, retry }))
}

/** Something was removed and can be put back: what went, with "Undo" for ten seconds. */
export function notifyUndo(message: string, undo: () => void): void {
  listeners.forEach((listener) => listener({ kind: 'undo', message, undo }))
}

export function onNotify(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
