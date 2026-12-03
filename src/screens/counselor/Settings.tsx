// Settings: a list of sections at the left and the chosen one at the right.
// Which section is open is in the address (?section=you|folders|google|phone|
// reminders|appearance|data). Older links that point at a section by its id
// (/app/settings#reminder-rules, #google, #appearance …) open that section.
// Each setting is a row: its name, at most one caption line, its control at
// the right. What explains how the product works is behind the page's "?".

import { REMINDER_MODE_LABEL } from '../../lib/reminders'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FolderSettings } from '../../components/files/FolderSettings'
import { GoogleAccount } from '../../components/google/GoogleAccount'
import { YourPhone } from '../../components/phone/YourPhone'
import { useGoogleStatus } from '../../services/google'
import { usePhoneOffered } from '../../services/phone'
import { SettingRow } from '../../components/settings'
import { SkippedReminders } from '../../components/SkippedReminders'
import { PageHelp } from '../../components/PageHelp'
import { Button, Facts, PageHeader, ScrollRow, Section, SegmentedControl, cx, inputBase, useConfirm, usePageTitle, useToast } from '../../components/ui'
import { todayISO } from '../../lib/dates'
import { WEEKDAYS } from '../../lib/derive'
import { exportFileName, exportFiles } from '../../lib/exportData'
import { allSampleStudents } from '../../lib/sample'
import { zipFiles } from '../../lib/zip'
import { useData, useStore } from '../../store/store'
import { setAppearance, useAppearance, type Appearance } from '../../theme'
import type { ReminderMode } from '../../types'

const SECTIONS = [
  { key: 'you', label: 'You' },
  { key: 'folders', label: 'Folders' },
  { key: 'google', label: 'Google' },
  { key: 'phone', label: 'Phone' },
  { key: 'reminders', label: 'Reminders' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'data', label: 'Data' },
] as const
type SectionKey = (typeof SECTIONS)[number]['key']

/** The ids links used before the sections had their own address. */
const FROM_HASH: Record<string, SectionKey> = { firm: 'you', folders: 'folders', google: 'google', phone: 'phone', 'reminder-rules': 'reminders', appearance: 'appearance', 'demo-data': 'data' }

export default function Settings() {
  const { hash } = useLocation()
  const [params, setParams] = useSearchParams()
  usePageTitle('Settings')
  const asked = params.get('section') ?? FROM_HASH[hash.slice(1)]
  // A section the server has off is not listed, and its address opens "You".
  // Until the server has answered, neither is listed.
  const googleStatus = useGoogleStatus()
  const phoneOffered = usePhoneOffered()
  const google = googleStatus?.available === true
  const phone = phoneOffered === true
  const sections = SECTIONS.filter((s) => (s.key === 'google' ? google : s.key === 'phone' ? phone : true))
  const waiting = (asked === 'google' && googleStatus === undefined) || (asked === 'phone' && phoneOffered === undefined)
  const section: SectionKey = sections.some((s) => s.key === asked) || waiting ? (asked as SectionKey) : 'you'
  // An older link's #id becomes the address of the section it meant.
  useEffect(() => {
    if (!params.get('section') && FROM_HASH[hash.slice(1)]) setParams({ section: FROM_HASH[hash.slice(1)] }, { replace: true })
  }, [hash]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader
        title="Settings"
        help={<PageHelp page="settings" />}
      />
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
        <ScrollRow as="nav" aria-label="Settings sections" watch={`${section}:${sections.length}`} outerClassName="shrink-0 lg:w-[200px]" className="gap-x-4 lg:flex-col lg:overflow-visible">
          {sections.map((s) => (
            <Link
              key={s.key}
              to={`?section=${s.key}`}
              replace
              aria-current={section === s.key ? 'page' : undefined}
              data-selected={section === s.key}
              className={cx('row text-label flex h-10 shrink-0 items-center whitespace-nowrap max-lg:px-3 max-lg:before:inset-0', section === s.key ? 'text-heading' : 'text-muted hover:text-heading')}
            >
              {s.label}
            </Link>
          ))}
        </ScrollRow>
        <div key={section} className="motion-page min-w-0 max-w-[600px] flex-1">
          {section === 'you' && <FirmForm />}
          {section === 'folders' && <FolderSettings />}
          {section === 'google' && <GoogleAccount />}
          {section === 'phone' && <YourPhone />}
          {section === 'reminders' && <ReminderRules />}
          {section === 'appearance' && <AppearanceSetting />}
          {section === 'data' && <DemoData />}
        </div>
      </div>
    </>
  )
}

