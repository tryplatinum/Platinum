// Offline checks of the browser's sync with an essay's Google Doc
// (src/components/essays/docSync.ts), against the invented Google with a clock
// the test moves by hand: a small write, a write refused because the doc moved
// on, another person's change coming in, the paragraph under the caret, a
// paragraph both changed, what is held and never written, unsent changes kept
// across a reload, a 429, a hidden tab. Then held marks carried onto a changed
// paragraph (shared/essayHeld.ts), and Platinum's own dated copy
// (server/essays/doc.ts) making nothing, one, and one from two at once.
//
// No keys, no network, no database.   node --import tsx scripts/test-essay-sync.ts

process.env.GOOGLE_FAKE = '1'

import { CHECK_MAX, COPY_EVERY_MS, checkDocs, copyEssayDoc, editRequest, type CheckDeps } from '../server/essays/doc.js'
import { FAKE_DOCS_COUNSELOR, answerFakeDocs, fakeDocs, resetFakeDocs } from '../server/google/fakeDocs.js'
import { DocsError, essayDocState, essayDocUrl, readEssayDoc, writeEssayDoc, type DocConnection } from '../shared/essayDocsApi.js'
import { carryHeld } from '../shared/essayHeld.js'
import { cleanText, withoutHeld, type DocsRequest, type EssayDoc, type EssayDocAnswer, type ParagraphBlock } from '../shared/essayWorkspace.js'
import { mergeIncoming } from '../shared/essayMerge.js'
import { DocFailure, EssayDocSync, STUCK, WATCH_EVERY_MS, type DocBackend, type SyncEditor } from '../src/components/essays/docSync.js'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}

// ── A clock moved by hand ────────────────────────────────────────────────────

function fakeClock() {
  let now = 1_000_000
  let n = 0
  const timers = new Map<number, { at: number; run: () => void }>()
  const settle = async () => {
    for (let i = 0; i < 40; i++) await new Promise<void>((r) => setImmediate(r))
  }
  return {
    clock: {
      now: () => now,
      setTimeout: (run: () => void, ms: number) => {
        timers.set(++n, { at: now + Math.max(0, ms), run })
        return n
      },
      clearTimeout: (h: unknown) => void timers.delete(h as number),
    },
    /** Moves time on, running what falls due in order, and lets every promise finish. */
    async pass(ms: number) {
      const until = now + ms
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = Math.max(now, due[1].at)
        due[1].run()
        await settle()
      }
      now = until
      await settle()
    },
    settle,
  }
}

// ── The invented Google behind the page's interface ──────────────────────────

const me = { kind: 'member' as const, userId: 'member-1' }
const student = { emailAddress: 'maya.chen@example.com', displayName: 'Maya Chen' }

function backendFor(googleId: string) {
  const conn: DocConnection = { actor: { person: me, connection: me, origin: 'person' }, token: async () => 'fake-access-token', dropToken: () => {}, fetch: async (url, init) => answerFakeDocs(url, init) ?? new Response('{}', { status: 404 }) }
  let n = 0
  const newId = () => `p${(n++).toString(36)}`
  const calls = { reads: 0, watches: 0, writes: [] as DocsRequest[][], times: [] as number[] }
  const told = (error: unknown): never => {
    if (error instanceof DocsError) throw new DocFailure(error.code === 'reconnect' ? 'reconnect' : error.code === 'refused' ? 'refused' : 'busy', error.message)
    throw error
  }
  async function answer(version?: string): Promise<EssayDocAnswer> {
    const state = await essayDocState(conn, googleId)
    const kept = { where: 'google' as const, url: essayDocUrl(googleId), write: true as const }
    if (version && version === state.version) return { kept, version: state.version }
    calls.reads++
    const read = await readEssayDoc(conn, googleId, newId)
    const other = state.modifiedBy && state.modifiedBy.email !== FAKE_DOCS_COUNSELOR ? (state.modifiedBy.name ?? 'Someone') : undefined
    return { kept, doc: read.doc, threads: read.threads, version: state.version, ...(other ? { changedBy: other } : {}) }
  }
  const backend: DocBackend = {
    async read(_id, version) {
      if (version) calls.watches++
      try {
        return await answer(version)
      } catch (error) {
        return told(error)
      }
    },
    async write(_id, revision, requests) {
      calls.writes.push(requests)
      try {
        const sent = await writeEssayDoc(conn, googleId, { requests, mode: 'EDIT', revision })
        return { ...(await answer()), moved: !sent.ok }
      } catch (error) {
        return told(error)
      }
    },
  }
  return { backend, calls }
}

