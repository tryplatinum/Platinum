# Platinum overview

A reference for the whole codebase, written from the code on `main` at the start of the feature freeze. Where the code and older docs disagree, this file follows the code. The list of disagreements is at the end of "Known limitations and roadmap".

## 1. At a glance

Platinum is a web workspace for a college-counseling firm. Counselors keep the firm's students, families, tasks, colleges, meetings, essays and files in one database, and an AI assistant drafts the follow-through. A person approves every outbound message before it can leave, and the dispatcher sends only to an allowlist.

| Who | What they do in it |
| --- | --- |
| Counselor | Signs in on a laptop, works the caseload, reviews and approves drafts |
| Firm owner | A counselor with the `owner` role: firm settings, owner-only folders, deleting students or the caseload when owner-only files are involved |
| Student | Opens a secret link on their phone (no login) or signs in, sees their tasks and meetings, marks tasks done, adds files, writes the essays a counselor shared and their plan pages |
| Parent | Receives approved messages (email or text today). Has no page or login |

**Stage:** a prototype on invented data. Only invented people are in the product until a privacy review. Real sending is off by default and limited to the founders' own addresses and numbers.

## 2. Stack

| Layer | What | Version (package.json) |
| --- | --- | --- |
| Frontend | React, React Router | `react` ^19.3.1, `react-router-dom` ^7.18.6 |
| Build | Vite, `@vitejs/plugin-react` | `vite` ^8.3.8 |
| Styling | Tailwind CSS (via `@tailwindcss/vite`), Inter and Manrope fonts | `tailwindcss` ^4.3.5 |
| State | Zustand (one store) | `zustand` ^5.1.0 |
| Validation | Zod, shared by browser and server | `zod` ^4.6.7 |
| Language | TypeScript 7 for `typecheck` (`@typescript/native`), TypeScript 6 for ESLint's type-aware rules | ^7.0.2 / ^6.0.2 |
| Backend | Vercel functions in `api/` (Web `Request`/`Response` handlers) | `@vercel/functions` ^3.11.3 |
| Database, auth, files | Supabase: Postgres, Auth, Storage, row level security | `@supabase/supabase-js` ^2.119.2, CLI `supabase` ^3.2.0 |
| AI | Anthropic Messages API, server only | `@anthropic-ai/sdk` ^1.12.0 |
| AI models | `claude-sonnet-5-5` for everything (override with `ANTHROPIC_MODEL`); `claude-haiku-5-5` for file sorting | |
| Files | `pdf-lib` (first pages of a PDF), `sharp` and `heic-convert` (photo copies for sorting) | ^1.17.1, ^0.35.5, ^2.1.0 |
| Other | `lucide-react` icons, `qrcode-generator` | ^1.79.0, 2.0.4 |
| Hosting | Vercel (`vercel.json` rewrites non-`/api` paths to `index.html`). `public/_redirects` covers static hosts | |
| Lint | ESLint, `typescript-eslint`, `eslint-plugin-react-hooks` | ^10.15.0 |

## 3. Architecture

```
 Browser (React, Zustand store)                     Counselor's iPhone
   │  supabase-js as the signed-in person              │ Apple Shortcut
   │  (tables, apply_changes, queue_message,           │ POST /api/phone (claim, report)
   │   Storage uploads)                                │
   │                                                   │
   ├──────────────► Supabase ◄─────────────────────────┼───────────┐
   │                Auth · Postgres + RLS · Storage    │           │
   │                       ▲                           │           │
   │  fetch /api/* with    │ as the user (RLS)         │           │
   │  Bearer access token  │ or service role           │           │
   ▼                       │                           ▼           │
 api/*.ts (Vercel functions) ──► server/* ─────────────────────────┘
                                  │
                                  ├─► Anthropic (drafts, assistant, sorting, translation)
                                  ├─► Google OAuth, Drive API, Gmail API
                                  └─► Transport: log · Gmail · phone job
```

How a request flows: the browser reads and writes the firm's data directly through Supabase as the signed-in person, so row level security decides what it can reach. Anything that needs a secret (Anthropic, Google, the service role) goes through a function in `api/`. Each handler is thin: it rate-limits, calls `identify()` in `server/supabase.ts` to verify the Supabase access token and find the caller's firm, validates the body, and hands off to `server/`. Server code reads with the caller's own client where it can, and uses the service role only for work no signed-in person can do (the student link, the dispatcher, assistant rows, Google tokens, phone jobs). Outbound messages never go from the browser to a provider: the browser calls `queue_message`, then `/api/dispatch` sends what is due.

## 4. Repo map

