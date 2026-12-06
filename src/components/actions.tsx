// The seven things "New" starts, wherever it is pressed: the sidebar's New
// button, the command bar, the phone's round button. Each opens the window its
// own page opens and calls the same handler; nothing new is done here.
// "Import students" is a page of its own, so it goes there.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarPlus, Clock, FileSpreadsheet, MessageSquarePlus, NotebookPen, Upload, UserPlus, type LucideIcon } from 'lucide-react'
import { chooseFiles } from './files/Tray'
import { LogMeetingModal, MeetingFormModal, StudentFormModal } from './forms'
import { WriteMessage } from './messages/WriteMessage'
import { LogTime } from '../screens/counselor/billing/LogTime'

export type NewAction = 'log' | 'schedule' | 'time' | 'student' | 'import' | 'message' | 'upload'

export const NEW_ACTIONS: { key: NewAction; label: string; icon: LucideIcon }[] = [
  { key: 'log', label: 'Log a meeting', icon: NotebookPen },
  { key: 'schedule', label: 'Schedule a meeting', icon: CalendarPlus },
  { key: 'time', label: 'Log time', icon: Clock },
  { key: 'student', label: 'Add student', icon: UserPlus },
  { key: 'import', label: 'Import students', icon: FileSpreadsheet },
  { key: 'message', label: 'Write a message', icon: MessageSquarePlus },
  { key: 'upload', label: 'Upload files', icon: Upload },
]

const EVENT = 'platinum:new'

/** Starts one of them. The window opens over whatever page is showing. */
export function runNew(action: NewAction): void {
  if (action === 'upload') chooseFiles()
  else window.dispatchEvent(new CustomEvent(EVENT, { detail: action }))
}

/** Mounted once in the layout: the windows the actions open. */
export function NewActions() {
  const [open, setOpen] = useState<Exclude<NewAction, 'upload' | 'import'>>()
  const navigate = useNavigate()
  useEffect(() => {
    const on = (e: Event) => {
      const action = (e as CustomEvent<Exclude<NewAction, 'upload'>>).detail
      if (action === 'import') void navigate('/app/students/import')
      else setOpen(action)
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [navigate])
  const close = () => setOpen(undefined)
  if (open === 'log') return <LogMeetingModal onClose={close} />
  if (open === 'schedule') return <MeetingFormModal onClose={close} />
  if (open === 'time') return <LogTime onClose={close} />
  if (open === 'student') return <StudentFormModal onClose={close} />
  if (open === 'message') return <WriteMessage onClose={close} onMade={(c) => void navigate(`/app/messages?c=${encodeURIComponent(c)}`)} />
  return null
}
