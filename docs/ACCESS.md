# Who may do what

Every operation in Platinum, against the five kinds of caller: a firm's owner, a counselor, a student signed in to their own account, someone holding a student link, and someone not signed in. This page is written from `docs/access.json` by `npm run docs:access`; `scripts/test-access.ts` (part of `npm run test:notes`) checks every cell against the database and the routes, and fails when an operation in the code is missing here or a cell is wrong.

Every rule below is enforced by the database or the server. A screen that hides a button for a counselor does so only to save them a refusal.

## What the cells mean

| Cell | Meaning |
| --- | --- |
| firm (`firm`) | Allowed on the rows of the caller’s own firm. |
| firm, open folders (`firm-open`) | As firm, except files (and their history) in a folder only the owner may open. |
| own (`own`) | Allowed only on the caller’s own rows. |
| as self (`as-self`) | Allowed only for rows that name the caller as the one who did it. |
| yes (`public`) | The same shared reference data for everyone signed in. |
| — (`none`) | Refused. |
| yes (`allowed`) | The call does what it says for the caller’s own firm. |
| — (`refused`) | The call is refused, or changes nothing. |
| see note (`conditional`) | Allowed only in the case the note names. |
| about self (`harmless`) | Callable; answers only about the caller and their own firm (false or nothing otherwise). |
| server (`server`) | Only the server may call it (with the service role), never a browser. |
| database (`internal`) | Only the database calls it, inside a trigger or another function. |

A student link holds no sign-in: it reaches the database only through `/api/student`, which acts for that one student with the server's own access. In the database it is no one, the same as someone not signed in.

## Owner-only actions on screen, and what refuses a counselor

| Action | Refused by |
| --- | --- |
| Rename the firm, change its settings (Settings, You and Folders) | `tables.firms.update` |
| Add, rename or archive a folder (Settings, Folders) | `tables.document_types.insert` |
| Delete a student (student page, Profile) | `tables.students.delete` |
| Delete all data, Reset demo, Remove the invented students, Undo import | `rule.clear_caseload_owner_only` |
| Delete a student’s files or all of the firm’s files | `rule.delete_files_owner_only` |
| Open, move or delete a file in an owner-only folder | `tables.documents.select` |
| Open Firm: the team with addresses | `routes.POST /api/account firm` |
| Invite a counselor | `functions.invite_counselor` |
| Make someone an owner, step down | `functions.set_member_role` |
| Remove a member | `functions.remove_member` |
| Turn on "Send reminders automatically" | `rule.automatic_rule_owner_only` |
| Queue a reminder as automatic | `rule.automatic_outbox_owner_only` |
| Set rates, plans and plan templates (Billing, Setup) | `tables.billing_rates.insert` |
| Change the firm’s billing settings (Billing, Setup; Firm, Signing out) | `tables.billing_settings.update` |
| Draft an invoice (Billing, Invoices) | `functions.draft_invoice` |
| Approve and send an invoice (Billing, Invoices) | `functions.approve_invoice` |
| Void an invoice (Billing, Invoices) | `functions.void_invoice` |
| Record a payment (Billing, Invoices) | `functions.record_payment` |

## Routes

A cell is whether the route itself lets that caller through. Where the route passes the decision on to the database, the note says so and the function's own row below decides.