/** The editor, as far as the sync knows it. */
function editorOf() {
  const state = { doc: { blocks: [] } as EssayDoc, caret: undefined as string | undefined, incoming: [] as Record<string, string>[] }
  const editor: SyncEditor = {
    getDoc: () => state.doc,
    setDoc: (doc, incoming) => {
      state.doc = doc
      if (incoming) state.incoming.push(incoming)
    },
    caret: () => state.caret,
  }
  return { state, editor }
}

const paragraphs = (doc: EssayDoc): ParagraphBlock[] => doc.blocks.filter((b): b is ParagraphBlock => b.type === 'paragraph')
/** The editor's document with one paragraph's text changed, as typing would leave it. */
function typed(doc: EssayDoc, index: number, change: (text: string) => string): EssayDoc {
  const target = paragraphs(doc)[index]
  return { ...doc, blocks: doc.blocks.map((b) => (b === target ? { ...target, runs: [{ ...target.runs[0], text: change(target.runs.map((r) => r.text).join('')) }] } : b)) }
}
const memory = () => {
  const kept = new Map<string, string>()
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), key: (i: number) => [...kept.keys()][i] ?? null, get length() {
    return kept.size
  }, kept }
}

const P = ['The first radio I ever opened was not mine.', 'On Saturdays I worked at a repair stall, mostly sweeping.', 'It took me four Saturdays to find the fault.']

async function open(options: { storage?: ReturnType<typeof memory>; visible?: () => boolean; seed?: boolean; googleId?: string; wrap?: (backend: DocBackend) => DocBackend } = {}) {
  if (options.seed !== false) resetFakeDocs()
  const googleId = options.googleId ?? fakeDocs.seed({ title: 'Maya Chen: Personal statement', owner: FAKE_DOCS_COUNSELOR, paragraphs: P, sharedWith: [student.emailAddress] })
  const time = fakeClock()
  const made = backendFor(googleId)
  const calls = made.calls
  const backend = options.wrap ? options.wrap(made.backend) : made.backend
  const page = editorOf()
  const sync = new EssayDocSync({ backend, documentId: 'essay-1', clock: time.clock, visible: options.visible, draftKey: options.storage ? 'draft' : undefined, storage: options.storage })
  const doc = await sync.load()
  if (doc) page.state.doc = doc
  sync.attach(page.editor)
  const type = (index: number, change: (text: string) => string) => {
    page.state.doc = typed(page.state.doc, index, change)
    sync.changed()
  }
  return { googleId, time, calls, page, sync, type, text: () => fakeDocs.text(googleId) }
}

