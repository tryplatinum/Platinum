// The review surface for the design: every shared component in each state,
// with the tokens they are built from. Open /app/styleguide; it is not in the
// navigation. Nothing here reads or writes the firm's data: every name is
// invented and every button only shows itself.

import { Bell, Calendar, FileText, Plus, Search, Trash2, Users } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { ESSAY_STAGES, type LinkGroup, type RailTab } from '../../../shared/essayWorkspace'
import { LOGO_SPARK } from '../../brand'
import { CommentBox, CommentCard } from '../../components/essays/editor/CommentCard'
import { PromptLine } from '../../components/essays/editor/PromptLine'
import { SelectionBar } from '../../components/essays/editor/SelectionBar'
import { SuggestionCard } from '../../components/essays/editor/SuggestionCard'
import { EssayToolbar } from '../../components/essays/editor/Toolbar'
import type { EditorHandle, EditorNow } from '../../components/essays/editor/types'
import { WordTracker } from '../../components/essays/editor/WordTracker'
import { EssayHeader, EssayRail } from '../../components/essays/workspace/EssayPage'
import { LinkedList } from '../../components/essays/workspace/LinkedButton'
import { StageDot } from '../../components/essays/workspace/stage'
import { Menu, opensMenu, under, type MenuItem } from '../../components/files/browser/Menu'
import { InventedLine } from '../../components/InventedLine'
import { Dot, HorizontalLine, Line, type DotKind, type LineEntry } from '../../components/Line'
import { Spark } from '../../components/Logo'
import { HoldRing, MOD_KEY, Reveal, useReveal } from '../../components/motion'
import { Portrait, type PortraitSize } from '../../components/Portrait'
import {
  Columns,
  DecisionBar,
  Facts,
  ModalFooter,
  RuledHeading,
  Button,
  CheckCircle,
  CheckRow,
  Disclosure,
  Empty,
  ErrorLine,
  Field,
  FilterChips,
  HeaderActions,
  Help,
  IconButton,
  KIND,
  LinkButton,
  KindIcon,
  Late,
  Modal,
  PageHeader,
  Paper,
  ProgressBar,
  ProgressRing,
  ReviewTag,
  Section,
  SectionLink,
  SegmentedControl,
  SkeletonRows,
  StatTile,
  StateDot,
  Status,
  Tabs,
  Thinking,
  cx,
  inputClass,
  NoticeLine,
  paperEditClass,
  searchClass,
  textSelectClass,
  textareaClass,
  useConfirm,
  usePageTitle,
  useTab,
  useToast,
  type Kind,
  type TabItem,
} from '../../components/ui'
import type { StudentStatus } from '../../lib/derive'
import { countdownLine } from '../../lib/notices'

// ── Tokens, read from the stylesheet so this page cannot drift from it ──────

type Theme = 'light' | 'dark'

/** Every `--color-*` value the stylesheet sets for a theme. Dark falls back to light where it sets nothing of its own. */
function readTokens(): Record<Theme, Record<string, string>> {
  const found: Record<Theme, Record<string, string>> = { light: {}, dark: {} }
  const walk = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule && /:root|:host/.test(rule.selectorText)) {
        const theme: Theme = rule.selectorText.includes('dark') ? 'dark' : 'light'
        for (const name of rule.style) if (name.startsWith('--color-')) found[theme][name] = rule.style.getPropertyValue(name).trim()
      } else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules)
    } catch {
      // A sheet from another origin cannot be read; none of ours are.
    }
  }
  found.dark = { ...found.light, ...found.dark }
  return found
}

const COLORS: { name: string; use: string }[] = [
  { name: 'canvas', use: 'The desk' },
  { name: 'surface', use: 'Page, Float' },
  { name: 'surface-2', use: 'Hover row, quiet button' },
  { name: 'paper', use: 'Paper' },
  { name: 'paper-edge', use: 'Paper’s 1px border' },
  { name: 'under', use: 'The second sheet' },
  { name: 'line', use: 'Hairlines between rows' },
  { name: 'line-strong', use: 'Input borders, tick boxes' },
  { name: 'thread', use: 'The line that joins dots' },
  { name: 'heading', use: 'Titles, names' },
  { name: 'ink', use: 'Body' },
  { name: 'muted', use: 'Secondary text' },
  { name: 'faint', use: 'Inactive sidebar, placeholders' },
  { name: 'primary', use: 'The one filled button' },
  { name: 'on-primary', use: 'Text on it' },
  { name: 'accent', use: 'Links, focus ring' },
  { name: 'accent-soft', use: 'Selected row' },
  { name: 'bad', use: 'Behind, late, errors' },
  { name: 'warn', use: 'Slipping, sample text' },
  { name: 'good', use: 'On track, approved' },
]

const TYPE: { role: string; spec: string; sample: string }[] = [
  { role: 'text-display', spec: 'Manrope 40 / 46, 600. Today’s greeting only', sample: 'Good morning, Sarah' },
  { role: 'text-title', spec: 'Manrope 28 / 34, 600', sample: 'Students' },
  { role: 'text-section', spec: 'Manrope 18 / 26, 600', sample: 'Follow-ups' },
  { role: 'text-row', spec: 'Inter 15 / 22, 600', sample: 'Kevin Zhang' },
  { role: 'text-body', spec: 'Inter 15 / 24, 400', sample: 'The tax return is the last thing the CSS Profile needs.' },
  { role: 'text-label', spec: 'Inter 14 / 20, 500', sample: 'Remind' },
  { role: 'text-caption', spec: 'Inter 13 / 18, 400', sample: 'Dad · 10 days late' },
  { role: 'text-lede', spec: 'Newsreader 20 / 30, 400', sample: 'Nothing is waiting for you.' },
  { role: 'text-letter', spec: 'Newsreader 17 / 28, 400', sample: 'Dear Mr. Zhang, a short note about Kevin’s week. 张先生您好。' },
  { role: 'text-numeral', spec: 'Manrope 28 / 32, 600, tabular', sample: '30' },
]

const PEOPLE = [
  { id: 'sg-1', name: 'Kevin Zhang' },
  { id: 'sg-2', name: 'Emily Chen' },
  { id: 'sg-3', name: 'Mia Lin' },
  { id: 'sg-4', name: 'Daniel Kim' },
  { id: 'sg-5', name: 'Sophia Martinez' },
  { id: 'sg-8', name: 'Ethan Nguyen' },
  { id: 'sg-9', name: 'Grace Huang' },
  { id: 'sg-10', name: '陳志豪' },
]
const SIZES: PortraitSize[] = [24, 28, 40, 48, 64]
const STATUSES: StudentStatus[] = ['behind', 'slipping', 'on_track', 'new']
const DOTS: { kind: DotKind; use: string }[] = [
  { kind: 'now', use: 'Happening now' },
  { kind: 'next', use: 'The next one' },
  { kind: 'later', use: 'Later, or scheduled' },
  { kind: 'past', use: 'Done, sent' },
  { kind: 'late', use: 'Late, failed, not logged' },
  { kind: 'ai', use: 'Written by the assistant' },
]

