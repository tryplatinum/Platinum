# The student API

For whoever builds the student phone app. A student with a sign-in gets exactly what their student link gets: one page of their own data, three writes on their own tasks, adding a file, the student platform (section 4b): the essays a counselor shared, the files they added or a counselor shared, and a conversation with the firm inside Platinum, and the essay workspace (section 4c): an essay's plan page and next step, the reviews sent on it, the stories the student may see, and what an essay or story is linked to. Nothing else is readable or writable. There is no AI anywhere on the student's side: no student request reaches a model.

Status: built and checked offline (`npm run test:accounts`, `npm run test:accounts:db`, `npm run test:notes`). **It has not run against a real database or real Supabase Auth.** The migrations it needs (`20261208000001`, `20261209000001`, and for sections 4b and 4c `20261215000019`, `20261215000020` and `20261215000023`) are not pushed. No part of this has had a legal review; students are mostly minors.

No secret appears in this document. The Supabase project URL and the anon key are public values (the web app ships them); the app must never hold the service role key.

## 1. How a student gets a sign-in

A student cannot sign up on their own. A counselor invites them: the counselor gets a link, `https://<app>/join#<secret>`, and sends it themselves. The student opens it in a browser, makes a password with the invited email address, and ticks "I am 13 or older". The app does not need to implement this; it can open the link in the system browser. After that the student signs in with the email and password.

A student account is refused for a student below 9th grade.

## 2. Signing in and staying signed in

Authentication is Supabase Auth, email and password. Use a Supabase client library, or the REST calls below. `<SUPABASE_URL>` and `<ANON_KEY>` are the project's public values.

**Sign in**

```
POST <SUPABASE_URL>/auth/v1/token?grant_type=password
apikey: <ANON_KEY>
content-type: application/json

{ "email": "…", "password": "…" }
```

Answers 200 with `access_token` (a JWT, about an hour), `refresh_token`, `expires_in`, `expires_at` and `user`. A wrong email or password is 400 with `invalid_credentials`; show "That email or password is not right." An unconfirmed address is 400 `email_not_confirmed`; show "Confirm your email first: open the link we sent you."

**Refresh**

```
POST <SUPABASE_URL>/auth/v1/token?grant_type=refresh_token
apikey: <ANON_KEY>
content-type: application/json

{ "refresh_token": "…" }
```

Refresh shortly before `expires_at`, and once more when any request below answers 401 `unauthorized`. A refresh token is used once: keep the new one from each answer. If the refresh fails, sign the student out and show the sign-in screen. Keep both tokens in the platform's secure storage (Keychain, Keystore), never in plain preferences or logs.

**Change password** (signed in): `PUT <SUPABASE_URL>/auth/v1/user` with `apikey`, `authorization: Bearer <access_token>` and `{ "password": "…" }`. At least 8 characters.

**Forgot password**: `POST <SUPABASE_URL>/auth/v1/recover` with `apikey` and `{ "email": "…" }`. Always show the same sentence, "If that address has an account, a link is on its way", whatever the answer.

**Sign out**: `POST <SUPABASE_URL>/auth/v1/logout` with the access token, then forget both tokens.

## 3. Which kind of account is this

`/api/student` answers that by itself: a student gets their page, and anyone else gets 403 `not_a_student`. The app does not need to read any table.

## 4. `/api/student`

Every request carries `authorization: Bearer <access_token>` and `accept: application/json`. Do not send an `x-student-token` header: that is the link's credential, and when it is present the sign-in is ignored.

Every answer is JSON with `cache-control: no-store`. Success is `{ "ok": true, … }`. Failure is `{ "ok": false, "code": "…", "message": "…" }`; `code` is present for the failures in section 6 and absent for the rest. Go by `code` and the status, not by the words.

### GET: the page

```
GET /api/student
```

```
{ "ok": true, "data": { … } }
```

`data` has the shape the web app's store uses. Only these parts are ever filled in for a student; every other list in it is empty and should be ignored.

