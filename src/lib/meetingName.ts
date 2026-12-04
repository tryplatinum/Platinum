// What a meeting is called on screen and in a message.
//
// A meeting logged without saying what it was about is stored with the title
// "Meeting". Said back, that reads as a fault ("your recap from “Meeting” is
// ready"), so an untitled meeting is named by its date: "Meeting on Dec 3".
// The stored row is not changed.

import type { Meeting } from '../types.js'
import { formatDate } from './dates.js'

/** True when nobody said what the meeting was about. */
export const untitled = (m: Pick<Meeting, 'title'>): boolean => {
  const title = (m.title ?? '').trim()
  return title === '' || title === 'Meeting'
}

/** The meeting's own title, or "Meeting on Dec 3" for one with none. */
export const meetingName = (m: Pick<Meeting, 'title' | 'date'>): string => (untitled(m) ? `Meeting on ${formatDate(m.date)}` : m.title.trim())
