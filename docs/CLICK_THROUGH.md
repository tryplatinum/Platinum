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
   *Afterwards:* your first name in the greeting and "Getting started", with rows: Add your first student (with "or import a spreadsheet"), Add a parent to them, Connect Google (optional), Log a meeting with your notes, Approve your first draft. None is ticked, except Google if you connected it before. `Add parent` and `Log meeting` cannot be pressed yet. Under the list: "Or look around with invented students" (do not press it). The Connect Google row is absent when the server has no Google.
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

8. **Log a meeting with notes. (live for the model)** Open the student from step 3 and press Log a meeting. Type four or five lines of notes that name a task, a due date and a decision. Before saving, close the form with the X: it asks "Close without logging?". Press Close, then press Log a meeting again.
   *Afterwards:* the notes are back, with "Restored your unsaved notes." Press Draft follow-ups.
   *Afterwards:* "Reading the notes…", then the toast "Meeting logged. Drafts are ready for your review." and the Meetings page with that meeting's review: "0 of n approved" and the parts Meeting notes, Tasks, Parent update and Recap. The sidebar's Inbox number goes up. Row 4 on Today is ticked.
   If the model cannot be reached the review says "The drafts could not be written." with "The meeting and your notes are saved." and `Try again`. Press it once.
9. **Approve the notes and a task.** Open Inbox. With Meeting notes open press Approve, then Approve on the task.
   *Afterwards:* "Approved." each time; each row leaves the list; the task is under Tasks on the student's Overview. Row 5 on Today is ticked and, with rows 1, 2, 4 and 5 done, the Getting started list is gone.
10. **Approve the parent update and let it go. (live for the email)** In the Inbox open "Parent update". Read it: it is to your parent, by Email, and its sentences have spaces between them. Press Approve and send.
    *Afterwards:* a line counting down from 10 with Undo. Do not press it. When it ends the row is gone from the Inbox, and the email arrives at your own address.
11. **Undo a send.** In the Inbox open "Recap for student" and press Approve and send, then press Undo before the count ends.
    *Afterwards:* the countdown closes and nothing is sent. Write down whether the recap is back in the Inbox: today it is not, and it shows as approved on the meeting's review.
12. **See it in Messages and Activity.** Open Messages, then More → Activity.
    *Afterwards:* Messages opens on a conversation at laptop width, each row shows that person's own initials, and the parent's conversation shows the update as Sent, by email. Activity lists "… logged the meeting …", "Drafts from … are ready for review", "Approved a parent report to …", "Sent a parent report to …", and from step 11 "Approved a meeting recap to …" and "Cancelled a meeting recap to …".

## Templates and scheduling

13. **Assign a task plan.** More → Templates → New template → Task plan. A name and two tasks, one due "after it is assigned". Press Make template. On the student's Overview, under Tasks, press Add → From a template, choose it, and press Add 2 tasks.
    *Afterwards:* the two tasks are on the student's list with the dates the window showed.
14. **Send a template message. (live for the email)** Templates → New template → Message, to the parent, with `{{student_first_name}}` in the English text. Press Make template. On Students tick the student from step 3, press Assign a template in the "1 selected" bar, and choose the message.
    *Afterwards:* the toast "1 draft in the Inbox. Nothing was sent." Open Inbox: the draft has the student's first name filled in. Approve and send it; after the count it is in Messages as Sent.
15. **Schedule a meeting.** On Meetings choose the student in the list, then press Schedule in the header. About, a date next week, a time. Press Schedule.
    *Afterwards:* the meeting is on the Calendar tab and under "Next meeting" on the student's Overview. With Google connected, one event is on your calendar with no guests; if it could not be added, the meeting says "Not on your calendar yet." with Retry, and one press of Retry makes exactly one event.

## The assistant (live)

Open it with the Assistant button or Cmd/Ctrl+J. On a student's page it is that student's thread; anywhere else it is the general one.

