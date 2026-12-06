// A student's profile: the basics, academics, activities and the counselor's
// private notes. All editable. Changes the AI suggests after a meeting arrive
// here only once approved.

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  CheckRow,
  Columns,
  Field,
  Section,
  inputClass,
  textareaClass,
  useConfirm,
  useToast,
} from "../../../components/ui";
import { heldReason } from "../../../lib/held";
import { fullName } from "../../../lib/derive";
import { notifyUndo } from "../../../lib/notify";
import { CHANNEL_LABEL, LANGUAGE_NATIVE } from "../../../lib/language";
import { useData, useStore } from "../../../store/store";
import type { Channel, Language, Student } from "../../../types";
import { ContactConsent } from '../../../components/ContactConsent';
import { RecordingConsentSection } from '../../../components/student/RecordingConsent';
import { downloadExport, sizeWords, storedBytes } from "../../../services/exportDownload";
import { forStudent } from "../../../lib/exportData";
import { recordExport } from "../../../data/repo";

const toList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const toNumber = (s: string) =>
  s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s);

export default function ProfileTab({ student }: { student: Student }) {
  const { updateStudent, archiveStudent, removeStudents } = useStore.getState();
  const confirm = useConfirm();
  const data = useData();
  const owner = useStore((s) => s.account.status === "ready" && s.account.role === "owner");
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  // A message still inside its undo window is let go or undone first, so deleting never decides a send.
  const queued = heldReason(data, { student: student.id }, student.firstName);
  const count = (n: number, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : "");
  const of = <T extends { studentId: string }>(list: T[]) => list.filter((item) => item.studentId === student.id).length;
  const goesWith =
    [
      count(student.parents.length, "parent"),
      count(of(data.tasks), "task"),
      count(of(data.meetings), "meeting"),
      count(of(data.colleges), "college"),
      count(of(data.documents), "file"),
      count(of(data.personalNotes), "note"),
      count(of(data.outbox), "message sent to the family, and its record", "messages sent to the family, and their record"),
    ]
      .filter(Boolean)
      .join(", ") || "their profile";
  const toast = useToast();
  const navigate = useNavigate();
  const initial = {
    firstName: student.firstName,
    lastName: student.lastName,
    localName: student.localName ?? "",
    gradYear: String(student.gradYear),
    school: student.school,
    city: student.city,
    email: student.email ?? "",
    phone: student.phone ?? "",
    preferredChannel: student.preferredChannel ?? ("text" as Channel),
    language: student.language ?? ("en" as Language),
    weeklyText: student.weeklyText !== false,
    gpa: student.gpa?.toString() ?? "",
    gpaWeighted: student.gpaWeighted?.toString() ?? "",
    sat: student.tests.sat?.toString() ?? "",
    act: student.tests.act?.toString() ?? "",
    toefl: student.tests.toefl?.toString() ?? "",
    aps: student.tests.aps.map((a) => `${a.subject} ${a.score}`).join(", "),
    majors: student.majors.join(", "),
    interests: student.interests.join(", "),
  };
  const [f, setF] = useState(initial);
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const changed = (keys: (keyof typeof f)[]) =>
    keys.some((k) => f[k] !== initial[k]);
  // Each section shows its Save only once one of its own fields changed.
  const studentDirty = changed(["firstName", "lastName", "localName", "gradYear", "school", "city", "email", "phone", "preferredChannel", "language", "weeklyText"]);
  const academicDirty = changed(["gpa", "gpaWeighted", "sat", "act", "toefl", "aps", "majors", "interests"]);
  const saveRow = (
    <>
      <Button onClick={() => setF(initial)}>Cancel</Button>
      <Button type="submit" variant="primary">
        Save profile
      </Button>
    </>
  );
  const [notes, setNotes] = useState(student.counselorNotes);
  const [activity, setActivity] = useState({ name: "", role: "", detail: "" });

  const addActivity = () => {
    if (!activity.name.trim()) return;
    updateStudent(student.id, {
      activities: [
        ...student.activities,
        {
          id: `act-${Date.now()}`,
          name: activity.name.trim(),
          role: activity.role.trim() || "Member",
          detail: activity.detail.trim() || undefined,
        },
      ],
    });
    setActivity({ name: "", role: "", detail: "" });
  };

  const save = () => {
    updateStudent(student.id, {
      firstName: f.firstName.trim() || student.firstName,
      lastName: f.lastName.trim(),
      localName: f.localName.trim() || undefined,
      gradYear: Number(f.gradYear) || student.gradYear,
      school: f.school.trim(),
      city: f.city.trim(),
      email: f.email.trim() || undefined,
      phone: f.phone.trim() || undefined,
      preferredChannel: f.preferredChannel,
      language: f.language,
      weeklyText: f.weeklyText ? undefined : false,
      gpa: toNumber(f.gpa),
      gpaWeighted: toNumber(f.gpaWeighted),
      tests: {
        sat: toNumber(f.sat),
        act: toNumber(f.act),
        toefl: toNumber(f.toefl),
        // "Calculus BC 5, Physics 1 4": the last number in each item is the score.
        aps: toList(f.aps).flatMap((item) => {
          const m = item.match(/^(.*?)\s*([1-5])$/);
          return m ? [{ subject: m[1].trim(), score: Number(m[2]) }] : [];
        }),
      },
      majors: toList(f.majors),
      interests: toList(f.interests),
    });
    toast("Profile saved.");
  };

  const main = (
    <div className="flex min-w-0 flex-col gap-12">
      <form
        className="flex min-w-0 flex-col gap-12"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Section title="Student" footer={studentDirty ? saveRow : undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <input className={inputClass} required value={f.firstName} onChange={(e) => set({ firstName: e.target.value })} />
            </Field>
            <Field label="Last name">
              <input className={inputClass} value={f.lastName} onChange={(e) => set({ lastName: e.target.value })} />
            </Field>
            <Field label="Name in Chinese">
              <input className={inputClass} value={f.localName} onChange={(e) => set({ localName: e.target.value })} />
            </Field>
            <Field label="Graduation year">
              <input className={inputClass} inputMode="numeric" value={f.gradYear} onChange={(e) => set({ gradYear: e.target.value })} />
            </Field>
            <Field label="School">
              <input className={inputClass} value={f.school} onChange={(e) => set({ school: e.target.value })} />
            </Field>
            <Field label="City">
              <input className={inputClass} value={f.city} onChange={(e) => set({ city: e.target.value })} />
            </Field>
            <Field label="Email">
              <input className={inputClass} type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input className={inputClass} type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Field>
            <Field label="Messages to this student in">
              <select className={inputClass} value={f.language} onChange={(e) => set({ language: e.target.value as Language })}>
                {(Object.entries(LANGUAGE_NATIVE) as [Language, string][]).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Preferred channel">
              <select className={inputClass} value={f.preferredChannel} onChange={(e) => set({ preferredChannel: e.target.value as Channel })}>
                {(Object.entries(CHANNEL_LABEL) as [Channel, string][]).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <CheckRow className="self-end" checked={f.weeklyText} onChange={(weeklyText) => set({ weeklyText })} hint="Needs a phone number.">
              Include in the weekly texts
            </CheckRow>
          </div>
        </Section>

        <Section title="Academic profile" footer={academicDirty ? saveRow : undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="GPA">
              <input className={inputClass} inputMode="decimal" value={f.gpa} onChange={(e) => set({ gpa: e.target.value })} />
            </Field>
            <Field label="Weighted GPA">
              <input className={inputClass} inputMode="decimal" value={f.gpaWeighted} onChange={(e) => set({ gpaWeighted: e.target.value })} />
            </Field>
            <Field label="SAT">
              <input className={inputClass} inputMode="numeric" placeholder="None" value={f.sat} onChange={(e) => set({ sat: e.target.value })} />
            </Field>
            <Field label="ACT">
              <input className={inputClass} inputMode="numeric" placeholder="None" value={f.act} onChange={(e) => set({ act: e.target.value })} />
            </Field>
            <Field label="TOEFL">
              <input className={inputClass} inputMode="numeric" placeholder="None" value={f.toefl} onChange={(e) => set({ toefl: e.target.value })} />
            </Field>
            <Field label="AP exams" hint="Subject then score: Calculus BC 5, Physics 1 4">
              <input className={inputClass} value={f.aps} onChange={(e) => set({ aps: e.target.value })} />
            </Field>
            <Field label="Intended majors">
              <input className={inputClass} value={f.majors} onChange={(e) => set({ majors: e.target.value })} />
            </Field>
            <Field label="Interests">
              <input className={inputClass} value={f.interests} onChange={(e) => set({ interests: e.target.value })} />
            </Field>
          </div>
        </Section>
      </form>

      <Section
        title="Activities"
        count={student.activities.length || undefined}
        footer={
          activity.name.trim() ? (
            <>
              <Button onClick={() => setActivity({ name: "", role: "", detail: "" })}>Cancel</Button>
              <Button variant="primary" onClick={addActivity}>
                Add activity
              </Button>
            </>
          ) : undefined
        }
      >
        <ul className="-mt-4 mb-4">
          {student.activities.length === 0 && <li className="text-body flex min-h-12 items-center border-b border-line text-muted">No activities yet.</li>}
          {student.activities.map((a) => (
            <li key={a.id} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1">
              <div className="min-w-0">
                <span className="text-row">{a.name}</span>
                <span className="text-caption text-muted"> · {a.role}</span>
                {a.detail && <p className="text-caption text-muted">{a.detail}</p>}
              </div>
              <Button variant="danger" className="shrink-0" aria-label={`Remove ${a.name}`} onClick={() => updateStudent(student.id, { activities: student.activities.filter((x) => x.id !== a.id) })}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            addActivity();
          }}
        >
          <Field label="Activity">
            <input className={inputClass} value={activity.name} onChange={(e) => setActivity({ ...activity, name: e.target.value })} />
          </Field>
          <Field label="Role">
            <input className={inputClass} value={activity.role} onChange={(e) => setActivity({ ...activity, role: e.target.value })} />
          </Field>
          <Field label="Detail" className="sm:col-span-2">
            <input className={inputClass} value={activity.detail} onChange={(e) => setActivity({ ...activity, detail: e.target.value })} />
          </Field>
          {/* Enter in a field adds it, as the footer's button does. */}
          <button type="submit" hidden aria-label="Save" />
        </form>
      </Section>
    </div>
  );

  const side = (
    <div className="flex min-w-0 flex-col gap-12">
      <Section
        title="Your notes"
        footer={
          notes !== student.counselorNotes ? (
            <>
              <Button onClick={() => setNotes(student.counselorNotes)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  updateStudent(student.id, { counselorNotes: notes });
                  toast("Notes saved.");
                }}
              >
                Save notes
              </Button>
            </>
          ) : undefined
        }
      >
        <Field label="Notes" hint="Private. Read only for your brief.">
          <textarea className={textareaClass} rows={9} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Your private notes" placeholder="Notes" />
        </Field>
      </Section>

      <RecordingConsentSection student={student} />

      <ContactConsent title="Texts and stop list" contact={{ kind: "student", studentId: student.id, firstName: student.firstName, gradYear: student.gradYear, phone: student.phone, email: student.email }} />

      <Section title="Download">
        <div className="-mt-4 flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-2">
          <p className="text-caption min-w-0 text-muted">One zip of everything kept about {student.firstName}, with their files ({sizeWords(storedBytes(forStudent(data, student.id)))}).</p>
          <Button
            busy={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                const { missing } = await downloadExport({ studentId: student.id });
                toast(missing ? `Downloaded. ${missing === 1 ? "1 file" : `${missing} files`} could not be added; read-me.txt names them.` : "Downloaded.");
                // The firm's Activity log says who downloaded it. Not waited for, and never in the way.
                void recordExport(student.id);
              } catch {
                toast("The download could not be made.");
              } finally {
                setExporting(false);
              }
            }}
          >
            Download this student’s data
          </Button>
        </div>
      </Section>

      <Section title={student.archived ? "Archived" : "Archive or delete"}>
        <div className="-mt-4 flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-2">
          <p className="text-caption min-w-0 text-muted">Archiving keeps all history. Restore from Students.</p>
          <Button
            variant={student.archived ? "quiet" : "danger"}
            onClick={() => {
              const archiving = !student.archived;
              archiveStudent(student.id, archiving);
              if (!archiving) return;
              navigate("/app/students");
              notifyUndo(`${student.firstName} archived.`, () => archiveStudent(student.id, false));
            }}
          >
            {student.archived ? "Restore" : `Archive ${student.firstName}`}
          </Button>
        </div>
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-2">
          <p className="text-caption min-w-0 text-muted">
            {owner ? "Deleting removes the student and everything about them, for good." : "Only the firm’s owner can delete a student. You can archive."}
          </p>
          {owner && (
            <Button
              variant="danger"
              busy={deleting}
              onClick={async () => {
                if (queued) {
                  toast(queued);
                  return;
                }
                if (
                  !(await confirm({
                    title: `Delete ${fullName(student)}`,
                    body: `This permanently deletes ${fullName(student)}: ${goesWith}. Nothing is sent. It cannot be undone. To keep the history, archive.`,
                    action: "Delete student",
                    word: fullName(student),
                    wrongWord: `Nothing was changed. Type ${fullName(student)} exactly to confirm.`,
                  }))
                )
                  return;
                setDeleting(true);
                const done = await removeStudents([student.id]);
                setDeleting(false);
                if (typeof done === "string" || done === 0) {
                  toast(`${student.firstName} was not deleted. ${typeof done === "string" ? done : "Try again."}`);
                  return;
                }
                navigate("/app/students");
                toast(`${fullName(student)} was deleted.`);
              }}
            >
              Delete {student.firstName}
            </Button>
          )}
        </div>
      </Section>
    </div>
  );

  return <Columns main={main} side={side} />;
}
