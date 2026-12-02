// The five things "New" starts, wherever it is pressed: the sidebar's New
// button, the command bar, the phone's round button. Each opens the window its
// own page opens and calls the same handler; nothing new is done here.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarPlus, MessageSquarePlus, NotebookPen, Upload, UserPlus, type LucideIcon } from 'lucide-react'
import { chooseFiles } from './files/Tray'
import { LogMeetingModal, MeetingFormModal, StudentFormModal } from './forms'
import { WriteMessage } from './messages/WriteMessage'

export type NewAction = 'log' | 'schedule' | 'student' | 'message' | 'upload'

export const NEW_ACTIONS: { key: NewAction; label: string; icon: LucideIcon }[] = [
  { key: 'log', label: 'Log a meeting', icon: NotebookPen },
  { key: 'schedule', label: 'Schedule a meeting', icon: CalendarPlus },
  { key: 'student', label: 'Add student', icon: UserPlus },
  { key: 'message', label: 'Write a message', icon: MessageSquarePlus },
  { key: 'upload', label: 'Upload files', icon: Upload },
]

const EVENT = 'platinum:new'

/** Starts one of the five. The window opens over whatever page is showing. */
export function runNew(action: NewAction): void {
  if (action === 'upload') chooseFiles()
  else window.dispatchEvent(new CustomEvent(EVENT, { detail: action }))
}

/** Mounted once in the layout: the windows the actions open. */
export function NewActions() {
  const [open, setOpen] = useState<Exclude<NewAction, 'upload'>>()
  const navigate = useNavigate()
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent<Exclude<NewAction, 'upload'>>).detail)
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  const close = () => setOpen(undefined)
  if (open === 'log') return <LogMeetingModal onClose={close} />
  if (open === 'schedule') return <MeetingFormModal onClose={close} />
  if (open === 'student') return <StudentFormModal onClose={close} />
  if (open === 'message') return <WriteMessage onClose={close} onMade={(c) => void navigate(`/app/messages?c=${encodeURIComponent(c)}`)} />
  return null
}