| Field | What it holds |
| --- | --- |
| `firm.name` | The firm's name |
| `firm.counselorName`, `firm.counselorFirstName` | The firm owner's name, for "From Sarah" |
| `students[0]` | `id`, `firstName`, `gradYear`, `onboardedOn`. Always exactly one. `lastName` is empty, and so are school, notes, tests, parents |
| `tasks[]` | Open tasks, and tasks done in the last 30 days. `id`, `title`, `category`, `owner` (`student`, `parent`, `counselor`), `dueDate`, `status` (`todo`, `in_progress`, `done`), `completedOn`, `completedBy`, `createdOn`. For the student's own tasks also `detail`, `progressNote`, `attachments[]`. For other people's tasks those three are left out |
| `meetings[]` | Up to five scheduled meetings from yesterday on (`id`, `title`, `date`, `time`, `durationMin`, `location`, `status: "scheduled"`), and the most recent completed meeting whose recap a counselor approved (`status: "completed"`, `recap.summary`, `recap.nextSteps[]`) |
| `colleges[]` | `id`, `name`, `plan`, `deadline`, `status`, `fit`. No notes |
| `documents[]` | Essays with approved feedback only: `id`, `name`, `category`, `addedOn`, `feedback.overall`, `feedback.strengths[]`, `feedback.points[]`. Never a stored file |

Dates are `YYYY-MM-DD`; a meeting's `time` is `HH:MM`, 24-hour, in the counselor's local time with no zone.

Beside `data`, the answer may carry `home`, counts for the Home tab:

```
{ "ok": true, "data": { … }, "home": { "essaysWithNewComments": 1, "unreadMessages": 2, "filesRequested": 1 } }
```

`essaysWithNewComments`: shared essays with an open counselor comment newer than the student's own last version of that essay. `unreadMessages`: counselor messages the student has not marked read. `filesRequested`: the student's open tasks that expect a document and have none. `home` is left out when the counts could not be read; the page still opens.

`home` may also carry `hoursLeft: { "leftMinutes": 195, "perMonth": false }`, only while the firm has "Students see hours left" on and the student has an active hours package or monthly retainer. `leftMinutes` is below zero when the hours are used up; `perMonth` means they are this month's. Show it as one line ("3.25 h left", "3.25 h left this month", "0.5 h over"). It is never anything else about money, and it is left out whenever it could not be read.

Fetch it when the app opens and when it comes back to the foreground. There is no push and no realtime.

### POST: one of three writes

Each answers with the whole page again, `{ "ok": true, "data": { … } }`, as the server now has it. Replace what the app holds with it. `today` is the student's own calendar date, `YYYY-MM-DD`. The body may be at most 8,000 bytes.

Mark a task done or not done, and or leave a note:

```
{ "action": "progress", "taskId": "<uuid>", "status": "done", "progressNote": "…", "today": "2026-11-27" }
```

`status` is `todo`, `in_progress` or `done` and may be left out. `progressNote` is at most 2,000 characters and may be left out.

Attach a link to a task:

```
{ "action": "attach_link", "taskId": "<uuid>", "name": "My essay draft", "url": "https://…", "today": "2026-11-27" }
```

`name` is 1 to 200 characters. `url` must be `https`, at most 2,000 characters.

Only a task whose `owner` is `student` can be written. Anything else answers 404.

### POST: adding a file, in three steps

Allowed types: PDF, JPEG, PNG, HEIC, Word (.docx), Excel (.xlsx). At most 25 MB a file, 10 files a day for a student, 200 MB in all. The whole thing must finish within 5 minutes of step 1.

1. Ask for a place to put it:

   ```
   { "action": "start_upload", "filename": "transcript.pdf", "size": 482113, "type": "application/pdf", "today": "2026-11-27" }
   ```

   ```
   { "ok": true, "upload": { "documentId": "<uuid>", "path": "…", "token": "…" } }
   ```

2. Send the file straight to storage. It does not pass through `/api/student`:

   ```
   PUT <SUPABASE_URL>/storage/v1/object/upload/sign/documents/<path>?token=<token>
   authorization: Bearer <ANON_KEY>
   apikey: <ANON_KEY>
   content-type: <the file's type>
   x-upsert: false

   <the file's bytes>
   ```

   The token works once, for that one path.