| Route | Owner | Counselor | Student sign-in | Student link | Not signed in | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `POST /api/account preview` | yes | yes | yes | yes | yes | Anyone holding an invitation’s secret sees whose firm it is from. |
| `POST /api/account accept` | yes | yes | yes | — | — | Anyone signed in; the database accepts only the invited, confirmed address, never a member or a student. Decided by `functions.accept_counselor_invitation`. |
| `POST /api/account delete_my_signin` | — | — | yes | — | — | A student, or someone in no firm, deletes their own sign-in. |
| `POST /api/account firm` | yes | — | — | — | — | The team with addresses: owner only. |
| `POST /api/account invite_counselor` | yes | — | — | — | — | Owner only, at the route and in the database. Decided by `functions.invite_counselor`. |
| `POST /api/account new_link` | yes | yes | — | — | — | A new link for a waiting invitation. A counselor may renew a student’s, not a counselor’s (the server refuses, as revoke_invitation does). Decided by `functions.revoke_invitation`. |
| `POST /api/account revoke_invitation` | yes | yes | — | — | — | As new_link. Decided by `functions.revoke_invitation`. |
| `POST /api/account set_role` | yes | yes | — | — | — | The database refuses anyone but an owner. Decided by `functions.set_member_role`. |
| `POST /api/account removal_summary` | yes | yes | — | — | — | The database refuses anyone but an owner. Decided by `functions.member_removal_summary`. |
| `POST /api/account remove_member` | yes | — | — | — | — | Owner only, at the route and in the database. Decided by `functions.remove_member`. |
| `POST /api/account leave` | yes | yes | — | — | — | Any member; an owner only while another owner remains. Decided by `functions.leave_firm`. |
| `POST /api/account invite_student` | yes | yes | — | — | — | Any member, for a student of their firm. Decided by `functions.invite_student`. |
| `POST /api/account student_signin` | yes | yes | — | — | — | Any member, for a student of their firm. |
| `POST /api/account set_student_signin` | yes | yes | — | — | — | Any member, for a student of their firm. Decided by `functions.set_student_account_disabled`. |
| `POST /api/account delete_account` | yes | yes | yes | — | — | Anyone signed in, about their own account, after typing their name (or a student their email address). A member leaves the firm first under Leave’s rules. |
| `POST /api/account delete_firm` | yes | — | — | — | — | An owner, after typing the firm’s name; the database refuses unless they are the firm’s last member. Decided by `functions.delete_firm`. |
| `GET /api/agent` | yes | yes | — | — | — | The caller’s own conversation only. With `day` ("today" or a date), only that day’s turns in the firm’s time zone, plus the earlier days it has; nothing is deleted. |
| `GET /api/agent progress` | yes | yes | — | — | — | The caller’s own request only. |
| `POST /api/agent` | yes | yes | — | — | — | Proposes only; nothing is written to a record or sent. With mode `essay` and an essay id (the essay page’s Assistant tab) the essay must be one the caller can read and the thread’s student’s; that mode offers the essay tools and the five essay proposals, never a tool that writes essay text, a comment, an edit, the plan or a doc. Its transcript tools (search_transcripts, get_transcript_excerpt, list_meeting_agreements) read meeting_transcripts with the caller’s own client inside the caller’s firm, locked to the thread’s student; at most 20 passages of 300 characters, an excerpt of 2 minutes and 3,000 characters; the text is wrapped as data. list_meeting_agreements and prepare_meeting_brief also read meeting_promises (caller’s client, caller’s firm) to say how each promise stands (open, overdue, done, dropped), its date and its linked task; read only, no new proposal. A message draft that repeats 12 or more words in a row from the student’s transcripts is refused. get_earlier_conversation reads the caller’s own earlier turns in this same thread (caller’s client), text only, read only. student_activity (general and student threads, not essay mode) reads with the caller’s own client inside the caller’s firm, locked to the thread’s student: students, tasks, documents that are not essays, essay_versions (no body; essay comments are not read), essay_reviews, essay_plans and student_stories (who and when), student_messages (no body), sent outbox rows (status and time; billing’s left out), colleges, college_list_drafts, meetings, meeting_promises, and activity lines for the names of profile fields only; it returns counts, days, who and links from shared/studentActivity.ts, never text, read only, no proposal. prepare_meeting_brief uses the same reads for its changes since the last meeting. |
| `GET /api/ai` | yes | yes | — | — | — | Whether AI drafting is on. |
| `POST /api/ai` | yes | yes | — | — | — | Drafts for the caller’s firm. The plan page’s four essay features (planIdeas, planMissing, planDig, planThreads) read the essay, the kept stories and the plan page as the caller and save nothing; a student session is refused, so no student action starts one. Automatic drafting from a ready transcript (transcriptDraftRun, transcriptDraftRetry, transcriptDraftFamily; any member of the transcript’s firm, only while RECORDING is on, 25 a person per 5 minutes): the server reads the transcript of the caller’s firm with the service role and the student’s record and essays as the caller, takes the firm’s AI allowance in the meeting counselor’s share, and writes pending drafts through save_transcript_drafts; nothing is sent. The same run lists “what was agreed” (a second allowance unit; an agreement whose quote is not in the transcript is dropped), saved on the transcript in the same transaction, for members of the firm only. transcriptDraftRetry with force: true (“Draft again from the transcript”, a meeting drafted from the counselor’s notes, a ready transcript not already queued or drafting) runs in the same request: every draft already on the meeting stays and only the transcript’s drafts are added (no task of a title already there); a run that stops short puts the row back as it was. The morning summary on Today (todayBrief, the server-run feature dailyBrief; owners and counselors, the caller’s own summary only, 12 a person per 5 minutes): the server reads the caller’s caseload, promises, essay dates and unread counts as the caller (no essay, message or comment text), writes at most 5 lines for the firm’s day into the caller’s own daily_briefs row with the service role (one row a member a day, at most 3 writes, one allowance unit each from the caller’s share), removes the caller’s rows older than 14 days, and answers only the lines and their links; nothing is sent. With DAILY_BRIEF=off, no key or the table missing it answers state off. |
| `POST /api/colleges search` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges get` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges band` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges draft` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/dispatch` | yes | yes | — | — | — | Sends the firm’s due, approved messages through the allowlist. |
| `POST /api/documents start` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents finish` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents suggest` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents file` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents file_link` | yes | yes | — | — | — | A Google file kept in Drive, of the caller’s firm, into a folder the caller may open. |
| `POST /api/documents move` | yes | yes | — | — | — | Anything already filed that the caller may open, to another folder of the same kind. |
| `POST /api/documents library` | yes | yes | — | — | — | Only the person who added the file; back to My files only while no other member has opened it. |
| `POST /api/documents give_copy` | yes | yes | — | — | — | A My files or Firm files document the caller can read becomes a new document of one of the firm's students, in a student folder: a stored file is copied as the caller (storage decides), checked like an upload and filed; a link or a Google file kept in Drive is a second row pointing at the same place. The library document is not changed. |
| `POST /api/documents rename` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents open` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents settle` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents delete` | yes | yes | — | — | — | One file: anyone who may open it. A student’s or the whole firm’s files: owner only (the server checks). Decided by `screen.delete_student_files`. |
| `POST /api/documents rec_status` | yes | yes | — | — | — | Whether recording is on, and the caller's own auto_record. Answers off and reads nothing else while RECORDING is not on. |
| `POST /api/documents rec_auto` | yes | yes | — | — | — | The caller's own "Start recording automatically", on their private counselor_profiles row. Refused while RECORDING is not on. |
| `POST /api/documents rec_start` | yes | yes | — | — | — | A recording row for a meeting of the caller's firm, only with the family's recording consent on record and no opt-out; one at a time per meeting. 20 an hour. Refused while RECORDING is not on. |
| `POST /api/documents rec_chunk` | yes | yes | — | — | — | A one-time signed upload URL for one slice (firm/meeting/transcript/chunk-PPP-NNN) of a recording the caller is making, while it records. At most 25 MB a slice, 500 MB of waiting audio a firm, 200 an hour. |
| `POST /api/documents rec_finish` | yes | yes | — | — | — | The caller's own recording: its parts, and status transcribing. |
| `POST /api/documents rec_cancel` | yes | yes | — | — | — | The caller's own recording: cancelled, and its audio removed. |
| `POST /api/documents transcribe` | yes | yes | — | — | — | The next part of a waiting transcript of the caller's firm, through Groq. Any member, so a colleague's open app can finish it. 120 an hour. |
| `POST /api/documents transcript_retry` | yes | yes | — | — | — | A failed transcript back to transcribing while its audio is kept (24 hours): the firm's owner or the person who made it. |
| `POST /api/documents transcript_delete` | yes | yes | — | — | — | Deletes a transcript of the caller's firm and any audio it still has: the firm's owner or the counselor who made it (a colleague is refused). Allowed with RECORDING off. 30 an hour. |
| `POST /api/documents transcripts_sweep` | yes | yes | — | — | — | Finishes the firm's recordings whose tab closed (no slice for 15 minutes), cancels uploads left half-way (nothing new for 15 minutes), and lists the transcripts still waiting. Does nothing while RECORDING is not on. |
| `POST /api/documents upload_start` | yes | yes | — | — | — | Add a recording or transcript: an uploading row for a meeting of the caller's firm. Audio needs the family's recording consent on record; a transcript file needs it or the caller's tick that they have it; a family that opted out gets neither. 20 an hour. Refused while RECORDING is not on. |
| `POST /api/documents upload_chunk` | yes | yes | — | — | — | A one-time signed upload URL for one part of the caller's own upload (firm/meeting/transcript/chunk-PPP-000): audio parts of at most 24 MB, at most 12; a transcript file is part 0, at most 2 MB. 500 MB of waiting audio a firm, 100 an hour. |
| `POST /api/documents upload_finish` | yes | yes | — | — | — | The caller's own upload is all there. Audio: first bytes checked, then transcribing. A transcript file: read (.txt, .vtt, .srt, .docx), saved ready (an older ready one becomes replaced) and the file removed. A wrong file cancels the row and removes it. 20 an hour. |
| `POST /api/documents transcript_paste` | yes | yes | — | — | — | Notes pasted on Log a meeting (at most 24,000 characters) also kept as the meeting's paste transcript, unless it already has one or the family opted out; queued for automatic drafting unless draft is false (Tasks only). 40 an hour. Refused while RECORDING is not on. |
| `POST /api/google status` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google picker` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google connect` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google disconnect` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google browse` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google import` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google folders` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google link` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google unlink` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google sync` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google calendar_events` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google calendar_put` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google calendar_remove` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google billing_suggestions` | yes | yes | — | — | — | The caller’s own Google Calendar, read for the last 14 days; makes their own suggested entries through suggest_calendar_entries with their token. Answers only how many were made: no event’s title, place or time. Nothing without a calendar connection or with the firm’s switch off. |
| `POST /api/google calendar_off` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google replies_off` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google replies_check` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google drive_check` | yes | yes | — | — | — | Up to 50 documents of one student, read as the caller (row level security decides which). Only the rows that came through the caller’s own Google connection (uploaded_by_user, or google_doc_owner for an essay) are looked up in Drive; drive_state and drive_checked_at are written with the service client. A colleague’s rows keep their last known state. Nothing in Drive is changed. |
| `POST /api/google drive_update` | yes | yes | — | — | — | A stored copy from Drive that came through the caller’s own connection: its bytes are replaced in the same row (same id, folder, title and sharing), as a linked folder’s sync does. Nothing in Drive is changed. |
| `POST /api/google drive_pdf` | yes | yes | — | — | — | A Google Doc, Sheet or Slides file kept in Drive that came through the caller’s own connection: a separate stored PDF in the same folder, with no Drive id. Nothing in Drive is changed. |
| `POST /api/google import_removed` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `GET /api/google` | yes | yes | yes | yes | yes | Google’s return from the consent screen: only a signed state made for that person and firm, with its cookie, is accepted. |
| `GET /api/health` | yes | yes | yes | yes | yes | No sign-in. Answers only whether the database can be reached, five yes-or-no settings, and the commit; no name, value or row. |
| `POST /api/phone status` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone connect` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone number` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone test` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone wake` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone disconnect` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone resolve` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone cancel` | yes | yes | — | — | — | The caller’s own phone only. |
| `POST /api/phone pair` | yes | yes | yes | yes | yes | Anyone holding a setup code (single use, 10 minutes, rate limited). |
| `POST /api/phone claim` | — | — | — | — | — | A paired phone, by its device key; no person’s sign-in is accepted. |
| `POST /api/phone report` | — | — | — | — | — | As claim. |
| `GET /api/student` | — | — | yes | yes | — | A student link or a student’s own sign-in; their own page only, with counts for Home (essays with new comments, unread messages, files requested) and, only while the firm shows students their hours, minutes left (student_hours_left). |
| `POST /api/student` | — | — | yes | yes | — | As GET: the student’s own tasks, links and uploads. |
| `POST /api/student essays_list` | — | — | yes | yes | — | The student’s own essays that a counselor shared, outside any restricted or owner-only folder. Prompt, limit, status, word count, last edited. |
| `POST /api/student essay_get` | — | — | yes | yes | — | One of those essays: its text, versions and comments of kind counselor and student. Never an AI comment or a member’s id. Anything else is the same 404. |
| `POST /api/student essay_save` | — | — | yes | yes | — | A new version, source student, made current only over the version it was typed on (else 409 naming the newer one). 30,000 characters; one save per essay every 20 seconds; 200 a day. |
| `POST /api/student essay_comment` | — | — | yes | yes | — | A comment of kind student on a stretch of one version of a shared essay; the quote must match. 100 comments and replies a day. |
| `POST /api/student essay_reply` | — | — | yes | yes | — | A reply of kind student in a thread whose first comment is a counselor’s or the student’s. An AI comment is not found. |
| `POST /api/student essay_seen` | — | — | yes | yes | — | The student opened one of those essays, at a version of it: one row per student and essay in essay_views, written at most every 30 seconds. Counselors see “opened this” and “Seen by”. |
| `POST /api/student essay_thread_since` | — | — | yes | yes | — | The Chat tab while it is open: how many items of one of those essays’ chat are newer than a time. A count only, of the kinds a student is shown; never a firm-only note, and no text. |
| `POST /api/student files_list` | — | — | yes | yes | — | The student’s own uploads and files a counselor shared, by folder. Never a file in a restricted or owner-only folder, never one still uploading. |
| `POST /api/student file_open` | — | — | yes | yes | — | A 60-second signed link to one file from that list; recorded as the student’s. |
| `POST /api/student messages_list` | — | — | yes | yes | — | The student’s conversation with the firm inside Platinum, counselors by name. |
| `POST /api/student message_send` | — | — | yes | yes | — | A plain-text message to the firm, 1 to 4,000 characters, 20 an hour and 100 a day. Nothing leaves Platinum. Activity says who, never what. |
| `POST /api/student messages_read` | — | — | yes | yes | — | Marks the counselors’ messages to this student as read by the student. |
| `POST /api/student invoice_page` | yes | yes | yes | yes | yes | No sign-in, and no student token or sign-in read: the secret of a parent’s invoice link, in the body. Answers one invoice of one family, cut to ParentInvoicePage; a malformed secret, an unknown, revoked or expired link and a draft or void invoice are the same 404, each counted as a miss. Its limits and misses are its own, apart from a student link’s. Decided by `functions.invoice_page`. |
| `POST /api/student early_access` | yes | yes | yes | yes | yes | The landing page’s early access form. No sign-in, and no student token or sign-in read. Its own limit (5 an hour from one address) and size cap. Saves the request in early_access_requests with the service role, then emails a notice to EARLY_ACCESS_TO from the Gmail of EARLY_ACCESS_SENDER_USER_ID, only while that address is on SEND_ALLOWLIST; the recipient never comes from the request. Answers saved (also, and nothing kept, when the hidden field is filled), not_open (503) without the table, or save_failed (500). Never reads or answers a stored row. |
| `POST /api/zoom status` | yes | yes | — | — | — | The caller’s own Zoom connection. Refused entirely while ZOOM_LINKS is not on. |
| `POST /api/zoom connect` | yes | yes | — | — | — | Starts Zoom’s consent screen for the caller. Asks only for the three meeting scopes, plus cloud_recording:read:list_recording_files when the caller turns on “Fetch my Zoom cloud recordings” (refused while ZOOM_RECORDINGS or RECORDING is not on). |
| `POST /api/zoom recordings_off` | yes | yes | — | — | — | The caller’s own “Fetch my Zoom cloud recordings” off: the recordings scope is dropped from their stored connection. Refused while ZOOM_LINKS, ZOOM_RECORDINGS or RECORDING is not on. |
| `POST /api/zoom recordings_check` | yes | yes | — | — | — | With the caller’s own Zoom token, GET only: the recordings of the firm’s Zoom meetings that ended in the last 48 hours, each at most every 10 minutes, at most 3 asked and 1 downloaded per call. An audio-only M4A of at most 24 MB is stored in the private recordings bucket as a zoom_cloud transcript (service role, firm checked) and deleted once transcribed. No consent on record: nothing downloaded. Nothing in Zoom is changed. Refused while ZOOM_LINKS, ZOOM_RECORDINGS or RECORDING is not on. |
| `POST /api/zoom meeting_put` | yes | yes | — | — | — | Creates or updates the caller's own Zoom meeting for one of their meetings. Refused while ZOOM_LINKS is not on. The join link is the only Zoom URL returned. |
| `POST /api/zoom meeting_remove` | yes | yes | — | — | — | Deletes a Zoom meeting Platinum made (video_provider zoom and a matching id). Asks Zoom to email nobody. Refused while ZOOM_LINKS is not on. |
| `POST /api/zoom disconnect` | yes | yes | — | — | — | Revokes the caller’s grant at Zoom, then deletes the row. |
| `GET /api/zoom` | yes | yes | yes | yes | yes | Zoom’s return from the consent screen: only a signed state made for that person and firm, with its cookie, is accepted. Membership is checked again before the code is exchanged. |
| `POST /api/translate` | yes | yes | — | — | — | Translates a pending assistant draft of the firm. |
| `POST /api/documents links` | yes | yes | — | — | — | Everything linked to one essay or story of the caller’s firm, in both directions, in named groups. Read as the caller. |
| `POST /api/documents link_add` | yes | yes | — | — | — | Links two documents of one student. Both ends are read as the caller first; a trigger keeps them in one student and firm. |
| `POST /api/documents link_remove` | yes | yes | — | — | — | Removes a link of the caller’s firm. |
| `POST /api/documents essay_doc_read` | yes | yes | — | — | — | Reads an essay the caller may read: from its Google Doc on the caller’s own Google connection when the caller made the doc, otherwise from Platinum’s last copy. |
| `POST /api/documents essay_doc_write` | yes | yes | — | — | — | Writes the caller’s own change into the essay’s Google Doc on the caller’s own Google connection. Only the counselor whose Drive holds the doc; only the six edit requests. |
| `POST /api/documents essay_doc_make` | yes | yes | — | — | — | Makes the essay’s Google Doc in the caller’s own Drive. |
| `POST /api/documents essay_docs_check` | yes | yes | — | — | — | Looks at up to 20 of the caller’s own Google Doc essays on the caller’s own Google connection and keeps a dated copy of each whose text changed. |
| `POST /api/documents essay_doc_share` | yes | yes | — | — | — | Shares or unshares the doc with one address, without a Google email, and remembers the address so that stopping takes that address’s access away. Only the counselor whose Drive holds the doc. |
| `POST /api/documents stories_list` | yes | yes | — | — | — | A student’s stories, kept and suggested, read as the caller. |
| `POST /api/documents story_get` | yes | yes | — | — | — | One story, read as the caller. |
| `POST /api/documents story_add` | yes | yes | — | — | — | A story a counselor writes down for a student they can read. Kept at once; the student sees it only when the counselor says so. |
| `POST /api/documents story_edit` | yes | yes | — | — | — | Changes a story’s title or text. A story changed since the caller read it is not laid over. |
| `POST /api/documents story_keep` | yes | yes | — | — | — | Keeps a story the assistant suggested. |
| `POST /api/documents story_drop` | yes | yes | — | — | — | Drops a suggested story or removes a counselor’s. A story the student wrote is theirs to remove. |
| `POST /api/documents story_show` | yes | yes | — | — | — | Whether the student can see a story. One the student wrote is always theirs to see. |
| `POST /api/documents plan_get` | yes | yes | — | — | — | An essay’s plan: the page and what was built from it, read as the caller. |
| `POST /api/documents plan_save` | yes | yes | — | — | — | Saves the plan page of an essay the caller can read, by paragraph over whatever was saved since, and links the stories named on it. Calls no model. |
| `POST /api/documents plan_build` | yes | yes | — | — | — | The build of the Plan tab from the saved plan page: `Save plan`, `Rebuild` and `Try again`. One model call inside the firm’s AI allowance; what comes back is kept only where the page says it. The page is never changed. |
| `POST /api/documents plan_refresh` | yes | yes | — | — | — | Opening an essay: builds when the plan page changed since the last build, else checks the points against a new version of the draft (yes or no per point), else does nothing. Inside the firm’s AI allowance. |
| `POST /api/documents point_add` | yes | yes | — | — | — | Adds a point to an essay’s plan. The line is the counselor’s: no build changes it. |
| `POST /api/documents point_edit` | yes | yes | — | — | — | Renames a point, flips its mark or sets it aside. What a member changes is theirs from then on. |
| `POST /api/documents point_remove` | yes | yes | — | — | — | Takes a point off an essay’s plan. A later build does not bring it back. |
| `POST /api/documents point_order` | yes | yes | — | — | — | Puts an essay’s points in a new order. |
| `POST /api/documents step_set` | yes | yes | — | — | — | Sets or changes an essay’s next step: a task that names the essay. |
| `POST /api/documents step_done` | yes | yes | — | — | — | Marks an essay’s open step finished. |
| `POST /api/documents reviews_get` | yes | yes | — | — | — | An essay’s reviews with their items, and the comments and suggested edits made directly in Google Docs, read as the caller. |
| `POST /api/documents review_send` | yes | yes | — | — | — | `Send review`: the caller’s own held comments and suggested edits, checked against the doc as it is now and written in one request through the caller’s own Google connection (comments, and edits as suggestions); one review, one chat message. An item whose words changed is not written. |
| `POST /api/documents review_settle` | yes | yes | — | — | — | Accept or Reject a suggested edit, Reply to or Resolve a comment, through the caller’s own Google connection for an item in a doc; or drop the caller’s own item that was never written. |
| `POST /api/documents essay_facts` | yes | yes | — | — | — | What the lists say about a student’s essays (plan state, next step, dated changes, what the caller has seen), each read as the caller. Writes nothing. |
| `POST /api/documents essay_queue` | yes | yes | — | — | — | The same facts as essay_facts for every student the caller can read who has an essay and is not archived (the `Essays` queue), each read as the caller. Writes nothing and calls no model. |
| `POST /api/documents essay_details` | yes | yes | — | — | — | Sets an essay’s prompt kind, the unit of its limit and its own deadline, after reading the essay as the caller. |
| `POST /api/student plan_get` | — | — | yes | yes | — | The plan page of one of the student’s shared essays. A story named on it that the student may not see is given as plain words. |
| `POST /api/student plan_save` | — | — | yes | yes | — | The student saves the plan page of a shared essay, at most every 5 seconds. Stores the page and calls no model. |
| `POST /api/student step_done` | — | — | yes | yes | — | `I finished this step`: marks the student’s own open step of a shared essay done. A counselor’s step is refused. Calls no model. |
| `POST /api/student reviews_list` | — | — | yes | yes | — | The reviews sent to the student on one of their shared essays, with their comments and suggested edits. Nothing a counselor still holds, and nothing that was not written. |
| `POST /api/student stories_list` | — | — | yes | yes | — | The student’s kept stories that they may see. |
| `POST /api/student story_add` | — | — | yes | yes | — | A story the student writes: theirs, kept and visible to them at once. At most 30 a day. |
| `POST /api/student story_edit` | — | — | yes | yes | — | Changes a story the student wrote. A counselor’s story is read only here. |
| `POST /api/student links` | — | — | yes | yes | — | What is linked to one of the student’s shared essays or visible stories, without anything they may not see. |

