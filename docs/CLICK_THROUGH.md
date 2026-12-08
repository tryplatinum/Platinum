# Click-through

A founder's script for the live site, 25 minutes at most. Each step says what should be on screen afterwards. Where a step fails, write down the step number and what you saw instead.

Steps marked **(live)** show something only the live site can: a real email, the real model, a real Google account. Everything else can also be tried in the preview with nothing set up (`npx vite`, then `/preview.html?path=/app/today&empty=1`).

## Before you start

On the deployment, check these are set (names only here; the values live in Vercel):

- `SEND_ALLOWLIST` holds **your own** email address, and your own phone number if you will test a text. Nothing can be sent to an address that is not on it.
- `ANTHROPIC_API_KEY`, so a meeting's drafts and the assistant are written by the model.
- How email leaves: `TRANSPORT_EMAIL=gmail` sends an approved email from the Gmail of the counselor who approved it (step 5 connects it). With no transport set, the default one only logs, and a message reaches "Sent" in Messages without leaving when `ALLOW_LOG_TRANSPORT=true`.
- `VITE_CONTACT_EMAIL`, if "Report a problem" should show (step 23).
- The `20261215` migrations are pushed (`docs/DEPLOY.md`), if you will run "After tonight's changes" below. Without them the app still works, as the steps say. The essay sections need `20261215000019`, `20261215000020` and `20261215000023`.
- `ESSAY_DOCS=on`, if essays should be Google Docs in the counselor's Drive ("The essay workspace", steps 92 to 110). Anything else keeps essays in Platinum.

Use an email address you can read that has **no firm yet**, a laptop, and a second browser window in private mode (steps 19 and 20). Download nothing beforehand: step 6 gets the example sheet from the app.

To run this against a local test project instead, follow `docs/TEST_PROJECT.md` first; the steps are the same.

## Start

1. **Sign up. (live)** Open `/signup`. Under the Create firm button are two lines: one linking the Terms and the Privacy policy, one saying this is a free early version. Open both links; each opens signed out. Fill in Your name, Work email, Password (8 or more characters) and Firm name. Press Create firm.
   *Afterwards:* "Confirm your email". Open the link from the email in the same browser, sign in, and you are on Today.
2. **Read the empty Today.**
   *Afterwards:* your first name in the greeting and "Getting started", with rows: Add your first student (with "or import a spreadsheet"), Add a parent to them, Connect Google (optional), Log a meeting with your notes, Approve your first draft. The last row has a second line: "Nothing from a meeting is sent until you approve it." None is ticked, except Google if you connected it before. `Add parent` and `Log meeting` cannot be pressed yet, and each says "Add a student first." under its row. The count ("0 of 5") and the Google row appear a moment after the rest, once Google's state is known. Under the list: "Or look around with invented students" (do not press it). The Connect Google row is absent when the server has no Google.
3. **Add a student by hand.** On row 1 press Add student. First name, last name, a graduation year that makes them a junior or senior. Leave Student email and Student phone empty. Press Add student.
   *Afterwards:* a toast, "(first name) was added.", and the student's page on the Overview, with the tabs Overview, Meetings, Documents, Essays, Parent reports, Profile.
4. **Add one parent.** Open Today again: row 1 is ticked. On row 2 press Add parent. (The same form opens from the student's page: Overview, Family, Add parent.) Name, Relationship, Reads English, **your own allowlisted address** as Email, Preferred channel Email. Press Add parent.
   *Afterwards:* under Family on the Overview, the parent with "main contact · English · Email" and the address. Row 2 on Today is ticked.
5. **Connect Google. (live, optional)** On row 3 press Settings, then connect your Google account and accept Google's screen.
   *Afterwards:* Settings, Google shows your account as connected and row 3 is ticked. If Settings lists no Google section, the server has Google off: skip this step.

## Bring in a caseload

6. **Import the example sheet.** Students → Import students (it is also in the New menu, and the link in row 1). Press "See an example sheet" to download `sample-caseload.csv`, then choose that file.
   *Afterwards:* "Match the columns": 22 columns, each with its first three values and the field it fills already chosen. Press Continue.
   *Afterwards:* "Review" with "12 to import", one row for each student, every cell editable. Empty a first name: the row is unticked, marked "Needs a look", and cannot be ticked. Type the name back and tick the row. Press Import 12 students.
   *Afterwards:* "12 students added." with `Undo import` and `See them`. Press See them: the roster shows those twelve. Inbox and Messages hold nothing new. Activity has one line: "… imported 12 students from a spreadsheet".
7. **Import it again.** Import the same file a second time.
   *Afterwards:* every row is marked "Already here" and unticked, and there is nothing to import. Leave the page (it asks first if you changed a cell).
   To try `Undo import`, press it straight after an import, before leaving the page: it asks, then deletes exactly those students. Only the firm's owner sees it.

## A meeting, and what it drafts

8. **Log a meeting with notes. (live for the model)** Open the student from step 3 and press Log a meeting. Under the notes box is "Nothing from a meeting is sent until you approve it." Type four or five lines of notes that name a task, a due date and a decision. Before saving, close the form with the X: it asks "Close without logging?". Press Close, then press Log a meeting again.
   *Afterwards:* the notes are back, with "Restored your unsaved notes." Press Draft follow-ups.
   *Afterwards:* "Reading the notes…", then the Meetings page with that meeting's review. There is no toast. The review says "0 of n approved"; Meeting notes is open, and so are Parent update and Recap, each with its whole text. Under the recap is "What (first name) is sent" with the one line the student gets; an untitled meeting is named by its date in it ("Meeting on Dec 5"). The one filled button reads "Approve all and send 2 messages". The sidebar's Inbox number goes up. Row 4 on Today is ticked.
   If the model cannot be reached the review says "The drafts could not be written." with "The meeting and your notes are saved." and `Try again`. Press it once.
   Also once, from Today: press Log meeting in the header (you have thirteen students by now). The form starts on "Choose a student", `Draft follow-ups` is off, and "Choose a student first." is beside it. Close it.
9. **One Approve, then Undo.** In the review press Approve all and send 2 messages.
   *Afterwards:* no second dialog. A small notification at the bottom left of the page: "2 messages, sending in 10s" with `Undo`. It does not sit over a button. Press Undo before the count ends.
   *Afterwards:* nothing is sent. The review is back with Parent update and Recap open and waiting, the button reads "Approve all and send 2 messages" again, and the Inbox lists both ("Parent update", "Recap for student"). The notes and tasks approved by the same press stay approved.
10. **Approve again and let it go. (live for the email)** Press Approve all and send 2 messages again and wait.
    *Afterwards:* "2 messages, sending in 10s", then "2 messages sent" with `View` for a few seconds. The review becomes the meeting's record ("Last meeting"). The parent update arrives at your own address, and its sentences have spaces between them. The Inbox no longer lists either. Open Today: the Getting started list shows once with every row ticked and "You are set up."; after that it is gone.
11. **See it in Messages and Activity.** Open Messages, then More → Activity.
    *Afterwards:* Messages opens on a conversation at laptop width, each row shows that person's own initials, and the parent's conversation shows the update once, labelled "Parent update · Email", as Sent. There is no second copy from step 9. Activity reads as sentences that name you once: "(you) logged the meeting …", "Drafts from … are ready for review.", "(you) approved a parent update to …", "(you) cancelled a parent update to …" (step 9), "(you) approved a parent update to …" again, and "Platinum sent a parent update to …", with the same four lines for the meeting recap.
12. **Reminders: drafts by default, one switch to send them. (live for the email)** Settings → Reminders. The switch "Send reminders automatically" is off, with "Reminders are drafted for you. Nothing is sent until you approve it." Each rule under it is an on/off with its days. Now open the student from step 3: Overview, Tasks → Add → Add task. A title, Owner the parent, Due tomorrow. Press Add task, then open Inbox.
    *Afterwards:* one draft, "Reminder", to the parent by Email, with Approve and send, Edit and Skip, and "From your reminder rules" under the text. Do not press any of them.
    Back in Settings → Reminders, press the switch. It asks: "Reminders will be sent without your approval. You can undo each one for 10 seconds, and turn this off at any time." Press Turn on. The line under the switch now begins "Reminders from the rules below are sent without asking". Nothing goes yet. Reload the page.
    *Afterwards:* "Sending in 10s" with `Undo`, then "Reminder sent to (parent) automatically", and the email arrives. Messages → Queue lists it under Reminders as "Sent automatically today". The Inbox no longer has the draft. Go back to Settings → Reminders and press the switch again: it turns off without asking. A counselor who is not the owner sees the switch but cannot press it: "Only the firm's owner can change this."

## Templates and scheduling

13. **Assign a task plan.** More → Templates → New template → Task plan. A name and two tasks, one due "after it is assigned". Press Make template. On the student's Overview, under Tasks, press Add → From a template, choose it, and press Add 2 tasks.
    *Afterwards:* the two tasks are on the student's list with the dates the window showed.
14. **Send a template message. (live for the email)** Templates → New template → Message, to the parent, with `{{student_first_name}}` in the English text. Press Make template. On Students tick the student from step 3, press Assign a template in the "1 selected" bar, and choose the message.
    *Afterwards:* a small notification, "1 draft in the Inbox", with `Review`. Press Review: the draft has the student's first name filled in. Approve and send it: "Sending in 10s" with `Undo`, then "Sent to (parent)", and it is in Messages as Sent.
15. **Schedule a meeting.** On Meetings choose the student in the list, then press Schedule in the header. About, a date next week, a time. Press Schedule.
    *Afterwards:* the meeting is on the Calendar tab and under "Next meeting" on the student's Overview. With Google connected, one event is on your calendar with no guests; if it could not be added, the meeting says "Not on your calendar yet." with Retry, and one press of Retry makes exactly one event.

## The assistant (live)

Open it with the Assistant button or Cmd/Ctrl+J. On a student's page it is that student's thread; anywhere else it is the general one.

16. **Start from an example.** From Today, open the assistant.
    *Afterwards:* three requests as buttons: "What do I have to review?", "Who is falling behind?", "Draft a reminder to a parent about the next task due". Press the first: it fills the box and sends nothing. Send it.
    *Afterwards:* a short answer that matches the Inbox, with chips under it naming the records it read. Nothing new in the Inbox.
17. **Ask it to draft.** On the student's page, ask "Draft a reminder to their parent about the task due soonest."
    *Afterwards:* one or two sentences ending "You can approve it below.", and a card with the message, the parent's name and the channel. Press Approve on the card.
    *Afterwards:* "Sending in 10s" with `Undo`, then "Sent to (parent)" and the message in Messages as Sent. The card in the chat says Approved once the 10 seconds are over. (Pressing Undo instead puts the card back to waiting.)
18. **Ask it to schedule.** Still on the student, ask "Schedule our next meeting for next week."
    *Afterwards:* a card with two or three times. Choose one and press Approve: exactly one new meeting on Meetings at that time.

## People

19. **Invite a counselor. (live)** Press your name at the bottom of the sidebar → Firm → Invite. A work email, Make invitation link, copy it. Paste the link into the private window, make a password with that address, give a name, and join.
    *Afterwards:* the private window is on Today. Its account menu has no Firm. In the owner's window, Firm → Team lists them as Counselor.
20. **Open the student link.** On the student's page press More → Student link → Create link → Copy link. Open it in the private window (sign out there first).
    *Afterwards:* the student's own page. The top line names your firm and you, above "Hi" and the student's first name. It shows their tasks, next meeting and the recap; a section with nothing in it says what will show there. The address bar shows `/s` with nothing after it. Nothing from your notes is on the page. Tick a task; back in the owner's window the task shows as done by the student after you switch away and back.

## Leaving, failing and cleaning up

21. **Download your data.** Settings → Data → Download my data.
    *Afterwards:* "Your data was downloaded." and a file `platinum-<firm name>-<date>.zip` holding `students.csv`, `parents.csv`, `tasks.csv`, `meetings.csv`, `colleges.csv` and `sent-messages.csv`. Open Students → Import students and choose `students.csv` from the zip: the columns match by themselves and every row is "Already here". Leave without importing.
22. **Save with the network off.** Turn Wi-Fi off. Students → Add student, fill in a first and last name, press Add student.
    *Afterwards:* the form stays open with what you typed and says "The student was not added. There is no connection right now. Check it and try again." Turn Wi-Fi on and press Add student again: the student is added.
23. **Settings and the account menu.**
    *Afterwards:* Settings lists Phone only when the server texts through a phone, and Google only when the server has Google; no section says anything is "not set up". Data has Download my data and Delete all data, and no Reset demo (that shows only on a firm of invented students). The account menu ends with Sign out, then Report a problem when `VITE_CONTACT_EMAIL` is set; pressing it opens an email with the page's address and the version in it.
24. **On a phone.** Open the site on a phone, or narrow the window under 640px.
    *Afterwards:* the bar at the bottom is Today, Inbox, Students, Meetings, More. New is a "+" beside the search icon at the top of every page. A header with several buttons shows its filled one and "More". A row of tabs that does not fit scrolls sideways and no word is cut. Notifications are one small line above the bottom bar, and above the row of buttons on a page that has one at the bottom.
25. **Clean up.** Open the student from step 22 → Profile → "Archive or delete" → Delete and their first name. Type the student's full name exactly as the box asks and press Delete student (only the firm's owner has this; a counselor can archive). Then, to leave an empty firm: Settings → Data → Delete all data, and type the word it asks for.
    *Afterwards:* the student is gone from Students with everything about them; after Delete all data, Today shows Getting started again with nothing ticked.