const TABS: TabItem<'all' | 'send' | 'files' | 'lists'>[] = [
  { key: 'all', label: 'All', count: 30 },
  { key: 'send', label: 'To send', count: 12 },
  { key: 'files', label: 'Files', count: 3 },
  { key: 'lists', label: 'College lists', count: 0 },
]

const LONG_TABS: TabItem[] = [
  { key: 'all', label: 'All', count: 10 },
  { key: 'attention', label: 'Behind or slipping', count: 5 },
  { key: 'parent', label: 'Waiting on a parent', count: 2 },
  { key: 'student', label: 'Waiting on a student', count: 6 },
  { key: 'c27', label: 'Class of 2027', count: 6 },
  { key: 'c28', label: 'Class of 2028', count: 3 },
]

const MOTION: [string, string, string, string][] = [
  ['Route change', 'Navigation', 'The Page’s content cross-fades and rises 8px; the frame and sidebar stay; the nav dot travels', '250ms'],
  ['Student row to page', 'Navigation from a row or the peek', 'The portrait and name morph into the header', '250ms'],
  ['Peek', 'Open, close', 'Slides from 24px right and fades; leaves 12px right', '200ms in, 120ms out'],
  ['Line', 'First paint', 'The line draws from the top, dots fade in 30ms apart', '400ms'],
  ['Rings and bars', 'First paint', 'The stroke draws once', '400ms'],
  ['Row hover', 'Pointer', 'The fill fades in', '150ms'],
  ['Buttons', 'Press', 'Scale 0.97', '80ms'],
  ['Tabs', 'Change', 'The underline slides', '200ms'],
  ['Approval stamp', 'Approve', 'The spark draws and fills, the Paper leaves right, the next rises', '440ms'],
  ['Hold ring', 'Queued message', 'The ring empties', '10s linear'],
  ['AI draft arriving', 'A draft asked for on this screen', 'Paper text fades in by line, 40ms apart', '600ms cap'],
  ['Assistant working', 'Request in flight', 'The spark turns', 'Until done'],
  ['Inbox zero', 'A tab becomes empty', 'The spark draws', '600ms'],
  ['Menus, toasts', 'Open', '4px rise and fade', '120ms, 200ms'],
]

const Group = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('flex flex-wrap items-center gap-4', className)}>{children}</div>
const Label = ({ children }: { children: ReactNode }) => <p className="text-caption text-muted">{children}</p>
const span = () => ({ from: new Date().toISOString(), until: new Date(Date.now() + 10_000).toISOString() })