// ── You ─────────────────────────────────────────────────────────────────────

function FirmForm() {
  const firm = useData().firm
  const updateFirm = useStore((s) => s.updateFirm)
  const toast = useToast()
  const [name, setName] = useState(firm.name)
  const [counselor, setCounselor] = useState(firm.counselorName)
  const unchanged = name.trim() === firm.name && counselor.trim() === firm.counselorName
  return (
    <Section
      title="You"
      footer={
        // Shown only once something changed: a Save that cannot be pressed says nothing.
        unchanged ? undefined : (
          <>
            <Button
              onClick={() => {
                setName(firm.name)
                setCounselor(firm.counselorName)
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="settings-you" variant="primary">
              Save
            </Button>
          </>
        )
      }
    >
      <form
        id="settings-you"
        className="flex flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          const next = { name: name.trim() || firm.name, counselorName: counselor.trim() || firm.counselorName }
          updateFirm(next)
          setName(next.name)
          setCounselor(next.counselorName)
          toast('Saved.')
        }}
      >
        <SettingRow label={<label htmlFor="settings-your-name">Your name</label>} caption="Signs your messages.">
          <input id="settings-your-name" className={cx(inputBase, 'w-64 max-w-full')} value={counselor} onChange={(e) => setCounselor(e.target.value)} />
        </SettingRow>
        <SettingRow label={<label htmlFor="settings-firm-name">Firm name</label>}>
          <input id="settings-firm-name" className={cx(inputBase, 'w-64 max-w-full')} value={name} onChange={(e) => setName(e.target.value)} />
        </SettingRow>
      </form>
    </Section>
  )
}

// ── Reminders ───────────────────────────────────────────────────────────────

const MODES: { value: ReminderMode; label: string }[] = (['automatic', 'needs_approval', 'off'] as const).map((value) => ({ value, label: REMINDER_MODE_LABEL[value] }))

function ReminderRules() {
  const { reminderRules: rules, firm } = useData()
  const { updateRule, updateFirm } = useStore.getState()
  return (
    <Section title="Reminders" sub="Nothing sends on a timer.">
      <div>
        {rules.map((rule) => (
          <SettingRow key={rule.id} label={<span title={rule.description}>{rule.label}</span>}>
            {rule.id !== 'student_late' && rule.id !== 'parent_late' && (
              <label className="text-caption flex items-center gap-2 text-muted">
                <input type="number" min={1} max={14} className={cx(inputBase, 'nums w-16 text-center')} value={rule.days} onChange={(e) => updateRule(rule.id, { days: Math.max(1, Number(e.target.value) || 1) })} aria-label={`Days for: ${rule.label}`} />
                {rule.id === 'parent_escalation' ? 'days late' : 'days before'}
              </label>
            )}
            <SegmentedControl label={`Mode for: ${rule.label}`} value={rule.mode} onChange={(mode) => updateRule(rule.id, { mode })} options={MODES} />
          </SettingRow>
        ))}
        <SettingRow label={<label htmlFor="settings-weekly-day">Weekly text day</label>}>
          <select id="settings-weekly-day" className={inputBase} value={firm.weeklyTextDay} onChange={(e) => updateFirm({ weeklyTextDay: Number(e.target.value) })}>
            {WEEKDAYS.map((name, day) => (
              <option key={name} value={day}>
                {name}
              </option>
            ))}
          </select>
        </SettingRow>
      </div>
      <SkippedReminders />
    </Section>
  )
}

// ── Appearance ──────────────────────────────────────────────────────────────

