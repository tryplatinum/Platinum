# A stranger's first hour

This is the path a counselor who has never seen Platinum takes on an empty firm: sign up, bring in students, log a meeting with notes, review the drafts, approve them, and see the parent update go out and be recorded. It was driven in the preview on December 3 at 1440px and 390px, once adding a student by hand (run A) and once importing the sample sheet (run B), pressing the buttons a stranger would press. Each step below says what was pressed, what the screen said afterwards, and what a stranger would not understand.

To run it again: `VITE_GOOGLE_PICKER_KEY=preview npx vite --port 5199`, open `http://localhost:5199/preview.html?path=/app/today&empty=1&google=off`, and follow the "Pressed" column. Do not reload during a run: the preview keeps its data in the page. Add `&theme=dark` for dark. The sign-up screen is `preview.html?path=/signup&account=out`.

Three things are different in the preview, and are the founders' to check on the live site:

- **No account is made.** The preview starts already signed in as "Sarah Lindqvist" of an invented firm. Real sign-up, with the confirmation email, was not run.
- **No model.** The drafts in the review are prepared text marked "Sample". On the live site the model writes them from the notes; when it cannot, the review says "The drafts could not be written." with `Try again`.
- **Nothing is sent.** When the ten seconds are over the preview marks the message "Sent" and Activity says "(Preview: nothing left this page.)". A real send from Gmail to an allowed address was not run.

Everyone in the pictures is invented.

**The pictures and the two tables below are from December 3.** The screens changed on December 4 (branch `approve-only`); the path as it is now, with new pictures, is in [`docs/approve-only/`](../approve-only/README.md). What reads differently now:

| On December 3 (below) | Now |
| --- | --- |
| The review's filled button is `Approve and send the rest`, and it asks again in a dialog. | It is `Approve all and send 2 messages` (the count follows), one press, no dialog. Parent update and Recap are open when the review opens. |
| Toasts "Meeting logged. Drafts are ready for your review." and "Approved." | Neither is shown. The review opening, and the row changing, are the sign. |
| "Queued, sends in 9s" in a wide pill at the bottom middle, one for each message. | "Sending in 9s", or "2 messages, sending in 9s" for one press, in a small notification at the bottom left that does not cover a button. Then "Sent to Helen Vale" or "2 messages sent". |
| `Undo` stops the send and the update stays "Approved". | `Undo` stops the send and puts each message back as a draft, in the review and the Inbox. |
| Under the recap: nothing about what the student gets. | "What Nora is sent", with the one line that goes to her. |
| An untitled meeting is "Meeting". | It is "Meeting on Dec 3". |
| Log meeting from Today picks the first student. | With more than one student it starts on "Choose a student" and `Draft follow-ups` is off until one is chosen. |
| Log meeting says "Nothing is sent until you approve." | "Nothing from a meeting is sent until you approve it.", the same sentence as the empty Inbox and the last Getting started row. |
| "Parent report" in Messages and Activity. | "Parent update" everywhere a message's label is read. The student page's "Parent reports" tab keeps its name. |
| Activity: "Sarah Lindqvist  Sarah approved a new task". | One sentence, the name once: "Sarah approved a new task: …". |
| The Getting started list leaves without a word; greyed buttons explain themselves in a tooltip. | It shows once more with every row ticked and "You are set up."; a greyed row says "Add a student first." under it. |
| A meeting logged today shows under Today's Schedule and counts in "Meetings". | It does not. |

## Run A: one student, by hand

