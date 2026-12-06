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
