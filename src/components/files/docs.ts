// What the documents read model (lib/docEntries.ts) needs that is not in the
// store: each student's stories and how many essays use each one, what only
// the server knows about each essay (its count, its plan), the invoices this
// member may read in Billing, and who is signed in. Read once per student
// when that student's documents are first shown, and again when asked
// (`reloadDocExtras`), never per row.
//
// Nothing here is saved: stories and essay facts are the server's, read
// through their own services (services/stories.ts, essayLinks.ts,
// essayFacts.ts). Invoices are the billing service's, which already hides
// them from a member who may not read money.

import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { EssayServerFacts } from '../../../shared/essayWorkspace'
import { docsMigrated, type DocExtras, type InvoiceLite, type StoryLite } from '../../lib/docEntries'
import { useBilling } from '../../services/billing'
import { readEssayFacts } from '../../services/essayFacts'
import { readLinks } from '../../services/essayLinks'
import { readStories } from '../../services/stories'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'

interface StudentExtras {
  stories: StoryLite[]
  /** Essays that use each story, by story id. */
  uses: Record<ID, number>
  facts: EssayServerFacts[]
}

interface DocCache {
  byStudent: Record<ID, StudentExtras>
  /** Students being read now, so two screens never read the same one twice at once. */
  reading: Record<ID, true>
}

const useDocCache = create<DocCache>()(() => ({ byStudent: {}, reading: {} }))

/** Reads one student's stories, their uses and the essay facts. Never throws: what cannot be read is left out. */
async function readStudent(studentId: ID): Promise<void> {
  if (useDocCache.getState().reading[studentId]) return
  useDocCache.setState((s) => ({ reading: { ...s.reading, [studentId]: true } }))
  try {
    const [stories, facts] = await Promise.all([readStories(studentId), readEssayFacts(studentId).catch(() => [] as EssayServerFacts[])])
    const kept = stories.filter((s) => s.status === 'kept')
    // How many essays use each kept story: the same reading the Essays tab's Stories view makes.
    const uses = await Promise.all(
      kept.map(async (s) => {
        const groups = await readLinks('story', s.id).catch(() => [])
        return [s.id, (groups.find((g) => g.name === 'Used in')?.items ?? []).filter((t) => t.kind === 'essay').length] as const
      }),
    )
    const lite: StoryLite[] = stories.map((s) => ({ id: s.id, studentId: s.studentId, title: s.title, source: s.source, status: s.status, studentCanSee: s.studentCanSee, createdAt: s.createdAt, updatedAt: s.updatedAt }))
    useDocCache.setState((s) => ({ byStudent: { ...s.byStudent, [studentId]: { stories: lite, uses: Object.fromEntries(uses), facts } } }))
  } finally {
    useDocCache.setState((s) => {
      const reading = { ...s.reading }
      delete reading[studentId]
      return { reading }
    })
  }
}

/** Reads a student's extras again: after a story was added, renamed, shared or removed here. */
export const reloadDocExtras = (studentId: ID): Promise<void> => readStudent(studentId)

/** A story as it now stands, taken into the cache at once (after rename or share), before the next read. */
export function patchStory(studentId: ID, storyId: ID, patch: Partial<StoryLite> | 'gone'): void {
  useDocCache.setState((s) => {
    const had = s.byStudent[studentId]
    if (!had) return s
    const stories = patch === 'gone' ? had.stories.filter((x) => x.id !== storyId) : had.stories.map((x) => (x.id === storyId ? { ...x, ...patch } : x))
    return { byStudent: { ...s.byStudent, [studentId]: { ...had, stories } } }
  })
}

/** The invoices Billing lets this member read, without their amounts. Absent while billing is off or money is not theirs to see. */
function invoicesOf(overview: ReturnType<typeof useBilling.getState>['overview']): InvoiceLite[] | undefined {
  if (!overview?.invoices) return undefined
  return overview.invoices.map((i) => ({
    id: i.id,
    studentId: i.studentId,
    ...(i.number ? { number: i.number } : {}),
    about: i.about,
    status: i.status,
    ...(i.issuedOn ? { issuedOn: i.issuedOn } : {}),
    ...(i.dueOn ? { dueOn: i.dueOn } : {}),
    ...(i.payments.length ? { paidOn: [...i.payments].map((p) => p.paidOn).sort().at(-1) } : {}),
    updatedAt: i.updatedAt,
  }))
}

/**
 * Everything the read model needs beside the store, for these students. Each
 * student is read when first asked for, and again when their number of essays
 * changes (an essay made or removed elsewhere). The essays themselves are in
 * the store, so a new one is listed at once; only its count waits for the read.
 */
export function useDocExtras(studentIds: readonly ID[]): DocExtras {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const firm = useStore((s) => s.mode === 'firm' && s.account.status === 'ready')
  const byStudent = useDocCache((s) => s.byStudent)
  const overview = useBilling((s) => s.overview)
  const key = studentIds.join(',')
  const essayCounts = studentIds.map((id) => data.documents.filter((d) => d.kind === 'essay' && d.studentId === id).length).join(',')

  useEffect(() => {
    if (!firm) return
    for (const id of key ? key.split(',') : []) {
      const had = useDocCache.getState().byStudent[id]
      const essays = useStore.getState().data.documents.filter((d) => d.kind === 'essay' && d.studentId === id).length
      if (!had || had.facts.length !== essays) void readStudent(id)
    }
  }, [key, essayCounts, firm])

  // Billing is read once for the firm; the service keeps it.
  useEffect(() => {
    if (firm) void useBilling.getState().load()
  }, [firm])

  const migrated = docsMigrated(data.documentTypes)
  return useMemo((): DocExtras => {
    const stories: Record<ID, StoryLite[]> = {}
    const storyUses: Record<ID, number> = {}
    const essayFacts: Record<ID, EssayServerFacts[]> = {}
    for (const id of key ? key.split(',') : []) {
      const had = byStudent[id]
      if (!had) continue
      stories[id] = had.stories
      essayFacts[id] = had.facts
      Object.assign(storyUses, had.uses)
    }
    const invoices = invoicesOf(overview)
    return {
      stories,
      storyUses,
      essayFacts,
      ...(invoices ? { invoices } : {}),
      ...(data.firm.members ? { members: data.firm.members } : {}),
      ...(me ? { me } : {}),
      owner,
      migrated,
    }
  }, [key, byStudent, overview, data.firm.members, me, owner, migrated])
}
