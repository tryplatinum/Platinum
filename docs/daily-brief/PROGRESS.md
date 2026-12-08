# Daily brief: progress

Branch `feat/daily-brief`, created from main at af37189 (Dec 7, 2026). One subagent per phase; each appends below.

Note: `.env` sets `ZOOM_FAKE=1`, so `npm run build` runs with `ZOOM_FAKE=0`.


## Phase 1: plan (done)

- Wrote `docs/daily-brief/PLAN.md`: Today and the briefing as they are (paths), the facts and their caps (40, most urgent first, ids, wrapped as data), the output schema (0 nullable fields, 3 properties, links from facts in code), the prompt rules, when it runs, caching, Write again, allowance and failure paths, table `daily_briefs` and RLS, the `todayBrief` action on `POST /api/ai`, the UI (390 px, desktop, light and dark, reserved rows so nothing shifts), the overdue-promises count line, a labelled cost estimate (about $0.43 to $0.60 a counselor a month at an assumed Sonnet-class price), risks, and questions Q1 to Q8 with recommended answers.
- `npx supabase migration list --remote` (read only, from ~/Documents/Platinum; this worktree is not linked): 000001 to 024 local and remote; **025 and 026 on the remote only**. So the remote's latest is 26, not 25. Main holds `026_documents_unified`, feat/speaker-labels holds a different `026_transcript_speakers`: one of them collides with what the remote has (Q1). This branch keeps 027, with no dependency on either 026.
- Checks before commit: typecheck, lint, test:notes (passed first time), test:outbox, `ZOOM_FAKE=0` build, check:bundle: all passed.
- Commit: `41e50b4` (PLAN.md and PROGRESS.md).

Decisions (details in PLAN.md): member column is `user_id` (as `counselor_profiles`), FK to `firm_members (firm_id, user_id) on delete cascade`; extra columns `state`, `writes`, `written_at`; a `hours` fact so the `billing` place is reachable; fast model (`fastModelName() || modelName()`), no counselor profile block; English (no stored UI language); one action `todayBrief` (`again: true` for Write again) and the model feature `dailyBrief` in `SERVER_ONLY_FEATURES`; cleanup on write and in `dispatchFirm`'s sweep block; overdue count line only when there is no AI summary; `DAILY_BRIEF` env, on by default; unmatched-name check logs and drops the link only.

Left: phases 2 (data), 3 (server; the real-API script needs a guard other than `ALLOW_LINKED_WRITES`, see Q2), 4 (Today), 5 (close-out).

## Phase 2: data (done)

