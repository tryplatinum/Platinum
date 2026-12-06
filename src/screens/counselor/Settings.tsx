// Settings: a list of sections at the left and the chosen one at the right.
// Which section is open is in the address (?section=you|folders|connectors|phone|
// reminders|meetings|how|appearance|data). Older links that point at a section by its id
// (/app/settings#reminder-rules, #google, #appearance …) open that section.
// ?section=google opens Connectors, where Google and Zoom each have a heading.
// Each setting is a row: its name, at most one caption line, its control at
// the right. What explains how the product works is behind the page's "?".

import { SignInSecurity } from '../../components/account/SignInSecurity'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FolderSettings } from '../../components/files/FolderSettings'
import { GoogleAccount } from '../../components/google/GoogleAccount'
import { YourZoom } from '../../components/zoom/YourZoom'
import { YourPhone } from '../../components/phone/YourPhone'
import { useGoogleStatus } from '../../services/google'
import { useZoomStatus } from '../../services/zoom'
import { usePhoneOffered } from '../../services/phone'
import { ReminderSettings } from '../../components/ReminderSettings'
import { HowIWork } from '../../components/HowIWork'
import { useProfileKept } from '../../services/profile'
import { SettingRow, Toggle } from '../../components/settings'
import { useRecordingStatus } from '../../components/meeting/Recorder'
import { setAutoRecord } from '../../services/recorder'
import { useTranscriptUnits } from '../../services/transcriptUnits'
import { transcriptUnitsLine } from '../../../shared/transcriptView'
import { PageHelp } from '../../components/PageHelp'
import { Button, Facts, PageHeader, ScrollRow, Section, SegmentedControl, cx, inputBase, useConfirm, usePageTitle, useToast } from '../../components/ui'
import { allSampleStudents } from '../../lib/sample'
import { recordExport } from '../../data/repo'
import { useData, useStore } from '../../store/store'
import { setAppearance, useAppearance, type Appearance } from '../../theme'
import { FIRM_TIME_ZONES } from '../../../shared/consent'
import { useFirmTimeZone } from '../../services/firmTimeZone'
import { useFirmVideo } from '../../services/firmVideo'
import { meetingSettingView } from '../../lib/meetingVideo'
import { availableProviders, type FirmVideoDefault, type ProviderStatus } from '../../../shared/meetingLinks'
import { downloadExport, sizeWords, storedBytes } from '../../services/exportDownload'
import { deleteAccount, deleteFirm } from '../../services/account'
import { reenter, signOut } from '../../store/session'

const SECTIONS = [
  { key: 'you', label: 'You' },
  { key: 'folders', label: 'Folders' },
  { key: 'connectors', label: 'Connectors' },
  { key: 'phone', label: 'Phone' },
  { key: 'reminders', label: 'Reminders' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'how', label: 'How I work' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'data', label: 'Data' },
] as const
type SectionKey = (typeof SECTIONS)[number]['key']

/** The ids links used before the sections had their own address. */
const FROM_HASH: Record<string, SectionKey> = { firm: 'you', folders: 'folders', google: 'connectors', phone: 'phone', 'reminder-rules': 'reminders', appearance: 'appearance', 'demo-data': 'data' }