async function main(): Promise<void> {
  // ── A small write ──────────────────────────────────────────────────────────
  {
    const s = await open()
    check('the essay opens saved, with the doc’s three paragraphs', s.sync.snapshot.state === 'saved' && cleanText(s.page.state.doc) === P.join('\n'))
    s.type(1, (t) => t.replace('mostly', 'usually'))
    check('a change shows as not saved at once', s.sync.snapshot.state === 'unsaved')
    await s.time.pass(1000)
    check('nothing is sent while the person is still typing', s.calls.writes.length === 0)
    await s.time.pass(1000)
    const sent = s.calls.writes[0] ?? []
    const size = JSON.stringify(sent).length
    check('after the pause one write goes, and it is the one word', s.calls.writes.length === 1 && sent.length <= 2 && size < 300 && JSON.stringify(sent).includes('usual') && !JSON.stringify(sent).includes('Saturdays'), sent)
    check('the doc holds it and the page says saved', s.text().includes('a repair stall, usually sweeping.') && s.sync.snapshot.state === 'saved')

    // At most one write every three seconds.
    s.type(0, (t) => `${t} It belonged to my grandfather.`)
    await s.time.pass(1600)
    check('a second change straight after waits for the three seconds, though the typing has paused', s.calls.writes.length === 1, s.calls.writes.length)
    await s.time.pass(1500)
    check('and then goes', s.calls.writes.length === 2 && s.text().includes('my grandfather.'))
    s.sync.stop()
  }

  // ── The doc moved on ───────────────────────────────────────────────────────
  {
    const s = await open()
    s.type(2, (t) => `${t} It was a capacitor.`)
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: 1 }, text: 'Dear reader. ' } }])
    await s.time.pass(2000)
    check('a write against an old revision is refused, the doc is read again and the change is sent against that', s.calls.writes.length === 2, s.calls.writes.length)
    check('both people’s words are in the doc', s.text().startsWith('Dear reader. The first radio') && s.text().includes('It was a capacitor.'), s.text())
    check('and in the editor', cleanText(s.page.state.doc).startsWith('Dear reader. ') && cleanText(s.page.state.doc).includes('It was a capacitor.') && s.sync.snapshot.state === 'saved')
    check('the save line names who else is writing', s.sync.snapshot.other === 'Maya Chen')
    s.sync.stop()
  }

  // ── Watching ───────────────────────────────────────────────────────────────
  {
    const s = await open()
    const readsBefore = s.calls.reads
    await s.time.pass(WATCH_EVERY_MS * 3 + 100)
    check('while nothing changes the doc is only checked, never read', s.calls.watches === 3 && s.calls.reads === readsBefore, s.calls)
    s.page.state.caret = paragraphs(s.page.state.doc)[2].id
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: 1 }, text: 'Honestly, ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    check('a change by someone else comes in on the next check', cleanText(s.page.state.doc).startsWith('Honestly, The first radio') && s.calls.reads === readsBefore + 1)
    check('its paragraph is marked with their name', s.page.state.incoming.some((i) => Object.values(i).includes('Maya Chen')))
    check('nothing of it is written back', s.calls.writes.length === 0 && s.sync.snapshot.state === 'saved')
    await s.time.pass(13_000)
    check('their name leaves the save line after a while', s.sync.snapshot.other === undefined)

    // The paragraph under the caret is never replaced.
    const third = paragraphs(s.page.state.doc)[2]
    const at = third.at!.start
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: at }, text: 'Truly. ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    check('the paragraph the caret is in is not replaced under it', paragraphs(s.page.state.doc)[2].runs.map((r) => r.text).join('') === P[2])
    s.page.state.caret = paragraphs(s.page.state.doc)[0].id
    s.sync.caretMoved(s.page.state.caret)
    check('it comes in when the caret leaves', paragraphs(s.page.state.doc)[2].runs.map((r) => r.text).join('') === `Truly. ${P[2]}`)
    await s.time.pass(4000)
    check('and nothing is written for it', s.calls.writes.length === 0)
    s.sync.stop()
  }

  // ── A paragraph both changed ───────────────────────────────────────────────
  {
    const s = await open()
    const second = paragraphs(s.page.state.doc)[1]
    s.page.state.caret = second.id
    s.type(1, (t) => t.replace('mostly sweeping', 'mostly watching'))
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: second.at!.start }, text: 'Every week, ' } }])
    await s.time.pass(2000)
    const conflict = s.sync.snapshot.conflicts[0]
    check('both changed one paragraph: the person is shown both', s.sync.snapshot.conflicts.length === 1 && conflict.mine.type === 'paragraph' && conflict.theirs?.type === 'paragraph')
    check('the editor still holds the person’s own', paragraphs(s.page.state.doc)[1].runs.map((r) => r.text).join('').includes('mostly watching'))
    await s.time.pass(8000)
    check('nothing is written over the other person while it is undecided', s.text().includes('Every week, On Saturdays') && !s.text().includes('watching'), s.text())
    s.sync.resolve(conflict.blockId, 'mine')
    await s.time.pass(4000)
    check('keeping mine writes it, by the person’s own choice', s.text().includes('mostly watching') && s.sync.snapshot.conflicts.length === 0 && s.sync.snapshot.state === 'saved', s.text())
    s.sync.stop()
  }
  {
    const s = await open()
    const second = paragraphs(s.page.state.doc)[1]
    s.type(1, (t) => t.replace('mostly sweeping', 'mostly watching'))
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: second.at!.start }, text: 'Every week, ' } }])
    await s.time.pass(2000)
    s.sync.resolve(s.sync.snapshot.conflicts[0].blockId, 'theirs')
    await s.time.pass(4000)
    check('using theirs puts their paragraph in the editor and writes nothing', cleanText(s.page.state.doc).includes('Every week, On Saturdays I worked at a repair stall, mostly sweeping.') && !s.text().includes('watching') && s.sync.snapshot.state === 'saved')
    s.sync.stop()
  }

  // ── Words in a paragraph that waits are never called saved ─────────────────
  {
    const storage = memory()
    const s = await open({ storage })
    const second = paragraphs(s.page.state.doc)[1]
    s.type(1, (t) => t.replace('mostly sweeping', 'mostly watching'))
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: second.at!.start }, text: 'Every week, ' } }])
    await s.time.pass(8000)
    check('a paragraph both changed, not yet picked: the page does not say saved, and my version is kept on this device', s.sync.snapshot.conflicts.length === 1 && s.sync.snapshot.state !== 'saved' && storage.kept.has('draft') && !s.text().includes('watching'), s.sync.snapshot.state)
    await s.sync.leave(true)
    s.sync.stop()
    const again = await open({ storage, seed: false, googleId: s.googleId })
    await again.time.pass(4000)
    check('left without picking and opened again: it is shown both ways again, and theirs is not written over', again.sync.snapshot.conflicts.length === 1 && cleanText(again.page.state.doc).includes('mostly watching') && again.text().includes('Every week, ') && !again.text().includes('watching'), again.text())
    again.sync.stop()
  }
  {
    const storage = memory()
    const s = await open({ storage })
    const second = paragraphs(s.page.state.doc)[1]
    s.page.state.caret = second.id
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: second.at!.start }, text: 'Every week, ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    for (let i = 1; i <= 3; i++) {
      s.type(1, (t) => `${t} Sentence ${i}.`)
      await s.time.pass(20_000)
    }
    check('typing on in a paragraph that waits for the caret: not called saved, and kept on this device', s.sync.snapshot.state !== 'saved' && storage.kept.has('draft') && cleanText(s.page.state.doc).includes('Sentence 3.'), s.sync.snapshot.state)
    s.sync.stop()
  }

  // ── What is held is never written ──────────────────────────────────────────
  {
    const storage = memory()
    const s = await open({ storage })
    const first = paragraphs(s.page.state.doc)[0]
    const held: ParagraphBlock = { ...first, runs: [{ ...first.runs[0], text: 'The first radio I ever opened ' }, { ...first.runs[0], text: 'was not mine', suggestion: { id: 'held_1', kind: 'delete', held: true } }, { ...first.runs[0], text: 'belonged to my grandfather', suggestion: { id: 'held_1', kind: 'insert', held: true } }, { ...first.runs[0], text: '.', comments: ['held-c1'] }] }
    s.page.state.doc = { ...s.page.state.doc, blocks: s.page.state.doc.blocks.map((b) => (b === first ? held : b)) }
    s.sync.changed()
    check('a held suggestion and a held comment do not show as unsaved', s.sync.snapshot.state === 'saved')
    await s.time.pass(6000)
    check('and nothing is written for them', s.calls.writes.length === 0 && s.text().startsWith(P[0]))
    check('they are kept on this device', storage.kept.has('draft'))

    // The student changes the same paragraph, before the held words.
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: 1 }, text: 'Honestly, ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    const now = paragraphs(s.page.state.doc)[0]
    check('their change comes in and what is held stays on its words', now.runs.map((r) => r.text).join('') === 'Honestly, The first radio I ever opened was not minebelonged to my grandfather.' && now.runs.some((r) => r.suggestion?.held && r.suggestion.kind === 'delete' && r.text === 'was not mine') && now.runs.some((r) => r.comments?.includes('held-c1')), now.runs)
    check('the doc as Google holds it is still theirs alone', cleanText(withoutHeld(s.page.state.doc)).startsWith('Honestly, The first radio I ever opened was not mine.'))
    await s.time.pass(6000)
    check('still nothing written', s.calls.writes.length === 0)
    s.sync.stop()

    // A reload: what was held is back.
    const again = await open({ storage, seed: false, googleId: s.googleId })
    const back = paragraphs(again.page.state.doc)[0]
    check('after a reload the held suggestion and comment are still there', back.runs.some((r) => r.suggestion?.held && r.text === 'belonged to my grandfather') && back.runs.some((r) => r.comments?.includes('held-c1')), back.runs)
    await again.time.pass(6000)
    check('and still nothing is written', again.calls.writes.length === 0 && again.sync.snapshot.state === 'saved')
    again.sync.stop()
  }

  // ── Unsent changes survive a reload ────────────────────────────────────────
  {
    const storage = memory()
    const s = await open({ storage })
    s.type(1, (t) => `${t} He let me hold the soldering iron.`)
    await s.time.pass(500)
    check('a change is kept on this device before it is sent', storage.kept.has('draft') && s.calls.writes.length === 0)
    s.sync.stop()
    const again = await open({ storage, seed: false, googleId: s.googleId })
    check('after a reload the editor has what was typed', cleanText(again.page.state.doc).includes('He let me hold the soldering iron.') && again.sync.snapshot.state === 'unsaved')
    await again.time.pass(4000)
    check('and it is written', again.text().includes('He let me hold the soldering iron.') && again.sync.snapshot.state === 'saved')
    check('once written it is no longer kept on the device', !storage.kept.has('draft'))
    again.sync.stop()
  }
  {
    const storage = memory()
    const s = await open({ storage })
    s.type(1, (t) => `${t} He let me hold the soldering iron.`)
    await s.sync.leave()
    check('leaving the page sends what is unsent at once', s.text().includes('He let me hold the soldering iron.'))
    s.sync.stop()
  }

  // ── Google is busy ─────────────────────────────────────────────────────────
  {
    const s = await open({ storage: memory() })
    fakeDocs.failNext('429', 2)
    s.type(0, (t) => `${t} It was silent.`)
    await s.time.pass(2000)
    check('a 429 says Reconnecting and the change is not lost', s.sync.snapshot.state === 'reconnecting' && !s.text().includes('It was silent.') && cleanText(s.page.state.doc).includes('It was silent.'))
    const tries = s.calls.writes.length + s.calls.watches
    await s.time.pass(4000)
    check('it waits longer before trying again', s.calls.writes.length + s.calls.watches === tries, { tries, now: s.calls.writes.length + s.calls.watches })
    await s.time.pass(60_000)
    check('and then the change is written and the page says saved', s.text().includes('It was silent.') && s.sync.snapshot.state === 'saved', s.sync.snapshot.state)
    s.sync.stop()
  }

  // ── A hidden tab ───────────────────────────────────────────────────────────
  {
    let visible = false
    const s = await open({ visible: () => visible })
    const before = s.calls.watches + s.calls.reads
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: 1 }, text: 'Hello. ' } }])
    await s.time.pass(WATCH_EVERY_MS * 4)
    check('a hidden tab makes no call', s.calls.watches + s.calls.reads === before)
    visible = true
    await s.sync.watch()
    await s.time.settle()
    check('shown again, it checks at once and takes the change in', cleanText(s.page.state.doc).startsWith('Hello. '))
    s.sync.stop()
  }

  // ── An ended connection ────────────────────────────────────────────────────
  {
    const s = await open({ storage: memory() })
    fakeDocs.failNext('expired', 5)
    s.type(0, (t) => `${t} Still here.`)
    await s.time.pass(2500)
    const kept = s.sync.snapshot.kept
    check('an ended connection says Reconnect Google and stops writing', s.sync.snapshot.problem === 'Reconnect Google' && kept?.where === 'google' && kept.write === false)
    check('what was typed is still in the editor', cleanText(s.page.state.doc).includes('Still here.'))
    s.sync.stop()
  }

  // ── Held marks carried onto a changed paragraph ────────────────────────────
  {
    const base: Omit<ParagraphBlock, 'runs'> = { type: 'paragraph', id: 'b', style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0 }
    const mine: ParagraphBlock = { ...base, runs: [{ text: 'He was ' }, { text: 'a very good', suggestion: { id: 'h1', kind: 'delete', held: true } }, { text: 'my first', suggestion: { id: 'h1', kind: 'insert', held: true } }, { text: ' teacher', comments: ['held-c9', 'google-1'] }, { text: '.' }] }
    const their = (text: string): ParagraphBlock => ({ ...base, id: 't1', runs: [{ text, bold: true }] })
    const after = carryHeld(mine, their('He was a very good teacher. I owe him.'))
    check('a change after the held words: they are carried, on their copy’s own style', after?.runs.map((r) => r.text).join('|') === 'He was |a very good|my first| teacher|. I owe him.' && after.runs[1].suggestion?.held === true && after.runs[1].bold === true && after.runs[3].comments?.join() === 'held-c9', after?.runs)
    check('the block keeps my id', after?.id === 'b')
    const before = carryHeld(mine, their('Honestly, he was a very good teacher.'))
    check('a change before them: carried, moved along', before?.runs.map((r) => r.text).join('|') === 'Honestly, he was |a very good|my first| teacher|.', before?.runs)
    check('a change to the held words themselves cannot be carried', carryHeld(mine, their('He was a good teacher.')) === undefined)
    check('a change to the words a held comment is on cannot be carried', carryHeld({ ...base, runs: [{ text: 'He was a ' }, { text: 'teacher', comments: ['held-c9'] }, { text: '.' }] }, their('He was a mentor.')) === undefined)
    const insertOnly: ParagraphBlock = { ...base, runs: [{ text: 'He was a teacher.' }, { text: ' I owe him.', suggestion: { id: 'h2', kind: 'insert', held: true } }] }
    const end = carryHeld(insertOnly, their('Mr. Liao was a teacher.'))
    check('a held insertion at the end stays at the end', end?.runs.map((r) => r.text).join('|') === 'Mr. Liao was a teacher.| I owe him.', end?.runs)
    check('the doc’s text of the carried block is theirs exactly', cleanText(withoutHeld({ blocks: [end!] })) === 'Mr. Liao was a teacher.')
  }

  // ── Platinum's own dated copy ──────────────────────────────────────────────
  {
    const db = tinyDb()
    const caller = { userId: 'member-1', firmId: 'firm-1' } as never
    const row = { id: 'essay-1', firm_id: 'firm-1', student_id: 'student-1', name: 'Personal statement', drive_file_id: 'doc-1', drive_url: null, google_doc_owner: 'member-1', current_version_id: null as string | null, updated_at: 't0' }
    db.tables.documents.push({ ...row })
    const docOf = (text: string): EssayDoc => ({ revision: 'r1', blocks: text.split('\n').map((t, i) => ({ type: 'paragraph' as const, id: `p${i}`, style: 'normal' as const, align: 'left' as const, lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: t ? [{ text: t }] : [] })) })

    check('an empty doc with no version makes no copy', (await copyEssayDoc(caller, db.client as never, row, docOf(''))) === undefined && db.tables.essay_versions.length === 0)
    const first = await copyEssayDoc(caller, db.client as never, row, docOf('I fixed a radio.'))
    check('changed text makes one version, from Google, and the essay points at it', db.tables.essay_versions.length === 1 && db.tables.essay_versions[0].source === 'google' && db.tables.documents[0].current_version_id === first?.currentVersionId && db.tables.essay_versions[0].word_count === 4)
    const rowNow = { ...row, current_version_id: first!.currentVersionId }
    check('the same text again makes nothing', (await copyEssayDoc(caller, db.client as never, rowNow, docOf('I fixed a radio.'))) === undefined && db.tables.essay_versions.length === 1)
    const withSuggestion: EssayDoc = { revision: 'r2', blocks: [{ ...docOf('x').blocks[0], runs: [{ text: 'I fixed a radio.' }, { text: ' Twice.', suggestion: { id: 's1', kind: 'insert' } }] } as ParagraphBlock] }
    check('words only suggested are not in the copy: nothing new', (await copyEssayDoc(caller, db.client as never, rowNow, withSuggestion)) === undefined && db.tables.essay_versions.length === 1)
    // Two copies of one change at once: both read the same current version.
    const [a, b] = await Promise.all([copyEssayDoc(caller, db.client as never, rowNow, docOf('I fixed two radios.')), copyEssayDoc(caller, db.client as never, rowNow, docOf('I fixed two radios.'))])
    check('two copies at once keep one version', db.tables.essay_versions.length === 2 && [a, b].filter(Boolean).length === 1, db.tables.essay_versions.length)
    check('and the essay points at the one kept', db.tables.essay_versions.some((v) => v.id === db.tables.documents[0].current_version_id && v.body === 'I fixed two radios.'))
    check('the version names nobody when Google does not say who', db.tables.essay_versions.every((v) => v.author_user == null && v.author_student_id == null))

    // While the doc is being written, copies are spaced.
    const current = db.tables.essay_versions.find((v) => v.id === db.tables.documents[0].current_version_id)!
    const at = Date.parse('2026-12-01T10:00:00Z')
    current.created_at = new Date(at).toISOString()
    const rowLater = { ...row, current_version_id: current.id }
    const before = db.tables.essay_versions.length
    check('a write a moment after the last copy keeps no new copy', (await copyEssayDoc(caller, db.client as never, rowLater, docOf('I fixed three radios.'), undefined, { spaced: true, now: at + 5000 })) === undefined && db.tables.essay_versions.length === before)
    check('once the gap has passed it does', Boolean(await copyEssayDoc(caller, db.client as never, rowLater, docOf('I fixed three radios.'), undefined, { spaced: true, now: at + COPY_EVERY_MS + 1 })) && db.tables.essay_versions.length === before + 1)
    current.created_at = new Date(at).toISOString()
    const newest = db.tables.essay_versions.find((v) => v.id === db.tables.documents[0].current_version_id)!
    newest.created_at = new Date(at).toISOString()
    check('the read after the writing settles is not spaced: it keeps the copy at once', Boolean(await copyEssayDoc(caller, db.client as never, { ...row, current_version_id: newest.id }, docOf('I fixed four radios.'), undefined, { now: at + 5000 })))
  }

  // ── What a write request may name ──────────────────────────────────────────
  {
    const range = { startIndex: 1, endIndex: 5 }
    check('a style the editor sets is taken', editRequest.safeParse({ updateTextStyle: { range, textStyle: { bold: true }, fields: 'bold' } }).success && editRequest.safeParse({ updateParagraphStyle: { range, paragraphStyle: { alignment: 'CENTER' }, fields: 'alignment,lineSpacing' } }).success)
    check('a field mask naming a style the editor never reads is refused', !editRequest.safeParse({ updateTextStyle: { range, textStyle: {}, fields: 'foregroundColor,smallCaps,baselineOffset' } }).success && !editRequest.safeParse({ updateTextStyle: { range, textStyle: {}, fields: 'bold,foregroundColor' } }).success)
    check('a paragraph mask takes no text field, and no mask is empty or everything', !editRequest.safeParse({ updateParagraphStyle: { range, paragraphStyle: {}, fields: 'bold' } }).success && !editRequest.safeParse({ updateTextStyle: { range, textStyle: {}, fields: '*' } }).success && !editRequest.safeParse({ updateTextStyle: { range, textStyle: {}, fields: '' } }).success)
  }

  // ── Today's check ──
  {
    const row = (id: string, modified: string | null) => ({ id, firm_id: 'firm-1', student_id: 'student-1', name: id, drive_file_id: `doc-${id}`, drive_url: null, google_doc_owner: 'member-1', current_version_id: null, updated_at: 't0', drive_modified_at: modified })
    const calls: string[] = []
    const lost = new Error('reconnect')
    const deps = (over: Partial<CheckDeps> = {}): CheckDeps => ({
      state: async (r) => (calls.push(`state ${r.id}`), { version: '2', modifiedAt: '2026-12-01T10:00:00.000Z' }),
      copy: async (r) => (calls.push(`copy ${r.id}`), true),
      stamp: async (r, state) => void calls.push(`stamp ${r.id}${state ? ' moved' : ''}`),
      gone: (e) => e === lost,
      ...over,
    })
    let out = await checkDocs([row('a', '2026-12-01T10:00:00Z'), row('b', '2026-11-30T10:00:00Z'), row('c', null)], deps())
    check('an unchanged doc is not read, only marked as looked at', calls.includes('stamp a') && !calls.includes('copy a'))
    check('a changed doc, and one never looked at, are read and copied', calls.includes('copy b') && calls.includes('copy c') && out.checked === 3 && out.copied === 2, out)
    calls.length = 0
    out = await checkDocs([row('a', null)], deps({ copy: async () => false }))
    check('a doc that moved with the same text makes no copy and remembers the new time', out.copied === 0 && calls.includes('stamp a moved'))
    calls.length = 0
    out = await checkDocs([row('a', null), row('b', null)], deps({ state: async (r) => (r.id === 'a' ? Promise.reject(new Error('gone from Drive')) : { version: '2' }) }))
    check('a doc that fails is marked and passed over; the next is still checked', calls.includes('stamp a') && calls.includes('copy b') && out.checked === 1, calls)
    calls.length = 0
    const many = Array.from({ length: 12 }, (_, i) => row(`e${i}`, null))
    out = await checkDocs(many, deps({ state: async () => Promise.reject(lost) }))
    check('a lost Google connection stops the check: no later doc is tried, nothing is marked', out.checked === 0 && calls.length === 0, calls)
    check('one check looks at 20 docs at most', CHECK_MAX === 20)
  }

  // ── Leaving the page ───────────────────────────────────────────────────────
  {
    const s = await open()
    s.type(2, (t) => `${t} It was a capacitor.`)
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: 1 }, text: 'Dear reader. ' } }])
    const left = s.sync.leave(true)
    // The editor is taken off the page while the write is on its way: from here it answers an empty document.
    s.page.state.doc = { blocks: [] }
    await left
    await s.time.settle()
    s.sync.stop()
    check('leaving with unsent typing while the doc moved on writes the typing and deletes nothing', s.text().startsWith('Dear reader. The first radio') && s.text().includes('Saturdays') && s.text().includes('It was a capacitor.'), s.text())
    check('no write of it removes text', !JSON.stringify(s.calls.writes).includes('deleteContentRange'), s.calls.writes)
    await s.time.pass(60_000)
    check('and nothing more is sent after the page is gone', s.text().includes('It was a capacitor.') && s.text().includes('Saturdays'))
  }
  {
    const s = await open()
    s.page.state.doc = { blocks: [] }
    s.sync.changed()
    await s.sync.leave(true)
    await s.time.pass(10_000)
    check('an editor that answers an empty document is never written to the doc', s.calls.writes.length === 0 && s.text() === P.join('\n'), s.text())
    s.sync.stop()
  }

  // ── A write Google keeps refusing ──────────────────────────────────────────
  {
    const s = await open({ wrap: (b) => ({ read: b.read, write: async (id) => ({ ...(await b.read(id)), moved: true }) }) })
    s.type(1, (t) => `${t} More.`)
    const readsBefore = s.calls.reads
    await s.time.pass(5 * 60_000)
    const writes = s.calls.reads - readsBefore
    check('a change that is refused every time is tried a few times a minute at most, not without end', writes > 0 && writes <= 40, writes)
    check('and the person is told it was not written', s.sync.snapshot.state === 'failed' && s.sync.snapshot.problem === STUCK, s.sync.snapshot)
    const before = s.calls.reads
    s.type(1, (t) => `${t} And more.`)
    await s.time.pass(4000)
    check('typing on does not start it again before its wait is over', s.calls.reads - before <= 1, s.calls.reads - before)
    s.sync.stop()
  }

  // ── A waiting paragraph they change twice ──────────────────────────────────
  {
    const s = await open()
    s.page.state.caret = paragraphs(s.page.state.doc)[2].id
    const at = paragraphs(s.page.state.doc)[2].at!.start
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: at }, text: 'Truly. ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    fakeDocs.other(s.googleId, student, [{ insertText: { location: { index: at }, text: 'Really. ' } }])
    await s.time.pass(WATCH_EVERY_MS)
    check('a paragraph the caret rests in, changed twice by someone else, is no conflict: I never typed in it', s.sync.snapshot.conflicts.length === 0, s.sync.snapshot.conflicts)
    s.page.state.caret = paragraphs(s.page.state.doc)[0].id
    s.sync.caretMoved(s.page.state.caret)
    check('and both their changes come in when the caret leaves', cleanText(s.page.state.doc).includes('Really. Truly. It took me four Saturdays'), cleanText(s.page.state.doc))
    await s.time.pass(4000)
    check('nothing of it is written back', s.calls.writes.length === 0 && s.text().includes('Really. Truly. It took'), s.calls.writes)
    s.sync.stop()
  }

  // ── A paragraph I changed and they deleted ─────────────────────────────────
  {
    const s = await open()
    const second = paragraphs(s.page.state.doc)[1]
    s.type(1, (t) => t.replace('mostly', 'usually'))
    fakeDocs.other(s.googleId, student, [{ deleteContentRange: { range: { startIndex: second.at!.start, endIndex: second.at!.end } } }])
    await s.time.pass(8000)
    const open1 = s.sync.snapshot.conflicts
    if (open1.length === 1 && !open1[0].theirs) {
      check('a paragraph I changed and they deleted waits for my pick, and is not written back before it', !s.text().includes('repair stall'), s.text())
      s.sync.resolve(open1[0].blockId, 'mine')
      await s.time.pass(8000)
      check('keeping mine then writes it', s.text().includes('usually sweeping'), s.text())
    } else {
      check('a paragraph I changed and they deleted waits for my pick', false, { conflicts: open1, text: s.text() })
    }
    s.sync.stop()
  }

  // ── Signing out ────────────────────────────────────────────────────────────
  {
    const storage = memory()
    const s = await open({ storage })
    s.type(0, (t) => `${t} Unsent.`)
    await s.time.pass(500)
    check('unsent typing is kept on this device', storage.kept.size === 1)
    s.sync.forget()
    await s.sync.leave(true)
    await s.time.pass(10_000)
    check('after signing out nothing of the essay is on the device, and leaving the page does not put it back', storage.kept.size === 0 && s.calls.writes.length === 0, [...storage.kept.keys()])
  }

  // ── A comment anchored on the paragraph I am typing in ─────────────────────
  {
    const s = await open()
    const base = s.page.state.doc
    const mine = typed(base, 1, (t) => `${t} More.`)
    const target = paragraphs(base)[1]
    const theirs: EssayDoc = { ...base, blocks: base.blocks.map((b) => (b === target ? { ...target, runs: target.runs.map((r) => ({ ...r, comments: ['c1'] })) } : b)) }
    const merged = mergeIncoming({ base, mine, theirs })
    check('a comment someone anchors on words they did not change is no conflict with my typing there', merged.conflicts.length === 0 && cleanText(merged.doc).includes('sweeping. More.'), merged.conflicts)
    s.sync.stop()
  }

  console.log(failed === 0 ? `\nAll ${passed} essay sync checks passed.` : `\n${failed} of ${passed + failed} essay sync checks FAILED.`)
  if (failed > 0) process.exit(1)
}