| Step | Pressed | The screen said | Pictures | A stranger would not understand |
| --- | --- | --- | --- | --- |
| 1 | Opened `/signup` signed out. | "Start a firm. You will be its owner." Four fields, `Create firm`, then "By creating a firm you agree to the Terms and the Privacy policy." and "Platinum is a free early version." | [1440](path/a-1440-01-sign-up.webp) · [390](path/a-390-01-sign-up.webp) | The amber line "This build has no Supabase settings." is the preview only; it is not on the live site. The preview cannot create an account, so this step is a look, not a press. |
| 2 | Opened Today on the new firm. [Dark at 1440](path/a-1440-02-today-empty-dark.webp), [dark at 390](path/a-390-02-today-empty-dark.webp). | "Getting started, 0 of 5": Add your first student, or import a spreadsheet; Add a parent to them; Connect Google (optional); Log a meeting with your notes; Approve your first draft. Under it, "Or look around with invented students". | [1440](path/a-1440-02-today-empty.webp) · [390](path/a-390-02-today-empty.webp) | `Add parent` and `Log meeting` are greyed until a student exists; the reason ("Add a student first") is a tooltip, which a phone does not show. |
| 3 | `Add student` on row 1. Typed Nora Vale, 2027, Marlow Ridge High School, San Jose, an `example.com` address. "Student prefers to hear from you by" moved to Email by itself, because an email and no phone was typed. | The form "Add a student". | [1440](path/a-1440-03-add-student.webp) · [390](path/a-390-03-add-student.webp) | "Student prefers to hear from you by" starts on Text. A counselor who types only an email and leaves it there gets a student whose messages are drafted as texts with no number to send them to. |
| 4 | `Add student` in the form. | The student's page, on the Overview: "Nora Vale, New, Class of 2027 · Marlow Ridge High School", and a toast, "Nora was added." | [1440](path/a-1440-04-student-added.webp) · [390](path/a-390-04-student-added.webp) | Nothing on the page points at Family as the next step; the Getting started list on Today does. |
| 5 | Today in the sidebar (the bar at the bottom on a phone). | "Getting started, 1 of 5", the first row ticked, and the four numbers (all 0, in grey). | [1440](path/a-1440-05-today-one-ticked.webp) · [390](path/a-390-05-today-one-ticked.webp) |  |
| 6 | `Add parent` on row 2. Typed Helen Vale and an `example.com` address. | Nora's page with the form "Add a parent or guardian" open. | [1440](path/a-1440-06-add-parent.webp) · [390](path/a-390-06-add-parent.webp) | "Reads" is the language messages are written in; "Preferred channel" says "Drafts are written for this channel." |
| 7 | `Add parent` in the form. | Overview, Family: "Helen Vale. Mother · main contact · English · Email" and her address. | [1440](path/a-1440-07-parent-added.webp) · [390](path/a-390-07-parent-added.webp) |  |
| 8 | Today, then `Log meeting` on row 4. Typed four lines of notes. | "Log a meeting. Nora Vale · Not on the schedule · today", the notes box, "Draft from these notes: Everything / Tasks only", "Nothing is sent until you approve.", and the button `Draft follow-ups`. | [1440](path/a-1440-08-log-meeting.webp) · [390](path/a-390-08-log-meeting.webp) | "Not on the schedule" means the meeting was not booked beforehand; `Change` beside it opens the student, the day and what it was about. |
| 9 | `Draft follow-ups`. | Toast: "Meeting logged. Drafts are ready for your review." Meetings opens on Nora: "0 of 4 approved", `Approve and send the rest`, and four parts: Meeting notes (open), Tasks, Parent update, Recap for Nora. | [1440](path/a-1440-09-review.webp) · [390](path/a-390-09-review.webp) | In the preview the drafts are prepared text and carry an amber "Sample"; on the live site the model writes them from the notes and this takes some seconds. The meeting is titled "Meeting" because nothing was typed under About. |
| 10 | `Approve` under Meeting notes, then `Approve` on the Tasks row. | "Approved." twice; "2 of 4 approved"; Parent update opens by itself with the whole message: "To Helen Vale · Email · English". | [1440](path/a-1440-10-notes-and-tasks-approved.webp) · [390](path/a-390-10-notes-and-tasks-approved.webp) | On a phone the "Approved." toasts sit over the open part's buttons for a few seconds. |
| 11 | `Approve and send` under the parent update. | Toast: "Queued, sends in 9s", with `Undo`. "3 of 4 approved". Recap for Nora opens: "To Nora · on Nora's page after you approve". | [1440](path/a-1440-11-parent-update-undo.webp) · [390](path/a-390-11-parent-update-undo.webp) | On a phone the countdown toast covers the next part's `Approve and send` for its ten seconds. The recap says "on Nora's page", but Nora has no page until the counselor makes her a student link; what is sent to her is a short notice, not the recap itself (see "What is left"). |
| 12 | `Approve and send` under the recap, then waited for both countdowns. | The review is replaced by the meeting's record: "Last meeting", the notes, "Tasks 0 of 1 done", "Parent update. Sent to Helen Vale, Dec 3. Read", "Recap for Nora". Nora moves from "To review" to "Not scheduled" in the list. | [1440](path/a-1440-12-all-approved.webp) · [390](path/a-390-12-all-approved.webp) | Nothing says "all done"; the review just becomes the record. |
| 13 | Messages. | Two conversations: Nora Vale (Student) and Helen Vale (Parent of Nora). Nora's is open, because her row has a weekly text waiting. | [1440](path/a-1440-13-messages.webp) · [390](path/a-390-13-messages.webp) | The open conversation is the student's, not the parent update just sent. Its "This week's text … Not drafted" row is something the counselor has not met yet. |
| 13b | The row for Helen Vale. | "Helen Vale. Email · English · Parent of Nora Vale · Replies go to your email." The message in full, "Parent report · Email", and under it "Sent" with the time. | [1440](path/a-1440-13b-parent-update-sent.webp) · [390](path/a-390-13b-parent-update-sent.webp) | It is called "Parent update" in the review and "Parent report" here and in Activity. |
| 14 | More, then Activity. | "7 entries" for today: logged the meeting; drafts ready; approved a new task; approved a parent report; approved a meeting recap; sent a parent report; sent a meeting recap. | [1440](path/a-1440-14-activity.webp) · [390](path/a-390-14-activity.webp) | The two "Sent" lines end "(Preview: nothing left this page.)" in the preview only. A line by the counselor reads "Sarah Lindqvist  Sarah approved a new task", the name twice. On a phone the text column is narrow. |
| 15 | Today. [Dark at 1440](path/a-1440-15-today-done-dark.webp), [dark at 390](path/a-390-15-today-done-dark.webp). | The Getting started list is gone (every required row is ticked). "1 Meetings, 0 To review, 1 Follow-ups, 0 Behind"; Follow-ups lists Nora, "in 3 days", with `Remind`. | [1440](path/a-1440-15-today-done.webp) · [390](path/a-390-15-today-done.webp) | The list leaves without a word. The meeting that was just logged shows under Schedule at "4:00" with `Open`, as if it were still to come. |