export default function Settings() {
  const { hash } = useLocation()
  const [params, setParams] = useSearchParams()
  usePageTitle('Settings')
  const asked = params.get('section') ?? FROM_HASH[hash.slice(1)]
  // A section the server has off is not listed, and its address opens "You".
  // Until the server has answered, neither is listed.
  const googleStatus = useGoogleStatus()
  const zoomStatus = useZoomStatus()
  const phoneOffered = usePhoneOffered()
  const google = googleStatus?.available === true
  const zoom = zoomStatus?.zoomLinks === true
  const connectors = google || zoom
  const phone = phoneOffered === true
  // "How I work" is listed only where a profile can be kept: not before its tables exist.
  const profileKept = useProfileKept()
  // "Meetings" likewise: not before the firm has a default way of meeting, nor while no provider can make a link
  // (Google Meet needs the server's MEET_LINKS=on).
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const firmVideo = useFirmVideo(firmId)
  const providerStatus = { googleMeet: googleStatus?.meetLinks === true, zoom: zoomStatus?.zoomLinks === true }
  const providers = availableProviders(providerStatus).length > 0
  const videoKept = !providers ? false : firmVideo.value === undefined ? undefined : firmVideo.value !== 'missing'
  const sections = SECTIONS.filter((s) => (s.key === 'connectors' ? connectors : s.key === 'phone' ? phone : s.key === 'how' ? profileKept === true : s.key === 'meetings' ? videoKept === true : true))
  const askedConnectors = asked === 'connectors' || asked === 'google'
  const connectorsKnown = googleStatus !== undefined && zoomStatus !== undefined
  const waiting = (askedConnectors && !connectorsKnown) || (asked === 'phone' && phoneOffered === undefined) || (asked === 'how' && profileKept === undefined) || (asked === 'meetings' && videoKept === undefined)
  const resolved = asked === 'google' ? 'connectors' : asked
  const section: SectionKey = sections.some((s) => s.key === resolved) || waiting ? (resolved as SectionKey) : 'you'
  // An older link's #id becomes the address of the section it meant. ?section=google is Connectors.
  useEffect(() => {
    if (!params.get('section') && FROM_HASH[hash.slice(1)]) setParams({ section: FROM_HASH[hash.slice(1)] }, { replace: true })
  }, [hash]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (params.get('section') !== 'google') return
    const next = new URLSearchParams(params)
    next.set('section', 'connectors')
    setParams(next, { replace: true })
  }, [params]) // eslint-disable-line react-hooks/exhaustive-deps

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
              className={cx('row text-label flex h-10 shrink-0 items-center whitespace-nowrap pointer-coarse:h-11 max-lg:px-3 max-lg:before:inset-0', section === s.key ? 'text-heading' : 'text-muted hover:text-heading')}
            >
              {s.label}
            </Link>
          ))}
        </ScrollRow>
        <div key={section} className="motion-page min-w-0 max-w-[600px] flex-1">
          {section === 'you' && (
            <>
              <FirmForm />
              <SignInSecurity />
            </>
          )}
          {section === 'folders' && <FolderSettings />}
          {section === 'connectors' && (
            <div className="flex flex-col gap-10">
              <GoogleAccount />
              <YourZoom />
            </div>
          )}
          {section === 'phone' && <YourPhone />}
          {section === 'reminders' && <ReminderSettings />}
          {section === 'meetings' && firmVideo.value !== undefined && firmVideo.value !== 'missing' && <MeetingSettings stored={firmVideo.value} status={providerStatus} save={firmVideo.save} />}
          {section === 'how' && <HowIWork />}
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
  // Renaming the firm is the owner's; the database refuses anyone else, so a counselor sees the name, not a field.
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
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
        {owner ? (
          <SettingRow label={<label htmlFor="settings-firm-name">Firm name</label>}>
            <input id="settings-firm-name" className={cx(inputBase, 'w-64 max-w-full')} value={name} onChange={(e) => setName(e.target.value)} />
          </SettingRow>
        ) : (
          <SettingRow label="Firm name" caption="Only the firm’s owner can rename it.">
            <span className="text-body">{firm.name}</span>
          </SettingRow>
        )}
      </form>
      <FirmTimeZone />
      <AutoRecordSetting />
      <TranscriptUnitsLine />
    </Section>
  )
}

