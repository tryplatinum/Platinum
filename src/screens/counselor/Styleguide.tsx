// The review surface for brand changes: every shared component in each state,
// with the tokens they are built from. Open /app/styleguide; it is not in the
// navigation. Nothing here reads or writes the firm's data.

import { BellRing, FolderOpen } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { InboxLine } from '../../components/InboxLine'
import { FollowUpRow } from '../../components/today/FollowUps'
import { Guilloche } from '../../components/today/Guilloche'
import { SeasonLine } from '../../components/today/SeasonLine'
import { STATUS_DOT, StatusRing } from '../../components/today/StatusRing'
import { addDays } from '../../lib/dates'
import { latenessOf, seasonLine, type CaseloadShare, type FollowUp } from '../../lib/today'
import { Logo, Spark } from '../../components/Logo'
import { Count, MotionList, Reveal, TimeLeft, useLeaving, useReveal } from '../../components/motion'
import { TEMPLATE_KINDS, TEMPLATE_KIND_LABEL } from '../../../shared/templates'
import { BY_HAND_CHANNELS } from '../../lib/delivery'
import { CHANNEL_LABEL } from '../../lib/language'
import {
  AiErrorNote,
  AiTag,
  ApprovalStamp,
  Button,
  Card,
  cx,
  CardHeader,
  CheckCircle,
  CheckRow,
  DateChip,
  Disclosure,
  Empty,
  Field,
  FilterChips,
  LinkButton,
  Modal,
  Note,
  OwnerChip,
  PhoneFold,
  PageHeader,
  Pill,
  PlaceholderNote,
  ProgressBar,
  ProgressWithCount,
  ReviewTag,
  SectionLabel,
  SegmentedControl,
  SendLabel,
  Skeleton,
  STATUS_LABEL,
  StatTile,
  StatusPill,
  Tabs,
  Thinking,
  inputBase,
  inputClass,
  textareaClass,
  useAi,
  useConfirm,
  usePageTitle,
  useTab,
  useToast,
  type TabItem,
} from '../../components/ui'
import { todayISO } from '../../lib/dates'
import { GUARDIAN_CONSENT, STUDENT_AGE } from '../../../shared/account'
import { PASSWORD_HINT, PasswordInput } from './SignIn'
import { InvitationLink, SignInPill } from '../../components/account/StudentSignIn'
import type { StudentSignIn } from '../../../shared/account'
import type { Review } from '../../types'

const COLORS = [
  ['canvas', 'bg-canvas', 'page background'],
  ['surface', 'bg-surface', 'cards, modals'],
  ['surface-2', 'bg-surface-2', 'table headers, hover rows, disabled inputs'],
  ['chip / track / line', 'bg-chip', 'neutral tags, empty progress, card borders'],
  ['line-strong', 'bg-line-strong', 'input, checkbox and secondary button edges'],
  ['silver', 'bg-silver', 'decoration only, never text'],
  ['heading', 'bg-heading', 'h1 to h3, card titles'],
  ['primary', 'bg-primary', 'filled buttons; text on them is on-primary'],
  ['ink', 'bg-ink', 'body text'],
  ['ink-soft', 'bg-ink-soft', 'emphasised secondary text, chip text'],
  ['muted', 'bg-muted', 'secondary text'],
  ['accent', 'bg-accent', 'links, selected tab, focus ring, AI'],
  ['accent-soft', 'bg-accent-soft', 'AI panels'],
  ['accent-soft-2', 'bg-accent-soft-2', 'selected chips'],
  ['good', 'bg-good', 'on track, done, approved'],
  ['good-soft', 'bg-good-soft', ''],
  ['warn', 'bg-warn', 'slipping, check these, placeholder'],
  ['warn-soft', 'bg-warn-soft', ''],
  ['bad', 'bg-bad', 'behind, late, errors'],
  ['bad-soft', 'bg-bad-soft', ''],
  ['bad-tint', 'bg-bad-tint', 'late rows, error notes'],
] as const

