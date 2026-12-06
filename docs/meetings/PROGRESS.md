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
- Q10. Should `claim_meeting` write an Activity line? **No** for now; the meeting row shows the counselor.
- Q11. A decision-word line like "Keep working on the essay" is made done. Narrow the list (drop "keep")? **No** until real lines show it; the counselor reopens with one press (R1).
