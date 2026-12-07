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
