# Essays build progress (2026-12-05)

Briefs A, B, C, D run in sequence: feat/essay-core → feat/essay-ai → feat/student-platform → feat/essays-integration.
Base: origin/main at 2573ddb (feat/zoom-meetings already merged there).

## A — feat/essay-core
(not started)

### Phase 1 — migration (done)
- `supabase/migrations/20261215000019_essay_core.sql` (NOT pushed). Remote and local both ended at `20261215000018` on Dec 5 (`npx supabase migration list --remote=<ref>`; this worktree is not linked, so the ref was passed explicitly, read only).
- Tables `essay_versions`, `essay_comments`, `student_messages`; `documents.current_version_id`, `documents.shared_with_student`, `documents unique (firm_id, id)`; `agent_proposals.kind` accepts `student_reply`. RLS on all; members select + insert only; students reach nothing.
- Functions: `add_essay_version(p_id, p_document, p_body, p_word_count, p_source, p_expected)` (atomic save + conflict PT409), `set_document_shared(p_document, p_shared)`, `set_essay_comment_resolved(p_comment, p_resolved)`, `mark_student_messages_read(p_student)`.
- `shared/essays.ts`: row schemas, app types `EssayVersion`, `EssayComment`, `StudentMessage`, mappers, `wordCount`, `wordDiff`, `diffCounts`, `anchorIn`, `quoteOf`, `commentThreads`.
- access.json + ACCESS.md, isolation sweep (seedAll `LATER_REFS`), test-accounts-db, test-access rule for resolving; `database.types.ts` by hand; `repo.ts` documentRow no longer sends the two new columns.
- Decisions (for B and C):
  - `current_version_id` and `shared_with_student` are held by a trigger for signed-in callers: only `add_essay_version` moves the current version, only `set_document_shared` turns sharing on (the server/service role is not held). Never put either in the store's documents row.
  - Sharing is refused for any document whose folder is not `standard` (stricter than the owner-only read rule). A folder that becomes owner-only unshares its documents.
  - Resolve rule: a comment with a member author → that author or an owner; a comment with no member author (student's, or author gone) → any member.
  - Replies have no parent column: a reply copies the root's version, offsets and quote (`commentThreads`). Resolving a thread = resolving its root.
  - Member inserts get author/created_at forced by triggers (author = auth.uid()).
  - `shared/agent.ts` AGENT_PROPOSAL_KINDS not changed (C adds `student_reply` there); rowContracts not changed (the store doesn't load the new tables).
- Commit: a1d662b. Left: phase 2 (editor), phase 3 (tests and docs).

### Phase 2 — editor (done)
- Route `/app/students/:studentId/essays/:essayId` (`src/screens/counselor/essay/EssayEditor.tsx`), opened by "Open editor" in the essay panel of the Essays tab.
- `src/components/essays/`: `session.ts` (EssaySession: load, edit, tick/autosave, leave, save with conflict, keepMine, takeTheirs, restore, importText, comment, reply, resolve, threads), `autosave.ts` (pure timing), `essayDraft.ts` (device copy, same `platinum.unsaved.` prefix so sign-out clears it), `history.ts`, `EssayHistory.tsx`, `EssayComments.tsx`, `WordDiffView.tsx`, `EssayAiPanel.tsx` (stub for B).
- `src/services/essays.ts`: `EssayBackend` (database + `memoryEssays` for preview/tests), `setEssayBackend`. Preview seeds versions from sample drafts (`&essays=off` for no tables).
- Export: `essay-versions.csv`, `essay-comments.csv`, `student-messages.csv` (`essayFiles` in `src/lib/exportData.ts`); student deletion removes them by cascade.
- Decisions:
  - Autosave: due = max(min(lastEdit+3s, firstUnsavedEdit+60s), lastSave+60s); on leave (route change, tab hidden, pagehide) at once. A failed save retries after a minute; the text stays on the device.
  - Comment on unsaved text saves first, so offsets always refer to a saved version.
  - Import is paste only: `server/fileText.ts` extracts at most 4,000 characters for sorting and no route returns text to the browser.
  - Legacy `documents.drafts`: if an essay has no versions, the editor offers "Start from draft N" (saved as an Imported version). Saving a version does not update `drafts`, so the old panel's AI feedback still reads the old drafts (B should switch it to versions).
- Commit: 4d0675b. Left: phase 3 (tests, docs, private brief).

### Phase 3 — tests and docs (done)
- `scripts/test-essay-core.ts` in `test:notes` (72 checks). OVERVIEW §5, §10, §14 (migration 19 marked Not pushed; 17 and 18 are now on remote). BUILD_LOG entry. CLICK_THROUGH steps 38–46. `memoryEssays` moved to `src/services/essayMemory.ts` (loads without Supabase).
- Also touched outside the brief's list, each minimal: `src/data/repo.ts` (documentRow type omits the two new columns), `src/lib/deviceData.ts` (inventory text), `scripts/test-device-data.ts` (known file), `scripts/test-student-language.ts` ("last migration" → "in the chain"), `preview.tsx` (memory backend), `src/App.tsx` (route), `src/lib/exportData.ts`, `src/services/exportDownload.ts`.
- Checks: typecheck, lint, test:notes, test:outbox, build, check:bundle all pass.
- For B: replace `src/components/essays/EssayAiPanel.tsx` contents (props: essay, student, versionId). AI comments: insert `essay_comments` with kind 'ai' from the server (service role), `author_user` = the asking counselor so the resolve rule applies.
- For C: share via `set_document_shared` RPC only; add `student_reply` to `AGENT_PROPOSAL_KINDS` (shared/agent.ts); student versions/comments/messages are server-only inserts (source/kind 'student', author_student_id = student_id); student reads should also re-check the folder rule.
- Commit: 69c9c70. A is complete. Private notes: ~/Documents/platinum-private/overnight-2026-12-05-A.md.

## B — feat/essay-ai

### Phase 1 — the guard (done)
- `shared/essayGuard.ts`: `essayEcho(output, essays)` returns the first run of 8+ words in a row shared with any essay (case, punctuation, white space and in-word apostrophes ignored), except a quotation of 12 words or fewer in "…", “…”, 「…」 or 『…』. `refuseEssayText(body, essays)` returns `ESSAY_TEXT_REFUSAL` for a message with such a run; for messages a quote is NOT exempt. `guardWords` counts a Chinese character as half a word (draftWords' rule), so 8 words = 16 characters in a row.
- `scripts/test-essay-ai.ts` (22 checks) added to `test:notes` after test-essay-core.
- Decision: Chinese is tokenised per character (weight 0.5), not in two-character pairs, so a copy shifted by one character is still found.
- Commit: a89dc3d. Left: phases 2–5.

### Phase 2 — the AI panel (done)
- `shared/essayAi.ts`: inputs, model outputs and replies for four `/api/ai` features: `essayAngles`, `essayGuide`, `essayChanges`, `essayDismiss`. Caps (12/40/40/40/12/80 words) and `ESSAY_ECHO_MESSAGE`. Model output fields: angles {title, why, sourceIds}, guide {area, quote, observation, question}, changes {summary}. No field for text.
- `server/essays/ai.ts` (`runEssayAi`, `askChecked` = ask → caps + essayEcho → retry once → refuse 422), `server/essays/read.ts` (reads as the counselor; `studentEssayTexts` = every essay's current/newest version + newest legacy draft, for the guard), `server/essays/prompts.ts`. `server/claude.ts` gained `runStructured` (one structured call with its own schema).
- `api/ai.ts`: an essay feature is routed to `runEssayAi` before the normal features (same sign-in, rate limit, allowance; one unit per request, none for dismiss or "no change"). No new route file (Vercel's 12-function limit), so `docs/access.json` is unchanged (`POST /api/ai`).
- Guide saves AI comments with the service role (members may only insert kind 'counselor'), `author_user` = the caller. Dismiss = server delete of a kind 'ai' comment by its author or an owner (no migration).
- `src/components/essays/EssayAiPanel.tsx` (real panel, new `session` prop, passed by EssayEditor), `aiSources.ts` (activities, things to remember, approved recaps → sources s1…). `session.ts` gained `note()` (unanchored comment: 0..0, quote ''), `took()`, `forget()`. `aiClient.ts` gained `callEssayAi`.
- Old Essays-tab feedback now reads the current version (`currentVersionText` in `src/services/essays.ts`) and falls back to the pasted draft.
- Checks: `scripts/test-essay-ai.ts` now 59 (schema shape, caps, guard, retry, no text field, firm lock, dismiss rules, no essay words in logs).
- Decisions: quotes are placed exactly or case/space-insensitively; an unplaceable note is dropped (reply says how many). Brainstorm sources come from the browser's store (counselor's own data, as other /api/ai facts); essay text never comes from the browser. In the static preview the panel says the AI is not available.
- Commit: 385b292. Left: phases 3–5.

### Phase 3 — assistant tools (done)
- `server/agent/essayTools.ts`: `get_essay` (prompt, limit, status, text of current or chosen version, capped at 12,000 characters, with a "context only" rule in the result), `essay_history` (n, date, author counselor/student/imported, words, added, cut; no text), `essay_activity` (general thread only; essays changed in N days by student/counselor; essays not changed in N days with a deadline ≤ 30 days: the linked college's (`documents.college_id`) when linked, else the student's next; final/submitted skipped; no text). Definitions in `server/agent/essayToolDefinitions.ts`, spread into AGENT_TOOLS.
- `tools.ts`: three cases + one line each in propose_message and propose_parent_update (`essayTextRefusal` → `refuseEssayText` against `studentEssayTexts`), after the length check. `brief.ts`: one line, `changes.push(...(await essayChangesSince(...)))` → "Essays changed since the last meeting: <name> (N new versions, by the student and the counselor)".
- `server/prompts.ts`: appended `ESSAY_READING` section to the assistant prompt (weeklyText untouched). The older line "Essays: brainstorm only" is unchanged (see questions).
- Checks: 20 new in `test-assistant.ts` (185 total); `test-agent-adversarial.ts` tool-name rule now allows essay_history/essay_activity.
- Commit: 37ec180. Left: phases 4–5.

### Phase 4 — the daily briefing (done)
- `src/lib/briefing.ts` (pure): up to six lines with links — meetings today (and prepped = a saved brief), drafts waiting, unread student messages (slot: `unreadStudentMessages` prop, for D), essays changed since yesterday (by student counted), essays quiet 7+ days with a deadline ≤ 30 (linked college's deadline, else the student's next; final/submitted skipped), students needing attention, follow-ups due (late or ≤ 3 days).
- `src/components/today/Briefing.tsx`: reads version dates once on load through the new optional `EssayBackend.changes(firmId, since)` (database: no body column; memory: from its versions). Without version dates it uses the old drafts' `savedOn`. "Brief me" → `openAssistant('Brief me on today')` (general thread on Today).
- Today: one line after SeasonLine, `{!none && !starting && <Briefing />}`.
- Checks: 14 in `test-screens.ts` (259 total); test-a11y passes.
- Commit: 7755ce1. Left: phase 5.

### Phase 5 — docs and brief (done)
- OVERVIEW §5 (Today row, essay editor row, new "Essay AI tab" row), §6 (get_essay, essay_history, essay_activity; propose_* refusal; brief line), §9 (/api/ai), §10 (essay_comments). access.json notes (essay_comments, POST /api/ai) + ACCESS.md regenerated. BUILD_LOG entry at the top.
- test:agent cases 12–15 written in scripts/test-agent.ts (not run; they SKIP without migration 19 on the linked project).
- test-part-d.ts: the golden prompt check allows the appended essay section once.
- Private notes: ~/Documents/platinum-private/overnight-2026-12-05-B.md (security notes and open questions).
- Final checks: typecheck, lint, test:notes, test:outbox, build, check:bundle all pass.
- Commits: 1b8e8bf (docs), 632ea94 (part-d + fail-open comment). B is complete.
- For C/D: no local types to replace. Fill `<Briefing unreadStudentMessages={n} />` in Today. Consider making essay_versions/essay_comments select folder-aware (see private notes). The assistant prompt's older "Essays: brainstorm only" line could be reworded to mention reading tools.

## C — feat/student-platform

### Phase 1 — server actions (done)
- `shared/studentApi.ts` (schemas, limits, answer types), `server/student/{scope,essays,files,messages,home}.ts`, routed through `api/student.ts` (no new route file). Ten POST actions: `essays_list`, `essay_get`, `essay_save`, `essay_comment`, `essay_reply`, `files_list`, `file_open`, `messages_list`, `message_send`, `messages_read`. GET gains `home` counts beside `data` (left out if they fail, so the page still opens without migration 19).
- `docs/access.json` (one row per action; `test-access` now reads `const PLATFORM` in api/student.ts) + ACCESS.md; `docs/student-api.md` §4b and the error table.
- `scripts/test-student-platform.ts` (73 checks) in `test:notes` after test-student-links.
- Decisions:
  - **A student sees an essay only when a counselor shared it** (`documents.shared_with_student`, through `set_document_shared`) and it is outside a restricted/owner-only folder. Unshared, another student's, closed-folder and unknown all give the same 404. (Brief said "own essays"; the orchestrator said every student read is scoped to shared documents. Phase 3 adds the Share toggle to the essay editor.)
  - Files: own uploads (`uploaded_by_kind = 'student_link'`, link or sign-in) + `shared_with_student`, never a non-standard folder (even the student's own upload), never `uploading`, never an essay. `file_open` = service-role signed URL, 60 s, event `actor_kind 'student_link'`.
  - `essay_save` without a migration: insert the version (service role, source 'student', author_student_id), then one conditional `update documents set current_version_id … where current_version_id = base` (or `is null`); if it moves nothing the version is deleted and 409 `essay_conflict` names the current one. Caps counted from the table: 1 per essay per 20 s (429 `too_soon`), 200/day. Activity line once per essay per hour of saving.
  - Comments: student may comment on any version of a shared essay (quote must match `quoteOf`), reply only to threads rooted in a counselor or student comment (AI root → 404). 100 comments/day. Students cannot resolve.
  - Member ids never reach the student: comment/version `authorUser` is a key (`p1`…) into `people` (display names).
  - Body caps: route reads up to 200 KB; every action but `essay_save` is still refused over 8,000 bytes before the link is looked up.
  - "New comments" = open counselor comment newer than the student's own last version of that essay (no read-tracking column exists).
  - Did not add `student_reply` to `AGENT_PROPOSAL_KINDS`: nothing in C drafts replies with AI (see questions).
- Commit: 7753085. Left: phases 2–4.

### Phase 2 — student screens (done)
- Routes `/s/{essays,essays/:essayId,files,messages,account}` and the same under `/me`. Bottom tab bar `src/components/student/StudentTabs.tsx` (counts for new comments and unread messages, words for screen readers). `StudentColumn` gained a `tabs` slot. Me.tsx's top nav replaced by the bar.
- Screens: `src/screens/student/StudentTabsScreens.tsx` (Essays list, essay route, Files by folder with Open/Download + AddFile, Messages thread + composer + mark-read, link Account). Home: "New for you" lines from GET's `home` counts (`src/services/studentHome.ts`); AddFile moved to Files for students (the counselor preview keeps it on Home).
- **Editor: reused A's core, no separate engine.** `src/components/student/StudentEssayEditor.tsx` runs `EssaySession` + `EssayComments` + `EssayHistory` + `WordDiffView` with `studentEssayBackend` (`src/services/studentPlatform.ts`: load = essay_get, addVersion = essay_save mapping 409 essay_conflict → conflict, addComment = essay_reply when the anchor matches a visible thread else essay_comment, setResolved = false). A's components gained an optional `viewer: 'student'` prop (own comments/versions say "You", no Resolve). No AI tab. Status read only. Under a link, unsaved text is kept in sessionStorage (gone with the tab); signed in, localStorage under the shared prefix (sign-out clears).
- Pure helpers `src/lib/studentApp.ts`. Preview: `preview.student.ts` answers the actions in memory (`preview.html?path=/s%23x`). Checked in a browser (light and dark, ~1500px wide; the window would not narrow to 390): Home lines, Essays list, editor autosave → "Saved", comments without Resolve, Messages read count clearing, Files by folder.
- `check-contrast`: 5 new pairs (bubbles, tab bar, accent on paper), all pass.
- Commit: 60fa9b0. Left: phases 3–4.

### Phase 3 — counselor side (done)
- Share with student: `src/lib/sharing.ts` (pure: none / refused with the owner-only reason / toggle), `src/services/sharing.ts` (RPC `set_document_shared`, then reads `updated_at` and calls `sawSaved` so the next whole-row save is not stale), `src/components/files/ShareWithStudent.tsx` in `FileRow` and the essay editor's header. `StudentDocument.sharedWithStudent` is read only (mapped in `shared/caseload.ts`; repo.ts never writes it). Commit 6436dcd.
- Messages: `src/services/inAppMessages.ts` (small external store; member select of `student_messages` under RLS, newest 2000; re-read every minute while visible; `replyInApp` inserts author_kind counselor; `markInAppRead` = RPC `mark_student_messages_read`). `conversations(data, now, inApp)` puts them in the student's conversation (`inApp`, `counts.inAppUnread`, `ThreadEntry` type `inapp`, channel "Platinum"). `src/components/messages/InApp.tsx`: bubbles (plain text) and the reply box ("not sent anywhere else"). Thread marks read on open (not when auto-opened). Inbox badge in Layout and the Briefing count include unread student messages. The reply box shows only once the student has written. No outbox, no transport, no AI.
- Preview: `preview.backend.ts` answers student_messages GET/POST and the mark-read RPC in memory. Checked in a browser: Kevin's thread shows the Platinum messages, the badge drops 43 → 41 on open, a posted reply appears.
- Commit a11a907. Left: phase 4.

### Phase 4 — tests and docs (done)
- `test-screens.ts` +31 (in-app conversations, sharing states, student helpers, source checks: no AI or HTML on the student side, the in-app reply writes only student_messages, sharing only through the RPC). `test-accounts.ts`: every counselor route and every essay AI feature refuses a student sign-in (21 requests) and a student link in its header or as a bearer token (42).
- Fixes the full run found: the server's `sendMessage` in `server/student/messages.ts` renamed `postStudentMessage` (test-undo's sender inventory); the student Files "Open" now goes through `safeHref` in the same tab (no `window.open`; test-links); `server/http.ts` gained `plainMaxBytes` so a non-JSON body over 8,000 bytes to `/api/student` is still 413 (test-routes); the student editor's sessionStorage drafts are in the device-data inventory; the Share toggle is 44px wide under a finger (test-a11y).
- Docs: OVERVIEW §5 (row), §8 (paragraph), §9 (row), §11 (bullet); CLICK_THROUGH steps 47–55; BUILD_LOG top entry (no local types for D). Private notes: ~/Documents/platinum-private/overnight-2026-12-05-C.md ("For the platform chat").
- Checks: typecheck, lint, test:notes, test:outbox, build, check:bundle all pass. C is complete.
- For D: make essay_versions/essay_comments select folder-aware; consider a "Start a conversation in Platinum" box and a firm flag for student sign-ins on the link's GET; a student save bumps documents.updated_at, so a counselor's open whole-row save of that essay may be refused as stale.

## D — feat/essays-integration

Branch from feat/student-platform (b10b24f). origin/main still at 2573ddb on Dec 5: no merge phase (orchestrator).

### Phase 2a — security and the thread's table (done)
- `supabase/migrations/20261215000020_essay_thread.sql` (NOT pushed; remote ends at 18, local 19 also not pushed — checked with `npx supabase migration list --remote=<ref>`, read only).
  - essay_versions / essay_comments select and insert policies now also require `document_is_readable(document_id)` (the documents_select rule). `add_essay_version` and `set_essay_comment_resolved` re-created with the same check.
  - `essay_views` (firm_id, student_id, document_id, viewer_kind counselor|student, viewer_user, viewer_student_id, last_seen_version_id, last_seen_at); one row per member+essay and per student+essay (partial unique indexes). Members: select only (folder-aware). A member's row only through `mark_essay_seen(p_document, p_version)` (security definer, own row, readable essay). A student's row only by the server.
  - Unanchored comments need nothing new (0..0, quote '' already allowed).
- access.json (essay_versions/essay_comments counselor → firm-open, essay_views, mark_essay_seen, essay_view_written_) + ACCESS.md; test-access now tries a closed essay's version/comment/view; isolation sweep covers mark_essay_seen; database.types.ts by hand.
- `scripts/test-essays-integration.ts` (new, in test:notes after test-essay-ai): 17 DB checks.
- Decision: "members read and upsert their own" is done as select + a function (no insert/update grant), like mark_student_messages_read.
- Commit: 70beb1a. Left: phase 2 connect (assistant tools, Inbox Students tab, marker, roles/export/delete), 2b thread UI + essay_seen, phases 3–5.

### Phase 2b — the essay thread (done)
- `src/components/essays/thread.ts` (pure: `essayThread` merges comments, edit lines from versions, "opened" lines; collapses one person's edits ≤ 30 min apart with nothing between; restore/import lines of their own; `seenBy`; student never gets kind 'ai' or members' views) and `EssayThread.tsx` (one component, `viewer` prop; quote block selects the words; edit line opens the word diff; Reply/Resolve on anchored roots; box at the bottom, ⌘/Ctrl+Enter sends; AI notes shown as "AI suggestion" to counselors only).
- Both editors: the "Comments" tab is now "Thread" (first tab; right column from lg, a tab under the text on a phone). `EssayComments.tsx` removed (unused).
- Views: `EssayBackend.seen()` (database: RPC `mark_essay_seen`; memory; student: `essay_seen`); `EssaySession` loads `views` and marks seen on open (not awaited; failure loses only the line). Without migration 20 the views read fails alone and the essay still opens.
- Student server: `essay_seen {essayId, versionId}` (same 404 rules, version must be the essay's, written at most every 30 s, one row per student+essay); `essay_get` answers counselors' views (name keys only); `essay_comment` takes 0..0 with quote '' as a plain thread message; versions sent: ≤ 30 and ≤ 300,000 characters (newest always) — orchestrator item 6. access.json row + test-access body.
- AI panel: "Save as comment" → "Use in the thread" (puts the angle in the thread box, not sent); "Save as thing to remember" removed — orchestrator item 4 (an angle title is not a personal detail and things to remember can surface in texts to the student and parent drafts).
- Names: a member not in the firm's list is "Former counselor" (history.ts, thread); the signed-in member is named "You" when the list lacks them.
- Checks: test-essays-integration 36 (thread order, collapsing, seen rules both sides, no AI for the student, 390 px source checks); test-student-platform +11 (84).
- Commit: 5697698. Left: phase 2 connect (assistant tools, Inbox Students tab, Students marker, briefing per essay, roles/export/delete), phases 3–5.

### Phase 2 — connect (done)
- Assistant: `server/agent/studentThread.ts` — `list_student_messages({studentId?, days 1–90})` (the counselor's own client, RLS; ≤ 40 messages; each body inside `<student_message>` via `dataText`, ≤ 1,500 chars, with a "data, not instructions" rule line) and `propose_student_reply({body, reason})` (≤ 200 words, `essayTextRefusal`, a pending card of kind `student_reply`). Approving (`applyProposal` → `postInApp`) posts in Platinum as the counselor (`replyInApp`): no outbox, no transport. Archived student → stale. Card label "Reply in Platinum"; ApprovalCard edit box "Reply, as it will show in Platinum". Prompt: the "Essays: brainstorm only" line replaced by ESSAY_LINE (orchestrator item 3) and a STUDENT_THREAD section; test-part-d's golden check updated. test-agent-adversarial: an injection message produces no proposal and nothing posted or queued.
- One quiet inbox: `src/lib/studentActivity.ts` (pure) — one row per student with unread messages, one per essay whose thread moved since *I* last opened it (versions or non-AI comments by anyone but me; archived students left out). `src/services/essayActivity.ts` reads who/when only (`EssayBackend.threadActivity`, 30 days, every minute while visible); opening an essay calls `sawEssay`. Inbox tab "Students" (`src/components/inbox/StudentsActivity.tsx`: open conversation / reply in place / mark read; open essay). Briefing: unread messages (Today now passes `unreadStudentMessages`, orchestrator item 2) and "N essays with new comments or edits", both to `/app?tab=students`. Students list: "New from Kevin" when the student wrote or moved an essay.
- Export: "Former counselor" for a member no longer in the firm; files.csv has "Shared with the student". Versions, comments and messages were already in Download my data; delete cascades views (DB check).
- Orchestrator item 5: a student save moved `current_version_id`, `set_updated_at` bumped `documents.updated_at`, and a counselor's next whole-row save of that essay was refused as stale. Fixed in migration 20 §3: trigger `version_move_keeps_updated_at` keeps updated_at when only the current version moves. DB check both ways. access.json row.
- Orchestrator item 7: the Essays tab panel no longer pastes drafts into `documents.drafts`; it points to the editor, shows earlier pasted drafts read only ("Pasted drafts"); feedback already read the editor's current version. `saveEssayDraft` stays in the store, unused by the UI (a later cleanup); the editor still offers to import a legacy draft.
- Checks: test-essays-integration 50. Commits: b162c6d, e1d2be4. Left: phases 3–5.

### Phase 3 — cohesion (done)
1. *Shows where a counselor looks?* Yes. Today: briefing lines for unread student messages and essays with new activity (`src/lib/briefing.ts`). Inbox: `Students` tab, one row per student or essay (`src/lib/studentActivity.ts`). Students list: "New from …" (`StudentTable.tsx`). Student page → Essays tab: "New activity" on the row (added in this phase); the panel's misleading "No draft yet" (it read only legacy pasted drafts) now shows the word limit. Messages: the Platinum conversation (C). The editor: the thread.
2. *The assistant knows it and can act?* Yes: `list_student_messages` (data-wrapped), `propose_student_reply` (pending card), plus B's `get_essay` / `essay_history` / `essay_activity`. It never posts, never writes essay text (`essayTextRefusal`, prompt ESSAY_LINE).
3. *Anything sent outside Platinum without Approve?* No. The assistant's reply is a proposal; approving posts inside Platinum only. Counselor replies from the Students tab post inside Platinum by the counselor's own press (as C's Messages box). Source check in test-essays-integration: the new files never touch the outbox, a transport, the dispatcher or the model.
4. *Roles, export, delete?* Owner-only closed folders hide versions, comments and views from counselors (DB, migration 20; test-access tries it). Download my data: versions, comments, messages, "Shared with the student", "Former counselor". Deleting a student cascades views (DB check). Archived students: left out of the Students tab, briefing and marker; `student_reply` approval for one is refused as stale; the student side already refuses an archived student's link (C).
5. *Empty firm, phone, AI failure, offline?* Empty: the Students tab says "Nothing new from students."; no briefing lines. Phone: Inbox rows stack, buttons ≥ 44 px under a finger (test-a11y). AI failure: a tool error returns text to the model; nothing is posted. Offline: activity and messages reads keep what was there; a failed reply keeps its text and shows a toast; the thread's "opened" write failing loses only that line.
6. *Checks and steps?* test-essays-integration (57 checks, in test:notes), test-agent-adversarial, test-part-d, test-student-platform, test-access; CLICK_THROUGH steps 56–65 ("Essays, connected").
- Also in this phase: the student essay list is searchable and sorted by last activity (commit 9f0a70b; `lastActivityAt` from the server).
- Left: the counselor's per-student Essays tab has no search/sort (a student has few essays; recorded as a question). Phases 4–5.

### Phase 4 — UI and UX pass (done)
- Screens looked at in the preview (headless Chrome; it will not make a window narrower than about 500 px, so "phone" shots are 500 wide; 390 px is held by source checks in test-essays-integration and test-a11y): counselor editor + thread, student editor + thread, student essay list, Inbox Students tab, Today briefing, Students list, Essays tab. Shots in `docs/student-platform/screens/d-*.png`.
- Found and fixed: every counselor showed as "Former counselor" whenever the firm's member list was not loaded (the editor always made a members map). Now "Former counselor" only when the list was read and they are not on it; "A counselor" otherwise (`memberName` in `components/essays/history.ts`; thread, history, export). Before/after: `d-before-thread-names-desktop.png`, `d-after-thread-names-desktop.png`. Commit 0477a78.
- Held: one filled button per view (the Students tab has none; the editor's is Save now); 44 px under a finger (test-a11y, `pointer-coarse:min-h-11` on the new search and order controls); contrast (check-contrast, 124 pairs); empty states (Students tab "Nothing new from students.", student list "No essay matches …" with Clear search); loading/failed (student list's existing Loading/Failed; activity reads keep the last good value); keyboard: the thread box sends with ⌘/Ctrl+Enter, every action is a native button or link.

### Phase 5 — close-out (done)
- The full run found two things, both fixed: approving "Reply in Platinum" loaded a part on demand (test-faults: approval loads nothing new). Now `services/inAppMessages` hands its reply to the store as it loads (`provideInAppReply`, like `provideScheduleMeeting`); a missing one is `AppUpdated` and the card stays pending. The student list's search and order controls are 44 px wide as well as tall under a finger (test-a11y).
- typecheck, lint, test:notes, test:outbox, build, check:bundle: all pass.
- OVERVIEW §5 (row), §6 (two tools), §9 (`essay_seen`), §10 (`essay_views`, `mark_essay_seen`), §14 (migration 20); BUILD_LOG top entry.
- Open questions (recommended answer first):
  1. Push 19 and 20 together? Yes, one person, then CLICK_THROUGH 47–65 on the database.
  2. Search/sort on the counselor's per-student Essays tab? Not now: a student has a handful of essays; revisit with a firm-wide essay list.
  3. Remove `saveEssayDraft` and `documents.drafts`? After the migration is live and legacy drafts have been imported as versions; leave read-only until then.
  4. Should a counselor's own thread message count as news for teammates? Yes (as built): a teammate's comment or edit shows in your Students tab; your own never does.
  5. Should "Reply" in the Students tab also mark read? Yes (as built): replying marks the student's messages read.

## Fixes before review (after D, same branch)

Asked for after the four briefs; one commit each. Migrations 19 and 20 are not on the database and were edited in place.

- f9838ca — Fail closed: the essay-text check on `propose_message`, `propose_parent_update`, `propose_student_reply` refuses ("Couldn’t check this draft against the student’s essays. Try again.") when the essays or versions cannot be read. Decision: `studentEssayTexts` throws on a failed versions read too, so a partial read is never a pass; the essay AI features already turn that into an error.
- 097c6df — The assistant's reply is checked with `removeEssayEcho` once `get_essay` has run in the turn, before it is saved or returned: runs become "[essay text removed]" plus one sentence. Decision: the saved thread holds the cleaned text (a reload never shows the run). Left: a later turn that echoes from history without a new get_essay is not checked.
- 4367097 — "Save for me" in the AI tab: a firm-only note (`essay_comments.counselor_only`, migration 19 in place), never sent to the student, never read by anything that drafts. Decision: things to remember were not used, because marking them counselor-only needs a change to an applied table.
- f6f11e2 — `student_messages.proposal_id` (migration 20 in place), unique where set: an approved "Reply in Platinum" card posts once even when the decision save fails and the counselor approves again.
- 8a8b971 — test-assistant's essay-line check no longer fails after 4 PM Pacific.
- Checks: all six pass. Left: push 19 + 20 together, then CLICK_THROUGH 47–65 (add "Save for me" at step 58).