## Database functions

| Function | Owner | Counselor | Student sign-in | Student link | Not signed in | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `add_draft_to_college_list` | yes | yes | — | — | — | Adds a draft list’s colleges to its student, in the caller’s firm. |
| `apply_changes` | yes | yes | — | — | — | The browser’s writes, as the caller; clearing the caseload, deleting a student and firm settings are the owner’s. |
| `cancel_message` | yes | yes | — | — | — | Undo inside the 10 seconds, for any queued message of the firm. A message of kind invoice or billing_note is undone only by an owner of its firm, and writes no Activity line (20261215000024). |
| `create_firm` | — | — | — | — | — | Only for someone signed in who belongs to no firm and is not a student. |
| `decide_agent_proposal` | yes | yes | — | — | — | Approve or dismiss an assistant draft of the firm. |
| `delete_firm` | see note | — | — | — | — | Deletes the caller’s firm and everything it holds, after the firm’s name is typed. Only an owner who is the firm’s last member. |
| `document_is_owner_only` | about self | about self | about self | — | — | A test on the values it is given; reads no row. |
| `document_is_readable` | about self | about self | about self | — | — | True only for a file of the caller’s firm that they may open. |
| `document_type_is_open` | about self | about self | about self | — | — | True only for a folder of the caller’s firm that is not owner-only. |
| `edit_agent_proposal` | yes | yes | — | — | — | Edits a pending assistant draft of the firm. |
| `file_document` | yes | yes | — | — | — | Files a document of the firm into a folder of the firm. |
| `invite_counselor` | yes | — | — | — | — | Owner only. |
| `invite_student` | yes | yes | — | — | — | Any member, for a student of their firm in 9th grade or above, with the guardian tick. |
| `is_firm_member` | about self | about self | about self | — | — | About the caller only. |
| `is_firm_owner` | about self | about self | about self | — | — | About the caller only. |
| `leave_firm` | see note | yes | — | — | — | An owner may leave only while another owner remains. |
| `log_meeting_drafts_ready` | yes | yes | — | — | — | An Activity line for a meeting of the firm. |
| `mark_reply_seen` | yes | yes | — | — | — | For a reply to the firm. |
| `member_removal_summary` | yes | — | — | — | — | Owner only. |
| `owner_only_file_count` | yes | yes | — | — | — | Counts, for the caller’s own firm. |
| `path_uuid` | about self | about self | about self | — | — | Reads a segment of a text; touches no row. |
| `queue_message` | yes | yes | — | — | — | Approving a message: any member, for the firm’s student. Marked automatic only for an owner (a trigger). A meeting notice names a meeting of the same firm and student (p_meeting_id); no other kind names one. An invoice or a billing note only from an owner, to a parent, and only approved (never automatic); an invoice only from inside approve_invoice, with the {{invoice_link}} placeholder. A dedupe key starting “billing:” only on a billing note. An invoice or a billing note writes no Activity line, since every member reads Activity (20261215000024). |
| `record_touches` | yes | yes | — | — | — | The caller’s own counts, for students of their firm. |
| `record_export` | yes | yes | — | — | — | Writes one Activity line, as the caller, that the caller downloaded the firm’s data (or one student’s). Firm and caller come from who is signed in. |
| `remove_member` | yes | — | — | — | — | Owner only; not themselves, not another owner. |
| `rename_self` | yes | yes | — | — | — | The caller’s own name in their firm. |
| `revoke_invitation` | yes | see note | — | — | — | A counselor may revoke a student’s invitation, not a counselor’s. |
| `save_changes` | yes | yes | — | — | — | One press saved in one transaction: the edits (with apply_changes’ own limits, so deleting students and clearing stay owner-only) and the messages it queues, for the caller’s own firm. Refuses a save when a row changed since it was read. |
| `set_member_role` | yes | — | — | — | — | Owner only. |
| `set_student_account_disabled` | yes | yes | — | — | — | Any member, for a student of their firm. |
| `stored_file_is_readable` | about self | about self | about self | — | — | True only for the caller’s own firm’s files they may open. |
| `student_grade` | about self | about self | about self | — | — | Arithmetic; touches no row. |
| `accept_counselor_invitation` | server | server | server | server | — | Called by the server for the verified person only. |
| `accept_student_invitation` | server | server | server | server | — | As accept_counselor_invitation. |
| `claim_phone_send_job` | server | server | server | server | — | The server, for a paired phone. |
| `reserve_agent_call` | server | server | server | server | — | The server, for the firm’s assistant budget. |
| `student_link_write` | server | server | server | server | — | The server, for a student link or a student’s own sign-in. |
| `take_rate_limit` | server | server | server | server | — | The server, for every route. |
| `claim_invitation_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `end_membership_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `seed_document_types` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `consents_are_insert_only` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `documents_keep_server_columns` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `firm_keeps_an_owner` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `one_kind_of_account` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `outbox_automatic_owner_only` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `refs_stay_in_firm` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `reminder_edit_stamp` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `reminder_rule_owner_only` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `set_updated_at` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `student_link_guard` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `activity_is_append_only_` | database | database | database | database | — | Refuses any change to an Activity line by someone signed in (a trigger). |
| `log_google_` | database | database | database | database | — | Writes the Activity line when a member connects or disconnects Google (a trigger). |
| `log_invitation_` | database | database | database | database | — | Writes the Activity line when a counselor or a student is invited (a trigger). |
| `log_phone_` | database | database | database | database | — | Writes the Activity line when a phone is paired or disconnected (a trigger). |
| `log_reminder_mode_` | database | database | database | database | — | Writes the Activity line when reminder rules are set to send automatically or to wait (a trigger). |
| `log_student_link_` | database | database | database | database | — | Writes the Activity line when a student link is made, replaced or revoked (a trigger). |
| `log_students_deleted_` | database | database | database | database | — | Writes one Activity line, with a count and no names, when students are deleted (a trigger). |
| `member_name_` | database | database | database | database | — | A member’s name for an Activity sentence; called only by the functions above. |
| `note_stored_file_removal` | database | database | database | database | — | Notes a deleted file’s stored path for the server to remove (a trigger). |
| `write_line_` | database | database | database | database | — | Writes an Activity line; called only by the functions above. |
| `member_leaves_threads` | database | database | database | database | — | When a member leaves, deletes the messages of their own assistant conversations and clears the titles; the threads stay for the drafts they proposed (a trigger). |
| `reminder_edits_follow` | database | database | database | database | — | Clears a reworded reminder when the task or parent it was about is deleted (a trigger). |
| `take_ai_budget` | server | server | server | server | — | The server, before every model call: takes one unit of the firm’s daily allowance and the member’s share, or refuses. |
| `agent_proposal_recipient_on_record` | database | database | database | database | — | Refuses a pending draft that names someone not already on that student’s record (a trigger). |
| `consent_written_` | database | database | database | database | — | Sets who recorded or withdrew a consent from who is signed in; once written, only the withdrawal may change, and only once (a trigger). |
| `stop_added_` | database | database | database | database | — | Sets who added an entry to the stop list from who is signed in (a trigger). |
| `pin_outbox_address_` | database | database | database | database | — | Fingerprints the address a queued message was approved for, so the dispatcher can refuse a send whose address changed since (a trigger). |
| `member_left_close_access_` | database | database | database | database | — | When a member leaves or is removed, turns off the student links they made and withdraws their unaccepted invitations (a trigger). |
| `documents_no_orphan_takeover_` | database | database | database | database | — | Refuses a member’s new file record while a stored file from a deleted one still sits under its id, and a change of a file’s id (a trigger). |
| `pin_list_draft_approver_` | database | database | database | database | — | Records who approved a draft list as the person signed in (a trigger). |
| `pin_skipper_` | database | database | database | database | — | Records who skipped a reminder as the person signed in (a trigger). |
| `student_upload_limits_` | database | database | database | database | — | Holds a student’s daily file count and total room under a lock on the student, for uploads through a student link (a trigger). |
| `add_essay_version` | yes | yes | — | — | — | Saves a new version of an essay of the caller’s firm and makes it current, unless someone saved one since the caller read it. |
| `set_document_shared` | yes | yes | — | — | — | Shares a document of the caller’s firm with its student, or stops. Never a file in an owner-only folder. |
| `set_essay_comment_resolved` | yes | see note | — | — | — | Resolves or reopens a comment. A member’s comment only by its author or an owner; a student’s by any member. |
| `mark_student_messages_read` | yes | yes | — | — | — | Marks a student’s messages to the caller’s firm as read by the firm. |
| `essay_version_written_` | database | database | database | database | — | Checks a version belongs to an essay of the same student, and names the signed-in member as its author (a trigger). |
| `essay_comment_written_` | database | database | database | database | — | Checks a comment lies inside a version of the same essay, and names the signed-in member as its author (a trigger). |
| `student_message_written_` | database | database | database | database | — | Names the signed-in member as the author of their message, made now and unread (a trigger). |
| `documents_keep_essay_columns_` | database | database | database | database | — | Keeps an essay’s current version and its sharing as they are when a signed-in person saves the row (a trigger). |
| `documents_share_not_owner_only_` | database | database | database | database | — | Refuses sharing a document in an owner-only folder with the student (a trigger). |
| `document_type_unshares_` | database | database | database | database | — | Stops sharing the documents of a folder that becomes owner-only (a trigger). |
| `mark_essay_seen` | yes | yes | — | — | — | Marks that the caller has seen an essay, at a version. Writes only the caller's own row, and only for an essay they can read. |
| `essay_view_written_` | database | database | database | database | — | Checks a view belongs to an essay of the same student and names one of its versions (a trigger). |
| `version_move_keeps_updated_at_` | database | database | database | database | — | Keeps an essay's updated_at when only its current version moves, so a counselor's open page is not refused as out of date by a student's save (a trigger). |
| `student_message_proposal_` | database | database | database | database | — | A student message that names a card (proposal_id) must be a counselor's reply from a student_reply card of the same firm and student. With the unique index on proposal_id, an approved reply card posts at most once (a trigger). |
| `sync_meeting_entries` | yes | yes | — | — | — | Any member: makes one to_confirm entry for each ended meeting of the firm that has none, from 14 days before the firm’s billing began, and keeps entries in step with their meetings. Safe to repeat. |
| `suggest_calendar_entries` | yes | yes | — | — | — | Any member, for their own Google Calendar’s events (POST /api/google billing_suggestions calls it with the caller’s token): one to_confirm entry of the caller per event, for a student of the firm, in the last 14 days, with an empty note. Makes nothing while the firm’s “Suggest from Google Calendar” is off, nothing for a meeting’s own event, and nothing twice (a skipped one stays skipped). |
| `confirm_time_entries` | yes | yes | — | — | — | A member confirms their own to_confirm entries; an owner anyone’s. Freezes the rate. Never an entry whose day has not come: left out, or refused when it is the only one asked for. |
| `confirm_meeting_entry` | yes | yes | — | — | — | Any member, for a meeting of the firm (Log a meeting) whose day has come (otherwise refused as log_time refuses one): makes its entry; confirms it only for the entry’s own counselor or an owner, and otherwise leaves it to_confirm without an error. While “Meetings become hours” is off it makes nothing and answers null; an entry made before is still confirmed. |
| `skip_time_entry` | yes | yes | — | — | — | A member skips their own to_confirm entry; an owner anyone’s. |
| `log_time` | yes | yes | — | — | — | Any member logs their own time for a student of the firm, on a day that has come. Safe to repeat with the same id. |
| `edit_time_entry` | yes | yes | — | — | — | A member changes or deletes their own entry; an owner anyone’s. Never an invoiced one, never to a day that has not come; PT409 on a newer row. |
| `billing_overview` | yes | yes | — | — | — | Any member. Money (rates, frozen rates, prices, invoices, an entry’s invoice number) only for an owner, or a counselor while the firm shows prices; the pay text and templates only for an owner. A link that has expired shows as revoked. |
| `draft_invoice` | yes | — | — | — | — | Owner only. Drafts what is due on an active plan and locks its entries. |
| `save_invoice_draft` | yes | — | — | — | — | Owner only, while the invoice is a draft with no payment and its total stays above $0. PT409 on a newer row. |
| `delete_invoice_draft` | yes | — | — | — | — | Owner only, while the invoice is a draft with no payment. Gives its entries back. |
| `approve_invoice` | yes | — | — | — | — | Owner only, for a total above $0. Numbers the invoice, revokes its earlier links and queues its email through queue_message, with the {{invoice_link}} placeholder and never a link: the dispatcher makes the link when it sends. |
| `void_invoice` | yes | — | — | — | — | Owner only, for a sent invoice or one whose send failed, never one with a payment recorded on it (checked under the invoice’s row lock). Gives its entries back, revokes its links, cancels its message if still waiting, with no Activity line. |
| `record_payment` | yes | — | — | — | — | Owner only, on a sent invoice (or one whose send failed), not while its email is on its way; never more than is owed. Safe to repeat with the same id. |
| `revoke_invoice_link` | yes | — | — | — | — | Owner only. |
| `invoice_link_for_send` | server | server | server | server | — | The dispatcher only, as it sends an invoice’s email: keeps the hash of the new link’s secret and revokes the invoice’s earlier links, only for an approved invoice whose message row is the one being sent. |
| `invoice_page` | server | server | server | server | — | The server, for POST /api/student invoice_page: what a parent’s link shows, by the hash of its secret, with the student’s first name only. Null for a link revoked or past its expiry, a draft or void invoice, or an archived student. |
| `student_hours_left` | server | server | server | server | — | The server, for GET /api/student: a student’s minutes left and whether they are this month’s, only while the firm has “Students see hours left” on and the student has an active package or retainer. Nothing else about money. |
| `billing_ensure_` | database | database | database | database | — | Makes a firm’s billing settings and default services when missing (inside the billing functions). |
| `billing_today_` | database | database | database | database | — | The firm’s own day, in its time zone (inside the billing functions). |
| `billing_amounts_` | database | database | database | database | — | Whether the caller may read money in a firm (inside the billing functions). |
| `billing_money_` | database | database | database | database | — | Formats cents as on an invoice line (inside draft_invoice). |
| `billing_hours_` | database | database | database | database | — | Formats minutes as hours on an invoice line (inside draft_invoice). |
| `billing_short_day_` | database | database | database | database | — | Formats a day as on an invoice line (inside draft_invoice). |
| `billing_rate_for_` | database | database | database | database | — | The rate an entry would be confirmed at (inside the billing functions). |
| `billing_line_rate_` | database | database | database | database | — | The rate an invoice line bills an entry at (inside draft_invoice). |
| `billing_freeze_rate_` | database | database | database | database | — | Freezes an entry’s rate when it is confirmed (inside the billing functions). |
| `billing_extra_minutes_` | database | database | database | database | — | An entry’s minutes past its plan (inside draft_invoice). |
| `billing_entry_json_` | database | database | database | database | — | One time entry in the contract’s shape (inside the billing functions). |
| `billing_invoice_status_` | database | database | database | database | — | What an invoice is shown as (inside the billing functions). |
| `billing_invoice_json_` | database | database | database | database | — | One invoice in the contract’s shape (inside the billing functions). |
| `billing_meeting_entry_` | database | database | database | database | — | Makes one meeting’s to_confirm entry (inside sync_meeting_entries and confirm_meeting_entry). |
| `billing_is_draft_` | database | database | database | database | — | Whether an invoice may still be changed as a draft (inside the invoice functions). |
| `meeting_counselor_written_` | database | database | database | database | — | Records who made a meeting (a trigger on meetings); never makes the save fail. |
| `meeting_entry_follows_delete_` | database | database | database | database | — | A deleted meeting’s to_confirm entry goes; a confirmed one is flagged (a trigger on meetings); never makes the delete fail. |
| `save_student_plan` | yes | — | — | — | — | Owner only. Saves a student’s plan and its terms in one transaction; a new plan becomes the only active one; a plan that replaces another, or changes kind, counts hours from today (kind_since); PT409 on a newer row. |
| `billing_template_payments_ok_` | about self | about self | about self | — | — | Checks a plan template’s payments are whole cents on a start or month-day (a check constraint, run as whoever writes); touches no row. |
| `billing_plan_payments_ok_` | about self | about self | about self | — | — | Checks a student plan’s payments are whole cents on real days (a check constraint, run as whoever writes, and save_student_plan); touches no row. |
| `add_essay_version_rich` | yes | yes | — | — | — | add_essay_version, with the editor’s document kept beside the clean text. The same rules. |
| `name_essay_version` | yes | yes | — | — | — | Names one version of an essay of the caller’s firm (“Sent to Ms. Alvarez”), or takes the name off. |
| `documents_keep_google_doc_columns_` | database | database | database | database | — | Trigger: which Google connection made an essay’s doc, its revision and when it was last read change only on the server. |
| `essay_row_of_essay_` | database | database | database | database | — | Trigger: a plan, a point, a review and a review item belong to an essay of the same student. |
| `essay_point_written_` | database | database | database | database | — | Trigger: a point names a story of the same student. |
| `essay_checked_version_` | database | database | database | database | — | Trigger: a plan or a point is checked against a version of the same essay. |
| `essay_moved_student_` | database | database | database | database | — | Trigger: an essay moved to another student takes its plan, points and reviews with it and loses its links. |
| `essay_review_of_same_essay_` | database | database | database | database | — | Trigger: a review’s card and items belong to the review’s own essay. |
| `essay_comments_keep_review_` | database | database | database | database | — | Trigger: only the server names the review a chat message is the card of; a signed-in person’s save keeps what was there. |
| `tasks_keep_essay_` | database | database | database | database | — | Trigger: which essay a task is the step of is set on the server; a signed-in person’s save keeps it. |
| `task_step_of_essay_` | database | database | database | database | — | Trigger: a task that is an essay’s next step names an essay of the same student. |
| `workspace_link_written_` | database | database | database | database | — | Trigger: both ends of a link are documents of the same student in the same firm. |
| `workspace_links_end_gone_` | database | database | database | database | — | Trigger: a link is removed when the essay or the story at either end is. |
| `ready_transcript` | server | server | server | server | — | Makes a transcript ready with its text and marks the meeting’s older ready transcript replaced, in one call. Called by the server after transcription. |
| `add_transcript_ai_units` | server | server | server | server | — | Adds 1 to 100 AI units to a transcript’s ai_units as the server takes them (condensing, drafting, what was agreed, Draft messages too), so a run that stops short or fails still counts them. Only ever adds. Called by the server only. |
| `save_transcript_drafts` | server | server | server | server | — | Finishes a drafting run in one transaction: the meeting’s drafts (ai naming the transcript in ai.auto) and recap, the transcript’s agreements and the meeting’s promises made from them, and draft_status ready. Refused if the transcript is no longer ready, and with PT409 if the meeting changed since the run read it. Called by the server only. |
| `set_recording_consent` | yes | yes | — | — | — | Records or takes back a family’s consent to recording, who agreed (one of the student’s own parents or guardians, or the student at 18 or over), and the opt-out, for a student of the caller’s firm. The caller is recorded as the member who took it. |
| `meeting_transcript_written_` | database | database | database | database | — | Checks a transcript’s meeting is the same student’s, and keeps its firm, student, meeting, source and maker unchanged (a trigger). |
| `transcript_ai_units_week` | yes | — | — | — | — | Settings’ “Recording and drafting” line: the AI units taken for the firm’s transcripts ready in the last 7 days, and how many meetings. An owner of the firm only; anyone else is refused with 42501. |
| `transcript_agreements_valid` | database | database | database | database | — | Checks the shape of a transcript’s “what was agreed” list (at most 40 items of who, name, what, due, decided, at_seconds, quote) for a check constraint. |
| `note_recording_removal_` | database | database | database | database | — | Notes a deleted transcript’s audio prefix for the server to remove (a trigger). |
| `students_keep_recording_consent_` | database | database | database | database | — | Keeps a student’s recording consent, who agreed and the opt-out as they are when a signed-in person saves the row; they change only through set_recording_consent (a trigger). |
| `meetings_keep_counselor_` | database | database | database | database | — | Keeps a meeting’s counselor (who scheduled it) as it is when a signed-in person saves the row, and refuses a save that names another member (a trigger). |
| `meetings_keep_server_drafts_` | database | database | database | database | — | Keeps a meeting’s drafts written by the server from a transcript (ai, recap, status) when a signed-in person saves a copy of the meeting that does not carry them (a trigger). |
| `claim_meeting` | yes | yes | — | — | — | Makes a meeting of the caller’s firm that has no counselor (made before meetings had one, or its counselor left) the caller’s own. A meeting already the caller’s answers as it is; one with another counselor is refused (PT409). A claim writes an Activity line naming who and the student. |
| `set_promise_status` | yes | yes | — | — | — | Marks a promise of the caller’s firm open, done or dropped (with an optional reason of at most 200 characters). Done is refused on a linked promise (its task is marked done instead); dropped unlinks it. A change of status writes an Activity line (who, the student, at most the promise’s first 60 characters, never the reason). |
| `link_promise` | yes | yes | — | — | — | Links a promise of the caller’s firm to a task of the same student: auto (a drafted task from the same moment, approved), confirmed (a suggestion accepted) or manual. A dropped promise is refused until reopened. A confirmed or manual link to a different task writes an Activity line; an automatic one does not. |
| `unlink_promise` | yes | yes | — | — | — | Takes a promise of the caller’s firm off its task; the promise stays open. Writes an Activity line when it was linked. |
| `meeting_promises_written_` | database | database | database | database | — | Keeps a promise’s firm, student, meeting, transcript and maker unchanged, checks its transcript is of the same meeting, keeps updated_at and done_at, and leaves a promise whose task was deleted open and unlinked (a trigger). |
| `meeting_promise_is_decision_` | database | database | database | database | — | Whether one agreement is a decision (its promise starts done) or a to-do (starts open); the same rule as isDecision in shared/meetingPromises.ts. |
| `meeting_promises_from_transcript_` | database | database | database | database | — | Makes a ready transcript’s promises from its agreements: replaces the meeting’s promises nobody touched, keeps the ones a counselor handled. Called by save_transcript_drafts and the migration’s backfill. |
| `meeting_transcripts_deleting_` | database | database | database | database | — | Deleting a transcript deletes only its untouched promises (never one whose status a counselor changed, or that they linked or unlinked by hand); the others stay with no transcript (a trigger). |
| `meeting_line_` | database | database | database | database | — | Writes the Activity line for a claimed meeting or a promise changed by hand, as the caller: who did it (their first name) and the student. Called by claim_meeting, set_promise_status, link_promise and unlink_promise. |
| `meeting_promise_quote_` | database | database | database | database | — | A promise’s words as an Activity line quotes them: at most the first 60 characters. |
| `document_folder_fits_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `document_is_others_mine` | about self | about self | about self | — | — | True only for another member’s file in My files, which nobody but its uploader may read. |
| `document_types_keep_system_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `document_types_new_not_system_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `documents_library_rules_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `file_link` | yes | yes | — | — | — | Files a Google Doc, Sheet or Slides file kept in Drive (no stored copy) of the caller’s firm into a folder of the firm, as file_document files a stored one. |
| `firm_members_take_mine_` | database | database | database | database | — | Called only inside the database (a trigger or another function). |
| `move_document` | yes | yes | — | — | — | Moves a document of the caller’s firm that has a student, or is in My files or Firm files, to another folder of the right kind. Never one the caller cannot read; a stored file not yet filed is refused (“File it first.”). |
| `set_document_library` | yes | yes | — | — | — | Moves the caller’s own file between My files and Firm files. Back to My files only while no other member has opened it. |

