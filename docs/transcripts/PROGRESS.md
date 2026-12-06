# Meeting transcripts, part 1: progress

Branch `feat/transcripts`, from main at 29dfc14. One phase per agent. Each phase appends below: what was done, the commit hash, what is left, decisions made.

## Phase 1: research and plan (done, commit a266e1b)

**Done.** `docs/transcripts/PLAN.md`: outside facts with sources (Groq, browser capture, Zoom, Meet, Vercel and Supabase limits; anything not settled marked unverified), decisions, data model, every action, recorder states, chunk sizes, how each source becomes the standard transcript, settings, risks, questions. A short BUILD_LOG entry. No code. All six checks passed before the commit.

**Decisions (PLAN.md section 2, for Aaron to confirm).**
- One Groq request holds at most 24 MB and about 10 minutes. Groq's `url` input is not used in part 1.
- The recorder restarts MediaRecorder every 10 minutes (a part) with 60-second slices. The server joins a part's slices and sends one request per part. Bucket path `firm/meeting/transcript/chunk-PPP-NNN` (part, slice), a small change from the brief's `chunk-NNN`.
- **Meet cannot go server-side without ffmpeg** (video, likely hundreds of MB). Phase 7 builds the "Upload the recording's audio" guidance. Phase 5's upload accepts the MP4 and prepares 16 kHz WAV parts in the browser. Phase 5 must measure memory for 60 minutes.
- Zoom: audio-only M4A of 24 MB or less only; larger gets "too large" with download-and-upload guidance (Q2).
- The phase 2 schema adds three columns the brief did not list: `parts jsonb`, `consent_ticked boolean`, `failed_at timestamptz`. `recording_consent_by` is set by a trigger. `auto_record` goes on `counselor_profiles`, which is already private to its member.
- Zoom scope: `cloud_recording:read:list_recording_files` (user level).

**Must not be missed.** `vercel.json` has `microphone=()` and `display-capture=()`, and `scripts/check-headers.ts` requires `microphone=()`. Phase 4 must open both to `self`.

**Left.** Phases 2 to 9. Open questions Q1 to Q5 are in PLAN.md section 9.

## Phase 2: data (done, commit 6cf31be)

**Done.** Migration `20261215000021_meeting_transcripts.sql` (add only, **not pushed**; remote and local both ended at `…000020` on Dec 5, read with `migration list` against the linked project from the main checkout's config, since this worktree is not linked).
- `meeting_transcripts` as in PLAN.md section 3, plus `parts`, `consent_ticked`, `failed_at`. Composite firm keys to students and meetings; a trigger checks the meeting is the same student's and keeps firm, student, meeting, source, maker fixed. Partial unique indexes: one `ready` and one `recording` per meeting. Members of the firm select; no member insert, update or delete (server only). `ready_transcript(id, body, segments, language, seconds)`, service role only, marks the older ready one `replaced` in the same call.
- `recordings_to_remove` (server only): an after-delete trigger on a transcript notes `firm/meeting/transcript/`, so student, meeting and firm deletion leave a note for the server to remove the audio (like `stored_files_to_remove`).
- `students.recording_consent_at/_by/_method`, `recording_opt_out`. Changed only through `set_recording_consent(student, method|null, at|null, opt_out)` (any member of the firm; `_by` = caller; no future date). A trigger keeps the four columns on any save by a signed-in person, and a new row from a browser starts without consent. `src/data/repo.ts` no longer sends them.
- `counselor_profiles.auto_record boolean not null default false`.
- Bucket `recordings`: private, 25 MB, audio, video/mp4 and transcript-file types; **no storage policy at all** (signed upload URLs from the server; only the service role reads and deletes).
- `shared/transcripts.ts` (constants, row schema, `StandardTranscript`, `recordingAllowed`). `src/services/transcripts.ts` + `transcripts.csv` in Download my data (text with times, never audio). `database.types.ts` by hand. `docs/access.json`/`ACCESS.md`, `test-access`, `test-isolation-offline`, `test-accounts-db`, `test-integrity` (student and firm deletion), `test-consent-db` (new consent and transcript section), `test-export`.

**Decisions.**
- `parts` is readable by members (only seconds and counts); a column grant would break `select=*` reads. Clients should still list `TRANSCRIPT_COLUMNS`.
- Undoing a deleted student or meeting does not bring back recording consent or transcripts (fails safe: nothing arms).
- The 500 MB per-firm cap is the server's (`FIRM_RECORDINGS_BYTES`); the PGlite storage stand-in has no sizes.

**Left for phase 3.** Remove `recordings` objects: drain `recordings_to_remove` (next to `removeLeftBehind` in `server/account.ts`/`documentSorting.ts`), delete the firm's `recordings/firm/` prefix in `deleteFirm`, and the audio after ready/cancel/24 h. Then phases 4 to 9.
