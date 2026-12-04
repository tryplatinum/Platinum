# Click-through

A founder's script for the live site, 25 minutes at most. Each step says what should be on screen afterwards. Where a step fails, write down the step number and what you saw instead.

Steps marked **(live)** show something only the live site can: a real email, the real model, a real Google account. Everything else can also be tried in the preview with nothing set up (`npx vite`, then `/preview.html?path=/app/today&empty=1`).

## Before you start

On the deployment, check these are set (names only here; the values live in Vercel):

- `SEND_ALLOWLIST` holds **your own** email address, and your own phone number if you will test a text. Nothing can be sent to an address that is not on it.
- `ANTHROPIC_API_KEY`, so a meeting's drafts and the assistant are written by the model.
- How email leaves: `TRANSPORT_EMAIL=gmail` sends an approved email from the Gmail of the counselor who approved it (step 5 connects it). With no transport set, the default one only logs, and a message reaches "Sent" in Messages without leaving when `ALLOW_LOG_TRANSPORT=true`.
- `VITE_CONTACT_EMAIL`, if "Report a problem" should show (step 23).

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
25. **Clean up.** Open the student from step 22 → Profile → "Archive or delete" → Delete and their first name. Type DELETE and press Delete student (only the firm's owner has this; a counselor can archive). Then, to leave an empty firm: Settings → Data → Delete all data, and type the word it asks for.
    *Afterwards:* the student is gone from Students with everything about them; after Delete all data, Today shows Getting started again with nothing ticked.

## If something is off

- A red sentence in a form after pressing its button means the save did not land: what you typed is still there, and the button tries again.
- "The drafts could not be written." means the model was not reached or took too long. The meeting and its notes are saved; `Try again` writes the drafts.
- "Not sent to (name)" in red, with `See why`, stays until you press or close it: the address is not in `SEND_ALLOWLIST`, the counselor who approved it has no Gmail connected, or the dispatcher did not run. See why opens the conversation, where the message shows the reason. A message that stays "Queued" past 10 seconds is the same fault.
- After `Undo`, a message should be a draft again in the Inbox (and in the meeting's review, for a parent update or recap). If it is not, write down what kind of message it was.
- With "Send reminders automatically" on, a reminder goes only while the firm's owner has Platinum open, on load and once an hour, from the owner's account. A counselor's open Platinum sends nothing by itself. A reminder on WeChat or LINE is never sent this way: it stays a draft to send by hand.
- "Platinum was updated. Reload to continue." with `Reload` means the tab was opened before a deploy. Nothing was approved by the press that showed it.
- "The firm has used today’s AI allowance…" on any AI feature is the firm's daily allowance (`AI_DAILY_LIMIT`, and `AGENT_DAILY_LIMIT` for the assistant); in a firm of several members one person may use `AI_MEMBER_SHARE` percent of it. It starts again at midnight UTC.
- "Something went wrong on this page." with Reload: write down the page's name and what you pressed just before.
- Settings has no "How I work" and Today never shows a line under the greeting: the migration `20261214000001_counselor_profile` has not been pushed. Everything else works without it.
