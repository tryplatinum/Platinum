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

## Phase 3: transcription service, server (done, commit 5b645a1)

**Done.** `server/transcribe/`:
- `groq.ts`: `transcribe(parts, { prompt, languageHint }, offset)` → standard transcript plus each part's seconds. `whisper-large-v3-turbo`, `verbose_json`, segment times, temperature 0; one request per part of at most 24 MB (larger refused as `too_large`, never cut); part k's times move on by the browser's measured seconds, else Groq's `duration`, else the last segment's end. `timedFetch(GROQ_CALL_MS = 40 s)`; 429 and 5xx tried twice more (1 s, 3 s, or `retry-after` up to 5 s); three 429s end as `rate_limited` with the wait. `sniffAudio` (WebM, Ogg, MP4/M4A, WAV, MP3). `groqFakeMode()` refuses `GROQ_FAKE=1` on a deployment or outside `npm run dev`.
- `fake.ts`: the invented Groq (answers like verbose_json, times from the audio's size).
- `prompt.ts`: the brief's sentence (Traditional, or Simplified per Q5's rule) plus names: student (both scripts), parents, counselor, school, colleges. Cautious count (3 a CJK character, 1 per 3 others) under 200 tokens, vocabulary dropped from the end. Terms are one line, ≤ 60 characters, no links.
- `normalize.ts`: `fromAudio`, `fromPaste`, `fromTranscriptFile` (.txt, .vtt and .srt with times and speakers, .docx through the new `docxFullText` in `server/fileText.ts`; 2 MB cap; type by name and first bytes). Control characters stripped, NFC, 400,000 characters with a "[Transcript shortened]" mark.
- `job.ts`: `transcribeNextPart(db, firm, transcript)`: one part per call (slices joined), consent checked first (none: `failed`/`consent`, audio removed at once, nothing sent), segments merged, after the last part `ready_transcript()` then audio removed. Final failure: `failed`, `failed_at`, code; audio kept 24 h. 429: stays `transcribing` with `retryAfter`. `cancelTranscript`. Refused unless `RECORDING=on`.
- `audio.ts`: paths, recursive listing, `removeTranscriptAudio`, `removeRecordingsLeftBehind` (drains `recordings_to_remove`, this firm's prefixes only, never a row still there), `sweepRecordings` (ready/replaced/cancelled, failed > 24 h, and the notes), `removeFirmRecordings`.
- Wired: `dispatchFirm` runs `sweepRecordings` (the app calls dispatch on load; errors logged, never block sends). `deleteFirm` removes `recordings/<firm>/` before `delete_firm` and drains the notes after.
- Settings `RECORDING`, `GROQ_API_KEY`, `GROQ_FAKE` in `server/env.ts`, `.env.example`, `vite.config.ts`'s `SERVER_ENV`. Checks: new `scripts/test-transcribe.ts` (70 checks, in `test:notes`), `test-safe-defaults` (GROQ_FAKE), `test-reliability` (Groq through the time limit, fits the 60-s routes), `fakeSupabase` answers storage `list`. All six checks pass.

**Decisions.**
- **Contract for phases 4 and 5: a row that may hold audio (or a stored transcript file) has `parts` set** (`[]` at `rec_start`/upload start). The server sets `parts` to null once its audio is gone, and the sweep only looks at rows with `parts` set.
- No route action yet: phases 4/5 add `transcribe`, `rec_cancel`, `transcript_retry` etc. to `api/documents.ts` (+ `docs/access.json`) calling `transcribeNextPart`/`cancelTranscript`. The sweep needs no action of its own (it rides on dispatch).
- No `language` is sent to Groq for a meeting (mixed languages; a wrong hint translates). The detected language heard longest is kept.
- A Groq timeout is a final failure (`groq_failed`, retry possible for 24 h); only 429 is "later".
- `transcript_retry` (phase 4/5) should check `parts` is not null (audio still there).

**Left.** Phase 4 also owns: "recording row with no slice for 15 min → transcribing" (needs slice times), headers for microphone/display-capture. Phases 4 to 9.

## Phase 4: the browser recorder (done, commit 1d59b82)

**Done.**
- `shared/recorder.ts`: the pure decisions, for phase 9: `shouldArm` (server on, the counselor's auto_record, scheduled, start reached and not 10 minutes past nor past its end, consent and no opt-out, no transcript recording/transcribing/ready, not declined here, not busy, no other tab), `meetingToArm`, `whyNoRecording`, `countdownLeft`, `lockState`/`leaseFor`/`readLease` (lease 15 s, renewed every 5 s), `nextSlice`/`partFull`/`sliceName`/`parseSliceName`/`partsSummary`/`partsFromNames`, `autoStop` (end + 15 min; silence warn 9, stop 10; unknown level never stops), `rms`, `storedAudioType`, `elapsedText`.
- `server/transcribe/recorder.ts` + `api/documents.ts`: `rec_status`, `rec_auto`, `rec_start` (consent checked, `parts: []`, unique index → "already being recorded"), `rec_chunk` (maker only, status recording, part ≤ 99, slice ≤ 29, ≤ 25 MB, firm's waiting audio ≤ 500 MB from storage's listing, signed upload URL with upsert), `rec_finish` (parts, `audio_seconds`, `capture` when the call's audio was added; no slices → cancelled), `rec_cancel` (maker), `transcribe` (any member, one part), `transcript_retry` (owner or maker; refused once `parts` is null), `transcripts_sweep`. Extra per-person limits per action (`ACTION_LIMITS`). RECORDING off → 409 `recording_off` (status and sweep answer "off"). All in `docs/access.json`/`ACCESS.md`.
- Closed tab: `finishAbandoned` (in `transcripts_sweep` on app load and in `dispatchFirm`) moves a `recording` row older than 15 min whose newest slice (storage's `updated_at`/`created_at`) is older than 15 min to `transcribing`, parts read from slice names (seconds 0, so Groq's duration is used); none → cancelled.
- `src/services/recorder.ts` (zustand `useRecorder`): arming every 15 s and on focus in any counselor page (mounted in `Layout`), countdown, lock (localStorage lease + BroadcastChannel), getUserMedia, `rec_start`, MediaRecorder WebM/Opus else MP4 at 32 kbps, 60-s slices, a new part every 10 min of recorded time, uploads with backoff and a "not being saved" warning past 5 queued, Pause/Resume, Stop (last slice, drain ≤ 30 s, `rec_finish`, then `transcribe` until ready/failed, waiting on `retryAfter`), "Add the call's audio" (getDisplayMedia, Chrome/Edge desktop only; mixed with the mic in an AudioContext never connected to the speakers; starts a new part), lost microphone → Resume, pagehide flush (best effort), beforeunload warning while recording. On load, `transcripts_sweep` and drives any transcript still waiting.
- Screens: `RecorderBar` (top of every page), `RecordingFact` (BriefCard "Recording" row: Record, "Starts by itself at…", or why it is off with a link to consent), `RecordButton` on Today's schedule, phone line, Settings › You "Start recording automatically when a meeting starts", student Profile "Recording consent" (`#recording-consent`; method, day, Remove, "No recording for this family"; saved through `set_recording_consent`, store updated with `absorb`). `Student.recordingConsent` read in `shared/caseload.ts`.
- Notice line (en, zh-Hans, zh-Hant) `RECORDED_LINE` when RECORDING is on, the scheduling counselor's auto_record is on and consent is on record.
- Headers: `microphone=(self)`, `display-capture=(self)` in vercel.json and public/_headers; check-headers requires exactly that.
- Checks: `scripts/test-recorder.ts` (67, in `test:notes`); test-notices' "no sound" allows the recorder's AudioContext but no `.destination`/play; device-data inventory has the two new keys. All six checks pass.

**Decisions.**
- Meetings have no counselor column, so any member with auto_record on and the app open may arm for any of the firm's meetings; the server's one-recording-per-meeting index makes the second one "already being recorded" (blocked bar). Recommend a later `meetings.counselor_id` (question for Aaron).
- "Cancel" in the countdown = no automatic start for that meeting on this device (Record stays); "Don't record this meeting" = the card says so and offers "Record anyway". Both kept per firm and person (`platinum.recorder.declined.`).
- An auto-started AudioContext may stay suspended until a click; then the silence rule is off (never a false stop) until the first click.
- A pause longer than 15 minutes lets the sweep finish the recording; the next slice is then refused (409) and the bar ends quietly.
- The consent record has no column for which family member agreed; it shows method, day and the member who recorded it.
- The tab-audio banner is shown only for meetings with a video link, in Chrome/Edge on a computer; skipped → "Your microphone only" line (phase 8 shows "Counselor's side only" on the transcript).

**Not verified.** No real microphone, browser recording, Supabase signed upload or Groq call was made; joined WebM/MP4 slices decoding at Groq is still unverified (PLAN 8).

**Left.** Phases 5 to 9. Phase 8 shows transcript states on the card (only "Recording now" exists today). Phase 9: more checks of the browser engine if wanted.