/** Light, dark, or whatever the device is showing. Kept in this browser, not with the firm. It changes at once. */
function AppearanceSetting() {
  const { appearance, theme } = useAppearance()
  return (
    <Section title="Appearance">
      <div>
        <SettingRow label="Theme" caption={appearance === 'auto' ? `Showing ${theme} now.` : 'Kept in this browser.'}>
          <SegmentedControl<Appearance>
            label="Theme"
            value={appearance}
            onChange={setAppearance}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'auto', label: 'Match device' },
            ]}
          />
        </SettingRow>
      </div>
    </Section>
  )
}

// ── Data ────────────────────────────────────────────────────────────────────

function DemoData() {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const { resetDemo, startEmpty } = useStore.getState()
  const [busy, setBusy] = useState<'reset' | 'empty'>()
  // "Reset demo" is a demo control: it is on the page only while every student is one of the invented ones.
  const demo = allSampleStudents(useData().students)
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  // Anyone in the firm may take a copy of what the app already shows them. It is made here, in the page: no request is sent.
  const download = {
    label: 'Download',
    value: (
      <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
        <span className="text-body min-w-0 flex-1">One zip of spreadsheet files: students, parents, tasks, meetings, colleges and sent messages.</span>
        <Button
          variant="secondary"
          disabled={Boolean(busy)}
          onClick={() => {
            const data = useStore.getState().data
            const today = todayISO()
            try {
              const bytes = zipFiles(exportFiles(data))
              const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
              const link = document.createElement('a')
              link.href = url
              link.download = exportFileName(data.firm.name, today)
              document.body.append(link)
              link.click()
              link.remove()
              window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
              toast('Your data was downloaded. The zip is in your downloads folder.')
            } catch {
              toast('The download could not be made. Try again.')
            }
          }}
        >
          Download my data
        </Button>
      </span>
    ),
  }
  // Both delete students, which only an owner can do. The database refuses anyone else; this says so first.
  if (!owner) {
    return (
      <Section title="Data">
        <Facts labelWidth="w-28 self-center" facts={[download, { label: 'Delete all data', value: 'Only an owner can delete the firm’s data.' }]} />
      </Section>
    )
  }
  return (
    <Section title="Data">
      <Facts
        labelWidth="w-28 self-center"
        facts={[
          download,
          demo && {
            label: 'Reset demo',
            value: (
              <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
                <span className="text-body min-w-0 flex-1">Deletes everything and loads the invented students again.</span>
                  <Button
                    variant="danger"
                    busy={busy === 'reset'}
                    disabled={Boolean(busy)}
                    onClick={async () => {
                      // Deleting a firm's data cannot be undone, so it takes a typed word, not a click.
                      const yes = await confirm({
                        title: 'Reset demo',
                        body: 'Reset to the sample caseload? This permanently deletes every student, task, meeting and message in your firm and loads the invented demo students.',
                        action: 'Reset demo',
                        word: 'RESET',
                        wrongWord: 'Nothing was changed. Type RESET exactly to confirm.',
                      })
                      if (!yes) return
                      setBusy('reset')
                      // Said only once it has happened: a counselor who is not the owner can be refused.
                      const done = await resetDemo()
                      setBusy(undefined)
                      if (!done) return
                      navigate('/app/today')
                      toast('Sample caseload loaded.')
                    }}
                  >
                    Reset demo
                  </Button>
              </span>
            ),
          },
          {
            label: 'Delete all data',
            value: (
              <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
                <span className="text-body min-w-0 flex-1">Deletes every student, task, meeting and message.</span>
                  <Button
                    variant="danger"
                    busy={busy === 'empty'}
                    disabled={Boolean(busy)}
                    onClick={async () => {
                      const yes = await confirm({
                        title: 'Delete all data',
                        body: 'This permanently deletes every student, parent, task, meeting, file and message in your firm. It cannot be undone.',
                        action: 'Delete all data',
                        word: 'DELETE',
                        wrongWord: 'Nothing was changed. Type DELETE exactly to confirm.',
                      })
                      if (!yes) return
                      setBusy('empty')
                      const done = await startEmpty()
                      setBusy(undefined)
                      if (!done) return
                      navigate('/app/students')
                      toast('Empty firm ready. Add your first student.')
                    }}
                  >
                    Delete all data
                  </Button>
              </span>
            ),
          },
        ].filter((fact) => fact !== false)}
      />
    </Section>
  )
}
