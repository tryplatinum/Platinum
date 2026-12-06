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
