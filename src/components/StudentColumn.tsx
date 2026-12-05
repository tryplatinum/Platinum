// The student's own page: one column, 560px, as a Page on the desk. On a phone
// the Page fills the window. `bar` is a caption row above it on the desk (the
// counselor's preview of this page). `tabs` is the student's tab bar, fixed at
// the bottom; the column leaves room for it.

import type { ReactNode } from 'react'
import { cx } from './ui'

export function StudentColumn({ children, bar, tabs }: { children: ReactNode; bar?: ReactNode; tabs?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[584px] flex-col bg-canvas sm:px-3 sm:py-3">
      {bar}
      <main className={cx('page flex w-full flex-1 flex-col gap-8 px-5 pt-6 max-sm:rounded-none max-sm:shadow-none sm:px-8 sm:pt-8', tabs ? 'pb-[calc(88px+env(safe-area-inset-bottom))]' : 'pb-16')}>{children}</main>
      {tabs}
    </div>
  )
}
