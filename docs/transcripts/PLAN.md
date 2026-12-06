# Meeting transcripts, part 1: research and plan

Phase 1 of `feat/transcripts`. No code. Every outside fact has a source; a fact the sources did not settle is marked **unverified**. Read Dec 5, 2026.

Goal of part 1: every meeting can end up with one standard transcript (text, timed segments, language, seconds), whatever the source, saved, marked ready and announced. Part 2 turns it into drafts.

## 1. Outside facts

### 1.1 Groq speech-to-text

| Question | Answer | Source |
| --- | --- | --- |
| Endpoint | `POST https://api.groq.com/openai/v1/audio/transcriptions` (multipart, OpenAI-compatible) | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text), [API reference](https://console.groq.com/docs/api-reference) |
| Model | `whisper-large-v3-turbo`: transcription only (no translation), "real-time speed factor 216", WER 12%. `whisper-large-v3` is the slower, more accurate one ($0.111/h) | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text) |
| Formats | flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm | same |
| Size per request | Max attachment 25 MB. Max file size 25 MB on the free tier, 100 MB on the dev tier; "If you need to process larger files, use the `url` parameter". Minimum length 0.01 s | same |
| URL instead of upload | Yes: `url` ("The audio URL to translate/transcribe (supports Base64URL). Either a file or a URL must be provided."). Whether a URL lifts the 25 MB cap to 100 MB on every tier, or only on the dev tier, is **unverified** | [API reference](https://console.groq.com/docs/api-reference) |
| Prompt | Optional, "limited to 224 tokens"; guides style and spelling only, "should match the audio language". OpenAI says the same of Whisper: "accepts prompts of up to 224 tokens" and lists "Selecting a preferred writing system for a language" as a use | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text), [OpenAI speech-to-text](https://developers.openai.com/api/docs/guides/speech-to-text) |
| Language | `language`, ISO-639-1; supplying it "will improve accuracy and latency" | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text) |
| verbose_json | Needed for timestamps. Segment fields: `id`, `seek`, `start`, `end`, `text`, `tokens`, `temperature`, `avg_logprob`, `compression_ratio`, `no_speech_prob`. `timestamp_granularities[]` = `segment` (default) and/or `word`. Top-level `language` and `duration` in the answer are what OpenAI returns; that Groq returns them too is **unverified** (the reference shows only `text` and `x_groq.id`) | same, [API reference](https://console.groq.com/docs/api-reference) |
| Price | `whisper-large-v3-turbo` $0.04 per audio hour. "Minimum billed length: 10 seconds. If you submit a request less than this, you will still be billed for 10 seconds." A 60-minute meeting in six 10-minute parts costs about $0.04 | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text) |
| Rate limits | Developer plan base for this model: 20 requests/minute, 2,000/day, **7,200 audio seconds per hour, 28,800 audio seconds per day** (2 hours of audio an hour, 8 a day, for the whole key). Free-plan numbers are not on the page (**unverified**). A 429 carries `retry-after` in seconds | [Groq rate limits](https://console.groq.com/docs/rate-limits) |
| Audio handling | Groq downsamples to 16 kHz mono itself; client preprocessing is optional | [Groq speech-to-text](https://console.groq.com/docs/speech-to-text) |

From the spike (`platinum-private/notetaker-spike.md`, synthesized speech through the same model): numbers, dates and English come out right; mixed sentences work on clean audio; **Chinese comes back Simplified unless the prompt is in Traditional characters**; names and invented school names are weak.

### 1.2 Browser capture

| Question | Answer | Source |
| --- | --- | --- |
| Microphone with no click, once permission is given | `getUserMedia` needs a secure context and a Permissions Policy that allows `microphone`; MDN does not say it needs a user gesture. Chrome offers "Allow this time" (one-time, ends when the person stops interacting with the site) beside the lasting "Allow while visiting the site"; an unexpired one-time grant and a lasting grant both read `granted`. Safari often asks again after a reload, and on iOS after the app is reopened (**unverified** as current behaviour: WebKit bug reports, not Apple docs). So: automatic start works where the grant is lasting (Chrome, Edge); elsewhere the countdown ends in a prompt | [MDN getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [Chrome one-time permissions](https://developer.chrome.com/blog/one-time-permissions), [WebKit 215884](https://bugs.webkit.org/show_bug.cgi?id=215884) |
| Web Audio without a click | An `AudioContext` made before a user gesture starts `suspended` and needs `resume()` after one; sound is allowed once "the user has interacted with the domain". Only the silence meter and the mixer need an `AudioContext`; MediaRecorder on the mic stream does not | [Chrome autoplay policy](https://developer.chrome.com/blog/autoplay) |
| **Platinum's own headers block both today** | `vercel.json` sends `Permissions-Policy: … microphone=(), … display-capture=()`, and `scripts/check-headers.ts` requires `microphone=()`. Phase 4 must change them to `microphone=(self)` and `display-capture=(self)` and update the check | repo |
| Tab audio (`getDisplayMedia`) | Needs transient activation (a click) every time; the grant cannot be kept. `video` must be requested (a `TypeError` otherwise). Options: `audio`, `systemAudio`, `selfBrowserSurface: 'exclude'`, `preferCurrentTab`, `surfaceSwitching`, `monitorTypeSurfaces`. Audio capture: Chrome 74+, Edge 79+; not Safari, not Firefox, not Chrome for Android or iOS Safari. Chrome's picker shows Tab / Window / Entire screen and a "Share tab audio" switch (audio with tabs and windows, not with screens); a stream with the switch off has zero audio tracks and no error | [MDN getDisplayMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia), [caniuse audio capture](https://caniuse.com/mdn-api_mediadevices_getdisplaymedia_audio_capture_support), [Chrome screen sharing controls](https://developer.chrome.com/docs/web-platform/screen-sharing-controls) |
| MediaRecorder formats | Chrome and Edge: `audio/webm;codecs=opus`. Safari 14.1–18.3: `audio/mp4` (AAC) only; Safari 18.4+ also WebM/Opus. Chrome writes MP4 only where the OS offers an encoder. Pick with `MediaRecorder.isTypeSupported` in order: webm/opus, then mp4. (Third-party test guide; **unverified** against Apple's notes) | [MDN isTypeSupported](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static), [testmu MediaRecorder notes](https://www.testmuai.com/web-technologies/mediarecorder/) |
| Timesliced chunks | `start(timeslice)` fires `dataavailable` every slice; MDN does not say a slice plays alone. Widely reported that only the first slice carries the container header, so slices are joined in order into one file (**unverified**; the plan does not depend on single slices being playable) | [MDN MediaRecorder.start](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/start) |
| What stops recording on a phone | iOS: the mic stops on auto-lock and comes back on unlock; after more than ~30 s in the background the track becomes `ended` or OS-muted until `getUserMedia` is called again; Home Screen web apps lose the mic on backgrounding (**unverified**, WebKit bug reports). Android Chrome: **unverified**; assume the same | [WebKit 204681](https://bugs.webkit.org/show_bug.cgi?id=204681), [Apple forum 708280](https://developer.apple.com/forums/thread/708280) |
| Mixing two streams | `AudioContext` → `createMediaStreamSource(mic)` and `createMediaStreamSource(tab)` → one `createMediaStreamDestination()` → MediaRecorder on `destination.stream`. The tab source is not connected to `ctx.destination`, so nothing is played twice. Standard Web Audio nodes; no dependency | [MDN MediaStreamAudioDestinationNode](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamAudioDestinationNode) |

### 1.3 Zoom cloud recordings

| Question | Answer | Source |
| --- | --- | --- |
| Granular scope | **`cloud_recording:read:list_recording_files`** (user level; `:admin` and `:master` are the elevated forms we never ask for) for "Get meeting recordings" (`recordingGet`). Listing all of a user's recordings would be `cloud_recording:read:list_user_recordings`; not needed, because Platinum knows its meeting's Zoom id | [Zoom granular scopes](https://developers.zoom.us/docs/integrations/oauth-scopes-granular/) |
| Endpoint | `GET /meetings/{meetingId}/recordings` on `https://api.zoom.us/v2`. A numeric id gives the latest instance; a UUID that starts with `/` or holds `//` is double-encoded. Rate label LIGHT. `include_fields=download_access_token` (+ `ttl`) returns a download-only token | [Zoom Meetings API, Get meeting recordings](https://developers.zoom.us/docs/api/meetings/#tag/cloud-recording/GET/meetings/{meetingId}/recordings) |
| Download | GET `download_url` with `Authorization: Bearer <OAuth access token>` (or the download token); it may redirect, so follow it. Never a token in the query string from us | same, [Zoom blog: download recordings](https://developers.zoom.us/blog/meeting-api-querying-tips-part4/) |
| Audio-only file | A `recording_files` entry with `recording_type: "audio_only"`, `file_type: "M4A"`. `status` is always `completed`; `file_size` has no stated unit (assume bytes). It exists only if the host's "Record an audio only file" setting is on (community answers; **unverified** against the support article). Size per hour is **unverified**: about 29 MB at 64 kbps, 58 MB at 128 kbps (arithmetic, not Zoom's figure) | same, [Zoom community](https://community.zoom.com/t5/Zoom-Meetings/recording-and-saving-meeting-audio-only/m-p/20108) |
| When it appears | Zoom support (quoted by a moderator): "about 2 times the duration recorded", occasionally up to 24 h; other moderators say up to 72 h. A 404 or no `audio_only` file before then | [Zoom community thread](https://community.zoom.com/t5/Zoom-Meetings/Cloud-recording-still-processing-after-24-hours-tpo-long/m-p/67687) |
| Free account | Cloud recording is for paid plans; Basic records locally only (Zoom community, Feb 2026; one conflicting report). Pro: 10 GB cloud per licence. So the Zoom path needs a paid Zoom | [Zoom community](https://community.zoom.com/meetings-2/recording-feature-no-longer-working-78911), [Zoom One Pro](https://www.zoom.com/en/products/collaboration-tools/zoom-one-pro/) |

### 1.4 Google Meet recordings

| Question | Answer | Source |
| --- | --- | --- |
| Where saved | The organizer's Drive (the event's creator or the person who started the meeting), in a "Google Meet" folder with a sub-folder per meeting ("Meet Recordings" became "Legacy Meet Recordings" from July 2026). The person who started recording gets a link | [Record a video meeting](https://support.google.com/meet/answer/9308681) |
| Plans | Business Standard, Business Plus, Enterprise tiers, Essentials, Education Plus (staff), Teaching and Learning Upgrade, Workspace Individual; Google One only at 2 TB+. The admin must allow recording. Only from a computer or Android. 8-hour cap. Business Starter and free Gmail cannot record | same |
| `drive.file` + Picker | `drive.file` covers files "that the user shares with an app … while using the Google Picker API". So a picked recording can be read with the existing scope, no new one | [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) |
| Format and size | A video file (MP4 by every report; the help page does not name it, **unverified**). Up to 1080p by default. Size per hour has no Google figure; Webex's 720p MP4 is about 220 MB/hour, so a Meet hour is likely hundreds of MB (**unverified**) | [Workspace updates, 1080p recordings](https://workspaceupdates.googleblog.com/2024/06/google-meet-full-hd-meeting-recordings-and-more-devices.html), [Webex sizes](https://help.webex.com/article/WBX59323/What-is-the-Average-Size-for-a-1-Hour-Network-Based-Recording) |

### 1.5 Limits on our side

| Limit | Value | Source |
| --- | --- | --- |
| Vercel request body | 4.5 MB (20 MiB in beta on Pro with 4 GB functions). So audio never goes through `/api`; the browser uploads straight to Storage | [Vercel function limits](https://vercel.com/docs/functions/limitations) |
| Vercel memory, duration | 2 GB default; our routes set `maxDuration` 60 (documents, zoom, google) or 120 (ai) | same; `server/timeouts.ts` |
| Supabase file size | Global limit 50 MB on Free, up to 500 GB on Pro; a bucket's own limit cannot exceed it | [Supabase file limits](https://supabase.com/docs/guides/storage/uploads/file-limits) |

## 2. Decisions

1. **One Groq request carries at most 24 MB and about 10 minutes of audio.** We never use Groq's `url` input in part 1: it would hand Groq a link with a token in it, and its size rule is unverified. 10 minutes keeps every request far under 25 MB in every format and inside a 60-second route.
2. **The recorder restarts MediaRecorder every 10 minutes** (a "part"), with a 60-second timeslice inside it. Each slice is uploaded at once (a closed tab loses at most a minute). The server joins a part's slices in order into one file (a valid WebM or MP4 because it is one recorder's output) and sends one request per part. Pause keeps the same part.
3. **Meet recordings cannot go server-side.** A Meet recording is video, likely hundreds of MB, and the server has no ffmpeg and cannot split MP4 without writing a demuxer. Per the brief, the Meet path is **"Upload the recording's audio"** guidance: download the recording from Drive (the button opens the Picker so the counselor finds the right file, then shows the steps), then use "Add a recording or transcript". The upload path (decision 4) accepts the MP4 itself. No server download from Drive in part 1.
4. **Large uploads are prepared in the browser, with no dependency.** A file of 24 MB or less is stored as one part. A larger audio or video file (the Meet MP4, a long phone memo) is decoded in the browser with `decodeAudioData` on an `OfflineAudioContext` at 16 kHz mono, cut into 10-minute 16-bit WAV parts (16,000 × 2 × 600 = 19.2 MB each) and uploaded part by part. Memory for an hour of stereo at 16 kHz is about 460 MB of decoded samples, plus the file: **unverified** in practice. Phase 5 must measure a 60-minute MP4 in Chrome and Safari and set the cap it finds (proposed: 2 hours or 1 GB, refused above with the QuickTime "Export As → Audio Only" tip, which writes an AAC `.m4a` on a Mac per [Apple's QuickTime guide](https://support.apple.com/guide/quicktime-player/qtp20e395859/)).
5. **Zoom: audio-only M4A of 24 MB or less is fetched and sent whole.** Larger ones get the "too large" state with "Download it from Zoom and add it here" (the browser path above). Whether most hour-long Zoom audio files are under 24 MB is unverified; measure on the first real recording (question Q2).
6. **Recording consent is a student field**, set by a member; the database records who set it. Recording arms, and audio is transcribed, only with consent on record and no opt-out. A transcript file (text) needs either consent on record or the counselor's one-time tick.
7. **Audio is deleted when its transcript is saved**, or 24 hours after a final failure. No cron: the sweep runs on the dispatcher's run and on app load.
8. **Prompt**: the brief's sentence plus vocabulary, written in Traditional characters unless the student's or a parent's language is `zh-Hans`; counted conservatively (3 tokens per CJK character, 1 per 3 other characters) under 200 of the 224 tokens; the vocabulary is dropped from the end first, the sentence never.
9. **Merging parts**: part k's segment times are offset by the seconds of parts 0…k−1, as the browser measured them (stored with the transcript), not by Groq's `duration`, which is unverified.

## 3. Data model (phase 2, one migration, add only)

`meeting_transcripts`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid pk | |
| `firm_id`, `student_id`, `meeting_id` | uuid not null | composite firm keys to `students` and `meetings` (`unique (firm_id, id)` exists on meetings), in the cross-firm trigger |
| `source` | text | `recorder`, `upload_audio`, `upload_text`, `zoom_cloud`, `meet_drive`, `paste` |
| `status` | text | `recording`, `uploading`, `transcribing`, `ready`, `failed`, `cancelled`, `replaced` |
| `capture` | text null | `mic`, `mic_and_tab`, null (anything not recorded here) |
| `language` | text null | what Groq detected, or the file's |
| `body` | text null | ≤ 400,000 characters |
| `segments` | jsonb null | `[{ start, end, speaker \| null, text }]`, seconds |
| `audio_seconds` | int null | |
| `parts` | jsonb null | **added by this plan**: `[{ seconds, chunks, done }]`, so parts are transcribed one call at a time and times merge (decision 9) |
| `consent_ticked` | boolean not null default false | **added by this plan**: the counselor's one-time tick on a transcript file without consent on record |
| `created_by` | uuid | member |
| `created_at`, `ready_at`, `failed_at` | timestamptz | `failed_at` **added**: starts the 24-hour audio clock |
| `error_code` | text null | `groq_failed`, `too_large`, `no_audio`, `consent`, `expired`, `unreadable` |

One `ready` row per meeting (partial unique index); making a new one ready marks the older `replaced` in the same statement (a function, `ready_transcript`, server only).

`students`: `recording_consent_at`, `recording_consent_by` (member, set by trigger to `auth.uid()` whenever consent changes; never from the body), `recording_consent_method` (`written`, `verbal`, `email`), `recording_opt_out boolean not null default false`. Opt-out wins over consent.

`counselor_profiles` (already private to its member, with select/insert/update/delete for that member only): `auto_record boolean not null default false`. No new table.

Bucket `recordings`: private; path `firm/meeting/transcript/chunk-PPP-NNN` (part, slice); object policies like `documents` (first segment is the caller's firm) but **insert only through signed upload URLs made by the server, no select or delete for members**: only the service role reads and deletes audio. Bucket limit 25 MB per object; the server refuses a new upload URL when the firm's `recordings` objects total 500 MB.

Access: members of the firm read `meeting_transcripts` (everything but `parts`); no member writes, all through the server with the service role after `identify()` and a firm check; students get nothing. Export: `transcripts.csv` (meeting, source, capture, language, created, ready, body); never audio. Deleting a student, a meeting or the firm cascades rows and the server deletes the audio prefix.

## 4. Actions (no new route file)

All through `server/http.ts`: strict Zod per action, body caps, per-person rate limits, `identify()`, firm from the caller. Every one refused with one error while `RECORDING` is not exactly `on` (Zoom: also `ZOOM_RECORDINGS`; Meet: `MEET_RECORDINGS`). All added to `docs/access.json`.

| Route | Action | Does | Checks and limits |
| --- | --- | --- | --- |
| `/api/documents` | `rec_start` | Makes a `recording` (or `uploading` for a file) row for a meeting; returns its id | Meeting in the caller's firm; consent and no opt-out; one live `recording` per meeting; `capture`; 20/person/hour |
| `/api/documents` | `rec_chunk` | A signed upload URL for `chunk-PPP-NNN` of that row | Caller made the row; status `recording` or `uploading`; PPP ≤ 99, NNN ≤ 30; declared size ≤ 25 MB; firm total < 500 MB; 200/person/hour |
| `/api/documents` | `rec_finish` | Records `parts` (seconds and slice counts), sets `transcribing` | Caller made the row; ≤ 100 parts; total ≤ 4 h |
| `/api/documents` | `rec_cancel` | `cancelled`, deletes audio | Caller made the row |
| `/api/documents` | `transcribe` | Transcribes the next undone part (joins slices, sniffs first bytes, Groq, appends segments); on the last part writes `body`, marks `ready` (replacing an older one), writes the Activity line, deletes the audio | Any member of the firm (so a colleague's app load can finish it); one part per call inside 60 s; Groq time limit 40 s; two retries on 429 (honouring `retry-after` when it fits) or 5xx; a final failure sets `failed`, `failed_at`, keeps audio 24 h |
| `/api/documents` | `transcript_text` | A text file or a paste becomes a `ready` transcript (`upload_text` or `paste`) through `normalize` | ≤ 2 MB body via a stored file (`.txt`, `.vtt`, `.srt`, `.docx`) or ≤ 400,000 characters pasted; consent or the tick |
| `/api/documents` | `transcript_retry` | `failed` → `transcribing` if audio is still there | Owner or the maker |
| `/api/documents` | `transcript_delete` | Deletes the row and any audio | Owner or the maker |
| `/api/documents` | `transcripts_sweep` | Deletes audio of `failed` rows older than 24 h and of `cancelled` rows; marks `recording` rows with no slice for 15 min as `transcribing` (closed tab) | Firm of the caller; called on app load and by the dispatcher run |
| `/api/zoom` | `recordings_check` | For the firm's Zoom meetings this counselor made that ended 0–48 h ago and were not checked in 10 min: `GET /meetings/{id}/recordings`; an `audio_only` M4A ≤ 24 MB is downloaded with the counselor's token and transcribed as `zoom_cloud`; nothing in Zoom is changed | `ZOOM_RECORDINGS=on`; connection has the scope, else "Reconnect Zoom to fetch recordings"; consent; ≤ 3 meetings per call |
| `/api/google` | none new | The Meet path is guidance plus the existing Picker (decision 3) | `MEET_RECORDINGS=on` shows it |

The `zoom_connections` scope list gains `cloud_recording:read:list_recording_files`, asked for only after the counselor turns on "Fetch my Zoom cloud recordings" (a reconnect).

## 5. The recorder (phase 4)

States: `idle → armed → countdown(5…1) → starting → recording ⇄ paused → stopping → uploading-last → done`, with `cancelled`, `blocked` (no permission, no consent, switch off, another tab), and `lost` (mic track ended: on a phone, offer "Resume", which calls `getUserMedia` again and starts a new part).

- **Arms** when all hold: `RECORDING=on`; the counselor's `auto_record`; a meeting of theirs whose start is reached and not 10 minutes past; consent and no opt-out; no transcript for it already recording or ready; this tab holds the lock (a `BroadcastChannel` claim plus a `localStorage` lease renewed every 5 s, expiring at 15 s). Any Platinum page can arm; the check runs every 15 s and on focus.
- **Countdown**: top bar "Recording Kevin's meeting in 5" with Cancel and "Don't record this meeting" (kept on the device for that meeting). At 0, `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })`. If it would prompt, the prompt is the browser's.
- **Online meeting** (it has a video link): banner "Add the call's audio for a full transcript"; the click calls `getDisplayMedia({ video: true, audio: true, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' })`, drops the video track, and mixes (1.2). Offered only where tab audio exists (Chrome, Edge desktop). A stream with no audio track counts as skipped: `capture: 'mic'`, "Counselor's side only".
- **auto_record off**: "Record" on the meeting card and view starts at `starting` (it is a click, so permission prompts and `AudioContext` work).
- **Format**: `audio/webm;codecs=opus` at `audioBitsPerSecond: 32000`, else `audio/mp4`. A part of 10 minutes is about 2.4 MB at 32 kbps, under 10 MB at 128 kbps.
- **Slices**: `timeslice` 60 s; each upload retried with backoff; up to 5 slices queued in memory while offline, then "Recording is not being saved" warning.
- **Auto-stop**: meeting end + 15 min; 10 minutes under the silence level (warning at 9; RMS from an `AnalyserNode` every second); `pagehide` flushes the last slice with `requestData()` and a `fetch(..., { keepalive: true })` upload (**unverified** that a 60-s slice fits keepalive's 64 KB budget; it will not at 32 kbps × 60 s = 240 KB, so the last partial minute may be lost, which the brief allows). The sweep finishes a row whose tab closed.
- **Phones**: allowed; a line says locking the screen or leaving the page stops the recording (1.2).
- Pure functions with checks (phase 9): `shouldArm`, `countdown`, `lockState`, `nextSlice`, `autoStop`.

## 6. How each source becomes the standard transcript

`StandardTranscript = { text, segments: { start, end, speaker: string | null, text }[], language: string | null, seconds: number | null }`, made only by `server/transcribe/normalize.ts`.

| Source | Path |
| --- | --- |
| `recorder` | Slices → parts in the bucket → `transcribe` per part → segments offset by earlier parts' seconds → text is segments joined by line |
| `upload_audio` | ≤ 24 MB: one part as uploaded (type by first bytes: m4a/mp4 `ftyp`, mp3 `ID3`/frame sync, wav `RIFF…WAVE`, webm `1A 45 DF A3`, ogg `OggS`). Larger: browser-prepared 16 kHz WAV parts (decision 4). Then as `recorder` |
| `upload_text` | `.txt` as is; `.vtt`/`.srt` cues → segments with their times (speaker from a `<v Name>` tag or a "Name:" prefix); `.docx` through `server/fileText.ts`, which today keeps only 4,000 characters for sorting, so phase 3 adds a full-text reader there or `.docx` is refused (say which) |
| `paste` | The pasted notes saved on the meeting as today, and also a `paste` transcript (no segments) |
| `zoom_cloud` | Audio-only M4A ≤ 24 MB → one part → Groq |
| `meet_drive` | Not built server-side (decision 3); a file brought from Drive is an `upload_audio` |

All text: control characters stripped (keep `\n` and `\t`), Unicode NFC, 400,000-character cap with a "Transcript shortened" mark. Part 1's "Draft follow-ups" feeds a compact form (segments without times, merged by speaker) under today's 24,000-character notes limit (`MAX_TEXT_CHARS`), cut from the middle with a marker.

## 7. Settings (all in `server/env.ts`)

`GROQ_API_KEY`; `RECORDING` (on only when exactly `on`); `GROQ_FAKE` (local only, refused in a build and on Vercel, like `ZOOM_FAKE`); `ZOOM_RECORDINGS`, `MEET_RECORDINGS` (exactly `on`). Add them to `vite.config.ts`'s `SERVER_ENV` list (the `MEET_LINKS` lesson in BUILD_LOG) and to `check:bundle`'s names. New `GROQ_CALL_MS` = 40,000 in `server/timeouts.ts`.

## 8. Risks and notes for later phases

- **Groq's key-wide limits**: 8 hours of audio a day and 2 an hour on the developer base plan. Three counselors each recording an hour at once exceed the hourly figure; `transcribe` must treat 429 as "try again later" (row stays `transcribing`, `retry-after` stored), not as failure.
- **Headers**: the microphone and display-capture policies must open to `self` (1.2), with `check-headers` updated in the same commit.
- **Safari**: the microphone may prompt on every load, so automatic recording becomes "countdown, then a prompt" there. No tab audio.
- **Consent law**: California needs every party's consent to record a confidential conversation (Penal Code §632, from the spike notes; legal review needed). Minors are on these calls.
- **Groq is a new outside processor of minors' voices** (For William, privacy review).
- **Zoom**: the new scope; a free account has no cloud recording; a recording may take hours to appear (2× length, up to 72 h; we look for 48 h).
- **Unverified items to settle by measurement**: Groq's `language`/`duration` in verbose_json; joined WebM/MP4 slices decoding at Groq (phase 3 fake cannot prove it; first live run must); in-browser decoding memory for a 60-minute MP4; Zoom audio-only size per hour.

## 9. Questions, with recommended answers

| # | Question | Recommended |
| --- | --- | --- |
| Q1 | Which Groq plan will the key be on? | Developer plan (free-plan audio limits are not published; 25 MB files either way) |
| Q2 | Zoom audio over 24 MB: build Groq's `url` input (server copies to the bucket, hands Groq a 5-minute signed URL)? | Not in part 1; measure one real Zoom hour first. It needs Supabase Pro (50 MB file cap on Free) and Groq's dev tier |
| Q3 | Meet: is guidance plus "upload the MP4" acceptable instead of a server fetch? | Yes; the browser recorder with tab audio already covers Meet calls held in the browser |
| Q4 | Who may delete a transcript? | Owner or the counselor who made it (brief); a colleague may not |
| Q5 | Does a parent's language of `zh-Hans` alone switch the prompt to Simplified? | Yes when the student's language is `zh-Hans` or every Chinese-language parent is `zh-Hans`; otherwise Traditional |
