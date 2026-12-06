// The forms a counselor uses to enter their own caseload: students, parents,
// meetings, and logging a meeting that has happened. Each is a modal that
// writes through a store action.

import { refusedWhileHeld } from '../lib/heldGuard'
import { cancelMeeting, changeMeeting, notifyAboutMeeting, removeMeeting, scheduleMeeting } from '../lib/meetings'
import { noticeBody, noticeRows, timeChanged } from '../lib/meetingNotify'
import { useRecordingStatus } from './meeting/Recorder'
import { recordingAllowed } from '../../shared/transcripts'
import { useFirmVideo } from '../services/firmVideo'
import { useGoogleStatus } from '../services/google'
import { useZoomStatus } from '../services/zoom'
import { meetLinkComing } from '../lib/calendarSync'
import { zoomLinkComing } from '../lib/zoomSync'
import { defaultLinkChoice, linkChoices, meetUnavailable, placeOptions, zoomActive, type LinkChoice } from '../lib/meetingVideo'
import { validateVideoLink } from '../../shared/meetingLinks'
import { useFirmTimeZone } from '../services/firmTimeZone'
import { useMeetingNoticesOffered } from '../services/meetingNotices'
import { AlsoNotify } from './meeting/AlsoNotify'
import { APPROVE_RULE } from '../lib/approveRule'
import { onlyOne } from '../lib/oneAtATime'
import { CHOOSE_STUDENT, startingStudent } from '../lib/logMeeting'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { MAX_TEXT_CHARS } from '../../shared/constants'
import { addDays, formatDate, formatDateLong, formatTime, todayISO } from '../lib/dates'
import { meetingName } from '../lib/meetingName'
import { activeStudents, findStudent, fullName, meetingBuckets } from '../lib/derive'
import { CHANNEL_LABEL, LANGUAGE_LABEL, LANGUAGE_NATIVE } from '../lib/language'
import { adoptLegacyDrafts, clearDraft, draftKey, draftScope, latestDraft, readDraft, writeDraft } from '../lib/unsaved'
import { draftMeetingNow } from '../services/meetingDrafting'
import { billing } from '../services/billing'
import { loadRecordingStatus } from '../services/recorder'
import { keepPastedTranscript } from '../services/transcriptUpload'
import type { DraftMode } from '../services/workflows'
import { attempt, removedParent, useData, useStore, type Attempt } from '../store/store'
import { notifyUndo } from '../lib/notify'
import type { Channel, ID, Language, Meeting, Parent } from '../types'
import { useAskBeforeClose, useAskBeforeUnload } from './unsaved'
import { ContactConsent } from './ContactConsent'
import { AiErrorNote, Button, CheckRow, Field, Modal, ModalFooter, SegmentedControl, Thinking, inputClass, textareaClass, useAi, useConfirm, useToast } from './ui'

const CHANNELS = Object.entries(CHANNEL_LABEL) as [Channel, string][]
const LANGUAGES = Object.entries(LANGUAGE_LABEL) as [Language, string][]

/** The footer row of a form's dialog: a line above, the one-line note (and a way to delete) at the left, then Cancel and the filled action at the bottom right. */
function FormActions({ onClose, submit, onDelete, deleteLabel, disabled, busy, note }: { onClose: () => void; submit: string; onDelete?: () => void; deleteLabel?: string; disabled?: boolean; busy?: boolean; note?: ReactNode }) {
  const left =
    onDelete || note ? (
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {onDelete && (
          <Button variant="danger" onClick={onDelete}>
            {deleteLabel}
          </Button>
        )}
        {note}
      </span>
    ) : undefined
  return (
    <ModalFooter note={left} className="mt-2">
      <Button onClick={onClose}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={disabled} busy={busy}>
        {submit}
      </Button>
    </ModalFooter>
  )
}

/**
 * A form's own save. The form waits for the database (`attempt` in the store):
 * when the save fails it stays open with everything typed, and `problem` is
 * the sentence to show above its buttons. Pressing the button again tries again.
 */
function useSave() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  // Enter pressed twice, or a second press before `busy` has drawn, saves nothing more.
  const [guard] = useState(onlyOne)
  const save = async <T,>(notDone: string, work: () => T): Promise<Attempt<T>> => {
    const saved = await guard(async () => {
      setBusy(true)
      setProblem(undefined)
      const result = await attempt(work)
      setBusy(false)
      if (!result.ok) setProblem(`${notDone} ${result.reason}`)
      return result
    })
    return saved ?? { ok: false, reason: '' }
  }
  return { busy, problem, save }
}

/** What did not happen and why, above a form's buttons. What was typed is still in the form. */
function NotSaved({ children }: { children?: string }) {
  if (!children) return null
  return (
    <p role="alert" data-not-saved className="text-body text-bad">
      {children}
    </p>
  )
}

// ── Student ─────────────────────────────────────────────────────────────────

