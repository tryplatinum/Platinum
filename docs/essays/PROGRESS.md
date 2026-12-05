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