/** The counselor's own "Start recording automatically". Shown only while recording is on on the server. */
function AutoRecordSetting() {
  const status = useRecordingStatus()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!status?.on) return null
  return (
    <SettingRow
      label="Start recording automatically when a meeting starts"
      caption="Only for families whose recording consent is on record. You get 5 seconds to cancel. The audio is deleted once its transcript is saved."
    >
      <Toggle
        checked={status.autoRecord}
        disabled={busy}
        label="Start recording automatically when a meeting starts"
        onChange={(on) => {
          setBusy(true)
          setAutoRecord(on)
            .then(() => toast(on ? 'Meetings will start recording by themselves.' : 'Meetings record only when you press Record.'))
            .catch((error: unknown) => toast(error instanceof Error ? error.message : 'Not saved. Try again.'))
            .finally(() => setBusy(false))
        }}
      />
    </SettingRow>
  )
}

/**
 * The owner's "Recording and drafting" line: AI units taken for transcripts
 * ready in the last 7 days. Settings shows no daily allowance figure, so it
 * stands on its own. Never asked for or shown to a counselor; shown while
 * recording is on, or when the week has any units.
 */
function TranscriptUnitsLine() {
  const account = useStore((s) => s.account)
  const owner = account.status === 'ready' && account.role === 'owner'
  const units = useTranscriptUnits(account.status === 'ready' ? account.firmId : undefined, owner)
  const status = useRecordingStatus()
  if (!owner || !units || (!status?.on && units.units === 0)) return null
  return (
    <SettingRow label="AI use" caption="Units of the firm’s daily AI allowance taken to condense transcripts, draft from them and list what was agreed.">
      <span className="text-body">{transcriptUnitsLine(units)}</span>
    </SettingRow>
  )
}

/** The firm's time zone. Texts wait until 9 AM there when the server holds them in quiet hours. Only an owner changes it. */
function FirmTimeZone() {
  const account = useStore((s) => s.account)
  const firmId = account.status === 'ready' ? account.firmId : undefined
  const owner = account.status === 'ready' && account.role === 'owner'
  const { zone, save } = useFirmTimeZone(firmId)
  const toast = useToast()
  if (zone === undefined || zone === 'missing') return null
  const label = FIRM_TIME_ZONES.find((z) => z.zone === zone)?.label ?? zone
  return (
    <SettingRow label={<label htmlFor="settings-time-zone">Firm’s time zone</label>} caption={owner ? 'Texts are never handed over between 9 PM and 9 AM here.' : 'Only the firm’s owner can change this.'}>
      {owner ? (
        <select
          id="settings-time-zone"
          className={cx(inputBase, 'w-64 max-w-full')}
          value={zone}
          onChange={async (e) => {
            const ok = await save(e.target.value)
            toast(ok ? 'Saved.' : 'The time zone was not saved. Try again.')
          }}
        >
          {FIRM_TIME_ZONES.map((z) => (
            <option key={z.zone} value={z.zone}>
              {z.label}
            </option>
          ))}
        </select>
      ) : (
        <span id="settings-time-zone" className="text-body">
          {label}
        </span>
      )}
    </SettingRow>
  )
}

// ── Meetings ────────────────────────────────────────────────────────────────

