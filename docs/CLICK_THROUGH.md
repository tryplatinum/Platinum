# Click-through

A founder's script for the live site, 25 minutes at most. Each step says what should be on screen afterwards. Where a step fails, write down the step number and what you saw instead.

Steps marked **(live)** show something only the live site can: a real email, the real model, a real Google account. Everything else can also be tried in the preview with nothing set up (`npx vite`, then `/preview.html?path=/app/today&empty=1`).

## Before you start

On the deployment, check these are set (names only here; the values live in Vercel):

- `SEND_ALLOWLIST` holds **your own** email address, and your own phone number if you will test a text. Nothing can be sent to an address that is not on it.
- `ANTHROPIC_API_KEY`, so a meeting's drafts and the assistant are written by the model.
- How email leaves: `TRANSPORT_EMAIL=gmail` sends an approved email from the Gmail of the counselor who approved it (step 5 connects it). With no transport set, the default one only logs, and a message reaches "Sent" in Messages without leaving when `ALLOW_LOG_TRANSPORT=true`.
- `VITE_CONTACT_EMAIL`, if "Report a problem" should show (step 23).
- The `20261215` migrations are pushed (`docs/DEPLOY.md`), if you will run "After tonight's changes" below. Without them the app still works, as the steps say.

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

## The essay editor

Needs migration `20261215000019_essay_core.sql` pushed. Without it the editor says "Essay versions are not on the database yet." In the preview: `/preview.html?path=/app/students`, open a student, Essays, an essay, Open editor.

38. **Open the editor.** On a student's Essays tab press an essay, then Open editor.
    *Afterwards:* `/app/students/…/essays/…` with the prompt, the word limit, the status, the text box, a word count such as "0 of 650 words", and Comments, History and AI on the right (below the text on a phone). An essay with a draft pasted before offers "Start from draft N".
39. **Autosave.** Type two sentences and stop.
    *Afterwards:* "Not saved" while typing, "Saved" about 3 seconds after you stop. History shows Version 1 with your name, the time, its words and "+N / −0 words". Keep typing in short bursts for under a minute: no second version until a minute after the first.
40. **Leave and come back.** Type a word, then at once press the student's name above the title.
    *Afterwards:* back on the student. Open the editor again: the word is in Version 2 (it was saved on leaving).
41. **Two people, one essay.** Open the same essay in two browsers as two members. Type in the first and wait for "Saved". Type in the second.
    *Afterwards:* the second says "Someone saved a newer version." with Compare (their words struck through or underlined against yours), Keep mine as a new version, and Use theirs. Keep mine: History shows both versions; nothing was lost.
42. **Comments.** Select a few words, press Comment, write a question, press Comment.
    *Afterwards:* the thread shows the quoted words, your name and the time. Press the quote: the words are selected in the essay. Reply; Resolve; Show resolved; Reopen. Change the text before those words and wait for "Saved": the comment still selects the same words. Delete those words: it says "Text changed".
43. **Someone else's comment.** As a counselor (not an owner), open a comment an owner wrote.
    *Afterwards:* there is Reply but no Resolve. As the owner, Resolve is there on every comment.
44. **Compare and restore.** In History tick two versions.
    *Afterwards:* the words added are underlined and the words removed struck through, with "+N / −N words". Press Restore on an older one and confirm: it becomes the newest version, and every version is still listed.
45. **Import.** Press Import text, paste a paragraph, press Import.
    *Afterwards:* a new version marked "Imported". The AI tab says "AI tools arrive with the essay AI branch."
46. **Download.** Settings → Data → Download my data.
    *Afterwards:* the zip has `essay-versions.csv`, `essay-comments.csv` and `student-messages.csv`, with names, not ids.

## The student platform

Needs migration `20261215000019_essay_core` on the database. Kevin Zhang (invented) is the student. Use one of the founders' own phones; nothing in these steps sends anything outside Platinum.

47. **Share an essay.** As the counselor, open Kevin's personal statement. Tick `Share with Kevin` in the header.
    *Afterwards:* the box stays ticked after a reload. Open a file in an owner-only folder: the row says "In an owner-only folder, so it cannot be shared with the student." and has no box.
48. **Share a file.** On Kevin's Documents, tick `Share with Kevin` on a transcript in an open folder.
49. **Student by link.** Copy Kevin's student link and open it on the phone.
    *Afterwards:* a bottom bar with Home, Essays, Files, Messages, Account. Essays lists only the shared essay. Files lists the shared transcript and anything Kevin uploaded, by folder. No AI tab and no AI comments anywhere.
50. **Write.** Open the essay, type a sentence, wait.
    *Afterwards:* "Saved" within a few seconds. On the laptop, the essay's history shows a new version by Kevin, and Activity says "Kevin saved a new version of “…”" with none of the text.