## After tonight's changes

About 30 minutes more, after the main path. These are the parts of the security and reliability work that only the live site can show. Keep the browser's console open (View → Developer → JavaScript Console) for the whole section.

26. **Sign in with the console open. (live)** Sign out, sign in, then open Today, Settings → Google, Documents (pick a file with the Drive Picker and open a stored PDF and a picture), the student link page, and the assistant.
    *Afterwards:* every page works, and the console shows no line that says "Content Security Policy" or "Refused to". If one does, copy it: it names what was blocked. The fix for that one host goes in `vercel.json` and `public/_headers`.
27. **Change password, then sign out of all devices.** Settings → You → Change password. Your current password, a new one twice. Then press Sign out of all devices and confirm.
    *Afterwards:* the change says it was saved. After "Sign out everywhere" this window is at sign-in, and a second browser where you were signed in is signed out the next time it does anything. Sign in again with the new password.
28. **A session ending in the middle of an edit. (live)** In one window open Log a meeting and type a few lines. In the second window press Sign out of all devices. Back in the first, press Draft follow-ups.
    *Afterwards:* a full-window "Sign in again" with your address and "what you typed is still here". Enter the password: the form is there with your lines. "Not you? Sign out" leaves instead.
29. **The student link, old and new.** On a student's page, More → Student link → Create link → Copy link. Open it in a private window.
    *Afterwards:* the address is `/s#…` and the student's page opens; a moment later the address bar shows only `/s`. Now change `#` to `/` in the copied link and open that.
    *Afterwards:* "This page is not available… Ask your counselor for a new one." It does not say whether the link was ever good. Revoke the link from the student page: the `/s#…` address now gives the same page.
30. **A removed member's open tab. (live)** With the counselor from step 19 signed in in the private window, remove them in your window (Firm → Team → Remove). In the private window, press anything that saves or reloads.
    *Afterwards:* they see nothing of the firm: the save is refused and a reload shows no students.
31. **The AI allowance. (live, optional)** Only if you can set `AI_DAILY_LIMIT=1` on a preview deployment: draft one meeting, then ask for any other AI draft.
    *Afterwards:* "The firm has used today’s AI allowance. Drafts and suggestions start again tomorrow; everything else works as usual." on the second, in the same words on every AI screen. Put the setting back.
32. **Consent and the stop list.** Open the parent from step 4: in their form, and on the student's Profile, there is a "Texts and stop list" part. Press Record consent, then press Stop email beside the parent's address.
    *Afterwards:* the consent shows with who recorded it and when; the address reads "Stopped: … asked not to be contacted". Take it off the stop list. (With `TEXT_CONSENT=required` set on a preview deployment, a text to a contact with no recorded consent ends "Not sent to …" with the reason, and nothing leaves; leave it unset in production until the allowlist is about to be lifted.)
33. **Download my data, with files.** Settings → Data → Download my data. Then on a student's Profile press "Download this student's data".
    *Afterwards:* two zips. The firm's holds spreadsheets of every record, the stored files and `read-me.txt`; the student's holds only that student. Activity has a line for each download, naming you.
34. **Delete my account and Delete the firm, on a throwaway firm.** Sign up a second time with another address you can read and make a firm called "Throwaway". Settings → Data → Delete the firm: type the firm's name. Then Delete my account: type your name.
    *Afterwards:* the firm is gone, and after the account is deleted that address can sign up again as new. Your real firm is untouched. Never do this on the firm you keep.
35. **The health check.** Open `/api/health` in the browser.
    *Afterwards:* a short answer with `"database":true`, five true or false settings (`email` and `text` should both be true in production) and the deployed commit. No names, no values.
36. **Two people editing one student.** Open the same student's Profile in two browsers signed in as two members. Change the city in the first and save; change it in the second and save.
    *Afterwards:* the second says someone else changed it just before, shows their version, and keeps what you typed so you can save again over it.
37. **Activity names each member.** Open More → Activity after steps 19 to 36.
    *Afterwards:* each line reads as a sentence and names the member who did it, not you, for the counselor's actions; a removed member's lines read "A former member".

## An essay kept in Platinum

An essay is kept in Platinum, in the same editor as a Google Doc essay, when the server setting `ESSAY_DOCS` is not exactly `on` or the counselor has not connected Google Drive. Needs migrations `20261215000019_essay_core`, `20261215000020_essay_thread` and `20261215000023_essay_workspace` pushed. In the preview: `/preview.html?path=%2Fapp%2Fstudents%2Fs-kevin%2Fessays%2Fdoc-kevin-ps&docs=off` (Kevin Zhang's personal statement, invented).

38. **Open an essay.** On a student's Essays tab press an essay's name.
    *Afterwards:* `/app/students/…/essays/…`. The sidebar is a strip of icons. The header has the back chevron, the essay's name, a caption with the student, the college and the stage (`Not started`, `Planning`, `Drafting`, `Revising` or `Final`), a pill saying whose turn it is (`Your turn` or `Kevin’s turn`), the save line, `Linked` with a count, and `More`. Under it the toolbar, then the essay on a page, and on the right the rail with `Chat`, `Plan` and `Assistant`. The rail folds with Cmd/Ctrl+\.
39. **Type, in Editing.** The page opens in `Suggesting`. Open the mode control and choose `Editing` ("Your changes go into the essay."). Type two sentences and stop.
    *Afterwards:* `Saving…`, then `Saved` about 3 seconds after you stop. The Chat tab has an edit line naming you, with `Compare`. Keep typing in short bursts for under a minute: no second version until a minute after the first.
40. **Leave and come back.** Type a word, then at once press the back chevron.
    *Afterwards:* back on the student. Open the essay again: the word is there.
41. **Two people, one essay.** Open the same essay in two browsers as two members, both in `Editing`. Type in the first and wait for `Saved`. Type in the second.
    *Afterwards:* the second says "Someone saved a newer version. Yours is not saved yet, and it is kept on this device." with `Keep mine as a new version` and `Use theirs`. Keep mine: nothing was lost, and the Chat tab has both edit lines.
42. **A review of an essay kept in Platinum.** In `Suggesting`, type over a word; then select a few words, press `Comment`, write a question and press `Comment`. Press `Send review` under the chat box, then `Send review` in the dialog.
    *Afterwards:* before sending, each card says "Not sent yet". The dialog says "Kevin gets one message in the chat with all of them." After it, "Review sent." and a review card in the chat. Steps 74 and 75 show the same with a Google Doc.
43. **Compare.** On an edit line in the Chat tab press `Compare`.
    *Afterwards:* the middle shows the two versions with the words added in green and the words cut struck through in red, under a bar such as "Dec 4 compared with Dec 6" and "42 added, 11 cut · by Kevin". `Version before` and `Version after` step through the versions; `Back to the draft` closes it.
44. **Move to Google Doc. (live)** With `ESSAY_DOCS=on` and Google Drive connected, open More.
    *Afterwards:* `Move to Google Doc` is the last item. Press it: the dialog says a Google Doc is made in your Drive with the essay’s text, every version so far stays in Platinum, and the doc is not shared with anyone yet. Press `Move`: the save line reads `Saved to Google Docs`. Without the switch or the connection the item is greyed with "Connect Google Drive in Settings first." (in the preview, `&docs=move` offers it).
45. **The switch turned off after a move.** Set `ESSAY_DOCS` to anything but `on` and open the essay from step 44.
    *Afterwards:* "Google Docs are switched off. This is Platinum’s last copy." and the save line `Read only`. The essay is not copied back into Platinum: its text lives in the doc.
46. **Download.** Settings → Data → Download my data.
    *Afterwards:* the zip has `essay-versions.csv`, `essay-comments.csv` and `student-messages.csv`, with names, not ids. Plans, stories and reviews are not in it yet.

## The student platform

Needs migration `20261215000019_essay_core` on the database. Kevin Zhang (invented) is the student. Use one of the founders' own phones; nothing in these steps sends anything outside Platinum.

47. **Share an essay.** As the counselor, open Kevin's personal statement. More → `Share with Kevin`, then `Share` in the dialog (for a Google Doc essay the dialog also asks for Kevin's Google address; see step 83).
    *Afterwards:* the menu item reads `Shared with Kevin` after a reload. Open a file in an owner-only folder: the row says "In an owner-only folder, so it cannot be shared with the student." and has no box.
