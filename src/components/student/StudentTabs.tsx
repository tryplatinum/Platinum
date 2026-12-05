// The student's tab bar: Home, Essays, Files, Messages, Account, fixed at the
// bottom of the screen on a phone and under the column on a laptop. The same
// five places under the link (/s) and the sign-in (/me). A count shows new
// comments on Essays and unread messages on Messages, with words for a screen
// reader.

import { FileText, FolderOpen, Home, MessageCircle, UserRound, type LucideIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { NavLink } from 'react-router-dom'
import { studentTabs, type StudentTab } from '../../lib/studentApp'
import { homeCounts } from '../../services/studentHome'
import { useStore } from '../../store/store'
import { cx } from '../ui'

const ICON: Record<StudentTab, LucideIcon> = { home: Home, essays: FileText, files: FolderOpen, messages: MessageCircle, account: UserRound }

/** Where the student's pages are: /s under a link, /me signed in. */
export const useStudentBase = (): '/s' | '/me' => useStore((s) => (s.linkToken ? '/s' : '/me'))
/** The link's token, or undefined when the student is signed in (their session is the credential). */
export const useStudentToken = (): string | undefined => useStore((s) => (s.mode === 'student_link' ? s.linkToken : undefined))
export const useHomeCounts = () => useSyncExternalStore(homeCounts.subscribe, homeCounts.get)

export function StudentTabs() {
  const base = useStudentBase()
  const counts = useHomeCounts()
  return (
    <nav aria-label="Your pages" data-student-tabs className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex h-14 w-full max-w-[584px]">
        {studentTabs(base, counts).map((t) => {
          const Icon = ICON[t.key]
          return (
            <NavLink key={t.key} to={t.to} end={t.end} className={({ isActive }) => cx('text-caption relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5', isActive ? 'text-heading' : 'text-muted hover:text-heading')}>
              {({ isActive }) => (
                <>
                  {isActive && <span aria-hidden className="absolute top-1 h-1.5 w-1.5 rounded-full bg-primary" />}
                  <Icon size={20} strokeWidth={1.75} aria-hidden />
                  <span>
                    {t.label}
                    {t.count ? (
                      <>
                        <span aria-hidden className="nums"> {t.count}</span>
                        <span className="sr-only">, {t.count} new</span>
                      </>
                    ) : null}
                  </span>
                </>
              )}
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