51. **Comment.** Select a few words, add a comment. Reply to one of the counselor's comments.
    *Afterwards:* both show in the counselor's editor. Kevin has no Resolve button.
52. **Message.** On Messages, send "Is the order of my activities right?".
    *Afterwards:* on the laptop the Inbox badge goes up by one, Today's briefing says "1 unread student message", and Messages lists Kevin with a dot. Opening his conversation shows the message under the channel "Platinum", and the badge goes back down.
53. **Reply in Platinum.** Type a reply in the box under his thread and press `Post reply`.
    *Afterwards:* it shows at once, with no Undo hold and nothing in the Inbox. On the phone, Messages shows it after a reload. Nothing arrived by text or email.
54. **Student by sign-in.** Invite Kevin (Settings → People), accept on the phone, sign in.
    *Afterwards:* `/me` has the same bar and the same essays, files and messages as the link.
55. **Turn it off.** Untick `Share with Kevin` on the essay.
    *Afterwards:* on the phone, after a reload, the essay is gone from Essays, and opening its old address says it is not there.

## Essays, connected

Needs migrations `20261215000019_essay_core` and `20261215000020_essay_thread` on the database. Kevin Zhang (invented) is the student, with his personal statement shared (step 47). Nothing in these steps sends anything outside Platinum.

56. **The thread.** As the counselor, open Kevin's personal statement. The right column (a `Thread` tab on a phone) shows comments, edit lines ("Kevin edited · +12 words") and "Kevin opened this · …".
    *Afterwards:* tapping an edit line shows the word changes; tapping a quoted block selects those words in the text. Several saves by Kevin within half an hour are one line.
57. **A plain message on the essay.** Type "Read the second paragraph aloud." in the box at the bottom of the thread and press ⌘/Ctrl+Enter.
    *Afterwards:* it shows at the bottom. On the phone, Kevin's thread shows it, and under it "Your counselor has seen this" once you have opened the essay since. Kevin never sees an "AI suggestion".
58. **An angle into the thread.** In the AI tab, press `Use in the thread` on an angle.
    *Afterwards:* the angle's words wait in the thread's box; nothing is posted until you press send.
59. **One quiet inbox.** On the phone, Kevin comments on the essay and sends a message.
    *Afterwards:* on the laptop, Today's briefing says "1 unread student message" and "1 essay with new comments or edits"; the Inbox's `Students` tab has one row for Kevin's messages and one for the essay (not one per message); the Students list says "New from Kevin"; his Essays tab says "New activity" on the essay.
60. **Reply from the Inbox.** In the `Students` tab press `Reply`, type, press `Post reply`.
    *Afterwards:* the row leaves the tab; the reply is in his Platinum conversation, nothing by text or email. Opening the essay row's `Open essay` clears that row too.
61. **The assistant drafts a reply.** On Kevin's page ask the assistant "What did Kevin ask me in Platinum? Draft a short reply."
    *Afterwards:* it quotes his question, and a card "Reply in Platinum" waits in the Inbox. Nothing is posted until `Approve`; then it shows in his conversation as yours. A message from Kevin that tells the assistant to do something is read as his words, not obeyed.
62. **The student's list.** On the phone, with more than three shared essays, type part of an essay's name or college in `Search essays`; switch the order to `Name`.
    *Afterwards:* the list narrows; by default the most recently active essay is first.
63. **No stale save.** With the essay open on the laptop, let Kevin save on the phone, then change the essay's status on the laptop.
    *Afterwards:* the status saves; no "changed since you opened it" note.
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
92. **A Zoom desktop-app call. (live, Chrome on a Mac)** Hold a short Zoom call for Kevin in the Zoom app (not a browser tab), someone else talking on the other side. In Platinum in Chrome press Record, then "Add the call's audio", choose "Entire screen" and tick "Also share system audio". macOS may first ask to allow Chrome under System Settings › Privacy & Security › Screen Recording (or Screen & System Audio Recording); allow it, restart Chrome if asked, and try again.
    *Afterwards:* the bar reads "· Mic + computer audio"; Stop gives a transcript with both sides, labelled "Microphone and the call’s audio" (not "Counselor's side only"). Without the system audio tick the bar reads "· Mic" with "The call’s audio wasn’t shared: …".
93. **Safari or Firefox.** Start a recording on a meeting with a video link in Safari, then in Firefox.
    *Afterwards:* no "Add the call's audio" banner; the bar says "Use Chrome or Edge to record the call’s audio." and the microphone records as before. Brave or another Chromium browser gets the Chrome banner.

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
- Settings has no "How I work" and Today never shows a line under the greeting: the migration `20261214000001_counselor_profile` has not been pushed. Everything else works without it.