## Run B: twelve students from the sample sheet

The sheet is [`sample-caseload.csv`](sample-caseload.csv): twelve invented students at invented schools, with addresses at `example.com`.

| Step | Pressed | The screen said | Pictures | A stranger would not understand |
| --- | --- | --- | --- | --- |
| 1 | Opened Today on the new firm. | As run A, step 2. | [1440](path/b-1440-01-today-empty.webp) · [390](path/b-390-01-today-empty.webp) |  |
| 2 | "or import a spreadsheet" on row 1. | "Import students. Bring your students in from a spreadsheet. The sheet is read in this browser: it is not uploaded or stored." `Choose a file`, "See an example sheet", and a box to paste rows. | [1440](path/b-1440-02-import-start.webp) · [390](path/b-390-02-import-start.webp) |  |
| 3 | `Choose a file`, and chose `docs/first-hour/sample-caseload.csv`. | "Match the columns. 12 students in sample-caseload.csv." Twenty-two columns, each with its first three values and the field it fills, all chosen already. | [1440](path/b-1440-03-match-columns.webp) · [390](path/b-390-03-match-columns.webp) | The list is long; `Continue` stays at the bottom of the window. |
| 4 | `Continue`. | "Review. 12 to import." A table of the twelve, every cell editable, each row ticked. "Nothing is drafted or sent by an import." | [1440](path/b-1440-04-review.webp) · [390](path/b-390-04-review.webp) | On a phone the table scrolls sideways inside its box; only the first two columns show at once. |
| 5 | `Import 12 students`. | "12 students added." with `Undo import` and `See them`, and "Import another sheet". | [1440](path/b-1440-05-imported.webp) · [390](path/b-390-05-imported.webp) |  |
| 6 | `See them`. | Students: "Showing 12 students", `Show all`; each row "Nothing open", "No tasks", "New". | [1440](path/b-1440-06-see-them.webp) · [390](path/b-390-06-see-them.webp) |  |
| 7 | Today. | "Getting started, 2 of 5": the student and parent rows are ticked. | [1440](path/b-1440-07-today-after-import.webp) · [390](path/b-390-07-today-after-import.webp) |  |
| 8 | `Log meeting` on row 4, then `Change`. | The form names the first student, "Naomi Okafor · Not on the schedule · today". `Change` shows Student, Meeting, Held on and About. | [1440](path/b-1440-08-choose-student.webp) · [390](path/b-390-08-choose-student.webp) | With twelve students the form picks one without being asked; the counselor has to press `Change` to pick another. |
| 9 | Typed four lines of notes. | As run A, step 8. | [1440](path/b-1440-09-log-meeting.webp) · [390](path/b-390-09-log-meeting.webp) |  |
| 10 | `Draft follow-ups`. | As run A, step 9, for Naomi; the other eleven are listed under "Not scheduled" with "No meeting yet". | [1440](path/b-1440-10-review.webp) · [390](path/b-390-10-review.webp) |  |
| 11 | `Approve`, `Approve`. | "2 of 4 approved"; the parent update "To Adaeze Okafor · Email · English" is open. | [1440](path/b-1440-11-notes-and-tasks-approved.webp) · [390](path/b-390-11-notes-and-tasks-approved.webp) |  |
| 12 | `Approve and send`. | "Queued, sends in 9s", `Undo`. | [1440](path/b-1440-12-parent-update-undo.webp) · [390](path/b-390-12-parent-update-undo.webp) |  |
| 13 | `Approve and send` under the recap, then waited. | The meeting's record, as run A, step 12. | [1440](path/b-1440-13-all-approved.webp) · [390](path/b-390-13-all-approved.webp) |  |
| 14 | Messages. | Naomi Okafor (Student) and Adaeze Okafor (Parent of Naomi). | [1440](path/b-1440-14-messages.webp) · [390](path/b-390-14-messages.webp) | As run A, step 13. Naomi has a phone number in the sheet, so her recap notice went as a text. |
| 14b | The row for Adaeze Okafor. | The update in full, "Sent". | [1440](path/b-1440-14b-parent-update-sent.webp) · [390](path/b-390-14b-parent-update-sent.webp) |  |
| 15 | More, then Activity. | "8 entries": the seven of run A and "Sarah imported 12 students from a spreadsheet". | [1440](path/b-1440-15-activity.webp) · [390](path/b-390-15-activity.webp) |  |
| 16 | Today. | The list is gone; "1 Meetings, 0 To review, 1 Follow-ups, 0 Behind"; Caseload 12, all New. | [1440](path/b-1440-16-today-done.webp) · [390](path/b-390-16-today-done.webp) |  |

