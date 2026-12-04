import type { Meeting } from '../types'

/**
 * Whether a meeting's event is on the Google Calendar: the server answered with an event,
 * saved here with its id or, where the database refused the id, without it.
 */
export const onCalendar = (m: Pick<Meeting, 'googleEventId' | 'googleSync'>): boolean =>
  m.googleSync === 'synced' || m.googleSync === 'linked' || (Boolean(m.googleEventId) && m.googleSync !== 'failed')
