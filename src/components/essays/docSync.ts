// One essay kept as a Google Doc, open in Platinum's editor: what the person
// typed is sent to the doc, and what changed in the doc is shown in the
// editor. No React here, so the checks drive it with a fake clock and the
// invented Google (scripts/test-essay-sync.ts); the page subscribes to it.
//
// The rules:
//   * a person's change is sent as the smallest write requests
//     (shared/essayDiff.ts) a moment after they stop typing, at most one write
//     every 3 seconds, and at once when the page is left;
//   * every write names the revision it was made from. When the doc has moved
//     on, nothing was written: the fresh read is merged in and the difference
//     is made again against it. Never a whole-document replace;
//   * while the page is visible the doc is checked every 5 seconds with one
//     cheap call, and read only when it moved. Nothing while the tab is hidden;
//   * what comes in is merged by paragraph (shared/essayMerge.ts): a
//     paragraph the person has not touched becomes the doc's; the paragraph
//     under the caret waits until the caret leaves; a paragraph both changed
//     is shown both ways and the person picks. A waiting or undecided
//     paragraph is never written;
//   * unsent changes are kept on this device until they are written, and
//     across a reload;
//   * when Google is busy the page says "Reconnecting" and waits longer each
//     time, up to a minute.

import { writeRequests } from '../../../shared/essayDiff'
import { carryHeld, holdsInBlock } from '../../../shared/essayHeld'
import { applyDeferred, matchToBase, mergeIncoming, sameContent } from '../../../shared/essayMerge'
import { HELD_COMMENT, type Block, type DocThread, type DocsRequest, type EssayDoc, type EssayDocAnswer, type Kept, type ParagraphBlock } from '../../../shared/essayWorkspace'
import type { DraftStorage } from '../../lib/unsaved'

export interface DocBackend {
  /** With `version` this is the watch: the doc comes back only when it moved. */
  read(documentId: string, version?: string): Promise<EssayDocAnswer>
  write(documentId: string, revision: string, requests: DocsRequest[]): Promise<EssayDocAnswer & { moved: boolean }>
}

/** A failure the sync knows what to do with. Anything else is treated as "busy". */
export class DocFailure extends Error {
  constructor(
    readonly code: 'busy' | 'reconnect' | 'refused' | 'offline',
    message: string,
  ) {
    super(message)
  }
}

/** What the sync needs of the editor. */
export interface SyncEditor {
  getDoc(): EssayDoc
  /** Puts a document in as a read of the doc, not as typing. `incoming`: block ids someone else just changed, and who. */
  setDoc(doc: EssayDoc, incoming?: Record<string, string>): void
  /** The paragraph the caret is in. */
  caret(): string | undefined
}

