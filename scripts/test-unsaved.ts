// Offline checks for the notes kept on this device while "Log a meeting" is
// open (src/lib/unsaved.ts). No browser, no network: the storage is a Map.

import { NEW_MEETING_DRAFT, clearDraft, clearDrafts, draftKey, latestDraft, readDraft, writeDraft, type DraftStorage } from '../src/lib/unsaved'

let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`)
}

function memory(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    get length() {
      return map.size
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  }
}

const DAY = 24 * 60 * 60 * 1000
const now = Date.UTC(2026, 11, 3)

{
  const a = draftKey('firm-1', 'stu-1')
  check('a meeting not on the schedule has its own key', a.endsWith(`.stu-1.${NEW_MEETING_DRAFT}`), a)
  check('a scheduled meeting is a different key', draftKey('firm-1', 'stu-1', 'meet-9') !== a)
  check('another student is a different key', draftKey('firm-1', 'stu-2') !== a)
  check('another firm is a different key', draftKey('firm-2', 'stu-1') !== a)
}

{
  const store = memory()
  const key = draftKey('firm-1', 'stu-1')
  check('nothing kept reads as nothing', readDraft(key, now, store) === undefined)
  check('a draft is kept', writeDraft(key, { notes: 'Essay draft due Friday.\n\nAsk about the SAT.', title: 'Check-in', heldOn: '2026-12-02', mode: 'tasks' }, now, store))
  const back = readDraft(key, now + 1000, store)
  check('…and comes back whole, line breaks and all', back?.notes === 'Essay draft due Friday.\n\nAsk about the SAT.' && back.title === 'Check-in' && back.heldOn === '2026-12-02' && back.mode === 'tasks' && back.savedAt === now, JSON.stringify(back))
  writeDraft(key, { notes: 'Changed.' }, now + 2000, store)
  check('typing again replaces it, one draft a key', store.map.size === 1 && readDraft(key, now + 3000, store)?.notes === 'Changed.')
  writeDraft(key, { notes: '   \n ' }, now + 4000, store)
  check('blank notes are not a draft: the key is removed', store.map.size === 0)
  writeDraft(key, { notes: 'Kept.' }, now, store)
  clearDraft(key, store)
  check('clearing removes it', readDraft(key, now, store) === undefined && store.map.size === 0)
}

{
  const store = memory()
  const key = draftKey('firm-1', 'stu-1')
  writeDraft(key, { notes: 'Old notes.' }, now - 31 * DAY, store)
  check('a draft older than 30 days is dropped when read', readDraft(key, now, store) === undefined && store.map.size === 0)
  writeDraft(key, { notes: 'Recent notes.' }, now - 29 * DAY, store)
  check('one from 29 days ago is still there', readDraft(key, now, store)?.notes === 'Recent notes.')
  store.setItem(key, 'not json')
  check('something unreadable reads as nothing and does not throw', readDraft(key, now, store) === undefined)
  store.setItem(key, JSON.stringify({ notes: 12, savedAt: now }))
  check('the wrong shape reads as nothing', readDraft(key, now, store) === undefined)
  store.setItem(key, JSON.stringify({ notes: 'Fine.', heldOn: 'tomorrow', mode: 'everything', savedAt: now }))
  const odd = readDraft(key, now, store)
  check('a date or mode it does not know is left out, the notes kept', odd?.notes === 'Fine.' && odd.heldOn === undefined && odd.mode === undefined)
}

{
  const full: DraftStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => { throw new Error('full') }, removeItem: () => {} }
  check('storage that refuses is reported, not thrown', writeDraft('k', { notes: 'x' }, now, full) === false)
  check('with no storage nothing is kept and nothing throws', writeDraft('k', { notes: 'x' }, now, undefined) === false && readDraft('k', now, undefined) === undefined)
}

{
  const store = memory()
  writeDraft(draftKey('firm-1', 'stu-1'), { notes: 'First.' }, now, store)
  writeDraft(draftKey('firm-1', 'stu-2', 'meet-4'), { notes: 'Second, later.' }, now + 5000, store)
  writeDraft(draftKey('firm-2', 'stu-9'), { notes: 'Another firm, latest of all.' }, now + 9000, store)
  store.setItem('platinum.getting-started.hidden.firm-1', '1')
  const last = latestDraft('firm-1', now + 10000, store)
  check('the latest draft of a firm names its student and meeting', last?.studentId === 'stu-2' && last.meetingId === 'meet-4' && last.draft.notes === 'Second, later.', JSON.stringify(last))
  check('…and never another firm’s', latestDraft('firm-3', now, store) === undefined)
  clearDraft(draftKey('firm-1', 'stu-2', 'meet-4'), store)
  const then = latestDraft('firm-1', now + 10000, store)
  check('a meeting not on the schedule has no meeting id', then?.studentId === 'stu-1' && then.meetingId === undefined)
  clearDrafts('firm-1', store)
  check('clearing one firm leaves the other firm and everything else', store.map.size === 2 && readDraft(draftKey('firm-2', 'stu-9'), now, store) !== undefined && store.getItem('platinum.getting-started.hidden.firm-1') === '1')
  clearDrafts(undefined, store)
  check('sign-out clears every draft and nothing else', store.map.size === 1 && store.getItem('platinum.getting-started.hidden.firm-1') === '1')
}

if (failed) {
  console.error(`${failed} unsaved-notes check(s) failed.`)
  process.exit(1)
}
console.log('All unsaved-notes checks passed.')