16. **Start from an example.** From Today, open the assistant.
    *Afterwards:* three requests as buttons: "What do I have to review?", "Who is falling behind?", "Draft a reminder to a parent about the next task due". Press the first: it fills the box and sends nothing. Send it.
    *Afterwards:* a short answer that matches the Inbox, with chips under it naming the records it read. Nothing new in the Inbox.
17. **Ask it to draft.** On the student's page, ask "Draft a reminder to their parent about the task due soonest."
    *Afterwards:* one or two sentences ending "You can approve it below.", and a card with the message, the parent's name and the channel. Press Approve on the card.
    *Afterwards:* the countdown, then the message in Messages as Sent. The card in the chat says Approved.
18. **Ask it to schedule.** Still on the student, ask "Schedule our next meeting for next week."
    *Afterwards:* a card with two or three times. Choose one and press Approve: exactly one new meeting on Meetings at that time.

## People

19. **Invite a counselor. (live)** Press your name at the bottom of the sidebar → Firm → Invite. A work email, Make invitation link, copy it. Paste the link into the private window, make a password with that address, give a name, and join.
    *Afterwards:* the private window is on Today. Its account menu has no Firm. In the owner's window, Firm → Team lists them as Counselor.
20. **Open the student link.** On the student's page press More → Student link → Create link → Copy link. Open it in the private window (sign out there first).
    *Afterwards:* the student's own page. The top line names your firm and you, above "Hi" and the student's first name. It shows their tasks, next meeting and the recap; a section with nothing in it says what will show there. The address bar shows `/s` with nothing after it. Nothing from your notes is on the page. Tick a task; back in the owner's window the task shows as done by the student after you switch away and back.

## Leaving, failing and cleaning up

21. **Download your data.** Settings → Data → Download my data.
    *Afterwards:* the toast "Your data was downloaded. The zip is in your downloads folder." and a file `platinum-<firm name>-<date>.zip` holding `students.csv`, `parents.csv`, `tasks.csv`, `meetings.csv`, `colleges.csv` and `sent-messages.csv`. Open Students → Import students and choose `students.csv` from the zip: the columns match by themselves and every row is "Already here". Leave without importing.
22. **Save with the network off.** Turn Wi-Fi off. Students → Add student, fill in a first and last name, press Add student.
    *Afterwards:* the form stays open with what you typed and says "The student was not added. There is no connection right now. Check it and try again." Turn Wi-Fi on and press Add student again: the student is added.
23. **Settings and the account menu.**
    *Afterwards:* Settings lists Phone only when the server texts through a phone, and Google only when the server has Google; no section says anything is "not set up". Data has Download my data and Delete all data, and no Reset demo (that shows only on a firm of invented students). The account menu ends with Sign out, then Report a problem when `VITE_CONTACT_EMAIL` is set; pressing it opens an email with the page's address and the version in it.
24. **On a phone.** Open the site on a phone, or narrow the window under 640px.
    *Afterwards:* the bar at the bottom is Today, Inbox, Students, Meetings, More. New is a "+" beside the search icon at the top of every page. A header with several buttons shows its filled one and "More". A row of tabs that does not fit scrolls sideways and no word is cut.
25. **Clean up.** Open the student from step 22 → Profile → "Archive or delete" → Delete and their first name. Type DELETE and press Delete student (only the firm's owner has this; a counselor can archive). Then, to leave an empty firm: Settings → Data → Delete all data, and type the word it asks for.
    *Afterwards:* the student is gone from Students with everything about them; after Delete all data, Today shows Getting started again with nothing ticked.

## If something is off

- A red sentence in a form after pressing its button means the save did not land: what you typed is still there, and the button tries again.
- "The drafts could not be written." means the model was not reached or took too long. The meeting and its notes are saved; `Try again` writes the drafts.
- A message that stays "Queued" past 10 seconds, or shows "Failed", was not sent: the address is not in `SEND_ALLOWLIST`, the counselor who approved it has no Gmail connected, or the dispatcher did not run. Messages shows the reason on the message.
- The assistant answering "Daily assistant limit reached" is the firm's budget (`AGENT_DAILY_LIMIT`).
- "Something went wrong on this page." with Reload: write down the page's name and what you pressed just before.
