# Transcripts part 2 — progress

Branch `feat/transcript-drafts`, created from `feat/transcripts` (ba0aaa4) because `feat/transcripts` is not yet merged into `main`.

Brief: private prompt "transcripts part 2" (from transcript to drafts, automatically). Phases 1–7.


## Phase 1: plan (done, commit COMMIT_PENDING)

**Done.** `docs/transcripts/PLAN-2.md` (no code): today's drafting path with files; the three `ready_transcript()` call sites; where drafting is queued and run; how server-written drafts reach the screen (meeting reload on `draft_status = ready`, Inbox notice rows, briefing line, the existing Activity function called as the caller); the size plan; the data model; the merge rule for existing drafts; the 14-day rule; prompt and grounding rules; every new action; risks R1–R12; questions Q1–Q10. A short BUILD_LOG entry. All six checks passed before the commit.

**Decisions (PLAN-2 sections in brackets).**
- D1. Queue in the same request that marks a transcript ready (conditional update, idempotent by transcript id); the sweep also queues ready rows after a `DRAFTS_SINCE` constant (3.1, Q8).
- D2. Run on `/api/ai` (120 s) as server-run features `transcriptDraftRun`, `transcriptDraftRetry`, `transcriptDraftFamily`, one step per call, driven by browsers (the page that got ready, the 15-s transcript poll, app load). `/api/documents` (60 s) cannot hold a draft call; `waitUntil` and self-calls are not used. No cron: with every tab closed nothing runs until a member opens Platinum (3.2, R2).
- D3. No claim column: while `drafting`, `drafted_at` is the claim time (stale after 3 minutes); on `ready` it is the finish time.
- D4. Facts on the server: `loadCaseload` with the caller's client + `buildFacts` from `src/lib/facts.ts`, today from `firmToday`. The mapper `meetingDraftsFrom` moves to a pure `src/lib/meetingDrafts.ts` shared by both sides.
- D5. Recommend two additions to Phase 2's migration beyond the brief: `save_transcript_drafts` (one transaction for drafts, agreements and status; PT409 if the meeting moved) and a trigger keeping server-written `meetings.ai` from a stale browser save (6.2, Q1).
- D6. Replaced transcript: only items that are pending, unapproved, without `original` and matching their stored fingerprint (`ai.auto.fingerprints`) are replaced. Drafts made from the counselor's notes (no `ai.auto`) are never touched; "Draft again from the transcript" is offered (7, Q2).
- D7. Transcript drafting has one engine, the server: "Draft follow-ups" on a transcript and Log a meeting with a ready paste wait on `transcriptDraftRun`; notes-only drafting and Tasks only stay in the browser.
- D8. No invented dates: transcript path asks for `dueDate: null` when unsaid; code sets `dueDateBasis: 'unsaid'` with a labelled placeholder (`tasks.due_date` is not null) (9, Q5). Times on items are re-grounded by code from evidence quotes.
- D9. The recap today ignores the student's language; recommend the student's language plus an English twin (6.3, Q6). Essay guard on every message draft drops a hit and says so.
- D10. No new setting; everything behind `RECORDING` (Q7).

**Found in the code, for later phases.**
- `log_meeting_drafts_ready` needs `auth.uid()`: call it with the caller's client, not the service role.
- The meeting-notice save path uses `apply_changes` without `expect` (`src/store/store.ts` ~line 705): risk R1.
- `scripts/test-transcripts.ts` asserts `api/ai.ts`, `server/prompts.ts`, `server/claude.ts` and `server/agent` never touch transcripts: Phases 4 and 6 must narrow this check, not drop it (R9).
- `StudentFacts` has no student language; `draftFromMeeting`'s recap is English only today.

**Left.** Phases 2 to 7. Questions Q1–Q10 in PLAN-2 section 14.