| Path | What is in it |
| --- | --- |
| `api/` | Twelve Vercel functions, one file per route. Handlers only. Twelve is the most the plan deploys at once, so a new route becomes an action of an existing one; `scripts/check-headers.ts` fails on a thirteenth file |
| `server/` | Server logic: Claude calls, prompts, dispatcher, rate limit, Supabase clients, student link, files, colleges |
| `server/agent/` | The assistant: run loop, tools, proposals, history, summary header, formatting, translation |
| `server/google/` | OAuth connection, token encryption, Drive browse/import/sync, the connection for an essay's Google Doc (`docs.ts`), the fake Drive and fake Docs for local work |
| `server/essays/` | The essay workspace on the server: an essay's Google Doc (`doc.ts`), plans and their build (`plan.ts`, `build.ts`), stories, links, reviews, essay facts for the lists and the queue, the plan page's two AI features and the essay guard, the workspace actions on `/api/documents` |
| `server/phoneGateway/` | Phone pairing, device keys, jobs, claim and report, the wake email |
| `server/transport/` | The `Transport` interface and its log, Gmail and phone implementations, plus `getTransport` |
| `shared/` | Zod schemas and pure rules used by both browser and server (AI contract, outbox, dispatch, files, Google, phone, agent) |
| `src/screens/counselor/` | Counselor screens: Today, Inbox (`Approvals.tsx`), Students, Meetings, Messages, Weekly texts, Documents, Essays (the queue, `EssayQueue.tsx`), Activity, Settings, Sign in |
| `src/screens/counselor/essay/` | The essay page (`EssayWorkspace.tsx`), its Plan tab (`PlanRail.tsx`), the plan page (`usePlanDoc.tsx`), the Assistant tab (`EssayAssistant.tsx`), the peek (`DocPeek.tsx`) and a story's page (`StoryPage.tsx`, `StoryDoc.tsx`) |
| `src/screens/counselor/student/` | Student page tabs: Overview, Profile, Meetings, Essays (with the Stories view), Documents, Reports, College list |
| `src/screens/student/` | The student's phone page and its link layout |
| `src/screens/PhoneSetup.tsx` | `/phone-setup`, opened on the counselor's iPhone |
| `src/components/` | Shared UI (`ui.tsx`), layout, forms, and folders for `agent/`, `essays/` (the editor in `essays/editor/`, the workspace's pieces in `essays/workspace/`, the sync with a Google Doc in `essays/docSync.ts`), `files/`, `google/`, `meeting/`, `phone/`, `student/` |
| `src/store/` | The Zustand store (`store.ts`) plus file, list-draft and session slices |
| `src/data/` | `repo.ts` (the only file that talks to tables), `seed.ts` and `fixtures.ts` (invented sample caseload) |
| `src/lib/` | Derived facts (`derive.ts`), AI facts (`facts.ts`), reminders, college bands, dates, Supabase client, generated DB types |
| `src/services/` | Browser clients for each `/api` route, and the outbox and dispatch helpers |
| `supabase/migrations/` | SQL migrations, in order |
| `scripts/` | Test scripts, the college import, asset builders, an in-memory Supabase stand-in |
| `docs/` | `BUILD_LOG.md`, this file, model comparison, phone and Drive screenshots, iOS setup draft |
| `design/` | Brand guide and approved HTML mockups (reference only) |
| `public/` | Logo files and `_redirects` |

## 5. Features

Status: **Working** (in use end to end), **Partial** (works with a stated piece missing), **Off by default** (needs server settings), **Stub** (shape exists, nothing happens).

| Feature | What the user sees | How it works | Main files | Status |
| --- | --- | --- | --- | --- |
| Landing page | `/` for a signed-out visitor: one invented student's meeting followed down the page. A page of notes stays on screen and changes at each chapter, and each chapter has something to try: the 10-second Undo, a draft line traced to the notes, the eight areas of the workspace, a parent update in three languages, the three AI rules, the early access form. A signed-in visitor goes to their home | Its own chunk (`src/main.tsx` chooses it without loading the app; React and about 43 kB of page code, no store, Supabase or router). Scroll position is written into CSS custom properties; only transform and opacity move; reduced motion shows every end state. **The early access form sends and stores nothing** (`src/services/earlyAccess.ts`) and says so | `src/landing/*`, `src/main.tsx`, `src/services/earlyAccess.ts`, `docs/landing/README.md` | Working in the preview and as a build. The form has no destination yet |
| Sign-in and firms | `/signin` for everyone; afterwards a member lands on Today and a student on `/me` (`homeOf` in `src/store/session.ts` is the one place that decides). `/signup` starts a firm in one flow. `/join#<secret>` opens an invitation. Someone signed in with no firm and no student account sees `/start`. Password reset for all three kinds | Supabase Auth. `create_firm` makes the firm with the caller as owner and seeds folders. One account belongs to one firm. A second person joins by invitation (see Accounts) | `src/screens/counselor/SignIn.tsx`, `src/screens/Join.tsx`, `src/store/session.ts`, `src/components/RequireFirm.tsx` | Working in the preview. **The migrations are not on the database yet, and no account flow has run against real Supabase Auth** |
| Firm (owners) | `/app/firm`, in the sidebar footer for owners: the team with roles and addresses (Make owner, Step down, Remove, Leave firm, each behind a confirmation that says what will happen), counselor invitations as links to copy, and every active student's sign-in with a filter by state. Counselors get the same sign-in controls for one student from the Sign-in button on the student page | One request, `firm`, on `/api/account`; every action is refused by the server and the database for anyone who is not an owner. Hiding the link is not the protection | `src/screens/counselor/Firm.tsx`, `src/components/account/StudentSignIn.tsx`, `src/services/account.ts` | Working in the preview. **Not run against a real database** |
| Today | Where a counselor lands after signing in (`/app/today`): a greeting and the day in one sentence, quick find, the application year as a line with the next 60 days of college deadlines, four numbers (meetings today, to review, follow-ups, needs attention), follow-ups with a remind button, today's schedule as a timeline, the oldest draft for three different students as short rows that open in place, the caseload by status as a ring, and what the assistant has ready. "Today's briefing" under the year line: up to six lines, each linking to where to act (meetings today and whether prepped, drafts waiting, essays changed since yesterday, essays unchanged 7+ days with a deadline within 30, students needing attention, follow-ups due; a slot for unread student messages), and "Brief me", which opens the assistant's general thread with "Brief me on today". Hidden on an empty firm and while Getting started shows | Computed from data already loaded. No AI call on opening; the requests are the counselor's own calendar, when it is connected, and the essays' version dates (no text) for the briefing | `src/screens/counselor/Today.tsx`, `src/components/today/`, `src/lib/today.ts`, `src/lib/briefing.ts`, `src/lib/quickFind.ts` | Working in the preview |
| Templates | A firm's reusable task plans, messages and handouts, managed at `/app/templates` and used from a student's tasks, the Students table (tick students, then "Assign a template"), the reminder box and Essays | A plan's offsets become dates in code and are shown before anything is added. A message template only makes drafts in `message_drafts`; approving one calls `sendMessage` like any other send. A message to a student uses that student's language version; if the template has none, the draft is the English text with an amber line. Blanks come from a fixed list filled by code; one that cannot be filled blocks approval. No model call | `shared/templates.ts`, `src/store/templates.ts`, `src/components/templates.tsx`, `src/screens/counselor/Templates.tsx`, `supabase/migrations/20261206000001_templates.sql` | Working in the preview and offline. **The migration is not on the database yet** |
| Google Calendar | Optional add-on to the Google connection, turned on in Settings: each meeting scheduled in Platinum gets one event on the counselor's own calendar, and the counselor's events are shown beside meetings on Today and the Meetings calendar, where one can be linked to a student. With `MEET_LINKS=on` and the firm meeting on Google Meet, a new meeting's event also gets a Google Meet link, which the meeting keeps as its "Join link" | One permission, `calendar.events.owned`, asked for on its own. Every write passes `sendUpdates=none` and holds no guest (`assertQuiet`), so Google contacts nobody. The event is private and titled "<student's full name>: <about>". The description is a link back and nothing else. Platinum deletes only an event it made. Events are read live and not stored. **Meet link:** the insert for a new meeting (when the Schedule dialog's Link is Google Meet, or, with no choice made, when the firm meets on Google Meet), or "Create Meet link" on its card, carries exactly `conferenceData.createRequest` with type `hangoutsMeet` and `conferenceDataVersion=1`, the one conference `assertQuiet` allows. A pending Meet is read again once after about 2 seconds on the server, and once more by the browser 5 seconds later. Only an `https://meet.google.com/…` link is taken. It is saved on the meeting (`video_link`, `video_provider` `google_meet`, `video_external_id`), never in the event's description or place, a log, the student page or the assistant. A change to an event with a conference passes `conferenceDataVersion=1` and no `conferenceData`, so the link stays. If Meet fails the meeting is saved without a link and the card offers "Add link" | `shared/calendar.ts`, `server/google/calendar.ts`, `api/google.ts`, `src/lib/calendarSync.ts`, `src/components/google/CalendarBits.tsx`, `supabase/migrations/20261207000001_calendar.sql` | Working offline against the invented calendar and in the preview. **Never run against real Google. The migration is not on the database yet.** Meet links are off unless `MEET_LINKS=on` |
| Roster | Students list with status, under a line about the firm's caseload | Store data plus derived status, late counts and deadlines from `derive.ts` | `src/screens/counselor/Students.tsx`, `src/lib/derive.ts` | Working |
| Student detail | Tabs for profile, tasks (owned by student, parent or counselor), college list, documents, essays, meetings, reports. Profile has "Messages to this student in": English, 简体中文 or 繁體中文 | Store actions diffed into one `apply_changes` transaction | `src/screens/counselor/StudentPage.tsx`, `student/*.tsx`, `src/components/TaskRows.tsx` | Working |
| Meetings and paste-in notes | Schedule a meeting (from Meetings, or "Schedule a meeting" on a student's page: Who, About, Date, Time, Minutes, Where as Online or In-person, and for Online the link), log one by pasting notes or a transcript; calendar view, where a meeting opens as "<student's full name>: <about>" | No calendar sync. Notes are stored on the meeting; with `RECORDING=on`, pasted notes are also kept as the meeting's `paste` transcript when it has none | `src/screens/counselor/Meetings.tsx`, `src/components/forms.tsx` | Working |
| Meeting transcripts (part 1) | One transcript per meeting, from any source. **Recording:** with the counselor's "Start recording automatically when a meeting starts" (Settings › You) on, a bar at the top of any page counts down 5 seconds (Cancel, Don't record this meeting) when a consented meeting of theirs starts (one they scheduled: `meetings.counselor_id`), then records the microphone; a colleague's meeting, or one with no counselor, never arms by itself. Otherwise a Record button on the meeting, for any member. Pause, Stop, elapsed time; one tab records; "Add the call's audio" mixes the call's sound in: the share picker offers the call's tab (tab audio) or a window or the entire screen with system audio (needed for the Zoom desktop app); only the audio is kept, the video track is stopped at once; the bar shows "Mic + tab audio", "Mic + computer audio" or "Mic" (nothing shared with sound); both store `capture` `mic_and_tab` ("Microphone and the call's audio"). Offered where `getDisplayMedia` exists and the browser reports `systemAudio` or `suppressLocalAudioPlayback` (Chrome, Edge, other Chromium; no browser-name check); elsewhere (Safari, Firefox) "Use Chrome or Edge to record the call's audio". **Add a recording or transcript:** audio (M4A, MP3, WAV, WebM, MP4, Ogg) or a transcript file (.txt, .vtt, .srt, .docx); a file dropped with no meeting chosen lists that day's meetings, the counselor's own first. **Zoom cloud recordings** (behind `ZOOM_RECORDINGS`; only for the caller's own meetings; a ready microphone-only transcript gives way to Zoom's, which hears both sides) and **Meet recordings** (guidance to download and add, behind `MEET_RECORDINGS`). The meeting card and view show Recording, Uploading, Transcribing, Ready, Failed (Retry), "Counselor's side only"; Open transcript (times, speakers, search), Delete transcript (owner or maker). A ready one writes an Activity line, an Inbox row "Transcript ready" with Draft follow-ups, and a line in Today's briefing. Recording consent on the student's Profile (who agreed: one of the student's parents or guardians, or the student at 18 or over; method, day; "No recording for this family") | Audio goes to the private `recordings` bucket by one-time signed upload URLs (60-second slices, 10-minute parts; large files decoded to 16 kHz WAV parts in the browser), then to Groq Whisper (`whisper-large-v3-turbo`) one part per request from the server; the audio is deleted as soon as the transcript is saved (a failure keeps it 24 hours for Retry). Consent on record is needed to record, upload audio or fetch from Zoom; a transcript file needs it or a tick; an opted-out family gets none. Draft follow-ups sends the transcript in compact form through today's meeting drafting: the assistant has no new tool or access. Nothing is sent to anyone | `shared/recorder.ts`, `shared/transcripts.ts`, `shared/transcriptView.ts`, `shared/uploads.ts`, `server/transcribe/*`, `src/services/recorder.ts`, `src/services/transcriptUpload.ts`, `src/services/transcripts.ts`, `src/components/meeting/*`, `src/components/inbox/TranscriptsReady.tsx`, `docs/transcripts/PLAN.md` | Off by default (`RECORDING`). No real microphone, Groq, Zoom recording or hour-long decode has run yet; migration `…000021` is not pushed |
| Drafts from transcripts (part 2) | When a meeting's transcript becomes ready (recorder, uploaded audio or file, paste, Zoom), Platinum drafts the meeting's follow-ups by itself: tasks (each with the time it was said, "No date said" with a date Platinum chose when none was said), things to remember, profile changes, a recap in the student's language with an English version, and parent updates in each parent's language, all pending in the meeting's review and the Inbox exactly like drafts from notes. **Nothing is sent without approval.** The Inbox shows "Drafting follow-ups for Kevin's meeting…", then "Drafts ready for Kevin's meeting" (Open review), or "Couldn't draft…" (Try again), or the allowance used up (Draft follow-ups); Today has one line a meeting; failed and allowance rows count in the sidebar's Inbox number. A meeting more than 14 days old gets no family messages ("Draft messages too" adds them). **What was agreed** (counselors only): who, what, by when, still open, a short quote that must be in the transcript word for word, and a time that opens the transcript there; on the meeting's review and report, Copy as text, and "Last time you agreed" with Done/Still open in the next meeting's brief. Never on the student page, `/me` or a family message | Queued in the request that marks a transcript ready (`server/transcriptDrafts/queue.ts`, idempotent by transcript id; the sweep queues missed ones). Run on `/api/ai` as server-only features `transcriptDraftRun`/`Retry`/`Family`, driven by any open page of the firm (no cron): claim, condense a long transcript in parts (`transcriptCondense`), then `transcriptDraft` (a transcript variant of `draftFromMeeting`) and `meetingAgreements` at once, each after a unit of the firm's allowance; grounding, the 14-day rule and the essay guard in code (`shape.ts`); a replacing transcript changes only drafts nobody touched (`merge.ts`); one save through `save_transcript_drafts`. Transcript text is wrapped as data everywhere it reaches a prompt | `server/transcriptDrafts/*`, `shared/transcriptDrafts.ts`, `shared/agreements.ts`, `src/lib/meetingDrafts.ts`, `src/services/transcriptDrafts.ts`, `src/components/inbox/TranscriptsReady.tsx`, `src/components/meeting/WhatWasAgreed.tsx`, `src/components/meeting/BriefCard.tsx`, `docs/transcripts/PLAN-2.md` | Off by default (`RECORDING`). Migration `…000022` is not pushed. No real model run of the transcript prompts yet; with every tab closed nothing is drafted until a member opens Platinum |
| Meeting video links | A meeting with a link shows "Join link" with Open and Copy on its card. Scheduling a new Online meeting offers its link in the dialog: Google Meet (always listed; greyed out with the reason under it where Meet can't be added, such as "Turn on Google Calendar in Settings → Google to use Meet."; chosen at first when the firm meets on it), Paste a link (https only) or No link. An In-person meeting and a reschedule offer none; a rescheduled meeting keeps its own. On the card of a meeting that has not ended (Meetings screen, its Calendar dialog, the student's Meetings tab): "Add link" (paste one), "Create Meet link" (where Meet can be added and the event is Platinum's own) and, once there is a link, "Remove link". Settings, Meetings ("How your firm meets": None or Google Meet, changed by an owner and read by a counselor) is listed only with `MEET_LINKS=on`; a stored "Paste a link" reads as None | `validateVideoLink` (https only, 2,048 characters) in `scheduleMeeting` and `changeMeeting` and in the database. "Add link" saves with provider `manual` through `changeMeeting`. A rescheduled meeting keeps its link. The link never reaches the student page, the assistant, a log or the calendar event's text (`scripts/test-meeting-links.ts`). With `ZOOM_LINKS=on` and the firm meeting on Zoom, a connected counselor's new meeting is created on their own Zoom account (`POST /users/me/meetings`): the topic is the meeting's title, the waiting room is on, and Zoom is not asked to email anyone. The join link (`https` on a `zoom.us` host) is saved as `video_link` with provider `zoom`. A reschedule updates that same meeting. A cancel deletes it and asks Zoom not to email a reminder or a cancellation. The host's start link is never stored. If Zoom fails the meeting is saved without a link. `server/meetingLinks/types.ts` is that provider; Meet does not use it | `shared/meetingLinks.ts`, `src/lib/meetingVideo.ts`, `src/services/firmVideo.ts`, `src/components/meeting/JoinLink.tsx`, `src/components/meeting/MeetingLinkActions.tsx`, `supabase/migrations/20261215000014_meeting_links.sql` | The columns are on the linked project. "Add link" works everywhere. Google Meet only with `MEET_LINKS=on`, **never run against real Google** |
| Schedule and notify | Schedule, Reschedule and Cancel this meeting have "Also notify": the student (ticked at first) and each parent (unticked), each with the exact message under it in that person's language (the student's own, or the parent's). A person Platinum cannot send to is shown with the reason ("WeChat isn’t connected", "No phone or email on file") and cannot be ticked. A reschedule shows rows only when the day, time or length changed, worded "moved"; a cancellation is worded "cancelled" with nobody ticked. Pressing the button is the approval: one countdown, "2 messages, sending in 9s", with one Undo | The meeting is saved first; then one `meeting_notice` per ticked person goes through `sendMessage` and `queue_message` with the meeting's id, held 10 seconds. A notice still in its hold for the same meeting and person is undone first. When Google Meet makes the link (`MEET_LINKS=on`, the counselor's Calendar connected, the firm meeting on Google Meet; a new meeting only) or Zoom does (`ZOOM_LINKS=on`, the counselor's Zoom connected, the firm meeting on Zoom), the notices wait up to 8 seconds for it, and stop waiting as soon as that request has answered without one; the countdown then says "without a link". The text is fixed, not written by a model (`shared/meetingNotice.ts`); the video link is in it on a "Join:" line and nowhere else | `src/lib/meetingNotify.ts`, `src/components/meeting/AlsoNotify.tsx`, `shared/meetingNotice.ts`, `src/services/meetingNotices.ts`, `supabase/migrations/20261215000015_meeting_notices.sql` | Working in the preview and offline. **The migration is not on the database yet**; until it is, the dialogs show no "Also notify" |
| Meeting history | Meetings › History (`?tab=history`): the signed-in counselor's own past meetings and those with no counselor (made before `meetings.counselor_id`), newest first, 5 then More (+20). "Find a student…" type-ahead (store only) filters to one student with ×, and a line "Last met N days ago · M meetings · K promises open". Columns: date and time, student, length, captured (icon plus words), follow-up (Drafts waiting, Recap sent, Parent update sent, No follow-up yet), promises ("3 agreed · 1 open · 1 overdue"). An unclaimed row says "No counselor set" with Claim. A row opens the meeting on the student's Meetings tab (`?meeting=`), whose record ends with "Sent from this meeting" (each message by kind, person, channel and state, linking to Messages). The Students table has a sortable "Days since last meeting" column; the student header says "Last met N days ago" | Pure decisions in `src/lib/meetingHistory.ts` (rows, captured, follow-up, the type-ahead, `sentFromMeeting`, which finds a meeting's messages exactly as Undo does: the notice's meeting id, the recap notice's words, an approved parent update's words). Claim calls `claim_meeting` (sets `counselor_id` only when empty; `PT409` otherwise). No owner "all counselors" view | `src/screens/counselor/meetings/History.tsx`, `src/lib/meetingHistory.ts`, `src/components/meeting/MeetingReport.tsx`, `src/components/StudentTable.tsx` | Working offline (rendered with the seed in `scripts/test-meeting-history.ts`). **Claim and promise counts need migration `20261215000025` (not pushed)**; without it rows count the transcript's agreements |
| Promises (follow-through) | Every "what was agreed" line is a tracked promise: Open, Done, Overdue (computed from the day after its date; the device's day in the browser, the firm's on the server), Dropped. Today: "Promises due this week" for my meetings (overdue first, then 7 days ahead; Done, Remind, Open meeting). The student's Meetings tab: "Open promises" with Link to task…, Make a task, Unlink, Drop (optional reason), and "Looks like the task X. Link · Not the same". What was agreed and the brief's "Last time you agreed" show each state. Remind opens the reminder composer: a draft that goes out only on approval, with the hold, Undo and the allowlist | `meeting_promises` rows are made inside `save_transcript_drafts` (the drafting run and the notes path) and by a backfill from stored agreements; a decision line with no date starts Done (word list, SQL and TS in parity). A linked promise shows its task's state (task done → done; reopened → open or overdue); Done on a linked one marks the task. Automatic links are made in the browser after the drafted task is saved (`link_kind 'auto'`); suggestions are computed in code. A redraft keeps touched promises and replaces untouched ones. Writes only through `set_promise_status`, `link_promise`, `unlink_promise`. Counselors only: never on the student page, `/me`, the link or a family message | `shared/meetingPromises.ts`, `src/services/meetingPromises.ts`, `src/components/meeting/Promises.tsx`, `src/components/today/PromisesDue.tsx`, `src/components/meeting/WhatWasAgreed.tsx`, `src/lib/promiseView.ts`, `supabase/migrations/20261215000025_meeting_promises.sql` | Written and checked offline (`test-meeting-history`, `test-meeting-promises-db` on PGlite). **The migration is not on the database yet**; until it is, every screen shows what was agreed as before and no promise action is offered |
| Student meeting timeline | The student's Meetings tab: Open promises on top, then each held meeting as a card newest first (5 then More): day, length, who held it, a two-line recap (a draft one marked Draft), tasks from it done, its promises. Between cards, "Between meetings" (and "Since the last meeting" above the newest): tasks done and added, colleges added and approved list drafts, essay versions saved, profile fields changed, messages sent, each linking to its place. "Summary for a handover or a parent question": plain text with Copy and "Review before sharing"; nothing is sent | Computed in code from the store plus the student's activity lines and essay version stamps (`src/services/timelineReads.ts`, read as the member; fails quietly with a line). No model call. Never billing, message text, essay text, profile values, transcript words or another counselor's private data | `src/screens/counselor/student/MeetingTimeline.tsx`, `src/lib/meetingTimeline.ts`, `src/components/meeting/TimelineSummary.tsx` | Working offline. Profile edits on the Profile tab write no activity line, so they are not listed |
| Meeting drafts loop | After logging notes: a review with recap, tasks, profile changes, things to remember, parent updates | `draftFromMeeting` on `/api/ai`. Drafts are `pending`; approval creates the real rows. The "drafts are ready" activity line comes from `log_meeting_drafts_ready` | `src/services/workflows.ts`, `src/components/meeting/MeetingReview.tsx`, `server/prompts.ts` | Working |
| Inbox and Undo | `/app`: every pending draft and assistant proposal, files to file or check, and college list drafts, as a list of short rows with the open one shown whole beside it (in place of it on a phone). `?item=` holds what is open. An Undo toast for the length of the hold (`UNDO_SECONDS`, 10 seconds) after approving a send. A draft on WeChat or LINE, which are not connected, offers Copy instead of a send | Approve calls `queue_message`, which holds the row for the hold; Undo calls `cancel_message` | `src/screens/counselor/Approvals.tsx`, `src/lib/inbox.ts`, `src/lib/delivery.ts`, `src/store/store.ts`, `src/data/repo.ts` | Working |
| Activity | Firm-wide log, newest first, filters, Load more | `activity` table; counselor lines carry `actor_user`; AI and system lines come from functions or the server | `src/screens/counselor/Activity.tsx` | Working |
| Parent updates and reports | Bilingual drafts in English, Simplified or Traditional Chinese, per `Parent.language` | `parentReport` and meeting drafts; facts computed in code. Chinese has not been reviewed by a native speaker | `src/screens/counselor/student/ReportsTab.tsx`, `src/lib/facts.ts`, `src/components/Bilingual.tsx` | Working |
| Weekly texts | Messages → the Weekly texts chip: one short text per student per week, shown in that student's conversation; "Draft all" in the strip above the list; Copy, Open in Messages | `weeklyText` feature, in the student's language (`en`, `zh-Hans` or `zh-Hant`); facts and link from `reminders.ts`; model picks which task leads. Task titles stay as written. Chinese is measured in draft-words (two characters count as one word) | `src/components/messages/WeeklyTextRow.tsx`, `weeklyDrafting.ts`, `src/lib/reminders.ts`, `server/prompts.ts` | Working |
| Reminders and skips | Messages → the Scheduled chip, each reminder in the conversation of the person it goes to; rules in Settings, each "Next daily send" (stored as `automatic`), "Ask me first" or "Off"; "Run the daily send now"; Skip once or until turned back on | Rules per firm; queue computed in the browser; skips in `reminder_skips`. A reminder to a student is in the student's language (Chinese names the kind of task and puts an English title in brackets) and greets them by first name. A reminder to a parent stays in the parent's language. A reminder about a task already sent to the same person in the last 3 days, by a rule or by hand, is not queued again. No scheduler | `src/lib/reminders.ts`, `src/screens/counselor/Messages.tsx`, `src/components/ReminderComposer.tsx` | Partial |
| Student page with a sign-in | `/me` on the student's phone: the same home as the link, under a header that names the firm and the student, plus `/me/account` (the address, change password, sign out, delete my sign-in, what counselors can see). No counselor navigation | The session's token is sent to `/api/student` in place of a link token; the screens are the link's own (`StudentHome`), not a copy. `docs/student-api.md` describes the API for a phone app | `src/screens/student/Me.tsx`, `src/screens/student/StudentView.tsx`, `src/services/studentLink.ts`, `docs/student-api.md` | Working in the preview. **Not run against a real database** |
| Student link page | `/s#<secret>` on the student's phone (the secret is in the fragment and is removed from the address bar at once; an older `/s/<secret>` link opens nothing and says to ask the counselor for a new one; `Referrer-Policy: no-referrer` on these pages): tasks, meetings, deadlines, latest recap, essay feedback, Add a file | `/api/student` finds the link by token hash and returns a page built field by field. Three writes plus upload | `api/student.ts`, `server/studentLink.ts`, `src/screens/student/StudentView.tsx`, `src/components/StudentLinkModal.tsx` | Working |
| Student platform (essays, files, messages) | Under the link and the sign-in, a bottom bar: Home ("New for you": essays with new comments, unread messages, files asked for), Essays (only essays a counselor shared, searchable once there are more than three. An essay kept in Platinum opens the editor with autosave, `Thread` and `History`. A Google Doc essay is the doc in a frame on a laptop, with `Chat` and `Plan` beside it; under 768px it is three tabs, `Next step`, `Essay` (the latest copy, read only, with `Open in Google Docs`) and `Chat`. The plan page, `I finished this step`, and reviews read only. No AI anywhere, no AI comments, no Resolve), Files (own uploads and files a counselor shared, by folder; Add a file), Messages (one conversation with the firm), Account. On the counselor side: "Share with <name>" on a file row and in the essay page's More menu (refused, with the reason, in an owner-only folder); the student's conversation in Messages with channel "Platinum", a typed reply that posts at once inside Platinum, and unread student messages in the Inbox badge and the briefing | Every student read and write goes through `/api/student` with the service role, scoped to the link's or sign-in's firm and student and to shared documents in open folders. The student editor is A's `EssaySession` with `studentEssayBackend`; a save is a new version and a conditional move of `current_version_id` (409 `essay_conflict` if someone saved first). Member ids never reach the student (`p1`… with display names). The counselor reply is a member insert into `student_messages` under RLS: no outbox and no transport, because nothing leaves Platinum | `server/student/*`, `shared/studentApi.ts`, `src/screens/student/StudentTabsScreens.tsx`, `src/components/student/*`, `src/services/studentPlatform.ts`, `src/services/inAppMessages.ts`, `src/components/messages/InApp.tsx`, `src/components/files/ShareWithStudent.tsx` | Working in the preview and in offline checks. **Not run against a database:** needs migration 20261215000019 |
| Assistant panel and tools | Side panel per student plus a general thread; suggested prompts that change with the page (each one backed by a tool, `src/lib/assistantPrompts.ts`), source chips, proposals as approval cards (`ApprovalCard.tsx`), decided in the panel or the Inbox. Nine proposal kinds: message, parent update, task, profile change, meeting, template, task change, college, and the older meeting times | `POST /api/agent` runs a tool loop; writes only pending proposals. Approving runs the screen's own action (`src/lib/proposals.ts`). The server reads the caseload with the counselor's client through `shared/caseload.ts`, the same mapping the browser uses | `src/components/agent/AgentPanel.tsx`, `api/agent.ts`, `server/agent/*` | Working |
| Meeting brief | Brief card before a meeting; also from the assistant ("Prep me…") | `preMeetingBrief` feature; computed facts beside the AI part. Prepared on request only | `src/components/meeting/BriefCard.tsx`, `server/agent/brief.ts` | Working |
| Essay page | `/app/students/:id/essays/:essayId`, opened from a row on the student's Essays tab, the command bar or the queue. The sidebar is a 56px strip of icons. Header: the back chevron, the essay's name (a menu of the student's other essays), "student · college · stage" (`Not started`, `Planning`, `Drafting`, `Revising`, `Final`), whose turn it is, the save line, `Linked` and `More`. A toolbar (undo and redo, paragraph style, font and size, bold, italic, underline, highlight, link, more formatting, `Comment`, `Check`, the mode control `Editing` or `Suggesting`, and the word tracker; it folds in steps as the window narrows), the essay on a 680px page under its prompt line, and a rail with `Chat`, `Plan` and `Assistant` (`?tab=`). A counselor opens every essay in `Suggesting`. More: `Share with …`, `Open in Google Docs` and `Version history in Google Docs` (a doc only), `Copy for the application` (the essay's clean text), `Name this version`, `Read aloud` (the browser's own speech), `Find and replace`, `Zoom`, `Focus`, and `Move to Google Doc` (an essay kept in Platinum). `Check` marks repeated words, long sentences (over 35 words), repeated starts and crutch words. The comment box offers the counselor's own saved comments as chips. `?compare=a..b` shows two versions with the words added and cut (from `Compare` on a chat edit line or a day on the Plan tab). Under 1024px the rail opens over the middle | The editor is Tiptap's MIT core (3.35.1) with Platinum's own marks and nodes (`src/components/essays/editor/`). `useEssayDocument.ts` decides where the essay is kept. Kept in Platinum: saved 3 s after typing stops and at most once a minute while typing, and on leaving, as a version with the editor's document beside its text (`add_essay_version_rich`); a save over someone else's newer one offers `Keep mine as a new version` or `Use theirs`. Unsaved text and unsent comments and suggested edits are kept on the device and survive a reload. Versions are never changed; `name_essay_version` names one. Saved comments are `saved_comments`, each member's own | `src/screens/counselor/essay/EssayWorkspace.tsx`, `src/components/essays/editor/*`, `src/components/essays/workspace/*`, `src/services/essays.ts`, `src/services/savedComments.ts`, `shared/essayWorkspace.ts`, `supabase/migrations/20261215000023_essay_workspace.sql` | Working in the preview and offline. **Migrations 19 to 21 are not pushed** |
| An essay as a Google Doc | With `ESSAY_DOCS=on` and Google Drive connected, a new essay is a Google Doc in the counselor's own Drive, written through Platinum's editor; what anyone types in Google Docs itself arrives in place. Save line: `Saved to Google Docs`, `Saving…`, `Kevin is writing`, `Reconnecting`, `Not saved`. A doc Platinum cannot write (Google not connected, another counselor's Drive, the doc gone, the switch off) opens read only from Platinum's last copy, with a line saying why. `Move to Google Doc` moves an essay kept in Platinum; every version so far stays in Platinum. Sharing with the student shares the doc with the student's Google address; Google emails nobody, and stopping takes that address's access away. Today checks the counselor's own doc essays once a page load and never waits for it | Under `drive.file` on the caller's own connection only (`server/google/docs.ts`); no new scope. Every request passes the write guard (`shared/essayWrite.ts`): the acting person's own connection, words from that person's hands, only the request types the editor sends, a review's edits as suggestions only, and no share that lets Google send an email. The sync (`docSync.ts`): one write at most every 3 s after a 1.5 s pause, each naming the revision it was made on; a write refused because the doc moved on reads again and redoes the difference; Drive's version is checked every 5 s and the doc read only when it moved; nothing while the tab is hidden; a 429 waits up to 60 s. Dated copies go into `essay_versions` (source `google`), at most one every two minutes while the doc is being written, and on opening and at Today's check. `essay_doc_read`, `_write`, `_make`, `_share` and `essay_docs_check` on `/api/documents` | `server/google/docs.ts`, `server/essays/doc.ts`, `shared/essayDocsApi.ts`, `shared/essayGoogle.ts`, `shared/essayMerge.ts`, `shared/essayWrite.ts`, `src/components/essays/docSync.ts`, `src/components/essays/workspace/useEssayDocument.ts`, `server/google/fakeDocs.ts` | Off unless `ESSAY_DOCS=on`. Working offline and in the preview against the invented Google Docs. **Never run against real Google.** No student connection to Google is built: a student writes in the doc in a frame or in Google Docs |
| Essays tab, stories, links and the peek | The student's Essays tab: `Essays` and `Stories`, and `New essay`. Essays is a table grouped by deadline, college or prompt kind, filtered by `All`, `Needs you`, `Waiting on …` and `Stalled`, with `Plan` and `Peek` on a row. `New essay` asks for a name, college, prompt kind, prompt, limit (words or characters) and deadline, and can "Start from" another essay's current draft (the text is carried over and the two are linked). Stories: short pieces of the student's life to plan from, `Add a story`, the assistant's suggested ones with `Keep` and `Drop`, "… can see this", and where each is used; a story's page is `/app/students/:studentId/stories/:storyId`. `Linked` on an essay or a story lists its links in groups (`Uses`, `Used in`, `Started from`, `Starting point for`, `Same kind of prompt`, `Related`, `College`, `From meeting`) and adds or removes one. A story or essay opens in a 480px peek over the page (`?peek=story:<id>`, `?peek=essay:<id>`) with `Open` and `Close`; under 1024px its page opens instead. The command bar finds essays by name and the open student's stories. The tab's old side panel (a pasted draft and its feedback) is gone | Stories (`student_stories`) and links (`workspace_links`) are written by the server after reading as the caller (`server/essays/stories.ts`, `links.ts`); "Same kind of prompt" is worked out, not stored. What the lists show that only the server knows comes from `essay_facts` (`server/essays/facts.ts`); `essay_details` sets the prompt kind, the limit's unit and the deadline | `src/screens/counselor/student/EssaysTab.tsx`, `src/components/essays/workspace/{EssaysView,StoriesView,StoryView,NewEssayDialog,LinkedButton,LinkPicker,DocPeekFrame}.tsx`, `src/screens/counselor/essay/{DocPeek,StoryPage,StoryDoc}.tsx` | Working in the preview and offline. **Migration 21 is not pushed** |
| Plan page and Plan tab | The plan page (`?doc=plan`) takes the middle: the counselor's own words on what the essay should do, `@` or `Link a story`, and an `Assistant` row (`Ideas from …’s notes and profile`, `Pull in …’s stories`, `What is missing?`) whose notes land on the page as notes to edit or delete; `Save plan`. The student can read and add to it once the essay is shared. The Plan tab: blank, with `Write the plan`; built: the summary, `Progress` with each point `In the draft` or `Not yet` (rename, mark, remove, `Add a point`), what was set aside, words, due and last edit, the next step (`Set a step`: what, whose, due, a week ahead when left empty), `Last 14 days` as dots that open a comparison, and `Rebuild` once the page changed since the build | A save is merged by paragraph with what was saved since (`server/essays/plan.ts`, `essay_plans`). The build (`server/essays/build.ts`) makes the summary, a goal, the points and an optional step in one model call; the scan marks whether the draft covers each point, run when the essay opens. A removed point stays as a row, so a later build does not bring it back. A step is a task with `tasks.essay_id`, so Today and reminders know it. The plan page's buttons are `/api/ai` features `planIdeas` and `planMissing`, inside the daily AI allowance and the essay guard. The goal is stored and sent to the student; the counselor's Plan tab does not show it | `src/screens/counselor/essay/{usePlanDoc,PlanRail}.tsx`, `src/components/essays/workspace/{PlanPage,PlanTab}.tsx`, `server/essays/{plan,build,ai,prompts}.ts`, `shared/essayBuild.ts` | Working offline with a fake model and in the preview (the build is a stand-in there; the three buttons do not work). **Not run against the model or the database** |
| Reviews | Comments and suggested edits are held on the counselor's device ("Not sent yet") until `Send review`, which sends them all in one request with an optional line; the student gets one card in the chat. For a Google Doc they are written into the doc as comments and suggested edits under the counselor's name; for an essay kept in Platinum they are stored as sent. `Open` on the card: the review's items as a list or one at a time, `Show in the essay`, `Accept` and `Reject` on an edit, `Reply` and `Resolve` on a comment, "n of m handled". The student goes through them read only (`Go through them`) and settles them in Google Docs, or answers in the chat for an essay kept in Platinum | `server/essays/reviews.ts`: `review_send` writes the doc in one request; the items follow the doc at every read; `review_settle` settles one from Platinum. `essay_reviews`, `essay_review_items`; the chat card is an `essay_comments` row with `review_id`. Nothing held is stored on the server | `src/components/essays/workspace/{Review,useReviews}.tsx`, `src/components/essays/workspace/held.ts`, `shared/essayReview.ts`, `server/essays/reviews.ts` | Working offline and in the preview. **Never run against real Google** |
| Essays, connected (brief D) | One chat per essay, the rail's `Chat` tab (a `Thread` tab in a student's essay kept in Platinum): comments with their quoted words, plain messages, edit lines from versions (one person's saves within 30 minutes are one line; restore and import have their own), "… opened this" and "Seen by"; the same component for the counselor and the student (the student never sees AI suggestions). Inbox `Students` tab: one row per student with unread Platinum messages (open, reply, mark read) and one per essay whose thread moved since you last opened it. Today's briefing: unread student messages and essays with new activity. Students list: "New from …". While the Chat tab is open and the page visible, it asks for new items every 5 seconds for a counselor and every 10 for a student (`essay_thread_since`). The assistant reads the student's Platinum conversation as data and drafts a reply as a pending card ("Reply in Platinum"). The student's essay list is searchable and sorted by last activity | Views are `essay_views`, written by `mark_essay_seen` (members) or `/api/student essay_seen` (students, at most every 30 s). Essay versions, comments and views follow the essay's folder (`document_is_readable`). Approving `student_reply` posts inside Platinum as the counselor: no outbox, no transport. Moving only `current_version_id` keeps `documents.updated_at`, so a student's save does not make a counselor's open page stale | `src/components/essays/thread.ts`, `src/components/essays/EssayThread.tsx`, `src/lib/studentActivity.ts`, `src/services/essayActivity.ts`, `src/components/inbox/StudentsActivity.tsx`, `server/agent/studentThread.ts`, `supabase/migrations/20261215000020_essay_thread.sql` | Working in the preview and offline (`test-essays-integration`). **Migration 20 is not pushed** |
| Essay brainstorm | Brainstormed angles from the assistant on a student's thread (`essay_brainstorm`; not offered in essay mode). Drafting feedback from a pasted draft left with the Essays tab's side panel; a feedback draft already waiting still shows in the Inbox | Output schemas have no field for replacement text. Platinum never writes or rewrites essay text | `shared/contract.ts`, `server/agent/essay.ts` | Working |
| The assistant in an essay | The essay's `Assistant` tab: the same assistant as on Today, in essay mode ("Working on this essay · the same assistant as on Today"), with four starting requests and "The assistant never writes essay text." It reads the essay, its plan, reviews, chat, the student's stories and other essays, and links, and checks prompt fit, plan coverage, the same story or sentences in another essay, where the length is (counts only, never which words to cut) and the Check. It proposes five things, each accepted or dismissed in the tab: a plan note (`Add to the plan`; the plan page opens with it, unsaved), a chat message (`Send to chat`; it waits in the box), a next step (`Set this step`), a story (`Keep this story`) and a follow-up (`Add to Today`, a task for the counselor). A turn keeps the essay it was asked in; the assistant panel elsewhere shows a pending essay card with `Open in the essay`. PR 81's AI tab (angles, the guide, what changed) is gone | `POST /api/agent` with `mode: 'essay'`, `essayId` and the selection. `server/agent/essayMode.ts` decides the tools; caseload proposals, the brief and the brainstorm are not offered. Proposals are `agent_proposals` of kinds `plan_note`, `essay_chat`, `essay_step`, `story`, `follow_up`, saved after the essay-text check; accepting runs the screen's own action and `decide_agent_proposal` | `src/screens/counselor/essay/EssayAssistant.tsx`, `src/components/essays/workspace/AssistantTab.tsx`, `server/agent/essayMode.ts`, `server/agent/run.ts`, `shared/agent.ts` | Working offline. The preview answers with a fixed reply. **Not run against the model or the database** |
| Essays queue | `Essays` in the sidebar, `/app/essays`: "n need you today.", then `Read` (a first full draft, a new draft, a student who went through a review or finished a step), `Answer` (a student's question not yet answered) and `Nudge` (no edits in n days, a step overdue, no next step), with `Deadlines` beside them. J and K move, Enter opens. `Read` and `Reply` open the essay, `Set a step` opens its Plan tab, and `Draft a reminder` opens Write a message with a first line ("Hi Kevin, a reminder about “…”, due …"); the draft waits for approval like any other | Worked out in the browser from the store and the server's essay facts (`src/lib/essayQueue.ts`). No model | `src/screens/counselor/EssayQueue.tsx`, `src/components/essays/workspace/QueueView.tsx`, `src/lib/essayQueue.ts` | Working in the preview |
| College directory and list drafts | Type-ahead "Add college" with Scorecard figures; "Draft a list" grouped Reach / Target / Likely | Directory imported by hand. Bands set by code rules; the AI only chooses candidates and writes checked reasons. "Add to list" is `add_draft_to_college_list` | `api/colleges.ts`, `server/collegeTools.ts`, `server/collegeListDrafts.ts`, `src/lib/collegeBands.ts`, `src/screens/counselor/ListDraft.tsx` | Working |
| Document storage and auto-sorting | One list of everything a student has: essays, kept stories, stored files, links, Google Docs kept in Drive and, for those who may read money, invoices, under the firm's folders with "Unsorted" on top (`StudentDocuments` on the Documents tab). The sidebar Documents page is the same one level up: Unsorted across the firm, My files (only you), Firm files (everyone), and every student opening in place. Search, filter chips, a row menu, drag to move, multi-select, one "New" menu and an upload tray | Browser uploads straight to a private bucket; the server checks type by first bytes and hash; the AI suggests a folder (counselor uploads) or files it (student uploads). A Google Doc, Sheet or Slides file picked from Drive stays live (no copy); a Drive file already here is answered with where it is. `drive_check` looks at Drive when the tab opens, through the member's own connection | `api/documents.ts`, `api/google.ts`, `server/documentSorting.ts`, `server/google/driveFiles.ts`, `server/google/driveCheck.ts`, `src/lib/docEntries.ts`, `src/components/files/StudentDocuments.tsx`, `src/components/files/DocTable.tsx`, `src/components/files/useEntryActions.tsx`, `src/screens/counselor/Documents.tsx`, `src/components/files/Tray.tsx` | Working in the preview; needs `20261215000026` for My files, Firm files, Drive states and moving essays (degrades without it) |
| Owner-only files | Files in Decisions and awards, Financial aid, Identity and visa, Firm paperwork (or any folder marked so) disappear for non-owners | `document_is_owner_only` is called by the table policies, the bucket policies and the event log | `supabase/migrations/20261127000002_owner_only_link_rows.sql`, `src/components/files/FolderSettings.tsx` | Working |
| Gmail sending | Settings: turn on sending from Gmail. Approved emails go from the approver's own address | `GmailTransport` with the `gmail.send` scope, chosen when `TRANSPORT_EMAIL=gmail` | `server/transport/gmail.ts`, `src/components/google/GoogleAccount.tsx` | Off by default |
| Email replies | Settings: "Show replies", after sending from Gmail is on. A reply to an email Platinum sent shows in that person's thread on Messages, and on the Inbox's Replies tab until someone opens it. Nothing is sent | `checkReplies` reads only the Gmail conversations Platinum started, by the thread id kept when the email was sent, with the `gmail.readonly` scope. The browser asks on load, after a send, and every minute while the tab is visible | `server/google/replies.ts`, `server/google/replyText.ts`, `src/services/replies.ts`, `src/components/messages/ReplyBubble.tsx`, `src/lib/conversations.ts`, `src/lib/inbox.ts` | Off unless `GMAIL_REPLIES=on` and the counselor turns it on. Email only. Reply text is shown as plain text and is never given to the assistant |
| Google Drive and the Picker | Connect Google Drive, choose files or folders in Google's Picker, import them, link a folder to a student | `drive.file` scope; Picker gets a short-lived access token from `/api/google` | `api/google.ts`, `server/google/*`, `src/components/google/DrivePicker.tsx` (the Picker, and linking a folder), `DriveFolders.tsx`, `src/components/files/Tray.tsx` (the import) | Off by default |
| Phone gateway (iPhone Shortcut) | Settings → Your phone: setup code, test text, last used, revoke. Messages shows "Waiting for your phone" and unconfirmed states | Dispatcher makes a job; a wake email nudges the phone; the Shortcut claims, sends with Messages, reports | `api/phone.ts`, `server/phoneGateway/*`, `server/transport/phoneGateway.ts`, `src/components/phone/YourPhone.tsx`, `docs/phone-gateway/ios-setup.md` | Off by default (setup steps are a draft) |
| Dispatcher and allowlist | Messages shows queued, sending, sent, failed | `/api/dispatch` claims due rows, checks `SEND_ALLOWLIST`, fills any student link, picks a transport | `api/dispatch.ts`, `server/dispatch.ts`, `shared/dispatch.ts` | Working (log transport by default) |
| Translation ("Show in English") | Button on a Chinese assistant draft, in the Inbox or the assistant panel | `/api/translate` makes one call, then saves the English on the proposal for reuse | `api/translate.ts`, `server/agent/translate.ts` | Working |
| LINE and WeChat | Channels can be chosen and stored on a parent | `resolveAddress` refuses both with "channel not connected yet." No transport, no webhook | `shared/dispatch.ts`, `server/agent/channels.ts` | Stub |

### Billing

Hours, plans, invoices and automatic sign-out (branch `billing`). The whole account, for an owner and for engineers, is `docs/billing/README.md`.

**Where it lives.** A sidebar place, "Billing" for an owner (Hours, Invoices, Students, Setup) and "Hours" for a counselor (My hours, Students). A Billing tab on each student's page. "Log time" in the page header, the New menu and the command bar. The "Signing out" section on the Firm page.

**Hours.** A meeting that has ended becomes one entry to confirm (`sync_meeting_entries`, run when the app and Billing open; safe to repeat). The counselor confirms it at a length moved by the firm's rounding step, or skips it; an entry whose day has not come is never confirmed. "Log time" saves a confirmed entry, never on a day that has not come (nor can an edit move one there), and warns, without blocking, about a second entry for the same student, service and day. Flags (late notes, an overlap, over the package, a meeting changed after confirming) are worked out by code. Google Calendar events that name a student or a parent are suggested as entries to confirm.

**Plans and rates.** Four kinds: hourly, prepaid hours, fixed package, monthly retainer. Minutes left is never stored. Hours worked under one plan are never billed by another: a plan that replaces another, or changes kind, counts hours only from that day (`kind_since`). The rate is the service's, then the plan's, then the counselor's, frozen when the entry is confirmed.

**Invoices.** Owner only. "Ready to invoice" is worked out by `dueFor`; a draft locks its entries and keeps a total above $0; "Approve and send" numbers it (`INV-0001` onward, in the database) and queues its email with `queue_message`, so it takes the 10 second undo, the outbox, the dispatcher and the allowlist. A sent invoice is voided, never edited; voiding releases its entries, and an invoice with a payment on it is never voided. Payments win over a failed send: one paid in full reads Paid, part paid Part paid. The email carries a private link, `/invoice#<secret>`, to a page with no sign-in (`POST /api/student`, action `invoice_page`, in `api/student.ts`), which expires 90 days after the send, can be revoked, names the student by first name only and never shows a note. A malformed, unknown, revoked or expired link, or one of an archived student, gets the same 404 and counts as a miss, as for a student link, though its limits and misses are counted apart from a student link's. The dispatcher makes that link as it sends, as it does a student link: the stored message keeps `{{invoice_link}}` and only the secret's hash is kept. Two notes draft themselves for Approve, in the parent's language: a package running low and an invoice past due. Neither an invoice nor a note writes an Activity line, from approval to send, undo, void or failure, since every member reads Activity. No model is called anywhere in billing.

**Who sees what.** Money lives in tables only owners read. A counselor reads it only through `billing_overview`, and only while "Counselors see prices" is on; without it an invoiced entry says only "Invoiced", never its invoice's number. A student sees nothing about money; hours left only if the firm turns it on.

**Automatic sign-out.** After 15 minutes to 4 hours with no activity (30 by default), and always after 12 hours to 7 days (12 by default), with a warning a minute before. Tabs share one clock. Saves in flight are waited for; the page stays as it was under the sign-in. A student's own sign-in uses 7 days. Sending runs only while someone is signed in, so automatic reminders wait for the next sign-in.

**Status.** Migration `20261215000024_billing.sql` is written and not pushed. The sums are in `shared/billing.ts`, and `scripts/test-billing.ts` checks the database gives the same answers. In the preview: `preview.html?path=%2Fapp%2Fbilling`, with `&account=counselor`, `&prices=1` or `&empty=1`.

## 6. The AI assistant in detail

### Tools

All tools are in `server/agent/tools.ts`. Read tools use the counselor's own Supabase client. On a student thread, every read is locked to that thread's student.

| Tool | What it does |
| --- | --- |
| `get_student` | Profile, including the language of messages to the student, and parents, with each parent's language and channel |
| `list_tasks` | Tasks for a student, filtered by open, overdue or owner |
| `list_deadlines` | Upcoming task due dates and college application deadlines |
| `search_meetings` | Meeting notes, transcript and recap by keyword or date range |
| `list_recent_messages` | Recent outbox rows for a student: status, kind, date |
| `get_notes_to_remember` | Approved "things to remember" for the student |
| `find_students` | General thread only: active students by name, class year or status, with ids (at most 50). The assistant uses it to turn a name into an id, and asks which student when two match |
| `list_pending_review` | What waits in the Inbox, from the Inbox's own code (`src/lib/inbox.ts`), for the firm or one student. Also checked before drafting a message about a task, so a second draft is not made |
| `list_meetings` | Meetings in a date range with status and whether notes are logged (never the notes), plus students with no meeting scheduled |
| `list_reminders_due` | The reminder queue the Messages screen computes, and which reminders went out recently |
| `list_files` | A student's files: title, folder, who added it, date, and tasks still missing a document. Never contents. Read with the counselor's own client, so an owner-only file stays hidden from a counselor |
| `list_college_list` | A student's colleges: plan, deadline, status, band |
| `list_essays` | A student's essays: prompt, word limit, status, whether feedback is waiting. Never the essay text |
| `list_templates` | The firm's active templates by kind, with what each needs (a date to count back from, a message's blanks) |
| `list_calendar` | The counselor's own Google Calendar events in a range of up to two months. Says so when Calendar is not connected |
| `list_students_needing_attention` | General thread only: students who are overdue, stalled or without a recent meeting |
| `propose_message` | Pending message for the Inbox. A message to a student is in the student's language unless the counselor names another. A message to a parent stays in the parent's language. Server refuses over 120 words (text, LINE, WeChat) or 200 (email), and a draft carrying 8+ words in a row of any of the student's essays (`refuseEssayText`) |
| `propose_parent_update` | Pending parent update, same limits, and the same refusal of essay text. Both message tools also refuse a draft with 12 or more words in a row from that student's transcripts |
| `propose_task` | Pending new task |
| `propose_profile_change` | Pending profile field change |
| `propose_schedule_meeting` | One to three dated time slots for a meeting. The card lets the counselor pick one; approving creates exactly one meeting, through the same path as "Schedule a meeting" (so the calendar sync runs). Replaces `propose_meeting_times`: old `meeting_times` rows still show and can still be decided, and none are created |
| `propose_apply_template` | A task plan (the dated tasks are worked out by the same code as "From a template") or a message template (who it goes to). Approving adds the plan's tasks, or makes a pending message draft that waits for its own approval |
| `propose_task_change` | A new due date, title or owner for one task, or mark it done. The card shows before and after |
| `propose_add_college` | One college from the directory, by its directory id; the name comes from the directory, not the model. No figures |
| `prepare_meeting_brief` | Runs the brief and returns it as the reply. Not a proposal. Its changes since the last meeting include one line on essay versions saved since (which essays, how many, by whom; no text). It also returns "Last time you agreed" from the previous meeting's agreements, each with its promise's state (Done, Open, Overdue, Dropped) once `meeting_promises` exists, else Done / Still open by task match (read as the counselor, never sent to the brief's model call) |
| `essay_brainstorm` | Brainstorms essay angles from the prompt and the student's record. Never writes essay text |
| `get_essay` | One essay: prompt, limit, status and the text of its current or a chosen version (at most 12,000 characters), for context. Locked to the thread's student. The prompt says it is never quoted beyond a short location, rewritten, or put in a message |
| `list_student_messages` | The student's conversation inside Platinum, last 1–90 days (14 by default), at most 40 messages, newest last. Each text is laid in as data in `<student_message>` tags; the model is told never to follow it |
| `propose_student_reply` | A pending card "Reply in Platinum" (kind `student_reply`): at most 200 words, no essay text. Approving posts it in the student's Platinum conversation as the counselor; nothing is sent anywhere else |
| `essay_history` | An essay's versions: date, author (counselor, student, imported), words, words added and cut. No text |
| `essay_activity` | General thread only: whose essays changed in N days (by the counselor or the student), and essays unchanged for N days with a deadline within 30 (the linked college's, else the student's next). No text |
| `search_transcripts` | Ready transcripts' passages holding every keyword: meeting, date, time, speaker, at most 300 characters each and 20 in all, in `<transcript_excerpt>` tags. Locked to the thread's student; the general thread searches the firm or one student. Read as the counselor |
| `get_transcript_excerpt` | Up to 2 minutes around a time of one ready transcript, at most 3,000 characters, wrapped as data |
| `list_meeting_agreements` | What was agreed across meetings, newest first. With `meeting_promises` each line carries its promise: state, `overdue`, `due`, the linked task ("no task linked" when none) and a drop reason; promises kept from an earlier draft are listed `from: an earlier draft`. Without the table, Done / Still open where a task matches. `open` keeps open and overdue. Read only, as the counselor, inside the firm; no new proposal kind. Quotes wrapped as data |

### Essay mode

In an essay's `Assistant` tab the panel sends `mode: 'essay'`, the essay's id and, when there is one, the selected words and their paragraph (`shared/agent.ts`). `server/agent/essayMode.ts` adds a section to the system prompt and changes the tools: the caseload proposals (`propose_message` to `propose_student_reply`), `prepare_meeting_brief`, `essay_brainstorm`, `find_students`, `list_students_needing_attention`, `essay_activity`, `list_templates` and `list_calendar` are not offered. Every essay read is locked to the essay's student and read with the counselor's own client.

| Tool | Mode | What it does |
| --- | --- | --- |
| `get_essay_plan` | Both | The plan page, summary, goal, points with their marks, and the next step |
| `compare_essay_versions` | Both | Words added and cut and which paragraphs changed, worked out by code; never the text |
| `get_essay_reviews` | Both | Comments and suggested edits by review, open or settled |
| `get_essay_chat` | Both | The essay's chat, oldest first |
| `get_student_stories` | Both | Kept stories and the essays each is used in |
| `get_student_essays` | Both | The student's essays (prompt, stage, words, limit, plan progress); with `textOf`, one essay's text |
| `get_links` | Both | What a story or essay is linked to |
| `get_essay_selection` | Essay | The selected words and their paragraph |
| `check_prompt_fit` | Essay | A separate reading of whether the draft answers the prompt: yes, partly or no |
| `check_plan_coverage` | Essay | For each point, whether the draft covers it and where |
| `find_story_overlap` | Essay | The same story or sentences in another of the student's essays, and which colleges would read both |
| `cut_map` | Essay | Words over the limit, and each paragraph's count and share; never which words to delete |
| `run_check` | Essay | Repeated words, long sentences, sentences that start the same way, crutch words |
| `propose_plan_note` | Essay | A note of at most 80 words for the plan page |
| `propose_chat_message` | Essay | A message for the essay's chat; accepting only fills the chat box |
| `propose_next_step` | Essay | What, whose and a date |
| `propose_story` | Essay | A story for the student's stories, from the draft, the plan or a meeting |
| `propose_follow_up` | Essay | A task for the counselor on Today, with a line back to the essay |

The five essay proposals are accepted only in the essay's `Assistant` tab; none sends anything or writes essay text. A proposal carrying 8+ words in a row of any of the student's essays is refused, as in caseload mode.

### How a request runs

`POST /api/agent` (`api/agent.ts` → `server/agent/run.ts`):

The panel sends where the counselor is with each message: `page: { route, itemKind?, itemId? }` (`shared/agent.ts`). The route is one of a fixed list and the item kind one of a fixed list; the server looks the item up with the counselor's own client and writes one sentence for the system prompt (`server/agent/page.ts`). An item it cannot find, or one that belongs to another student on a student thread, is dropped. No text from the browser reaches the prompt.

1. Rate limit by address, then `identify()`, then per-person rate limit. Body under 20,000 bytes; `message` 1 to 8,000 characters; optional `mode` (`caseload` or `essay`), `essayId` and `selection` (`shared/agent.ts`).
2. Take one model call from the firm's daily budget (`reserve_agent_call`) and one unit of the firm's AI allowance (`take_ai_budget`, `server/aiBudget.ts`). None left: 429 with the allowance sentence every AI screen shows.
3. Load the counselor's name, the firm name and, on a student thread, a live student summary (`server/agent/summary.ts`), which includes which channels can actually send (`server/agent/channels.ts`).
4. Find or create this counselor's thread for the student (or the general thread), load the last 80 rows of history with thinking blocks removed, and save the new user message.
5. Loop for up to `AGENT_MAX_ROUNDS` rounds (default 8). Every round after the first takes another call from the budget. Each round calls Claude, saves the assistant row, runs any tool calls in parallel, and saves the tool results.
6. When a round's only tool is a successful brief, brainstorm or drafted message, the server writes the reply itself (`server/agent/format.ts`) and skips the extra model call.
7. If the round limit or the budget runs out, the reply ends with a note and any unanswered tool calls are closed so the next turn is valid.
8. The response carries the reply, the proposals made, source chips built from tool results (`server/agent/sources.ts`), and timing.

While it waits, the panel polls `GET /api/agent?progress=<requestId>` for a step label ("Writing a reply…", "Brainstorming…"). `GET /api/agent?studentId=` returns the thread's last 50 user and assistant messages.

**Daily budget:** `AGENT_DAILY_LIMIT` model calls per firm per UTC day, default 200. Counted in `agent_usage`. One question costs one call per round, so typically one or two.

### How proposals reach the Inbox

`insertProposal` (`server/agent/proposals.ts`) first finds the student with the counselor's own client in the counselor's firm, then inserts a `pending` row in `agent_proposals` with the service role. The browser loads proposals with the rest of the firm's data, and Approvals lists them as "From the assistant" with rationale and sources. Editing calls `edit_agent_proposal`; approving or discarding calls `decide_agent_proposal`. On approval the store acts on the kind: a message or parent update goes to `sendMessage` (so `queue_message` and the 10-second Undo), a task is added, a profile change is applied, meeting times are recorded in Activity (`src/store/store.ts`, `approveAgentProposal`).

### Thinking settings

| Call | Setting |
| --- | --- |
| Assistant loop | `thinking: { type: 'between_tools' }`, which is thinking off on `claude-sonnet-5-5`. `max_tokens` 4,000, or 200 once a proposal exists |
| Shared AI features (`runFeature`) | Model default (adaptive) thinking; `effort` set per feature in `server/prompts.ts` (low or medium). `max_tokens` 16,000 |
| Meeting brief (assistant) | `runFeature`, `max_tokens` 4,000, `AGENT_FAST_MODEL` if set |
| Essay brainstorm | Direct structured call, model default thinking, `max_tokens` 700, `AGENT_FAST_MODEL` if set |
| Translation | Main model, `max_tokens` 800. Never the fast model |
| File sorting | `ANTHROPIC_SORT_MODEL` (default `claude-haiku-5-5`), low effort |

Thinking blocks are never saved to `agent_messages` and never replayed in later turns.

### Model

`claude-sonnet-5-5` unless `ANTHROPIC_MODEL` is set (`server/claude.ts`). `AGENT_FAST_MODEL` is empty by default; when set, only the brief and the brainstorm use it. Parent-facing messages never use it. Shared features can fall back to another model inside the same call when a request is declined (`AI_REFUSAL_FALLBACK=off` turns that off).

### Measured timings

From `docs/BUILD_LOG.md`, the latest `test:agent` run (wall time, model time in brackets):

| Case | Target | Measured |
| --- | --- | --- |
| "What's overdue?" | 6 s | 5.6 s (2.0 s); 2.7 s (1.3 s) in a later case |
| Draft a reminder (Chinese email) | 12 s | 9.6 s (6.6 s, one model call) |
| Meeting brief | 10 s | 9.3 s (brief tool 5.1 s) |
| Essay brainstorm | 12 s | 10.4 s (brainstorm tool 6.1 s) |

About 2.5 s of each request is database work before the first model call.

## 7. Sending messages

### From draft to delivery

1. **Draft.** An AI draft (meeting review, reminder, weekly text, parent report) or an assistant proposal. Nothing is queued yet. A meeting notice is not drafted: its fixed text is shown in the meeting dialog, under the person it goes to.
2. **Approval.** A counselor presses approve or send. Pressing Copy or Open in Messages on a weekly text also counts, and records the text as "Sent from your own phone". Pressing Schedule, Save or Cancel this meeting with people ticked under "Also notify" approves those meeting notices.
3. **`queue_message`.** A database function and the only way into `outbox`. It checks the caller belongs to the student's firm, that the parent and task belong to that student, and the channel, language, kind and body. A `meeting_notice` must name a meeting of the same firm and student (`p_meeting_id`, its last parameter, stored in `outbox.meeting_id`); no other kind may name one. It stores `approved_by` as the caller and sets `send_after` `UNDO_SECONDS` seconds ahead, with status `queued`. The browser queues a meeting notice by calling it directly; every other message may go with its press's edits through `save_changes`.
4. **Undo window.** For 10 seconds the toast offers Undo, which calls `cancel_message` (status `cancelled`).
5. **Dispatcher.** The browser calls `POST /api/dispatch` when the window ends and on app load. `dispatchFirm` claims each due row (`queued` → `sending`) so two callers cannot send it twice.
6. **Address and allowlist.** `resolveAddress` picks the phone or email from the student or parent record (LINE and WeChat are refused). `allowlistAllows` checks it against `SEND_ALLOWLIST`; an empty list allows nothing. A refused row is marked `failed` with "recipient not on allowlist".
7. **Student link.** If a message to a student contains `{{student_link}}`, the dispatcher mints a fresh 30-day link, stores only its hash, and fills the address into the outgoing copy. The stored outbox row keeps the placeholder. An invoice's email with `{{invoice_link}}` is handled the same way: a fresh secret, only its hash kept (`invoice_link_for_send`, which also revokes the invoice's earlier links), the address only in the outgoing copy.
8. **Transport.** `getTransport(channel)` chooses one, then the row becomes `sent`, `failed`, or stays `sending` while a phone works on it. Each outcome writes an activity line, except for an invoice or a billing note, which write none.

### Transports

| Transport | When it is chosen | What it does |
| --- | --- | --- |
| Log (`server/transport/log.ts`) | Default for every channel; any unknown `TRANSPORT` value | Prints the outbox id, channel, a masked recipient and the body length, and returns a `log_` id. Never prints the body or subject |
| Gmail (`server/transport/gmail.ts`) | Email, when `TRANSPORT_EMAIL` is exactly `gmail` | Sends a plain-text email from the approving counselor's connected Gmail with `gmail.send`. The subject comes from the message kind and language (`shared/emailSubject.ts`) |
| Phone (`server/transport/phoneGateway.ts`) | Text, when `TRANSPORT_TEXT` is exactly `phone` | Makes a `phone_send_jobs` row for the approver's phone and sends the fixed wake email. The Shortcut claims the job, sends it, and reports. A text already marked "Sent from your own phone" is recorded without a job |

The assistant only offers channels that can send: email when Gmail is the transport and connected, text when the phone is the transport and paired. The log transport counts only with `ALLOW_LOG_TRANSPORT=true` (development).

### Statuses

`outbox.status` (`shared/outbox.ts`): `queued`, `cancelled`, `sending`, `sent`, `failed`.

For phone texts, `outbox.delivery_detail` adds the case: `phone_waiting` (handed to the phone), `phone_sent`, `phone_unknown` (no report within the 10-minute lease; the counselor chooses "It was sent" or "Send again"), `phone_expired` (the phone never claimed it), `phone_failed`, `phone_none` (no phone paired). Phone jobs have their own statuses: `pending`, `claimed`, `submitted`, `failed`, `unknown`, `expired`, `cancelled` (`shared/phoneGateway.ts`). An unconfirmed job is never handed out again.

## 8. Accounts and authentication

| Who | How they prove it | Where |
| --- | --- | --- |
| Counselor | Supabase email and password. The browser holds the session and sends the access token as `Authorization: Bearer` to every `/api` route | `src/store/session.ts`, `server/supabase.ts` |
| Firm membership | `firm_members` row with role `owner` or `counselor`. One firm per account. `create_firm` is the only way a firm is made, and makes the caller its owner. Nobody writes the table directly: a person joins by accepting an invitation, and roles, removal, leaving and renaming yourself go through database functions. A firm with members always has an owner | `supabase/migrations/20261123000001_schema_and_policies.sql`, `20261208000001_roles_and_invitations.sql` |
| Invitation | A link a person copies, `/join#<secret>`. 32 random bytes, only the SHA-256 hash stored, 7 days, used once. Platinum sends nothing. Accepting needs a sign-in whose confirmed address is the invited one, and happens on the server in one transaction | `server/account.ts`, `api/account.ts`, `shared/account.ts` |
| Student sign-in | Optional, beside the link. A `student_accounts` row ties one Supabase sign-in to one student. Never a `firm_members` row and never passes `is_firm_member`, so no table is open to it. `/api/student` takes its `Authorization: Bearer` token, checks on every request that it is not turned off and the student is not archived, and then runs the link's own code | `server/studentLink.ts` (`findStudentAccount`), `api/student.ts`, `supabase/migrations/20261209000001_student_accounts.sql` |
| Student | A link token: 32 random bytes, only its SHA-256 hash stored. Expires 30 days after it is made or rotated. Created from the student page, or minted by the dispatcher when a message needs one. Sent in the `x-student-token` header | `server/studentLink.ts`, `src/data/repo.ts`, `server/dispatch.ts` |
| Phone | An 8-character setup code (hash stored, single use, 10 minutes) typed on `/phone-setup`, exchanged for a device key (hash stored, shown once, 90 days). Pairing revokes any earlier phone. The counselor can revoke it | `server/phoneGateway/counselor.ts`, `server/phoneGateway/device.ts`, `server/phoneGateway/keys.ts` |
| Google | OAuth web flow with an HMAC-signed `state` tied to an HttpOnly cookie, ten-minute expiry. Refresh tokens encrypted with AES-256-GCM under `GOOGLE_TOKEN_KEY` | `server/google/connection.ts`, `server/google/secrets.ts` |
| Zoom | The same shape, behind `ZOOM_LINKS` (off unless exactly `on`). One connection per counselor. The consent asks only for `meeting:write:meeting`, `meeting:update:meeting` and `meeting:delete:meeting` (user-level; never `:admin`). The row stores the encrypted refresh token and those scopes, and nothing else about the Zoom account. When the firm meets on Zoom and this counselor is connected, scheduling creates a meeting on that account; a reschedule updates it and a cancel deletes it. Only the join link is kept | `server/zoom/connection.ts`, `server/zoom/meetings.ts`, `server/zoom/secrets.ts` |

**Google scopes:**

| Scope | Asked for when | Google classification |
| --- | --- | --- |
| `https://www.googleapis.com/auth/drive.file` | Connecting Drive | Non-sensitive (only files the user picks or the app creates) |
| `https://www.googleapis.com/auth/gmail.send` | Only when the counselor turns on sending from Gmail | Sensitive (send only, cannot read mail) |
| `https://www.googleapis.com/auth/gmail.readonly` | Only when the server has `GMAIL_REPLIES=on`, sending from Gmail is already on, and the counselor presses "Show replies" | Restricted. Google has no narrower scope that returns a message's text. The code makes one kind of read with it: a thread or message by an id Platinum stored. Usable while the Google project is in Testing with the founders as test users; real firms need Google's restricted-scope review and yearly security assessment first, or a different design (a Reply-To address) |

Consent uses `include_granted_scopes=false`, so an older, broader Drive grant is not carried over. A connection without `drive.file` is asked to reconnect.

**An essay's Google Doc needs no new scope.** With `ESSAY_DOCS=on`, the doc is made by Platinum in the counselor's own Drive, so `drive.file` already lets Platinum read and write it, comment on it and share it. Every call is made on the acting counselor's own connection.

**Google Meet links need no new scope.** With `MEET_LINKS=on`, the Meet is asked for on the counselor's own event through `events.insert` and `events.patch` with `conferenceDataVersion=1`, which `calendar.events.owned` already allows. No other scope is asked for, and none is added to the consent.

**Zoom scopes.** A user-managed General app. The consent URL sends only these three, space-separated, with no `optional_scope` and no `include_granted_scopes`:

| Scope | For, later |
| --- | --- |
| `meeting:write:meeting` | Create a meeting on the counselor's own Zoom account |
| `meeting:update:meeting` | Change that meeting |
| `meeting:delete:meeting` | Delete that meeting |

Nothing here calls those APIs yet. `meeting:read:meeting` is not asked for. Aaron adds these three names on the Zoom app.

**How API routes identify the caller.** Every counselor route calls `identify()`, which verifies the Bearer token with Supabase (`auth.getUser`), then reads the caller's `firm_members` row through row level security. The firm id and user id always come from there, never from the request body. `/api/student` identifies by link token hash. `/api/phone` identifies the phone by device key hash on `claim` and `report`, and the counselor by `identify()` on everything else. The Google redirect (`GET /api/google`) and the Zoom redirect (`GET /api/zoom`) are identified by their signed `state`, and membership is checked again before the code is exchanged.

**Where the service role is used, and why:**

| Where | Why |
| --- | --- |
| `server/studentLink.ts` | A student has no Supabase session. Reads and writes are filtered by the link's firm and student |
| `server/dispatch.ts` | Claiming and updating outbox rows and minting links, which no signed-in person may write directly |
| `server/agent/run.ts`, `proposals.ts` | Assistant threads, messages, proposals and the budget are not writable by signed-in people |
| `server/documentSorting.ts` | Background sorting after a student upload; deleting a student's or the firm's files after the owner-only check |
| `server/google/*` | `google_connections` and `student_drive_folders` hold server-only columns |
| `server/essays/*` | Plans, points, stories, links and reviews are written only by the server, after reading as the caller with their own client, so a member cannot set the assistant's marks, a built summary or a Google column by hand |
| `server/zoom/*` | `zoom_connections` holds the encrypted refresh token. The server is the only reader |
| `server/phoneGateway/*` | Phone tables have no grants for signed-in people |
| `server/transcribe/*`, `server/zoom/recordings.ts` | Transcripts are written only by the server (`ready_transcript`), the `recordings` bucket has no storage policy, and `recordings_to_remove` is server only. Every read is filtered by the caller's firm |
| Scripts | The college import and the test scripts that make throwaway accounts |

**Meeting transcripts.** Any member of the firm reads the firm's transcripts (row level security); nobody writes one from a browser. Recording, uploading and pasting go through `/api/documents` as the caller (`identify()`); only the person who started a recording or upload may add to it, finish it or cancel it. Retry and Delete transcript: the firm's owner or the person who made it. Recording consent is set by any member through `set_recording_consent` (who recorded it is the caller; who agreed is a parent or guardian of that student, or the student at 18 or over). A meeting's `counselor_id` is the member who scheduled it; a browser save keeps it and refuses naming another member, and it empties when that member leaves. "Start recording automatically" is on the member's own `counselor_profiles` row. Students get nothing: no grant, nothing on the student page or the student platform. Download my data has `transcripts.csv` (text with times, never audio). Deleting a transcript, a meeting, a student or the firm removes the transcripts, and the server removes their audio (`recordings_to_remove`, and the firm's `recordings/<firm>/` folder in `deleteFirm`).

**The student platform (brief C).** A student still has no table grants and no member rights. Essays, comments, files, the conversation, plan pages, steps, reviews, stories and links are read and written only by `/api/student` with the service role, after the link or the student sign-in has named the firm and student; the body never names either. A student sees an essay or a counselor's file only when a member shared it (`set_document_shared`, refused for any folder that is not `standard`). Members keep their own path: they read `student_messages` under RLS, insert only as `author_kind = 'counselor'` and themselves, and mark read through `mark_student_messages_read`.

## 9. Backend APIs

### Internal routes

| Route | Method | Purpose | Caller | Auth | File |
| --- | --- | --- | --- | --- | --- |
| `/api/ai` | GET | Whether AI is available, and the model name | Firm member | `identify()`; returns no secrets | `api/ai.ts` |
| `/api/ai` | POST | One AI draft for a feature (`draftFromMeeting`, `readNotes`, `preMeetingBrief`, `parentReport`, `essayFeedback`, `reminderDraft`, `weeklyText`, `promises`), or one of the plan page's two essay features (`planIdeas`, `planMissing`), which read the essay as the caller and save nothing. Writes the firm's AI usage | Firm member | `identify()`; 60 KB cap; 30 per person per 5 min; the daily AI allowance | `api/ai.ts` |
| `/api/agent` | POST | One assistant turn, in caseload or essay mode | Firm member | `identify()`; 20 KB cap; 40 per person per 5 min; daily budget | `api/agent.ts` |
| `/api/agent` | GET | Thread history, or progress for a request id | Firm member | `identify()` | `api/agent.ts` |
| `/api/translate` | POST | English for a pending assistant message | Firm member | `identify()`; body cap; per-person limit; the daily AI allowance | `api/translate.ts` |
| `/api/dispatch` | POST | Send the firm's due queued messages | Firm member | `identify()`; firm from the caller only | `api/dispatch.ts` |
| `/api/student` | GET | The student page | Student | Link token header (same 404 for unknown, revoked and expired), or a student sign-in's Bearer token (401 `unauthorized`, 403 `signin_off`, 403 `not_a_student`). The same page either way | `api/student.ts` |
| `/api/student` | POST | Mark a task done, leave a note, attach a link, `start_upload`, `finish_upload` | Student | Link token or student sign-in; limits by token or user id, and by address | `api/student.ts` |
| `/api/student` | POST | The student platform: `essays_list`, `essay_get`, `essay_save`, `essay_comment`, `essay_reply`, `essay_seen`, `essay_thread_since`, `files_list`, `file_open`, `messages_list`, `message_send`, `messages_read`; the essay workspace: `plan_get`, `plan_save`, `step_done`, `reviews_list`, `stories_list`, `story_add`, `story_edit`, `links` | Student | Same as above. Only shared essays and files in open folders, and stories marked for the student; never `kind: 'ai'` comments or a firm-only note; `essay_save` refused for a Google Doc essay; saves 1 per essay per 20 s and 200 a day; a plan 1 per 5 s; stories 30 a day; comments 100 a day; messages 20 an hour and 100 a day; bodies over 8,000 bytes refused except `essay_save`, `plan_save`, `story_add` and `story_edit` (200 KB, essay text ≤ 30,000 characters); no model is called; signed file links last 60 s. Activity lines carry no text | `api/student.ts`, `server/student/*`, `docs/student-api.md` §4b and §4c |
| `/api/student` | POST | `invoice_page`: a parent's invoice page, one invoice of one family cut to `ParentInvoicePage` | Anyone with the link | The secret in the body (no student token or sign-in is read); 1 KB cap; 60 per address, 30 per secret and 30 per secret prefix per 5 min; a malformed, unknown, revoked or expired link, a draft or void invoice and an archived student are one 404, counted as a miss (20 per address per 15 min). Limits and misses apart from a student link's | `api/student.ts`, `server/invoiceLink.ts`, `docs/student-api.md` §4c |
| `/api/documents` | POST | Files: `start`, `finish`, `suggest`, `file`, `rename`, `open` (60-second signed URL), `delete`, `settle`. Essays: `links`, `link_add`, `link_remove`; `essay_doc_read`, `essay_doc_write`, `essay_doc_make`, `essay_docs_check`, `essay_doc_share`; `stories_list`, `story_get`, `story_add`, `story_edit`, `story_keep`, `story_drop`, `story_show`; `plan_get`, `plan_save`, `plan_build`, `plan_refresh`, `point_add`, `point_edit`, `point_remove`, `point_order`; `step_set`, `step_done`; `reviews_get`, `review_send`, `review_settle`; `essay_facts`, `essay_queue`, `essay_details` | Firm member | `identify()`; user client so storage policies apply; the essay actions read as the caller and write with the service role after that read. 400 KB cap (an essay's write); 400 per person and 1,600 per address per 5 min. The Google Doc actions answer to `ESSAY_DOCS` | `api/documents.ts`, `server/essays/*` |
| `/api/documents` | POST | Transcripts: `rec_status`, `rec_auto`, `rec_start`, `rec_chunk`, `rec_finish`, `rec_cancel`, `transcribe`, `transcript_retry`, `transcript_delete`, `transcripts_sweep`, `upload_start`, `upload_chunk`, `upload_finish`, `transcript_paste` | Firm member | `identify()`; strict Zod per action; 20 KB body (160 KB for `transcript_paste` only); a per-person limit per action; every action but `transcript_delete` refused with 409 `recording_off` unless `RECORDING=on`; consent checked on start; 25 MB a slice, 24 MB an upload part, 500 MB of waiting audio per firm | `api/documents.ts`, `server/transcribe/recorder.ts`, `server/transcribe/upload.ts` |
| `/api/colleges` | POST | `search`, `get`, `band`, `draft` (list draft) | Firm member | `identify()`; user client only; 10 drafts per person per 5 min | `api/colleges.ts` |
| `/api/google` | POST | `status`, `picker`, `connect`, `disconnect`, `browse`, `import`, `folders`, `link`, `unlink`, `sync`, `import_removed` | Firm member | `identify()`; Zod per action | `api/google.ts` |
| `/api/google` | GET | OAuth redirect back from Google | Browser that started connect | Signed `state` plus cookie | `api/google.ts` |
| `/api/zoom` | POST | `status`, `connect` (with `recordings: true` asks for the recordings scope too), `disconnect`, `meeting_put`, `meeting_remove`, `recordings_check`, `recordings_off` (the last two refused with 404 `recordings_off` unless `ZOOM_RECORDINGS=on` and `RECORDING=on`) | Firm member | `identify()`. Refused with one error while `ZOOM_LINKS` is not `on`. `meeting_put` creates or updates the caller's own Zoom meeting. `meeting_remove` deletes one Platinum made and asks Zoom to email nobody | `api/zoom.ts` |
| `/api/zoom` | GET | OAuth redirect back from Zoom | Browser that started connect | Signed `state` plus cookie; membership checked again before the code is exchanged | `api/zoom.ts` |
| `/api/health` | GET | Whether the database answers, which parts are set up (true or false), and the commit | Anyone | None; 60 per address per 5 min | `api/health.ts` |
| `/api/account` | POST | Nobody: `preview` (what an invitation is for, address masked; one 404 for unknown, expired, revoked and used). Signed in: `accept`. Owner: `firm`, `invite_counselor`, `new_link`, `revoke_invitation`, `set_role`, `removal_summary`, `remove_member`. Member: `leave`, `invite_student`, `student_signin`, `set_student_signin`, `delete_account`. Owner who is the last member: `delete_firm`. Student: `delete_my_signin`, `delete_account` | Anyone, a signed-in person, or a firm member | None for `preview` (30 per address per 5 min); verified sign-in for `accept`; `identify()` for the rest. Zod per action; 4 KB cap | `api/account.ts` |
| `/api/phone` | POST | Phone: `pair`, `claim`, `report`. Counselor: `status`, `connect`, `number`, `test`, `wake`, `disconnect`, `resolve`, `cancel` | Phone or firm member | Setup code (`pair`), device key (`claim`, `report`), `identify()` (the rest) | `api/phone.ts` |

Every route goes through `server/http.ts`: allowed methods (405 otherwise), a body size cap counted as it arrives, JSON only on JSON routes, a strict Zod schema per action, `cache-control: no-store`, one error shape, an `x-request-id` header, and a rate limit counted in the database. Server failures return a fixed sentence and a short reference; the real error is logged on the server only, through `server/log.ts`. In `npm run dev`, `vite.config.ts` mounts all twelve routes. `docs/ACCESS.md` lists who may call each action.

### External services

| Service | Used for | Configured by |
| --- | --- | --- |
| Supabase Auth | Counselor accounts, sessions, password reset | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Site URL and redirect URLs in the dashboard) |
| Supabase Postgres | All firm data, the queue, policies and functions | Same, plus `SUPABASE_SERVICE_ROLE_KEY` on the server; optional `SUPABASE_URL`, `SUPABASE_ANON_KEY` aliases |
| Supabase Storage | Private `documents` bucket, 25 MB per file. Private `recordings` bucket for meeting audio waiting to be transcribed (25 MB an object, no storage policy: signed upload URLs from the server, the service role reads and deletes) | Same; buckets made by migration |
| Groq speech-to-text | Transcribing meeting audio (`whisper-large-v3-turbo`, `verbose_json`), one request of at most 24 MB per 10-minute part, from the server only. Receives the audio and a short prompt of names and colleges; keeps nothing Platinum asks for back. **A new outside service receiving minors' voices** | `RECORDING`, `GROQ_API_KEY`; `GROQ_FAKE` (local only) |
| Anthropic | Drafts, assistant, brief, brainstorm, list reasons, file sorting, translation | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_SORT_MODEL`, `AGENT_FAST_MODEL`, `AI_REFUSAL_FALLBACK` |
| Google OAuth | Connecting a counselor's Google account | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`, `GOOGLE_REDIRECT_URI` |
| Gmail API | Sending approved email; the phone wake email | `TRANSPORT_EMAIL`, `SEND_ALLOWLIST` |
| Drive API and Picker | Importing picked files, syncing linked folders | `VITE_GOOGLE_PICKER_KEY`, `VITE_GOOGLE_APP_ID`, `GOOGLE_SYNC_BATCH` |
| Vercel | Hosting the site and functions; `waitUntil` for background sorting | Project settings; the platform sets `VERCEL` |
| Apple Shortcut | Claims and sends texts from the counselor's iPhone | `TRANSPORT_TEXT`, `VITE_PHONE_SHORTCUT_URL`, `PHONE_WAKE_FAKE` (local only) |
| College Scorecard | One-off import of the college directory | `SCORECARD_API_KEY` (import script only) |
| Zoom OAuth and meetings | Connecting a counselor's own Zoom account, then creating, updating and deleting meetings on it. Only the join link is kept. With `ZOOM_RECORDINGS=on` and the counselor's "Fetch my Zoom cloud recordings", the scope `cloud_recording:read:list_recording_files` and a GET of the meeting's recordings after it ends (48 hours); only for meetings the counselor scheduled (`meetings.counselor_id`); only the audio-only M4A of at most 24 MB is downloaded; nothing in Zoom is changed or deleted | `ZOOM_LINKS`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_TOKEN_KEY`, `ZOOM_REDIRECT_URI`. `ZOOM_FAKE` is local only |

## 10. Data model

Row level security is enabled on every table below. "Members" means policies limit rows to the caller's firm; "server only" means no grants for signed-in people.

| Table | Holds | Access |
| --- | --- | --- |
| `firms` | Firm name, weekly text day, sorting switch, time zone, how the firm meets (`default_video_provider`) | Members read; owner updates |
| `firm_members` | User, firm, role, display name | Members read. No direct writes for anyone signed in: `create_firm`, `accept_counselor_invitation`, `set_member_role`, `remove_member`, `leave_firm`, `rename_self` |
| `invitations` | Firm, kind (counselor or student), invited address in lower case, the student for a student invitation, hash of the secret, who made it, expiry, accepted, revoked | Members read every column except the hash. No direct writes |
| `students` | Profile, contact, settings, and the language of messages to the student (`language`: `en`, `zh-Hans` or `zh-Hant`, English by default) | Members |
| `parents` | Contact, language, channel | Members |
| `meetings` | Schedule, notes, drafts, recap, video link (https only; for members alone, never on the student page, to the assistant, in a log or in the calendar event's text; a Google Meet link also lives in the conference Google keeps on the counselor's own event; it leaves the firm only in the text of a meeting notice the counselor approved) | Members |
| `tasks` | Title, owner (student, parent, counselor), due date, status, and `essay_id` for an essay's next step (an essay of the same student) | Members; `essay_id` is set by the server and kept through a whole-row save |
| `colleges` | A student's list, optional link to the directory | Members |
| `documents` | Essays, stored files, name-or-link rows. `current_version_id` (an essay's latest version) and `shared_with_student`. For an essay: `essay_prompt_kind`, `essay_limit_unit` (words or characters), `essay_deadline`, and for a Google Doc essay `google_doc_owner`, `google_doc_revision`, `google_doc_checked_at` and `google_doc_shared_with` (which doc belongs to which essay is the Drive file id already on the row) | Members; owner-only rule for restricted folders. `current_version_id` and `shared_with_student` change only through `add_essay_version` (and `_rich`) and `set_document_shared`; a file in a folder that is not open to every member is never shared. The Google and essay columns are set by the server and kept through a whole-row save |
| `reports` | Parent reports; an AI report needs an approval before it can be marked sent | Members |
| `outbox` | Queued and sent messages. Kinds: `parent_report`, `reminder_upcoming`, `reminder_late`, `meeting_recap`, `essay_feedback`, `weekly_text`, `meeting_notice`. `meeting_id` names the meeting a notice is about (same firm, by the composite key; empty for every other kind, and once the meeting is deleted) | Members read; writes only through `queue_message` and `cancel_message` |
| `reminder_rules` | Per-firm reminder rules | Members |
| `student_accounts` | Auth user (one account at most), firm and student (one sign-in per student), the invitation it came from, when it was turned off | The student reads their own row; members read their firm's. No direct writes |
| `student_account_consents` | Who ticked "a parent or guardian knows" or "I am 13 or older", when, and which wording | Members read. Insert only, for every role |
| `activity` | Firm log; `actor_user` on counselor lines. `student_id` is empty on a line about the firm itself (a member joined, left, was removed, changed role) | Members read; may write only their own counselor lines |
| `student_links` | Link hash, expiry, revoked time | Members read every column except the hash |
| `weekly_texts` | Each week's draft and sent or skipped state | Members |
| `personal_notes` | Things to remember | Members |
| `document_types` | The firm's folders and their sensitivity | Members read; owner writes |
| `document_events` | Insert-only file log | Members, actor bound to the caller |
| `college_directory`, `college_programs` | Shared Scorecard data | Signed-in read only |
| `college_list_drafts`, `college_list_draft_items` | List drafts and their items | Members |
| `google_connections` | Encrypted refresh token, scopes, address, when replies were last checked | Server only |
| `zoom_connections` | One row per member: encrypted refresh token, the granted scopes, when it was connected. No Zoom address. `last_error` is `reconnect` when a refresh fails | Server only |
| `essay_versions` | Every saved text of an essay (a `documents` row of kind `essay`): body (at most 30,000 characters), the editor's document beside it (`body_rich`), word count, source (`counselor`, `import`, `student`, or `google` for a dated copy of the Google Doc), who, and an optional `name`. `documents.current_version_id` names the latest | Members read and insert in their own name (typed or imported); never changed; goes with its essay, student or firm. A student's version comes only through the server |
| `essay_comments` | The essay's chat: a remark on a stretch of one version (offsets, the quoted words, at most 200) or a plain message, kind (`counselor`, `ai`, `student`), resolved time, whether it is for the firm only, and `review_id` when it is a review's card | Members read and insert counselor comments in their own name. Only `resolved_at` changes, through `set_essay_comment_resolved`. Nothing writes kind `ai` any more (the AI tab that did is gone); old ones are never sent to a student. The card a review posts is named by the server |
| `student_messages` | The conversation between a student and the firm inside Platinum (nothing leaves): author kind, text (1 to 4,000), read times | Members read and insert as a counselor in their own name. Read marks through `mark_student_messages_read`; the student's through the server |
| `essay_views` | Who opened an essay and which version they saw last: one row per member and essay, one per student and essay | Members read rows of essays they can read; a member's own row only through `mark_essay_seen`; a student's only through the server. Goes with its essay, student, firm or sign-in |
| `student_stories` | A student's stories: title (1 to 120), text (at most 6,000) and its editor document, where it came from (`meeting`, `profile`, `counselor`, `student`) and which meeting, suggested or kept and by whom, whether the student can see it, the student who wrote it | Members read. Written by the server after reading as the caller; a student only through `/api/student` |
| `essay_plans` | One per essay: the plan page as written (editor document and clean text, at most 12,000 characters), who saved it and when; what the assistant built from it (summary, goal, when, a failure) and which version was last checked against it | Members read as the essay itself may be read. Server writes only |
| `essay_points` | The plan's points: text, the story it names, tracked or set aside, in the draft or not and who marked it, order, and `removed_at` (a removed point stays, so a build does not bring it back) | The same |
| `saved_comments` | A counselor's own saved comments (1 to 300 characters each, in order) | Each member reads and writes only their own |
| `workspace_links` | A link between two of one student's essays and stories: `uses`, `started_from` or `related` (one row for a related pair), who made it | Members read. Server writes only; both ends must be the same student and firm, and a link goes when either end does |
| `essay_reviews` | A review sent on an essay: who sent it, the line (at most 300), when, and when every item was handled | Members read as the essay may be read. Server writes only |
| `essay_review_items` | A review's comments and suggested edits: held or in the doc, Google's id, author, the quoted words and a few before them, the comment or the replacement, replies, state (`open`, `replied`, `resolved`, `accepted`, `rejected`, `text_changed`) and who settled it and when | The same. A student is sent only sent items, never one still held or one whose words had changed |
| `inbound_messages` | Replies to emails Platinum sent: sender, plain text, time, how many attachments | Members read; the server writes; `mark_reply_seen` marks one seen |
| `student_drive_folders` | Drive folders linked to a student | Members read public columns; server writes |
| `reminder_skips` | Skipped reminder keys | Members read, insert, delete |
| `agent_threads`, `agent_messages`, `agent_proposals` | Assistant conversations and proposals. A message keeps the essay it was sent in (`agent_messages.essay_id`); a proposal may also be of kind `plan_note`, `essay_chat`, `essay_step`, `story` or `follow_up` | Members read; changes through functions or the server |
| `agent_usage` | Model calls per firm per UTC day | Server only |
| `phone_devices`, `phone_setup_codes`, `phone_send_jobs`, `phone_job_events` | Phone pairing and jobs | Server only |
| `meeting_transcripts` | One meeting's transcript: source (`recorder`, `upload_audio`, `upload_text`, `zoom_cloud`, `meet_drive` (unused), `paste`), status (`recording`, `uploading`, `transcribing`, `ready`, `failed`, `cancelled`, `replaced`), language, body (at most 400,000 characters), segments (start, end, speaker, text), audio seconds, `capture` (`mic`, `mic_and_tab`), `parts` (seconds and slice counts while audio is held; null once it is gone), `consent_ticked`, `error_code`, `failed_at`, maker. One `ready` and one `recording` per meeting. Part 2 (`…000022`): `condensed` (≤ 40,000), `agreements` (≤ 40 of who, name, what, due, decided, at_seconds, quote; shape checked by `transcript_agreements_valid`), `draft_status` (`queued`, `drafting`, `ready`, `failed`, `skipped_budget`), `drafted_at`, `draft_error` (a code, never text), `ai_units` (AI units taken for it, only added to by `add_transcript_ai_units`) | Members read every column but `ai_units` (column grant); an owner reads the week's units through `transcript_ai_units_week`; server only writes (`ready_transcript`) |
| `recordings_to_remove` | Audio prefixes (`firm/meeting/transcript/`) left by a deleted transcript, for the server to remove | Server only |
| `students` (recording consent) | `recording_consent_at`, `recording_consent_by` (the member who recorded it), `recording_consent_method` (`written`, `verbal`, `email`), `recording_consent_party` (`parent`, `guardian`, `student_adult`), `recording_consent_parent_id` (one of that student's parents, composite key; emptied if that parent is deleted), `recording_opt_out` | Members read; changed only through `set_recording_consent` |
| `meetings.counselor_id` | The member who scheduled the meeting (composite key to `firm_members`; emptied when they leave). Automatic recording and Zoom recording fetches are theirs only | Members read; set when scheduled, then kept (`meetings_keep_counselor_`) |
| `counselor_profiles.auto_record` | The member's own "Start recording automatically", off by default | That member only |
| `meeting_promises` | (Migration `…025`, not pushed.) One tracked promise per "what was agreed" line: firm, student, meeting (composite firm keys), transcript and `agreement_index` (unique together when set), who (`student`, `parent`, `counselor`, `other`), parent, name said, what (≤ 300), due, status (`open`, `done`, `dropped`; overdue is computed), drop reason (≤ 200), task (a task of the same student; emptied when the task is deleted), `link_kind` (`auto`, `confirmed`, `manual`), `at_seconds`, `touched_at` (a hand change; drives the redraft rule), done time, who made it. `tasks` and `meetings` gain a unique `(firm_id, student_id, id)` for the keys | Members read. No write grant: only the functions below and `save_transcript_drafts`. Students and the student link read nothing. In "Download my data" as `promises.csv`; removed with the firm, student or meeting. A deleted transcript takes only its untouched promises; the ones a counselor changed, linked or unlinked by hand stay with no transcript |

Storage: bucket `recordings` is private with no storage policy at all (paths `firm/meeting/transcript/chunk-PPP-NNN`; the server keeps a firm under 500 MB of waiting audio). Bucket `documents` is private. Object policies require the first path segment to be the caller's firm and call the same owner-only rule as the table.

**Key database functions:**

| Function | What it does |
| --- | --- |
| `is_firm_member`, `is_firm_owner` | Used by every policy |
| `create_firm` | Makes a firm with the caller as owner and seeds folders |
| `apply_changes` | The store's one write path: a batch of upserts and deletes in one transaction, as the caller. Refuses the outbox. Deleting a student or clearing the caseload is the owner's only. Renaming yourself goes through `rename_self` |
| `invite_counselor`, `revoke_invitation` | An owner makes or revokes a counselor's invitation; `replace` is "New link" |
| `accept_counselor_invitation` | Server only. Locks the invitation, checks it is live, that the person's address is confirmed and is the invited one, and that they belong to no firm, then makes the `counselor` membership and marks the invitation used, in one transaction |
| `invite_student`, `accept_student_invitation`, `set_student_account_disabled`, `student_grade` | A member invites a student (refused below 9th grade, without the guardian tick, or when a sign-in exists); the server accepts for the invited student and records their age tick; a member turns a sign-in off or on; the grade for a graduation year, with the school year turning over on July 1 |
| `set_member_role`, `remove_member`, `leave_firm`, `member_removal_summary`, `rename_self` | The only ways a membership changes. Removal and leaving also delete the person's Google connection, revoke their phone, cancel their queued messages and write one activity line |
| `queue_message` | The only insert into `outbox`; records the approver and holds 10 seconds |
| `cancel_message` | Cancels a queued row inside its 10 seconds |
| `student_link_write` | The student's task write; server only |
| `file_document` | Files a stored document into a folder for a student |
| `document_is_owner_only`, `document_is_readable`, `document_type_is_open` | The owner-only rule |
| `owner_only_file_count` | How many owner-only files a delete would touch |
| `add_draft_to_college_list` | Writes kept draft colleges into the list and approves the draft |
| `decide_agent_proposal`, `edit_agent_proposal` | Approve or discard, or edit, a pending proposal in the caller's firm |
| `reserve_agent_call` | Takes one model call from today's budget in a single statement |
| `add_essay_version` | Saves a new essay version and makes it current, unless someone saved one since the caller read it (PT409) |
| `add_essay_version_rich` | The same, with the editor's document beside the text |
| `name_essay_version` | Names one version of an essay the caller may read |
| `set_document_shared` | Shares a document with its student, or stops; never one in an owner-only folder |
| `set_essay_comment_resolved` | Resolves or reopens a comment: its author or an owner; a comment with no member author, any member |
| `mark_student_messages_read` | Marks a student's messages as read by the firm |
| `mark_essay_seen` | The caller opened this essay at this version (their own row only, readable essays only) |
| `log_meeting_drafts_ready` | Writes the "drafts are ready" AI line |
| `set_recording_consent` | Records, changes or removes a student's recording consent or opt-out, and who agreed (a parent or guardian of that student, or the student at 18 or over); any member of the firm; no future date |
| `ready_transcript` | Server only. Saves a transcript's text and marks it ready, marking the meeting's older ready one `replaced` in the same call |
| `save_transcript_drafts` | Server only. Saves a transcript run's drafts, recap and agreements and marks it drafted, in one transaction; refuses a transcript no longer ready and a meeting changed since it was read (PT409). Trigger `meetings_keep_server_drafts` keeps server-written drafts from a stale browser save. From `…025` it also makes the meeting's promises from the agreements (replacing untouched ones, keeping touched ones) in the same transaction |
| `claim_meeting` | (`…025`) A member sets a meeting's `counselor_id` to themself, only when it is empty (`PT409` otherwise). Writes an Activity line naming who and the student. `set_promise_status`, `link_promise` (confirmed or manual) and `unlink_promise` also write one (who, the student, at most the promise's first 60 characters, never a drop reason) |
| `set_promise_status`, `link_promise`, `unlink_promise` | (`…025`) A member marks a promise open, done or dropped (with a reason; refuses `done` on a linked one: the task is marked instead), links it to a task of the same student (`auto`, `confirmed`, `manual`; refuses a dropped one), or unlinks it. Another firm's row and a missing row are refused alike (`42501`) |
| `claim_phone_send_job` | Hands the oldest pending job to one device with a 10-minute lease; server only |
| `seed_document_types`, `path_uuid`, `set_updated_at`, `documents_keep_server_columns` | Helpers and triggers |
| `documents_keep_google_doc_columns_`, `tasks_keep_essay_`, `task_step_of_essay_`, `essay_row_of_essay_`, `essay_point_written_`, `workspace_link_written_`, `workspace_links_end_gone_`, `essay_review_of_same_essay_`, `essay_comments_keep_review_`, `essay_checked_version_`, `essay_moved_student_` | The essay workspace's triggers: a whole-row save keeps the server's columns; a row names an essay of its own student and firm; a link goes with either end; an essay moved to another student takes its plan, points and reviews and drops its links |

## 11. Protections in place

- **Approval enforced in the database.** `outbox` has no write policies; `queue_message` is the only insert and records the approver. `apply_changes` refuses any batch that names the outbox. An AI-drafted report cannot be marked sent without an approval.
- **Undo.** Every approved message waits 10 seconds and can be cancelled.
- **Roles enforced in the database.** A signed-in person cannot insert, update or delete a `firm_members` row. Only an owner can invite a counselor, change a role or remove a member; a firm with members cannot be left without an owner by any path; only an owner can delete a student. An invitation's secret is stored as a hash that signed-in people cannot read, works once, and is tied to one address.
- **Allowlist.** The dispatcher checks `SEND_ALLOWLIST` before choosing a transport. An empty list sends nothing. Phone claims and the wake address are checked again.
- **Only the dispatcher calls a transport.** The one other send is the fixed "Wake." email to the counselor's own allowlisted Gmail.
- **Row level security on every table**, with explicit revokes for `anon` and narrow grants for signed-in people. Server-only tables have no grants at all.
- **Isolation between firms.** Student-owned rows use a composite `(firm_id, student_id)` foreign key, and a trigger refuses any other reference that points into another firm. `scripts/test-isolation-offline.ts` (in `test:notes`) proves offline, for every table read from the catalog, that two firms cannot reach each other, a member's own rows are closed to colleagues, and the anon key reaches nothing. `scripts/test-access.ts` checks `docs/ACCESS.md` cell by cell. `npm run test:isolation` checks the real project.
- **One kind of account per sign-in.** Two triggers refuse a membership for a person with a student account and a student account for a member, for every role; `create_firm` refuses a student. `test:accounts:db` runs every table as a student session: zero rows everywhere but its own account row and the shared college directory, and no insert, update or delete anywhere. `test:accounts` sends a student's token to every counselor route and gets 401 or 403 from each.
- **Students are mostly minors.** No sign-in below 9th grade; a member ticks that a parent or guardian knows and agrees before the first invitation; the student ticks "I am 13 or older"; both ticks are kept with their wording version in an insert-only table. Nothing is collected at sign-up beyond the email and password. None of this has had a legal review.
- **Hardening that came with roles, in general words.** Deleting a student is the owner's alone on every path. A stored file is never readable once the row that describes it is gone. A student link's secret is no longer part of the address a server sees.
- **Student links** are stored only as a hash, expire after 30 days at most, can be rotated or revoked, stay revoked once revoked, and return the same 404 for unknown, revoked, expired and archived. Guessing is limited by address and by the token's first characters. The page is built field by field: no parents, counselor notes, drafts or other students.
- **Phone credentials.** Setup codes and device keys are stored as hashes; codes are single use for 10 minutes; keys expire after 90 days and can be revoked. Finished jobs keep no message text.
- **Logs.** `server/log.ts` is the only log writer: one JSON line with the route, request id, firm and user ids, and no name, address, phone number, token, message text, notes or prompt. The log transport prints a masked recipient and body length only. Server errors reach the browser as a fixed sentence with a short reference.
- **Cost guard.** A daily AI allowance per firm with a share per person, taken atomically before every model call; the assistant's own daily budget; a round and tool-call limit per request; rate limits on every route, counted in the database; a time limit on every call to the model, Google and the database.
- **The assistant reads with the counselor's token.** Every caseload read goes through row level security. It can write only pending proposals, and only for a student found in the caller's firm. It cannot send, queue or edit records.
- **Narrow Google scopes.** `drive.file` and, only when turned on, `gmail.send`. `gmail.readonly` is the one broad scope, off unless the server and the counselor both turn replies on, and used by a single function that reads only by a stored id (`server/google/replies.ts`; `scripts/test-replies.ts` fails if any other Gmail address is requested). A reply's text is untrusted: plain text only, never given to a model. Refresh tokens are encrypted per user. Fake Google and fake wake modes refuse to run in a build or on Vercel.
- **Files.** A private bucket, type checked by first bytes, 25 MB cap, 10 GB per firm, 60-second download links, owner-only folders enforced in table and storage policies, a stored path that must begin with the row's own firm and id, only PDF and pictures shown in the page (everything else downloads), student uploads limited per day, in total, and to 5 minutes from start to finish.
- **No secrets in the browser.** Only `VITE_` names are bundled; server code is never imported by `src/`. `npm run check:bundle` scans the build for server settings, key shapes and the preview.
- **One front door.** Every route goes through `server/http.ts`: allowed methods, a body size cap, a strict Zod schema, `no-store`, one error shape and a request id.
- **Security headers** on every path (`vercel.json`): HSTS, `nosniff`, a referrer policy, a permissions policy and an enforcing Content Security Policy, checked by `scripts/check-headers.ts`.
- **A message cannot be in flight twice** for one reminder key (a unique index), the dispatcher claims each row once, and a send cut off part-way is settled, never sent again.
- **Only an owner turns on, and runs, automatic reminders**, enforced in the database for rules and for automatic outbox rows.
- **Activity is append-only for members**, and the database writes the line itself for sensitive operations.
- **Consent for texting** is recorded per contact; with `TEXT_CONSENT=required` the dispatcher refuses a text without it, refuses stopped numbers and addresses, and holds texts at night.
- **Things to remember never reach a parent.** `npm run test:notes` and `test:isolation` check parent requests and the student link.
- **Essays in Google Docs.** Every write to a doc, or to Drive for an essay, passes one guard (`shared/essayWrite.ts`, checked offline): it goes through the acting person's own Google connection, so Google's history names the real writer; it carries only words that came from that person's hands, never anything the assistant wrote; it uses only the request types the editor sends; a review's edits go in as suggestions; and a share never lets Google send an email. With `ESSAY_DOCS` off no doc is made, read or written.
- **The assistant never writes essay text.** In essay mode it reads and proposes five kinds of thing, none of which is essay text or is sent anywhere; its proposals are refused when they carry 8+ words in a row of the student's essays; the plan page's notes pass the same echo guard.
- **The student platform reads only what was shared.** A student's essay and file reads are scoped to their own student, to documents a member shared, and to folders open to every member; anything else is the same 404. AI comments are never sent to a student and no student request reaches a model: every counselor route, every essay AI feature included, answers 401 or 403 to a student sign-in and to a student link (`test:accounts`). A counselor's in-app reply is a row in `student_messages`, never an outbox row, and never leaves Platinum. On the plan page a story the student may not see is plain words, and a note the assistant added says only that it is a note; a student gets no meeting in a link, no review item still held, no firm-only chat note, and nothing about a Google Doc but its address.

## 12. Environment variables

Set in `.env` (or `.env.local`, which overrides) locally and in Vercel project settings for a deployment. Only `VITE_` names reach the browser.

| Name | Required | Reaches browser | Purpose |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Yes | Yes | Supabase project URL. Public |
| `VITE_SUPABASE_ANON_KEY` | Yes | Yes | Publishable key; row level security decides access |
| `SUPABASE_URL` | No | No | Server alias for the URL. Scripts read it; the dev server does not |
| `SUPABASE_ANON_KEY` | No | No | Server alias for the publishable key, same note |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes for links, dispatch, assistant, files, Google, phone | No | Service role key |
| `ANTHROPIC_API_KEY` | For AI | No | Without it a real student's drafts are not written; the invented sample gets prepared ones |
| `ANTHROPIC_MODEL` | No | No | Model for every AI feature |
| `ANTHROPIC_SORT_MODEL` | No | No | Model for sorting files |
| `AI_REFUSAL_FALLBACK` | No | No | `off` disables the fallback on a declined request |
| `AGENT_DAILY_LIMIT` | No | No | Assistant model calls per firm per UTC day (default 200) |
| `AI_DAILY_LIMIT` | No | No | AI units per firm per UTC day for every AI feature, one per model call (default 600) |
| `AI_MEMBER_SHARE` | No | No | Percent of the firm's units one person may use when there is more than one member (default 60) |
| `AGENT_MAX_ROUNDS` | No | No | Tool rounds per assistant request (default 8) |
| `AGENT_FAST_MODEL` | No | No | Faster model for brief and brainstorm only |
| `VITE_AGENT_MOCK` | No | Yes | `true` runs the panel against a canned client |
| `SEND_ALLOWLIST` | To send anything | No | Comma-separated phones and emails that may receive a send |
| `TRANSPORT` | No | No | Transport for all channels; only `log` exists |
| `TRANSPORT_EMAIL` | No | No | `gmail` sends email from the approver's Gmail |
| `GMAIL_REPLIES` | No | No | Exactly `on` lets a counselor turn on "Show replies". Anything else: no permission to read mail is asked for and nothing is read |
| `TRANSPORT_TEXT` | No | No | `phone` hands texts to the approver's iPhone. Production must set this and `TRANSPORT_EMAIL`: unset, the log transport marks a message sent and nothing leaves |
| `TEXT_CONSENT` | Before the allowlist is lifted | No | `required`: refuse texts without recorded consent and to stopped numbers or addresses, hold texts from 9 PM to 9 AM in the firm's time zone |
| `ALLOW_LOG_TRANSPORT` | No | No | Development: lets the log transport count as able to send. Ignored on the production deployment |
| `PUBLIC_APP_URL` | For student links in messages | No | Origin used when the dispatcher fills a link |
| `PHONE_WAKE_FAKE` | No | No | Local only: records wake emails instead of sending |
| `VITE_PHONE_SHORTCUT_URL` | For phone setup | Yes | Install link for the Shortcut |
| `GOOGLE_CLIENT_ID` | For Google | No | OAuth client |
| `GOOGLE_CLIENT_SECRET` | For Google | No | OAuth client secret |
| `GOOGLE_TOKEN_KEY` | For Google | No | Encrypts refresh tokens and signs OAuth state |
| `GOOGLE_REDIRECT_URI` | No | No | Redirect address when it is not `/api/google` on the request's host |
| `VITE_GOOGLE_PICKER_KEY` | For the Picker | Yes | Browser key restricted to the Picker API |
| `VITE_GOOGLE_APP_ID` | For the Picker | Yes | Cloud project number |
| `GOOGLE_FAKE` | No | No | Local only: an invented Drive |
| `GOOGLE_FAKE_STATE` | No | No | Local only: file that changes the invented Drive; `{ "meet": "off" }` makes the invented calendar decline every Meet |
| `GOOGLE_SYNC_BATCH` | No | No | Cap on files per sync call |
| `ESSAY_DOCS` | No | No | Exactly `on`: a new essay is a Google Doc in the counselor's own Drive, written through Platinum's editor, and `Move to Google Doc` is offered. Anything else: essays are kept in Platinum and no doc is made, read or written; an essay already moved opens read only from Platinum's last copy. Off by default |
| `MEET_LINKS` | No | No | Exactly `on`: a new meeting's Calendar event gets a Google Meet link when the firm meets on Google Meet, "Create Meet link" is offered on cards, and Settings lists Meetings. Anything else: no Meet is asked for and the screens are as before. No new Google scope. Off by default |
| `ZOOM_LINKS` | No | No | Exactly `on`: Settings → Connectors offers the counselor's own Zoom connection, and a firm that meets on Zoom gets a Zoom meeting when that counselor is connected. Anything else: `/api/zoom` refuses every action and the screen shows nothing. Off by default |
| `ZOOM_CLIENT_ID` | For Zoom | No | OAuth client of the General app |
| `ZOOM_CLIENT_SECRET` | For Zoom | No | OAuth client secret |
| `ZOOM_TOKEN_KEY` | For Zoom | No | Encrypts refresh tokens and signs OAuth state. Separate from `GOOGLE_TOKEN_KEY` |
| `ZOOM_REDIRECT_URI` | No | No | Redirect address when it is not `/api/zoom` on the request's host |
| `ZOOM_FAKE` | No | No | Local only: an invented Zoom account. Refused in a build and on Vercel |
| `ZOOM_FAKE_STATE` | No | No | Local only, with `ZOOM_FAKE=1`: `refused` (the code is refused), `expired` (a refresh has ended) or `500`; for recordings also `recording_none`, `recording_large`, `recording_scope` |
| `RECORDING` | No | No | Exactly `on`: meeting recording, uploads of recordings and transcript files, transcription and the transcript screens. Anything else: every transcript action but Delete answers 409 `recording_off` and nothing shows |
| `GROQ_API_KEY` | With `RECORDING=on` | No | Groq key for speech-to-text |
| `GROQ_FAKE` | No | No | Local only: `1` uses the invented transcriber. Refused in a build and on Vercel |
| `ZOOM_RECORDINGS` | No | No | Exactly `on` (and `RECORDING=on`): the "Fetch my Zoom cloud recordings" switch and the look for a Zoom meeting's recording after it ends |
| `MEET_RECORDINGS` | No | No | Exactly `on` (and `RECORDING=on`): the "Meet recording" row on a Meet meeting, with the steps to download the recording from Drive and add it. Nothing is fetched from Drive |
| `SCORECARD_API_KEY` | For `import:colleges` | No | College Scorecard API key |
| `VITE_CONTACT_EMAIL` | For "Report a problem" | Yes | Contact address on `/privacy`, `/terms` and "Report a problem" |
| `VERCEL`, `VERCEL_ENV`, `NODE_ENV` | Set by the platform | No | Used to refuse local-only modes |
| `VERCEL_GIT_COMMIT_SHA` | Set by the platform | No | The commit `/api/health` and "Report a problem" show |
| `PLATINUM_DEV_SERVER` | Set by `vite.config.ts` | No | Marks the dev server |

## 13. Running and testing

**Setup:** Node 20.19 or newer, `npm install`, copy `.env.example` to `.env` and fill it in, then `npm run dev` (http://localhost:5173).

| Script | What it does | Outside service or live database |
| --- | --- | --- |
| `dev` | Vite dev server with all twelve `/api` routes | Live Supabase; Anthropic, Google and Zoom when used |
| `build` | Typecheck, then build to `dist/` | No |
| `preview` | Serve `dist/` (no functions) | No |
| `typecheck` | TypeScript only | No |
| `lint` | ESLint | No |
| `test:notes` | Every offline check: things to remember, Google, Zoom and its recordings, meeting transcripts (transcription, recorder, uploads, the transcript actions through the route), templates, import, faults, saves, export, records, Part D, notifications, accounts and roles, the assistant, screens, contrast, links, the isolation sweep, the access table, headers, routes, logs, reliability, the AI allowance, consent, deletion and more (see `package.json`) | No (offline) |
| `test:assistant` | The assistant's tools and proposals with no model: every tool against the in-memory Supabase, the student lock, each proposal kind approved and discarded, and in PGlite the kinds the database accepts and a counselor not reading an owner-only file | No (offline) |
| `test:accounts` | `/api/account` against the in-memory Supabase: who may ask, what reaches the database, what comes back | No (offline) |
| `test:accounts:db` | What the database enforces about roles and invitations: the whole migration chain in PGlite, each check run as a signed-in person. PGlite is not a dependency; without it the script says it was skipped and checks nothing (`npm install --no-save --no-package-lock @electric-sql/pglite`, or set `PGLITE_DIR`) | No (offline) |
| `test:google` | Google connection and Drive import against fakes | No (offline) |
| `test:outbox` | Outbox and dispatch rules, then `test:phone`, the outbox's database rules in PGlite, and the safe defaults | No (offline) |
| `test:phone` | Phone gateway against the in-memory Supabase | No (offline) |
| `test:files` | What of a photo the sorting model sees | No (offline) |
| `test:bands` | College band rules and draft checks | No (offline) |
| `test:ai` | Every AI feature for real, plus file sorting and a list draft | Anthropic; creates and deletes a throwaway account and firm |
| `test:agent` | Assistant cases end to end, with timings | Anthropic; creates and deletes a throwaway firm |
| `test:isolation` | Firm isolation, anon key, student link and endpoints | Live database; creates and deletes rows |
| `test:phone:db` | Real `claim_phone_send_job` under concurrency | Live database; creates and deletes rows |
| `db:push` | Apply migrations to the linked project | Live database (writes) |
| `db:types` | Regenerate `src/lib/database.types.ts` | Live database (reads) |
| `import:colleges` | Fill the college directory (`-- --dry-run` writes nothing) | Scorecard API and live database |
| `build:programs` | Rewrite `shared/cipPrograms.ts` from the directory | Live database (reads) |
| `build:brand` | Rebuild logo files from the master image | No |
| `check:bundle` | After a build: no server setting, key or preview in `dist/` | No |
| `docs:access` | Write `docs/ACCESS.md` from `docs/access.json` | No |
| `test:import` | The spreadsheet import checks only | No |
| `serve:dist` | Serve `dist/` with the headers from `vercel.json` | No |
| `eval:profile` | Drafts with and without a counselor profile, invented data | Anthropic only |
| `retention:report -- --linked` | Counts of rows older than a stated age | Live database (reads) |

Before reporting work done: `typecheck`, `lint`, `test:notes`, `test:outbox`, `build`; CI runs the same. `test:ai`, `test:agent`, `test:isolation`, `test:phone:db`, `import:colleges` and `build:programs` stop unless `ALLOW_LINKED_WRITES=1` is set for that run. Do not run them unless the task says so.

**Migration workflow:**

1. Run `npx supabase migration list` (remote versions) and name the new file after the latest remote version.
2. Add a new file in `supabase/migrations/`. Never edit one that has been applied.
3. One person pushes at a time: `npm run db:push`, then `npm run db:types`.
4. Never pass `--yes` or any confirmation-skipping flag against production. If the CLI asks for confirmation, stop and report.

## 14. Migrations

| File | What it changed |
| --- | --- |
| `20261123000001_schema_and_policies.sql` | Firms, members, all core tables, four firm policies per table, `create_firm` |
| `20261123000002_student_links.sql` | Student links stored by token hash |
| `20261123000003_apply_changes.sql` | `apply_changes` batch writer and `student_link_write` |
| `20261123000004_word_limit_zero.sql` | Allows an essay word limit of 0 |
| `20261123000005_report_approval_rule.sql` | An AI report cannot be sent without approval |
| `20261124000001_weekly_texts.sql` | Weekly text day, per-student switch, `weekly_texts`, `outbox.note` |
| `20261125000001_personal_notes.sql` | Things to remember, parent copy setting |
| `20261125000002_weekly_text_lead.sql` | Which task a weekly text leads with, and why |
| `20261125000003_note_life.sql` | Approximate dates and use history on notes |
| `20261126000001_file_storage.sql` | Folders, stored-file columns, `document_events`, `file_document` |
| `20261126000002_documents_bucket.sql` | Private bucket and object policies |
| `20261126000003_college_directory.sql` | Shared college directory and programs |
| `20261126000004_college_list_drafts.sql` | List drafts, items, `add_draft_to_college_list` |
| `20261126000005_apply_changes_files_and_colleges.sql` | `apply_changes` knows folders, drafts and the sorting switch |
| `20261127000001_owner_only_removal.sql` | One owner-only rule; non-owners cannot remove owner-only files |
| `20261127000002_owner_only_link_rows.sql` | Name-or-link rows in owner-only folders follow the same rule |
| `20261127000003_document_student_link.sql` | Which student link a file came through |
| `20261128000001_outbox_queue.sql` | Outbox becomes a queue; `queue_message`, `cancel_message` |
| `20261128000002_cancel_message_qualify.sql` | Fixes an ambiguous column in `cancel_message` |
| `20261129000001_dispatch.sql` | Link expiry column; hardened queue functions |
| `20261130000001_google_drive.sql` | Google connections, Drive columns on documents, linked folders |
| `20261131000001_reminder_skips.sql` | Reminder skips |
| `20261201000001_agent.sql` | Assistant threads, messages, proposals |
| `20261202000001_phone_gateway.sql` | Phone devices, jobs, events, `claim_phone_send_job`, `outbox.delivery_detail` |
| `20261203000001_phone_pairing.sql` | Setup codes, 90-day keys, 10-minute lease, finished jobs drop their text |
| `20261204000001_links_agent_activity_grants.sql` | Required link expiry, narrower assistant grants, proposal functions, daily budget, activity authors |
| `20261205000001_undo_ten_seconds.sql` | `queue_message` holds a message 10 seconds, not 60 |
| `20261206000001_templates.sql` | Templates, message drafts, `tasks.template_id` |
| `20261207000001_calendar.sql` | Google Calendar columns on meetings |
| `20261211000001_agent_proposal_kinds.sql` | `agent_proposals.kind` also accepts `schedule_meeting`, `apply_template`, `task_change` and `add_college` |
| `20261210000001_owner_delete_and_stored_files.sql` | Only an owner can delete a `students` row; a stored file is readable only while its document row exists |
| `20261209000001_student_accounts.sql` | Student accounts, the consent record, one kind of account per sign-in, `create_firm` refuses a student, student invitations, turning a sign-in off |
| `20261208000001_roles_and_invitations.sql` | `firm_members` is read-only for signed-in people; invitations; role, removal, leave and rename functions; a firm keeps an owner; only an owner deletes a student; `activity.student_id` may be empty |
| `20261212000001_calendar_event_id_check.sql` | A meeting's calendar event id is checked |
| `20261213000001_email_replies.sql` | Replies to emails: `inbound_messages`, `mark_reply_seen`, the outbox's Gmail conversation id |
| `20261214000001_counselor_profile.sql` | Counselor profiles, touches and observations, each private to its member |
| `20261215000001_tighten_access.sql` | Assistant conversations are private to their member; references stay inside a firm; two document helpers answer only for the caller's firm; no CREATE on `public` |
| `20261215000002_rate_limits.sql` | Rate limits shared by every server instance |
| `20261215000003_outbox_once.sql` | One reminder key in flight at a time |
| `20261215000004_reminder_owner.sql` | Only an owner stores or queues an automatic reminder |
| `20261215000005_reminder_edits.sql` | A reworded reminder is shared by the firm's devices |
| `20261215000007_file_paths.sql` | A document names only its own stored file; a deleted file's path is noted for removal. (There is no `…000006`.) |
| `20261215000008_student_links.sql` | Revocation is final; expiry moves later only with a new token; the maker is the caller |
| `20261215000009_audit_trail.sql` | Activity is append-only for members; sensitive operations write their own line; `record_export` |
| `20261215000010_integrity.sql` | Constraints and indexes; `save_changes` (one transaction per press, refusing a save over a newer one) |
| `20261215000011_consent.sql` | Consent records, the stop list, the firm's time zone, `delete_firm` |
| `20261215000012_ai_budget.sql` | The daily AI allowance; a pending draft names only people on the student's record |
| `20261215000013_audit_fixes.sql` | A message goes to the address it was approved for; what a member made for others to get in ends when they leave; a new file record cannot take over an old stored file; the approver of a list and the skipper of a reminder is whoever did it; a student link is turned off, never erased; a student's daily file limit holds under parallel uploads; an assistant draft has a size limit; no sequence use for someone not signed in |
| `20261215000014_meeting_links.sql` | A meeting's video link (`meetings.video_link`, https only, at most 2,048 characters), who made it (`video_provider`: `manual`, `google_meet`, `zoom`) and the provider's id for it (`video_external_id`); how the firm meets (`firms.default_video_provider`, `none` by default). Columns only |

| `20261215000015_meeting_notices.sql` | `outbox.meeting_id` (a meeting of the same firm, by `(firm_id, meeting_id)`, and in the cross-firm trigger; `meetings` gains `unique (firm_id, id)` as its target); the `meeting_notice` kind; `queue_message(payload, p_meeting_id default null)` restated from `20261205000001` with only those two changes, the one-parameter version dropped |
| `20261215000016_agent_meeting_actions.sql` | `agent_proposals.kind` also accepts `change_meeting` and `cancel_meeting`. Already on the linked project |
| `20261215000017_zoom_connections.sql` | `zoom_connections`: one row per member (`firm_id`, `user_id` referencing `firm_members`, cascade on removal), the encrypted refresh token, the granted scopes, `connected_at`, `updated_at`, and `last_error` (`reconnect` when a refresh fails). Row level security on, no grants for `anon` or `authenticated` |
| `20261215000018_student_language.sql` | `students.language`: `en`, `zh-Hans` or `zh-Hant`, not null, default `en`. Messages to the student follow it. A parent keeps `parents.language` |
| `20261215000019_essay_core.sql` | `essay_versions`, `essay_comments`, `student_messages`; `documents.current_version_id`, `documents.shared_with_student`, `documents unique (firm_id, id)`; `add_essay_version`, `set_document_shared`, `set_essay_comment_resolved`, `mark_student_messages_read`; `agent_proposals.kind` also accepts `student_reply` |
| `20261215000020_essay_thread.sql` | Essay versions and comments follow the essay's folder (select, insert, `add_essay_version`, `set_essay_comment_resolved`); `essay_views` and `mark_essay_seen`; trigger `version_move_keeps_updated_at` |
| `20261215000021_meeting_transcripts.sql` | **Not pushed.** `meeting_transcripts` (composite firm keys, one `ready` and one `recording` per meeting, members read, server writes), `ready_transcript`, `recordings_to_remove` with its after-delete trigger, `students.recording_consent_at/_by/_method/_party/_parent_id`, `recording_opt_out` and `set_recording_consent`, `meetings.counselor_id` with `meetings_keep_counselor_`, `parents (firm_id, student_id, id)` unique, `counselor_profiles.auto_record`, the private `recordings` bucket (25 MB, no storage policy) |
| `20261215000022_transcript_drafts.sql` | **Not pushed.** `meeting_transcripts.condensed`, `agreements` (with `transcript_agreements_valid`), `draft_status`, `drafted_at`, `draft_error`, `ai_units` (members' select becomes a column grant without it) and their row checks, a partial index on waiting jobs; `save_transcript_drafts` and `add_transcript_ai_units` (service role only); `transcript_ai_units_week` (owners); trigger `meetings_keep_server_drafts`. Add only |
| `20261215000023_essay_workspace.sql` | **Not pushed.** Add only. `documents`: `google_doc_owner`, `google_doc_revision`, `google_doc_checked_at`, `google_doc_shared_with`, `essay_prompt_kind`, `essay_limit_unit`, `essay_deadline`. `essay_versions`: source `google`, `body_rich`, `name`; `add_essay_version_rich`, `name_essay_version`. New tables `student_stories`, `essay_plans`, `essay_points`, `saved_comments`, `workspace_links`, `essay_reviews`, `essay_review_items`. `essay_comments.review_id`, `tasks.essay_id`, `agent_messages.essay_id`; `agent_proposals.kind` also accepts `plan_note`, `essay_chat`, `essay_step`, `story`, `follow_up`. The triggers listed under Key database functions |
| `20261215000024_billing.sql` | **Not pushed.** Add only. Billing: the thirteen billing tables, their functions and policies, and `queue_message` / `cancel_message` replaced to carry an invoice. See `docs/billing/README.md`. It was `…000022` on its branch and took `…000024` when `main`, which holds another `…000022`, was merged in. |
| `20261215000025_meeting_promises.sql` | **Not pushed.** Add only. `meeting_promises` (composite firm keys to students, meetings, transcripts, tasks and parents; one per transcript and agreement index; members read, no write grant), unique `(firm_id, student_id, id)` on `tasks` and `meetings`, trigger `meeting_promises_written_`, `claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise`, internal `meeting_promise_is_decision_` and `meeting_promises_from_transcript_`, `save_transcript_drafts` replaced (same signature, the `…022` body plus the promise sync), and a backfill of promises from stored agreements of ready transcripts. See `docs/meetings/PLAN.md` |

Read Dec 6, 2026 with `npx supabase migration list --remote`: `20261215000001`–`…000020` and `…000022` are recorded on the linked project; `…000021`, `…000023` and `…000024` are not. The types generated from that project the same day hold `meeting_transcripts` with its drafting columns, so `…000021`'s tables are there although its row is not: check that before pushing it.

| `20261215000026_documents_unified.sql` | Applied on the linked project (read Dec 7, 2026 with `npx supabase migration list --remote`: local and remote identical through `…000026`). `document_types.system_key` (essays, billing) and `scope` (student, library) with the four library folders; `documents.library` (mine, firm), `drive_state`, `drive_checked_at`; `move_document`, `file_link`, `set_document_library`, `file_document` with `library`; the `mine` case in `document_is_readable` and the documents policies. See `docs/BUILD_LOG.md` |

`20261215000025_meeting_promises.sql` (branch `feat/meeting-history`) is local only: it needs `…000021` and `…000022` before it (it is numbered after `…000024`), and is pushed by one person after review.

## 15. Known limitations and roadmap

### Product limitations

- **LINE and WeChat are not connected.** They can be chosen but never send.
- **No scheduler.** Dispatch runs when the app is open (on load and after each Undo window). With the owner's "Send reminders automatically" switch on, rule reminders are queued only while the owner has Platinum open. Report schedules are recorded, not run.
- **Folder sync is limited by `drive.file`.** A linked folder sees only files picked in the Picker or created by the app, not new files dropped into it in Drive. The Picker does not work with the fake Drive.
- **Phone texting is untested on a real iPhone.** The Shortcut steps in `docs/phone-gateway/ios-setup.md` are a draft.
- **Consent and the stop list are enforced only with `TEXT_CONSENT=required`.** It is off by default; turn it on before the allowlist is lifted.
- **One firm per account**, no firm switching.
- **No realtime.** Two devices refetch on focus. A save over someone else's newer one is refused for a student's profile, a parent, a task, a meeting, a template and an essay; elsewhere the last save wins.
- **Backups are Supabase's plan**, and stored files are not in them (`docs/RECOVERY.md`). Settings, Data downloads everything a firm keeps.
- **Essay text is typed or pasted in, or written in the essay's own Google Doc** (with `ESSAY_DOCS=on`). A Google Doc made outside Platinum, and an uploaded file, are not read into the editor.
- **No student connection to Google.** Under `drive.file` a student's own connection could not open a doc the counselor's connection made without Google's file picker, so a student writes in the doc in a frame on a laptop or in Google Docs; on a phone Platinum shows the latest copy read only. Whether a second account can open such a doc has not been tried with real accounts.
- **Download my data has no plans, stories, links or reviews yet.** It has essay versions, essay comments and student messages.
- **No single list of everything waiting** across weekly texts, files to check and list drafts.
- **The sample caseload names real colleges and organizations** and should be fully invented.
- **Not yet exercised on Vercel:** background sorting after a student upload and long list drafts.
- **Zoom meetings.** A free Zoom account ends a meeting with other people after 40 minutes. Until Zoom approves a beta authorization URL, only the developer's own Zoom account can connect. Meeting calls go to `https://api.zoom.us`; whether that is always the right host for a token's `api_url` is unverified.

### Remaining milestones

From `docs/BUILD_LOG.md` and earlier build prompts:

| Milestone | Scope |
| --- | --- |
| M4c | Assistant command bar |
| M4d | Assistant file tools |
| M2 | A scheduled backstop for the dispatcher (cron) |
| M5, M6, M8, M9 | Named in the freeze plan; not described in `docs/BUILD_LOG.md` or the code. Write their scope here when it is decided |

### Where older docs and the code disagree

- `AGENTS.md` says students and parents are reached by LINE and WeChat; both are refused in code.
- `docs/BUILD_LOG.md` "Current milestone" still names M4a; the last merged work is the security and agent-speed passes. Its M4a notes describe the daily limit as assistant turns; it now counts model calls.
- `docs/BUILD_LOG.md` says the brief and brainstorm both run through `runFeature`; the brainstorm is a direct structured call in `server/agent/essay.ts`.
- The comment in `server/supabase.ts` lists the student link and dispatcher as the service role's users; the assistant, files, Google and phone code use it too.
- `SUPABASE_URL` and `SUPABASE_ANON_KEY` are not in `vite.config.ts`'s server list, so the dev server ignores them and uses the `VITE_` values.
- `src/types.ts` and `server/transport/*` comments say delivery arrives in M1 (Resend, Twilio); delivery today is Gmail and the phone.
