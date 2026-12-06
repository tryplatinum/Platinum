// One essay open in the editor: its versions and comments, the text being
// typed, when it is saved, and what happens when someone else saved first.
// No React here, so the checks drive it with a fake clock and an in-memory
// backend (scripts/test-essay-core.ts); the page subscribes to it.
//
// The rules:
//   * a version is saved after 3 s without typing, at most once a minute
//     while typing (components/essays/autosave.ts), and when the page is left;
//   * a save names the version the text was typed over. If someone saved
//     another since, nothing is saved: the editor says so, keeps the typed
//     text, and offers to compare, to keep it as a new version, or to take theirs;
//   * typed text not yet saved is kept on this device (essayDraft.ts);
//   * restoring an old version saves its text as a new version. Nothing is
//     ever changed or removed.

import { anchorIn, commentThreads, ESSAY_BODY_MAX, quoteOf, wordCount, type Anchor, type EssayComment, type EssayVersion } from '../../../shared/essays'
import type { DraftStorage } from '../../lib/unsaved'
import type { EssayBackend, SaveAnswer, Writer } from '../../services/essays'
import { autosaveDue, type AutosaveClock } from './autosave'
import { clearEssayDraft, readEssayDraft, writeEssayDraft } from './essayDraft'
import type { EssayView } from './thread'

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'failed' | 'too_long' | 'conflict'

export interface EssaySnapshot {
  load: 'loading' | 'ready' | 'missing' | 'failed'
  versions: EssayVersion[]
  comments: EssayComment[]
  /** Who else opened the essay, and when (the thread's "seen" lines). */
  views: EssayView[]
  /** The version the text was typed over. */
  base?: EssayVersion
  text: string
  save: SaveState
  /** Someone else's version, saved after `base`. */
  conflict?: { theirs?: EssayVersion }
  /** Text restored from this device on opening. */
  restored?: boolean
}

export interface SessionOptions {
  backend: EssayBackend
  writer: Writer
  studentId: string
  documentId: string
  now?: () => number
  newId?: () => string
  /** Where typed text is kept on this device. Absent: not kept. */
  draftKey?: string
  storage?: DraftStorage
}

export class EssaySession {
  private snap: EssaySnapshot = { load: 'loading', versions: [], comments: [], views: [], text: '', save: 'saved' }
  private clock: AutosaveClock = {}
  private listeners = new Set<() => void>()
  /** The editor's document for the text now in the session, when Platinum's editor is what is typed in. Set by the page. */
  rich?: () => unknown
  private inFlight?: Promise<SaveAnswer | undefined>
  private readonly now: () => number
  private readonly newId: () => string

  constructor(private readonly o: SessionOptions) {
    this.now = o.now ?? (() => Date.now())
    this.newId = o.newId ?? (() => crypto.randomUUID())
  }

