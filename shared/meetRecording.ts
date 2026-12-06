// Google Meet recordings (MEET_RECORDINGS): where a meeting's Meet recording
// is and how its audio gets into Platinum. Pure, for the meeting view and
// scripts/test-uploads.ts.
//
// Nothing is fetched from Drive. A Meet recording is a video file (MP4) of
// hundreds of MB an hour, far over Groq's 24 MB a request, and the server has
// no ffmpeg to take its sound out (docs/transcripts/PLAN.md, decision 3). So
// the counselor downloads it from Drive and adds it with "Add a recording or
// transcript", which takes the sound out in the browser and uploads only
// 16 kHz WAV parts. No Google scope is asked for.

import { isMeetLink } from './calendar.js'
import { meetingWindow } from './recorder.js'

export interface MeetRecordingMeeting {
  date: string
  time: string
  durationMin: number
  videoLink?: string
  videoProvider?: string
}

/** The meeting is held on Google Meet: Platinum made its Meet link, or its link is a Meet link. */
export const heldOnMeet = (m: Pick<MeetRecordingMeeting, 'videoLink' | 'videoProvider'>): boolean => m.videoProvider === 'google_meet' || isMeetLink(m.videoLink)

/**
 * Where the meeting stands for its Meet recording:
 *   none    not a Meet meeting, the switch is off, or it has not started
 *   during  started, not ended: the recording is saved only after it ends
 *   after   ended: the recording may be in the organizer's Drive
 */
export type MeetRecordingStage = 'none' | 'during' | 'after'

export function meetRecordingStage(m: MeetRecordingMeeting, now: number, on: boolean): MeetRecordingStage {
  if (!on || !heldOnMeet(m)) return 'none'
  const span = meetingWindow(m)
  if (!span || now < span.start) return 'none'
  return now < span.end ? 'during' : 'after'
}

/** The row's one line on the meeting view. */
export const MEET_RECORDING_LINE: Record<Exclude<MeetRecordingStage, 'none'>, string> = {
  during: 'If this meeting is recorded in Meet, Google saves the recording to the organizer’s Drive after it ends. Platinum does not fetch it.',
  after: 'If this meeting was recorded in Meet, the recording is in the organizer’s Google Drive. Platinum does not fetch it; download it and add it here.',
}

/** The steps in "Get the Meet recording", in order. */
export const MEET_RECORDING_STEPS: readonly string[] = [
  'Find it in Google Drive. Meet saves the recording to the Drive of the meeting’s organizer, in the Google Meet folder, in a folder for this meeting (older recordings: Legacy Meet Recordings). Google also emails a link to whoever started the recording. It can take a while after the meeting ends to appear.',
  'If someone else organized the meeting, ask them to share the recording with you.',
  'Open the recording in Drive and choose Download. It is a video file (MP4).',
  'Come back here and choose Add the recording. Platinum takes the sound out of the video in this browser and uploads only the audio. The video never leaves your computer, and the audio is deleted once its transcript is saved.',
]

/** What to do when the video is too large or this is a phone. */
export const MEET_RECORDING_LARGE =
  'Up to 1 GB and 2 hours, from a computer. For a larger file, open it in QuickTime Player and choose File › Export As › Audio Only, then add that file.'

/** Who can record in Meet at all, said once under the steps. */
export const MEET_RECORDING_PLAN = 'Recording in Meet needs a Google Workspace plan that allows it, started from a computer during the meeting.'

/** Google Drive, opened in a new tab. A plain link: no Google API is called. */
export const MEET_DRIVE_URL = 'https://drive.google.com/drive/my-drive'
