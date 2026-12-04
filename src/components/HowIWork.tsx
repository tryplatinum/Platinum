// Settings, "How I work": what the signed-in counselor tells the assistant, and
// what the app has counted about how they work. It reads and writes only that
// person's own profile (src/services/profile.ts); nobody else in the firm, the
// owner included, can read it.
//
// One page, three parts:
//   In your words   one free box
//   How you write   up to three messages they paste as examples of their style
//   What it has learned   every counted value as a sentence, each with Forget this
// and, when there are any, the kinds of observation they asked not to hear
// ("Stopped: …" with Turn back on).
//
// A save that did not land says so and keeps what was typed.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LANGUAGE_LABEL } from '../lib/importStudents'
import { NOTHING_LEARNED, OBSERVATION_LABEL, learnedSentences } from '../lib/profile/sentences'
import { FORGET_DAYS, SAMPLES_MAX, SAMPLE_TEXT_MAX, STATED_WORDS_MAX, type LearnedKey, type StatedProfile, type StoppedKind, type WritingSample } from '../lib/profile/types'
import { forget, forgetEverything, saveStated, useProfile, useProfileKept, useProfileReady } from '../services/profile'
import { useData } from '../store/store'
import type { Language } from '../types'
import { Button, Field, RuledHeading, Section, Skeleton, cx, inputBase, textareaClass, useConfirm, useToast } from './ui'

export const HOW_I_WORK_PRIVATE = 'Only you see this.'
export const HOW_I_WORK_PATH = '/app/settings?section=how'
const NOT_SAVED = 'This was not saved. Check your connection and try again.'

const LANGUAGES = Object.keys(LANGUAGE_LABEL) as Language[]

export function HowIWork() {
  const ready = useProfileReady()
  const profile = useProfile()
  if (!ready) {
    return (
      <Section title="How I work" sub={HOW_I_WORK_PRIVATE}>
        <div className="flex flex-col gap-3" role="status" aria-label="Opening How I work">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      </Section>
    )
  }
  return (
    <div data-how-i-work className="flex flex-col gap-12">
      <Told stated={profile.stated} />
      <Learned />
      <Stopped stopped={profile.stated.stopped} />
    </div>
  )
}

// ── What the counselor types ────────────────────────────────────────────────

const sameSamples = (a: readonly WritingSample[], b: readonly WritingSample[]) => a.length === b.length && a.every((s, i) => s.text === b[i].text && s.to === b[i].to && s.language === b[i].language)