## Tables

Each cell is select / insert / update / delete.

| Table | Owner | Counselor | Student sign-in | Student link | Not signed in | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `activity` | firm / as self / — / — | firm / as self / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A member adds a line only as themselves (actor counselor, actor_user = the caller, no kind). A line is never changed or deleted once written: a batch that sends a line back unchanged is accepted and changes nothing. Lines for sensitive operations are written by the database, from who is signed in. Deleting a student or the firm still takes its lines with it. |
| `agent_messages` | own / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A conversation with the assistant is the counselor’s own; the server writes the rows. |
| `agent_proposals` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Drafts the assistant proposed wait in the Inbox for any member; deciding goes through decide_agent_proposal. The five essay kinds (a plan note, a chat message, a next step, a story, a follow-up) wait in that essay’s Assistant tab instead. |
| `agent_threads` | own / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | As agent_messages. |
| `agent_usage` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The firm’s daily assistant budget; the server only. |
| `college_directory` | yes / — / — / — | yes / — / — / — | yes / — / — / — | — / — / — / — | — / — / — / — | Public reference data, the same for everyone signed in; written by a script with the service role. |
| `college_list_draft_items` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `college_list_drafts` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `college_programs` | yes / — / — / — | yes / — / — / — | yes / — / — / — | — / — / — / — | — / — / — / — | As college_directory. |
| `colleges` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `contact_consents` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | A record that a student or parent agreed to texts, kept for the firm. Members add and update (withdraw) a record; no one deletes one. Who recorded it comes from who is signed in. |
| `contact_stops` | firm / firm / — / firm | firm / firm / — / firm | — / — / — / — | — / — / — / — | — / — / — / — | The firm’s list of numbers and addresses not to contact. Members add and remove entries; an entry is never edited. |
| `counselor_profiles` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | Visible to that member alone, not to the firm’s owner. |
| `counselor_touches` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | As counselor_profiles. Written through record_touches. |
| `document_events` | firm / as self / — / — | firm, open folders / as self / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A member reads the history of files they can open, and writes lines only as themselves. |
| `document_types` | firm / firm / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Folders: every member reads them, only an owner adds or changes one. None is deleted (archived instead). |
| `documents` | firm / firm / firm / firm | firm, open folders / firm / firm, open folders / firm, open folders | — / — / — / — | — / — / — / — | — / — / — / — | A counselor reads, changes and deletes every file of the firm except those filed in an owner-only folder. |
| `early_access_requests` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Early access requests from the landing page: the name, work email, practice name and number of counselors a visitor typed, when it came in, and when the notice went to the founders’ inbox. The server only: POST /api/student early_access inserts a row and marks it emailed with the service role. No browser role has a policy or a privilege on it, so nobody signed in or out reads, writes or learns that a row exists. Deleted by hand, on request (migration 20261215000030). |
| `firm_members` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Written only by the membership functions (invite, accept, set_member_role, remove_member, leave_firm, rename_self). |
| `firms` | firm / — / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Only an owner renames the firm or changes its settings. |
| `google_connections` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only; tokens never reach the browser. |
| `zoom_connections` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only, one row per member. The refresh token is encrypted. No Zoom address is stored. |
| `inbound_messages` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Replies to Gmail; the server writes them, mark_reply_seen marks them. A reply is read only by someone who may read the email it answers, so a reply to an invoice or a billing note follows the outbox’s rule (a restrictive policy, 20261215000024). |
| `invitations` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Members read their firm’s invitations without the secret’s hash; made and revoked through the invitation functions. |
| `meetings` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `message_drafts` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `observations` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | As counselor_profiles. |
| `outbox` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Written only through queue_message and cancel_message, and by the dispatcher. An invoice or a billing note is read only by an owner, or by a counselor while the firm shows prices (a restrictive policy, 20261215000024). |
| `parents` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `personal_notes` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `phone_devices` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_job_events` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_send_jobs` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_setup_codes` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `rate_limits` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `reminder_edits` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. A reworded billing note (a key starting “billing:”) only an owner reads, adds, changes or removes (a restrictive policy, 20261215000024). |
| `reminder_rules` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Any member edits a rule, but only an owner may store it as automatic (a trigger refuses anyone else). |
| `reminder_skips` | firm / firm / — / firm | firm / firm / — / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm, except a skipped billing note (a key starting “billing:”), which only an owner reads, adds or removes (a restrictive policy, 20261215000024). |
| `reports` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `stored_files_to_remove` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. A deleted file’s stored path, noted by the database so the server can remove the file later; no member reads or writes it. |
| `student_account_consents` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Insert-only record, written by invite_student. |
| `student_accounts` | firm / — / — / — | firm / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | Members read their firm’s student sign-ins; a student reads only their own row. Written by the server. |
| `student_drive_folders` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Members read the linked folders; the server writes them. |
| `student_links` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Members make and revoke links. A revoked link stays revoked, and expiry only moves later when the secret is replaced (a trigger). A link is turned off with Revoke and never deleted by a member; deleting the student removes their links. |
| `students` | firm / firm / firm / firm | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Only an owner deletes a student; a counselor archives. |
| `tasks` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `templates` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. Four kinds, the same rights for each: task plan, message, handout and essay (an essay template holds a prompt kind, prompt, limit and plan page starter, never essay text; 20261215000028). The assistant lists and proposes only the first three. |
| `weekly_texts` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `ai_usage` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. How many AI requests a firm and each member made today, kept so one daily allowance holds across server instances. |
| `essay_versions` | firm / firm / — / — | firm, open folders / firm, open folders / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Every saved text of an essay. Never changed; goes only with its essay, student or firm. A member’s version is always in their own name, typed or imported; a student’s comes through the server. Read and written as the essay itself may be read: not an essay that only the owner may open (migration 20261215000020). |
| `essay_comments` | firm / firm / — / — | firm, open folders / firm, open folders / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Remarks on a stretch of one essay version. A member’s comment is always a counselor comment in their own name. Only resolved_at changes, through set_essay_comment_resolved. Nothing writes an AI comment any more (the essay AI tab was removed); the ones already there are still shown to members. A review’s card is written by the server (server/essays/reviews.ts). Read and written as the essay itself may be read (migration 20261215000020). |
| `student_messages` | firm / firm / — / — | firm / firm / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The conversation between a student and the firm inside Platinum. A member writes only as a counselor, in their own name. Read marks only through mark_student_messages_read (members) and the server (the student). A reply from an approved card names it (proposal_id, unique), so approving again never posts twice. |
| `essay_views` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Who has looked at an essay and the version they saw last, for the essay thread's “seen” lines. A member's own row only through mark_essay_seen; a student's only by the server (POST /api/student essay_seen). Read as the essay itself may be read. |
| `billing_settings` | firm / — / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A firm’s billing settings, one row made by billing_ensure_(). Every member reads them except the invoice counter and the pay text (column grants; those only through the functions). An owner changes them; never the counter, which only approve_invoice() moves (migration 20261215000024). |
| `billing_services` | firm / firm / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | What time is logged as. Every member reads them, an owner adds and changes one. None is deleted (archived instead), since entries name them (migration 20261215000024). |
| `time_entries` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Minutes spent on a student, never a rate. Every member reads them; written only through sync_meeting_entries, confirm_time_entries, confirm_meeting_entry, skip_time_entry, log_time, edit_time_entry and the invoice functions (migration 20261215000024). |
| `student_plans` | firm / firm / firm / firm | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student’s plan (kind, name, minutes, payer, and kind_since: the day it took its kind, from which alone it counts hours), with no money in it. Every member reads it; an owner writes it. One active plan per student (migration 20261215000024). |
| `billing_rates` | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Hourly rates by counselor or by service. Owners only; a counselor sees them only through billing_overview while the firm shows prices (migration 20261215000024). |
| `time_entry_amounts` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The rate an entry was confirmed at. Owners read it; written only by the confirm, log and edit functions (migration 20261215000024). |
| `plan_templates` | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The plans a firm sells, with prices. Owners only; archived, never deleted (migration 20261215000024). |
| `student_plan_terms` | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student plan’s price, rate and payment dates. Owners only (migration 20261215000024). |
| `invoices` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Owners read them; written only through draft_invoice, save_invoice_draft, delete_invoice_draft, approve_invoice and void_invoice (migration 20261215000024). |
| `invoice_lines` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | An invoice’s lines; at most one per time entry. Owners read them; written only through the invoice functions (migration 20261215000024). |
| `payments` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Payments on an invoice. Owners read them; written only through record_payment (migration 20261215000024). |
| `invoice_links` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The SHA-256 of the secret in a parent’s invoice link. No member reads it: written by invoice_link_for_send when the dispatcher sends the invoice’s email, revoked by approve_invoice, revoke_invoice_link and void_invoice, read only by the server through invoice_page. A link expires 90 days after the send (migration 20261215000024). |
| `meeting_counselors` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Who made each meeting, written by a trigger on meetings; read only inside the billing functions (migration 20261215000024). |
| `student_stories` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student’s stories: raw material for essays. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A student is handed only the stories marked for them to see, and always the ones they wrote. |
| `essay_plans` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One per essay: the plan page a person wrote, and the summary and goal the assistant built from it. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A member cannot set the built fields by hand. A student is handed the page, summary and goal of their own shared essays. Read as the essay itself may be read. |
| `essay_points` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The points of a plan tracked against the draft, and who made and marked each. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A counselor’s line and a counselor’s mark are never changed by a build or a scan. Read as the essay itself may be read. |
| `saved_comments` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | A counselor’s own saved comments for essays. A member reads and writes only their own. |
| `workspace_links` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A link between two of one student’s documents: an essay uses a story, an essay was started from another, or a person linked them. A trigger keeps both ends in the same student and firm. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. |
| `essay_reviews` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One review a counselor sent: who, the line, when. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. Read as the essay itself may be read. |
| `essay_review_items` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A comment or a suggested edit: held in Platinum until its review is sent, then Google’s own in the doc. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A student is handed only items that were sent, never a held one. Read as the essay itself may be read. |
| `meeting_transcripts` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One standard transcript of a meeting (recorder, uploaded file, Zoom or Meet recording, or pasted notes). Members of the firm read it; every write is the server’s, after it checks the caller’s firm, consent and who made the row. One ready transcript per meeting. A student reads nothing here. Since part 2 it also holds the drafting state (draft_status, drafted_at, draft_error), notes condensed from a long transcript, and “what was agreed” (agreements): written only by the server, read by members of the firm only, never by a student or a family. ai_units (AI units taken for the transcript) is added to by the server only and read by no member: members’ select is a column grant that leaves it out; an owner reads the week’s sum through transcript_ai_units_week. |
| `meeting_promises` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One tracked promise from “what was agreed” in a meeting: who, what, by when, open, done or dropped (with a reason), and the task of the same student that carries it out (linked automatically, on a suggestion, or by hand). Overdue is computed, not stored, and a linked promise is shown by its task’s state. Members of the firm read it; a member changes it only through set_promise_status, link_promise and unlink_promise, and the database makes and replaces promises from a transcript’s agreements inside save_transcript_drafts. Counselors’ records: a student, the student link and a family read nothing here. Goes with its firm, student, meeting or transcript; a deleted task leaves the promise open and unlinked. |
| `daily_briefs` | own / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The morning summary at the top of Today: one row a member a day, the few lines the assistant wrote for that member and where each links to, the model, how many writes the day took (at most 3) and its state. Never the facts it was written from. Visible to that member alone, not to the firm’s owner. Only the server writes, changes and removes rows. Counselor-only: a student, the student link and a family read nothing here. Goes with its member and its firm; rows more than 14 days old are removed by the server. Not in the data export (made from exported records, can be written again). |
| `recordings_to_remove` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. The audio prefix of a deleted transcript, noted by the database so the server can remove the audio later; no member reads or writes it. |
