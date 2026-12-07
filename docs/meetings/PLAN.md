# Meeting history, promises and the student timeline: plan

Phase 1 of the brief (private prompt "meetings-history-promises"). No code here. Every path below was checked in the tree at `9977cca`. Later phases build from this; where a phase finds the code has moved, it says so in PROGRESS.md.

## 0. What exists today (read first)

- **Meetings live in the store.** `shared/caseload.ts` `loadCaseload` reads every `meetings`, `tasks`, `colleges`, `outbox` row of the firm into `AppData` (`src/types.ts:1026`). `activity` is capped at `ACTIVITY_LIMIT` = 300 rows **firm-wide** (`shared/caseload.ts:64`), so older activity is not in memory.
- **`meetings.counselor_id`** (migration `20261215000021`, line 349) with trigger `meetings_keep_counselor_`: a browser save (`current_user` `authenticated`) can never set or change it; a `security definer` function runs as the owner and is not held. `Meeting.counselorId` is mapped in `shared/caseload.ts` `meetingFrom`.
- **Agreements** are `meeting_transcripts.agreements` (jsonb, ≤ 40 items `{who, name, what, due, decided, at_seconds, quote}`, checked by `transcript_agreements_valid`; Zod `transcriptAgreement` in `shared/transcripts.ts:178`). Written only by `save_transcript_drafts(p_transcript, p_meeting_updated_at, p_ai, p_recap, p_agreements, p_complete_meeting)` (migration `…022`, service role), called from `save()` in `server/transcriptDrafts/run.ts:223`, for the transcript drafts path and the notes path (`p_ai` null). `p_agreements` null keeps the stored list.
- **Agreement and task matching today** is by title likeness, nothing stored: `shared/agreements.ts` (`matchWords`, `likeness`, `MATCH_AT` = 0.5, `matchingTask`, `lastTimeAgreed`, `agreementsText`). Used by `src/components/meeting/WhatWasAgreed.tsx`, `src/components/meeting/BriefCard.tsx:85`, `server/agent/brief.ts:136`, `server/agent/transcriptTools.ts` `listMeetingAgreements` (:284).
- **Drafted tasks are not tasks until approved.** The run writes `meetings.ai.draftTasks` (`DraftTask` with `id`, `owner`, `dueDate`, `dueDateBasis`, `at` seconds; `src/types.ts:588`). `reviewDraftTask` (`src/store/store.ts` ~1470) makes the task with `taskFromDraft` (new id, `meetingId`, `source 'ai_meeting'`, the draft's title). `useStore.getState().whenSaved()` resolves after the store's writes.
- **Transcript summaries** come from `src/services/transcripts.ts` (`useTranscripts`, `refreshTranscripts`, `watchTranscripts`; newest 500, not cancelled/replaced; `source`, `capture`, `draftStatus`, `agreements`).
- **Remind** is `src/components/ReminderComposer.tsx` (`{ student, task, onDone }`, `reminderRecipient`, `reminderDraft` in `src/services/ai.ts:436`, `sendMessage` with `taskId: task.id`, approval, 10 s hold, Undo).
- **Name clash to avoid:** "promises" already means something else: the `promises` AI feature, `src/services/promises.ts`, `MeetingAI.promises`, the `promise` detector in `src/lib/profile/notice.ts`. All new code says **meeting promise** (`meeting_promises`, `MeetingPromise`, `meetingPromises.ts`). Screen copy says "Promises".
- **Columns not there:** `tasks` has no `unique (firm_id, …, id)`; `meetings` has `unique (firm_id, id)` only (`…015`); `parents` has `unique (firm_id, student_id, id)` (`…021:227`). Colleges carry no add date in the store (`collegeFrom` drops `created_at`), and a removed college leaves no trace.

## 1. Data model (Phase 2, one migration, add only)

File: `supabase/migrations/20261215000025_meeting_promises.sql` (local files end at `…024`; Phase 2 runs `npx supabase migration list --remote`, read only, and takes one after the latest in either list). Header comment as in `…021`: what each object is, "Not pushed".

### 1.1 Keys added to existing tables
- `alter table public.tasks add constraint tasks_firm_student_id_key unique (firm_id, student_id, id);`
- `alter table public.meetings add constraint meetings_firm_student_id_key unique (firm_id, student_id, id);`

### 1.2 `public.meeting_promises`
| column | type / rule |
|---|---|
| `id` | uuid pk default `gen_random_uuid()` |
| `firm_id` | uuid not null → `firms(id)` on delete cascade |
| `student_id` | uuid not null; FK `(firm_id, student_id)` → `students(firm_id, id)` on delete cascade |
| `meeting_id` | uuid not null; FK `(firm_id, student_id, meeting_id)` → `meetings(firm_id, student_id, id)` on delete cascade |
| `transcript_id` | uuid null; FK `(firm_id, transcript_id)` → `meeting_transcripts(firm_id, id)` on delete set null (Q3, decided Dec 6: a trigger deletes the untouched ones first; touched ones stay with no transcript) |
| `agreement_index` | int null, `between 0 and 39` |
| `who` | text not null check in (`student`,`parent`,`counselor`,`other`) |
| `parent_id` | uuid null; FK `(firm_id, student_id, parent_id)` → `parents(firm_id, student_id, id)` on delete set null (`parent_id`); check `parent_id is null or who = 'parent'` |
| `name` | text null, ≤ 200 |
| `what` | text not null, 1–300 after trim |
| `due` | date null |
| `status` | text not null default `'open'` check in (`open`,`done`,`dropped`) |
| `dropped_reason` | text null, ≤ 200; check `dropped_reason is null or status = 'dropped'` |
| `task_id` | uuid null; FK `(firm_id, student_id, task_id)` → `tasks(firm_id, student_id, id)` on delete set null (`task_id`) |
| `link_kind` | text null check in (`auto`,`confirmed`,`manual`); check `(task_id is null) = (link_kind is null)` |
| `at_seconds` | int null, 0–14,400 |
| `touched_at` | timestamptz null: **added beyond the brief.** Set when a counselor changes status, links or unlinks by hand (not by an `auto` link). Drives the replacement rule (4.3). |
| `created_at`, `updated_at` | timestamptz not null default now() |
| `done_at` | timestamptz null; check `(status = 'done') = (done_at is not null)` |
| `created_by` | uuid null → `auth.users(id)` on delete set null (null when the server made it) |

Plus `unique (firm_id, id)`; check `status <> 'dropped' or task_id is null` (dropping unlinks).

Indexes: `unique index meeting_promises_one_per_agreement on (transcript_id, agreement_index) where transcript_id is not null and agreement_index is not null`; `(firm_id, student_id)`; `(firm_id, meeting_id)`; `(firm_id, task_id) where task_id is not null`; `(firm_id, due) where status = 'open'`.

**Overdue is not stored.** **A linked promise's stored status stays `open`**; what is shown follows the task (section 3). So no trigger on `tasks` is needed and a task saved by the store never touches promises.

Trigger `meeting_promises_written_` (before insert or update, `security definer`, `search_path = ''`): firm, student, meeting, created_at, created_by never change; `transcript_id` never changes; `agreement_index` may only become null; `updated_at = now()`; when `task_id` becomes null, `link_kind := null` (this is what makes the FK's `set null (task_id)` on a deleted task pass the pair check, leaving the promise open and unlinked); `done_at := now()` when status becomes `done`, null when it leaves `done`.

### 1.3 Row level security
`enable row level security`; `meeting_promises_select for select to authenticated using (public.is_firm_member(firm_id))`. No insert/update/delete policy; `revoke insert, update, delete on public.meeting_promises from authenticated, anon`. A student account or the student link is not a firm member, so it reads nothing. Writes: only the functions below and the server (service role).

### 1.4 Functions
All `security definer`, `set search_path = ''`, `revoke all … from public, anon`; member ones `grant execute … to authenticated, service_role`; internal ones revoked from `authenticated` too. Each member function: `auth.uid()` null → `42501` "Sign in first."; row missing → `P0002`; `not public.is_firm_member(row.firm_id)` → `42501` (same message as missing, so another firm's id tells nothing).

- `meeting_promise_is_decision_(p jsonb) returns boolean` (immutable, internal): the decision rule of 4.2, mirrored in TS.
- `meeting_promises_from_transcript_(p_transcript uuid) returns integer` (internal): the sync of 4.3; returns rows inserted.
- `save_transcript_drafts(...)` **`create or replace`, same six arguments, same body** as `…022` plus, after the agreements update: `if p_agreements is not null then perform public.meeting_promises_from_transcript_(t.id); end if;`. Same signature, so the server call and grants stay; an old database with new code, or the reverse, still drafts.
- `claim_meeting(p_meeting uuid) returns jsonb` `{ counselor_id, updated_at }`: meeting in the caller's firm; `counselor_id` already the caller → answer as is (a second press is harmless); already someone else → `PT409` "This meeting already has a counselor."; else `update meetings set counselor_id = auth.uid()`. It does not touch billing's `meeting_counselors` (Q4).
- `set_promise_status(p_promise uuid, p_status text, p_reason text default null) returns jsonb` (the row): status in the three (`22023`); `done` on a linked promise → `22023` "Mark its task done." (the screen marks the task, section 3); `dropped` → `task_id`, `link_kind` null, reason trimmed, empty → null, > 200 → `22023`; `open` clears the reason; `touched_at = now()`.
- `link_promise(p_promise uuid, p_task uuid, p_kind text) returns jsonb`: kind in the three; task must be this student's (`select … from tasks where firm_id and student_id and id` else `22023` "Choose a task of this student."); a dropped promise → `22023`; sets `task_id`, `link_kind`, `status = 'open'`, clears `done_at`; `touched_at = now()` unless kind `auto`. A task may carry several promises.
- `unlink_promise(p_promise uuid) returns jsonb`: `task_id`, `link_kind` null; `touched_at = now()`.

### 1.5 Backfill (in the migration, after the functions)
`select public.meeting_promises_from_transcript_(id) from public.meeting_transcripts where status = 'ready' and agreements is not null and jsonb_array_length(agreements) > 0;` Replaced transcripts are skipped (their meeting has a ready one, or had). No task links are made (the link is "same run", which is past); the suggestions of 5.2 offer them.

### 1.6 Types and access
- `src/lib/database.types.ts` by hand: the table (Row/Insert/Update/Relationships), the four member functions' Args/Returns.
- `docs/access.json` (then `npm run docs:access`): `tables.meeting_promises` select firm for owner/counselor, `none` for students/anonymous, insert/update/delete `none` for all; `functions`: `claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise` allowed (owner, counselor), refused (student_account, student_link, anonymous); `meeting_promises_written_`, `meeting_promises_from_transcript_`, `meeting_promise_is_decision_` internal; `save_transcript_drafts` note gains "and the meeting's promises from them". No route is added (section 6).

## 2. Shared, pure code

`shared/meetingPromises.ts` (browser and server, no database, no model):
- `MeetingPromise` type, `PROMISE_COLUMNS`, `meetingPromiseRow` (Zod loose object), `promiseFrom(row)`, `promisesFromRows(rows)` (a row that does not read is left out).
- `PromiseState = 'open' | 'overdue' | 'done' | 'dropped'`; `promiseState(p, task | undefined, today)` (section 3); `promiseDue(p, task)` = `p.due ?? task?.dueDate`.
- `isDecision(a: TranscriptAgreement)`: the TS twin of `meeting_promise_is_decision_` (4.2).
- `sameMoment(p, draft: DraftTask)` and `autoLinks(promises, meetings, tasks)` (5.1); `suggestedTask(p, tasks, notSame)` (5.2).
- `promiseCounts(list, tasks, today)` → `{ agreed, open, overdue, done, dropped }` and `countsText` ("3 agreed · 1 open · 1 overdue", parts at 0 left out except agreed).
- `promiseWho(p, student)` → "Ines", the parent's name (from `parent_id`, else `name`), "You", "Everyone".
- `PAGE_FIRST = 5`, `PAGE_MORE = 20`, `paged(list, shown)`: the 5-then-More rule for History and the timeline.

## 3. Status: what the counselor sees

`promiseState(p, task, today)`:
1. `status = 'dropped'` → dropped.
2. Linked and the task is in the store: task `done` → done; otherwise overdue when `promiseDue < today`, else open.
3. Linked but the task is not in the store (deleted before the FK cleared it, or not loaded) → as unlinked.
4. Unlinked: `done` → done; `open` → overdue when `due < today`, else open (no date: never overdue).

"Today" is `todayISO()` in the browser (as `src/lib/today.ts` does) and `firmToday` on the server (assistant). Both sync directions follow from computing, not storing: task done → promise done; task reopened → open, or overdue when its date has passed. Pressing **Done** on a linked promise marks its task done through the store (`updateTask` progress, logged as now); on an unlinked one it calls `set_promise_status(…,'done')`. **Reopen** on an unlinked done promise calls `set_promise_status(…,'open')`; on a linked one it reopens the task. **Drop** (optional reason) calls `set_promise_status(…,'dropped', reason)`, which unlinks; the task is left as it is.

## 4. Promises from agreements

### 4.1 Mapping one agreement to a row
`who`, `name` (trimmed, empty → null), `what`, `due`, `at_seconds` copied; `agreement_index` = its position; `transcript_id`, `meeting_id`, `student_id`, `firm_id` from the transcript; `parent_id` when `who = 'parent'` and `lower(trim(name))` equals exactly one of the student's parents' `lower(name)` or its first word; `created_by` null.

### 4.2 Decision or to-do (the judgement, deterministic, no model)
A stored agreement is created **`done`** only when it is a decision: `decided = true` **and** `due` is null **and** `what` (lower-cased, leading "we ", "will ", "to " set aside) **starts with a decision word**: `apply|applying|focus|keep|stay|stick with|skip|drop|not |no |don't|won't|go with|choose|chose|use|prioriti[sz]e|aim for|target|prefer|decided|agreed`. Everything else is a to-do and starts **`open`**: anything with a date, anything left undecided ("still open" items are open questions to follow up), anything starting with an action verb ("send", "write", "book"...), any text in Chinese (no word list; open is the safe side). Why this way: a wrongly "done" promise hides work, a wrongly "open" one costs one press of Done. The same rule runs in SQL (backfill and every save) and in TS (`isDecision`); `test-consent-db` runs both over the same twenty invented lines and requires equal answers.

### 4.3 Sync of one transcript's list (`meeting_promises_from_transcript_`)
Runs on every `save_transcript_drafts` with agreements (new drafts, "Draft again", the notes path) and in the backfill. For transcript T of meeting M:
1. **Untouched** promises of M (`touched_at is null and task_id is null`) from T or from any other transcript of M are deleted. A promise linked automatically counts as touched for this rule (it has a task).
2. **Touched** promises of M stay; those from T get `agreement_index = null` (frees the unique index; they keep `transcript_id`).
3. Each agreement of T is inserted, except one whose `(who, normalised what)` equals a kept promise of M (lower-cased, spaces squashed, trailing punctuation dropped), so a redraft does not double a promise the counselor already handled.
A replaced transcript's promises are therefore replaced only when the new transcript's agreements are saved; a run with no allowance left (`p_agreements` null) keeps the old ones.

### 4.4 Server code (Phase 3)
No new call and no new route: the sync happens inside the existing save. `server/transcriptDrafts/run.ts` gains only a count in the existing `log.info('transcript drafted', …)` (`promises`: number, never text) if the RPC answers it; it does not today, so Phase 3 may leave the server untouched. The server never links: the task does not exist until the counselor approves.

## 5. Linking

### 5.1 Automatic (`link_kind 'auto'`)
When the counselor approves a drafted task, its promise is linked. `sameMoment(p, draft)`: `draft.owner === p.who` (never `other`), `likeness(p.what, draft.title) >= MATCH_AT`, and either `draft.dueDateBasis === 'stated' && draft.dueDate === p.due` or both times set and `|draft.at - p.at_seconds| <= 15`. `autoLinks(promises, meetings, tasks)` finds, for each open, untouched, unlinked promise of transcript T: meeting M with `ai.auto.transcriptId === T`, its approved draft D with `sameMoment`, and the task with `meetingId === M.id`, `source === 'ai_meeting'`, `title === D.title`; one draft pairs with one promise (the closest in time). `src/services/meetingPromises.ts` runs it after each promise read and after the store's tasks change (`await whenSaved()` first, then `link_promise(…,'auto')`). It is idempotent, so a closed tab only delays it; a task renamed before the next look falls back to a suggestion.

### 5.2 Suggested
`suggestedTask(p, tasks, notSame)`: for an open, unlinked promise; tasks of the same student, not done; same owner kind (`other` matches any); `likeness >= MATCH_AT`; when both have dates, within 7 days; not in `notSame`; best likeness, then nearest date. Shown as "Looks like the task “X”. Link · Not the same". Link → `link_promise(…,'confirmed')`. "Not the same" is remembered on the device: `localStorage` under `scopedKey('platinum.promises.notSame.')` (`src/lib/deviceData.ts:75`), a list of `promiseId:taskId`, last 500, cleared with the device data like `dismissTranscript` (`src/services/transcripts.ts:211`).

### 5.3 By hand
- **Link to task…**: a dialog listing the student's tasks not done (title, owner, date), the suggestion first → `link_promise(…,'manual')`.
- **Make a task**: `addTask` in the store with the promise's owner (`counselor` for `other`), `ownerParentId` = `parent_id`, title = `what` (cut to the task title limit), due = `due` or 7 days from today, category `planning`, `source 'counselor'`, `meetingId`; then `await whenSaved()` and `link_promise(…,'manual')`. If the link fails the task stays and the promise shows the suggestion.
- **Unlink**: `unlink_promise`.

## 6. Every new action

No new Vercel function and **no new route action**: the browser calls the four member functions with the signed-in client (as `set_recording_consent` is called from `src/services/transcripts.ts:89`), and the server's only write is inside `save_transcript_drafts`. The assistant change is to an existing tool. So `docs/access.json` gains the table and seven functions (1.6), plus a note change on `POST /api/agent` for the tool.

`src/services/meetingPromises.ts` (browser), modelled on `src/services/transcripts.ts`:
- `useMeetingPromises` (zustand, existing library): `{ loaded, failed, byId }`; `refreshPromises()` reads `PROMISE_COLUMNS` of the firm, newest 2,000, a missing table (`42P01`/404, `tableMissing`) reads as empty, not failed; cleared on `onDeviceCleared`.
- Read on load and focus from `watchTranscripts` (one more call there), and after a transcript's drafting turns `ready` (`showServerDrafts`).
- `claimMeeting(id)`, `setPromiseStatus(id, status, reason?)`, `linkPromise(id, taskId, kind)`, `unlinkPromise(id)`: `supabase.rpc`, Zod-checked answer (`promiseFrom`), patch the store; errors as one sentence to show. After `claimMeeting`, `useStore.getState().reload(true)` so `Meeting.counselorId` is fresh.
- `makeTaskForPromise(p)`, `notSame(p, task)`, `promisesForExport(firmId, studentId?)`.

Assistant (Phase 5): `server/agent/transcriptTools.ts` `listMeetingAgreements` also reads `meeting_promises` as `ctx.user` (`firm_id = ctx.firmId`, locked student) and adds per line `promise: open | overdue | done | dropped`, due, `task: "<title>" (linked)` or `no task`; with no promise rows (table missing, or a line without a row) it keeps today's `lastTimeAgreed` answer. `open: true` keeps open and overdue. Read only; no new proposal kind; the tool's description in `toolDefinitions` changes words only. `server/agent/brief.ts` "Last time you agreed" uses promise states when the rows are there.

## 7. Screens

### 7.1 History (Phase 4)
- `src/screens/counselor/Meetings.tsx`: `VIEWS` gains `{ key: 'history', label: 'History' }` (after Calendar; `?tab=history`); the panel renders `<History />`.
- `src/screens/counselor/meetings/History.tsx` (new) and `src/lib/meetingHistory.ts` (new, pure):
  - `historyRows(data, transcripts, promises, me, today)`: meetings with `counselorId === me` or no `counselorId`, past (`status === 'completed'` or `date < today`), newest first (date, time).
  - `captured(meeting, summary)`: `recorder`+`mic` "Recorded, microphone only"; `recorder`+`mic_and_tab` "Recorded with call audio"; `upload_audio`/`upload_text` "Uploaded"; `zoom_cloud` "Zoom"; `meet_drive` "Meet"; `paste` or `meeting.transcript` without a transcript row "Notes only"; else "None". Icon (lucide) `aria-hidden` plus the words (visible on desktop, `sr-only` on phones).
  - `followUp(meeting)`: `pendingInMeeting > 0` "Drafts waiting"; recap approved "Recap sent"; a parent update approved "Parent update sent"; both → both words; else "No follow-up yet".
  - Promise cell: `countsText`, overdue in the bad colour with its word.
  - `studentLine(...)`: "Last met N days ago · M meetings · K promises open" (K = open + overdue).
- Search on top: "Find a student…", a combobox over the counselor's students (those with a meeting in the list, from the store; `role="combobox"`, `aria-expanded`, arrow keys, Enter, Escape). Choosing one filters and shows a chip with × ("Clear student"). The choice lives in `?student=`.
- The table: columns Date and time · Student · Length · Captured · Follow-up · Promises; on 390 px each row becomes two lines (date + student; the rest as a caption). `PAGE_FIRST` rows, then a "More" button under the last row adds `PAGE_MORE`; it says how many are left. Unclaimed rows: "No counselor set" and a **Claim** button (`claimMeeting`; busy, then the row is yours; a `PT409` answer says someone else claimed it and refreshes).
- A row opens `/app/students/:id?tab=meetings&meeting=:mid`: `MeetingsTab` reads `?meeting=` into `viewing` and scrolls the card into view (Phase 4 adds this to today's tab; Phase 6 keeps it). The card shows today's `MeetingReport`/`MeetingReview`: transcript, drafts and what was approved, What was agreed with times; messages sent from it: Phase 4 adds "Sent from this meeting" (outbox rows of the student whose `kind` is `meeting_recap` sent on or after the meeting day until the next meeting, and approved parent updates).
- Empty states: no past meetings "No meetings held yet."; a chosen student with none "No meetings with Ines yet."; no match in the search "No student matches “…”".
- Students table (`src/components/StudentTable.tsx`): a `<Heading id="meeting" label="Days since last meeting">` column; the sort key `meeting` already exists (`src/lib/studentViews.ts:40`, `lastMeetingText`). Student page header (`src/screens/counselor/StudentPage.tsx:58`): the facts line gains "Last met N days ago" or "No meetings yet".

### 7.2 Promises on screen (Phase 5)
- `src/components/meeting/Promises.tsx` (new): `PromiseRow` (who · what · due or "No date said" · state word with colour and text, link state "Task: X" / suggestion line, actions in a "More" menu on phones), `DropDialog` (reason ≤ 200, optional), `LinkTaskDialog`, `PromiseRemind` (modal around `ReminderComposer`).
- Actions per row: Done / Reopen; Remind (only `who` student or parent, and a date or a linked task); Open meeting; on the student tab and meeting view also Link to task… / Make a task / Unlink / Drop.
- **Remind**: a linked promise opens `ReminderComposer` with its task. An unlinked one with a date opens it with `promiseAsTask(p)` (title `what`, owner, `ownerParentId`, `dueDate = due`) and a new optional prop `promiseId` so `sendMessage` gets no `taskId` (the outbox must not carry an id that is not a task). It drafts like any reminder and goes through approval, the hold, Undo and the allowlist; nothing is sent by the press.
- Today (`src/screens/counselor/Today.tsx`, `src/lib/today.ts` `promisesDue(data, promises, me, today)`, `src/components/today/PromisesDue.tsx`): "Promises due this week": promises of meetings whose `counselorId === me`, overdue first (oldest date first), then due in the next 7 days; each line who, what, when, the student, Done / Remind / Open meeting; hidden when empty and on an empty firm. In the main column after Follow-ups on a laptop, after Follow-ups on a phone.
- Student Meetings tab: "Open promises" at the top of the main column (open and overdue; all actions).
- `src/components/meeting/WhatWasAgreed.tsx`: each line takes its promise (by `transcript_id`, `agreement_index`) and shows state, link and the actions; with no rows it renders as today.
- `BriefCard.tsx` "Last time you agreed": the state from promises (Done / Open / Overdue / Dropped), falling back to `lastTimeAgreed`.

### 7.3 Timeline (Phase 6)
- `src/screens/counselor/student/MeetingsTab.tsx` main column becomes `<MeetingTimeline student={…} />` (new file `src/screens/counselor/student/MeetingTimeline.tsx`): open promises on top, then held meetings newest first as cards (date, length, attendees when the transcript or meeting says so, else left out; two-line recap from the approved recap, else the draft's summary marked "Draft"; its promises with state; View opens today's report/review in place; Edit/Delete as today), `PAGE_FIRST` then More. The side column stays (BriefCard, Also scheduled).
- Between each pair, and above the newest ("Since the last meeting"), a "Between meetings" strip from `src/lib/meetingTimeline.ts` `betweenMeetings(gap, inputs)` (section 8). Each item links to its place (task → `?tab=tasks&task=`, college list → `?tab=colleges`, essay → its workspace, profile → `?tab=profile`, message → `/app/messages?student=`). An empty gap says "Nothing recorded between these meetings."
- "Summary for a handover or a parent question": a button above the timeline opens `src/components/meeting/TimelineSummary.tsx`, a dialog with `timelineSummary(...)` plain text in a read-only textarea, Copy, and "Review before sharing. Promises and notes are for counselors." Built in code; nothing sent; no model.

## 8. "Between meetings" from existing data

Gap between held meetings A (older) and B: by timestamp `[A start + duration, B start)` (start = date + time in the firm's time zone, `firmTimeZone`), and for date-only fields `[A.date, B.date)`. The newest gap runs to now. Sources, all read as the signed-in member:
| change | source | rule |
|---|---|---|
| Tasks added | `data.tasks` `createdOn` | in the date range, except tasks with `meetingId === A` (shown on A's card as "from this meeting") |
| Tasks completed | `data.tasks` `completedOn`, `completedBy` | in the date range; "Done by the student/parent/you" |
| College list | `colleges.created_at` (Phase 6 adds `addedAt` to `CollegeApp` in `shared/caseload.ts` `collegeFrom`); `college_list_drafts` `approvedAt` (`data.collegeListDrafts`) | "Added X, Y"; "Approved a college list draft". Status changes and removals are not recorded anywhere: not shown (R7) |
| Essay versions | `essay_versions` (`document_id, source, created_at`), read per student (`src/services/timelineReads.ts`, new, limit 500), **kept only for documents in `data.documents`** (so an owner-only document never shows) | "Essay “title”: 3 versions saved (student 2, you 1)" |
| Profile changes | `activity` rows of the student, read per student (same service, newest 1,000; the store's 300 firm-wide rows are not enough), whose `text` matches `/updated the profile: /`, `/^Profile updated: /`, `/^Approved profile change from the assistant: /` (written by `src/store/store.ts` 1068, 1590, 1678) | the field part only, e.g. "SAT", "Majors" |
| Messages sent | `data.outbox` `sentAt`, `kind`, `toName`, `channel` | "Recap to Ines (email)", count when more than 3 of a kind |

No AI call, nothing from another counselor's private data (counselor profiles, personal Google calendars, drafts in `message_drafts` are not read). `timelineSummary` uses the same inputs: per meeting date, title, length, recap summary (approved only; a draft is left out of the summary), what was agreed with state, then the between-meetings lines; plain text; the student's name; no quotes from transcripts, no notes (`ai.notes`), no counselor profile.

## 9. Export, deletion, isolation

- "Download my data": `src/lib/exportData.ts` `promisesCsv` → `promises.csv` (Student, Meeting, Meeting date, Who, Name, What, Due, Shown as, Dropped reason, Linked task, Link, Done at, Created); `src/services/exportDownload.ts` reads `promisesForExport`, read-me line "promises.csv holds what was agreed in meetings and where each stands." (or "could not be read"); both the firm and the one-student download. `scripts/test-export.ts`.
- Deletion: cascades from firm, student and meeting (FKs); a deleted transcript deletes only its untouched promises, the touched ones stay with no transcript (Q3, decided); a deleted task leaves the promise open and unlinked (FK `set null` + trigger); a deleted parent clears `parent_id`. Nothing in `delete_firm` lists tables, so nothing to add there; `scripts/test-deletion.ts` and `test-consent-db` check each.
- Isolation: `scripts/test-isolation-offline.ts` seeds a `meeting_promises` row per firm (map at :139, list at :365); `scripts/test-accounts-db.ts` adds the table to the filled list (:559) and checks a student account and a student link read none and cannot call the four functions; `scripts/test-access.ts` passes once `access.json` has them.
- Counselors only: never on `/me`, the student page, `server/student*`, `api/student.ts`, or a family-message builder. `scripts/test-transcripts.ts`' student-side guard gains `meeting_promises`/`meetingPromises` (not the bare word "promise", which the student side may use).

## 10. Phases and the files each touches

- **2 Data**: `supabase/migrations/20261215000025_meeting_promises.sql`; `src/lib/database.types.ts`; `docs/access.json`, `docs/ACCESS.md`; `scripts/test-consent-db.ts` (PGlite chain: keys, checks, RLS, each function's refusals, claim, backfill and decision rule parity, sync and replacement, task/parent/student/transcript deletion), `scripts/test-isolation-offline.ts`, `scripts/test-accounts-db.ts`, `scripts/test-export.ts`; `src/lib/exportData.ts`, `src/services/exportDownload.ts` (promises.csv, reading through a small `promisesForExport`); `shared/meetingPromises.ts` (types, row parsing, `isDecision` only).
- **3 Promises from drafting**: `shared/meetingPromises.ts` (state, `sameMoment`, `autoLinks`, suggestions, counts); `src/services/meetingPromises.ts`; `src/services/transcripts.ts` (refresh hook); `src/components/Layout.tsx` only if the watch must start there; `scripts/test-meeting-history.ts` (new, added to `test:notes`) with creation, auto-link, suggestions, sync both ways, drop/unlink, replacement, task deletion (the SQL parts in `test-consent-db`).
- **4 History**: `src/screens/counselor/Meetings.tsx`, `src/screens/counselor/meetings/History.tsx`, `src/lib/meetingHistory.ts`, `src/screens/counselor/student/MeetingsTab.tsx` (`?meeting=`), `src/components/StudentTable.tsx`, `src/screens/counselor/StudentPage.tsx`, `src/lib/pageHelp.ts` (History words), `scripts/test-screens.ts` / `scripts/check-contrast.ts` if they list pages.
- **5 Promises on screen**: `src/components/meeting/Promises.tsx`, `src/components/ReminderComposer.tsx` (`promiseId`), `src/components/today/PromisesDue.tsx`, `src/lib/today.ts`, `src/screens/counselor/Today.tsx`, `src/components/meeting/WhatWasAgreed.tsx`, `src/components/meeting/BriefCard.tsx`, `server/agent/brief.ts`, `server/agent/format.ts`, `server/agent/transcriptTools.ts`, `server/agent/toolDefinitions.ts` (words), `scripts/test-assistant.ts`, `docs/access.json` note.
- **6 Timeline**: `src/screens/counselor/student/MeetingTimeline.tsx`, `src/screens/counselor/student/MeetingsTab.tsx`, `src/lib/meetingTimeline.ts`, `src/services/timelineReads.ts`, `src/components/meeting/TimelineSummary.tsx`, `shared/caseload.ts` + `src/types.ts` (`CollegeApp.addedAt`).
- **7 Close-out**: `scripts/test-meeting-history.ts` complete, `docs/CLICK_THROUGH.md`, `docs/OVERVIEW.md` (5, 6, 10, 14: migration Not pushed), `docs/BUILD_LOG.md` ("For William"), the private brief.

## 11. Risks

- R1. **Decision rule misjudges.** A decision kept open costs a press; a to-do marked done hides work. The word list is narrow on purpose; Chinese is always open. Measured only on invented lines.
- R2. **Auto-link is a browser step.** It runs after approval and on later reads; until a member's page runs it, the promise shows a suggestion. If the task's title changes before that, it stays a suggestion.
- R3. **`save_transcript_drafts` is replaced** in a new migration. Its body must be copied exactly from `…022` plus the one call; `test-consent-db`'s existing checks of that function must still pass unchanged.
- R4. **Deploy order.** Code before the migration: the promise read gets "table missing" and every screen falls back to today's agreements view; the RPCs are not offered. Migration before code: promises are made by saves and shown nowhere until the code ships. Both safe.
- R5. **Store size.** 2,000 promises read at once; a firm past that sees the newest. History and the timeline use the store's meetings (all of them) and the transcript summaries' newest 500: an older meeting's Captured may read "None" (Phase 4 says "Not known" when the meeting is older than the oldest summary).
- R6. **Activity and essay reads per student** are new reads on the student's Meetings tab; they fail quietly ("Changes between meetings could not be read") and never block the timeline.
- R7. **College history is thin.** Adds and approved drafts only; removals and status changes leave no trace without a new log (out of scope).
- R8. **Time zone.** Overdue uses the device's day in the browser, the firm's on the server; near midnight they can differ for an hour or two.
- R9. **Claim race.** Two members claim at once: the function serialises with the row update (`where counselor_id is null`), the second gets `PT409`.
- R10. **Leaks.** Promise text came from a transcript; Remind puts the promise's words into a reminder draft, which the counselor reads and approves. The summary dialog's text is copied by a person. The guard in `test-transcripts` covers the student side.
- R11. **Naming clash** with the older `promises` feature (section 0); a later agent grepping "promise" must not change it.

## 12. Questions (with the recommended answer, taken unless told otherwise)

- Q1. Should a linked promise's stored `status` copy its task's? **No**: computed (section 3), so no trigger on `tasks` and one truth.
- Q2. Done on a linked promise: refuse, or mark the task done? **Mark the task done** from the screen; the function refuses `done` for a linked row so nothing disagrees.
- Q3. Deleting a transcript: keep its promises? ~~Delete them (cascade)~~ **Decided by Aaron, Dec 6:** delete only the untouched ones; touched ones (status changed, linked or unlinked by hand) stay with `transcript_id` null.
- Q4. Should `claim_meeting` also fill billing's `meeting_counselors`? **No**: hours are billing's; out of scope.
- Q5. Should an undecided agreement ("still open") be a promise at all? **Yes, open**, with its "Not decided then" note kept in the row's words on screen ("Still open in the meeting").
- Q6. "Days since last meeting" in the Students table: a new column, or rename the hidden `meeting` sort? **Add the column** with that sort key; the text stays "12 days ago".
- Q7. Backfill links: link existing approved tasks by likeness in SQL? **No**: suggestions offer them with one press.
- Q8. A meeting someone else claimed: show in my History? **No** (decided by Aaron: mine plus unclaimed).
- Q9. Make a task with no date said: what date? **7 days from today**, shown in the dialog before saving, editable.