function Told({ stated }: { stated: StatedProfile }) {
  const toast = useToast()
  const [words, setWords] = useState(stated.words)
  const [samples, setSamples] = useState<WritingSample[]>(stated.samples)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  // A sample with nothing in it is not kept.
  const kept = samples.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text)
  const unchanged = words.trim() === stated.words.trim() && sameSamples(kept, stated.samples)
  const patchSample = (index: number, patch: Partial<WritingSample>) => setSamples(samples.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  const save = async () => {
    setProblem(undefined)
    setBusy(true)
    const ok = await saveStated({ words: words.trim(), samples: kept })
    setBusy(false)
    if (!ok) return setProblem(NOT_SAVED)
    setSamples(kept)
    toast('Saved.')
  }

  return (
    <Section
      title="How I work"
      sub={HOW_I_WORK_PRIVATE}
      footer={
        // Shown only once something changed: a Save that cannot be pressed says nothing.
        unchanged && !problem ? undefined : (
          <>
            {problem && (
              <p role="alert" className="text-caption mr-auto min-w-0 text-bad">
                {problem}
              </p>
            )}
            <Button
              onClick={() => {
                setWords(stated.words)
                setSamples(stated.samples)
                setProblem(undefined)
              }}
            >
              Cancel
            </Button>
            {/* After a save that did not land the store already holds what was typed, so "unchanged" cannot be trusted: Save stays. */}
            <Button variant="primary" busy={busy} disabled={unchanged && !problem} onClick={() => void save()}>
              Save
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-8">
        <div>
          <Field label="Anything the assistant should know about how you work">
            <textarea className={cx(textareaClass, 'min-h-32')} maxLength={STATED_WORDS_MAX} value={words} onChange={(e) => setWords(e.target.value)} aria-describedby="how-words-hint" />
          </Field>
          <p id="how-words-hint" className="text-caption mt-1 flex flex-wrap justify-between gap-x-4 text-muted">
            <span>For example: how often you meet students, when families hear from you, what you never want drafted.</span>
            {words.length > STATED_WORDS_MAX - 200 && (
              <span className="nums" aria-live="polite">
                {words.length} of {STATED_WORDS_MAX}
              </span>
            )}
          </p>
        </div>

        <div>
          <RuledHeading
            level={3}
            count={samples.length ? `${samples.length} of ${SAMPLES_MAX}` : undefined}
            action={
              samples.length < SAMPLES_MAX ? (
                <Button variant="text" onClick={() => setSamples([...samples, { text: '', to: 'parent', language: 'en' }])}>
                  Add a message
                </Button>
              ) : undefined
            }
          >
            How you write
          </RuledHeading>
          <p className="text-caption mt-3 text-muted">
            Paste up to three messages you sent, as examples of how you write. They are given to the AI that drafts for you, as examples of your style and nothing else. It is best to take real names out first.
          </p>
          {samples.map((sample, index) => (
            <div key={index} data-writing-sample className="border-b border-line py-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <select className={inputBase} aria-label={`Message ${index + 1}: who it was to`} value={sample.to} onChange={(e) => patchSample(index, { to: e.target.value as WritingSample['to'] })}>
                  <option value="parent">To a parent</option>
                  <option value="student">To a student</option>
                </select>
                <select className={inputBase} aria-label={`Message ${index + 1}: language`} value={sample.language} onChange={(e) => patchSample(index, { language: e.target.value as Language })}>
                  {LANGUAGES.map((language) => (
                    <option key={language} value={language}>
                      {LANGUAGE_LABEL[language]}
                    </option>
                  ))}
                </select>
                <Button variant="danger" className="ml-auto" onClick={() => setSamples(samples.filter((_, i) => i !== index))} aria-label={`Remove message ${index + 1}`}>
                  Remove
                </Button>
              </div>
              <textarea
                className={cx(textareaClass, 'min-h-28')}
                maxLength={SAMPLE_TEXT_MAX}
                value={sample.text}
                onChange={(e) => patchSample(index, { text: e.target.value })}
                aria-label={sample.to === 'parent' ? `Message ${index + 1}: a message you sent a parent` : `Message ${index + 1}: a message you sent a student`}
                placeholder={sample.to === 'parent' ? 'A message you sent a parent' : 'A message you sent a student'}
              />
              {sample.text.length > SAMPLE_TEXT_MAX - 200 && (
                <p className="nums text-caption mt-1 text-right text-muted" aria-live="polite">
                  {sample.text.length} of {SAMPLE_TEXT_MAX}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </Section>
  )
}

// ── What the code counted ───────────────────────────────────────────────────

function Learned() {
  const { learned } = useProfile()
  const students = useData().students
  const confirm = useConfirm()
  const toast = useToast()
  const [busy, setBusy] = useState<LearnedKey | 'all'>()
  const [problem, setProblem] = useState<string>()
  const sentences = learnedSentences(learned, students)

  const forgetOne = async (key: LearnedKey) => {
    setProblem(undefined)
    setBusy(key)
    const ok = await forget(key)
    setBusy(undefined)
    if (!ok) setProblem('That was not removed. Check your connection and try again.')
  }
  const forgetAll = async () => {
    setProblem(undefined)
    if (!(await confirm({ title: 'Forget everything?', body: 'This deletes what Platinum counted about how you work, its record of which students you worked on each day, and what the assistant noticed. What you typed above stays. It cannot be undone.', action: 'Forget everything' }))) return
    setBusy('all')
    const ok = await forgetEverything()
    setBusy(undefined)
    if (ok) toast('Removed.')
    else setProblem('Nothing was removed. Check your connection and try again.')
  }

  return (
    <Section
      title="What it has learned"
      count={sentences.length || undefined}
      sub="Counted by Platinum from your firm’s own records. No AI writes these."
      action={
        <Button variant="danger" busy={busy === 'all'} onClick={() => void forgetAll()}>
          Forget everything
        </Button>
      }
    >
      {sentences.length === 0 ? (
        <p data-nothing-learned className="text-body border-b border-line pb-4 text-muted">
          {NOTHING_LEARNED}
        </p>
      ) : (
        <ul data-learned>
          {sentences.map((sentence) => (
            <li key={sentence.key} className="flex min-h-12 flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2">
              <span className="text-body min-w-0 flex-1 basis-56">{sentence.text}</span>
              <Button variant="text" busy={busy === sentence.key} disabled={busy !== undefined} onClick={() => void forgetOne(sentence.key)} aria-label={`Forget this: ${sentence.text}`}>
                Forget this
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-caption mt-3 text-muted">A value you forget is not counted again for {FORGET_DAYS} days.</p>
      {problem && (
        <p role="alert" className="text-caption mt-1 text-bad">
          {problem}
        </p>
      )}
    </Section>
  )
}

// ── What they asked not to hear ─────────────────────────────────────────────
// Filled by Today's line ("Not useful", "Stop these") and by three dismissals in
// a row. Here each can be turned back on.

function Stopped({ stopped }: { stopped: StoppedKind[] }) {
  const students = useData().students
  const [problem, setProblem] = useState<string>()
  if (!stopped.length) return null
  const turnOn = async (item: StoppedKind) => {
    setProblem(undefined)
    const ok = await saveStated({ stopped: stopped.filter((s) => !(s.kind === item.kind && s.studentId === item.studentId)) })
    if (!ok) setProblem(NOT_SAVED)
  }
  return (
    <Section title="Stopped" count={stopped.length} sub="Things the assistant no longer brings up.">
      <ul data-stopped>
        {stopped.map((item) => {
          const student = item.studentId ? students.find((s) => s.id === item.studentId) : undefined
          // A stop for a student who has since left the firm has nothing to name.
          const text = `Stopped: ${OBSERVATION_LABEL[item.kind]}${item.studentId ? ` (${student ? student.firstName : 'a student no longer here'})` : ''}`
          return (
            <li key={`${item.kind}:${item.studentId ?? ''}`} className="flex min-h-12 flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2">
              <span className="text-body min-w-0 flex-1 basis-56">
                {text}
                {/* Nobody pressed "Stop these" for this one: say why it is here. */}
                {item.auto && <span className="text-caption block text-muted">It stopped by itself after you dismissed it three times in a row.</span>}
              </span>
              <Button variant="text" onClick={() => void turnOn(item)} aria-label={`Turn back on: ${OBSERVATION_LABEL[item.kind]}`}>
                Turn back on
              </Button>
            </li>
          )
        })}
      </ul>
      {problem && (
        <p role="alert" className="text-caption mt-1 text-bad">
          {problem}
        </p>
      )}
    </Section>
  )
}

// ── The one offer in the assistant's empty thread ───────────────────────────

// Once the offer has been drawn it is recorded as made, so it is not drawn in a
// later session. It stays on screen for the rest of this one.
let offeredHere = false

/** True when the assistant's empty thread should offer "Tell me how you work". */
export function useHowIWorkOffer(): boolean {
  const kept = useProfileKept()
  const offered = useProfile().stated.offered
  // Not offered where nothing typed there could be kept.
  return kept === true && (!offered || offeredHere)
}

/** "Tell me how you work": opens the section. It does not interview in chat. */
export function HowIWorkOffer({ onGo }: { onGo?: () => void }) {
  useEffect(() => {
    if (offeredHere) return
    offeredHere = true
    void saveStated({ offered: true })
  }, [])
  return (
    <Link data-how-offer to={HOW_I_WORK_PATH} onClick={onGo} className="row text-body flex min-h-12 items-center border-b border-line py-2 text-left text-accent hover:underline">
      Tell me how you work
    </Link>
  )
}