  get snapshot(): EssaySnapshot {
    return this.snap
  }
  /** For the checks: the autosave clock. */
  get timing(): Readonly<AutosaveClock> {
    return this.clock
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(patch: Partial<EssaySnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    this.listeners.forEach((l) => l())
  }

  private get savedText(): string {
    return this.snap.base?.body ?? ''
  }

  get dirty(): boolean {
    return this.snap.text !== this.savedText
  }

  async load(): Promise<void> {
    const state = await this.o.backend.load(this.o.writer.firmId, this.o.documentId)
    if (state === 'missing' || state === 'failed') return this.set({ load: state })
    const base = state.versions.find((v) => v.id === state.currentVersionId) ?? state.versions.at(-1)
    const draft = this.o.draftKey ? readEssayDraft(this.o.draftKey, this.now(), this.o.storage) : undefined
    this.set({ load: 'ready', versions: state.versions, comments: state.comments, views: state.views ?? [], base, text: base?.body ?? '', save: 'saved', conflict: undefined, restored: false })
    // Opened: the others see "opened this" and "Seen by". Not awaited; a failure loses only that line.
    void this.o.backend.seen?.(this.o.writer, this.o.documentId, base?.id)
    if (draft && draft.text !== (base?.body ?? '')) {
      // Typed here and never saved. Over the version that is still current: carry on. Over an older one: someone saved since.
      this.clock = { dirtySince: this.now(), lastEditAt: this.now() }
      if (draft.baseVersionId === base?.id) this.set({ text: draft.text, save: 'unsaved', restored: true })
      else this.set({ text: draft.text, save: 'conflict', restored: true, conflict: { theirs: base } })
    } else if (draft && this.o.draftKey) {
      clearEssayDraft(this.o.draftKey, this.o.storage)
    }
  }

  /** The person typed. */
  edit(text: string): void {
    const now = this.now()
    if (this.snap.save === 'conflict') {
      this.set({ text })
      this.keepOnDevice(text, this.snap.base?.id)
      return
    }
    const dirty = text !== this.savedText
    this.clock = dirty ? { ...this.clock, dirtySince: this.clock.dirtySince ?? now, lastEditAt: now } : { lastSavedAt: this.clock.lastSavedAt }
    this.set({ text, save: !dirty ? 'saved' : text.length > ESSAY_BODY_MAX ? 'too_long' : this.snap.save === 'saving' ? 'saving' : 'unsaved' })
    if (dirty) this.keepOnDevice(text, this.snap.base?.id)
    else if (this.o.draftKey) clearEssayDraft(this.o.draftKey, this.o.storage)
  }

  private keepOnDevice(text: string, baseVersionId: string | undefined): void {
    if (this.o.draftKey) writeEssayDraft(this.o.draftKey, { text, baseVersionId }, this.now(), this.o.storage)
  }

  /** Called every second or so by the page: saves when a save is due. */
  async tick(): Promise<void> {
    if (this.snap.load !== 'ready' || this.inFlight || this.snap.save === 'conflict' || this.snap.save === 'too_long') return
    if (autosaveDue(this.clock, this.now())) await this.save()
  }

  /** The page is being left: save now, whatever the clock says. */
  async leave(): Promise<void> {
    if (this.snap.load !== 'ready' || this.snap.save === 'conflict' || !this.dirty) return
    if (this.inFlight) await this.inFlight
    if (this.dirty) await this.save()
  }

  /**
   * Saves the text as a new version over `base`. `over` names another
   * version to save over (keeping one's own text after a conflict). Answers
   * undefined when there was nothing to save or a save was already running.
   */
  async save(options: { source?: 'counselor' | 'import'; body?: string; over?: string | null } = {}): Promise<SaveAnswer | undefined> {
    if (this.inFlight) return undefined
    const body = options.body ?? this.snap.text
    const source = options.source ?? 'counselor'
    if (options.body === undefined && options.over === undefined && body === this.savedText) return undefined
    if (body.length > ESSAY_BODY_MAX) {
      this.set({ save: 'too_long' })
      return undefined
    }
    const expected = options.over === undefined ? this.snap.base?.id : (options.over ?? undefined)
    const started = this.now()
    this.set({ save: 'saving' })
    // The editor's document goes beside the clean text only when it is the text being saved as typed.
    const bodyRich = options.body === undefined ? this.rich?.() : undefined
    this.inFlight = this.o.backend.addVersion(this.o.writer, { id: this.newId(), studentId: this.o.studentId, documentId: this.o.documentId, body, wordCount: wordCount(body), source, expected, ...(bodyRich ? { bodyRich } : {}) })
    let answer: SaveAnswer | undefined
    try {
      answer = await this.inFlight
    } finally {
      this.inFlight = undefined
    }
    if (!answer) return undefined
    if (answer.kind === 'saved') {
      const versions = [...this.snap.versions.filter((v) => v.id !== answer.version.id), answer.version]
      const stillSame = this.snap.text === body
      this.clock = stillSame ? { lastSavedAt: started } : { dirtySince: started, lastEditAt: this.clock.lastEditAt, lastSavedAt: started }
      this.set({ versions, base: answer.version, save: stillSame ? 'saved' : 'unsaved', conflict: undefined, restored: false })
      if (this.o.draftKey) {
        if (stillSame) clearEssayDraft(this.o.draftKey, this.o.storage)
        else this.keepOnDevice(this.snap.text, answer.version.id)
      }
    } else if (answer.kind === 'conflict') {
      // Read what is there now, so "theirs" can be shown. The typed text stays as it is.
      const state = await this.o.backend.load(this.o.writer.firmId, this.o.documentId)
      const versions = typeof state === 'object' ? state.versions : this.snap.versions
      const comments = typeof state === 'object' ? state.comments : this.snap.comments
      const theirs = versions.find((v) => v.id === answer.currentId) ?? versions.at(-1)
      this.set({ versions, comments, save: 'conflict', conflict: { theirs } })
      this.keepOnDevice(this.snap.text, this.snap.base?.id)
    } else {
      // Not saved (no connection, or refused). The text is on this device; try again in a minute.
      this.clock = { ...this.clock, lastSavedAt: started }
      this.set({ save: 'failed' })
    }
    return answer
  }

  /** After a conflict: save the typed text as a new version after theirs. */
  keepMine(): Promise<SaveAnswer | undefined> {
    const theirs = this.snap.conflict?.theirs
    return this.save({ over: theirs?.id ?? null, body: this.snap.text })
  }

  /** After a conflict: drop the typed text and carry on from theirs. */
  takeTheirs(): void {
    const theirs = this.snap.conflict?.theirs
    this.clock = { lastSavedAt: this.clock.lastSavedAt }
    this.set({ base: theirs, text: theirs?.body ?? '', save: 'saved', conflict: undefined, restored: false })
    if (this.o.draftKey) clearEssayDraft(this.o.draftKey, this.o.storage)
  }

  /** Saves an older version's text as a new version. Typed text not yet saved is saved first, so it stays in the history. */
  async restore(versionId: string): Promise<SaveAnswer | undefined> {
    const old = this.snap.versions.find((v) => v.id === versionId)
    if (!old || this.snap.save === 'conflict') return undefined
    if (!this.dirty && old.body === this.savedText) return undefined
    if (this.dirty) {
      const first = await this.save()
      if (first && first.kind !== 'saved') return first
    }
    const answer = await this.save({ body: old.body })
    if (answer?.kind === 'saved') {
      this.clock = { lastSavedAt: this.clock.lastSavedAt }
      this.set({ text: old.body, save: 'saved' })
    }
    return answer
  }

  /** Brings in pasted text as a new version marked Imported. */
  async importText(text: string): Promise<SaveAnswer | undefined> {
    if (this.snap.save === 'conflict') return undefined
    const answer = await this.save({ source: 'import', body: text })
    if (answer?.kind === 'saved') {
      this.clock = { lastSavedAt: this.clock.lastSavedAt }
      this.set({ text, save: 'saved' })
      if (this.o.draftKey) clearEssayDraft(this.o.draftKey, this.o.storage)
    }
    return answer
  }

  /** A comment on start..end of the text. Unsaved text is saved first, so the comment is about words that are kept. */
  async comment(start: number, end: number, body: string): Promise<EssayComment | 'not_saved' | undefined> {
    if (start >= end || !body.trim()) return undefined
    if (this.dirty) {
      const saved = await this.save()
      if (!saved || saved.kind !== 'saved') return 'not_saved'
    }
    const version = this.snap.base
    if (!version) return 'not_saved'
    return this.addComment({ versionId: version.id, startOffset: start, endOffset: end, quote: quoteOf(version.body, start, end), body: body.trim() })
  }

  /**
   * A comment on the whole essay, at no place in it: a plain message on the
   * thread, or with counselorOnly a note the firm keeps to itself (an angle
   * saved from the AI tab), never shown to the student. Unsaved text is saved first.
   */
  async note(body: string, opts: { counselorOnly?: boolean } = {}): Promise<EssayComment | 'not_saved' | undefined> {
    if (!body.trim()) return undefined
    if (this.dirty) {
      const saved = await this.save()
      if (!saved || saved.kind !== 'saved') return 'not_saved'
    }
    const version = this.snap.base
    if (!version) return 'not_saved'
    return this.addComment({ versionId: version.id, startOffset: 0, endOffset: 0, quote: '', body: body.trim(), ...(opts.counselorOnly ? { counselorOnly: true } : {}) })
  }

  /** The Chat tab while it is open: the chat's items newer than the newest one here, added to the list. Never touches the text. */
  async poll(): Promise<void> {
    if (this.snap.load !== 'ready' || !this.o.backend.since) return
    const newest = this.snap.comments.reduce((at, c) => (c.createdAt > at ? c.createdAt : at), '1970-01-01T00:00:00.000Z')
    const more = await this.o.backend.since(this.o.writer.firmId, this.o.documentId, newest)
    if (more?.length) this.took(more)
  }

  /** Comments the server saved (a review's card, the chat's new items), added to the list. */
  took(comments: readonly EssayComment[]): void {
    const known = new Set(this.snap.comments.map((c) => c.id))
    this.set({ comments: [...this.snap.comments, ...comments.filter((c) => !known.has(c.id))] })
  }

  /** A comment the server deleted (an AI comment), taken off the list. */
  forget(commentId: string): void {
    this.set({ comments: this.snap.comments.filter((c) => c.id !== commentId) })
  }

  /** A reply: a new comment on the same stretch of the same version as the thread's first. */
  reply(root: EssayComment, body: string): Promise<EssayComment | undefined> {
    if (!body.trim()) return Promise.resolve(undefined)
    // A reply on a note the firm keeps to itself stays with the firm too.
    return this.addComment({ versionId: root.versionId, startOffset: root.startOffset, endOffset: root.endOffset, quote: root.quote, body: body.trim(), ...(root.counselorOnly ? { counselorOnly: true } : {}) })
  }

  private async addComment(c: { versionId: string; startOffset: number; endOffset: number; quote: string; body: string; counselorOnly?: boolean }): Promise<EssayComment | undefined> {
    const made = await this.o.backend.addComment(this.o.writer, { id: this.newId(), studentId: this.o.studentId, documentId: this.o.documentId, ...c })
    if (made) this.set({ comments: [...this.snap.comments, made] })
    return made
  }

  async resolve(commentId: string, resolved: boolean): Promise<boolean> {
    const ok = await this.o.backend.setResolved(this.o.writer, commentId, resolved)
    if (ok) {
      const at = resolved ? new Date(this.now()).toISOString() : undefined
      this.set({ comments: this.snap.comments.map((c) => (c.id === commentId ? { ...c, resolvedAt: at } : c)) })
    }
    return ok
  }

  /** The comment threads, each with where its stretch is in the text as last saved. */
  threads(): { root: EssayComment; replies: EssayComment[]; anchor: Anchor }[] {
    const text = this.savedText
    return commentThreads(this.snap.comments).map(([root, ...replies]) => ({ root, replies, anchor: anchorIn(text, root) }))
  }
}

/** Whether `who` may resolve this comment: its author, an owner, or anyone when no member wrote it. */
export const mayResolve = (c: Pick<EssayComment, 'authorUser'>, who: { userId: string; owner: boolean }): boolean => !c.authorUser || c.authorUser === who.userId || who.owner