export function StudentFormModal({ onClose }: { onClose: () => void }) {
  const addStudent = useStore((s) => s.addStudent)
  const navigate = useNavigate()
  const now = new Date()
  const senior = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()
  const [f, setF] = useState({ firstName: '', lastName: '', localName: '', gradYear: String(senior), school: '', city: '', email: '', phone: '', preferredChannel: 'text' as Channel, language: 'en' as Language })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const { busy, problem, save } = useSave()
  const toast = useToast()
  // Until the counselor chooses, the way to reach the student follows what was typed: an email and no phone means email.
  const [channelChosen, setChannelChosen] = useState(false)
  const channel: Channel = channelChosen ? f.preferredChannel : f.email.trim() && !f.phone.trim() ? 'email' : 'text'

  return (
    <Modal title="Add a student" onClose={onClose} typed={Boolean(f.firstName || f.lastName || f.school || f.email || f.phone)}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save('The student was not added.', () =>
            addStudent({
              firstName: f.firstName.trim(),
              lastName: f.lastName.trim(),
              localName: f.localName.trim() || undefined,
              gradYear: Number(f.gradYear) || senior,
              school: f.school.trim(),
              city: f.city.trim(),
              email: f.email.trim() || undefined,
              phone: f.phone.trim() || undefined,
              preferredChannel: channel,
              language: f.language,
            }),
          ).then((saved) => {
            if (!saved.ok) return
            onClose()
            // The Overview is where the next step is: Family, then Log a meeting.
            toast(`${f.firstName.trim()} was added.`)
            navigate(`/app/students/${saved.value}`)
          })
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <input className={inputClass} required data-autofocus value={f.firstName} onChange={(e) => set({ firstName: e.target.value })} />
          </Field>
          <Field label="Last name">
            <input className={inputClass} required value={f.lastName} onChange={(e) => set({ lastName: e.target.value })} />
          </Field>
          <Field label="Name in Chinese (optional)">
            <input className={inputClass} value={f.localName} onChange={(e) => set({ localName: e.target.value })} />
          </Field>
          <Field label="Graduation year">
            <input className={inputClass} required inputMode="numeric" pattern="20[0-9]{2}" title="A four-digit year, such as 2027" value={f.gradYear} onChange={(e) => set({ gradYear: e.target.value })} />
          </Field>
          <Field label="School">
            <input className={inputClass} value={f.school} onChange={(e) => set({ school: e.target.value })} />
          </Field>
          <Field label="City">
            <input className={inputClass} value={f.city} onChange={(e) => set({ city: e.target.value })} />
          </Field>
          <Field label="Student email">
            <input className={inputClass} type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label="Student phone">
            <input className={inputClass} type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
        </div>
        <Field label="Messages to this student in">
          <select className={inputClass} value={f.language} onChange={(e) => set({ language: e.target.value as Language })}>
            {(Object.entries(LANGUAGE_NATIVE) as [Language, string][]).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Student prefers to hear from you by">
          <select
            className={inputClass}
            value={channel}
            onChange={(e) => {
              setChannelChosen(true)
              set({ preferredChannel: e.target.value as Channel })
            }}
          >
            {CHANNELS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <NotSaved>{problem}</NotSaved>
        <FormActions onClose={onClose} submit="Add student" busy={busy} />
      </form>
    </Modal>
  )
}

// ── Parent ──────────────────────────────────────────────────────────────────

export function ParentFormModal({ studentId, parent, onClose }: { studentId: ID; parent?: Parent; onClose: () => void }) {
  const { addParent, updateParent, removeParent } = useStore.getState()
  const confirm = useConfirm()
  const [f, setF] = useState({
    name: parent?.name ?? '',
    localName: parent?.localName ?? '',
    relationship: parent?.relationship ?? ('Mother' as Parent['relationship']),
    language: parent?.language ?? ('en' as Language),
    channel: parent?.channel ?? ('email' as Channel),
    phone: parent?.phone ?? '',
    email: parent?.email ?? '',
    wechatId: parent?.wechatId ?? '',
    lineId: parent?.lineId ?? '',
    isPrimary: parent?.isPrimary ?? false,
    note: parent?.note ?? '',
  })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const clean = (v: string) => v.trim() || undefined
  const { busy, problem, save } = useSave()

  return (
    <Modal title={parent ? `Edit ${parent.name}` : 'Add a parent or guardian'} onClose={onClose} typed={f.name !== (parent?.name ?? '') || f.note !== (parent?.note ?? '') || f.phone !== (parent?.phone ?? '') || f.email !== (parent?.email ?? '')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const fields = { ...f, name: f.name.trim(), localName: clean(f.localName), phone: clean(f.phone), email: clean(f.email), wechatId: clean(f.wechatId), lineId: clean(f.lineId), note: clean(f.note) }
          void save(parent ? 'Your changes to this parent were not saved.' : 'The parent was not added.', () => {
            if (parent) updateParent(studentId, parent.id, fields)
            else addParent(studentId, fields)
          }).then((saved) => saved.ok && onClose())
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input className={inputClass} required data-autofocus value={f.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Name in their language (optional)" hint="Used to greet them, e.g. 张伟.">
            <input className={inputClass} value={f.localName} onChange={(e) => set({ localName: e.target.value })} />
          </Field>
          <Field label="Relationship">
            <select className={inputClass} value={f.relationship} onChange={(e) => set({ relationship: e.target.value as Parent['relationship'] })}>
              <option>Mother</option>
              <option>Father</option>
              <option>Guardian</option>
            </select>
          </Field>
          <Field label="Reads">
            <select className={inputClass} value={f.language} onChange={(e) => set({ language: e.target.value as Language })}>
              {LANGUAGES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Phone">
            <input className={inputClass} type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <input className={inputClass} type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label="WeChat ID">
            <input className={inputClass} value={f.wechatId} onChange={(e) => set({ wechatId: e.target.value })} />
          </Field>
          <Field label="LINE ID">
            <input className={inputClass} value={f.lineId} onChange={(e) => set({ lineId: e.target.value })} />
          </Field>
        </div>
        <Field label="Preferred channel" hint="Drafts are written for this channel.">
          <select className={inputClass} value={f.channel} onChange={(e) => set({ channel: e.target.value as Channel })}>
            {CHANNELS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <CheckRow checked={f.isPrimary} onChange={(isPrimary) => set({ isPrimary })}>
          Main contact for this family
        </CheckRow>
        <Field label="Your private note (optional)">
          <input className={inputClass} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="Note" />
        </Field>
        {/* Saved as each is pressed, not with the form: a consent or a stop is a record of its own. */}
        {parent && <ContactConsent contact={{ kind: 'parent', studentId, parentId: parent.id, name: parent.name, phone: parent.phone, email: parent.email }} />}
        <NotSaved>{problem}</NotSaved>
        <FormActions
          onClose={onClose}
          busy={busy}
          submit={parent ? 'Save' : 'Add parent'}
          deleteLabel="Remove"
          onDelete={
            parent
              ? async () => {
                  if (refusedWhileHeld({ parent: parent.id }, parent.name)) return
                  if (!(await confirm({ title: 'Remove parent', body: `Remove ${parent.name}? Their open tasks move to you.`, action: 'Remove parent' }))) return
                  if (refusedWhileHeld({ parent: parent.id }, parent.name)) return
                  const was = removedParent(useStore.getState().data, studentId, parent.id)
                  const removed = await save('The parent was not removed.', () => removeParent(studentId, parent.id))
                  if (!removed.ok) return
                  onClose()
                  if (was) notifyUndo(`${parent.name} removed.`, () => useStore.getState().restoreParent(studentId, was))
                }
              : undefined
          }
        />
      </form>
    </Modal>
  )
}

// ── Schedule or reschedule a meeting ────────────────────────────────────────

export function MeetingFormModal({ studentId, meeting, onClose }: { studentId?: ID; meeting?: Meeting; onClose: () => void }) {
  const data = useData()
  const confirm = useConfirm()
  const students = activeStudents(data)
  const [f, setF] = useState({
    studentId: meeting?.studentId ?? studentId ?? students[0]?.id ?? '',
    title: meeting?.title ?? '',
    date: meeting?.date ?? addDays(todayISO(), 7),
    time: meeting?.time ?? '16:00',
    durationMin: String(meeting?.durationMin ?? 45),
    location: meeting?.location ?? 'Online',
  })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const { busy, problem, save } = useSave()
  const firmId = useStore((s) => (s.account.status === 'ready' ? s.account.firmId : undefined))
  const firmVideo = useFirmVideo(firmId).value
  const googleStatus = useGoogleStatus()
  const zoomStatus = useZoomStatus()
  // A new Online meeting gets its link here: made by Google Meet, pasted, or none. A rescheduled meeting keeps its own (its card has Add and Remove link).
  const [linkPicked, setLinkPicked] = useState<LinkChoice>()
  const [pasted, setPasted] = useState('')
  const [wrongLink, setWrongLink] = useState<string>()
  const choices = linkChoices(googleStatus)
  const offersLink = !meeting && f.location === 'Online'
  const link: LinkChoice = !offersLink ? 'none' : linkPicked && choices.some((c) => c.value === linkPicked && !c.disabled) ? linkPicked : defaultLinkChoice(googleStatus, firmVideo)
  const noMeet = meetUnavailable(googleStatus)
  const pastedLink = link === 'paste' && pasted.trim() ? validateVideoLink(pasted) : undefined

  // Also notify: shown once the database takes meeting notices; on a reschedule, only when the day, time or length changed.
  const noticesOffered = useMeetingNoticesOffered(firmId)
  const { zone } = useFirmTimeZone(firmId)
  const firmZone = zone === 'missing' ? undefined : zone
  const student = findStudent(data, f.studentId)
  const noticeKind = meeting ? 'moved' : 'scheduled'
  const when = { date: f.date, time: f.time, durationMin: Number(f.durationMin) || 45 }
  const rows = noticesOffered === true && student && (!meeting || timeChanged(meeting, when)) ? noticeRows(student, noticeKind) : []
  const [tickedFor, setTickedFor] = useState<{ studentId: ID; keys: Set<string> }>()
  const ticked = tickedFor && tickedFor.studentId === student?.id ? tickedFor.keys : new Set(rows.filter((r) => r.ticked).map((r) => r.key))
  // A link Google Meet makes is not there yet when the dialog shows: the preview says it will be, and the notices wait for it.
  const zoomWill = zoomActive(zoomStatus, firmVideo) && link !== 'meet' && link !== 'paste'
  const providerActive = link === 'meet' || zoomWill
  // Recording will start by itself for this meeting: the notice says so (in the reader's language).
  const recordingStatus = useRecordingStatus()
  // Only the meeting's own counselor's browser records by itself: a new meeting is the caller's; an existing one is theirs if they scheduled it.
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const mine = !meeting || (Boolean(meeting.counselorId) && meeting.counselorId === me)
  const recorded = Boolean(recordingStatus?.on && recordingStatus.autoRecord && mine && student && recordingAllowed(student.recordingConsent))
  const previewMeeting = { ...when, videoLink: meeting?.videoLink ?? (pastedLink?.ok ? pastedLink.link : undefined) }
  const [cancelling, setCancelling] = useState(false)

  if (meeting && cancelling) return <CancelMeetingModal meeting={meeting} zone={firmZone} offered={noticesOffered === true} onBack={() => setCancelling(false)} onDone={onClose} />

  return (
    <Modal title={meeting ? 'Reschedule meeting' : 'Schedule a meeting'} onClose={onClose}>
      {students.length === 0 ? (
        <p className="text-body text-muted">Add a student first.</p>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            const fields = { title: f.title.trim() || 'Check-in', date: f.date, time: f.time, durationMin: Number(f.durationMin) || 45, location: f.location.trim() || undefined }
            // A pasted link is checked before anything is saved, and kept as one the counselor added.
            const checkedLink = link === 'paste' ? (pasted.trim() ? validateVideoLink(pasted) : { ok: false as const, reason: 'Paste the meeting’s link, or choose No link.' }) : undefined
            if (checkedLink && !checkedLink.ok) return setWrongLink(checkedLink.reason)
            setWrongLink(undefined)
            const video = checkedLink?.ok ? { videoLink: checkedLink.link, videoProvider: 'manual' as const } : {}
            // What this press tells, worked out from the dialog as it is now: a reschedule that keeps its time tells nobody.
            const telling = meeting && !timeChanged(meeting, fields) ? [] : rows
            const tickedNow = new Set(ticked)
            // The meeting is saved first and never waits for Google: its event follows, or it says "Not on your calendar yet".
            // Only once it is saved are the notices queued: a save that fails tells nobody.
            void save(meeting ? 'The new time was not saved.' : 'The meeting was not scheduled.', () => {
              if (meeting) {
                changeMeeting(meeting.id, fields)
                return meeting.id
              }
              return scheduleMeeting({ studentId: f.studentId, ...fields, ...video }, { meet: link === 'meet' })
            }).then((saved) => {
              if (!saved.ok) return
              onClose()
              notifyAboutMeeting({ meetingId: saved.value, kind: noticeKind, rows: telling, ticked: tickedNow, zone: firmZone, providerActive, recorded, linkComing: () => (link === 'meet' ? meetLinkComing(saved.value) : zoomLinkComing(saved.value)) })
            })
          }}
        >
          <Field label="Who">
            {meeting ? (
              <p className="text-body py-2">{student ? fullName(student) : ''}</p>
            ) : (
              <select className={inputClass} value={f.studentId} onChange={(e) => set({ studentId: e.target.value })}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {fullName(s)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="About">
            <input className={inputClass} data-autofocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Topic" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date">
              <input className={inputClass} type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />
            </Field>
            <Field label="Time">
              <input className={inputClass} type="time" required value={f.time} onChange={(e) => set({ time: e.target.value })} />
            </Field>
            <Field label="Minutes">
              <input className={inputClass} inputMode="numeric" value={f.durationMin} onChange={(e) => set({ durationMin: e.target.value })} />
            </Field>
            <Field label="Where">
              <select className={inputClass} value={f.location} onChange={(e) => set({ location: e.target.value })}>
                {placeOptions(meeting?.location).map((place) => (
                  <option key={place} value={place}>
                    {place}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {offersLink && (
            <div className="flex flex-col gap-2">
              <span className="text-label text-heading">Link</span>
              <SegmentedControl<LinkChoice>
                label="Link"
                value={link}
                onChange={(next) => {
                  setLinkPicked(next)
                  setWrongLink(undefined)
                }}
                options={choices}
              />
              {link === 'meet' && <p className="text-caption text-muted">Google Meet adds the link to your Google Calendar event once the meeting is saved.</p>}
              {noMeet && <p className="text-caption text-muted">{noMeet}</p>}
              {link === 'paste' && (
                <input
                  className={inputClass}
                  aria-label="Meeting link"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://"
                  value={pasted}
                  onChange={(e) => {
                    setPasted(e.target.value)
                    setWrongLink(undefined)
                  }}
                  aria-invalid={Boolean(wrongLink) || undefined}
                />
              )}
              <NotSaved>{wrongLink}</NotSaved>
            </div>
          )}
          {student && rows.length > 0 && (
            <AlsoNotify
              rows={rows}
              ticked={ticked}
              onTick={(key, on) => {
                const keys = new Set(ticked)
                if (on) keys.add(key)
                else keys.delete(key)
                setTickedFor({ studentId: student.id, keys })
              }}
              preview={(row) => noticeBody(row, student, previewMeeting, { kind: noticeKind, counselorName: data.firm.counselorName, zone: firmZone, recorded }, zoomWill ? 'zoom' : providerActive)}
              action={meeting ? 'Save' : 'Schedule'}
            />
          )}
          <NotSaved>{problem}</NotSaved>
          <FormActions
            note="No invitation is sent."
            busy={busy}
            onClose={onClose}
            submit={meeting ? 'Save' : 'Schedule'}
            deleteLabel="Cancel this meeting"
            onDelete={
              meeting
                ? async () => {
                    if (refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) return
                    // Where notices can be sent, cancelling asks in its own dialog, with nobody ticked.
                    if (noticesOffered === true) {
                      setCancelling(true)
                      return
                    }
                    if (!(await confirm({ title: 'Cancel this meeting', body: 'Cancel this meeting and remove it from the schedule?', action: 'Cancel this meeting' }))) return
                    if (refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) return
                    const removed = await save('The meeting was not cancelled.', () => removeMeeting(meeting))
                    if (removed.ok) onClose()
                  }
                : undefined
            }
          />
        </form>
      )}
    </Modal>
  )
}

/** Cancel this meeting, with "Also notify" in the cancelled wording and nobody ticked. Also opened from a meeting's dialog on the Calendar. */
export function CancelMeetingModal({ meeting, zone, offered, onBack, onDone }: { meeting: Meeting; zone: string | undefined; offered: boolean; onBack: () => void; onDone: () => void }) {
  const data = useData()
  const student = findStudent(data, meeting.studentId)
  const rows = offered && student ? noticeRows(student, 'cancelled') : []
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(rows.filter((r) => r.ticked).map((r) => r.key)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <Modal title="Cancel this meeting" onClose={onBack}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          if (refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) return
          setBusy(true)
          setProblem(undefined)
          const done = await cancelMeeting(meeting, { rows, ticked, zone, providerActive: false })
          setBusy(false)
          if (done.ok) onDone()
          else setProblem(done.reason)
        }}
      >
        <p className="text-body">
          Cancel “{meetingName(meeting)}” on {formatDateLong(meeting.date)} at {formatTime(meeting.time)} and remove it from the schedule?
        </p>
        {student && rows.length > 0 && (
          <AlsoNotify
            rows={rows}
            ticked={ticked}
            onTick={(key, on) => {
              const keys = new Set(ticked)
              if (on) keys.add(key)
              else keys.delete(key)
              setTicked(keys)
            }}
            preview={(row) => noticeBody(row, student, meeting, { kind: 'cancelled', counselorName: data.firm.counselorName, zone })}
            action="Cancel this meeting"
          />
        )}
        <NotSaved>{problem}</NotSaved>
        <ModalFooter className="mt-2">
          <Button onClick={onBack}>Keep it</Button>
          <Button type="submit" variant="danger" busy={busy}>
            Cancel this meeting
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

// ── Log a meeting that happened ─────────────────────────────────────────────

const NEW_MEETING = 'new'

/**
 * Paste or type notes (or a transcript) from a meeting, and the AI drafts the
 * follow-through for review. Works for a meeting that was on the schedule or
 * for one that was not.
 */
export function LogMeetingModal({ studentId, meetingId, onClose }: { studentId?: ID; meetingId?: ID; onClose: () => void }) {
  const data = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const { completeMeeting } = useStore.getState()
  const students = activeStudents(data)
  // Notes typed here and not saved are kept on this device, for this firm, student and meeting.
  // The firm and the person: one counselor's unsaved notes are never offered to another on a shared browser.
  const firmId = useStore((s) => (s.account.status === 'ready' ? draftScope(s.account.firmId, s.account.userId) : 'local'))
  useState(() => {
    const { account } = useStore.getState()
    if (account.status === 'ready') adoptLegacyDrafts(account.firmId, account.userId)
  })
  // Opened from "New", with no student named: the form opens on the notes left unsaved last, if there are any.
  const [left] = useState(() => {
    if (studentId) return undefined
    const last = latestDraft(firmId)
    return last && students.some((s) => s.id === last.studentId) ? last : undefined
  })
  // Opened with nobody named: the notes left unsaved last say who; a firm of one has only one answer; otherwise the form asks.
  const [student, setStudent] = useState(() => startingStudent(studentId, left?.studentId, students.map((s) => s.id)))
  // Asked at the start: the student field is open and has the focus until someone is chosen.
  const [asking] = useState(() => student === '')
  const scheduled = (() => {
    const b = meetingBuckets(data, student)
    const named = data.meetings.find((m) => m.id === meetingId && m.studentId === student)
    const open = [b.upcoming, ...b.later].filter((m): m is Meeting => Boolean(m))
    return named && !open.includes(named) ? [named, ...open] : open
  })()
  const [which, setWhich] = useState(() => {
    if (meetingId) return meetingId
    if (left) return left.meetingId && scheduled.some((m) => m.id === left.meetingId) ? left.meetingId : NEW_MEETING
    // A student's own form opens on their unsaved notes for a meeting that was not on the schedule, before the next scheduled one.
    const next = scheduled[0]?.id
    if (next && student && !readDraft(draftKey(firmId, student, next)) && readDraft(draftKey(firmId, student))) return NEW_MEETING
    return next ?? NEW_MEETING
  })
  const keyOf = (s: ID, m: ID) => draftKey(firmId, s, m === NEW_MEETING ? undefined : m)
  const [kept] = useState(() => (student ? readDraft(keyOf(student, which)) : undefined))
  const [restored, setRestored] = useState(Boolean(kept))
  const [title, setTitle] = useState(kept?.title ?? '')
  // A meeting whose day has passed was held on that day.
  const [heldOn, setHeldOn] = useState(() => {
    if (kept?.heldOn && kept.heldOn <= todayISO()) return kept.heldOn
    const named = data.meetings.find((m) => m.id === meetingId)
    return named && named.date < todayISO() ? named.date : todayISO()
  })
  const [notes, setNotes] = useState(kept?.notes ?? '')
  const [mode, setMode] = useState<DraftMode>(kept?.mode ?? 'full')
  const { busy, error, run } = useAi()
  const [logged, setLogged] = useState<ID>()
  const who = findStudent(data, student)
  const tooLong = notes.length > MAX_TEXT_CHARS
  const [changing, setChanging] = useState(asking)
  // How long it was: the meeting's booked minutes until changed here. Its hours are confirmed with this once it is logged.
  const [length, setLength] = useState<{ which: ID; value: string }>()
  const booked = data.meetings.find((m) => m.id === which)?.durationMin ?? 45
  const lengthMin = Math.round(Number(length?.which === which ? length.value : booked)) || booked
  const fieldsId = useId()
  const notesId = useId()
  const confirm = useConfirm()

  // The draft follows what is typed, a moment behind, and is written at once when the form goes away.
  // Once the meeting has been handed to the store the draft is left alone: it is cleared when the save is known to have landed.
  const handedOver = useRef(false)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  const [notLogged, setNotLogged] = useState<string>()
  const current = useRef({ key: student ? keyOf(student, which) : undefined, notes, title, heldOn, mode })
  useEffect(() => {
    current.current = { key: student ? keyOf(student, which) : undefined, notes, title, heldOn, mode }
  })
  const keep = () => {
    const now = current.current
    if (now.key && !handedOver.current) writeDraft(now.key, { notes: now.notes, title: now.title, heldOn: now.heldOn, mode: now.mode })
  }
  const typedOnce = useRef(false)
  useEffect(() => {
    // Nothing is written until something changes, so a restored draft keeps its own date.
    if (!typedOnce.current) {
      typedOnce.current = true
      return
    }
    const timer = setTimeout(keep, 400)
    return () => clearTimeout(timer)
  }, [notes, title, heldOn, mode, student, which])
  useEffect(() => {
    window.addEventListener('pagehide', keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      keep()
    }
  }, [])

  /** Another student or meeting: the notes typed so far go with the form; with none typed, that one's own draft comes back. */
  const moveTo = (nextStudent: ID, nextWhich: ID) => {
    const from = student ? keyOf(student, which) : undefined
    const to = keyOf(nextStudent, nextWhich)
    if (from && from !== to) {
      if (notes.trim()) clearDraft(from)
      else {
        const other = readDraft(to)
        if (other) {
          setNotes(other.notes)
          if (other.title) setTitle(other.title)
          if (other.heldOn && other.heldOn <= todayISO()) setHeldOn(other.heldOn)
          if (other.mode) setMode(other.mode)
        }
        setRestored(Boolean(other))
      }
    }
    setStudent(nextStudent)
    setWhich(nextWhich)
  }

  const discard = async () => {
    if (!(await confirm({ title: 'Discard these notes?', body: 'The notes in this form are deleted from this device. This cannot be undone.', action: 'Discard notes' }))) return
    if (student) clearDraft(keyOf(student, which))
    setNotes('')
    setRestored(false)
  }

  // Closing with notes that are not in a saved meeting asks first. They stay on this device either way.
  const unsaved = notes.trim() !== '' && !logged
  const close = useAskBeforeClose(unsaved, onClose, {
    title: 'Close without logging?',
    body: 'The meeting has not been logged. Your notes are kept on this device and come back when you open Log a meeting for this student again.',
    action: 'Close',
  })
  useAskBeforeUnload(unsaved && !busy)

  const open = (id: ID) => {
    onClose()
    navigate(`/app/meetings?student=${id}`)
  }

  const submit = () =>
    run(async () => {
      // Nobody chosen: the button is off and says why. Nothing is logged against a guess.
      if (!student) return
      // Log the meeting first so nothing typed is lost if drafting fails.
      let id = logged
      let kept: string | undefined
      if (!id) {
        // A meeting logged after it was held is a record, not an appointment: it does not go on the calendar.
        keep()
        handedOver.current = true
        const key = keyOf(student, which)
        setNotLogged(undefined)
        // The form waits for the save. If it fails the meeting is not there, and the notes stay here and on this device.
        const saved = await attempt(() => {
          const made = which === NEW_MEETING ? scheduleMeeting({ studentId: student, title: title.trim() || 'Meeting', date: heldOn, time: '16:00' }, { calendar: false }) : which
          completeMeeting(made, notes, heldOn)
          return made
        })
        if (!saved.ok) {
          handedOver.current = false
          setNotLogged(`The meeting was not logged. ${saved.reason} Your notes are still here.`)
          return
        }
        id = saved.value
        setLogged(id)
        // The pasted notes are also kept as the meeting's transcript, when recording is on here and it has none.
        // Kept, its follow-ups are drafted from it on the server (transcripts part 2): waited on below, once.
        const pasted = notes
        const meetingId = id
        kept = notes.trim()
          ? await loadRecordingStatus()
              .then((s) => (s.on ? keepPastedTranscript(meetingId, pasted, mode === 'full') : undefined))
              .catch(() => undefined)
          : undefined
        // The draft goes only once the save has landed.
        clearDraft(key)
        // Quiet: with billing off, or the entry refused, the meeting is logged all the same.
        void billing.confirmMeeting(id, lengthMin)
      }
      // The meeting is saved either way. If the drafts cannot be written, its review says so and offers "Try again".
      // While this form is open the counselor is waiting here, and it opens the review itself: the drafts, or the
      // sentence that they could not be written, are there. Closed meanwhile, a notification says when they are ready.
      const drafted = notes.trim() ? await draftMeetingNow(id, mode, () => here.current, kept && mode === 'full' ? 'transcript' : undefined) : undefined
      if (!here.current) return
      if (drafted === undefined) toast('Meeting logged.')
      open(student)
    })

  const chosen = scheduled.find((m) => m.id === which)
  const heldToday = heldOn === todayISO()
  const overLimit = notes.length > MAX_TEXT_CHARS * 0.8

  return (
    <Modal title="Log a meeting" onClose={close} wide typed={notes.trim() !== ''}>
      {students.length === 0 ? (
        <p className="text-body text-muted">Add a student first.</p>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          {/* Who, which meeting and when, in one line. "Change" shows the fields behind it. */}
          <p className="text-body flex flex-wrap items-baseline gap-x-3">
            <span data-log-line>
              {[who ? fullName(who) : 'No student chosen', chosen ? chosen.title : title.trim() || 'Not on the schedule', heldToday ? 'today' : formatDate(heldOn), `${lengthMin} min`].join(' · ')}
            </span>
            {/* With nobody chosen the fields stay open: there is nothing to put away yet. */}
            {!logged && student && (
              <button type="button" className="text-label text-accent hover:underline" aria-expanded={changing} aria-controls={fieldsId} onClick={() => setChanging(!changing)}>
                {changing ? 'Done' : 'Change'}
              </button>
            )}
          </p>
          <div id={fieldsId} hidden={!changing && Boolean(student)} className="grid gap-4 sm:grid-cols-2">
            <Field label="Student">
              <select
                className={inputClass}
                value={student}
                required
                data-autofocus={asking || undefined}
                disabled={Boolean(logged) || Boolean(studentId)}
                onChange={(e) => {
                  if (e.target.value) moveTo(e.target.value, meetingBuckets(data, e.target.value).upcoming?.id ?? NEW_MEETING)
                }}
              >
                {!student && <option value="">Choose a student</option>}
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {fullName(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Meeting">
              <select className={inputClass} value={which} disabled={Boolean(logged)} onChange={(e) => moveTo(student, e.target.value)}>
                {scheduled.map((m) => (
                  <option key={m.id} value={m.id}>
                    {meetingName(m)} · {formatDateLong(m.date)}, {formatTime(m.time)}
                  </option>
                ))}
                <option value={NEW_MEETING}>Not on the schedule</option>
              </select>
            </Field>
            <Field label="Held on">
              <input className={inputClass} type="date" required max={todayISO()} value={heldOn} disabled={Boolean(logged)} onChange={(e) => setHeldOn(e.target.value)} />
            </Field>
            <Field label="Length" hint="In minutes.">
              <input className={inputClass} inputMode="numeric" value={length?.which === which ? length.value : String(booked)} disabled={Boolean(logged)} onChange={(e) => setLength({ which, value: e.target.value })} />
            </Field>
            {which === NEW_MEETING && (
              <Field label="About">
                <input className={inputClass} value={title} disabled={Boolean(logged)} onChange={(e) => setTitle(e.target.value)} placeholder="Topic" />
              </Field>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <label htmlFor={notesId} className="text-label text-heading">
                Notes
              </label>
              <label className="text-label cursor-pointer text-accent hover:underline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
                <input
                  type="file"
                  accept=".txt,.md,.vtt,text/plain"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    // Read in the browser only. The file itself is not uploaded or stored.
                    if (file) setNotes(await file.text())
                    e.target.value = ''
                  }}
                />
                Load a file
              </label>
            </div>
            <textarea id={notesId} data-autofocus={asking ? undefined : true} className={`${textareaClass} min-h-60`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Paste or type what was said and decided." />
            <p data-approve-rule className="text-caption mt-1 text-muted">
              {APPROVE_RULE}
            </p>
            {restored && !logged && notes.trim() !== '' && (
              <p role="status" data-restored className="text-caption mt-1 flex flex-wrap items-baseline gap-x-3 text-muted">
                <span>{left && who ? `Restored your unsaved notes for ${fullName(who)}.` : 'Restored your unsaved notes.'}</span>
                <button type="button" className="text-label text-bad hover:underline" onClick={() => void discard()}>
                  Discard
                </button>
              </p>
            )}
            {/* The count appears only when the limit is near. */}
            {overLimit && (
              <p aria-live="polite" className={`nums text-caption mt-1 ${tooLong ? 'text-bad' : 'text-muted'}`}>
                {notes.length.toLocaleString()} of {MAX_TEXT_CHARS.toLocaleString()}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-label text-muted" aria-hidden>
              Draft from these notes
            </span>
            <SegmentedControl
              label="What to draft"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'full', label: 'Everything' },
              { value: 'tasks', label: 'Tasks only' },
            ]}
            />
          </div>

          {tooLong && <AiErrorNote message="Too long for one request. Shorten it or split it." />}
          <NotSaved>{notLogged}</NotSaved>
          <AiErrorNote message={error} />
          {logged && error && (
            <p className="text-caption text-muted">
              The meeting is saved.{' '}
              <button type="button" className="text-accent hover:underline" onClick={() => open(student)}>
                Open it without drafts
              </button>
            </p>
          )}
          {busy && <Thinking label="Reading the notes…" />}
          <FormActions note={student ? undefined : <span data-choose-student>{CHOOSE_STUDENT}</span>} onClose={close} submit={logged ? 'Try again' : notes.trim() || !student ? 'Draft follow-ups' : 'Log'} disabled={tooLong || !student} busy={busy} />
        </form>
      )}
    </Modal>
  )
}

// ── A meeting's link, added by hand ─────────────────────────────────────────

/**
 * "Add link" on an upcoming meeting's card: one pasted link, https only, kept
 * on this meeting as one the counselor added. Nothing is sent and the calendar
 * event is not touched: the link is the meeting's, never the event's text.
 */
export function AddLinkModal({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const [link, setLink] = useState('')
  const [wrong, setWrong] = useState<string>()
  const { busy, problem, save } = useSave()
  return (
    <Modal title="Add link" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const checked = link.trim() ? validateVideoLink(link) : { ok: false as const, reason: 'Paste the meeting’s link.' }
          if (!checked.ok) return setWrong(checked.reason)
          setWrong(undefined)
          void save('The link was not saved.', () => changeMeeting(meeting.id, { videoLink: checked.link, videoProvider: 'manual', videoExternalId: undefined })).then((saved) => {
            if (saved.ok) onClose()
          })
        }}
      >
        <Field label="Link" hint="The address that opens the meeting, starting with https://.">
          <input className={inputClass} data-autofocus inputMode="url" autoComplete="off" spellCheck={false} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" aria-invalid={Boolean(wrong) || undefined} />
        </Field>
        <NotSaved>{wrong ?? problem}</NotSaved>
        <FormActions note="Nothing is sent." busy={busy} onClose={onClose} submit="Save" />
      </form>
    </Modal>
  )
}