function Swatches({ theme, values }: { theme: Theme; values: Record<string, string> }) {
  return (
    <div>
      <Label>{theme === 'light' ? 'Light' : 'Dark'}</Label>
      <ul className="mt-2 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {COLORS.map((c) => {
          const value = values[`--color-${c.name}`] ?? ''
          return (
            <li key={c.name} className="flex min-h-12 items-center gap-3 border-b border-line">
              {/* The value comes from the stylesheet, so the swatch shows the other theme's colour too. */}
              <span aria-hidden className="h-8 w-8 shrink-0 rounded-control shadow-[inset_0_0_0_1px_var(--color-line-strong)]" style={{ background: value }} />
              <span className="min-w-0 flex-1">
                <span className="text-label block text-heading">{c.name}</span>
                <span className="text-caption block truncate text-muted">{c.use}</span>
              </span>
              <code className="nums text-caption shrink-0 text-muted">{value.startsWith('var(') ? value.slice(12, -1) : value}</code>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default function Styleguide() {
  usePageTitle('Styleguide')
  const toast = useToast()
  const confirm = useConfirm()
  const tab = useTab(TABS, 'sg')
  const [tokens, setTokens] = useState<Record<Theme, Record<string, string>>>()
  useEffect(() => setTokens(readTokens()), [])
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  const [modal, setModal] = useState<'plain' | 'wide'>()
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<'all' | 'drafts' | 'weekly'>('all')
  const [scope, setScope] = useState<'all' | 'tasks'>('all')
  const [checked, setChecked] = useState(true)
  const [done, setDone] = useState(false)
  const [selected, setSelected] = useState('sg-2')
  const [sparkRun, setSparkRun] = useState(0)
  const [hold, setHold] = useState(span)
  const [draft, setDraft] = useState('Dear Mr. Zhang,\nKevin still needs the 2025 tax return for the CSS Profile.\nCould you upload it this week?')
  const [arriving, setArriving] = useState(0)
  const reveal = useReveal(true)

  const items: MenuItem[] = [
    { label: 'Log a meeting', onChoose: () => toast('Log a meeting') },
    { label: 'Schedule a meeting', hint: 'A second line', onChoose: () => toast('Schedule a meeting') },
    { label: 'By student', current: true, divide: true },
    { label: 'Not available', disabled: true },
    { label: 'Delete', danger: true, divide: true, icon: <Trash2 size={16} strokeWidth={1.75} aria-hidden /> },
  ]

  const schedule: LineEntry[] = [
    { key: 'a', kind: 'late', when: <span className="text-bad">Not logged</span>, title: 'Kevin Zhang', action: <Button variant="text">Log</Button>, hint: 'UC submission check · Zoom' },
    { key: 'b', kind: 'now', when: '3:00', title: 'Emily Chen', action: <Button variant="text">Brief</Button> },
    { key: 'c', kind: 'next', when: '4:30', title: 'Daniel Kim', action: <Button variant="text">Brief</Button> },
    { key: 'd', kind: 'later', when: '5:15', title: 'Dentist', caption: 'From your calendar' },
  ]
  const thread: LineEntry[] = [
    { key: 'a', kind: 'past', title: 'Nov 24', caption: 'Sent · Email', children: <Paper className="mt-2">Thank you for meeting on Saturday. My notes are on Kevin’s page.</Paper> },
    { key: 'r', kind: 'past', title: 'Zhang Wei', caption: 'Reply · Nov 25', children: <Paper className="mt-2">Thank you. I will send the return on Thursday.</Paper> },
    { key: 'b', kind: 'later', title: 'Dec 6', caption: 'Scheduled' },
    {
      key: 'c',
      kind: 'ai',
      title: 'Reminder',
      children: (
        <div className="mt-2 flex flex-col gap-3">
          <Paper ai to="To Zhang Wei · Email · English">
            A short reminder that the 2025 tax return is still needed for the CSS Profile.
          </Paper>
          <Group className="gap-2">
            <Button variant="primary">Approve and send</Button>
            <Button variant="text">Skip</Button>
          </Group>
        </div>
      ),
    },
    { key: 'd', kind: 'late', title: 'Dec 1', caption: <span className="text-bad">Not sent. The address was refused.</span> },
  ]

  return (
    <>
      <PageHeader
        title="Styleguide"
        sub="The Page and the Line."
        help={
          <>
            <p>Every shared component, in each state, built from the tokens in src/index.css.</p>
            <p>Change the theme from your name in the sidebar.</p>
          </>
        }
      />

      <div className="flex flex-col gap-12">
        <Section title="Type" count="Ten roles">
          <ul>
            {TYPE.map((t) => (
              <li key={t.role} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-line py-3">
                <span className="w-48 shrink-0">
                  <code className="text-label block text-heading">{t.role}</code>
                  <span className="text-caption block text-muted">{t.spec}</span>
                </span>
                <span className={cx(t.role, 'min-w-0 flex-1')}>{t.sample}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Colour" count="Both themes">
          <div className="grid gap-8 xl:grid-cols-2">
            {tokens && <Swatches theme="light" values={tokens.light} />}
            {tokens && <Swatches theme="dark" values={tokens.dark} />}
          </div>
        </Section>

        <Section title="Surfaces" count="Three">
          <div className="grid gap-8 rounded-control bg-canvas p-8 md:grid-cols-3">
            <div className="page p-6">
              <p className="text-row">Page</p>
              <p className="text-caption text-muted">Everything sits on one. A second sheet shows under its left and bottom edges.</p>
            </div>
            <div className="paper">
              <p className="text-letter">Paper</p>
              <p className="text-caption text-muted">Words written to a family. The only bordered box on a Page.</p>
            </div>
            <div className="float p-6">
              <p className="text-row">Float</p>
              <p className="text-caption text-muted">Menus, modals, popovers, the peek.</p>
            </div>
          </div>
        </Section>

        <Section title="Portrait">
          <div className="flex flex-col gap-4">
            <Group>
              {SIZES.map((size) => (
                <span key={size} className="flex flex-col items-center gap-1">
                  <Portrait name="Kevin Zhang" id="sg-1" size={size} />
                  <span className="nums text-caption text-muted">{size}</span>
                </span>
              ))}
            </Group>
            <Group>
              {PEOPLE.map((p) => (
                <span key={p.id} className="flex items-center gap-2">
                  <Portrait name={p.name} id={p.id} size={40} />
                  <span className="text-row">{p.name}</span>
                </span>
              ))}
            </Group>
            <Label>Six pairs, picked by a hash of the id: the same person is the same colour everywhere.</Label>
          </div>
        </Section>

        <Section title="Section" count={3} action={<SectionLink to="/app/styleguide">See all</SectionLink>}>
          <p className="text-body">A heading on a line, an optional count, text links at the far right on the same baseline, then content 16px below. No box, no fill, no padding.</p>
          <div className="mt-4 grid grid-cols-2 border-y border-line sm:grid-cols-4">
            <StatTile to="/app/styleguide" value={2} label="Meetings" />
            <StatTile to="/app/styleguide" value={30} label="To review" />
            <StatTile to="/app/styleguide" value={10} label="Follow-ups" chip={{ text: '4 late', tone: 'bad' }} />
            <StatTile to="/app/styleguide" value={5} label="Behind" tone="bad" />
          </div>
        </Section>

        <Section title="Heading rule">
          <div className="flex flex-col gap-6">
            <Label>Every section heading sits on a 1px line: 12px under the text, 16px above the content. A heading under another is the same line at a smaller size.</Label>
            <RuledHeading count={5} action={<SectionLink to="/app/styleguide">Add</SectionLink>}>
              Tasks
            </RuledHeading>
            <RuledHeading level={3} count={2}>
              Parent updates
            </RuledHeading>
            <Label>A form section: fields in two columns, and Save on a footer row with a line above it, shown once something changed.</Label>
            <Section
              title="Academic profile"
              footer={
                <>
                  <Button>Cancel</Button>
                  <Button variant="primary">Save</Button>
                </>
              }
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="GPA">
                  <input className={inputClass} defaultValue="3.94" />
                </Field>
                <Field label="SAT">
                  <input className={inputClass} defaultValue="1540" />
                </Field>
              </div>
            </Section>
          </div>
        </Section>

        <Section title="Facts">
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <Label>One row per fact, the label at the left, a line under every row, 40px a row.</Label>
              <Facts
                className="mt-3"
                facts={[
                  { label: 'When', value: 'Thu, Dec 10 · 3:00 PM' },
                  { label: 'About', value: 'RD supplements review' },
                  { label: 'Length and place', value: '45 min · Zoom' },
                  { label: 'Due next', value: 'UC application, in 6 days' },
                ]}
              />
            </div>
            <div>
              <Label>In one line, the last fact truncating.</Label>
              <Facts
                line
                className="mt-3"
                facts={[
                  { label: 'Met', value: 'Tue, Dec 1' },
                  { label: 'Next', value: 'Sat, Dec 5, 4:30 PM' },
                  { label: '', value: 'Early decision results and the regular decision list' },
                ]}
              />
            </div>
          </div>
        </Section>

        <Section title="Two columns">
          <Label>A 1px line between the main and the side column, as tall as the shorter one, 32px either side. The side column ends at the content's right edge.</Label>
          <Columns
            className="mt-4"
            main={
              <Section title="Follow-ups" count={6} action={<SectionLink to="/app/styleguide">All</SectionLink>}>
                <ul>
                  {['Kevin Zhang', 'Mia Lin', 'Daniel Kim'].map((name) => (
                    <li key={name} className="text-row flex min-h-12 items-center justify-between border-b border-line">
                      {name}
                      <Button>Remind</Button>
                    </li>
                  ))}
                </ul>
              </Section>
            }
            side={
              <Section title="Schedule" action={<SectionLink to="/app/styleguide">Calendar</SectionLink>}>
                <p className="text-row text-muted">Nothing today.</p>
              </Section>
            }
          />
        </Section>

        <Section title="Decision bar">
          <Label>One bar, stuck to the bottom of its pane, a line above. Filled action, quiet Edit, text Discard. Why the usual way is closed goes inside it.</Label>
          <DecisionBar className="!static mt-3" note="Send by hand in WeChat.">
            <Button variant="primary">Approve</Button>
            <Button>Edit</Button>
            <Button variant="text">Discard</Button>
          </DecisionBar>
        </Section>

        <Section title="Line">
          <div className="flex flex-col gap-8">
            <Group className="gap-x-8">
              {DOTS.map((d) => (
                <span key={d.kind} className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center">
                    <Dot kind={d.kind} />
                  </span>
                  <span>
                    <code className="text-label block text-heading">{d.kind}</code>
                    <span className="text-caption block text-muted">{d.use}</span>
                  </span>
                </span>
              ))}
            </Group>
            <div className="grid gap-8 lg:grid-cols-2">
              <div>
                <Label>With times: a schedule</Label>
                <Line times entries={schedule} label="Sample schedule" />
              </div>
              <div>
                <Label>Without: a thread, each message on Paper</Label>
                <Line entries={thread} label="Sample thread" indent={(e) => e.key === 'r'} />
              </div>
            </div>
            <div>
              <Label>Horizontal: the application year</Label>
              <HorizontalLine
                className="mt-4"
                label="Sample application year"
                points={[
                  { key: 'p1', at: 0.12, kind: 'past', hint: 'Early deadline' },
                  { key: 'now', at: 0.42, kind: 'now', hint: 'Today' },
                  { key: 'p2', at: 0.46, kind: 'next', hint: 'UC application · Kevin, Emily' },
                  { key: 'p3', at: 0.55, kind: 'later', hint: 'Regular decision' },
                  { key: 'p4', at: 0.58, kind: 'later', hint: 'Regular decision' },
                ]}
                labels={[
                  { at: 0, text: 'Aug' },
                  { at: 0.42, text: 'Dec' },
                  { at: 1, text: 'May' },
                ]}
              />
            </div>
          </div>
        </Section>

        <Section title="Paper">
          <div className="grid gap-8 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label>Plain</Label>
              <Paper>Thank you for meeting on Saturday. My notes are on Kevin’s page.</Paper>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Recipient line and the spark: an AI draft</Label>
              <Paper ai to="To Zhang Wei · WeChat · Simplified Chinese" lang="zh-Hans">
                张先生您好，Kevin 的 CSS Profile 还需要 2025 年的报税表，方便的话请在本周内上传。
              </Paper>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Sample text, not from the AI: the spark is amber</Label>
              <Paper ai={{ kind: 'placeholder', reason: 'The server has no API key.' }} to="To Kevin Zhang · Text · English">
                Hi Kevin, a reminder that PIQ 3 and 4 are due.
              </Paper>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Both languages in one Paper</Label>
              <Paper ai to="To Chen Chih-hao · Email">
                <p className="text-caption mb-1 text-muted">Traditional Chinese</p>
                <p lang="zh-Hant">陳先生您好，附上 Emily 本週的進度。</p>
                <hr className="my-4 border-line" />
                <p className="text-caption mb-1 text-muted">English</p>
                <p>Dear Mr. Chen, here is Emily’s progress this week.</p>
              </Paper>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Being edited</Label>
              <div className="paper max-w-[680px]">
                <textarea aria-label="Draft" rows={4} className={paperEditClass} value={draft} onChange={(e) => setDraft(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Group>
                <Label>Arriving: lines fade in 40ms apart</Label>
                <Button variant="text" onClick={() => setArriving((n) => n + 1)}>
                  Play
                </Button>
              </Group>
              <Paper key={arriving} ai arriving={arriving > 0}>
                {draft}
              </Paper>
            </div>
          </div>
        </Section>

        <Section title="Buttons" count="Three kinds">
          <div className="flex flex-col gap-4">
            <Group>
              <Button variant="primary">Primary</Button>
              <Button>Quiet</Button>
              <Button variant="text">Text</Button>
              <Button variant="danger">Discard</Button>
            </Group>
            <Group>
              <Button variant="primary" keys={`${MOD_KEY}↵`}>
                Approve
              </Button>
              <Button keys="E">Edit</Button>
              <Button variant="primary" busy>
                Saving
              </Button>
              <Button
                busy={busy}
                onClick={() => {
                  setBusy(true)
                  setTimeout(() => setBusy(false), 1500)
                }}
              >
                Press for busy
              </Button>
              <Button variant="primary" disabled>
                Disabled
              </Button>
              <Button disabled>Disabled</Button>
              <Button variant="text" disabled>
                Disabled
              </Button>
              <Button aria-label="Remind" className="w-10 px-0!">
                <Bell size={16} strokeWidth={1.75} aria-hidden />
              </Button>
            </Group>
            <Label>One Primary to a view. Press scales to 0.97. Busy keeps the label and shows a ring after 200ms. Destructive actions are Text in red.</Label>
          </div>
        </Section>

        <Section title="Status and kind">
          <div className="flex flex-col gap-4">
            <Group className="gap-x-8">
              {STATUSES.map((s) => (
                <Status key={s} status={s} />
              ))}
              <StateDot tone="good">Connected</StateDot>
              <StateDot tone="neutral">Off</StateDot>
              <StateDot tone="warn">Reconnect</StateDot>
            </Group>
            <Group className="gap-x-6">
              {(Object.keys(KIND) as Kind[]).map((k) => (
                <span key={k} className="flex items-center gap-2">
                  <KindIcon kind={k} />
                  <span aria-hidden className="text-caption text-muted">
                    {KIND[k].name}
                  </span>
                </span>
              ))}
            </Group>
            <Group className="gap-x-8">
              <Late>10 days late</Late>
              <ReviewTag review="approved" />
              <ReviewTag review="dismissed" />
              <span className="flex items-center gap-2">
                <CheckCircle done={done} label="Sample task" onToggle={() => setDone(!done)} />
                <CheckCircle done={false} late label="Late task" />
              </span>
              <span className="flex items-center gap-2">
                <ProgressRing done={5} total={15} />
                <span className="nums text-caption text-muted">5/15</span>
              </span>
              <ProgressBar label="Sample progress" done={3} total={8} className="w-40" />
            </Group>
          </div>
        </Section>

        <Section title="Tabs and filters">
          <div className="flex flex-col gap-4">
            <Tabs tabs={TABS} param="sg" label="Sample tabs" counts="always" />
            <Label>Showing “{tab}”. The underline slides. The count on the selected tab is the one filled pill in the product.</Label>
            {/* A row that does not fit: it scrolls sideways, the cut edge fades under an arrow, and the chosen tab stays in sight. */}
            <div className="max-w-[340px]">
              <Tabs tabs={LONG_TABS} param="sgl" label="Tabs that do not fit" counts="always" />
            </div>
            <Label>In 340px. Scroll it, press the arrow, or use the arrow keys. With the first tab chosen the row rests at its start, so the first is never cut.</Label>
            <FilterChips
              label="Sample filters"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All', count: 24 },
                { value: 'drafts', label: 'Drafts', count: 6 },
                { value: 'weekly', label: 'Weekly', count: 10 },
              ]}
            />
            <Group>
              <SegmentedControl
                label="What to draft"
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'all', label: 'Everything' },
                  { value: 'tasks', label: 'Tasks only' },
                ]}
              />
              <select aria-label="Sample text menu" className={textSelectClass} defaultValue="student">
                <option value="student">By student</option>
                <option value="oldest">Oldest first</option>
              </select>
            </Group>
          </div>
        </Section>

        <Section title="Page header buttons">
          <div className="flex flex-col gap-4">
            <HeaderActions menu={[{ label: 'Student link' }, { label: 'Sign-in' }]} help={<p>How this page works, in three lines at most.</p>}>
              <Button onClick={() => toast('To review')}>To review (4)</Button>
              <Button onClick={() => toast('Message')}>Message</Button>
              <Button variant="primary" onClick={() => toast('Log a meeting')}>
                Log a meeting
              </Button>
            </HeaderActions>
            <Label>At 640px and wider: quiet buttons, “More” for what is always in a menu, the one filled button last, then “?”.</Label>
            <HeaderActions fold menu={[{ label: 'Student link' }, { label: 'Sign-in' }]} help={<p>How this page works, in three lines at most.</p>}>
              <Button onClick={() => toast('To review')}>To review (4)</Button>
              <Button onClick={() => toast('Message')}>Message</Button>
              <Button variant="primary" onClick={() => toast('Log a meeting')}>
                Log a meeting
              </Button>
            </HeaderActions>
            <Label>Below 640px: the filled button, “More” holding the rest, and “?”. One or two buttons that fit stay as they are.</Label>
            <InventedLine />
            <Label>Under the header on Today and Students while the firm holds invented students, and not otherwise. “Remove them” asks first and leaves every student the counselor added.</Label>
            <Group className="gap-0">
              <IconButton label="New" className="h-11 w-11">
                <Plus size={20} strokeWidth={1.75} aria-hidden />
              </IconButton>
              <IconButton label="Search" className="h-11 w-11">
                <Search size={20} strokeWidth={1.75} aria-hidden />
              </IconButton>
            </Group>
            <Label>Below 1024px New and Search are icons at the top right of every page. There is no floating button.</Label>
            <Group className="gap-2">
              <span className="text-label text-muted">Assistant</span>
              <span role="img" aria-label="The assistant is off right now. Drafts are not being written by AI." title="The assistant is off right now. Drafts are not being written by AI." className="h-1.5 w-1.5 rounded-full bg-warn" />
            </Group>
            <Label>The amber dot beside “Assistant” shows only while the assistant is off, and says so on hover and to a screen reader.</Label>
          </div>
        </Section>

        <Section title="Row">
          <ul role="listbox" aria-label="Sample rows">
            {PEOPLE.slice(0, 4).map((p, i) => (
              <li key={p.id} role="option" aria-selected={selected === p.id} tabIndex={0} onClick={() => setSelected(p.id)} onKeyDown={(e) => e.key === 'Enter' && setSelected(p.id)} className="row flex min-h-16 cursor-pointer items-center gap-3 border-b border-line">
                <Portrait name={p.name} id={p.id} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="text-row block">{p.name}</span>
                  <span className="text-caption block text-muted">{i === 0 ? 'Dad · 10 days late' : 'You · due Dec 6'}</span>
                </span>
                <Status status={STATUSES[i]} />
                <Button>Remind</Button>
              </li>
            ))}
          </ul>
          <Label>Hover fills 12px past the text on both sides. Selected adds a 2px navy rule at the left. Actions are always visible.</Label>
        </Section>

        <Section title="Inputs">
          <div className="grid max-w-[600px] gap-4">
            <Field label="Name" hint="Signs your messages.">
              <input className={inputClass} defaultValue="Sarah Lindqvist" />
            </Field>
            <Field label="Disabled">
              <input className={inputClass} disabled defaultValue="Cannot be changed" />
            </Field>
            <Field label="Notes">
              <textarea className={textareaClass} rows={3} placeholder="Notes" />
            </Field>
            <label className="relative block">
              <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input type="search" aria-label="Search" placeholder="Search" className={searchClass} />
            </label>
            <CheckRow checked={checked} onChange={setChecked} hint="Takes effect at once.">
              Sort files automatically
            </CheckRow>
          </div>
        </Section>

        <Section title="Notification" sub="One line, 32px tall (36px under a finger), at most 320px wide. Its action is a text link. At most three show, newest at the bottom.">
          <div data-styleguide-notices className="flex flex-col items-start gap-2">
            <NoticeLine>Profile saved.</NoticeLine>
            <NoticeLine action={{ label: 'Undo', onPress: () => {} }}>Task deleted.</NoticeLine>
            <NoticeLine>The meeting is removed here, but its event could not be removed from Google Calendar. Remove it there.</NoticeLine>
            <NoticeLine tone="alert" stays onClose={() => {}} action={{ label: 'Try again', onPress: () => {} }}>
              Your change to the task was not saved. There is no connection right now.
            </NoticeLine>
            <NoticeLine action={{ label: 'Reload', onPress: () => {} }}>Platinum was updated.</NoticeLine>
            <NoticeLine action={{ label: 'Review', onPress: () => {} }}>Drafts for Nora are ready</NoticeLine>
            <NoticeLine action={{ label: 'View', onPress: () => {} }}>Helen Vale replied</NoticeLine>
            <NoticeLine action={{ label: 'View', onPress: () => {} }}>Sent to Helen Vale</NoticeLine>
            <NoticeLine action={{ label: 'View', onPress: () => {} }}>3 messages sent</NoticeLine>
            <NoticeLine action={{ label: 'View', onPress: () => {} }}>Reminder sent to Nora automatically</NoticeLine>
            <NoticeLine tone="alert" stays onClose={() => {}} action={{ label: 'See why', onPress: () => {} }}>
              Not sent to Helen Vale
            </NoticeLine>
            <NoticeLine lead={<HoldRing key={hold.from} {...hold} size={14} className="mt-0.5" />} action={{ label: 'Undo', onPress: () => setHold(span()) }}>
              {countdownLine(1, 9)}
            </NoticeLine>
            <NoticeLine lead={<HoldRing key={`${hold.from}-3`} {...hold} size={14} className="mt-0.5" />} action={{ label: 'Undo', onPress: () => setHold(span()) }}>
              {countdownLine(3, 9)}
            </NoticeLine>
          </div>
          <p className="text-caption mt-3 text-muted">A sentence that does not fit is cut, and opens in full on hover and on focus. One that stays has a close button and the alert colour.</p>
          <Group>
            <Button
              onClick={() => {
                toast('First.')
                toast('Second.')
                toast('Third.')
                toast('Fourth: the first has left.')
              }}
            >
              Show four
            </Button>
          </Group>
        </Section>

        <Section title="Menu, modal, toast, help">
          <Group>
            <Button {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)}>
              Menu
            </Button>
            <Button onClick={() => setModal('plain')}>Modal</Button>
            <Button onClick={() => setModal('wide')}>Wide modal</Button>
            <Button onClick={() => toast('Saved.')}>Toast</Button>
            <Button onClick={() => void confirm({ title: 'Delete file', body: 'Delete “transcript-fall.pdf”? This cannot be undone.', action: 'Delete file' })}>Confirm</Button>
            <Help>
              <p>Explanations of how a page works live behind this.</p>
              <p>The page itself keeps a title and at most one sentence.</p>
            </Help>
          </Group>
          {menu && <Menu label="Sample menu" items={items} at={menu} onClose={() => setMenu(undefined)} header="Alder & Vine" />}
          {modal && (
            <Modal title="Log a meeting" wide={modal === 'wide'} onClose={() => setModal(undefined)}>
              <div className="flex flex-col gap-4">
                <Field label="Notes">
                  <textarea data-autofocus className={textareaClass} rows={4} placeholder="Notes" />
                </Field>
              </div>
              <ModalFooter note="Nothing is sent until you approve.">
                <Button onClick={() => setModal(undefined)}>Cancel</Button>
                <Button variant="primary" onClick={() => setModal(undefined)}>
                  Log
                </Button>
              </ModalFooter>
            </Modal>
          )}
        </Section>

        <Section title="Empty, loading, error">
          <div className="grid gap-8 lg:grid-cols-3">
            <div>
              <Label>Empty</Label>
              <Empty title="No students yet.">
                <Button>Add student</Button>
              </Empty>
            </div>
            <div>
              <Label>Loading, shown after 200ms</Label>
              <SkeletonRows rows={3} />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Error</Label>
              <ErrorLine onRetry={() => toast('Trying again')}>Your calendar could not be loaded.</ErrorLine>
            </div>
          </div>
          <Disclosure label="Done" count={3} className="mt-4">
            <p className="text-body">What a disclosure holds.</p>
          </Disclosure>
          <Group className="mt-2">
            <Button {...reveal.button}>{reveal.open ? 'Close' : 'Open'}</Button>
          </Group>
          <Reveal open={reveal.open} id={reveal.id}>
            <p className="text-body py-2">A section that opens by height in 200ms and closes in 120ms.</p>
          </Reveal>
        </Section>

        <Section title="The spark">
          <div className="flex flex-col gap-4">
            <Group className="gap-x-8">
              <span className="flex items-center gap-2">
                <Spark size={24} />
                <span className="text-caption text-muted">Still</span>
              </span>
              <span key={`t${sparkRun}`} className="flex items-center gap-2">
                <Spark size={24} motion="turn" />
                <span className="text-caption text-muted">Turn: a draft arrived</span>
              </span>
              <span className="flex items-center gap-2">
                <Spark size={24} motion="work" />
                <span className="text-caption text-muted">Work: the assistant is working</span>
              </span>
              <span key={`d${sparkRun}`} className="flex items-center gap-2" style={{ ['--spark-draw' as string]: '600ms' }}>
                <Spark size={24} motion="draw" />
                <span className="text-caption text-muted">Draw: approved, or all clear</span>
              </span>
              <Button variant="text" onClick={() => setSparkRun((n) => n + 1)}>
                Play
              </Button>
            </Group>
            <Thinking label="Reading Kevin’s tasks…" />
            <Group className="gap-x-8">
              <span className="flex items-center gap-2">
                <img src={LOGO_SPARK.src} width={64} height={64} alt="" className="rounded-control" />
                <span className="text-caption text-muted">The logo’s star</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="flex h-16 w-16 items-center justify-center rounded-control bg-primary">
                  {/* The glyph fills its box; the logo's crop leaves room around the star. This is the same star at the crop's scale. */}
                  <Spark size={64} className="-translate-x-[1.7%] -translate-y-[2.6%] scale-[0.86] text-on-primary" />
                </span>
                <span className="text-caption text-muted">Inline, drawn</span>
              </span>
              <span className="flex items-center gap-2">
                <span data-spark-overlay className="relative block h-16 w-16">
                  <img src={LOGO_SPARK.src} width={64} height={64} alt="" className="rounded-control" />
                  <Spark size={64} className="absolute inset-0 -translate-x-[1.7%] -translate-y-[2.6%] scale-[0.86] text-bad opacity-60" />
                </span>
                <span className="text-caption text-muted">One over the other, to compare the tracing</span>
              </span>
            </Group>
            <Group>
              <span className="flex items-center gap-2 text-heading">
                <HoldRing key={hold.from} {...hold} />
                <span className="text-caption text-muted">The 10 second hold: the line closed into a ring</span>
              </span>
              <Button variant="text" onClick={() => setHold(span())}>
                Play
              </Button>
            </Group>
          </div>
        </Section>

        <Section title="Motion">
          <div className="overflow-x-auto">
            <table className="text-caption w-full min-w-[640px] text-left">
              <thead>
                <tr className="text-muted">
                  {['Where', 'Trigger', 'What moves', 'Timing'].map((h) => (
                    <th key={h} scope="col" className="border-b border-line py-2 pr-4 font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MOTION.map(([where, trigger, what, timing]) => (
                  <tr key={where}>
                    <th scope="row" className="text-label border-b border-line py-2 pr-4 text-heading">
                      {where}
                    </th>
                    <td className="border-b border-line py-2 pr-4 text-muted">{trigger}</td>
                    <td className="border-b border-line py-2 pr-4 text-ink">{what}</td>
                    <td className="nums whitespace-nowrap border-b border-line py-2 text-muted">{timing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Label>Only transform, opacity, stroke-dashoffset and clip-path move. Nothing loops but the spark while the assistant works. With reduced motion, nothing moves.</Label>
        </Section>

        <EssayWorkspaceSizes />
      </div>
    </>
  )
}

// ── The essay workspace's compact tier ───────────────────────────────────────
// Every piece "Sizes" names, at its real size. The real components are drawn
// from plain props; what has no component yet is a static sample, and its
// caption says so. Nothing here mounts the editor or a sync.

const noop = () => undefined
/** The editor the controls would call: every command does nothing here. */
const NO_EDITOR = new Proxy({} as EditorHandle, { get: () => noop })

const EDITOR: EditorNow = {
  mode: 'editing',
  editable: true,
  canFormat: true,
  canUndo: true,
  canRedo: false,
  style: 'normal',
  align: 'left',
  lineSpacing: 1.5,
  spaceAfter: false,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  count: 412,
  words: 412,
  characters: 2318,
  limit: { unit: 'words', max: 650 },
  reading: 'off',
  zoom: 'fit',
}
const editor = (over: Partial<EditorNow> = {}): EditorNow => ({ ...EDITOR, ...over })

const ESSAY_LINKS: LinkGroup[] = [
  { name: 'Uses', items: [{ kind: 'story', id: 'sg-story-1', title: 'Rebuilding the software team', note: 'In the draft' }, { kind: 'story', id: 'sg-story-2', title: 'The path-planning library' }] },
  { name: 'Starting point for', items: [{ kind: 'essay', id: 'sg-essay-3', title: 'PIQ 3 · Greatest talent or skill', note: 'Drafting' }] },
]

const ESSAY_TABS: TabItem<'essays' | 'stories' | 'queue'>[] = [
  { key: 'essays', label: 'Essays', count: 9 },
  { key: 'stories', label: 'Stories', count: 4 },
  { key: 'queue', label: 'To review', count: 2 },
]

const RAIL_TABS: { key: RailTab; label: string; count?: string }[] = [
  { key: 'chat', label: 'Chat' },
  { key: 'plan', label: 'Plan', count: '2/4' },
  { key: 'assistant', label: 'Assistant' },
]

const WORKSPACE_TYPE: { role: string; weight?: string; spec: string; sample: string }[] = [
  { role: 'text-letter', spec: 'Story text and the plan page · 17/28, 16/26 under 768px', sample: 'The robot stopped in the middle of the field, and nobody on the team knew why.' },
  { role: 'text-section', spec: 'A document’s title on its page · 18/26', sample: 'Common App personal statement' },
  { role: 'text-row', spec: 'A student-level view heading · 15/22 semibold', sample: 'Essays' },
  { role: 'text-label', weight: 'font-normal', spec: 'Rows, chat, the rail’s content · 14/20, 400', sample: 'The ending is quieter now. Is that right?' },
  { role: 'text-label', spec: 'Names in rows, a section name in the rail · 14/20, 500', sample: 'Kevin Zhang' },
  { role: 'text-caption', spec: 'Everything secondary · 13/18, muted', sample: 'Due Tue · 412 of 650 words' },
]

const PROMPT = 'Some students have a background, identity, interest, or talent that is so meaningful they believe their application would be incomplete without it. If this sounds like you, then please share your story.'

/** A sample's caption: the piece and its size. */
const SizeLabel = ({ children }: { children: ReactNode }) => <p className="text-caption mb-2 text-muted">{children}</p>

function EssayWorkspaceSizes() {
  const [railOpen, setRailOpen] = useState(true)
  const [commenting, setCommenting] = useState(false)
  const [chip, setChip] = useState<'all' | 'mine' | 'late'>('all')
  const [view, setView] = useState<'draft' | 'plan'>('draft')

  return (
    <Section title="Essay workspace" sub="The compact tier, used only on the essay and story pages, the student’s Essays tab and the queue. Each piece at its real size.">
      <div className="flex flex-col gap-10">
        {/* ── Type ── */}
        <div>
          <SizeLabel>Type · the roles that exist, nothing under 13px, no uppercase</SizeLabel>
          <ul>
            {WORKSPACE_TYPE.map((t) => (
              <li key={`${t.role}${t.weight ?? ''}`} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-line py-3">
                <span className="w-60 shrink-0">
                  <code className="text-label block text-heading">
                    {t.role}
                    {t.weight && ` ${t.weight}`}
                  </code>
                  <span className="text-caption block text-muted">{t.spec}</span>
                </span>
                <span className={cx(t.role, t.weight, t.role === 'text-caption' && 'text-muted', 'min-w-0 flex-1')}>{t.sample}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* ── Controls ── */}
        <div className="flex flex-col gap-4">
          <div>
            <SizeLabel>Button sm · 32px (44px under a finger), caption medium, 10px each side. One filled button to a screen</SizeLabel>
            <Group className="gap-2">
              <Button size="sm" variant="primary">
                Send review
              </Button>
              <Button size="sm">Quiet</Button>
              <Button size="sm" variant="text">
                Text link
              </Button>
              <Button size="sm" variant="danger">
                Remove
              </Button>
              <Button size="sm" disabled>
                Disabled
              </Button>
              <LinkButton size="sm" to="/app/styleguide">
                LinkButton
              </LinkButton>
              <IconButton size="sm" label="New essay">
                <Plus size={16} strokeWidth={1.75} aria-hidden />
              </IconButton>
            </Group>
          </div>
          <div>
            <SizeLabel>SegmentedControl sm · 32px, segments 28px · FilterChips sm · 32px</SizeLabel>
            <Group>
              <SegmentedControl
                size="sm"
                label="What fills the middle"
                value={view}
                onChange={setView}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'plan', label: 'Plan' },
                ]}
              />
              <FilterChips
                size="sm"
                label="Sample essay filters"
                value={chip}
                onChange={setChip}
                options={[
                  { value: 'all', label: 'All', count: 9 },
                  { value: 'mine', label: 'My turn', count: 2 },
                  { value: 'late', label: 'Late', count: 1 },
                ]}
              />
            </Group>
          </div>
          <div>
            <SizeLabel>Tabs sm · 32px, caption medium</SizeLabel>
            <Tabs size="sm" tabs={ESSAY_TABS} param="sgw" label="Sample essay tabs" counts="always" />
          </div>
        </div>

        {/* ── The header ── */}
        <div>
          <SizeLabel>Page header · one row, 48px, padding 0 12px 0 16px. The turn pill is the one pill on the page; the save state a fixed 132px</SizeLabel>
          <div className="border border-line">
            <EssayHeader
              side="counselor"
              back={{ label: 'Back to Kevin Zhang, Essays', onBack: noop }}
              name="Common App personal statement"
              others={[
                { id: 'sg-essay-1', name: 'Common App personal statement', stage: 'revising', current: true },
                { id: 'sg-essay-3', name: 'PIQ 3 · Greatest talent or skill', stage: 'drafting' },
                { id: 'sg-essay-5', name: 'Why Halden', stage: 'not_started' },
              ]}
              onOpenOther={noop}
              student={{ name: 'Kevin Zhang', onOpen: noop }}
              target="Common App"
              stage="revising"
              turn="Kevin’s turn · due Tue"
              save="Saved to Google Docs"
              links={ESSAY_LINKS}
              onOpenLink={noop}
              onAddLink={noop}
              more={[{ label: 'Name this version' }, { label: 'Copy for the application' }]}
              railOpen={railOpen}
              onToggleRail={() => setRailOpen((was) => !was)}
            />
          </div>
        </div>

        {/* ── The toolbar ── */}
        <div className="flex flex-col gap-4">
          <div>
            <SizeLabel>Toolbar · one row, 40px, buttons 28px squares, icons 16px at stroke 1.75. It folds groups into More by the room it has</SizeLabel>
            <div className="border border-line">
              <EssayToolbar now={editor()} handle={NO_EDITOR} groups="essay" railOpen={railOpen} onComment={noop} onLink={noop} side="counselor" />
            </div>
          </div>
          <div>
            <SizeLabel>Toolbar in Suggesting, with Check on · format controls off, the mode’s 8px dot in the accent</SizeLabel>
            <div className="border border-line">
              <EssayToolbar now={editor({ mode: 'suggesting', canFormat: false, check: { total: 7, repeat: 4, long: 1, sameStart: 0, crutch: 2 } })} handle={NO_EDITOR} groups="essay" railOpen={railOpen} onComment={noop} onLink={noop} side="counselor" />
            </div>
          </div>
          <div>
            <SizeLabel>Toolbar on the plan page and a story · 40px, groups 1, 4, 5 and 7</SizeLabel>
            <div className="border border-line">
              <EssayToolbar now={editor()} handle={NO_EDITOR} groups="page" railOpen={railOpen} onComment={noop} onLink={noop} side="counselor" />
            </div>
          </div>
        </div>

        {/* ── The word tracker ── */}
        <div>
          <SizeLabel>Word tracker · bar 44px wide, 4px high, 2px radius; caption with tabular figures</SizeLabel>
          <Group className="gap-x-8">
            <WordTracker now={editor()} />
            <WordTracker now={editor({ count: 600 })} />
            <WordTracker now={editor({ count: 662 })} />
            <WordTracker now={editor({ selected: 38 })} />
            <WordTracker now={editor({ limit: { unit: 'words' } })} />
            <WordTracker now={editor({ count: 1204, limit: { unit: 'characters', max: 1500 } })} />
          </Group>
        </div>

        {/* ── The selection bar ── */}
        <div>
          <SizeLabel>Selection bar · 36px, buttons 28px, on the float surface (one of the three things with a shadow). Editing, then Suggesting</SizeLabel>
          <Group className="items-start gap-x-8">
            {/* The bar is position: fixed over the selected words. A transformed box holds it here, so it is placed inside the box rather than the window. */}
            <div className="relative h-13 w-72 transform-gpu">
              <SelectionBar now={editor({ selection: { top: 52, left: 0, right: 268, bottom: 72 } })} handle={NO_EDITOR} onComment={noop} onLink={noop} />
            </div>
            <div className="relative h-13 w-32 transform-gpu">
              <SelectionBar now={editor({ mode: 'suggesting', canFormat: false, selection: { top: 52, left: 0, right: 120, bottom: 72 } })} handle={NO_EDITOR} onComment={noop} onLink={noop} />
            </div>
          </Group>
        </div>

        {/* ── The writing column ── */}
        <div>
          <SizeLabel>Writing column · 680px, centred, 40px above the first line; the prompt line above it in caption. Static sample of the column; the prompt line is the real one</SizeLabel>
          <div className="border border-line px-4 pb-8">
            <div className="mx-auto max-w-170 pt-10">
              <PromptLine prompt={PROMPT} />
              <p className="text-letter text-ink">
                The robot stopped in the middle of the field, and nobody on the team knew why. I had written the code that moved it, so I sat down on the gym floor with a laptop and started reading it again, one line at a time.
              </p>
            </div>
          </div>
        </div>

        {/* ── Cards ── */}
        <div>
          <SizeLabel>Comment and suggestion cards · 280px, hairline, 8px radius, 12px inside, no shadow</SizeLabel>
          <div className="flex flex-wrap items-start gap-4">
            <CommentCard who="Sarah" when="8:05 AM" text="Tell us what you do differently now." replies={[{ who: 'Kevin Zhang', when: '9:12 AM', text: 'I read every line before I run it.' }]} state="open" onReply={noop} onResolve={noop} onSaveComment={noop} onClose={noop} />
            <CommentCard who="Sarah" when="8:07 AM" text="Which match was this?" replies={[]} state="held" onRemove={noop} onClose={noop} />
            <CommentCard who="Sarah" when="Mon" text="A stronger first line." replies={[]} state="resolved" onClose={noop} />
            <SuggestionCard who="Sarah" when="8:05 AM" removed="and I think that is very true" added="and then I found the missing line" state="open" onAccept={noop} onReject={noop} onClose={noop} />
            <SuggestionCard who="Sarah" when="8:09 AM" removed="really" added="" state="held" onRemove={noop} onClose={noop} />
          </div>
          <Group className="mt-4 items-start">
            {/* The box takes the focus when it opens, so it waits for a press here. */}
            <Button size="sm" onClick={() => setCommenting((was) => !was)}>
              {commenting ? 'Close the comment box' : 'Open the comment box'}
            </Button>
            {commenting && <CommentBox quote="I sat down on the gym floor with a laptop" saved={['Be specific: what did you actually do?', 'So what? Why does this matter to you?']} onPost={() => setCommenting(false)} onCancel={() => setCommenting(false)} onSaveComment={noop} />}
          </Group>
        </div>

        {/* ── Linked ── */}
        <div>
          <SizeLabel>Linked list · 280px on the float surface, a muted caption a group, links 28px. It opens from Linked in the header</SizeLabel>
          <LinkedList links={ESSAY_LINKS} onOpenLink={noop} onAddLink={noop} />
        </div>

        {/* ── Rail and the folded sidebar ── */}
        <div>
          <SizeLabel>The app sidebar folded (static sample) · 56px · then the rail · 320px, tabs 36px, 16px padding, 20px between sections, 8px inside one; folded, a 40px strip. The header’s panel button folds it</SizeLabel>
          <div className="flex h-96 border border-line">
            <div aria-hidden className="flex w-14 shrink-0 flex-col items-center gap-1 px-3 py-4">
              {[Search, Users, FileText, Calendar].map((Icon, i) => (
                <span key={i} className="flex h-8 w-8 items-center justify-center rounded-control text-muted">
                  <Icon size={16} strokeWidth={1.75} />
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1 border-l border-line" />
            <EssayRail side="counselor" open={railOpen} tabs={RAIL_TABS} current="chat" onSelect={noop} onOpen={() => setRailOpen(true)}>
              {/* Static sample of the chat: no chat component is drawn at these sizes yet. */}
              <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto p-4">
                <div className="flex flex-col gap-2">
                  <p className="text-label text-heading">Today</p>
                  <div className="flex flex-col items-start">
                    <span className="text-caption text-muted">Kevin · 9:16 PM</span>
                    <p className="text-label mt-0.5 max-w-[85%] rounded-card bg-surface-2 px-3 py-2 font-normal text-ink">I added the part about the gym floor. Is the ending too quiet?</p>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-caption text-muted">You · 9:21 PM</span>
                    <p className="text-label mt-0.5 max-w-[85%] rounded-card bg-primary px-3 py-2 font-normal text-on-primary">That line works. Quiet is fine, but tell us what you do differently now.</p>
                  </div>
                </div>
              </div>
            </EssayRail>
          </div>
          <Label>Chat bubbles (static sample) · 14/20, 8px by 12px inside, 12px radius, at most 85% of the rail.</Label>
        </div>

        {/* ── Rows, group heads, bars, dots ── */}
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <SizeLabel>Rows (static sample) · 40px for one line, 52px for two; group heads 32px; hairlines, no card, no zebra</SizeLabel>
            <div className="flex h-8 items-center gap-2 border-b border-line">
              <span className="text-row text-heading">Kevin’s turn</span>
              <span className="text-caption nums text-muted">2</span>
            </div>
            <div className="row flex min-h-10 items-center gap-2 border-b border-line">
              <StageDot stage="drafting" />
              <span className="text-label min-w-0 flex-1 truncate text-heading">PIQ 3 · Greatest talent or skill</span>
              <span className="text-caption nums shrink-0 text-muted">Due Tue</span>
            </div>
            <div className="row flex min-h-13 items-center gap-2 border-b border-line">
              <StageDot stage="revising" />
              <span className="min-w-0 flex-1">
                <span className="text-label block truncate text-heading">Common App personal statement</span>
                <span className="text-caption block truncate text-muted">Common App · 412 of 650 words</span>
              </span>
              <span className="text-caption nums shrink-0 text-warn">2 days late</span>
            </div>
          </div>
          <div className="flex flex-col gap-6">
            <div>
              <SizeLabel>Bars (static sample) · 4px high, 2px radius; the plan’s count and a list’s progress</SizeLabel>
              <span aria-hidden className="block h-1 w-44 overflow-hidden rounded-xs bg-track">
                <span className="block h-1 w-1/2 bg-accent" />
              </span>
              <span aria-hidden className="mt-3 block h-1 w-44 overflow-hidden rounded-xs bg-track">
                <span className="block h-1 w-full bg-good-bar" />
              </span>
            </div>
            <div>
              <SizeLabel>State dots · 8px. A pill only for whose turn it is; every other state is a dot and plain text</SizeLabel>
              <Group className="gap-x-6">
                {ESSAY_STAGES.map((s) => (
                  <StageDot key={s} stage={s} label />
                ))}
              </Group>
            </div>
            <div>
              <SizeLabel>Spacing (static sample) · the 4px step: 4, 8, 12, 16, 20, 24, 32, 40</SizeLabel>
              <div className="flex items-end gap-3">
                {['w-1', 'w-2', 'w-3', 'w-4', 'w-5', 'w-6', 'w-8', 'w-10'].map((w) => (
                  <span key={w} aria-hidden className={cx('block h-4 bg-line-strong', w)} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <Label>The page at 1440px: sidebar 56 + middle 1064 + rail 320; at 1280px: 56 + 904 + 320. Between 768px and 1100px the rail starts folded. Header 48 + toolbar 40: the whole top, two rows.</Label>
      </div>
    </Section>
  )
}
