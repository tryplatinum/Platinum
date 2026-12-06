// What a document is linked to, read from the server's one function
// (server/essays/links.ts) through /api/documents. No link is kept here: every
// screen shows what the server answers. The preview puts its own answers in
// this file's place.

import type { LinkGroup, LinkKind, LinkRelation } from '../../shared/essayWorkspace'
import { callDocuments } from './files'

export interface LinksBackend {
  linksFor(kind: LinkKind, id: string): Promise<LinkGroup[]>
  add(from: { kind: LinkKind; id: string }, to: { kind: LinkKind; id: string }, relation: LinkRelation): Promise<void>
  remove(linkId: string): Promise<void>
}

const server: LinksBackend = {
  linksFor: (kind, id) => callDocuments<LinkGroup[]>('links', { kind, id }),
  add: async (from, to, relation) => void (await callDocuments('link_add', { from, to, relation })),
  remove: async (linkId) => void (await callDocuments('link_remove', { linkId })),
}

let backend: LinksBackend = server
export const linksBackend = (): LinksBackend => backend
export function setLinksBackend(next: LinksBackend): void {
  backend = next
}

/** The links of a document, or none when they cannot be read (before the migration, or offline). Never throws. */
export async function readLinks(kind: LinkKind, id: string): Promise<LinkGroup[]> {
  try {
    return await backend.linksFor(kind, id)
  } catch {
    return []
  }
}