3. Say it is there:

   ```
   { "action": "finish_upload", "documentId": "<uuid>" }
   ```

   ```
   { "ok": true, "added": { "name": "transcript.pdf" } }
   ```

   The server checks the real size and the real type from the file's first bytes, and removes a file that fails. Show "Added" with the name. The file does not appear in `data`; `files_list` (section 4b) lists it once it has arrived, unless a counselor files it in a restricted or owner-only folder.

## 4a. The student link (no sign-in)

A student without a sign-in opens their page from a secret link, `https://<app>/s#<secret>`. The secret is after `#`, so a browser never sends it to a server: it reaches no server log and no `Referer`. The page sends it to `/api/student` in the `x-student-token` header, never in the address, and removes it from the address bar at once.

- Only a hash of the secret is stored. A link lasts 30 days at most; replacing it starts a new 30 days, and nothing else makes it last longer.
- A revoked link stays revoked. An expired link, a revoked one, an unknown one, and the link of a student who has been archived all get the same 404, word for word.
- Links of the old form, with the secret in the path (`/s/<secret>`), open nothing: the page says "This link does not work. Ask your counselor for a new one." and the secret is removed from the address bar. They are never sent to the server.
- Requests are limited by link, by the link's first characters, and by address (see the 429 row below). Links that open nothing are counted per address: after 20 in 15 minutes, that address is answered 429.

## 4b. The student platform: essays, files, messages

Each is a `POST /api/student` with `{ "action": "…", … }`, answered `{ "ok": true, "data": … }` with only what that action returns (never the page). The same two ways in, the same limits per link, per sign-in and per address, plus the limits below. No body names a firm or a student; a body with any key the action does not take is refused with 400. Every body is held to 8,000 bytes, except `essay_save`, `plan_save`, `story_add` and `story_edit` (section 4c), which may be up to 200,000 bytes.

Everything a student types (essay text, comments, messages) is plain text. Show it as text, never as HTML, and do not make links in it clickable. The server never writes it to a log, and an activity line says who did something, never what they wrote.

**Which essays.** The student's own essays that a counselor shared (the counselor's "Share with student"), outside any restricted or owner-only folder. An essay that is not shared answers exactly like one that does not exist: 404 with the same words.

