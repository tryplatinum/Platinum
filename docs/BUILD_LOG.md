# Build log

## The landing page that sells the outcome, "You do the counseling. We do the rest." (branch `landing-outcome`, Dec 12, 2026)

**What changed.** From `main` at `63c6eac`, in two parts. Part 1: `src/landing/` is rebuilt as eight scenes on a new scroll engine. The engine is `engine/timeline.ts` (pure, no DOM), `engine/Theater.tsx`, `engine.css`, `transitions.css` and `guard.css`. Each scene has its own folder under `scenes/` (hero, film, send, caseload, voice, essays, firm, close). Shared pieces are in `parts/`, the header, footer and bar in `chrome/`, every word in `story.ts`, and the contract between them in `contract.ts`. The marquee and the sideways reel are gone; `landing.css` and the old `useScenes` are deleted. The reference is `design/reference/landing/index.html` (the new one, added from the file William attached, because the repo still held the old one). Part 2: the early access form now sends. It is the action `early_access` on `POST /api/student` (the plan deploys twelve functions and `scripts/check-headers.ts` fails on a thirteenth; `api/student.ts` already had the no-sign-in `invoice_page` action). The pieces are `shared/earlyAccess.ts`, `server/earlyAccess.ts`, migration `20261215000030_early_access_requests.sql` (NOT pushed), the settings `EARLY_ACCESS_SENDER_USER_ID` and `EARLY_ACCESS_TO`, the second transport exception written into `AGENTS.md`, a paragraph on the draft `/privacy` page, the table in `docs/access.json` and `docs/ACCESS.md`, and a line in `scripts/retention-report.ts`. No new dependency, state library or vendor.

**The jump, and how the engine removes it.** On `main`, `useScenes` held each arriving section still by translating it against the scroll (`--rp`, `translateY(calc(var(--rp)*-1))`). The browser scrolls on the compositor and the script's correction lands a frame or more late, so on a fast scroll the section slips up by the scroll distance and snaps back. Now the browser pins: `main` is one tall element, one `.theater` is `position:sticky; top:0; height:100svh`, every scene is stacked absolutely inside it, and the script only writes `--in`, `--out`, `--p`, `data-step`, `data-live` and `data-done` on the one or two live scenes, once an animation frame, only when a value changed. A late frame can only show a slightly old animation, never a displaced page. Also gone: the rests where nothing moved, per-frame writes on the root, `filter` and permanent `will-change` on every section, covered sections staying composited (they are `visibility:hidden`), per-frame `letter-spacing`, and the last scene finishing early. The three per-frame properties (and the pointer's `--mx/--my`) are registered with `@property … inherits:false` and passed down by `inherit` only along the paths that read them, so a frame restyles those elements and not the whole scene. Style recalculation per frame at 6× CPU throttle, 1440×900, before → after: film entrance 26.2 → 5.0 ms, caseload body 28.8 → 9.2, voice entrance 32.3 → 10.4, hero body 16.5 → 13.4 (the hero still restyles eight slips).
Recording with `scripts/landing-jump.ts` (6× CPU throttle, 60px wheel events every 16ms from the top to the bottom and back), run on Dec 12 against `npm run build` of this branch served by `scripts/serve-dist.ts`:
- New engine, 1440×900: 482 pinned frames, max |theater top| 0px, max |theater height − viewport| 0px; 279 frames in the down sweep, 0 backward steps; document height 12,851px and never changed. 390×844 as a phone: 440 pinned frames, 0px and 0px; 251 frames, 0 backward; 12,105px, never changed.
- `main` (385d45d, built in `C:\Users\willi\platinum-wt\landing-scroll-fix`, no `.theater`, so the script tracks the section at the viewport's centre): 1440×900, of 128 frames that tracked a section 1 moved back down while the page scrolled down (a slip and snap), document 14,639px; 390×844, of 197 frames 1 moved back and 2 held at top 0, and the document height changed during the sweep (12,613, 12,617, 12,654 and 12,691px). That is 3 of the 6 checks failing on `main`. The new engine passes all four sweep checks at both sizes.
These are headless Chromium numbers on one Windows machine; a slip that lasts one frame showed up once in about 130 frames on `main`, so the recording shows the fault is present there and absent here, not how often a person would see it.

**Truth checks (each ruling, with file:line).** Written before the build; the lines were re-read on Dec 12 and the ones that had moved are corrected here.
1. Hero slips: kept. Recap and tasks from notes `server/prompts.ts:152`; reminders `shared/contract.ts:144` (`reminderDraft`); Chinese parent update `server/agent/toolDefinitions.ts:181` (the `language` enum); students needing attention `toolDefinitions.ts:89`; briefs `toolDefinitions.ts:327`; missing documents `toolDefinitions.ts:118`; the invoice draft from confirmed hours is Billing's, not the assistant's (`docs/billing/README.md:119`); a held meeting becomes hours to confirm (`supabase/migrations/20261215000024_billing.sql:63`, `from_meetings`).
2. "Your notes, or the recording": reworded to "your notes". A recording or transcript needs the setting `ZOOM_RECORDINGS`, off by default (`server/env.ts:69`, `src/components/meeting/AddTranscript.tsx:24`).
3. "The assistant cannot change them": reworded to "Shaded words are facts from Emily's record. You approve every word before it goes." Facts are computed by code (`src/lib/facts.ts:1`) but nothing checks a parent update's names, dates or counts after the model writes (`server/prompts.ts:31`, `:232`).
4. Send: kept. The approver's Gmail `server/dispatch.ts:49`, `:303` when `TRANSPORT_EMAIL=gmail` (`server/env.ts:44`); the approver's own iPhone when `TRANSPORT_TEXT=phone` (`server/env.ts:45`); ten seconds `shared/outbox.ts:7`.
5. Today's briefing: kept with two rewordings. Written time `src/lib/morningSummary.ts:86`. The quiet line is now "Jonah has gone quiet: nothing in 9 days, 2 tasks waiting." (real wording `shared/studentActivity.ts:433`; quiet is 7 days with nothing done by the student and something waiting, `:154`). Promise overdue is first in the urgency order in `server/dailyBrief/facts.ts:62` (the lead's record said `:112`, which is now the essay cap). "Grew by 180 words" is a briefing line, not the written summary (`shared/studentActivity.ts:229`). "Worth a look before Thursday" is cut.
6. Three chores: kept. `server/agent/run.ts:56` (24 tool calls a turn), `src/components/agent/AgentPanel.tsx:791` (Approve all), `toolDefinitions.ts:118`, `:327`.
7. The student's side: kept. `src/App.tsx:107`, `server/studentLink.ts:272`, `src/components/TaskRows.tsx:64`.
8. Voice habits: one reworded, "Your tone, from messages you wrote" (the counselor pastes up to three samples, `shared/profile.ts:14`; nothing is learned from sent mail). The others are kept (`shared/profile.ts:13`, `:44`, `server/profilePrompt.ts:132`, `:138`).
9. Essays: kept, with the tools named "What is missing?", "A question to ask" and "From her record" (`shared/essayAi.ts:65`, `:75`, `:81`; `server/agent/essayMode.ts:11`).
10. Firm: kept (`docs/access.json:2503` `invite_counselor`, `docs/ACCESS.md:419` reminder rules, `:429` templates, `docs/billing/README.md:19`, `:119`, `src/lib/activityLine.ts:104`, `supabase/migrations/20261215000004_reminder_owner.sql`, `src/screens/counselor/ImportStudents.tsx`; the lead's record said `docs/access.json:2472`, which is now another function). "Sign out when idle" is shown as a button stepping through the real lengths (15 min, 30 min, 1 h, 2½ h, 4 h), not an on/off switch, because it is the owner's length of time for the whole firm and cannot be turned off (`src/screens/counselor/firm/SigningOut.tsx:50`, `shared/billing.ts:98`).
11. "Only your firm sees your firm's students. Export a copy whenever you like.": kept (`supabase/migrations/20261123000001_schema_and_policies.sql:54`; `src/screens/counselor/Settings.tsx:362`, `src/lib/exportData.ts:146`).
Re-read on Dec 12: `server/env.ts:44/45/69`, `shared/outbox.ts:7`, `shared/profile.ts:13/14`, `server/agent/run.ts:56`, `shared/studentActivity.ts:154/433`, `toolDefinitions.ts:89/118/327` point at what they claim; the three corrected above did not. Not every line in the list was re-read.

**Decisions made without asking.**
- The reference was placed in the repo from William's attachment rather than stopping.
- The lead (Fable) wrote all of `story.ts`, data included, before phase 2, so five parallel workers could not collide (the plan gave the data move to Sonnet C).
- The early access action is on `api/student.ts`, not a thirteenth function.
- The migration is numbered `…000030` after the remote's latest (`…000029`, read with `npx supabase migration list --remote` on Dec 12). `docs/OVERVIEW.md` mentions a `…000030_transcript_speakers` on `feat/speaker-labels` that is on no local ref: renumber one before pushing if that branch is real.
- The privacy paragraph's contact is `VITE_CONTACT_EMAIL` (no address is written in the public repo).
- Hidden scenes stay `visibility:hidden` and the engine carries keyboard focus: Tab and Shift+Tab walk every control in document order, jumping instantly to where the next one shows (`data-beat`, `data-beat-from` on a beat's container), and each scene but the last ends with a visually hidden "Continue to: …" link.
- Per-scene landing positions (`rest`): "Your caseload" lands on the caseload beat (0.4), "For firms" on the whole ledger (0.65).
- The property names `--in/--out/--p/--mx/--my` are registered globally and unprefixed; `scripts/test-landing-css.ts` fails if any CSS outside `src/landing/` uses them.
- "turn." in "Your turn." is plain focus blue, not the foil sheen, as the reference renders it.
- Small type in the reference (7 to 11px labels) is raised to 12px.
- `Sign in` stays in the header.
- Two Windows-only script bugs were fixed because verification needed them (`scripts/serve-dist.ts`, `scripts/check-bundle.ts`).
- Scene lengths are the reference's (13.2 screens).
- "We are building this with working counselors" (already on `main`) reads as a soft customer claim: left for William to confirm.

**Which model did which part.** Fable (lead): plan, contract, parts, `story.ts`, the truth rulings, review of every worktree, merges. Opus A: the engine, the jump script, and the review's engine fixes (leak guard, stale arrivals, keyboard traversal, anchor landings). Opus B: Hero and Caseload. Opus C: Firm, the seven transitions, the covered look, the reduced-motion page. Opus D: the critical review (one blocker: content of hidden scenes shown over the live scene through `visibility:visible` on children, 57 of 58 positions, fixed to 0 of 58; majors: keyboard order, per-frame restyle, a mixed Caseload state after a mouse click, stale arrivals, a jump script that passed on an error page). Opus E: the early access request. Sonnet A: truth reader. Sonnet B: Film and Send ports. Sonnet C: Voice, Essays, Close, header, footer, bar. Sonnet D: the early access tests, script upkeep, the final checks, screenshots, keyboard sweep and this entry. A fifth Sonnet worker applied the review's scene fixes (it was not in the plan's list).

**Checks and results (Dec 12, `lo-checks` at the merge of `landing-outcome` 14fa067, Windows).**
- `npm run typecheck`, `npm run lint`: no output beyond the command line (clean). `npm run build` and `npm run check:bundle` pass (11 self-checks; 45 files checked against 41 setting names). `npm run test:outbox`: 4 of 4 scripts pass.
- `npm run test:notes`, run script by script because the chain stops at the first Windows path failure: 117 scripts, 103 pass, 14 fail. All 14 are the Windows set from stage one, none new: `test-notes`, `test-undo`, `test-assistant`, `test-links`, `test-device-data`, `test-idle`, `test-replies`, `test-part-d`, `test-front-door`, `test-log`, `test-reliability` fail on a `C:\C:\…` path from `URL.pathname`; `test-billing` fails on backslash paths (4 of 497 checks); `test-google` (one check, "Save a PDF copy…") and `test-transcripts` (one check, lists `server\agent\brief.ts`) fail the same way on a checkout of the earlier landing branch, so they were judged pre-existing. `test-meeting-links` crashed once with a V8 fatal error in the stage-one run and passed in this one. The new or changed scripts all pass: `test-landing-css` 60 checks, `test-landing-timeline` 90, `test-early-access` 196, `test-early-access-db` 27, `test-screens` 294.
- `scripts/landing-jump.ts --full` on the new build: 52 checks, 45 pass, 7 fail. Passing, with numbers: hidden scenes leak nothing (58 positions, 0 with leaks, at both sizes); no covered control (153 control checks on desktop, 139 on the phone, 0 positions with a covered control); after bottom → top every scene arrives complete (7 scenes, both sizes); 120 random jumps match the timeline; all 9 anchor and address-hash landings are settled and focused; reduced motion at runtime sets `data-still`, nothing is sticky, the bar follows the document and all 7 anchors land; reduced motion from first paint shows 8 visible sections; no horizontal overflow at 360, 390, 1280, 1440 and 1920 (0px each). The 7 failures: at both sizes "Tab reaches every listed control exactly once" (desktop: at #51 got the "Continue to: Request early access" link, wanted the Firm button "Send reminders automatically"; 59 of 62 reached; phone: 50 of 53), "Shift+Tab reaches every listed control" (desktop 58 of 62, phone 49 of 53) and "Tab reached a Firm row-3 control" (screenshots taken), plus "reduced motion: all eight sections visible… in their final state" when reduced motion is switched on at runtime (seven sections report `hidden`; the same page at first paint passes). All 7 come from two product faults, listed under Not verified below. Both contact sheets (desktop, 548 frames; phone, 604 frames) show the theater staying in the viewport edge outline in every frame, each scene replacing the last through its transition with no frame where a section sits displaced.
- Screenshots (every scene at rest and mid-entrance at 1440×900, 1280×720, 390×844 and 360×640; the page in reduced motion at 1440×900 and 390×844; a fling top → bottom → top plus 12 random stops at 1440×900 and 390×844, shot 150ms after each stop). 20 are in `docs/landing-outcome/`. They were looked at as contact sheets, six at a time, not one by one at full size. Defects seen are listed under Not verified.
- Keyboard sweep with real key events over DevTools (1440×900 and 390×844): Tab from the skip link to "Terms of service" takes 59 presses on desktop and 50 on the phone, and Shift+Tab back the same, every stop with `:focus-visible` and a 3px solid outline; the skip link and every header anchor land on their scene and focus it (the four header links other than Sign in and Early access are not shown on a phone). Operated by key: a film language button (stays focused, no status text), a film recap line, Send then Undo (Enter on Send moves focus to Undo and the status says "Ten seconds to change your mind."; Space on Undo returns focus to Send and the status goes back to "From your own Gmail or your own phone. Nothing leaves until you click."), a briefing line, the three chores (no status text), "Approve all 7" (reachable only after the reminder counter has run, about 2 seconds; focus then moves to the task button "Upload the November transcript" and the status says "7 reminders approved." and "Her side: a link, no app. Tick it."; the tick itself was not pressed), a voice toggle (the status reads the whole new draft), an essay note ("What is missing?": the status reads "MissingThe first of those forty minutes is not on the page yet.", no space between label and text) and "Write it for me" ("No such button exists. Her sentences stay hers."), "Invite a counselor" and "Confirm" (focus moves to the section heading). An empty submit puts focus on the Name field and shows three `role="alert"` messages. A valid submit against the static server (no API) kept the fields and showed "Your request was not sent. Please try again in a moment."; it never showed "sent". The Firm's switch, idle button and "Bring a spreadsheet" could not be reached (see below). Accessibility tree (`Accessibility.getFullAXTree`) at the top and at each scene: 0 controls without a name in every state; one `h1` ("You do the counseling. We do the rest."), `h2` for each scene; one skipped level (the Essays plan card is an `h4` under an `h2`); the heading name reads "It never writesthe essay." with no space; the only `aria-hidden` element holding a focusable control is the hidden `website` field (`tabindex=-1`). No real screen reader was used.

**Not verified.** Safari; a real phone (URL-bar collapse with `svh`, real touch scrolling); a real screen reader; a real Gmail send, the live table and the live rate limit (the migration is not pushed and no email was sent); focus arriving by means other than Tab; `test:notes` end to end on Linux (CI), in particular `test-billing`'s transport sweep, which now expects `server/earlyAccess.ts` and could not be read on Windows. The privacy page is still a draft. Five film-entrance frames differ by up to 1px of text rasterisation after `visibility:inherit` replaced `visible`; the cause was not found.
Found by the final checks and NOT fixed (product code was out of scope):
1. **The Firm scene's third row never shows.** "Your switches" (Send reminders automatically, Sign out when idle, Bring a spreadsheet) stays `visibility:hidden; opacity:0` at step 3 and everywhere after, on the page and in reduced motion. In `src/landing/scenes/firm/firm.css`, line 27 (`.lt .firm .lrow:not(.r1)>:not(.lab):not(.flow)`, specificity 0,6,0) beats the reveal rules on lines 28 and 29 (`.lt .firm[data-step="3"] .lrow>:not(.lab)`, 0,5,0) and the reduced-motion rule on line 143 (0,4,0). Row 2 shows only because its children are `.flow`. The result is a white panel with the label "YOUR SWITCHES" and about 110px of nothing below it at 1440×900 and 390×844 (`docs/landing-outcome/1440x900-7-firm-rest-step3.jpg`), three controls that Tab skips and a keyboard user cannot reach, and all six Tab checks of the jump script failing. The Firm anchor lands at step 3, so this is the first thing a visitor sees there.
2. **Reduced motion switched on while the page is open leaves seven scenes `visibility:hidden`** (the jump script's reduced-motion "all eight sections visible" check; first paint with the setting already on is fine).
3. The Firm scene at step 1 is a white panel with four empty grey boxes and two faint labels, for as long as the visitor stays at that scroll position.
4. At 390×844 at the very bottom of the page the Close scene's "EARLY ACCESS" label slides behind the header pill (`fling-390x844-a3-100`, `r9-100`); at the same width the film's "One click." headline is cut off at the left edge in the middle of the Send entrance (`390x844-3-send-entrance`).
5. The "Request early access" button in the form is the grey-blue of a disabled control in its rest state (`1440x900-8-reply-rest`); the fields have no visible boxes until focused (a bottom rule only).
6. The film's second kicker reads "HOVER A LINE TO SEE WHERE IT CAME FROM" on a phone, where there is no hover.

**Not in this build.** The Chinese in the letter has not been read by a native speaker.

**For William.**
1. Push the migration (settle `…000030` first).
2. In Vercel set `EARLY_ACCESS_TO` to the founders' inbox, add that address to `SEND_ALLOWLIST`, and set `VITE_CONTACT_EMAIL` to it.
3. Sign in to Platinum with the Google account that should send the notices, connect Gmail in Settings, and set `EARLY_ACCESS_SENDER_USER_ID` to that user's id (signing in as the founders' inbox itself is simplest: the notice then goes from that inbox to itself).
4. Submit the form once on the preview deployment and check the inbox and the table (`emailed_at` set).
5. Decide about the Firm scene's missing third row (Not verified, item 1) before showing the page to anyone.
And what to click first: open the preview at 1440 wide, scroll fast from the top to the bottom and back; then at 390 wide; then Tab from the top; then press Send in scene 3 and watch the Firm record line and the P.S. follow.

## The last landing slides scroll cleanly (branch `landing-scroll-fix`, Dec 7, 2026)

From `main` at `53718dd`. Front end only, `src/landing/landing.css` and `src/landing/Landing.tsx`; no copy or colour changed. The reference file has the same faults, so this goes past it.

- **One screen each.** Wider than 900 px, every section after the film is exactly `100svh`. The essay slide (it was 1042 px in a 900 px window, so it pinned by its bottom edge and its headline slid under the header) sizes its headline, lede, plan, draft and margin from the viewport height. "Your turn" (702 px) is a full screen with its contents centred, so the letterbox opens on a full screen and the footer follows it with no gap. At 1280×720 the busywork and voice slides were also taller than the screen (820, 810); below 860 px of height only, they tighten (padding, headline, counter, draft) so 1440×900 is unchanged.
- **The reel's zoom.** The zoom is on the reel's pinned one-screen view (`.stick2`, which now carries the dark background), not on the tall section, so it grows as a card with four corners. On a phone it is a plain rise.
- **Nothing early, nothing behind.** Until its own transition starts, a section is drawn in its own place below the screen (`--rp` is 0 then), so nothing sits on a resting slide; it fades in over the first tenth of its transition (`--a`). A transition still starts only after the previous section's rest (its margin). Once the next section has landed over it, a section is hidden (`data-gone`), so it never shows round the edges of the next one as that one shrinks away. Reduced motion forces full opacity.
- **Hold.** After the last reel panel is fully in view it holds for a quarter screen (the reel's 25vh margin) before "Your turn" opens; measured at 1440×900 (225 px) and 1280×720 (180 px).
- **Phones.** "Your turn" fits one screen at 390×844 (it was 899 px). The busywork slide grows 42 px on a phone once its demo plays, which left the measured offsets stale; `useScenes` now measures again when a section changes size (a `ResizeObserver`, batched to one frame), never per scroll frame.

**Checked.** Screenshots every quarter screen from the essay slide to the footer, down and back up, at 1440×900, 1280×720 and 390×844, with each section's drawn box and opacity logged per frame; down and up match frame for frame on the laptops. Each section's contents measured inside its screen and below the header at both laptop sizes. `typecheck`, `lint`, `test:outbox`, `build` and `check:bundle` pass; `test:notes` as on the last landing branch (100 of 113 as run on Windows, the same 7 Windows-only failures with the path shim, none touching `src/landing/`).

**Not verified.** Safari and a real phone; headless Chromium only.

## Morning summary at the top of Today's briefing (branch `feat/daily-brief`, Dec 7, 2026)

**Where it stands.** All five phases are done and committed on `feat/daily-brief`, from `main` at `af37189` (phase 1 plan `41e50b4`, 2 data `ace88ce`, 3 server `b459d8c`, 4 Today `aab4576`, 5 close-out `25c355e`). Nothing is pushed: not the branch, not migration `20261215000029_daily_briefs.sql`. The design is `docs/daily-brief/PLAN.md`; per phase, decisions and questions Q1 to Q12 are in `docs/daily-brief/PROGRESS.md`.

**What it does.** The first time a counselor opens Today on the firm's day, `POST /api/ai` `todayBrief` gathers up to 40 facts as the caller (overdue and due promises, today's meetings, late follow-ups, students needing attention, unread counts, quiet and changed essays, hours to confirm; first names, times, a promise's words cut to 120, essay titles cut to 80; never essay or message text), makes one `dailyBrief` call (server only, effort low, an output schema with 0 nullable fields and a size tripwire), drops lines whose fact id was invented, takes every link from its fact, and stores one row a member a day in `daily_briefs` (own rows only, server writes, 14 days). Today shows up to 5 lines at the top of the one briefing box, "Written this morning at 8:02" and "Write again (N left)" (3 writes a day). With no summary, a quiet line says why and the count lines show as before, plus "N promises overdue". One AI unit per write from the caller's share. `DAILY_BRIEF=off` turns it off; without the migration Today is exactly as before.

**Phase 5.** `scripts/test-daily-brief.ts` 114 → 121 checks: a sweep of every app file (only the known counselor and server files name the table, the action or the summary; no student, parent, link or assistant file), a failure logged as a code only, and cohesion between the migration, the server and the browser (states, 5 lines, 3 writes, the model column, the worst-case line size, the browser's answer schema, `docs/access.json`). `scripts/test-ai.ts`: four `dailyBrief` cases (ordinary day, overdue promises only, a promise that reads like an instruction, mixed English and Traditional Chinese names) and the empty day as no call; **written, not run**. `docs/CLICK_THROUGH.md` steps 174 to 184 (128 to 138, then 166 to 176, before the merges with main) and a line under "If something is off". `docs/OVERVIEW.md` sections 5, 6, 9, 10, 12 and 14 (`…000029` since Dec 7, it was `…000027`; Not pushed).

**Real API.** Three calls in phase 3 (`scripts/verify-daily-brief.ts`, opt-in `DAILY_BRIEF_REAL=1`, invented facts, no database): all 200, `end_turn`, parsed; no grammar refusal.

**How to verify.** `npm run typecheck`, `npm run lint`, `npm run test:notes` (includes `test-daily-brief-db` on PGlite and `test-daily-brief`), `npm run test:outbox`, `ZOOM_FAKE=0 npm run build`, `npm run check:bundle`. In the preview: `npx vite`, then `/preview.html?path=/app/today&brief=ready` (also `slow`, `again`, `none`, `allowance`, `failed`; `&theme=dark`). **No one has looked at it in a browser yet.**

### For William

1. Look at it: `docs/CLICK_THROUGH.md` steps 174 to 179 in the preview, at 390 px and on a laptop, light and dark. Nothing has been seen in a browser.
2. Migration number: on Dec 7 the file was renamed to `20261215000029_daily_briefs.sql` (it was 027). The remote holds `…000001`–`…000026` and `…000028_essay_templates`; 027 stays unused. Before pushing 029, read the remote list again (read only); push in number order, by one person, renaming first if 029 is taken by then. Then `npm run db:types` and compare with the hand edit.
3. The linked `test:isolation` does not seed a `daily_briefs` row yet (the offline sweep and `test-access` do); add one before relying on it against the live project.
4. One real call with the production model if `AGENT_FAST_MODEL` is set there (Q10); the three checks ran on `claude-sonnet-5-5`. Then `npm run test:ai -- dailyBrief` (four calls) once, with invented data.
5. Walk steps 180 to 184 live with invented students, after the migration.
6. Decide the open questions in `docs/daily-brief/PROGRESS.md` (Q1, Q4, Q7, Q10 to Q12 most worth a look).
7. Open a pull request from `feat/daily-brief` into `main` (not done here; nothing pushed).

## The new landing page, "You run the meeting. We do the rest." (branch `landing-turned-up`, Dec 7, 2026)

From `main` at `c8c380a`. Front end only: no migration, no server change, no new dependency, no new route. The reference is saved as `design/reference/landing/index.html` (the prototype "Platinum landing, concept A turned up", as pasted; its embedded logo is not used by the build).

- **What was built.** `src/landing/` is rewritten from the reference as React and TypeScript, mounted as before (`src/main.tsx` picks the landing chunk, `src/landing/entry.tsx` renders it; nothing of the workspace is imported). `Landing.tsx` is the page; `story.ts` holds every word and sample as data (invented people only; MIT as Emily's top choice; NYU is gone); `landing.css` is the reference's CSS scoped under `.lt` with every keyframe renamed `lt-…`, because `src/App.tsx` can show this page inside the app. `Workspace.tsx` is deleted. The sections, top to bottom: pill header and progress bar, the film (four stages by scroll position, the clock behind), the marquee, Send, the assistant on the caseload, the assistant learning how you work, the essay workspace, the reel, the close with the early access form, and the spark that follows a mouse. Each section has the reference's own transition (slide, iris, wipe, flip, side, zoom, letterbox).
- **Motion.** `useScenes` measures each section's natural offset on load, on resize and when fonts arrive, never per frame; one `requestAnimationFrame` a scroll writes `--e`, `--o`, `--rp` on each section and `--page`, `--sy`, `--fit` on the root, and the CSS animates only transform, opacity, filter and clip-path. Header links scroll to a section's natural offset and move focus to it. Tilt, the magnetic Send button and the following spark run for a fine pointer only. Reduced motion: no pinning, scramble, sparks, drift, marquee movement or dodge; the film still changes stage and every control works. Scrambled text is `aria-hidden`, with the settled text beside it for a screen reader; the countdown is announced once, not every second.
- **Fonts.** Manrope and Newsreader, the app's own (`--font-display`, `--font-paper`). The page also imports `@fontsource-variable/newsreader/opsz.css` and `opsz-italic.css` (the same package and family, with the optical-size axis the reference uses), so the serif sets like the reference. No request to Google Fonts.
- **Early access.** The existing `src/services/earlyAccess.ts` and its validation, in the reference's form (`Your name`, `Work email`, `Practice`, `Counselors in your practice`). It still sends and stores nothing and says so, before and after a press. The P.S. follows whether Send was pressed.

**Truth checks (copy changed from the reference).**
- Slide one chores: drafting reminders for several students in one request is real (the prompt's multi-student rule, up to 24 tool calls a turn, `Approve all` under a reply) and briefing tomorrow's meetings is real (`prepare_meeting_brief`). **Sorting uploads is not the assistant's**: Platinum suggests a folder for each upload as it arrives (`server/documentSorting.ts`), and no assistant tool files anything. That chore is now `Find missing documents` (`list_files` returns the tasks that expect a document and have none), counting "documents missing". The first chore's tags are now all late tasks ("no meeting" was not a task). After `Approve all 7` the count reads "reminders approved", not "sent" (each still waits its 10 seconds).
- Slide two habits: the counselor profile does not record "Keeps it short", "Good news first", "Signs off Talk soon" or "Texts students" as habits. The four chips are now what it does record and the drafts use (`shared/profile.ts`, `server/profilePrompt.ts`): `Your tone, from your messages` (writing samples, tone and length only), `“Good news first,” you said` (the counselor's own words), `A week’s lead on tasks` (`taskLeadDays`), `You edit reminders` (the draft tallies).
- "Reminders that send themselves": the panel now says "Turn it on once, as the firm’s owner. Reminders for due tasks then go from your own iPhone. Everything else waits for your click." (the switch is the owner's, rule reminders only, queued from the owner's account so they go through the owner's phone when texts go by phone). The second sample reminder was a meeting ("we meet Thursday"), which no rule sends; it is now a due task.
- "From your own number" is now "From your own iPhone."
- Essay slide: the reference's `Observe` / `Ask` / `Brainstorm` margin notes spoke to the student about her sentences, which reads as a comment on the draft. They are now the assistant's real essay features, as notes to the counselor: `What is missing?`, `Dig deeper` (a question to ask Emily) and `Ideas` (from her record), under the caption "For you, not on her draft". The lede is "You coach. The student writes."

**Other choices made without asking.**
- `Sign in` stays in the header (the reference has none; a signed-out counselor arrives here). The footer keeps the privacy and terms links and drops "Concept A, turned up · design prototype".
- The logo is `public/brand/logo-240.webp` at 30 px high, blended into the header (`mix-blend-mode: multiply`, since the file has a porcelain background).
- The app's Tailwind `paper` utility matches the reference's `.paper` class and added a 1 px border; the page resets it. The app's heading colour reached the page's headings; they now inherit.
- A skip link ("Skip to early access") is added; the status line under Send is visually empty while counting down, as in the reference, and read once to a screen reader.

**Fidelity gate.** Screenshots of the reference and the build at the same scroll positions (hero, each film stage and a pointed draft line, the marquee, Send arriving, before, holding and sent, both assistant slides arriving and settled, essays arriving and with notes, each reel panel, close arriving and settled) at 1440×900 and 390×844, compared side by side. They match except for the reworded copy above, the logo crop and `Sign in`. No sideways overflow at either width. Pairs are in `docs/landing-turned-up/`.

**Checks.** `typecheck`, `lint`, `test:outbox`, `build` and `check:bundle` pass. In `test:notes`, 98 of 111 scripts pass as run; the other 13 cannot find their files on Windows (`C:\C:\…`, and backslash separators). Run with a test-only Windows path shim, 6 of those pass and the remaining 7 (`test-undo`, `test-links`, `test-device-data`, `test-reliability`, `test-idle`, `test-transcripts`, `test-billing`) fail with exactly the same lines on `main` (`c8c380a`); CI on Linux is the check. `check:bundle`'s self-test passes with the same shim. The landing chunk holds no Supabase client, store or router, and makes no network request.

**Not verified.** The live site; Safari and a real phone (checked in headless Chromium with a 390 px phone emulation).

## The Essays home and wide screens (branch `essays-home`, Dec 7, 2026)

From `main` at `af37189`, Part D of the Dec 7 overnight run. No new dependency, no new route, no model call anywhere in this part. The approved prototype is saved as `design/reference/essays-home/essays-home-prototype.html`.

- **D1, the Essays home (done).** `Essays` in the sidebar lists every essay of the firm: the heading line (`Essays`, the search, the filled `New essay`), the band `Start a new essay` (until D1b: `Blank essay` and one card per prompt kind, each opening New essay with that kind), one row of controls (the five-part `Status`, `Student`, `College`, `Due`, `Clear`, `Sort`, `List | Grid`, all in the query string; the view also in `platinum.essays.view`), then the list (`Essay`, `Student`, `Status`, `Due`, `Last edit`, `⋮`) or the grid, and `Showing n of m essays`. The rows come from `src/lib/essayHome.ts` (pure, no clock) on top of `essayQueue`, whose wording is kept: the queue's line is the status's `title` and the row's description. The old grouped sections, the "moving and not shown" sentence and the `Deadlines` column are gone. `QueueView.tsx` became `EssayHomeView.tsx`. The app's `Menu` gained an optional `search` field (used by `Student` past eight students). Checks: `scripts/test-essay-queue-ui.ts` (rewritten, 77), `scripts/test-essay-lib.ts` (essayHome, 29 more), `scripts/test-device-data.ts` (the new key's file).
- **D1b, essay templates (done).** A fourth kind, `Essay`, in `shared/templates.ts` (`essayContent`, strict: `promptKind`, optional `prompt` (2,000), `limit` (1 to 10,000, words or characters) and `planStarter` (4,000); any other field, such as a draft or a text, is refused). Migration **`20261215000028_essay_templates.sql`, not pushed**: it replaces the `templates.kind` check with the four values and nothing else (no other branch tonight wrote 27 or 28 at the time of writing; check again before pushing, and renumber if 27 or 28 is taken). The Templates page shows the kind like the others (`?kind=essay` opens it on that kind); the form, also opened by the band's `New template` and the row menu's `Save as template`, is `Name`, `Kind`, `Prompt (optional)`, `Limit (optional)`, `Plan page starter (optional)` and the caption. A band card opens New essay filled in; making the essay saves the starter as the plan page through the page save (`plan_save`, as the counselor), with no build. `Save as template` carries the kind, prompt and limit only (`templateFromEssay`). The assistant's `list_templates` leaves essay templates out and `propose_apply_template` refuses one, in code and in their descriptions. Seed: three invented essay templates. Checks: `scripts/test-essay-templates.ts` (new, in `test:notes`: content refusals, the essay made with an empty draft and the starter, no build, Save as template, the migration on the PGlite chain, another firm refused), `scripts/test-assistant.ts`, `scripts/test-templates.ts`.
- **Plan page code touched (may meet Part C's `plan-editor-tools` at merge):** `usePlanDoc.tsx` takes `fresh` and starts `refreshed` from it (one line and the prop), and `EssayWorkspace.tsx` passes `fresh: params.get('new') === '1'`, so opening a just-made essay does not build its starter page. Nothing else in the plan editor changed.
- **D2, wide screens (done).** One class, `page-column` in `src/index.css`: `max-width: 1040px` up to a 1440 px window (nothing moves there), and above it `max-width: clamp(1040px, 62vw, 1360px)` with `margin-inline: auto`. Layout's `page-content` line carries it, and `RequireFirm.tsx`'s page-shaped skeleton uses it in place of its four `max-w-[1040px]`. List pages already used the whole column and reading pages (Settings) already kept their own measure, so no page needed its own change. The essay page and the plan page were already centred left of the rail at 1920 and 2560 (measured on the screenshots), so nothing changed there. Check: `scripts/test-screens.ts` (the class's two rules, that Layout carries it, and that no page repeats 1040px). At 1440, screenshots of Essays, Students, Kevin's page, an essay, its plan page, Messages and Settings were compared pixel by pixel with the same pages before the change: identical, except a clock in Messages (3:03 against 3:06) and two anti-aliased pixels at a button's corner on Students.
- **Click-through:** `docs/CLICK_THROUGH.md` steps 156–163 ("Essays home") and 164–165 ("Wide screen"), numbered after tonight's other branches (B 128–134, C 135–141, A 142–155).
- **Not verified:** nothing was run against the live database, real Google, the live site or a real model (none is needed: no model call in this part). The migration ran only on the offline PGlite chain. Pages were driven in the preview with headless Chrome; Today was not looked at on a wide screen beyond the Inbox start page, as Part B is changing it.

**Decisions made without asking.**
- `page-column` centres above 1440 px only (`margin-inline: auto` inside the same media rule): a plain `mx-auto` would move the column at 1440, where the page is a little wider than 1040 px.
- The band lists essay templates in the library's order, not "most recently used first": nothing records a template's use, and recording it needs a column. Eight at most, then `All templates`.
- `Save as template` on an essay with no prompt kind gives `Other`.
- The essay template form's title is `New essay template` (the prototype's), so it is never read as `New essay`; its button is the Templates page's `Make template`.
- The grid's preview is ruled lines, not the draft's opening: the list read (`essay_queue`) carries no text, and the store's old `drafts` can be stale against the versions table. `No draft yet` when the essay has no words.
- `All` leaves out final essays; `To read`, `To answer`, `Follow up` follow the queue's groups (a final essay with an unanswered question is in `To answer`, as in the queue). The counts are worked out with every filter but the status.
- `Showing n of m` counts against every essay of the firm, final ones too, so with `All` it shows whenever a final essay exists (as the prototype does).
- `Last edit` shows `editWhen`'s words with a capital first letter ("Last night", "3 days ago"), as the prototype does.
- `Sort` reads `Sort: Last edit` (the order in force), as the prototype's first choice does. A menu's first line unsets it and is its bare word (`Student`, `College`, `Due`), as the prototype's select's first option.
- `Rename` is the Documents page's rename (`ops.rename`, a `Title` field). `Open the plan` goes to `?doc=plan`, as the student's Essays tab does.
- The heading uses `text-section` (the prototype's 18px display face).
- Under 40rem of list (a container query, so the peek's narrow list stacks too) the row stacks; a missing due date's dash is left out there.

## Plan editor tools: Dig deeper, She lit up, Common topic check (branch `plan-editor-tools`, Dec 7, 2026)

Branch `plan-editor-tools`, from `main` at `af37189`. **No migration** (none written, none needed), no new route, no new Vercel function, no new dependency, no new Google scope. Nothing pushed. One commit a sub-part, C1 to C7.

**Migrations, as found (read only, Dec 7).** `npx supabase migration list --remote` shows local and remote identical through `20261215000026`: `…000025_meeting_promises` and `…000026_documents_unified` ARE applied remotely. This branch adds none.

**What was built.** All of it on a counselor's plan page only; the page at rest is unchanged (no new control until words are selected, `/` is typed on an empty line, or an existing button is pressed).
- **C1 Dig deeper.** A worded button after `Link a story` on the selection bar. New `/api/ai` essay feature `planDig` (`shared/essayAi.ts`, `PLAN_DIG_SYSTEM`/`planDigUser` in `server/essays/prompts.ts`, `planDig`/`checkPlanDig` in `server/essays/ai.ts`): one question, at most 30 words, ending in `?` or `？`, echo-checked, one retry, 300 tokens, one allowance unit. The note (`Ask {first name}`) lands under the selected paragraph by block id (`EditorHandle.selectedBlock`/`insertAfter`, `src/components/essays/editor/blocks.ts`), with an empty paragraph for the answer; `Thinking of a question…` (`role="status"`) in the Assistant row meanwhile.
- **C2 She lit up.** An icon `ToolButton` beside Highlight; `lit?: boolean` on `ParagraphBlock` and the editor's paragraph (`rendered: false`, `parseHTML: () => false`, `keepOnSplit: false`); drawn as a 2px `--color-good` bar in the left margin by a view decoration (`essay-lit`). `essayMerge` compares it. The student never gets it (`pageForStudent` strips it) and a student's save keeps it as stored (`litAsStored` in `server/essays/plan.ts`). The build passes the marked lines as `lit_lines` and `PLAN_BUILD_SYSTEM` has one sentence about them; `applyBuild` is unchanged. **The plan page is stored whole as JSON** (`essay_plans.body_rich jsonb`), so no migration; no path sends the plan page to Google.
- **C3 Common topic.** `planMissing`'s model output gains `common: string | null`; `checkPlanMissing` caps and guards it and adds a `Common topic` note after the missing notes.
- **C4 `/` menu.** `SlashMenu.tsx` on the story picker's surface; the editor reports `/` typed as the first character of an empty paragraph (`onSlash`, `onSlashKey`, `slashTake`, `insertAt`). Exercises (`src/screens/counselor/essay/planTools.ts`) put lines under a heading, no model call. `A question to ask {first name}` is `planDig` on the nearest paragraph above with words.
- **C5 Threads in this page.** New feature `planThreads`; the strip under the page tints a thread's paragraphs with a view decoration (`threadTintPlugin`), never saved, gone on any edit.
- **C6 Keep these words as a new story.** A first row in the story picker when words are selected; title asked in the picker; `storiesBackend().add` then `handle.linkStory`; the `workspace_links` row is written on `Save plan` as for any linked story.
- **C7.** `npm run eval:plan-tools` (`scripts/eval-plan-tools.ts`, written, **not run**). Preview: `&plan=sample` seeds an invented plan page (a lost robotics final, one line marked); the preview answers `planDig`, `planMissing` (with a common topic when the page names a lost final or competition) and `planThreads` with fixed text (`previewEssayAi` in `preview.workspace.ts`).

**Checks.** `scripts/test-essay-ai.ts` (planDig, common, planThreads, exact lists), `scripts/test-essay-plan-tools.ts` (new, in `test:notes`: insertAfter, lit round trip, the `/` rules and exercises, the tint, the common-topic blocks, the eval's rules), `test-essay-plan-ui.ts`, `test-essay-chrome.ts`, `test-essay-plan-build.ts`, `test-essay-plan.ts`, `test-accounts.ts` (a student's valid `planDig` is refused). `docs/access.json` names the four plan page features on `POST /api/ai`.

**Decisions made without asking** (also under "Open questions" in the PR body).
- The prototype HTML was not available; new pieces copy the nearest neighbour: Dig deeper uses `LAST` plus 44px under a coarse pointer, She lit up a `ToolButton`, the `/` menu and its rows the story picker's classes, the thread pills the saved-comment chip with the toolbar's pressed colours, the strip's Close `QUIET_SM`, the title field the link picker's.
- At 390px the selection bar did not fit on one row with both new buttons, so under 640px `Dig deeper` shows its icon only (the word stays as its accessible name and hover text). Nothing existing was changed.
- `Dig deeper` icon: lucide `Shovel`.
- `ToolButton` gained an optional `className` (for the 44px coarse size); existing buttons pass none.
- A note's caption is now drawn over a note whose source differs from the note directly before it (a run is consecutive notes with the same source; a view decoration `data-note-head`, `noteHeads` in `schema.ts`), so the `Common topic` note follows the missing notes directly with its own caption and no empty paragraph is added. Same-source runs draw as before; the page at rest is still pixel-identical to `main`. Consecutive `Ideas from …` notes with different sources now each show their caption.
- With nothing missing and a common topic, the prompt asks for no notes, so the reply is the one note.
- `A question to ask {first name}` skips notes when it looks for the nearest paragraph above with words; with none it sends the whole page; with an empty page it asks nothing.
- `Threads in this page` with fewer than four lines: the menu row shows `Write a little more first` on a line under its label and cannot be picked. `Keep these words as a new story` wraps onto two lines in the 240px picker rather than being cut off. Lines counted are paragraphs with words that are not notes.
- A thread's name is held to the existing 30-word cap (`ESSAY_AI_CAPS.planNote`); six words is the prompt's instruction. While threads are found the two model buttons wait, with no caption (none is named). No threads: the problem line says "No threads stood out on this page yet."
- The `/` menu's accessible name is "Add to the page"; the title field's is "Title of the new story".
- The firm's brainstorm templates are **left out of the `/` menu**: the Templates feature cannot tell a brainstorm sheet from another handout (`tpl-brainstorm` and `tpl-brag-sheet` are both `kind: 'handout'`) without a schema change.
- In the preview, the plan's stand-in build lists a marked line's point first.

**Seen in the preview.** Every new state was driven in headless Chromium at 1440 and 390 (coarse pointer at 390), light and dark at 1440: the selection bar with both new buttons (one row at 390), a question note with an answer typed under it, a marked line, the `/` menu (filtered, an exercise inserted, the too-few row), the threads strip with a pill pressed, the picker's new row and its title field, and `What is missing?` with a `Common topic` note. The plan page at rest is pixel-identical to `main` at `af37189` at 1440 light, 1440 dark and 390.

**Not verified.** Not run against the real model (`eval:plan-tools` is for the owner), the live database, real Google or the live site. Driven in the preview with headless Chromium at 1440 and 390 (screenshots outside the repo). On this Windows machine 13 `test:notes` steps cannot run as written (`new URL(...).pathname` gives `/C:/…`; `sharp` has no native build here); they fail the same way on `main` at `af37189`. With a local path shim, `test-notes`, `test-assistant`, `test-front-door`, `test-part-d`, `test-log` and `test-reliability` pass on this branch; `test-transcripts`, `test-replies`, `test-undo`, `test-links`, `test-device-data`, `test-idle` and one source check of `test-billing` still cannot run here, on `main` too. CI (Linux) runs them all.

## Student activity: one model for Today's briefing and the assistant (Dec 7, 2026)

Branch `student-activity`, from `main` at `af37189`. **No migration**, no new route action, no new Vercel function, no new dependency. Nothing pushed.

- **Migrations, read only (Dec 7):** `npx supabase migration list --remote` showed local and remote identical through `20261215000026`, so `…000025_meeting_promises` and `…000026_documents_unified` are applied remotely. This branch adds none.
- **a. The model** (`shared/studentActivity.ts`, pure, used by the browser and the server): per student over a window of days, what changed and who did it, from existing records only: tasks done, added, gone late; essay steps done; files added (student, counselor, parent); essay versions with words added and cut (from saved word counts, no text read); comments (in the browser only; the assistant's tool does not read essay comments, as no assistant tool may); reviews sent and finished; plan pages saved; stories; messages from the student and replies in Platinum; messages sent through the outbox (billing's left out); colleges added and list drafts approved; meetings held; promises kept or overdue; profile fields changed (names only, from the activity lines). Each item: kind, count, who, latest day, link. Plus the quiet group: nothing done by the student in 7+ days while an open task of theirs (late or due within 30 days), an open promise of theirs, or a college deadline within 30 days (college not yet submitted) waits. Words by code: `itemWords`, `changesWords`, `quietWords`; `lastWorkingDay`. The browser shapes its records once (`src/lib/activityRecords.ts`; `src/services/essayActivity.ts` `useActivityRecords`); the Inbox's Students tab and "New from …" are computed from the same records (`newRows` in `src/lib/studentActivity.ts`, same mark-as-seen behaviour). The essay thread read now takes each version's `source` and `word_count` and reads 60 days (the Inbox still counts only the last 30). New who-and-when reads of `essay_reviews`, `essay_plans`, `student_stories` (`src/services/activityReads.ts`, settable for the preview). `profileFields` moved from `src/lib/meetingTimeline.ts` to the shared module (re-exported there). Checks: `scripts/test-student-activity.ts` (60), in `test:notes`.
- **b. The tool** `student_activity` (`server/agent/activity.ts`): general and student threads, not essay mode; with a student id (or in a student's thread) that student, else the caseload, most notable first, at most 12 changed and 12 quiet; days 1 to 60, 7 by default. Reads with `ctx.user` inside the firm; students must read, any other part that fails is left out and named (`notRead`). `prepare_meeting_brief` adds the model's lines since the last meeting beside its own task lines (`changesSinceMeeting`; replaces the old `essayChangesSince`, removed). Prompt section `STUDENT_ACTIVITY` in `server/prompts.ts`. Checks in `scripts/test-assistant.ts`, golden in `scripts/test-part-d.ts`, tool-name lists in `test-assistant.ts` and `test-agent-adversarial.ts`; `docs/access.json` note on `POST /api/agent` (and `docs/ACCESS.md` regenerated).
- **c. Today** (`src/components/today/Briefing.tsx`, `briefingStudents` in `src/lib/briefing.ts`): count lines kept; under them in the same box "Since Friday"/"Since yesterday", up to five students (name links to their page, one line of what changed), "Gone quiet" up to three, More to `/app/students`. Nothing extra on an empty firm or a day with nothing. No model call. Preview stand-ins: `preview.activity.ts` (Emily's essay grows by 180 words, a review, a story; `&activity=none` for a day with nothing), `preview.backend.ts` (in-app messages moved back for `&activity=none`).

**Decisions made without asking.**
- "The counselor's last working day" is the weekday before today (Monday looks back to Friday, Sunday and Saturday to Friday). No per-counselor working days are recorded in a usable form.
- Words added and cut come from the saved word counts of consecutive versions (a net change per save), not a diff of the text, so no essay text is read. A version with no earlier version in the read counts no words.
- A Google Doc version (`source = google`) is shown as "essay changed in Google Docs" and is not counted as the student's work, but it does stop the student being called quiet, since Platinum cannot tell who typed.
- College status changes are left out: no record says when a status changed (`colleges.updated_at` moves on any edit). Only colleges added (`created_at`) and approved list drafts are counted.
- "Last seen" is left out: nothing records when a student opens a page or signs in, and no new tracking was added.
- Profile changes come from the store's activity lines (the firm's newest 300) in the browser, and from the activity table (60 days) on the server.
- Today names at most five moved and three quiet students; a quiet student whose only news is trouble (a task gone late, a promise overdue) is named once, in the quiet group. Ranking: the student's own items count three, trouble two, the firm's one, per item.
- Every item not done by the student names who did it: "a counselor added 2 tasks", "4 messages from the firm", "1 reply from the firm in Platinum", "2 counselor tasks went late", "1 promise kept by a parent", "a counselor updated the profile (GPA)". The few neutral ones say what happened: "had a meeting", "college list approved", "2 colleges added to the list". No pronouns.
- The assistant tool is left out of essay mode (it is caseload work, like `essay_activity`).
- The tool's window "last N days" starts N days before the firm's today (as `essay_activity`).
- `activityRecords` lives in its own file (`src/lib/activityRecords.ts`) so `src/lib/studentActivity.ts` keeps its "never reaches the outbox" check honest: the records only read sent messages' status and time.

**Not run against the real thing.** Not against the linked database (the new reads of `essay_reviews`, `essay_plans`, `student_stories`, and the tool's reads, are checked only in the in-memory stand-in, which does not apply row level security), not with the real model ("Brief me", "who has gone quiet"), not on the live site. Looked at in the preview only (screenshots outside the repo). Checks run on Windows: typecheck, lint, test:outbox, build (`ZOOM_FAKE=0`) and check:bundle pass; every `test:notes` script was run one by one with a local path shim (several scripts read `new URL(...).pathname`): all pass except `test-transcripts`, `test-undo`, `test-links`, `test-device-data`, `test-reliability`, `test-billing` and `test-idle`, which fail the same way on `main` at `af37189` on Windows (backslash path separators); CI on Linux is the judge.

## Documents screens: the new student tab and Documents page (branch `documents-screens`, Dec 7, 2026)

Steps 3 to 7 of the build prompt "one document system for Platinum", on top of steps 1 and 2 (PR 91, on `main` at `af37189`: the read model `src/lib/docEntries.ts`, migration `20261215000026_documents_unified.sql`, the route actions `file_link`, `move`, `library`, the degrade path). **No new migration.** `…000025` and `…000026` are **applied** on the linked project: `npx supabase migration list --remote` (read only, Dec 7) shows local and remote identical through `20261215000026`. Nothing was pushed by this branch; no `db:push`, nothing with `ALLOW_LINKED_WRITES`.

- **Step 3, the student's Documents tab** (`src/components/files/StudentDocuments.tsx`, `DocTable.tsx`, `useEntryActions.tsx`, `docs.ts`, `NewEssay.tsx`; `DocumentsTab.tsx` keeps "Requested, not received" and drops the "Essay drafts: In Essays" footer). One control row (search, chips with counts, the one filled New), Unsorted (Accept, Choose a folder with the existing `FilingRow` inline, Keep in <folder>, Sorting…, Accept all suggestions, the linked Drive folders as one line each with Sync now and a menu: `DriveFolderLines`), then one table of every folder (essays folder first; empty ones say Empty; owner-only ones locked; search and filter open every match and say No match). Rows: kind icon, title, New, the `what` line, Lives in, Shared, Updated, ⋯; click opens, Shift/Ctrl select, drag to a folder, the selection toolbar replaces the column heads. `q`, `show`, `open` in the address; open folders remembered per student on this device (`platinum.documents.open.<user>`, in the device inventory). The `New` menu (`useNewMenu` in `NewMenu.tsx`): New essay, New story · Upload files, Add from Google Drive, Add a link · Link a Drive folder; New folder left it. Store actions `fileLink`, `moveDocument`, `setLibrary`; `file` takes `library`. Preview: essays that are Google Docs (yours and a colleague's), a live Google Doc, Drive copies in each state, My files and Firm files rows; the stand-ins answer `file_link`, `move`, `library`, `give_copy`.
- **Step 4, the sidebar Documents page** (`src/screens/counselor/Documents.tsx`; `FileBrowser.tsx` deleted). Unsorted across the firm (8, then Show all N; the student's name in the line; "no student yet" with Choose a student, whose fields now ask "Who is this for?": a student, Just me, The firm), My files, Firm files, Students (a disclosure: the row opens `StudentDocuments nested` under it behind a left rule and closes on a second press; Add and Profile at its right; `?open=` keeps them; Back from an essay returns with them open). Recent, Essays and stories, Google Drive or a search: one flat list naming each row's student or library and folder, matching students above. Library rows' menu: Share with the firm (the confirm names who will see it) or Make it only mine, Give a copy to a student (new route action `give_copy` on `/api/documents`: a stored file is copied as the caller, checked and filed; a link or Google file becomes a second row pointing at the same place). Invoices: entries from the billing service's overview (owner, or counselors with prices on), no amounts, open in Billing (`?tab=invoices&invoice=`).
- **Step 5, Drive.** The tray says "Already in <first name>’s documents: “<title>”, in <folder>." with Open (the essay's page, or the tab with that folder open and the row marked: `&doc=`), never "Already imported."; a picked Google Doc reads "Stays in Google Drive. Opens there."; `DRIVE_FILES_LINE` as the prompt words it. New `server/google/driveCheck.ts` with three `/api/google` actions: `drive_check` (the caller's own connection only, up to 50 rows of one student; gone, no_access, newer, current; a live row's Drive time noted; titles never overwritten), `drive_update` (Update the copy from Drive: the same row and object path, as the linked-folder sync replaces a changed file) and `drive_pdf` (Save a PDF copy: a separate stored PDF in the same folder, no Drive id). The tab calls `drive_check` once when it opens, in the background, for rows not checked in 15 minutes (`SYNC_STALE_MS`). A live row that left Drive answers Open with "This file is no longer in Google Drive." and Remove from the list; "No access" is said in Details with the link to Settings, Connectors for your own. `fakeDrive.ts` gains `trashed` and `forbidden`; checks in `scripts/test-google.ts` §9c.
- **Step 6, sharing and the student's side.** The essay page's share dialog is now `src/components/essays/EssayShareDialog.tsx`, used by the essay page and by the row (`Share with <first name>` on a Google Doc essay asks for the address, shares the doc, then the essay; stopping runs the reverse); the toast that sent people to the essay's page is gone. A live Google row: `LiveShareDialog` ("<First name> will see this in their list. To let them open it, share the file with them in Google Drive." with Open in Drive); `shareState` gains the case. Details carry the same switch. Student side: `server/student/files.ts` lists shared, filed live Google rows with title and address only (`href`, `what`); the Files page lists the student's shared essays under "Essays and writing" (the same `essays_list` read as the Essays page) and opens a Google file in a new tab. Checks in `scripts/test-student-platform.ts`.
- **Settings, Folders** (`FolderSettings.tsx`, left over from step 2): student folders and "My files and Firm files" under two headings; a folder Platinum relies on says why instead of offering Archive or "Who can open" ("Essays live here, so this folder cannot be archived or made owner-only."; the billing folder likewise); a name is unique within its list; Move up and down stay within the list (`moveFolder`).
- **Step 7.** `scripts/test-documents-ui.ts` (in `test:notes`): the tab rendered on an invented student (control row, Unsorted before folders, essays folder first, empty folders, lock, caption, Shared column, nested mode, search, an empty student) and source rules (theme colours only, no New folder, the Drive line, no bare "Already imported."). `docs/OVERVIEW.md` (feature row, migration table), `docs/CLICK_THROUGH.md` steps 142–155, `docs/access.json` and `docs/ACCESS.md` (`give_copy`, `drive_check`, `drive_update`, `drive_pdf`).

**Decisions made without asking.**
- Renaming an essay from Documents sets `documents.name` through the store's ordinary save, and deleting one uses `removeDocument` with its own confirm ("Delete essay … The Google Doc stays in <name>’s Drive."): the essay page has no rename or delete of its own to reuse.
- A story opens at its own route (`/app/students/:id/stories/:storyId`), which already existed; a new story from Documents opens there.
- Story use counts are read with one `links` call per kept story when a student's documents are first shown (as the Essays tab does), not per row; there is no batch read of links.
- Moving a filed stored file still goes through `file_document` (as Move to always did); essays and live Google files go through `move_document` with the folder set in memory first and put back on refusal. Links use `move_document` after the migration and the ordinary save before it.
- Update the copy from Drive replaces the stored object in place, at the row's own `storage_path`, as a linked folder's sync does today: `importQueued` (`server/google/driveFiles.ts`) uploads the new bytes over the same path with the service role (`upsert: true`, only when the hash changed), then sets `drive_modified_at`, `size_bytes`, `content_hash`, `mime_type` and `opened_at = null` on the same row and logs `uploaded` with `replaced: true`. `drive_update` does the same (always writing, and also `drive_state = 'current'`, `drive_checked_at`, and a `copy_updated` event). The prompt's new `storage_path` with the old object queued through `stored_files_to_remove` was not done: there is no old object left to queue.
- In Unsorted on the firm page, an upload with no student shows only Choose a student (its fields ask who it is for); Choose a folder appears once there is a student.
- Library tables use a wider "Who can see" column (Only you, Everyone at the firm, Owners), as Appendix B.
- `useGoogleStatus` passes a server snapshot to `useSyncExternalStore` (the same value) so the tab can be rendered offline in a check.
- Linked Drive folders show under Unsorted even when nothing is unsorted, so they never vanish from the tab.

**Intended differences from the appendices.** Firm paperwork keeps the firm's own name (Appendix A renamed it "Billing and paperwork"). The sidebar New menu has no New folder (section 6.4 moves folders to Settings; Appendix B still listed it). My files and Firm files use the four library folders the migration seeds (Appendix B invented "Notes and drafts"). The firm page's Unsorted row for a file with no student has no Choose a folder button. Rows have a hover checkbox and a selection toolbar (section 6.3), which the appendix did not draw.

**Checks (on this Windows machine).** `typecheck`, `lint`, `test:outbox`, `build` pass. `test:notes` run step by step: every step passes except eight that cannot start here because they read `new URL(…).pathname` or compare `/` paths (`test-notes`, `test-transcripts`, `test-replies`, `test-undo`, `test-links`, `test-device-data`, `test-billing`, `test-idle`: "scandir 'C:\C:\…'", backslashes, or the `sharp` module); none of them is about this work, and `test-device-data`'s inventory rule was checked by hand for the new key. `check:bundle`: the build check passes; its self-test fails here on the same Windows path reading (`/(^|\/)env\.ts$/`). CI on Linux runs all of them.

**Not run against the real thing.** Real Google (Picker, Drive `files.get`, export), the live database (`give_copy`, `drive_check`, `drive_update`, `drive_pdf`, `file_link` and `move` were exercised only against the fake Supabase and the preview's stand-ins), the live site. No model was called. The screens were checked in the preview, light and dark, at 1440 and 390 (screenshots outside the repo).

**Owner's steps.** Nothing to push (`…000026` is already applied). Run `npm run db:types` to replace the hand-edited types from step 2. On the live site: pick an essay's Google Doc from a student's Documents tab and from the Documents page (the tray should say where it is), share a Google Doc essay from its row, open a Drive copy after changing the file in Drive (Newer in Drive, then Update the copy), Save a PDF copy of a Google Doc, and Give a copy of a firm handout to a student.

**After review.** Two checks the prompt asks for were added. (1) `scripts/test-documents-ui.ts`: an essay made through each of the three entry points (the Essays queue, the student's Essays tab, Documents' New essay; all three save through the one `createEssay` with the store's `addDocument`, driven here with each one's arguments) is, with nothing read again from the server, in the Documents list and the tab as drawn, in the queue's list and in the student's Essays tab. The layer checked is `createEssay` plus the lists each screen builds from the store; the three dialogs themselves are not clicked offline. (2) `scripts/test-google.ts` §9d: two imports of the same Drive file for the same student at once (a Google Doc kept in Drive, and a PDF copied into storage) leave one row, and the second is answered `already` with where it is. The fake Supabase enforces the one-row-per-Drive-file key, so the 23505 race itself runs. It found a bug: while the first request was still storing a PDF (row `uploading`), the second was told "…in a folder only an owner can open." `alreadyAfterRace` (`server/google/driveFiles.ts`) now answers with the arriving row. The two requests are the same member's (the colleague in that test has no Google connection). Click-through steps renumbered to 142–155 (other branches use 128–141).

**Follow-ups.** Platinum does not create or arrange folders in a counselor's Drive, and essay docs stay where they are made (section 8.4). Not built: a bulk "Accept all" that runs in parallel.

## The assistant panel starts clear each day (Dec 7, 2026)

Branch `fix/assistant-daily-chat`, from `main` at `fe15f1d`. No migration, no new route action, no new dependency. Nothing is deleted.

- **Panel** (`src/components/agent/AgentPanel.tsx`): opens on today's conversation only (the firm's date). When the thread has earlier days, the header shows **Earlier**: a list of days ("Yesterday", "Tue, Dec 1"), each opening that day read only, with **Today** to go back; typing from an earlier day goes on today's conversation. With nothing yet today, "Where did we leave off?" is the first suggestion.
- **Server**: `GET /api/agent?studentId=&day=today|YYYY-MM-DD` returns that day's turns and proposals plus `today` and `earlierDays` (`server/agent/history.ts`, `server/agent/days.ts`). Without `day` it reads as before (the essay's Assistant tab uses that). Proposals from earlier days stay in the Inbox as before.
- **The assistant still remembers**: its history is unchanged (the newest 80 rows, across days), with each earlier day's question marked `[Earlier conversation, date]` in the request only (`withDayMark` in `run.ts`). A system-prompt line (`EARLIER_DAYS` in `server/prompts.ts`) says the counselor sees only today's. New read-only tool `get_earlier_conversation` (`server/agent/earlierConversation.ts`): the earlier days with their first question, or one day's questions and answers, this thread only, with the counselor's client.
- Checks: `scripts/test-assistant.ts` (the day views, the tool, the date mark, the prompt line), `scripts/test-part-d.ts` (prompt golden allows the new line), `docs/access.json` notes. **Not verified:** not opened in a browser, not run with the real model or the linked database.

## Documents: one list for essays, stories, files, Drive and firm files (branch `documents-unified`, in progress)

**Where it stands.** Working from the build prompt "one document system for Platinum". Steps 1 and 2 of 7 are committed (`506bee8`, `19abc07`). Nothing is pushed: not the branch, not migration `20261215000026_documents_unified.sql`.

- Step 1: the read model `src/lib/docEntries.ts` (`scripts/test-doc-entries.ts`) and the essay Drive bug fixed at its source. A null `file_status` failed `<> 'uploading'`, so an essay's Doc was imported again as a file; the lookups now use `NOT_UPLOADING`. A Google Doc, Sheet or Slides file picked from Drive is a live row (nothing stored).
- Step 2: the migration, access table, isolation sweep and hand-edited types; route actions `file_link`, `move` and `library` on `/api/documents`; the degrade path (`docsMigrated`, preview `&docs=old`).
- Also on request: signing out after no activity defaults to 2½ hours (150 minutes, a new choice). Firms on the old 30-minute default move to it in section 6 of the same migration.

**Next.** Steps 3 to 7 are on branch `documents-screens` (see its section at the top).

**Decisions made without asking (so far).**
- Links stay movable before the migration.
- When filing a Drive file the student already holds, the duplicate answer is a sentence, not a `where` object.
- `library` is kept on update by a trigger.
- If "Essays" is taken by an archived folder, the essays folder backfill uses "Essays and stories".
- "Firm paperwork" is marked as the billing folder only when it is owner-only.
- A live row's filing suggestion uses `decideFiling` on an in-memory export.
- In test-google, the "second request" check uses the same member, because the colleague has no Google connection.
- The 2½-hour default also moves firms that sat at 30 minutes.

## Meeting history and promises: Activity lines and transcript deletion (branch `feat/meeting-history`, after phase 7)

**What changed** (Aaron's answers to Q10 and Q3, Dec 6; migration `20261215000025_meeting_promises.sql` edited in place, still **not pushed**). Claiming a meeting, and marking a promise done, dropped or reopened, linking it to a task by hand (confirmed or manual) or unlinking it, now writes an Activity line as the counselor who did it, naming them and the student and quoting at most the promise's first 60 characters (never a drop reason): `meeting_line_` and `meeting_promise_quote_` in the migration; the functions return the line as `activity`, and `showLine` in `src/services/meetingPromises.ts` puts it on screen at once. No line for an automatic link, a status or link that does not change, or a refused call; Done on a linked promise is its task's own line. Deleting a transcript now deletes only its untouched promises (`touched_at` null, so an auto-linked untouched promise goes too); the ones a counselor changed, linked or unlinked by hand stay, with `transcript_id` and `agreement_index` null (trigger `meeting_transcripts_deleting_`, foreign key `on delete set null (transcript_id)`). `deleteTranscript` refreshes promises. Details and decisions D43 to D46, Q22: `docs/meetings/PROGRESS.md` "After phase 7".

**How to verify.** `npm run typecheck`, `npm run lint`, `npm run test:notes` (`test-meeting-promises-db` 98 checks, `test-meeting-history` 214), `npm run test:outbox`, `ZOOM_FAKE=0 npm run build`, `npm run check:bundle`. All passed.

**For William.** Same list as the phase 7 entry below; when walking CLICK_THROUGH, also check that a claim and each promise change shows a line in the student's Activity, and that deleting a transcript keeps a promise you marked done.

## Meeting history, promises and the student timeline: phase 7, close-out (branch `feat/meeting-history`)

**Where it stands.** All seven phases are done and committed on `feat/meeting-history` (phases 1 to 7: `35660e3`, `01e1315`, `df941ad`, `64702b9`, `b07b7e3`, `cf6e656`, `283805b`). Nothing is pushed: not the branch, not migration `20261215000025_meeting_promises.sql`. Everything a next agent needs is in `docs/meetings/PLAN.md` (the design) and `docs/meetings/PROGRESS.md` (per phase: what was done, decisions D1 to D39 and later, questions Q1 to Q19 with the answer taken, what is left).

**What this phase changed.** The opened meeting (`MeetingReport`, on the student's timeline card and Meetings' "Last meeting") now ends with "Sent from this meeting": each message by kind, person, channel, state (Sent, Waiting to go, Sending, Not sent) and time, linking to Messages; found exactly as Undo finds a message's origin (`sentFromMeeting` in `src/lib/meetingHistory.ts`: a notice's meeting id, the recap notice's words, an approved parent update's or the meeting's sent report's words), never guessed from dates. This replaces phase 4's decision D23 not to add it. When the promise read fails, History and the student's Meetings tab now say so in one line (before, promises vanished silently). `scripts/test-meeting-history.ts` 202 → 212 checks. `docs/CLICK_THROUGH.md` steps 113 to 127 and a line under "If something is off". `docs/OVERVIEW.md` sections 5 (Meeting history, Promises, Student meeting timeline), 6 (`prepare_meeting_brief`, `list_meeting_agreements`), 10 (`meeting_promises`, the four functions, `save_transcript_drafts`) and 14 (`…000025`, Not pushed).

**How to verify.** `npm run typecheck`, `npm run lint`, `npm run test:notes` (includes `test-meeting-history` and the PGlite suite `test-meeting-promises-db`), `npm run test:outbox`, `ZOOM_FAKE=0 npm run build`, `npm run check:bundle`. Nothing was driven in a browser (no offline sign-in, D25): the screens are rendered to markup with the invented seed in the checks.

### For William

1. Review and push migration `20261215000025_meeting_promises.sql` (one person at a time; it needs `…000021` and `…000022` first). Then `npm run db:types` and compare with the hand edit in `src/lib/database.types.ts`.
2. The offline isolation sweep (`test-isolation-offline`), `test-accounts-db` and `test-access` cover `meeting_promises` and its four functions. The linked `test:isolation` does not seed a promise row yet; add one before relying on it against the live project.
3. Walk `docs/CLICK_THROUGH.md` steps 113 to 127 on the live site with invented students; step 118 needs a real drafting run (Anthropic) and `RECORDING=on`.
4. Look at the backfill's judgement on real stored agreements (decision lines made Done: D6, R1, Q11). Reopening is one press.
5. Decide the open questions (Q1 to Q19 in `docs/meetings/PROGRESS.md`, each with the recommended answer already taken). The ones most worth a look: Q11 (narrow the decision words), Q16 (unclaimed meetings' promises on Today), Q18 (log Profile-tab edits so the timeline shows them).
6. Open a pull request from `feat/meeting-history` into `main` (not done here; nothing pushed).

## Meeting history, promises and the student timeline: phase 6, the student timeline (branch `feat/meeting-history`)

The student's Meetings tab is a timeline: "Open promises" on top, then every held meeting as a card, newest first (5, then More adds 20): day and time, length, place, who held it, a two-line recap (the approved one, else the draft marked Draft), the tasks made from it, its promises with their state; View opens the report (or the review when drafts wait) in place, the newest open by default. A "Between meetings" strip sits between each pair of cards and above the newest ("Since the last meeting"): tasks done and added, colleges added and approved list drafts, essay versions saved (per essay, by whom), profile fields changed (names only), messages sent (not billing's), each linking to its place, computed in code with no model. "Summary for a handover or a parent question" opens the same as plain text in a dialog with Copy and "Review before sharing"; nothing is sent. Files: `src/lib/meetingTimeline.ts`, `src/screens/counselor/student/MeetingTimeline.tsx`, `src/components/meeting/TimelineSummary.tsx`, `src/services/timelineReads.ts`; `CollegeApp.addedAt` from `colleges.created_at`. Checks in `scripts/test-meeting-history.ts`. Details and decisions D32–D39: `docs/meetings/PROGRESS.md`.

## Meeting history, promises and the student timeline: phase 5, promises on screen (branch `feat/meeting-history`)

Promises show where counselors look: Today's "Promises due this week" (my own meetings' promises, overdue first, then the next 7 days; Done, Remind, Open meeting; hidden when empty), "Open promises" at the top of the student's Meetings tab (plus Link to task…, Make a task, Unlink, Drop with reason, and "Looks like the task X. Link · Not the same"), each line of "What was agreed" with its promise's state and actions (kept promises from an earlier draft matched by who and words, D10), and the brief's "Last time you agreed" with each promise's state, in BriefCard and prepare_meeting_brief. Remind opens the existing reminder composer (approval, hold, Undo, allowlist); a promise with no task drafts from a stand-in and the message carries no task id. The assistant's list_meeting_agreements says per line how the promise stands, its date, overdue and its linked task; read only, no new proposal. Files: `src/components/meeting/Promises.tsx`, `src/components/today/PromisesDue.tsx`, `src/lib/promiseView.ts`. Checks in `scripts/test-meeting-history.ts` and `scripts/test-assistant.ts`. Details and decisions D26–D31: `docs/meetings/PROGRESS.md`.

## Meeting history, promises and the student timeline: phase 4, the History tab (branch `feat/meeting-history`)

Meetings has a History tab (`?tab=history`): the signed-in counselor's past meetings plus unclaimed ones (Claim), newest first, 5 then More (+20); "Find a student…" narrows it with a line "Last met N days ago · M meetings · K promises open"; columns date and time, student, length, captured, follow-up, promises; a row opens the meeting on the student's Meetings tab (`?meeting=`). Students has a sortable "Days since last meeting" column; the student page header says "Last met N days ago" or "No meetings yet". Logic in `src/lib/meetingHistory.ts`; checks in `scripts/test-meeting-history.ts`. Details and decisions D20–D25: `docs/meetings/PROGRESS.md`.

## Meeting history, promises and the student timeline: phase 2, data (branch `feat/meeting-history`)

Migration `20261215000025_meeting_promises.sql`, **not pushed** (remote and local both ended at …024 on Dec 6): the `meeting_promises` table (members read, nobody writes directly), new unique keys on `tasks` and `meetings`, `claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise`, promises made inside `save_transcript_drafts` (same six arguments, 022's body plus one call) and a backfill from every ready transcript's agreements (decided, undated lines starting with a decision word are made done; everything else open). `promises.csv` in Download my data. Access table, types, isolation sweep, student-account checks and a new PGlite suite `scripts/test-meeting-promises-db.ts` (in `test:notes`). Details and decisions D8–D14: `docs/meetings/PROGRESS.md`.

## Meeting history, promises and the student timeline: phase 1, plan (branch `feat/meeting-history`, from `main` at `9977cca`)

`docs/meetings/PLAN.md` (no code): the `meeting_promises` table and its functions (`claim_meeting`, `set_promise_status`, `link_promise`, `unlink_promise`), promises made inside `save_transcript_drafts` and by a backfill, how a decision is told from a to-do, automatic and suggested links, status computed from the linked task, the History tab, promises on Today, the student tab, the meeting view and the brief, the student timeline with "between meetings" from existing data, export and deletion, risks and questions. Progress for the next agent: `docs/meetings/PROGRESS.md`. Nothing pushed.

## The Plan tab showed every point twice (Dec 6, 2026)

Branch `claude/project-thread-ry8h34`, from `main` at `9977cca`. No migration, no new route action, no new dependency.

- **Cause.** `Save plan` started a build and then left the plan page; leaving re-read the plan, and that read, seeing a page nobody had built yet, started a second build through `plan_refresh`. Both read the essay with no points, both asked the model, and each wrote its own rows, so every point was there twice, sometimes in slightly different words.
- **The page** (`src/screens/counselor/essay/usePlanDoc.tsx`): `Save plan` starts its build before it leaves, and the read on opening does not refresh while a build is on its way or after one was started here.
- **The server** (`server/essays/build.ts`): after the model answers, the build reads the plan and its points again. A build that was for an unread page, and finds another build has read it meanwhile, writes nothing. Otherwise it replaces every assistant line that is there now, not only the ones it saw before asking. Two builds whose answers land within the same few milliseconds can still both write; there is no lock, because that needs a column.
- **Essays already doubled.** No data was changed. The next build of such an essay (`Rebuild`, or `Edit plan` and `Save plan`) is shown each assistant line once (`oncePerSource`: the same words, or the same words of the page) and leaves each once. A line a counselor marked is always kept.
- Checks: `scripts/test-essay-plan-build.ts` has two builds at once, two rebuilds at once, and a doubled essay. **Not verified:** not opened in a browser, not run with the real model or the linked database.

## Automatic drafting's 400: the output schema compiled to too large a grammar (branch `fix/claude-request-hint`)

**Cause, reproduced with real calls** (`scripts/repro-transcript-400.ts`, invented data): every `transcriptDraft` call got 400 `invalid_request_error` "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.", with and without the fallback option. Its output schema had 14 nullable ("string or null") fields against `draftFromMeeting`'s 8; each grows the grammar the API compiles. `meetingAgreements` and `draftFromMeeting` returned 200.

**Fix.** In `shared/contract.ts` (GRAMMAR SIZE) the model now writes "" or [] for "nothing" in six fields: the `at` of tasks, profile changes and things to remember, the task `dueDate`, `recap.summaryEn` and `recap.nextStepsEn`. `transcriptDraftFromModel()` turns them back into null right after parsing (`draftDeps.run` in `server/transcriptDrafts/run.ts`), so everything after it reads the `TranscriptDraft` it read before. The prompt says "" and [] where the schema has them. `eventDate` and `bodyLocal` stay nullable, as in `draftFromMeeting`: 8 against 8. After the change the repro returned 200 for an English and a mixed English and Traditional Chinese transcript, with and without the fallback option.

**So it does not come back.** `scripts/test-transcript-drafts.ts` (in `test:notes`) fails when `transcriptDraft`'s schema has more nullable fields than `draftFromMeeting`'s, naming this incident; it also checks the mapping back to null and that the real call maps before anything reads the draft. `test:ai` has one `transcriptDraft` case (`npm run test:ai -- transcriptDraft`). The 400 hint words gain `grammar` and `too_large`.

**The repro script** is opt-in, never in `test:notes`: it imports `linkedGuard` first, so it stops unless `ALLOW_LINKED_WRITES=1` (it spends on a paid service; it touches no database), refuses without `ANTHROPIC_API_KEY`, and prints only status, error type and the API's message. `--only <label>` runs some of its seven calls.

**Note for this worktree:** a `.env` with `ZOOM_FAKE=1` makes `npm run build` refuse (as meant); build with `ZOOM_FAKE=0` in the shell.

## A rejected model request says which part was rejected (branch `fix/claude-request-hint`)

Production showed every failing transcript drafting call (`transcriptDraft`, `meetingAgreements`) as HTTP 400 `invalid_request_error`, with the message redacted. Read first: both calls go through `runFeature` with the same settings as the features that work (default model, `max_tokens` 16,000, effort medium/low, `zodOutputFormat`); their schemas use no keyword the API refuses and are no larger than `draftFromMeeting`'s (14 and 3 nullable fields, no optional ones). So the schemas and settings do not explain it, and the next failure has to say more. `server/claude.ts` `requestHint()` reads a 400 into the error type, the parameter path the API names (`details.param`, or the path at the start of its message, our own names only, cleaned to a plain token), which words of a fixed list its message holds (schema keywords, `too_complex`/`union`/`optional`, `max_tokens`, `effort`, `thinking`, `model`, `fallbacks`, `surrogate`, `encoding`, `empty`, `too_long`, …) and the API's request id. `toAiError` logs `claude request rejected` with those and the feature (`kind`), and **without the error object**: its message can quote the prompt, and `log.ts`'s scrub missed a quote in curly quotation marks. The fallback try's own 400 is logged the same way at info. New log fields `errorType`, `param`, `hint`, `requestRef` (`server/log.ts`). The counselor now reads the "not working on this server" sentence for a 400 (no status code), as for a missing model. Checks in `scripts/test-failures.ts`. Still to find: where the transcript text is cut with `.slice` (condense, normalize, agreements) a surrogate pair can be split, which the API refuses; the hint will show `surrogate` if that is it.

## New essay from the sidebar's Essays, and why an essay is not a Google Doc (Dec 6, 2026)

Branch `claude/project-thread-ry8h34`, from `main` at `3410caf`. No migration, no new route action, no new dependency, no new setting.

- **`New essay` on `Essays` in the sidebar.** The queue's heading line has an outlined `sm` button (the page still has no filled button). The dialog asks for the student first, then is the same dialog as on a student's Essays tab, with that student's colleges and "Start from". Making the essay is one shared function, `src/screens/counselor/essay/newEssay.ts` (`createEssay`, `startFromAmong`, `newEssayPath`), used by `EssaysTab.tsx` and `EssayQueue.tsx`.
- **A new essay that is not made a Google Doc says why.** Before, the page kept it in Platinum without a word. `Kept` for an essay in Platinum now carries `whyNot` (`off`: `ESSAY_DOCS` is not `on` or Google is not set up on the server; `setup`: the essay workspace's columns are not in the database; `connect`: the caller's own Google Drive is not connected or needs reconnecting), answered by `server/essays/doc.ts`. The essay's page shows the line (`NOT_DOC_LINE` in `shared/essayWorkspace.ts`) once on a new essay, shows Google's own refusal when making the doc fails, and the More menu's `Move to Google Doc` hint gives the same reason.
- **What a Google Doc needs, all three:** `ESSAY_DOCS=on` on the deployment (and a redeploy after setting it), migration `20261215000023_essay_workspace.sql` on the database, and the counselor's Google connected with Drive in Settings. The scope is `drive.file` only, unchanged.
- Checks: typecheck, lint, `test:notes` (the queue and list checks have the new button and the student field), `test:outbox`, build. **Not verified:** not opened in a browser; nothing run against real Google or the linked database.
- `npm ci` refused here ("Missing: @typescript/native… from lock file", npm 10 on Node 22); dependencies were installed with `npm install --no-package-lock` and the lock file is untouched.

## Billing: `main` merged in (Dec 6, 2026)

`origin/main` at `0bc79cd` (meeting transcripts parts 1 and 2, and the essay workspace: 60 commits) was merged into `billing`. Twenty-two files conflicted; both sides' behavior is kept in each. Typecheck, lint, `test:notes`, `test:outbox`, build and `check:bundle` pass on the merged tree. Nothing was pushed to the database.

- **The billing migration has a new number.** `main` holds `20261215000022_transcript_drafts.sql`, so `20261215000022_billing.sql` is now `20261215000024_billing.sql`, after the essay workspace's `…000023`. Its contents are unchanged and it is still NOT pushed. It and main's `…000021` to `…000023` create or replace no object of the same name except a per-table `set_updated_at` trigger, so the order between them does not matter. Entries below written before the merge say `…000022`: read them as `…000024`.
- **What the linked project holds** (read only, `npx supabase migration list --remote` and `supabase gen types`, Dec 6): `…000022` is recorded, and it is the transcripts one (the generated types hold `meeting_transcripts` with its drafting columns and no billing table). `…000021` is not recorded although its tables are there; `…000023` and `…000024` are not there.
- **`src/lib/database.types.ts` is main's file, not a generated one.** `npm run db:types` was run as asked, but what it writes cannot be used yet: the essay workspace's tables are not on the linked project, and main's file is narrower than the generator's in places the code relies on, so the generated file gives 295 type errors (260 in the essay workspace's own files, 35 elsewhere). Run `npm run db:types` again once `…000023` and `…000024` are pushed, and expect the 35 to need main's hand edits carried over.
- **The essay autosave is now waited for at automatic sign-out.** `src/screens/counselor/essay/EssayEditor.tsx` no longer exists; the call named under "For Aaron and the essay branch" is in `src/screens/counselor/essay/EssayWorkspace.tsx`, in the effect that sets the session's timer. It covers an essay kept in Platinum. An essay kept as a Google Doc saves through `src/components/essays/docSync.ts`, whose unsent state is private to it: that save is still not waited for.
- **`src/App.tsx`**: main's routes (the essay queue, the essay workspace, a story's page) sit inside billing's `MemberIdleWatch`, with the `billing` route after `documents`.
- **`src/components/Layout.tsx`**: the sidebar has both Essays and Billing (Hours for a counselor); the phone's More sheet takes every place after the fourth.
- **`docs/student-api.md`**: the essay workspace keeps section 4c; the parent's invoice page is now 4d.
- **`scripts/test-idle.ts`**: its stand-in `document` gained `documentElement.style`, which the essay editor's library reads when `App.tsx` is loaded.
- Kept from both sides, line beside line: `package.json` (`test:notes`), `preview.tsx`, `preview.student.ts`, `server/dispatch.ts`, `src/components/forms.tsx`, `src/components/today/Briefing.tsx`, `src/lib/briefing.ts`, `src/lib/deviceData.ts`, `src/lib/exportData.ts`, `src/services/exportDownload.ts`, `src/types.ts`, `scripts/test-access.ts`, `scripts/test-device-data.ts`, `scripts/test-isolation-offline.ts`, `docs/OVERVIEW.md`, `docs/access.json` (merged by key; `docs/ACCESS.md` written again from it).

After this merge `main` gained the recorder's system audio (`4d597ae`, four commits) and was merged in again: only this file conflicted, and both entries are kept.

## Recorder: the call's audio from a tab or the whole computer (branch `feat/recorder-system-audio`)

"Add the call's audio" now asks `getDisplayMedia` for `{ video: true, audio: true, systemAudio: 'include', windowAudio: 'system', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' }` (always the same; a browser ignores keys it doesn't know), so Chrome and Edge offer tab audio, window audio and entire-screen system audio (the Zoom desktop app plays through the computer, not a tab). The video track's `displaySurface` is read, then the track is stopped and dropped; only the audio is mixed with the microphone as before. Pure, tested pieces in `shared/recorder.ts`: `callAudioOptions`, `callAudioPossible` (the gate: `getDisplayMedia` exists and `systemAudio` or `suppressLocalAudioPlayback` is reported; the user-agent check is gone, so Brave and other Chromium get the Chrome path), `callAudioShared` (no audio track = none; `browser` = tab; `monitor`/`window` = system; else the audio label), `CALL_AUDIO_INDICATOR`, `captureForCallAudio`. The bar (`src/components/meeting/Recorder.tsx`) says "Share the call’s tab, or your entire screen with system audio (needed for the Zoom app).", shows "· Mic + tab audio", "· Mic + computer audio" or "· Mic" with "The call’s audio wasn’t shared: …", and on an online meeting in Safari or Firefox "Use Chrome or Edge to record the call’s audio." **No schema change, no migration:** tab and system both store `capture = 'mic_and_tab'` (label "Microphone and the call’s audio", unchanged); no audio stays `mic`. Checks in `scripts/test-recorder.ts` (options, gate, outcome, no `userAgent` in the engine). OVERVIEW section 5 row; CLICK_THROUGH step 69 rewritten, new steps 111 (Zoom desktop app in Chrome on a Mac, "Entire screen" with system audio; macOS Screen Recording permission) and 112 (Safari/Firefox). Not tried in a real browser yet: system audio capture on macOS needs Chrome's own support and that permission.

## Billing: hours, plans, invoices and automatic sign-out (branch `billing`, from `main` at `29dfc14`)

Six phases in one run. Status is kept current here so another person can carry on.

**Where it stands.** All six phases are done and committed; the pull request `billing` into `main` is open and not merged. The migration is not pushed. What is left is William's, under "For William" below.

**Migration `20261215000022_billing.sql`, written and NOT pushed.** `npx supabase migration list --remote` on Dec 6 showed the remote ending at `20261215000020`; `…000021` is the essay workspace branch's, not on `main`, and this file does not depend on it. It only adds: thirteen tables, their policies and grants, the billing functions, two triggers on `meetings` (who made a meeting; what happens to its hours when it is deleted), restrictive policies on `outbox`, `inbound_messages`, `reminder_skips` and `reminder_edits` (the two new kinds and the `billing:` keys are an owner's), and `create or replace` of `queue_message` and `cancel_message` (the two new kinds; a billing message is an owner's, only on Approve; an invoice's email only from inside `approve_invoice`, with the link's placeholder). Server-only functions: `invoice_page`, `invoice_link_for_send`, `student_hours_left`.

**How it is laid out.**
- `shared/billing.ts`: Part 1 is the contract (Zod shapes); Part 2 is the sums, pure functions used by the browser, the preview backend and the tests. The database functions give the same answers.
- `src/services/billingBackend.ts` (the swappable backend and the database one), `src/services/billing.ts` (the billing store, a Zustand store of its own), `preview.billing.ts` (the in-memory backend, seeded with the approved prototype's firm, dated from today).
- `src/screens/counselor/Billing.tsx` and `src/screens/counselor/billing/` (one file per tab, `parts.tsx`, `LogTime.tsx`, `PlanModals.tsx`); `src/screens/counselor/student/BillingTab.tsx`.
- The parent's page: the action `invoice_page` of `POST /api/student`, `server/invoiceLink.ts`, `src/screens/InvoicePage.tsx`; the link is made in `server/dispatch.ts` as the email is sent. See `docs/billing/README.md`.
- Billing notes (low hours, overdue): `src/lib/billingNotes.ts`, drafted into the reminder queue for an owner. Calendar suggestions: `server/billingCalendar.ts`, `shared/calendarSuggest.ts`, the `billing_suggestions` action of `/api/google`.
- Signing out: `src/services/idle.ts`, `src/services/idleClock.ts`, `src/components/IdleWarning.tsx`, `src/screens/counselor/firm/SigningOut.tsx`.

**Preview.** `preview.html?path=%2Fapp%2Fbilling`; `&account=counselor` for a counselor, `&prices=1` with "Counselors see prices" on, `&empty=1` for a new firm, `&idle=1` for a one-minute idle limit, `&studenthours=1` with "Students see hours left" on, `&invoice=fail` for a send that failed. The parent's page is `preview.html?path=%2Finvoice`.

### Deviations from the approved prototype

Each is one of the five faked things made real, or something the scope's rules require.

1. The prototype's data, written dates, the literal `'u'`, `draftSophia` and its own controls (`ProtoBar`, `stopFor`, `proto:idle`, "See the warning") are not built; everything reads the billing store and the sums.
2. Who a meeting's hours belong to: `meetings` has no counselor column and the meeting save path is not to be changed, so a small table, `meeting_counselors`, is filled by a trigger with the member who made the meeting. A meeting made before the migration, or by the assistant, goes to the firm's earliest owner.
3. A draft invoice has no number: the number is given by the database when it is first approved (the prototype shows numbered drafts). A draft reads "Draft" where a number would be, and an entry on it reads "On a draft".
4. Invoice statuses beyond the prototype's four: Sending (waiting in the outbox), Part paid and Void. The "Sent" chip also lists Sending, Not sent and Part paid; a void invoice is only under "All", and its paper ends "Void" where it read "Due".
5. The prototype's two fixed low-hours levels (3 hours in an entry's line, 4 hours on the Students tab and the student's tab) are the firm's one setting, "Warn when a package has".
6. Log time has a typed length after the five buttons (the scope: "or typed"), a real date input, and at phone width its second row stacks: the prototype's own row is cut off at 390px.
7. Sample data with real dates: an entry the prototype dates Mon, Nov 30 falls in November, so Sophia's "Ready to invoice" row has four entries, not three; and on the first days of a month a retainer has no earlier days in the month to carry the prototype's opening balance.
8. An invoice goes by email only, and is refused until the payer has an email address.
9. "To confirm" lists every entry still waiting, whatever its week: the prototype's list is its one sample week, and a meeting from last Friday still has to be confirmed.
10. States the prototype never reaches have words: "Nothing confirmed yet this week.", billing not set up, billing not read (with "Try again"), loading rows, "No students yet.", "No plans yet.", "No invoices yet.", "None with this status.", and in Log time "Add a student first.".
11. A waiting entry that is someone else's shows its length with no stepper, Confirm or Skip to a counselor (on a student's tab, a "To confirm" dot where the button would be): a counselor confirms only their own.
12. An entry can carry more than one flag (late notes and an overlap, say); each is its own line.
13. Buttons that save show the product's `busy` state while the save is on its way.
14. Log time: "Log" is disabled until there is a student, a service and a length, and for a date after today; the duplicate warning says "that day" when the date is not today.
15. The Hours tab's count leaves out calendar entries while "From calendar" is off, since they are not listed.
16. A send that failed shows "Not sent" and is never a draft again (it may have reached the family): it can be voided or have a payment recorded.
17. `log_time` and `record_payment` take an id made in the browser, so a double press or a retry saves once.
18. A plan and its terms are saved by one database function (`save_student_plan`), so half a plan is never saved; owner saves are refused over a newer row.
19. Meetings older than 14 days before a firm first opens Billing are not turned into hours to confirm.
20. Lists of students are in the product's usual order, by name: the prototype's order is the order of its sample list.
21. The sample firm is the product's own invented caseload with real entries behind every total: payers are those students' parents in the sample (not the prototype's strings), earlier payments of a fixed plan have their invoices, the Time list holds what "Showing since" says it holds, and "to invoice" counts only time not yet on an invoice.
22. "Choose a plan" is an owner's, also when "Counselors see prices" is on: that switch lets a counselor read, never write.
23. A calendar entry's icon is labelled "From your calendar", not "From a meeting".
24. An invoice row wraps at phone width (`flex-wrap`, a basis on the name): the prototype's fixed columns are cut off at 390px.
25. "Approve and send" shows the product's own countdown with Undo ("Sending in 10s"), the one every approved message gets, not a toast naming the number and payer.
26. "Record payment" opens a short form (amount, date, how it was paid) and an invoice can be part paid; the prototype marks the whole invoice paid on one press.
27. An approved invoice has "Turn off link" (the scope: the link can be revoked); Void, Delete draft and Turn off link ask first; a draft's Edit opens its lines and due date in the window.
28. The parent's page has Print, and words for loading, a link that opens nothing and a failed read; it is not kept across a reload, since the secret is never stored in the browser.
29. Calendar suggestions keep no event title: the entry reads "From your Google Calendar". The prototype shows the title; a title is the counselor's own and other members read time entries.
30. The parent's page also carries the payer's name, the invoice's number and dates, and the hours used since the plan began: the paper and the "used since" line of the approved design need them. The student is named by first name only.
31. The parent's link is made when the email is sent, by the dispatcher, as a student link is; the stored message holds a placeholder, never the secret.
32. The parent's page lists up to 20 recent entries (the prototype's four are its sample; with none, no "Recent time" heading), says "this month" for a retainer, is titled "…’s invoice" when it shows no hours (an hourly plan has recent time and no hours-left figure), and reads "over 20.0 h" past a package's end.
33. A student with no plan still has the "Time" section under the "no plan yet" line: their hours are tracked and have to be seen somewhere.
34. The idle warning sits in the browser's top layer (inside an open window when there is one), so a window that is open cannot hide it; it has a second sentence for the longest-session limit ("Signed in for 12 hours.") and a line for screen readers that speaks every ten seconds.
35. The invoice number on the paper does not wrap (it broke as "INV-" / "0037" at phone width).
36. An hourly plan with no rate of its own shows no rate on the Students tab and "By rate" as its Price on the student's tab: the prototype prints "$0/h", and the rate that applies depends on the service and the counselor.
37. Windows and words the prototype has no source for, built from the scope: the "Ready to invoice" lines of plans that are not hourly ("· paid up front", "· due Dec 15", "· 1.5 h past the package"), "Length" in Log a meeting, "—" for a plan with no payer, the notes under a plan in Setup for plans the sample does not have ("Hours tracked, not billed" and two more), "Add a plan" / "Edit plan" (with Archive), "Add a service", "Choose a plan" / "Change plan" / "Renew package", and the flags for an overlap and for a meeting changed after its hours were confirmed.
38. A counselor who may not read prices sees "Invoiced" on an entry, not "On INV-0012": an invoice's number is the owner's.
39. An invoice or a billing note writes no line in Activity, which every member reads. The invoice's own status says where it is.
40. The parent's link stops working 90 days after it is sent, as a student link expires; the owner's window then reads "The family’s link is off."
41. A part-paid invoice's paper reads Total, Paid and Due; the prototype has only paid or not.
42. A counselor on a low package reads "Running low." alone, and an owner reads the sentence about the renewal note only while that note waits in the Inbox, as with the overdue line's "A reminder is drafted in your Inbox": the prototype prints them always, and they are not always true.
43. A plan whose name is its kind reads "Hourly", not "Hourly · Hourly", as Setup's rows already do.
44. At phone width the numerals' labels go under their figures and rows that would cut a name wrap; the prototype's own rows are cut off at 390px. A numeral's figure never breaks inside itself, at any width.
45. On a student's tab an invoice row is a link only for an owner: a counselor has no Invoices tab for it to open.
46. A plan that replaces another, or whose kind is changed, counts and bills hours only from the day of the change (`kind_since`): the hours before it stay with the plan that was in force, so a package changed to Hourly does not bill its hours again.
47. A failed send that has a payment on it reads Part paid or Paid, not "Not sent"; with no payment it is never Overdue, since it may not have reached the family.
48. A draft with a total of $0 is not saved or approved, and "Confirm all" leaves out an entry whose meeting was moved to a day that has not come.

### Fidelity, Phase 2: the Billing header, Hours, entry rows and Log time

The fresh reviewer's tables, unedited, from the first round; screenshots in `docs/billing/fidelity/` (`hours-owner`, `hours-counselor`, `hours-owner-390`). "Expected" in a table means one of the faked things made real.

#### 1. Billing page header and tabs (`src/screens/counselor/Billing.tsx`)

| Element (appendix) | Present | Place | Words | Component and classes | Note |
|---|---|---|---|---|---|
| `usePageTitle(owner ? 'Billing' : 'Hours')` | yes | same | same | same | Ran: "Billing · Platinum" / "Hours · Platinum" |
| `PageHeader title rule below actions` | yes | same | "Billing" / "Hours" same | same props, same order | |
| `Tabs tabs={tabs} label="Billing"` | yes | same | owner "Hours, Invoices, Students, Setup"; counselor "My hours, Students": same | same | |
| Hours tab count `mine` | yes | same | n/a | same | Build also leaves out calendar entries when `fromCalendar` is off (line 33); appendix counts every `to_confirm` of `'u'`. Ran: 5, then 4 after one Confirm, then no count at 0 |
| Invoices tab count (drafts) | yes | same | n/a | same | Ran: 1 |
| `Button variant="primary"` + `<Clock {...ICON} />` + "Log time" | yes | same | same | same | 1440: right of the title. 390: on its own line under the title |
| `<div className="mt-6 pb-16">` | yes | same | n/a | same | |
| `TabPanel tab label` with the four tab bodies | yes | same | n/a | same conditions, same order | Build wraps it in three states the appendix does not have (lines 61-71) |
| `{logging && <LogTime onClose />}` | yes | same | n/a | same | |
| `ROW`, `ICON`, `useOwner` | yes | moved to `billing/parts.tsx` | n/a | strings identical | |
| `useAmounts` | yes | moved to `src/services/billing.ts:81` | n/a | reads `overview.amounts` instead of `owner \|\| settings.counselorsSeeAmounts` | Expected (real data) |
| `Who` | yes | `parts.tsx:27` | same | `flex min-w-0 items-center gap-3`, `Portrait size={28}`, `min-w-0`, `text-row block truncate hover:underline`, `text-caption truncate text-muted`: all identical | Takes `studentId` instead of `first`. Unknown student: build shows an empty name, appendix falls back to the first name |

#### 2. Hours tab (`billing/HoursTab.tsx`)

| Element (appendix) | Present | Place | Words | Component and classes | Note |
|---|---|---|---|---|---|
| `<div className="flex flex-col gap-12">` | yes | same | n/a | same | |
| Numeral grid `grid grid-cols-2 border-y border-line sm:grid-cols-4` | yes | same | n/a | same | |
| Numeral 1 "This week" | yes | same | same | `Numeral` identical (`flex min-h-16 min-w-0 items-baseline gap-2 py-4`, `text-numeral`, `text-label text-muted`, `text-caption text-bad`) | Ran: "6.5 h", as the appendix data gives. Appendix value follows a stepped length at once; build's does not move until Confirm |
| Numeral 2 "Confirmed, billable" | yes | same | same | same | Ran: "2.5 h". At 390 the value breaks onto two lines ("2.5" / "h") |
| Numeral 3 "To confirm", `tone` muted at 0 | yes | same | same | same | Ran: 5, later "0" muted |
| Numeral 4 "Unbilled" (amounts) / "Not billed" | yes | same | same | same | Owner "$138.75 Unbilled"; counselor "0.5 h Not billed" |
| `Section title="To confirm" count sub action` | yes | same | title same; sub "Made when each meeting ended. Nothing counts against a family until you confirm it." same | same | Build lists every `to_confirm` entry whatever its date (line 26); appendix only this week's |
| action wrapper `flex items-center gap-4` | yes | same | n/a | same | |
| `FilterChips label="Whose hours"`, "Mine" / "Everyone", owner only | yes | same, left of Confirm all | same | same | Counselor: absent, as in the appendix |
| `Button variant="primary"` + `<Check {...ICON} />` + "Confirm all {n}" | yes | same | same ("Confirm all 5") | same, plus `busy={busy.has('all')}` | Toast ran "3 confirmed · 1.75 h": same format |
| `<ul>` of `EntryRow`, `showWho={whose === 'all'}` | yes | same | n/a | same | Order within one day differs, see Not a match |
| Empty line `<p className="text-lede text-muted">All confirmed. The week is up to date.</p>` | yes | same | same | same | |
| `Section title="This week" count={done.length}` + `<ul>` | yes | same | same | same | Build adds `<p className="text-body text-muted">Nothing confirmed yet this week.</p>` when the list is empty; appendix renders an empty `<ul>` |
| Mine / Everyone switch | yes | n/a | n/a | n/a | Ran: Everyone adds Ethan Nguyen (waiting), Daniel Kim and Chloe Wang (done, with "Past the 10 hours in the package by 30 min." and "0.5 h over the package" in red). The counselor's first name is blank in every row |

#### 3. Entry row, waiting (`EntryRow`, `Stepper`, `Source`)

| Element (appendix) | Present | Place | Words | Component and classes | Note |
|---|---|---|---|---|---|
| `<li className={cx(ROW, 'flex-wrap')}>` | yes | same | n/a | same | |
| Day `text-caption nums w-[84px] shrink-0 text-muted` | yes | 1st | "Sat, Dec 5" same form | same | Real date: expected |
| `<div className="min-w-0 flex-1 basis-[220px]">` + `Who` | yes | 2nd | n/a | same | |
| Sub: service, then ` · {first name}` when Everyone, then ` · `, then `Source` | yes | same | Mine: "Meeting · Weekly check-in: ED2 decision and essay triage" same. Everyone: build "Meeting ·  · UC application walk-through"; appendix "Meeting · Sarah · UC application walk-through" | same expression | Name is blank in the preview |
| `Source`: `CalendarDays size={14} strokeWidth={1.75} aria-hidden className="mr-1 inline-block align-[-2px] text-faint"` unless manual | yes | same | same | identical | |
| Flag `<p className="text-caption ml-10 mt-1 text-warn">` | yes | same | "Booked for 30 min. Notes were logged 45 min after the start." same | same classes | Build renders one line per flag (a list); appendix has one `e.flag` |
| Effect `text-caption nums w-[168px] shrink-0 text-right` + tone | yes | 3rd | "2.5 h left after", "Tracked, not billed", "$138.75 at $185/h", "$60 at $120/h" same. Jason: build "3.5 h left this month after"; appendix data gives "2.0 h left this month after" | same; tone via `tone(what)`, same three classes | |
| `Stepper` wrapper `flex shrink-0 items-center rounded-control bg-surface-2` | yes | 4th | n/a | same | |
| Less button `aria-label="Less time"`, `flex h-10 w-8 items-center justify-center text-muted hover:text-heading`, `Minus size={14} strokeWidth={1.75}` | yes | same | same | same | |
| Length `nums text-label w-[72px] text-center text-heading` | yes | same | "45 min" same | same | Ran: 45 min, 1 h, 1 h 15 min, then down to 30 min; effect line follows ("2.25 h left after", "2.0", "2.75") |
| More button `aria-label="More time"`, same classes, `Plus` | yes | same | same | same | |
| `<Button>Confirm</Button>` (default variant) | yes | 5th | same | same variant, plus `busy` | No toast on Confirm, as in the appendix; the flag line is gone once confirmed, as in the appendix |
| `<Button variant="text">Skip</Button>` | yes | 6th | same | same variant, plus `busy` | Toast "Not counted. The meeting is unchanged." same words; build shows it after the write lands, appendix at once |
| (not in appendix) waiting row that cannot be acted on | added | n/a | n/a | only `nums text-label w-[72px] shrink-0 text-right text-heading`, no stepper, buttons or status (lines 102-103) | Not reached in the preview |

Layout observed:
- 1440: one line, columns at x = 288, 388, 853, 1037, 1189, 1291; nothing overlaps or is cut.
- 390: three lines — day and student; effect (right-aligned inside its 168px box) and stepper; Confirm and Skip. The sub line truncates with an ellipsis ("Meeting · Weekly check-in: E…"). No sideways scroll, nothing off screen.

#### 4. Entry row, done

| Element (appendix) | Present | Place | Words | Component and classes | Note |
|---|---|---|---|---|---|
| Day, `Who` + sub, flag, effect | yes | same | same; no " after" ("5.25 h left", "3.25 h left", "Not billed") | same as waiting | |
| Length `nums text-label w-[72px] shrink-0 text-right text-heading` | yes | 4th | "45 min", "1 h" same | same | |
| Status wrapper `flex w-[104px] shrink-0 justify-end` | yes | 5th | n/a | same | |
| `<StateDot tone="good">Confirmed</StateDot>` | yes | same | same | same | |
| `<StateDot tone="neutral">On {e.invoice}</StateDot>` | yes | same | "On INV-…" same; build adds "On a draft" when there is no number | same tone | No invoiced row is in this week's sample, so not seen running |

Layout observed:
- 1440: one line, columns at 288, 388, 952, 1136, 1224.
- 390: three lines — day and student; effect and length; "Confirmed" alone at the left.

#### 5. Log time dialog (`billing/LogTime.tsx`)

| Element (appendix) | Present | Place | Words | Component and classes | Note |
|---|---|---|---|---|---|
| `Modal title="Log time" typed={Boolean(note)} onClose` | yes | same | same | same | Build has four extra forms of the dialog before the form (lines 90-110) |
| `<div className="flex flex-col gap-4">` | yes | same | n/a | same | |
| Row 1 `grid grid-cols-2 gap-4` | yes | same | n/a | same | |
| `Field label="Student"` + `select className={inputClass}` | yes | same | same; options "First Last" | same | Starts on the first student (Kevin Zhang on screen); appendix starts on `'Kevin'`. Expected |
| `Field label="What for"` + `select className={inputClass}` | yes | same | same; Meeting, Essay review, College list research, Application review, Family call or email, Admin; starts on "Essay review" | same | Build leaves out archived services |
| Row 2 `grid grid-cols-2 gap-4` | yes | same | n/a | build `grid grid-cols-1 gap-4 sm:grid-cols-2` | At 390 Date and How long are stacked full width; the appendix keeps them side by side |
| `Field label="Date"` + `<input className={inputClass} defaultValue="Dec 6, 2026" />` | yes | same | label same; value shows "2026/12/06" with the browser's date picker; appendix shows "Dec 6, 2026" | build `<input type="date" className={inputClass} value max>` | Real date: expected; the shown format differs |
| `Field label="How long"` wrapper `flex items-center gap-2` | yes | same | same | build `flex flex-wrap items-center gap-2` | |
| Five buttons 15, 30, 45, 1 h, 1.5 h; `aria-pressed`; `text-label control nums flex-1 rounded-control` + `bg-primary font-semibold text-on-primary` / `bg-surface-2 text-heading` | yes | same order | same | build adds `whitespace-nowrap`; pressed only when nothing is typed | 1440: buttons are 20, 20, 20, 21 and 34px wide with the text edge to edge (appendix: five sharing 228px, about 39px each). 390: 40px each |
| (scope) typed length | added | after the five buttons | placeholder "min", `aria-label="Minutes"` | `cx(inputBase, 'nums w-[72px]')`, `type="number"` | Expected. Typing 50 clears the pressed button, button reads "Log 50 min". Typing 3 makes the button read "Log", disabled |
| `Field label="Note" hint` + `input className={inputClass}` placeholder "Third draft of the personal statement" | yes | same | hint "Kept inside the firm. A family sees the date, “Essay review” and the time." same | same | |
| Plan line `text-caption` + tone | yes | same | "20-hour senior package · 2.0 h left after": same form | same | |
| `<Note tone="warn">` twin warning | yes | same | "You already logged 50 min of essay review for Kevin today. Save this one only if it is a second sitting." same | same | Appeared on the second entry for the same student, service and day; saving still worked. Build says "that day" in place of "today" when the date is not today (line 72) |
| `ModalFooter`, `<Button>Cancel</Button>` | yes | same | same | same | |
| `<Button variant="primary">Log {clock(minutes)}</Button>` | yes | same | "Log 45 min", "Log 1 h 30 min" same; "Log" when the typed length is not valid | same variant, plus `busy` and `disabled={!ready}` | Toasts "Logged 50 min for Kevin." and "Logged 20 min for Kevin.": same words |
| New entry lands confirmed at the top of "This week" | yes | same | "Sun, Dec 6 · Essay review · Second pass · 50 min · Confirmed"; with no note the sub reads "Essay review · Essay review", as in the appendix | n/a | |

Dialog layout: nothing is cut off or off screen at either width; the footer buttons sit right.

#### Not a match

1. **Everyone view, counselor's first name is blank.** `HoursTab.tsx:81` (with `parts.tsx:21`). The screen reads "Meeting ·  · UC application walk-through" with two dots and nothing between. Appendix: "Meeting · Sarah · UC application walk-through", "Meeting · Dana · UC final check", "Meeting · Priya · First meeting". In the preview `firm.members` is not set (`src/data/seed.ts:1135`), so `memberName` returns `''` and the separator is still printed.
2. **Order of rows that share a day.** `HoursTab.tsx:13` (`newestFirst`).
   - Wed, Dec 2: appendix has Jason Wu "Meeting · Monthly check-in" above Sophia Martinez "Family call or email"; build has Sophia above Jason.
   - Tue, Dec 1: appendix has Kevin Zhang "Essay review · Personal statement, third draft" above Aarav Patel "Meeting · Activities list"; build has Aarav above Kevin.
3. **Jason Wu's effect line.** Build: "3.5 h left this month after" (then "3.5 h left this month"). Appendix data (`usedMin: 90`, 240 included, 30 min entry) gives "2.0 h left this month after". The sample is `preview.billing.ts:179`.
4. **"This week" numeral while stepping.** `HoursTab.tsx:126, 134-136, 149, 159`. Build keeps a stepped length on the row until Confirm, so the numeral stays at 6.5 h. Appendix writes each step (`setMinutes`) and the numeral moves with it.
5. **"To confirm" list scope.** `HoursTab.tsx:26`. Build lists and counts every unconfirmed entry of any date. Appendix: only entries with `week === 'this'`.
6. **Empty "This week" section.** `HoursTab.tsx:204-212`. Build shows `<p className="text-body text-muted">Nothing confirmed yet this week.</p>`. Appendix has no such words: an empty `<ul>`.
7. **Waiting row with no controls.** `HoursTab.tsx:102-103`. A third form of the row (length only, no stepper, Confirm, Skip or status). Appendix has two forms only.
8. **"On a draft".** `HoursTab.tsx:109`. Appendix has only `On {e.invoice}`.
9. **Several flag lines.** `HoursTab.tsx:85-89`. Build maps a list of flags, one `<p>` each. Appendix: one `{e.flag && <p …>}`.
10. **`busy` on buttons.** `HoursTab.tsx:95, 98, 173` and `LogTime.tsx:221`. Appendix buttons have no `busy` prop.
11. **Log time, second row grid.** `LogTime.tsx:174`. Build `grid grid-cols-1 gap-4 sm:grid-cols-2`; appendix `grid grid-cols-2 gap-4`. At 390 Date and How long are stacked instead of side by side.
12. **Log time, "How long" wrapper.** `LogTime.tsx:179`. Build `flex flex-wrap items-center gap-2`; appendix `flex items-center gap-2`.
13. **Log time, length buttons.**
    - `LogTime.tsx:189`: class adds `whitespace-nowrap`; appendix `text-label control nums flex-1 rounded-control`.
    - `LogTime.tsx:195-209`: at 1440 the five buttons are 20 to 34px wide beside the 72px typed input; appendix shares the 228px column among five (about 39px each).
14. **Log time, Date field display.** `LogTime.tsx:176`. Build is a native date input showing "2026/12/06"; appendix is a text input showing "Dec 6, 2026".
15. **Log time, primary button.** `LogTime.tsx:221-223`. Build adds `disabled={!ready}` and the bare label "Log"; appendix is always `Log {clock(minutes)}` and never disabled.
16. **Log time, warning wording.** `LogTime.tsx:72`. Build adds "that day"; appendix always says "today".
17. **Log time, extra dialog states.** `LogTime.tsx:90-110`. "Add a student first.", "Billing is not set up yet.", "Couldn’t read billing. Try again.", and a `SkeletonRows rows={3} portrait={false}` dialog, each with only Cancel. None is in the appendix.
18. **Billing page, extra states.** `Billing.tsx:61-71`. `Empty title="Billing is not set up yet"`, `Empty title="Couldn’t read billing."` with `<Button>Try again</Button>`, and `SkeletonRows`. Appendix renders `TabPanel` directly.
19. **Hours tab count.** `Billing.tsx:33`. Build leaves out calendar entries when "from calendar" is off; appendix counts every unconfirmed entry of the signed-in counselor.
20. **`Who` with an unknown student.** `parts.tsx:29`. Build shows an empty name; appendix shows the first name passed in.
21. **390px, numeral value wraps.** `parts.tsx:45-46`, classes identical to the appendix. "2.5 h" beside "Confirmed, billable" breaks into "2.5" over "h".

#### What was done about each row that was not a match

| # | Outcome |
| --- | --- |
| 1 | Fixed: an unknown name prints no separator, and the preview firm carries its members' names. |
| 2 | Fixed: the sample's start times put same-day rows in the prototype's order. |
| 3 | Deviation 7 (real dates: the first days of a month have no earlier days to carry the prototype's balance). |
| 4 | Fixed: the numeral, the row's effect line and flags follow each step; nothing is saved until Confirm. |
| 5 | Deviation 9. |
| 6, 17, 18, 20 | Deviation 10 (empty, loading and failed states the prototype never reaches). |
| 7 | Deviation 11. |
| 8 | Deviation 3. |
| 9 | Deviation 12. |
| 10 | Deviation 13. |
| 11, 14 | Deviation 6. |
| 12, 13 | Fixed: the five buttons are the prototype's, sharing the column (39px each at 1440px); the typed length sits on its own line under them. |
| 15, 16 | Deviation 14. |
| 19 | Deviation 15. |

### Fidelity, Phase 3: the Students tab, Setup and its modals, a student's Billing tab

The fresh reviewer's tables, unedited, from the first round; screenshots in `docs/billing/fidelity/`. Appendix line numbers are lines of the build brief.

#### 1. Billing → Students tab (appendix 943–1008; build `src/screens/counselor/billing/StudentsTab.tsx`)

| Element | Present or missing | Same place or moved | Same words or changed | Same component and width classes or different | Verdict |
| --- | --- | --- | --- | --- | --- |
| Wrapper `flex flex-col gap-12` | Present | Same | n/a | Same | Match |
| Section "Plans", count | Present | Same | Same ("Plans" 9) | Same (`Section`) | Match |
| Section sub for non-money reader "Hours only. Your firm’s owner sees prices and invoices." | Present (counselor); absent for owner and `prices=1` | Same | Same | Same | Match |
| Order of the plan rows | Present | **Moved**: build is alphabetical (Aarav, Chloe, Daniel, Emily, Ethan, Grace, Jason, Kevin, Sophia); appendix is `PLANS` order (Kevin, Emily, Sophia, Jason, Aarav, Daniel, Chloe, Grace, Ethan) | n/a | n/a | Not a match |
| Row `li` `ROW + flex-wrap` | Present | Same | n/a | Same (`flex min-h-16 items-center gap-4 border-b border-line py-3 flex-wrap`) | Match |
| Name cell `min-w-0 flex-1 basis-[240px]` with `Who` (Portrait 28, link to `?tab=billing`) | Present | Same | Same | Same | Match |
| Sub line: plan name, and ` · $185/h` for hourly when money may be read | Present | Same | Same ("Hourly · $185/h" owner; "Hourly" counselor) | Same | Match |
| Hours cell `w-[220px] shrink-0` | Present | Same | n/a | Same (measured 220px) | Match |
| Caption "N h left of N h" / "N h over of N h" / " this month" (`text-caption nums mb-1`) | Present | Same | Same wording | Same classes | Match |
| Caption colour: bad when over, warn when a package is low, else muted | Present | Same | n/a | **Different rule**: Kevin "3.25 h left of 20.0 h" is `text-muted` in the build; appendix rule (`left <= 240`) makes it `text-warn` | Not a match |
| `ProgressBar label="Hours used"` under the caption | Present | Same | Same | Same (220px) | Match |
| Value: Kevin "3.25 h left of 20.0 h" | Present | Same | Same | Same | Match |
| Value: Aarav "5.25 h left of 10.0 h" | Present | Same | Same | Same | Match |
| Value: Chloe "0.5 h over of 10.0 h" (`text-bad`) | Present | Same | Same | Same | Match |
| Value: Jason, retainer | Present | Same | **Changed**: build "4.0 h left of 4.0 h this month" (bar 0%); appendix data gives "2.5 h left of 4.0 h this month" | Same | Not a match |
| Caption without a cap, fixed: "N h tracked, not billed" (`text-caption nums text-muted`) | Present | Same | Wording same; **value changed** for Emily: build "32.0 h tracked, not billed", appendix gives "31.5 h tracked, not billed" (Grace "41.0 h" same) | Same | Not a match |
| Caption without a cap, hourly: "N h to invoice" | Present | Same | Wording same; **value changed** for Daniel: build "1.0 h to invoice", appendix gives "3.5 h to invoice" (Sophia "4.25 h", Ethan "0.0 h" same) | Same | Not a match |
| Right cell `text-caption nums w-[170px] shrink-0 text-right`, `text-bad` when late, only when money may be read | Present (owner, `prices=1`); absent (counselor) | Same | n/a | Same (170px) | Match |
| Right words "$400 overdue" (Daniel), "$600 due Dec 15" (Jason), "$3,000 due Dec 15" (Emily), "Nothing owing" (others) | Present | Same | Same | Same | Match |
| Section "No plan yet", count, sub "Their hours are tracked and bill to nobody until a plan is chosen." | Present | Same | Same | Same | Match |
| No-plan row `ROW`, `min-w-0 flex-1`, `Who` with no sub | Present | Same | Same (Mia Lin) | Same | Match |
| `Button` "Choose a plan" on a no-plan row | Present for owner; **missing for a counselor with `prices=1`** (appendix shows it whenever `amounts`) | Same | Same | Same (default `Button`) | Not a match |

#### 2. Billing → Setup tab (appendix 1010–1147; build `src/screens/counselor/billing/SetupTab.tsx`)

| Element | Present or missing | Same place or moved | Same words or changed | Same component and width classes or different | Verdict |
| --- | --- | --- | --- | --- | --- |
| `Columns sideWidth={380}` | Present | Same | n/a | Same (measured 595 / 1 / 380) | Match |
| Main and side wrappers `flex flex-col gap-12` | Present | Same | n/a | Same | Match |
| Section "Plans you sell", count 5 | Present | Same | Same | Same | Match |
| Sub "Each student gets one. Adjust it for one family on the student’s page." | Present | Same | Same | Same | Match |
| Action `Button variant="text"` "Add a plan" | Present | Same | Same | Same | Match |
| Template row `li` `ROW` | Present | Same | n/a | Same | Match |
| Name `text-row` + kind label `text-caption ml-2 text-muted` when it differs from the name | Present | Same | Same ("Prepaid hours", "Fixed package"; none on "Hourly", "Monthly retainer") | Same | Match |
| Note `text-caption text-muted`, 5 rows | Present | Same | Same, all five ("Confirmed hours, invoiced on the 1st"; "Paid up front · extra hours at the hourly rate" ×2; "At signing, Dec 15, Mar 1 · hours tracked, not billed"; "Billed on the 1st · 4 hours a month, unused hours do not carry over") | Same | Match |
| Students count `text-caption w-[88px] shrink-0 text-muted` | Present | Same | Same (3 students, 2 students, 1 student, 2 students, 1 student) | Same (88px) | Match |
| Price `text-row nums w-[96px] shrink-0 text-right`, "By rate", "/mo" | Present | Same | Same ("By rate", "$1,950", "$3,800", "$9,500", "$600/mo") | Same (96px) | Match |
| `Button variant="text"` "Edit" | Present | Same | Same | Same | Match |
| Section "Hourly rates" + sub "Which rate applies: the service’s if it has one, then the student’s plan, then the counselor’s. Each entry keeps the rate it was confirmed at." | Present | Same | Same | Same | Match |
| Grid `grid gap-x-8 gap-y-8 @[620px]:grid-cols-2` | Present | Same | n/a | Same (one column of 281.5px ×2 at 1440) | Match |
| "By counselor" `text-caption mb-1 text-muted` | Present | Same | Same | Same | Match |
| Counselor row `flex min-h-12 items-center gap-3 border-b border-line py-1`, Portrait 24, name `text-body min-w-0 flex-1 truncate` | Present | Same | Same (Sarah Lindqvist, Marcus Oyelaran, Dana Whitlock, Priya Raman) | Same | Match |
| Rate box: `span.relative`, `$` `text-caption pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted`, input `inputBase nums w-[92px] pl-6 text-right`, aria-label "<name>, hourly rate" | Present | Same | Same (220, 220, 160, 140) | Same (92px) | Match |
| "By service" label | Present | Same | Same | Same | Match |
| Service rows (Meeting, Essay review, College list research, Application review, Family call or email, Admin) | Present | Same | Same | Same | Match |
| Service rate box, placeholder "—", value 120 on Family call or email | Present | Same | Same | Same (92px) | Match |
| "Never billed" `text-caption text-muted` on Admin | Present | Same | Same | Same | Match |
| `Button variant="text" className="mt-1"` "Add a service" | Present | Same | Same | Same | Match |
| Section "Capturing hours" | Present | Same | Same | Same | Match |
| `CheckRow` "Meetings become hours" + hint "When a meeting in Platinum ends, its time waits for the counselor to confirm." | Present (on) | Same | Same | Same | Match |
| `CheckRow` "Suggest from Google Calendar" + hint "Events on a counselor’s Google Calendar that name a student or parent are suggested, never added." | Present (on) | Same | Same | Same | Match |
| `Field` "Round time to" `mt-4`, select `inputBase w-full`: The minute / 5 minutes / 15 minutes | Present (15 minutes) | Same | Same | Same (380px) | Match |
| `Field` "Warn when a package has": 2 hours left / 3 hours left / 20% left | Present (3 hours left) | Same | Same | Same | Match |
| `Field` "When a package runs out": Bill extra hours at the hourly rate / Track them and bill nothing until renewed | Present (Bill…) | Same | Same | Same | Match |
| Section "Invoices" | Present | Same | Same | Same | Match |
| `Field` "Payment is due": On receipt / 14 days after the invoice / 30 days after the invoice | Present (14 days) | Same | Same | Same | Match |
| `Field` "How to pay", hint "Printed at the foot of every invoice.", `textarea` `inputClass py-2 leading-6` rows 2 | Present | Same | Same; value "Pay by Zelle to billing@alderandvine.example, or by check to Alder & Vine College Counseling." | Same (380px) | Match |
| Section "Who sees what" + sub "Owners see everything. Notes on an entry never leave the firm." | Present | Same | Same | Same | Match |
| `CheckRow` "Counselors see prices" + hint "Off: counselors see hours and hours left, never rates, prices or invoices." | Present (off) | Same | Same | Same | Match |
| `CheckRow` "Parents see the hours behind an invoice" + hint "Each invoice lists the date, the service and the time of every entry." | Present (on) | Same | Same | Same | Match |
| `CheckRow` "Students see hours left" + hint "Off: a student’s page says nothing about hours or money." | Present (off) | Same | Same | Same | Match |

Seen working: toggling "Counselors see prices" stays on; typing 150 in "Meeting, hourly rate" and leaving the box keeps 150; typing "abc" in a rate box goes back to empty with no toast; "Add a service" → Save adds a row "Test prep" with a rate box; Archive in "Edit plan" drops the count to 4.

#### 3. Modals (template, service, choose / change / renew plan) — build `src/screens/counselor/billing/PlanModals.tsx`

The appendix has no source for any modal: its "Add a plan" (1022), "Edit" (1040), "Add a service" (1080–1082), "Choose a plan" (1000, 1178–1180), "Change" (1268) and "Renew package" (1219) buttons have no handler. The only statement is prompt line 115: "open a `Modal` with the fields of that row and nothing else." So there is nothing to match element by element; the table records what each opener does and what the modal holds.

| Element | Present or missing | Same place or moved | Same words or changed | Same component and width classes or different | Verdict |
| --- | --- | --- | --- | --- | --- |
| Opener "Add a plan" | Present | Same | Same | Same (`Button variant="text"`) | Match |
| Opener "Edit" | Present | Same | Same | Same | Match |
| Opener "Add a service" | Present | Same | Same | Same | Match |
| Opener "Choose a plan" (Students tab, student tab) | Present (owner) | Same | Same | Same | Match (but see the role difference in section 1) |
| Opener "Change" | Present (owner) | Same | Same | Same (`Button variant="text"`) | Match |
| Opener "Renew package" | Present when the build counts the package low | Same | Same | Same | Match (but see the low rule in section 4) |
| Each opens the shared `Modal` (520px, `max-w-[520px]`) with `ModalFooter` | Present | n/a | n/a | Shared component | No appendix source |

What each modal holds, as seen:

- **"Add a plan" / "Edit plan"** (`TemplateModal`, PlanModals.tsx:299–356): "Name" and "Kind" side by side (228px each; Kind options Hourly / Prepaid hours / Fixed package / Monthly retainer; Kind disabled when editing). Then by kind — Hourly: "Hourly rate" (`$`, placeholder "—", 472px). Prepaid hours: "Hours", "Price", "Rate for extra hours" (228px each). Fixed package: "Price" (472px), label "Payments", one row per payment with a "when" select ("At signing" or Jan…Dec, plus a day select `w-[72px]` when a month is chosen), an amount box `w-[120px]`, an X button (aria "Remove payment N"), then `Button variant="text"` "Add a payment" with a plus icon; footer note "Payments add up to $10,500 of $9,500." while the sum differs. Monthly retainer: "Price a month", "Hours a month". Footer: "Archive" (text button at the left, edit only), "Cancel", "Save" (primary; disabled until name and terms are valid).
  - Fields here that are not on the template's row in the appendix (row = name, kind label, note, students, price): "Hourly rate" on an hourly plan, "Rate for extra hours", "Archive".
- **"Add a service"** (`ServiceModal`, PlanModals.tsx:360–383): "Name" (472px), `CheckRow` "Billable" with hint "Off: time is tracked and never billed.", "Cancel", "Save". The service row in the appendix shows a rate; this modal has no rate field.
- **"Choose a plan" / "Change plan" / "Renew package"** (`ChoosePlan`, PlanModals.tsx:388–512): "Plan" select (472px; Hourly / 10-hour package / 20-hour senior package / Junior and senior comprehensive / Monthly retainer), "Bills to" select and "Starts" date side by side (228px each), then the kind's fields as above, with real dates for a fixed plan's payments (seen 2026-12-06, 2026-12-15, 2027-03-01 with 3500 / 3000 / 3000) and an extra "Expires" date for a package. "Cancel", "Save". Renew starts today (2026-12-06) from the template; Change starts from the plan (2026-08-18 for Kevin).
  - "Bills to" options read "Lin Mei-ling (Mother)", "David Lin (Father)", "Zhang Wei (Father)", "Liu Min (Mother)"; the Plan facts on the student's tab read "Zhang Wei (Dad)", and the appendix's payer strings read "(Dad)" / "(Mom)" (249–256).
  - Choosing "Hourly" shows an empty "Hourly rate" box, while the seeded hourly plans show "$185 an hour".
  - Other words in this file with no appendix source: "Billing is not set up yet.", "Couldn’t read billing. Try again.", "Add a plan under Setup first.", "Add a parent to bill first.", "Couldn’t save. Try again."

#### 4. A student's Billing tab (appendix 1150–1324; build `src/screens/counselor/student/BillingTab.tsx`)

The tab sits between "Parent reports" and "Profile" on the student page.

| Element | Present or missing | Same place or moved | Same words or changed | Same component and width classes or different | Verdict |
| --- | --- | --- | --- | --- | --- |
| No plan: `Section title="Billing"` | Present (Mia) | Same | Same | Same | Match |
| No plan: "{first} has no plan yet. Hours are tracked and bill to nobody." `text-lede text-muted` | Present | Same | Same ("Mia has no plan yet. …") | Same | Match |
| No plan: `Button variant="primary" className="mt-4"` "Choose a plan", owner only | Present for owner; absent for counselor and `prices=1` counselor | Same | Same | Same | Match |
| `Columns sideWidth={340}` | Present | Same | n/a | Same (635 / 1 / 340) | Match |
| Header row `flex flex-wrap items-end justify-between gap-4` | Present | Same | n/a | Same | Match |
| "{plan.name} · {KIND_LABEL}" `text-caption text-muted` | Present | Same | Same ("20-hour senior package · Prepaid hours", "Hourly · Hourly", "Monthly retainer · Monthly retainer") | Same | Match |
| Numeral with a cap: `text-numeral`, bad when over, warn when low | Present | Same | Same value for Kevin (3.25 h), Aarav (5.25 h), Chloe (0.5 h, `text-bad`) | **Different**: Kevin's numeral is `text-numeral` with no `text-warn`; appendix `low` (`left <= 240`) gives `text-warn` | Not a match |
| Label "left of N h" / "over of N h" / " this month" `text-label text-muted` | Present | Same | Same | Same | Match |
| Value, Jason | Present | Same | **Changed**: build "4.0 h left of 4.0 h this month"; appendix data gives "2.5 h" | Same | Not a match |
| Numeral without a cap + "tracked, not billed" / "this term" | Present | Same | Same (Emily 31.5 h, Grace 41.0 h, Sophia 4.25 h, Daniel 3.5 h, Ethan 0.0 h) | Same | Match |
| "· works out to $N/h" `text-caption text-muted`, fixed plan, money readers | Present for owner and `prices=1`; absent for counselor | Same | Same (Emily "$301.59/h") | Same | Match |
| `Button` "Renew package" when `owner && low` | **Missing at the default setting** for Kevin (195 min left) and for Chloe (30 min over); appendix shows it for both | n/a | Same when shown | Same when shown | Not a match |
| `Button` "Log time", `quiet` when `owner && low`, else `primary` | Present | Same | Same | **Different variant** for Kevin and Chloe as owner: primary in the build, quiet in the appendix | Not a match |
| `ProgressBar label="Hours used" className="mt-4"` | Present | Same | Same | Same (635px) | Match |
| "Running low. A renewal note to {payer} is drafted in your Inbox." / "Running low. Your firm’s owner has been told." `text-caption mt-2 text-warn` | **Missing at the default setting** for Kevin (owner and counselor); appendix shows it at 3.25 h left | Same when shown | Same when shown ("Running low. A renewal note to Zhang Wei is drafted in your Inbox.", seen after setting "20% left") | Same | Not a match |
| `Section title="Time" count` | Present | Same | Same title; **counts differ** from the appendix data: Kevin 7 (appendix 4), Emily 4 (2), Aarav 3 (1), Chloe 3 (1), Grace 2 (0), Daniel 1 (3); Sophia 6, Jason 1, Ethan 1 same | Same | Not a match |
| Time row `li` `flex min-h-14 items-center gap-4 border-b border-line py-2` | Present | Same | n/a | Same | Match |
| Day `text-caption nums w-[84px] shrink-0 text-muted` | Present | Same | Same form ("Sat, Dec 5") | Same (84px) | Match |
| Service `text-row flex items-center gap-2 truncate` + `CalendarDays` 14 `shrink-0 text-faint` when not manual | Present | Same | aria-label **changed** for a calendar entry: "From your calendar" (appendix "From a meeting" for every non-manual entry) | Same | Not a match |
| "{counselor} · {note}" `text-caption truncate text-muted` | Present | Same | Same | Same | Match |
| Minutes `nums text-label w-[72px] shrink-0 text-right text-heading` | Present | Same | Same | Same (72px) | Match |
| State cell `flex w-[112px] shrink-0 justify-end` | Present | Same | n/a | Same (112px) | Match |
| `Button` "Confirm" on a `to_confirm` row | Present for own entries and for an owner; **replaced by `StateDot tone="accent"` "To confirm"** on another counselor's entry (Ethan, as counselor) | Same | Changed there | Different there | Not a match |
| `StateDot` "On {invoice}" (neutral) | Not seen in the preview (no invoiced row on any student's list; Daniel's two "On INV-0038" rows of the appendix are not listed) | n/a | Code adds a second wording, "On a draft" | Same | Not a match |
| `StateDot` "Not billed" (neutral) | Present (Emily, Admin) | Same | Same | Same | Match |
| `StateDot` "Confirmed" (good) | Present | Same | Same | Same | Match |
| "Showing since Nov 1. Earlier time is counted in the total above." `text-caption mt-3 text-muted` | Present | Same | Same | Same | Match |
| Side: `Section title="Plan"`, action `Button variant="text"` "Change" for an owner | Present for owner; absent for both counselors | Same | Same | Same | Match |
| `Facts`: Plan, Bills to, Since, Price (money readers), Extra hours (money readers, packages) | Present | Same | Labels same; values same for Kevin ("Zhang Wei (Dad)", "Aug 18", "$3,800", "$200 an hour"), Emily, Sophia ("$185 an hour"), Jason ("$600 a month"), Aarav. **"Bills to" differs from the appendix data** for Daniel ("Grace Kim (Mom)" vs "Kim Soo-jin (Mom)"), Chloe ("Wang Xiaoyan (Mom)" vs "Wang Lei (Dad)"), Grace ("Huang Li-hua (Mom)" vs "Huang Mei (Mom)"), Ethan ("Linh Nguyen (Mom)" vs "Parent") | Same | Not a match |
| `Section title="Payments"` (money readers, fixed plans) | Present for owner and `prices=1`; absent for counselor | Same | Same | Same | Match |
| Payment row `flex min-h-12 items-center gap-3 border-b border-line`; "N of M · date" `text-body flex-1`; amount `text-body nums`; `span.w-[72px]` with `StateDot` Paid / Draft / Later | Present | Same | Same (Emily: "1 of 3 · Feb 2" $3,500 Paid; "2 of 3 · Dec 15" $3,000 Draft; "3 of 3 · Mar 1" $3,000 Later; Grace three Paid) | Same (72px) | Match |
| `Section title="Invoices" count` (money readers) | Present | Same | Same title; counts differ from the appendix data: Emily 2 (appendix 1), Grace 3 (1), Chloe 1 (0) | Same | Not a match |
| Invoice row: `Link` `flex min-h-12 items-center gap-3 border-b border-line hover:bg-surface-2`; "{number} · {about}"; total; `StateDot` | Present | Same | **Changed** for a draft: "Draft · Payment 2 of 3" (appendix "INV-0041 · Payment 2 of 3"). Others same ("INV-0037 · 20-hour senior package" $3,800 Paid; "INV-0040 · December retainer" $600 Sent; "INV-0038 · October hours" $400 Overdue; "INV-0039 · 10-hour package" $1,950 Paid) | Same | Not a match |
| "None yet." `text-body text-muted` | Present (Sophia, Ethan) | Same | Same | Same | Match |
| "Prices and invoices are kept by your firm’s owner." `text-caption text-muted` for a non-money reader | Present (counselor) | Same | Same | Same | Match |
| `LogTime` opened from "Log time" with the student preselected | Present (Kevin Zhang selected) | Same | n/a | Same | Match |


#### Not a match

**Students tab**

1. Row order. Build `src/screens/counselor/billing/StudentsTab.tsx:89–92`: `const plans = shown.map((s) => planOf(s.id, ctx.plans)).filter(…).sort((a, b) => byName({ id: a.studentId }, { id: b.studentId }))`. Appendix 954: `{PLANS.map((p) => {` (order of 249–257: Kevin, Emily, Sophia, Jason, Aarav, Daniel, Chloe, Grace, Ethan).
2. Low colour. Build `StudentsTab.tsx:41` `const low = left !== undefined && isLow(plan, left, ctx.settings)` and `:54` `const tone = left !== undefined && left < 0 ? 'bad' : low ? 'warn' : 'muted'` (`shared/billing.ts:546–550`: `return left <= (settings.lowLevel === '2h' ? 120 : 180)`). Appendix 970: `left! < 0 ? 'text-bad' : left! <= 240 && p.kind === 'hours_package' ? 'text-warn' : 'text-muted'`. Seen: Kevin "3.25 h left of 20.0 h" has `text-caption nums mb-1 text-muted`.
3. Fixed plan's tracked hours. Build `StudentsTab.tsx:48–49`: `ctx.entries.filter((e) => e.studentId === plan.studentId && (e.state === 'confirmed' || e.state === 'invoiced') && e.date >= plan.periodStart)…` → `${hours(tracked)} tracked, not billed`. Appendix 978: `{hours(used + entries.filter((e) => e.student === p.student && e.week === 'earlier').reduce(…))} {p.kind === 'fixed' ? 'tracked, not billed' : 'to invoice'}`. Seen: Emily "32.0 h tracked, not billed" here and "31.5 h" on her own tab; appendix gives 31.5 h.
4. Hourly "to invoice". Build `StudentsTab.tsx:51–52`: `ctx.entries.filter((e) => e.studentId === plan.studentId && e.state === 'confirmed' && e.billable)…` → `${hours(open)} to invoice`. Appendix 978 (as above). Seen: Daniel "1.0 h to invoice" here and "3.5 h this term" on his own tab; appendix gives "3.5 h to invoice".
5. Jason's retainer. Seen "4.0 h left of 4.0 h this month", bar at 0. Appendix 252: `usedMin: 90` with `includedMin: 240` → "2.5 h left of 4.0 h this month". (Build caption at `StudentsTab.tsx:46`.)
6. "Choose a plan" on a no-plan row. Build `StudentsTab.tsx:132`: `{owner && <Button onClick={() => setChoosing(s.id)}>Choose a plan</Button>}`. Appendix 1000: `{amounts && <Button>Choose a plan</Button>}`. Seen: a counselor with `prices=1` has no button on Mia Lin's row.

**Setup tab**: none.

**Student's Billing tab**

7. What counts as low. Build `src/screens/counselor/student/BillingTab.tsx:68`: `const low = left !== undefined && isLow(plan, left, ctx.settings)`. Appendix 1188: `const low = left !== undefined && plan.kind === 'hours_package' && left <= 240`. Seen for Kevin (195 min left) at the default "3 hours left": numeral class `text-numeral` only, no "Renew package", "Log time" primary, no "Running low" line. After choosing "20% left" in Setup: `text-numeral text-warn`, "Renew package", "Log time" quiet, "Running low. A renewal note to Zhang Wei is drafted in your Inbox."
8. Over the package. `shared/billing.ts:547`: `if (plan.kind !== 'hours_package' || left < 0) return false`. Appendix 1188 keeps `low` true below zero, so 1219 `{owner && low && <Button>Renew package</Button>}` and 1220 `variant={owner && low ? 'quiet' : 'primary'}` apply. Seen for Chloe (0.5 h over) as owner: no "Renew package", "Log time" primary. (Build lines `BillingTab.tsx:221–222`.)
9. Confirm on another counselor's entry. Build `BillingTab.tsx:143–150`: `view.confirmable.has(e.id) ? (<Button busy=… >Confirm</Button>) : (<StateDot tone="accent">To confirm</StateDot>)`. Appendix 1249–1250: `{e.state === 'to_confirm' ? (<Button onClick={() => confirm([e.id])}>Confirm</Button>) : …`. Seen: Ethan's "Tue, Dec 1 · Meeting · Priya Raman · First meeting" shows "To confirm" as a counselor and "Confirm" as an owner.
10. Invoiced wording. Build `BillingTab.tsx:152`: `<StateDot tone="neutral">{e.invoiceNumber ? `On ${e.invoiceNumber}` : 'On a draft'}</StateDot>`. Appendix 1252: `<StateDot tone="neutral">On {e.invoice}</StateDot>`. Not seen in the preview.
11. Calendar icon label. Build `BillingTab.tsx:137`: `aria-label={e.source === 'meeting' ? 'From a meeting' : 'From your calendar'}`. Appendix 1241: `aria-label="From a meeting"`.
12. Time list contents. Build `BillingTab.tsx:56–57`: `const since = …` and `ctx.entries.filter((e) => e.studentId === studentId && e.state !== 'skipped' && e.date >= since)`. Appendix 1171: `const entries = all.filter((e) => e.student === first).sort((a, b) => b.order - a.order)`. Seen: Daniel "Time 1" (appendix lists three: Dec 3, and Oct 26 and Oct 22 with "On INV-0038"). Rows in the build that are not in the appendix data: Kevin "Tue, Nov 24 · Meeting · Application planning · 30 min", "Sat, Nov 14 · Meeting · College list review · 1 h 30 min", "Wed, Nov 4 · Meeting · Essay planning · 1 h 30 min"; Emily "Fri, Nov 20 · Application planning · 1 h 30 min", "Sun, Nov 1 · College list review · 2 h"; Aarav "Mon, Nov 23" and "Mon, Nov 9"; Chloe "Mon, Nov 23" and "Mon, Nov 9"; Grace "Sun, Nov 22" and "Sat, Nov 7".
13. Jason's retainer: "4.0 h left of 4.0 h this month" against the appendix's 2.5 h (252). Build `BillingTab.tsx:206–210`.
14. "Bills to" values. Build `BillingTab.tsx:242`: `payer ? `${payer.name} (${RELATIONSHIP[payer.relationship]})` : '—'`. Appendix 1272: `{ label: 'Bills to', value: plan.payer }` with 254 `'Kim Soo-jin (Mom)'`, 255 `'Wang Lei (Dad)'`, 256 `'Huang Mei (Mom)'`, 257 `'Parent'`. Seen: "Grace Kim (Mom)", "Wang Xiaoyan (Mom)", "Huang Li-hua (Mom)", "Linh Nguyen (Mom)".
15. Draft invoice's label. Build `BillingTab.tsx:62`: `label: i.number ?? 'Draft'`, shown at `:274`. Appendix 1304: `{i.number} <span className="text-caption text-muted">· {i.about}</span>` with 328 `number: 'INV-0041'`. Seen: "Draft · Payment 2 of 3".
16. Invoices listed. Seen and not in the appendix's invoices (327–334): Emily "INV-0033 · Payment 1 of 3 · $3,500 · Paid"; Grace "INV-0034 · Payment 2 of 3" and "INV-0032 · Payment 1 of 3"; Chloe "INV-0035 · 10-hour package · $1,950 · Paid" (the appendix gives Chloe "None yet.").


#### On the built screens and not in the appendix

- `src/screens/counselor/Billing.tsx:61–70`: "Billing is not set up yet", "Couldn’t read billing." with "Try again", and skeleton rows while loading. The same three in `BillingTab.tsx:105–113`.
- `StudentsTab.tsx:95`: "No students yet." (seen with `empty=1`, owner and counselor). `:99`: "No plans yet." `:78`: skeleton rows.
- `StudentsTab.tsx:34`: `part_paid` counted as owing. `:68`: "due" with no date when an invoice has no due date.
- `SetupTab.tsx:145`: "No plans yet." (seen with `empty=1`: "Plans you sell 0"). With `empty=1` every rate box is empty and "How to pay" is empty.
- `SetupTab.tsx:20`: a second note for a package, "Paid up front · extra hours tracked, not billed", when "When a package runs out" is set to track. `:23` "Hours tracked, not billed" and `:25` "Billed on the 1st · unused hours do not carry over" for templates without payments or hours.
- `SetupTab.tsx:221`: `maxLength` on "How to pay". `PlanModals.tsx:55`: `inputMode="decimal"` on every money box.
- All three modals and their words (section 3), including "Archive", "Add a payment", "Remove payment N", "Payments add up to $X of $Y.", "Billable" / "Off: time is tracked and never billed.", "Expires", "Starts", "Bills to", "Change plan".
- `BillingTab.tsx:149`: the "To confirm" state. `:152`: "On a draft". `:137`: "From your calendar". `:145`: a busy state on "Confirm". `:125`: a toast with the refusal message.
- `BillingTab.tsx:184`: the Time section is also shown under "has no plan yet" when the student has entries (not seen; Mia has none). `:229`: "the family" when the payer is not found. `:242`: "—" when the payer is not found.
- `BillingTab.tsx:62, 77`: status words beyond Draft / Sent / Overdue / Paid / Later: "Sending", "Not sent", "Part paid", "Void" (`shared/billing.ts:240`). None seen in the preview.
- Confirming Kevin's Dec 5 entry on his tab moved the header from "3.25 h" to "2.5 h" and the row to "Confirmed", with no toast.


#### Role rules, as seen

**Counselor, `account=counselor` (no `prices=1`)**

- Page title and sidebar place "Hours"; tabs "My hours" and "Students" only. Opening `/app/billing?tab=setup` and `?tab=invoices` shows "My hours"; no Setup or Invoices content is rendered.
- Students tab: no `$` anywhere. Sub line "Hours only. Your firm’s owner sees prices and invoices." Hourly rows read "Hourly" with no rate. No right-hand owing column (rows have two cells). No "Choose a plan" button. The words "1.0 h to invoice", "0.0 h to invoice", "4.25 h to invoice" are shown (hours, as in the appendix).
- Student's Billing tab, all ten students: no `$` anywhere. No "works out to" on Emily or Grace. Facts are Plan, Bills to, Since only (no Price, no Extra hours). No Payments section. No Invoices section; in its place "Prices and invoices are kept by your firm’s owner." No "Change", no "Renew package", no "Choose a plan" (Mia). Buttons seen: "Log time", and "Confirm" on the signed-in counselor's own entries.
- The Hours tab (outside this review's screens, seen while testing the URLs) showed "Billed hourly" and a "Not billed" numeral, no amounts.

**Counselor with `prices=1`**

- Students tab: "Hourly · $185/h" and the owing column ("$400 overdue", "$3,000 due Dec 15", "$600 due Dec 15", "Nothing owing"); no sub line; no "Choose a plan" button (item 6 above).
- Student's tab: Price, Extra hours, Payments, Invoices and "works out to $301.59/h" shown; no "Change", no "Renew package", no "Choose a plan". Tabs are still "My hours" and "Students"; Setup is not reachable.

**Owner**

- All four tabs; every owner control listed in the tables is present and opens its modal.

Not checked: the database function behind "Counselors see prices" (the preview is an in-memory backend), and whether the invoice links on the student's tab open anything (the Invoices tab is a stub).

#### What was done about each row that was not a match

| # | Outcome |
| --- | --- |
| 1 | Deviation 20. |
| 2, 7 | Deviation 5. |
| 3 | Fixed: the Students tab and the student's own tab use the same sum (billable time only). |
| 4, 12, 14, 16 | Deviation 21. |
| 5, 13 | Deviation 7. |
| 6 | Deviation 22. |
| 8 | Fixed: a package that is over offers "Renew package" as the prototype does. |
| 9 | Deviation 11. |
| 10, 15 | Deviation 3. |
| 11 | Deviation 23. |
| Modals | The prototype's buttons open nothing; the modals hold the fields of their row (the scope's rule). "Bills to" now reads "(Mom)" and "(Dad)" as the student's tab does. |

### Fidelity, Phases 4 and 5: Invoices, the parent's page, Signing out, the idle warning

The fresh reviewer's tables, unedited, from the first round; screenshots in `docs/billing/fidelity/`. Appendix line numbers are lines of the build brief.

#### 1. Billing → Invoices tab (appendix 763–943)

Build: `src/screens/counselor/billing/InvoicesTab.tsx`, `InvoicePaper.tsx`, `parts.tsx`, print rules in `src/index.css:1123-1143`.

| Element | Present | Place | Words | Component and width classes | Verdict |
| --- | --- | --- | --- | --- | --- |
| Wrapper `flex flex-col gap-12` | Present | Same | n/a | Same | Match |
| Numerals grid `grid grid-cols-2 border-y border-line sm:grid-cols-4` | Present | Same | n/a | Same | Match |
| Numeral "Outstanding" | Present | Same | Same ($1,000, data) | Same `Numeral` | Match |
| Numeral "Overdue", tone bad when above zero, else muted | Present | Same | Same ($400, data) | Same | Match |
| Numeral "Unbilled hours" | Present | Same | Same ($971.25, data) | Same | Match |
| Numeral "Paid since Aug" | Present | Same | Same ($8,750, data) | Same | Match |
| Section "Ready to invoice" with count | Present | Same | Same; count is the number of due items | Same `Section` | Match |
| Its sub "Worked out from confirmed hours and each plan’s dates. A draft goes nowhere until you approve it." | Present | Same | Same | Same | Match |
| Ready row `li` with `ROW` | Present | Same | n/a | Same | Match |
| `Who` (portrait 28, name linked to the student's Billing tab, sub) in `min-w-0 flex-1` | Present | Same | "Hourly · 4 confirmed entries in November · 4.25 h" (appendix: 3 entries, 3.5 h; data) | Same | Match |
| Amount `text-row nums shrink-0` | Present | Same | $786.25 (data) | Same | Match |
| Button "Draft invoice" (default variant) | Present | Same | Same | Same, plus a `busy` state | Match |
| Toast after Draft invoice | Present | Same | Changed: "Draft made. Those 4 entries are locked to it." | Same `useToast` | Not a match |
| Draft invoice opens the new draft's window | Present | Same | n/a | Same | Match |
| Section "Invoices" with count | Present | Same | Same | Same | Match |
| FilterChips label "Status": All, Drafts, Sent, Overdue, Paid | Present | Same (section action) | Same | Same | Match |
| Invoice row: `button` with `ROW` + `w-full text-left hover:bg-surface-2` | Present | Same | n/a | Different: build adds `flex-wrap` | Not a match |
| Number `text-caption nums w-[84px] shrink-0 text-muted` | Present | Same | Changed for a draft never approved: reads "Draft", appendix reads "INV-0041" | Same | Not a match |
| `InvoiceWho` wrapper `min-w-0 flex-1` | Present | Same | n/a | Different: build adds `basis-[220px]` | Not a match |
| `InvoiceWho`: Portrait 28, name `text-row truncate`, "{about} · to {payer}" `text-caption truncate text-muted` | Present | Same | Same pattern (payer names are data) | Same | Match |
| Due column `text-caption w-[120px] shrink-0 text-muted`: "Paid" or "Due {date}" | Present | Same | Same; empty for a void invoice or one with no due date | Same | Match |
| Status `w-[96px] shrink-0` with `StateDot` | Present | Same | Draft, Sent, Overdue, Paid same | Same; tones the same (accent, neutral, bad, good) | Match |
| Total `text-row nums w-[88px] shrink-0 text-right` | Present | Same | Same | Same | Match |
| `InvoiceWindow` opened from `?invoice=` | Present | Same | n/a | Same; keyed by id, appendix by number | Match |
| Modal title "{number} · {status}", `wide` | Present | Same | Changed for a draft never approved: title is "Draft", appendix "INV-0041 · Draft" | Same `Modal wide` | Not a match |
| `InvoicePaper`: `Paper` | Present | Same | n/a | Same | Match |
| Paper head: firm `text-letter font-semibold text-heading`; number `text-caption nums text-muted` | Present | Same | Number reads "Draft" on a draft never approved | Different: number has `shrink-0 whitespace-nowrap` added | Not a match |
| "For {payer}, for {student}" `text-letter mt-4` | Present | Same | Same | Same | Match |
| "Issued {date} · due {date}" `text-caption mt-1 text-muted` | Present | Same | Same; shown only when a date exists | Same | Match |
| Lines table `mt-6 w-full`; row `border-b border-paper-edge`; label cell `text-letter py-2 pr-4`; detail `text-caption block text-muted`; amount `text-letter py-2 text-right align-top` | Present | Same | Same | Same | Match |
| Total row "Paid" or "Due", `text-letter py-3 font-semibold text-heading` | Present | Same | Same | Same | Match |
| `hoursLeft` line `text-caption mt-2 text-muted` | Present (prop) | Same | n/a | Same | Match |
| Pay line `text-caption mt-4 text-muted` | Present | Same | Same as shown: "Pay by Zelle to billing@alderandvine.example, or by check to Alder & Vine College Counseling." (from the firm's setting; hidden when empty) | Same | Match |
| Draft hint "Sending goes through Approve like every message: 10 seconds to undo, then by email to {payer} from your Gmail, with a private link to this page." `text-caption mt-3 text-muted` | Present | Same | Same | Same | Match |
| Overdue line `text-caption mt-3 text-bad` | Present | Same | "21 days past due. A reminder is drafted in your Inbox, waiting for Approve." (days worked out; second sentence only while the reminder waits) | Same | Match |
| `ModalFooter` note on a draft: "A sent invoice cannot be edited, only voided and reissued." | Present | Same | Same | Same | Match |
| Button Print (Printer icon, default) | Present | Second when "Turn off link" shows, else first | Same | Same | Match |
| Button Edit (Pencil icon, default), draft only | Present | Same | Same | Same | Match |
| Button "Approve and send" (primary, `SendLabel`), draft only | Present | Same | Same | Same | Match |
| Toast after Approve and send | Missing as written | Bottom left | Changed: no toast; the outbox notice reads "Sending in 10s Undo" | Different | Not a match |
| Approve closes the window | Present | Same | n/a | Same | Match |
| Button Void (danger), sent and overdue | Present | Same | Same | Same; asks a confirm first | Match |
| Button "Record payment" (primary), sent and overdue | Present | Same | Same | Same variant; behaviour differs: opens a form in the window | Not a match |
| Toast after payment "{amount} recorded as paid." | Present | Same | Same ("$600 recorded as paid.") | Same | Match |
| Payment closes the window | Present | After the form's own "Record payment" | n/a | Same | Match |
| Paid window: Print only | Present | Same | Same | Build also shows "Turn off link" | Not a match |

##### Not a match

1. **Draft toast.** `InvoicesTab.tsx:93-97` gives "Draft made." / "Draft made. That entry is locked to it." / `Draft made. Those ${n} entries are locked to it.` Appendix 804: `toast('Draft INV-0042 made. Those 3 entries are locked to it.')`. The number is gone.
2. **Row classes.** `InvoicesTab.tsx:274` `cx(ROW, 'w-full flex-wrap text-left hover:bg-surface-2')`. Appendix 818: `cx(ROW, 'w-full text-left hover:bg-surface-2')`.
3. **Row name wrapper.** `InvoicesTab.tsx:276` `"min-w-0 flex-1 basis-[220px]"`. Appendix 820: `"min-w-0 flex-1"`.
4. **Draft's number in the row.** `InvoicesTab.tsx:275` `{i.number ?? 'Draft'}`; the seeded draft row reads "Draft". Appendix 819 `{i.number}` with the draft as `INV-0041` (328).
5. **Draft's window title.** `InvoicesTab.tsx:384` `invoice.number ? `${invoice.number} · ${status}` : status`, shown as "Draft". Appendix 896: `${invoice.number} · ${STATUS[invoice.status].label}`.
6. **Paper number.** `InvoicePaper.tsx:50` `className="text-caption nums shrink-0 whitespace-nowrap text-muted"` with `{number ?? 'Draft'}`. Appendix 860: `className="text-caption nums text-muted"` with `{invoice.number}`.
7. **Approve toast.** `InvoicesTab.tsx:327-367` shows no toast; it calls `notifyQueued` (line 365) and the screen shows "Sending in 10s" with "Undo". Appendix 915: `toast(`Sending ${invoice.number} to ${invoice.payer} in 10 seconds. Undo`)`. The number and the payer's name are not in the notice.
8. **Record payment.** `InvoicesTab.tsx:425` `onClick={() => setMode('pay')}` opens `PaymentForm` (508-556). Appendix 928-932 records the full total, toasts and closes on the one press.
9. **Paid window's footer.** `InvoicesTab.tsx:395-399` shows "Turn off link" for every approved, non-void invoice whose link is on. Appendix 901-904 has only Print on a paid invoice.

##### On the built screen and not in the appendix

- Empty states: "No invoices yet." and "None with this status." (`InvoicesTab.tsx:270`). With `empty=1` the four numerals read $0, there is no "Ready to invoice" section, and "Invoices 0" shows "No invoices yet."
- Statuses and chips: Sending, Not sent, Part paid (warn tone), Void. The "Sent" chip also lists Sending, Not sent and Part paid; Void is under All only.
- "Turn off link" (text button, first in the footer) with a confirm: "Turn off the family’s link?" / "The page in the email will no longer open." / Cancel / "Turn off link". Toast "Link turned off." Footer note afterwards: "The family’s link is off."
- Void confirm: "Void this invoice?" / "Its hours can be invoiced again, and the family’s link stops working." / Cancel / Void. Toast "Voided. Its hours can be invoiced again." The row then reads "Void" with an empty due column; its window is "INV-0038 · Void" with Print only.
- Edit mode (`DraftEditor`): per line the inputs "What for", "Detail", a `$` amount (`w-[120px]`) and an X "Remove line"; "Add a line"; a "Due" date field (`max-w-[200px]`); footer note "Total $786.25"; buttons "Delete draft" (text), Cancel, Save. Toasts "Draft saved." and "Draft deleted."; confirm "Delete this draft?" / "Its hours can be invoiced again." / "Delete draft".
- Payment form: "$600 owed of $600" (plus "· $X paid"), fields Amount, "Paid on", "How" (Zelle, Check, Card, Cash, Other), Cancel, "Record payment".
- Refusal toasts on approve: "Choose who pays on the student’s plan first." and "Add an email address for the payer first. An invoice goes by email."
- Busy states on Draft invoice, Approve and send, Void, Turn off link, Save, Delete draft and Record payment.
- After Approve then Undo, the invoice goes back to Draft, keeps its number (INV-0041) and lists first. While sending, its row read "Sending".
- A hidden print copy of the paper at the end of `body` (`[data-print-invoice]`). In print media only the paper shows, with no border, padding or max width.
- The draft window's footer wraps at 1440px: note, Print and Edit on one line, "Approve and send" on the next.


#### 2. The parent's page (appendix 1342–1396)

Build: `src/screens/InvoicePage.tsx`.

| Element | Present | Place | Words | Component and width classes | Verdict |
| --- | --- | --- | --- | --- | --- |
| Outer `min-h-dvh bg-canvas px-4 py-10` | Present | Same | n/a | Same | Match |
| Column `mx-auto flex max-w-[560px] flex-col gap-6` | Present | Same | n/a | Same | Match |
| Firm name `text-caption text-muted` | Present | Same | Same | Same | Match |
| Card `page p-6 sm:p-8` | Present | Same | n/a | Same | Match |
| `h1` "Kevin’s hours" `text-title` | Present | Same | Same on the sample; reads "{name}’s invoice" when there is no plan and no recent time | Same | Match |
| Numeral "3.25 h" `text-numeral text-warn` | Present | Same | Same | Different: the sample renders `text-numeral` with no `text-warn` (computed colour rgb(17, 40, 75)) | Not a match |
| "left of 20.0 h" `text-label text-muted` | Present | Same | Same | Same | Match |
| Bar `mt-3 h-1 overflow-hidden rounded-full bg-track`, fill `h-1 bg-accent` at 83.75% | Present | Same | n/a | Same; width 83.75% | Match |
| `h2` "Recent time" `text-section mt-10 border-b border-line pb-3` | Present | Same | Same | Same | Match |
| Recent rows `flex min-h-12 items-center gap-4 border-b border-line`; date `text-caption nums w-[64px] text-muted`; service `text-body flex-1`; length `text-body nums` | Present | Same | 13 rows on the sample, appendix 4 (data) | Same | Match |
| "16.75 h used since Aug 18." `text-caption mt-2 text-muted` | Present | Same | Same | Same | Match |
| `h2` "Invoice" | Present | Same | Same | Same | Match |
| `InvoicePaper` in `mt-4` | Present | Same | INV-0037, "For Zhang Wei, for Kevin Zhang", "Issued Aug 18 · due Sep 1", "20-hour senior package $3,800", "Paid $3,800", the pay line | Same | Match |
| "Questions about this page go to Sarah Lindqvist at {firm}." `text-caption mt-6 text-muted` | Present | Same, but a Print button now sits between the paper and it | Same | Same | Match |
| Logo `flex justify-center opacity-60`, width 96 | Present | Same | n/a | Same | Match |

##### Not a match

1. **Numeral colour.** `InvoicePage.tsx:111` `const tone = left < 0 ? 'text-bad' : plan?.low ? 'text-warn' : undefined`, and line 121 `cx('text-numeral', tone)`. The sample page shows 3.25 h of 20.0 h with no warn colour. Appendix 1353: `<span className="text-numeral text-warn">3.25 h</span>`.

##### On the built screen and not in the appendix

- A "Print" button (Printer icon, default variant, `mt-4 print:hidden`) under the paper (`InvoicePage.tsx:152-157`).
- Loading state: a skeleton inside the card.
- A link that opens nothing (`/invoice#x`): "This page is not available" / "This link does not work. Ask your counselor for a new one." (red).
- A failed read (`invoice=fail`): "This page is not available" / "It didn’t load just now." / "Try again".
- An over-the-package wording in code: "over 20.0 h" with a `text-bad` numeral (not reached).
- Page title "Invoice · Platinum".


#### 3. Firm → Signing out (appendix 1397–1429)

Build: `src/screens/counselor/firm/SigningOut.tsx`, placed at `src/screens/counselor/Firm.tsx:89`, directly after Invitations in the main column.

| Element | Present | Place | Words | Component and width classes | Verdict |
| --- | --- | --- | --- | --- | --- |
| `Section id="firm-security"`, `className="scroll-mt-20"` | Present | Under Invitations | n/a | Same | Match |
| Title "Signing out" | Present | Same | Same | Same | Match |
| Sub "For everyone in the firm. Nothing typed is lost: the page stays as it was behind the sign-in." | Present | Same | Same | Same | Match |
| Grid `grid gap-4 sm:grid-cols-2` | Present | Same | n/a | Same | Match |
| Field "Sign out after no activity for" | Present | Same | Same | Same `Field` | Match |
| Its select `${inputBase} w-full`: 15 minutes, 30 minutes, 1 hour, 4 hours | Present | Same | Same; shows 30 minutes | Same | Match |
| Field "Always ask for the password after" | Present | Same | Same | Same | Match |
| Its select: 12 hours, 24 hours, 7 days | Present | Same | Same; shows 12 hours | Same | Match |
| CheckRow "Warn one minute before", `className="mt-2"` | Present | Same | Same; checked | Same | Match |
| Its hint "A meeting being logged or an essay being typed counts as activity." | Present | Same | Same | Same | Match |
| Button "See the warning" (text) | Missing | n/a | n/a | n/a | Listed in the prompt as not to ship |

##### Not a match

None.

##### On the built screen and not in the appendix

- All three controls save: the selects went to 15 and 24 and the check went off, with no toast; a refused save says its message in a toast.
- A loading state (two skeleton rows) and an empty state "Billing is not set up yet" (`SigningOut.tsx:28-39`); neither was seen in the preview.


#### 4. The idle warning (appendix 1430–1461)

Build: `src/components/IdleWarning.tsx`, mounted in `src/components/Layout.tsx:201` and `src/screens/student/Me.tsx:132`.

| Element | Present | Place | Words | Component and width classes | Verdict |
| --- | --- | --- | --- | --- | --- |
| Container `role="alertdialog"`, `aria-label="Signing out soon"`, `float-page fixed left-1/2 top-6 z-[150] flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 p-4 pl-6 shadow-float` | Present | Same (520px wide at x 460, y 24 at 1440px) | Same | Same | Match |
| Text block `min-w-0 flex-1` | Present | Same | n/a | Same | Match |
| "Signing you out in {N} seconds" `text-row` | Present | Same | Same; counts from 60 | Same | Match |
| "No activity for 29 minutes. What you typed stays on the page." `text-caption text-muted` | Present | Same | Same on the idle limit; minutes worked out from the firm's setting | Same | Match |
| Button "Stay signed in" (primary) | Present | Same | Same | Same | Match |
| At zero: signed out, cover shown, page still mounted | Present | Same | Cover reads "Sign in again" / "You were signed out. Sign in as sarah@alderandvine.example to carry on: what you typed is still here." | Existing `SessionLapsed` | Match |
| 20-second countdown, `proto:idle` listener | Missing | n/a | n/a | n/a | Listed in the prompt as not to ship |

##### Not a match

None.

##### On the built screen and not in the appendix

- A screen-reader line inside the float: `<p className="sr-only" aria-live="polite" aria-atomic="true">Signing you out in {tens} seconds</p>` (`IdleWarning.tsx:38-40`).
- A second wording for the longest-session limit: "Signed in for 12 hours. What you typed stays on the page." (seen with `idle=session`).

##### Timing as seen

- `idle=1`: the warning appeared at about 30 s reading "60 seconds" and was gone at about 90 s, followed by the cover. Same for owner, counselor and at 390px.
- `idle=session`: the warning appeared at about 60 s and was gone at about 120 s, followed by the cover.
- A pointer move put the warning away, and it came back 30 s later.
- "Stay signed in" put it away when clicked from script. A real pointer click could not land: moving the pointer toward the button dismissed the warning first.
- On the parent's page with `idle=1`, no warning in 100 s.


#### 390px: cut off or overflowing

No page scrolled sideways and no element extended past the viewport on any screen or window checked.

- **Invoices numerals.** The "Outstanding" label runs 8px past its grid cell (label right edge 203, cell right edge 195) and touches the next numeral: it reads "Outstanding$400". The other three fit, with "Unbilled hours" and "Paid since Aug" wrapping to two lines.
- **Ready to invoice row.** The name is cut to "Sophia Mar…" and the sub to "Hourly · 4 con…".
- **Invoice rows.** Each wraps to two lines (number and name, then due, status, total). The sub line truncates on some rows ("Payment 2 of 3 · to Chen Chih-h…", "December retainer · to Wu Jian…").
- **Invoice window.** Fits. The footer wraps: note on its own line, then Print and Edit, then "Approve and send". On overdue: "Turn off link", Print, Void, then "Record payment".
- **Edit mode.** Each line wraps to three rows (label; detail and amount; the X). Nothing cut off.
- **Payment form.** Fields stack in one column. Nothing cut off.
- **Parent's page.** Nothing cut off; the firm name on the paper wraps to two lines.
- **Signing out.** The two selects stack. Nothing cut off.
- **Idle warning.** 358px wide, text on three lines, the button whole.
- In the neighbouring "Student sign-ins" section (outside these four screens) the lines "… · expires Dec 10, 5:07 AM" are clipped at the right edge.


#### Role rules as seen

- **Counselor, Billing** (`account=counselor`, also with `prices=1`): the sidebar place is "Hours"; tabs are "My hours" and "Students" only. Opening `?tab=invoices` (also with `&invoice=x`) shows My hours; no Invoices tab, no invoice list, no invoice window.
- **Counselor, Firm** (`/app/firm`): the Today page renders instead; no Firm page and no "Signing out" controls. `SigningOut.tsx:26` also returns nothing for a non-owner.
- **Parent's page** (sample INV-0037): shows the firm's name, "Kevin’s hours", hours left and included, recent time as date, service and length, the invoice's number, payer and student names, dates, one line, the total, the pay text, and the counselor's name.
  - No entry note appears.
  - No rate or "at $…" appears on this sample.
  - No other student or family appears.
  - No sidebar, sign-in or link into the app.
  - The contract `ParentInvoicePage` (`shared/billing.ts:334-353`) has no note field. Its invoice lines carry an optional `detail` string; in the owner's window, hourly lines read "1.0 h at $160" in that field. No hourly invoice could be opened on the parent's page in the preview, so what it shows there was not seen.

#### What was done about each row that was not a match

| Screen, # | Outcome |
| --- | --- |
| Invoices 1, 4, 5, 6 | Deviation 3 (a draft has no number). The paper's number does not wrap (it broke as "INV-" / "0037" at 390px). |
| Invoices 2, 3 | Deviation 24. |
| Invoices 7 | Deviation 25. |
| Invoices 8 | Deviation 26. |
| Invoices 9 | Deviation 27. |
| Parent's page 1 | Deviation 5: the page takes "low" from the firm's own level, worked out by the server. |
| 390px, "Outstanding" touching the next numeral | Fixed. |

### Known and accepted

- Sending runs only while someone is signed in, so automatic sign-out delays automatic reminders until the next sign-in. Not worked around.
- A fixed plan's payment is keyed by its place in the list (`payment:2`): reordering payments after one is invoiced would move the key. What is due is also keyed by the plan's row, so choosing a plan afresh for a student (not editing it) makes that plan's package or payments due again. That is what "Renew package" is for; an owner who means to correct a plan uses "Change". A retainer's month is due again in the same way.
- An invoice voided in the moment the dispatcher is sending it may still go out; it then shows Void and its link does not open.
- A parent's reply to an invoice email is kept with its message, which only an owner reads. Not verified against a live inbox.
- At automatic sign-out the essay editor's autosave is not waited for: the essay files are not this branch's (the one call it needs is under "For Aaron and the essay branch"). Saves made through the store and typed work a window is guarding are waited for, up to 5 seconds; the essay's text stays on the page under the cover either way.
- A student who is signed out for being idle is signed out fully, with no cover over the page: the student's sign-out is as it was.
- Any movement dismisses the idle warning, as the scope says, so a pointer rarely reaches "Stay signed in" before the warning has gone; the keyboard reaches it.
- A draft's "Approve and send" note says "from your Gmail", the approved design's words; email goes through Gmail only when `TRANSPORT_EMAIL=gmail`.
- At phone width Setup's "Plans you sell" rows are tall (the name and note wrap in a narrow column), "How to pay" scrolls past two lines, and a select box shows as much of a long choice as fits (as the prototype's two-column Log time row does); the longest plan name is cut in its own Name box at any width. Nothing leaves the page.
- At phone width the idle warning lies over the top 31px of a window that is open under it, above the window's title.
- Toasts cover the foot of the sidebar for a few seconds, as elsewhere in the product.
- An invoice with a payment recorded on it cannot be voided: reissuing it would bill the paid part again, and there is no screen for moving a payment.
- Until a tab has read the firm's sign-out limits it uses the shortest the setting allows (15 minutes, 12 hours); a firm with billing not set up gets 30 minutes and 12 hours. A limit an owner shortens reaches an open tab when it next comes back into view, at most five minutes stale.
- A note typed in Log time and not yet saved does not hold the sign-out for its 5 seconds: nothing is on its way to be saved. It stays in the window under the cover.
- A student's own sign-in is asked for the password again 7 days after the last password sign-in, as well as after 7 days idle.
- An owner who picks the wrong kind of plan and corrects it later loses, for the corrected plan, the hours before the correction: they stay with the plan as it was. The student's tab still shows the plan's own start under "Since".
- An approved invoice whose outbox row has been deleted reads "Sending" and takes no payment; nothing on this branch deletes one.
- The idle limits are kept by the browser (a shared clock in its storage); the server's backstop is the Supabase timeout in `docs/DEPLOY.md`.
- There is no screen for changing or deleting a confirmed entry: the approved design has none. `edit_time_entry` and the backend's `editEntry` / `removeEntry` exist and are tested.

### Phase 6: the whole thing

**Checks, on the last commit:** `npm run typecheck`, `npm run lint`, `npm run test:notes`, `npm run test:outbox`, `npm run build`, `npm run check:bundle`: all pass. `package-lock.json` is as on `main`; `npm ci` was not run.

**The click-through,** in the preview as an owner and as a counselor, on the sample firm and on `empty=1`. Screenshots are in `docs/billing/` under these numbers.

| # | Flow | Result |
| --- | --- | --- |
| 01 | Confirm a week | Passed. |
| 02 | Skip one | Passed. |
| 03 | Log time and the duplicate warning | Passed. |
| 04 | A package going low, then over | Passed. |
| 05 | Draft, edit, approve, undo, approve again | Passed. |
| 06 | Record a payment, part then the rest | Passed after a fix: the paper now reads Total, Paid, Due. |
| 07 | Void one and see its entries released | Passed. |
| 08 | The parent's link, then "Turn off link" | Passed. |
| 09 | Each of the three visibility switches, seen from the other role | Passed. The preview has no role switch in one session, so the counselor's side of "Counselors see prices" was seen with `account=counselor` with and without `prices=1`. |
| 10 | The idle warning running out with a note half typed, and signing back in | Failed the first time with a window open (the window hid the sign-in cover); passed after the fix, with a window open and on a page field. |
| 11 | The counselor's screens | Passed: no money, no invoice number, no Invoices or Setup tab. |
| 12 | `empty=1`, owner and counselor | Passed. |
| 13 | Every screen at 390px | Failed the first time on a student's Billing tab (the Time rows cut the service name); passed after the fix. No page scrolls sideways. |

**The reviews.** Three rounds, each with one fresh fidelity reviewer on every screen and one fresh rules reviewer on the whole diff from `main`. What the first two rounds found was fixed by workers and is in the commits "Fixes from the click-through and the first whole-branch reviews." and "Fixes from the second whole-branch reviews."; what was not fixed is in Deviations or in Known and accepted. The last reports are below, unedited. The rules reviewer was asked to keep anything that would be a way to read, change, bill or send what should not be out of this file, as `AGENTS.md` requires of a public repository; it reported none at must-fix or should-fix, and its notes went to William directly.

**After the pull request was opened.** Its first Vercel deployment failed: `api/invoice.ts` was a thirteenth function and a deployment holds twelve. The parent's page is now the action `invoice_page` of `POST /api/student`, with the same limits, counters and answers under its own keys, and `scripts/check-headers.ts` fails if `api/` ever holds a thirteenth file. The reports below were written before this and name `api/invoice.ts`. A body that is not JSON now gets the student route's words for it, and a GET is the student's page.

**After the last reports.** Their findings were fixed by a worker and are covered by checks, but no fresh reviewer has read these last changes (the three rounds were used): the two should-fix items of the rules review (Deviations 46 and 47), its notes 4 and 5 (Deviation 48) and 7 (the README), and the fidelity review's items 1, 5 and 6 (a fixed plan's numeral no longer breaks; "By rate"; a void paper ends "Void"). Its other items are in Deviations 4, 32, 36, 37 and in Known and accepted.

### Not verified

- No real database: the migration has run only in the offline checks' in-memory Postgres, never on Supabase. Row level security, the functions and the grants are proven there and nowhere else.
- No real email: an invoice has never gone through Gmail, the parent's link has never been opened from a real message, and a reply to one has never come back.
- No real Supabase timeout: the Auth inactivity timeout and time-box are not set; the idle sign-out was seen only in the preview.
- No real Google Calendar: calendar suggestions were checked against a stub of `readCalendar`.
- Printing on paper.
- `src/lib/database.types.ts` does not know the billing tables until `npm run db:types` runs after the push; the billing code reads through its own Zod contracts until then.

### For William

1. Read the migration, then push it: `npx supabase migration list` first (the remote ended at `20261215000020` on Dec 6; the essay branch holds `…000021`, and this file does not depend on it; if this one goes first, the essay one is out of order for `db push`, so decide the order with Aaron), then `npm run db:push`. Do not pass a flag that skips the confirmation.
2. `npm run db:types`, and commit `src/lib/database.types.ts`.
3. Set Supabase Auth's inactivity timeout and time-box as `docs/DEPLOY.md` says (Pro plan and up).
4. Click through live, as an owner and as a counselor: Setup (rates, a plan, the switches); a logged meeting becoming hours; Confirm; Log time; a draft invoice, Approve and send to an allowlisted address, the email and its link; a payment; Void; Firm → Signing out with the shortest limit.
5. `PUBLIC_APP_URL` must be set on the server: the dispatcher refuses to send an invoice without it, since the link is built from it.

### The last reviews, unedited

##### Fidelity review 3 (last before the pull request): branch `billing` at `9e8a881`

Read only. Every screen was opened in `preview.html` at 1440px as an owner, as a counselor (`account=counselor`) and as a counselor with `prices=1`, and at 390px (owner and counselor), on the sample firm and on `empty=1`; its source was read against the appendix line by line. "Classes identical" means the class string in the build is the appendix's, character for character. "Deviation N" is the numbered list in `docs/BUILD_LOG.md`; "Known" is its "Known and accepted" list.

Console: no error other than the 503s on any screen, role or width (about 150 page loads, every window opened, every flow below run).

###### 1. Billing header and tabs

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | Page title "Billing" / "Hours" | 487 | `src/screens/counselor/Billing.tsx:46` | match |
| 2 | `PageHeader` title, `rule`, `below`, `actions` | 490–500 | `Billing.tsx:49–59` | match |
| 3 | Tabs: owner Hours, Invoices, Students, Setup; counselor My hours, Students; `label="Billing"` | 475–486, 493 | `Billing.tsx:34–45, 52` | match |
| 4 | Hours count (own entries to confirm) | 474 | `Billing.tsx:33` | not a match (Deviations 1, 15) |
| 5 | Invoices count (drafts) | 478 | `Billing.tsx:37` | match (seen: 1, then 2 after a draft) |
| 6 | Primary button, Clock icon, "Log time" | 495–498 | `Billing.tsx:54–57` | match |
| 7 | `mt-6 pb-16`, `TabPanel`, the four bodies and their conditions | 501–508 | `Billing.tsx:60, 72–77` | match, classes identical |
| 8 | Not set up / could not read / loading | none | `Billing.tsx:61–70` | not a match (Deviation 10) |
| 9 | `ROW`, `ICON`, `useOwner`, `Who` | 433–464 | `billing/parts.tsx:12–51` | match, classes identical; an unknown student's name is empty where the appendix falls back to the first name (`parts.tsx:39`, appendix 448): unrecorded |
| 10 | Sidebar place: owner "Billing", counselor "Hours" | scope | `src/components/Layout.tsx:186` | match |

As seen: counselor and counselor with prices have two tabs; `?tab=invoices` and `?tab=setup` show My hours.

###### 2. Hours

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | Wrapper `flex flex-col gap-12` | 607 | `billing/HoursTab.tsx:157` | match |
| 2 | Numeral grid | 608 | `HoursTab.tsx:159` | not a match (Deviation 44: three `max-sm:` classes added) |
| 3 | "This week", "Confirmed, billable", "To confirm" (muted at 0), "Unbilled" or "Not billed" | 609–612 | `HoursTab.tsx:160–163` | match (owner 6.5 h, 2.5 h, 5, $138.75; counselor "0.5 h Not billed"; prices as owner) |
| 4 | `Numeral` | 659–667 | `parts.tsx:53–62` | not a match (Deviation 44: `whitespace-nowrap`) |
| 5 | Section "To confirm", count, sub sentence | 615–618 | `HoursTab.tsx:166–169` | match, words identical |
| 6 | What "To confirm" lists | 601–602 | `HoursTab.tsx:23–28` | not a match (Deviation 9) |
| 7 | Chips "Whose hours": Mine, Everyone (owner only) | 621 | `HoursTab.tsx:172` | match; a counselor has none, also with prices |
| 8 | "Confirm all N", Check icon, toast "N confirmed · X h" | 623–632 | `HoursTab.tsx:153, 174–177` | match (seen "3 confirmed · 2.25 h"); `busy` is Deviation 13 |
| 9 | "All confirmed. The week is up to date." | 644 | `HoursTab.tsx:200` | match |
| 10 | Section "This week", count | 648 | `HoursTab.tsx:204` | match |
| 11 | "Nothing confirmed yet this week." | none | `HoursTab.tsx:212` | not a match (Deviation 10) |

###### 3. Entry rows, waiting and done

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `li` `ROW flex-wrap` | 550 | `HoursTab.tsx:75` | match |
| 2 | Day, `w-[84px]` | 551 | `HoursTab.tsx:76` | match, classes identical ("Sat, Dec 5" from the date) |
| 3 | `min-w-0 flex-1 basis-[220px]`, `Who`, sub "Service · First · note" | 552–561 | `HoursTab.tsx:77–86` | match (Everyone shows "Meeting · Sarah · …") |
| 4 | `Source`: CalendarDays 14, classes | 516–524 | `HoursTab.tsx:44–53` | match; a calendar entry reads "From your Google Calendar" (Deviation 29) |
| 5 | Flag line `text-caption ml-10 mt-1 text-warn` | 562 | `HoursTab.tsx:87–91` | match, classes identical; more than one line is Deviation 12; the two sample sentences are word for word |
| 6 | Effect, `w-[168px]`, tone | 564 | `HoursTab.tsx:93` | match; the warn level is Deviation 5 |
| 7 | `effect()` words: Not billed, No plan yet, Tracked, not billed, "$X at $Y/h" or Billed hourly, "X h over the package/month", "X h left (this month)( after)" | 407–417 | `shared/billing.ts:571–582` | match, words identical |
| 8 | `Stepper`: Less time, More time, `w-[72px]` | 526–540 | `HoursTab.tsx:55–67` | match, classes identical (45 min, +, +, − gave 1 h and "2.25 h left after") |
| 9 | Confirm, Skip (text), toast "Not counted. The meeting is unchanged." | 568–577 | `HoursTab.tsx:97–102, 195` | match; `busy` is Deviation 13 |
| 10 | Done: length `w-[72px]`, state `w-[104px]`, "Confirmed" | 581–588 | `HoursTab.tsx:108–115` | match, classes identical |
| 11 | "On INV-…" | 584 | `HoursTab.tsx:111` | not a match (Deviations 3, 38: "On a draft", "Invoiced") |
| 12 | Someone else's waiting entry, no stepper | none | `HoursTab.tsx:104–105` | not a match (Deviation 11) |

###### 4. Log time

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `Modal` "Log time", `typed={Boolean(note)}` | 688 | `billing/LogTime.tsx:168` | match |
| 2 | First row `grid grid-cols-2 gap-4`: Student, What for | 690–709 | `LogTime.tsx:170–189` | match (opens on the first student and "Essay review") |
| 3 | Second row | 710 | `LogTime.tsx:191` | not a match (Deviation 6: `grid-cols-1 … sm:grid-cols-2`) |
| 4 | Date | 711–713 | `LogTime.tsx:192–194` | not a match (Deviation 6: a date input) |
| 5 | "How long": 15, 30, 45, 1 h, 1.5 h; pressed and idle classes | 714–722 | `LogTime.tsx:195–212` | match, classes identical |
| 6 | Typed minutes | none | `LogTime.tsx:213–227` | not a match (Deviation 6) |
| 7 | Note, hint "Kept inside the firm. A family sees the date, “…” and the time.", placeholder | 725–727 | `LogTime.tsx:230–232` | match, words identical |
| 8 | Plan line "Plan · effect" and its tone | 728–730 | `LogTime.tsx:67–70, 233` | match ("20-hour senior package · 2.5 h left after", "No plan · No plan yet", "10-hour package · 1.25 h over the package", "Hourly · $138.75 at $185/h"; counselor "Hourly · Billed hourly") |
| 9 | Duplicate warning | 731–735 | `LogTime.tsx:73–77, 234` | match for today, words identical; "that day" is Deviation 14 |
| 10 | Cancel; "Log 45 min"; toast "Logged 1 h 30 min for Kevin." | 738–748 | `LogTime.tsx:163, 237–240` | match; disabled "Log" is Deviation 14, `busy` Deviation 13 |
| 11 | "Add a student first.", not set up, not read, loading | none | `LogTime.tsx:104–124` | not a match (Deviation 10) |
| 12 | In the New menu after "Schedule a meeting"; in the command bar | scope | `src/components/actions.tsx:19, 50` | match (both seen) |
| 13 | Log a meeting: "Length", hint "In minutes." | scope | `src/components/forms.tsx:811–812` | no appendix source; shows the booked 30 |
| 14 | Briefing "4 meetings to confirm as hours" to `/app/billing` | scope | `src/lib/briefing.ts:71` | match |

###### 5. Students tab

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | Section "Plans", count, sub "Hours only. Your firm’s owner sees prices and invoices." | 952 | `billing/StudentsTab.tsx:98` | match |
| 2 | Order of rows | 954 | `StudentsTab.tsx:81–93` | not a match (Deviation 20) |
| 3 | `li` `ROW flex-wrap`; `basis-[240px]`; `Who` | 963–966 | `StudentsTab.tsx:104–107` | match, classes identical |
| 4 | Sub: plan name, "· $185/h" for an hourly plan | 965 | `StudentsTab.tsx:42` | match with a rate; without one, Deviation 36 |
| 5 | `w-[220px]` block, caption, `ProgressBar` "Hours used" | 967–981 | `StudentsTab.tsx:108–117` | match, classes identical; warn level Deviation 5; the sums Deviation 21 |
| 6 | Right column `w-[170px]`: "$X overdue", "$X due Dec 15", "Nothing owing" | 982–986 | `StudentsTab.tsx:68, 118` | match (owner and prices; absent for a counselor) |
| 7 | Section "No plan yet", count, sub | 993 | `StudentsTab.tsx:125` | match, words identical |
| 8 | "Choose a plan" | 1000 | `StudentsTab.tsx:132` | not a match (Deviation 22: owner only; absent with prices) |
| 9 | "No students yet.", "No plans yet." | none | `StudentsTab.tsx:95, 99` | not a match (Deviation 10) |

###### 6. Setup and its windows

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `Columns sideWidth={380}` | 1018–1019 | `billing/SetupTab.tsx:103–104` | match |
| 2 | "Plans you sell", count, "Add a plan", sub | 1022 | `SetupTab.tsx:107–116` | match, words identical |
| 3 | Plan row: name, kind, note, `w-[88px]` students, `w-[96px]` price, "By rate", "/mo", "Edit" | 1025–1041 | `SetupTab.tsx:122–140` | match, classes identical; the five sample notes are word for word; other notes Deviation 37 |
| 4 | "Hourly rates", sub, grid `@[620px]:grid-cols-2` | 1046–1047 | `SetupTab.tsx:149–150` | match |
| 5 | "By counselor" rows, Portrait 24, `$` box `w-[92px]` | 1048–1062 | `SetupTab.tsx:151–162`, `billing/PlanModals.tsx:52–59` | match, classes identical (220, 220, 160, 140) |
| 6 | "By service" rows, placeholder "—", "Never billed", "Add a service" | 1063–1083 | `SetupTab.tsx:163–176` | match (only "Family call or email" has 120) |
| 7 | "Capturing hours": two CheckRows and hints, three selects and options | 1090–1117 | `SetupTab.tsx:183–210` | match, words identical; all save |
| 8 | "Invoices": "Payment is due", "How to pay", hint, textarea | 1119–1130 | `SetupTab.tsx:212–223` | match (a length cap added) |
| 9 | "Who sees what", sub, three CheckRows and hints | 1132–1142 | `SetupTab.tsx:225–235` | match, words identical |
| 10 | "No plans yet." | none | `SetupTab.tsx:145` | not a match (Deviation 10) |
| 11 | "Add a plan" / "Edit plan" (Name, Kind, the kind's fields, Archive) | none | `PlanModals.tsx:300–357` | no appendix source (Deviation 37) |
| 12 | "Add a service" (Name, Billable) | none | `PlanModals.tsx:361–384` | no appendix source (Deviation 37) |
| 13 | "Choose a plan" / "Change plan" / "Renew package" | none | `PlanModals.tsx:392–516` | no appendix source (Deviation 37) |

A counselor, with or without prices, reaches none of this.

###### 7. A student's Billing tab

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | No plan: Section "Billing", "Mia has no plan yet. Hours are tracked and bill to nobody.", primary "Choose a plan" (owner) | 1175–1182 | `student/BillingTab.tsx:188–195` | match; the Time section under it is Deviation 33 |
| 2 | `Columns sideWidth={340}`; `flex flex-wrap items-end justify-between gap-4` | 1192–1197 | `BillingTab.tsx:208–213` | match |
| 3 | Caption "Plan · Kind" | 1199–1201 | `BillingTab.tsx:27, 216` | match; "Hourly" alone is Deviation 43 |
| 4 | Numeral and "left of 20.0 h" / "over of 10.0 h" / "this month" | 1202–1209 | `BillingTab.tsx:217–224` | match, classes identical |
| 5 | Numeral, "tracked, not billed" / "this term", "· works out to $301.59/h" | 1211–1215 | `BillingTab.tsx:226–230` | match, classes identical |
| 6 | "Renew package" (owner, low); "Log time" quiet or primary | 1218–1223 | `BillingTab.tsx:233–238` | match (Chloe, owner: both; counselor: primary "Log time" only) |
| 7 | `ProgressBar` `mt-4` | 1225 | `BillingTab.tsx:240` | match |
| 8 | "Running low. …" | 1226–1230 | `BillingTab.tsx:35, 241` | not a match (Deviation 42; owner saw "Running low. A renewal note to Zhang Wei is drafted in your Inbox.", counselor "Running low.") |
| 9 | Section "Time", count | 1233 | `BillingTab.tsx:140` | match; what it counts is Deviation 21 |
| 10 | Time row and its two inner blocks | 1236–1238 | `BillingTab.tsx:144–146` | not a match (Deviation 44: two `max-sm:` classes added) |
| 11 | Service, CalendarDays, "Counselor · note" | 1239–1246 | `BillingTab.tsx:147–152` | match; the calendar label is Deviation 23 |
| 12 | Length `w-[72px]`; state `w-[112px]`: Confirm, "On INV-…", "Not billed", "Confirmed" | 1247–1258 | `BillingTab.tsx:153–170` | match; "To confirm" dot Deviation 11; "On a draft" / "Invoiced" Deviations 3, 38 |
| 13 | "Showing since Nov 1. Earlier time is counted in the total above." | 1262 | `BillingTab.tsx:174` | match (date worked out) |
| 14 | Section "Plan", "Change" (owner) | 1268 | `BillingTab.tsx:249` | match |
| 15 | Facts: Plan, Bills to, Since, Price, Extra hours | 1269–1277 | `BillingTab.tsx:250–258` | match; "—" with no payer is unrecorded |
| 16 | Section "Payments": "1 of 3 · Feb 2", amount, `w-[72px]` dot | 1279–1295 | `BillingTab.tsx:260–276` | match, classes identical (Paid, Draft, Later seen); other statuses Deviation 4 |
| 17 | Section "Invoices", row, "None yet." | 1296–1315 | `BillingTab.tsx:277–308` | match, classes identical; "Draft" for a number Deviation 3; a link only for an owner Deviation 45 |
| 18 | "Prices and invoices are kept by your firm’s owner." | 1317 | `BillingTab.tsx:310` | match |
| 19 | Not set up / not read / loading | none | `BillingTab.tsx:116–124` | not a match (Deviation 10) |

###### 8. Invoices tab

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | Numeral grid | 785 | `billing/InvoicesTab.tsx:234` | not a match (Deviation 44) |
| 2 | "Outstanding", "Overdue" (bad or muted), "Unbilled hours", "Paid since Aug" | 786–789 | `InvoicesTab.tsx:235–238` | match, words identical; the sums are Deviations 1, 4 |
| 3 | "Ready to invoice", count, sub | 793 | `InvoicesTab.tsx:242` | match, words identical |
| 4 | Due row | 795–799 | `InvoicesTab.tsx:246–250` | not a match (Deviation 44: `max-sm:flex-wrap`, `max-sm:basis-[220px]`) |
| 5 | "Hourly · 4 confirmed entries in November · 4.25 h", amount | 797–799 | `shared/billing.ts:719–723` | match (four entries: Deviation 7) |
| 6 | "Draft invoice", toast | 800–808 | `InvoicesTab.tsx:93–97, 251–265` | not a match (Deviation 3: "Draft made. Those 4 entries are locked to it.") |
| 7 | Section "Invoices", count, chips All, Drafts, Sent, Overdue, Paid | 814 | `InvoicesTab.tsx:272` | match |
| 8 | Invoice row | 818–827 | `InvoicesTab.tsx:277–286` | not a match (Deviation 24: `flex-wrap`, `basis-[220px]`); widths 84, 120, 96, 88 identical |
| 9 | Number column | 819 | `InvoicesTab.tsx:278` | not a match (Deviation 3) |
| 10 | "Paid" / "Due Dec 15"; status dot | 823–826 | `InvoicesTab.tsx:282–284` | match; Sending, Not sent, Part paid, Void are Deviations 4, 16 |
| 11 | `InvoiceWho` "about · to payer" | 838–851 | `InvoicesTab.tsx:297–311` | match, classes identical |
| 12 | "No invoices yet.", "None with this status." | none | `InvoicesTab.tsx:273` | not a match (Deviation 10) |

###### 9. The invoice window, edit mode, payment form, part paid

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `Modal` wide, title "INV-0040 · Sent" | 896 | `InvoicesTab.tsx:386` | match; a draft's title is "Draft" (Deviation 3) |
| 2 | Paper: firm and number | 858–861 | `billing/InvoicePaper.tsx:62–65` | not a match (Deviation 35: `shrink-0 whitespace-nowrap`; Deviation 3: "Draft") |
| 3 | "For Wu Jianguo, for Jason Wu"; "Issued Dec 1 · due Dec 15" | 862–867 | `InvoicePaper.tsx:66–69` | match, classes identical |
| 4 | Line rows, detail, amount | 870–878 | `InvoicePaper.tsx:72–80` | match, classes identical |
| 5 | Last row "Due" / "Paid" and the total | 879–882 | `InvoicePaper.tsx:87–90` | match |
| 6 | "How to pay" line | 886 | `InvoicePaper.tsx:94` | match (the firm's setting) |
| 7 | Draft line "Sending goes through Approve like every message: …" | 898 | `InvoicesTab.tsx:394` | match, words identical (Known: "from your Gmail") |
| 8 | Overdue line "21 days past due. A reminder is drafted in your Inbox, waiting for Approve." | 899 | `InvoicesTab.tsx:88–90, 395` | match (days worked out; Deviation 42 for the second sentence) |
| 9 | Footer note "A sent invoice cannot be edited, only voided and reissued." | 900 | `InvoicesTab.tsx:396` | match; "The family’s link is off." is Deviation 40 |
| 10 | Print (Printer icon) | 901–904 | `InvoicesTab.tsx:402–405` | match |
| 11 | Draft: Edit (Pencil), "Approve and send" in `SendLabel` | 905–921 | `InvoicesTab.tsx:406–418` | match; after it "Sending in 9s" and Undo (Deviation 25) |
| 12 | Sent, overdue: Void (danger), "Record payment" (primary) | 923–937 | `InvoicesTab.tsx:419–432` | match; Void asks first (Deviation 27) |
| 13 | "Turn off link" | none | `InvoicesTab.tsx:397–401` | not a match (Deviation 27) |
| 14 | Edit mode: lines, "Add a line", "Due", "Total $3,025", Delete draft, Cancel, Save | none | `InvoicesTab.tsx:448–507` | not a match (Deviation 27) |
| 15 | Payment form: "$600 owed of $600", Amount, Paid on, How; toast "$200 recorded as paid." | 926–935 | `InvoicesTab.tsx:510–558` | not a match (Deviation 26); the toast's words are the appendix's |
| 16 | Part paid: title "INV-0040 · Part paid", rows Total $600, Paid $200, Due $400 | none | `InvoicePaper.tsx:54–59, 81–86` | not a match (Deviation 41) |
| 17 | Part paid: buttons | none | `InvoicesTab.tsx:67–78` | Print and "Record payment" only; no Void (Known) |
| 18 | Void: title "INV-0038 · Void", Print only | none | `InvoicesTab.tsx:75–77` | not a match (Deviation 4); its paper still ends "Due $400": unrecorded |

As seen: voiding INV-0038 put "Daniel Kim · Hourly · 2 confirmed entries in October · 2.5 h · $400" back under "Ready to invoice".

###### 10. The parent's page

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `min-h-dvh bg-canvas px-4 py-10`; `mx-auto flex max-w-[560px] flex-col gap-6` | 1347–1348 | `src/screens/InvoicePage.tsx:74–75` | match |
| 2 | Firm name; card `page p-6 sm:p-8` | 1349–1350 | `InvoicePage.tsx:115–116` | match |
| 3 | `h1` "Aarav’s hours" | 1351 | `InvoicePage.tsx:117` | match; "…’s invoice" is Deviation 32 |
| 4 | Numeral and "left of 10.0 h" | 1352–1355 | `InvoicePage.tsx:120–126` | match, classes identical; the tone is Deviation 5; "over", "this month" Deviation 32 |
| 5 | Bar `mt-3 h-1 … bg-track`, `h-1 bg-accent` | 1356–1358 | `InvoicePage.tsx:127–129` | match |
| 6 | "Recent time", rows `w-[64px]`, service, length | 1361–1375 | `InvoicePage.tsx:134–143` | match, classes identical; up to 20 rows is Deviation 32 |
| 7 | "4.75 h used since Oct 6." | 1376 | `InvoicePage.tsx:144–148` | match |
| 8 | "Invoice", `mt-4`, the paper | 1379–1382 | `InvoicePage.tsx:151–154` | match; first name only, number and dates are Deviation 30 |
| 9 | Print | none | `InvoicePage.tsx:155–160` | not a match (Deviation 28) |
| 10 | "Questions about this page go to Sarah Lindqvist at …" | 1383 | `InvoicePage.tsx:161–163` | match |
| 11 | Logo `width={96}`, `opacity-60` | 1385–1387 | `InvoicePage.tsx:100–102` | match |
| 12 | Loading, "This page is not available" | none | `InvoicePage.tsx:79–98` | not a match (Deviation 28) |

As seen (`parentinvoice=INV-0040`, `INV-0038`, `INV-0033`, and the default): for an hourly plan (INV-0038) the page is "Daniel’s hours" with "Recent time" and no numeral, bar or "used since" line (unrecorded). INV-0033 reads "This link does not work. Ask your counselor for a new one." (Deviation 40).

###### 11. Firm → Signing out

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `Section id="firm-security"`, "Signing out", sub, `scroll-mt-20` | 1401 | `firm/SigningOut.tsx:15, 47` | match, words identical |
| 2 | `grid gap-4 sm:grid-cols-2` | 1402 | `SigningOut.tsx:48` | match |
| 3 | "Sign out after no activity for": 15 minutes, 30 minutes, 1 hour, 4 hours | 1403–1410 | `SigningOut.tsx:49–56` | match (shows 30 minutes) |
| 4 | "Always ask for the password after": 12 hours, 24 hours, 7 days | 1411–1417 | `SigningOut.tsx:57–63` | match (shows 12 hours) |
| 5 | CheckRow "Warn one minute before", hint, `mt-2` | 1419–1421 | `SigningOut.tsx:65–67` | match |
| 6 | "See the warning" | 1422–1424 | none | not built, as the rule requires |
| 7 | Not set up, loading | none | `SigningOut.tsx:28–39` | not a match (Deviation 10) |

Under Invitations, above Student sign-ins. A counselor opening `/app/firm` gets Today.

###### 12. The idle warning and the sign-in cover

| # | Element | Appendix | Build | Result |
| --- | --- | --- | --- | --- |
| 1 | `role="alertdialog"`, `aria-label="Signing out soon"`, float classes | 1451 | `src/components/IdleWarning.tsx:68` | match, classes identical (520px at x 460, y 24; 358px at 390) |
| 2 | Top-layer holder around it | none | `IdleWarning.tsx:67` | not a match (Deviation 34) |
| 3 | "Signing you out in 60 seconds" | 1453 | `IdleWarning.tsx:70` | match |
| 4 | "No activity for … What you typed stays on the page." | 1454 | `IdleWarning.tsx:26–29, 71` | match (the preview's 90-second limit reads "30 seconds"; the minutes come from the setting) |
| 5 | Screen-reader line | none | `IdleWarning.tsx:73–75` | not a match (Deviation 34) |
| 6 | Primary "Stay signed in" | 1456–1458 | `IdleWarning.tsx:77–79` | match |
| 7 | At zero: the cover, the page still mounted | 1440–1444 | `src/components/SessionLapsed.tsx:52–82` | match: "Sign in again", "You were signed out. Sign in as sarah@alderandvine.example to carry on: what you typed is still here.", Password, "Sign in", "Not you? Sign out" |
| 8 | 20-second countdown, `proto:idle` | 1434–1436 | none | not built, as the rule requires |

As seen with `idle=1`, pointer still: the warning came 28–31 s after the last input and the cover at 88–92 s, for an owner, a counselor and a counselor with prices, at both widths. With a Log time window open and a note half typed, the warning was inside that window's top layer and the topmost element at its own centre; the cover came over the window; after signing in the cover went, the window was still open and the note still read as typed. The parent's page showed no warning in 50 s.

###### What the prototype fakes

None shipped. No `ProtoBar`, `stopFor`, `proto:idle`, "See the warning", `draftSophia`, literal `'u'`, written date or 20-second countdown is in `src/`, `shared/`, `server/` or `api/`. `'u'` appears only as the preview's own account id in `preview.tsx`.

###### Role rules as seen

- **Counselor, no prices.** Across every screen and window at both widths, the text held no "$" amount and no "INV-". Hours reads "Billed hourly" and "Not billed"; Students has no rate and no right column; a student's tab has Plan, Bills to and Since, then "Prices and invoices are kept by your firm’s owner."; no "Choose a plan", "Change" or "Renew package". No invoiced entry is on a counselor's screens in the sample, so "Invoiced" (`BillingTab.tsx:164`, `HoursTab.tsx:111`) was read in the source, not seen.
- **Counselor, `prices=1`.** Amounts, rates, the right column, Price, Extra hours, Payments and Invoices (with numbers) appear, read only: no Invoices or Setup tab, no "Choose a plan", "Change" or "Renew package", and an invoice row is not a link.
- **Someone else's waiting entry** (Ethan's, as a counselor): "To confirm" dot, no button.
- **Parent.** Date, service and length only; no note. "for Aarav", "for Jason", "for Daniel": first name only. No sidebar and no link into the app. An hourly invoice's own lines read "1.0 h at $160", as the appendix's data does.
- **Student** (`/me` and `/s#x`, both widths). Nothing about money, plans or invoices. The only difference `studenthours=1` makes is one line, "3.25 h left".

###### 390px, measured in the DOM

No page scrolls sideways (document width 390 on every screen and window). No text sits outside the viewport and no two pieces of text overlap, by text-range rectangles, on Hours, Invoices, Students, Setup, three students' tabs, Firm and the parent's page. Every clipped line found has an ellipsis (the `truncate` lines of the appendix). Rows wrap as the `flex-wrap` rows do.

- **A student's tab, fixed plan, for an owner or a counselor with prices:** the numeral breaks inside itself, "31.5" over "h" (Emily) and "41.0" over "h" (Grace): two lines, 78px wide, 64px tall. Classes identical to the appendix (1212). Deviation 44 says a numeral's figure never breaks inside itself at any width.
- **The idle warning over an open Log time window:** the warning is y 24–154 and the window starts at y 123, so it covers the window's top 31px; the title starts at y 150.
- **Select boxes cut with no ellipsis.** Plan windows: Kind shows "Fixed packag" (147px box); a fixed plan's month boxes show "De" and "Ma" (70px box); "Bills to" cuts "Chen Chih-hao (Dad)", "Wang Xiaoyan (Mom)", "Lin Mei-ling (Mom)" (147px box, 143–162px of text). Log time's first row, the appendix's own two columns: "College list research" (154px of text), "Family call or email" (144px), "Application review" (139px) in a 147px box.
- **Setup, "Plans you sell":** the name's column is 85px; "comprehensive" and the kind beside it run 68px past it ("…package Prepaid" 32px), touching no other text. Rows are tall and "How to pay" scrolls (Known).
- **Plan name box:** cut for four of the five plans (Known). At 1440 it also cuts "Junior and senior comprehensive" (236px of text, 202px of room); Known names phone width only.
- Invoice window footers wrap to two lines; edit-mode lines wrap to three rows; the payment form stacks; nothing cut.

###### Unrecorded differences and defects

1. `src/screens/counselor/student/BillingTab.tsx:227` (also `:219`): at 390px a fixed plan's numeral breaks as "31.5" / "h" for an owner and a counselor with prices. Deviation 44 says no numeral breaks at any width; `parts.tsx:57` has `whitespace-nowrap`, this one does not.
2. `src/components/IdleWarning.tsx:68`: at 390px the warning covers the top 31px of an open window (measured with Log time open).
3. `src/screens/counselor/billing/PlanModals.tsx:333` (Kind), `:179` (month), `:494` (Bills to), and `src/screens/counselor/billing/LogTime.tsx:172, 181`: at 390px the shown choice is cut with no ellipsis. Known records only the Name box.
4. `src/screens/counselor/billing/PlanModals.tsx:330`: at 1440px the Name box cuts "Junior and senior comprehensive". Known says phone width.
5. `src/screens/counselor/student/BillingTab.tsx:255`: an hourly plan saved with no rate reads "Price $0 an hour" (seen after choosing "Hourly" for Mia). The appendix's own expression (1274); Deviation 36 removes the same "$0" on the Students tab only.
6. `src/screens/counselor/billing/InvoicePaper.tsx:88` with `InvoicesTab.tsx:108`: a void invoice's paper still ends "Due $400".
7. `src/screens/counselor/billing/InvoicesTab.tsx:32`: which chip holds the new statuses is not recorded: "Sent" lists Sending, Not sent and Part paid; a void invoice is only under "All".
8. `src/screens/InvoicePage.tsx:117–118, 144`: for an hourly plan the parent's page is titled "…’s hours" with "Recent time" but has no numeral, bar or "used since" line. Deviation 32 does not describe it.
9. Words with no appendix source and not named in the Deviations list: the "Ready to invoice" lines for plans that are not hourly, "· X h past the package/month", "· paid up front", "· due Dec 15", "· December" (`shared/billing.ts:712, 726, 734, 740`); "Draft made." and "Draft made. That entry is locked to it." (`InvoicesTab.tsx:95–96`); "Length" / "In minutes." (`src/components/forms.tsx:811`).
10. `src/screens/counselor/billing/parts.tsx:39`: a student who is not in the list has an empty name; the appendix (448) falls back to the first name.
11. `src/screens/counselor/student/BillingTab.tsx:253`: "Bills to" reads "—" when the plan has no payer; the appendix always has one.

#### Rules review 3, whole branch (`billing` at `9e8a881` against `main`)

Read only. Nothing in the repository was edited by this review.

**Result.** All 11 rules hold as written. No must-fix. Two should-fix items, both about correctness of money (rule 3 and the invoice status), and the notes below. Findings that are a way to read, change, bill or send what should not be: none at must-fix or should-fix; 4 notes, kept out of this log.

##### What was run

- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run test:notes`: passed (every script, the last reporting 65 of 65).
- `npm run test:outbox`: passed (all 31 safe-default checks).
- `git diff main...billing` read for every file named in the brief; `supabase/migrations/20261215000022_billing.sql` read in full, line by line.
- `queue_message` and `cancel_message` diffed against the versions they replace (`20261215000015_meeting_notices.sql`, `20261129000001_dispatch.sql`): only the billing changes the migration's comment names.
- Two in-memory probes of the whole migration chain (PGlite, built as `scripts/test-billing.ts` builds its database, kept outside the repository): 248 checks as a counselor, a second firm's owner and counselor, a signed-in person in no firm, the anonymous role and the service role. All 248 held.
- Not run: `npm run build`, `check:bundle`, anything that calls a model or writes to the linked project. Nothing was opened in a browser, so the sign-in cover, the warning and the 390px layout were read as code, not seen.

One thing to check before the pull request: when the checks finished, `git status` showed 12 files under `docs/billing/fidelity/` modified and not committed. They were written a few minutes before `test:notes` started here, no script under `scripts/` names that folder, and typecheck and lint write no images, so they appear to come from another process working in the same folder at the time. This review did not touch or restore them.

##### Rule by rule

**1. Money and time by code; no model; no amounts in a prompt, a log or the assistant's tools. Holds.**
Whole cents and whole minutes throughout (integer columns with checks). Each entry line is rounded once (`round(rate * minutes / 60)` in `draft_invoice`, `amount()` in `shared/billing.ts`). No billing file imports a model client, calls `/api/ai`, or writes a log line (grep over every billing file: none). `server/agent/tools.ts` drops both billing kinds from `list_recent_messages` and from the assistant's copy of the caseload; billing's notes are put on the browser's data only and never reach the server's caseload. The facts sent with a draft (`src/lib/facts.ts`) take pending approvals without the reminder queue, so a billing note's text is not among them. Undo of an invoice makes no draft that a prompt could read. `/api/translate` takes only an assistant proposal's id.

**2. A counselor's token reads no money. Holds.**
Probed with "Counselors see prices" off: nothing from `invoices`, `invoice_lines`, `payments`, `time_entry_amounts`, `billing_rates`, `student_plan_terms`, `plan_templates`, `invoice_links`, `meeting_counselors`; no `pay_text` or `invoice_counter`; `billing_overview` carries no rate, price, invoice, number, pay text or template; the answers of `log_time`, `confirm_time_entries`, `edit_time_entry`, `skip_time_entry` and `confirm_meeting_entry` carry no rate and no invoice number; every internal helper (`billing_rate_for_`, `billing_entry_json_`, `billing_invoice_json_` and the rest) is refused; the invoice's outbox row, a reply to it, and the `billing:` rows of `reminder_skips` and `reminder_edits` are not read; the counselor cannot turn the switch on. The switch is read inside `billing_overview` and `billing_amounts_`, never in the browser. A dispatch run answers counts only.

**3. Nothing counted or billed twice. Holds for the indexes and for repeats; see should-fix 1.**
Unique indexes: one entry per meeting, one per calendar event per counselor, one live line per entry, one number per firm, one live invoice per plan and due key. Probed: sync twice, "Log a meeting" twice, the same calendar event twice, a second draft of one key, approve twice, the same payment id twice, a line naming an entry twice or an entry the draft does not hold, void then reissue. Each made one or was refused. `draft_invoice`, `approve_invoice`, `void_invoice` and `record_payment` take a row lock before they check.

**4. An invoice goes out only through Approve. Holds.**
`approve_invoice` is the only caller that `queue_message` accepts kind `invoice` from; it forces the channel, the student, the parent and the kind, and strips `trigger`, `dedupeKey` and `taskId`. A billing message is an owner's, to a parent, with trigger `approved` only. Direct writes to `outbox` stay revoked. Nothing in the feature calls a transport: `getTransport` is called in `server/dispatch.ts` alone, after the allowlist and pinned-address checks, and the link is made only for a row being sent.

**5. A sent invoice is never edited. Holds.**
Probed: `save_invoice_draft`, `delete_invoice_draft`, `approve_invoice` and `cancel_message` are refused once sent; an invoiced entry refuses edit and delete from its counselor and from an owner; void gives the entries back and a payment forbids it; no signed-in role can write `invoices`, `invoice_lines`, `payments`, `time_entries` or `time_entry_amounts` directly.

**6. A family never sees a note; students see nothing about money. Holds.**
`invoice_page` selects date, service name and minutes only; the probe's page held neither entry's note. `/api/student` adds only `hoursLeft` (`leftMinutes`, `perMonth`, a strict shape), only through `student_hours_left`, which answers null unless the switch is on. A signed-in person in no firm reads no billing row and is refused by every function.

**7. The parent's link. Holds.**
32 random bytes, base64url; only the SHA-256 is stored; the secret is made by the dispatcher and goes only into the copy handed to the transport; the stored row keeps `{{invoice_link}}`; the error text is stripped of links before it is logged or stored. The route goes through `server/http.ts`, POST only, 1,024 bytes, limited by address, by secret and by prefix (keys hashed before they are stored), misses counted per address. A malformed secret, an unknown, revoked, expired, draft, void and archived link all answer the same 404 with the same words (probed at the database: each is null). The page answers: firm name, student's first name, counselor's name, hours, recent entries while the switch is on, the invoice's number, payer name, dates, lines, total and paid, and the pay text. `/invoice` sends no referrer (`vercel.json`, `public/_headers`).

**8. The migration. Holds.**
One new file; no earlier migration is in the diff. Row level security is on for all 13 new tables. No security-definer function in `public` is without `search_path`. No billing function is executable by `anon` or `public`. Each callable function checks the caller's firm and role itself; the three server-only functions are granted to the service role alone.

**9. AGENTS.md. Holds.**
No key, token or real address in the diff (addresses are `.example`; the only "keys" are test placeholders). No `import.meta.env` or `process.env` added to client code. `package.json` changes only the `test:notes` line; the lock file is unchanged. Every new table, function and route action is in `docs/access.json` (the access check passes). Not in the diff: `src/lib/calendarSync.ts`, anything under `server/google/`, the Meet and Zoom files, the essay files; `forms.tsx` gains the one line the scope allows. `server/log.ts` is given nothing by the new files.

**10. Automatic sign-out. Holds, as code.**
One watcher: `MemberIdleWatch` around `RequireFirm` for `/app` and `/student/:id`, and `/me` for a student; none on `/s`, `/invoice` or the public pages, and the watcher's `who()` is null for anyone not signed in. Limits come from the firm's settings, the shortest until read. `endSessionHere` ends the session with `scope: 'local'`; the installed auth library removes the local session before it calls the server, so being offline does not leave the session behind. Tabs follow through the shared `out` key and wait for one another's saves. The cover is a modal `<dialog>` that prevents `cancel` and reopens on `close`. The password sign-in path is unchanged apart from `markSignIn()`. Not seen in a browser by this review.

**11. No mention of Claude or an AI as author. Holds.**
The six commit messages carry no co-author or "Generated with" line. In the diff the only matches are checks that test for the absence of a model call and the names of existing server files.

##### Findings

**1. Should fix (rule 3). Changing a student's plan to Hourly bills again the hours a package already covered.**
`draft_invoice`'s `hours:` branch (`supabase/migrations/20261215000022_billing.sql`, lines 1790–1809) takes every confirmed, billable entry of the student from the plan's start through last month, whatever plan was in force when the hours were worked. Hours used inside a package (or under a fixed plan or a retainer) stay `confirmed`, since only extra hours are ever locked to an invoice. "Change plan" (`src/screens/counselor/billing/PlanModals.tsx`, line 423) keeps the current plan's start date by default and lets the owner pick a template of another kind. So a package changed to Hourly makes "Ready to invoice" list, at the hourly rate, hours the family already paid for in the package's price. Probed at the database: a 10-hour package invoiced at its price, then an hourly plan with the same start, drafted a second invoice for the same 2 hours at $185. `dueFor` in `shared/billing.ts` gives the same answer, so the screen offers it. The build log's "Known and accepted" covers a plan chosen afresh making its package or payments due again; it does not cover this.

**2. Should fix. An invoice whose send failed never reads Paid.**
`billing_invoice_status_` (migration, lines 942–943) and `invoiceStatus` (`shared/billing.ts`, lines 652–653) test `failed` before `paid`. `record_payment` accepts a payment on a failed send, and an invoice with a payment cannot be voided, so an invoice paid in full stays "Not sent" for good; it is also never Part paid or Overdue, so no overdue note is ever drafted for it. Probed: paid in full, shown `failed`. With the allowlist as it is, every invoice to a family outside it fails to send, so this is the usual case, not a rare one. `docs/billing/README.md` says "Paid: Payments reach the total", which the code does not do here.

**3. Note. An approved invoice whose outbox row is gone reads "Sending" and takes no payment.**
`invoices.outbox_id` is `on delete set null`, and a null outbox status is read as `sending` (migration, line 944), which `record_payment` refuses. Probed. Nothing on this branch deletes an outbox row by itself, so it needs a later retention job or a hand edit to happen; void is the only way out when it does.

**4. Note. A to_confirm entry can be confirmed for a day that has not come.**
`sync_meeting_entries` moves a waiting entry to its meeting's new day (migration, lines 1127–1130), and `confirm_time_entries` has no check on the day, where `log_time`, `edit_time_entry` and `confirm_meeting_entry` each refuse a future one.

**5. Note. A draft whose lines are edited to $0 can be approved and then never reads Paid.**
`draft_invoice` refuses a zero total; `save_invoice_draft` and `approve_invoice` do not, and Paid needs a total above zero.

**6. Note, recorded in part. A plan chosen afresh also makes a retainer's month due again.**
"Known and accepted" names the package and the payments; `retainer:<month>` is keyed by the plan's row in the same way.

**7. Note (docs). `docs/billing/README.md` says a meeting's counselor "is the person who scheduled the meeting".**
A meeting made before the migration, or by the assistant, goes to the firm's earliest owner (`billing_meeting_entry_`; Deviation 2 in the build log). The README does not say so.

**8. Note (docs). `docs/BUILD_LOG.md`, "Where it stands", still says Phase 6 remains.**
It has to be brought up to date, with the last reviewers' reports, before the pull request.

**9. Note, recorded. "Approve and send" says "from your Gmail"** while email goes through Gmail only with `TRANSPORT_EMAIL=gmail` (Known and accepted).

##### Must fix and should fix, most serious first

- Must fix: none.
- Should fix 1: a plan changed to Hourly bills again the hours its package covered (finding 1).
- Should fix 2: a failed send that is paid in full never reads Paid, and is never Overdue (finding 2).

### For Aaron and the essay branch

Every line changed in a shared file. Expect a merge in the first three if the essay work lands first; keep both sides.

- `src/components/Layout.tsx`: the lucide import gains `Clock` and `Receipt`; one entry in `places` after Documents; `places[6]` added to the phone's More sheet; `import { useBilling } from '../services/billing'` and one `useEffect` after `watchNoticing` (reads billing, then makes the entries of ended meetings).
- `src/App.tsx`: `import Billing` and the route `billing` after `documents`.
- `src/components/actions.tsx`: the action `time` ("Log time", `Clock`) after `schedule`, its window, and "seven" in the first comment.
- `src/lib/briefing.ts`: the key `hours`, the optional input `meetingsToConfirm`, one line. `src/components/today/Briefing.tsx`: reads the count and passes it.
- `src/components/forms.tsx` (Log a meeting): the "Length" field, the length in the summary line, and one call to `billing.confirmMeeting` after the save.
- `preview.tsx`: three imports and the block that installs the in-memory billing backend.
- `package.json`: the billing checks appended to `test:notes`.
- `scripts/test-access.ts`, `scripts/test-isolation-offline.ts`: the billing tables and functions added to the sweeps.

From Phases 4 and 5:

- `src/components/Layout.tsx`: `useIdleWatch()` and `MemberIdleWatch` (the one place the idle watch starts, with `<IdleWarning />`). `src/App.tsx`: a pathless route with `MemberIdleWatch` around `RequireFirm`, so `/app` and `/student/:studentId` share one watcher; the routes inside are only indented. `src/screens/student/Me.tsx` calls `useIdleWatch()`.
- `src/components/SessionLapsed.tsx`: the cover sits in a native `<dialog>` opened with `showModal()`, so it is above a window that was open when the session ended. `src/components/unsaved.tsx`: a count of typed, unsaved work (`unsavedWork`), which the sign-out waits for, up to 5 seconds.
- `src/App.tsx`: the public route `/invoice`. `src/screens/counselor/Firm.tsx`: `<SigningOut />` under Invitations and the part `security`.
- `src/store/session.ts`: `markSignIn()` on sign-in and `endSessionHere()`. `src/store/store.ts`: `writesInFlight` and `writesSettled`; no activity line for a skipped billing note.
- `src/lib/deviceData.ts`: the four `platinum.idle.*` keys are cleared with the rest. `src/lib/exportData.ts`, `src/services/exportDownload.ts`: the billing files, for an owner only.
- `shared/outbox.ts`, `shared/rowContracts.ts`, `shared/emailSubject.ts`, `src/types.ts`, `src/lib/conversations.ts`, `src/lib/activityLine.ts`, `src/lib/derive.ts`, `src/lib/reminders.ts`: the kinds `invoice` and `billing_note`. `server/agent/tools.ts`: the assistant is given neither kind.
- `shared/dispatch.ts`, `server/dispatch.ts`: the `{{invoice_link}}` placeholder, filled as the email is sent.
- `shared/studentApi.ts`, `server/studentLink.ts`, `api/student.ts`, `src/services/studentHome.ts`, `src/screens/student/StudentView.tsx`, `preview.student.ts`: `hoursLeft`, only when "Students see hours left" is on.
- `api/google.ts`: the action `billing_suggestions`. `server/timeouts.ts`: its limit.
- `vercel.json`, `public/_headers`, `scripts/check-headers.ts`: `/invoice`, with the student link's headers. `api/student.ts`: the action `invoice_page`, before anything of a student's is read. `server/http.ts`: `DEFAULTS` and `missingFor` are exported.
- `src/data/repo.ts`: a queued or cancelled billing message comes back with no activity line. `server/phoneGateway/jobs.ts`: no activity line for a billing note sent by phone. `preview.backend.ts`: the same in the preview.
- For the essay editor: `keepSignedInWhile` in `src/services/idle.ts` takes a function that says a save is on its way, so the idle sign-out waits for it. The essay autosave does not call it yet: its save goes straight to the database and its in-flight flag is private to each editor, so the one call has to be made in `src/screens/counselor/essay/EssayEditor.tsx`, in the effect that sets the autosave timer: `const release = keepSignedInWhile({ pending: () => session.dirty || session.snapshot.save === 'saving', settle: () => session.leave() })`, with `release()` in that effect's cleanup.

## Essay workspace: `main` merged in (Dec 6, 2026)

`origin/main` at `d4c124b` (meeting transcripts, parts 1 and 2: 51 commits) was merged into `essay-workspace`. Twelve files conflicted; both sides' behavior is kept in each.

- **The essay migration has a new number.** `main` brought `20261215000021_meeting_transcripts.sql` and `20261215000022_transcript_drafts.sql`, so `20261215000021_essay_workspace.sql` is now `20261215000023_essay_workspace.sql`. Its contents are unchanged and it is still NOT pushed. Nothing in it and nothing in main's two files names the same table, function, trigger or policy, so the order between them does not matter. The entry below was written before the merge and still says `…000021`: read it as `…000023`. The billing branch's `20261215000022_billing.sql` now collides with main's `…000022` and needs a later number before it is pushed.
- **`api/documents.ts`** holds the file, essay and transcript actions together. The per-person and per-address limits are the essay workspace's (400 and 1,600 per five minutes, counted for this route alone), because an open Google Doc essay asks every five seconds; the recording and upload actions keep main's further per-action limits. Body caps are per action: 400,000 bytes for the essay workspace's actions, 160,000 for `transcript_paste`, 20,000 for everything else (main's cap; before the merge this branch allowed the file actions 400,000).
- **`src/components/Layout.tsx`**: the recorder bar is on every page, including an essay's full-height page, where it sits above the document and takes no room while nothing is recording.
- **`docs/CLICK_THROUGH.md`**: main's steps keep 66 to 91; the essay workspace's steps are now 92 to 110.
- **`docs/ACCESS.md`** was written again from the merged `docs/access.json` (`npm run docs:access`).
- `server/prompts.ts`, `src/screens/Legal.tsx`, `src/screens/counselor/Today.tsx`, `scripts/test-access.ts`, `package.json` and `docs/OVERVIEW.md` hold both sides' lines.

## Essay workspace (branch `essay-workspace`, from `main` at `29dfc14`)

One lead and a team of agents, in six phases. This entry is updated at the end of every phase so another agent can carry on. Nothing here was pushed to the database: migration `20261215000021_essay_workspace.sql` is NOT pushed. Not run: `test:ai`, `test:agent`, `test:isolation`, anything with `ALLOW_LINKED_WRITES`.

**The reference** is `design/reference/essay-workspace/` (four mock pages and a README), brought in from the branch `claude/project-thread-98cj2y` as the first commit.

**The dependency.** William said yes in this session to the open-source core of Tiptap. On the registry on 2026-12-05 every `@tiptap/*` package to be used is 3.35.1 and MIT. It is installed in Phase 2, not before.

**Google's current API, read on 2026-12-05** (developers.google.com/workspace/docs/api): a write lands as suggestions with `writeControl.writeMode: SUGGEST`; comments are `insertComment`, and reply, resolve and reopen are `addCommentReply`; `acceptSuggestion` and `rejectSuggestion` exist; `documents.get` returns comments and suggestion threads with `commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED` (which needs `suggestionsViewMode=SUGGESTIONS_INLINE` and `includeTabsContent=true`); `requiredRevisionId` answers 400 when the doc moved on; limits are 300 reads and 60 writes a minute for one user, 3,000 and 600 for the project. Comments made through the Drive API are not shown anchored in Docs, so comments go through the Docs API. Google's pages do not say whether a second account under `drive.file` can open a doc the first account's app created without the file picker: that is tried in Phase 2.

### Phase 1. Contracts, the migration, links and sizes (lead alone) — done

- **Migration** `20261215000021_essay_workspace.sql`, add only (the remote list ended at `20261215000020` on 2026-12-05, read with `npx supabase migration list --remote`, read only). `documents`: `google_doc_owner`, `google_doc_revision`, `google_doc_checked_at`, `essay_prompt_kind`, `essay_limit_unit`, and `essay_deadline` (see decisions). `essay_versions`: source also `google`, `body_rich`, `name`; functions `add_essay_version_rich` and `name_essay_version`. New tables `student_stories`, `essay_plans`, `essay_points`, `saved_comments`, `workspace_links`, `essay_reviews`, `essay_review_items`. `essay_comments.review_id` (a chat message can point at a review). `tasks.essay_id`. `agent_proposals` accepts the kinds `plan_note`, `essay_chat`, `essay_step`, `story`, `follow_up`. `agent_messages.essay_id` (a message keeps the mode it was sent in).
- **Who writes.** Members read the new tables for their firm (the essay ones as the essay itself may be read). Plans, points, stories, links and reviews are written by the server only, after reading as the caller; so a member cannot set the assistant's marks, the built summary or a Google column by hand. `saved_comments` is a member's own, by row level security. Students reach nothing directly.
- **Contracts** `shared/essayWorkspace.ts`: the editor's document (`EssayDoc`: paragraphs with runs, and locked blocks, each with where it sat in the Google Doc), `cleanText` (open insertions out, open deletions in), the Docs write requests Platinum ever sends, the plan, points, the build's output and result, stories, link groups, reviews and their items, the queue item, the five stages and `essayStage`, the address helpers (`readPeek`, `readCompare`), and the signatures for Workers A to D. `shared/essayWrite.ts`: the write guard `assertOwnWrite` and `assertSilentShare`.
- **Links** `server/essays/links.ts`: `linksFor(viewer, kind, id)` for a member (their own client) and, narrowed, for a student; `addLink`, `removeLink`. Route actions `links`, `link_add`, `link_remove` on `POST /api/documents` (no new route file: the twelve-function limit).
- **Sizes** `control-sm` in `src/index.css`; `size="sm"` on `Button`, `LinkButton`, `IconButton`, `SegmentedControl`, `FilterChips`, `Tabs`. `Layout.tsx`: on `/app/students/:id/essays/:id` and `/app/students/:id/stories/:id` the sidebar is a 56px strip of icons and the page is not held to 1040px. No other screen changed: `test-screens`, `test-a11y` and `check-contrast` pass untouched (the segmented control's pinned class string is kept as it was).
- **The switch** `ESSAY_DOCS` in `server/env.ts` (`platform.essayDocs()`, on only when exactly `on`), `.env.example`, and `SERVER_ENV` in `vite.config.ts`.
- **Checks** `scripts/test-essay-workspace.ts` (58, in `test:notes`): the write guard, the clean text, the address, the stage, links in both directions and narrowed for a student. `test-access` (2,015) and `test-isolation-offline` (1,253) know the new tables and functions. `docs/access.json` and `docs/ACCESS.md` have every new table, function and route action. `database.types.ts` by hand.
- **Decisions.**
  - *The next step is a task.* `tasks.essay_id` (one added column, a trigger keeps it to an essay of the same student), so reminders and Today already know it. The store's whole-row task save never sends the column, so the app works without the migration; the server sets it when a step is made.
  - *The stage mapping from PR 81's status values* (`essayStage` in `shared/essayWorkspace.ts`): no text and no plan page → Not started; no text and a plan page with content → Planning; `final`, `submitted` → Final; `revising`, `waiting_on_student` → Revising; `not_started`, `drafting`, `needs_feedback` with text → Drafting. Whose turn: `waiting_on_student` → the student, `needs_feedback` → the counselor.
  - *`essay_prompt` was already a column*, so none was added. *`essay_deadline` was added* though the prompt's column list does not name it: `New essay` asks for a deadline, and an essay with no college (the Common App personal statement) had nowhere to keep one.
  - *A removed point stays as a row* (`essay_points.removed_at`), so a later build does not bring it back.
  - *An essay's chat is PR 81's unanchored `essay_comments`*, so the review card is a comment row with `review_id`.
  - *Server actions live on `POST /api/documents`* (members) and `POST /api/student` (students).

### Phase 1, after its review — done (`8bf5fc4`)

A fresh rules reviewer read Phase 1, and the migration (still not pushed), the link functions and the write guard were tightened after it. How they stand: `tasks.essay_id`, the prompt kind, the limit's unit and the essay's deadline are set on the server and kept through a whole-row save; the review a chat message is the card of is named by the server, and a review's card and items are of the review's own essay; a `related` pair is one row whichever end it was made from; removing a link reads both ends as the caller; a review's edits go out as suggestions only, and a person's own comment has its own kind of write (`comment`), so a student can comment; an essay moved to another student takes its plan, points and reviews with it and its links go. Four trigger functions are in `docs/access.json`. The Phase 2 rules reviewer read all of this again (below).

Still open from that review: the route for a story's page (Phase 3); the build must write a `uses` link for a point that names a story (Phase 4); `buildOutput.points[].source` must be cut to 600 characters before it is stored (Worker D's brief); the `sm` text button, segmented control, tabs and chips do not all have 10px side padding (size pass, Phase 6).

### Phase 2. The essay page, the editor and its link to the Google Doc — done

Nothing of Phase 2 is committed yet; it is all in the working tree. `npm run typecheck`, `lint`, `test:notes`, `test:outbox` and `build` all pass on the tree as it stands (2026-12-05, late).

Added, with William's yes: Tiptap's MIT core, pinned at 3.35.1 — `@tiptap/core`, `react`, `pm` (ProseMirror), `extension-document`, `-text`, `-bold`, `-italic`, `-underline`, `-strike` and `@tiptap/extensions` (undo, placeholder). Licence read in each package: MIT, no paid or hosted part. Highlight, link, font and size, the comment anchor, the suggestion and the locked block are Platinum's own marks and nodes in `src/components/essays/editor/schema.ts`, so `extension-highlight` and `extension-link` (and linkifyjs) are not installed.

Workers, one line a round:
- Worker 2 (Opus), `src/lib/essayProgress.ts`, `essayQueue.ts`, `essayCheck.ts`, `essayPattern.ts`, `scripts/test-essay-lib.ts`: round 1 asked for distinct repeated words in the count and final essays out of the queue; accepted after round 1 (171 checks).
- Worker 3 (Opus), `src/components/essays/workspace/{EssayPage,LinkedButton,GoogleDocFrame,StudentPhoneEssay,stage}.tsx`, `scripts/test-essay-shell.ts`: round 1 asked for the reference's turn pill, unfilled `Linked` and `More`, one shared stage-dot mapping, "1 new" only off the Chat tab; accepted after round 1 (75 checks). Opened in the browser by the lead since: the save caption is `min-w-33` and no longer cut ("Saved to Google Docs" is 133px), and `Linked` and `More` are the quiet colour the reference draws, not the accent.
- Worker B (Fable), `shared/essayMerge.ts`, `scripts/test-essay-merge.ts`: round 1 asked for two type fixes, `heldBack` and `applyDeferred`; accepted after round 1. The lead changed one rule later: a paragraph where I hold a comment waits like one where I hold a suggested edit (88 checks).
- Worker 1 (Opus), `server/google/fakeDocs.ts`, a hook in `fakeDrive.ts`, `scripts/test-fake-docs.ts`: round 1 read by the lead; round 2 asked for Google's real shapes for comments, suggestion threads, replies and `suggestionResponses`; accepted after round 2 (121 checks).
- Worker A (Fable), `shared/essayDiff.ts`, `scripts/test-essay-diff.ts`: a fresh worker rewrote the file from what was on disk. Round 1 accepted after the lead read every line (335 checks, 600 random documents a run). It found and fixed ten faults in the inherited file, the worst being that untouched text between two changes was retyped. The table of every control and its request is `CONTROL_REQUESTS`. What it assumes about Google is listed at the top of the file; three things it does not handle (indents Google sets on a list, a link's own underline, numbering restarting beside an existing list) are brought in by the next read.
- Worker 4 (Opus), `src/components/essays/editor/{Toolbar,WordTracker,SelectionBar,PromptLine,CommentCard,SuggestionCard}.tsx`, `scripts/test-essay-chrome.ts`: round 1 accepted after the lead read the toolbar and opened it in the browser (88 checks). Changed by the lead: the row now folds by what really fits (it starts wide and folds a level at a time while anything is cut off, before the browser paints) because the summed widths were 20px out at 1440px; the font menu is wide enough for "Times New Roman"; the held caption does not wrap.

Lead's own pieces:
- **The editor**, `src/components/essays/editor/`: `schema.ts`, `convert.ts`, `paste.ts`, `suggesting.ts`, `marks.ts`, `types.ts`, `useEssayEditor.ts` (commands, keys, counts, Check, read aloud, find and replace, zoom), `editor.css`, `EssaySurface.tsx`. In a Google Doc new words are stamped Times New Roman 12 so a read equals what was sent.
- **Google**, `shared/essayGoogle.ts` (a `documents.get` answer to the editor's document, with where each block sits), `shared/essayDocsApi.ts` (every call, each behind the write guard; shared so the preview and the tests run the same code), `server/google/docs.ts` (the connection), `server/essays/doc.ts` (`essay_doc_read`, `_write`, `_make`, `_share` and `copyEssayDoc`), wired in `api/documents.ts` and listed in `docs/access.json`. The documents route's body cap is 120,000 bytes (an essay's write). Google gives no address on a comment or suggestion, only a name and "is the reader", so authors are shown by name; a version's author is Drive's last modifier matched to the caller or the student, else nobody.
- **The sync**, `src/components/essays/docSync.ts`: one write at most every 3 s and after a 1.5 s pause in typing, each naming its revision; refused because the doc moved on, it reads again and redoes the difference; a check of Drive's version every 5 s and a read only when it moved; nothing while the tab is hidden; a 429 backs off to 60 s and says Reconnecting; unsent changes are kept on the device and merged back in after a reload. `scripts/test-essay-sync.ts` (58 checks) walks all of it against the invented Google with a clock moved by hand, and `copyEssayDoc` making nothing, one, and one from two at once.
- **What is held**, `shared/essayHeld.ts` and `src/components/essays/workspace/held.ts`: a held suggested edit lives in the editor's document, a held comment is an anchor there (id `held-…`) and its words on the device. Neither is ever written (`withoutHeld` strips both), neither shows as unsaved, both survive a reload. When someone else changes a paragraph that holds one, it is carried onto their copy when their change lies wholly before or after its words; otherwise the paragraph waits. **Until Phase 4 the held comments' words are only on the device; Phase 4 moves them to `essay_review_items`.**
- **The page**, `src/screens/counselor/essay/EssayWorkspace.tsx` in place of PR 81's `EssayEditor.tsx` (deleted): the shell, the toolbar, the prompt line, the surface, the selection bar, the comment box with saved comments (`src/services/savedComments.ts`), the cards, the conflict picker, the comparison bar with PR 81's word difference (`?compare=a..b`, opened from a chat edit line), Find and replace, the More menu, the share dialog (the student's Google address, correctable; the doc is shared first and nothing is shared if Google refuses), Name this version, Move to Google Doc, Focus, the blank Plan tab, and `useEssayDocument.ts`, which decides where the essay is kept. A new essay from the Essays tab opens this page on `?tab=plan&new=1` and its Google Doc is made once. `src/services/essayLinks.ts` reads links from the server.
- **The preview**: `preview.essayDocs.ts` puts the invented Google behind the page (`&docs=move`, `&docs=off` keep essays in Platinum; `__essayDocs.other(id, text)` has the student type in the doc).

Walked by the lead in headless Chrome at 1440px (no console errors): typing in Suggesting makes a held suggestion and writes nothing; Check marks and counts ("2", "1 repeated start · 1 crutch word"); a selection shows the bar and "1 selected of 169"; a comment is held and its card opens beside the words; Editing writes ("Saving…", then "Saved to Google Docs") and the tracker moves; the student typing in the doc arrives in place and the save line says "Kevin is writing"; the More menu, the Linked list, the blank Plan tab; the rail folded shows every toolbar group in the row.

**Later in Phase 2 (2026-12-06).**

- Worker (Opus), the Chat tab at the rail's sizes, `EssayThread.tsx`, round 1: accepted with lead changes. Bubbles 14/20, 8 by 12, 12px radius, at most 85%; a one-line box that grows to six lines, Enter sends, Shift+Enter is a new line, an IME's Enter never sends. Lead after reading the diff: only the messages scroll and the box stays at the bottom of the rail; the unsent line sits above the box under the hairline; the edit line reads as the reference does ("Kevin edited · 42 added, 11 cut · Compare", the time in its title); "Seen 9:22 PM" when it is the student who has seen it; the box's faint words say who reads it ("Message Kevin about this essay", "A note for your firm" while the essay is not shared) and the audience line is only read out.
- Worker (Opus), the Styleguide section "Essay workspace", round 1: accepted as returned. Real components from plain props; static samples, each captioned so, for the pieces with no component yet.
- **The student's side** (lead). `essay_get` answers `doc: { url }` for a Google Doc essay, the address built from the doc's id and nothing else about the doc; `essay_save` is refused for one (`essay_in_google_doc`). `src/components/student/StudentDocEssay.tsx`: at 768px and over, the page shell with the doc framed edge to edge and `Chat` and `Plan` in the rail; under 768px the three tabs, with `Essay` the latest copy read only and `Open in Google Docs`. It lies over the student's column. `Plan` and `Next step` say one line until Phases 3 and 4 fill them; the phone opens on `Essay` until `Next step` has content (the reference opens on `Next step`). An essay kept in Platinum still opens PR 81's page. Checks: test-student-platform (+5). Preview: `&studentdoc=1`.
- **Today's check** (lead). `essay_docs_check` (`server/essays/doc.ts`, in `docs/access.json`): the caller's own Google Doc essays, the 20 looked at longest ago, each on the caller's own connection; one cheap call says whether a doc moved and only a moved doc is read and copied; a doc that fails is marked and passed over; a lost connection stops the check. Today calls it once a page load and never waits for it. Checks: test-essay-sync (+6).
- **From the lead's side-by-side with the reference:** the mode control and the size stepper are bordered, the comment and link icons are the reference's shapes.
- **Flows walked in the preview** (screenshots in `docs/essays/screens/`): flow 1 (new essay: a doc is made, the draft is empty, the rail is on the blank Plan tab with the outline and `Write the plan`; it still starts from the old add-essay form, since the `New essay` dialog is Phase 3, and `Write the plan` is off until Phase 3); flow 6 (header 48px at 12, toolbar 40px at 60, items in the given order with the tracker last, 169 to 176 words as typed, column 680px, rail 320px); flow 7 as far as Phase 2 reaches (Suggesting makes a held suggestion and Google's copy is unchanged, Check marks 2 and counts 2, `Linked` opens its list; the story peek is Phase 3).
- **Fidelity screenshots** in `docs/essays/fidelity/`: `main-reference-1440.png` and `main-built-1440.png`, close-ups `main-top-reference.png` and `main-top-built.png`, the built page at 1280 and 390, `phone-reference-390*.png` and `phone-built-390-*.png`. The mock's own script is not in the repository, so the reference is rendered in its default state by taking its `sc-if` branches as their placeholders say.

**Phase 2 review, round 1 (2026-12-06).** A fresh rules reviewer and a fresh fidelity reviewer read the tree. After the rules reviewer, how the pieces stand (each with a check in `test-essay-sync.ts`, now 85, or `test-essay-docs.ts`, now 57):

- **Leaving the page.** The sync copies the document at the moment the page is left and sends from that copy; the editor is not asked again once it is going away, and a document with no paragraph is never taken as the person's own or written.
- **A write that is answered "nothing written" round after round** waits longer each round (to a minute), typing does not shorten the wait, and after three rounds the page says "This change could not be written to the Google Doc. It is kept on this device, and Platinum keeps trying."
- **A paragraph that waits** (the caret rests in it, or something is held in it) is measured against the copy the person is looking at, so a second change by the other person is not shown as a paragraph both changed. One the other person deleted is left out of a write until the person picks.
- **A comment someone anchors in Google Docs** on words they did not change is not a conflict with typing in that paragraph (`shared/essayMerge.ts`).
- **Sharing.** The address a doc was shared with is kept (`documents.google_doc_shared_with`, a server-only column added to the migration, which is still not pushed) and comes back as `kept.sharedWith`. Stopping takes that address's access away whatever is typed in the box; sharing with a different address takes the old one's away; a doc share that cannot be recorded is taken back; if the essay's own share fails after the doc's, the doc's is taken back. A counselor whose connection cannot change the doc is told who can, and neither button works for them. `essay_doc_share` also answers to the `ESSAY_DOCS` switch.
- **Signing out** tells the sync to forget: the copy on the device goes and leaving the page keeps and sends nothing.
- **Suggested edits in an essay kept in Platinum** are kept on the device with the other unsent work and put back on the next load while the essay still says what it said. So a counselor opens every essay in `Suggesting`, wherever it is kept. The document saved beside a version is the essay without what is held.
- **The route's limits** are sized for the watch: 400 requests a person and 1,600 an address per five minutes, the address counted for this route alone.
- **A doc that is made and cannot be used** (its first write fails, the essay cannot be pointed at it, or another press got there first) goes to the trash of the Drive it was made in (`discardEssayDoc`, a new kind of write in the guard, a counselor's own connection only). No doc is made while the database has no Google columns.
- **The migration's essay move** clears the marks that named the student the essay came from (`saved_by_student_id`, `author_student_id`, `settled_by_student_id`), so the move goes through.
- **A write request's field mask** names only the fields the editor sets.
- **Dated copies** are spaced: while a doc is written or watched, at most one every two minutes; two minutes after the writing settles the page reads once in full and that read keeps the copy at once, as do opening the essay and Today's check.
- **Left as it is, on purpose:** with `ESSAY_DOCS` switched off after an essay was moved to a doc, the essay is read only in Platinum for the counselor (from the last copy) and the student still writes in the framed doc; the text lives in the doc, so Platinum does not start a second copy of it. A suggestion someone makes in Google Docs on a paragraph the counselor is typing in is still a paragraph both changed.

**Known and left for the size pass (Phase 6):** the counselor's essay page under 768px (the header's items overlap at 390px; the designed phone screen is the student's).

**Phase 2 review, round 2 (2026-12-06).** After the first round's fixes a second fresh pair read the tree.

- Worker (Opus), the fidelity reviewer's round 1 list, `Toolbar.tsx`, `CommentCard.tsx`, `SuggestionCard.tsx`, `EssaySurface.tsx`, `editor.css`, `EssayPage.tsx`, `GoogleDocFrame.tsx`, `LinkedButton.tsx`, `EssayThread.tsx`, `StudentDocEssay.tsx`: round 1 accepted with lead changes (short labels on the saved-comment chips, the counselor's name in the student's chat box, the rail opening over the middle under 1024px, the card beside the words at every width: at `Fit` the page is drawn smaller for as long as a card is open, so the lines still break where they do in the doc).
- **Words in a paragraph that waits** (the caret rests in it while someone else changes it, or both changed it and nobody has picked): the page no longer says "Saved" while the person's own words there are not in the doc, the copy on this device is kept, and a reload shows the paragraph both ways again and does not write the person's copy over the other's. Checks: test-essay-sync (88).
- **A lost Google connection while an essay is open** leaves the editor showing what it shows; the last copy is used only to open an essay. **A doc Google cannot open** (in the trash, or no longer the counselor's to open) opens from the last copy, with a line saying so.
- **A long paste** fits: an essay write takes up to 1,200 requests and 400,000 bytes.
- **Move to Google Doc** saves what is typed first and is refused when that cannot be saved; the dialog says the new doc is not shared with anyone yet. A student who has the essay open in Platinum's editor when it is moved is told to copy what they typed and reload.
- **Sharing from the Files list.** For an essay that is a Google Doc, stopping there stops the doc's sharing first (and says so if it cannot); starting is done from the essay's page, which asks for the address. An essay whose doc is shared cannot be filed under another student until the sharing is stopped (the migration, still not pushed).
- **Known and left:** a write whose answer is lost and which the person then types past is shown as a paragraph both changed, with their own earlier words as the other side (nothing is lost; they pick). Comments and suggested edits not yet sent live on the device only: signing out, another browser, or the student saving a new version of an essay kept in Platinum drops them, and ones made before `Move to Google Doc` do not follow the essay into the doc; Phase 4's reviews are where they get a home on the server. A version whose formatted copy is over 400,000 bytes is not saved.

- Fidelity round 2 (fresh reviewer, Fable): mismatches on the cards, the toolbar's folding, the phone and the comparison. Fix worker (Opus), `CommentCard`, `SuggestionCard`, `Toolbar`, `EssaySurface`, `editor.css`, `EssayPage`, `StudentPhoneEssay`, `WordDiffView`, `EssayThread`, `essayCheck.ts` and their tests: round 1 accepted as returned.
- Fidelity round 3 (fresh reviewer, Fable): 25 points. Fix worker (Opus), the nine small ones (the cards' shadow, the long-sentence tint, the comparison's face and colours, the plain caption, one tone in the toolbar, 6px corners, Check's fixed hover text, the margin count and comment mark colours, the phone header): round 1 accepted as returned. Lead: the comparison bar at 36px, its caption ("imported", "by Kevin"), the time alone on a chat message of today, `Send review` as the mock's link. The rest is Deviations 6, 18, 21, 23 (reworded to what was measured) and 29 to 37. Three rounds are used; the phase is committed with those recorded.

| Piece (round 3, after the fixes) | Result |
|---|---|
| Header, turn pill, save state, Linked, More, rail toggle | matches |
| Toolbar at 1440px: order, sizes, separators, colours, corners | matches |
| Toolbar as it narrows | Deviations 21, 33 |
| Paper: 680px column, type, margin counts, prompt line | matches at 1440 and 1280; Deviation 34 at 1024 with the rail opened |
| Comment box, comment card, suggestion card | Deviations 18, 29 |
| Check marks | matches; Deviation 31 for the threshold |
| Version comparison | matches; Deviation 37 |
| Rail frame, tab strip, folded strip, Chat tab | matches |
| Student on a laptop (framed doc) | matches the Sizes text; the mock has no drawing |
| Student on a phone | Deviations 4, 23, 35, 36 |

**Carried to later phases:** `Accept`, `Reject`, `Reply` and `Resolve` on an item that is in the doc (Phase 4's settle action).

**A student's own Google connection is not built.** Under `drive.file` an app sees only files it made or that the person opened with it, per person, so a student's connection could not open a doc the counselor's connection made without Google's file picker; it cannot be tried here without real accounts, which this run may not use. So for now students write in the framed Google Doc, as the prompt allows. For William: try it once with two real accounts before a student connect flow is built.

### Phase 3. The plan page, stories, links and the student's Essays tab — done, one fidelity round

- Worker 6 (Opus), `src/components/essays/workspace/{PlanPage,StoryPicker,StoryView}.tsx`, `scripts/test-essay-plan-ui.ts`: round 1 accepted with lead changes (the bar's 16px side padding as in the reference; every 44px-tall touch target also 44px wide).
- Worker 7 (Opus), `src/components/essays/workspace/{StudentEssaysFrame,EssaysView,StoriesView,NewEssayDialog}.tsx`, `scripts/test-essay-list-ui.ts`: round 1 accepted as returned. Column widths are the reference's (148/104/96/60/200/124/12), not the prompt's table: the reference decides layout.
- Worker 5 (Opus), `DocPeekFrame.tsx`, `EssayPeekView.tsx`, `LinkPicker.tsx`, `LinkedButton.tsx` (story wording, removing a link made by hand), the peek branch of `StoryView.tsx`, `scripts/test-essay-links-ui.ts`: round 1 accepted with lead changes (the remove icon at 16px like every other icon).
- **Lead.** The server: `server/essays/{stories,plan,facts,workspaceActions}.ts`, `server/student/workspace.ts`, eleven actions on `/api/documents` and six on `/api/student`, all in `docs/access.json`. The browser: `EssaysTab.tsx` rewritten as the two views with the view, grouping and filter in the address; `New essay` (the three things the store does not carry go through `essay_details`; "Start from" carries the other essay's own text over and links the two); `usePlanDoc.tsx` (the plan page: `doc=plan`, `Save plan`, `@` and `Link a story`, the Assistant row, notes at the end of the page); `StoryDoc.tsx`, `StoryPage.tsx` and the route `/app/students/:studentId/stories/:storyId`; `DocPeek.tsx` (`?peek=story:<id>`, `?peek=essay:<id>`); adding and removing a link from the `Linked` list; the command bar finds essays by name (the open student's first) and the open student's kept stories; the student's plan page (`StudentPlan.tsx`), with no Assistant row.
- **What a save keeps.** A plan page is saved over the page as it was read and put together by paragraph with what someone else saved since; the row is written only as it was read, and a save that does not say what it was read as is refused over a page with words. A story is saved a moment after typing stops, from the words as last typed (never from an editor already taken down, never empty over written); a failed save is tried again and on leaving; a save refused because someone else changed the story takes their paragraphs in beside the person's own. Unsaved plan words ask before the tab closes or the person goes elsewhere.
- **What a student is sent.** A story they may not see is plain words on the plan page, and a note the assistant added says only "A note from the assistant", never where it came from.
- **The old Essays tab's side panel** (a pasted draft and the feedback drafted from it) is gone from the tab, as the reference has no place for it. Feedback waiting for approval still shows in the Inbox; an old link to `?tab=essays&essay=<id>` opens the essay's page. Giving a handout from a template is no longer offered on this tab.
- Fidelity round 1 (fresh reviewer, Fable): 39 points. The Plan tab's were Phase 4's (built there). Fix worker (Opus), 18 points in `EssaysView`, `StudentEssaysFrame`, `StoriesView`, `StoryView`, `DocPeekFrame`, `LinkedButton` and their tests (row fill and the buttons over a row, the columns as the table narrows, the stage bar, the summary's right side, the segmented controls, the empty filter under the headers, the story peek's header, source line, `Used in` rows and spacing, the Linked list's card): round 1 accepted as returned. Lead: the plan page's note as one block with its caption above, "Not saved", the comparison on the paper column. Recorded: Deviations 25 to 28. No second fresh review was run for this phase; Phase 6's acceptance pass covers these screens.
- **Left in this phase:** the student's essays in Platinum's own editor (`StudentEssayEditor.tsx`) have no Plan tab yet, only the ones in a Google Doc do; stories in the command bar are the open student's only (stories are not in the store).

### Phase 4. The plan, reviews and the assistant — done

- Worker D (Fable), `shared/essayBuild.ts`, `scripts/test-essay-build.ts`: round 1 accepted; the lead's `server/essays/build.ts` keeps a counselor-marked assistant line that a later build no longer names (the worker's function would have dropped it).
- Worker C (Fable), `shared/essayReview.ts`, `scripts/test-essay-review.ts`: round 1 accepted as returned.
- Worker 8 (Opus), `PlanTab.tsx`, `scripts/test-essay-plantab-ui.ts`: round 1 accepted as returned.
- Worker 9 (Opus), `Review.tsx`, `scripts/test-essay-review-ui.ts`: round 1 accepted with lead changes (`Send review` as the mock's link; the card's button says `Open` for a counselor and `Go through them` for a student). The invented Google's comments and suggested edits were the lead's (`server/google/fakeDocs.ts`).
- **Lead, built.** The build and the scan (`server/essays/build.ts`, prompts in `server/essays/prompts.ts`, output shapes in `shared/essayAi.ts`), points and the step, the student's read of the built plan and `I finished this step`; reviews (`server/essays/reviews.ts`): `Send review` in one write, the items following the doc at every read, settle from Platinum; the review card and the opened review on both sides (`useReviews.tsx`); what the lists are told when a review or a step is finished (`server/essays/facts.ts`). Offline checks: `test-essay-plan-build` (58), `test-essay-reviews` (50).
- **Decisions.** A step with no date is due in a week (a task needs a date). Held comments and suggested edits stay on the counselor's device until `Send review`, which sends them in that one request; nothing held is stored on the server. A review of an essay kept in Platinum is stored as sent, with no doc to write. A student settles items in Google Docs. The summary and the goal have no trace to a span of the page; they are bounded by length and the echo guard. The preview's build is a stand-in with no model. After `Send review` the editor drops the held marks and the next read of the doc brings them back as the doc's own.
- **One assistant, two jobs** (lead). `server/agent/essayMode.ts`: the read tools both modes get (`get_essay_plan`, `compare_essay_versions`, `get_essay_reviews`, `get_essay_chat`, `get_student_stories`, `get_student_essays`, `get_links`), essay mode's analysis tools (`get_essay_selection`, `check_prompt_fit`, `check_plan_coverage`, `find_story_overlap`, `cut_map`, `run_check`) and its five proposals (a plan note, a chat message, a next step, a story, a follow-up for Today). `server/agent/run.ts` checks the mode before anything is written (the essay must be the caller's to read and the thread's student's), offers the mode's tools, answers a tool the mode does not have without running it, and passes every essay-mode answer through the echo guard, seeded with all the student's essays and the words selected in the editor; if those essays cannot be read the turn is refused. A message keeps the essay it was sent in (`agent_messages.essay_id`), shown as "In <essay>" in the history. The five essay proposals are left out of the Inbox and accepted in the essay's Assistant tab (`src/screens/counselor/essay/EssayAssistant.tsx`): a plan note lands on the plan page, a chat message fills the chat box, a step sets the step, a story is added to the bank, a follow-up becomes the counselor's task with a link back. Two new structured outputs, `promptFit` and `storyOverlap` (yes/partly/no and yes/no, no prose about the essay's words).
- **PR 81's AI tab is removed**: `EssayAiPanel.tsx`, and on the server `essayAngles`, `essayGuide`, `essayChanges` and `essayDismiss` with their prompts and outputs (`server/essays/ai.ts`, `server/essays/prompts.ts`, `shared/essayAi.ts`). AI comments already stored are still shown. The echo-guard checks that pointed at them now point at essay mode (`scripts/test-agent-adversarial.ts`, 78 checks) and the plan page's two buttons (`scripts/test-essay-ai.ts`, 49).
- **The Chat tab's timed reads** (lead; no Worker 10 round, the piece was small): `useChatPolling.ts`, every 5 seconds for a counselor and 10 for a student while the tab is on screen and the page visible, nothing otherwise. A counselor's read is a filtered read of the chat under row level security; a student's is the new action `essay_thread_since` on `POST /api/student`, which answers a count only, and the essay is read again when there is something new.
- Assistant-tab worker (Opus), `AssistantTab.tsx`, `scripts/test-essay-assistant-ui.ts` (49): round 1 accepted as returned.
- **Rules review of Phase 4** (fresh reviewer). Changed after it: an essay-mode answer is refused when the student's essays cannot be read for the echo guard, and the selected words are part of the guard; `check_plan_coverage` reports the marks of the last scan and runs none (no assistant tool changes the built plan); `get_links` is held to the thread's student; the few words a tool names a place by go to the model on one line; `Send review` treats an essay as a Google Doc only when it has both the doc and its owner; the prompts say that a plan's summary and points are also shown to the student; a sample essay in the styleguide no longer names a real college. Left as it is: the plan page's two buttons may ask the model a second time on one unit of the allowance (as before this run); "Common App" stays as the name of the application.
- **Not built in this phase:** a Plan tab for a student's essay kept in Platinum (the student's plan is on the Google Doc page only); `Show in the essay` inside the framed Google Doc (the opened review shows the words around each item); Today's own check that runs the scan (the scan runs when a member opens the essay).

### Phase 5. The queue — done

- Worker 11 (Opus), `QueueView.tsx`, `scripts/test-essay-queue-ui.ts` (56): round 1 accepted; the lead made the row stack under 576px of list (name, line and date on the left, the button on the right), since the reference's four columns do not fit a phone.
- **Lead.** `Essays` in the sidebar between Messages and Documents, as the reference has it, and among the command bar's places (essays and stories were already found there by name). `/app/essays` is `src/screens/counselor/EssayQueue.tsx` on `essayQueue()`. The facts for every student come in one request, the new action `essay_queue` on `POST /api/documents` (`essayFactsForAll`: each student's essays read as the caller, archived students left out, at most 80 students a read, and the page says so past that). `Read` and a press on the row open the essay, `Reply` opens it on Chat, `Set a step` on the Plan tab. `Draft a reminder` opens the existing `Write a message` window for that student with a first line made by code ("Hi Maya, a reminder about “Why Halden”, due Jan 5."); what the counselor writes there is a draft that waits for Approve like any other. No model call on the page.
- The preview's queue has three invented things waiting so each group shows.

### Deviations (what was designed, what was built, why) — kept up to date

1. **Filter chips.** The mock draws `All`, `Needs you`… as rounded pills; "Sizes" says a pill is used for one thing only, whose turn it is. Built: the app's text chips (`FilterChips size="sm"`), because the prompt decides rules and a second pill shape would break that one.
2. **The page's margin.** "Sizes" gives 56 + 1064 + 320 at 1440px (no margin); the mock has an 8px margin at the top and right. Built: the app's own 12px page margin, as on every other screen, so the middle is 1052px at 1440px.
3. **An eighth link group.** The prompt names seven groups for `linksFor`; a link made by hand that is neither "uses" nor "started from" needs somewhere to show, so there is `Related`.
4. **The phone's title.** The mock draws the essay's name at 22px; "Sizes" forbids anything over `text-section` on these screens. Built: 18/26.
5. **Suggesting changes words only.** Google's suggesting also proposes style changes and paragraph breaks. Built: in `Suggesting` the format controls are off and Enter does nothing, because a held suggestion is stored as words (quote and replacement).
6. **A card beside the words.** At 1440px with the rail open the margin beside the 680px column is 186px, narrower than a 280px card (the mock's card runs under the rail). Built: while a card or the comment box is open the column moves left so the card sits beside the words, and moves back when it closes. At 1280px there is not room for both even then, so the column also narrows (680px to 586px) and its text is drawn smaller while the card is open.
7. **Zoom in the More menu.** The prompt lists `Zoom` as one item; the app's menu has no submenu. Built: four items, `Zoom: Fit`, `Zoom: 100%`, `Zoom: 125%`, `Zoom: 150%`, the current one marked.
8. **Version history in Google Docs.** Google has no address that opens a doc's version history. Built: the item opens the doc, with one line under it saying where the history is ("In the doc: File, then Version history.").

9. **Card corners.** The mock's comment card and `Linked` list have 10px corners; the tokens are 8 and 12. Built: the card at an arbitrary 10px, the list at the 12px token.
10. **`Accept` is not filled.** The mock fills it; one filled button per screen is the rule, and the Chat tab's is `Send`. `Send review` is the medium-weight link the mock draws; the dialog it opens has the one filled button.
11. **No "her".** The mock writes `Ideas from her notes and profile` and `Pull in her stories`. Built with the student's first name ("Ideas from Maya’s notes and profile"), since the product never guesses a pronoun.
12. **The plan page has no toolbar row.** The mock shows none: formatting is on the selection bar and the keys, and `Link a story` is on the selection bar and after `@`.
13. **With `ESSAY_DOCS` off after a move.** The prompt says the same editor then saves to Platinum. Built: an essay already moved to a doc is read only in Platinum (from the last copy) and the student still writes in the framed doc, because the text lives in the doc and a second copy in Platinum would part from it.
14. **The peek's inset.** The mock's peek sits flush to the top, right and bottom with its own shadow. Built: the student peek's floating page (12px in), the one shadow the app already has.
15. **Under 1024px.** "Sizes" keeps the 56px side rail and the right rail as a column down to 768px. Built: the app's own shell (the bottom bar it has on every screen under 1024px), and the right rail opens over the middle, because a 320px column would leave under 400px for the essay.
16. **The selection bar in `Suggesting`** shows `Comment` only (with Deviation 5: a suggestion is words, so the style buttons would do nothing).
17. **Comments made before this branch** (PR 81's, kept by a quoted passage and not by a place in the document) are listed in the rail and are not marked in the text. The words being commented on are not marked while the comment box is open; the mark appears when the comment is saved.
18. **A close button on each card.** The mock's cards have none; a card that covers the margin needs a way to put it away without acting on it. `Resolve`, like `Accept` (Deviation 10), is not filled. A card for something not sent yet shows "Not sent yet", `Save this comment` and `Remove` in place of the mock's `Resolve`/`Reply` or `Accept`/`Reject`, which belong to an item that is in the doc.
19. **Hover text for keys** uses the key symbols (⌘B) where the mock spells them out.
20. **Menus** (More, the style and font lists) use the app's 36px rows, not the mock's 32px.
21. **A narrow toolbar.** As the row narrows it folds in steps so it stays one line of 40px: Highlight and Link move into More formatting (window about 1366px with the rail open), the tracker's bar goes (1300px), `Comment` and `Check` lose their words (1280px), the mode button loses its word (about 1167px), and last the font's name is cut short (1024px with the rail opened).
22. **A student's essay kept in Platinum** still opens on the page PR 81 built (`StudentEssayEditor.tsx`); the designed student screens are built for an essay in a Google Doc.
23. **The phone's header** is 102px tall (the mock: about 106px): the title is the app's 18/26 on one line (Deviation 4), `Essays` is a 44px touch target drawn as its 18px line, and the due date is not repeated beside the count.
24. **In the preview only,** `Open in Google Docs` is plain text: the preview's doc has no address a link could open.
25. **The plan page's and a story's type.** The mock sets the plan page at 16/26 and a story at 18/28. Built: both in the app's one letter role, 17/28, so there is no new size.
26. **Two controls on an essay row.** The mock's row has none; the prompt asks for `Plan` and `Peek` at the row's right end on hover or focus. Built as the prompt says: while a row is hovered they sit over the end of `Last change`.
27. **Dates in the Essays table.** The mock's group heads are all ink and its `For` cell is one line. Built as the prompt says: a group due within 14 days and not all final has its date in the warn colour, and the deadline is the `For` cell's second line when the table is not grouped by deadline.
28. **A caption on each `Linked` row.** The mock's row is the link alone. Built: an essay's stage, or "In the draft" / "Planned" for a story, at the row's right, since the prompt asks the list to say whether a story is in the draft yet. A link made by hand has a remove control on hover; the mock has none.
29. **A box for a new comment.** The mock marks the words and opens the card at once; built, `Comment` opens a small box (the quote, the text, the saved-comment chips, `Cancel`, `Comment`) and the card appears once the comment is made, so an empty comment is never held. The chips are the counselor's own saved comments, five to start with (the mock shows three).
30. **`Comment` is dimmed with nothing selected.** The mock draws it at full strength; a comment needs words to be about.
31. **A long sentence is marked past 35 words.** The mock's example marks one of 24; the threshold is `essayCheck.ts`'s and was not changed for this page.
32. **The link dialog's controls are 40px,** the app's shared dialog, where the rest of the page is `sm`.
33. **At 1280px with the rail open** the toolbar is 892px, 12px under the width at which `Comment` and `Check` keep their words (Deviation 2's margin), so they are icons there.
34. **At 1024px with the rail opened** the rail is a 320px column and the essay's column is the 636px that is left, with no margin; the mock has no drawing under 1280px.
35. **A student's phone, the Essay tab,** is the latest copy, read only, with `Open in Google Docs`: a student writes in the Google Doc itself (no student connection to Google is built), so the mock's bottom bar (Undo, B, I, U, `Comment`, the count) has nothing to act on. The count is in the header.
36. **A student's phone, the Chat tab,** uses the rail's bubbles and box (sender above the bubble, 8/12 padding, 44px box) where the phone mock draws its own (sender below, bordered bubble, 48px box), and its edit line is the counselor page's ("You started the essay · 169 added · Compare") where the mock says "You edited the essay · last night, 84 words changed".
37. **The comparison's words** are in the reference's face at 18/28 with the reference's green and red; a draft whose Google Doc sets another font or size breaks its lines differently in the comparison than in the draft.
38. **The review card** has its title, time and counts on one caption line as the mock does; a suggested edit in the opened review shows the struck and the new words together under a caption ("Suggested edit", "Suggested removal", "Suggested insertion"), which the mock does not draw. A student settles a review's items in Google Docs, not from Platinum (no student connection to Google); the opened review says so. For an essay kept in Platinum the student reads the review and answers in the thread.
39. **The assistant's proposals in the Assistant tab.** The mock draws each as a story with a title that opens the peek and two links, `Send to chat` and `Add to the plan`. Built: each proposal is one of five kinds under its kind's name ("A note for the plan", "A message for the chat", "A next step", "A story", "A follow-up for Today"), with the one link that accepts it and `Dismiss`; once decided, a caption says what happened. The title is not pressable. Why: the prompt's five propose tools each make one thing with one place to go. The links are 24px high (the mock's are 16px) so they can be pressed.
40. **The Plan tab has controls the mock does not draw**: `+ Add a point`, `Change` on the next step, Rename / mark / Remove on a row's hover, `Set a step` when there is none, and `Version history in Google Docs`. Why: the prompt asks for each of these actions and the mock shows no place for them. The blank tab shows the 14-day dots where the mock has one caption. The built line says a date ("saved Dec 6 · checked against today’s draft") where the mock says "just now" and "the draft". A step's due date is a month and day ("due Dec 1"), and its edge and caption are amber only when it is late.
41. **The review card** uses the app's card radius (12px) and hairline colour at both sizes; on a phone its bar is 4px and its caption 13px (the phone mock: 6px and 12px). The opened review and the `Send review` dialog are not in the reference; they follow the Reviews description in the prompt.
42. **The queue on a phone** stacks each row (name, line, essay and date on the left, the button on the right); the reference draws only the laptop's four columns. One read covers at most 80 students with essays; past that the heading says only the first are shown.
43. **The Chat tab's timed read.** For a counselor it is a filtered read of the chat under row level security, not a server action; for a student `essay_thread_since` answers a count and the essay is read again when it is not zero. It brings new items; a change to an old one (resolved) shows at the next full read.
44. **Not built:** a Plan tab for a student's essay kept in Platinum; `Show in the essay` inside the framed Google Doc; a scan started from Today (it runs when a member opens the essay); `check_plan_coverage` reports the last scan's marks and does not run one.
45. **The turn pill** follows the open step when there is one ("Kevin’s turn · due Dec 8") and the essay's status otherwise; its date is a month and day where the mock says a weekday.
46. **The queue's and the student views' headings** use the app's view-heading role (15/22 semibold) for the title and the group heads; the mock has 22px and 13px. The page keeps the app's own inset and sidebar (search, More, the assistant and the account are the app's, and the current page is marked with a dot).
47. **The folded rail** leaves a 40px strip of three icons so a tab can be opened in one press; the mock's toggle hides the rail entirely.
48. **A new essay's Plan tab** has no "Last 14 days" until the essay has a version. The plan bar says "Saved today" where the mock says "Saved just now".
49. **The draft's type** is the doc's own (Times New Roman 12 by default) drawn at a zoom that fits the 680px column, so it measures about 17px on 30px lines, and the doc's own empty paragraphs are drawn as blank lines; the mock has 18/28 with 14px between paragraphs.
50. **Inside a student**, the page above the Essays view (the name, the buttons and the tabs) is the app's existing student page, not the mock's shorter header, so the view starts lower.
51. **The story peek** has the title as a field and a checkbox for "<name> can see this", so a story can be changed where it is read; the mock draws both as text. In `Linked` the first row's remove shows when the list opens, because the row takes focus.
52. **Small measures left as they are:** the "not sent yet" line is a 36px row (the mock: one 18px caption line); `Set aside` is 24px high where it holds the `Open the plan` link; 4px between a sender's caption and the bubble (the mock: 2px); borderless `sm` buttons are 2px narrower than the mock's, which carry a transparent border.
53. **The student's phone**: the chat shows the two "opened" and "seen" lines the app already had; the step card has the step's words as its title with no second line; the plan card lists the points with their marks; "Your other essays: …" is not shown.

**Fidelity, Phase 4 (fresh reviewer, 17 points).** Fixed: the Assistant tab was padded twice (now the reference's 16px); the review card's `Open` is the mock's plain link and the student's `Go through them` an outlined button; the card's caption reads "Review · sent by you, 8:05 AM · …" for a counselor and "Review · <name> · …" for the student; the assistant's input is 14px with 10px padding; the pattern line reads "Only you see this: on Nov 30, …"; the blank tab's sentence is the darker secondary colour. The rest is Deviations 39 to 41. Screenshots: `docs/essays/fidelity/p4-*.png`. One round was run for this phase.

### Phase 6. The docs, the rulebook, the acceptance pass — done, one acceptance round

- Worker 12 (Opus), `docs/OVERVIEW.md`, `docs/CLICK_THROUGH.md` (steps 38 to 84), `docs/student-api.md`, the wording of `src/screens/Legal.tsx` (still marked Draft): round 1 accepted as returned. Reading the code for the docs it noticed two faults, both fixed by the lead: a Google Doc's dated copies (source `google`) were not in the browser's list of version sources, so they would have been left out of the page; and the first day's dot on the 14-day line opened nothing.
- **Lead.** `AGENTS.md`: the student platform and the essay workspace in the Product paragraph, the rule about messages that never leave Platinum, the rules of this run, Tiptap on the Stack line. The rule "no student action starts a model call" is written for the essay workspace, with the one older exception named (a student's uploaded file is sorted when the firm sorts files automatically).
- **The size pass** was done screen by screen inside each phase's fidelity rounds rather than as one pass at the end; what changed is listed under each phase's fidelity line. Not done as a separate pass at 1280px and 1024px for the student views and the queue beyond what the acceptance reviewer measured.
- **The editor library in the browser files.** All of `@tiptap/*` and ProseMirror as used, bundled on their own and minified: at most 397 kB (124 kB gzipped). The app's main file is 2,210 kB (651 kB gzipped) with it.
- **The acceptance pass: one round of the three allowed.** One fresh fidelity reviewer and one fresh rules reviewer read the whole branch. Changed after the rules reviewer: the echo guard reads each essay's current version even when another essay has more than 400 copies; a proposal's "why" and a story's "from" are checked like its words; a story's title, the plan's summary and goal and a step's words go to the model on one line; the lists read the newest versions when there are more than the limit; a note's own source line is not sent to a student. Recorded and left: a build that finishes while a counselor is changing a point in the same seconds writes the build's rows (the scan is guarded against this, the build is not); a point's source is matched loosely to the page; a review of an essay kept in Platinum is stored without checking its quotes against the current text; if the doc is written and the review's row then fails to save, the comments are in the doc without a card; the student's side shows a doc's address when the switch is turned off after a move; `Move to Google Doc` writes the essay's current text through the counselor's connection (the counselor's own action); sharing goes to the address the counselor types. The rules reviewer's report is not copied here because the repository is public; it is in the run's report to William. Changed after the fidelity reviewer: the Plan tab's Due fact now reads the essay's or its college's deadline; the turn pill follows the open step; an empty paragraph follows the notes added to the plan page. The rest is Deviations 45 to 53. A second and third round were not run.
- **The nine flows** (from the acceptance reviewer's walk; screenshots `docs/essays/fidelity/accept-*.png`): 1 matches. 2 matches. 3 does not match in the preview: `Pull in …’s stories` adds a note, the other two buttons call the server and the preview has none; they are covered by offline checks (`test-essay-ai`) and wait for William's check with the real model. 4 does not match as walked: the three facts were not all shown (fixed afterwards, not walked again) and a new essay has no 14-day block (Deviation 48). 5 matches. 6 matches. 7 matches. 8 matches on each side; the preview's counselor and student are separate stand-ins, so the card was not followed across. 9 matches.
- **The four screens:** none matches its reference file without a listed deviation. The essay page: Deviations 2, 5, 6, 9, 14, 17 to 21, 28 to 30, 33, 34, 39, 40, 45, 47 to 49, 52. Inside a student: 1, 26, 27, 46, 50, 51. The queue: 42, 46. The student's phone: 4, 23, 24, 35, 36, 41, 53.

**The acceptance fidelity reviewer's report, as returned** (written before the changes above; only the paths on the reviewer's machine are shortened):

> # Essay workspace: acceptance fidelity review
>
> No flow or screen is free of differences, but most are small. Six of the nine flows do what their sentence says; flows 3 and 4 do not; flow 8 holds on each side but could not be followed across in the preview. All four screens differ from their reference file in at least one place not in the Deviations list.
>
> How I judged: a flow "matches" when every part of its sentence is true in the build; element-level differences I met along the way are counted under the screen they belong to. A screen "matches" only if nothing differs beyond the Deviations list.
>
> I measured the reference by rendering each `.dc.html` from a scratch copy with the app's own Inter and Manrope, panels toggled as the mock's script does. Screenshots are in `docs/essays/fidelity/`, all named `accept-*`. I changed no source and wrote nothing else in the repo; `git status` shows other modified files that are not mine.
>
> ## (a) The nine flows
>
> | # | Flow | Result | Screenshots | Differences |
> |---|---|---|---|---|
> | 1 | New essay | **matches** | `accept-flow1-1-new-essay-dialog`, `accept-flow1-2-new-essay-page` | Save line reads "Saved to Google Docs", the draft is empty at "0 / 300 words", and the rail is on Plan with "No plan yet", the grey outline and `Write the plan`. Rail offsets equal the reference's to the pixel. The blank tab has no "Last 14 days" block on a new essay (item 5). `Version history in Google Docs` is listed as Deviation 40. The dialog is not in the reference. |
> | 2 | `Write the plan` | **matches** | `accept-flow2-1-plan-page` | 40px bar with `Plan`, the essay name, "Not saved", `Cancel`, `Save plan`; one free page; the rail stays; no input, select, textarea or label on the page. The bar omits "· Kevin can read and add to this" because this essay is not shared (the code adds it when it is). Listed as Deviations 11, 12, 25. |
> | 3 | Three Assistant buttons | **does not match (in the preview)** | `accept-flow3-0` to `accept-flow3-6` | Only `Pull in Kevin's stories` adds a note. The other two add nothing and show "The server is missing a setting: SUPABASE_URL, SUPABASE_ANON_KEY." (`accept-flow3-1-note-added`, `accept-flow3-3-note-added`). The note that does land matches: caption above, 2px left rule, editable, deletable with the keyboard. Two unlisted differences in the note (item 9). |
> | 4 | `Save plan` | **does not match** | `accept-flow4-1-building`, `accept-flow4-2-built`, `accept-flow4-3-built-bottom`, `accept-flow4-4-built-three-facts`, `accept-screen1-plan-built-1440` | Present: return to the draft, "Reading your plan and the draft…" with its dot, summary, progress with points, set aside, tab label "Plan 1/3". Not as designed: the facts row never showed three (item 3), and a new essay has no 14-day block (item 5). Next step is `Set a step` until one is set, listed as Deviation 40. The preview's stand-in marks the first point "In the draft" on an empty draft. |
> | 5 | `Edit plan` | **matches** | `accept-flow5-1-edit-plan` | The same page reopens with the typed paragraph and the edited note. The bar says "Saved today"; the mock says "Saved just now" (item 10). |
> | 6 | Two rows at the top | **matches** | `accept-flow6-1-top-1440`, `accept-flow6-1-top-rows`, `accept-flow6-2-mode-menu`, `accept-flow6-3-editing-typed`, `accept-flow6-4-selected` | Header 48px, toolbar 40px, and the scrolling paper directly under them. Order is the reference's in both rows, tracker last, ending 11.6px from the edge in both. Typing in `Editing` moved it from 169 to 178 and the fill from 11.4px to 11.9px of 44px; a selection reads "3 selected of 178". In `Suggesting` the count holds, as in the mock's script. The pill's words differ (item 1). |
> | 7 | Suggesting, Check, Linked, peek, Back | **matches** | `accept-flow7-1` to `accept-flow7-8` | Typing makes underlined insertions and a struck deletion, and the chat line counts "2 suggested edits not sent yet". `Check` tints, marks two places and shows "2". `Linked` opens a 280px list. A story opens in a 480px peek; `Open` goes to the story page and its Back returns to the essay with the peek still open. Peek details differ (item 8). Listed as Deviations 5, 6, 14, 18, 28. |
> | 8 | One review card | **matches on each side; not followable across in the preview** | `accept-flow8-1` to `accept-flow8-11` | Counselor: two comments and one suggested edit, `Send review`, confirm, and the chat holds one card ("Review · sent by you, 2:39 AM · 2 comments, 1 suggested edit", the line, a 4px bar, "0 of 3 handled", `Open`). Student at 390 and 1440: one card, with `Go through them`. The student's card is the preview's own seeded review (see d). Listed as Deviations 10, 18, 29, 36, 38, 41. |
> | 9 | Essays inside a student; the queue | **matches** | `accept-flow9-1-student-essays-1440`, `accept-flow9-2-queue-1440` | One screen gives "4 final", "Next deadline Dec 18 · 12 days", "2 waiting on Kevin · 1 stalled" and "0 need you". `/app/essays` holds only Read, Answer, Nudge and Deadlines. |
>
> ## (b) The four screens
>
> | Screen | Result | Screenshots | Differences |
> |---|---|---|---|
> | Essay page, 1440 / 1280 / 1024 | **does not match** | `accept-screen1-*`, `accept-flow6-*`, `accept-flow7-*` | Unlisted: items 1, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14. Listed: Deviations 2, 5, 6, 9, 14, 17, 18, 19, 20, 21, 28, 29, 30, 33, 34, 39, 40. |
> | Inside a student (Essays, Stories), 1440 | **does not match** | `accept-screen2-*`, `accept-flow9-1-student-essays-1440` | Unlisted: items 2, 7, 16. Listed: Deviations 1, 26, 27. |
> | Queue, 1440 and 390 | **does not match** | `accept-screen3-queue-1440`, `accept-screen3-queue-390` | Unlisted: items 2, 16. Listed: Deviation 42 (the phone's stacked rows). |
> | Student's phone, 390 | **does not match** | `accept-screen4-*`, `accept-flow8-10-student-chat-390`, `accept-flow8-11-student-review-open-390` | Unlisted: item 15. Listed: Deviations 4, 23, 24, 35, 36, 41. |
>
> What matched, with numbers (reference / built):
>
> - **Essay page at 1440.**
>   - Header: back 28×28 at 16px, title 18px/600 at 54px, 10px gaps, rail toggle 32×32 at 12px from the right.
>   - Toolbar: every item within 2px of the reference's x; separators 1×18; size box 24+24+24.
>   - Paper: prompt line 680×31 at 40px under the toolbar, column 680px.
>   - Rail and cards: rail 320px, tabs 36px, panel padding 16px. Suggestion card 258px, 20px from the column. Review card padding 10/12, bar 4px. Compare bar 36px. Peek 480px with a 48px header, title 72px down, `Used in` rows 40px.
> - **Essay page at 1280 and 1024.** Both rows stay 48px and 40px, nothing wraps. At 1280 the column is still 680px. At 1024 the rail opens folded; opened, the column is 636px.
> - **Inside a student.**
>   - Essays: columns 184/148/104/96/60/200/124/12, rows 52px, group heads 32px with 12px above, header row 28px, stage bar 240×6 with 2px gaps, summary row 56px with 40px gaps.
>   - Stories: banner 40px, columns 472/180/260/80, rows 52px.
> - **Queue.** Columns 200/244/120/140, rows 52px, deadline rows 40px, aside 240px at a 48px gap and 61px down.
> - **Phone.** Tab strip 44px with 20px gaps; step card 20px in with 20px padding; buttons 48px; essay text 16/26 with 12px paragraph gaps; `Go through them` 44px, outlined.
>
> ## (c) Differences not in the Deviations list, most visible first
>
> 1. **The turn pill never says when, and does not follow the step.**
>    - Reference: "Maya's turn · due Tue".
>    - Built: "Your turn" or "Kevin's turn", from the essay's status alone. After I set a step for Kevin due Dec 8, the Plan tab read "Next step · Kevin · due Dec 8" and the pill still read "Your turn" (77.3×26 against 154.3×26).
>    - File: `src/screens/counselor/essay/EssayWorkspace.tsx` (lines 372 and 531).
>
> 2. **The queue's title and group heads are the wrong sizes.**
>    - Reference: "Essays" at 22px/600; "Read", "Answer", "Nudge", "Deadlines" at 13px/600.
>    - Built: all five are 15px/22px/600, so the title reads as one more group head.
>    - The page inset is also larger: content starts 56px in and 48px down against 33px and 25px. The student page has the same inset.
>    - File: `src/components/essays/workspace/QueueView.tsx` (the `HEAD` class on the h1 and the h2s).
>
> 3. **The Plan tab's facts row never showed three facts.**
>    - Reference: Words, "Due · 27 days", Last edit.
>    - Built: "Words" alone on a new essay; "Words" and "Last edit" on the personal statement. "Why NYU" sits under "Dec 18 · 12 days left" in the table, yet its Plan tab shows only "Words".
>    - The code can draw Due, but the deadline did not reach it in the preview. Worth checking that it does with real data.
>    - File: `src/screens/counselor/essay/PlanRail.tsx` (line 54).
>
> 4. **The folded rail leaves a strip.**
>    - Reference: the toggle hides the rail entirely and the editor takes the full width.
>    - Built: a 40px strip of three icons stays, so the editor is 1332px, not 1372px (`accept-screen1-essay-1440-rail-hidden`). An earlier round called this a match; the reference file does not draw it.
>    - File: `src/components/essays/workspace/EssayPage.tsx`.
>
> 5. **A new essay's Plan tab has no "Last 14 days".**
>    - Reference: the heading and one caption, on the blank tab and the built tab.
>    - Built: nothing after "Next step" until the essay has a version. With history it shows the heading, line and dots (Deviation 40).
>    - On the built tab the line is also inset 6px each side: 275px against 288px.
>    - File: `src/components/essays/workspace/PlanTab.tsx`.
>
> 6. **The draft's type is not 18/28.**
>    - Reference: 18px on 28px lines, 14px between paragraphs.
>    - Built: 16px at a zoom of 1.0897, so 17.4px on 30.1px lines, and a full blank line (30px) between paragraphs because the doc's own empty paragraphs are drawn.
>    - Round 3 recorded the paper's type as matching.
>    - File: `src/components/essays/editor/editor.css`, or the fit-zoom in `EssaySurface`.
>
> 7. **The student page above the Essays view is the app's existing one.**
>    - Reference: name at 22px with "Class of 2027", then tabs Overview, Tasks, Meetings, Essays, Colleges, Files, Messages. The Essays/Stories control starts 112px below the page top.
>    - Built: breadcrumb, 64px avatar, 28px name, a row of five 40px buttons, and tabs Overview, Meetings, Documents, Essays, Parent reports, Profile. The control starts 297px down, so 900px shows five and a half rows where the reference shows all six and the footer.
>    - Gaps are also wider: tabs to control 32px against 16px; control to summary 16px against 8px; control to the Stories banner 16px against 12px.
>    - Files: `src/screens/counselor/StudentPage.tsx`; the gaps in `src/components/essays/workspace/StudentEssaysFrame.tsx`.
>
> 8. **The story peek has form controls.**
>    - Reference: title as text; "From the Sep 14 meeting · Maya can see this" as one line of text.
>    - Built: the title is an input (431×26); the line carries a 16px checkbox before "Kevin can see this" and "Saved" at the right end.
>    - In `Linked`, the first row's remove ✕ shows as soon as the list opens, because the row takes focus; Deviation 28 says hover.
>    - Files: `src/components/essays/workspace/StoryView.tsx`, `LinkedButton.tsx`.
>
> 9. **A plan note has no empty paragraph after it.**
>    - Reference: each note is followed by an empty paragraph, so the next words typed are the person's own.
>    - Built: the note is the last paragraph. Typing at the end of the page went into the note ("…The match that froze. Lead with the frozen match.").
>    - The stories in a note are underlined links; the reference has plain words.
>    - File: `src/screens/counselor/essay/usePlanDoc.tsx`.
>
> 10. **The plan bar says "Saved today".**
>     - Reference: "Saved just now" after a save.
>     - Built: "Saved today" on reopening.
>     - File: `src/screens/counselor/essay/usePlanDoc.tsx` (line 234).
>
> 11. **The "not sent yet" line takes more room.**
>     - Reference: border, 8px, the caption, 8px, the box.
>     - Built: border, 12px, a 36px row holding the 18px caption and a 24px `Send review`, 12px, the box.
>     - File: `src/components/essays/workspace/Review.tsx`, or the chat's footer in `EssayThread`.
>
> 12. **`Set aside` is a 24px line.** The reference has 18px; the 24px `Open the plan` link sets the height. File: `PlanTab.tsx`.
>
> 13. **Sender caption to bubble is 4px.** The reference has 2px. File: the rail's chat (`EssayThread`).
>
> 14. **Borderless buttons are 2px narrower.** Linked 50.4px against 52.2px, More 52.1 against 54.1, Font 144.8 against 146.8, Comment 98.4 against 100.4, Check 77.8 against 79.8. The mock's `.sm` has a 1px transparent border. File: `EssayPage.tsx`, `Toolbar`.
>
> 15. **The phone.**
>     - Chat has two lines the mock lacks: "Your counselor opened this · 30m ago" and "Your counselor has seen this".
>     - Essay tab: "The latest copy. You write in Google Docs." and "Open in Google Docs" each wrap to two lines at 390px.
>     - Read from the source, since the preview cannot show a step (see d): the step card has the step's words as its title and no second line of description; the plan card adds a list of the plan's points with "In the draft" / "Not yet"; "Your other essays: 4 in progress, 1 final" is absent; the step caption is 13px against 12px.
>     - Files: `src/components/student/StudentNextStep.tsx`, `src/components/essays/workspace/StudentPhoneEssay.tsx`.
>
> 16. **The app's sidebar.** Search, More, Assistant and Account are added to the mock's items, and the current page is marked with a dot, not a filled row. This is the app shell on every screen, not the essay work.
>
> ## (d) What I could not reach in the preview
>
> - **Two of the three Assistant buttons on the plan page.** `Ideas from Kevin's notes and profile` and `What is missing?` call the server and fail with the missing-setting error. `docs/CLICK_THROUGH.md` says the preview's buttons do not work.
> - **A sent review arriving at the student.** The counselor's reviews and the student's pages are separate in-memory stand-ins; the student's card is a seeded one. I also tried moving to `/s#x` in the same page after sending: the student side still showed its own data.
> - **The phone's Next step tab with a step and a built plan.** The student stand-in has no step and no built plan, and a step set on the counselor side does not reach it. I saw only "No step set" and "There is no plan for this essay yet"; the rest of item 15 is from the source.
> - **The "Due" fact and a dated turn pill.** No essay in the preview produced a Due fact.
> - **Marks after `Send review`.** The held marks leave the draft and the count returns to 169; the build log says the next read of the real doc brings them back. There is no doc here to read.
> - **The framed Google Doc** on the student's laptop: the preview shows "The Google Doc opens here. The preview has no Google."
> - **More formatting.** It is disabled in `Suggesting` (Deviation 5) and I did not open it in `Editing`.
> - **The reference below 1440.** It has no drawing at 1280, 1024 or 390 for the essay page and the queue, so those widths were checked against the two-row rule, the 680px column and Deviations 15, 21, 33, 34 and 42.
>
> Scratch scripts and the reference renders are in a scratch folder outside the repository.

### What is left

Not built: Deviation 44's four things. Not run: a second and third acceptance round; the nine flows walked again after the last fixes; `test:ai`, `test:agent`, `test:isolation`; anything against the real database, real Google or the real model (William's checks are at the end of the pull request). The migration `20261215000021_essay_workspace.sql` is not pushed.

## Meeting transcripts, part 2: four follow-ups (branch `feat/transcript-drafts`)

1. **`DRAFTS_SINCE` was a setting** (`710bb05`), since replaced by item 4: read only in `server/env.ts` as YYYY-MM-DD; the constant is gone from `server/transcriptDrafts/queue.ts`. With `RECORDING=on` and the setting unset or not a real day, nothing is queued or drafted (every ready path and the sweep), `transcriptDraftRun`/`Retry`/`Family` answer 503 `not_configured` naming the setting, and `/api/health` reports `settings.transcriptDrafts: false`. The "Draft follow-ups" press on a ready transcript uses the same engine, so it is refused too. `.env.example`, `docs/DEPLOY.md`, access table. Checks for unset, invalid and set in `test-transcript-drafts` and `test-health`.
2. **"Draft again from the transcript"** (Q23, `6483cac`): `transcriptDraftRetry { transcriptId, force: true }` on a ready row drafts in the same request, reading a notes-drafted meeting's drafts as kept under the merge rule (`notesAsKept` in `merge.ts`): every notes draft stays and no task with a title already there is repeated. 409 while queued or drafting, 404 when not ready; a forced run that stops short puts the row back as it was (D40). The review shows "Drafted from your notes." with the button behind a ConfirmDialog (what is added, what stays, nothing sent). 18 checks.
3. **What recording costs** (Q25 revised, `33fc55f`): `meeting_transcripts.ai_units` in `…000022` (edited in place; still **not pushed**), added by `add_transcript_ai_units()` as each unit is taken for condensing, drafting, agreements or "Draft messages too", so stopped, failed and retried runs still count. Owners see "Recording and drafting: N AI units in the last 7 days (M meetings)" in Settings → You, read through owner-only `transcript_ai_units_week(firm)` over `ready_at`. Members' select on `meeting_transcripts` is now a column grant without `ai_units` (D43): a later column on that table must be added to the grant. `ai_usage` is unchanged.
4. **Rolling 48-hour sweep window** (supersedes item 1): `DRAFTS_SINCE` is removed from `server/env.ts`, `/api/health` (no `transcriptDrafts`; five groups), `.env.example`, `docs/DEPLOY.md` and the access table. A transcript is queued when it becomes ready, as before, with no setting. The sweep queues only ready rows with no `draft_status` and `ready_at` in the last `DRAFT_SWEEP_HOURS = 48` (`server/transcriptDrafts/queue.ts`); older unqueued transcripts are never drafted automatically, and "Draft follow-ups" still drafts them. Checks in `test-transcript-drafts` (inside, outside, already queued, the press) and `test-health`. No migration change.

**For William.** No drafting setting to set: turning on RECORDING is enough; transcripts that were ready more than 48 hours earlier and never queued wait for "Draft follow-ups". Owners now see transcript AI cost per week; counselors don't. Details: `docs/transcripts/PROGRESS-2.md` (follow-ups).

## Meeting transcripts, part 2: phase 7, cohesion, tests and close-out (branch `feat/transcript-drafts`)

Part 2 is finished on the branch: a transcript that becomes ready from any source (recorder, uploaded audio or file, paste, Zoom) is drafted by itself on the server, with no press; the drafts wait in the meeting's review and the Inbox for approval exactly as drafts from notes; "what was agreed" is kept per meeting for counselors; the assistant can search transcripts and agreements. Everything is behind `RECORDING=on`. Migration `20261215000022_transcript_drafts` is **not pushed** (nor `…000021`). Progress, decisions D1–D37 and questions Q1–Q25: `docs/transcripts/PROGRESS-2.md`; plan: `docs/transcripts/PLAN-2.md`.

Small gaps fixed: a run that failed or waits on the allowance now counts in the sidebar's Inbox number (`draftNeedsPress` in `shared/transcriptView.ts`, `src/components/Layout.tsx`) and has a line on Today ("Couldn't draft Kevin's meeting", leading to the Inbox; `draftsStuck` in `src/lib/briefing.ts`, `src/components/today/Briefing.tsx`). Before, only the Inbox page showed them. `scripts/test-transcript-drafts.ts` (now 171 checks) adds the Inbox rows (each kind, 14 days, put aside, a meeting gone, "Drafts ready" only for the transcript the drafts came from), the Part 1 row leaving once drafting starts, the poll's stale claim, the sidebar number, and Today's lines. `docs/CLICK_THROUGH.md` steps 80–91 (and notes on 70 and 72); OVERVIEW sections 5, 6, 10 and 14.

**Cohesion.** A counselor sees automatic drafting in the Inbox (rows above the list, `src/components/inbox/TranscriptsReady.tsx`), the sidebar number, Today (one line a meeting), Activity ("Drafts from … are ready for review", once), the meeting's review and report on the Meetings screen and the student's Meetings tab ("Drafted from the meeting's transcript", times that open the transcript, "What was agreed"), and the next meeting's brief ("Last time you agreed"). The assistant reads transcripts and agreements as the counselor, wrapped as data, and refuses a family message copying 12+ words from them. Nothing is sent: the drafting code reaches no transport, outbox or dispatcher (`test-transcripts`, `test-transcript-drafts`), and every draft is pending until approved. Any member may drive or retry a run; agreements are never on the student page, `/me` or a family message; `agreements.csv` is in both downloads; deleting a transcript takes its agreements and state with it. An empty firm shows nothing; a phone gets the same rows (they wrap); an AI failure leaves nothing half-written and says "Couldn't draft" with Try again; the allowance used up waits with "Draft follow-ups"; offline, the page's quiet run gives up and the next poll or load drives it again. With every tab closed nothing is drafted until a member opens Platinum (no cron).

**For William.**
- **Platinum now calls the model without a press**, once a transcript is ready: up to 23 condensing calls for a very long transcript, then a drafting call and an agreements call, each from the firm's daily AI allowance (in the meeting counselor's share). Transcript text (minors' words) goes to Anthropic as it already does for notes; it is wrapped as data and the prompts say never to follow it.
- **Nothing is sent.** Drafts only; approval, `queue_message`, the 10-second hold, Undo and the allowlist are unchanged.
- **"What was agreed"** is stored per transcript (`meeting_transcripts.agreements`), readable by every member of the firm, never by a student or parent; each line's quote must be in the transcript word for word. It is in Download my data (`agreements.csv`) and goes when the transcript is deleted.
- **New stored data**: `condensed` (notes of a long transcript, ≤ 40,000 characters) and the drafting state columns; a new service-role function `save_transcript_drafts` and a trigger keeping server-written drafts from a stale browser save. Retention of `condensed` follows the transcript.
- **Meetings older than 14 days** get tasks and agreements but no family messages unless the counselor presses "Draft messages too".
- Before turning it on: push `…000021` then `…000022` and run the live click-through (steps 66–91). No drafting setting is needed (the sweep's 48-hour window, see the follow-ups entry above).

## Meeting transcripts, part 2: phase 6, the assistant (branch `feat/transcript-drafts`)

The assistant can read transcripts: `server/agent/transcriptTools.ts` (registered in `server/agent/tools.ts`, definitions spread into `toolDefinitions.ts`) adds `search_transcripts` (at most 20 passages of 300 characters, with time and speaker; newest meetings first), `get_transcript_excerpt` (a minute either side of a time, at most 3,000 characters) and `list_meeting_agreements` (what was agreed, with done or still open from the matching task, `shared/agreements.ts`). Reads with the counselor's own client, always filtered to the firm, locked to the thread's student; the general thread may search the firm. Every passage and quote is wrapped as data (`<transcript_excerpt>`, `<transcript_quote>`, `server/dataText.ts`). The system prompt gains a "Meeting transcripts." section (`MEETING_TRANSCRIPTS` in `server/prompts.ts`). `propose_message` and `propose_parent_update` refuse a draft that repeats 12 or more words in a row from the student's transcripts (ready or replaced; `sharedWordRun` in `shared/essayGuard.ts`), with a sentence the assistant can act on, failing closed when the transcripts cannot be read (a database without the table refuses nothing). A student's page with a ready transcript suggests "What did we agree last time with {first name}?" and "What did {parent} say about …?" (`src/lib/assistantPrompts.ts`, `AgentPanel`). Checks in `scripts/test-assistant.ts` (lock, another firm, caps, wrapping, the guard, an injection line read by an obedient stand-in model producing no proposal); part 1's transcript guard in `scripts/test-transcripts.ts` narrowed to allow exactly `transcriptTools.ts` (read only, as the counselor, inside the firm). Details: `docs/transcripts/PROGRESS-2.md` (phase 6).

## Meeting transcripts, part 2: phase 5, "what was agreed" (branch `feat/transcript-drafts`)

Each drafting run (`server/transcriptDrafts/run.ts`) now also asks the new server-only feature `meetingAgreements` (effort low, `server/prompts.ts`, `shared/contract.ts`; the transcript or its condensed notes wrapped as data) for what was agreed, in parallel with the draft call and with its own allowance unit. `server/transcriptDrafts/agreements.ts` keeps only agreements whose quote is in the transcript word for word (white space and quote marks set aside, at least 8 characters), times them from the segment holding the quote, checks dates and lengths, and the list is saved on `meeting_transcripts.agreements` through `save_transcript_drafts` with the drafts. An unpaid or failed agreements call never fails the drafts. Drafts from the counselor's notes are left alone but still get the agreements. Screens (counselors only, hidden while recording is off): "What was agreed" (`src/components/meeting/WhatWasAgreed.tsx`) on the meeting review and record (Meetings screen and the student's Meetings tab), each line with its time (opens the transcript at that passage: `TranscriptModal` takes `at`; times on drafted tasks open it too) and Copy as text; the next meeting's BriefCard and the assistant's `prepare_meeting_brief` gain "Last time you agreed", Done or Still open where a task matches (`shared/agreements.ts`). The summaries read `agreements` with the drafting columns. Checks in `scripts/test-transcript-drafts.ts`; part 1's transcript guard narrowed for one import in `server/agent/brief.ts`. Details: `docs/transcripts/PROGRESS-2.md` (phase 5).

## Meeting transcripts, part 2: phase 4, automatic drafting (branch `feat/transcript-drafts`)

A transcript that becomes ready (recorder, uploaded audio, Zoom, transcript file, paste) is queued for drafting once (`server/transcriptDrafts/queue.ts`, at the three `ready_transcript()` call sites; the app-load sweep queues what was missed after `DRAFTS_SINCE`). The run is `server/transcriptDrafts/run.ts`, reached as `transcriptDraftRun` / `transcriptDraftRetry` / `transcriptDraftFamily` on `POST /api/ai` (no new function file; `shared/transcriptDrafts.ts`): claim, condense when long, the record and essays as the caller, one allowance unit, the new server-only feature `transcriptDraft` (the transcript form of draftFromMeeting: times, no invented dates, recap in the student's language with an English twin), shape (`shape.ts`: grounding, "No date said", the 14-day rule, the essay guard), merge with drafts already there (`merge.ts`: only untouched drafts of an earlier run are replaced; drafts from notes never), `save_transcript_drafts`, then `log_meeting_drafts_ready` as the caller. Pending drafts only; nothing reaches the outbox. Browser: `src/services/transcriptDrafts.ts` drives runs (the page that got ready, the 15-s poll, presses) and reloads the firm's data when drafts land; Inbox rows (drafting, Drafts ready, Couldn't draft + Try again, allowance used up), one Today line a meeting, the Part 1 row leaves once drafting started; the review says "Drafted from the meeting's transcript", "No date said", the 14-day/essay note with "Draft messages too", and the recap's English twin. The mapper moved to `src/lib/meetingDrafts.ts`. Checks in `scripts/test-transcript-drafts.ts` (and queueing in `test-transcripts`, `test-uploads`, `test-zoom-recordings`); part 1's transcript guard narrowed for `api/ai.ts`. Details and what is left: `docs/transcripts/PROGRESS-2.md` (phase 4).

## Meeting transcripts, part 2: phase 3, condensing long transcripts (branch `feat/transcript-drafts`)

`server/transcriptDrafts/condense.ts`: a transcript whose timed form (`timedLines` in `shared/transcriptView.ts`, `[mm:ss] Speaker: text`) fits 23,500 characters is used as it is; a longer one is cut at line ends into parts of at most 18,000 and condensed by the new server-only feature `transcriptCondense` (effort low, `server/prompts.ts`, `shared/contract.ts`), up to 4 at once, one allowance unit before every call, a call started only with 55 s left; parts saved into `condensed` as they finish so a later run resumes; one merge call if still too long. Mic-only line first. Not wired to any route yet (Phase 4). Checks: `scripts/test-transcript-drafts.ts`, in `test:notes`. Details: `docs/transcripts/PROGRESS-2.md` (phase 3).

## Meeting transcripts, part 2: phase 2, data (branch `feat/transcript-drafts`)

Migration `20261215000022_transcript_drafts.sql`, **not pushed** (remote ends at 20; 21 is part 1, also not pushed): `meeting_transcripts` gains `condensed`, `agreements` (shape checked in the database by `transcript_agreements_valid`), `draft_status`, `drafted_at`, `draft_error`, written by the server only and read by members only. `save_transcript_drafts` (service role) saves a run's drafts, agreements and status in one transaction and refuses with PT409 when the meeting changed. Trigger `meetings_keep_server_drafts`: a signed-in save from a page with an older copy keeps the server's drafts, recap and status. `agreements.csv` in both downloads. Access table, `database.types.ts` by hand, PGlite checks in `test-consent-db`, `test-export`, `test-isolation-offline`. What Phase 4 must keep: `docs/transcripts/PROGRESS-2.md` (phase 2).

## Meeting transcripts, part 2: phase 1, plan (branch `feat/transcript-drafts`, from `feat/transcripts` at `ba0aaa4`)

No code. `docs/transcripts/PLAN-2.md`: how drafts are made, stored and approved today (with files); the three places a transcript becomes ready (`job.ts`, `uploadFinish`, `transcriptPaste`), where drafting is queued (same request, idempotent by transcript id) and run (one step per call on `/api/ai`, 120 s, driven by the page that got "ready", the 15-second transcript poll and app load; no cron, so nothing runs with every tab closed until someone opens Platinum); the size plan (direct under 23,500 characters, else 18,000-character parts at segment boundaries, resumable through `condensed`); the data model (the brief's five columns plus two recommended: a server-only `save_transcript_drafts` for an all-at-once save, and a trigger so a stale browser save cannot erase server drafts); the merge rule for replaced transcripts (fingerprints in `meetings.ai.auto`); the 14-day rule; the actions (`transcriptDraftRun`, `transcriptDraftRetry`, `transcriptDraftFamily`); twelve risks and ten questions with recommended answers. Progress in `docs/transcripts/PROGRESS-2.md`.

## Meeting transcripts, part 1: three changes before review (branch `feat/transcripts`)

Three commits, each with its checks; migration `20261215000021_meeting_transcripts` (still **not pushed**) was edited in place.

- **Whose meeting it is** (`5e57605`). `meetings.counselor_id` (composite key to `firm_members`, emptied when that member leaves) is set to the caller by `scheduleMeeting`, which the Schedule dialog, Schedule and notify, an approved assistant schedule card, a linked Google event and a logged meeting all go through. The trigger `meetings_keep_counselor_` keeps it on every browser save and refuses a save that names another member. Automatic recording arms only when the meeting's counselor is the signed-in member (`shouldArm` answers `not_mine` otherwise, and for a meeting with no counselor); the Record button still works for any member. The meeting notice's "This meeting is recorded for notes." follows the same rule. `recordings_check` asks Zoom only about the caller's own meetings. The upload dialog lists that day's meetings with the caller's own first ("Yours").
- **Who agreed to recording** (`8cd3186`). `students.recording_consent_party` (`parent`, `guardian`, `student_adult`) and `recording_consent_parent_id` (one of that student's parents: composite key to a new unique `parents (firm_id, student_id, id)`; emptied if that parent is deleted, the party kept), set only through `set_recording_consent` (now six arguments). The Recording consent section asks "Who agreed": a parent or guardian on file, or "The student, 18 or over". The opt-out can still change when the agreeing parent has since been deleted.
- **Zoom replaces a microphone-only transcript** (`b94e70a`, Q7). A ready `recorder` transcript with `capture = 'mic'` no longer stops `recordings_check`; Zoom's recording is fetched and, once ready, `ready_transcript` marks the microphone one `replaced`. A transcript with the call's audio, an upload, a paste, a Zoom transcript, or a microphone recording still in progress keeps Zoom from being fetched.

Checks added in `test-consent-db`, `test-recorder`, `test-zoom-recordings`, `test-uploads`, `test-meeting-notify` and `test-assistant`; `seedAll.ts` treats the consent parent as a later reference (students come before parents). The "For William" list below: the consent record now says who agreed.

## Meeting transcripts, part 1: phase 9, tests, cohesion and close-out (branch `feat/transcripts`)

Part 1 is finished on the branch: every meeting can end up with one transcript, from the browser recorder, an uploaded audio or transcript file, pasted notes, a Zoom cloud recording, or a Meet recording downloaded and added. All of it is behind `RECORDING=on` (off by default; `ZOOM_RECORDINGS` and `MEET_RECORDINGS` need it too). Migration `20261215000021_meeting_transcripts` is **not pushed**. Nothing real has run: no microphone in a browser, no Groq, no Zoom recording, no hour-long decode.

New `scripts/test-transcripts.ts` (in `test:notes`): every transcript action through `POST /api/documents` itself (sign-in, a student sign-in refused, unknown fields and wrong types refused, 20 KB bodies and the paste's larger cap, `RECORDING` unset or not exactly `on` refuses all but Delete and writes nothing), consent and another firm through the route, a whole recording from `rec_start` to a ready transcript with the invented Groq (times run on across parts, audio deleted, the Activity line without words), Delete as maker, owner, colleague and another firm, and from the source: the assistant, the student side and the senders never read transcripts, the transcription service's only outside address is Groq's, the browser only uploads to the bucket with a signed ticket, and no log line holds words, names, paths or tokens. Where every item of the brief's test list is checked: `docs/transcripts/PROGRESS.md` (phase 9). `docs/OVERVIEW.md` sections 5, 8, 9, 10, 12 and 14; `docs/CLICK_THROUGH.md` steps 66 to 79; a draft paragraph on `/privacy` ("Meeting recordings and transcripts", and Groq under who handles data).

**Cohesion.** A counselor sees a transcript on the meeting's card and view, in Today's schedule and briefing, in the Inbox and in Activity; the student page shows the consent. The assistant has no new tool or access: only "Draft follow-ups" sends a transcript, in compact form, through today's meeting drafting, when pressed. Nothing goes outside Platinum except the audio to Groq (and the Zoom download, GET only). Members read, the server writes; Retry and Delete are the owner's or the maker's; Download my data has `transcripts.csv` (never audio); deleting a meeting, student or firm removes transcripts and their audio.

**For William.**
- **Groq is a new outside service, and it receives minors' voices** (meeting audio) plus a short prompt of names (student, parents, counselor), the school and colleges. Its terms on training and retention are not yet confirmed (a blank on `/privacy`). Needs the privacy review before `RECORDING=on` anywhere with real families.
- **The Zoom recording scope** `cloud_recording:read:list_recording_files` (user level), asked for only when a counselor turns on "Fetch my Zoom cloud recordings"; it has to be added on the Zoom app as an optional scope. Only GETs; the audio-only file is downloaded with the counselor's token; nothing in Zoom changes.
- **The new bucket** `recordings`: private, 25 MB an object, no storage policy (signed upload URLs from the server, the service role reads and deletes), 500 MB of waiting audio per firm, audio deleted after transcription or 24 hours after a failure.
- **The consent fields** on `students`: `recording_consent_at`, `recording_consent_by`, `recording_consent_method` (written, verbal, email), `recording_opt_out`, changed only through `set_recording_consent`. California's all-party consent rule (Penal Code 632) and minors on the call need a legal read. The record now says who agreed (`recording_consent_party`, `recording_consent_parent_id`: a parent or guardian of the student, or the student at 18 or over).
- `microphone=(self)` and `display-capture=(self)` in the security headers (were `()`).

## Meeting transcripts, part 1: phase 8, status, announcement and the screens around it (branch `feat/transcripts`)

The meeting view's "Transcript" row now shows the state: Recording, Uploading, Transcribing, Ready (source, length, "Counselor's side only" for a microphone-only recording, Open transcript, Draft follow-ups), Failed (the reason, Retry while the audio is kept 24 hours, for the owner or the maker), or "Add a recording or transcript". Zoom's not-fetched rows (consent, too large) stay on the Zoom row. Today's schedule shows the same in one line; a held meeting's record on Meetings has a Transcript line. The transcript view (a dialog): segments with times and speakers, search with matches marked, source, capture, length, and "Delete transcript" (owner or maker; new action `transcript_delete` on `/api/documents`, allowed with RECORDING off, in `docs/access.json`). A ready transcript writes the Activity line "Transcript ready for Kevin's meeting" (server, no text; none for pasted notes), waits in the Inbox (rows above the list on All, counted in the badge) with "Draft follow-ups", Open and "Not now" until its meeting has drafts (14 days at most), and adds "N transcripts ready for follow-ups" to Today's briefing. "Draft follow-ups" is today's drafting call fed the transcript in compact form (no times, speaker runs joined, middle cut under 24,000 characters), for that request only: nothing is copied to the meeting's notes and the assistant gets no new access. `shared/transcriptView.ts`, `src/components/meeting/Transcript.tsx`, `src/components/inbox/TranscriptsReady.tsx`, `server/transcribe/announce.ts`. Checks in `scripts/test-recorder.ts`. Not tried in a browser. Details: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 7, Google Meet recordings (branch `feat/transcripts`)

Guidance, not a fetch: a Meet recording is video of hundreds of MB, over Groq's 24 MB, and the server has no ffmpeg, so nothing is read from Drive and no Google scope is added. On a meeting held on Google Meet (Platinum's Meet link or a pasted meet.google.com link), the meeting view shows a "Meet recording" row once it starts; after it ends, "Get the Meet recording" gives the steps (organizer's Drive, Google Meet folder, download the MP4, ask the organizer to share it), a consent note, "Open Google Drive" (a plain link) and "Add the recording", which opens phase 5's dialog (the sound is taken out in the browser; only audio is uploaded). `shared/meetRecording.ts`, `src/components/meeting/MeetRecording.tsx`; `rec_status` answers `meet`. Behind `MEET_RECORDINGS=on` (with `RECORDING=on`), off by default. Checks in `scripts/test-uploads.ts`. Details: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 6, Zoom cloud recordings (branch `feat/transcripts`)

Settings › Connectors › Zoom: "Fetch my Zoom cloud recordings" reconnects Zoom asking for one more user-level scope, `cloud_recording:read:list_recording_files` (asked only then; turning it off drops it from the stored connection, and Zoom keeps the grant until a reconnect or disconnect). After a Zoom meeting Platinum made has ended (scheduled end, firm's time zone), `recordings_check` on `/api/zoom` (app load, Today, Meetings) and the dispatcher's run look for its recording, each meeting at most every 10 minutes per counselor, for 48 hours: only GET is sent to Zoom; an audio-only M4A of at most 24 MB is downloaded with the counselor's token into the recordings bucket and transcribed as `zoom_cloud` (audio deleted after), larger is a `too_large` row with download-and-add steps, no consent is a `consent` row ("available, not fetched") and nothing downloaded. The meeting view shows a "Zoom recording" row. `server/zoom/recordings.ts`; the invented Zoom answers none yet, available, too large, no scope and expired. Behind `ZOOM_RECORDINGS=on` (with `RECORDING=on`), off by default. Checks `scripts/test-zoom-recordings.ts` in `test:notes`. No real Zoom call made. Details: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 5, upload from any file (branch `feat/transcripts`)

"Add a recording or transcript" on the meeting view (BriefCard, a Transcript row), on each of today's meetings in the schedule ("Add recording"), and in the schedule's header with no meeting chosen (it offers the meetings of the day the file was made). Audio (M4A, MP3, WAV, WebM, MP4, Ogg, by first bytes; up to 1 GB and 2 hours) goes up as it is when at most 24 MB and 15 minutes, otherwise it is decoded in the browser (OfflineAudioContext, never played) and sent as 10-minute 16 kHz mono WAV parts; then Groq as for the recorder. Transcript files (.txt, .vtt, .srt, .docx, up to 2 MB) are read by `normalize` and saved ready at once. Audio needs recording consent on record; a transcript file needs it or the tick "I have the family's consent to keep this transcript"; an opted-out family gets neither. Notes pasted on Log a meeting are also kept as a `paste` transcript when the meeting has none. Actions `upload_start`, `upload_chunk`, `upload_finish`, `transcript_paste` on `/api/documents` (`server/transcribe/upload.ts`), in `docs/access.json`; the sweep cancels uploads left half-way. `shared/uploads.ts`; checks `scripts/test-uploads.ts` in `test:notes`. Behind `RECORDING=on`. Not tried in a real browser. Details: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 4, the browser recorder (branch `feat/transcripts`)

The recorder: `shared/recorder.ts` (pure decisions: arming, countdown, tab lock, slices `chunk-PPP-NNN`, auto-stop), `src/services/recorder.ts` (microphone, optional tab audio mixed with Web Audio, 10-minute parts of 60-second slices uploaded by signed URL, Pause/Stop, transcription driven one part a call), `src/components/meeting/Recorder.tsx` (top-of-page bar, the meeting's Recording row, Record on Today). Actions `rec_status`, `rec_auto`, `rec_start`, `rec_chunk`, `rec_finish`, `rec_cancel`, `transcribe`, `transcript_retry`, `transcripts_sweep` on `/api/documents` (`server/transcribe/recorder.ts`), all in `docs/access.json`. Settings, You: "Start recording automatically when a meeting starts". Student profile: "Recording consent". Meeting notices say "This meeting is recorded for notes." (en, zh-Hans, zh-Hant) when it will arm. `Permissions-Policy` now `microphone=(self)` and `display-capture=(self)` (vercel.json, public/_headers, check-headers). Checks: `scripts/test-recorder.ts` in `test:notes`. Everything is behind `RECORDING=on`, off by default. Not tried with a real microphone or browser. Details: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 2, data (branch `feat/transcripts`)

Migration `20261215000021_meeting_transcripts.sql`, **not pushed**: `meeting_transcripts` (members of the firm read; only the server writes; one ready per meeting, `ready_transcript()` replaces the older one), `recordings_to_remove` (server-only list of audio prefixes left when a transcript row goes), recording consent on `students` (changed only through `set_recording_consent()`; a saved student row keeps it), `counselor_profiles.auto_record`, and a private `recordings` bucket with no member policy (uploads only by signed URL from the server). `shared/transcripts.ts`, `transcripts.csv` in "Download my data", access table, isolation sweep and PGlite checks. Details and what phase 3 must do: `docs/transcripts/PROGRESS.md`.

## Meeting transcripts, part 1: phase 1, research and plan (branch `feat/transcripts`, from `main` at `29dfc14`)

No code. `docs/transcripts/PLAN.md`: Groq, browser capture, Zoom and Meet facts with sources (unconfirmed ones marked unverified), then the data model, actions, recorder states, chunk sizes and how each source becomes the standard transcript. Key findings: `vercel.json` blocks the microphone and display capture today (`microphone=()`, `display-capture=()`), so phase 4 must open both to `self` and update `scripts/check-headers.ts`; a Meet recording is video of likely hundreds of MB and cannot reach Groq without ffmpeg, so the Meet path is guidance plus uploading the MP4, which the browser turns into 10-minute 16 kHz WAV parts; Groq's developer base plan allows 8 hours of audio a day for the whole key. Progress and the next phases: `docs/transcripts/PROGRESS.md`.

## Essays: four fixes before review (branch `feat/essays-integration`)

One commit each, on top of brief D (8bbe11e). Migrations 19 and 20 are still not on the database and were edited in place. No db:push, nothing with ALLOW_LINKED_WRITES, no test:ai or test:agent, no push.

- **f9838ca — the essay-text check fails closed.** `propose_message`, `propose_parent_update` and `propose_student_reply` refuse with "Couldn’t check this draft against the student’s essays. Try again." (`ESSAY_CHECK_FAILED`, `shared/essayGuard.ts`) when the essays or their versions cannot be read. `studentEssayTexts` now throws when the versions read fails (before, it went on with only the old drafts). Checks: test-assistant (all three tools, both reads failing, nothing made).
- **097c6df — the assistant's own reply is checked after get_essay.** `removeEssayEcho` (`shared/essayGuard.ts`) replaces each 8+ word run with "[essay text removed]"; `runAgent` (`server/agent/run.ts`) applies it to every model reply of a turn once `get_essay` has run, before the reply is saved, and adds one sentence (`ESSAY_ECHO_NOTE`). A short quoted location is kept. Checks: test-essay-ai (the function), test-agent-adversarial (a scripted turn: returned and saved text, location kept, no change without get_essay). Scope: the turn in which get_essay ran; a later turn that echoes from history without calling get_essay again is not checked.
- **4367097 — "Save for me" in the essay AI tab.** Things to remember feed weekly texts and reminders and cannot be marked counselor-only without a migration change to an old table, so the angle is saved as an unanchored counselor comment with the new `essay_comments.counselor_only` (migration 19, edited in place; only a counselor's comment can be one). The student's actions leave these out of `essays_list`, `essay_get` and `essay_reply` (query and code); replies on one stay firm-only; the thread says "Only your firm sees this". Checks: test-student-platform (never sent by link or sign-in, not activity, no reply; fail with the filters removed), test-essays-integration (PGlite column rules; only the essay service, the essay AI's dismiss and the student actions read essay comments, so no weekly text, reminder, recap, parent update or assistant draft can).
- **f6f11e2 — an approved reply card posts at most once.** `student_messages.proposal_id` (migration 20, edited in place) with a unique index where set and a trigger (`student_message_proposal_`: a counselor's message, a `student_reply` card of the same firm and student). `applyProposal` → `postInApp` → `replyInApp` pass the card id; `src/lib/inAppReply.ts` `postReply` takes the unique refusal as already sent. Checks (PGlite with the real `applyProposal` and `postReply`): approving twice with the first decision save failing posts exactly once. The isolation and access sweeps seed `student_messages` without a card id.
- **8a8b971 — a time-of-day bug in test-assistant** (B's essay-line check compared a firm-zone date with UTC times and failed after 4 PM Pacific). Test only.

All six checks pass: typecheck, lint, test:notes, test:outbox, build, check:bundle.

**Next.** As before: push 19 and 20 together (one person), then CLICK_THROUGH 47–65 on the database. Add "Save for me" to the click-through (step 58) when it is next edited.

## Essays integration (branch `feat/essays-integration`, from `b10b24f`)

Brief D, the last of four (A essay core → B essay AI → C student platform → D integration). Progress, decisions and hand-off: `docs/essays/PROGRESS.md` (section D). origin/main had not moved (2573ddb), so there was no merge phase. Nothing was pushed; no real model, Google, Zoom or database call was made.

**Migration `20261215000020_essay_thread.sql` (not pushed; remote ends at 18, 19 is not pushed either).** Essay versions and comments follow the essay's folder (`document_is_readable`) in their policies and in `add_essay_version` / `set_essay_comment_resolved`. `essay_views` with `mark_essay_seen`. Trigger `version_move_keeps_updated_at`: moving only `current_version_id` keeps `documents.updated_at`, so a student's save no longer makes a counselor's open essay stale. access.json/ACCESS.md, the isolation sweep and test-access cover all of it; `database.types.ts` edited by hand.

**Thread.** `src/components/essays/thread.ts` (pure) + `EssayThread.tsx`, one component for both sides: comments, plain messages, edit lines, "opened" and "Seen by"; AI suggestions for counselors only. The AI panel's "Use in the thread" fills the box and posts nothing; "Save as thing to remember" is gone. `/api/student essay_seen`; `essay_get` capped at 30 versions and 300,000 characters.

**Connect.** Assistant tools `list_student_messages` (data-wrapped) and `propose_student_reply` (pending card `student_reply`, ≤ 200 words; approving posts inside Platinum only). Inbox `Students` tab, briefing lines, "New from …" in the Students list, "New activity" on the Essays tab (`src/lib/studentActivity.ts`, `src/services/essayActivity.ts`). The student's essay list is searchable and sorted by last activity. Download my data: "Shared with the student", "Former counselor" (only when the member list was read). The Essays tab panel no longer takes pasted drafts.

**Checks.** `scripts/test-essays-integration.ts` (59, in `test:notes`), test-agent-adversarial (an injected student message makes no proposal), test-part-d golden updated for the reworded essay line, test-student-platform, test-access, test-screens. CLICK_THROUGH steps 56–65. Screens: `docs/student-platform/screens/d-*.png`.

**Next.** Push migrations 19 and 20 together (one person), then run CLICK_THROUGH 47–65 against the database. Open questions are in PROGRESS.md.

## Student platform (branch `feat/student-platform`, from `620b8bb`)

Brief C of four run in sequence (A essay core → B essay AI → C student platform → D integration). Progress and hand-off notes: `docs/essays/PROGRESS.md`. No migration: everything uses A's tables (`20261215000019_essay_core.sql`, still not pushed). No AI on the student side. Nothing sends outside Platinum. No real model, Google, Zoom or database call was made.

**Server.** Ten `/api/student` POST actions (no new route file): `essays_list`, `essay_get`, `essay_save`, `essay_comment`, `essay_reply`, `files_list`, `file_open`, `messages_list`, `message_send`, `messages_read`; GET also answers `home` counts. `shared/studentApi.ts` (schemas, limits, answer types), `server/student/*`. Service role only, scoped by the link or sign-in; only essays and files a member shared, in open folders; never `ai` comments; member ids replaced by `p1`… keys. Save conflicts are a conditional move of `current_version_id` and a 409 `essay_conflict`. Limits are counted from the tables. Activity lines carry no text.

**Student screens.** A bottom bar under `/s` and `/me`: Home ("New for you"), Essays, Files, Messages, Account. The editor is A's core (`EssaySession`, comments, history, compare) with `viewer: 'student'` and `studentEssayBackend`: no AI tab, no Resolve.

**Counselor side.** "Share with <first name>" on file rows and in the essay editor (`set_document_shared`; refused with the reason in an owner-only folder). Messages shows the student's in-app conversation with channel "Platinum"; a typed reply is inserted into `student_messages` at once (no outbox, no transport); opening the thread marks it read; unread student messages count in the Inbox badge and the briefing (`src/services/inAppMessages.ts`).

**Checks.** `scripts/test-student-platform.ts` (73, in `test:notes`), `test-screens.ts` (+31: in-app conversations, sharing, student helpers, no AI or HTML on the student side), `test-accounts.ts` (every counselor route and every essay AI feature refuses a student sign-in and a student link), `test-access.ts` (the new actions), `check-contrast` (+5). `docs/access.json`/ACCESS.md, `docs/student-api.md` §4b, OVERVIEW §5, 8, 9, 11, CLICK_THROUGH steps 47–55.

**Local types for agent D to replace:** none. C used `shared/essays.ts`, `shared/studentApi.ts` and A's real tables directly.

**Not run:** the linked database, the model, `test:ai`, `test:agent`, `test:isolation`. The new flows have run only in the preview and in offline checks.

## Essay AI (branch `feat/essay-ai`, from `feat/essay-core` at `619093d`)

Brief B of four run in sequence (A essay core → B essay AI → C student platform → D integration). Progress and hand-off notes: `docs/essays/PROGRESS.md`. No migration. Nothing sends anything. No real model, Google, Zoom or database call was made.

**The guard.** `shared/essayGuard.ts`: `essayEcho(output, essays)` finds a run of 8 or more words in a row that some output shares with any essay, comparing without case, punctuation, white space or in-word apostrophes; a quotation of 12 words or fewer in "…", “…”, 「…」 or 『…』 is a location and does not count. A Chinese character is half a word (`draftWords`' rule), so 8 words is 16 characters. `refuseEssayText(body, essays)` refuses a message with such a run, quoted or not.

**The essay AI tab.** `src/components/essays/EssayAiPanel.tsx` replaces A's stub. Four `/api/ai` features (`shared/essayAi.ts`, `server/essays/ai.ts`), inside the daily AI allowance, one unit a request: `essayAngles` (angles: title ≤ 12 words, why ≤ 40, source chips from activities, things to remember and approved recaps; save as a comment with no place or as a thing to remember), `essayGuide` (margin notes on the current version: observation and question ≤ 40 words each, placed by a quote ≤ 12 words, saved as `essay_comments` of kind `ai` with the service role in the asking counselor's name; resolve or delete), `essayChanges` (the diff and its counts are `wordDiff`'s; the model writes ≤ 80 words), `essayDismiss` (deletes one AI comment: its counselor or an owner; no model). The server reads every essay as the counselor; the browser never sends essay text. Each answer is checked for the caps and against every essay of the student; a failure is asked once more, then refused with "The AI couldn't give feedback without rewriting. Try again." Only the rule and the try are logged. No new route file (Vercel's function count), so `docs/access.json` keeps `POST /api/ai` (notes updated). `server/claude.ts` gained `runStructured`.

**The old feedback.** The Essays tab's "Get feedback" now reads the editor's current version (`currentVersionText`), and the pasted draft when there is none.

**The assistant.** `server/agent/essayTools.ts`: `get_essay` (text of the current or a chosen version, ≤ 12,000 characters, for context), `essay_history` (no text), `essay_activity` (general thread; no text). One line each in `propose_message` and `propose_parent_update` refuses a draft with essay text. `prepare_meeting_brief` adds one line on essay versions since the last meeting. The assistant prompt has an appended "Reading essays." section.

**Today's briefing.** `src/lib/briefing.ts`, `src/components/today/Briefing.tsx`: up to six lines with links (meetings today and prepped, drafts waiting, essays changed since yesterday, essays quiet 7+ days with a deadline within 30, students needing attention, follow-ups due), a slot for unread student messages (`unreadStudentMessages`), and "Brief me". No AI call; the essays' version dates come from the new optional `EssayBackend.changes`. Hidden on an empty firm and while Getting started shows.

**Checks.** `scripts/test-essay-ai.ts` (new, in `test:notes`): the guard, the schemas (no text field), caps, retry, refusal, placement, the firm lock, dismiss rules, and no essay words in the log. `test-assistant.ts` (+20), `test-screens.ts` (+14), `test-agent-adversarial.ts` (tool-name rule), `test-part-d.ts` (the assistant prompt may also differ from the golden by the essay section, once). typecheck, lint, test:notes, test:outbox, build and check:bundle pass. `test-agent.ts` cases 12–15 for the new tools are written and **not run** (they need migration 19 on the linked project, and say SKIP without it).

**Local types for agent D to replace:** none. B used `shared/essays.ts` and the real tables from A's migration directly.

**Not run:** the model, the linked database, `test:ai`, `test:agent`.

## Essay core (branch `feat/essay-core`, from `main` at `2573ddb`)

Brief A of four run in sequence (A essay core → B essay AI → C student platform → D integration). Progress and hand-off notes: `docs/essays/PROGRESS.md`. No AI in this branch; nothing sends anything.

**Migration `20261215000019_essay_core.sql`, written and NOT pushed.** Remote and local both ended at `20261215000018` on Dec 5. Tables `essay_versions`, `essay_comments`, `student_messages`; `documents.current_version_id`, `documents.shared_with_student`, `unique (firm_id, id)` on documents; functions `add_essay_version` (save + conflict check, PT409), `set_document_shared`, `set_essay_comment_resolved`, `mark_student_messages_read`; `agent_proposals.kind` accepts `student_reply`. RLS on every new table: members select and insert in their own name; no update or delete (only by cascade); a student session reaches no row. A trigger keeps `current_version_id` and `shared_with_student` as they are when a signed-in person saves a documents row, so the store's whole-row saves never undo them (`repo.ts` no longer sends them). Sharing is refused for any file in a folder that is not `standard`; a folder that becomes owner-only unshares.

**Editor.** `/app/students/:studentId/essays/:essayId`, opened by "Open editor" in an essay's panel. `src/components/essays/session.ts` holds the rules (no React): autosave after 3 s idle, at most one version a minute, and on leaving; refuse-and-offer on conflict; device copy; restore and import as new versions; comments on saved text (unsaved text is saved first), replies (same anchor), resolve by author or owner, re-anchoring by quote. `src/services/essays.ts` is the database backend; `src/services/essayMemory.ts` the in-memory one (preview and checks). Preview: versions come from the sample's drafts; `&essays=off` is a database without the tables.

**Export.** "Download my data" adds `essay-versions.csv`, `essay-comments.csv`, `student-messages.csv`. Deleting a student removes all three by cascade.

**Checks.** `scripts/test-essay-core.ts` (in `test:notes`, 72 checks): diff, anchors, autosave timing on a fake clock, the session end to end, export columns, and in PGlite the conflict refusal, authorship, resolve rules, sharing and deletion. The isolation sweep, `test-access` (new rule `comment_resolved_by_author_or_owner`) and `test-accounts-db` cover the new tables. `scripts/seedAll.ts` gained `LATER_REFS`. `test-student-language` now checks its migration is in the chain, not last.

**Not done here:** reading an uploaded .txt or .docx into the editor (paste only: `server/fileText.ts` keeps 4,000 characters for sorting and no route returns text); the old panel's feedback still reads `documents.drafts`.

**Not run:** the linked database, `db:push`.

## Zoom meetings (branch `feat/zoom-meetings`, from `main` at `0be6e67`)

When `ZOOM_LINKS` is `on`, the firm meets on Zoom, and this counselor is connected, scheduling a meeting creates one on that counselor's own Zoom account and saves the join link. A reschedule updates the same meeting. A cancel deletes it. The meeting in Platinum is saved either way. No migration: `video_provider` already accepts `zoom`.

**Research** (Zoom Meetings API, confirmed Dec 4 2026 against the current reference). Part 1's notes still hold for OAuth.

1. **Create, update, delete.** [Create a meeting](https://developers.zoom.us/docs/api/meetings/#tag/meetings/POST/users/{userId}/meetings): `POST /users/me/meetings`. [Update](https://developers.zoom.us/docs/api/meetings/#tag/meetings/PATCH/meetings/{meetingId}): `PATCH /meetings/{meetingId}`. [Delete](https://developers.zoom.us/docs/api/meetings/#tag/meetings/DELETE/meetings/{meetingId}): `DELETE /meetings/{meetingId}`. Create and update are limited to 100 requests per user per day. The server is `https://api.zoom.us/v2`. Part 1 said a later branch should use the token's `api_url`. This branch does not store `api_url` and always calls `api.zoom.us`. Whether that is always the right host is unverified.
2. **What we send.** A scheduled meeting (`type` 2). Topic is the counselor's title only. Agenda is empty. `start_time` is the meeting's local start, `timezone` is the firm's time zone, `duration` is its length. Settings: `waiting_room` true (the reference default is false), `join_before_host` false, `approval_type` 2 (no registration; the reference default is 2). No registrants, `meeting_invitees`, `alternative_hosts`, or an email setting. Delete sends `schedule_for_reminder=false` (true would email the host) and `cancel_meeting_reminder=false` (true would email registrants; the reference default is false).
3. **What we keep.** The response has `join_url` (participants) and `start_url` (the host; it expires). Only `join_url` is kept, and only when it is `https` on `zoom.us` or a subdomain such as `us02web.zoom.us`. The meeting id is stored as text. `start_url` is never stored, returned or logged.
4. **Errors.** 401 drops the cached access token and asks once more; a second 401 sets `last_error` to `reconnect`. 404 on update or delete means the meeting is gone, and the browser clears the link. 429 and 5xx leave the meeting saved with no link.
5. **Free accounts.** [Zoom pricing](https://zoom.us/pricing): a free account's meeting with more than one person ends at 40 minutes. Settings says so. It is not an API parameter.

**For William.** Zoom can now create, change and delete a meeting on the counselor's own account (he has been told Zoom is a new outside service).

- Same route, `api/zoom.ts`. Two new POST actions: `meeting_put` and `meeting_remove`, both refused with `zoom_off` while `ZOOM_LINKS` is not exactly `on`. No new table.
- A free Zoom account ends a meeting with other people after 40 minutes. Settings says so. Until a beta authorization URL is approved, only the developer's Zoom account can connect.
- No webhook, no recording, no host start button.

**Not run:** real Zoom, Vercel variables, the linked database.

## Student language (branch `feat/student-language`, from `main` at `f8c0ae1`)

Decided by Aaron on Dec 4 (C41): each student has a message language, `en`, `zh-Hans` or `zh-Hant`. Everything Platinum writes to the student follows it. Parents keep `Parent.language`. The counselor's screens stay in English. Emily Chen in the sample caseload is `zh-Hant` (her family is the Taipei one). Everyone else stays English, and those English texts are unchanged.

**Migration `20261215000018_student_language.sql`, written and NOT pushed.** Zoom took `20261215000017` on main. This file is the next number. Column only: `students.language text not null default 'en'`, check `en`, `zh-Hans`, `zh-Hant`. The whole chain runs clean in PGlite and ends with it.

**Where a student's language is used.** Profile ("Messages to this student in": English, 简体中文, 繁體中文) and Add student, saved on the normal path. Import has an optional Language column (`en`, `zh-Hans`, `zh-Hant`, English, Simplified Chinese, Traditional Chinese, 简体, 繁體, and the spellings `languageFrom` already took). `students.csv` includes it and still round-trips. Weekly texts pass the language to `weeklyText`; the English prompt is byte for byte the old one. Rule reminders greet by first name and, in Chinese, name the kind of task and put an English title in brackets. Meeting notices for a student use the student's language (the dialog preview too). A template uses the student's version, or English with the existing amber line. `get_student` and the student summary include the language. `propose_message` to a student uses it unless the counselor names another. "Show in English" already applies to any non-English assistant message, including one to a student. Email subjects follow the outbox language, which is now the student's for messages to them. Chinese weekly texts are measured with `draftWords` (two characters count as one word), and `linkRoom` is too.

**Chinese strings added, for a native speaker to review.** None of these have been read by a native speaker. `{name}` is the student's given name in Chinese when they have one, otherwise their English first name. `{title}` is the task title as written. `{date}` is the due date as `12月5日`. `{when}` is 今天, 明天, or `N天后` / `N天後`. `{cat}` is the kind of task, the same words parent reminders already use (文书 / 文書, 申请 / 申請, 考试 / 考試, 推荐信 / 推薦信, 学费与助学金 / 學費與助學金, 升学规划 / 升學規劃). `{counselor}` is the counselor's name. `{clock}` is the day, the time and the time zone as the parent notices already write them. `{n}` is the length in minutes.

Rule reminders, Simplified:

- `{name}你好，提醒一下：「{title}」{when}到期（{date}）。如果卡住了，直接回我。` — title already in Chinese
- `{name}你好，提醒一下：有一项{cat}方面的事项{when}到期（{title}，{date}）。如果卡住了，直接回我。`
- `{name}你好，「{title}」原定{date}完成，目前已逾期{late}天。今天可以把你已经做的发给我吗？` — title already in Chinese
- `{name}你好，有一项{cat}方面的事项（{title}）原定{date}完成，目前已逾期{late}天。今天可以把你已经做的发给我吗？`

Rule reminders, Traditional:

- `{name}你好，提醒一下：「{title}」{when}到期（{date}）。如果卡住了，直接回我。`
- `{name}你好，提醒一下：有一項{cat}方面的事項{when}到期（{title}，{date}）。如果卡住了，直接回我。`
- `{name}你好，「{title}」原訂{date}完成，目前已逾期{late}天。今天可以把你已經做的發給我嗎？`
- `{name}你好，有一項{cat}方面的事項（{title}）原訂{date}完成，目前已逾期{late}天。今天可以把你已經做的發給我嗎？`

Meeting notices to a student, Simplified (a parent still gets the older 您好 sentences):

- `{name}你好，你和{counselor}的会面定在{clock}，时长{n}分钟。`
- `{name}你好，你和{counselor}的会面改到了{clock}，时长{n}分钟。`
- `{name}你好，你原定{clock}和{counselor}的会面取消了，新的时间我会再跟你约。`

Meeting notices to a student, Traditional:

- `{name}你好，你和{counselor}的會面訂在{clock}，時長{n}分鐘。`
- `{name}你好，你和{counselor}的會面改到了{clock}，時長{n}分鐘。`
- `{name}你好，你原訂{clock}和{counselor}的會面取消了，新的時間我會再跟你約。`

The fixed weekly text, used when the model is unavailable. The task titles, dates, "N days late", "And N more" and the link stay in English, because the screen checks for them character for character.

Simplified: `{name}你好，这是你这周的安排。` `我们{meeting}见面。` `逾期：` `即将到期：` `你的任务：`

Traditional: `{name}你好，這是你這週的安排。` `我們{meeting}見面。` `逾期：` `即將到期：` `你的任務：`

The weekly-text prompt, only when the language is not English, also asks for natural Chinese rather than a word-for-word translation, and to keep titles as written. The English prompt is unchanged.

**Not run:** `test:ai`, `test:agent` (a case was added: "Draft a reminder to this student" for Sophia Lin, `zh-Hant`, and it checks the proposal language). The migration was not pushed. Real sends were not made.

## Zoom connection (branch `feat/zoom-connection`, from `main` at `f8c0ae1`)

Settings lists **Connectors** when Google or Zoom is available. Google and Zoom each keep their own heading there. `?section=google` opens that tab. A finished Zoom connection returns to `?section=connectors`.

Decided by Aaron on Dec 4: Zoom option A. A user-managed General app, one connection per counselor, the same shape as Gmail. This branch only connects, shows and disconnects. No meeting is created. `ZOOM_LINKS` is off unless it is exactly `on`.

**Scopes Aaron should add on the Zoom app** (user-level only, never the `:admin` or `:master` forms):

- `meeting:write:meeting` — create a meeting
- `meeting:update:meeting` — update a meeting
- `meeting:delete:meeting` — delete a meeting

`meeting:read:meeting` was not added. Create, update and delete are the three the granular-scopes table names, and `POST /users/me/meetings` does not need a stored Zoom user id. If a later branch needs the read scope (for a fresh start link), stop and say so.

**Research** (public docs, Dec 4 2026). Anything a page does not settle is marked unverified.

1. **Scope names.** [Granular scopes](https://developers.zoom.us/docs/integrations/oauth-scopes-granular/), Meetings table: Create a meeting is `meeting:write:meeting` (also `:admin` and `:master`); Update a meeting is `meeting:update:meeting` (also `:admin` and `:master`); Delete a meeting is `meeting:delete:meeting` (also `:admin` and `:master`). [OAuth scopes overview](https://developers.zoom.us/docs/integrations/oauth-scopes-overview/): an empty access suffix is the user-level grant. The consent URL sends only those three, as `scope`, with no `optional_scope` and no `include_granted_scopes` ([advanced authorization query](https://developers.zoom.us/docs/integrations/oauth-scopes-overview/) on the same page). The scopes must already be on the app or Zoom will not grant them.
2. **Endpoints.** [OAuth 2.0](https://developers.zoom.us/docs/integrations/oauth/): authorize `https://zoom.us/oauth/authorize`, token `https://zoom.us/oauth/token` (Basic client id and secret; `grant_type` `authorization_code` or `refresh_token`), revoke `https://zoom.us/oauth/revoke` (Basic auth, parameter `token`). The same page allows the body `application/x-www-form-urlencoded`. [Announcements](https://developers.zoom.us/docs/platform/announcements/): from 14 February 2023 a token must not be in the query string. This code sends the body only. The revoke example on the OAuth page shows an access token, so disconnect refreshes first and revokes that access token. Whether the revoke endpoint also accepts a refresh token is unverified.
3. **Lifetimes and rotation.** The OAuth page: access tokens expire after one hour (`expires_in` 3600 in the example); refresh tokens expire after 90 days; "You should always use the latest refresh token for the next refresh request" and the refresh answer includes a new `refresh_token`. A Zoom staff reply (Chun Siong, 5 May 2026, [devforum](https://devforum.zoom.us/t/how-the-expiration-time-for-refresh-tokens-is-calculated/143290)) says using a refresh token issues a new one, invalidates the used one, and the 90 days start at issue. The invalidation sentence is that reply, not the OAuth page.
4. **Who can connect a development app.** [Select general app features](https://developers.zoom.us/docs/build-flow/create-oauth-apps/), step 5 (Local Test): Add App Now is for the developer's own account, and "we allow beta app access only to members of the developer's Zoom account." Other people on that same account use the Local Test authorization URL (Generate, then Copy). People outside that account cannot connect until Zoom approves a beta authorization URL.
5. **What the beta authorization URL requires.** [Sharing Private and Beta Apps](https://developers.zoom.us/docs/distribute/sharing-private-and-beta-apps/) and [Beta Test](https://developers.zoom.us/docs/build-flow/beta-test/): Production → Beta Test → Share App generates the URL once the build flow's requirements are done. Sharing it outside the developer's account needs Request to Share (a review, 3–4 business days). Before that request: the Technical Design section, SSDLC documentation, SAST and DAST results (screenshots or scanner output, not a written summary), the privacy policy, and any three of: a penetration-test executive summary, a security policy, an incident response policy, vulnerability management procedures, an infrastructure or dependency policy. TLS 1.2 or higher. Approval lasts 4 weeks, then up to two extensions. A user-level app may be added by at most 100 people; an account-level app by at most 10. People who already added it keep it after the URL expires. [Authorization URL FAQ](https://developers.zoom.us/docs/distribute/app-submission/authorization-url-faq/): an expired URL is reported as "Unable to install this app without the developer's account."
6. **Deauthorization, noted only, not built.** [OAuth 2.0](https://developers.zoom.us/docs/integrations/oauth/), Deauthorization: when a user removes a production app, Zoom POSTs `app_deauthorized` to the deauthorization notification endpoint, and the app must delete that user's data. [End user authorization](https://developers.zoom.us/docs/integrations/end-user-auth/): apps published on the Marketplace receive the webhook; "Private apps or apps in development do not trigger deauthorization notifications." A Zoom staff reply (elisa.zoom, 18 July 2024, [devforum](https://devforum.zoom.us/t/not-found-app-deauthorized-event-type/113038)) says the event fires only for a published app and cannot be tested in development. Whether a beta app (shared by authorization URL, not published) receives it is not said on those pages. Unverified. Out of scope here.

The token answer also includes `api_url`. This branch does not call the Zoom API, so it is not stored. A later branch should send meeting calls to that host. Unverified: whether `https://api.zoom.us` is always the right host.

**What was built.** `zoom_connections` (migration `20261215000017`, not pushed). Remote list on Dec 4 (`npx supabase migration list --remote`, project Platinum `mjdugsmodpgyvejmqlpv`) already includes `20261215000016` (assistant meeting actions, `change_meeting` and `cancel_meeting`). That file is now in this checkout so a push can continue. This migration is the next number. Columns as asked, plus `last_error` (`reconnect` or null): a failed refresh has to be remembered or the next status read would not show "Reconnect Zoom". RLS on, grants revoked from `anon` and `authenticated`, service role only. Cascade when the `firm_members` row goes. `server/zoom/` follows the Google connection: signed state, HttpOnly cookie, ten minutes, membership checked again before the code exchange, AES-256-GCM by reusing `server/google/secrets.ts` with `ZOOM_TOKEN_KEY`. Disconnect refreshes, revokes the access token, then deletes the row. `accessTokenFor` refreshes, stores a rotated refresh token, and on `invalid_grant` marks reconnect. It is exported and tested, and no feature calls it yet. `/api/zoom` is on the dev server. Removal, leaving and deleting the firm call Zoom's `disconnectMember()` next to Google's. Settings → You shows "Your Zoom" only when status says `zoomLinks`. The preview switch is `&zoom=on|reconnect|off`. `ZOOM_FAKE=1` is refused in a build and on Vercel.

**For William.** Zoom is a new outside service (he has been told).

- Route: `api/zoom.ts`, mounted in `vite.config.ts`. POST `status`, `connect`, `disconnect` through `identify()`. GET is the OAuth redirect, identified by the signed state. Every one of those is refused with `zoom_off` / "Zoom is not turned on." while `ZOOM_LINKS` is not exactly `on`.
- Table: `zoom_connections` in `docs/access.json`. Server only.
- Settings, all read in `server/env.ts`: `ZOOM_LINKS`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_TOKEN_KEY` (not Google's key), optional `ZOOM_REDIRECT_URI`, `ZOOM_FAKE`, `ZOOM_FAKE_STATE`.
- `server/account.ts` revokes Zoom beside Google when a member is removed, leaves, or the firm is deleted.
- No meeting is created, updated or deleted. No webhook. No deauthorization endpoint.

**Not run:** real Zoom, creating the Zoom app, Vercel variables, pushing the migration, the linked database.

## `MEET_LINKS` under `npm run dev` (branch `fix/dev-meet-links`, from `main` at `0d081a1`)

`vite.config.ts` copies only the names in `SERVER_ENV` from `.env` and `.env.local` into the server code, and `MEET_LINKS` was not among them. Under `npm run dev` the server never saw it, so the dialog said "Google Meet links aren’t turned on for Platinum yet." with `MEET_LINKS=on` in `.env`. Vercel was not affected: it gives the functions every variable. Added to the list; `scripts/test-meeting-links.ts` checks it (104), and goes red without it. Not changed here: `GMAIL_REPLIES`, `TEXT_CONSENT`, `AI_DAILY_LIMIT` and `AI_MEMBER_SHARE` are not in that list either, so under `npm run dev` they are read only when set in the shell, not from `.env`.

## Google Meet always listed in the Schedule dialog (branch `feat/meet-option-always`, from `main` at `7da7267`)

Asked for by Aaron on Dec 4: "Google Meet" is always in the dialog's Link row, beside Paste a link and No link. Where Meet can't be added for the counselor it is greyed out, cannot be chosen (by click or arrow keys), and one sentence under the row says why (`meetUnavailable` in `src/lib/meetingVideo.ts`): Google not set up on the server; "Google Meet links aren’t turned on for Platinum yet." (`MEET_LINKS` not `on`); connect, or reconnect, Google; or "Turn on Google Calendar in Settings → Google to use Meet." A choice that becomes unavailable is never the one used. `SegmentedControl` (`src/components/ui.tsx`) gained a `disabled` option, used only here. No server or Calendar change.
- Checks: `scripts/test-meeting-links.ts` (now 103): always listed; choosable only where Meet can be added; each reason. `typecheck`, `lint`, `test:notes`, `test:outbox` and `build` pass with `MEET_LINKS` unset and `on`. Seen in `preview.html` (no Meet on the server): Google Meet greyed out, a click leaves No link chosen, the sentence under the row.
- Another session made the same change in this checkout at the same time; Aaron chose this one to finish it. The two sets of edits were the same in substance and were merged by hand (one duplicate line removed).

## Schedule from the student's page, and the link while scheduling (branch `feat/schedule-from-student`, from `main` at `a7b7588`)

Asked for by Aaron on Dec 4. It reverses PR 67's "no link field in the dialog" for new meetings; the link actions on the card stay as they were.

- **Student page:** "Schedule a meeting" beside "Log a meeting" in the header (`src/screens/counselor/StudentPage.tsx`). It opens the Schedule dialog with that student chosen.
- **The dialog** (`MeetingFormModal` in `src/components/forms.tsx`):
  - **Who** is always shown: a list of students for a new meeting, the student's name (not changeable) for a reschedule. It replaces the "Student" field, which only showed off a student's page.
  - **About** is unchanged.
  - **Where** is a list: Online (the default) or In-person. A place saved before (such as "Zoom") is offered as a third choice on a reschedule, so saving does not change it (`placeOptions`).
  - **Link**, for a new Online meeting only: Google Meet (only where Meet can be added for this counselor: `MEET_LINKS=on` and the Calendar connected), Paste a link (checked with the https rule before anything is saved, kept as `manual`), or No link. It starts on Google Meet when the firm meets on it, otherwise on No link (`linkChoices`, `defaultLinkChoice` in `src/lib/meetingVideo.ts`). The notices wait for a link only when Google Meet is chosen. The choice is sent with the first calendar request (`scheduleMeeting(..., { meet })`, `chooseMeet` in `src/lib/calendarSync.ts`): Google Meet asks for one whatever the firm's default; No link, a pasted link or In-person asks for none, also whatever the default.
- **Titles:** the Google Calendar event is titled "<student's full name>: <about>" (Aaron chose the full name over the first name; the event stays private). The meeting's dialog on the Calendar is titled the same way (`MeetingPeek.tsx`).
- **Preview:** `preview.files.ts` honours `meet: false`.

**For William.**
- `shared/calendar.ts`: `calendarPutInput.meet` is now `boolean` (was `true` only), so the dialog can also say "no Meet". `eventPayload`'s second parameter is `studentName` (was `studentFirstName`); its comment says the title is the full name, by Aaron's choice. `test:calendar`'s "no last name" check now allows the last name in the title only.
- `server/google/calendar.ts`: `meetWanted` takes `asked: boolean | undefined`; `false` means no Meet even for a new event of a firm on Google Meet. `putEvent` passes `options.meet` through, and reads `first_name, last_name` for the title. A comment says "name" for "first name".

**Checks:** `test:calendar` (the full-name title; `meet: false` asks for none), `scripts/test-meeting-links.ts` (now 100: Who, Where, the link choices and their start, the pasted link's check, the choice reaching the calendar request, the button, the dialog title), `scripts/test-meeting-notify.ts` (now 78: through the real store, server and invented calendar, Google Meet chosen with the firm on None gets a link; No link with the firm on Google Meet gets none; a pasted link is kept as `manual`; the event's title). `typecheck`, `lint`, `test:notes`, `test:outbox` and `build` pass with `MEET_LINKS` unset and `on`. Seen in `preview.html?meet=on` on Daniel's page: the button; the dialog with Who preset to Daniel, Where as Online or In-person, Link as Google Meet, Paste a link or No link; Google Meet giving the link with "Sending in 10s, with the Meet link" while the firm meets with None; In-person showing no Link; `http://` refused with its sentence and the dialog left open.

## Google Meet links, Z1 (branch `feat/meet-links`, from `main` at `06508ba`)

Decided by Aaron on Dec 4: built tonight behind a server switch that is off by default, while William (who owns the Calendar code) is away. Every change to his files is listed under **For William** below. No migration, no new Google scope, no change to Drive, Gmail, the dispatcher, transports or the allowlist. Nothing was run against real Google or the linked database.

**What it does.** With `MEET_LINKS=on` (exactly `on`; `server/env.ts`), when the firm meets on Google Meet and the counselor's Calendar is connected, scheduling a meeting asks Google for a Meet on the counselor's own Calendar event. The link is saved on the meeting (`video_link`, `video_provider: 'google_meet'`, `video_external_id` = the conference id), shown on its card as "Join link", and put in the "Also notify" notices, which wait up to 8 seconds for it. When anything fails the meeting is saved with no link, the countdown says "without a link", and the card offers "Add link". With the switch unset the only visible change from `main` is "Add link" on cards.

**How it runs, in order.**
- `putEvent` (`server/google/calendar.ts`) asks for a Meet only when: the switch is on, the meeting has no `video_link`, the event is Platinum's own (not one linked from Google), and either a new event is being inserted for a firm whose default is `google_meet`, or the counselor pressed "Create Meet link" (`calendar_put` with `meet: true`). A reschedule never asks for a new one, so a link the counselor removed is not put back.
- The request is exactly `conferenceData: { createRequest: { requestId: "<meeting id>-<8 hex>", conferenceSolutionKey: { type: "hangoutsMeet" } } }` with `conferenceDataVersion=1` and `sendUpdates=none`.
- Google's answer: made, so the link and conference id are returned; pending, so the server waits about 2 seconds (`meetPause`), reads the event once more, and returns the link or `pending`; failure, so `{ status: 'failed', reason }` with `declined` (Meet off), `refused` (Google refused the request with the Meet in it; the event is then written again without it), `not_meet` (anything but `https://meet.google.com/…`) or `unreadable`. An event that already has a conference (made or pending) is read, never asked twice.
- The browser (`src/lib/calendarSync.ts`) saves a made link through `setMeetingCalendar` (only `https://meet.google.com/…`, through `validateVideoLink`, never over a link the meeting already has). A pending answer is asked about once more 5 seconds later (`calendar_put` with `meet: true`), outside the one-at-a-time lock, so a quick reschedule is not swallowed. `meetLinkComing` tells the notice wait when no link will come, so it stops early.
- Any later change to an event with a conference passes `conferenceDataVersion=1` and no `conferenceData`, so the same link stays. Cancel deletes the event as before.
- `meetActive` (`src/lib/meetingVideo.ts`): notices wait only when `meetLinks` is true, this counselor's Calendar is connected and working, and the firm default is `google_meet`; and only for a new meeting (a reschedule never waits).

**Settings → Meetings** is listed again when `meetLinks` is true: "How your firm meets", None or Google Meet. The owner edits; a counselor reads it with "Only the firm’s owner can change this." Under Google Meet: "Each counselor needs Google Calendar connected. If Meet can't be added, the meeting is saved without a link." A stored `manual` reads as None, and the owner's next choice is saved over it (the control compares with the stored value).

**The card** (`BriefCard` with `linkActions`, on the Meetings screen, its Calendar dialog and the student's Meetings tab; not the Overview), only for a meeting that has not ended (`meetingAhead`): no link shows "No link yet", "Add link" (a small form, https check, saved as `manual` through `changeMeeting`) and, where Meet can be added and the event is not one linked from Google, "Create Meet link". A link shows Open, Copy and "Remove link" (asks first; clears all three fields; a Meet stays on the Calendar event).

**Invented calendar** (`GOOGLE_FAKE=1`): a Meet request answers `pending` in the write's own answer and `success` on the next read, with `https://meet.google.com/aaa-bbbb-ccc` (`FAKE_MEET_LINK`). `GOOGLE_FAKE_STATE` with `{ "meet": "off" }` answers every Meet request with `failure`: the event is made, with no link. Anything about a conference other than the one allowed request is refused with a 400.

**Preview:** `&meet=on` (made about 2 seconds after the event), `&meet=pending` (made only on the browser's second look), `&meet=fail` (Meet turned off) turn on the Calendar and Meet in the stand-in `/api/google` (`preview.files.ts`). `&video=manual` is a firm that stored "Paste a link".

**Decisions made here, for Aaron to confirm.**
- Automatic Meet only when the event is first made. A reschedule of a meeting with no link does not create one; "Create Meet link" does.
- `assertQuiet` refuses a Meet address (`meet.google.com`) in the description or the place, not every address. A counselor who typed a Zoom address in "Where" still gets it on the event, as on `main`; refusing all addresses there would have failed those events.
- No new route action: "Create Meet link" and the second look are `calendar_put` with `meet: true`, so `docs/access.json` is unchanged.
- Timing: if Google is still pending after the server's 2-second look, the browser's second look lands at about 7 to 9 seconds, after the notices' 8-second wait. Those notices go "without a link" and the card gets the link a moment later (seen in the preview with `&meet=pending`).

**For William.** Every change to the Calendar code and the Google area, and why.
- `shared/calendar.ts`
  - Header comment: says a write may ask for a Meet in one exact shape, and the link never goes in the event's text.
  - `calendarPutInput`: optional `meet: true`, for "Create Meet link" and the browser's second look.
  - `LOUD_FIELDS`: `conferenceData` removed from the list (it is now checked whole, below); `hangoutLink` and `entryPoints` added, so a write can never set a conference's address itself.
  - New `MEET_SOLUTION`, `REQUEST_ID`, `meetRequest`, `exactly`, `onlyMeetRequest`, `holdsMeetAddress`: the one allowed request and its checks.
  - `assertQuiet`: `sendUpdates` must appear exactly once; `conferenceDataVersion` may only be `1` (once); a top-level `conferenceData` must be exactly `meetRequest(id)` and needs `conferenceDataVersion=1`; `conferenceData` anywhere but the top is refused; a Meet address in `description` or `location` is refused. Guests, `sendNotifications` and a missing `sendUpdates=none` are refused as before. `conferenceDataVersion=1` with no `conferenceData` is allowed: it keeps an event's conference through a change.
  - New `isMeetLink`, `MeetFailure`, `MeetAnswer`, `CONFERENCE_ID`, `meetOf`, `hasConference`: reading a Meet off an event, `https://meet.google.com/…` only.
  - `googleEvent`: optional `hangoutLink` and `conferenceData` (`googleConference`), each with `.catch(undefined)`, so a conference that does not fit is dropped and the event is still read. `toCalendarEvent` and `CalendarEvent` are unchanged, so nothing of a conference reaches the screen or the assistant's `list_calendar`.
- `server/google/calendar.ts`
  - Header comment: what MEET_LINKS adds, and that it needs no permission beyond `calendar.events.owned`.
  - Imports: `randomBytes`, `hasConference`, `meetOf`, `meetRequest`, `MeetAnswer`.
  - `write`: a `conference` flag that adds `&conferenceDataVersion=1`. Still the only writer, and still calls `assertQuiet(url, body)` first.
  - `EVENT_FIELDS` and `fieldsNow`: `eventNow` and `eventMadeFor` also read `hangoutLink,conferenceData` when the switch is on; off, the fields are exactly as before.
  - New `meetPause` (2 seconds; tests set 0), `meetWanted` (reads the meeting's `video_link` and the firm's `default_video_provider` as the caller, only when the switch is on), `newRequestId`, `settleMeet`.
  - `putEvent`: takes `{ meet }`; answers `meet` when one was wanted. `keep` (switch on and the event has a conference) passes `conferenceDataVersion=1` on every patch, the linked-event patch included. The Meet request is tried first; a 4xx or a 403 from it writes the event again without it. Off, it sends nothing about a conference and makes no extra read (checked in `test:calendar`).
- `server/google/connection.ts`: `env` imported; the status gains `meetLinks` (`available && MEET_LINKS=on` when not connected; `MEET_LINKS=on` when connected).
- `server/google/fakeDrive.ts`: `FakeState.meet`, `FAKE_MEET_LINK`, `FakeEvent.conference`, `conferenceOf`, `readAgain`, `meetAsked`; the write check takes the one allowed request (anything else about a conference is still a 400); inserts and patches record it; reads ripen pending to success. Guests and anything but `sendUpdates=none` are refused as before.
- `shared/google.ts`: `GoogleStatus.meetLinks`.
- `api/google.ts`: `calendar_put` passes `meet` to `putEvent`. No new action.

**Checks.** `npm run test:calendar` (132): the allowed shape; each refusal (no version, another version or two, empty or other conference, another type, extra fields in the request or the key, a bad request id, entry points, `hangoutLink`, `conferenceData` below the top, guests, `sendNotifications`, `sendUpdates` other than none, a Meet address in the description or place); hosts other than `meet.google.com`; switch off sends no conference and reads none; pending then success; Meet off (declined) and refused by Google, each with the event made and the meeting untouched; still pending; a reschedule sends `conferenceDataVersion=1` with no new request and keeps the link; no Meet for a firm on None, for a meeting with a link, or on a reschedule; "Create Meet link" asks, or reads the one there. Planting a loosened `assertQuiet` or a request with the switch off turns these red. `scripts/test-meeting-links.ts` (92): the Meet link is not in any event description or place, not in a log line, not on the student page and not in any assistant tool; Settings, the card actions and `meetActive`. `scripts/test-meeting-notify.ts` (74): through the real store, the real `/api/google` handler and the invented calendar, a scheduled meeting gets the Meet link and its notice carries it; reschedule keeps it; Meet off saves the meeting without a link, the countdown says "without a link" and the wait ends early; a Meet still pending is brought by the browser's second look (removing that second look turns it red). `typecheck`, `lint`, `test:notes`, `test:outbox`, `build` and `check:bundle` pass with `MEET_LINKS` unset and with `MEET_LINKS=on`. Driven in `preview.html`: Add link refusing `http://` and saving `https://`; Remove link; Settings with a stored "Paste a link" read as None, then Google Meet with its sentence; Schedule with Kevin ticked, the card showing "Join link: https://meet.google.com/aaa-bbbb-ccc" and the queued notice holding it ("Sending in 6s, with the Meet link"); Reschedule keeping it; `&meet=fail` saving the meeting, the card showing "Add link" and "Create Meet link", "Sending in 10s, without a link" after about 2 seconds, and Create Meet link saying Meet may be turned off.

**Not run:** real Google; the `GOOGLE_FAKE=1` dev server (it needs a Supabase sign-in on the linked project); the linked database. Vercel variables were not set.

## Cancel a meeting from By student (branch `feat/by-student-cancel`, from `main` at `06508ba`)

- The meeting card (`BriefCard`) shows "Cancel this meeting" as a red text button just left of More (Aaron asked for it in view, not inside More). It opens the same cancel step (`CancelMeetingModal`): asks first, Also notify with nobody ticked, the calendar event removed. The card is the "Next meeting" (or chosen meeting) on Meetings, By student, and on the student's Meetings tab, so both have it. The Calendar's dialog passes `cancel={false}`: its foot already has the button.
- Checks: `scripts/test-screens.ts` (+1). Seen in `preview.html` (a second dev server from a separate worktree, since another session was working in the main checkout): Daniel's Dec 8 meeting cancelled from By student, nobody ticked; he moved to Not scheduled.

## Cancel a meeting from its Calendar dialog (branch `feat/meeting-peek-delete`, from `main` at `69d1254`)

- The meeting dialog opened from the Calendar (`src/components/meeting/MeetingPeek.tsx`) has "Cancel this meeting" at its foot. It opens the same cancel step as Reschedule (`CancelMeetingModal`, now exported from `src/components/forms.tsx`): it asks first, offers "Also notify" in the cancelled wording with nobody ticked, removes the calendar event, and "Keep it" comes back to the dialog. A recap or parent update from the meeting still in its 10 seconds holds it, as everywhere else.
- Checks: `scripts/test-screens.ts` (+1). Seen in `preview.html`: Grace's meeting cancelled from the dialog, nobody ticked, gone from the week.

## Meetings: every meeting in This week and Next week (branch `feat/meetings-week-lists`, from `main` at `354ea63`)

- The By student list (`src/lib/meetingList.ts`): This week and Next week now list meetings, one row each (student, day and time, title), so a student with two meetings next week shows twice. Before, each student was listed once, under their next meeting. To review, Later (first meeting after next week) and Not scheduled still list students. A student under To review still has their meetings listed. A scheduled meeting from an earlier week that was never logged is in no week; a student with only such a meeting is Not scheduled.
- This week and Next week are always shown; an empty one reads "No meetings this week." / "No meetings next week." (or "No match." while searching).
- A meeting row opens that meeting on the right (`?meeting=`), titled "Next meeting" or "Meeting on Thu, Dec 10", with "No link yet" when it has none. A student with drafts waiting gets "Drafts from the last meeting are waiting. Review them" above it; the student's own row still opens the review. The header's "Next" fact stays the real next meeting.
- Checks: `scripts/test-screens.ts` (now 243). Seen in `preview.html`: This week empty with its line; Next week with every meeting; a second meeting for one student listed and opened; Kevin's meeting with the link back to his review.

## Meetings: next week, and a meeting opened in place (branch `feat/meetings-next-week`, from `main` at `848246d`)

- By student: the list is grouped by calendar week, Monday to Sunday as on the Calendar: To review, This week (to Sunday), Next week (the Monday to Sunday after), Later, Not scheduled. "This week" was "the next 7 days" before, so a meeting next Wednesday read as this week. `weekStart` and `weekOf` are in `src/lib/dates.ts`.
- Calendar: a meeting still to come opens a dialog in place (`src/components/meeting/MeetingPeek.tsx`) with the same card the student's page shows: when, what it is about, length and place, its join link (or "No link yet"), late tasks, deadlines, the brief, agenda and questions, Prepare brief, and More (Reschedule, Log this meeting). It used to be a link to the student's page. A held meeting still opens its record there. The link will be filled once Google Meet makes it (Z1); until then every meeting reads "No link yet".
- Checks: `scripts/test-screens.ts` (+7). `typecheck`, `lint`, `test:notes`, `test:outbox` and `build` pass. Seen in `preview.html`: Next week holds Dec 7 to 13 on Friday Dec 4; Daniel's and Kevin's meetings open in place, Kevin's with its brief; Reschedule opens over it.

## Deleting a meeting with notices (branch `fix/meeting-notice-fk`, from `main` at `a0ee82e`)

The question: does deleting a meeting that has a meeting notice fail, because a plain `on delete set null` on the composite key `(firm_id, meeting_id)` would also null `outbox.firm_id`, which is not null? **The bug did not exist.** `20261215000015_meeting_notices.sql` already says `on delete set null (meeting_id)`, which clears `meeting_id` alone. Only checks were added; no migration, no code.

**`20261215000015` is already on the remote**, so it was not edited (the task said to stop if so; Aaron then chose checks only). The "written and NOT pushed" in the Schedule and notify section below is out of date. `npx supabase migration list --remote` (read only, Dec 4, project Platinum `mjdugsmodpgyvejmqlpv`, production): all 50 local versions are also remote, 20261123000001 through 20261215000014 as listed below, then `{"local":"20261215000015","remote":"20261215000015","time":"2026-12-15 00:00:15"}`. `set null (column list)` needs Postgres 15; the remote accepted the migration, so it is 15 or later. PGlite here reports `server_version` 19.0.

**Checks added**
- `scripts/test-outbox-db.ts` (+12, now 69, PGlite with the whole chain): a meeting with a sent notice, a cancelled one, and one still in its hold, each deleted through `apply_changes` as a counselor. Each time the meeting is gone, the notice stays with `meeting_id` null, `firm_id` and status unchanged and every other column unchanged except `updated_at` (an update trigger moves it), and a counselor's direct `update` or `delete` on it is refused (`permission denied for table outbox`). Against the old form (the same file in a copy with `on delete set null;`), 7 of 69 fail, each delete with `null value in column "firm_id" of relation "outbox" violates not-null constraint`, the earlier "a meeting deleted inside its cancellation notice’s hold" check included.
- `scripts/test-meeting-notify.ts` (+10, now 58, through the real store): cancelling with ticked notices succeeds while those notices are still in their hold; cancelling (and the store's own `deleteMeeting`) while the meeting's approved recap or an approved parent update from it is in its hold is refused with "A message about this meeting is waiting to go. Undo it or let it go first.", and the press's own cancellation notice is undone. A notice from an earlier press about the same meeting does not hold it; the cancel undoes it first (`cancelAndNotify`). Making `heldMessage` never hold a meeting turns these red.

**`src/lib/held.ts`** changed in the Schedule and notify merge by a comment only: a meeting notice names its meeting and never holds it, because the cancellation notice is queued just before the meeting is deleted. The code was already so: a meeting is held only by a waiting `meeting_recap` or `parent_report` tied to it, so no notice of any press holds a meeting.

**`package.json`** in that merge: one change, `test:notes` runs `scripts/test-meeting-notify.ts` after `scripts/test-meeting-links.ts`. No dependency was added.

**Commits:** `1801aad` (the foreign key's checks), `50c73d2` (the `held.ts` checks), then this entry. `typecheck`, `lint`, `test:notes`, `test:outbox`, `build` pass, also after merging `main` at `848246d` (no link field).

## No link field in the meeting dialog (branch `feat/no-link-input`, from `main` at `a0ee82e`)

Decided by Aaron on Dec 4: a meeting's link is made automatically after the counselor schedules it, not typed while scheduling. So Z0's "Video link" field (No video link / Paste a link) is gone from Schedule and Reschedule (`MeetingFormModal` in `src/components/forms.tsx`), with `videoChoiceFor` and `providerFor` (`src/lib/meetingVideo.ts`). A new meeting starts with no link; a rescheduled one keeps whatever link it has. "Join link" on the meeting's card, the video columns, `validateVideoLink` in `scheduleMeeting`/`changeMeeting`, and the notice's "Join:" line are unchanged, for the link a provider will write.
- `availableProviders` offers nothing until Z1 (Meet) or Z2 (Zoom) adds one: pasting is not a choice any more. Settings lists Meetings only once a provider can be chosen, so it is hidden now (Aaron's choice); an old `?section=meetings` address opens You. A firm that stored "Paste a link" as its default keeps the value; nothing reads it.
- Checks: `scripts/test-meeting-links.ts` (73) now checks the form has no link field and leaves a meeting's link alone, that no provider is offered, and that Settings hides Meetings. `typecheck`, `lint`, `test:notes`, `test:outbox` and `build` pass.

## Schedule and notify (branch `feat/schedule-and-notify`, from `main` at `68703d3`)

Scheduling, rescheduling or cancelling a meeting can tell the student and parents in the same dialog. The counselor reads each exact message under the person's name, and pressing the dialog's button is the approval of what is ticked. Each message is a `meeting_notice` queued by `queue_message` with the meeting's id, held 10 seconds with one Undo for the press. Decided by Aaron on Dec 4: this replaces the planned Inbox meeting notice; no .ics file and no calendar guests. Builds on Z0 (meeting video links).

**Migration `20261215000015_meeting_notices.sql`, written and NOT pushed.** Named one after the latest version in either list (`20261215000014`, in both). It adds `outbox.meeting_id` (a composite key `(firm_id, meeting_id)` to `meetings`, `on delete set null (meeting_id)`, with `meetings` gaining `unique (firm_id, id)` as its target, and the column added to the outbox's `refs_stay_in_firm` trigger), adds `meeting_notice` to `outbox_kind_check`, and restates `queue_message` whole from `20261205000001` with two changes only: the kind is allowed, and a last parameter `p_meeting_id uuid default null` must be a meeting of the same firm and student, required for a meeting notice and refused for every other kind. The one-parameter function is dropped; grants, `search_path`, the approver and the 10-second hold are as they were. The whole chain runs clean in PGlite and ends with it.
- Remote (`npx supabase migration list --remote`, read only, Dec 4): 20261123000001, 20261123000002, 20261123000003, 20261123000004, 20261123000005, 20261124000001, 20261125000001, 20261125000002, 20261125000003, 20261126000001, 20261126000002, 20261126000003, 20261126000004, 20261126000005, 20261127000001, 20261127000002, 20261127000003, 20261128000001, 20261128000002, 20261129000001, 20261130000001, 20261131000001, 20261201000001, 20261202000001, 20261203000001, 20261204000001, 20261205000001, 20261206000001, 20261207000001, 20261208000001, 20261209000001, 20261210000001, 20261211000001, 20261212000001, 20261213000001, 20261214000001, 20261215000001, 20261215000002, 20261215000003, 20261215000004, 20261215000005, 20261215000007, 20261215000008, 20261215000009, 20261215000010, 20261215000011, 20261215000012, 20261215000013, 20261215000014.
- Local (`supabase/migrations/`): the same 49, then 20261215000015.

**What is new, by where to look**
- `shared/meetingNotice.ts`: `noticeText` (pure, no model): who the meeting is with, the day, the time with the firm's time zone written out, the length, a "Join:" line with the link (会议链接 / 會議連結 in Chinese), signed with the counselor's name. English for students; a parent's in `en`, `zh-Hans` or `zh-Hant`. `linkPending` shows "Google Meet link: added when the meeting is created" in the dialog only. `withoutMeetingLink` for anything that is not the message.
- `shared/draftLength.ts`: `draftWords` and the limits (120 for a text, 200 for an email), moved from `server/agent/text.ts`, which re-exports them.
- `src/lib/meetingNotify.ts`: who can be told (`noticeRows`, with `deliveryReason` from `src/lib/delivery.ts`), the exact text (`noticeBody`), the wait for a link (`waitForLink`, 8 seconds), never twice (`heldNotices`), `notifyMeeting` (save first; queue one per ticked person as one press through `sendMessage`), and `cancelAndNotify` (the notices are queued while the meeting exists, then it is deleted; earlier notices about it still in their hold are undone; if the delete fails the notices are undone). `src/lib/meetings.ts` calls these as `notifyAboutMeeting` and `cancelMeeting`.
- `src/components/meeting/AlsoNotify.tsx` in `MeetingFormModal` and a new cancel step in `src/components/forms.tsx`. Shown only once `src/services/meetingNotices.ts` finds `outbox.meeting_id` (so nothing is offered before the migration, and nothing appears and then vanishes).
- The store: a press with a meeting notice calls `queue_message` itself with `p_meeting_id` (`src/data/repo.ts`), because `save_changes` cannot pass it on; every other press is unchanged. The countdown says "with the Meet link" or "without a link" when it waited for one (`nextPressLink` in `src/lib/notify.ts`, `countdownLine` in `src/lib/notices.ts`).
- Labels: "Meeting notice" in Messages, the Inbox and Activity; email subjects "About your meeting", 会面通知, 會面通知. `preview.backend.ts` takes the kind and the parameter and refuses as the database does.
- The link stays inside the approved message: the assistant's recent messages and its copy of the caseload drop a notice's link line (`server/agent/tools.ts`); the student page has no outbox; logs keep only a link's host (Z0).
- `docs/access.json`: the `queue_message` note says a notice names a meeting of the same firm and student. Who may call it is unchanged.

**Not done here:** Google Meet making the link (William's branch, through the Calendar event). The wait for a link is tested with a stub; `google_meet` is not selectable yet, so in the app nothing waits. No change to `server/dispatch.ts`, `server/transport/*`, the allowlist, `server/google/*`, `shared/calendar.ts` or `assertQuiet`.

**Checks:** `scripts/test-meeting-notify.ts` (in `test:notes`, 48 checks, through the real store): nothing ticked queues nothing; one per person in their language; one countdown and one Undo; the reasons; never twice; cancel unticked; the link at 3 seconds, never, and no provider; every text within its limit. `scripts/test-outbox-db.ts` (+16, PGlite): another firm's meeting, another student's meeting and no meeting are refused, any other kind with a meeting is refused, the hold is 10 seconds, direct inserts are refused, one function with its grants, a deleted meeting leaves its notice. `scripts/test-meeting-links.ts` (+4, now 80): the link is in the notice and in no other message built for a student, nor the student page, `list_recent_messages`, any other tool, the prompt, the logs or the calendar body. `scripts/test-undo.ts` lists the new sender. `typecheck`, `lint`, `test:notes`, `test:outbox`, `build` pass. Driven in `preview.html` with Emily Chen (her father reads Traditional Chinese by email; her mother is on LINE): the previews, "2 messages, sending in 9s", both as Meeting notice in Messages and two approved lines in Activity; Undo cancelling both; nobody ticked queuing nothing; the "moved" wording and a no-change Save showing no rows; Cancel with nobody ticked; WeChat rows disabled with the reason; the student page without the link.

**Not seen:** the real database with the migration pushed, and a real send of a notice.

## Meeting links, Z0 (branch `feat/meeting-links-z0`, from `main` at `18aaf7a`)

Every meeting can carry an optional video link, and each firm has a default way of meeting, behind a provider interface that Google Meet and Zoom will implement. In this branch the only working provider is "Paste a link".

**Migration `20261215000014_meeting_links.sql`, pushed to the linked project on Dec 4 (by Aaron, after this branch was written; `migration list --remote` shows it), with `src/lib/database.types.ts` regenerated.** Named one after the latest version in either list below (`20261215000013`, in both). Columns only, no function restated: `meetings.video_link` (https only, 9 to 2,048 characters, no spaces or control characters), `meetings.video_provider` (`manual`, `google_meet`, `zoom`), `meetings.video_external_id` (1 to 255 characters), `firms.default_video_provider` (`none`, `manual`, `google_meet`, `zoom`; `none` by default). The whole chain runs clean in PGlite and ends with it.
- Remote (`npx supabase migration list --remote`, read only, Dec 4): 20261123000001, 20261123000002, 20261123000003, 20261123000004, 20261123000005, 20261124000001, 20261125000001, 20261125000002, 20261125000003, 20261126000001, 20261126000002, 20261126000003, 20261126000004, 20261126000005, 20261127000001, 20261127000002, 20261127000003, 20261128000001, 20261128000002, 20261129000001, 20261130000001, 20261131000001, 20261201000001, 20261202000001, 20261203000001, 20261204000001, 20261205000001, 20261206000001, 20261207000001, 20261208000001, 20261209000001, 20261210000001, 20261211000001, 20261212000001, 20261213000001, 20261214000001, 20261215000001, 20261215000002, 20261215000003, 20261215000004, 20261215000005, 20261215000007, 20261215000008, 20261215000009, 20261215000010, 20261215000011, 20261215000012, 20261215000013.
- Local (`supabase/migrations/`): the same 48, then 20261215000014.

**What is new, by where to look**
- `shared/meetingLinks.ts`: `VideoProvider`, `validateVideoLink` (through `safeHref`, https only, 2,048 characters, a sentence for each refusal), `providerLabel`, `availableProviders(status)` (only `manual` here), `withoutVideo`.
- `server/meetingLinks/types.ts`: `MeetingLinkProvider` with `create`, `update`, `remove`. Nothing implements or imports it. An implementation must never add an invitee or send a notification.
- Schedule and Reschedule (`MeetingFormModal` in `src/components/forms.tsx`): "Video link" with No video link or Paste a link. A new meeting starts from the firm's default (`videoChoiceFor` in `src/lib/meetingVideo.ts`); a rescheduled one keeps its own link. A bad link shows its sentence and nothing is saved. `scheduleMeeting` and `changeMeeting` check the link again before the store changes; a link alone does not touch the calendar event.
- The next meeting's card (`BriefCard`, on the Meetings screen and the student's Meetings tab) shows "Join link" with Open (`ExternalLink`, https only) and Copy (`src/components/meeting/JoinLink.tsx`). The Meetings screen shows that card only for a student with no drafts waiting, as before.
- Settings, Meetings: "How your firm meets", None or Paste a link. An owner changes it; a counselor reads it with "Only the firm’s owner can change this." Read and written directly on `firms` (`src/services/firmVideo.ts`, the same pattern as the time zone). Google Meet and Zoom are not listed.
- On a database without the migration: the firm's default reads as missing, Settings lists no Meetings, and the form offers no Video link, so nothing pasted is dropped. The field is also hidden while the default is still being read, so it never shows and then vanishes. Meetings are still read with `*` and saved through `apply_changes`/`save_changes` unchanged.
- Kept out: `server/studentLink.ts` is unchanged (it names its columns); the assistant's copy of the caseload drops the video fields (`caseload()` in `server/agent/tools.ts`); no prompt, summary or brief reads them; the calendar event is built field by field and `shared/calendar.ts` is unchanged.
- `server/log.ts`: a field value that is a link is now dropped, and a link in free text keeps only its host (it kept the path before, which for a meeting link can open the meeting). The checks found this; the change is two lines.
- Preview: `&video=off` is a server without the column. The student page (`/api/student` in `preview.tsx`) now carries the first student's meetings as the firm has them in this session, field by field as the server writes them, so a link scheduled here can be looked for on it (open it with `__go('/s#x')`).

**Item 12 (the meeting-scheduled notice draft) is not on `main`**, so nothing was filled from `video_link`.

**Not done: Z1 Meet, Z2 Zoom.** No OAuth, no outside call, no change to `api/google.ts`, `server/google/*`, `shared/calendar.ts` or `assertQuiet`. Nothing in sending changed.

**Checks:** `scripts/test-meeting-links.ts` (in `test:notes`, 76 checks): validation; the form starting from the firm's default; the counselor's read-only view; the database's refusals and the owner-only update in PGlite; and the link reaching none of the student page, the assistant's tools (`list_meetings`, `search_meetings` and others, run against rows that hold the link), its prompt and header (a real `/api/agent` turn against a stand-in model), the logs, or the calendar event (a real `putEvent` against the invented Google). A planted leak in `list_meetings` turns it red. `typecheck`, `lint`, `test:notes`, `test:outbox`, `build` and `check:bundle` pass. Driven in `preview.html`: owner sets Paste a link; Schedule with `https://example.com/j/123` shows Join link, Open opens it in a new tab, Copy says "Link copied."; `http://…` and `javascript:alert(1)` each show a sentence and nothing is saved; Reschedule keeps the link and saves a changed one; `account=counselor` sees the setting read only; the student page shows the meeting without the link.

**Not seen:** a link saved and read back on the real database, and the owner-only update of the firm's default there (both are checked in PGlite).

## Approve no longer fetches the meetings script (branch `fix/approve-meeting-chunk`, from `main` at `97714c3`)

Pressing Approve on a meeting card fetched `lib/meetings` by its deploy hash. A tab left open across a deploy asked for a file the new deploy no longer serves (the live miss was `meetings-Dg6ApvZ_.js`, which now returns the HTML page) and showed that fetch error on the card. `src/appMain.tsx` now loads `lib/meetings` with the app, so `scheduleMeeting` is already in hand, and `approveAgentProposal` no longer imports it. A page that never received the function says "Platinum was updated. Reload to continue." before anything is approved. The open tab has to be reloaded once; after that a later deploy does not break Approve.

## Hardening (branch `harden-and-bake`, from `main` at `a2af032`)

An overnight pass to make Platinum hold up with real families: finish PR 55, find and close what lets the wrong person reach, change, send or delete something, make failures end in a sentence with nothing half-written, and leave the checks and documents that prove it. One commit per item or fault. Nothing deployed.

**Migrations, written and NOT pushed** (push in this order, after each one's read-only pre-check; `docs/DEPLOY.md` has the list): `20261215000001_tighten_access`, `…02_rate_limits`, `…03_outbox_once`, `…04_reminder_owner`, `…05_reminder_edits`, `…07_file_paths`, `…08_student_links`, `…09_audit_trail`, `…10_integrity`, `…11_consent`, `…12_ai_budget`, `…13_audit_fixes`. There is no `…06`. The app keeps working with any prefix of them pushed: each feature that needs a new table or function detects its absence. `20261212000001` and `20261214000001` were already on the remote at the start.

**What is new in the code, by where to look**
- `server/http.ts` (one front door for every route: methods, size caps, strict schemas, one error shape, request ids, rate limits), `server/env.ts` (the only reader of settings), `server/log.ts` (the only logger; redacts by rule), `server/timeouts.ts` and `server/anthropicClient.ts` (every outbound call has a limit), `server/aiBudget.ts` (one daily AI allowance per firm, a share per member), `server/dataText.ts` (record text enters prompts as data it cannot close), `server/consentRules.ts` (the dispatcher's consent, stop-list and quiet-hours refusals, only with `TEXT_CONSENT=required`), `api/health.ts`.
- `save_changes` (migration `…10`): one press's edits and messages in one transaction, with version checks so a later save never silently erases an earlier one. The store's `save()` uses it and falls back to the old calls once when it is missing.
- `shared/rowContracts.ts`, `src/lib/reply.ts`: rows and server answers are checked; a bad row is skipped, not fatal.
- `src/lib/deviceData.ts`: every browser storage key, scoped by firm and person, cleared on sign-out.
- `shared/safeUrl.ts`, `src/components/ExternalLink.tsx`: only safe links are followed.
- `docs/access.json` (with `docs/ACCESS.md` generated from it by `npm run docs:access`): who may do what. `scripts/test-access.ts` checks every cell and fails on any table, function or route action not in it. **Add every new one there.**

**Checks added to `test:notes` / `test:outbox`** (58 scripts now): `test-isolation-offline` (every table, two firms), `test-access`, `test-pinning`, `test-routes`, `test-front-door`, `test-links`, `test-files-access`, `test-student-links(-db)`, `test-outbox-db`, `test-once`, `test-audit-trail`, `test-integrity`, `test-one-press`, `test-log`, `test-reliability`, `test-ai-budget(-db)`, `test-agent-adversarial`, `test-part-d`, `test-device-data`, `test-consent-db`, `test-deletion`, `test-signin`, `test-health`, `test-safe-defaults`, `check-headers`, `test-failures(-browser)`, `test-rows`, `test-size`, `test-review-fixes`, `test-audit-fixes`, `test-a11y` (keyboard stays inside modal sheets, focus returns to a menu's button, 44px targets under a finger, deadlines not told by colour alone). Plus `npm run check:bundle` (no server setting or preview code in the browser build) and CI in `.github/workflows/ci.yml`. The whole set passed twice from a fresh clone, in reverse and shuffled order, and with a faked clock.

**Scripts that write to the linked (production) project** now refuse without `ALLOW_LINKED_WRITES=1`: `test:isolation`, `test:ai`, `test:agent`, `test:phone:db`, `import:colleges`, `build:programs`.

**Seen with the real model: nothing.** `scripts/eval-profile.ts` (`npm run eval:profile`) is written and was not run: there was no `.env.local` with the key. Run it before families see drafts shaped by the profile, and before trusting the 3.5 prompt change (one added sentence in each system prompt: record text is information, not instructions).

**Not seen at all:** the real Supabase project (row level security, storage signing, Auth deletion, global sign-out, the new locks under real concurrency), real Google (the Picker's narrowed token, revoke, Drive, Calendar), a real Gmail send and a real phone text after tonight's dispatcher changes, production's headers in a real browser, a real touch device and a screen reader. `docs/CLICK_THROUGH.md` steps 26–37 cover these on the live site.

**Open, for the next agent** (detail in the release notes kept outside the repository):
- The Google OAuth `state` is single-use only through Google's code; a used-state table would close it (needs a migration).
- A non-reminder message approved in two tabs at once still makes two messages (needs a source-draft column on the outbox; touches what `queue_message` stores).
- `queue_message` and `cancel_message` keep `search_path = public, pg_temp`.
- An assistant draft whose approver never loads again stays pending in the database.
- The AI allowance counts by the UTC day.
- Validate the `not valid` constraints of `…10` and `…13` after their pre-checks.
- `/privacy` and `/terms` are DRAFT with marked blanks for a lawyer.

**Checks:** `typecheck`, `lint`, `test:notes`, `test:outbox`, `build` and `check:bundle` pass.

## Approve by default (branch `approve-only`, from `main` at `604bf9f`)

The rule a stranger can hold: **Platinum writes drafts and the counselor presses Approve.** The one exception is a switch the firm's owner turns on, for rule reminders only. One commit a numbered item (A1 to D7), plus the fixes the driven path found. Nothing changed in `server/dispatch.ts`, `server/transport/`, `server/phoneGateway/`, `api/dispatch.ts`, `api/phone.ts`, the outbox tables, `queue_message` or the allowlist. The path with pictures is `docs/approve-only/README.md`; the founders' script is `docs/CLICK_THROUGH.md`.

**Migration `20261214000001_counselor_profile` is written and NOT pushed.** Named after the latest remote version, `20261213000001` (`npx supabase migration list --remote`, read only). The app loads and works without it: the "How I work" section is not listed, nothing is counted, nothing is noticed. The same listing showed `20261212000001_calendar_event_id_check` in the repository and not on the remote.

**Part A, drafts then Approve**
- **A1, one switch** (`reminderSwitch` in `src/lib/reminders.ts` is the one mapping; `src/components/ReminderSettings.tsx`; `src/services/automaticReminders.ts`). A rule that is on is stored `needs_approval` with the switch off and `automatic` with it on; a mixed firm reads as off and its `automatic` rules act as `needs_approval`. Owner only on screen (the database lets any member write rules). With it on, the browser queues each due rule reminder on load and once an hour, exactly as "Send now" did (`trigger: 'automatic'`, the same `dedupeKey`), only where `canDeliverTo` says the recipient has a number or address on a channel Platinum sends on. WeChat, LINE, a reminder being reworded, and one undone in its 10 seconds stay drafts. The message is recorded as approved by whoever's browser queued it. "Send now", the "n scheduled" strip and the Scheduled filter are gone. **Not closed:** two devices loading in the same second can both queue the same reminder; the browser asks the database for taken keys first (`reminderKeysTaken`), and closing it fully means a change to `queue_message`.
- A reminder draft can be reworded before approval (`src/lib/reminderEdits.ts`): kept in `localStorage` (`platinum.reminder-edits.<firmId>`) by the reminder's key, cleared on skip, sign-out, once sent, after 30 days, or when the rule's own sentence changes.
- **A2, one Approve** (`MeetingReview.tsx`). Parent update and Recap open with the review. The filled button reads "Approve all" or "Approve all and send n messages"; no second dialog. Pressed with a sending part closed, it opens the part and sends nothing. By-hand messages are never covered. "What Nora is sent" shows the notice built by the function that builds the queued text (`recapNotice` in `src/lib/undoSend.ts`). An untitled meeting is "Meeting on Dec 3" (`src/lib/meetingName.ts`); stored titles are unchanged. The meeting's record reads "Approved. Sending to …" until the message has gone (`reportSendState`).
- **A3, Undo puts the draft back** (`src/lib/undoSend.ts`, `scripts/test-undo.ts`). The outbox row does not say what it came from, so the origin is found by recipient, kind and exact text; the cancelled row is left as the server wrote it and is not shown beside the returned draft. **An assistant draft that sends is recorded as approved in the database only after its 10 seconds** (a proposal can be decided once); a tab closed inside them is settled on the next load by matching the outbox row. A reminder typed on a task from `Remind` has no draft to return to.
- **A4:** `APPROVE_RULE` in `src/lib/approveRule.ts`, in Log meeting, an empty Inbox and Getting started's last row.

**Part B**
- **B1:** `heldMessage`/`heldReason` in `src/lib/held.ts`; the store's delete actions for a student, parent, task and meeting refuse while a message about it is waiting to go. A meeting's tie is inferred (the outbox row names no meeting).
- **B3:** `isLogged` in `src/lib/today.ts`. **B4:** "Parent update" in the Inbox, Messages and Activity; the stored kind, `?kind=parent_report`, the "Parent reports" tab and the email subject are unchanged. **B5:** `activityLine` in `src/lib/activityLine.ts` writes each line at display time; no stored row changes. **B6:** `badgeOf`, `notSentCount` in `src/lib/conversations.ts`.
- **B7:** no count or Google row until Google's state is known; "You are set up." once, only on a device that saw the list unfinished. **B8:** `lib/meetings` hands `scheduleMeeting` to the store at load, so Approve fetches nothing; remaining dynamic imports go through `loadPart` (`src/lib/updated.ts`), which shows "Platinum was updated. Reload to continue." **B9:** `startingStudent` in `src/lib/logMeeting.ts`. **B10:** `src/lib/sortingFacts.ts` is the one sentence, used in Settings and `/privacy`, tied by checks to what the server sends.

**Part C, small notifications** (`src/lib/notices.ts`, `NoticeLine` in `ui.tsx`, `scripts/test-notices.ts`)
- One line, 32px (36px on touch), 320px at most, bottom left of the page at 1024px and wider, above a decision bar or the bottom bar below that, and moved above any filled button it would cover (this is B2). At most three; a countdown, a failed save and a not-sent line hold their place.
- One press, one countdown: "3 messages, sending in 9s" with one Undo, also for the automatic run and the Inbox's "Approve all".
- `src/services/draftNotices.ts` (drafts ready, the assistant's draft, reminders to review, a reply) and `src/services/sentNotices.ts` ("Sent to …", "n messages sent", "Reminder sent to … automatically", a staying "Not sent to …"), only for messages queued in this tab. The reminders line says nothing on a device's first load.
- "Approved." and "Discarded." toasts are gone where the page visibly changed. Log meeting closed while drafting no longer moves the counselor to the review; the notification offers it.

**Part D, an assistant that knows its counselor**
- **D1:** `counselor_profiles`, `counselor_touches`, `observations`, each readable and writable only by its own member (`user_id = auth.uid()` and `is_firm_member(firm_id)`); the owner has no policy on a counselor's rows. Touches are counted through `record_touches(jsonb)`, security invoker, which takes firm and user from who is signed in. Proved in PGlite (`scripts/test-accounts-db.ts`, 176 checks). `src/lib/database.types.ts` edited by hand.
- **D2:** `src/lib/profile/` (`types.ts`, `learn.ts` with the table of minimums at its top, `touchBatch.ts`), `src/services/profile.ts`, `touches.ts`, `server/profile.ts`. Everything in `learned` is counted by code; a value under its minimum is absent. A draft's original text is kept in the json where the draft already lives (`original`, `notesOriginal`, `source.original`); no column. Rule reminders have no stored draft, so their decisions are a short log inside `learned`. A meeting has no owner on record: it is this counselor's when they approved something from it or logged a `met` touch that day, else it counts for everyone.
- **D3:** Settings, How I work (`src/components/HowIWork.tsx`, sentences in `src/lib/profile/sentences.ts`). Not listed when the table is missing.
- **D4:** `profileBlock` in `server/profilePrompt.ts`, 1,200 characters at most, last in the user turn for drafts and last in the assistant's system prompt. An empty profile leaves every prompt byte for byte as it was. Typed text is wrapped as data with `<` and `>` replaced. The assistant's general one-round rule and flat 120-word cap are loosened in the prompt; the model, budget, thinking and `AGENT_MAX_ROUNDS` are unchanged.
- **D5:** `src/lib/profile/notice.ts`: ten detectors, `rank`, `stillTrue`, `afterResponse`, `sentenceFor` with an `ActionSpec` as data. `promise` is the one that asks the model (`server/promisePrompt.ts`, feature `promises` on `/api/ai`, effort low), once when a meeting's notes are approved; the server drops anything the notes do not hold word for word.
- **D6, D7:** `src/services/noticing.ts` adds and closes observations when the firm's data changes. Today shows at most one line a load and three a day (`src/components/today/NoticedLine.tsx`, counted on the device in `src/lib/profile/shown.ts`), never on an empty firm or while Getting started is on the page. Each action (`src/services/noticeActions.ts`) opens or does something that already existed; none sends, queues or approves, and a check on the source holds that. For the assistant the browser sends at most three observation ids; `server/observations.ts` reads those rows as the caller and writes each line from the stored fact, so no text from the browser reaches the prompt. **"Shown" is not recorded when the assistant brings one up**, so Today may repeat it. The preview's sample firm now has a profile and an invented history (`preview.history.ts`); `&profile=empty` is a new firm's, `&profile=off` is no profile at all. `/privacy` has the paragraph. `scripts/test-saying.ts` holds the checks, including the one that fails on "ignored", "forgot", "neglect", "haven't bothered" or an exclamation mark.

**Never seen with the real model** (`test:ai` and `test:agent` were not run): D4's effect on any draft, the `promise` detector's answers, the assistant's "Also…" line, and whether the assistant takes several rounds for a request that spans students. **Not run:** `test:isolation`, anything against the linked database, a real send.

**Checks:** `typecheck`, `lint`, `test:notes` (new scripts: `test-undo`, `test-notices`, `test-profile`, `test-notice`, `test-saying`) and `test:outbox` pass.

**Next agent:** push nothing. William pushes the migration. Open points are listed in the pull request and under "What is left" in `docs/approve-only/README.md`.

## A stranger's first hour (branch `first-hour`, from `main` at `ea95ae4`)

The goal: on Dec 6 a counselor who has never seen Platinum signs up alone on an empty firm, brings in students, logs a meeting, reviews and approves the drafts, and sees the parent update go out, with no dead end. Eight parts, one commit each. The driven path, its pictures, the records table and the 26-route sweep are in `docs/first-hour/README.md`; the founders' script for the live site is `docs/CLICK_THROUGH.md`. No migration, no new dependency. Sending is untouched: nothing changed in the dispatcher, the transports, the outbox, the allowlist or the phone gateway.

**Part 1, the empty firm**
- `GettingStarted` (`src/components/today/GettingStarted.tsx`, rules in `src/lib/gettingStarted.ts`) replaces `NewFirm` on Today: five rows that tick from the firm's data. Row 1: any student not archived. Row 2: any such student has a parent (the button opens `/app/students/<id>?parent=new`, which the Overview's Family section reads). Row 3: this counselor's Google is connected; optional, and left out when the server has no Google. Row 4: a meeting with notes. Row 5: anything approved. The list shows until rows 1, 2, 4 and 5 are ticked or `Hide` is pressed (`localStorage`, `platinum.getting-started.hidden.<firmId>`).
- **Sample or real** (`src/lib/sample.ts`): a student is invented when first name, last name and email all match one of the ten seed students. Ids cannot be used because the sample is saved with fresh ones. A renamed sample student counts as real, which only hides `Reset demo`. A check fails if the list and the seed disagree.
- Settings, Data: `Reset demo` is on the page only while every student is invented; `Start empty` is `Delete all data` with its typed confirmation.
- Sign-up and firm set-up link `/terms` and `/privacy` and say this is a free early version.

**Part 2, import** (`/app/students/import`, `src/screens/counselor/ImportStudents.tsx`, `src/lib/csv.ts`, `src/lib/importStudents.ts`)
- A CSV or TSV file or pasted rows, parsed in the browser. Match the columns (by header, no model), review every row in a table, import. The file is never uploaded and nothing goes to a model.
- It saves through `addImportedStudents` in the store, which calls the store's own `addStudent`, `updateStudent` and `addParent` inside `batch()`, ten students a call, and waits for the write queue. One Activity line a run (`logImport`). `Undo import` (`removeImportedStudents`) is for the firm's owner, because the database lets only an owner delete a student.
- Nothing is drafted, queued or sent: reminders, weekly texts and the Inbox come from tasks and meetings, which an imported student does not have.
- A grade becomes a graduation year with the school year turning in August. Phones are stored as typed, as the app's forms do. `&savefail=2` in the preview refuses the second save.
- The example sheet is `docs/first-hour/sample-caseload.csv`, imported by the screen with `?raw`, so there is one copy.

**Part 3, faults from the live site**
- `withoutCounselorIntro` (`server/agent/text.ts`) keeps each sentence's own space and the line breaks.
- `kindLabelOf` (`src/lib/conversations.ts`) labels a stored `reminder_upcoming` with no task and no rule, and a typed message, "Message". No migration. The email subject for these is unchanged.
- A Settings section the server has off is not listed (Phone, Google), and the Picker entries are not offered without a Picker key. The preview has no `/api/phone`, so Settings there has no Phone.
- Calendar Retry: `putEvent` (`server/google/calendar.ts`) looks for an event already carrying the meeting's mark before making one, and the browser runs one request a meeting at a time (`src/lib/oneAtATime.ts`). Proved against the invented calendar only.
- Reminders (`src/lib/reminders.ts`): a Chinese reminder names the kind of task in Chinese and puts an English title after it in brackets; a rule reminder greets by first name. Editing one language of a two-language message shows which side was left behind (a warning; nothing can re-translate).

**Part 4, nothing lost**
- Log meeting keeps its notes on the device (`src/lib/unsaved.ts`, key `platinum.unsaved.<firm>.meeting.<student>.<meeting or new>`), written 400ms after a change, cleared when the save lands, on Discard, on sign-out, and after 30 days. Closing Log meeting, Write a message, the template editor or the import review with unsaved text asks first. `useBlocker` is not usable with this router, so the import guard holds the router's push and replace; the browser's Back is not held.
- Drafting (`src/services/meetingDrafting.ts`, `src/lib/drafting.ts`): one path, one request a meeting, 150 seconds at most, state on the device under the meeting's id. A failure shows "The drafts could not be written." with `Try again`. **A real student no longer gets the fixed stand-in drafts when the model cannot be reached**; only invented students do, marked Sample. The preview calls `allowPreparedDrafts()` so a typed student can be reviewed there.
- `attempt(work)` in the store runs store actions, waits for the write queue and answers `{ ok }` or `{ ok: false, reason }` with a finished sentence. The student, parent, schedule and Log meeting forms use it and stay open with what was typed. One-press actions get a toast that names what did not happen, with `Try again` (never for a save that would queue a message). `&offline=1` in the preview turns the network off.
- A save refused for an ended session signs the counselor out locally; the gate sends them to sign in and back to the same `/app` path (`src/lib/returnPath.ts`).
- `ErrorBoundary` around each page inside the sidebar, around the signed-in app, and around `/s` and `/me`. `Report a problem` (`src/lib/report.ts`) is a `mailto:` to `VITE_CONTACT_EMAIL` with the path (no query, nothing after `/s`) and the version; not shown when the variable is unset.
- The first load shows a skeleton shaped by the address.

**Part 5, screens**
- `ScrollRow` (`ui.tsx`) is the row that scrolls sideways with a faded edge and an arrow; `Tabs`, Settings' sections, Documents' places and Messages' filters use it. `HeaderActions` folds a header's buttons on a phone into the filled one and "More"; `PageHeader` takes `tools` (never folded) and `menu` (always under More).
- Below 1024px the round New button is gone; "+" and Search sit at the top right of every page. Bottom padding is 88px.
- `Reveal` now removes closed content from the page 240ms after closing (Today reported ten unnamed buttons: they were named buttons inside closed rows).
- Today has no header search; "/" opens the command bar, which now finds parents. A zero in a `StatTile` is muted.
- Students: `Remind` is drawn on rows whose waited-on task is past due, on hover and focus elsewhere, always on touch. The name column is 280px at most; rows stack below 784px of table width.
- Meetings: `Log meeting` and `Schedule` are in the header only and act on the student open in the pane. Messages opens the first conversation that needs attention when there is room for two panes (about 1110px of window, not 1024px); a reply opened that way stays new until the pane is used. A parent's row shows the parent's initials. Row states are a dot and a word.
- Student page: "n late tasks" is one link; a college row keeps status and `Edit`, the rest under "…". Buttons and links on the sample student's page at 1440px: 93 before, 84 after (the 71 in the brief could not be reproduced).
- Documents' "All students" has "Student" and "Files". Firm uses `Columns`.

**Part 6, the first week**
- `Download my data` (Settings, Data, any member): `src/lib/exportData.ts` and a store-only `src/lib/zip.ts`. Six CSV files; `students.csv` imports back through Part 2 and a check proves it. Left out: drafts, unsent messages, unapproved recaps, replies from families, ids.
- Records: the table of add, edit, delete and undo is in `docs/first-hour/README.md`. New: delete a student (owner, Profile, typed DELETE, refused while a message about them is in its 10 seconds), Undo toasts after archiving a student or deleting a task, college, parent, thing to remember or essay, `Edit` on a thing to remember and on a held meeting's name and day, and "Skipped reminders" in Settings. The gaps that need a migration are listed there.
- `InventedLine`: "These are invented students." with `Remove them` (owner), on Today and Students; `removeSampleStudents` removes only them.
- The assistant's empty thread has three requests that fill the box. `src/lib/pageHelp.ts` holds every page's "?" in three lines; a check fails on a fourth.
- The student's page names the firm and counselor at the top and every empty section says what will show there. What the page receives did not change.

**Part 7:** `addressOf` uses the platform's client address when deployed.

**Part 8, the path driven** (`docs/first-hour/README.md`, pictures in `docs/first-hour/path/`)
- Run A (one student by hand) and run B (the sample sheet), each at 1440px and 390px, reach "Sent" for the parent update in the preview. The preview has no model and no real send: drafts there are prepared text marked Sample.
- Fixed on the way: `Add student` lands on the Overview with "(name) was added."; the student's contact choice follows what was typed until chosen; the prepared drafts carry one parent update so the preview can finish the path; the recap notice reads "with 1 next step" (this is the text of a message that is sent); empty states on Inbox, Students, Meetings, Messages, Queue, Documents, Activity and Firm say what goes there; "Load the sample" is gone from the empty Students page.
- `window.__preview` gained `__go(path)` (move without a reload), `offline`, `expire()`; switches `&savefail=`, `&offline=1`, `&draftfail=`, `&drafthang=1`, `&crash=1`, `&student=new`.
- **Left for a founder:** `Undo` on a meeting's parent update stops the send, but the update still reads Approved in the review and does not return to the Inbox (as on `main`; in the sending code this run did not touch). A parent, task or meeting deleted while its message is queued does not stop that message. The other open points are under "What is left" in the README.

**Next agent:** nothing is half done. The six gaps that need a migration are listed in the README's Records section; none is written.

**Not run:** `test:ai`, `test:agent`, `test:isolation`, anything against the linked database, a real model, a real Google, a real send. **Checks:** `typecheck`, `lint`, `test:notes` (now with `test-import`, `test-faults`, `test-unsaved`, `test-saves`, `test-export`, `test-records`) and `test:outbox` pass.

## Structure, lines and placement fix (branch `structure-fix`, from `main` at `64ae062`)

Front end only. Nothing changed under `api/`, `server/`, `shared/`, `supabase/`, `src/store/` or `src/services/`; no migration; no new dependency. It fixes what an audit of the redesign found: headings and facts with nothing to anchor them, Meetings as a wall of text, and buttons for the same job in different places. Before and after pictures of the 26 routes and the numbers are in `docs/redesign/structure-fix/`.

**The rules now in the shared components** (`src/components/ui.tsx`, shown in `/app/styleguide`)
- **Every section heading sits on a line.** `Section` (through `CardHeader`) and `RuledHeading` (for a heading that is not a `Section`, `level={3}` under another) put the heading, its count and its text links on one baseline over a 1px `--color-line`, 12px under the text, 16px above the content. A list under a heading starts straight under the rule and its last row keeps its bottom line.
- **`Facts`** is the definition list for loose facts: label left, value after it, a line under each 40px row; `line` sets them side by side on one row.
- **`Columns`** is a page of two columns with a 1px line as tall as the shorter one. It measures its own width (a container query at 700px), not the window's, because the Page gets narrower beside the peek and the assistant.
- **`PageHeader`** takes `rule` (a line under the header block) and `below` (tabs or a toolbar that sit on that line), and keeps the buttons on the title's baseline. With no buttons the "?" stays on the title's row on a phone.
- **Where actions go:** page actions top right with the one filled button last and "?" after it; section actions as text links on the heading row; row actions at the far right (quiet button, text links, destructive last in `text-bad`); `DecisionBar` for a decision (stuck to the bottom, a line above, the reason at its left); `ModalFooter` for a dialog (note at the left, Cancel, then the filled action); `SectionFooter` or `Section footer` for a form's Save, shown only once something changed. `IconButton` gives an icon-only button its name and tooltip.

**Pages**
- **Meetings** (`Meetings.tsx`, `MeetingReview.tsx`): a three-row header (who, `Facts` in a line, the review bar with the page's one filled button), then an accordion of six ruled parts. The first unapproved part is open; approving one closes it and opens the next. J/K move, Enter opens, Cmd/Ctrl+Enter approves the open part. A part that sends (Parent updates, Recap) cannot be approved from its closed row: its button reads "Review". "Approve and send the rest" now asks first and shows every message that will go in full (on `main` it did not ask). Parent updates open in the parent's language; English and Both are one press away. `?tab=calendar` opens the Calendar (`?view=calendar` is rewritten to it). `ApprovalCard` takes `startEditing`: on `main` Edit did nothing inside the Meetings review, because the card ignores its editor when it is given `children`.
- **Today**: `Columns`; search on the buttons' row; the Follow-ups number counts students waiting on someone, the same as the list; To review rows are student, what it is, `Review`. An empty firm shows `Upload` and a filled `Add student` only.
- **The season line** (`components/today/SeasonLine.tsx`, `Line.tsx`): each deadline dot is a named button, reached by Tab and the arrow keys; hover or focus grows it and shows a label; a press opens a popover (a bottom sheet on a phone) of that day's deadlines, each row opening the student's peek, with "See these students" to `/app/students?ids=a,b,c` (a new filter on the roster, with "Showing n students" and `Show all`). Dots closer than 12 real pixels merge. It now shows on phones.
- **Inbox**: tabs on the header's line; one `DecisionBar` in the reading pane with warnings inside it; rows lead with the kind, then the recipient; tick boxes always visible.
- **Students**: Sort and Search on the title's row; ticking rows keeps everything in place and adds a "2 selected" bar; the action column is 88px; "Next deadline" is red only when late or within 3 days.
- **Student page**: "Next meeting" (`BriefCard`) is `Facts`; the tab row sits on the header's line; "To review (n)" is a quiet button; college rows show status, `Edit`, `Find in the directory` or `Figures`, and `Remove` at all times (after the redesign they were under "Edit"); Profile and List draft are form sections with a Save footer.
- **Messages and Activity**: five filters on one row with the kind filter behind an icon in the search field; queue counts inside the Paper; Activity is one line per entry on the `Line`.
- **Documents, Templates, Firm, Settings**: `Upload` is Documents' filled button (`FileBrowser` takes a `header` render prop); Templates has one filled `New template` with a menu; "To file" rows have Save and Delete on the fields' row; Settings Phone and Data are `Facts`; one sentence a row.

**Shell** (`Layout.tsx`, `AgentPanel.tsx`, `index.css`)
- The assistant is remembered in `sessionStorage` (this tab only) and is never open at launch below 1024px. The old `localStorage` value is removed on the first toggle.
- At 1440px and wider the Page gives up 504px beside the assistant or the peek (`body:has(...) #main` in `index.css`), so neither covers the page's buttons.
- Phone: the bar is Today, Inbox, Students, Meetings, More, with Messages first under More. `main` has 132px of bottom padding so the round New button never covers the last row, and the button is hidden while a `[data-decision-bar]` is in the page.
- Dark: `Logo` renders two files and CSS shows one. `logo-light-240.webp` and `logo-light-480.webp` are made by `npm run build:brand` from the master's own pixels (how dark a pixel is becomes how opaque it is, in porcelain). This is the one place the logo is not "only cropped and resized".
- `Portrait` shows two initials at every size (11px at 24px).

**Choices made without asking** (the full list is in the pull request)
- The files for Documents, Templates, Firm and Settings were changed in one pass, so their Part 3, 4 and 5 changes are in the Part 1 pages commit. A last commit, "Joining the parts", holds the fixes made when the parts were put together.
- Today's "late" beside Follow-ups counts late students (5), not late tasks (12), so it agrees with the list.
- Today's page search placeholder is cut short ("Find a stu…") at 1440px beside a long greeting; it is whole on wider screens and phones.
- Meetings keeps `Log meeting` in the page header and in the right pane's first row, as the prompt describes both.
- The student page went from 425 to 464 words: every college row now shows its three actions.
- In a Messages thread and the queue the decision bars are not stuck to the bottom, because several sit on one page.
- The decision bar's main action is filled only where it is the page's one filled button (the Inbox). In Meetings and on the parent report it is quiet.

**Not seen in the preview:** the assistant's replies (no agent backend there), a connected phone in Settings, `&google=off` and `&google=reconnect` after this change, the student link modal, the List draft review screen, and most of the student page's tabs in dark and at 375px beyond the screenshots. Reduced motion was exercised on the season line only.

**Checks:** `typecheck`, `lint` and `test:notes` pass (149 screen checks unchanged, contrast 112 pairs). No model, no live database, no deploy.

## "The Page and the Line": the redesign (branch `page-and-line`, from `main` at `c5fd7c3`)

Front end only. Nothing changed under `api/`, `server/`, `shared/`, `supabase/`, `src/services/`, `src/store/`, `src/lib/calendarSync.ts` or `src/lib/approvalSends.ts`, and there is no migration. One new dependency: `@fontsource-variable/newsreader`. Before and after pictures and the measurements are in `docs/redesign/` (start at `docs/redesign/README.md`).

**How the app is put together now**
- **Desk, Page, Paper, Float.** `src/index.css` holds the tokens (new: `paper`, `paper-edge`, `under`, `thread`, `faint`, `portrait-1..6`), the ten type roles as utilities (`text-display`, `text-title`, `text-section`, `text-row`, `text-body`, `text-label`, `text-caption`, `text-lede`, `text-letter`, `text-numeral`) and the surfaces (`page`, `float-page`, `float`, `paper`, `row`). Tailwind's own size names are set to the roles (`text-xs` is 13px), so nothing can be under 13px. `min-h-11` is 40px with a mouse and 44px under a finger.
- **Shell** (`src/components/Layout.tsx`): the sidebar on the desk (Search, New, six places, More, Assistant, account), one `<main class="page">`, and below 1024px a bottom bar with a round New button. `actions.tsx` holds the five New actions; `CommandBar.tsx` is ⌘K; `Peek.tsx` is the student beside the list (`?peek=`).
- **Shared pieces** (`src/components/ui.tsx`, `Portrait.tsx`, `Line.tsx`, `settings.tsx`, `StudentColumn.tsx`): `Section` replaces `Card` on pages (no page renders `Card`), `Paper` holds anything written to a family, `Status` is a dot and a word, `KindIcon` replaces kind chips, buttons are Primary, Quiet or Text (the old `secondary`, `remind` and `danger` names map onto them), `Tabs` are text with a sliding underline. `/app/styleguide` shows each in every state.
- **Movement** is all in `index.css`; `useGo()` in `motion.tsx` is the navigation that uses a view transition. It must not wait on `requestAnimationFrame` inside the transition's update: frames are held then, and the page froze for four seconds when it did.
- **Checks:** `scripts/check-contrast.ts` (`npm run test:contrast`, now part of `test:notes`) reads both themes out of `index.css` and checks 112 pairs. Light `--color-warn` moved from `#986319` to `#956118` so it reaches 4.5:1 on `accent-soft`. `src/landing/landing.css` still carries the old value as a fallback.

**Differences from the specification** (the full list is in the pull request)
- An action that is no longer always visible: a college's plan, deadline, Remove and "Find in the directory" open under that row's "Edit" on the student page. Reminder rule descriptions in Settings are tooltips.
- Removed sentences that were not actions: Today's "Next: …" and "Tomorrow: 2 meetings" lines, and the "Open Messages" link in the on-their-way line (rows have Undo).
- Meetings: the review still shows each item's own Approve, Edit and Discard beside the section's "Approve", and the word count went up because all six parts are open.
- A draft inside a Messages thread is not a Primary button, to keep one Primary per view.
- `?tab=queue` on Messages opens the Queue tab; the Scheduled filter is `?tab=scheduled`.
- Not wired: an AI draft fading in line by line (`Paper` takes `arriving`, no page passes it). Loading skeletons and failed-load states exist as components and on Firm and the workspace splash; the other pages read data already loaded and have no load of their own.
- Portrait initials are 40% of the portrait, so 16, 19 and 26px at the three large sizes, and one letter at 24px.
- The screens were driven with puppeteer from a scratch folder, not Playwright: neither is a dependency of this repository and only one new dependency was allowed.

**Not seen in the preview:** the assistant's own reply and proposal Papers (the preview has no agent backend), a real student link (`/s`), Back closing the peek in a real browser history (the preview uses a memory router; Escape takes the same path), the sign-in first-paint motion, the row-to-header portrait morph.

**Checks:** `typecheck`, `lint` and `test:notes` pass. No model, no live database, no deploy.

## Replies to emails, shown in Platinum (branch `gmail-replies`, from `main` at `81257a0`)

When a student or parent replies to an email Platinum sent from a counselor's Gmail, the reply shows in that person's thread on Messages and as a row in the Inbox. Email only. Nothing is sent by this.

**Off unless turned on twice:** `GMAIL_REPLIES=on` on the server, and "Show replies" pressed in Settings (the `gmail.readonly` scope on that counselor's connection). With either missing nothing is asked of Google, nothing is read, and no conversation id is stored.

- **The one Gmail read** is `gmailRead` in `server/google/replies.ts`: a thread (`format=full`) or a message (`format=minimal`, to learn its thread) by an id Platinum stored, checked against `^[0-9a-f]{1,32}$` before it goes in the address. No list, search, history, label or watch call exists. `scripts/test-replies.ts` fails if any other Gmail address is requested, and if any other file builds one.
- **`checkReplies(caller)`** uses only the caller's own connection and only outbox rows that caller approved (email, sent, last 30 days). At most once a minute for each counselor (`google_connections.replies_checked_at`, written before reading), 20 lookups of older emails and 40 conversations a call, inside 20 seconds. A message is a reply when it has no `SENT` or `DRAFT` label and is not from the connected address. It answers `{ added }` only. A 404 is passed over; a 401 asks for a fresh token once; 403, 429, 5xx or an ended grant end the run quietly. Nothing is logged.
- **Reply text is untrusted** (`server/google/replyText.ts`, pure). The first `text/plain` part, else `text/html` with tags removed, else Gmail's snippet; the quoted earlier message is cut ("On … wrote:", the Chinese "…寫道：", an Outlook header block, lines starting with `>`); NUL and control characters removed; 20,000 characters at most. The screens put it on the page as plain text: no HTML, nothing made into a link. Attachments are counted, never downloaded.
- **Never given to a model.** `loadCaseload` loads replies only when asked (`{ replies: true }`, the browser's call). The assistant's copy of the caseload has none, so `list_recent_messages`, the student summary and the Inbox tool cannot see them. A check fails if anything under `server/agent` touches them.
- **Sending never depends on it.** `GmailTransport` returns Gmail's `threadId` when there is one (`gmailSent` parses it as optional); the dispatcher saves it in its own update after `markSent`, and a failure there is ignored. A missing column or table (migration not pushed) means: sends are marked sent as today, the firm loads with no replies, a check does nothing.
- **Migration `20261213000001_email_replies`** (not pushed): `outbox.gmail_thread_id`, `google_connections.replies_checked_at`, table `inbound_messages` (members select, as the outbox; only the service role writes), `mark_reply_seen(reply)`. Named `…13…` because the latest remote version is `20261211000001` (`npx supabase migration list --remote`, read only) and the unmerged tip of `claude/project-thread-ymq8xl` holds `20261212000001`. `src/lib/database.types.ts` was edited by hand to match.
- **The permission** follows the calendar's pattern exactly: `connectInput.replies`, the signed state's `r`, asked for only when requested this time or already on, recorded only under the same rule, kept across a reconnect, outcome `replies_on`, action `replies_off`. It can only be turned on when sending from Gmail is on.
- **Screens.** `ReplyBubble.tsx`: on the left, outlined, with the sender's name, the address when it is not the one on file, the time and "1 attachment, open it in Gmail". `timeline()` in `src/lib/conversations.ts` merges sent messages and replies by time. The conversation list shows a dot and the reply's first line while it is unseen; opening the thread calls `mark_reply_seen`. The Inbox has a Replies tab (hidden while empty) and a "Replies" group first under "By student"; a row's pane shows the text with "Open the conversation" and "Mark as read". No approve button anywhere.
- **Preview.** Two invented replies are in the preview sample (Kevin, already read; Emily's father in Traditional Chinese, unread, one attachment). `preview.html?replies=on` or `replies=off` shows the Settings block in each state.
- **Fake mode.** With `GOOGLE_FAKE=1` the invented Gmail now gives hex ids like Gmail's, and answers a thread read with the sent email and one invented reply.

**Choices made without asking:**
- "Seen" is for the whole firm: one member opening the thread clears the dot and the Inbox row for everyone.
- The student page lists no sent messages today (it links to Messages filtered to the student), so nothing was added there; that filtered Messages view shows the replies.
- The Inbox counts unseen replies in its number (the sidebar badge and Today's "to review").
- A reply whose sender is the counselor's own address is skipped even without a `SENT` label. Messages labelled `SPAM` or `TRASH` are not treated specially: the prompt's rule was followed as written.
- When replies are on for the connection, the server also requires that it can still send from Gmail.
- Replies already stored stay visible after "Stop showing replies" or after `GMAIL_REPLIES` is unset. Only new reading stops.
- A sent email whose Gmail message is gone (404 on the lookup) is remembered in the function instance's memory only, so a cold start asks once more.
- `runDispatch()` now resolves to how many messages were sent, so the browser can check for replies after a send.
- The assistant test's "whole migration chain" check no longer names one file as the last.

**Checks:** `typecheck`, `lint`, `test:notes` (new `scripts/test-replies.ts`, 94 checks; 21 new screen checks; 14 new database checks of the table's policies and `mark_reply_seen` in `test-accounts-db.ts`) and `test:outbox` pass.

**Never run:** the real Gmail API (every Gmail answer in the tests is written from Google's reference pages, and `messages.send` returning `threadId` was not read there, so it is parsed as optional), Google's consent screen with the new scope, the live database, a model. `GOOGLE_FAKE=1 npm run dev` was not opened in a browser: it needs a database to sign in to, and the only one linked here is production. The fake path was run offline instead (section 10 of `test-replies.ts`: send through the dispatcher, then a check stores the invented reply). The screens were seen in `preview.html` only.

**For William, in this order:** add `gmail.readonly` to the Google project's Data access (keep it in Testing with both founders as test users); `npm run db:push`; set `GMAIL_REPLIES=on` in Vercel and redeploy; press "Show replies" in Settings; approve an email to an allowlisted address, reply from it, open Messages.

**Limits:** replies appear only while someone has the app open; a new email that is not a reply never shows; emails sent before the scope was granted are covered for the last 30 days only; real firms cannot use this until Google's restricted-scope review and yearly security assessment are done, or the design changes to a Reply-To address.

## "The assistant could not reach Claude" on a long thread (same branch)

**Confirmed in the Vercel log** of `/api/agent`: Anthropic answered 400, "messages.80: `tool_use` ids were found without `tool_result` blocks immediately after".

- **Cause.** `loadHistory` in `server/agent/run.ts` read a thread's *oldest* 80 rows. Once a thread passed 80 rows the assistant never saw anything newer, and when the 80th row was a tool call whose result was the 81st, every later turn in that thread was refused. The general thread of the live firm reached that.
- **Fix.** The newest 80 rows are read, and `wellFormedHistory` makes whatever was stored acceptable: it starts at something the counselor said, a tool call without its result loses the call, a result without its call is dropped. No stored row is changed and no migration is needed.
- Checks: `typecheck`, `lint`, `test:assistant` (6 new checks). Not run against the model.
- Seen and not fixed: after a deploy, a tab opened before it fails on Approve with "Failed to fetch dynamically imported module …/meetings-….js", because `approveAgentProposal` loads `src/lib/meetings` with a dynamic import and the old file is gone. Reloading the page clears it.

## Meetings that never showed as on the calendar (branch `claude/project-thread-ymq8xl`, from `main` at `81257a0`)

**Confirmed on the live site**, by pressing Retry on a meeting and reading both answers: `/api/google` `calendar_put` answered 200 with an event id (Google made the event), then `apply_changes` answered 400, code `2201B`, "invalid regular expression: invalid repetition count(s)".

- **Cause.** `20261207000001_calendar` checks `meetings.google_event_id` with a regular expression whose count is `{1,1024}`. Postgres allows at most 255, and reads the expression only when a row with a value is written. So no event id could ever be saved. The store undid the change, the meeting went on saying "Not on your calendar yet", and each Retry made one more event in Google, because the server found no id on the meeting.
- **Fix.** `20261212000001_calendar_event_id_check.sql` replaces the check with one that can be evaluated (same characters, at most 1024). **William has to push it**; until then nothing changes on the live site. The file is named one after the latest local migration; `npx supabase migration list` could not be run here (not linked), so check the name against the remote list before pushing.
- `scripts/test-accounts-db.ts`: two checks in PGlite. Without the new migration they fail with the same error the live database gave.
- **Left on William's calendar:** one event for each Retry so far on the Dec 3 meeting (three of them pressed while finding this). They have to be deleted by hand in Google Calendar; the next Retry after the migration makes the one that is kept.
- Not done: `putEvent` still makes a new event whenever the meeting holds no id, without first looking for one it already made for that meeting.
- Checks: `typecheck`, `lint`, `test:notes` pass.

## The assistant kept to the preferred channel (branch `claude/project-thread-ymq8xl`, from `main` at `90709af`)

William, on the live site: a student who prefers email was drafted a text by the assistant, and approving it failed ("Connect Gmail in settings so Platinum can wake your phone").

- **Cause.** `propose_message` never read a student's `preferred_channel` (only a parent's `channel`), and `pickSendable` fell back to any channel that could send. On the live firm Google was connected for Drive only ("Sending from Gmail is off"), so email could not send, a phone was connected, and the draft became a text. That text then failed, because the phone is woken through Gmail.
- **Fix** (`server/agent/channels.ts`, `server/agent/tools.ts`). The student's preferred channel is read. When someone prefers email or text and that channel cannot send, the tool refuses and says why, so the assistant tells the counselor instead of drafting on another channel; a channel the counselor asks for by name still wins. A preference for WeChat or LINE (never sendable) still falls back as before. Text through the phone counts as sendable only when Gmail is connected too.
- `src/lib/derive.ts`: the Inbox rows for a meeting recap and essay feedback showed "Text" whatever the student preferred; the send itself already used the preferred channel. The label now matches.
- Weekly texts are still always texts, on purpose.
- Checks: `typecheck`, `lint`, `test:notes` (6 new assistant checks), `test:outbox` pass. Not run against a model or the live database.
- **A meeting card that would not save (same branch, second commit).** William, live: the assistant failed twice to save a meeting card. By reading the code, the likeliest cause is that `20261211000001_agent_proposal_kinds` is not applied to the live database (this log said twice it was still to be pushed), so the check on `agent_proposals.kind` refuses `schedule_meeting`, `apply_template`, `task_change` and `add_college`; `message` cards save, which fits. **Not confirmed**: this machine is not linked to the project, so `npx supabase migration list` could not be run. `insertProposal` now tells a refused kind (23514) apart, so the assistant says a migration is missing instead of retrying. Approving a meeting card calls the same `scheduleMeeting` the Meetings screen uses, which writes the event; the calendar scope is `calendar.events.owned`, which allows writing.
- **An approved meeting that did not reach Google Calendar (third commit).** The migration was indeed missing; William pushed it and the card saved. Approving it made the meeting but no event. Cause, read from code: `syncMeetingToCalendar` decided "calendar off" from the browser's held Google status, which is only loaded by a screen that shows something of Google's (Settings, Meetings, Documents). Approving from the Inbox or the assistant's panel before any of those had been opened skipped the sync silently. `src/lib/calendarSync.ts` now asks the server for the status first when it has none. Not tried against a real Google Calendar. A meeting skipped this way shows "Not on your calendar yet" with a button on the Meetings screen.
- Read on the live site, nothing pressed: the redirect address in code is `/api/google` on the site's own address unless `GOOGLE_REDIRECT_URI` is set (`server/google/config.ts`). The connected phone's wake address is a different Google address from the one now connected; not looked into.

## Google site verification file (branch `claude/project-thread-lebemi`, from `main` at `853db67`)

`public/googlea3e212f4457003eb.html` is Google Search Console's HTML-file proof that we own the deployed site, needed for Google OAuth brand verification. It must stay byte-for-byte as Google issued it (53 bytes, no trailing newline), and it must stay in the repo after verifying, because Google re-checks it. Vercel serves files in the build output before it applies the rewrite to `index.html` in `vercel.json`, so no routing change was needed. `npm ci` fails on `main` because `package-lock.json` is out of step with `package.json` (the `@typescript/native` platform packages); this branch does not touch that.

## Today, Inbox and Students (branch `today-inbox-students`, from `main` at `e6397b2`)

Three screens rebuilt, front end only. Nothing under `api/`, `server/`, `shared/` or `supabase/` changed, no dependency was added, and approval is as it was: a message's full text is shown before it can be approved, and everything still goes through the Inbox and the outbox.

- **Today** (`src/screens/counselor/Today.tsx`, `src/components/today/`). A greeting and the day in one sentence, quick find (`/` focuses it; Today only), the season line, four tiles, follow-ups, today's schedule as a timeline, the caseload ring, and what the assistant has ready. The calculations are pure functions in `src/lib/today.ts`; quick find's search is `src/lib/quickFind.ts`.
  - The one background element is `Guilloche.tsx`: a diploma seal's engraved line work, behind the Today header only. Its colour is the new `engrave` token (one value for each theme).
  - The ring and the season line are hand-written SVG and CSS. The ring's radius is chosen so its circle is 100 round (Chrome ignores `pathLength` on a `<circle>`).
  - "Open Assistant" opens the layout's panel through `openAssistant()` in `AgentPanel.tsx` (a window event the panel listens for).
  - Tomorrow's meetings are no longer rows on Today: the schedule is today's, with one line under it saying how many are tomorrow.
- **Inbox** (`src/screens/counselor/Approvals.tsx`, `src/lib/inbox.ts`). Tabs with counts in `?tab=`, a search, a sort in `?sort=` (anything but "By student" is one flat list), tick boxes with a bar that runs the existing `ApproveAll` over the ticked rows, and "N days late" on a row whose task is overdue. The kind select is gone; an old `?kind=` link still filters and shows as a chip. The list, the reading pane, `?item=`, the keys and the phone behaviour are unchanged.
  - **The list column, decluttered (a fourth commit).** "By student" is one group for each student (`inboxGroups`: rows the most late first, then the newest; a template's batch keeps its own group; Files and College list drafts are still groups at the end). A heading has a "Select all" tick and no Approve button: approving several is only the selection bar's. Tick boxes show on the row pointed at or focused, and on every row once one is ticked; on a touch screen (`(hover: none)`) there are none until "Select" in the controls line. The student and the sort are two text menus (`Menu` from `components/files/browser/`, which gained `current`, a scrolling list, and focus on the current item). A tab with nothing in it is hidden, except All and the one chosen (`visibleTabs`). The list column is up to 440px, and the keys are behind a "?" button. The row puts lateness at the right edge, whole; the recipient truncates first (this is `InboxLine`, so Today's "To review" rows too).
  - `ApproveAll` has a `ticked` prop: one item is enough, the button says how many, and when none of the ticked can be approved together it says why instead of showing nothing.
- **Students** (`src/screens/counselor/Students.tsx`, `src/components/StudentTable.tsx`, `src/lib/studentViews.ts`). Views as tabs with counts in `?view=`, headings that sort in `?sort=` and `?dir=`, one-line rows, and two new columns (Last meeting, To review). Under 720px of room it is the cards with a sort select; Last meeting and To review show in the table from 60rem of room.
- **Shared.** `Tabs` has `counts="always"` (a tab with nothing in it is muted; the Inbox leaves such a tab out itself); `StatTile` takes a `chip`; `GoogleEventRow` takes `noTime`. New pieces are on `/app/styleguide`.
- **Preview.** `preview.html?day=busy` adds four meetings today (two not logged, one with a brief, one without) so the timeline has something on it.

**Checks:** `typecheck`, `lint`, `test:notes` pass. `scripts/test-screens.ts` has 128 checks (65 new: Today, quick find, the Inbox's tabs, search and sort, the Students views and sorting). Screenshots are in `docs/today-inbox-students/`.

**Never run in this branch:** the live database, a real model, Gmail, the phone gateway, a real Google Calendar (the preview has the calendar off, so Google events on the timeline were tested only as a pure function). Everything was seen only in `preview.html`. The click-through scripts were run from outside the repo and are not committed.

**Choices worth knowing before changing these screens:**
- The Follow-ups tile counts open *tasks* that wait on a student or a parent; the Follow-ups card has one row for each *student* (their oldest open task), so the two numbers differ on purpose. Both link to Students sorted by "Waiting on", since no single view holds them.
- A caseload row for "On track" or "Just onboarded" has no Students view of its own: it links to Students sorted by status.
- The assistant card's "drafts" are pending assistant proposals only, not the drafts a meeting produces.
- June and July are placed at the start of the next application year on the season line.

**Still true from before:** run `npm install` once (PGlite is in `package.json` and was never installed on this machine); migration `20261211000001_agent_proposal_kinds` is still to be pushed.

## Public /privacy and /terms (branch `claude/project-thread-grm927`, from `main` at `d6f1c79`)

Google will not move the OAuth app to production without a homepage, a privacy policy and (for the consent screen) terms.

- `src/screens/Legal.tsx`: `/privacy` and `/terms`, outside the sign-in gate, linked from the landing page's footer. **A first draft by the founders, not reviewed by a lawyer.**
- The privacy page says what the code does with Google data: `drive.file` (picked files copied in, Drive never changed), `gmail.send` (approved email only), `calendar.events.owned` (read for the screen, not stored; only its own events written, no guests), the encrypted refresh token, the AI provider reading the first pages of an imported file when automatic filing is on, no sale, no ads, no model training, the Limited Use sentence, disconnecting and deletion. **Change the page when `server/google/`, `server/transport/gmail.ts` or `server/documentSorting.ts` change what they do.**
- The contact address is `VITE_CONTACT_EMAIL`, set in Vercel, so no address is in the repository. Until it is set the pages show a line with no address.
- No founder is named (the repository's rule on real names).
- `index.html` still has `noindex`. Publishing does not need the pages indexed; Google's verification review may ask for the homepage to be reachable, which it is.
- Checks: `typecheck`, `lint`, `test:notes` pass. Seen in the preview only.

## "New folder" inside Documents (branch `claude/project-thread-grm927`, from `main` at `7486c4f`)

William, walking a blank firm: there was no way to make a folder from Documents; "Add a folder" existed only in Settings.

- The "New" menu of the file browser (`src/components/files/browser/NewMenu.tsx`) has **"New folder"**. It opens the same form Settings uses (`FolderForm`, now exported from `FolderSettings.tsx`) and calls the same `addFolder`. A toast names the folder, because a student's page hides a folder until it holds a file.
- Folders are still the firm's: one list for every student, no folders inside folders, no folder for one student only. A folder made here appears for all students.
- Still owner only. `document_types_insert` checks `is_firm_owner`, so for a counselor the entry is shown switched off with the reason. Letting a counselor add folders needs a migration; not done.
- Checks: `typecheck`, `lint`, `test:notes` pass. Seen in `preview.html?empty=1` only, not against the live database.

## A blank firm, walked from sign-up (branch `claude/project-thread-grm927`, from `main` at `67efc22`)

The founders want to stop using the sample caseload and go through a counselor's first day on an empty account.

- **How a new account starts (read from the code).** Empty. Sign-up makes the firm and its default folders (`create_firm`, `seed_document_types`); nothing else is written. The sample is loaded only by "Load the sample caseload" on Today or Students. An owner who already loaded it clears it with Settings, "Demo data", "Start empty" (types DELETE; folders and settings stay). No new clear option was needed.
- **`preview.html?empty=1`**: the preview with a firm that has folders and nothing else, so the first-run path can be driven with no database.
- **Walked in the preview from empty** (headless Chrome, 1440 wide): every counselor screen with no students; add a student; add a parent; add a task; each student tab; log a meeting with notes; review; Inbox approve; the 10-second hold; Messages; schedule a meeting; weekly text draft; reminder; new template; student link window; Documents "New" menu; Activity. No console errors other than the preview's own 503s for the AI and the assistant.
- **Dead end found and fixed: no way to type a message.** With no message template (a new firm has none) a counselor could not write to a student or a parent at all. Messages now has **"Write a message"** (`src/components/messages/WriteMessage.tsx`): student, recipient (the student or one parent), text. It makes a `MessageDraft` with no `templateId` through the existing `addMessageDrafts`, so it waits in the Inbox and in the conversation and goes out only through `approveMessageDraft`, `sendMessage`, the hold, the dispatcher and the allowlist. No schema change (`message_drafts.template_id` was already nullable). Such a draft reads "Written by you" (`messageDraftApproval` in `src/lib/derive.ts`, and the outbox note in `src/store/templates.ts`) and is grouped under its student. There is no subject box: the outbox has no subject column and an email's subject comes from its kind (`shared/emailSubject.ts`), which is also true of a message template's subject today.
- **Two empty states.** Messages with no students says to add a student first and links to Students (it used to say only that nothing had been sent). Adding the first essay no longer shows "No essays match this filter" under the form.
- **Checks:** `typecheck`, `lint`, `test:notes` pass. Four new checks in `scripts/test-screens.ts` (63 in all).
- **Not verified:** nothing here was run against the live database, a real sign-up, Gmail, the phone gateway or a model. The deployed site is not reachable from the session that wrote this.
- **Seen and left alone:** a typed message to a parent is queued as kind `parent_report` and to a student as `weekly_text` (the same as a template message; there is still no outbox kind of its own). A rule-based reminder greets a parent by the whole name on file ("Hello Ngozi Okafor"). After "Add student" the app opens the Profile tab, while parents, tasks and colleges are on Overview.

## Documents as a drive, Messages as a messenger (branch `documents-messages-ui`, from `main` at `51b5324`)

Two rebuilds of existing screens, front-end only. Nothing under `supabase/`, `server/`, `api/`, `shared/outbox.ts` or `shared/dispatch.ts` changed, and `src/store/store.ts`, `src/types.ts` and `src/data/repo.ts` were not touched. The sending path is the same: `sendMessage`, `queue_message`, the 10-second hold, the dispatcher, the allowlist. The Inbox is unchanged.

**Read first:** `docs/documents-messages/inventory.md`. It lists every control and state the old screens had, where each lives now, and whether it was seen working. Before and after screenshots are in `docs/documents-messages/before` and `after`.

- **Stage 1, the preview.** `preview.sample.ts` adds the default folders, about 30 stored files and a message history; `preview.files.ts` answers `/api/documents`, the storage upload, `/api/google` and Google's Picker in memory (`google=none|off|connected|reconnect`, `picker=fail`, `sorting=1`; start vite with `VITE_GOOGLE_PICKER_KEY=preview` to drive an import). `preview.backend.ts` now also answers making a student link. A document that matches no folder is no longer hidden (`filesByFolder` in `src/lib/files.ts`).
- **Stage 2, Messages.** `src/lib/conversations.ts` (pure) turns the outbox and everything waiting into one conversation per person. `src/components/messages/`: `ConversationList` (search, chips, the batch strip), `Thread` (bubbles, then "Not sent yet"), `SentBubble` (the old Sent row's handlers), `WeeklyTextRow` and `weeklyDrafting` (the old Weekly texts tab's row and its drafting, unchanged). `WeeklyTexts.tsx` is deleted. Addresses: `?student=`, `?kind=`, `?message=`, `?tab=weekly|queue|rules` all still work; `?c=` is the open conversation.
- **Stage 3, Documents.** `src/components/files/browser/`: `FileBrowser` (rail, breadcrumb, places), `FileEntries` (list and grid, selection, drag), `Menu`, `MoveDialog`, `DetailsPanel`, `PreviewWindow`, `NewMenu`, and `ops.ts` (the file row's own actions as functions). Places are in the address: `?student=`, `?folder=`, `?place=tofile|recent|drive`, `?q=`. `FileRow` and `FilingRow` are still used by the Inbox.
- **Stage 4, "New" and the tray.** `src/components/files/Tray.tsx` holds uploads and Drive imports in one panel (a small zustand store, mounted once in `Layout.tsx`, so an upload carries on from screen to screen). `UploadWindow.tsx` is deleted; `DrivePicker.tsx` keeps `openPicker` and the folder-linking window. The linked folders card now says what the folder picker says.

**Checks:** `scripts/test-screens.ts` (59 checks, in `test:notes`, also `npm run test:screens`): documents are never hidden, the drive's places, search and sort, and conversations.

**Never run in this branch:** the real Google Picker, a real Drive import or folder sync, the real phone gateway (Cancel, "It was sent", "Send again" were shown, not pressed), real storage, the live database, a real model. Everything was seen only in `preview.html`. The click-through scripts were run from outside the repo and are not committed.

**Still true from before:** run `npm install` once (PGlite is in `package.json` and was never installed on this machine; `test:notes` fails without it by design); migration `20261211000001_agent_proposal_kinds` is still to be pushed; a `git stash` holds an old `database.types.ts` change.

## Fix: several drafts in one turn sent the assistant round in circles (branch `fix-assistant-several-drafts`, from `main` at `4d958af`)

Asked for four things at once (a meeting, a parent update, a reminder, a profile change), the live assistant answered "I need to stop repeating that call. I'll send it with every field filled in." and then hit the tool-round limit.

- **Cause (read from the code, not seen in the function log).** Once one proposal exists, `server/agent/run.ts` caps the next reply at 200 tokens so the closing sentence stays short. A second draft does not fit in 200 tokens, so its tool call came back cut off (`stop_reason: max_tokens`) with fields missing. The loop ran it anyway, the tool refused it, and the next round had the same cap.
- **Fix.** When the short cap cuts a reply off inside a tool call (`cutOffInToolCall`), the same round asks again with the full 4,000. The cut-off call is never run. The short cap still applies to a plain closing reply. The second ask is not taken from the daily budget.
- **Checks.** Two in `scripts/test-assistant.ts`. Not run against Anthropic (`test:agent` was not asked for), so the first real check is the same four-part request on the deployed app.
- **Still separate:** migration `20261211000001_agent_proposal_kinds`. Until it is pushed, scheduling a meeting from the assistant fails at the insert with "Could not save the proposal."

## Fix: the assistant crashed on Vercel after PR 40 (branch `fix-assistant-function-imports`, from `main` at `9ad5fef`)

After PR 40 the deployed assistant panel showed "Something went wrong in the assistant. Please try again." That sentence is the browser's fallback in `src/services/agentClient.ts` for a reply with no JSON `message`, which no path in `api/agent.ts` produces: the function itself failed to load.

- **Cause.** PR 40 made `server/agent/tools.ts` and `shared/caseload.ts` import `src/lib/inbox.ts`, `src/lib/reminders.ts` and `src/data/seed.ts`. Those files imported their neighbours without a `.js` ending. Vite and tsx accept that. Vercel compiles each file on its own and Node resolves strictly, so the function stopped with `ERR_MODULE_NOT_FOUND`. `/api/colleges` had the same fault through `src/lib/collegeListDraft.ts`.
- **Reproduced offline** by compiling every file on its own with esbuild and importing each `api/*.js` in Node: `agent` and `colleges` failed before the fix, all ten load after it. Not checked against the live deployment (no network access to it from the session that wrote this).
- **Fix.** `.js` endings on the relative imports in the nine `src/` files the functions reach.
- **Guard.** `scripts/test-function-imports.ts`, in `test:notes`: walks every file reachable from `api/` and fails on a relative import without `.js`.
- **Not in this branch:** `package-lock.json` still lacks `@electric-sql/pglite`; migration `20261211000001_agent_proposal_kinds` is still to be pushed.

## Consolidation (branch `consolidation`, from `main` at `d9548d9`)

No new screens. This run connects what PR 39 left on main. On 2026-11-27 `npx supabase migration list --remote` showed every migration through `20261210000001` on the remote, so the three account migrations from PR 39 have been pushed.

**Found at the start, not mine:** `src/lib/database.types.ts` had an uncommitted change that removed the types for the three account migrations (it looks like `npm run db:types` run before they were pushed). It is set aside as a git stash, not deleted: `git stash list` shows it. Now that the migrations are on the remote, running `npm run db:types` again is the right way to refresh that file.

### Part A: a test path without the live database

- **`@electric-sql/pglite` is a devDependency** in `package.json`. The install command itself was refused by the permission check on this machine, so the entry was added by hand: **run `npm install` once.** `scripts/pgliteChain.ts` now throws when PGlite is missing, so `test:accounts:db` (and with it `test:notes`) fails instead of printing SKIPPED. `PGLITE_DIR` can still name another copy of the package.
- **The preview's ids are uuids.** `withFreshIds` in `src/data/ids.ts` takes an optional id maker, and `stableId` gives the same uuid for the same readable id, so `preview.tsx` loads the sample with uuid ids that do not change between runs. A readable id in `?path=` (such as `s-kevin`) is swapped the same way, so old addresses still open.
- **`preview.backend.ts`** answers, in memory and in the preview only, what the store calls when saving: `apply_changes`, `queue_message`, `cancel_message`, `decide_agent_proposal`, `edit_agent_proposal`, `log_meeting_drafts_ready`, the reminder skip writes, and `/api/dispatch`. A queued message is marked sent once its hold is over, in Messages and in Activity, and the line says nothing left the page. No transport is called. `test:notes` checks that nothing under `src`, `api`, `server` or `shared` imports it and that `index.html` does not load the preview.
- **`docs/CLICK_THROUGH.md`**: 16 numbered steps for a founder on a real test project, each with what should be on screen afterwards. **`docs/TEST_PROJECT.md`**: pointing `.env.local` at a second project, pushing the chain to it, loading the sample. Neither creates a project or holds a key.

**Run by hand in the preview** (headless Chrome, 1440 wide): approve the open draft in the Inbox, see Undo, press Undo, approve again, wait out the 10 seconds, open Messages (the message is Sent, none left Queued), open Activity (the approved line, the cancelled line and the sent line are there). No console errors.

### Part B: the assistant, central

**Migration, written and NOT pushed:** `supabase/migrations/20261211000001_agent_proposal_kinds.sql` (the kind check on `agent_proposals` takes four more kinds). Until it is pushed, the four new proposal tools fail at the insert and the assistant says so; everything else works.

- **One mapping of rows to app data.** The row mappers and the load moved from `src/data/repo.ts` to `shared/caseload.ts` (`loadCaseload(client, firmId, userId)`). The browser's `loadAll` calls it, and the server calls it with the counselor's own client, so `list_pending_review` and `list_reminders_due` run `src/lib/inbox.ts` and `src/lib/reminders.ts` themselves. Loaded once per request (`ctx.caseload`).
- **New read tools** in `server/agent/tools.ts`: `find_students` (general thread only, cap 50), `list_pending_review`, `list_meetings`, `list_reminders_due`, `list_files`, `list_college_list`, `list_essays`, `list_templates`, `list_calendar`. All read with `ctx.user`; on a student thread each refuses another student's id.
- **Where the counselor is.** `AgentRequestSchema.page`; `agentRouteFor` and `agentItemFor` in `shared/agent.ts` turn the address and the open Inbox row into it; `server/agent/page.ts` looks the item up and writes the sentence.
- **New proposal kinds**: `schedule_meeting` (replaces `meeting_times`; the tool `propose_meeting_times` is gone, old rows still render and decide), `apply_template`, `task_change`, `add_college`. Payload schemas and summary lines in `shared/agent.ts`; card bodies in `ApprovalCard.tsx` (`ProposedChange`); approving is `applyProposal` in `src/lib/proposals.ts`, a pure function over the store's actions so it can be checked offline. `propose_message` takes an optional `taskId` and refuses a second draft to the same person about a task that already has one waiting.
- **Suggestions** (`src/lib/assistantPrompts.ts`): each names the tool behind it, per page.
- **`scripts/test-assistant.ts`** (127 checks, in `test:notes`, also `npm run test:assistant`).
- **Preview:** `?proposals=1` puts one pending proposal of each kind in the Inbox. `window.__store` is the store, for a script.
- Two small things found on the way: a proposal card printed its reason twice (the source line and "Why:"); summaries printed dates as `2027-01-07`. Both fixed.

**Run by hand in the preview** (`preview.html?path=/app&proposals=1`, headless Chrome): opened the meeting card, picked the second of three slots, approved: one meeting, at that slot. Approved the template card: two tasks. Approved the task change: the due date moved. Approved the college: on the list. No console errors. **Never run:** any of this with the real model or the real database.

### Part C: four seams

1. **A reminder sent twice.** A reminder from the "Remind" button (and one the assistant drafts with a `taskId`) carries the task and no rule key, so the rule's queue used to list the same reminder again. `reminderQueue` in `src/lib/reminders.ts` now also leaves out a task when a message about that task to that same person went out (or is queued) inside the repeat window, 3 days. An undone message does not count. Checked in `scripts/test-assistant.ts`: "remind by hand, then the rule's queue no longer lists it".
2. **"Automatic" is now "Next daily send"** in Settings, Messages (the card, its line, and How sending works) and the Meetings screen. One constant, `REMINDER_MODE_LABEL` in `src/lib/reminders.ts`. The stored value is still `automatic`.
3. **Parent reports, Schedule:** "Only when I ask" is first; the other three say "(not active yet)", and the note under them says only the first works today. Nothing was built.
4. **One function for a meeting** (committed with Part B, because approving a meeting proposal uses it): `scheduleMeeting`, `changeMeeting` and `removeMeeting` in `src/lib/meetings.ts` each run the calendar sync. Every screen that made, moved or removed a meeting now calls them; a check fails if a file under `src/` other than the store and that file calls the store's meeting actions.

**Looked at in the preview:** Settings at 1440 and 390 wide (the three-way control still fits), Messages → Scheduled reminders, a student's Parent reports tab. No console errors.

### What has never run (this whole branch)

- The assistant with a real model: no new tool or proposal kind has been called by Claude. `test:agent` was not run and still names no new tool.
- Anything against the real database: migration `20261211000001` is not pushed, and until it is the four new proposal kinds are refused by the kind check.
- Real Google: `list_calendar` and the calendar sync from an approved meeting proposal ran only against the fake.
- `docs/CLICK_THROUGH.md` on a real test project.

### For the next person

- Run `npm install` (PGlite is in `package.json` but was never installed here; without it `test:notes` fails by design).
- Push `20261211000001_agent_proposal_kinds.sql`, then `npm run db:types` is not needed (no new column or function).
- `git stash list` holds the `database.types.ts` change found at the start. Drop it or apply it.
- Add cases for the new tools to `scripts/test-agent.ts` and run it once with a key.

## Accounts and landing (branch `accounts-and-landing`, from `main` at `c23ea84`)

One branch, one pull request, a commit or more per part. **No migration in this branch has been pushed**, and no account flow has run against the real database. On 2026-11-27 `npx supabase migration list --remote` showed every migration through `20261207000001` (templates and calendar included) on the remote.

**PGlite is not a dependency.** The database checks (`scripts/test-accounts-db.ts`, helper `scripts/pgliteChain.ts`) run the whole migration chain in PGlite with stand-ins for the `auth` and `storage` schemas. Adding the package was not allowed in this run, so the script looks for it in `node_modules` or in `PGLITE_DIR` and, when it is missing, prints that it was skipped and exits 0. `npm run test:notes` on a clean checkout therefore skips those checks. To run them: `npm install --no-save --no-package-lock @electric-sql/pglite`.

### Part A: roles and invitations in the database

**Migration, written and NOT pushed:** `supabase/migrations/20261208000001_roles_and_invitations.sql`.

- `firm_members`: the three write policies are dropped and insert, update and delete are revoked from signed-in people. Members still read their firm's rows.
- `invitations` (one table for both kinds; the student kind is used from Part B). Members read every column but `token_hash`. No direct writes.
- Functions: `invite_counselor(email, token_hash, replace)`, `revoke_invitation`, `accept_counselor_invitation` (service role only), `set_member_role`, `member_removal_summary`, `remove_member`, `leave_firm`, `rename_self`. Two helpers nobody can call: `claim_invitation_`, `end_membership_`.
- A deferred constraint trigger, `firm_keeps_an_owner`, refuses any path that leaves a firm with members and no owner. Deleting a whole firm still works.
- `apply_changes` restated whole with two changes: renaming yourself calls `rename_self`, and deleting a student or clearing the caseload is refused for anyone but an owner (Part F's first point, placed here because it is the same function).
- `activity.student_id` may be null, for a line about the firm itself. `activityFrom` in `src/data/repo.ts` reads it as an empty id; the Activity screen already shows a line with no student.

**Choices the brief did not settle.**
- *An owner cannot demote or remove another owner.* An owner steps down themselves, and only then can be removed. The brief lists "make a counselor an owner" and "step down or leave"; taking an owner's role away from them is not in it.
- *A counselor can leave.* Leaving does what removal does (Google, phone, queued messages, one line).
- *Activity lines about the firm are `system` lines* that name the people in their text ("Avery Stone removed Dana Whitlock from the firm: …"), because the Activity screen shows every `counselor` line under the name of whoever is looking.
- *"Queued and unsent"* is every outbox row that person approved that is still `queued`, plus a text handed to their phone that the phone has not taken yet (the job is cancelled and its words cleared).
- *Error codes.* The functions raise `PI001` (the invitation does not work: unknown, expired, revoked or used, one answer), `PI002` (address not confirmed), `PI003` (another address), `PI004` (already in a firm), `PI005` (an invitation is already waiting), and `23514` for the last owner. `server/account.ts` turns them into the reasons in `shared/account.ts`.
- *The address and its confirmation are read twice:* by the server from Supabase's own answer about the sign-in, and again inside the accept function from `auth.users`, with the invitation row locked.
- *Deleting the sign-in of a firm's only owner* in the Supabase dashboard is now refused while the firm has other members. Make another owner first.

**Server:** `api/account.ts` (added to `FUNCTIONS` in `vite.config.ts`), `server/account.ts`, `shared/account.ts`. `server/supabase.ts` gained `signedIn()` (who is signed in, without a firm, for `accept`); `identify()` is unchanged. `server/google/connection.ts` gained `disconnectMember()`, which revokes the grant at Google before the database deletes the row.

**Checked.** `npm run test:accounts` (55 checks, in-memory Supabase): one answer for unknown, expired, revoked, used and malformed previews; the rate limit; accept needs a verified sign-in, the right address and a confirmed one; only the hash reaches the database; the caller's id never comes from the body; counselors are refused every owner action before the database is asked; removal revokes at Google and calls the database once. `npm run test:accounts:db` (67 checks, PGlite): everything above as the database enforces it, including the last owner, direct writes to `firm_members`, the hash column, "New link", and that removal does all four things and writes one line. **Not run:** a real database, real Supabase Auth, two accepts truly at once (PGlite has one connection; the check is that the second is refused and that the row is locked).

### Part B: student accounts

**Migration, written and NOT pushed:** `supabase/migrations/20261209000001_student_accounts.sql`, after `20261208000001`.

- `student_accounts` (auth user as the key, `(firm_id, student_id)` unique and a composite foreign key, the invitation, `disabled_at`). The student reads their own row, members read their firm's, nobody writes it directly.
- `student_account_consents`: insert only for every role. A trigger refuses an update, and refuses a delete unless it arrives as a cascade from deleting the whole firm.
- `one_kind_of_account` triggers on `firm_members` and `student_accounts`; `create_firm` restated whole with one refusal added.
- `invite_student`, `accept_student_invitation` (service role only), `set_student_account_disabled`, `student_grade`.

**The school-year boundary is July 1.** A student who graduates in the calendar year the current school year ends in is in 12th grade; grade = 12 − (grad_year − that year); below 9 is refused. The rule is in `shared/account.ts` (`gradeFor`, `maySignIn`) and again in the database (`student_grade`), and `test:accounts:db` checks the two agree for ten graduation years on both sides of the boundary.

**`/api/student`** takes the link token as before, or a student sign-in's Bearer token when no link token is sent. `findStudentAccount` returns the same `Link` the link path makes, so the page, the three writes and the two upload steps are the same code. The link path's answers are unchanged; the sign-in path adds a `code` (`unauthorized`, `signin_off`, `not_a_student`). A file added by a signed-in student is recorded like a link upload with no link row.

**Choices the brief did not settle.**
- *"New link" for a student does not ask for the guardian tick again*; the tick already on record for that student stands.
- *An archived student cannot be invited*, and an invitation made before the student was archived stops working.
- *A student deleting their sign-in* deletes the auth user (the account row goes with it) and writes one activity line. The consent records stay. The firm's record of the student is untouched.
- *A student deleted by the firm* loses the account row with the student; the auth user is left with no kind of account, and sees the "no firm, no invitation" screen.
- *Wording versions* are `guardian-2026-11-27` and `age-2026-11-27` in `shared/account.ts`. The server sends its own version, never the request's.

**From the review of Part A** (fixed in this commit, in the two unpushed migrations): an owner acting on an invitation that was just used now gets "no longer waiting" (`PI009`) instead of the invitee's dead-link sentence; the last-owner refusal has its own code (`PI010`); accept takes the firm lock before the invitation lock, the order "New link" uses; a person who starts a firm in another tab mid-accept is told they already belong to a firm; `invite_counselor` re-checks the caller after the lock; rate-limit keys for addresses and people no longer share a prefix.

**Checked.** `test:accounts` is now 95 checks and `test:accounts:db` 119. New: the same page byte for byte by link and by sign-in; a turned-off or archived sign-in refused on the next request; 16 requests across the 9 counselor routes with a student's token, all 401 or 403; a student session against all 37 tables; deleting a sign-in. **Not run:** a real database, real Supabase Auth.

### Part C: sign-in, sign-up and join screens

No migration. Front end, plus fixes from the review of Part B in the unpushed `20261209000001` and the server.

- **One place decides where a signed-in person belongs:** `homeOf(account)` in `src/store/session.ts`. Member: `/app/today`. Student: `/me`. Neither: `/start`. `RequireFirm`, `/signin`, `/signup`, `/setup`, `/start`, `/join`, `/me` and `/reset-password` all apply it. A page asked for before sign-in is honoured for members only, and only when it is an `/app` or `/student` address.
- **`Account` gained `student`** (with `off` when a counselor turned the sign-in off). `enter()` reads the membership, then the student's own `student_accounts` row, then falls to `needs_firm`. A signed-in student's page is held like a link's (`mode: 'student_link'`, no `linkToken`); `src/services/studentLink.ts` sends the link token when there is one and the session's token when there is not.
- **`/signin`** is for everyone. The sign-up toggle is gone; "Start a firm" goes to `/signup`.
- **`/signup`**: name, email, password, firm name. With a session straight away the firm is made and the person lands on Today as owner. When Supabase wants the address confirmed first, the firm's name and the person's name are kept in `sessionStorage` (`pending-firm`) and `/setup` is filled in with them at the first sign-in.
- **`/join#<secret>`** (`src/screens/Join.tsx`): the secret is read from the fragment, kept in memory for the tab, and removed from the address at once with a replacing navigation. Preview, then "Create a password" or "I have a sign-in", then accept. States: loading, dead link (one message for all four causes, and for no link at all), could not be checked (Try again), confirm your email first (open the invitation link again afterwards), another address (Sign out), a sign-in already in use, and done.
- **`/start`**: "Start a firm", "I was invited", Sign out, and Delete this sign-in (behind `ConfirmDialog`).
- **`/me`** exists with the student home on it and the turned-off screen. Its header and Account page are Part E.
- `signUp` now sends the confirmation link back to `/signin` (it was `/app`).

**From the review of Part B.** `invite_student` re-checks membership after the firm lock; the guardian tick can be left out only by "New link"; the grade is checked again at accept; a consent row's wording version must start `guardian-` or `age-`; the service role has only select and insert on consent rows, and a delete is allowed only once the firm row is gone; a student cannot read who turned their sign-in off; one student's sign-in is answered even when archived, so it can still be turned off; the address shown for a sign-in is read from the sign-in itself; a person who belongs to nothing can delete their leftover sign-in (a student whose record the firm deleted).

**Choices the brief did not settle.** The join page asks the person to type the invited address (the preview shows it masked). A counselor gives their name on the join page, because `firm_members` needs one. `/start` is a new address; `/setup` still works and links to it.

**Checked** by hand from `preview.html`, 22 states at 375 and 1440, light and dark (`docs/accounts/c*.png`): no console error and no sideways scroll in any. `preview.tsx` now stands in for Supabase Auth and `/api/account`, with switches listed at its top. **Not run:** real Supabase Auth, a real confirmation or reset email, Safari, a phone.

### Part D: the owner screen

No migration. `src/screens/counselor/Firm.tsx` at `/app/firm`, behind `RequireOwner` (a counselor goes to Today), with a "Firm" link in the sidebar footer above Settings for owners only. Hiding it is tidiness; the server and the database refuse every action.

- **Counts** in the header: counselors (every member), active students, students with a sign-in (on or turned off).
- **Team**: name, address, role, joined, a "You" mark. Make owner and Remove on a counselor; Step down and Leave firm on yourself; nothing on another owner. Remove first asks the server what removal will do and says only that (`removalWords`). Leave asks for the word LEAVE. The only owner trying to step down or leave gets the server's refusal as an amber note that says what to do.
- **Invitations**: an email makes a link, shown once with its expiry and "Platinum does not email this". Waiting invitations list with New link and Revoke; an expired one is marked. Asking for a second invitation for an address offers New link in place.
- **Student sign-ins**: every active student with the state pill, address and expiry, filtered by state, with Invite, New link, Revoke, Turn off, Turn on.
- **For counselors**: a "Sign-in" button beside "Student link" on the student page opens the same panel for that one student (`src/components/account/StudentSignIn.tsx`): the consent tick, the link to copy, and a QR code (`src/components/account/QrCode.tsx`, drawn in the browser with `qrcode-generator`).

No student-to-counselor assignment was added and nothing is counted per counselor.

**Checked** by hand from `preview.html`: 25 states at 375 and 1440, light and dark (`docs/accounts/d*.png`), no console error and no sideways scroll. **Not run:** a real database.

### Part E: the student screen

No migration. `/me` is `StudentAccountLayout` in `src/screens/student/Me.tsx`: a header that names the firm and the student's first name with two places, Home and Account, and nothing from the counselor's navigation. Home is `StudentHome`, the very component the link page renders; the only change to it is that it leaves out its own firm line when the header above already says it. `/me/account` is new: the address, change password (Supabase `updateUser`), sign out, delete my sign-in behind `ConfirmDialog` with the word DELETE and a sentence saying the firm's record stays, and the list of what counselors can see (`COUNSELORS_CAN_SEE` in `shared/account.ts`, the same list the join page shows).

`docs/student-api.md` is for the phone app: signing in and refreshing with Supabase, every `/api/student` request and answer for an account, the three upload steps, deleting the sign-in, and every error with what to show. No secret is in it.

**Checked** by hand from `preview.html`: 9 states at 375 and 1440, light and dark (`docs/accounts/e*.png`), including a member opening `/me` (sent to Today), a student opening `/app/students` (sent to `/me`), and the link page unchanged. **Not run:** a real database, a phone.

### Part F: hardening that belongs with roles

**Migration, written and NOT pushed:** `supabase/migrations/20261210000001_owner_delete_and_stored_files.sql`, after `20261209000001`. Two policies on `students` and `storage.objects` are replaced by stricter ones and one function is added. Nothing is loosened.

1. **Only an owner can delete a student.** `apply_changes` refuses a counselor (Part A's migration); this file makes the table's own delete policy owner-only, so the Data API refuses too. `/api/documents` no longer removes all of a student's or the firm's stored files for a counselor. Settings shows a counselor a sentence in place of Reset demo and Start empty. Editing and archiving a student are unchanged for every member, and everything an owner could do still works.
2. **A stored file needs its row.** The bucket's read and delete policies now ask `stored_file_is_readable(firm, document)`, which is false when the row is missing or belongs to another firm. `document_is_readable` is left as it was, because the file log still has to answer for documents that were deleted. The app removes objects before rows, so nothing it does depends on the old answer.
3. **Student links are `/s#<secret>`.** `studentLinkUrl` in `shared/dispatch.ts` is the one place a link is built (the student link window, the weekly text copy, and the dispatcher). `StudentLinkLayout` reads the fragment, or the path of an older link, removes it from the address with a replacing navigation, and keeps the token in `sessionStorage` for the tab so a reload still works. `Referrer-Policy: no-referrer` is sent for `/s`, `/s/*` and `/join` (`vercel.json`, `public/_headers`) and set as a meta tag by the page. `withoutStudentLinks` strips both forms from anything logged or stored. Links already sent keep working.

**Known limit:** once the address is `/s`, a bookmark of the open page does not carry the secret. The student keeps the message their link came in.

**Added to `scripts/test-isolation.ts`, not run:** a section covering Parts A, B and F against the real database, including two accepts truly at once. It needs the three migrations pushed. `createPerson` in `scripts/testAccounts.ts` makes a sign-in with no firm. Older checks in that script were not changed; any that had a counselor delete a student will now fail by design and should be read with that in mind.

**Checked.** `test:accounts:db` is 132 checks: a counselor's direct delete of a student removes nothing, an owner's does; a stored file with no row, or with another firm's row, is not listed or deletable, and stops being listed when its row is deleted. `test:outbox` checks the new link form and that neither form reaches a log. By hand in the preview: the fragment link, an old path link, no link, the counselor's Settings (`docs/accounts/f*.png`). **Not run:** a real database or real storage.

### Parts C to F: fixes from the review

A read-only review of the four commits found no secret reaching a server, a log or storage, no open redirect and no redirect loop. What it did find, now fixed:

- **An older account lookup could overwrite a newer one.** `enter()` in `src/store/session.ts` now counts each decision (`generation`); a lookup that finishes after a newer one started, or after a sign-out, writes nothing. The student page refresh and a student's task write check that the same student is still the one on screen before keeping the answer.
- **A student link and a student sign-in in one tab.** While a link's page is open, an account lookup notes who is signed in and leaves the page alone. Opening `/me` from there lets go of the link and loads the student's own page.
- **Sign-up with a confirmation step did not make the firm**, though the screen said it would. The firm's name is now kept with the address it was typed for, in `localStorage`, and the firm is made on that person's first sign-in in the same browser. One promise makes it, so two lookups cannot make two. The join page clears a leftover name.
- **Reset password** now says the same sentence whatever Supabase answers; only having no connection is reported.
- **A second link pasted into an open tab** (`/s#…` or `/join#…`) is adopted and removed from the address bar like the first. A student link the server does not know is no longer kept for the next reload.
- **Join**: reloading after the secret was removed says "Open your invitation link again", not that the link is dead; the confirm screen has a way back; the form waits until it is known who is signed in; a message that replaces the form takes focus.
- **`/me/account` opens even when the sign-in is off or the page failed to load**, so a student can always delete their sign-in.
- **Firm page**: two sign-in changes in a row no longer overwrite each other on screen; row buttons name who they act on; a window showing a one-time link no longer closes on an outside click.
- **`scripts/test-isolation.ts`**: setup steps are asserted, the orphan file is confirmed to exist before it is tested, and "zero rows" names columns so an error is not mistaken for an empty answer.

Not changed: `/reset-password` still shows its form to anyone already signed in (as before this branch).

### Part G: landing page

`/` shows the landing page to a signed-out visitor and sends a signed-in one to their home. No migration, no server change, no new dependency.

- **Its own chunk.** `src/main.tsx` is now a few lines: it starts the theme, and loads either `src/landing/entry.tsx` or the app (`src/appMain.tsx`, which is the old `main.tsx`). It decides by looking for Supabase's session key in `localStorage`, without loading Supabase. If that session turns out to be over, the app's `/` route shows the same page, lazily. The built landing chunk has no store, Supabase client or router in it.
- **Files:** `src/landing/Landing.tsx` (the scroll reader, the notes, the chapters), `Workspace.tsx` (the eight areas), `story.ts` (the invented meeting and the settled copy), `landing.css` (all of the motion). `src/services/earlyAccess.ts` is the form's one way out.
- **How it moves.** `useStory` reads the scroll position at most once a frame and writes `--page` on the root and `--p` and `data-step` on each chapter. Everything else is CSS reading those, so scenes play backwards when scrolled back and are right wherever the page is opened. Scrolling is the browser's own. Only transform and opacity are animated. A scene pins (sticky) only when all of it fits on the screen.
- **The early access form sends nothing and stores nothing.** `requestEarlyAccess` answers "not open"; the form says so before and after submitting and never shows success. This is the one thing left to wire up.
- `index.html` has a real title, description and share image (`public/brand/share.png`, made from the brand); `noindex` is kept.
- `test:outbox` checks that the page counts down the same 10 seconds the database holds.

**Where it differs from the brief.**
- *No serif or handwriting font was downloaded.* Adding the font package would be a new dependency, which was not allowed in this run. The accent is the reader's own serif (Iowan, Palatino, Georgia) and the notes use the system's handwriting face, so both vary by device.
- *The four drafts "fly" a short way*, into a row at the top of the student's page with a label saying where each lives; they do not travel across the screen from the chapter above.
- *The update turns from English to Chinese letter by letter at one point in the scroll* (and back when scrolled back), not continuously with the scroll. The facts are highlighted in the sentence in each language and repeated in a row beneath that does not move.
- *The notes page "changes at each chapter"* as: tilting with the pointer in the hero; phrases lighting up; shrinking with a "filed" tag; turning over to show the record; a tag for the gate; a tag for sent or still waiting.
- *On a phone* the notes are a strip held at the top, the Inbox card is part of the hero, and the chapter index is the browser's own menu in the header.
- *Lighthouse was not run* (not installed, and nothing was added). `docs/landing/README.md` has an equivalent phone-profile check with its numbers.

**Sentences in the copy that the overview does not mark Working**, kept as written: "Approved emails send from your own Gmail address" and "Parent update, from your Gmail" (Gmail sending is off by default); "bring them in from Google Drive" (off by default); "Updates are drafted in English, Traditional Chinese or Simplified Chinese" (working, but the Chinese has not been reviewed by a native speaker); "One click to send a reminder" (one click drafts it; it still waits for approval); "Schedule, log and search every meeting" (no dedicated meeting search was found); "We will reply by email" (the form sends nothing yet).

**Checked** in headless Chrome from the preview and the build: 50 states at each of 1440, 768 and 375 in light and dark, scroll sequences, a reduced-motion pass and a keyboard pass (`docs/landing/README.md`). **Not run:** Safari, Firefox, a real phone, a screen reader.

### Part G: fixes from the review

A read-only review of the landing page found nothing wrong with its isolation from the workspace, its scrolling, its form or its requests. What it found, now fixed:

- A card that mounts after the page (the hero's Inbox card, when a wide window is made narrow) now arrives: each `Reveal` watches itself.
- With reduced motion on a phone the notes no longer disappear during Families.
- `/` for a signed-in person whose account lookup failed goes to the workspace's "could not load" screen, not the landing page.
- The line from a draft to the notes is redrawn at most once a frame and only when it has moved. `--page` is written on the thread alone, `--p` is gone, and a scene far from the screen is not measured.
- A tap elsewhere lets go of a highlighted line or fact (Safari does not focus a tapped button).
- Jumps move focus to the chapter; "Request early access" lands on the form; a jump on a short screen now counts the chapter as current.
- A control that takes focus before its scene reaches it is shown. The college keeps focus when it changes band. Approve and Undo keep focus without taking it from a visitor who has moved on.
- The gate's and the log's dots say "Done" or "Not yet" to a screen reader. The header marks the current chapter.
- A scene that grows after load is checked again before it is pinned.

Left as it is: the form's last line, "We will reply by email. No newsletter.", is settled copy and sits under a notice that nothing is sent; a failed chunk load shows a blank page, as for the app; the back button after signing in can show the landing page from the browser's cache until it is reloaded; turning reduced motion on in the middle of a visit takes effect at the next load.

## Google Calendar (branch `google-calendar`, on top of `templates`)

The counselor's meetings in Platinum and their own Google Calendar, kept in step both ways. Optional: asked for on its own in Settings, and the Google connection works without it.

**Migration, written and NOT pushed:** `supabase/migrations/20261207000001_calendar.sql`: two nullable columns on `meetings`, `google_event_id` and `google_sync`. Nothing else. `apply_changes` reads columns from the catalog, so it is not restated. Push order: `20261205000001`, `20261206000001`, then this, then `npm run db:types` (the types were edited by hand). The chain plus this file runs clean in PGlite; the dry run lists the three files.

**Scope.** One: `https://www.googleapis.com/auth/calendar.events.owned` ("See, create, change, and delete events on Google calendars you own"). It is the narrowest that both reads the counselor's events and writes one: `events.list`, `insert`, `patch` and `delete` all accept it, and the calendar's time zone comes back with `events.list`, so no calendar-list or settings scope is needed. `calendar.app.created` is narrower still but cannot see the counselor's own events. Google's Calendar scope page gives no sensitivity tier for any scope; it grants access to user data, so expect it to be treated as sensitive, which means Google's OAuth app verification before real firms connect (and the consent screen names it until then). No restricted scope is used.

- **Rules:** `shared/calendar.ts`. `eventPayload` (title "<first name>: <meeting title>", time, length, place, description = the link back and nothing else, private visibility), `assertQuiet` (throws on any guest field anywhere in a body, on a write without `sendUpdates=none`, on `sendNotifications`, on a meeting link), `wallEnd`, `wallFromGoogle`, `googleChange`, `suggestStudent`.
- **Time.** A meeting has a date and a local time with no zone. The event is sent as that wall-clock time with the calendar's own time zone beside it (read from Google), so Google does the zone arithmetic, including across a daylight-saving change. Events come back in the calendar's zone, and the wall-clock part is what is shown and compared. Platinum never works out an offset. A counselor whose calendar is in another zone than the one they think in will see the calendar's.
- **Server:** `server/google/calendar.ts`, four actions on `/api/google` (`calendar_events`, `calendar_put`, `calendar_remove`, `calendar_off`). No new function, so `FUNCTIONS` in `vite.config.ts` is unchanged. Every write goes through one `write()` that calls `assertQuiet` first. `putEvent` reads the meeting with the caller's own sign-in. An event made by Platinum carries a private mark with the meeting's id; `removeEvent` deletes only an event that carries the mark for that meeting. An event made in Google and linked is only ever moved.
- **Connection:** `startConnect` takes `calendar` and `keep` (what is already on is asked for again, because a consent replaces the grant). `finishConnect` records the calendar only when it was asked for this time or was already on. `calendarOff` drops it from our row at once; Google has no way to give back one permission, so the grant itself stays until Disconnect, and Settings does not claim otherwise.
- **Browser:** `src/lib/calendarSync.ts` (`syncMeetingToCalendar` after the meeting has been saved, `removeMeetingFromCalendar`, `useCalendarEvents` read on open and on Refresh, no polling). `CalendarBits.tsx`: the Google event row, "Link to a student" (a name in the title is a suggestion; the counselor chooses and can change the title), the "Changed in Google Calendar" question with Update and Keep, and "Not on your calendar yet" with Retry. The store gained `setMeetingCalendar` and `whenSaved`.
- **Not synced:** a meeting logged after the fact, and one the assistant schedules. Only the Schedule and Reschedule form and its Delete talk to Google.
- **Invented calendar:** `GOOGLE_FAKE=1` now answers the Calendar API too: a week of made-up events in Pacific time, one naming a sample student, one that moves an hour the third time the week is read. It refuses a write with a guest or a notification.

**Security review of this part, in general words.** Inputs are checked by shape before anything is put in an address. The server acts only with the signed-in counselor's own token and reads the meeting through their own access, so another firm's meeting is not found. Nothing from Google is stored unless a counselor links it, and nothing from Google is handed to a model by this code. One thing to know: a linked event's title becomes the meeting's title, and meeting titles are later read by the assistant like any other; the link window shows the title and lets the counselor change it first. The event description carries a link with a student id in it and no name; the page behind it needs a sign-in. Turning the calendar off stops Platinum using it but does not withdraw the permission at Google.

**Checked** offline (`npm run test:calendar`, 74 checks, part of `test:notes`) against the invented calendar: the payload rule, time zones around midnight and both daylight-saving changes, moved and cancelled, never deleting what Platinum did not make, consent asked for separately. By hand from `preview.html` at 1440 light and 375 dark (28 checks each) with `/api/google` answered by a stand-in: off, on, the calendar view and Today, link, moved (Keep, then Update), cancelled, schedule, Google down then Retry, cancel, turn off with meetings untouched. **Not run:** the `GOOGLE_FAKE=1` dev server by hand (it needs Supabase settings and a sign-in this machine does not have), real Google Calendar, a real database.

## Templates (branch `templates`, on top of `ui-ux-redesign`)

A firm's own reusable material: task plans, messages and handouts, in one library.

**Migration, written and NOT pushed:** `supabase/migrations/20261206000001_templates.sql`. Push `20261205000001` first, by itself, then this one, then run `npm run db:types` (the types in `src/lib/database.types.ts` were edited by hand to match). It only adds: `templates`, `message_drafts`, a nullable `tasks.template_id`, and `apply_changes` restated whole with the two tables added to its upsert list (`templates` before `tasks`). Nothing is in its delete list: a template is archived and a draft is decided, never deleted. `test:templates` checks that the rest of `apply_changes` is word for word what it was. The whole chain plus this file runs clean in PGlite with stub `auth` and `storage` schemas. Until it is pushed, saving a template or a task made from one fails against the real database and the store undoes it and says why; the preview and the offline checks do not need it.

- **Contract and rules:** `shared/templates.ts`. Zod shapes for the three kinds, `planDates` (offsets to dates, in whole calendar days), the fixed list of blanks (`PLACEHOLDERS`), `fillPlaceholders`, `draftProblems`, `bodyFor`. No model call anywhere in applying a template.
- **Store:** `src/store/templates.ts`, spread into the one store like the college list actions. `addTemplateTasks` and `giveHandout` add ordinary tasks with `templateId`. `addMessageDrafts` only adds drafts. `approveMessageDraft` is the one place a template reaches the outbox: it calls the store's own `sendMessage` (so `queue_message`, the hold and Undo) and refuses while a blank is in the text. `store.ts` changed by four lines to spread the actions in and to keep the two new lists in `emptyData`, `merged` and the legacy import.
- **Inbox:** a draft is `template_message` on the shared approval card (`messageDraftApproval` in `derive.ts`). Drafts made together are one group across students, named after the template (`groupName`), with the existing "Approve all", which leaves a draft with a blank where it is.
- **Screens:** `Templates.tsx` (list, kind filter, New, Edit, Duplicate, Archive) and `src/components/templates.tsx` (`TemplatePicker`, `ApplyTemplate`, `TemplateEditor`). Sidebar footer link above Settings; no new item in the main navigation.
- **Sample:** eight invented templates in `src/data/templateSeed.ts`, loaded with the sample caseload.

**Where the brief and the code differ.**
- *One table.* A message draft for a student has nowhere to live today (`reports` needs a parent, `agent_proposals` is the server's and locked down), so there is a second new table, `message_drafts`.
- *A file from Documents as a handout* was not built: every stored file belongs to one student and is only ever served to that student's own link. A handout is text kept in Platinum, or a link.
- *A Google Doc* is attached by its address. Picking with the Picker and "Make a copy for <first name>" were not built; the screen says the link is attached as it is and that Platinum does not copy it or change who can open it.
- *A missing language.* There is no path that translates English into Chinese (the only translation in the app is into English, for assistant drafts). A parent whose language the template lacks gets the English text with an amber line saying so; it does not block approval.
- *The subject line* is kept on the template and the draft, but the outbox has no subject column and `queue_message` may not be restated, so an email still goes out under the subject the dispatcher derives from its kind.
- *Outbox kinds:* a draft to a parent is queued as `parent_report`, one to a student as `weekly_text`.
- *Who may edit:* any member of the firm, as for reminder rules.
- *Rich text:* a handout's text is plain text kept line for line; no editor library was added.
- "Use a template" is in the reminder box. The weekly text editor and the report editor do not have it.

**Checked** offline (`npm run test:templates`, 51 checks, also part of `test:notes`) and by hand from `preview.html` at 1440 light and 375 dark: make each kind, edit, duplicate, archive and bring back; a plan for one student with a date counted back, a row removed and one edited; a plan for four behind one confirm ("20 tasks for 4 students"); a handout from Essays; a message for a WeChat parent (Copy, no send) and a text parent (approved, one `queue_message`); a blank that could not be filled blocking approval. Not run against a real database.

## Up to date with main, then wording and four flow fixes (branch `ui-ux-redesign`, PR 33)

**Merged, not rebased.** `main` (PR 31, the 10-second hold) into `ui-ux-fixes`, then `ui-ux-fixes` into `ui-ux-redesign`. Main's behaviour was kept (`UNDO_SECONDS` in `shared/outbox.ts`, now 10) with each branch's layout and wording. No sentence, toast, dialog, comment or doc gives a number of seconds for the send hold: each reads `UNDO_SECONDS`. The 60 seconds on file download links is a different thing and stays. With 10 seconds, Undo was timed in the preview on a laptop and at 375 by 812 and 375 by 560: it is on screen, on top and 44px high within a tenth of a second of the press, and still cancels when pressed four seconds later.

**The 10-second migration is still not on the database.** `20261205000001_undo_ten_seconds.sql` runs clean in PGlite at the end of the whole chain, and a dry run against the linked project lists only that file. The push itself was refused by the permission check on this machine, so nothing was pushed in this run. A backup was taken first and is outside the repository. Until someone runs `npm run db:push`, the screen says 10 and the database still holds a message for 60: the countdown follows the database.

**Flow.**
- A reminder is approved in one place, the Inbox. Messages, Scheduled reminders shows "To review", a count, and "Review in the Inbox" (`/app?kind=reminder`). "Automatic" and "Run the daily send now" are as they were.
- The reminder box for a WeChat or LINE parent says only "WeChat is not connected. Copy it and send it yourself." The sentence about approval, the log and Undo is shown only when Platinum sends the message itself.
- "Approve 11 of 13" names what it leaves: "2 are for WeChat or LINE and stay here for you to copy.", and the same for weekly texts.
- The Undo toast on a real run: **not checked.** It needs a signed-in session against the real database, which this run did not have. In the preview it holds for the whole 10 seconds on a laptop and a phone.

**Wording.** "Needs attention" is the title of what was "Slipping" on Today; the Behind and Slipping tags keep their names and carry a tooltip and `aria-description` built in `shared/attention.ts` from the numbers `classifyAttention` uses (`ATTENTION_RULE`; `test:notes` checks the words against the thresholds). Drafts for the counselor are "To review" everywhere (Today, the student header, Students, the Inbox's count, the sidebar badge's label, the meeting review, Scheduled reminders); "Waiting on" still means who owes a task. Kind pills: "Note to self", "Weekly text to parent", "Recap for student", "Parent report"; `?kind=` with the old words still filters (`OLD_KIND` in `Approvals.tsx`). "Sample message, not sent." for "Legacy simulated send." (the seed, and shown that way for rows already stored). "Student" and "Parent of" start with a capital in the Sent log. "Sent by a reminder rule" for "Automatic rule". "Oldest first, one per student."

## Design pass (branch `ui-ux-redesign`, added to PR 33)

Front end only. No migration, nothing in `supabase/`, `api/`, `server/` or `shared/`, and `src/store/store.ts` is untouched. Every send still goes through `sendMessage`, `queue_message` and the hold before sending (`UNDO_SECONDS`); Undo still calls `cancel_message`.

- **No promise of a send that cannot happen.** `src/lib/delivery.ts` asks `resolveAddress` (the dispatcher's own rule) whether a channel can be delivered. WeChat and LINE cannot, so a draft on them says "WeChat is not connected. Copy it and send it yourself." and its action is "Copy for WeChat": the text goes to the clipboard and only then is the draft approved, by the same path as before. `ApproveAll`, the meeting review's "everything left", the reminder composer, "Run the daily send now", the Undo toast and the Sent log count and word only what Platinum will send. `test:outbox` checks that the screen and the dispatcher agree on every channel.
- **Sent by hand is recorded as sent.** `approvedToSendByHand` in `server/dispatch.ts`: a row a counselor approved (`trigger = 'approved'`) on a channel `resolveAddress` refuses for anyone (WeChat, LINE) is marked `sent` with a `hand_` id and the note "Sent from your own phone" (a note the row already has is kept), and Activity says "Sent a … to …". That is how the phone transport records a weekly text sent with Copy or Open in Messages. No transport is called, so there is no address for the allowlist to check. A row a rule queued by itself on such a channel still fails with "channel not connected yet.". The hold before sending (`UNDO_SECONDS`) and Undo are untouched: the dispatcher only sees a row once the hold is over and it is still queued. No migration: `trigger` and `note` were already columns. The screen shows such a row as "Approved to send by hand" until then, "Sent" after, and "Not sent: WeChat is not connected" for one that failed.
- **One filled button in a view.** `ApprovalCard`, `WeeklyTextSend` and `FilingRow` take `primary`; without it their main button is outlined. The Inbox's open draft is the one place a draft's button is filled. Buttons inside a student tab, the meeting review and the reminder composer are outlined, because the page has its own. A form's Save is filled only once something has changed. The selected half of a segmented control is tinted, not filled. In the dark theme `--color-primary` is porcelain (`--color-heading`) with midnight text.
- **Inbox** (`Approvals.tsx`): `inboxGroups` and `rowAfter` in `src/lib/inbox.ts` give the rows; `InboxLine.tsx` is the two-line row. Two panes when the page has 760px (`useRoomFor`), so with the assistant open on a small laptop it is one column. What is open is worked out during render from `?item=` and the rows, so a decided row is never shown for a frame after it has gone. Undo reopens the row it brings back, except on a phone once the counselor is back at the list. Keys: Up, Down, J, K, E, Cmd or Ctrl+Enter; they press the pane's `data-action="approve"` and `data-action="edit"` buttons, so a disabled button stays disabled. The "Open <name>" link left the group header; the student's name on the open draft is the same link.
- **Today**: `StatTile` in `ui.tsx`; `waitingSpread` in `src/lib/today.ts` picks the oldest draft for each of three students; a row opens the whole card in place. `StudentCards brief` is the compact slipping row.
- **Student page**: a task that is not late has a `BellRing` icon button; done tasks are a `Disclosure`; a meeting review opens one section at a time (the first with something waiting, then the next); an older meeting with drafts waiting opens its review in place. `PhoneFold` in `ui.tsx` starts the college list and the meeting brief closed below 640px.
- **Found by re-running the old scripts.** Coming back from Google's consent screen (`/app?google=…`) the Inbox's address sync overrode the move to Settings; it now leaves the address alone then. A WeChat parent update in the meeting review had two "Copy for WeChat" buttons that did different things; the card's own is the only one. A decided Inbox row says how it was decided while it leaves (`onDecide` on `ApprovalCard`). A group's name and count stay on one line and the name is cut short.
- **Smaller**: Messages' sending note is a disclosure beside the title. The assistant's suggestions come from `src/lib/assistantPrompts.ts`, fit the page, fill the box and send nothing. The phone student card is about 170px. Tab rows fade at a cut edge. `AiConnection` shows nothing in a built app when the status request gets no answer, so "placeholders" is only shown when the server says there is no key or no sign-in check.

**Checked** from `preview.html` with the sample caseload and the database calls stubbed at the network, in headless Chrome, light and dark, at 1440 and 375, and with reduced motion. Not run against a real database, Google account or phone, or in Safari.

## Today, navigation, interface fixes and motion (branch `ui-ux-redesign`, on top of `ui-ux-fixes`)

Front end only. No migration, server, API, outbox or dispatch change, and `src/store/store.ts` is as `ui-ux-fixes` left it. Every send still goes through `sendMessage`, `queue_message` and the hold before sending (`UNDO_SECONDS`).

- **Today** (`/app/today`, `Today.tsx`, `src/lib/today.ts`): meetings, the three most urgent drafts on the shared card, and students behind or slipping. Opening it asks nobody for anything. Sign-in, the logo and unknown addresses land there. The Inbox stays at `/app`.
- **Navigation.** Today, Inbox, Students, Meetings, Messages, Documents; Activity, Settings and Sign out in the footer. One badge, the Inbox's. The Assistant button is in the sidebar on a laptop, and in the one top bar with the logo and Menu below `lg`.
- **Assistant below `lg`** is a dialog: the page behind it is `inert`, Escape closes it, focus goes back to the button.
- **`src/components/motion.tsx`.** `MotionList` keeps a row on screen for 340 ms after it has left the data (its children must be keyed, and a leaving row gets no new props, so anything it shows about how it was decided is its own state). `Reveal`, `useReveal`, `useMarker`, `Count`, `TimeLeft`, `useRoomFor`, `focusNear`. Timings and keyframes are in `src/index.css`.
- **`ui.tsx`.** `ConfirmDialog` and `useConfirm` replaced all fifteen `window.confirm` and `window.prompt` calls. `Button` has `busy` (it keeps focus, so it is `aria-disabled`, not `disabled`). `CheckRow`, `Disclosure`, `Note`, `Skeleton`, `ProgressBar`, `SendLabel`, `TabPanel`, `usePageTitle`. `Modal` starts focus at `data-autofocus` and gives it back.
- **Approval card.** One place for every edit form, each field labelled. The meeting review uses it too (`meetingApprovals` in `derive.ts`). `data-focus-home` marks where focus goes when a card is replaced by its outcome.
- **Targets.** `tap-link` and `check-row` in `index.css`: 44px on a phone, 24 anywhere.
- **PR 31** (10-second hold) edits some of the same copy. `TimeLeft` goes by the message's own times, so it needs no change.

**The skill.** `ui-ux-pro-max` is not installed on this machine. Its public quick reference was read as text; none of its scripts were run.

**Checked** from `preview.html` with the sample caseload and the database calls stubbed at the network, in headless Chrome, light and dark, at 1440 and 375, and with reduced motion. Not run against a real database, Google account or phone, or in Safari.

## UI and UX fixes (branch `ui-ux-fixes`)

Four fixes. No migration, no API route, no outbox or dispatch change.

- **Assistant wording.** A drafted message ends with "You can approve it below." (`server/agent/format.ts`, the `reply:` instructions in `tools.ts`, the rule in `server/prompts.ts`). "Approvals" is "the Inbox" and "Firm settings" is "Settings" in the other server text. `test:agent` case 2 checks the new sentence; it needs an API key and was not run. Threads already stored keep the old sentence.
- **Remind on any open task** with someone to remind, filled style when late and plain otherwise. `ReminderComposer` already worded a task that is not due yet.
- **Weekly text link.** `src/lib/studentLinks.ts` fills `{{student_link}}` when a counselor copies a text or opens Messages, with one link per student kept in memory for the session and forgotten when it is replaced, revoked or the session ends. The stored text, the outbox row and the log keep the placeholder. Copy hands Safari a promised `ClipboardItem`. Nothing is marked sent unless the copy or the link worked. `OpenInMessages` is a button that follows the `sms:` address, because the address may have to be made first. The character count, the facts and the limit given to the AI allow for the real address (`linkRoom` in `src/lib/reminders.ts`). Messages, Sent uses the same helper.
- **Undo id.** `sendMessage` returns the queued message's id and `approveAgentProposal` resolves to it. If the message was queued but the decision was not saved, it rejects with `ProposalNotDecided`, which carries the id so the card still offers Undo. The order of queueing and deciding is unchanged.

## 10-second Undo (branch `undo-10-seconds`)

An approved message waits 10 seconds instead of 60. `UNDO_SECONDS` in `shared/outbox.ts` is now the one number the store and the copy read, and `test:outbox` checks it against the newest `queue_message` migration.

**Migration, written and not pushed:** `supabase/migrations/20261205000001_undo_ten_seconds.sql`. It is `queue_message` from `20261129000001` with only the interval changed. Checked on 2026-11-25: the remote is at `20261204000001` and a dry run lists only this file. `npm run db:push` asks for confirmation, so a person runs it. Push it and deploy the app close together. Until it is pushed, the copy says 10 but the database still holds 60 (the countdown shows the database's time).

**Known limit:** `save()` queues messages before the other edits and cancels them if those edits fail. That cancel now has to land within 10 seconds of queueing, or the message goes out although the approval was undone on screen. The countdown compares the database's time with the browser clock, so a laptop clock 10 seconds fast hides Undo.

## UX cleanup (branch `ux-cleanup`)

Front end only. No migration, no server, API, outbox or dispatch change. Every send still goes through `sendMessage`, `queue_message` and the hold before sending (`UNDO_SECONDS`). `src/store/store.ts` is unchanged.

- **One approval card.** `src/components/ApprovalCard.tsx` holds the card, its edit forms, `approveItem`, `discardItem`, `ApproveAll` and `SendState`. The Inbox, the assistant panel, Parent reports, Essays and Scheduled reminders use it. `children` replaces the plain preview; `compact` is the panel size.
- **Approval in the assistant.** A pending proposal in the panel is that card, built by `proposalApproval` from `data.agentProposals`. `src/lib/approvalSends.ts` remembers, for the session, which message an approved proposal queued: the store adds the outbox row before its first wait, so the row that is new right after the call is the one. The card's Undo waits for the same queue notice the toast listens to. It also blocks a second press while a decision is on its way, and a card whose message is already queued offers no second approval.
- **Statuses.** The browser loads pending proposals only. The panel copies a decided status onto its cards before the row leaves `data`, and asks the server about a pending card that has no row.
- **Inbox** (`/app`, still `Approvals.tsx`): approvals, files (`FilingRow`, `FileRow`) and college list drafts, filtered by student (`?student=`) and kind (`?kind=`). `src/lib/inbox.ts` gives the one count used by the page, the sidebar badge, Students and the student page.
- **Weekly texts.** The Inbox used to mark one as sent by hand with nothing copied. `WeeklyTextSend.tsx` is now the only way to send one, on both screens, and "Approve all" leaves them.
- **Navigation.** Inbox, Students, Meetings, Messages, Documents; Activity, Settings and Sign out in the footer. `/app/overview` goes to Students, `/app/messages?tab=rules` to Settings, `/app?google=…` to Settings with its toast. `CommandCenter.tsx` is gone. Weekly text day moved to Settings, Reminder rules.

**Not done:** the assistant's server-written replies and some server errors still say "Approvals" and "Firm settings" (`server/agent/format.ts`, `run.ts`, `tools.ts`, `server/prompts.ts`, `server/google/connection.ts`, `server/documentSorting.ts`). `test:agent` case 2 checks for "Review it in Approvals", so change both together. Two comments in `src/types.ts` and `src/data/repo.ts` still name Approvals.

**Found, not changed:** copying a weekly text puts the raw `{{student_link}}` on the clipboard, on both screens. In `approveAgentProposal` the message is queued before the proposal is decided; if the decision fails the message still goes out (the card now shows it with Undo), and if queueing fails the proposal can still end up approved (the card says "Not queued. Nothing was sent.").

Checks: `typecheck`, `lint`, `test:notes` pass. No Supabase settings were on this machine, so the app was run from `preview.html` with the sample caseload and the database calls stubbed at the network. Every changed screen was opened in light and dark at 1280 and 390 wide. Not run against a real database, real Google or a real phone.

## SEC-FIX-W1 (branch `sec-fix-w1`)

Narrower Drive access, safer phone pairing, and a time limit on student uploads.

**Migration, written and not pushed:** `supabase/migrations/20261203000001_phone_pairing.sql`. Remote was at `20261202000001`. SEC-FIX-A1 has `20261204000001` locally; push this one first, or `db push` will want `--include-all`. After pushing, run `npm run db:types` (the types in `src/lib/database.types.ts` were edited by hand to match). It:
- lets `phone_send_jobs.body` be null and clears it on rows already submitted, failed, expired or cancelled
- adds `phone_devices.key_expires_at` (existing devices get 90 days from their `created_at`)
- adds `phone_setup_codes` (hash only, single use, 10 minutes; RLS on, service role only)
- changes `claim_phone_send_job` to a 10-minute lease

**Drive.** The scope is `drive.file`, not `drive.readonly`. The app no longer lists My Drive, shared drives or search results; `browseDrive` refuses `root`, `shared`, `drives` and a query. Files and folders are chosen in Google Picker (`DrivePicker.tsx`), which gets a short-lived access token from `POST /api/google { action: 'picker' }`. The Picker needs `VITE_GOOGLE_PICKER_KEY` (a browser key restricted to the Picker API and this site) and `VITE_GOOGLE_APP_ID` (the Cloud project number). A connection without `drive.file` shows "Reconnect Google Drive" (`GoogleStatus.driveReconnect`), and every Drive call says the same until the counselor reconnects. Consent asks with `include_granted_scopes=false`, so the old scope is not carried over.

What `drive.file` cannot do: list the rest of a linked folder. Folder sync now sees only files the counselor picked or this app created, so a linked folder no longer picks up new files dropped into it in Drive. Under `GOOGLE_FAKE=1` the Picker is not available (it is Google's own UI), so choosing files needs a real Google project.

**Phone pairing.** "Connect your phone" shows an 8-character setup code (no 0/O/1/I), valid 10 minutes and once. `/phone-setup` has no key in its address: the phone types the code, the page posts `{ action: 'pair', code }` to `/api/phone`, and shows the device key once. Pairing revokes any earlier phone. A device key lasts 90 days. A revoked, expired or unknown key gets 401 `{ "next": "none", "message": "Pair your phone again" }`. Settings shows "Last used" and "Revoke this phone" (sets `revoked_at`).

**Claims (W1b).** Only the device that claimed a job can report it. The lease is 10 minutes. When it runs out with no report, the sweep marks the job `unknown` (unconfirmed) and the outbox row `phone_unknown`, still `sending`. Nothing ever moves a job back to `pending` (`jobCanMove` refuses it), and `claim_phone_send_job` takes only pending jobs, so an unconfirmed text is never handed out again by any device. A late report from the claiming device (after 10 minutes, or for an unconfirmed job) is accepted, logged as `[phone] late report` (no number or text), and recorded as a late event. A job's `body` is set to null in the same update that makes it submitted, failed, expired or cancelled.

**Unconfirmed texts in Messages.** The row says "Your phone didn’t confirm this text. Check your phone’s sent messages." with two actions. "It was sent" calls `resolve { sent: true }`: the job is submitted, the row is sent, and the activity row has `actor: 'counselor'`. "Send again" calls `resolve { sent: false, again: true }`, which fails the old row with "Not confirmed. The counselor sent it again." (that row then offers no Retry and no send-by-hand), and only if that worked, queues the same message as a new approval through `queue_message` with the usual Undo toast. The server makes no job for it; the dispatcher does, after the hold, as for any approved text.

**Student uploads.** Supabase Storage takes no expiry for a signed upload URL (the route uses the project's fixed `uploadSignedUrlExpirationTime`), so the limit is enforced by the server: `finishStudentUpload` refuses and removes an upload finished more than `STUDENT_UPLOAD_SECONDS` (300) after its URL was issued, and the next start clears unfinished ones older than that. Five minutes, not 60 seconds, because a 25 MB upload from a phone can take minutes.

**Not done here (SEC-FIX-A1's file):** the log transport (`server/transport/log.ts`) prints the whole body, which can hold a substituted student link. The phone path itself logs no body.

Checks: `typecheck`, `lint`, `test:notes` (now with the upload window) and `test:outbox` (phone: setup code single use and expiry, 90-day key, wrong device, an expired claim becomes unconfirmed and no device can claim it, a late report still resolves it, "It was sent" and "Send again", bodies cleared on final status, no `#k=` in the setup screens) all pass. W1b edited only comments in `20261203000001_phone_pairing.sql`; no schema change.

Manual checks after the push: Google consent shows only "See, edit, create and delete only the specific Google Drive files you use with this app"; pairing uses a code and an 11-minute-old code is refused; "Revoke this phone" makes the Shortcut's next request fail; a sent phone text's `phone_send_jobs.body` is null; finishing a student upload after 5 minutes is refused.
## Links, assistant grants, activity authors (branch `sec-fix-a1`)

**Migration not pushed.** `supabase/migrations/20261204000001_links_agent_activity_grants.sql` waits for Aaron to run `npm run db:push`, then `npm run db:types`. The remote was at `20261202000001`. `20261203000001` is left for the phone-pairing migration on the other branch. `src/lib/database.types.ts` was edited by hand to match; regenerate it after the push.

What now holds:

- **Student links** need `expires_at`. Old rows without one got 30 days from the push; new rows default to 30 days; the browser sets 30 days on create and on rotate (`studentLinkExpiry` in `shared/dispatch.ts`). A missing, blank or unreadable expiry does not open. Signed-in people read every column of `student_links` except `token_hash`; the browser selects the columns by name (`LINK_COLUMNS` in `src/data/repo.ts`).
- **Logs.** The log transport prints the outbox id, channel, a masked recipient (`maskRecipient`: last 4 digits, or first letter and domain) and the body length. Never the body or subject. A send error has any `/s/` address replaced before it is logged or stored (`withoutStudentLinks`). `test:outbox` captures every console method during a linked send and a failed one and fails if `/s/` or the body appears.
- **Assistant tables.** Signed-in people may only read `agent_threads`, `agent_messages`, `agent_proposals`; `reminder_skips` also takes insert and delete. Approve, discard and edit go through `decide_agent_proposal` and `edit_agent_proposal` (security definer: pending rows of the caller's firm only; the decider is always the caller). `/api/translate` saves English the same way. `agent_proposals` and `agent_threads` reference `students (firm_id, id)`. `insertProposal` finds the student with the counselor's own client in their firm before the service-role insert.
- **Daily budget.** `agent_usage` (service role only) counts model calls per firm per UTC day. `reserve_agent_call` checks and takes one in a single statement. `runAgent` takes one before the first call (429 when none is left) and one before each later round; when it runs out the turn ends with a note. `AGENT_DAILY_LIMIT` now counts model calls, default 200.
- **Errors.** `/api/agent` (and its history), `/api/translate`, `/api/dispatch` return `{ code, message: 'Something went wrong. Try again.' }` for server failures; the real error is logged on the server. Tool read failures give the model a plain sentence. `file_document`'s 42501 is no longer passed through as text.
- **Outbox** has no insert, update or delete policies left; `queue_message` and `cancel_message` are the only writers.
- **Activity** has `actor_user` (defaults to `auth.uid()`). A signed-in person may insert or update only `actor = 'counselor'` lines with `actor_user` = themselves. `logActivity` stamps counselor lines; `diffData` sends only counselor lines. The meeting "drafts are ready" AI line is written by `log_meeting_drafts_ready` after the save. Loading the sample saves only its counselor lines (README known gaps).
- **Message length.** `propose_message` and `propose_parent_update` refuse a body over 120 words for text, LINE and WeChat, or 200 for email, before the signature (`draftWords` in `server/agent/text.ts`; two Chinese characters count as one word). The tool descriptions say so.
- `AGENTS.md` has the public-repository rule.

Checked: `typecheck`, `lint`, `test:notes`, `test:outbox` pass. The full migration chain plus the new file was run in PGlite (Postgres in WASM) with stub `auth` and `storage` schemas: backfill, column grant, proposal functions, cross-firm proposal refused even for the service role, budget stops at the limit, activity author rules, `apply_changes` and `queue_message` still work. Not run here, because they need the pushed migration: `test:agent` (new cases 11 and 12: another firm's student refused from the general thread; two requests at the limit, one 200 and one 429) and `test:isolation` (new section on link hashes, assistant tables, outbox and activity authors). Draft timing against the 12s target is measured by that `test:agent` run.

After the push: `npm run db:types`, then `npm run test:agent` and `npm run test:isolation`. On the dev server, open a student link dialog (list, create, rotate), approve and discard an assistant draft, draft a meeting and check the Activity screen shows the AI line after a reload.

### Follow-up on `sec-fix-a1`: thinking in replayed history, thinking budget

- **Replay.** The system prompt carries a live student summary, so it changes whenever the record does. A thinking block is signed against the prompt it was made under, and replaying one after a change made Claude refuse the request (a 502). `withoutThinking` in `server/agent/run.ts` drops `thinking` and `redacted_thinking` blocks from every assistant row loaded from `agent_messages`, and they are no longer saved: nothing but replay ever read them (history and sources use text and tool blocks only). Within one request the tool loop still sends the full response back, as the API requires. No beta header.
- **Agent loop thinking: off.** `thinking: { type: 'between_tools' }` on the agent's `messages.create`. On `claude-sonnet-5-5` that is the off switch (`disabled` is rejected with a 400 that says so): no thinking before a reply, only short notes between tool calls. Brief and brainstorm (`runFeature`) unchanged: adaptive thinking with each feature's effort; they already met their targets.
- **Draft confirmation from the server.** When the only tool in a round is a successful `propose_message` or `propose_parent_update`, the reply is written by `formatDraftConfirmation` (`server/agent/format.ts`): "I drafted an email to Liu Min in Simplified Chinese. Review it in Approvals." That drops the second model call.
- **Tests.** `test:agent` case 13: no saved assistant row has a thinking block; a first turn; an older turn planted with a thinking block whose signature the API would reject; a task marked done; a follow-up in the same thread returns 200 and names only the remaining overdue task. Case 12 now passes (one 200, one 429).
- **Joined words** like "twooverdue" and "hasno" were the terminal capture dropping the space at a soft line wrap. The same reply showed the join in different places in two lines, and the run's log file has no joined words.

Timing, `test:agent` wall time (model time in brackets):

| Case | M4b-4 | Now |
|---|---|---|
| Overdue | 3.1s (1.3s) | 5.6s (2.0s); 2.7s (1.3s) in case 13 |
| Draft reminder | 13.4s (9.2s + 0.9s, 1,183 out) | 9.6s (6.6s, 634 out, one call) |
| Meeting brief | 7.7s | 9.3s (brief tool 5.1s) |
| Essay brainstorm | 10.6s | 10.4s (brainstorm tool 6.1s) |

The draft is under 12s but not at 5s. What is left is the model writing the email itself (a Chinese email, 634 output tokens) and about 2.5s of database work per request before the first model call (counselor, firm, student summary, history, the budget reservation). The brief and brainstorm vary by a second or two between runs with no change to them.

Checks: `typecheck`, `lint`, `test:notes`, `test:outbox`, `test:agent` (all cases) pass.

## M4b-4 (branch `m4b4-agent-speed`)

Agent speed, second pass. The main model is still `claude-sonnet-5-5`. `AGENT_FAST_MODEL` is empty. When set, only the meeting brief and the essay brainstorm use it. Parent messages stay on the main model.

Before, from M4b-3 `test:agent`: overdue 4.5s, draft 21.4s, brief 11.5s, brainstorm 19.7s.

After, main model only:

| Case | Wall | Rounds | What dominated |
|---|---|---|---|
| Overdue question | 3.1s | 1 | One model call, 1.3s. Under 6s. |
| Draft reminder | 13.4s | 2 | The proposing call, 9.2s and 1,183 output tokens, then a 0.9s confirmation. Misses 12s by that first call. |
| Meeting brief | 7.7s | 1 | `prepare_meeting_brief` 4.9s. The brief is the reply, so there is no second model call. Under 10s. |
| Essay brainstorm | 10.6s | 1 | `essay_brainstorm` 7.7s. The lists are the reply. Under 12s. |

With `AGENT_FAST_MODEL=claude-haiku-5-5`, same Kevin case, clean thread: brief 11.6s (the brief call 8.2s, slower than the main model this run) and brainstorm 8.6s (the brainstorm call 4.4s). The two texts are in `docs/agent-model-compare.md`. The fast model is not the default.

Sendability: the log transport counts only when `ALLOW_LOG_TRANSPORT=true`. Otherwise email needs Gmail connected and text needs the phone gateway. WeChat and LINE still never send. The header lists only channels that can send, or says no sendable channel. A missing channel on `propose_message` is filled from those. A blocked name does not force another round.

A reply after a proposal is capped at 200 tokens. A brief or a brainstorm is formatted on the server and returned as the reply. English for a non-English draft is `POST /api/translate`, and Approvals shows it from "Show in English". A stored `bodyEn` is reused.

Checks: `typecheck`, `lint`, `test:notes`, `test:outbox`, and `test:agent` passed, including the flag-off case. On the dev server, with the flag off, asking to email Liu Min produced no proposal and said she has no sendable channel. The meeting prep came back in one round. With the flag on, the reminder reply was the short confirmation, the proposal held the Chinese message, and `POST /api/translate` returned the English and then reused it.

## M4b-3 (branch `m4b3-agent-speed`)

Agent speed and draft quality. The model is still `claude-sonnet-5-5` (or `ANTHROPIC_MODEL`). No configuration problem found. `max_tokens` was 8,000 on the agent loop and 16,000 on every shared feature, including the brief. The agent loop is now 4,000, the agent’s brief call 4,000, and essay brainstorm 1,500.

Before, from the measured `test:agent` run in the prompt: overdue 5.1s, draft reminder 22.5s, meeting brief 13.7s, essay brainstorm 19.0s.

After, this branch, the final `test:agent` timing summary:

| Case | Wall | Rounds | What dominated |
|---|---|---|---|
| Overdue question | 4.5s | 1 | One model call, 2.4s, no tools. Under 6s. |
| Draft reminder | 21.4s | 3 | First model call 12.7s (1,580 output tokens) plus a rejected WeChat `propose_message` (0ms) and two more model calls (4.1s, 2.0s). Misses 12s. The first call alone is over the budget. |
| Meeting brief | 11.5s | 2 | `prepare_meeting_brief` 5.1s, outer model calls 2.2s and 2.5s. Misses 10s by the brief’s own Claude call plus the summary round. |
| Essay brainstorm | 19.7s | 2 | `essay_brainstorm` 11.8s, outer calls 2.6s and 3.2s. Misses 12s because the brainstorm call is already 11.8s. |

Sendability, read from existing config, not from William’s transport code: WeChat never. LINE never (the dispatcher still rejects it, even when a LINE id is stored). Email sends when `TRANSPORT_EMAIL=gmail` and this counselor’s Gmail is connected, otherwise through the log transport. Text sends when `TRANSPORT_TEXT=phone` and a phone is connected, otherwise through the log transport. Either way the person needs an email or a phone on the record.

Progress while waiting is a polled `GET /api/agent?progress=<requestId>`. The step lives in memory for that request. Returning the steps only with the reply would show them after the wait.

Checks: `typecheck`, `lint`, and `test:notes` exit 0. `test:agent` passed all cases, including a sendable channel, no glued sentence, a real activity in the brainstorm, and a dad with no sendable channel. A panel check on a throwaway firm drafted a text to Liu Min, signed Counselor Panel, with no counselor introduction, and the essay brainstorm named the student’s robotics team. While waiting, the panel showed “Writing a reply…” and then “Brainstorming…”. `test:outbox` passed on a rerun; one phone check (`recent jobs show the recipient’s name`) failed once in the combined run and passed when `test-phone` ran alone.

## Current milestone

M4a (branch `m4a-agent`): server-side assistant — threads per student, tools, proposals, cost guard. **No panel UI** (M4b).

**Taking the DB** for `20261201000001_agent` — William: please don’t push migrations until this lands.

## Last session

- Agent: Cursor
- Date: 2026-11-24
- What changed:
  - Migration `supabase/migrations/20261201000001_agent.sql`: `agent_threads`, `agent_messages`, `agent_proposals` with RLS (select for firm members; inserts service-role only; proposals updatable by members for approve/edit).
  - `POST /api/agent` (`api/agent.ts` + `server/agent/*`): identify → user-scoped reads, service inserts; system prompt in `server/prompts.ts` (`agentSystemPrompt`); tool loop up to `AGENT_MAX_ROUNDS` (default 8); daily firm cap `AGENT_DAILY_LIMIT` (default 200) → 429 “Daily assistant limit reached.”
  - Read tools: get_student, list_tasks, list_deadlines, search_meetings, list_recent_messages, get_notes_to_remember, list_students_needing_attention (general thread). Draft tools: propose_message / parent_update / task / profile_change / meeting_times (pending proposals only). `prepare_meeting_brief` (info), `essay_brainstorm` (Zod structured only).
  - Approvals: pending `agent_proposals` as “From the assistant” with rationale/sources; edit + approve/discard via existing send/task/profile paths; activity on decide.
  - `shared/attention.ts`: status thresholds shared with `derive.summarize`. `shared/agent.ts`: request/response + essay schema.
  - `npm run test:agent` (live Anthropic). `.env.example` + AGENTS.md note.
- Checks: `typecheck`, `lint`, `test:notes`, `test:outbox` exit 0. Migration `20261201000001` applied.
- `npm run test:agent` loads `.env` (`.env.local` overrides), signs in through `scripts/testAccounts.ts` (process.env, not `import.meta.env`), and seeds a small caseload with the counselor’s client. `test:ai` and `test:isolation` load env the same way. History replay includes tool results so the next turn is valid. `npm run test:agent` passed all 8 cases.
- Follow-up: M4b panel UI; no screen for permanent reminder skips (from M3b); file tools M4d.

## Phone gateway, iPhone (branch `phone-gateway-iphone`)

- Agent: Claude Code, unattended run for William
- Date: 2026-11-24
- **THE ALLOWLIST IS THE ONLY GUARD. `text_consent_at`, `text_guardian_consent_at` AND `text_opt_outs` DO NOT EXIST ON MAIN, SO NOTHING HERE CHECKS CONSENT OR OPT-OUT. THIS MUST NOT BE USED WITH REAL FAMILIES UNTIL CONSENT AND OPT-OUT EXIST.** No "Stopped texts" control was built.
- **Applied:** `supabase/migrations/20261202000001_phone_gateway.sql`, pushed by William on 2026-11-24 (the CLI will not take a confirmation from an agent). `src/lib/database.types.ts` was regenerated with `npm run db:types` afterwards. `TRANSPORT_TEXT` is still unset in every deployed environment; William sets it himself.
- Migration history is in step again: `20261201000001_agent.sql` reached `main` with PR 16 and was merged into this branch. It matches the copy in the remote history apart from blank lines, which the history table strips.
- Off by default: text goes to a phone only when `TRANSPORT_TEXT` is exactly `phone`. Unset, a text is handled exactly as before, and `scripts/test-phone.ts` proves it.
- What exists:
  - Migration: `phone_devices`, `phone_send_jobs`, `phone_job_events` (row level security on, no policy, every grant revoked from signed-in people), the function `claim_phone_send_job(device)`, and one nullable column `outbox.delivery_detail`.
  - `shared/phoneGateway.ts`: job statuses and the allowed moves (`jobCanMove`), limits, the fixed sentences, the shapes `/api/phone` answers with.
  - `server/phoneGateway/`: `config.ts`, `keys.ts` (32 random bytes, only the SHA-256 hash stored), `jobs.ts` (every status change goes through `moveJob`: event, outbox row, activity line), `wake.ts` (`wakeDevice`), `device.ts` (claim and report), `counselor.ts` (connect, status, number, test, wake, disconnect, resolve, cancel).
  - `server/transport/phoneGateway.ts` (`PhoneGatewayTransport`) and routing in `server/transport/index.ts`.
  - `api/phone.ts`, added to `FUNCTIONS` in `vite.config.ts`.
  - Browser: Firm settings, "Messaging", "Your phone" (`src/components/phone/YourPhone.tsx`); `/phone-setup` (`src/screens/PhoneSetup.tsx`); new states on the Messages screen; `src/components/OpenInMessages.tsx`, the one "Open in Messages" link, now used by Weekly texts and Messages.
  - `docs/phone-gateway/ios-setup.md`: DRAFT steps, never tried on a phone. William replaces them. Its numbered lines are what `/phone-setup` shows.
  - Tests: `scripts/test-phone.ts` (120 checks), run by `npm run test:outbox` after the outbox checks. `scripts/fakeSupabase.ts` learned database functions and sign-in tokens.
- How an outbox row shows a text on this path (statuses are unchanged; `delivery_detail` says which case):
  - Waiting for your phone: `sending` + `phone_waiting`. The dispatcher only picks up `queued`, so it never takes the row again.
  - Sent from your phone: `sent` + `phone_sent`.
  - Not confirmed: `sending` + `phone_unknown`, with "It was sent" and "It was not sent".
  - Phone did not answer: `failed` + `phone_expired`.
  - Failed on the phone, or the counselor said it was not sent: `failed` + `phone_failed`.
  - No phone, no Gmail, stopped phone: `failed` + `phone_none`.
- Checks: `typecheck`, `lint`, `test:notes`, `test:outbox` (now 127 phone checks), `build` pass, with every `TRANSPORT_*` unset.
- Checked against the real database (`npm run test:phone:db`, which makes and removes its own rows; do not run it unless asked): two claims at once for one job, exactly one gets it; twelve at once for one job, exactly one, five rounds running; three jobs and twelve claims, each handed out once; oldest first; an expired job is never handed out; the function and the three tables refuse anyone without the service role (42501); the checks on the number and the status hold.
- Checked in a browser, locally, with `TRANSPORT_TEXT=phone` and `PHONE_WAKE_FAKE=1`, against the in-memory stand-in for the database with a script playing the phone: "Your phone" (connect form, notice, key shown once, the QR code read back by a decoder to `/phone-setup#k=<key>`, test to own number, state, recent jobs, CSV), and on Messages: Waiting for your phone with Cancel, Sent from your phone (the row changes by itself), Not confirmed with both buttons, Phone did not answer with "Open in Messages", and no phone connected. Screenshots are in `docs/phone-gateway/`. Found and fixed there: Firm settings had two buttons named "Disconnect"; the phone's is now "Disconnect phone".
- **Not verified:**
  - No text left a real phone. No real wake email was sent. No Shortcut was built.
  - The browser run used the stand-in database, not Supabase, so the screens have not been driven against the real tables. The real tables were exercised only by `test:phone:db`.
  - The QR code was read by a decoder, not by an iPhone camera.
  - Whether a message a counselor sends to their own address through the Gmail API arrives in the Inbox and starts a Mail automation. My understanding is that Gmail files a self-addressed message under both Sent and Inbox, but I could not check without sending a real email. No INBOX label is set and the Gmail scope was not widened. If the wake does not reach the Inbox, that is the first thing to look at.
- Decisions made without asking:
  1. "Send a test to my own number" does not go through the outbox. The outbox needs a student, and the counselor is not one. The test job is made by `/api/phone` directly, with the same allowlist check, a fixed text ("Platinum test. Your phone is connected."), and no outbox row. It exercises the job, the wake, the claim and the report, but not the dispatcher.
  2. The counselor had nowhere to keep their own number. It is `phone_devices.own_phone`, saved with a `number` action and a field in "Your phone".
  3. Columns beyond the brief: `phone_devices.own_phone`, `notice_shown_at`, `last_wake_at`; `phone_job_events.late`. Actions beyond the brief: `number`, and `cancel` (the brief asks for a Cancel button but names no action).
  4. A text whose note is "Sent from your own phone" is never handed to the phone. Weekly texts logs a hand-sent text by queueing an outbox row with that note; without this rule, turning on `TRANSPORT_TEXT=phone` would send every hand-sent text a second time. The transport marks such a row sent with `hand_<uuid>`.
  5. "Open in Messages" is not offered on Messages for a text that still holds `{{student_link}}`: the browser cannot fill the link, and the literal placeholder must not be texted to a student. Weekly texts has this same gap today (its `sms:` link carries the draft with the placeholder). I did not change that flow; it needs a decision.
  6. Stopped is worked out from the last three finished jobs, not stored. A job the counselor later answers for stops counting as unanswered.
  7. "Not seen since" starts 7 days after the phone last asked for work.
  8. `test` and `wake` are refused while `TRANSPORT_TEXT` is not `phone`. `connect` is allowed, so a phone can be set up first.
  9. The wake address is checked against `SEND_ALLOWLIST` when connecting, before a job is made, and again when the wake is sent.
  10. The sweeps (expire, lease to unknown) run on every `claim`, every counselor `status` call, and every dispatcher run (the app runs the dispatcher on load and after each undo window). Messages also asks for status every 10 seconds while a row waits. There is still no cron: with every counselor's app closed and the phone silent, a row waits until the next time anyone in the firm opens the app. A sweep that fails never stops the dispatcher.
  11. The caps (20 an hour, 100 a day) count jobs by `claimed_at`. The rate limits on `/api/phone` are the in-memory ones from `server/rateLimit.ts`.
  12. `/phone-setup` leaves the key in the URL fragment, so it stays in the phone browser's history. Reconnecting the phone makes a new key and revokes the old one.
  13. New dependency: `qrcode-generator` 2.0.4 (MIT, no dependencies), for the QR code. It is not a state library, UI kit or ORM, but it is new, so say if it should go.
  14. With `TRANSPORT_TEXT` unset a phone is handed nothing, even a job made while it was on: `claim` answers `none` and the job waits, then expires. Turning the setting off is a real off switch.
- For Aaron, every changed line in the shared files:
  - `shared/outbox.ts`: one import (`phoneStatusLabel`); `outboxStatusLabel` takes an optional `detail` and returns the phone wording first when there is one (3 lines). No status was added.
  - `src/types.ts`: one import, and `OutboxMessage.detail?: DeliveryDetail`.
  - `src/data/repo.ts`: one line in `outboxFrom`, `detail: u(r.delivery_detail)`.
  - `src/store/store.ts`: none.
  - `server/dispatch.ts`: `note` added to `OutboxRow` and to both selects; `outboxId` and `note` passed to the transport; a result with `waiting` goes to the new `markWaiting` (sets `delivery_detail`, leaves the row `sending`) instead of `markSent`; `markFailed` takes an optional detail from the transport's error; `DispatchSummary.waiting`. The allowlist check, the claim, the hold before sending and the student-link step are untouched and still run in the same order. It also calls `sweepJobs()` at the start of `dispatchFirm`, inside a try/catch, and `DispatchSummary` has `swept`. `src/services/dispatch.ts` reloads when `processed + swept > 0`.
  - `server/transport/types.ts`: `TransportSend.outboxId`, `TransportSend.note`, `TransportResult.waiting`.
- William's steps:
  1. Done: the migration is applied and the types are regenerated.
  2. Add his Gmail address and the test numbers (his own, and any test recipient) to `SEND_ALLOWLIST`.
  3. Set `TRANSPORT_TEXT=phone` on a preview deployment. Leave it unset everywhere else.
  4. Firm settings: turn on sending from Gmail, then "Connect an iPhone". Scan the code with the phone.
  5. Build the shortcut and the Mail automation; replace `docs/phone-gateway/ios-setup.md` with the tested steps; set `VITE_PHONE_SHORTCUT_URL`.
  6. Save his own number in "Your phone" and press "Send a test to my own number".

## Prior — M3 / M3b

Approvals home at `/app`, Activity, reminder skips (`20261131000001`), edit profile/notes/recap, Waiting on other screens. Merged to main.

## Known issues

Brought up to date on Dec 4, after the `harden-and-bake` branch. The item that closed each one is in brackets.

Closed:
- ~~The AI rate limit in `server/rateLimit.ts` is still memory inside one function instance.~~ Counted in the database for every route once migration `20261215000002_rate_limits` is pushed; memory until then (1.4). Every model call also takes a unit of the firm's daily AI allowance (3.6).
- ~~Permanent reminder skips have no Settings UI to re-enable (toast Undo only).~~ Settings, Reminders, "Skipped reminders" (first-hour branch, Part 6).
- ~~Two devices: the last save wins.~~ For a student's profile, a parent, a task, a meeting, a template and an essay, a save over a newer one is refused and the screen says so (3.8, needs `20261215000010_integrity`).
- ~~One press could leave a message sent while the page said nothing was sent.~~ A press's edits and messages are saved in one transaction (3.8).
- ~~The same reminder could be queued twice from two devices.~~ A unique index allows one in flight per key (1.5, `20261215000003_outbox_once`).
- ~~Any member's browser could send reminders automatically.~~ Owner only, on screen and in the database (1.6, `20261215000004_reminder_owner`).
- ~~A reminder's reworded text lived on one device.~~ Shared by the firm (2.4, `20261215000005_reminder_edits`).

Open:
- Loading the sample does not write the old simulated outbox history.
- The sample caseload still uses real colleges, Common App, CSS Profile, and activity organizations.
- With `TRANSPORT_EMAIL` and `TRANSPORT_TEXT` unset, the log transport marks a message sent while nothing leaves. Production must set both (`docs/DEPLOY.md`).
- Nothing is sent with every tab closed: dispatch and the automatic reminders run only while someone has Platinum open. There is no cron.
- The daily AI allowance counts by the UTC day, so it resets at 4 PM Pacific.
- Consent, the stop list and quiet hours are enforced only with `TEXT_CONSENT=required`, which is off by default.
- Part D's prompts, the `promise` detector and the assistant's "Also…" line have not been run with the real model (`npm run eval:profile` was not run: no key on the machine).
- The `/privacy` and `/terms` pages are marked Draft and have blanks for a lawyer: the company's legal name and address, the backup period, and the AI provider's training terms.
- Twelve migrations from `20261215000001` to `20261215000012` (there is no `…000006`) are written and not pushed. `docs/DEPLOY.md` gives the order and the read-only checks to run first.

## Next step

Push the `20261215` migrations in order after their pre-checks, set the production settings in `docs/DEPLOY.md`, deploy, and run `docs/CLICK_THROUGH.md`, including "After tonight's changes". Then `npm run eval:profile` with a key, and the legal review of `/privacy` and `/terms`.

## M4b-2

The panel talks to `POST /api/agent` and `GET /api/agent?studentId=`. `VITE_AGENT_MOCK=true` keeps the canned client.

- `shared/agent.ts` — reply `sources: [{ kind, id, label }]`, plus `AgentHistory` for the thread (`messages` with each reply’s sources and proposals, proposals carrying `status`).
- `server/agent/sources.ts` — chips are built from tool results only (task, meeting, student, and so on). The model’s own source list is not used.
- `server/agent/history.ts` and `GET` on `api/agent.ts` — this counselor’s thread, last 50 user and assistant messages, tool rows left out, read with the counselor’s token.
- `src/services/agentClient.ts` — real client is the default; session token like `aiClient`.
- `src/components/agent/types.ts` — removed. The panel uses `shared/agent.ts`.
- Panel: loads history on open and when the student changes; proposal cards show Pending, Approved, or Discarded; pending cards link to Approvals; 429, 401, and 500 show the server’s text; a reply that created proposals calls `reload(true)` so the Approvals badge updates; `console.debug` logs the reply time, and Thinking… shows the seconds after 3s.

Checks: `typecheck`, `lint`, `test:notes`, `test:outbox` exit 0. `test:agent` passed all 8 cases. Signed-in sample caseload, real agent: “What’s overdue?” 7.3s, “Draft a reminder to their mom about the essay deadline.” 29.3s, “Who needs attention this week?” 7.8s. Source chips matched Kevin’s tasks. The proposal showed Pending, the Approvals badge went from 22 to 23 without a reload, and after approval plus a reload the card showed Approved with the history intact. Sophia’s thread was empty and separate.