const SIGN_IN_SAMPLES: StudentSignIn[] = [
  { studentId: 'a', name: 'Kevin Zhang', state: 'none', tooYoung: false },
  { studentId: 'b', name: 'Kevin Zhang', state: 'invited', tooYoung: false, expired: false },
  { studentId: 'c', name: 'Kevin Zhang', state: 'invited', tooYoung: false, expired: true },
  { studentId: 'd', name: 'Kevin Zhang', state: 'on', tooYoung: false },
  { studentId: 'e', name: 'Kevin Zhang', state: 'off', tooYoung: false },
]

const TABS: TabItem<'one' | 'two' | 'three'>[] = [
  { key: 'one', label: 'Overview' },
  { key: 'two', label: 'Tasks', count: 4 },
  { key: 'three', label: 'Documents' },
]

const VIEW_TABS: TabItem<'all' | 'send' | 'files' | 'lists'>[] = [
  { key: 'all', label: 'All', count: 12 },
  { key: 'send', label: 'To send', count: 9 },
  { key: 'files', label: 'Files', count: 3 },
  { key: 'lists', label: 'College lists', count: 0 },
]

/** `plain` is for a block that shows cards, so that no card sits inside a card. */
// Invented, and fixed: the styleguide shows the pieces, not the caseload.
const SAMPLE_CASELOAD: CaseloadShare[] = [
  { status: 'behind', count: 2, share: 0.2 },
  { status: 'slipping', count: 2, share: 0.2 },
  { status: 'on_track', count: 5, share: 0.5 },
  { status: 'new', count: 1, share: 0.1 },
]
const SAMPLE_SEASON = {
  ...seasonLine({ students: [], colleges: [] } as never),
  ticks: [9, 12, 31, 45].map((days, i) => {
    const date = addDays(todayISO(), days)
    const base = seasonLine({ students: [], colleges: [] } as never)
    return { date, at: Math.min(1, base.today + days / 303), deadlines: [{ studentId: `s${i}`, student: ['Sample Student', 'Another Student', 'Third Student', 'Sample Student'][i], college: ['Alder University EA', 'Vine College ED', 'Alder University RD', 'Lindqvist Institute RD'][i] }] }
  }),
}
const sampleFollowUp = (id: string, name: string, title: string, owner: FollowUp['owner'], label: string, due: number, remindedAt?: string): FollowUp => {
  const dueDate = addDays(todayISO(), due)
  return { student: { id, firstName: name, lastName: 'Sample', parents: [] } as never, task: { id, title, dueDate, owner } as never, owner, label, daysLate: Math.max(0, -due), lateness: latenessOf({ dueDate }), remindedAt }
}
const SAMPLE_FOLLOW_UPS = [
  sampleFollowUp('a', 'First', 'Upload the tax return', 'parent', 'Mom (Sample Parent)', -6, addDays(todayISO(), -2)),
  sampleFollowUp('b', 'Second', 'Send the essay draft', 'student', 'Second', 2),
  sampleFollowUp('c', 'Third', 'Write the counselor letter', 'counselor', 'You', 12),
]

