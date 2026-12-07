# Meeting history, promises and the student timeline: progress

Branch: feat/meeting-history (from origin/main 9977cca). Brief: ~/Documents/platinum-private/prompts/meetings-history-promises.md


## Phase 1: plan (done, this commit)

**Done.** `docs/meetings/PLAN.md` (no code): what exists today with paths; the `meeting_promises` table (columns, composite keys, checks, indexes, RLS), new keys on `tasks` and `meetings`, the trigger, `claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise`, the internal sync and decision functions, `save_transcript_drafts` replaced with the same signature, the backfill; shared pure code; status rules; creation from agreements and the decision judgement; auto-link, suggestions, manual links; the browser service (no new route action); History, promises on screen, the timeline (files, states); "between meetings" sources; export, deletion, isolation; files per phase; risks R1–R11; questions Q1–Q9. A short BUILD_LOG entry. Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0) and check:bundle passed before the commit.

**Decisions.**
- D1. Migration `20261215000025_meeting_promises.sql` (local files end at …024; Phase 2 confirms against the remote list).
- D2. One column beyond the brief: `touched_at` (set by hand changes, not by an auto link); it drives the replacement rule.
- D3. A linked promise's stored status stays `open`; what is shown is computed from its task. Done on a linked promise marks the task done; the function refuses `done` on a linked row.
- D4. Promises are made inside `save_transcript_drafts` (create or replace, same six arguments) by an internal SQL sync, also used by the backfill. No new server call or route action.
- D5. Auto-link happens in the browser when a drafted task is approved (the task does not exist before), idempotently via `autoLinks` + `link_promise(…,'auto')`.
- D6. Decision vs to-do: done only when decided, no date, and the text starts with a decision word (list in PLAN 4.2); everything else, and all Chinese, is open. Same rule in SQL and TS with a parity check.
- D7. New code is named "meeting promise" to avoid the older `promises` feature.

**Left.** Phases 2–7 as in PLAN section 10.

## Phase 2: data (done, commit 01e1315)

**Done.** `supabase/migrations/20261215000025_meeting_promises.sql` (add only, **not pushed**): unique `(firm_id, student_id, id)` on `tasks` and `meetings`; `meeting_promises` (PLAN 1.2 columns incl. `touched_at`, checks, composite FKs, indexes, the one-per-agreement unique index); trigger `meeting_promises_written_`; RLS (members select; no write grant); `meeting_promise_is_decision_`, `meeting_promises_from_transcript_` (internal); `save_transcript_drafts` create-or-replace (022 body + the sync when `p_agreements` is given); `claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise` (members); the backfill. `shared/meetingPromises.ts` (type, `PROMISE_COLUMNS`, row parsing, `isDecision`, `promiseState`, `promiseDue`). `src/services/meetingPromises.ts` (`promisesForExport` only). `promises.csv` in "Download my data" (firm and one student; read-me line) via `src/lib/exportData.ts` `promiseFiles`. `docs/access.json` + `docs/ACCESS.md`; `src/lib/database.types.ts` by hand. Checks: new `scripts/test-meeting-promises-db.ts` (73 PGlite checks, in `test:notes`): backfill (chain to …024, seed, then …025), SQL/TS decision parity over 20 invented lines, RLS and grants, table rules, claim, status/link/unlink and their refusals, drafting sync and replacement, task/parent/transcript/meeting/student/firm deletion. Also `test-isolation-offline` (seed override, classed as shared, four function calls), `test-access` (seed + calls), `test-accounts-db` (filled table, four student refusals), `test-transcripts` (student side never names meeting promises), `test-export` (promises.csv). Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0), check:bundle pass.

