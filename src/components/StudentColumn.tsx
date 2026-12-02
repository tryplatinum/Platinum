// The student's own page: one column, 560px, as a Page on the desk. On a phone
// the Page fills the window. `bar` is a caption row above it on the desk (the
// counselor's preview of this page).

import type { ReactNode } from 'react'

export function StudentColumn({ children, bar }: { children: ReactNode; bar?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[584px] flex-col bg-canvas sm:px-3 sm:py-3">
      {bar}
      <main className="page flex w-full flex-1 flex-col gap-8 px-5 pb-16 pt-6 max-sm:rounded-none max-sm:shadow-none sm:px-8 sm:pt-8">{children}</main>
    </div>
  )
}
