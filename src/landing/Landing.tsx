// The landing page: "You run the meeting. We do the rest."
//
// Built from design/reference/landing/index.html. One page of invented meeting
// notes is followed through a pinned "film" (four stages chosen by scroll
// position), then each section slides over the last with its own move: the
// Send gate, the assistant on the caseload, the assistant learning how you
// work, the essay workspace, a sideways reel, and the early access form.
//
// This file and story.ts import nothing from the workspace: no store, no
// Supabase client, no router. It is its own chunk. Scrolling is the browser's
// own; `useScenes` measures offsets on load and resize only, reads the scroll
// position once an animation frame, and writes custom properties and data
// attributes that landing.css turns into motion.
//
// No model call, no network request, no analytics, no cookie: every demo is
// scripted here. The early access form sends nothing yet
// (src/services/earlyAccess.ts) and says so.

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { LOGO_FULL, PRODUCT_NAME } from '../brand'
import { checkEarlyAccess, requestEarlyAccess, type EarlyAccessRequest } from '../services/earlyAccess'
// Newsreader with its optical-size axis, as the reference sets it: the same family the app loads, for this page only.
import '@fontsource-variable/newsreader/opsz.css'
import '@fontsource-variable/newsreader/opsz-italic.css'
import './landing.css'
import { ANCHORS, AUTO_REMINDERS, BITS, CHORES, DRAFT, DRAFTS, ESSAY_NOTES, HABITS, LANGS, NAMES, NOTES, PLAN, SCRAMBLE, SEND_PREVIEW, STUDENT_TASKS, UNDO_SECONDS, UPDATE, VOICES, updateText, type Lang, type PhraseId } from './story'

// ── Small pieces ────────────────────────────────────────────────────────────

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const matches = (query: string) => typeof window !== 'undefined' && window.matchMedia(query).matches
/** Reduced motion: no scramble, sparks, drift, dodge or pinning. Read when needed, so a change in settings applies on the next action. */
const still = () => matches('(prefers-reduced-motion: reduce)')
/** A mouse or trackpad: the 3D tilt, the pulling Send button and the following spark are for these only. */
const finePointer = () => matches('(hover: hover) and (pointer: fine)')
const vars = (values: Record<string, string | number>) => values as CSSProperties

/** A repeatable stand-in for Math.random, so what is drawn does not change between renders. */
function seeded(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const SPARK_PATH = 'M12 0c1 6.5 4.8 10.3 12 12-7.2 1.7-11 5.5-12 12-1-6.5-4.8-10.3-12-12 7.2-1.7 11-5.5 12-12z'

/** Writes `final` into each target with the not-yet-settled characters drawn from `pool`, over `ms`. Calls back with a cancel. */
function scramble(targets: HTMLElement[], pool: string, keep: RegExp, ms: number): () => void {
  const finals = targets.map((t) => t.dataset.t ?? t.textContent ?? '')
  const start = performance.now()
  let frame = 0
  const step = (now: number) => {
    const k = clamp((now - start) / ms)
    targets.forEach((t, i) => {
      const f = finals[i]
      const n = Math.floor(k * f.length)
      let out = f.slice(0, n)
      for (let j = n; j < f.length; j++) out += keep.test(f[j]) ? f[j] : pool[Math.floor(Math.random() * pool.length)]
      t.textContent = out
    })
    if (k < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => {
    cancelAnimationFrame(frame)
    targets.forEach((t, i) => (t.textContent = finals[i]))
  }
}

/** True once the element has been a third on screen. Never false again. */
function useSeen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    if (!('IntersectionObserver' in window)) {
      setSeen(true)
      return
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true)
        io.disconnect()
      }
    }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, seen])
  return seen
}

// ── Scroll: one read a frame ────────────────────────────────────────────────

/**
 * Measures each section's natural offset on load and when the window or a section changes size, then once an
 * animation frame writes --e (how far it has arrived), --o (how far the next one
 * covers it), --rp (what is left to rise) and --a (its fade in) on each `.scn`, plus the film's
 * stage, the lit phrases, the reel's sideways move, --page and --sy. Returns
 * `goTo`, which lands on a section's natural offset even though it is pinned.
 */