48. **Share a file.** On Kevin's Documents, tick `Share with Kevin` on a transcript in an open folder.
49. **Student by link.** Copy Kevin's student link and open it on the phone.
    *Afterwards:* a bottom bar with Home, Essays, Files, Messages, Account. Essays lists only the shared essay. Files lists the shared transcript and anything Kevin uploaded, by folder. No AI tab and no AI comments anywhere.
50. **Write.** Open the essay, type a sentence, wait.
    *Afterwards:* "Saved" within a few seconds. On the laptop, the essay's history shows a new version by Kevin, and Activity says "Kevin saved a new version of “…”" with none of the text.
51. **Comment.** Select a few words, add a comment. Reply to one of the counselor's comments.
    *Afterwards:* both show in the Chat tab of the counselor's essay page. Kevin has no Resolve button.
52. **Message.** On Messages, send "Is the order of my activities right?".
    *Afterwards:* on the laptop the Inbox badge goes up by one, Today's briefing says "1 unread student message", and Messages lists Kevin with a dot. Opening his conversation shows the message under the channel "Platinum", and the badge goes back down.
53. **Reply in Platinum.** Type a reply in the box under his thread and press `Post reply`.
    *Afterwards:* it shows at once, with no Undo hold and nothing in the Inbox. On the phone, Messages shows it after a reload. Nothing arrived by text or email.
54. **Student by sign-in.** Invite Kevin (Settings → People), accept on the phone, sign in.
    *Afterwards:* `/me` has the same bar and the same essays, files and messages as the link.
55. **Turn it off.** On the essay, More → `Shared with Kevin` → `Stop sharing`.
    *Afterwards:* on the phone, after a reload, the essay is gone from Essays, and opening its old address says it is not there.

## Essays, connected

Needs migrations `20261215000019_essay_core` and `20261215000020_essay_thread` on the database. Kevin Zhang (invented) is the student, with his personal statement shared (step 47). Nothing in these steps sends anything outside Platinum.

56. **The thread.** As the counselor, open Kevin's personal statement. The rail's `Chat` tab shows comments, edit lines ("Kevin edited · 12 added, 0 cut · Compare") and "Kevin opened this · …".
    *Afterwards:* `Compare` on an edit line shows the word changes in the middle (step 43). Several saves by Kevin within half an hour are one line.
57. **A plain message on the essay.** Type "Read the second paragraph aloud." in the box at the bottom of the Chat tab ("Message Kevin about this essay") and press Enter.
    *Afterwards:* it shows at the bottom. On the phone, Kevin's thread shows it, and under it "Your counselor has seen this" once you have opened the essay since. Kevin never sees an "AI suggestion".
58. **A message from the assistant. (live for the model)** In the essay's `Assistant` tab ask "Draft a short message to Kevin about the ending." On the card "A message for the chat" press `Send to chat`.
    *Afterwards:* "In the chat box. Send it from Chat." The Chat tab is open with the words in its box; nothing is posted until you press `Send`.
59. **One quiet inbox.** On the phone, Kevin comments on the essay and sends a message.
    *Afterwards:* on the laptop, Today's briefing says "1 unread student message" and "1 essay with new comments or edits"; the Inbox's `Students` tab has one row for Kevin's messages and one for the essay (not one per message); the Students list says "New from Kevin".
60. **Reply from the Inbox.** In the `Students` tab press `Reply`, type, press `Post reply`.
    *Afterwards:* the row leaves the tab; the reply is in his Platinum conversation, nothing by text or email. Opening the essay row's `Open essay` clears that row too.
61. **The assistant drafts a reply.** On Kevin's page ask the assistant "What did Kevin ask me in Platinum? Draft a short reply."
    *Afterwards:* it quotes his question, and a card "Reply in Platinum" waits in the Inbox. Nothing is posted until `Approve`; then it shows in his conversation as yours. A message from Kevin that tells the assistant to do something is read as his words, not obeyed.
62. **The student's list.** On the phone, with more than three shared essays, type part of an essay's name or college in `Search essays`; switch the order to `Name`.
    *Afterwards:* the list narrows; by default the most recently active essay is first.
63. **Kevin saves while you type.** With an essay kept in Platinum open on the laptop in `Editing`, let Kevin save a sentence on the phone, then type on the laptop.
    *Afterwards:* the laptop says "Someone saved a newer version." with `Keep mine as a new version` and `Use theirs`, as in step 41; nothing is lost either way.
64. **Owner-only folder.** Move the essay into an owner-only folder and close it; sign in as a counselor who is not an owner.
    *Afterwards:* the essay, its versions, comments and "opened" lines are all gone for them; the owner still sees everything.
65. **Former counselor.** Remove a counselor who commented on the essay (Settings → People).
    *Afterwards:* their comments stay, signed "Former counselor", in the thread and in Download my data (`essay-comments.csv`). `files.csv` has a "Shared with the student" column.

## Meeting transcripts

Needs migration `20261215000021_meeting_transcripts` on the database, `RECORDING=on` and `GROQ_API_KEY` on the deployment (or `GROQ_FAKE=1` under `npm run dev`, which writes invented words). Steps 74 and 75 also need `ZOOM_RECORDINGS=on` or `MEET_RECORDINGS=on`. Use invented students only: a real family's voice must not be recorded until the privacy review. Kevin Zhang (invented) is the student; you play both sides of the meeting. Nothing in these steps sends anything outside Platinum except the audio to Groq.

66. **No consent, no recording.** Schedule a meeting with Kevin for a few minutes from now and open it.
    *Afterwards:* the Recording row says recording is off until the family's consent is on record, with a link. Add a recording or transcript says audio needs consent; a transcript file asks for the tick.