export interface SyncClock {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type SyncState = 'loading' | 'saved' | 'unsaved' | 'saving' | 'reconnecting' | 'failed'

export interface SyncSnapshot {
  state: SyncState
  kept?: Kept
  /** Someone else changed the doc a moment ago: their name, for "Maya is writing". */
  other?: string
  /** Paragraphs both changed. The editor holds the person's own; they pick. */
  conflicts: { blockId: string; mine: Block; theirs?: Block }[]
  /** The doc's comments and suggestions at the last read. */
  threads: DocThread[]
  /** Why nothing can be written, in words, when the essay cannot be reached. */
  problem?: string
}

export interface SyncOptions {
  backend: DocBackend
  documentId: string
  clock?: SyncClock
  /** False while the tab is hidden: nothing is checked then. */
  visible?: () => boolean
  /** Where unsent changes are kept on this device. Absent: not kept. */
  draftKey?: string
  storage?: DraftStorage
  /** The essay's row moved (a dated copy was kept): the page's other saves expect the new time. */
  onRow?: (row: NonNullable<EssayDocAnswer['row']>) => void
}

export const WRITE_EVERY_MS = 3000
export const TYPING_PAUSE_MS = 1500
export const WATCH_EVERY_MS = 5000
export const BACKOFF_MAX_MS = 60_000
/** How long "Maya is writing" stays after her last change was seen. */
export const OTHER_SHOWN_MS = 12_000
/** After this long with nothing typed and nothing unsent, the doc is read once in full so Platinum keeps its dated copy. */
export const SETTLED_MS = 120_000
const MOVED_TRIES = 4
/** After this many rounds in which nothing could be written, the page says so and stops calling it "Reconnecting". */
const STUCK_ROUNDS = 3
export const STUCK = 'This change could not be written to the Google Doc. It is kept on this device, and Platinum keeps trying.'

interface Waiting {
  kind: 'deferred' | 'conflict'
  /** Absent: they deleted the paragraph. */
  theirs?: Block
  mine: Block
}

const realClock: SyncClock = { now: () => Date.now(), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }

const attributes = (p: ParagraphBlock) => ({ style: p.style, align: p.align, lineSpacing: p.lineSpacing, spaceAfter: p.spaceAfter, indentFirstLine: p.indentFirstLine, indentStart: p.indentStart, list: p.list })
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const withoutPlace = (b: Block): Block => {
  const { at: _at, ...rest } = b
  return rest as Block
}

/**
 * After the person's own write, Google may have set a paragraph's attributes
 * its own way (a new list item's indents, say) while the person typed on in
 * that paragraph. That is not two people changing one paragraph. Where the
 * fresh read differs from what was sent only in a paragraph's attributes and
 * the person has since changed that paragraph's words, the person's paragraph
 * takes the doc's attributes (unless they changed the attributes too), and
 * the base is the doc's: so the merge sees one change, the person's words.
 */
export function settleOwnWrite(sent: EssayDoc, mine: EssayDoc, theirs: EssayDoc): { base: EssayDoc; mine: EssayDoc } {
  const match = matchToBase(sent.blocks, theirs.blocks)
  const mineById = new Map(mine.blocks.map((b) => [b.id, b]))
  const baseSwap = new Map<string, Block>()
  const mineSwap = new Map<string, Block>()
  theirs.blocks.forEach((their, i) => {
    const was = match[i] >= 0 ? sent.blocks[match[i]] : undefined
    if (!was || was.type !== 'paragraph' || their.type !== 'paragraph') return
    if (same(attributes(was), attributes(their)) || !same(was.runs, their.runs)) return
    const my = mineById.get(was.id)
    if (!my || my.type !== 'paragraph' || same(withoutPlace(my), withoutPlace(was))) return
    baseSwap.set(was.id, { ...was, ...attributes(their), list: their.list })
    if (same(attributes(my), attributes(was))) mineSwap.set(my.id, { ...my, ...attributes(their), list: their.list })
  })
  if (baseSwap.size === 0) return { base: sent, mine }
  return { base: { ...sent, blocks: sent.blocks.map((b) => baseSwap.get(b.id) ?? b) }, mine: { ...mine, blocks: mine.blocks.map((b) => mineSwap.get(b.id) ?? b) } }
}

/** A document with a suggested edit or a comment that Platinum holds and has not sent. */
export const holdsBack = (doc: EssayDoc): boolean => doc.blocks.some(holdsInBlock)
export { HELD_COMMENT }

interface Kept2 {
  base: EssayDoc
  mine: EssayDoc
  savedAt: number
}
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export class EssayDocSync {
  private snap: SyncSnapshot = { state: 'loading', conflicts: [], threads: [] }
  private listeners = new Set<() => void>()
  private readonly clock: SyncClock
  private readonly visible: () => boolean
  private editor?: SyncEditor
  /** The doc as Google has it, by the last read, with where each block sits. */
  private read?: EssayDoc
  private version?: string
  private waiting = new Map<string, Waiting>()
  private dirty = false
  private inFlight = false
  private stopped = false
  private lastWriteAt = -Infinity
  private lastTypedAt = -Infinity
  private failures = 0
  /** Rounds of writing in a row that ended with nothing written. */
  private stuck = 0
  /** After a failure nothing is written before this time, however much is typed. */
  private holdUntil = -Infinity
  /** The page was left: the editor is going away, so this is the document from here on. */
  private frozen?: EssayDoc
  /** The person signed out: nothing more is kept on this device or sent. */
  private forgotten = false
  private writeTimer: unknown
  private watchTimer: unknown
  private otherTimer: unknown
  private draftTimer: unknown
  private copyTimer: unknown

  constructor(private readonly o: SyncOptions) {
    this.clock = o.clock ?? realClock
    this.visible = o.visible ?? (() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  }

  get snapshot(): SyncSnapshot {
    return this.snap
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private set(patch: Partial<SyncSnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    for (const l of this.listeners) l()
  }

  /** True when the caller's own connection writes this doc: the sync is at work. */
  get writes(): boolean {
    return this.snap.kept?.where === 'google' && this.snap.kept.write
  }

  /**
   * Reads the essay and answers the document to open the editor on. Changes
   * typed on this device and never sent are merged back in.
   */
  async load(): Promise<EssayDoc | undefined> {
    let answer: EssayDocAnswer
    try {
      answer = await this.o.backend.read(this.o.documentId)
    } catch (error) {
      this.set({ state: 'failed', problem: error instanceof Error ? error.message : 'The essay could not be read.' })
      return undefined
    }
    if (!answer.doc) {
      this.set({ state: 'failed', problem: 'The essay could not be read.' })
      return undefined
    }
    this.version = answer.version
    this.set({ kept: answer.kept, threads: answer.threads ?? [], state: 'saved' })
    if (answer.row) this.o.onRow?.(answer.row)
    if (!this.writes) return answer.doc
    this.read = answer.doc
    const kept = this.readDraft()
    if (!kept) return answer.doc
    const merged = mergeIncoming({ base: kept.base, mine: kept.mine, theirs: answer.doc })
    this.read = { ...merged.read, defaults: answer.doc.defaults }
    this.keepWaiting(merged, kept.mine)
    this.dirty = true
    this.set({ state: 'unsaved' })
    return { ...merged.doc, defaults: answer.doc.defaults }
  }

  /** The editor is on the page: from here its changes are sent and the doc is watched. */
  attach(editor: SyncEditor): void {
    this.editor = editor
    this.frozen = undefined
    if (!this.writes || this.stopped) return
    if (this.dirty) this.scheduleWrite()
    this.scheduleWatch(WATCH_EVERY_MS)
  }

  /**
   * The document the person has. Once the page is left this is the copy taken
   * at that moment: an editor that has been taken off the page answers an
   * empty document, and that must never be read as the person's own.
   */
  private mine(): EssayDoc {
    return this.frozen ?? this.editor!.getDoc()
  }
  private show(doc: EssayDoc, incoming?: Record<string, string>): void {
    if (this.frozen) this.frozen = doc
    else this.editor?.setDoc(doc, incoming)
  }

  /** The person changed the document. */
  changed(): void {
    if (!this.writes || this.stopped) return
    this.lastTypedAt = this.clock.now()
    // What is held (a comment, a suggested edit) is kept on this device and is nothing to write.
    this.keepDraftSoon()
    if (!this.dirty && this.snap.state === 'saved' && this.editor && !this.differs(this.mine()) && !this.withheld(this.mine())) return
    this.dirty = true
    if (this.snap.state === 'saved') this.set({ state: 'unsaved' })
    this.scheduleWrite()
  }

  /**
   * Words of the person's own in a paragraph that waits: they are in the
   * editor and not in the doc, and are not written until the caret leaves the
   * paragraph or the person picks. While there are any the page does not say
   * "Saved", and the copy on this device is kept.
   */
  private withheld(doc: EssayDoc): boolean {
    if (this.waiting.size === 0) return false
    const here = new Map(doc.blocks.map((b) => [b.id, b]))
    for (const [id, w] of this.waiting) {
      const now = here.get(id)
      if (now && (w.kind === 'conflict' || !sameContent(now, w.mine))) return true
    }
    return false
  }

  /** Whether the editor holds anything the doc does not. Unsure counts as yes. */
  private differs(doc: EssayDoc): boolean {
    try {
      return this.pending(doc).length > 0
    } catch {
      return true
    }
  }

  /** The caret moved: a change that waited for it to leave a paragraph comes in now. */
  caretMoved(blockId: string | undefined): void {
    if (!this.editor || this.inFlight || this.frozen) return
    const ready = [...this.waiting].filter(([id, w]) => w.kind === 'deferred' && id !== blockId)
    if (ready.length === 0) return
    const doc = this.editor.getDoc()
    const still = ready.filter(([id, w]) => {
      const now = doc.blocks.find((b) => b.id === id)
      // Typed in since: it is now a paragraph both changed, and the person picks.
      if (now && !sameContent(now, w.mine)) {
        this.waiting.set(id, { ...w, kind: 'conflict', mine: now })
        return false
      }
      return true
    })
    // What I hold in a waiting paragraph goes onto their copy; where it cannot, the paragraph goes on waiting.
    const ready2 = still.flatMap(([id, w]): [string, Block | undefined][] => {
      const now = doc.blocks.find((b) => b.id === id)
      if (!now || now.type !== 'paragraph' || !holdsInBlock(now)) return [[id, w.theirs]]
      const next = w.theirs?.type === 'paragraph' ? carryHeld(now, w.theirs) : undefined
      return next ? [[id, next]] : []
    })
    for (const [id] of ready2) this.waiting.delete(id)
    const gone = new Set(ready2.filter(([, theirs]) => !theirs).map(([id]) => id))
    const next0 = applyDeferred(doc, ready2.flatMap(([id, theirs]) => (theirs ? [{ blockId: id, theirs }] : [])))
    const next = gone.size ? { ...next0, blocks: next0.blocks.filter((b) => !gone.has(b.id)) } : next0
    this.editor.setDoc(next)
    this.showConflicts()
  }

  /** The person picked one side of a paragraph both changed. */
  resolve(blockId: string, keep: 'mine' | 'theirs'): void {
    const w = this.waiting.get(blockId)
    if (!w || !this.editor) return
    this.waiting.delete(blockId)
    if (keep === 'theirs') {
      const doc = this.editor.getDoc()
      this.editor.setDoc(w.theirs ? applyDeferred(doc, [{ blockId, theirs: w.theirs }]) : { ...doc, blocks: doc.blocks.filter((b) => b.id !== blockId) })
    }
    this.showConflicts()
    // Keeping mine: the next write puts it in the doc, over theirs, by the person's own choice.
    this.changed()
  }

  /**
   * The page is being left: what is unsent goes now, and stays on this device
   * until it is written. `gone`: the editor is being taken off the page, so
   * the document is copied now and the editor is not asked again.
   */
  async leave(gone = false): Promise<void> {
    if (this.forgotten) return
    if (gone && this.editor && !this.frozen) {
      const doc = this.editor.getDoc()
      // An editor already taken down has nothing to say: then nothing is sent.
      if (doc.blocks.length === 0) return
      this.frozen = doc
    }
    this.keepDraft()
    if (this.dirty && !this.inFlight) await this.flush(true)
  }

  /** The person signed out: the copy on this device goes, and nothing is sent or kept after. */
  forget(): void {
    this.forgotten = true
    this.clearDraft()
    this.stop()
  }

  stop(): void {
    this.stopped = true
    for (const t of [this.writeTimer, this.watchTimer, this.otherTimer, this.draftTimer, this.copyTimer]) if (t !== undefined) this.clock.clearTimeout(t)
  }

  // ── Writing ────────────────────────────────────────────────────────────────

  private scheduleWrite(): void {
    if (this.stopped) return
    if (this.writeTimer !== undefined) this.clock.clearTimeout(this.writeTimer)
    const now = this.clock.now()
    const due = Math.max(this.lastWriteAt + WRITE_EVERY_MS, this.lastTypedAt + TYPING_PAUSE_MS, this.holdUntil, now)
    this.writeTimer = this.clock.setTimeout(() => {
      this.writeTimer = undefined
      void this.flush()
    }, due - now)
  }

  /**
   * The editor's document as it may be written: a waiting or undecided
   * paragraph stands as the doc has it, and one the doc no longer has (they
   * deleted it) is left out, so nothing of it is written before the person picks.
   */
  private writable(doc: EssayDoc): EssayDoc {
    if (this.waiting.size === 0 || !this.read) return doc
    const asRead = new Map(this.read.blocks.map((b) => [b.id, b]))
    return {
      ...doc,
      blocks: doc.blocks.flatMap((b) => {
        if (!this.waiting.has(b.id)) return [b]
        const theirs = asRead.get(b.id)
        return theirs ? [theirs] : []
      }),
    }
  }

  private pending(doc: EssayDoc): DocsRequest[] {
    return this.read ? writeRequests(this.read, this.writable(doc)) : []
  }

  /** Sends what is unsent. Answers when the doc holds it, or when it could not be sent this time. */
  async flush(leaving = false): Promise<void> {
    if (!this.editor || !this.read || !this.writes || this.inFlight || this.forgotten || (this.stopped && !leaving)) return
    this.inFlight = true
    try {
      for (let attempt = 0; attempt < MOVED_TRIES; attempt++) {
        if (this.forgotten) return
        const sentDoc = this.mine()
        // An editor's document always has a paragraph. One with none is not the person's: it is never written.
        if (sentDoc.blocks.length === 0) return
        let requests: DocsRequest[]
        try {
          requests = this.pending(sentDoc)
        } catch {
          // The read no longer says where things are: read again and place the change against that.
          this.takeIn(await this.o.backend.read(this.o.documentId), this.read)
          continue
        }
        if (requests.length === 0) {
          this.wrote()
          this.settled()
          return
        }
        if (!this.read.revision) throw new DocFailure('refused', 'The doc has no revision to write against.')
        this.set({ state: 'saving' })
        this.lastWriteAt = this.clock.now()
        const answer = await this.o.backend.write(this.o.documentId, this.read.revision, requests)
        this.failures = 0
        // Written: the doc should now be what was sent. Moved: nothing was written, and the base is still the last read.
        this.takeIn(answer, answer.moved ? this.read : this.writable(sentDoc), !answer.moved)
        if (!answer.moved) {
          this.wrote()
          if (this.dirty) this.scheduleWrite()
          else this.settled()
          return
        }
      }
      // Every try was answered "nothing written". That is the doc moving under each try, or a change
      // Google will not take: either way the next round waits, longer each time, and the page says so.
      this.stuck++
      this.failed(new DocFailure('busy', STUCK))
    } catch (error) {
      this.failed(error)
    } finally {
      this.inFlight = false
    }
  }

  private wrote(): void {
    this.stuck = 0
    this.holdUntil = -Infinity
  }

  private settled(): void {
    this.dirty = false
    // What is held is not in the doc: it stays on this device until the review is sent.
    const waits = this.editor ? this.withheld(this.mine()) : false
    if (this.editor && (waits || holdsBack(this.mine()))) this.keepDraft()
    else this.clearDraft()
    this.set({ state: waits ? 'unsaved' : 'saved', problem: undefined })
    this.copySoon()
  }

  /**
   * The writing has settled: once it has stayed so for a while, the doc is
   * read in full, which is when the server keeps its dated copy. While the
   * person types on, the timer starts again, so copies are not made at every pause.
   */
  private copySoon(): void {
    if (this.stopped) return
    if (this.copyTimer !== undefined) this.clock.clearTimeout(this.copyTimer)
    this.copyTimer = this.clock.setTimeout(() => {
      this.copyTimer = undefined
      void this.copyNow()
    }, SETTLED_MS)
  }

  private async copyNow(): Promise<void> {
    if (this.stopped || !this.writes || !this.editor || !this.read) return
    if (this.dirty || this.inFlight || !this.visible()) {
      if (!this.dirty) this.copySoon()
      return
    }
    this.inFlight = true
    try {
      this.takeIn(await this.o.backend.read(this.o.documentId), this.read)
    } catch {
      // The watch says so if Google cannot be reached; the next settle asks again.
    } finally {
      this.inFlight = false
    }
  }

  private failed(error: unknown): void {
    if (error instanceof DocFailure && error.code === 'reconnect') {
      const kept = this.snap.kept
      this.keepDraft()
      this.set({ state: 'failed', problem: 'Reconnect Google', kept: kept?.where === 'google' ? { where: 'google', url: kept.url, write: false, why: 'reconnect' } : kept })
      return
    }
    if (error instanceof DocFailure && error.code === 'refused') {
      this.keepDraft()
      this.set({ state: 'failed', problem: error.message })
      return
    }
    // Busy, offline, or an answer that could not be used: wait longer each time and try again.
    this.failures++
    this.keepDraft()
    if (this.stuck >= STUCK_ROUNDS) this.set({ state: 'failed', problem: STUCK })
    else this.set({ state: 'reconnecting' })
    // A write refused round after round waits by its own count: a good check of the doc in between does not shorten it.
    const wait = Math.min(BACKOFF_MAX_MS, WATCH_EVERY_MS * 2 ** Math.min(Math.max(this.failures, this.stuck) - 1, 6))
    this.holdUntil = this.clock.now() + wait
    if (this.stopped) return
    if (this.writeTimer !== undefined) this.clock.clearTimeout(this.writeTimer)
    if (this.dirty)
      this.writeTimer = this.clock.setTimeout(() => {
        this.writeTimer = undefined
        void this.flush()
      }, wait)
    this.scheduleWatch(wait)
  }

  // ── Watching ───────────────────────────────────────────────────────────────

  private scheduleWatch(ms: number): void {
    if (this.stopped) return
    if (this.watchTimer !== undefined) this.clock.clearTimeout(this.watchTimer)
    this.watchTimer = this.clock.setTimeout(() => {
      this.watchTimer = undefined
      void this.watch()
    }, ms)
  }

  /** One check of the doc. Public so the page can ask at once when its tab is shown again. */
  async watch(): Promise<void> {
    if (this.stopped || !this.writes) return
    if (!this.visible() || this.inFlight || !this.editor || !this.read) {
      this.scheduleWatch(WATCH_EVERY_MS)
      return
    }
    this.inFlight = true
    try {
      const answer = await this.o.backend.read(this.o.documentId, this.version)
      this.failures = 0
      // A read that could only answer Platinum's last copy (Google is not connected) is not laid over what the editor shows.
      const lastCopy = answer.kept.where === 'google' && !answer.kept.write
      if (answer.doc && !lastCopy) this.takeIn(answer, this.read)
      else if (this.snap.state === 'reconnecting') this.set({ state: this.dirty ? 'unsaved' : 'saved' })
      if (answer.kept.where === 'google' && !answer.kept.write) this.set({ kept: answer.kept, state: 'failed', problem: 'Reconnect Google' })
    } catch (error) {
      this.inFlight = false
      this.failed(error)
      return
    } finally {
      this.inFlight = false
    }
    if (this.dirty && this.writeTimer === undefined) this.scheduleWrite()
    this.scheduleWatch(WATCH_EVERY_MS)
  }

  // ── Merging what came in ───────────────────────────────────────────────────

  private takeIn(answer: EssayDocAnswer, base: EssayDoc, ownWrite = false): void {
    if (answer.version) this.version = answer.version
    if (answer.row) this.o.onRow?.(answer.row)
    if (answer.threads) this.set({ threads: answer.threads })
    const theirs = answer.doc
    if (!theirs || !this.editor) return
    let mine = this.mine()
    if (mine.blocks.length === 0) return
    if (ownWrite) ({ base, mine } = settleOwnWrite(base, mine, theirs))
    base = this.baseOfWaiting(base, mine)
    const caret = this.frozen ? undefined : this.editor.caret()
    const merged = this.carried(mergeIncoming({ base, mine, theirs, caretBlockId: caret }), mine, caret)
    this.read = { ...merged.read, defaults: theirs.defaults }
    this.keepWaiting(merged, mine)
    const who = answer.changedBy
    const incoming = who ? Object.fromEntries(merged.incoming.map((id) => [id, who])) : undefined
    this.show({ ...merged.doc, defaults: theirs.defaults }, incoming)
    if (who && (merged.incoming.length || merged.deferred.length || merged.conflicts.length)) this.showOther(who)
    try {
      this.dirty = this.pending(this.mine()).length > 0
    } catch {
      this.dirty = true
    }
    const waits = this.withheld(this.mine())
    if (this.snap.state !== 'saving' || !this.dirty) this.set({ state: this.dirty || waits ? 'unsaved' : 'saved', problem: undefined })
    if (waits) this.keepDraft()
    else if (!this.dirty && !holdsBack(this.mine())) this.clearDraft()
  }

  /**
   * A paragraph that waits (the caret was in it, or something is held in it)
   * still shows the person the copy from before their change, while the last
   * read already holds theirs. Measured against that read, the person's
   * untouched copy would look like a change of their own, and the next change
   * of theirs like a paragraph both changed. So for a waiting paragraph the
   * person has not typed in since, the base is the copy they are looking at.
   */
  private baseOfWaiting(base: EssayDoc, mine: EssayDoc): EssayDoc {
    if (this.waiting.size === 0) return base
    const here = new Map(mine.blocks.map((b) => [b.id, b]))
    let swapped = false
    const blocks = base.blocks.map((b) => {
      const w = this.waiting.get(b.id)
      const now = here.get(b.id)
      if (!w || w.kind !== 'deferred' || !now || !sameContent(now, w.mine)) return b
      swapped = true
      return { ...now, ...(b.at ? { at: b.at } : {}) } as Block
    })
    return swapped ? { ...base, blocks } : base
  }

  /**
   * A paragraph they changed where I hold a suggested edit or a comment waits
   * in the merge. Where what I hold can be put on their copy without guessing
   * it is, and the paragraph comes in at once; otherwise it goes on waiting.
   */
  private carried(merged: ReturnType<typeof mergeIncoming>, mine: EssayDoc, caret: string | undefined): ReturnType<typeof mergeIncoming> {
    const here = new Map(mine.blocks.map((b) => [b.id, b]))
    const swap = new Map<string, Block>()
    for (const d of merged.deferred) {
      const my = here.get(d.blockId)
      if (d.blockId === caret || !my || my.type !== 'paragraph' || d.theirs.type !== 'paragraph' || !holdsInBlock(my)) continue
      const next = carryHeld(my, d.theirs)
      if (next) swap.set(d.blockId, next)
    }
    if (swap.size === 0) return merged
    return { ...merged, doc: { ...merged.doc, blocks: merged.doc.blocks.map((b) => swap.get(b.id) ?? b) }, deferred: merged.deferred.filter((d) => !swap.has(d.blockId)) }
  }

  /** Paragraphs that wait from before stay waiting while they are still in the editor; this merge's are added. */
  private keepWaiting(merged: ReturnType<typeof mergeIncoming>, mine: EssayDoc): void {
    const here = new Map(mine.blocks.map((b) => [b.id, b]))
    for (const id of [...this.waiting.keys()]) if (!here.has(id)) this.waiting.delete(id)
    for (const d of merged.deferred) this.waiting.set(d.blockId, { kind: 'deferred', theirs: d.theirs, mine: here.get(d.blockId) ?? d.theirs })
    for (const c of merged.conflicts) this.waiting.set(c.blockId, { kind: 'conflict', theirs: c.theirs, mine: c.mine })
    this.showConflicts()
  }

  private showConflicts(): void {
    const conflicts = [...this.waiting].filter(([, w]) => w.kind === 'conflict').map(([blockId, w]) => ({ blockId, mine: w.mine, ...(w.theirs ? { theirs: w.theirs } : {}) }))
    if (conflicts.length || this.snap.conflicts.length) this.set({ conflicts })
  }

  private showOther(name: string): void {
    this.set({ other: name })
    if (this.otherTimer !== undefined) this.clock.clearTimeout(this.otherTimer)
    this.otherTimer = this.clock.setTimeout(() => {
      this.otherTimer = undefined
      this.set({ other: undefined })
    }, OTHER_SHOWN_MS)
  }

  // ── Unsent changes, kept on this device ────────────────────────────────────

  private store(): DraftStorage | undefined {
    if (this.o.storage) return this.o.storage
    try {
      return typeof localStorage === 'undefined' ? undefined : localStorage
    } catch {
      return undefined
    }
  }

  private keepDraftSoon(): void {
    if (this.draftTimer !== undefined || !this.o.draftKey) return
    this.draftTimer = this.clock.setTimeout(() => {
      this.draftTimer = undefined
      this.keepDraft()
    }, 400)
  }

  private keepDraft(): void {
    if (!this.o.draftKey || !this.editor || !this.read || this.forgotten) return
    const mine = this.mine()
    if (mine.blocks.length === 0) return
    if (!this.dirty && !holdsBack(mine) && !this.withheld(mine)) return
    try {
      const kept: Kept2 = { base: this.draftBase(this.read), mine, savedAt: this.clock.now() }
      this.store()?.setItem(this.o.draftKey, JSON.stringify(kept))
    } catch {
      // A full or closed store only loses the copy on this device: the change is still in the editor.
    }
  }

  /**
   * The read as the kept copy's base. A paragraph that waits already stands in
   * the read as the other person has it, so measured against the read the
   * person's own words there would look like a change only they made, and the
   * next load would write them over the other person's. Its base is instead
   * the copy from before either change (or, where that is not known, an empty
   * one), so the next load shows the paragraph both ways again.
   */
  private draftBase(read: EssayDoc): EssayDoc {
    if (this.waiting.size === 0) return read
    return {
      ...read,
      blocks: read.blocks.map((b) => {
        const w = this.waiting.get(b.id)
        if (!w || b.type !== 'paragraph') return b
        const before = w.kind === 'deferred' && w.mine.type === 'paragraph' ? w.mine.runs : []
        return { ...b, runs: before }
      }),
    }
  }

  private clearDraft(): void {
    if (!this.o.draftKey) return
    try {
      this.store()?.removeItem(this.o.draftKey)
    } catch {
      // Nothing to do.
    }
  }

  private readDraft(): Kept2 | undefined {
    if (!this.o.draftKey) return undefined
    try {
      const raw = this.store()?.getItem(this.o.draftKey)
      const value = raw ? (JSON.parse(raw) as Partial<Kept2> | null) : null
      if (!value?.base || !value.mine || !Array.isArray(value.base.blocks) || !Array.isArray(value.mine.blocks)) return undefined
      if (this.clock.now() - (value.savedAt ?? 0) > DRAFT_MAX_AGE_MS) {
        this.clearDraft()
        return undefined
      }
      return value as Kept2
    } catch {
      return undefined
    }
  }
}