function useScenes(root: RefObject<HTMLDivElement | null>, onFilm: (stage: number, progress: number) => void): (id: string) => void {
  const natural = useRef<Map<string, number>>(new Map())
  const filmCallback = useRef(onFilm)
  useEffect(() => {
    filmCallback.current = onFilm
  }, [onFilm])

  useEffect(() => {
    const el = root.current
    if (!el) return
    const film = el.querySelector<HTMLElement>('#film')!
    const reel = el.querySelector<HTMLElement>('#reel')!
    const track = el.querySelector<HTMLElement>('.track')!
    const phrases = [...el.querySelectorAll<HTMLElement>('.ph')]
    const scenes = [...el.querySelectorAll<HTMLElement>('.scn')]
    scenes.forEach((x, i) => x.style.setProperty('--z', String(i + 1)))
    const last = new Map<HTMLElement, { e?: string; o?: string; t?: number; g?: boolean }>()
    let offsets: number[] = []
    let reelRoom = 0
    let raf = 0
    let lit = -1

    const measure = () => {
      raf = 0
      const vh = window.innerHeight
      const sy = window.scrollY
      const p = clamp(sy / Math.max(1, film.offsetHeight - vh))
      const stage = p < 0.12 ? 0 : p < 0.4 ? 1 : p < 0.66 ? 2 : 3
      filmCallback.current(stage, p)
      const nowLit = stage === 0 ? 0 : stage === 1 ? Math.ceil(clamp((p - 0.14) / 0.2) * phrases.length) : phrases.length
      if (nowLit !== lit) {
        lit = nowLit
        phrases.forEach((ph, i) => (ph.dataset.lit = String(i < nowLit)))
      }
      el.style.setProperty('--sy', String(Math.round(sy)))
      const room = document.documentElement.scrollHeight - vh
      el.style.setProperty('--page', room > 0 ? clamp(sy / room).toFixed(4) : '0')
      let reelIn = 1
      if (!still()) {
        const arrived = scenes.map((_, i) => clamp((sy + vh - offsets[i]) / vh))
        scenes.forEach((x, i) => {
          const t = arrived[i]
          const e = (1 - Math.pow(1 - t, 3)).toFixed(3)
          const o = (i + 1 < scenes.length ? arrived[i + 1] : 0).toFixed(3)
          const was = last.get(x) ?? {}
          if (was.e !== e) x.style.setProperty('--e', e)
          if (was.o !== o) x.style.setProperty('--o', o)
          if (was.t !== t) {
            if (x.dataset.tr && x.dataset.tr !== 'slide') {
              // Before its own transition starts a section stays where it is, below the screen, so nothing sits on the
              // section resting above it. Once it starts it is drawn pinned (--rp) and fades in over the first tenth (--a).
              x.style.setProperty('--rp', `${(t > 0 ? (1 - t) * vh : 0).toFixed(1)}px`)
              x.style.setProperty('--a', Math.min(1, t * 10).toFixed(3))
            }
            x.toggleAttribute('data-in', t >= 1)
          }
          x.toggleAttribute('data-out', +o > 0)
          // Once the next section has landed this one is wholly behind it: hidden, so it never shows round the edges
          // of the next one as that one shrinks away in turn.
          const gone = +o >= 1
          if (was.g !== gone) x.toggleAttribute('data-gone', gone)
          last.set(x, { e, o, t, g: gone })
          if (x === reel) reelIn = +e
        })
      }
      if (reelRoom) {
        const along = clamp((sy - (natural.current.get('reel') ?? 0)) / reelRoom)
        track.style.transform = `translate3d(${(-along * reelRoom + (1 - reelIn) * window.innerWidth * 0.7).toFixed(1)}px,0,0)`
      }
    }
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }

    const layout = () => {
      const quiet = still()
      el.style.setProperty('--fit', Math.min(1, Math.max(0.62, window.innerHeight / 860)).toFixed(3))
      if (window.innerWidth > 900) {
        reelRoom = Math.max(0, track.scrollWidth - window.innerWidth)
        reel.style.height = `${window.innerHeight + reelRoom}px`
      } else {
        reelRoom = 0
        reel.style.height = ''
        track.style.transform = ''
      }
      let y = 0
      offsets = scenes.map((x) => {
        const top = y
        y += x.offsetHeight + (quiet ? 0 : parseFloat(getComputedStyle(x).marginBottom) || 0)
        return top
      })
      natural.current = new Map(scenes.map((x, i) => [x.id, offsets[i]]))
      scenes.forEach((x) => (quiet ? x.style.removeProperty('--st') : x.style.setProperty('--st', `${Math.min(0, window.innerHeight - x.offsetHeight)}px`)))
      ask()
    }

    layout()
    void document.fonts?.ready.then(layout)
    window.addEventListener('load', layout)
    window.addEventListener('resize', layout)
    window.addEventListener('scroll', ask, { passive: true })
    // On a phone a section's height follows its contents, which a demo can change: measure again then, never per frame.
    let relaid = 0
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (!relaid) relaid = requestAnimationFrame(() => {
        relaid = 0
        layout()
      })
    })
    scenes.forEach((x) => sized?.observe(x))
    return () => {
      cancelAnimationFrame(raf)
      cancelAnimationFrame(relaid)
      sized?.disconnect()
      window.removeEventListener('load', layout)
      window.removeEventListener('resize', layout)
      window.removeEventListener('scroll', ask)
    }
  }, [root])

  return useCallback((id: string) => {
    const top = id === 'top' ? 0 : id === 's1' ? window.innerHeight * 1.3 : (natural.current.get(id) ?? 0) + 1
    window.scrollTo({ top, behavior: still() ? 'auto' : 'smooth' })
    // Focus follows, so the keyboard carries on from the section it landed on.
    const target = id === 'top' || id === 's1' ? document.getElementById('film') : document.getElementById(id)
    target?.focus({ preventScroll: true })
  }, [])
}

/** A link to a place on this page, moved there by `goTo`. */
function Jump({ to, goTo, className, children }: { to: string; goTo: (id: string) => void; className?: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      className={className}
      onClick={(e) => {
        e.preventDefault()
        goTo(to)
      }}
    >
      {children}
    </a>
  )
}

// ── The hold: Send, ten seconds with Undo, then sent ────────────────────────

interface Hold {
  state: 'draft' | 'holding' | 'sent'
  left: number
  approve: () => void
  undo: () => void
}

function useHold(): Hold {
  const [state, setState] = useState<Hold['state']>('draft')
  const [left, setLeft] = useState(UNDO_SECONDS)
  useEffect(() => {
    if (state !== 'holding') return
    const ends = Date.now() + UNDO_SECONDS * 1000
    const timer = setInterval(() => {
      const seconds = Math.ceil((ends - Date.now()) / 1000)
      if (seconds <= 0) setState('sent')
      else setLeft(seconds)
    }, 100)
    return () => clearInterval(timer)
  }, [state])
  const approve = useCallback(() => {
    setLeft(UNDO_SECONDS)
    setState('holding')
  }, [])
  const undo = useCallback(() => setState('draft'), [])
  return { state, left, approve, undo }
}

