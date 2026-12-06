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
| `GET /api/agent` | yes | yes | — | — | — | The caller’s own conversation only. |
| `GET /api/agent progress` | yes | yes | — | — | — | The caller’s own request only. |
| `POST /api/agent` | yes | yes | — | — | — | Proposes only; nothing is written to a record or sent. |
| `GET /api/ai` | yes | yes | — | — | — | Whether AI drafting is on. |
| `POST /api/ai` | yes | yes | — | — | — | Drafts for the caller’s firm. The essay features read the essay as the caller, save AI comments in the caller’s name (essayGuide) and delete one AI comment of the caller’s, or any as an owner (essayDismiss). |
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
| `POST /api/student files_list` | — | — | yes | yes | — | The student’s own uploads and files a counselor shared, by folder. Never a file in a restricted or owner-only folder, never one still uploading. |
| `POST /api/student file_open` | — | — | yes | yes | — | A 60-second signed link to one file from that list; recorded as the student’s. |
| `POST /api/student messages_list` | — | — | yes | yes | — | The student’s conversation with the firm inside Platinum, counselors by name. |
| `POST /api/student message_send` | — | — | yes | yes | — | A plain-text message to the firm, 1 to 4,000 characters, 20 an hour and 100 a day. Nothing leaves Platinum. Activity says who, never what. |
| `POST /api/student messages_read` | — | — | yes | yes | — | Marks the counselors’ messages to this student as read by the student. |
| `POST /api/student invoice_page` | yes | yes | yes | yes | yes | No sign-in, and no student token or sign-in read: the secret of a parent’s invoice link, in the body. Answers one invoice of one family, cut to ParentInvoicePage; a malformed secret, an unknown, revoked or expired link and a draft or void invoice are the same 404, each counted as a miss. Its limits and misses are its own, apart from a student link’s. Decided by `functions.invoice_page`. |
| `POST /api/zoom status` | yes | yes | — | — | — | The caller’s own Zoom connection. Refused entirely while ZOOM_LINKS is not on. |
| `POST /api/zoom connect` | yes | yes | — | — | — | Starts Zoom’s consent screen for the caller. Asks only for the three meeting scopes. |
| `POST /api/zoom meeting_put` | yes | yes | — | — | — | Creates or updates the caller's own Zoom meeting for one of their meetings. Refused while ZOOM_LINKS is not on. The join link is the only Zoom URL returned. |
| `POST /api/zoom meeting_remove` | yes | yes | — | — | — | Deletes a Zoom meeting Platinum made (video_provider zoom and a matching id). Asks Zoom to email nobody. Refused while ZOOM_LINKS is not on. |
| `POST /api/zoom disconnect` | yes | yes | — | — | — | Revokes the caller’s grant at Zoom, then deletes the row. |
| `GET /api/zoom` | yes | yes | yes | yes | yes | Zoom’s return from the consent screen: only a signed state made for that person and firm, with its cookie, is accepted. Membership is checked again before the code is exchanged. |
| `POST /api/translate` | yes | yes | — | — | — | Translates a pending assistant draft of the firm. |

## Database functions

| Function | Owner | Counselor | Student sign-in | Student link | Not signed in | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `add_draft_to_college_list` | yes | yes | — | — | — | Adds a draft list’s colleges to its student, in the caller’s firm. |
| `apply_changes` | yes | yes | — | — | — | The browser’s writes, as the caller; clearing the caseload, deleting a student and firm settings are the owner’s. |
| `cancel_message` | yes | yes | — | — | — | Undo inside the 10 seconds, for any queued message of the firm. A message of kind invoice or billing_note is undone only by an owner of its firm, and writes no Activity line (20261215000022). |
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
| `queue_message` | yes | yes | — | — | — | Approving a message: any member, for the firm’s student. Marked automatic only for an owner (a trigger). A meeting notice names a meeting of the same firm and student (p_meeting_id); no other kind names one. An invoice or a billing note only from an owner, to a parent, and only approved (never automatic); an invoice only from inside approve_invoice, with the {{invoice_link}} placeholder. A dedupe key starting “billing:” only on a billing note. An invoice or a billing note writes no Activity line, since every member reads Activity (20261215000022). |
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

## Tables

Each cell is select / insert / update / delete.

