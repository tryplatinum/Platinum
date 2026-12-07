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