**Decisions.**
- D8. Number confirmed: this worktree is not linked, so `npx supabase migration list --linked` was run read only from the main checkout (`~/Documents/Platinum`): remote ends at `20261215000024`, as do local files. No other worktree has a `…025`.
- D9. The PGlite checks are a new file, `scripts/test-meeting-promises-db.ts`, not `test-consent-db` (PLAN said the latter): it needs the chain stopped at …024 to test the backfill on existing agreements, and keeps the consent file on its topic.
- D10. The sync empties `agreement_index` on every kept promise of the meeting (not only T's), then a kept promise **of T** that matches a new line (same who, same words after lower-casing, squashing spaces, dropping end punctuation) takes that line's new index, so "Draft again" keeps lines and promises paired. A kept promise of an **older** transcript that matches stands for the line (no new row) but has no index: Phase 5's What was agreed must match those by (who, normalised what) or list them as "kept from an earlier draft".
- D11. Another firm's row and a missing row are refused alike: `42501` with the same words ("That meeting/promise is not in your firm."), as `set_recording_consent` does (PLAN said `P0002` for missing).
- D12. `link_promise` refuses a dropped promise ("Reopen this promise first.") and clears `dropped_reason`; the stored status becomes `open`.
- D13. `promiseState`/`promiseDue` are in `shared/meetingPromises.ts` already (the export's "Shown as" needs them); Phase 3 adds the rest of PLAN section 2 there.
- D14. Parent match: the said name equals exactly one of the student's parents' whole name or first word (case-insensitive); otherwise `parent_id` is null and `name` keeps what was said.

**Left.** Phases 3–7 as in PLAN section 10. For Phase 3: `src/services/meetingPromises.ts` is the place for `useMeetingPromises`, the RPC wrappers and `makeTaskForPromise`; the RPCs answer `to_jsonb(row)` (read with `promiseFrom`), `claim_meeting` answers `{ counselor_id, updated_at }`.

**Questions (recommended answer taken).**
- Q10. Should `claim_meeting` write an Activity line? ~~No for now~~ **Decided by Aaron, Dec 6: yes**, and promise changes too (see "After phase 7").
- Q11. A decision-word line like "Keep working on the essay" is made done. Narrow the list (drop "keep")? **No** until real lines show it; the counselor reopens with one press (R1).

## Phase 3: promises from drafting (done, commit df941ad)

**Done.** Creation and replacement were already in SQL (Phase 2, inside `save_transcript_drafts`); this phase adds the rest in code:
- `shared/meetingPromises.ts`: `sameMoment`, `autoLinks`, `suggestedTask` + `notSameKey`, `doneStep`/`reopenStep` (status both ways), `withoutTasks` (deleted task), `taskForPromise` (Make a task), `promisesWhere`, `promiseCounts`/`countsText`, `promiseWho`, `PAGE_FIRST`/`PAGE_MORE`/`paged`.
- `src/services/meetingPromises.ts`: `useMeetingPromises` (`loaded`, `failed`, `available` (false before the table exists), `byId`, `notSame`), `refreshPromises`, `runAutoLinks` (after `whenSaved()`, `link_promise(…,'auto')`, ≤ 3 tries per pair per session), `watchPromises` (follows the store's tasks: a deleted task unlinks locally, any task change re-runs auto-links after 500 ms), `setPromiseStatus`, `linkPromise`, `unlinkPromise`, `dropPromise`, `markPromiseDone`, `reopenPromise`, `makeTaskForPromise(p, { title?, dueDate? })`, `claimMeeting`, `markNotSame`, hooks `useStudentPromises(studentId)`, `useMeetingPromisesOf(meetingId)`, and `promisesForExport` (as before).
- `src/services/transcripts.ts`: `watchTranscripts` starts `watchPromises` and reads promises on load and focus; `showServerDrafts` reads them after the reload. `src/store/store.ts`: `addTask` answers the new id; `NewTask` takes `meetingId`. `src/lib/deviceData.ts`: key `platinum.promises.notSame.` (personal).
- Checks: new `scripts/test-meeting-history.ts` (65 pure checks, in `test:notes`): same moment, auto-links (touched, other transcript, pending draft, unsaved task, hand-made task, idempotent, one draft one promise), suggestions and Not the same, status both ways, Done/Reopen steps, drop/unlink as shown, deleted task, Make a task, counts, who, paging, and source guards (writes only by RPC, auto-link waits for saves, read with transcripts, device key personal). `scripts/test-meeting-promises-db.ts` +6 (79): drafting → TS `autoLinks` → `link_promise auto` in PGlite, task done/reopened → shown done/overdue, redraft keeps the auto-linked one and replaces the untouched one, drop unlinks and leaves the task. `scripts/test-device-data.ts` knows the new file. Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0), check:bundle pass.

**Decisions.**
- D15. `addTask` now returns the new task's id (as `addMeeting` does) and `NewTask` accepts `meetingId`, so Make a task can link the task it made. No other caller changes.
- D16. `sameMoment` also compares the draft's `original` title (a draft reworded before approval still pairs); a date counts only when `dueDateBasis === 'stated'`. `autoLinks` pairs one draft with one promise (closest `at`, then most alike) and never pairs a task already carrying an `auto` link again.
- D17. The promise read is not on the transcripts' 15-second poll (load, focus, and after drafts are shown only). `Layout.tsx` untouched: the watch starts inside `watchTranscripts`.
- D18. No server change: the RPC answers no count, so the drafting log line is unchanged (PLAN 4.4 allowed this).
- D19. Pure checks in `scripts/test-meeting-history.ts` (PLAN 10), the SQL round trip in `scripts/test-meeting-promises-db.ts` (D9), not `test-consent-db`.

**Left.** Phases 4–7. Phase 4/5 screens: use `useMeetingPromises((s) => s.available)` to decide whether to show promise actions (fallback to today's agreements view when false); `suggestedTask(p, tasks, useMeetingPromises.getState().notSame)`; `promiseState(p, taskOf(p.taskId), todayISO())`; Make a task's dialog shows `taskForPromise(p, today).dueDate` and passes edits to `makeTaskForPromise`. Phase 7: `docs/OVERVIEW.md`, BUILD_LOG.

**Notes.** Two unrelated checks flaked once each in `test:notes` and passed on rerun: `test-billing-student-hours` ("nothing about hours reaches a log line", a rate-limit warn line) and `test-billing-link` ("a second send revokes the earlier link"). Not touched.

**Questions (recommended answer taken).**
- Q12. Make a task's category: always `planning`, or guess from the words (essay, testing…)? **planning** (PLAN 5.3); the counselor can change it.
- Q13. Should an auto-link run for every member's tab (any member may link another counselor's meeting's promise)? **Yes**: it is idempotent and only links the drafted task that member's firm approved; restricting to the meeting's counselor would delay links when a colleague approves.

## Phase 4: the History tab (done, commit 64702b9)

**Done.**
- `src/lib/meetingHistory.ts` (new, pure): `historyMeetings` (mine plus unclaimed, held or day passed, student still in the caseload, newest first by date then time), `capturedKind` + `CAPTURED_LABEL` (recorded mic only / with call audio / recorded, uploaded, Zoom, Meet, notes only, none; a failed transcript counts for nothing), `followUpKind` + `FOLLOW_UP_LABEL` (Drafts waiting first; Recap sent, Parent update sent, both; No follow-up yet), `promisesByMeeting`, `promiseParts` (overdue marked), `historyRows`, `lastMetText`, `studentLine`, `findStudents` (word-start match on first/last/full/local name, first names first, 8 at most), `historyStudents`, `meetingHref`.
- `src/screens/counselor/meetings/History.tsx` (new): "Find a student…" combobox (arrows, Enter, Escape; chip with × "Clear student"; choice in `?student=`), the line "Last met N days ago · M meetings · K promises open", a real `<table>` (Date and time · Student · Length · Captured · Follow-up · Promises; the date is the link, the row answers a pointer) and below 760 px of room a two-line list (captured words `sr-only`); 5 rows then More (+20, says how many are left); unclaimed rows "No counselor set" + Claim (`claimMeeting`, busy, error sentence in place); empty states "No meetings held yet.", "No meetings with X yet.", "No student matches “…”.".
- `src/screens/counselor/Meetings.tsx`: History tab after Calendar (`?tab=history`); the header's Schedule/Log act on History's chosen student.
- `src/screens/counselor/student/MeetingsTab.tsx`: `?meeting=` opens that past meeting in place (expands the list when needed) and scrolls/focuses it once the store holds it (`data-meeting-card`).
- `src/components/StudentTable.tsx`: sortable "Days since last meeting" column (drawn "Last met", the full label read; sort key `meeting`; > 30 days in the alert colour); roster min width 892 px. `src/lib/studentViews.ts`: the sort menu says "Days since last meeting".
- `src/screens/counselor/StudentPage.tsx`: header facts end with "Last met N days ago" / "No meetings yet". `src/lib/pageHelp.ts`: History and Claim in the Meetings "?".
- Checks: `scripts/test-meeting-history.ts` 65 → 117: the pure decisions, source guards for the screens, and History rendered with the invented seed through Vite's loader (desktop table, chosen student, empty states, promise counts with overdue in the alert colour, 390 px list, touch targets).

**Decisions.**
- D20. History includes a scheduled meeting whose day has passed (never logged) as well as completed ones (PLAN 7.1); its follow-up says "No follow-up yet". "Last met" on the student page and the Students column stay on completed meetings (`summary.lastMeeting`), as before.
- D21. Signed out / no member id: only unclaimed meetings show (never someone else's).
- D22. Promise cell before promises are readable (`available && loaded && !failed` false): the ready transcript's agreements count ("N agreed") or "None agreed"; the student line then leaves the promise part out.
- D23. "Sent from this meeting" (PLAN 7.1) was not added: `MeetingReport` already shows the sent parent update(s) and the approved recap; recap outbox rows carry no meeting id, so a date-window guess would mislead. Phase 6's timeline lists messages between meetings.
- D24. "Not known" for Captured on meetings older than the newest 500 transcript summaries (R5) was not added; such a meeting reads "None" or "Notes only".
- D25. Not eyeballed in a browser: the app needs a real sign-in (no offline demo mode); instead the screen is rendered to markup with the seed in the checks.

**Left.** Phases 5–7. Phase 5/6: `meetingHref` and `?meeting=` on the student tab are the "Open meeting" target; Phase 6 must keep `data-meeting-card` and the `?meeting=` effect when the tab becomes a timeline (the check in test-meeting-history reads them). Phase 7: CLICK_THROUGH steps for History (choose a student, ×, More, Claim, row opens the meeting), OVERVIEW.

**Questions (recommended answer taken).**
- Q14. Should History also offer a date range or "only unclaimed" filter? **No** until asked; the student filter and paging cover the brief.
- Q15. Claim on every seed meeting: firms with meetings from before `counselor_id` see Claim on each. Offer "Claim all of mine" later? **No** for now; one press a row.

## Phase 5: promises on screen (done, commit b07b7e3)

**Done.**
- `shared/meetingPromises.ts`: `promiseWords`, `promisesForAgreements` (by transcript and index, else a kept promise of the meeting with the same who and words; the rest are "kept from an earlier draft"), `PROMISE_STATE_LABEL`, `promiseFacts` (for the assistant), `DUE_SOON_DAYS`, `promisesDue` (my meetings only, open/overdue, overdue first by oldest date, then today to 7 days ahead), `canRemind`.
- `src/lib/promiseView.ts` (new): state colours, `promiseCaption`, `promiseAsTask` (task-shaped stand-in for Remind on a promise with no task). `src/lib/today.ts`: `promisesDue(data, promises, me)` (active students only).
- `src/components/meeting/Promises.tsx` (new): `usePromisesReady`, `PromiseRow` (who · what · date and state · Task: X; suggestion line with Link · Not the same; Done/Reopen, Remind (inline composer), Open meeting, More menu: Link to task…, Make a task, Unlink from the task, Drop…), `PromiseList`, `DropDialog` (optional reason ≤ 200), `LinkTaskDialog` (student's tasks not done, suggestion first), `MakeTaskDialog` (title and date editable; a week from today when no date was said).
- `src/components/today/PromisesDue.tsx` (new) on Today after Follow-ups (laptop and phone); only rendered for a firm with students; hidden when empty or before promises are readable.
- `src/screens/counselor/student/MeetingsTab.tsx`: "Open promises" (open and overdue, overdue first) at the top of the main column; `data-meeting-card` and `?meeting=` untouched.
- `src/components/meeting/WhatWasAgreed.tsx`: a line with a promise renders as `PromiseRow` (time column, quote, "Not decided then"); lines without one render as before; "Kept from an earlier draft" list.
- `src/components/meeting/BriefCard.tsx` and `server/agent/brief.ts` (`lastAgreed`, exported for the check): each line's promise state (Done/Open/Overdue/Dropped), kept ones added; falls back to the task match with no promises.
- `src/components/ReminderComposer.tsx`: optional `promiseId`; when set the approved message has no `taskId`. Nothing else changes: approval, hold, Undo, allowlist.
- `server/agent/transcriptTools.ts` `list_meeting_agreements`: reads `meeting_promises` as the counselor in the firm; per line `promise`, `overdue`, `due`, `task` ("<title> (linked…)" or "no task linked"), `droppedReason`; kept promises listed with `from: an earlier draft`; `open: true` keeps open and overdue; description words updated. `docs/access.json` note on `POST /api/agent` (+ ACCESS.md).
- Checks: `scripts/test-meeting-history.ts` 117 → 161 (matching, due list, Remind rules, stand-in, captions, facts; wiring; Today and the student list rendered with the seed; a guard that the student page, /me, the student link and family-message builders never touch promises). `scripts/test-assistant.ts` +10 (states, linked task, dropped reason, kept, open-only, other firm, read as the counselor and GET only, task done → done, brief lines with and without promises).
- Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0), check:bundle pass.

**Decisions.**
- D26. Today lists only promises of meetings whose `counselorId` is mine (as the brief says); unclaimed meetings' promises are not on Today (they are on the student's tab and in History, where Claim makes them mine).
- D27. A promise with no date (its own or its task's) is not on Today and cannot be reminded about; Make a task gives it one.
- D28. Remind uses the linked task when its owner is the student or a parent; otherwise (no task, or a counselor-owned task) it drafts from the promise as a stand-in with `promiseId`, so the outbox row names no task. A parent promise naming no known parent goes to the family's main contact.
- D29. The promise lists on Today and the student tab are not gated on the recording switch (they are the counselor's tracked work, also made by the notes path); "What was agreed" and the brief keep that gate, as before.
- D30. `promisesForAgreements` matches index-less (kept) promises by who + normalised words across any transcript of the meeting; anything left over is listed, never hidden.
- D31. The assistant's answer keeps the old `task` meanings for lines with no promise; with a promise, `task` names the linked task or "no task linked", and `promise` carries the state.

**Left.** Phases 6–7. Phase 6: the timeline replaces the past-meetings list; keep the "Open promises" block on top (`data-open-promises`), `data-meeting-card` and `?meeting=`; reuse `PromiseList`/`PromiseRow` for each card's promises (`where="meeting"`). Phase 7: CLICK_THROUGH steps for Today's promises, the student tab's actions, Remind (approval only), Make a task, Drop; OVERVIEW.

**Not verified.** Not driven in a browser (no offline sign-in; D25): rendered to markup in the checks. Remind's composer was not exercised end to end in a check (it is the existing composer; only the `promiseId` → no `taskId` line is new).

**Questions (recommended answer taken).**
- Q16. Should Today also show unclaimed meetings' promises (older firms have many unclaimed meetings)? **No** (brief: own meetings); revisit if counselors find Today empty before claiming.
- Q17. Should a Remind from a promise write an Activity line or mark the promise? **No**: the reminder itself is logged as any reminder; the promise stays as it is.

## Phase 6: the student timeline (done, commit cf6e656)

**Done.**
- `src/lib/meetingTimeline.ts` (new, pure): `heldMeetings` (completed, newest first), `meetingStartMs`/`meetingEndMs`, `gapAfter` (`Gap`), `betweenMeetings(gap, inputs)` → `Change[]` (`task_done`, `task_added`, `college`, `essay`, `profile`, `message`; each with a link; kinds in one order; `PER_KIND_MAX` = 5 then "and N more"), `profileFields` (field names from the three profile activity lines; never values), `nothingBetween`, `recapOf`, `heldBy`, `tasksFromText`, `promisesOfMeeting`, `summaryDay`, `timelineSummary(meetings, promises | undefined, inputs, today, nowMs)`, `timelineInputs`.
- `src/services/timelineReads.ts` (new): `readTimeline`/`useTimelineReads(studentId)`: the student's activity lines (newest 1,000) and essay version stamps (`document_id, student_id, source, created_at`, newest 500), as the signed-in member; quiet on failure (the strip says some changes could not be read).
- `src/screens/counselor/student/MeetingTimeline.tsx` (new): the main column: `data-open-promises` on top (unchanged), "Meetings" with the summary button, an `<ol>` of the "Since the last meeting" strip, cards (`data-meeting-card`, View/Review/Hide, Edit, Delete, recap with a Draft mark, "N of M tasks from it done", What was agreed via `PromiseList where="meeting"` while the card is closed) and `data-between` strips between each pair shown; More (+20). `?meeting=` opens that card, draws enough pages (`shownFor`) and scrolls/focuses it.
- `src/components/meeting/TimelineSummary.tsx` (new): read-only textarea, Copy (clipboard only), the "Review before sharing…" note, "Nothing is sent".
- `src/screens/counselor/student/MeetingsTab.tsx`: main column is `<MeetingTimeline>`; side column, modals and Edit meeting unchanged.
- `src/types.ts` + `shared/caseload.ts` `collegeFrom`: `CollegeApp.addedAt` from `colleges.created_at` (read only, never written); `src/store/store.ts` `addCollege` stamps it locally until the next load.
- Checks: `scripts/test-meeting-history.ts` 161 → 202: each kind of change, day and time boundaries (on the newer meeting's day, during a meeting, before the first), the per-kind cap, empty gaps, the newest stretch, kind order, cards (recap, held by, tasks, promise order), the summary (header, order, approved recap only, states, changes, nothing secret), wiring guards (no model, no write, reads only stamps), the timeline rendered with the seed (open promises first, 5 cards, More, strips, overdue promise on its card, empty state); the "counselors only" guard now covers the timeline modules too. Earlier `?meeting=` and open-promises checks read `MeetingTimeline.tsx` now.
- Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0), check:bundle pass.

**Decisions.**
- D32. "Attendees if known": nothing records who attended, so a card shows who held it ("Held by you" / a colleague's name from `firm.members`) and nothing else; no guess from what was agreed.
- D33. The newest card opens by default (the old tab always showed the latest report or its review); others open with View. A card's promises show while it is closed; opened, the report's "What was agreed" shows them (as before; that part follows the recording switch, D29).
- D34. Boundaries: things with a time (college added, list draft approved, essay version, activity line, message sent) count from the older meeting's end (start + length) to the newer one's start, on the device's clock (no firm time zone in the browser, R8); during a meeting counts for neither. Tasks (day only) count from the older meeting's day up to, not including, the newer one's day. A task made from the older meeting is on its card, not in "added".
- D35. Tasks and college links go to `?tab=overview` (tasks and the college list live there; no task deep link exists); profile `?tab=profile`; essay its workspace; message `/app/messages?message=`; "and N more" messages `/app/messages?student=`.
- D36. Invoices and billing notes are never listed (billing is the owner's); messages are `status = 'sent'` only, by `sentAt`; never their words.
- D37. Profile changes come only from the three lines the app writes; ProfileTab edits write no activity line, so they do not show (R7-like gap; a log would need new code there).
- D38. The summary leaves out draft recaps, the counselor's notes, transcript words and quotes, drop reasons, message text, essay text and profile values; promises are included with their state (the brief asks for "what was agreed and done"), and the note says to review before sharing. Without readable promises the "Agreed" part is left out. Dates carry the year.
- D39. The activity read is per student, newest 1,000, merged with the store's lines (deduplicated by id); essay versions are kept only for essays in `data.documents`, and RLS (`document_is_readable`) already refuses others.

**Left.** Phase 7: CLICK_THROUGH steps (timeline: cards, View, More, strips' links, Summary → Copy), OVERVIEW sections, the private brief, "For William" list. Not driven in a browser (D25); rendered to markup in the checks.

**Questions (recommended answer taken).**
- Q18. Log profile edits made on the Profile tab as activity lines so the timeline can show them? **Yes, later**: a one-line `summary` passed to `updateStudent` from ProfileTab; out of this phase's scope.
- Q19. Should the summary offer a version without promises for parents? **No** for now: one text, reviewed and trimmed by the counselor before sharing.


## Phase 7: cohesion, tests, docs, close-out (done, commit 283805b)

**Done.**
- **"Sent from this meeting"** (the brief's Phase 4 item "a row opens the meeting … messages sent from it"). Re-checked D23: `MeetingReport` showed the parent updates (from `reports`) and the approved recap's text, but not whether the recap's notice went, nor the meeting notices (Schedule and notify), so it was not really covered. Added `sentFromMeeting` + `SENT_STATE_LABEL` in `src/lib/meetingHistory.ts` and a "Sent from this meeting" block (`data-sent-from-meeting`) at the end of `src/components/meeting/MeetingReport.tsx`: kind, person, channel, state, time, a link to `/app/messages?message=`; never the words. Found exactly, as `src/lib/undoSend.ts` `originOf` finds a message's origin: `outbox.meeting_id` (notices), the recap notice's words (`recapNotice`), an approved parent update's or the meeting's sent report's words for that parent. Cancelled (Undo) rows and a task's reminders are not listed; nothing is guessed from dates. Supersedes D23.
- **Failure line.** When the promise read fails (`failed`), History says "Promises could not be read just now: each row counts what was agreed instead." and the student's Meetings tab says so above the timeline (`data-promises-failed`); before, promises vanished silently.
- **Checks.** `scripts/test-meeting-history.ts` 202 → 212: sent from a meeting (exact matches, order, words never shown, states, undone / reminder / other meeting / other student left out, a pending recap finds nothing), the rendered timeline's opened card with its notice linked, History and the timeline when the read failed (and nothing said before the first read), the new screens use theme colour names only (so `check-contrast` covers light and dark), the opened meeting's sections. Audit of the brief against the checks: Phase 3 items (creation, auto-link, suggestions, sync both ways, drop/unlink, replacement, task deletion) in `test-meeting-history` + `test-meeting-promises-db`; Phase 4 (tab, search, line, columns, 5+20, Claim, row opens, Students column, header, empty, 390 px, keyboard/SR, touch) in `test-meeting-history`; Phase 5 (Today, student tab, What was agreed, brief, Remind, Make a task, assistant) in `test-meeting-history` + `test-assistant`; Phase 6 (each change kind, boundaries, empty gaps, summary, counselors-only) in `test-meeting-history`.
- **Docs.** `docs/CLICK_THROUGH.md` steps 113–127 + one "If something is off" line; `docs/OVERVIEW.md` §5 (three rows), §6 (`prepare_meeting_brief`, `list_meeting_agreements`), §10 (`meeting_promises`, `claim_meeting`, `set_promise_status`/`link_promise`/`unlink_promise`, `save_transcript_drafts`), §14 (`…000025` **Not pushed**); `docs/BUILD_LOG.md` close-out with "For William"; private brief `~/Documents/platinum-private/2026-12-06-meeting-history.md` (not in the repo).
- Typecheck, lint, test:notes, test:outbox, build (ZOOM_FAKE=0), check:bundle pass.

**Cohesion, with evidence.**
- Today: "Promises due this week" (`src/components/today/PromisesDue.tsx`; checks "Today: …after Follow-ups…", "rendered Today: …"); hidden on an empty firm and when empty.
- Inbox: promises are not Inbox rows (nothing to approve); drafts from a meeting are, as before. Approving a drafted task anywhere (Inbox or review) auto-links its promise: `watchPromises` re-runs `autoLinks` on any store task change after `whenSaved()` (`src/services/meetingPromises.ts`; check "automatic links wait for the store's writes").
- Meetings: History tab (checks "Meetings has a History tab…", "rendered: the table…"); a row opens the meeting with "Sent from this meeting" (new checks).
- Student page: header "Last met…" (check "the student page header says…"); Meetings tab = open promises + timeline (checks "rendered timeline: …").
- Students table: "Days since last meeting" (check "Students: a sortable…").
- Brief: `BriefCard` + `server/agent/brief.ts` `lastAgreed` (checks "the brief: …", `test-assistant` brief lines).
- Assistant: `list_meeting_agreements` read only as the counselor, in the firm, no new proposal kind (checks "list_meeting_agreements reads promises…", "docs/access.json says the assistant reads promises, read only").
- Nothing sent without approval: Remind opens `ReminderComposer` only (checks "Remind opens the reminder composer, and nothing else…", "…the composer sends only on the counselor's approval…"); the summary only copies (check "no model is asked and nothing is written or sent…"); `test-undo`'s "Everything that can queue a message" list is unchanged (no new caller); `test:outbox` passes.
- Roles: any member (owner or counselor) may claim and change promises (`is_firm_member` in all four functions); students and the link get nothing (`test-accounts-db`, `test-meeting-promises-db` RLS/grants); a colleague's meeting never in my History or Today (D21, D26 checks).
- Export: `promises.csv` (`test-export`). Delete: firm, student, meeting cascade; a transcript takes only its untouched promises (after phase 7); task → promise open and unlinked; parent → `parent_id` null (`test-meeting-promises-db`).
- Empty firm: Today section absent, History "No meetings held yet.", timeline "No meetings yet." (rendered checks). Phone: 390 px History list and 44 px targets (checks "rendered at 390px…", "…every button is at least 44px…"); the new Messages links carry `pointer-coarse:min-h-11 min-w-11` (`test-a11y`).
- Failures: before the migration (`available` false) every screen falls back to what was agreed (D22, checks "before promises can be read…"); a failed read now says so (new checks); a failed timeline read says so (Phase 6); a refused RPC shows its sentence in place (`Promises.tsx` `setProblem`).
- Counselors only: check "promises and the timeline stay counselors'…" covers `src/screens/student`, `src/components/student`, the reminder/template builders, `api/student.ts`, `server/studentLink.ts`, `server/student`.

**Decisions.**
- D40. "Sent from this meeting" lists only messages found exactly (meeting id, recap notice words, parent update/report words), not reminders about the meeting's tasks (those belong to the task and show in Messages and the timeline strips).
- D41. The failure line is shown on History and the student's Meetings tab only; Today stays quiet (its section simply hides), as Today does for other optional reads.
- D42. Light/dark is covered by a token-only guard plus the existing `check-contrast` (token pairs in both themes), not by rendering both themes.

**Left.** Nothing in the brief. For William (BUILD_LOG): push `…000025` after review, `db:types`, the live click-through 113–127, the linked `test:isolation` has no promise row yet, the questions below, a pull request.

**Questions (recommended answer taken).**
- Q20. Should "Sent from this meeting" also list reminders about tasks made from the meeting? **No** (D40); revisit if counselors ask "did the reminder go?" from the meeting.
- Q21. Should Today show a line when promises could not be read? **No** (D41).

## After phase 7: Activity lines and transcript deletion (Aaron's Q10 and Q3, Dec 6)

**Done** in commit 211109f (migration `…025` edited in place: it is not pushed).
- Q10. `claim_meeting`, `set_promise_status`, `link_promise` and `unlink_promise` write an Activity line as the caller (actor `counselor`, `actor_user` the caller, no kind), through the internal `meeting_line_` and `meeting_promise_quote_`: "Dana claimed the meeting with Ava Chen on Dec 1, 2026." / "Dana marked a promise done for Ava Chen: “…”." / "reopened" / "dropped" / "linked a promise for Ava Chen to the task “…”: “…”." / "unlinked a promise for Ava Chen from its task: “…”." Who is the member's first name (as the browser's own lines), the student is the full name, the promise at most its first 60 characters (then …), never a drop reason. Each function returns the line as `activity` in its answer; `src/services/meetingPromises.ts` (`showLine`) puts it into the store at once (already saved, so never written again). Claim already reloads.
- Q3. A `before delete` trigger on `meeting_transcripts` (`meeting_transcripts_deleting_`) deletes the transcript's promises with `touched_at` null; the foreign key is now `on delete set null (transcript_id)`, and `meeting_promises_written_` empties `agreement_index` with it (and allows only that change of transcript). `deleteTranscript` in `src/services/transcripts.ts` refreshes promises.
- Checks: `scripts/test-meeting-promises-db.ts` 79 → 98 (lines for each change with exact words, 60-character cut, no reason, nothing for an auto link, the same status, the same task, an unlink of nothing or a refusal; a student reads none; transcript deletion keeps done-by-hand, unlinked-by-hand and linked-then-task-deleted promises with transcript and index null, deletes the untouched and the auto-linked; firm/student/meeting deletion unchanged). `scripts/test-meeting-history.ts` 212 → 214 (Activity shows the stored lines unchanged; the SQL quotes ≤ 60 and no reason). `docs/access.json` + `docs/ACCESS.md`: the three internal functions, notes on the four member functions. OVERVIEW sections 10 and the table row, PLAN Q3.
- Six checks passed (typecheck, lint, test:notes, test:outbox, build with ZOOM_FAKE=0, check:bundle).

**Decisions.**
- D43. No line for an automatic link (not the counselor's act; the approved task already has its own line), for a status set to what it already is, for a link to the task it already has, or for an unlink of a promise with no task.
- D44. Done or reopen on a *linked* promise changes its task, not the promise, so the line is the task's own ("Dana marked “…” done"); no second promise line.
- D45. "Untouched" is `touched_at` null, so a promise linked only automatically is deleted with its transcript (its task stays), as the rule "never status-changed, linked or unlinked by hand" reads. This differs from the redraft rule, which also keeps auto-linked promises.
- D46. A kept promise has no transcript; it still belongs to its meeting and shows in Open promises, the timeline card and Today. "What was agreed" no longer shows (the transcript is gone).

**Question.** Q22. Should an automatically linked promise survive transcript deletion like the redraft rule keeps it? Recommended: no (as built), since it was never handled by hand and its task carries the work.