| Action | Body | `data` |
| --- | --- | --- |
| `essays_list` | none | `[{ id, name, target?, prompt?, wordLimit?, status, wordCount, lastEditedAt?, lastActivityAt?, newComments }]` |
| `essay_get` | `essayId` | The summary, plus `currentVersionId?`, `versions[]` (oldest first, at most the newest 30 and at most 300,000 characters of text together, the newest always sent; each `{ id, body, wordCount, source: "student" | "counselor" | "import" | "google", authorUser?, createdAt }`), `olderVersions` (how many were not sent), `comments[]` (`{ id, versionId, startOffset, endOffset, quote, body, kind: "counselor" | "student", authorUser?, resolvedAt?, createdAt }`), `people` (`authorUser` → the counselor's name), `views[]` (when counselors last opened the essay: `{ viewerKind: "counselor", viewerUser?, lastSeenVersionId?, lastSeenAt }`) and, for an essay that is a Google Doc, `doc: { url }` |
| `essay_save` | `essayId`, `body` (≤ 30,000 characters), `baseVersionId` (the version the text was typed over, or `null` when there was none) | The new version |
| `essay_comment` | `essayId`, `versionId`, `start`, `end`, `quote` (the first 200 characters of the version's text from `start` to `end`), `body` (1 to 2,000) | The comment, kind `student` |
| `essay_reply` | `essayId`, `commentId` (the thread's first comment), `body` | The reply: same version, place and quote as the first comment |
| `essay_seen` | `essayId`, `versionId` (the version on screen, or `null` when there is none) | `{ seenAt }`. For the counselor's "seen" line. Written at most every 30 seconds for the same version; a sooner call is answered with the time already there. A version of another essay is 404 |
| `essay_thread_since` | `essayId`, `since` (an ISO date and time with its offset, such as the newest item the app holds) | `{ newer }`: how many items of the essay's chat are newer than `since`. A count only, no text. When it is above 0, fetch `essay_get` again |

`authorUser` is a key into `people` ("p1", "p2"), never a member's id. Comments the assistant wrote are never sent, and neither is a note a counselor marked for the firm only (shown to counselors as "Only your firm sees this"); `essay_thread_since` does not count either. Comments are grouped into threads by version, place and quote, oldest first (`commentThreads` in `shared/essays.ts`); a student cannot resolve one.

**An essay in a Google Doc.** When the counselor's firm writes an essay in a Google Doc (section 4c), `essay_get` answers `doc: { url }`: the doc's own address, built from its id and nothing else. Never who owns the doc, which Google account it is in, the address it was shared with, or which revision Platinum last read. The student writes in the doc itself, signed in to Google as themselves; `versions` are the dated copies Platinum took of the doc (`source: "google"`). The web app frames the doc on a laptop and, on a phone, shows the newest version read only with `Open in Google Docs`.

**The Chat tab while it is open.** The web app asks `essay_thread_since` every 10 seconds while an essay's chat is on screen and the page is visible, never while it is hidden, and asks at once when the page becomes visible again. A phone app should do the same or less often.

`essay_save` refusals: 409 `essay_in_google_doc` for an essay that is a Google Doc ("This essay is written in its Google Doc. Open it there."); nothing is saved. 409 `essay_conflict` with `currentVersionId` when a newer version was saved since the student's text was typed on `baseVersionId`; nothing is saved. Keep the text on the device, show both, and save again with `baseVersionId` set to `currentVersionId` if the student keeps theirs. 429 `too_soon` within 20 seconds of the student's last save of that essay (autosave every minute at most). 429 `rate_limited` after 200 student versions in a day. `essay_comment` answers 409 `changed` when the quote is not what the version holds there, and 400 when the stretch is empty or outside the text. Comments and replies: 100 a day.

**Files.**

| Action | Body | `data` |
| --- | --- | --- |
| `files_list` | none | `[{ id, name, folder, addedOn, mine, opensInPage }]`: the student's own uploads and the files a counselor shared, newest first. `folder` is the folder's name or "Not filed yet". Never a file in a restricted or owner-only folder (even the student's own), never one still uploading, never an essay |
| `file_open` | `documentId` | `{ url, download, name }`: a signed link to that one file, good for 60 seconds. `download` is false for a PDF or a picture (show it), true for anything else. Open it at once; do not store it |

**The conversation.** One thread between the student and the firm, inside Platinum. Nothing here is sent by email, text or anything else.

| Action | Body | `data` |
| --- | --- | --- |
| `messages_list` | none | `[{ id, from: "student" | "counselor", authorName?, body, createdAt, seen }]`, oldest first, the newest 200. For the student's own message `seen` means the firm has read it; for a counselor's, that the student has |
| `message_send` | `body` (1 to 4,000 characters) | The message. 20 an hour and 100 a day, then 429 |
| `messages_read` | none | `{ marked }`: every counselor message to this student is now read. Send it when the thread is on screen |

A counselor's reply appears in `messages_list` at once; there is no push.

## 4c. The essay workspace: plan, step, reviews, stories, links

The same kind of request as section 4b: `POST /api/student` with `{ "action": "…", … }`, answered `{ "ok": true, "data": … }`, the same ways in and the same limits per link, per sign-in and per address. Every action here is about one of the student's shared essays (section 4b, "Which essays") or one of the stories they may see; anything else answers like something that does not exist: 404 with the same words. Nothing here calls a model: a student's save stores what they wrote and stops. No member's id reaches the student; a counselor is named only by the name they sign with.

`EssayDoc` below is the editor's document as JSON (`essayDoc` in `shared/essayWorkspace.ts`): `{ blocks[] (at most 2,000), revision?, defaults? }`, each block a paragraph of runs (text and its marks) or a locked block. Send back the shape you were given; text alone is not accepted where a page is asked for.

**The plan page and the next step.**

| Action | Body | `data` |
| --- | --- | --- |
| `plan_get` | `essayId` | The plan (below). An essay with no plan yet answers an empty page |
| `plan_save` | `essayId`, `page` (an `EssayDoc`), `base` (the page as the app read it; may be left out only when the stored page has no words) | The plan as now stored |
| `step_done` | `essayId` | The plan, after the student's own open step is marked done (`I finished this step`) |

The plan: `{ essayId, page, savedAt?, savedByKind? ("student" or "counselor", never which counselor), summary?, goal?, builtAt?, points[], step? }`. `summary`, `goal` and `builtAt` are there only once a counselor's side has built the plan. Each point is `{ id, text, storyId?, state: "tracked" | "set_aside", inDraft }`, in order; a removed point is not sent. `step` is the essay's earliest open step, `{ what, mine, due? }`; `mine` is true when it is the student's to do.

What a student never gets from these: who made or marked a point; why a build failed or whether the page changed since it was built; where a note the assistant added came from (its caption is always "A note from the assistant"); and a story the student may not see, which is plain words on the page and has no `storyId` on a point, so neither its id nor that it is a story reaches them.

`plan_save` stores what was sent, put together paragraph by paragraph with anything saved since the app read `base`; where both changed one paragraph, the student's save wins. A story the student cannot see keeps its link in the stored page for every paragraph they did not touch. Refusals: 409 `changed` when `base` is left out over a page that has words ("This plan has been written on since you opened it. Open it again before saving."): read it again, then save; 400 `bad_request` for a page over 12,000 characters; 429 `too_soon` within 5 seconds of the student's last save of that plan.

`step_done` marks the essay's earliest open step done by the student, dated the firm's today. It is refused with 400 `bad_request` ("There is no step of yours to finish on this essay.") when there is no open step or it is a counselor's.

**Reviews.** A review is a set of comments and suggested edits a counselor sent at once (`Send review` on the counselor's side).

| Action | Body | `data` |
| --- | --- | --- |
| `reviews_list` | `essayId` | `[{ id, essayId, sentBy, line?, sentAt, items[] }]`, oldest first, at most 100. `sentBy` is the counselor's display name ("Your counselor" when they have none). Each item is `{ id, essayId, reviewId, where: "held" | "doc", kind: "comment" | "suggestion", googleId?, author?, authorKind, quote, before, comment?, replacement?, replies[], state, settledBy?, settledAt?, createdAt }` |

`state` is `open`, `replied`, `resolved`, `accepted` or `rejected`. `replacement` is the words a suggested edit puts in place of `quote`; empty means remove them. Names are display names, never addresses or ids. Only what was sent is listed: an item a counselor still holds, and one that was never written because the words had changed (`text_changed`), are not; a review left with no items is not listed. Before the migration there are no reviews: an empty list.

A student cannot settle an item through this API. For an essay in a Google Doc the student accepts, rejects and replies in the doc, and the next counselor read of the doc brings that back into the items; for an essay kept in Platinum they answer in the chat.

**Stories.** A student's stories are short pieces of their own life a counselor keeps, to plan essays from.

| Action | Body | `data` |
| --- | --- | --- |
| `stories_list` | none | `[{ id, title, body, bodyRich?, mine, createdAt, updatedAt? }]`: the kept stories marked for the student to see (a story the student wrote always is), oldest first, at most 500 |
| `story_add` | `title` (1 to 120 characters), `body` (≤ 6,000) and or `bodyRich` (an `EssayDoc`) | The story, `mine: true`. It is kept, and visible to the student, at once |
| `story_edit` | `storyId`, any of `title`, `body`, `bodyRich`, and `updatedAt` (the story's `updatedAt` as the app read it) | The story as now stored |

`mine` is true for a story the student wrote; only those can be changed here. Never sent: a story a counselor has not kept (an assistant's suggestion), one not marked for the student, who wrote a counselor's story, and where it came from (such as a meeting). Refusals: 403 `refused` for a story a counselor wrote ("Your counselor wrote this story. Ask them to change it."); 409 `changed` when `updatedAt` is not the stored one ("This story was changed somewhere else. Reload it before saving again."); 400 `bad_request` for a title or text outside its limits, or a `body` that does not match `bodyRich`; 429 `rate_limited` after 30 stories added in a day.

**Links.**

| Action | Body | `data` |
| --- | --- | --- |
| `links` | `kind` (`essay` or `story`), `id` | `[{ name, items[] }]`, the groups that have something, in this order: `Uses`, `Used in`, `Started from`, `Starting point for`, `Same kind of prompt`, `Related`, `College`. Each item is `{ kind: "essay" | "story" | "college", id, title, note?, linkId? }`; `note` is an essay's stage, or "In the draft" or "Planned" for a story an essay uses |

Only targets the student may see are listed: their own shared essays in open folders and the stories in `stories_list`. A meeting is never listed (the counselor's `From meeting` group is the firm's record), and nothing of another student. A student cannot add or remove a link.

## 4d. A parent's invoice page (no student at all)

`/api/student` also answers one thing that is not a student's: the page a parent opens from the private link in an invoice email, `https://<app>/invoice#<secret>`. It lives here only because a deployment holds at most twelve functions. A student app never sends it.

```
POST /api/student
content-type: application/json

{ "action": "invoice_page", "secret": "<43 characters>" }
```

Answers `{ "ok": true, "data": … }` with exactly `ParentInvoicePage` (`shared/billing.ts`): the firm, the student's first name, the counselor's name, the hours left, the recent time when the firm shows it, the invoice and how to pay. Never a note, a rate or anything of another family.

- The secret is after `#` in the link, so a browser never sends it to a server; the page sends it only in this body, never in an address or a header. Only a hash of it is stored. It is 32 random bytes, base64url.
- No sign-in, and no student token or sign-in is read: an `x-student-token` or `authorization` header sent along changes nothing. The body takes no other key (400, "The request was not understood.").
- The body is held to 1,024 bytes (413, "That request is too large.").
- A secret that is not well formed, an unknown, revoked or expired link (90 days after the send), a draft or void invoice and an archived student all get the same 404, word for word: "This link does not work. Ask the firm for a new one."
- Requests are limited to 60 per address, 30 per secret and 30 per secret's first characters in five minutes. Links that open nothing are counted per address: after 20 in 15 minutes, that address is answered 429. These counts are the invoice page's own: a student link that opens nothing never counts against it, and an invoice link never counts against a student link.
- The answer is never cached (`cache-control: no-store`), and no log line holds the secret, its hash, a name or an amount.

## 4e. The landing page's early access form (no student at all)

`/api/student` also answers the early access form on the landing page. Like the invoice page it lives here only because a deployment holds at most twelve functions, and a student app never sends it.

```
POST /api/student
content-type: application/json

{ "action": "early_access", "name": "…", "email": "…", "practice": "…", "counselors": "Just me" | "2 to 5" | "6 to 10" | "More than 10", "website": "" }
```

The body is `EarlyAccessBody` (`shared/earlyAccess.ts`): name 1 to 120 characters, email up to 254 and shaped like an address, practice 1 to 160 (each trimmed), one of the four counts, and `website`, the hidden field a person never fills (up to 200).

- `200 { "ok": true, "saved": true }`: the request was saved in `early_access_requests`, whether or not the notice email then went out. The same answer, with nothing saved or sent, when `website` is filled.
- `503 not_open`: there is nowhere to save it yet (the migration is not pushed, or the server has no service role). Nothing is kept.
- `500 save_failed`: it was not saved; try again.
- 400 for any other key, a missing field or a value out of bounds ("The request was not understood."); 413 over 4,096 bytes; 429 past 5 requests an hour from one address (its own count, apart from a student link's).
- No sign-in, and no student token or sign-in is read. The notice goes only to `EARLY_ACCESS_TO`, while it is on `SEND_ALLOWLIST`, from the Gmail of `EARLY_ACCESS_SENDER_USER_ID`; never to an address in the body. No log line holds a name, an address, a practice or the notice's text, only an outcome code.

## 5. Deleting the sign-in

```
POST /api/account
authorization: Bearer <access_token>
content-type: application/json

{ "action": "delete_my_signin" }
```

Answers `{ "ok": true, "data": null }`. The email and password are removed and the tokens stop working. The firm's record of the student stays, and the screen must say so before the student confirms. Afterwards forget both tokens and show the sign-in screen.

## 6. Every error, and what to show

| Status | `code` | When | What the app should do |
| --- | --- | --- | --- |
| 401 | `unauthorized` | The access token is missing, expired, or not one Supabase issued | Refresh once and retry. If that fails, sign out and show sign-in |
| 403 | `signin_off` | A counselor turned the sign-in off, or the student was archived. Checked on every request | Show "This sign-in has been turned off. Ask your counselor about it." Keep the session; offer Sign out; try again when the app next comes to the foreground |
| 403 | `not_a_student` | The person signed in is a counselor, or belongs to nothing | Show "This sign-in is not a student's." and Sign out |
| 400 | none | The body is not valid: not JSON, an unknown action, a field of the wrong shape. A bad link in `attach_link` says "That does not look like a link. It should start with https://" | A bug in the app, or that one message. Show the message |
| 404 | none | The task, essay, comment, story or file is not on the student's list (missing, another student's, not shared, or in a closed folder: all the same answer), or the upload was not found | Show the message and fetch the page again |
| 410 | none | The upload took longer than 5 minutes | "That upload took too long. Add the file again." |
| 409 | none | The uploaded file could not be read back from storage | Show the message; the student adds it again |
| 409 | `essay_conflict` | `essay_save` over a version that is no longer current. `currentVersionId` names the one there now | Keep the text; offer to compare, keep theirs, or save this as a new version after theirs |
| 409 | `essay_in_google_doc` | `essay_save` on an essay that is a Google Doc | Open `doc.url`; the student writes there |
| 409 | `changed` | `essay_comment` on words the version does not hold there; `plan_save` with no `base` over a page with words; `story_edit` over a story changed since it was read | Reload; select the words again, or save again over what is there now |
| 403 | `refused` | `story_edit` on a story a counselor wrote | Show the message; the story is read only |
| 413 | none | The body is over 8,000 bytes (200,000 for `essay_save`, `plan_save`, `story_add` and `story_edit`), the file is over 25 MB, or there is no room left for more files | Show the message |
| 415 | none | The file is not an allowed type. A file whose contents do not match its type is also refused, with its own message and status | Show the message |
| 429 | none, `too_soon`, `rate_limited` | Too many requests: 60 per student and 120 per address in five minutes, 20 links that open nothing from one address in 15 minutes, 10 files in a day, an essay saved again within 20 seconds or a plan within 5 (`too_soon`), 200 essay versions, 100 comments, 100 messages or 30 stories in a day, or 20 messages in an hour | Show the message. Do not retry automatically, except an autosave after `too_soon` |
| 500 | none | Something failed on the server | "Something went wrong. Please try again." |
| 503 | none | The server is not set up for sign-ins | The same sentence |

A request that gets no JSON back at all (no connection, a gateway page) should show "There is no connection right now. Try again in a moment." Time out after 20 seconds, 60 for the upload steps.

For `/api/account` the failure body always has a `code`: `unauthorized` (401), `forbidden` (403, the sign-in belongs to a firm), `rate_limited` (429), `server` (500).

## 7. What the app must not do

- No analytics, trackers or third-party SDKs that send anything about a student anywhere.
- Collect nothing at sign-in beyond the email address and the password.
- Do not read Supabase tables directly. A student's session can read its own account row and the shared college directory and nothing else; everything the app shows comes from `/api/student`.
- Do not store the page on the device beyond what is needed to draw it, and remove it at sign-out. Essay, plan and story text typed and not yet saved may be kept on the device until it is saved, and is removed at sign-out.
- Never call a model, and never offer to write, rewrite or complete an essay. There is no AI on the student's side.
- Do not ask `essay_thread_since` while the chat is not on screen or the app is in the background.
- Never send a file's signed link anywhere else, and never keep it.