/** How a new meeting gets its link: none, or one a provider makes once it is scheduled. Only an owner changes it. */
function MeetingSettings({ stored, status, save }: { stored: FirmVideoDefault; status: ProviderStatus; save: (next: FirmVideoDefault) => Promise<boolean> }) {
  const role = useStore((s) => (s.account.status === 'ready' ? s.account.role : 'counselor'))
  const toast = useToast()
  // A stored "Paste a link" reads as None, and the owner's next choice replaces it.
  const view = meetingSettingView(role, stored, status)
  return (
    <Section title="Meetings">
      <div>
        <SettingRow label="How your firm meets" caption={view.caption}>
          {view.editable ? (
            <SegmentedControl<FirmVideoDefault>
              label="How your firm meets"
              value={view.value}
              onChange={async (next) => {
                if (next === stored) return
                const ok = await save(next)
                toast(ok ? 'Saved.' : 'This was not saved. Try again.')
              }}
              options={view.options}
            />
          ) : (
            <span className="text-body">{view.current}</span>
          )}
        </SettingRow>
      </div>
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
  const [making, setMaking] = useState(false)
  const download = {
    label: 'Download',
    value: (
      <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
        <span className="text-body min-w-0 flex-1">One zip of everything the firm keeps: spreadsheets of every record, the uploaded files ({sizeWords(storedBytes(useData()))}), and your own profile.</span>
        <Button
          variant="secondary"
          disabled={Boolean(busy) || making}
          onClick={async () => {
            setMaking(true)
            try {
              const { missing } = await downloadExport()
              toast(missing ? `Your data was downloaded. ${missing === 1 ? '1 file' : `${missing} files`} could not be added; read-me.txt names them.` : 'Your data was downloaded.')
              // The firm's Activity log says who downloaded it. Not waited for, and never in the way.
              void recordExport()
            } catch {
              toast('The download could not be made.')
            } finally {
              setMaking(false)
            }
          }}
        >
          {making ? 'Making the zip…' : 'Download my data'}
        </Button>
      </span>
    ),
  }
  const firmName = useData().firm.name
  const myName = useData().firm.counselorName
  const [gone, setGone] = useState<'firm' | 'account'>()
  const accountRow = {
    label: 'Your account',
    value: (
      <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
        <span className="text-body min-w-0 flex-1">Leaves the firm and deletes your sign-in. The firm’s records stay with the firm.</span>
        <Button
          variant="danger"
          busy={gone === 'account'}
          disabled={Boolean(busy) || Boolean(gone)}
          onClick={async () => {
            const yes = await confirm({
              title: 'Delete my account',
              body: `This leaves ${firmName} and deletes your sign-in for good. Your Google connection, Zoom connection and phone are disconnected, messages of yours still queued are cancelled, and your assistant conversations and profile are deleted. What you approved keeps your name. It cannot be undone.`,
              action: 'Delete my account',
              word: myName,
              wrongWord: `Nothing was changed. Type your name, ${myName}, exactly to confirm.`,
            })
            if (!yes) return
            setGone('account')
            try {
              await deleteAccount(myName)
              await signOut()
              navigate('/')
            } catch (error) {
              setGone(undefined)
              toast(error instanceof Error ? error.message : 'Your account was not deleted. Try again.')
            }
          }}
        >
          Delete my account
        </Button>
      </span>
    ),
  }
  const firmRow = {
    label: 'The firm',
    value: (
      <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
        <span className="text-body min-w-0 flex-1">Deletes the firm and everything in it, files included. Remove the other members first.</span>
        <Button
          variant="danger"
          busy={gone === 'firm'}
          disabled={Boolean(busy) || Boolean(gone)}
          onClick={async () => {
            const yes = await confirm({
              title: `Delete ${firmName}`,
              body: `This permanently deletes ${firmName}: every student, parent, task, meeting, file, message, consent and Activity line, and your Google and Zoom connections. Your sign-in stays, so you can make a new firm or delete your account. Download your data first if you want a copy. It cannot be undone.`,
              action: 'Delete the firm',
              word: firmName,
              wrongWord: `Nothing was changed. Type the firm’s name, ${firmName}, exactly to confirm.`,
            })
            if (!yes) return
            setGone('firm')
            try {
              await deleteFirm(firmName)
              await reenter()
              navigate('/')
            } catch (error) {
              setGone(undefined)
              toast(error instanceof Error ? error.message : 'The firm was not deleted. Try again.')
            }
          }}
        >
          Delete the firm
        </Button>
      </span>
    ),
  }
  // Both delete students, which only an owner can do. The database refuses anyone else; this says so first.
  if (!owner) {
    return (
      <Section title="Data">
        <Facts labelWidth="w-28 self-center" facts={[download, { label: 'Delete all data', value: 'Only an owner can delete the firm’s data.' }, accountRow]} />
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
                      toast('All data was deleted.')
                    }}
                  >
                    Delete all data
                  </Button>
              </span>
            ),
          },
          firmRow,
          accountRow,
        ].filter((fact) => fact !== false)}
      />
    </Section>
  )
}
