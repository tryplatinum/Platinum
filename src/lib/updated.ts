// A tab left open across a deploy. The page it loaded names script files that
// the new deploy no longer serves, so a part of the app loaded later (a dynamic
// import, a lazy page) cannot be fetched. Nothing is wrong with what the person
// did; the page needs loading again. This file says so in one sentence, and
// tells that failure apart from every other.

export const UPDATED_MESSAGE = 'Platinum was updated. Reload to continue.'

/** A part of the app could not be fetched because this page is older than the deploy. */
export class AppUpdated extends Error {
  constructor() {
    super(UPDATED_MESSAGE)
    this.name = 'AppUpdated'
  }
}

/**
 * What each browser says when a dynamic import cannot be fetched:
 * Chrome "Failed to fetch dynamically imported module: …", Firefox "error
 * loading dynamically imported module: …", Safari "Importing a module script
 * failed.", Vite's own "Unable to preload CSS for …" for a chunk's styles, and
 * the refusal of a page served where a script was asked for.
 */
const STALE = [/failed to fetch dynamically imported module/i, /error loading dynamically imported module/i, /importing a module script failed/i, /unable to preload css/i, /is not a valid javascript mime type/i]

/** True for the failure above, and for an `AppUpdated` made from one. Any other error is not this. */
export function isStaleChunk(error: unknown): boolean {
  if (error instanceof AppUpdated) return true
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return STALE.some((pattern) => pattern.test(message))
}

/** Awaits a dynamic import. A part that is gone becomes `AppUpdated`; every other failure is passed on as it was. */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    throw isStaleChunk(error) ? new AppUpdated() : error
  }
}

export const reloadPage = (): void => window.location.reload()
