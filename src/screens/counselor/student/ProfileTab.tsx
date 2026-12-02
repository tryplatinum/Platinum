// A student's profile: the basics, academics, activities and the counselor's
// private notes. All editable. Changes the AI suggests after a meeting arrive
// here only once approved.

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  CheckRow,
  Field,
  Section,
  inputClass,
  textareaClass,
  useToast,
} from "../../../components/ui";
import { CHANNEL_LABEL } from "../../../lib/language";
import { useStore } from "../../../store/store";
import type { Channel, Student } from "../../../types";

const toList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const toNumber = (s: string) =>
  s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s);

export default function ProfileTab({ student }: { student: Student }) {
  const { updateStudent, archiveStudent } = useStore.getState();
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
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const [notes, setNotes] = useState(student.counselorNotes);
  const [activity, setActivity] = useState({ name: "", role: "", detail: "" });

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

  return (
    <div className="grid grid-cols-1 items-start gap-12 xl:grid-cols-[minmax(0,600px)_304px] xl:gap-16">
      <form
        className="flex min-w-0 flex-col gap-12"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Section title="Student">
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name">
                <input
                  className={inputClass}
                  required
                  value={f.firstName}
                  onChange={(e) => set({ firstName: e.target.value })}
                />
              </Field>
              <Field label="Last name">
                <input
                  className={inputClass}
                  value={f.lastName}
                  onChange={(e) => set({ lastName: e.target.value })}
                />
              </Field>
              <Field label="Name in Chinese">
                <input
                  className={inputClass}
                  value={f.localName}
                  onChange={(e) => set({ localName: e.target.value })}
                />
              </Field>
              <Field label="Graduation year">
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={f.gradYear}
                  onChange={(e) => set({ gradYear: e.target.value })}
                />
              </Field>
              <Field label="School">
                <input
                  className={inputClass}
                  value={f.school}
                  onChange={(e) => set({ school: e.target.value })}
                />
              </Field>
              <Field label="City">
                <input
                  className={inputClass}
                  value={f.city}
                  onChange={(e) => set({ city: e.target.value })}
                />
              </Field>
              <Field label="Email">
                <input
                  className={inputClass}
                  type="email"
                  value={f.email}
                  onChange={(e) => set({ email: e.target.value })}
                />
              </Field>
              <Field label="Phone">
                <input
                  className={inputClass}
                  type="tel"
                  value={f.phone}
                  onChange={(e) => set({ phone: e.target.value })}
                />
              </Field>
              <Field label="Preferred channel">
                <select
                  className={inputClass}
                  value={f.preferredChannel}
                  onChange={(e) =>
                    set({ preferredChannel: e.target.value as Channel })
                  }
                >
                  {(Object.entries(CHANNEL_LABEL) as [Channel, string][]).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </Field>
              <CheckRow
                className="sm:col-span-2"
                checked={f.weeklyText}
                onChange={(weeklyText) => set({ weeklyText })}
                hint="Needs a phone number."
              >
                Include in the weekly texts
              </CheckRow>
            </div>
          </div>
        </Section>

        <Section title="Academic profile">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <Field label="GPA">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={f.gpa}
                  onChange={(e) => set({ gpa: e.target.value })}
                />
              </Field>
              <Field label="Weighted GPA">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={f.gpaWeighted}
                  onChange={(e) => set({ gpaWeighted: e.target.value })}
                />
              </Field>
              <Field label="SAT">
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={f.sat}
                  onChange={(e) => set({ sat: e.target.value })}
                  placeholder="None"
                />
              </Field>
              <Field label="ACT">
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={f.act}
                  onChange={(e) => set({ act: e.target.value })}
                  placeholder="None"
                />
              </Field>
              <Field label="TOEFL">
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={f.toefl}
                  onChange={(e) => set({ toefl: e.target.value })}
                  placeholder="None"
                />
              </Field>
            </div>
            <Field
              label="AP exams"
              hint="Subject then score: Calculus BC 5, Physics 1 4"
            >
              <input
                className={inputClass}
                value={f.aps}
                onChange={(e) => set({ aps: e.target.value })}
              />
            </Field>
            <Field label="Intended majors">
              <input
                className={inputClass}
                value={f.majors}
                onChange={(e) => set({ majors: e.target.value })}
              />
            </Field>
            <Field label="Interests">
              <input
                className={inputClass}
                value={f.interests}
                onChange={(e) => set({ interests: e.target.value })}
              />
            </Field>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!dirty}>
                Save profile
              </Button>
              {dirty && (
                <span className="text-caption text-warn">Unsaved changes</span>
              )}
            </div>
          </div>
        </Section>

        <Section
          title="Activities"
          count={student.activities.length || undefined}
        >
          <div className="flex flex-col gap-4">
            {student.activities.length === 0 && (
              <p className="text-body text-muted">No activities yet.</p>
            )}
            <ul>
              {student.activities.map((a) => (
                <li
                  key={a.id}
                  className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1"
                >
                  <div className="min-w-0">
                    <span className="text-row">{a.name}</span>
                    <span className="text-caption text-muted"> · {a.role}</span>
                    {a.detail && (
                      <p className="text-caption text-muted">{a.detail}</p>
                    )}
                  </div>
                  <Button
                    variant="text"
                    className="shrink-0 text-muted"
                    aria-label={`Remove ${a.name}`}
                    onClick={() =>
                      updateStudent(student.id, {
                        activities: student.activities.filter(
                          (x) => x.id !== a.id,
                        ),
                      })
                    }
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Activity" className="min-w-[10rem] flex-1">
                <input
                  className={inputClass}
                  value={activity.name}
                  onChange={(e) =>
                    setActivity({ ...activity, name: e.target.value })
                  }
                />
              </Field>
              <Field label="Role" className="min-w-[8rem] flex-1">
                <input
                  className={inputClass}
                  value={activity.role}
                  onChange={(e) =>
                    setActivity({ ...activity, role: e.target.value })
                  }
                />
              </Field>
              <Field label="Detail" className="min-w-[10rem] flex-[2]">
                <input
                  className={inputClass}
                  value={activity.detail}
                  onChange={(e) =>
                    setActivity({ ...activity, detail: e.target.value })
                  }
                />
              </Field>
              <Button
                disabled={!activity.name.trim()}
                onClick={() => {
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
                }}
              >
                Add activity
              </Button>
            </div>
          </div>
        </Section>
      </form>

      <div className="flex min-w-0 flex-col gap-12">
        <Section title="Your notes">
          <div className="flex flex-col gap-4">
            <textarea
              className={textareaClass}
              rows={9}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              aria-label="Your private notes"
              placeholder="Notes"
            />
            <div className="flex items-center gap-3">
              <Button
                onClick={() => (
                  updateStudent(student.id, { counselorNotes: notes }),
                  toast("Notes saved.")
                )}
                disabled={notes === student.counselorNotes}
              >
                Save notes
              </Button>
            </div>
            <p className="text-caption text-muted">
              Private. Read only for your brief.
            </p>
          </div>
        </Section>

        <Section title={student.archived ? "Archived" : "Archive"}>
          <div className="flex flex-col items-start gap-3">
            <p className="text-caption text-muted">
              Keeps all history. Restore from Students.
            </p>
            <Button
              variant={student.archived ? "quiet" : "danger"}
              onClick={() => {
                archiveStudent(student.id, !student.archived);
                if (!student.archived) navigate("/app/students");
              }}
            >
              {student.archived ? "Restore" : `Archive ${student.firstName}`}
            </Button>
          </div>
        </Section>
      </div>
    </div>
  );
}