## Fixed because of this walk

- **The preview could not finish the path.** A student typed in by hand got prepared drafts with no parent update, so there was nothing to send. The prepared drafts now include one short update to the student's main parent (in Chinese too when that parent reads Chinese). This changes the preview and the invented sample only; a real student's drafts come from the model.
- **The Log meeting form did not say what its switch was for.** "Everything / Tasks only" now has "Draft from these notes" beside it, and the empty notes box reads "Paste or type what was said and decided." where it read "Notes".
- **"with 1 next steps".** The short notice a student gets when a recap is approved now reads "with 1 next step", and leaves the phrase out when there are none.
- **A wrong graduation year** got the browser's "Please match the requested format." It now adds "A four-digit year, such as 2027".
- **A fault in the page header's buttons** (two buttons sharing one key once a firm has students) was logged in the browser console on Today; it is fixed.
- **The prepared task** read "Send Sarah an update…", naming the sample counselor to every firm. It reads "Send an update on the top-priority task".

- **A new student started on "Text"** even when only an email was typed. The choice now follows what is typed (an email and no phone means Email) until the counselor chooses.
- **After `Add student` the counselor landed on the Profile tab** with no word that it worked. They now land on the Overview, where Family and Log a meeting are, with "Nora was added."
- **The empty Students page still offered "Load the sample"** with no confirm. It now offers "or import a spreadsheet".

## What is left

Fixed since, on branch `approve-only` (see [`docs/approve-only/`](../approve-only/README.md)):

- **Toasts covering the review's buttons on a phone.** Notifications are one small line at the bottom left, above the bar on a phone, and move clear of a filled button.
- **"Parent update" and "Parent report".** It is "Parent update" wherever a message's label is read.
- **The Getting started list leaving without a word.** It shows once with every row ticked and "You are set up."
- **A meeting logged today under Today's Schedule.** Once a meeting has notes it leaves Schedule and the Meetings number.
- **Activity repeating the counselor's name.** Each line is one sentence.
- **Greyed `Add parent` and `Log meeting`.** The reason is a line of text under the row.
- **Undo on a meeting's parent update.** `Undo` puts the update and the recap back as drafts, in the review and the Inbox.
- **What a student is sent when a recap is approved.** The line is on the page under the recap, as "What Nora is sent".
- **"Meeting" as a title.** An untitled meeting is named by its date.
- **The first student chosen in Log meeting.** With more than one student the form asks who.
- **Deleting what a queued message is about.** A parent, task or meeting cannot be deleted while a message about it is still on its way, as a student already could not.