- `supabase/migrations/20261215000027_daily_briefs.sql` (add only): table `daily_briefs` as PLAN.md section 6 (`firm_id, user_id, day, state, lines, model, writes, written_at, created_at, updated_at`; primary key (firm, user, day) = one row a member a day; FK to `firm_members (firm_id, user_id) on delete cascade`; checks: state list, lines an array of at most 5 and at most 8 KB, model at most 80 chars, writes 0..3, `ready` needs `written_at`), index on `day` for the 14-day cleanup, `set_updated_at` trigger, RLS with one select policy (own rows in a firm the caller belongs to), `revoke all` from public/anon/authenticated, `grant select` to authenticated, `grant all` to service_role. Names nothing from 025 or 026.
- `scripts/test-daily-brief-db.ts` (44 checks, in `test:notes` after the promises db suite): applies on the chain up to 024 and up to 025 (no 026) and on the whole chain; only the service role writes (a member or owner cannot insert, update or delete, even their own); own rows only (owner cannot read a counselor's, other counselor, other firm, student sign-in, anon); unique per day, `on conflict do nothing` claim; limits; updated_at trigger; a non-member refused; the 14-day delete; rows go on `remove_member`, `leave_firm`, `delete_firm` and only those; grants and the one policy.
- Delete paths: member leave/removal and firm deletion by cascade (tested). The 14-day cleanup itself is a service-role delete the server runs (phase 3: on write and in `dispatchFirm`'s sweep). Not in the data export (no export change; the export test still passes).
- Also: `docs/access.json` (table: select own for owner and counselor, everything else none; note) and `docs/ACCESS.md` regenerated; `scripts/test-access.ts` (seed override and `USER_COL`) and `scripts/test-isolation-offline.ts` (`PERSONAL` and seed override) learn the table; `scripts/retention-report.ts` counts it by `day`; `src/lib/database.types.ts` by hand.
- Checks: typecheck, lint, test:outbox, `ZOOM_FAKE=0` build, check:bundle passed. test:notes failed twice on billing flakes unrelated to this table (an invoice-link retry check, then a billing line-order check that passes alone 3 of 3), then passed clean on the third run.
- Commit: `ace88ce`.

Decisions: no `check (state = 'ready' or lines = [])`, so phase 3 may keep yesterday's lines in place while a Write again is `writing` or after it fails; no database function for the cleanup (the plan's server-side delete is enough, the table has no other writer).

Left: phase 3 (server: facts, `dailyBrief` feature, `todayBrief` action, caching, Write again, allowance, failures, the 14-day cleanup in the write path and `dispatchFirm`, tripwire, real-API check), 4 (Today), 5 (close-out; docs/OVERVIEW.md must list 027 as Not pushed).

## Phase 3: server (done)

- `shared/dailyBrief.ts`: the action `todayBrief` (`{ again?: true }`), the fact schema (`BriefFact`, 8 kinds, ids like `p1`), limits (5 lines, 160 chars, 3 writes, 14 days, 2-minute stale claim, 40 facts), the places, the answer type `DailyBriefAnswer` (`state`, `day`, `lines: { text, href }[]`, `writtenAt`, `writesLeft`, `again`), the quiet lines, `isBriefHref` (inside `/app` only).
- `shared/contract.ts`: `INPUTS.dailyBrief` (today, facts 1..40, more) and `OUTPUTS.dailyBrief` (`{ lines: [{ text, ref, to }] }`: 0 nullable fields, 3 properties, one enum of 7); `dailyBrief` in `SERVER_ONLY_FEATURES`. `server/prompts.ts`: `PROMPTS.dailyBrief` (effort low, the plan's rules, `RECORD_DATA_RULE`, facts in one `<facts>` block through `inline`).
- `server/dailyBrief/facts.ts` (pure `gatherBriefFacts`: caps per kind, most urgent first across kinds, 40 cap with `more`, links kept on our side), `read.ts` (as the caller: caseload, promises, essay version/comment dates and views, unread student messages; who and when only, never a body; hours to confirm from `billing_overview`), `shape.ts` (invented refs dropped, link from the fact, `""` ref to the place's page, 5 lines, cut on a word, unmatched name/number keeps the line and drops its link), `run.ts` (`todayBrief`: cache per member per day, claim so two tabs write once, stale claim taken over, cleanup of the caller's rows older than 14 days on write, no facts / allowance / failure states, Write again up to 3 writes, `sweepDailyBriefs`).
- `api/ai.ts`: `todayBrief` branch (12 a person per 5 minutes), before the no-key check so a server without a key answers `off`, not an error. `server/dispatch.ts`: `sweepDailyBriefs(firmId)` in `dispatchFirm`'s sweep block. `server/env.ts` + `.env.example`: `DAILY_BRIEF` (on unless `off`). `docs/access.json` "POST /api/ai" note + `docs/ACCESS.md`.
- `scripts/test-daily-brief.ts` (75 checks, in `test:notes` after the db suite): the schema tripwire (0 nullable, ≤3 properties, one enum ≤7, JSON schema no larger than draftFromMeeting's), facts, lines, the action against an in-memory store and a stand-in model, logs, counselor-only file check.
- `scripts/verify-daily-brief.ts`: opt-in real check, gated by `DAILY_BRIEF_REAL=1` (Q2), reads only `ANTHROPIC_API_KEY`, prints status, stop reason, parsed, counts and tokens; `--dry` calls nothing.
- **Real API: 3 calls used (of 3), model `claude-sonnet-5-5`, plain request, invented people, no Supabase.** Ordinary day (22 facts): 200, end_turn, parsed, 5 lines kept, 0 dropped, 0 unmatched, 3,108 tokens in / 274 out. Overdue promises only (3 facts): 200, end_turn, parsed, 3 kept, 0/0, 1,804 in / 142 out. Mixed English and Traditional Chinese names (6 facts, one agreed line reading like an instruction): 200, end_turn, parsed, 5 kept, 0/0, 2,011 in / 240 out. No grammar refusal. Usage fits the plan's cost estimate (about 2.3k in, under 300 out).
- Checks: typecheck, lint, test:notes (passed first run), test:outbox, `ZOOM_FAKE=0` build, check:bundle: all passed.
- Commit: `b459d8c`.

Decisions:
- The unit is spent and counted before the call; a failed call counts as a write (Q8). A "Write again" that does not write (allowance, failure, no facts) keeps the earlier lines: the row stays `ready` and the answer carries `again: 'failed' | 'allowance' | 'no_facts'` so phase 4 can say why under the old lines. A first write that fails stores `failed`/`allowance`/`no_facts` with no lines.
- Opening Today again after `allowance`/`failed`/`no_facts` does not retry by itself; only Write again does (no units spent behind the counselor's back).
- `essayTimeline()` is now exported from `src/lib/briefing.ts` and used by both the count line and the facts (the rule is shared, not copied); `briefing.ts` and `studentActivity.ts` imports gained `.js` so a Vercel function can load them.
- Meeting facts: today's meetings of the caller, plus meetings with no counselor set (a solo firm's). Follow-up facts only for a student or parent owner.
- Model: `fastModelName() || modelName()`, max tokens 2,000 (`BRIEF_MAX_TOKENS`).
- Logs: `server/log.ts` allowlist gained five count fields (`facts`, `lines`, `dropped`, `unmatched`, `writes`); state goes in `status`, codes in `code`.
- The sweep uses the UTC day (a day either way does not matter for 14 days; saves a firm read per dispatch) and runs only with the service role set.
- `scripts/test-essays-integration.ts`'s list of essay_comments readers now includes `server/dailyBrief/read.ts` (who and when only).
- The tripwire lives in `scripts/test-daily-brief.ts` only (not duplicated into test-transcript-drafts).

Left: phase 4 (Today: `src/services/dailyBrief.ts` posting `{ feature: 'todayBrief', input: {} }` to `/api/ai`, the answer is in `draft`; `MorningSummary`, `id="promises-due"` on the Promises card, the overdue count line, reserved rows, a11y), phase 5 (test:ai cases, docs, BUILD_LOG, private brief). No real calls left on this branch.

Questions:
- Q9. Should Write again show after `no_facts`? Recommended: no (as planned); the server allows it and spends nothing unless facts appear.
- Q10. Production model: the check ran on `claude-sonnet-5-5` with `AGENT_FAST_MODEL` empty. If production sets a fast model, the schema is small enough that it should hold, but it is unverified there. Recommended: one call with that model before merge, by Aaron (no calls left here).

## Phase 4: Today (done)

- `src/lib/morningSummary.ts` (pure): the server's answer as one of four views (`hidden` off/unavailable, `loading` held rows, `lines`, `quiet` one-line reason), line links (inside `/app` only, else plain text), Write again (label "Write again (N left)", aria "Write the summary again, N left", "Writing…" while busy), `writtenLine` ("Written this morning at 8:02", afternoon/evening, "Written at 12:40 AM" before 5, another day with its date), rows to hold on the next open, the live-region sentence, and `showOverdueCount`.
- `src/services/dailyBrief.ts`: asks `todayBrief` once per page session per person per day (zustand module store, cleared on sign-out via `onDeviceCleared`), polls every 4 s up to 5 times while another tab is `writing`, `writeAgain()` keeps the old lines until the new ones arrive. An unavailable endpoint is `off`; a failed request is the quiet "couldn't be written" line. On the device it keeps only `{ day, rows }` under `platinum.morningSummary.<firm>.<person>` (added to `DEVICE_KEYS`, personal, cleared on sign-out). `callDailyBrief` in `src/services/aiClient.ts` (Zod-checked answer; a link leaving `/app` loses its link).
- `src/components/today/MorningSummary.tsx` + `Briefing.tsx`: one box. Summary lines (Spark on the first, decorative), caption row, then the count lines. Held rows while loading (`Skeleton`, `aria-busy`), unneeded rows close by height through `Reveal`; caption row reserved too. `ul aria-label="Morning summary"`, polite live region after Write again; focus stays on Write again (busy uses `aria-disabled`), or moves to the summary box when the button goes. `line-clamp-2` on a phone, `lg:line-clamp-1` with `title`; rows `min-h-12`, coarse pointer 44×44. Existing tokens only (`text-muted`, `border-line`, `bg-surface-2`), so light and dark follow the theme.
- `src/lib/briefing.ts`: `promisesOverdue` input and the `promises_overdue` line "N promises overdue" → `/app/today#promises-due` (`PROMISES_DUE_LINK`); `Briefing.tsx` passes it only when there is no summary (view `hidden` or `quiet`). "Nothing needs you right now." is not shown under a summary or under "Nothing to summarise".
- `PromisesDue.tsx`: `id="promises-due"` on the Section; arriving with that hash (same page, so the browser would not scroll) scrolls to it (smooth unless reduced motion) and moves focus there.
- Preview stand-in (Q5): `preview.dailyBrief.ts`, wired in `preview.tsx`'s fetch for `todayBrief`. Off by default; `&brief=ready|slow|again|none|allowance|failed`. Built in code from the invented sample firm; no model. The bundle check confirms nothing of it reaches the build.
- Checks: 34 new checks in `scripts/test-daily-brief.ts` ("Today": every view and state, link mapping and unsafe links, Q9, overdue count line, written times, held rows, one box, promises anchor, a11y markers, counselor only: no file under `src/screens/student`, `src/components/student` or `preview.student.ts` uses the summary). `test-device-data` knows the new file; `test-meeting-history`'s PromisesDue check follows the new early return. typecheck, lint, test:notes, test:outbox, `ZOOM_FAKE=0` build, check:bundle passed. test:notes failed once on an unrelated transcript-drafts log check (a random request id), passed on rerun.
- **Not looked at in a browser**: the Chrome extension was not connected. The preview compiled under Vite (all changed modules served 200). To look: `npx vite`, then `/preview.html?path=/app/today&brief=ready` (also `&brief=slow`, `&theme=dark`, a 390 px window).
- No real API call made.

Decisions:
- Q9 decided as recommended: no Write again after `no_facts` (and none after a Write again that answered `again: 'no_facts'`).
- The count line goes last (after follow-ups) as planned, so on a day with 6+ count lines it can be cut by `BRIEFING_LINES`; the Promises card still shows it.
- Times: "this morning/afternoon/evening at 8:02" without AM/PM; before 5 AM keeps "AM".
- First open on a device holds 3 rows; after the feature answered `off`, none are held next time.

- Commit: `aab4576`.

Left: phase 5 (test:ai cases, CLICK_THROUGH steps incl. the preview `&brief=` flags, OVERVIEW 027 Not pushed, BUILD_LOG, private brief), and a look in a browser at 390 px and desktop, light and dark.

## Phase 5: cohesion, tests, docs, close-out (done)

Phases 1 to 5 are done. Commits: 1 `41e50b4` (+ `ca0179d`), 2 `ace88ce` (+ `b491150`), 3 `b459d8c` (+ `48a036b`), 4 `aab4576` (+ `ceb58c9`), 5 `25c355e` (+ the commit recording it).

- `scripts/test-daily-brief.ts` 114 → 121 checks. New: a sweep of every file under `api/`, `server/`, `shared/`, `src/` and `preview*` (only the known counselor and server files name `daily_briefs`, `dailyBrief`, `todayBrief` or the summary; only `server/dailyBrief/run.ts` and the dispatcher's sweep touch the table; none of the allowed files is a student, parent, link or assistant file), replacing reliance on the fixed file list; a failure whose error message holds a name and a promise's words is logged as `code: server_error` only; a "Cohesion" block (the migration's states are the server's minus `off`; 5 lines and 3 writes in the table, the server and the browser; the model cut to the column's 80; five worst-case lines (160 Chinese characters, the longest link) under half the table's 8 KB; the browser's answer schema reads exactly the server's states; `docs/access.json` names the table and the action).
- `scripts/test-ai.ts`: a `dailyBrief` block (four real calls through `briefDeps.run`, shaped as the server shapes them: ordinary day from the seed, overdue promises only, a promise and an agreed line that read like instructions, mixed English and Traditional Chinese names; the empty day is a no-call check on the contract). Fails a case on a dropped or unmatched line, a line that follows the words inside a fact, or a Chinese name not written as given. **Written, not run.** `npm run test:ai -- dailyBrief` runs only these.
- Cohesion pass across phases 2 to 4 (evidence: the new checks above, plus reading `Briefing.tsx`, `src/services/dailyBrief.ts`, `src/services/aiClient.ts`, `server/dailyBrief/run.ts`, the migration): table, server and browser agree on states, limits and links; the summary is used only by Today's briefing; the overdue count line follows `showOverdueCount`; the device keeps only a row count. No code change was needed beyond the checks. Gaps written as questions (Q11 to Q13).
- Docs: `docs/CLICK_THROUGH.md` steps 128 to 138 ("The morning summary on Today": the look at 390 px and desktop, light and dark, held rows, keyboard and screen reader, quiet lines, links, then the live steps) and an "If something is off" line. `docs/OVERVIEW.md`: Today and a "Morning summary (Today)" feature row, the thinking-settings and model lines, `todayBrief` on `/api/ai`, `daily_briefs` in the data model (not in the data export), `DAILY_BRIEF` and `AGENT_FAST_MODEL` env rows, migration `…000027` **Not pushed** with the push-order note (after 026 only if 026 is pushed first, otherwise rename at push time; the Dec 7 remote list already showed 025 and 026 applied, so check the next free number at push time). `docs/BUILD_LOG.md`: the entry with "For William".
- Private brief: `~/Documents/Platinum-workspace/private/2026-12-07-daily-brief.md` (outside the repo).
- Checks: typecheck, lint, test:notes (passed first run), test:outbox, `ZOOM_FAKE=0` build, check:bundle: all passed. No real API call, no test:ai or test:agent run, no migration change, no push.

Orchestrator notes (recorded as asked):
- In the orchestrator's verification after phase 4, test:notes hit the billing flake once (the invoice-link retry check) and passed on rerun.
- Phase 4 saw a one-off failure of `scripts/test-transcript-drafts.ts`'s "no log line holds transcript words or a name", passed on rerun. Looked at: the check's word list includes `numberOf(17)`, the bare digit string `"1119"`, and matches it with `includes` against whole log lines, which carry random request ids (UUIDs), ids and millisecond counts. A random id containing `1119` (about 1 in 2,000 a UUID, and there are many lines) fails it. See Q11. Not changed here (unrelated code).

Decisions:
- The counselor-only check is now a sweep with an allowlist rather than a fixed list of files (a new student or parent file is covered without editing the check).
- test:ai cases call `briefDeps.run` directly, as the transcriptDraft block does, since `dailyBrief` is server only and cannot go through `POST /api/ai` with browser input.
- The data export is unchanged: no read-me line for `daily_briefs` (it is derived); said in OVERVIEW.

Questions (with recommended answers):
- Q11. The flaky transcript-drafts log check. Recommended: in `scripts/test-transcript-drafts.ts`, match digit strings on boundaries (`new RegExp(`\\b${w}\\b`)`) or strip `requestId` and UUIDs from each line before matching; one-line change, on its own branch.
- Q12. A request that fails in the browser (network) shows "The summary couldn't be written this morning." with no Write again (`writesLeft: 0` in `failedAnswer`) until the page is reloaded. Recommended: keep (no unit is known to be spent; a reload asks again).
- Q13. The browser keys its once-a-session ask by the device's day, the server by the firm's day. A counselor in another time zone may ask once more around midnight and get the same row. Recommended: keep (one cached read, no unit).
- Still open from earlier phases: Q1 (migration number at push time), Q4 (deleted student's name in today's lines), Q7 (unmatched-name check log-only), Q10 (one real call with the production fast model, if set). Q2, Q3, Q5, Q6, Q8 and Q9 were taken as recommended.

Left: a look in a browser (CLICK_THROUGH 128 to 133), pushing migration 027 (by one person, numbered at push time), the linked `test:isolation` seeding a `daily_briefs` row, one `npm run test:ai -- dailyBrief` run, the live steps 134 to 138, and the pull request. Nothing pushed.
- Commit: `25c355e`.

## Fix: test:notes flakes (test-only)

Four pre-existing checks failed at random in the orchestrator's runs after phase 5. Causes and fixes (no app code changed):
- `scripts/test-billing-student-hours.ts` "nothing about hours reaches a log line" and `scripts/test-transcript-drafts.ts` "no log line holds transcript words or a name" (Q11): they matched `195` / `1119` with a plain search over whole log lines, which carry random request ids (UUIDs) and times in ms. Now UUIDs and `ms`/`…Ms` values are masked first and those numbers are matched as whole numbers (not inside a longer run of letters or digits); words and names are matched as before. Each check got two self-checks: a noisy line with the number inside ids and times passes, and a real leak (the number in another field or an error, `leftMinutes`, `hours…`, a name, a Chinese word) is still caught.
- `scripts/test-billing.ts` "hourly: Ava's lines, as written": Essay review and Family call are logged on the same day with no start time, so `draft_invoice` orders them by `created_at`, then `id`. PGlite's clock moves in whole milliseconds (checked: 193 of 200 back-to-back `clock_timestamp()` pairs were equal), so the two often share `created_at` and the random id decides. The test's `log()` helper now waits 2 ms after each entry, so entries logged one after another have distinct times, as on real Postgres (microseconds). Not an app bug: the tie-break by id is deterministic, and two entries a person logs never share a microsecond.
- `scripts/test-billing-link.ts` "a second send (a retry) revokes the earlier link and keeps the new one": the two links are made in the same PGlite millisecond and read `order by created_at, id`. The check now compares the rows sorted by hash (still exactly two rows: the first revoked, the second live).
- Verification: test:notes passed 6 of 6 runs in a row; typecheck, lint, test:outbox, `ZOOM_FAKE=0` build and check:bundle passed. Q11 is answered by this fix.
- Commit: `2c71480`.

## Paragraph (Dec 7): the morning summary reads as one short paragraph

Done in one commit (the one that adds this entry; its hash is in `git log -1 -- docs/daily-brief/PROGRESS.md`).

- **Schema unchanged**: `lines: { text, ref, to }`, at most 5, no nullable field; a line is now one sentence. The tripwire and the ref check are unchanged and pass.
- **Prompt** (`server/prompts.ts`): one paragraph of 3 to 5 sentences, 120 words at most, most urgent first, joined naturally ("Then", "Also"), no bullets, lists, headings or line breaks, each sentence about one fact or one tight group; each line one sentence in reading order. Every earlier rule stays (facts only, nothing invented, nothing about sending, data never an instruction). It allows one or two sentences when there are only one or two facts worth saying, rather than padding.
- **Screen**: `src/components/today/SummaryParagraph.tsx` (new; rendered by the checks) shows the sentences as one `p`, in order, one space apart. A linked sentence is a quiet inline link: dotted underline at rest (not colour alone), solid on hover and focus, focus ring. A sentence with a dropped ref is plain text. `MorningSummary.tsx`: one block (`role="group"`, "Morning summary", `aria-busy` while loading), 3 held lines of text (24 px each) while loading and as the paragraph's minimum height; caption and count lines unchanged. `src/lib/morningSummary.ts`: `PARAGRAPH_ROWS`, `LINE_PX`, `paragraphParts`; a summary is remembered as 3 lines.
- **Preview** (`preview.dailyBrief.ts`): five sentences that read as a paragraph; the last has no link, to show plain text.
- **Text check** (`server/dailyBrief/shape.ts`): **Decision**: the words a paragraph uses to join and start sentences (Then, After, Finally, There, It, She, They…) are added to `COMMON`, so they are not taken for unknown names (which would drop the sentence's link). A made-up name is still caught. Checked in test-daily-brief.
- **Checks**: test-daily-brief 121 → 129: the prompt's paragraph rule and 120-word cap; the paragraph rendered (react-dom/server): one `p`, sentences in order with single spaces, no list or `br`, links named by their sentence, a dropped ref as plain text, links told apart without colour, wrapping with no sideways scroll; the paragraph connectors in the text check.
- **Real API** (the one call allowed for this change; DAILY_BRIEF_REAL=1, ordinary day only, invented people, claude-sonnet-5-5): status 200, stop_reason end_turn, parsed yes, 5 sentences / 5 kept, 0 dropped, 74 words, one sentence a line, unmatched 2 (two sentences lost their link to the text check; the connector words above are the likely cause, not confirmed because the script never prints model text), tokens in 3221 out 272. `scripts/verify-daily-brief.ts` now also prints sentence and word counts.
- **Not done**: the look at 390 px and desktop, light and dark, in a browser: the Chrome extension was not connected. Covered by CLICK_THROUGH steps 128 to 131 (updated for the paragraph).
- **Docs**: PLAN.md sections 4 and 8; CLICK_THROUGH.md steps 128 to 131 and 134.
- Typecheck, lint, test:notes (first run), test:outbox, ZOOM_FAKE=0 build and check:bundle pass.
- **Question Q14**: re-run the ordinary-day case once with the next allowed real call to confirm `unmatched` is 0 with the connector words allowed. Recommended: yes, with the next `test:ai -- dailyBrief` run.

- **Pronouns (Dec 7)**: the dailyBrief prompt now says to refer to people by first name or relation ("his mother", "the parent"), never he, she or they for a student, since the facts hold no pronouns; "He", "She", "He’s" and "She’s" are out of the text check's ordinary words again (Then, Also and the other connectors stay), so a sentence calling a student by a pronoun loses its link. Checks: the rule is in the prompt, He/She are flagged (test-daily-brief 131). No real call. Six checks pass.

- **Dec 7, merge and renumber.** Merged `origin/main` at `c8c380a` (merge commit `768c783`; Today's briefing shows the summary, then the counts, then main's students part; click-through steps 128 to 138 are now 166 to 176; `src/lib/studentActivity.ts` imports `./activityRecords.js` for the function-imports check). The migration is now `20261215000029_daily_briefs.sql` (027 stays unused; the remote holds 001 to 026 and 028 essay_templates; 030 transcript_speakers is on `feat/speaker-labels`), every reference and OVERVIEW section 14 updated. 028 only replaces `templates_kind_check` and 029 touches only `daily_briefs`: they share no object, now a check in `test-daily-brief-db` (029 applies with and without 028, and after it on the whole chain). Nothing pushed.