function Block({ title, children, plain }: { title: string; children: ReactNode; plain?: boolean }) {
  if (plain) {
    return (
      <section className="flex flex-col gap-4">
        <CardHeader size="section" title={title} />
        {children}
      </section>
    )
  }
  return (
    <Card className="flex flex-col gap-4 p-5">
      <CardHeader size="section" title={title} />
      {children}
    </Card>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-3">{children}</div>

/** A colour sample. The value is read from the page, so no colour is written in this file. */
function Swatch({ name, className, use }: { name: string; className: string; use: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState('')
  useEffect(() => {
    if (!ref.current) return
    const rgb = getComputedStyle(ref.current).backgroundColor.match(/\d+/g)
    if (rgb) setValue(`#${rgb.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase())
  }, [])
  return (
    <div className="flex items-center gap-3">
      <div ref={ref} className={`h-11 w-11 shrink-0 rounded-control border border-line ${className}`} />
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{name}</div>
        <div className="nums text-xs text-muted">
          {value}
          {use && ` · ${use}`}
        </div>
      </div>
    </div>
  )
}

/** Every pattern of movement, from src/index.css and components/motion.tsx. */
function Motion() {
  const [rows, setRows] = useState(['First draft', 'Second draft', 'Third draft'])
  const [made, setMade] = useState(3)
  const [list, setList] = useState(0)
  const [count, setCount] = useState(22)
  const [time, setTime] = useState(() => span())
  const [sheet, setSheet] = useState(false)
  const reveal = useReveal(true)
  return (
    <Block title="Motion">
      <p className="text-[13px] text-muted">
        Things arrive in 150 to 250 ms and leave faster. Nothing runs over 400 ms except progress, and only loading indicators loop. Nothing waits for an animation: a decision is made first and shown after. With “reduce motion” on, every change is instant.
      </p>

      <CardHeader title="Rows that come and go" action={<Button onClick={() => (setRows([...rows, `Draft ${made + 1}`]), setMade(made + 1))}>Add a row</Button>} />
      <Card>
        <MotionList key={list} stagger itemClassName="border-t border-line first:border-t-0">
          {rows.map((r) => (
            <SampleRow key={r} name={r} onDecide={() => setRows((all) => all.filter((x) => x !== r))} />
          ))}
        </MotionList>
        {rows.length === 0 && <Empty title="All decided." />}
      </Card>
      <Row>
        <Button
          onClick={() => {
            setRows(['First draft', 'Second draft', 'Third draft'])
            setList(list + 1)
          }}
        >
          Show the list again
        </Button>
        <span className="text-[13px] text-muted">Approved settles, then leaves in 340 ms. Discarded leaves in 160. The first eight rows come in 30 ms apart.</span>
      </Row>

      <CardHeader title="Open and close" />
      <div>
        <Button {...reveal.button}>{reveal.open ? 'Close' : 'Open'}</Button>
        <Reveal open={reveal.open} id={reveal.id}>
          <p className="pt-3 text-sm">Opens in 220 ms and closes in 120, by grid rows, with no height measured.</p>
        </Reveal>
      </div>

      <CardHeader title="Time left to undo" />
      <div className="flex max-w-xs flex-col gap-2">
        <span className="text-[13px] font-semibold">Approved. Sending in 10 seconds.</span>
        <TimeLeft key={time.until} from={time.from} until={time.until} className="text-accent" />
        <Button className="self-start" onClick={() => setTime(span())}>
          Start again
        </Button>
      </div>

      <CardHeader title="Counts, panels and the marker" />
      <Row>
        <Count value={count} className="inline-block rounded-full bg-primary px-1.5 text-xs font-semibold text-on-primary" />
        <Button onClick={() => setCount(count - 1)}>Change the badge</Button>
        <Button onClick={() => setSheet(!sheet)} aria-expanded={sheet}>
          {sheet ? 'Close the panel' : 'Open the panel'}
        </Button>
        <div data-open={sheet} className={`motion-panel rounded-card border border-line bg-surface px-4 py-2 text-sm ${sheet ? 'block' : 'hidden'}`}>
          Slides in as the assistant does.
        </div>
      </Row>
      <p className="text-[13px] text-muted">The marker under the tabs above, and beside the places in the sidebar, is one mark that moves. Pages and tabs cross-fade in 150 ms.</p>
    </Block>
  )
}

const span = () => ({ from: new Date().toISOString(), until: new Date(Date.now() + 10_000).toISOString() })

function SampleRow({ name, onDecide }: { name: string; onDecide: () => void }) {
  const leaving = useLeaving()
  // Kept by the row itself: once it has left the list it is given nothing new.
  const [settled, setSettled] = useState<'approved' | 'discarded'>()
  const decide = (how: 'approved' | 'discarded') => {
    setSettled(how)
    onDecide()
  }
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 px-5 py-2" data-settled={leaving ? settled : undefined}>
      <span className="text-sm font-semibold">{name}</span>
      {leaving ? (
        <Pill tone={settled === 'approved' ? 'good' : 'neutral'}>{settled === 'approved' ? 'Approved' : 'Discarded'}</Pill>
      ) : (
        <span className="flex gap-2">
          <Button variant="primary" onClick={() => decide('approved')}>
            Approve
          </Button>
          <Button variant="quiet" onClick={() => decide('discarded')}>
            Discard
          </Button>
        </span>
      )}
    </div>
  )
}

export default function Styleguide() {
  const [password, setPassword] = useState('')
  const [tick, setTick] = useState(false)
  const toast = useToast()
  usePageTitle('Styleguide')
  const ai = useAi()
  const tab = useTab(TABS, 'sg')
  const [segment, setSegment] = useState<'local' | 'en' | 'both'>('both')
  const [filter, setFilter] = useState<'all' | 'behind' | 'slipping'>('all')
  const [checked, setChecked] = useState(false)
  const [progress, setProgress] = useState(2)
  const [review, setReview] = useState<Review>('pending')
  const [modal, setModal] = useState(false)
  const [draft, setDraft] = useState(false)
  const [working, setWorking] = useState(false)
  const [ticked, setTicked] = useState(true)
  const confirm = useConfirm()

  return (
    <>
      <PageHeader
        above="Not in the navigation · /app/styleguide"
        title="Styleguide"
        sub="Every shared component in each state. Review brand changes here before they reach a screen."
        pill={<Pill tone="accent">Internal</Pill>}
        actions={
          <>
            <Button>Secondary</Button>
            <Button variant="primary">Primary</Button>
          </>
        }
      />

      <Block title="Logo" plain>
        <Row>
          <Logo width={240} />
          <Logo width={148} />
          <Logo variant="symbol" width={64} />
          <Logo variant="symbol" width={40} />
          <Spark size={16} />
          <Spark size={14} />
        </Row>
        <p className="text-[13px] text-muted">Cropped and resized from the master, never redrawn or recoloured. It keeps its porcelain background: invisible on the light canvas, a light tile in the dark. The spark is the logo’s own star and marks AI work; it is the only decorative use of the logo’s shapes.</p>
      </Block>

      <Block title="Colour">
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
          {COLORS.map(([name, className, use]) => (
            <Swatch key={name} name={name} className={className} use={use} />
          ))}
        </div>
      </Block>

      <Block title="Type">
        <div className="flex flex-col gap-2">
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight">Page title · 28 / 600 Manrope</h1>
          <h2 className="text-lg font-semibold">Section title · 18 / 600 Manrope</h2>
          <h3 className="text-base font-semibold">Card title · 16 / 600 Manrope</h3>
          <p className="text-sm">Body · 14 Inter. Kevin’s Common App essay is due on Friday.</p>
          <p className="text-[13px] text-muted">Secondary · 13 Inter, muted.</p>
          <SectionLabel>Label · 12 semibold</SectionLabel>
          <p className="nums text-sm">Tabular numerals: 1,234 · 11/15 · 08:30</p>
          <p lang="zh-Hans" className="text-sm">
            中文示例：家长报告将于周五发送。
          </p>
        </div>
      </Block>

      <Block title="Buttons">
        <Row>
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="remind">Remind</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="danger">Danger</Button>
          <LinkButton to="/app/styleguide">Link button</LinkButton>
        </Row>
        <Row>
          <Button variant="primary" disabled>
            Primary
          </Button>
          <Button disabled>Secondary</Button>
          <Button variant="remind" disabled>
            Remind
          </Button>
          <Button variant="quiet" disabled>
            Quiet
          </Button>
          <Button variant="danger" disabled>
            Danger
          </Button>
        </Row>
        <Row>
          <Button variant="primary" busy={working} onClick={() => (setWorking(true), setTimeout(() => setWorking(false), 1800))}>
            {working ? 'Working…' : 'Busy while it works'}
          </Button>
          <Button>
            <SendLabel>Approve and send</SendLabel>
          </Button>
          <Button>Approve</Button>
          <Button>Copy for WeChat</Button>
          <Button className="w-11 px-0!" title="Remind" aria-label="Remind about a sample task">
            <BellRing size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
          </Button>
          <span className="text-[13px] text-muted">The send icon is only on a button that sends. Every button moves a little when pressed.</span>
        </Row>
        <p className="text-[13px] text-muted">
          One filled button in a view, for what the counselor most likely came to do. Rows in a list use the outlined button, and a draft’s approve button is filled only where it is the one open draft. A channel that is not connected ({BY_HAND_CHANNELS.map((c) => CHANNEL_LABEL[c]).join(', ')}) gets “Copy for…”, never “Approve and send”. A task that is not late is reminded from the icon button.
        </p>
      </Block>

      <Block title="Numbers and short rows">
        <div className="grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
          <StatTile to="/app/styleguide" value={2} label="Meetings today" />
          <StatTile to="/app/styleguide" value={4} label="Slipping" tone="warn" />
          <StatTile to="/app/styleguide" value={3} label="Behind" tone="bad" />
          <StatTile to="/app/styleguide" value={12} label="Follow-ups" chip={{ text: '3 overdue', tone: 'bad' }} />
        </div>
        <p className="text-[13px] text-muted">A stat tile is a link to what it counts. It is tinted only when the number calls for it, and it does not count up.</p>
        <Card className="max-w-md">
          <div className="border-l-2 border-accent bg-accent-soft py-2.5 pl-3.5 pr-4">
            <InboxLine row={{ key: 'a', pill: 'Reminder', who: 'To a parent · Text', line: 'Hello, a reminder that the sample task was due last week and is now late.', label: 'Reminder' }} />
          </div>
          <div className="border-l-2 border-t border-transparent border-t-line py-2.5 pl-3.5 pr-4">
            <InboxLine row={{ key: 'b', pill: 'Parent update', who: 'To a parent · WeChat', line: 'A second row, not chosen. Its message is one line here and whole when it is opened.', label: 'Parent update' }} />
          </div>
        </Card>
        <p className="text-[13px] text-muted">The Inbox’s row, also used on Today: what it is and who it goes to, then one line of the message. It only opens the draft. Nothing is approved from the short form.</p>
        <div className="flex flex-wrap items-center gap-2">
          {TEMPLATE_KINDS.map((k) => (
            <Pill key={k}>{TEMPLATE_KIND_LABEL[k]}</Pill>
          ))}
        </div>
        <p role="alert" className="text-[13px] font-semibold text-bad">
          Date of the next meeting is still blank: fill it in or take it out. It cannot be approved until then.
        </p>
        <p className="text-[13px] text-muted">Templates: the three kinds, and the line a draft shows when a blank could not be filled. That line takes the approve button away; a caution about language is amber and does not.</p>
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1 rounded-lg border border-dashed border-line-strong bg-surface px-3 py-2">
            <span className="flex items-center gap-2">
              <Pill>Google</Pill>
              <span className="nums text-xs font-semibold text-muted">4:00 PM</span>
            </span>
            <span className="text-[13px] font-semibold text-ink">An event from Google Calendar</span>
          </div>
          <div className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">Changed in Google Calendar: now Tue 4:00 PM. Update the meeting?</div>
        </div>
        <p className="text-[13px] text-muted">An event that is Google’s has a dashed edge and the Google label. A change made in Google is asked about in amber; Platinum never moves or removes a meeting by itself.</p>
        <PhoneFold label="A long card" count={10}>
          <Card className="p-4 text-sm">On a phone this starts closed under its name. Where there is room it is simply shown.</Card>
        </PhoneFold>
      </Block>

      <Block title="Today">
        <div className="relative h-40 overflow-hidden rounded-card border border-line bg-canvas">
          <Guilloche className="engraving-fade absolute -right-24 -top-48 h-[40rem] w-[40rem]" />
        </div>
        <p className="text-[13px] text-muted">The engraving: the line work of a diploma seal, in silver at very low contrast (the `engrave` token, one value for each theme). Behind the Today header and nowhere else, fading out before it reaches the heading. Never behind running text, never on a card.</p>
        <SeasonLine season={SAMPLE_SEASON} />
        <p className="text-[13px] text-muted">The season line: August to May, a diamond for today, a tick for each college deadline in the next 60 days. Point at a tick, or tab to it, for the students and the college. Ticks too close to tell apart are one stop.</p>
        <div className="flex flex-wrap items-center gap-6">
          <StatusRing parts={SAMPLE_CASELOAD} total={10} className="w-32" />
          <ul className="text-sm">
            {SAMPLE_CASELOAD.map((p) => (
              <li key={p.status} className="flex min-h-8 items-center gap-2.5">
                <span aria-hidden className={cx('h-2.5 w-2.5 rounded-full', STATUS_DOT[p.status])} />
                <span className="w-32 font-semibold text-heading">{STATUS_LABEL[p.status]}</span>
                <span className="nums text-ink-soft">{p.count}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[13px] text-muted">The ring draws once when it arrives and is always beside the same counts in words. Hand-written SVG, no chart library.</p>
        <Card className="max-w-xl">
          <ul>
            {SAMPLE_FOLLOW_UPS.map((row) => (
              <FollowUpRow key={row.task.id} row={row} open={false} onToggle={() => {}} />
            ))}
          </ul>
        </Card>
        <p className="text-[13px] text-muted">A follow-up row: the left edge is late, due within three days, or later, and the words say the same. One button a row.</p>
      </Block>

      <Block title="Inputs">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Text" hint="A hint sits under the field.">
            <input className={inputClass} placeholder="Placeholder" />
          </Field>
          <Field label="Disabled">
            <input className={inputClass} disabled value="Cannot be changed" readOnly />
          </Field>
          <Field label="Select">
            <select className={inputClass} defaultValue="b">
              <option value="a">First choice</option>
              <option value="b">Second choice</option>
            </select>
          </Field>
          <Field label="Date">
            <input type="date" className={inputBase} defaultValue={todayISO()} />
          </Field>
          <Field label="Textarea" className="sm:col-span-2">
            <textarea className={textareaClass} rows={3} defaultValue="Longer text goes here." />
          </Field>
          <CheckRow checked={ticked} onChange={setTicked} hint="The whole row is the target, at least 44px tall.">
            Check row
          </CheckRow>
          <CheckRow checked={false} disabled onChange={() => undefined}>
            Check row, disabled
          </CheckRow>
        </div>
      </Block>

      <Block title="Tags">
        <Row>
          <Pill>Neutral</Pill>
          <Pill tone="accent">Accent</Pill>
          <Pill tone="good">Good</Pill>
          <Pill tone="warn">Warn</Pill>
          <Pill tone="bad">Bad</Pill>
        </Row>
        <Row>
          <StatusPill status="behind" />
          <StatusPill status="slipping" />
          <StatusPill status="on_track" />
          <StatusPill status="new" />
          <OwnerChip owner="student" label="Kevin" />
          <OwnerChip owner="parent" label="Parent" />
          <OwnerChip owner="counselor" label="You" />
        </Row>
        <Row>
          <ReviewTag review="pending" />
          <ReviewTag review="approved" />
          <ReviewTag review="dismissed" />
          <ApprovalStamp approval={{ by: 'Sarah Lindqvist', at: new Date().toISOString() }} />
        </Row>
        <Row>
          <DateChip date={todayISO()} />
          <DateChip date={todayISO()} tone="bad" />
          <DateChip date={todayISO()} tone="good" />
        </Row>
      </Block>

      <Block title="Tabs, segmented control, filter chips">
        <Tabs tabs={TABS} param="sg" label="Styleguide tabs" />
        <p className="text-[13px] text-muted">Selected: {TABS.find((t) => t.key === tab)?.label}. Arrow keys move between tabs.</p>
        <Tabs tabs={VIEW_TABS} param="sgv" label="Tabs that sort one list" counts="always" />
        <p className="text-[13px] text-muted">Tabs that sort one list (the Inbox, Students) always show a count. On Students a view with nothing in it is muted. In the Inbox it is hidden, unless it is the one chosen.</p>
        <div role="group" aria-label="Selected drafts" className="flex max-w-md flex-wrap items-center gap-x-2 gap-y-1 rounded-card border border-accent-line bg-accent-soft py-1 pl-4 pr-1">
          <span className="nums mr-auto text-sm font-semibold text-heading">3 selected</span>
          <Button>Approve 3</Button>
          <Button variant="quiet">Clear</Button>
        </div>
        <p className="text-[13px] text-muted">The bar shown while rows are ticked: how many, the one thing to do to them, and Clear. The action always opens a confirmation window. A tick box shows when its row is pointed at or focused, and on every row once one is ticked; a group’s heading has a “Select all” tick and no button.</p>
        <Row>
          <SegmentedControl
            label="Language shown"
            value={segment}
            onChange={setSegment}
            options={[
              { value: 'local', label: '中文' },
              { value: 'en', label: 'English' },
              { value: 'both', label: 'Side by side' },
            ]}
          />
        </Row>
        <FilterChips
          label="Filter students"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: 12 },
            { value: 'behind', label: 'Behind', count: 3 },
            { value: 'slipping', label: 'Slipping', count: 2 },
          ]}
        />
      </Block>

      <Block title="Progress and check marks">
        <ProgressBar label="Example" done={progress} total={5} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ProgressWithCount progress={{ done: 1, total: 5, late: 2 }} status="behind" text="2 late" />
          <ProgressWithCount progress={{ done: 3, total: 5, late: 0 }} status="slipping" text="1 due soon" />
          <ProgressWithCount progress={{ done: 5, total: 5, late: 0 }} status="on_track" text="All done" />
          <ProgressWithCount progress={{ done: progress, total: 5, late: 0 }} status="new" text="Changes below" long />
        </div>
        <Row>
          <Button onClick={() => setProgress((progress + 1) % 6)}>Move the last bar</Button>
          <span className="text-[13px] text-muted">Bars ease over 400 ms when the value changes, not on first render.</span>
        </Row>
        <Row>
          <CheckCircle done={checked} label="Example task" onToggle={() => setChecked(!checked)} />
          <span className="text-sm">Press to tick: the check draws over 180 ms.</span>
          <CheckCircle done={false} label="Open" />
          <CheckCircle done={false} late label="Late" />
          <CheckCircle done label="Done" />
          <span className="text-[13px] text-muted">Open, late, done (read-only)</span>
        </Row>
      </Block>

      <Block title="AI">
        <Row>
          <AiTag />
          <AiTag source={{ kind: 'claude', model: 'model name' }} />
          <AiTag>AI brief</AiTag>
          <AiTag source={{ kind: 'placeholder', reason: 'The server has no API key.' }} />
        </Row>
        <PlaceholderNote source={{ kind: 'placeholder', reason: 'The server has no API key.' }} />
        <AiErrorNote message="The AI did not answer in time. Try again." />
        <Row>
          <Button
            variant="primary"
            disabled={ai.busy}
            onClick={() => {
              setDraft(false)
              setReview('pending')
              void ai.run(async () => {
                await new Promise((done) => setTimeout(done, 1800))
                setDraft(true)
              })
            }}
          >
            Show a draft arriving
          </Button>
          <span className="text-[13px] text-muted">Nothing is sent to the AI: this waits, then shows a sample.</span>
        </Row>
        {ai.busy && <Thinking />}
        {draft && !ai.busy && (
          <Card tone="accent" className="flex flex-col gap-3 p-5">
            <CardHeader title="Recap for Kevin" action={<AiTag />} />
            <p className="text-sm leading-relaxed">Sample text standing in for a draft. The panel fades in and the spark turns once; a draft that was already here when the page opened does neither.</p>
            <Row>
              <Button variant="primary" disabled={review === 'approved'} onClick={() => setReview('approved')}>
                Approve
              </Button>
              <ReviewTag review={review} />
            </Row>
          </Card>
        )}
        <Thinking inline label="Sorting…" />
      </Block>

      <Block title="Cards, lists and empty states" plain>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5">
            <CardHeader title="Card" count={3} sub="Radius 12, a line border, no shadow." />
          </Card>
          <Card tone="accent" className="p-5">
            <CardHeader title="AI panel" sub="On accent-soft." />
          </Card>
          <Card tone="bad" className="p-5">
            <CardHeader title="Problem" sub="On bad-tint." />
          </Card>
        </div>
        <Card>
          <CardHeader className="px-5 py-4" title="A list" count={2} />
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-surface-2 text-left text-xs text-muted">
                <th className="px-5 py-3 font-semibold">Student</th>
                <th className="px-3 py-3 font-semibold">Next deadline</th>
                <th className="px-3 py-3 text-right font-semibold">Tasks</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Kevin Zhang', 'Nov 30', '1/5'],
                ['Sophia Martinez', 'Dec 12', '11/14'],
              ].map(([name, date, tasks]) => (
                <tr key={name} className="border-t border-line transition-colors hover:bg-surface-2">
                  <td className="px-5 py-3 font-semibold text-heading">{name}</td>
                  <td className="px-3 py-3">{date}</td>
                  <td className="px-3 py-3 text-right">{tasks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <Empty title="Nothing here yet. The action that fills the list sits underneath.">
            <Button variant="primary">Add the first one</Button>
          </Empty>
        </Card>
        <Card>
          <Empty icon={FolderOpen} title="An empty state can name its own icon." />
        </Card>
      </Block>

      <Block title="Notes, disclosures and loading">
        <Note>Neutral note.</Note>
        <Note tone="accent">Accent note.</Note>
        <Note tone="warn">Warning note.</Note>
        <Note tone="bad">Error note.</Note>
        <Disclosure label="Disclosure" count={3}>
          <p className="text-sm text-ink-soft">What was closed. It cannot be reached until it is open.</p>
        </Disclosure>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-16 w-full" />
        </div>
        <p className="text-[13px] text-muted">A skeleton has the size of what will arrive, so nothing moves when it does.</p>
      </Block>

      <Block title="Things that float">
        <Row>
          <Button onClick={() => setModal(true)}>Open a modal</Button>
          <Button onClick={() => toast('Saved. This is a toast.')}>Show a toast</Button>
          <Button
            variant="danger"
            onClick={async () => {
              const yes = await confirm({ title: 'Delete file', body: 'Delete “Sample transcript”? The file is removed for good.', action: 'Delete file' })
              toast(yes ? 'You said yes. Nothing was deleted: this is a sample.' : 'Cancelled.')
            }}
          >
            Ask before deleting
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              const yes = await confirm({ title: 'Reset demo', body: 'This sample asks for a typed word.', action: 'Reset demo', word: 'RESET', wrongWord: 'Nothing was changed. Type RESET exactly to confirm.' })
              toast(yes ? 'The word was right. Nothing was changed: this is a sample.' : 'Cancelled.')
            }}
          >
            Ask for a typed word
          </Button>
        </Row>
        <p className="text-[13px] text-muted">A confirm dialog names the action on its button, and Cancel has the focus.</p>
      </Block>

      <Motion />

      <Block title="Account screens">
        <p className="max-w-2xl text-sm text-ink-soft">
          Sign in, Start a firm, the join page and the “no firm yet” screen are one card under the logo (<code>Splash</code>), with one filled button. A password field shows and hides, names the rule before it is broken, and
          tells a password manager whether it is a current or a new password.
        </p>
        <div className="grid max-w-md gap-3">
          <Field label="Choose a password" hint={PASSWORD_HINT}>
            <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
          </Field>
          <CheckRow checked={tick} onChange={setTick}>
            {STUDENT_AGE.text}
          </CheckRow>
          <CheckRow checked={tick} onChange={setTick}>
            {GUARDIAN_CONSENT.text('Kevin')}
          </CheckRow>
        </div>
      </Block>

      <Block title="Sign-ins and invitations">
        <p className="max-w-2xl text-sm text-ink-soft">
          A student’s sign-in has four states, each a pill with its own actions. An invitation’s link is shown once, in the tinted box, with Copy as the one filled button and a line saying Platinum does not send it. Destructive actions
          (Remove, Revoke, Leave firm) are outlined in red and ask first with <code>ConfirmDialog</code>.
        </p>
        <Row>
          {SIGN_IN_SAMPLES.map((s) => (
            <SignInPill key={s.studentId} signIn={s} />
          ))}
        </Row>
        <div className="max-w-md">
          <InvitationLink made={{ id: 'sample', email: 'kevin.zhang@students.example', expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), secret: 'A'.repeat(43) }} />
        </div>
      </Block>

      <Block title="Landing page">
        <p className="max-w-2xl text-sm text-ink-soft">
          The page at <code>/</code> has its own stylesheet (<code>src/landing/landing.css</code>, every class prefixed <code>lp-</code>) and uses the same tokens as everything here, so it follows the theme without its own colours. It
          adds two faces that are not downloaded: the reader’s own serif for one accent line, and the system’s handwriting face for the page of notes. Its motion is scroll position written into custom properties; only transform
          and opacity move, and reduced motion shows every end state. Nothing from it is used in the workspace.
        </p>
      </Block>

      {modal && (
        <Modal title="A modal" onClose={() => setModal(false)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              setModal(false)
            }}
          >
            <Field label="Name" hint="Radius 16, the larger shadow, and a close button with a label for screen readers.">
              <input className={inputClass} data-autofocus defaultValue="Kevin Zhang" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary">
                Save
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
