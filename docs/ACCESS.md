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
| `GET /api/agent` | yes | yes | — | — | — | The caller’s own conversation only. |
| `GET /api/agent progress` | yes | yes | — | — | — | The caller’s own request only. |
| `POST /api/agent` | yes | yes | — | — | — | Proposes only; nothing is written to a record or sent. With mode `essay` and an essay id (the essay page’s Assistant tab) the essay must be one the caller can read and the thread’s student’s; that mode offers the essay tools and the five essay proposals, never a tool that writes essay text, a comment, an edit, the plan or a doc. Its transcript tools (search_transcripts, get_transcript_excerpt, list_meeting_agreements) read meeting_transcripts with the caller’s own client inside the caller’s firm, locked to the thread’s student; at most 20 passages of 300 characters, an excerpt of 2 minutes and 3,000 characters; the text is wrapped as data. A message draft that repeats 12 or more words in a row from the student’s transcripts is refused. |
| `GET /api/ai` | yes | yes | — | — | — | Whether AI drafting is on. |
| `POST /api/ai` | yes | yes | — | — | — | Drafts for the caller’s firm. The plan page’s two essay features (planIdeas, planMissing) read the essay, the kept stories and the plan page as the caller and save nothing. Automatic drafting from a ready transcript (transcriptDraftRun, transcriptDraftRetry, transcriptDraftFamily; any member of the transcript’s firm, only while RECORDING is on, 25 a person per 5 minutes): the server reads the transcript of the caller’s firm with the service role and the student’s record and essays as the caller, takes the firm’s AI allowance in the meeting counselor’s share, and writes pending drafts through save_transcript_drafts; nothing is sent. The same run lists “what was agreed” (a second allowance unit; an agreement whose quote is not in the transcript is dropped), saved on the transcript in the same transaction, for members of the firm only. transcriptDraftRetry with force: true (“Draft again from the transcript”, a meeting drafted from the counselor’s notes, a ready transcript not already queued or drafting) runs in the same request: every draft already on the meeting stays and only the transcript’s drafts are added (no task of a title already there); a run that stops short puts the row back as it was. |
| `POST /api/colleges search` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges get` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges band` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/colleges draft` | yes | yes | — | — | — | College directory and lists, for the caller’s firm. |
| `POST /api/dispatch` | yes | yes | — | — | — | Sends the firm’s due, approved messages through the allowlist. |
| `POST /api/documents start` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents finish` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents suggest` | yes | yes | — | — | — | Files the caller may open, in their firm. |
| `POST /api/documents file` | yes | yes | — | — | — | Files the caller may open, in their firm. |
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
| `POST /api/google calendar_off` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google replies_off` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
| `POST /api/google replies_check` | yes | yes | — | — | — | The caller’s own Google connection, and their firm’s folders. |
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
| `GET /api/student` | — | — | yes | yes | — | A student link or a student’s own sign-in; their own page only, with counts for Home (essays with new comments, unread messages, files requested). |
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
| `cancel_message` | yes | yes | — | — | — | Undo inside the 10 seconds, for any queued message of the firm. |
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
| `queue_message` | yes | yes | — | — | — | Approving a message: any member, for the firm’s student. Marked automatic only for an owner (a trigger). A meeting notice names a meeting of the same firm and student (p_meeting_id); no other kind names one. |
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
| `save_transcript_drafts` | server | server | server | server | — | Finishes a drafting run in one transaction: the meeting’s drafts (ai naming the transcript in ai.auto) and recap, the transcript’s agreements, and draft_status ready. Refused if the transcript is no longer ready, and with PT409 if the meeting changed since the run read it. Called by the server only. |
| `set_recording_consent` | yes | yes | — | — | — | Records or takes back a family’s consent to recording, who agreed (one of the student’s own parents or guardians, or the student at 18 or over), and the opt-out, for a student of the caller’s firm. The caller is recorded as the member who took it. |
| `meeting_transcript_written_` | database | database | database | database | — | Checks a transcript’s meeting is the same student’s, and keeps its firm, student, meeting, source and maker unchanged (a trigger). |
| `transcript_ai_units_week` | yes | — | — | — | — | Settings’ “Recording and drafting” line: the AI units taken for the firm’s transcripts ready in the last 7 days, and how many meetings. An owner of the firm only; anyone else is refused with 42501. |
| `transcript_agreements_valid` | database | database | database | database | — | Checks the shape of a transcript’s “what was agreed” list (at most 40 items of who, name, what, due, decided, at_seconds, quote) for a check constraint. |
| `note_recording_removal_` | database | database | database | database | — | Notes a deleted transcript’s audio prefix for the server to remove (a trigger). |
| `students_keep_recording_consent_` | database | database | database | database | — | Keeps a student’s recording consent, who agreed and the opt-out as they are when a signed-in person saves the row; they change only through set_recording_consent (a trigger). |
| `meetings_keep_counselor_` | database | database | database | database | — | Keeps a meeting’s counselor (who scheduled it) as it is when a signed-in person saves the row, and refuses a save that names another member (a trigger). |
| `meetings_keep_server_drafts_` | database | database | database | database | — | Keeps a meeting’s drafts written by the server from a transcript (ai, recap, status) when a signed-in person saves a copy of the meeting that does not carry them (a trigger). |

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
| `firm_members` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Written only by the membership functions (invite, accept, set_member_role, remove_member, leave_firm, rename_self). |
| `firms` | firm / — / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Only an owner renames the firm or changes its settings. |
| `google_connections` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only; tokens never reach the browser. |
| `zoom_connections` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only, one row per member. The refresh token is encrypted. No Zoom address is stored. |
| `inbound_messages` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Replies to Gmail; the server writes them, mark_reply_seen marks them. |
| `invitations` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Members read their firm’s invitations without the secret’s hash; made and revoked through the invitation functions. |
| `meetings` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `message_drafts` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `observations` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | As counselor_profiles. |
| `outbox` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Written only through queue_message and cancel_message, and by the dispatcher. |
| `parents` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `personal_notes` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `phone_devices` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_job_events` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_send_jobs` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_setup_codes` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `rate_limits` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `reminder_edits` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `reminder_rules` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Any member edits a rule, but only an owner may store it as automatic (a trigger refuses anyone else). |
| `reminder_skips` | firm / firm / — / firm | firm / firm / — / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `reports` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `stored_files_to_remove` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. A deleted file’s stored path, noted by the database so the server can remove the file later; no member reads or writes it. |
| `student_account_consents` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Insert-only record, written by invite_student. |
| `student_accounts` | firm / — / — / — | firm / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | Members read their firm’s student sign-ins; a student reads only their own row. Written by the server. |
| `student_drive_folders` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Members read the linked folders; the server writes them. |
| `student_links` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Members make and revoke links. A revoked link stays revoked, and expiry only moves later when the secret is replaced (a trigger). A link is turned off with Revoke and never deleted by a member; deleting the student removes their links. |
| `students` | firm / firm / firm / firm | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Only an owner deletes a student; a counselor archives. |
| `tasks` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `templates` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `weekly_texts` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `ai_usage` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. How many AI requests a firm and each member made today, kept so one daily allowance holds across server instances. |
| `essay_versions` | firm / firm / — / — | firm, open folders / firm, open folders / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Every saved text of an essay. Never changed; goes only with its essay, student or firm. A member’s version is always in their own name, typed or imported; a student’s comes through the server. Read and written as the essay itself may be read: not an essay that only the owner may open (migration 20261215000020). |
| `essay_comments` | firm / firm / — / — | firm, open folders / firm, open folders / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Remarks on a stretch of one essay version. A member’s comment is always a counselor comment in their own name. Only resolved_at changes, through set_essay_comment_resolved. Nothing writes an AI comment any more (the essay AI tab was removed); the ones already there are still shown to members. A review’s card is written by the server (server/essays/reviews.ts). Read and written as the essay itself may be read (migration 20261215000020). |
| `student_messages` | firm / firm / — / — | firm / firm / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The conversation between a student and the firm inside Platinum. A member writes only as a counselor, in their own name. Read marks only through mark_student_messages_read (members) and the server (the student). A reply from an approved card names it (proposal_id, unique), so approving again never posts twice. |
| `essay_views` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Who has looked at an essay and the version they saw last, for the essay thread's “seen” lines. A member's own row only through mark_essay_seen; a student's only by the server (POST /api/student essay_seen). Read as the essay itself may be read. |
| `student_stories` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student’s stories: raw material for essays. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A student is handed only the stories marked for them to see, and always the ones they wrote. |
| `essay_plans` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One per essay: the plan page a person wrote, and the summary and goal the assistant built from it. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A member cannot set the built fields by hand. A student is handed the page, summary and goal of their own shared essays. Read as the essay itself may be read. |
| `essay_points` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The points of a plan tracked against the draft, and who made and marked each. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A counselor’s line and a counselor’s mark are never changed by a build or a scan. Read as the essay itself may be read. |
| `saved_comments` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | A counselor’s own saved comments for essays. A member reads and writes only their own. |
| `workspace_links` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A link between two of one student’s documents: an essay uses a story, an essay was started from another, or a person linked them. A trigger keeps both ends in the same student and firm. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. |
| `essay_reviews` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One review a counselor sent: who, the line, when. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. Read as the essay itself may be read. |
| `essay_review_items` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A comment or a suggested edit: held in Platinum until its review is sent, then Google’s own in the doc. Written by the server only (POST /api/documents and POST /api/student), which checks who is asking. A student is handed only items that were sent, never a held one. Read as the essay itself may be read. |
| `meeting_transcripts` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | One standard transcript of a meeting (recorder, uploaded file, Zoom or Meet recording, or pasted notes). Members of the firm read it; every write is the server’s, after it checks the caller’s firm, consent and who made the row. One ready transcript per meeting. A student reads nothing here. Since part 2 it also holds the drafting state (draft_status, drafted_at, draft_error), notes condensed from a long transcript, and “what was agreed” (agreements): written only by the server, read by members of the firm only, never by a student or a family. ai_units (AI units taken for the transcript) is added to by the server only and read by no member: members’ select is a column grant that leaves it out; an owner reads the week’s sum through transcript_ai_units_week. |
| `recordings_to_remove` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. The audio prefix of a deleted transcript, noted by the database so the server can remove the audio later; no member reads or writes it. |
