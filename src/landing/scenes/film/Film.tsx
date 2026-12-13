// Scene 2, "After the meeting": one page of notes becomes four drafts and a
// parent letter. Three beats switch on the section's `data-step` (CSS does the
// moving); `onScroll` only keeps the few discrete values CSS cannot: how many
// phrases are underlined, the clock's minute, and the letter's language.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnSceneScroll } from '../../contract'
import { Scene } from '../../engine/Theater'
import { Pick } from '../../parts/Pick'
import { clamp, still } from '../../parts/motion'
import { scramble } from '../../parts/scramble'
import { useTilt } from '../../parts/useTilt'
import { DRAFTS, FILM, LANGS, NOTES, SCENES, SCRAMBLE, UPDATE, updateText, type Lang, type PhraseId } from '../../story'
import './film.css'

const PHRASES = NOTES.flat().filter((part) => typeof part !== 'string')
const PHRASE_TEXT = new Map(PHRASES.map((p) => [p.id, p.text]))
const LANG_OPTIONS = LANGS.map((l) => ({ id: l.id, label: l.label, lang: l.id }))
/** The letter's foot, by sentence: a narrow screen keeps the first. */
const FOOT = FILM.letterFoot.split(/(?<=\.)\s+/)

function Letter({ lang, setLang }: { lang: Lang; setLang: (lang: Lang) => void }) {
  const box = useRef<HTMLParagraphElement>(null)
  const shown = useRef<Lang | null>(null)
  useEffect(() => {
    const first = shown.current === null
    shown.current = lang
    if (first || still() || !box.current) return
    return scramble([...box.current.querySelectorAll<HTMLElement>('[data-t]')], SCRAMBLE[lang], 650)
  }, [lang])
  return (
    <div className="paper letter item" data-beat="3">
      <div className="head">
        <b>{FILM.letterTo}</b>
        <Pick label={FILM.langLabel} options={LANG_OPTIONS} value={lang} onPick={setLang} />
      </div>
      {/* What is seen scrambles as the language changes; a screen reader gets the settled text beside it. */}
      <p className="txt" ref={box} lang={lang} aria-hidden="true">
        {UPDATE[lang].map((part, i) =>
          typeof part === 'string' ? (
            <span key={`${lang}-${i}`} data-t={part}>
              {part}
            </span>
          ) : (
            <span key={`${lang}-${i}`} className="fact">
              {part[0]}
            </span>
          ),
        )}
      </p>
      <p className="sr" lang={lang}>
        {updateText(lang)}
      </p>
      <p className="foot">
        <span>{FOOT[0]} </span>
        <span className="more">{FOOT.slice(1).join(' ')}</span>
      </p>
    </div>
  )
}

function Caption({ n, className }: { n: 0 | 1 | 2; className: string }) {
  const beat = FILM.beats[n]
  return (
    <div className={`cap ${className} c${n + 1}`}>
      {'kickerTouch' in beat ? (
        <p className="kicker">
          <span className="k-pointer">{beat.kicker}</span>
          <span className="k-touch">{beat.kickerTouch}</span>
        </p>
      ) : (
        <p className="kicker">{beat.kicker}</p>
      )}
      <h2>
        {beat.head} <em>{beat.tail}</em>
      </h2>
    </div>
  )
}

export default function Film() {
  const [step, setStep] = useState(0)
  const [lit, setLit] = useState(0)
  const [lang, setLang] = useState<Lang>('en')
  const [hot, setHot] = useState<PhraseId>()
  const chosen = useRef(false)
  const section = useRef<HTMLElement | null>(null)
  const first = useCallback((node: HTMLElement | null) => {
    section.current = node?.closest('section') ?? null
  }, [])
  useTilt(section)

  const onScroll = useCallback<OnSceneScroll>((p, s) => {
    setStep(s)
    setLit(s === 0 ? 0 : s === 1 ? Math.ceil(clamp((p - 0.08) / 0.2) * PHRASES.length) : PHRASES.length)
    if (chosen.current || still()) return
    if (s < 3) setLang('en')
    else {
      const q = (p - 0.68) / 0.32
      setLang(q < 0.3 ? 'en' : q < 0.62 ? 'zh-Hant' : 'zh-Hans')
    }
  }, [])
  const pick = (next: Lang) => {
    chosen.current = true
    setLang(next)
  }

  let phrase = -1
  return (
    <Scene {...SCENES.after} className="film dark" label={FILM.label} onScroll={onScroll}>
      <div className="glow" ref={first} aria-hidden="true" />
      <div className="clock" aria-hidden="true">
        {FILM.clockPrefix}{Math.max(1, step)}
      </div>
      <div className="world">
        <Caption n={0} className="side" />
        <div className="paper note item">
          <div className="head">
            <b>{FILM.student}</b>
            <span>{FILM.meeting}</span>
          </div>
          <ul aria-label={FILM.notesLabel}>
            {NOTES.map((line, i) => (
              <li key={i}>
                {line.map((part, j) => {
                  if (typeof part === 'string') return part
                  phrase += 1
                  return (
                    <span key={j} className="ph" data-lit={phrase < lit} data-hot={hot === part.id} lang={part.lang}>
                      {part.text}
                    </span>
                  )
                })}
              </li>
            ))}
          </ul>
        </div>
        <Caption n={1} className="top" />
        <div className="cards" data-beat="2">
          {DRAFTS.map((d, k) => (
            <div key={d.id} className={`paper card item k${k + 1}`}>
              <h3>
                {d.name} <i>{d.count}</i>
              </h3>
              {d.lines.map((line) => (
                <button
                  key={line.text}
                  type="button"
                  onPointerEnter={() => setHot(line.from)}
                  onPointerLeave={() => setHot(undefined)}
                  onFocus={() => setHot(line.from)}
                  onBlur={() => setHot(undefined)}
                  onClick={() => setHot(line.from)}
                >
                  {line.text}
                  <span className="sr">{FILM.fromNotes}{PHRASE_TEXT.get(line.from)}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <Caption n={2} className="side" />
        <Letter lang={lang} setLang={pick} />
      </div>
    </Scene>
  )
}