Still as it was:

- **Messages opens the student's conversation first** after this path, because a weekly text is waiting there, not the parent update just sent.
- **Activity on a phone** gives the sentence a narrow column.
- **A student with no link yet has no page to open.** The recap notice says "Open Platinum to see it." whether or not the student has a link. For a founder to decide: hold the notice until the student has a link, or word it differently.

## All 26 routes

Every route was opened twice in the preview, at 1440px and 390px: on the empty firm (`preview.html?empty=1`), and in one page session after importing `sample-caseload.csv` through the import screen, moving between pages without a reload. A script checked each page for a sample student's name, a developer's sentence, a sideways scroll bar, clipped text, a button label on two lines, console errors and how many filled buttons it has; the screenshots were then read by eye.

The student routes use Yuxin Shen from the sample sheet. On the empty firm there is no student, and an address for a student who does not exist opens Students.

| Route | Empty firm | After the import | Fixed |
| --- | --- | --- | --- |
| Today | Getting started, 1 of 5 (Google is connected in the preview), `Add student` filled | Getting started 3 of 5, four zeros in grey, "Nobody is waiting." | Nothing |
| Inbox | "All clear." with what will show here and `Add a student` | "All clear." with the same sentence and `Log meeting` | The page said only "All clear." |
| Students | "No students yet.", what a row will show, `Add student`, "or import a spreadsheet" | 12 rows, "All 12", every count matches | "Load the sample" was still here with no confirm; it is now the import link. Beside the open peek the title sat under the Search field; the title now keeps its width and the buttons wrap |
| Students with the peek | Students (no student to open) | The peek: "No meeting scheduled.", "Nothing open." | As above |
| Student, Overview | Students | "No tasks yet." `Add task`; "No colleges yet." `Add college`; "None scheduled." `Schedule`; both parents under Family | Nothing |
| Student, Meetings | Students | "No meetings yet." `Log a meeting`, `Schedule` | Nothing |
| Student, Documents | Students | "No files for Yuxin yet." with `Upload` | Nothing |
| Student, Essays | Students | "No essays yet." `Add essay` | Nothing |
| Student, Parent reports | Students | "No reports sent yet." `Draft a report` | Nothing |
| Student, Profile | Students | The imported values, the notes, Archive or delete | Nothing |
| Meetings | "No meetings yet.", what will show here, `Add a student` filled | 12 students "No meeting yet", `Log meeting` filled | The empty page had no sentence and no filled button |
| Meetings, Calendar | The same empty page | The week, "0 meetings", 12 not scheduled, each with `Schedule` | Nothing |
| Meetings, Log meeting open | The same empty page | The form, on the first student | Nothing |
| Messages | "No messages yet.", what a row is, `Add a student`; the right pane says "A conversation opens here." | The same without the button; `Write a message` filled | "No messages yet." was said twice, side by side |
| Messages, Queue | "None this week." with what shows here; "0 scheduled" | The same | The sentence |
| Documents | "No files yet.", what goes here and how; `Upload` filled | 12 students, "0 files" each | The sentence |
| Templates | "No templates yet.", three kinds each described, `New template` filled | The same | Nothing |
| Activity | "Nothing has happened yet." and what will be listed | One line: "Sarah imported 12 students from a spreadsheet", "1 entry" | `Load more` showed under a single entry; it now shows only when there can be older ones. The import line named one student as if it were about them |
| Firm | The team, two invitations, "No students yet." under Student sign-ins | 12 students, "No sign-in" | The preview listed the sample students' sign-ins on every firm; it now lists the firm's own students. The empty row says what will show |
| Settings, You | Name and firm name | The same | Nothing |
| Settings, Folders | The firm’s folders | The same | At 390px "Recommendations" broke in the middle of the word; the name now has its own line above its buttons |
| Settings, Google | Drive connected, Gmail and Calendar off, each with `Turn on` | The same | Nothing |
| Settings, Phone | Opens You: the preview has no phone gateway, so the section is not listed | The same | Nothing |
| Settings, Reminders | The six rules | The same | Nothing |
| Settings, Appearance | Theme | The same | Nothing |
| Settings, Data | `Download my data`, `Delete all data`; no "Reset demo" | The same | Nothing |
| Import students | The file box, the paste box, "See an example sheet" | The same | Nothing |