// ── Two tables, as much of the database client as the copy uses ──────────────

type Rec = Record<string, unknown> & { id: string }
function tinyDb() {
  const tables: Record<'documents' | 'essay_versions' | 'students', Rec[]> = { documents: [], essay_versions: [], students: [] }
  let n = 0
  const from = (name: keyof typeof tables) => {
    const filters: ((r: Rec) => boolean)[] = []
    let action: { kind: 'select' } | { kind: 'insert'; row: Rec } | { kind: 'update'; patch: Record<string, unknown> } | { kind: 'delete' } = { kind: 'select' }
    const run = async () => {
      // A real request takes a moment: two copies started together both read before either writes.
      await new Promise<void>((r) => setImmediate(r))
      if (action.kind === 'insert') {
        const row = { ...action.row, id: `v${++n}` }
        tables[name].push(row)
        return [row]
      }
      const hit = tables[name].filter((r) => filters.every((f) => f(r)))
      if (action.kind === 'update') for (const r of hit) Object.assign(r, action.patch, { updated_at: `t${++n}` })
      if (action.kind === 'delete') tables[name] = tables[name].filter((r) => !hit.includes(r))
      return hit
    }
    const q = {
      select: () => q,
      insert: (row: Rec) => ((action = { kind: 'insert', row }), q),
      update: (patch: Record<string, unknown>) => ((action = { kind: 'update', patch }), q),
      delete: () => ((action = { kind: 'delete' }), q),
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), q),
      is: (column: string, value: unknown) => (filters.push((r) => (r[column] ?? null) === value), q),
      maybeSingle: async () => ({ data: (await run())[0] ?? null, error: null }),
      single: async () => ({ data: (await run())[0] ?? null, error: null }),
      then: (done: (value: { data: Rec[]; error: null }) => unknown) => run().then((data) => done({ data, error: null })),
    }
    return q
  }
  return { tables, client: { from } }
}

void main()
