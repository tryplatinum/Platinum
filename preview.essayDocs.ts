// The preview's essay docs: the same calls the server makes
// (shared/essayDocsApi.ts, behind the write guard), answered by the invented
// Google Docs in this page. Nothing reaches Google or a database.
//
//   &docs=off    essays are kept in Platinum and cannot be moved
//   &docs=move   essays are kept in Platinum; More offers "Move to Google Doc"
//   (default)    every essay is a Google Doc in the sample counselor's Drive
//
// For a script driving the preview: `__essayDocs.other(documentId, text)` has
// the student type a sentence at the start of the doc, and
// `__essayDocs.table(documentId)` puts a table in it.

import { FAKE_DOCS_COUNSELOR, answerFakeDocs, fakeDocs } from './server/google/fakeDocs'
import { DocsError, createEssayDoc, essayDocState, essayDocUrl, readEssayDoc, shareEssayDoc, unshareEssayDoc, writeEssayDoc, type DocConnection } from './shared/essayDocsApi'
import { docFromText, type EssayDocAnswer } from './shared/essayWorkspace'
import { DocFailure } from './src/components/essays/docSync'
import type { EssayDocBackend } from './src/services/essayDoc'

export interface PreviewEssay {
  title: string
  text: string
}

export function previewEssayDocs(mode: 'google' | 'move' | 'off', essayOf: (documentId: string) => Promise<PreviewEssay | undefined>, studentOf: (documentId: string) => { name: string; email: string }): EssayDocBackend {
  const me = { kind: 'member' as const, userId: 'u' }
  const conn: DocConnection = {
    actor: { person: me, connection: me, origin: 'person' },
    token: async () => 'fake-access-token',
    dropToken: () => {},
    fetch: async (url, init) => answerFakeDocs(url, init) ?? new Response('{}', { status: 404 }),
  }
  const docs = new Map<string, string>()
  let n = 0
  const newId = () => `p${(n++).toString(36)}`

  const failure = (error: unknown): never => {
    if (error instanceof DocsError) throw new DocFailure(error.code === 'reconnect' ? 'reconnect' : error.code === 'refused' ? 'refused' : 'busy', error.message)
    throw error
  }

  async function ensure(documentId: string, make: boolean): Promise<string | undefined> {
    const had = docs.get(documentId)
    if (had || !make) return had
    const essay = await essayOf(documentId)
    const made = await createEssayDoc(conn, { title: essay?.title ?? 'Essay', text: essay?.text ?? '' })
    docs.set(documentId, made.documentId)
    return made.documentId
  }

  async function answer(documentId: string, googleId: string, version?: string): Promise<EssayDocAnswer> {
    const state = await essayDocState(conn, googleId)
    const kept = { where: 'google' as const, url: essayDocUrl(googleId), write: true as const }
    if (version && version === state.version) return { kept, version: state.version }
    const read = await readEssayDoc(conn, googleId, newId)
    const other = state.modifiedBy && state.modifiedBy.email !== FAKE_DOCS_COUNSELOR ? (state.modifiedBy.name ?? 'Someone') : undefined
    return { kept, doc: read.doc, threads: read.threads, version: state.version, ...(other ? { changedBy: other } : {}) }
  }

  const hooks = {
    other(documentId: string, text: string) {
      const id = docs.get(documentId)
      const student = studentOf(documentId)
      if (id) fakeDocs.other(id, { emailAddress: student.email, displayName: student.name }, [{ insertText: { location: { index: 1 }, text } }])
    },
    table(documentId: string) {
      const id = docs.get(documentId)
      if (id) fakeDocs.addTable(id, 0)
    },
    busy: (times = 1) => fakeDocs.failNext('429', times),
    text: (documentId: string) => (docs.get(documentId) ? fakeDocs.text(docs.get(documentId)!) : undefined),
  }
  ;(window as unknown as { __essayDocs: typeof hooks }).__essayDocs = hooks

  return {
    async read(documentId, version) {
      try {
        const id = await ensure(documentId, mode === 'google')
        if (!id) return { kept: { where: 'platinum', canMove: mode === 'move' }, doc: docFromText((await essayOf(documentId))?.text ?? '', newId) }
        return await answer(documentId, id, version)
      } catch (error) {
        return failure(error)
      }
    },
    async write(documentId, revision, requests) {
      try {
        const id = docs.get(documentId)
        if (!id) throw new DocFailure('refused', 'This essay is kept in Platinum.')
        const sent = await writeEssayDoc(conn, id, { requests, mode: 'EDIT', revision })
        return { ...(await answer(documentId, id)), moved: !sent.ok }
      } catch (error) {
        return failure(error)
      }
    },
    async make(documentId) {
      try {
        if (mode === 'off') throw new DocFailure('refused', 'Connect Google Drive in Settings to keep an essay as a Google Doc.')
        const id = (await ensure(documentId, true))!
        return await answer(documentId, id)
      } catch (error) {
        return failure(error)
      }
    },
    // The invented Google has nobody writing overnight: there is nothing to find.
    check: async () => ({ checked: docs.size, copied: 0 }),
    async share(documentId, address, share) {
      try {
        const id = docs.get(documentId)
        if (!id) throw new DocFailure('refused', 'This essay is kept in Platinum.')
        if (share) await shareEssayDoc(conn, id, address)
        else await unshareEssayDoc(conn, id, address)
        return { shared: share }
      } catch (error) {
        return failure(error)
      }
    },
  }
}
