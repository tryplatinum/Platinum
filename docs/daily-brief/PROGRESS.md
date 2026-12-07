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
- Commit: see the next line.

Decisions: no `check (state = 'ready' or lines = [])`, so phase 3 may keep yesterday's lines in place while a Write again is `writing` or after it fails; no database function for the cleanup (the plan's server-side delete is enough, the table has no other writer).

Left: phase 3 (server: facts, `dailyBrief` feature, `todayBrief` action, caching, Write again, allowance, failures, the 14-day cleanup in the write path and `dispatchFirm`, tripwire, real-API check), 4 (Today), 5 (close-out; docs/OVERVIEW.md must list 027 as Not pushed).