After the fixes the script reports, on all 27 pages in both states and both widths: no sample student's name, no developer's sentence, no sideways scroll bar, no console error. Counts were read by eye against their lists (the roster’s "All 12", Activity’s "1 entry", the Inbox’s 0, Getting started’s "3 of 5", "0 files", "Not scheduled 12") and agree.

### Left as it is

- **Sarah Lindqvist, Alder & Vine College Counseling and the four people on Firm** are the preview's own invented account and team (`preview.tsx`). A real firm shows its own.
- **An address for a student who does not exist opens Students** with no sentence saying so.
- **Settings has no filled button.** Each section saves at once or shows Save once something changed.
- **Activity and the Inbox have no filled button when empty.** Nothing fills Activity by a press; the Inbox's `Add a student` or `Log meeting` is quiet, because its filled button is the one that approves.
- **Settings, Appearance says "Showing dark now"** in the script's browser while the page is light: the preview's `&theme=` sets the page and not the device setting it reports.
- **At 1100px wide the roster cuts long values with an ellipsis** ("4 days l…"); the full text is in the peek.
- **The script's "label on two lines" and "clipped" flags** on the Inbox's two menus, the Documents places and the calendar's days were read by eye and are not faults: each is an icon beside a word, or text for screen readers only.
- **Dark was not swept by the script.** The pages changed here use only shared components and tokens.

## Records: can everything a counselor makes be changed and removed?

Every record a counselor can create, and where on screen it is added, edited, deleted or archived, and undone. "Undo" means a way to put it back after it has gone; "Asks first" means a dialog names what will go before anything does. Nothing in this table sends, queues or drafts a message.

Read from the code and then done in the preview on the sample firm, at 1440px and 390px. Rows marked *new* were gaps before this branch.