// ── The film ────────────────────────────────────────────────────────────────

function Letter({ lang, setLang }: { lang: Lang; setLang: (lang: Lang) => void }) {
  const box = useRef<HTMLParagraphElement>(null)
  const shown = useRef<Lang | null>(null)
  useEffect(() => {
    const first = shown.current === null
    shown.current = lang
    if (first || still() || !box.current) return
    return scramble([...box.current.querySelectorAll<HTMLElement>('[data-t]')], SCRAMBLE[lang], /[\s，。：、,.:’]/, 650)
  }, [lang])
  return (
    <div className="paper letter">
      <div className="head">
        <b>To Mr. Chen · parent update</b>
        <div className="langs" role="group" aria-label="Language of the update">
          {LANGS.map((l) => (
            <button key={l.id} type="button" className="btn sm" lang={l.id} aria-pressed={l.id === lang} onClick={() => setLang(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      {/* The visible letter scrambles as it changes language; a screen reader gets the settled text once. */}
      <p id="letter" ref={box} lang={lang} aria-hidden="true">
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
      <p className="lt-sr" lang={lang}>
        {updateText(lang)}
      </p>
      <div className="foot">
        <span>Shaded words come from the record.</span>
      </div>
    </div>
  )
}

function Film({ stage, lang, setLang, goTo }: { stage: number; lang: Lang; setLang: (lang: Lang) => void; goTo: (id: string) => void }) {
  const [hot, setHot] = useState<PhraseId>()
  const phraseText = (id: PhraseId) => NOTES.flat().find((p) => typeof p !== 'string' && p.id === id) as { text: string } | undefined
  return (
    <section className="film scn" id="film" tabIndex={-1} aria-label="One page of meeting notes, followed until it is ready to send">
      <div className="stick" id="stick" data-s={stage}>
        <div className="grain" aria-hidden="true" />
        <div className="glow" aria-hidden="true" />
        <div className="clock" aria-hidden="true">
          <span>
            4:3<b key={stage}>{Math.max(1, stage)}</b>
          </span>
        </div>
        <div className="bits" aria-hidden="true">
          {BITS.map((b) => (
            <span key={b.text} className={b.wide ? 'x' : undefined} lang={b.lang} style={vars({ left: `${b.left}%`, top: `${b.top}%`, '--d': b.depth, '--a': `${b.angle}deg` })}>
              {b.text}
            </span>
          ))}
        </div>

        <div className="hero">
          <p className="kicker">For private college counselors</p>
          <h1>
            <span className="ln l1">You run</span>
            <span className="ln l2">the meeting.</span>
            <span className="ln l3">
              <em className="foil">We do the rest.</em>
            </span>
          </h1>
          <div className="under">
            <p className="lede">Paste your notes. Get the recap, the tasks and the parent update. One click sends them.</p>
            <div className="actions">
              <Jump to="reply" goTo={goTo} className="btn">
                Request early access
              </Jump>
              <Jump to="s1" goTo={goTo} className="btn line">
                See it happen
              </Jump>
            </div>
          </div>
        </div>
        <span className="cue" aria-hidden="true">
          <i />
          Scroll
        </span>

        <div className="cap side c1">
          <p className="kicker">4:31 PM</p>
          <h2>
            Paste your notes. <em>Messy is fine.</em>
          </h2>
        </div>
        <div className="cap top c2">
          <p className="kicker">4:32 PM</p>
          <h2>
            One page in. <em>Four drafts out.</em>
          </h2>
        </div>
        <div className="cap side c3">
          <p className="kicker">4:33 PM</p>
          <h2>
            Every parent, <em>in their language.</em>
          </h2>
        </div>

        <div className="world">
          <div className="paper note">
            <svg className="sp" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="12" fill="#11284B" />
              <path d="M12 3.5c.7 4.6 3.4 7.3 8.5 8.5-5.1 1.2-7.8 3.9-8.5 8.5-.7-4.6-3.4-7.3-8.5-8.5 5.1-1.2 7.8-3.9 8.5-8.5z" fill="#F9F8F6" />
            </svg>
            <div className="head">
              <b>Emily Chen</b>
              <span>Check-in · Nov 24</span>
            </div>
            <ul aria-label="The counselor’s notes from the meeting">
              {NOTES.map((line, i) => (
                <li key={i}>
                  {line.map((part, j) =>
                    typeof part === 'string' ? (
                      part
                    ) : (
                      <span key={j} className="ph" data-hot={hot === part.id} lang={part.lang}>
                        {part.text}
                      </span>
                    ),
                  )}
                </li>
              ))}
            </ul>
          </div>

          {DRAFTS.map((d, k) => (
            <div key={d.id} className={`paper card k${k + 1}`}>
              <h4>
                {d.name} <i>{d.count}</i>
              </h4>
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
                  <span className="lt-sr">, from the notes: {phraseText(line.from)?.text}</span>
                </button>
              ))}
            </div>
          ))}

          <Letter lang={lang} setLang={setLang} />
        </div>
      </div>
      <span id="s1" style={{ position: 'absolute', top: '120vh' }} />
    </section>
  )
}

// ── Send ────────────────────────────────────────────────────────────────────

const SPARKS = (() => {
  const r = seeded(11)
  return Array.from({ length: 34 }, () => {
    const a = r() * Math.PI * 2
    const d = 160 + r() * 520
    return { tx: Math.round(Math.cos(a) * d), ty: Math.round(Math.sin(a) * d), z: Math.round(10 + r() * 34), delay: (r() * 0.25).toFixed(2) }
  })
})()

function Send({ hold }: { hold: Hold }) {
  const [chan, setChan] = useState<'email' | 'text'>('email')
  const button = useRef<HTMLButtonElement>(null)
  const section = useRef<HTMLElement>(null)

  // The round button leans toward a mouse that comes near it.
  useEffect(() => {
    const gate = section.current
    const b = button.current
    if (!gate || !b || !finePointer() || still()) return
    const move = (e: PointerEvent) => {
      const r = b.getBoundingClientRect()
      const dx = e.clientX - (r.left + r.width / 2)
      const dy = e.clientY - (r.top + r.height / 2)
      const k = Math.hypot(dx, dy) < 260 ? 0.22 : 0
      b.style.setProperty('--bx', `${(dx * k).toFixed(1)}px`)
      b.style.setProperty('--by', `${(dy * k).toFixed(1)}px`)
    }
    const leave = () => {
      b.style.setProperty('--bx', '0px')
      b.style.setProperty('--by', '0px')
    }
    gate.addEventListener('pointermove', move)
    gate.addEventListener('pointerleave', leave)
    return () => {
      gate.removeEventListener('pointermove', move)
      gate.removeEventListener('pointerleave', leave)
    }
  }, [])

  const pick = (c: 'email' | 'text') => {
    setChan(c)
    if (hold.state === 'sent') hold.undo()
  }
  const press = () => (hold.state === 'draft' ? hold.approve() : hold.undo())
  const sent = hold.state === 'sent'

  return (
    <section className="gate scn" data-tr="iris" id="gate" tabIndex={-1} data-g={hold.state} ref={section} aria-label="Approving the parent update">
      <div className="gnum" aria-hidden="true">
        <span key={hold.left}>{hold.left}</span>
      </div>
      <div className="burst" aria-hidden="true">
        {sent &&
          !still() &&
          SPARKS.map((s, i) => <i key={i} style={vars({ '--tx': `${s.tx}px`, '--ty': `${s.ty}px`, '--z': `${s.z}px`, animationDelay: `${s.delay}s` })} />)}
      </div>
      <div className="in">
        <p className="kicker">4:34 PM</p>
        <h2>
          {hold.state === 'draft' && (
            <>
              One click. <em>It’s sent.</em>
            </>
          )}
          {hold.state === 'holding' && (
            <>
              Sending. <em>Or undo.</em>
            </>
          )}
          {sent && (
            <>
              Sent. <em>{chan === 'email' ? 'From your own Gmail.' : 'From your own iPhone.'}</em>
            </>
          )}
        </h2>
        <div className="langs chan" role="group" aria-label="Send as">
          <button type="button" className="btn sm" aria-pressed={chan === 'email'} onClick={() => pick('email')}>
            Your email
          </button>
          <button type="button" className="btn sm" aria-pressed={chan === 'text'} onClick={() => pick('text')}>
            Your texts
          </button>
        </div>
        <div className="grow">
          <div className={`paper gsheet${chan === 'text' ? ' txt' : ''}`}>
            <b>{chan === 'email' ? 'Email' : 'Text'} to Mr. Chen</b>
            <p lang="zh-Hant">{SEND_PREVIEW}</p>
          </div>
          <button type="button" className="gbtn" ref={button} onClick={press}>
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <circle className="t" cx="18" cy="18" r="15.915" />
              <circle className="r" cx="18" cy="18" r="15.915" pathLength={100} />
            </svg>
            <span>
              {hold.state === 'draft' && 'Send'}
              {hold.state === 'holding' && 'Undo'}
              {sent && (
                <>
                  Start
                  <br />
                  over
                </>
              )}
            </span>
          </button>
        </div>
        {/* Said once a change, never once a second. */}
        <p className="gsay" role="status">
          {hold.state === 'draft' && 'As your email or your text. Nothing sends until you click.'}
          {hold.state === 'holding' && <span className="lt-sr">Sending in {UNDO_SECONDS} seconds. Undo stops it.</span>}
          {sent && 'Demo only. Nothing left this page.'}
        </p>
      </div>
    </section>
  )
}

// ── The assistant, slide one ────────────────────────────────────────────────

/** Where each name floats, worked out once. */
const FIELD = (() => {
  const r = seeded(7)
  return NAMES.map((name, i) => {
    const col = r()
    const left = i % 2 === 0 ? 1 + col * 9 : 80 + col * 8
    return { name, l: `${left}vw`, t: `${9 + Math.floor(i / 2) * 7.1 + r() * 2}%`, dur: `${(3 + r() * 4).toFixed(1)}s`, dy: `${(8 + r() * 14).toFixed(0)}px` }
  })
})()

const SHEETS = (() => {
  const r = seeded(3)
  return Array.from({ length: 9 }, (_, i) => ({ r: `${((r() - 0.5) * 16).toFixed(1)}deg`, px: `${((r() - 0.5) * 14).toFixed(0)}px`, py: `${-i * 3}px` }))
})()

function Busywork() {
  const section = useRef<HTMLElement>(null)
  const seen = useSeen(section)
  const [job, setJob] = useState<number | null>(null)
  const [run, setRun] = useState(0)
  const [typed, setTyped] = useState(0)
  const [shown, setShown] = useState(0)
  const [acted, setActed] = useState(false)

  const ask = useCallback((i: number) => {
    setJob(i)
    setRun((n) => n + 1)
    setTyped(0)
    setShown(0)
    setActed(false)
  }, [])

  useEffect(() => {
    if (seen && job === null) ask(0)
  }, [seen, job, ask])

  // Types the request, then lights the students one by one.
  useEffect(() => {
    if (job === null || still()) return
    const chore = CHORES[job]
    let n = 0
    let steps: ReturnType<typeof setInterval> | undefined
    const typing = setInterval(() => {
      n += 2
      setTyped(n)
      if (n >= chore.ask.length) {
        clearInterval(typing)
        let k = 0
        steps = setInterval(() => {
          k += 1
          setShown(k)
          if (k >= chore.touches.length) clearInterval(steps)
        }, 260)
      }
    }, 22)
    return () => {
      clearInterval(typing)
      clearInterval(steps)
    }
  }, [job, run])

  const chore = job === null ? null : CHORES[job]
  const quiet = still()
  const typedNow = chore ? (quiet ? chore.ask.length : typed) : 0
  const shownNow = chore ? (quiet ? chore.touches.length : shown) : 0
  const lit = chore ? chore.touches.slice(0, shownNow) : []
  const count = lit.reduce((sum, t) => sum + (t.count ?? 1), 0)
  const done = Boolean(chore && shownNow >= chore.touches.length)

  return (
    <section className="ask scn" data-tr="wipe" id="ask" tabIndex={-1} ref={section} data-asked={job === null ? undefined : ''} aria-label="The assistant, across the whole caseload">
      <div className="field" aria-hidden="true">
        {FIELD.map((f, i) => {
          const touch = lit.find((t) => t.name === i)
          return (
            <span key={f.name} data-on={Boolean(touch)} style={vars({ '--l': f.l, '--t': f.t, '--dur': f.dur, '--dy': f.dy })}>
              {f.name}
              <small>{touch?.tag}</small>
            </span>
          )
        })}
      </div>
      <div className="in">
        <p className="kicker">The assistant</p>
        <h2>
          Hand it <em>the busywork.</em>
        </h2>
        <div className="qbar" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d={SPARK_PATH} fill="currentColor" />
          </svg>
          <span>{chore ? chore.ask.slice(0, typedNow) : CHORES[0].ask}</span>
        </div>
        <div className="chips" role="group" aria-label="Things to hand over">
          {CHORES.map((c, i) => (
            <button key={c.ask} type="button" className="btn sm" aria-pressed={job === i} onClick={() => ask(i)}>
              {c.ask}
            </button>
          ))}
        </div>
        <div className="result">
          <div className={`pile${acted ? ' gone' : ''}`} aria-hidden="true">
            {SHEETS.slice(0, Math.min(9, count)).map((s, i) => (
              <i key={`${run}-${i}`} style={vars({ '--r': s.r, '--px': s.px, '--py': s.py })} />
            ))}
          </div>
          <div className="count" aria-hidden="true">
            <b>{count}</b>
            <span>{acted && chore?.act ? chore.act.after : (chore?.counted ?? 'chores done')}</span>
          </div>
          {done && chore?.act && !acted && (
            <button type="button" className="btn" id="act" onClick={() => setActed(true)}>
              {chore.act.label}
            </button>
          )}
        </div>
        <p className="lt-sr" role="status">
          {done && chore ? `${count} ${acted && chore.act ? chore.act.after : chore.counted}: ${chore.touches.map((t) => `${NAMES[t.name]}, ${t.tag}`).join('; ')}.` : ''}
        </p>
      </div>
    </section>
  )
}

// ── The assistant, slide two ────────────────────────────────────────────────

function Voice() {
  const section = useRef<HTMLElement>(null)
  const seen = useSeen(section)
  const [v, setV] = useState(0)
  const [habits, setHabits] = useState(0)
  const text = useRef<HTMLSpanElement>(null)
  const shown = useRef<number | null>(null)

  const choose = useCallback((next: number) => {
    setV(next)
    setHabits(0)
  }, [])

  // Once on screen, it turns to "Yours" by itself.
  useEffect(() => {
    if (!seen) return
    const t = setTimeout(() => choose(1), 900)
    return () => clearTimeout(t)
  }, [seen, choose])

  // The habits light one after another.
  useEffect(() => {
    if (v !== 1 || still()) return
    const timers = HABITS.map((_, i) => setTimeout(() => setHabits(i + 1), i * 220))
    return () => timers.forEach(clearTimeout)
  }, [v])

  useEffect(() => {
    const first = shown.current === null
    shown.current = v
    if (first || still() || !text.current) return
    return scramble([text.current], 'abcdefghijklmnopqrstuvwxyz', /[\s,.!?:]/, 700)
  }, [v])

  const on = v === 1 ? (still() ? HABITS.length : habits) : 0
  return (
    <section className="voice scn" data-tr="flip" id="voice" tabIndex={-1} ref={section} aria-label="The assistant learns how you work">
      <div className="in">
        <p className="kicker">The assistant</p>
        <h2>
          It learns <em>how you work.</em>
        </h2>
        <div className="vrow">
          <div className="traits" aria-hidden="true">
            {HABITS.map((h, i) => (
              <span key={h} data-on={i < on}>
                {h}
              </span>
            ))}
          </div>
          <div className="paper vcard">
            <div className="head">
              <b>{VOICES[v].to}</b>
              <div className="langs" role="group" aria-label="Whose voice">
                {VOICES.map((voice, i) => (
                  <button key={voice.label} type="button" className="btn sm" aria-pressed={v === i} onClick={() => choose(i)}>
                    {voice.label}
                  </button>
                ))}
              </div>
            </div>
            <p id="vtext">
              <span key={v} ref={text} data-t={VOICES[v].text} aria-hidden="true">
                {VOICES[v].text}
              </span>
              <span className="lt-sr" aria-live="polite">
                {VOICES[v].text}
              </span>
            </p>
            <p className="lt-sr">What it learned: {HABITS.join(', ')}.</p>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Essays ──────────────────────────────────────────────────────────────────

function Essays() {
  const section = useRef<HTMLElement>(null)
  const seen = useSeen(section)
  const [marks, setMarks] = useState(() => PLAN.points.map((p) => p.on))
  const [notes, setNotes] = useState<boolean[]>(() => ESSAY_NOTES.map(() => false))
  const [dodges, setDodges] = useState(0)
  const [refused, setRefused] = useState(false)
  const [offset, setOffset] = useState({ dx: 0, dy: 0, dr: 0 })
  const dodge = useRef<HTMLButtonElement>(null)

  const refuse = () => {
    setRefused(true)
    setOffset({ dx: 0, dy: 0, dr: 0 })
    const b = dodge.current
    if (b && !still()) {
      b.classList.remove('shake')
      void b.offsetWidth
      b.classList.add('shake')
    }
  }
  const away = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse' || still() || refused) return
    if (dodges + 1 > 3) return refuse()
    setDodges(dodges + 1)
    const a = Math.random() * Math.PI * 2
    setOffset({ dx: Math.round(Math.cos(a) * 120), dy: Math.round(-Math.abs(Math.sin(a)) * 90 - 20), dr: Math.round((Math.random() - 0.5) * 24) })
  }

  const onCount = marks.filter(Boolean).length
  const hotSentences = new Set(ESSAY_NOTES.filter((_, i) => notes[i]).map((n) => n.sentence))
  return (
    <section className={`ess scn${seen ? ' seen' : ''}`} data-tr="side" id="essays" tabIndex={-1} ref={section} aria-label="The essay workspace">
      <div className="top">
        <p className="kicker">The essay workspace</p>
        <h2>
          It never <span className="strike">writes</span> <em>the essay.</em>
        </h2>
        <p className="lede">You coach. The student writes.</p>
      </div>
      <div className="room">
        <div className="paper plan">
          <h4>
            Plan <i>{PLAN.essay}</i>
          </h4>
          <p className="goal">{PLAN.goal}</p>
          {PLAN.points.map((p, i) => (
            <button key={p.text} type="button" className="chk" aria-pressed={marks[i]} onClick={() => setMarks((m) => m.map((x, j) => (j === i ? !x : x)))}>
              <i aria-hidden="true" />
              <span>{p.text}</span>
            </button>
          ))}
          <div className="prog" aria-hidden="true">
            <i style={{ width: `${(onCount / PLAN.points.length) * 100}%` }} />
          </div>
          <span className="small" role="status">
            {onCount} of {PLAN.points.length} on the page
          </span>
        </div>
        <div className="paper doc">
          <div className="dochead">
            <b>Emily Chen · {PLAN.essay}</b>
            <span>Google Doc · draft 1</span>
          </div>
          <p className="essay">
            {DRAFT.map((s, i) => (
              <span key={i}>
                <span data-hot={hotSentences.has(i)}>{s}</span>{' '}
              </span>
            ))}
          </p>
          <div className="tools" role="group" aria-label="What the assistant tells you about an essay">
            {ESSAY_NOTES.map((n, i) => (
              <button key={n.tool} type="button" className="btn sm" aria-pressed={notes[i]} onClick={() => setNotes((all) => all.map((x, j) => (j === i ? !x : x)))}>
                {n.tool}
              </button>
            ))}
            <button
              type="button"
              className="btn sm dodge"
              ref={dodge}
              data-done={refused ? '' : undefined}
              aria-disabled={refused || undefined}
              aria-describedby="dodge-say"
              style={vars({ '--dx': `${offset.dx}px`, '--dy': `${offset.dy}px`, '--dr': `${offset.dr}deg` })}
              onPointerEnter={away}
              onClick={refuse}
            >
              Write it for me
            </button>
          </div>
          <span className="small" id="dodge-say" role="status">
            {refused ? 'No such button exists. Her sentences stay hers.' : ''}
          </span>
        </div>
        <div className="margin" aria-live="polite">
          {notes.some(Boolean) ? (
            ESSAY_NOTES.filter((_, i) => notes[i]).map((n) => (
              <p key={n.tool} className="mnote">
                <b>{n.head}</b>
                {n.text}
              </p>
            ))
          ) : (
            <p className="mnote ghost">
              <b>For you, not on her draft</b>Try all four buttons.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

// ── The reel ────────────────────────────────────────────────────────────────

function Reel() {
  const [n, setN] = useState('3')
  const [snap, setSnap] = useState(false)
  const [snapped, setSnapped] = useState(false)
  const back = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [ticks, setTicks] = useState(() => STUDENT_TASKS.map(() => false))
  const [auto, setAuto] = useState(false)
  useEffect(() => () => clearTimeout(back.current), [])

  return (
    <section className="reel scn" data-tr="zoom" id="reel" tabIndex={-1} aria-label="What else Platinum does">
      <div className="stick2">
        <div className="intro">
          <h2>
            Three more reasons <em>to trust it.</em>
          </h2>
        </div>
        <div className="track">
          <article className="panel">
            <span className="no" aria-hidden="true">
              1
            </span>
            <div>
              <p className="kicker">Facts</p>
              <h3>
                Dates and numbers, <em>never made up.</em>
              </h3>
              <p className="d">Go on, change the 3.</p>
            </div>
            <div className="demo">
              <label htmlFor="lt-n" style={{ font: '400 17px/1.6 var(--serif)', display: 'block' }}>
                <input
                  className="num-in"
                  id="lt-n"
                  inputMode="numeric"
                  maxLength={2}
                  value={n}
                  data-snap={snap}
                  aria-describedby="lt-n-say"
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, '')
                    setN(value)
                    setSnap(false)
                    clearTimeout(back.current)
                    if (value !== '3')
                      back.current = setTimeout(() => {
                        setN('3')
                        setSnap(true)
                        setSnapped(true)
                      }, 900)
                  }}
                />
                things due in two weeks.
              </label>
              <span className="small" id="lt-n-say" role="status">
                {snapped ? 'Back to 3. Her record says 3.' : 'Pulled from Emily’s record.'}
              </span>
            </div>
          </article>

          <article className="panel">
            <span className="no" aria-hidden="true">
              2
            </span>
            <div>
              <p className="kicker">The student’s side</p>
              <h3>
                Students see <em>what’s due.</em>
              </h3>
            </div>
            <div className="phone">
              <b>Hi Emily</b>
              <span className="small">3 things before Dec 8</span>
              {STUDENT_TASKS.map((t, i) => (
                <button key={t} type="button" className="chk" aria-pressed={ticks[i]} onClick={() => setTicks((all) => all.map((x, j) => (j === i ? !x : x)))}>
                  <i aria-hidden="true" />
                  <span>{t}</span>
                </button>
              ))}
              <span className="small" role="status">
                {ticks.some(Boolean) ? 'Sarah sees it done.' : 'Tick one.'}
              </span>
            </div>
          </article>

          <article className="panel">
            <span className="no" aria-hidden="true">
              3
            </span>
            <div>
              <p className="kicker">Autopilot</p>
              <h3>
                Reminders that <em>send themselves.</em>
              </h3>
              <p className="d">Turn it on once, as the firm’s owner. Reminders for due tasks then go from your own iPhone. Everything else waits for your click.</p>
            </div>
            <div className="demo auto" style={{ gap: 10 }}>
              <button type="button" className="sw" role="switch" aria-checked={auto} onClick={() => setAuto((a) => !a)}>
                <i aria-hidden="true" />
                <span>Send reminders automatically</span>
              </button>
              <div aria-live="polite" style={{ display: 'grid', gap: 8, minHeight: 190, alignContent: 'start' }}>
                {auto ? (
                  AUTO_REMINDERS.map((r, i) => (
                    <p key={r.text} className="bub b" style={{ animationDelay: `${i * 0.45}s` }}>
                      {r.text}
                      <small>{r.meta} · sent</small>
                    </p>
                  ))
                ) : (
                  <span className="small">Off. Reminders wait for your click.</span>
                )}
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}

// ── Close: early access ─────────────────────────────────────────────────────

const EMPTY: EarlyAccessRequest = { name: '', email: '', practice: '', counselors: 'Just me', usesToday: '' }

function Close({ sent }: { sent: boolean }) {
  const [form, setForm] = useState(EMPTY)
  const [problems, setProblems] = useState<ReturnType<typeof checkEarlyAccess>>({})
  const [state, setState] = useState<'idle' | 'sending' | 'not_open' | 'sent'>('idle')
  const box = useRef<HTMLFormElement>(null)
  const id = useId()
  const set = (key: keyof EarlyAccessRequest) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setState('idle')
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found = checkEarlyAccess(form)
    setProblems(found)
    const first = (Object.keys(found) as (keyof EarlyAccessRequest)[])[0]
    if (first) {
      box.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    setState('sending')
    // Success is shown only when the request was really sent. Today it never is.
    void requestEarlyAccess(form).then((result) => setState(result.sent ? 'sent' : 'not_open'))
  }

  const field = (key: 'name' | 'email' | 'practice', label: string, type: string, autoComplete: string) => (
    <label htmlFor={`${id}-${key}`}>
      {label}
      <input id={`${id}-${key}`} name={key} type={type} autoComplete={autoComplete} value={form[key]} onChange={set(key)} aria-invalid={Boolean(problems[key])} aria-describedby={problems[key] ? `${id}-${key}-error` : undefined} />
      {problems[key] && (
        <span id={`${id}-${key}-error`} className="err" role="alert">
          {problems[key]}
        </span>
      )}
    </label>
  )

  return (
    <section className="close scn" data-tr="box" id="reply" tabIndex={-1} aria-labelledby={`${id}-title`}>
      <div>
        <p className="kicker" style={{ color: 'var(--focus)' }}>
          Early access
        </p>
        <h2 id={`${id}-title`}>
          Your <em className="foil">turn.</em>
        </h2>
        <div className="from">
          <p>Two Berkeley students who went through college counseling ourselves. We are building this with working counselors, a few at a time.</p>
          <p className="ps" role="status">
            {sent ? 'P.S. Emily’s update went out. One click.' : 'P.S. Emily’s update is still waiting for your click.'}
          </p>
        </div>
      </div>
      <form ref={box} onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
        {field('name', 'Your name', 'text', 'name')}
        {field('email', 'Work email', 'email', 'email')}
        {field('practice', 'Practice', 'text', 'organization')}
        <label htmlFor={`${id}-counselors`}>
          Counselors in your practice
          <select id={`${id}-counselors`} name="counselors" value={form.counselors} onChange={set('counselors')}>
            <option>Just me</option>
            <option>2 to 5</option>
            <option>6 to 10</option>
            <option>More than 10</option>
          </select>
        </label>
        <button type="submit" className="btn" aria-disabled={state === 'sending'}>
          Request early access
        </button>
        <p className="small" role="status">
          {state === 'not_open' ? 'Nothing was sent. Early access requests are not open yet, so your details were not sent or stored anywhere. Please come back soon.' : state === 'sent' ? 'Your request was sent.' : 'Requests are not open yet. This form sends and stores nothing today.'}
        </p>
      </form>
    </section>
  )
}

// ── The page ────────────────────────────────────────────────────────────────

/** The spark that follows a mouse. Off on touch and with reduced motion. */
function useCursor(spark: RefObject<HTMLDivElement | null>, stick: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const cur = spark.current
    if (!cur || !finePointer() || still()) return
    let cx = 0
    let cy = 0
    let tx = 0
    let ty = 0
    let raf = 0
    const follow = () => {
      cx += (tx - cx) * 0.2
      cy += (ty - cy) * 0.2
      cur.style.transform = `translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px)`
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.2 ? requestAnimationFrame(follow) : 0
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      cur.classList.add('on')
      tx = e.clientX
      ty = e.clientY
      cur.classList.toggle('big', Boolean((e.target as Element | null)?.closest?.('a,button,input,select,.ph')))
      // The film's tilt, glow and drifting notes follow the same pointer.
      const s = stick.current
      if (s) {
        s.style.setProperty('--mx', (e.clientX / window.innerWidth - 0.5).toFixed(3))
        s.style.setProperty('--my', (e.clientY / window.innerHeight - 0.5).toFixed(3))
      }
      if (!raf) raf = requestAnimationFrame(follow)
    }
    window.addEventListener('pointermove', move)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
    }
  }, [spark, stick])
}

export default function Landing() {
  const root = useRef<HTMLDivElement>(null)
  const spark = useRef<HTMLDivElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState(0)
  const [lang, setLangState] = useState<Lang>('en')
  const chosen = useRef(false)
  const hold = useHold()

  const setLang = useCallback((l: Lang) => {
    chosen.current = true
    setLangState(l)
  }, [])
  const onFilm = useCallback((s: number, p: number) => {
    setStage(s)
    // In the last stage the letter changes language as it is scrolled, until a language is chosen by hand.
    if (s === 3 && !chosen.current) {
      const q = (p - 0.66) / 0.34
      setLangState(q < 0.3 ? 'en' : q < 0.62 ? 'zh-Hant' : 'zh-Hans')
    }
  }, [])
  const goTo = useScenes(root, onFilm)
  useCursor(spark, stick)

  useEffect(() => {
    stick.current = root.current?.querySelector<HTMLDivElement>('#stick') ?? null
  }, [])

  useEffect(() => {
    const before = document.title
    document.title = `${PRODUCT_NAME}: a workspace for private college counselors`
    return () => {
      document.title = before
    }
  }, [])

  return (
    <div className="lt" ref={root}>
      <Jump to="reply" goTo={goTo} className="lt-skip">
        Skip to early access
      </Jump>
      <div className="bar" aria-hidden="true" />
      <header>
        <Jump to="top" goTo={goTo}>
          <img src={LOGO_FULL.src} srcSet={`${LOGO_FULL.src} 240w, ${LOGO_FULL.src2x} 480w`} sizes="116px" width={116} height={30} alt={`${PRODUCT_NAME}, back to top`} />
        </Jump>
        <nav aria-label="On this page">
          {ANCHORS.map((a) => (
            <Jump key={a.id} to={a.id} goTo={goTo} className="n">
              {a.label}
            </Jump>
          ))}
          <a className="signin" href="/signin">
            Sign in
          </a>
          <Jump to="reply" goTo={goTo} className="btn">
            Early access
          </Jump>
        </nav>
      </header>

      <main id="top">
        <Film stage={stage} lang={lang} setLang={setLang} goTo={goTo} />
        <div className="mq scn" data-tr="slide" aria-hidden="true">
          <div className="r1">
            {['Recap', 'Tasks', 'Parent update', '繁體中文', 'Brief', 'Reminder', 'Recap', 'Tasks', 'Parent update', 'Brief'].map((w, i, all) => (
              <span key={i}>
                {w}
                {i < all.length - 1 && <b>THEN</b>}
              </span>
            ))}
          </div>
          <br />
          <div className="r2">{Array.from({ length: 6 }, () => 'ready when you are').join(' · ')}</div>
        </div>
        <Send hold={hold} />
        <Busywork />
        <Voice />
        <Essays />
        <Reel />
        <Close sent={hold.state === 'sent'} />
      </main>
      <footer>
        <span>Platinum is a product in development. Everyone shown on this page is invented.</span>
        <span>
          <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a>
        </span>
      </footer>
      <div className="cur" ref={spark} aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d={SPARK_PATH} fill="#F9F8F6" />
        </svg>
      </div>
    </div>
  )
}