| Table | Owner | Counselor | Student sign-in | Student link | Not signed in | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `activity` | firm / as self / — / — | firm / as self / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A member adds a line only as themselves (actor counselor, actor_user = the caller, no kind). A line is never changed or deleted once written: a batch that sends a line back unchanged is accepted and changes nothing. Lines for sensitive operations are written by the database, from who is signed in. Deleting a student or the firm still takes its lines with it. |
| `agent_messages` | own / — / — / — | own / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A conversation with the assistant is the counselor’s own; the server writes the rows. |
| `agent_proposals` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Drafts the assistant proposed wait in the Inbox for any member; deciding goes through decide_agent_proposal. |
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
| `inbound_messages` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Replies to Gmail; the server writes them, mark_reply_seen marks them. A reply is read only by someone who may read the email it answers, so a reply to an invoice or a billing note follows the outbox’s rule (a restrictive policy, 20261215000022). |
| `invitations` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Members read their firm’s invitations without the secret’s hash; made and revoked through the invitation functions. |
| `meetings` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `message_drafts` | firm / firm / firm / — | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `observations` | own / own / own / own | own / own / own / own | — / — / — / — | — / — / — / — | — / — / — / — | As counselor_profiles. |
| `outbox` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Written only through queue_message and cancel_message, and by the dispatcher. An invoice or a billing note is read only by an owner, or by a counselor while the firm shows prices (a restrictive policy, 20261215000022). |
| `parents` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `personal_notes` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. |
| `phone_devices` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_job_events` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_send_jobs` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `phone_setup_codes` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `rate_limits` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The server only. |
| `reminder_edits` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm. A reworded billing note (a key starting “billing:”) only an owner reads, adds, changes or removes (a restrictive policy, 20261215000022). |
| `reminder_rules` | firm / firm / firm / firm | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | Any member edits a rule, but only an owner may store it as automatic (a trigger refuses anyone else). |
| `reminder_skips` | firm / firm / — / firm | firm / firm / — / firm | — / — / — / — | — / — / — / — | — / — / — / — | Firm data: any member of the firm, except a skipped billing note (a key starting “billing:”), which only an owner reads, adds or removes (a restrictive policy, 20261215000022). |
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
| `essay_comments` | firm / firm / — / — | firm, open folders / firm, open folders / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Remarks on a stretch of one essay version. A member’s comment is always a counselor comment in their own name. Only resolved_at changes, through set_essay_comment_resolved. AI comments are written by the server (POST /api/ai essayGuide) in the asking counselor’s name; only an AI comment is ever deleted, by the server (essayDismiss), for that counselor or an owner. Read and written as the essay itself may be read (migration 20261215000020). |
| `student_messages` | firm / firm / — / — | firm / firm / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The conversation between a student and the firm inside Platinum. A member writes only as a counselor, in their own name. Read marks only through mark_student_messages_read (members) and the server (the student). A reply from an approved card names it (proposal_id, unique), so approving again never posts twice. |
| `essay_views` | firm / — / — / — | firm, open folders / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Who has looked at an essay and the version they saw last, for the essay thread's “seen” lines. A member's own row only through mark_essay_seen; a student's only by the server (POST /api/student essay_seen). Read as the essay itself may be read. |
| `billing_settings` | firm / — / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A firm’s billing settings, one row made by billing_ensure_(). Every member reads them except the invoice counter and the pay text (column grants; those only through the functions). An owner changes them; never the counter, which only approve_invoice() moves (migration 20261215000022). |
| `billing_services` | firm / firm / firm / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | What time is logged as. Every member reads them, an owner adds and changes one. None is deleted (archived instead), since entries name them (migration 20261215000022). |
| `time_entries` | firm / — / — / — | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Minutes spent on a student, never a rate. Every member reads them; written only through sync_meeting_entries, confirm_time_entries, confirm_meeting_entry, skip_time_entry, log_time, edit_time_entry and the invoice functions (migration 20261215000022). |
| `student_plans` | firm / firm / firm / firm | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student’s plan (kind, name, minutes, payer, and kind_since: the day it took its kind, from which alone it counts hours), with no money in it. Every member reads it; an owner writes it. One active plan per student (migration 20261215000022). |
| `billing_rates` | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Hourly rates by counselor or by service. Owners only; a counselor sees them only through billing_overview while the firm shows prices (migration 20261215000022). |
| `time_entry_amounts` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The rate an entry was confirmed at. Owners read it; written only by the confirm, log and edit functions (migration 20261215000022). |
| `plan_templates` | firm / firm / firm / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The plans a firm sells, with prices. Owners only; archived, never deleted (migration 20261215000022). |
| `student_plan_terms` | firm / firm / firm / firm | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | A student plan’s price, rate and payment dates. Owners only (migration 20261215000022). |
| `invoices` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Owners read them; written only through draft_invoice, save_invoice_draft, delete_invoice_draft, approve_invoice and void_invoice (migration 20261215000022). |
| `invoice_lines` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | An invoice’s lines; at most one per time entry. Owners read them; written only through the invoice functions (migration 20261215000022). |
| `payments` | firm / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Payments on an invoice. Owners read them; written only through record_payment (migration 20261215000022). |
| `invoice_links` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | The SHA-256 of the secret in a parent’s invoice link. No member reads it: written by invoice_link_for_send when the dispatcher sends the invoice’s email, revoked by approve_invoice, revoke_invoice_link and void_invoice, read only by the server through invoice_page. A link expires 90 days after the send (migration 20261215000022). |
| `meeting_counselors` | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | — / — / — / — | Who made each meeting, written by a trigger on meetings; read only inside the billing functions (migration 20261215000022). |