| Record | Add | Edit | Delete or archive | Undo |
| --- | --- | --- | --- | --- |
| Student | Students, `Add student`; `Import students`; New menu | Student page, Profile | Archive: Profile, `Archive`, any counselor. Delete: Profile, `Delete` (*new*), the firm's owner only, with the word DELETE typed; the dialog counts the parents, tasks, meetings, colleges, files, notes and messages that go with them. A counselor who is not the owner reads "Only the firm's owner can delete a student. You can archive." | Archive: `Undo` on the toast (*new*), and `Restore` under "Archived" on Students. Delete: No. It removes the stored files too, so there is nothing to put back; archiving is the way to keep the history. An import has its own `Undo import` |
| Parent | Student page, Family, `Add parent` | Student page, Family, the parent's row | The parent's form, `Remove`. Asks first; their open tasks move to the counselor | `Undo` on the toast (*new*): the same parent in the same place, the main contact again if they were, and those tasks theirs again |
| Task | Student page, Tasks, `Add`; `From a template`; approved from a meeting's drafts | The task's details: title, owner, due date, note, document asked for | The task's details, `Delete task`. Asks first | `Undo` on the toast (*new*) |
| Meeting that was held | `Log meeting` | Student page, Meetings, `Edit` (*new*): what it was about and the day. The notes are not edited: the drafts were written from them | Student page, Meetings, `Delete`, on the latest meeting too (*new*; before, only older meetings had it). Asks first; tasks from it are kept | No. Its notes and waiting drafts go with it, and the dialog says so |
| Scheduled meeting | Meetings, `Schedule`; student page | The meeting's form: title, day, time, length, place | The meeting's form, `Cancel this meeting`. Asks first; its calendar event goes too | No. Schedule it again |
| College | Student page, Colleges, `Add college`; from a draft list | The row's status menu and `Edit` | The row's "…" menu, `Remove`. Asks first | `Undo` on the toast (*new*) |
| Thing to remember | Student page, Remember, `Add`; approved from a meeting's drafts | The row's `Edit` (*new*): wording and date | The row's `Delete` | `Undo` on the toast (*new*; before, one press deleted it with no way back) |
| Private notes on a student | Student page, Profile, Notes | The same field, `Save notes` | Clear the field and save | `Cancel` before saving |
| Essay | Student page, Essays | Its editor: text, drafts, feedback | The essay's page, `Delete essay`. Asks first | `Undo` on the toast (*new*) |
| File | `Upload`; a student's Documents; a linked Drive folder | Rename, and move to another folder or student | The file's menu, `Delete`. Asks first: "The file is removed for good" | No. The stored file is removed from storage at once (see below) |
| Folder | Settings, Folders, `Add folder`, owner only | Name, description, who may see it, order | `Archive`; `Restore` brings it back. Never deleted, so files in it keep their place | `Restore` |
| Linked Drive folder | Student page, Documents, the New menu, or `Link another Drive folder` | No. Unlink it and link another | `Unlink`. Asks first; files already imported stay | Link it again |
| Template | Templates, `New template` | The row's `Edit`; `Duplicate` | `Archive`. Asks first; `Bring back` under "Show archived". Never deleted, so tasks and drafts made from it keep their source | `Bring back` |
| Draft made from a template or typed in Write a message | A message template given to students; Messages, `Write a message` | In the Inbox or the thread, `Edit`, before approval | `Discard` | No. Write it again. An approved message has `Undo` for 10 seconds |
| Parent update or report draft | Drafted after a meeting; student page, Parent reports | `Edit`, before approval | `Discard` | No. `Redraft` on the meeting writes new ones |
| Weekly text | Drafted each week | `Edit`, before it is copied or sent | `Skip`, then `Skip this week` | From the skipped row in Messages, Queue |
| Draft college list | Student page, Colleges, `Draft a list` | Keep or leave out each college, change its fit, add one | `Discard draft`. Asks first | No. Draft a new one |
| Reminder skip | Inbox or a thread, `Skip`, once or until turned back on | No. Turn it back on and skip again | Settings, Reminders, "Skipped reminders", `Turn back on` (*new*; before, a skip "until turned back on" could not be turned back on once its toast had closed) | `Undo skip` on the toast for 10 seconds, then the list in Settings |
| Invitation to a counselor | Firm, `Invite`, owner only | `New link` replaces the link | `Revoke`. Asks first | Invite them again |
| Counselor in the firm | Joins from an invitation | `Make owner`, `Step down` | `Remove`. Asks first, and says what happens to messages of theirs still waiting to go | Invite them again |
| Student link | Student page, `Student link`, `Create link` | A new link in place of the old one; the old one stops working | `Revoke` | Create a new link |
| Student sign-in | Firm, Student sign-ins, `Invite` | `New link` | `Turn off`; it can be turned on again | Turn it on again |

### What goes with what

- **Deleting a student** removes their parents, tasks, meetings, colleges, files (from storage first, then the rows), notes, drafts, links, and the record of messages already sent to their family. It is refused while a message about them is still inside its 10-second undo window: the counselor is told to undo it or let it go first, so a delete never decides whether something is sent.
- **Removing a parent** leaves messages already sent to them in Messages, and moves their open tasks to the counselor.
- **Deleting a meeting** keeps the tasks and the things to remember that were approved from it. A parent update from it that was already approved is not changed.
- **Deleting a task** leaves any file that was attached to it in the student's Documents.
- **A failed delete** leaves the record where it was and says so in a sentence, with the reason.

### Gaps that need a migration

None is written. One sentence each on what it would be.

- **Undo for a deleted student.** A `deleted_at` column on `students`, hidden from every read, with the rows and stored files removed for good after a set number of days.
- **Undo for a deleted file.** The same idea for `documents`: a `deleted_at` column and a delayed removal of the object, in place of removing it at once.
- **Deleting a template.** A delete policy on `templates`, with `tasks.template_id` and `message_drafts.template_id` set to null on delete; today a template can only be archived.
- **Deleting a folder.** A delete policy on `document_types` that refuses while any file is in the folder; today a folder can only be archived.
- **A counselor deleting a student they added by mistake.** A rule that lets the member who created a student delete it while it has nothing of its own, which needs a `created_by` column on `students`; today only an owner deletes, and a counselor archives.
- **Editing the notes of a held meeting with a record of the change.** A `transcript_edited_at` column on `meetings`, so a recap approved from the earlier notes can be told from one written after the edit.
