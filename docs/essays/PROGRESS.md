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