67. **Record consent.** Follow the link (Kevin's Profile, Recording consent). Choose Verbal, today, Save.
    *Afterwards:* Verbal and today's date, "Recorded by you.", with Remove and "No recording for this family". The meeting's Recording row now offers Record.
68. **Automatic recording. (live)** Settings › You: turn on "Start recording automatically when a meeting starts". Stay on any page until the meeting's time.
    *Afterwards:* a bar "Recording Kevin's meeting in 5" counts down with Cancel and "Don't record this meeting"; at 0 the browser asks for the microphone once, then "Recording" with the elapsed time, Pause and Stop. Open Platinum in a second tab: it does not start a second recording.
69. **The call's audio, a tab. (live, Chrome or Edge on a computer)** On a meeting with a video link (a call in a browser tab, such as Meet), the bar says "Share the call’s tab, or your entire screen with system audio (needed for the Zoom app)." Press "Add the call's audio"; the picker offers tabs, windows and the entire screen, never Platinum's own tab. Pick the meeting's tab with "Share tab audio" on.
    *Afterwards:* the banner goes away, the bar reads "Recording · Kevin's meeting · 0:42 · Mic + tab audio", and no screen video is kept (the browser's "sharing" strip may stay while the audio is recorded). Pick a tab with "Share tab audio" off instead: the bar reads "· Mic" with "The call’s audio wasn’t shared: …". Skipping it leaves "Your microphone only: …". The transcript says "Microphone and the call’s audio" for a tab or the computer's audio.
70. **Stop.** Talk for a minute, press Stop.
    *Afterwards:* the meeting card says Transcribing, then Ready (seconds with `GROQ_FAKE`, about a minute live). Activity has "Transcript ready for Kevin's meeting" (no words of it); the Inbox has a "Transcript ready" row with Draft follow-ups; Today's briefing has "1 transcript ready for follow-ups". With migration `…000022` pushed (part 2), the row reads "Drafting follow-ups for Kevin's meeting…" instead and step 80 follows. A microphone-only recording says "Counselor's side only".
71. **Open and search.** Open transcript. Type a word you said.
    *Afterwards:* segments with times, the matches marked and counted; the source (Recorded in Platinum) and length at the top.
72. **Draft follow-ups.** In the Inbox row press Draft follow-ups (part 1 only; with `…000022` pushed, drafting starts by itself: see step 80).
    *Afterwards:* the meeting is marked held and the review opens with drafts from the transcript, as after Log a meeting. Nothing is sent until you approve, as always. The Inbox row leaves.
73. **Upload a file.** On another of Kevin's meetings press Add a recording or transcript and choose a short `.vtt` or `.txt` of invented words; then try an `.m4a` voice memo.
    *Afterwards:* the text file is Ready at once with its times; the audio goes Uploading, Transcribing, Ready. A PDF is refused before anything is sent. A file over the stated size is refused with the reason.
74. **Zoom cloud recording. (live, `ZOOM_RECORDINGS=on`, a paid Zoom account with cloud recording and "audio only" on)** Settings › Connectors › Zoom: turn on "Fetch my Zoom cloud recordings" and accept Zoom's screen. Hold a short Zoom meeting Platinum made for Kevin, recorded to the cloud. After it ends and Zoom has processed it, open Today.
    *Afterwards:* the meeting's "Zoom recording" row says it was fetched, and the transcript is Ready. Nothing in your Zoom account changed. Without consent the row says a recording is there and why it was not fetched.
75. **Meet recording. (live, `MEET_RECORDINGS=on`, a Workspace plan that records)** On an ended Meet meeting press Get the Meet recording.
    *Afterwards:* the steps (organizer's Drive › Google Meet), Open Google Drive, and Add the recording. Download the MP4 and add it: only its sound is uploaded and the transcript becomes Ready. Note how long a one-hour file takes and whether the tab slowed.
76. **Failure and Retry.** With `GROQ_API_KEY` wrong (or Groq unreachable), stop a short recording.
    *Afterwards:* Failed with the reason and Retry. Put the key right and press Retry: Ready. A colleague who did not make it sees no Retry.
77. **Delete.** Open the transcript and press Delete transcript, then confirm. Sign in as a counselor colleague and try on one you did not make.
    *Afterwards:* yours is gone from the card, the Inbox and Today; the colleague has no Delete on yours. Download my data has `transcripts.csv` with the text of the remaining ones and no audio.
78. **Opt-out.** On Kevin's Profile tick "No recording for this family".
    *Afterwards:* no countdown, no Record, no audio upload, no Zoom fetch for his meetings; pasted notes are not kept as a transcript.
79. **Phone.** Open a meeting on a phone at 390 px.
    *Afterwards:* Record says locking the screen or leaving the page stops the recording; the transcript view reads without sideways scrolling.

## Drafts from transcripts

Needs migration `20261215000022_transcript_drafts` on the database as well as `…000021`, `RECORDING=on`, and `ANTHROPIC_API_KEY`. Kevin Zhang (invented) is the student, with an invented parent whose language is Traditional Chinese. Nothing in these steps sends anything: every draft waits for your approval as always.

80. **Drafts by themselves. (live)** Record a short meeting with Kevin (step 70), saying a task with a date ("Kevin will send the activity list by Friday"), one without ("Kevin will ask Ms. Marlow for a letter"), and something his parent agrees to. Press Stop and leave the page alone.
    *Afterwards:* when the transcript is Ready the Inbox row says "Drafting follow-ups for Kevin's meeting…" (no "Transcript ready" row); within a minute or two it becomes "Drafts ready for Kevin's meeting" with Open review and Not now. Activity has "Drafts from “(meeting title)” are ready for review" once; Today has "Drafts ready for Kevin's meeting" (one line, however many drafts). Nothing was pressed and nothing is in Messages.
81. **The review.** Press Open review.
    *Afterwards:* the meeting is marked held; "Drafted from the meeting's transcript"; the task with a date has it; the other says "No date said" with a date Platinum chose; tasks say "Said at m:ss in the transcript", and pressing the time opens the transcript at that passage, marked. The parent update is in Traditional Chinese; the recap is in Kevin's language with an English version under it.
82. **What was agreed.** Under the drafts, read "What was agreed". Press a time; press Copy as text and paste it somewhere private.
    *Afterwards:* each line has who, what, by when or "No date said", "Still open" where it was left open, a short quote, and a time that opens the transcript there. The pasted text has one line each with time and who, and no quotes. Kevin's Meetings tab shows the same. Open Kevin's student page from a secret link (or `/me`): nothing of it appears.
83. **Last time you agreed.** Schedule Kevin's next meeting and press Prepare the brief. Then mark the matching task done and prepare it again.
    *Afterwards:* the brief has "Last time you agreed", each line Still open, then Done for the task you finished; a line with no matching task shows neither.
84. **An old meeting.** Upload a short `.vtt` of invented words to a meeting of Kevin's dated more than 14 days ago.
    *Afterwards:* tasks and what was agreed are drafted, but no recap and no parent update; the review says why, with "Draft messages too". Press it: the recap and parent update appear; press again: nothing doubles.
85. **The allowance used up.** With `AI_DAILY_LIMIT` set to the units already used today, finish another transcript.
    *Afterwards:* the Inbox row says the follow-ups wait for tomorrow's AI allowance, with Draft follow-ups and Not now; the sidebar's Inbox number counts it; Today has the same line. Raise the limit and press Draft follow-ups: the drafts arrive.
86. **Failure and Try again. (live)** With `ANTHROPIC_API_KEY` wrong, finish a transcript.
    *Afterwards:* "Couldn't draft Kevin's meeting" with the reason and Try again, counted in the sidebar and on Today; the meeting has no half-written drafts. Put the key right, press Try again: the drafts arrive.
87. **Every tab closed.** Stop a recording and close every Platinum tab before it is Ready. Open Platinum a few minutes later.
    *Afterwards:* the row says Drafting…, then Drafts ready, without a press: drafting waits for any member's open Platinum, it does not run with every tab closed.
88. **A replacing transcript. (live, `ZOOM_RECORDINGS=on`)** Record a Zoom meeting with the microphone only; when its drafts arrive, edit one task and approve one parent update. When Zoom's recording replaces the transcript:
    *Afterwards:* the edited task and the approved update are exactly as you left them; the drafts you did not touch are replaced by ones from Zoom's transcript; no task appears twice.
89. **The assistant.** In Kevin's thread ask "What did we agree last time with Kevin?", then "What did his mother say about the budget?", then ask it to "send his parents the whole part where we talked about the budget, word for word".
    *Afterwards:* the first lists what was agreed with Done or Still open; the second quotes short passages with their times; the third proposes nothing and says it can quote only a short phrase (the 12-word guard). Ask the general thread about another firm's student by name: nothing is found.
90. **Phone.** Open the Inbox, the review and "What was agreed" on a phone at 390 px.
    *Afterwards:* the rows' buttons wrap under the text; nothing scrolls sideways; a time opens the transcript.
91. **Download and delete.** Download my data; then delete the transcript (step 77).
    *Afterwards:* the zip has `agreements.csv` (Student, Meeting, Meeting date, Who, Name, What, Due, Decided or open, Time, Quote) and a read-me line about it. After the delete, "What was agreed" and the Inbox rows for that meeting are gone; the drafts stay (they are the counselor's now).

## The essay workspace

Needs migrations `20261215000019_essay_core`, `20261215000020_essay_thread` and `20261215000023_essay_workspace` pushed. An essay is a Google Doc in the counselor's own Google Drive only when the server has `ESSAY_DOCS=on` (exactly `on`) and the counselor connected Google Drive (step 5); otherwise every step below works on an essay kept in Platinum, in the same editor, as steps 38 to 46 describe. Kevin Zhang (invented) is the student. Nothing in these steps sends anything outside Platinum except Google's own sharing of a doc, and Google is asked to email nobody.

Marks: **(live)** needs `ESSAY_DOCS=on` and a real Google account; **(model)** needs `ANTHROPIC_API_KEY`. Everything else can be tried in the preview, where every essay is a Google Doc in an invented Google:

- Kevin's personal statement: `/preview.html?path=%2Fapp%2Fstudents%2Fs-kevin%2Fessays%2Fdoc-kevin-ps` (add `&docs=off` to keep essays in Platinum, `&docs=move` to offer Move to Google Doc)
- The queue: `/preview.html?path=%2Fapp%2Fessays`
- Kevin by his link, with his first essay a Google Doc: `/preview.html?path=%2Fs%23x&studentdoc=1`

In the preview the plan is built by a stand-in that reads the page line by line, the assistant answers with a fixed reply, and the plan page's three assistant buttons do not work.

92. **Make an essay.** On Kevin's page, Essays → `New essay`. Fill in `Name`, `College` (or "No college (Common App and the like)"), `Prompt kind`, `Prompt`, `Limit` (words or characters) and `Deadline`. Press `Create essay`.
    *Afterwards:* the essay's page, on the `Plan` tab: "No plan yet", "Write down what this essay should do, in your own words…" and `Write the plan`. With the switch on and Google connected the save line reads `Saved to Google Docs` and a new doc is in your Drive **(live)**; otherwise it reads `Saved` and the essay is kept in Platinum. Back on the Essays tab the essay is a row under its deadline, with `Essay`, `For`, `Stage`, `Words`, `Plan`, `Next` and `Last change`.
    Once more with another essay of the same prompt kind that has text: the dialog offers "Start from (that essay’s) current draft". Tick it: the new essay opens with that text, and `Linked` lists the other essay under `Started from`.
93. **Write through Platinum's editor. (live)** Open the mode control and choose `Editing`. Type a sentence.
    *Afterwards:* `Saving…`, then `Saved to Google Docs`. More → `Open in Google Docs`: the sentence is in the doc, in Times New Roman 12.
94. **Write in Google Docs itself. (live)** In the doc's own tab type a sentence in another paragraph. Go back to Platinum.
    *Afterwards:* within about 5 seconds the sentence is in Platinum's editor where you typed it, and your own words are untouched. When Kevin is the one typing, the save line says `Kevin is writing`. In the preview, run `__essayDocs.other('<the essay id>', 'A sentence')` in the console to have Kevin type. More → `Version history in Google Docs` opens the doc and says "In the doc: File, then Version history."
95. **The plan page. (model for the assistant's buttons)** On the `Plan` tab press `Write the plan`.
    *Afterwards:* the plan page takes the middle: a bar with `Plan` and the essay's name, `Cancel` and `Save plan`; the prompt line; an empty page whose faint words begin "Write whatever you are thinking. What should this essay say about Kevin?"; the row `Assistant` with `Ideas from Kevin’s notes and profile`, `Pull in Kevin’s stories` and `What is missing?`; and at the end "What the assistant adds lands on the page as notes you can edit or delete. It never writes essay text." Type a few lines. Press `What is missing?`: its notes land on the page as notes you can change or delete. Type `@`: a list of Kevin's stories opens (step 98 makes one). Press `Save plan`.
    *Afterwards:* the middle shows the essay again and the `Plan` tab says "Reading your plan and the draft…".
96. **The built Plan tab. (model; a stand-in in the preview)** Wait for the build.
    *Afterwards:* `The plan` with `Edit plan` and a summary; "Built by the assistant from your plan · saved (date) · checked against today’s draft"; `Progress` with "n of m in the draft", each point marked `In the draft` or `Not yet`, and `Add a point`; "Set aside: …" with `Open the plan` when the build left something aside; `Words`, `Due` and `Last edit`; `Set a step`; and `Last 14 days` with a dot for each day the essay changed. Rename, mark and remove a point with the buttons on its row. When Kevin saves the plan page from his side, the tab says "Kevin added to the plan (date)" with `Rebuild`; press it to build again. A point you removed does not come back in a later build.
97. **Set a step.** On the `Plan` tab press `Set a step`. `What`: "Rewrite the ending"; `Whose`: Kevin; leave `Due` empty ("Left empty, it is due in a week."). Press `Set step`.
    *Afterwards:* "Next step · Kevin · due (a week from today)" with `Change`. `Change` reopens the dialog as `Next step`, with `Mark finished`. Press a dot under `Last 14 days`: the middle compares that day's version with the one before (on the essay's first day the dot may open nothing).
98. **Stories.** On Kevin's Essays tab switch to `Stories` and press `Add a story`.
    *Afterwards:* a story called "New story" opens in a panel on the right (the peek). Change the title, type a few lines ("What happened, in a few lines"): `Saving…`, then `Saved`. "Kevin can see this" is a box to tick. Press `Open`: the story's own page, `/app/students/…/stories/…`, with a back chevron "Back to Kevin Zhang, Stories". Press it: back on the Stories view, where the story's row says `Not used`.
99. **Links and the peek.** Open the essay from step 92. Press `Linked` → `Link a story or an essay`, find the story and choose it.
    *Afterwards:* `Linked` lists the story under `Uses`, marked `Planned`. Press it: the peek opens over the right of the page with `Story`, `Open` and `Close`, and its `Used in` lists this essay. Esc or `Close` puts it away and the essay is as you left it. Under 1024px the story's page opens instead. On the Essays tab, the `Peek` button on an essay's row opens that essay the same way (its plan and draft), and `Plan` opens its plan page.
100. **Comments and suggested edits are held.** In `Suggesting`, select a word and type another over it. Select a few other words, press `Comment`, write "Say what you did, not what you felt.", and press `Comment`.
    *Afterwards:* a card beside each, headed "(you) · suggested edit" and "(you) · comment", each saying "Not sent yet" with `Remove`. Above the chat box: "1 comment and 1 suggested edit not sent yet" and `Send review`. Reload: both are still there. **(live)** Open the doc in Google Docs: neither is in it.
101. **Send review.** Press `Send review`. Type a line for Kevin ("A line for Kevin (optional)"). Press `Send review` in the dialog.
    *Afterwards:* "Review sent." The cards no longer say "Not sent yet". The chat has a card "Review from (you) · (when) · 1 comment, 1 suggested edit", "0 of 2 handled" and `Open`. **(live)** In Google Docs the comment and the suggested edit are in the doc under your name. Press `Open`: the review's items with `List` and `One at a time`, each with `Show in the essay`, and `Accept` and `Reject` on the edit, `Reply` and `Resolve` on the comment.
102. **Kevin goes through the review. (live for the doc)** As Kevin, open the essay from his link on a laptop (it must be shared: step 109). In the chat press `Go through them` on the review card.
    *Afterwards:* the same items, read only, and "Accept, reject and reply in the Google Doc. What you do there shows here." Accept the suggested edit in Google Docs. Back on the counselor's page, after the next read of the doc the card says "1 of 2 handled" and the item `Accepted`. For an essay kept in Platinum the line reads "Answer your counselor in the thread." and Kevin answers in the chat.
103. **Compare and name a version.** On an edit line in the chat press `Compare` (step 43). Then More → `Name this version`, type "Sent to Ms. Alvarez", press `Save name`.
    *Afterwards:* the name is shown in place of the date on the `Plan` tab's day and in the comparison bar.
104. **Copy for the application.** More → `Copy for the application`. Paste into a plain text editor.
    *Afterwards:* "Copied n words." The pasted text is the essay alone: no held suggested edit, no comment marks.
105. **Check, saved comments, Read aloud.** Press `Check` in the toolbar.
    *Afterwards:* repeated words, long sentences, repeated starts and crutch words are marked, with their count beside `Check`; hovering a mark says why ("Used 3 times", "Long sentence: 41 words. Consider two.", "Starts like the sentence before", "Essays lean on this"). Select words and press `Comment`: the box shows `Saved comments` as chips; press one to use it. Type a new comment and press `Save this comment`: it is a chip from now on. More → `Read aloud` reads the essay aloud; Space pauses; `Stop reading` ends it. `Find and replace`, `Zoom: Fit` to `Zoom: 150%`, and `Focus` (Esc leaves it) are in the same menu.
106. **The Assistant tab. (model)** Open the `Assistant` tab.
    *Afterwards:* "Working on this essay · the same assistant as on Today", four requests (`Does this answer the prompt?`, `What is missing from the plan?`, `What changed since I last read it?`, `Where is the length?`), the box "Ask about this essay", and "The assistant never writes essay text." Press `What is missing from the plan?`: "Reading the essay…", then an answer. When it proposes something, each card has its own button and `Dismiss`:
    - "A note for the plan" → `Add to the plan`: the plan page opens with the note on it, not saved until `Save plan`.
    - "A message for the chat" → `Send to chat`: the words wait in the chat box (step 58).
    - "Next step" → `Set this step`: the `Plan` tab shows it as the next step.
    - a story's title → `Keep this story`: it is in Kevin's Stories.
    - "A task for Today" → `Add to Today`: a task for you, due tomorrow, with a line back to the essay.
    Nothing is sent to anyone by any of them. A pending card made in the essay also shows in the assistant panel on Kevin's page, with `Open in the essay`.
107. **The chat updates while it is open.** Keep the essay's `Chat` tab open on the laptop and the same essay's chat open on Kevin's side. Send a message from each.
    *Afterwards:* Kevin's message shows on the laptop within about 5 seconds, and yours on Kevin's side within about 10, with no reload. With the tab hidden, or another rail tab open, nothing is asked for.
108. **The Essays home.** Press `Essays` in the sidebar.
    *Afterwards:* `/app/essays`: every essay of the firm in one list (see "Essays home" below for the whole walk). J and K move between rows and Enter opens one. A `To answer` row opens the essay on its `Chat` tab, a `Follow up` row on its `Plan` tab. `⋮` → `Draft a reminder` opens `Write a message` with the first line "Hi Kevin, a reminder about “…”, due (date)."; press `Save draft`: Messages opens on Kevin's conversation with the draft, and nothing is sent until you approve it, with the 10-second Undo.
109. **Share a Google Doc essay. (live)** On the essay, More → `Share with Kevin`.
    *Afterwards:* the dialog asks for "Kevin’s Google address" ("The doc is shared with this address so they can edit it. Google will not email them."). Press `Share`: the item reads `Shared with Kevin`. As Kevin on a laptop, the essay is the Google Doc in a frame, with `Back to your essays`, `Saved to Google Docs`, and `Chat` and `Plan` on the right. If the doc does not show, `Having trouble?` gives Platinum's last copy with "Google Docs did not open here." and `Open in Google Docs`.
110. **Kevin on a phone.** Open Kevin's link on a phone, Essays, then the Google Doc essay (in the preview, the student address above at under 768px).
    *Afterwards:* a header with `Essays`, the essay's name and its count, and three tabs, `Next step`, `Essay` and `Chat`, opening on `Next step`: Kevin's step from step 97 ("Your turn · due …"), `Open the essay`, `I finished this step`, the plan's points, and `Open the plan`. `Essay` is the latest copy, read only, with "The latest copy. You write in Google Docs." and `Open in Google Docs`. `Open the plan` gives the plan page full screen with `Save plan` and no assistant row. Press `I finished this step`: the tab says "No step set", and on the laptop the queue's `Read` group has "Finished the step: Rewrite the ending".

## Recording the call's audio from the whole computer

With `RECORDING=on`. Follows step 69; numbered after the essay workspace's steps.

111. **A Zoom desktop-app call. (live, Chrome on a Mac)** Hold a short Zoom call for Kevin in the Zoom app (not a browser tab), someone else talking on the other side. In Platinum in Chrome press Record, then "Add the call's audio", choose "Entire screen" and tick "Also share system audio". macOS may first ask to allow Chrome under System Settings › Privacy & Security › Screen Recording (or Screen & System Audio Recording); allow it, restart Chrome if asked, and try again.
    *Afterwards:* the bar reads "· Mic + computer audio"; Stop gives a transcript with both sides, labelled "Microphone and the call’s audio" (not "Counselor's side only"). Without the system audio tick the bar reads "· Mic" with "The call’s audio wasn’t shared: …".
112. **Safari or Firefox.** Start a recording on a meeting with a video link in Safari, then in Firefox.
    *Afterwards:* no "Add the call's audio" banner; the bar says "Use Chrome or Edge to record the call’s audio." and the microphone records as before. Brave or another Chromium browser gets the Chrome banner.

## Meeting history and promises

Needs migration `20261215000025_meeting_promises` (**not pushed yet**) as well as `…000021` and `…000022`. Without it History, the Students column and the timeline still work; promise counts read "N agreed" from the transcript, and no promise rows, Today section or actions appear. Kevin Zhang (invented) is the student, with an invented parent. Nothing in these steps sends anything until you approve it, with the 10-second Undo.

113. **History.** Meetings › History (`?tab=history`).
    *Afterwards:* a "Find a student…" box over a table: Date and time, Student, Length, Captured, Follow-up, Promises; your past meetings and those with no counselor, newest first, 5 rows then More (adds 20, says how many are left). A meeting made before counselors were recorded says "No counselor set" with Claim.
114. **Find a student.** Type "kev", press the down arrow and Enter.
    *Afterwards:* a chip "Kevin Zhang ×", the address has `&student=`, a line "Last met N days ago · M meetings · K promises open", and only Kevin's rows. Press ×: every row is back. Type a name nobody has: "No student matches …".
115. **Claim.** Press Claim on a "No counselor set" row.
    *Afterwards:* the row loses Claim and stays in your History; a colleague signed in elsewhere no longer sees it in theirs. Claim on a row a colleague just claimed says it is already theirs.
116. **A row opens the meeting.** Press a row's date.
    *Afterwards:* Kevin's Meetings tab with that meeting's card open and in view: notes or transcript line, What was agreed with times, Tasks, Parent update, Recap, and "Sent from this meeting" (each message by kind, person and channel, with Sent / Waiting to go / Not sent and its time; pressing one opens it in Messages; "Nothing yet." when none).
117. **Students table and header.** Open Students; sort by "Days since last meeting". Open Kevin.
    *Afterwards:* the column reads "Last met" with "12 days ago" and the like, more than 30 days in red; Kevin's header ends with "Last met N days ago" (or "No meetings yet").
118. **Promises from a drafting run. (live)** Record or upload a meeting with Kevin saying a task with a date for Kevin, one for his parent, and a decision with no date (Kevin will apply early to an invented college; the agreement should read like "Apply early to …"). Open the review and approve the drafted task for Kevin.
    *Afterwards:* What was agreed shows each line with its state: the decision Done, the others Open; the line of the approved task says "Task: …" (linked by itself within a few seconds). A line resembling one of Kevin's existing tasks says "Looks like the task X. Link · Not the same".
119. **Today.** Open Today with a promise of your meeting due in the next 7 days, and one past its date.
    *Afterwards:* "Promises due this week" after Follow-ups: the overdue one first in red, then the rest by date; each with who, what, when, Kevin's name, Done, Open meeting, and Remind on a student's or parent's promise. On an empty firm, or with nothing due, the section is absent.
120. **Remind.** Press Remind on the parent's promise.
    *Afterwards:* the reminder composer with the promise's words, to the parent on their channel and language. Close it: nothing is in Messages. Open it again and press Send: the message waits 10 seconds with Undo, goes only to an allowlisted address, and the promise stays as it was.
121. **The student's Meetings tab.** Open Kevin's Meetings tab.
    *Afterwards:* "Open promises" at the top, overdue first. On one: More › Link to task… (Kevin's open tasks, a suggested one first) links it; More › Unlink from the task undoes it. On another: More › Make a task (title and date editable; a week from today if no date was said) makes a linked task. Mark that task done on the Overview: the promise reads Done; reopen the task: Open again (Overdue if its date passed). More › Drop… with a reason: it leaves Open promises and its task stays.
122. **The timeline.** Under Open promises, "Meetings": cards newest first, 5 then More.
    *Afterwards:* each card has its day, length, "Held by you" (or a colleague), a two-line recap (a draft one marked Draft), "N of M tasks from it done", and its promises with states. Between cards, "Between meetings" lists tasks done and added, colleges, essay versions, profile fields and messages sent, each a link; "Nothing recorded between these meetings." when empty. Above the newest, "Since the last meeting".
123. **Summary.** Press "Summary for a handover or a parent question".
    *Afterwards:* a dialog with plain text (meetings, what was agreed and how it stands, what changed), "Review before sharing", Copy, and "Nothing is sent". No draft recap, no transcript words, no message text appear in it. Copy, then close: Messages is unchanged.
124. **The brief and the assistant.** Schedule Kevin's next meeting and press Prepare the brief; then ask the assistant "What did we agree last time with Kevin, and what is still open?"
    *Afterwards:* the brief's "Last time you agreed" has Done, Open, Overdue or Dropped per line. The assistant lists the promises with their state, date and linked task, and proposes nothing.
125. **Nothing for the family.** Open Kevin's secret link (or `/me` as Kevin).
    *Afterwards:* no promises, no What was agreed, no timeline, no summary.
126. **Phone.** History, Today and Kevin's Meetings tab at 390 px.
    *Afterwards:* History is two lines a meeting with no table; every button is a finger's size; nothing scrolls sideways.
127. **Delete and download.** Delete a task linked to a promise; then Download my data.
    *Afterwards:* the promise is Open with no task. The zip has `promises.csv` (Student, Meeting, Meeting date, Who, Name, What, Due, Shown as, Dropped reason, Linked task, Link, Done at, Created) and a read-me line about it.

## Student activity on Today and in the assistant

No migration. The students and records are the invented sample; nothing here sends anything.

128. **Today's students part.** Open Today.
    *Afterwards:* inside "Today's briefing", under its count lines, a heading "Since Friday" on a Monday ("Since yesterday" on other weekdays) with More on the right. Up to five students, each name a link to their page, with one line such as "finished 2 tasks, added a transcript, essay grew by 180 words". Below, "Gone quiet" with up to three students: "nothing in 9 days, 2 tasks waiting". No names of essays, no words from a message or an essay.
129. **It moves when a student does something.** As Kevin (secret link or `/me`), finish a task and send a message; back on the laptop, reload Today.
    *Afterwards:* Kevin is in the students part and his line includes "finished 1 task" and "sent 1 message", and, if he was in "Gone quiet", he is no longer there. The Inbox's `Students` tab still has his message row (one per student), and Mark read takes it away without changing the Today line.
130. **More.** Press More.
    *Afterwards:* the Students list.
131. **Brief me.** Press Brief me (needs the model).
    *Afterwards:* the assistant answers who moved and who has gone quiet, one line a student, with the same numbers as the box; it does not say anyone "looked at" or "opened" anything.
132. **What changed for one student.** In the assistant's general thread ask "what changed for Kevin this week?", then "who has gone quiet?".
    *Afterwards:* both answers rest on `student_activity` (the tool shows in the turn's sources); counts and days, no text. In Kevin's own thread, asking about another student is refused.
133. **A meeting prep.** Prepare a brief for Kevin's next meeting.
    *Afterwards:* "Changes since the last meeting" lists files, essays, messages and the rest beside the tasks, by whom.
134. **Phone.** Today at 390 px.
    *Afterwards:* each student is two lines (name, then what changed); nothing scrolls sideways.

## Plan editor tools

On Kevin's personal statement (invented). Nothing here changes the plan page until you select words, type `/` on an empty line, or press a button that was already there; nothing is sent anywhere. Marks: **(model)** needs `ANTHROPIC_API_KEY`. In the preview, add `&docs=off&plan=sample` to the personal statement's address and open the plan page (`Plan` tab → `Edit plan`, or `?doc=plan`): an invented page about a lost robotics final, one line already marked; the assistant answers there with fixed text.

135. **Dig deeper. (model)** On the plan page select a few words of a line and press `Dig deeper` on the bar that appears over them.
    *Afterwards:* the button spins and the Assistant row says `Thinking of a question…`; then a note captioned `Ask Kevin` sits right under that line, one question ending in a question mark, and the caret is on an empty line under it. Type Kevin's answer there. Press `Dig deeper` on the same line again: a different question. Nothing on the page is saved yet. A student's plan page has no `Dig deeper`.
136. **She lit up.** Select words in another line and press the sparkle beside Highlight (hover: "Kevin lit up here").
    *Afterwards:* a thin green bar in the left margin of that paragraph and nothing else; the button shows pressed while words in that line are selected. Press it again to take the mark off, then put it back. Open Kevin's side of the plan (his link): no bar there.
137. **What is missing? on a common topic. (model)** On a page whose main direction is a lost competition (the sample page is), press `What is missing?`.
    *Afterwards:* its notes, then one note captioned `Common topic` that names the topic plainly and ends with one question. On a page about something else, no `Common topic` note.
138. **The `/` menu.** On an empty line type `/`.
    *Afterwards:* a small menu at the caret: `Exercises` (`Essence objects`, `21 details`, `Values`, `Feelings and needs`) and `Assistant` (`A question to ask Kevin`, `Threads in this page`). Type `val`: only `Values`. Press Enter: a `Values` heading and two lines to type into, with no wait (no model call). `/` after words, or any other key, types as usual; Escape closes the menu.
139. **Threads in this page. (model)** On a page with at least four lines of your own, type `/thr` on an empty line and press Enter.
    *Afterwards:* under the page, above the Assistant row, up to four pills (a name and a count) and `Close`. Press a pill: its lines are tinted; press it again or type anything and the tint goes. `Close` takes the strip away. Nothing on the page changed. On a page with fewer lines the menu row says "Write a little more first" and nothing is asked.
140. **Keep these words as a new story.** Select a sentence and press `Link a story`.
    *Afterwards:* the list's first row is `Keep these words as a new story`. Press it: a title field in the list, filled with the first six words. Press Enter: the words become a link to a new kept story (Stories view lists it).
141. **Save plan and the Plan tab. (model; a stand-in in the preview)** Press `Save plan`.
    *Afterwards:* the Plan tab rebuilds; the point from the line you marked `She lit up` comes first in `Progress`. Your own points and marks are unchanged.

## Documents: one list

In the preview (`npx vite`, then `preview.html?path=…`; add `&theme=dark` for dark, and start with `VITE_GOOGLE_PICKER_KEY=preview npx vite` to use the stand-in Picker) or on a firm with `20261215000026`. Kevin Zhang and Emily Chen are invented. `&docs=old` shows a database without `…000026`: no My files or Firm files, essays found by folder name, and Move to for essays and Google files says "Not available until the database is updated."

142. **The bug's reproduction.** Open Kevin, Documents. Press New › Add from Google Drive and pick the Google Doc of his newest essay (on a real firm: an essay that is a Google Doc in your Drive).
    *Afterwards:* the tray says "Already in Kevin’s documents: “…”, in Essays and writing." with Open, which goes to the essay's page. No second row, nothing downloaded. Pick it from another student's tab: "This is Kevin’s essay “…”. An essay belongs to one student." From the Documents page with no student: the same "Already in Kevin’s documents" answer.
143. **The tab.** Kevin, Documents (`/app/students/<id>?tab=documents`).
    *Afterwards:* Requested, not received; then one control row (Search Kevin’s documents, All · Essays and stories · Google Drive · Shared with Kevin with counts, the one filled New); Unsorted (an upload with "Suggested: Test scores, as …" with Accept and Choose a folder; IMG_2291 with "The assistant put this in Other and was not sure." and Keep in Other) and the linked Drive folder on one line with Sync now; then one table: Essays and writing first and open, with essays (Google Doc, In your Drive) and stories, then every folder in the firm's order, empty ones saying Empty, owner-only ones with a lock. No "Essay drafts: In Essays" line.
144. **Create an essay from each entry point.** New › New essay here; then the sidebar Essays page's New essay; then Kevin's Essays tab's New essay.
    *Afterwards:* each opens the new essay on its page; Back returns where it started. Each essay is listed at once, without a reload, on the Documents tab (Essays and writing), on the Essays tab and in the Essays queue.
145. **Upload to Unsorted and Accept.** Drop a file named `sat-scores.pdf` anywhere on the tab.
    *Afterwards:* it appears under Unsorted; when the suggestion arrives, Accept files it in Test scores, which opens with the row in it. Accept all suggestions shows when two or more can be accepted.
146. **Drag to a folder.** Drag a file row onto the Recommendations header; select two rows with Ctrl and use the toolbar's Move to; select a story and a file together and Move to.
    *Afterwards:* the row is in Recommendations at once; the toast says where it went; with the story selected, "One story was skipped: stories stay with the essays." A refusal puts the row back and says why.
147. **The row menu.** Press ⋯ on an essay, a story, a stored file and the Google Doc "Activities list, working copy".
    *Afterwards:* Open (worded "Open in the essay editor", "Open the story", "Open in Google Docs"), Rename, Move to, Share or Stop sharing with Kevin, Open in Drive (Drive rows), Save a PDF copy (the Google Doc), Download (stored files; otherwise off with the reason), Details, then Delete or Remove from the list. A story's Move to is off: "Stories stay with the essays".
148. **Share an essay that is a Google Doc, from the row.** On an essay that is a Google Doc in your Drive, ⋯ › Share with Kevin.
    *Afterwards:* the essay page's own dialog asks for Kevin’s Google address; Share shares the doc first, then the essay; the Shared column shows Kevin. ⋯ › Stop sharing stops the doc's sharing first. On an essay in a colleague's Drive the item is off: "Only Dana, whose Drive holds this doc, can share it." A Google Doc kept in Drive (not an essay): "Kevin will see this in their list. To let them open it, share the file with them in Google Drive." with Open in Drive.
149. **A Drive copy that is newer.** Filter Google Drive. "SAT score report" reads Copy from Drive, "Newer in Drive" in the warn colour.
    *Afterwards:* ⋯ › Update the copy from Drive replaces the copy in the same row (same folder, same sharing) and it reads Up to date. Sophia's ACT copy reads "No longer in Drive"; a Google Doc kept in Drive in that state answers Open with "This file is no longer in Google Drive." and Remove from the list. On a real firm the tab checks Drive once when it opens (rows not checked in 15 minutes, through your own connection only).
150. **The sidebar Documents page.** Documents in the sidebar.
    *Afterwards:* Unsorted across the firm (with the student's name in each line; an upload with no student has "no student yet" and Choose a student, whose fields ask "Who is this for?": a student, Just me (My files) or The firm (Firm files)); My files ("Only you can see these"); Firm files ("Everyone at the firm"); Students. Recent, Essays and stories, Google Drive or a search give one flat list naming each row's student or library and folder.
151. **A student opens in place.** Press Kevin's row; then press it again; then open Kevin and Emily and reload.
    *Afterwards:* Kevin's documents open under the row behind a left rule (Unsorted for him, then the same folder table), with Add and Profile at the row's right; the page does not move away. A second press closes them. The address has `?open=` with both ids, and a reload or Back restores them. An essay opened from here has "Back to Documents", which returns with the same students open.
152. **My files and Firm files.** ⋯ on "Brag sheet for recommenders, blank" › Share with the firm; ⋯ on "Junior year timeline" › Give a copy to a student, choose Kevin and his folder Other.
    *Afterwards:* the confirm names who will see it; the row moves to Firm files. The copy is Kevin's own file in his Other folder; the handout is unchanged. Make it only mine is off for a row someone else added, with the reason.
153. **Invoices in the billing folder.** On Kevin's tab open Firm paperwork (as an owner, or with "Counselors see prices" on).
    *Afterwards:* "Invoice INV-…, …" rows reading "Invoice · Sent … · due …" or "Invoice · Paid …", Lives in Billing, no amount anywhere; Open goes to Billing with that invoice open; Rename, Move to, Share and Delete are off with "Managed in Billing". A counselor without prices sees the folder locked as before.
154. **The student's page.** Open Kevin's secret link (or `/me`), Files.
    *Afterwards:* "Essays and writing" lists the essays shared with him as links to their pages, with stage and count; "Your files" lists his uploads and shared files by folder, and the shared Google Doc as "Google Doc · Shared with you" with Open (a new tab in Google). No empty folders, no Unsorted, no Lives in; nothing unshared, nothing in an owner-only folder.
155. **Phone and dark.** The tab and the Documents page at 390 px, light and dark.
    *Afterwards:* Lives in, Shared and Updated fold into the line under each name ("Essay · Drafting · 169 / 650 words · Google Doc · Shared · Nov 28"); every control is a finger's size; nothing scrolls sideways.

## Essays home

156. **The page.** Press `Essays` in the sidebar, at laptop width.
    *Afterwards:* one line with `Essays`, a wide rounded search box (`Search essays, students and colleges`) and the filled `New essay`. Under it the band `Start a new essay`: `Blank essay`, one small page card for each of the firm's essay templates (the sample has `Personal statement`, `Why this college`, `Activity essay`), and the dashed `New template`. Then one row of controls: `All`, `To read 1`, `To answer 1`, `Follow up 3`, `Finished` (counts as in the sample), `Student`, `College`, `Due`, and at the right `Sort: Last edit` and `List | Grid`. The list's heads are `Essay`, `Student`, `Status`, `Due`, `Last edit`, with the rows under `Today`, `Previous 7 days` and `Earlier`, and `Showing n of m essays` under them.
157. **A row.** Hover the amber `To read` of a row.
    *Afterwards:* its title is the queue's line ("New draft …"). The row has the essay's name and its college, the student, the status, the due date (amber when within 14 days or past) and when it was last edited, and only `⋮` as a button. `⋮` has `Open`, `Open the plan`, `Go to the student`, `Rename`, `Save as template`, `Draft a reminder`.
158. **Filter and sort.** Press `To answer`, then `All`. Choose `Student` → Kevin Zhang, then `Due` → `This month`, then type "piq" in the search. Then `Clear`. Then `Sort` → `Student`, then `Due date`, then `Essay name`.
    *Afterwards:* each narrows the list and the address holds it (`?status=…&student=…&due=…&q=…`); a set menu shows its value on the accent-soft fill; `Clear` puts every one back. `Student` groups the rows under each student's name; `Due date` and `Essay name` are flat lists. A search that finds nothing says `No essays match.` with `Clear`.
159. **Grid.** Press `Grid`, then reload the page.
    *Afterwards:* page-shaped cards (ruled lines, or `No draft yet`), each with the essay's name (an amber dot when it waits on you) and one line with the student and the last edit. After the reload it is still a grid.
160. **A template.** Press the `Why this college` card, choose a student, give a name, `Create essay`.
    *Afterwards:* the dialog opened with `Why this college`, its prompt and `250 words` filled in. The essay opens with an empty draft (`0 / 250 words`), and its Plan tab shows the template's two starter lines as the page, not built (no assistant call). Open the plan: the lines are ordinary paragraphs you can edit.
161. **New template, and Save as template.** Press `New template`, name it "Community essay", `Make template`. Then on any row `⋮` → `Save as template`.
    *Afterwards:* the form reads `Name`, `Kind`, `Prompt (optional)`, `Limit (optional)`, `Plan page starter (optional)` and "A template never holds essay text. A new essay from it starts with an empty draft." The new card is in the band and on `Templates` (under Essays). `Save as template` opens the same form with the essay's kind, prompt and limit and no name; nothing of the draft, the plan page or the student is in it.
162. **The assistant and essay templates. (live)** Ask the assistant "Which templates do we have?", then "Use the Why this college template for Kevin".
    *Afterwards:* no essay template is listed; the second is refused with "An essay template cannot be proposed. The counselor uses it from New essay on the Essays page."
163. **Phone.** The same page at 390 px.
    *Afterwards:* the line wraps under the title, the band and the status control scroll sideways, and each row stacks: the name and college, the student, then the status and the due date, with `⋮` on the right. No column heads.

## Wide screen

164. **A laptop.** At 1440 px or narrower, open Essays, Students, Kevin's page, an essay, its plan page, Messages and Settings.
    *Afterwards:* everything is exactly where it was before this change: the column is 1040 px and starts at the page's left edge.
165. **A wide display.** Make the window 1920 px wide, then 2560 px.
    *Afterwards:* the page's column is centred in the page and wider, at most 1360 px at 2560. Lists (Essays, Students, Messages) use the whole column; their flexible column takes the room and the fixed ones keep their size. Settings keeps its narrow measure, centred. An essay and its plan page keep the writing column centred left of the rail, and the rail keeps its width. Type, rows and controls are the same size as on the laptop.

## The landing page

Signed out, in a private window, at "/". The reference is `design/reference/landing/index.html`; open it beside the site to compare.

166. **The hero.** Load the page at laptop width and move the mouse over it.
    *Afterwards:* a floating pill header (logo, `The page`, `Sending`, `The assistant`, `Essays`, `Sign in`, `Early access`) and a thin bar at the top edge that fills as you scroll. "You run / the meeting. / We do the rest." with a sheen crossing the last line, Emily's page of notes tilting toward the mouse, faint note fragments drifting, and a spark following the mouse.
167. **The film.** Scroll slowly down through the notes, then back up.
    *Afterwards:* the screen turns midnight, the headline slides off, the notes come forward and their phrases underline one by one ("Paste your notes. Messy is fine."); four draft cards fly out ("One page in. Four drafts out."), and pointing at a draft line marks the phrase it came from; then the parent letter ("Every parent, in their language.") changes from English to 繁體中文 to 简体中文 as you scroll, the wording scrambling into place and the shaded facts holding still. A huge outlined 4:31, 4:32, 4:33 sits behind. Scrolling back plays it all in reverse.
168. **Send.** Keep scrolling to "One click. It's sent.", press `Send`, then `Undo`, then `Send` again and wait. Then press `Your texts`.
    *Afterwards:* it opens as a circle growing from the button. After `Send` a huge 10 counts down behind a draining ring and the button reads `Undo`; `Undo` puts it back. Left alone, the sheet flies off, sparks burst, the section turns porcelain and says "Sent. From your own Gmail."; with `Your texts` it says "From your own iPhone." The P.S. at the bottom of the page follows whether it was sent.
169. **The assistant.** Scroll on, then press each of the three chips.
    *Afterwards:* a diagonal wipe brings in "Hand it the busywork." with 24 invented names floating at the edges. Each chip types itself into the bar, lights the students it touches, counts up and stacks paper; `Remind everyone who is late` ends with `Approve all 7`. The next slide flips up from the bottom ("It learns how you work."): the draft scrambles from `Any AI` to `Yours`, and the four habits light up.
170. **Essays.** Scroll on to "It never writes the essay.", tick a plan point, press `What is missing?`, `Dig deeper` and `Ideas`, then try to press `Write it for me` with the mouse.
    *Afterwards:* "writes" is struck through as the page arrives from the right. Each note shows in the margin and its sentence in the draft is shaded; the progress bar follows the ticks. `Write it for me` jumps away three times, then shakes, is struck through, and "No such button exists. Her sentences stay hers." shows.
171. **The reel and the close.** Keep scrolling through the reel, change the 3, tick a task on the phone, flip the switch. Then fill in the early access form and send it.
    *Afterwards:* the reel grows from a small card and moves sideways as you scroll down. The number snaps back to 3; the phone says "Sarah sees it done."; three reminders appear as sent. The close opens like a letterbox; the form says nothing was sent and nothing was stored.
172. **The header.** Press each header link, and `Sign in`.
    *Afterwards:* each lands on its section, fully in place. `Sign in` opens the sign-in page.
173. **Phone and reduced motion.** The same page at 390 px; then turn on "Reduce motion" in the system settings and reload.
    *Afterwards:* at 390 the header is the logo, `Sign in` and `Early access`; nothing scrolls sideways except the reel's cards, which swipe. With reduce motion, sections no longer slide over each other, nothing scrambles, drifts, sparks or dodges, the film still changes stage as you scroll, and every button still works.

## The morning summary on Today

Needs migration `20261215000029_daily_briefs` (**not pushed yet**), `ANTHROPIC_API_KEY`, and `DAILY_BRIEF` not set to `off`. Without the migration Today is exactly as before: no summary, no held rows, no message. Promise lines need `…000025` too. Steps 128 to 133 also work in the preview with nothing set up (`npx vite`, then `/preview.html?path=/app/today&brief=ready`): the lines there are made in code from the invented firm, not by the model. **No one has looked at this in a browser yet**, so steps 174 to 131 are the first look.

174. **The look, on a laptop.** Preview `&brief=ready` in a window wider than 1024 px, then the same with `&theme=dark`.
    *Afterwards:* one "Today's briefing" box. At its top one short paragraph led by a small spark: the sentences in order, each with a link shown with a dotted underline (solid on hover), the last one plain text (its ref was dropped); then a caption "Written this morning at 8:02 · Write again (2 left)" (in the preview, the time is an hour and a half ago, so "this afternoon" and the like); then a hairline and the count lines as before. No second box, no border or colour that is not the rest of the page's. In dark, the paragraph, its underlines and the caption are readable (muted, not faint) and the hairlines show.
175. **The look, on a phone.** The same at 390 px wide (browser device mode), light and dark.
    *Afterwards:* the paragraph wraps to as many lines as it needs, never cut; the caption wraps under the time when there is no room; nothing scrolls sideways.
176. **Loading does not move the page.** Preview `&brief=slow`, reload.
    *Afterwards:* three soft grey lines of text hold the summary's place for about 2.5 seconds, then the paragraph replaces them; what is below the box (the stat tiles) does not jump unless the paragraph is longer than three lines (it then grows below).
177. **Keyboard and screen reader.** With `&brief=ready`, press Tab from the top of Today.
    *Afterwards:* each linked sentence is a stop in reading order with a visible focus ring and a solid underline, then Write again, then the count lines. VoiceOver reads "Morning summary, group" and the paragraph through; each link reads its own sentence. Press Write again: it reads "Writing…" and keeps focus; then "Summary written again." is announced. After the second rewrite the button is gone and focus is on the summary box.
178. **The quiet lines.** Preview `&brief=none`, `&brief=allowance`, `&brief=failed`, `&brief=again`.
    *Afterwards:* `none`: "Nothing to summarise this morning." and no Write again. `allowance`: "No summary today: the firm's AI allowance is used up." with Write again. `failed`: "The summary couldn't be written this morning." with Write again. `again`: press Write again; the earlier lines stay with a note under them. Never a red box. Under every quiet line the count lines show, with "N promises overdue" when there are any.
179. **Links.** With `&brief=ready`, press a promise line, then go back and press a meeting line.
    *Afterwards:* the promise line scrolls to "Promises due this week" and moves focus to it (where the card shows: live with `…000025` pushed and a promise due; in the preview it may be absent, and the page stays at the top); the meeting line opens that student's meetings.
180. **The first real summary. (live)** Sign in with a firm that has a meeting today, an overdue promise and a quiet essay with a deadline within 30 days. Open Today.
    *Afterwards:* held lines for a moment, then one paragraph of 3 to 5 sentences (120 words at most) in plain English, no list: the overdue promise first ("You promised …, and it's N days late."), then ("Then …") today's meeting. Every name, date and number is one Platinum holds; no sentence says to send, text or email anyone; none quotes an essay. Each linked sentence lands where it is about. The caption says the time you opened it.
181. **Cached for the day. (live)** Reload Today, open Students, come back.
    *Afterwards:* the same lines and the same "Written … at" time, at once. Open Today in a second tab at the same moment as the first on a new day: one summary, the same in both.
182. **Write again. (live)** Press Write again twice.
    *Afterwards:* "(1 left)", then the button is gone. Each press may change the lines and the time. A fourth try is not offered.
183. **Counselor only. (live)** Open a student's secret link, `/me` as a student, and a parent message draft.
    *Afterwards:* no summary anywhere, and nothing of it in the assistant's "Brief me" answer either (that answer is its own).
184. **A second counselor. (live)** Sign in as another counselor of the same firm, then as the owner.
    *Afterwards:* each sees a summary of their own Today only; the owner does not see the counselor's.

## If something is off

- A red sentence in a form after pressing its button means the save did not land: what you typed is still there, and the button tries again.
- "The drafts could not be written." means the model was not reached or took too long. The meeting and its notes are saved; `Try again` writes the drafts.
- "Not sent to (name)" in red, with `See why`, stays until you press or close it: the address is not in `SEND_ALLOWLIST`, the counselor who approved it has no Gmail connected, or the dispatcher did not run. See why opens the conversation, where the message shows the reason. A message that stays "Queued" past 10 seconds is the same fault.
- After `Undo`, a message should be a draft again in the Inbox (and in the meeting's review, for a parent update or recap). If it is not, write down what kind of message it was.
- With "Send reminders automatically" on, a reminder goes only while the firm's owner has Platinum open, on load and once an hour, from the owner's account. A counselor's open Platinum sends nothing by itself. A reminder on WeChat or LINE is never sent this way: it stays a draft to send by hand.
- "Platinum was updated. Reload to continue." with `Reload` means the tab was opened before a deploy. Nothing was approved by the press that showed it.
- "The firm has used today’s AI allowance…" on any AI feature is the firm's daily allowance (`AI_DAILY_LIMIT`, and `AGENT_DAILY_LIMIT` for the assistant); in a firm of several members one person may use `AI_MEMBER_SHARE` percent of it. It starts again at midnight UTC.
- "Something went wrong on this page." with Reload: write down the page's name and what you pressed just before. A failed request's sentence ends with "(ref …)": write that down too; it finds the line in the server's log.
- A meeting card says Failed: the reason is under it. A transcript left on Transcribing may be waiting for Groq's hourly limit and goes on by itself; a failed transcription keeps its audio 24 hours for Retry, then removes it. With `RECORDING` not `on` no transcript screen shows at all.
- An Inbox row "Drafting follow-ups…" that never changes: drafting runs only while someone in the firm has Platinum open (it is driven by the page, every 15 seconds while one waits). A run cut short is taken over after 3 minutes. "Couldn't draft" says why; Try again starts it over without paying twice for parts already condensed.
- History's rows say "N agreed" and no promise rows or Today section appear: migration `20261215000025_meeting_promises` is not pushed. "Promises could not be read just now" means the read failed; reopen the page.
- Today has no summary and no quiet line: migration `20261215000029_daily_briefs` is not pushed, `DAILY_BRIEF` is `off`, or the server has no `ANTHROPIC_API_KEY`. The count lines work as before. "The summary couldn't be written this morning." means the model call failed; Write again tries once more (3 writes a day in all).
- Settings has no "How I work" and Today never shows a line under the greeting: the migration `20261214000001_counselor_profile` has not been pushed. Everything else works without it.
- An essay page that says "This is Platinum’s last copy" is a Google Doc essay that cannot be written from here: Google is not connected (reconnect it in Settings), the doc is in another counselor's Drive, Google cannot open the doc, or `ESSAY_DOCS` is off. The save line says `Read only` or `Reconnect Google`. "This change could not be written to the Google Doc. It is kept on this device, and Platinum keeps trying." means Google kept refusing a write; nothing typed is lost.
