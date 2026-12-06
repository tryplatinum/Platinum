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

## Phase 5: upload from any file (done, commit ed7c05d)

**Done.**
- `shared/uploads.ts` (pure, browser and server): `uploadKind` (audio by first bytes: M4A/MP4, MP3, WAV, WebM, Ogg; transcript by name and bytes: .txt, .vtt, .srt, .docx), `sniffAudio` and `transcriptFileKind` moved here (re-exported from `groq.ts`/`normalize.ts`), `planAudio` (as is ≤ 24 MB and ≤ 15 min; else decode; refused > 1 GB, > 2 h, empty), `partRanges`, `mixdown` (channels averaged, other rates interpolated), `wavBytes` (16 kHz mono 16-bit), `decodeMemoryBytes`, `fileDay`, the limits as screen text.
- `server/transcribe/upload.ts` + `api/documents.ts`: `upload_start` (audio: consent on record; text: consent or `consentTicked`, kept in `consent_ticked`; opt-out: neither; `parts: []`), `upload_chunk` (maker, `uploading`, audio part ≤ 11 and ≤ 24 MB, text part 0 and ≤ 2 MB, firm 500 MB, signed URL for `chunk-PPP-000`), `upload_finish` (audio: part 0's first bytes checked, then `transcribing` with `{seconds, chunks: 1}` parts, driven by the existing `transcribe`; text: `fromTranscriptFile`, `ready_transcript()`, file removed, `parts` null; a wrong file cancels and removes), `transcript_paste` (≤ 24,000 characters; skipped when the meeting has a recording/uploading/transcribing/ready transcript or the family opted out). Per-person limits. The route's body cap is 160 KB for `transcript_paste` only (20 KB for every other action, the `api/student.ts` pattern). All in `docs/access.json`/`ACCESS.md`.
- Sweep: `cancelAbandonedUploads` (in `finishAbandoned`, so app load and dispatch): an `uploading` row with nothing new for 15 minutes is cancelled and what arrived removed.
- Browser: `src/services/transcriptUpload.ts` (`readKind`, length from an `<audio>` element's metadata, decode with `OfflineAudioContext` at 16 kHz (44.1 kHz fallback, then interpolated), WAV parts made one at a time while sending, three tries a part, `rec_cancel` on failure, then `driveTranscription`; `keepPastedTranscript`). `src/components/meeting/AddTranscript.tsx`: the dialog (drop zone or Choose a file, limits on screen, day and meeting choice when none is given, consent notes with a link, the tick, "replaces the current transcript", progress lines). Mounted: BriefCard "Transcript" row, today's schedule "Add recording" per meeting (date ≤ today) and in the schedule's header. Log a meeting calls `transcript_paste` after the meeting is saved (best effort, only when RECORDING is on). Everything hidden while RECORDING is off.
- Checks: `scripts/test-uploads.ts` (43, in `test:notes`). `test-notices`' "no sound" allows `OfflineAudioContext` in `transcriptUpload.ts` (no `AudioContext`, `.destination` or `.play()`). All six checks pass.

**Memory for an hour (estimated, not measured; no browser run was possible here).** Peak while decoding ≈ the file + decoded float32 samples at 16 kHz per channel (64 KB/s per channel: 230 MB/h mono, 460 MB/h stereo) + one 19.2 MB WAV part (parts are made one at a time; the file's buffer is handed to the decoder). A one-hour Meet MP4 of about 400 MB (size per hour unverified, PLAN 1.4) is about 0.9 GB; the 2-hour, 1 GB worst case about 2 GB, which a desktop Chrome tab should hold but is near the limit. Safari may not decode at 16 kHz: the fallback decodes at 44.1 kHz (≈ 1.27 GB/h stereo), so long video in Safari is the riskiest case. Hence: caps 1 GB and 2 hours (refused before decoding when the header gives the length, else after), and on a phone no decoding of files over 300 MB ("Add it from a computer"). Every refusal points to QuickTime's Export As › Audio Only. **Measure in Chrome and Safari with a real hour before turning RECORDING on.**

**Decisions.**
- An as-is upload must be ≤ 15 minutes as well as ≤ 24 MB, because a part's `seconds` is capped at 900 (job.ts and the parts schema); a short file of unknown length is decoded too.
- Audio needs consent on record even with the tick (the brief's "same rule as recording"); the tick is for transcript files only. An opted-out family can add neither.
- A paste needs no tick (the text is the counselor's notes, kept on the meeting as today) and never replaces an existing transcript; a file upload does replace the ready one (the dialog says so).
- With no meeting chosen, the dialog lists the firm's meetings on the day the file was last changed (meetings have no counselor column; see phase 4's question), with a day field to change it.
- `rec_cancel` is reused to cancel a failed upload (maker only; works for any source).

**Not verified.** No real browser, decode, signed upload or Groq call. WAV acceptance at Groq is documented (PLAN 1.1) but untried.

**Left.** Phases 6 to 9. Phase 8 shows upload states on the card (uploading/transcribing/ready/failed); phase 9 adds the browser-side checks if wanted.

## Phase 6: Zoom cloud recordings (done, commit 39c5b69)

**Done.**
- `shared/zoom.ts`: `ZOOM_RECORDING_SCOPE` (`cloud_recording:read:list_recording_files`), `ZoomStatus.recordingsAvailable`/`recordings` (`off`/`on`/`reconnect`), `ZOOM_RECORDING_LOOK_HOURS` 48, `ZOOM_RECORDING_EVERY_MINUTES` 10, `ZOOM_AUDIO_BYTES_MAX` 24 MB, `zonedInstant`/`meetingEnd` (scheduled end in the firm's zone), `zoomRecordingWindow` (`not_ended`/`looking`/`gave_up` 48–72 h/`past`), `pickZoomAudio` (audio_only M4A, completed, https on zoom.us; else none; > 24 MB too_large), the answer types.
- Settings `ZOOM_RECORDINGS` (exactly `on`; needs `RECORDING=on` too) in `server/env.ts`, `vite.config.ts` `SERVER_ENV`, `.env.example`. Off: `recordings_check`, `recordings_off` and `connect {recordings:true}` all answer one 404 `recordings_off`; the status says nothing of recordings; the dispatcher does nothing.
- `server/zoom/connection.ts`: `startConnect(..., { recordings })` adds the scope to the consent (signed state carries `recordings`, new `z` claim in `server/google/secrets.ts`); `finishConnect` stores it only when asked and granted, else outcome `no_recordings` ("Reconnect Zoom to fetch recordings" toast). `recordingsState`, `recordingsOff` (drops the scope from the stored list). Status: `recordings` from the stored scopes (`reconnect` when the connection needs reconnecting).
- `server/zoom/recordings.ts`: `checkRecordings(db, who, { started, ask })`: the firm's meetings with `video_provider='zoom'` and a numeric Zoom id, ended 0–48 h ago (48–72 h answered `gave_up`, Zoom not asked); skips a meeting that has a live transcript from another source; per meeting and counselor at most one Zoom ask in 10 min (shared `limited()` count); ≤ 3 asks and ≤ 1 download a call; a download starts only in the first 8 s of the call (download 25 s + storage 25 s fit 60 s). `GET /meetings/{id}/recordings` only; 404 → looking; 400/4711, 401 after a fresh token, 403 → `reconnect` for recordings only (the meeting connection is not marked); expired refresh → `reconnect`. No consent → a `zoom_cloud` row `failed`/`consent`, no download (`opt_out` said apart); consent recorded later → that row is cancelled and the recording fetched. Too large → `failed`/`too_large` row, never asked again. Fetch: firm's 500 MB checked, row `uploading` with `parts: []`, download with the token and `redirect: manual` (a redirect is followed without the token, https only), read capped at 24 MB, first bytes sniffed, stored as `chunk-000-000`, then `transcribing` with one part (Zoom's length) for the existing `transcribe`/sweep. Failure → row cancelled, audio removed, looked at again later. `checkFirmRecordings` for the dispatcher (every connection in the firm with the scope), called at the end of `dispatchFirm`, never throws.
- `api/zoom.ts`: `connect` takes `{ recordings?: true }`; new `recordings_off`, `recordings_check` (past 20 checks a person in 10 min, answers from rows only). `docs/access.json`/`ACCESS.md`.
- `server/transcribe/job.ts`: a part may hold up to 4 h (`partEntry` max `TRANSCRIPT_SECONDS_MAX`) so a whole Zoom file is one part; the recorder and uploads still cap theirs at 900 s; Groq's duration fills a zoom_cloud part up to 4 h.
- Invented Zoom (`server/zoom/fake.ts`, `ZOOM_FAKE_STATE`): available by default (a 40 KB M4A plus a video file), `recording_none`, `recording_large`, `recording_scope`, and the existing `expired`; a grant made without the scope gets 4711.
- Browser: `src/services/zoom.ts` (`startZoomConnect` keeps recordings on a reconnect, `startZoomRecordingsConnect`, `stopZoomRecordings`, `checkZoomRecordings` at most once a minute and only when RECORDING is on, then `driveTranscription` for what was fetched; `useZoomRecordingsCheck` in `Layout`, Today and Meetings). Settings › Connectors › Zoom: the toggle with one caption. Meeting view (BriefCard): a "Zoom recording" row: looking, fetched, too large (steps: Zoom › Recordings › "Audio only" file › Add a recording or transcript), available but not fetched (no consent, with a link; or opted out), nothing within 2 days, "Reconnect Zoom to fetch recordings".
- Checks: `scripts/test-zoom-recordings.ts` (53, in `test:notes`).

**Decisions.**
- **48 h vs 72 h**: Platinum looks for 48 hours after the scheduled end (the brief); Zoom can take up to 72 h (PLAN 1.3), so from 48 to 72 h the card says "No Zoom cloud recording arrived within 2 days. If it shows up in Zoom later, download its Audio only file and add it here." After 72 h nothing is shown.
- The toggle lives in Settings › Connectors › Zoom (where the Zoom connection is), not Settings › You, because turning it on is a Zoom reconnect.
- No new column: "on" is the scope in `zoom_connections.scopes`; "reconnect" because Zoom no longer allows reading recordings is reported by each check (not stored). Throttle uses the shared rate-limit table, so no `last_checked` column.
- Durable states (`consent`, `too_large`) are `zoom_cloud` rows with `failed` and an error code and no audio (`parts` null); phase 8 should show them with the Zoom wording, not as a plain "Failed / Retry" (Retry is refused anyway: no audio).
- A meeting with a live transcript from another source (recorder, upload, paste) is not fetched from Zoom (no double transcription). Recommend asking Aaron whether a "Counselor's side only" recorder transcript should be replaced by the Zoom one.
- Meetings have no counselor column, so each counselor with the toggle on asks Zoom about all the firm's Zoom meetings; a colleague's meeting answers 404 in their account and stays "looking". Same question as phase 4 (`meetings.counselor_id`).

**Not verified.** No real Zoom call. That Zoom accepts the extra scope in the `scope` parameter for a reconnect (the app must list it as an optional scope), that missing-scope is 400/4711, that `download_url` redirects and the Authorization header is needed only on the first hop, and an hour's audio-only size are all unverified (PLAN Q2).

**Checks.** typecheck, lint, test:outbox, build, check:bundle pass. test:notes: every script passes except `test-google.ts`'s "a revocation Google never answers is given up" (a timing check, 8.2 s against an 8 s limit), which fails the same way on a clean checkout of `f4b4589` here, so it is not from this phase; the scripts after it in the chain were run one by one and all pass.

**Left.** Phases 7 to 9. Phase 8: transcript states on the card, including `zoom_cloud` `consent`/`too_large` rows. Phase 9: the 72-hour unverified items on a real Zoom.

## Phase 7: Google Meet recordings (done, commit 29e0c5d)

**Done (guidance, not a server fetch, as PLAN decision 3 and the brief allow).**
- Setting `MEET_RECORDINGS` (exactly `on`, and only with `RECORDING=on`; off by default) in `server/env.ts`, `vite.config.ts` `SERVER_ENV`, `.env.example`. `rec_status` now answers `meet` (false whenever RECORDING is off). No new action, so `docs/access.json` is unchanged.
- `shared/meetRecording.ts` (pure): `heldOnMeet` (Platinum's Meet link, or a pasted link that passes `isMeetLink`), `meetRecordingStage` (`none` before the start or when off, `during`, `after`), the row's lines, the steps, the size/phone line (1 GB, 2 hours, QuickTime › Export As › Audio Only), the plan line, and `MEET_DRIVE_URL` (a plain Drive link).
- `src/components/meeting/MeetRecording.tsx`: a "Meet recording" row on the meeting view (BriefCard, after "Zoom recording"). During the meeting: "Google saves the recording to the organizer's Drive after it ends." After it: "Get the Meet recording" opens the steps (organizer's Drive › Google Meet › the meeting's folder, older ones in Legacy Meet Recordings; ask the organizer to share it; Download the MP4; Add the recording: the sound is taken out in this browser and only audio is uploaded, the video never leaves the computer), a consent note with a link (opt-out: cannot be added), "Open Google Drive" (new tab, no opener) and "Add the recording", which opens phase 5's `AddTranscriptModal` for this meeting (it decodes the MP4 to 16 kHz WAV parts; the transcript's source stays `upload_audio`).
- Checks: 7 new in `scripts/test-uploads.ts` (stages, which links count, off shows nothing, the steps' wording, MEET_RECORDINGS needs RECORDING). `test-recorder.ts`' off status now includes `meet:false`.

**Decisions.**
- **No Picker and no server fetch.** A Picker-based server fetch is not viable even for small files: a Meet recording is video (up to 1080p, hundreds of MB an hour, unverified), so even a few minutes can pass Groq's 24 MB, and the server cannot take the audio out without ffmpeg or an MP4 demuxer; the download and storage would also not fit the 60-second route next to Groq. Opening the Picker only to "find" the file would grant Platinum `drive.file` access to a minor's recording it never uses, so the row links to Drive instead. No Google scope, no GOOGLE_FAKE change (nothing to answer).
- `meet_drive` stays unused as a source (PLAN section 6): a Meet recording added this way is an `upload_audio` transcript.
- The row shows for any started Meet meeting while the switch is on, with or without a transcript already (a "Counselor's side only" recorder transcript may still want the Meet one; the dialog says a new one replaces the ready one). Phase 8 may hide it once a full transcript is ready.
- The folder names (Google Meet, Legacy Meet Recordings) come from PLAN 1.4; check them on a real Workspace account.

**Not verified.** No browser run; the Drive folder names and download menu wording on a real account; decoding a real hour-long Meet MP4 (phase 5's memory note applies).

**Left.** Phases 8 and 9. Phase 9: add `MEET_RECORDINGS` to docs/OVERVIEW.md's settings and CLICK_THROUGH steps (a Meet meeting that ended → Get the Meet recording → Add the recording).

## Phase 8: status, announcement and the screens around it (done, commit 8edf7e9)

**Done.**
- `shared/transcriptView.ts` (pure): `shownTranscript`/`byMeeting` (one per meeting: under way, else ready, else newest failure; cancelled/replaced never; `zoom_cloud` failed `consent`/`too_large` left to the Zoom row), state words, `SOURCE_LABEL`, `CAPTURE_LABEL` ("Counselor's side only" = `recorder` + `mic`), `failedLine`, `canRetry` (owner or maker, failed < 24 h, not consent/too_large/no_audio/expired, not a text file), `canDelete` (owner or maker), `transcriptsWaiting` (Inbox), `readyLine`/`readyCountLine` (first name or count only), `clockText`, `lengthText`, `searchSegments`/`markMatches`, `compactTranscript` (no times, speaker runs joined, middle cut with a mark under `MAX_TEXT_CHARS`).
- Server: `server/transcribe/announce.ts` writes the Activity line "Transcript ready for Kevin's meeting" (actor `system`, no text; none for `paste`) after the last part (`job.ts`) and after a transcript file (`upload.ts`). New action `transcript_delete` on `/api/documents` (`transcriptDelete` in `server/transcribe/recorder.ts`): owner or maker, firm-filtered, row deleted, audio removed and `recordings_to_remove` drained; 30/hour; in `docs/access.json`/`ACCESS.md`.
- Browser: `src/services/transcripts.ts` `useTranscripts` (summaries without text, read on app load, focus, every 15 s while one is under way; refreshed after rec_start, uploads, paste, driveTranscription), `readTranscript`, `readyTranscriptOf`, `deleteTranscript`, `dismissTranscript` (device key `platinum.transcripts.dismissed.`, in the inventory). `retryTranscript` in `services/recorder.ts`.
- Screens: `src/components/meeting/Transcript.tsx`: BriefCard "Transcript" row (Checking…, None yet + Add, Recording/Uploading/Transcribing, Ready with source/length/side-only + Open transcript + Draft follow-ups, Failed with reason + Retry + Add), Today's schedule one-liner (`TranscriptStatus`), a Transcript line on a held meeting's record (MeetingReport, UndraftedMeeting), `TranscriptModal` (segments with times and speakers, search with marks and count, source/capture/length/ready, loading, read failure with Try again, offline note, Delete transcript with confirm). `src/components/inbox/TranscriptsReady.tsx`: rows above the Inbox list on All (Draft follow-ups, Open, Not now), counted in the sidebar badge; Today's briefing line "N transcripts ready for follow-ups" → Inbox.
- Draft follow-ups: `draftFromTranscript` (meetingDrafting.ts) logs a still-scheduled meeting as held (`completeMeeting`, same as Log a meeting), then `draftMeetingNow(..., 'transcript')`; `work()` uses the compact transcript for that request when asked or when the meeting has no notes (so "Try again" works). Nothing copied into `meetings.transcript`; the assistant has no new tool or access. UndraftedMeeting offers drafting when there are no notes but a ready transcript.
- Checks: 22 new in `scripts/test-recorder.ts` (delete rules incl. another firm and RECORDING off, Activity line without text and none for paste, every view decision). All six checks pass.

**Decisions.**
- `transcript_delete` is allowed with RECORDING off (a firm can always remove what it kept); every other action keeps the switch.
- The Inbox's transcript rows are their own list above the drafts (like "On their way"), not InboxContents rows: they need no approval and come from a separate store. "Not now" is remembered on this device only (no migration in this phase); a row also leaves when its meeting has drafts or after 14 days.
- "Draft follow-ups" on a scheduled meeting marks it held on its day (or today), since the review lives on held meetings.
- The Meet row still shows after a ready transcript (phase 7's note); not changed.

**Not verified.** No browser run (no Supabase settings in this worktree), so 390 px / desktop / dark were checked only by using existing tokens (contrast check passes) and wrapping layouts; the a11y and contrast scripts pass.

**Left.** Phase 9 (scripts/test-transcripts.ts, cohesion answers, OVERVIEW/CLICK_THROUGH/Legal, private brief). Click-through for phase 8: a ready transcript → Activity line, Inbox row, Today line → Draft follow-ups → review; Open → search → Delete as maker, refused as a colleague.

## Phase 9: tests, cohesion and close-out (done, commit b5bb8ae)

**Done.**
- New `scripts/test-transcripts.ts` (49 checks, in `test:notes` after `test-uploads.ts`): every transcript action through `POST /api/documents` itself (no sign-in 401; a student sign-in refused; an unknown field such as `firmId` refused on every action; non-uuid ids, out-of-range numbers and wrong types refused; an unknown action and `constructor` refused; a 20 KB body refused on every action but the paste; a paste of 24,000 Chinese characters gets through the door, one over the limit does not); `RECORDING` unset, `off`, `ON`, `1`, `true`: every action 409 `recording_off` and nothing written, status and sweep say off, Delete still works; consent, opt-out and another firm through the route; a whole recording `rec_start` → three slices → `rec_finish` → `transcribe` ×2 → ready with the invented Groq (times run on across parts, audio deleted, `parts` null, no text in the answer, Activity line with the first name only, nothing outside reached); Delete by another firm, a colleague, the maker, the owner; from the source: assistant files (`server/agent`, `api/agent.ts`, `api/ai.ts`, `server/claude.ts`, `server/prompts.ts`, `server/essays`) and the student side (`api/student.ts`, `server/studentLink.ts`, `server/student`) never touch transcripts or the bucket, `server/transcribe` never reaches a transport/outbox/dispatcher and its only URL is Groq's, the browser only uploads to `recordings` with a signed ticket; no log line holds words, names, paths or tokens.
- `docs/OVERVIEW.md` sections 5 (Meeting transcripts row; Meetings row no longer says "No recording"), 8 (who reads, writes, retries, deletes; service role row), 9 (`/api/documents` transcript actions, `/api/zoom` recordings actions, Groq and the `recordings` bucket as outside services), 10 (`meeting_transcripts`, `recordings_to_remove`, consent columns, `auto_record`, bucket, `set_recording_consent`, `ready_transcript`), 12 (`RECORDING`, `GROQ_API_KEY`, `GROQ_FAKE`, `ZOOM_RECORDINGS`, `MEET_RECORDINGS`, recording `ZOOM_FAKE_STATE`s), 13 (test:notes row), 14 (`…000021` **Not pushed**).
- `docs/CLICK_THROUGH.md` "Meeting transcripts", steps 66 to 79 (consent, automatic recording, tab audio, Stop, open and search, Draft follow-ups, upload, Zoom, Meet (phase 7's note), failure and Retry, Delete, opt-out, phone), and one line under "If something is off".
- `docs/BUILD_LOG.md` phase 9 entry with the cohesion answers and a **For William** list (Groq receiving minors' voices, the Zoom recording scope, the `recordings` bucket, the consent fields, the header change).
- `src/screens/Legal.tsx` (`/privacy`): Groq under "Who handles it for us" (with a blank for its terms), the transcript under "What is sent to the AI" (only on Draft follow-ups), and a draft section "Meeting recordings and transcripts" (consent, the countdown, Groq, audio deleted after transcription or 24 h after a failure, who reads and deletes, export, students do not see transcripts).
- Private brief `~/Documents/platinum-private/2026-12-06-transcripts-part1.md` (commits, the platform-chat list, security notes, questions Q1 to Q14 with answers, live click-through).

**Where each item of the brief's phase 9 test list is checked.**
| Brief item | Where |
| --- | --- |
| Every action's checks: another firm | test-transcripts (route), test-recorder, test-uploads, test-transcribe, test-zoom-recordings, test-isolation-offline, test-consent-db |
| …another student (a student's sign-in, the student side) | test-transcripts (student sign-in refused; student code reads no transcript), test-access (students have no grant) |
| …consent rules | test-transcripts, test-recorder (start), test-uploads (start, tick, opt-out, paste), test-transcribe (consent at transcribe), test-zoom-recordings (no consent, opt-out, consent later), test-recorder (arming) |
| …size and type checks | test-transcripts (route schemas, body caps), test-recorder (slice, 25 MB, 500 MB), test-uploads (kinds by first bytes, 24 MB, 2 MB, 1 GB, 2 h, 500 MB), test-transcribe (24 MB part, 2 MB file, 400,000 chars), test-zoom-recordings (too large) |
| …switches off means nothing runs | test-transcripts (every action through the route), test-recorder, test-uploads, test-transcribe (`RECORDING`), test-zoom-recordings (`ZOOM_RECORDINGS`), test-uploads (`MEET_RECORDINGS`), test-safe-defaults (`GROQ_FAKE`) |
| Groq fake: chunks merged, 429 retry, failure keeps audio 24 h then deletes | test-transcribe |
| normalize for each format | test-transcribe (.txt, .vtt, .srt, .docx, paste, audio) |
| prompt's vocabulary and script choice | test-transcribe |
| audio deleted after success | test-transcribe, test-transcripts, test-uploads, test-zoom-recordings |
| nothing of the transcript in any log line | test-transcripts, test-transcribe, test-recorder, test-uploads, test-zoom-recordings |
| export includes transcripts, never audio | test-export |
| deletion removes them | test-integrity (student, firm), test-consent-db (firm, audio noted), test-transcribe (firm folder), test-recorder and test-transcripts (Delete transcript) |
| Recorder pure functions: arming, countdown and Cancel, tab lock, chunk scheduling, auto-stop | test-recorder |

**Cohesion questions, answered with evidence.**
- *Where a counselor looks:* the meeting view's Transcript, Recording, Zoom and Meet rows (`src/components/meeting/*`), Today's schedule line and briefing line (`src/lib/briefing.ts`), the Inbox rows (`TranscriptsReady.tsx`, counted in the badge), Activity (`announce.ts`), the student's Profile for consent. Checked: test-recorder (view decisions, Inbox, lines), test-transcripts (Activity line).
- *The assistant:* no new tool or access (test-transcripts' source check). Only "Draft follow-ups", pressed by the counselor, sends the compact transcript through today's meeting drafting.
- *Nothing sent outside Platinum:* no transport, outbox or dispatcher call in `server/transcribe` (test-transcripts); the only outside address is Groq's; Zoom is GET only (test-zoom-recordings); Meet fetches nothing. The meeting notice's recording line is text in a message that is approved as before.
- *Roles, export, delete:* members read, server writes (test-consent-db, test-access); Retry and Delete for owner or maker (test-recorder, test-transcripts); `transcripts.csv` without audio (test-export); deletion (test-integrity, test-consent-db).
- *Empty firm, phone, failures:* with no meetings nothing arms and the Transcript row says "None yet" (phase 8); phone line and no decode over 300 MB on a phone (phases 4, 5); Failed with reason and Retry, Groq busy stays Transcribing (test-transcribe, test-recorder). Not seen in a browser.

**Decisions.**
- The brief's `scripts/test-transcripts.ts` covers what the four earlier scripts did not (the route itself, end to end, and the source checks) rather than repeating them; the table above says where the rest lives.
- Settings are trimmed when read, so `RECORDING="on "` counts as on (same as every setting); the test uses `ON`, `1`, `true` as "not exactly on".
- The test resets the in-memory rate limiter between sections (the per-person limits are test-front-door's subject).
- The "already being recorded" 409 rests on the partial unique index; it is checked on PGlite (test-consent-db), not through the in-memory stand-in.

**Not verified.** No browser, microphone, Groq, Zoom recording or Meet download was used in any phase.

**Left (part 1 is done on the branch).** Push `…000021` (one person, after review); the live click-through (private brief); questions Q1 to Q14 in the private brief, chiefly `meetings.counselor_id`, whether Zoom replaces a mic-only transcript, the Groq plan, real-browser decode memory and Meet MP4 decode, joined slices at Groq; the privacy review and William's sign-off before `RECORDING=on` with real families. Part 2 (automatic drafting) on a later branch.

## Before review: three changes (Dec 5, 2026)

Asked by Aaron after phase 9: one commit each; migration `20261215000021` (not on the database) edited in place.

1. **`meetings.counselor_id`** — commit `5e57605`. Column (composite key `(firm_id, counselor_id)` → `firm_members (firm_id, user_id)`, `on delete set null (counselor_id)`, partial index). Set to the caller in `scheduleMeeting` (`src/lib/meetings.ts`), the one path for the Schedule dialog, Schedule and notify, the approved assistant schedule card (through `provideScheduleMeeting`), a linked Google event and a meeting logged after it was held. Trigger `meetings_keep_counselor_` (in `docs/access.json`): a browser save keeps it; naming another member is refused (42501); a save leaving it out, or naming one over an emptied value, keeps what is there. Arming: `ArmInput.me`, `ArmMeeting.counselorId`, `shouldArm` answers `not_mine` unless they match (no counselor: never). Record button unchanged (rec_start does not look at it). The notice's recording line follows the same rule. `server/zoom/recordings.ts` filters `counselor_id = caller`. `meetingsOfDay` (`shared/uploads.ts`) puts the caller's meetings first in the upload dialog, marked "Yours". Checks: arming (own, colleague with auto_record on, no counselor, meetingToArm), scheduleMeeting sets it (test-meeting-notify, test-assistant), database rules (test-consent-db), Zoom skips a colleague's and a counselor-less meeting (test-zoom-recordings), Record works on a colleague's meeting, upload ordering (test-uploads). `meetings` is classed as shared-with-a-user-column in the isolation sweep.
2. **Consent party** — commit `8cd3186`. `students.recording_consent_party` (`parent`, `guardian`, `student_adult`) and `recording_consent_parent_id` (composite key `(firm_id, id, recording_consent_parent_id)` → new unique `parents (firm_id, student_id, id)`, `on delete set null (recording_consent_parent_id)`). Constraints: party present exactly when consent is; a parent id only with parent or guardian. `set_recording_consent(p_student, p_method, p_at, p_opt_out, p_party, p_parent)`: party required with consent, the parent must be that student's, the adult student names none; when only the opt-out changes, a party whose parent was deleted is accepted as it stands. The keep-consent trigger covers both new columns. The UI's "Who agreed" select lists the student's parents (a Guardian row gives `guardian`) and "The student, 18 or over"; the saved row says "Agreed by …". `seedAll.ts` lists the column in `LATER_REFS` (the students → parents key would otherwise be a cycle).
3. **Q7, Zoom replaces mic-only** — commit `b94e70a`. `micOnlyReady` in `server/zoom/recordings.ts`: a ready `recorder` transcript with capture `mic` no longer blocks the fetch; `ready_transcript` marks it `replaced` when Zoom's is ready. Still skipped: `mic_and_tab`, uploads, pastes, a Zoom transcript, a microphone recording not yet ready.

**Decisions.** A browser insert may name any member of the same firm as the counselor (the key checks the firm); the app always names the caller, and refusing others would break undoing a colleague's deleted meeting. Meetings made before this have no counselor and never arm by themselves (a reschedule does not set one); the Record button covers them.

**Checks.** typecheck, lint, test:notes, test:outbox, build and check:bundle all exit 0 on `b94e70a` (one full run, no flake).

**Left.** As before: push `…000021` (one person, after review), the live click-through, the remaining questions in the private brief.
