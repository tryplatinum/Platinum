# Drafts, then Approve

Platinum writes drafts and the counselor presses Approve. After a meeting there is one button for everything that was drafted, and `Undo` in the ten seconds puts each message back as a draft. The one exception is a switch the firm's owner turns on, "Send reminders automatically", and it covers reminders from the rules only.

This is that rule driven in the preview on December 3, on an empty firm, at 1440px and 390px, pressing the buttons a stranger would press. The pictures are beside this file, named by width and step (`1440-11-one-approve.webp`). Everyone in them is invented.

To run it again: `VITE_GOOGLE_PICKER_KEY=preview npx vite --port 5199`, open `http://localhost:5199/preview.html?path=/app/today&empty=1&google=off`, and follow the "Pressed" column. Do not reload during a run: the preview keeps its data in the page. Add `&theme=dark` for dark.

Three things are different in the preview, and are the founders' to check on the live site (`docs/CLICK_THROUGH.md`, steps 8 to 12):

- **No model.** The drafts in the review are prepared text marked "Sample".
- **Nothing is sent.** When the ten seconds are over the preview marks the message "Sent", and Activity says "(Preview: nothing left this page.)".
- **A reload empties the preview.** The run that happens when the app loads with the switch on was started by the script instead (step 22). On the live site it is a reload of the page.

## The path

| Step | Pressed | The screen said | Pictures | A stranger would not understand |
| --- | --- | --- | --- | --- |
| 1 | Opened Today on the new firm. [Dark at 1440](1440-dark-01-today-empty.webp), [dark at 390](390-dark-01-today-empty.webp). | "Getting started, 0 of 5". The last row, "Approve your first draft", has a second line: "Nothing from a meeting is sent until you approve it." `Add parent` and `Log meeting` are greyed, each with "Add a student first." under it. | [1440](1440-01-today-empty.webp) · [390](390-01-today-empty.webp) |  |
| 2 | `Add student` on row 1. Typed Nora Vale, 2027, a school, a city and an `example.com` address. | The form "Add a student". "Student prefers to hear from you by" moved to Email by itself. | [1440](1440-02-add-student.webp) · [390](390-02-add-student.webp) |  |
| 3 | `Add student` in the form. | Nora's page on the Overview, and "Nora was added." | [1440](1440-03-student-added.webp) · [390](390-03-student-added.webp) |  |
| 4 | Today, then `Add parent` on row 2. Typed Helen Vale and an `example.com` address. | The form "Add a parent or guardian". | [1440](1440-04-add-parent.webp) · [390](390-04-add-parent.webp) |  |
| 5 | `Add parent` in the form. | Overview, Family: Helen Vale, main contact, English, Email. | [1440](1440-05-parent-added.webp) · [390](390-05-parent-added.webp) |  |
| 6 | Added a second student, Theo Marsh, so that Log meeting has two to choose from. Then Today. | "Getting started, 2 of 5", two rows ticked. | [1440](1440-06-today-two-ticked.webp) · [390](390-06-today-two-ticked.webp) |  |
| 7 | `Log meeting` on row 4. | "Log a meeting. No student chosen · Not on the schedule · today". The Student field reads "Choose a student" and has the focus. `Draft follow-ups` is off, with "Choose a student first." beside it. Under the notes box: "Nothing from a meeting is sent until you approve it." | [1440](1440-07-log-meeting-who.webp) · [390](390-07-log-meeting-who.webp) | "Not on the schedule" means the meeting was not booked beforehand. |
| 8 | Chose Nora Vale and typed three lines of notes. | The top line reads "Nora Vale · Not on the schedule · today" and `Draft follow-ups` can be pressed. | [1440](1440-08-log-meeting-notes.webp) · [390](390-08-log-meeting-notes.webp) |  |
| 9 | `Draft follow-ups`. [Dark at 1440](1440-dark-09-review.webp), [dark at 390](390-dark-09-review.webp). | Meetings opens on Nora's review, with no toast. "0 of 4 approved". Meeting notes, Parent update and Recap for Nora are open with their whole text; Tasks is closed. The one filled button: `Approve all and send 2 messages`. The meeting is "Meeting on Dec 3". The Inbox number is 4. | [1440](1440-09-review.webp) · [390](390-09-review.webp) | In the preview the drafts carry an amber "Sample". On a phone the parent update and the recap are below the first screen; the button is at the top. |
| 10 | Scrolled down the review. [Dark at 1440](1440-dark-10-review-what-is-sent.webp), [dark at 390](390-dark-10-review-what-is-sent.webp). | Under the recap: "What Nora is sent · Email. Hi Nora, your recap from “Meeting on Dec 3” is ready, with 1 next step. Open Platinum to see it." | [1440](1440-10-review-what-is-sent.webp) · [390](390-10-review-what-is-sent.webp) | The recap's own header still says "On Nora's page once you approve". Nora has no page until the counselor makes her a student link, and the notice says "Open Platinum" either way. |
| 11 | `Approve all and send 2 messages`. | No dialog. One small notification at the bottom left: "2 messages, sending in 10s" with `Undo`. The review becomes the meeting's record ("Last meeting"). | [1440](1440-11-one-approve.webp) · [390](390-11-one-approve.webp) | The record already says "Parent update. Sent to Helen Vale, Dec 3." while the ten seconds are still counting. |
| 12 | `Undo` on the notification. | Nothing is sent. The review is back: "2 of 4 approved" (the notes and the task stay approved), Parent update and Recap open and waiting, and the button reads `Approve all and send 2 messages` again. The Inbox number is 2. | [1440](1440-12-after-undo.webp) · [390](390-12-after-undo.webp) |  |
| 13 | Inbox. | "All 2, To send 2": "Parent update, To Helen Vale · Email" and "Recap for student, To Nora · Email", each with its text. | [1440](1440-13-inbox-both-back.webp) · [390](390-13-inbox-both-back.webp) |  |
| 14 | Meetings, then `Approve all and send 2 messages` again. | "2 messages, sending in 10s" with `Undo`. | [1440](1440-14-approve-again.webp) · [390](390-14-approve-again.webp) |  |
| 15 | Waited ten seconds. | "2 messages, sending now", then "2 messages sent" with `View`, for a few seconds. | [1440](1440-15-two-sent.webp) · [390](390-15-two-sent.webp) | For a moment both lines show, one above the other. |
| 16 | Messages. | Two conversations, Helen Vale (Parent of Nora) and Nora Vale (Student). At 1440px Helen's is open. | [1440](1440-16-messages.webp) · [390](390-16-messages.webp) | Nora's row shows "This week's text is not drafted yet. · Weekly text", not the recap she was just sent. |
| 17 | The row for Helen Vale. | "Parent update · Email", the message in full once, "Sent" and the time. No cancelled copy from step 12. | [1440](1440-17-thread-parent.webp) · [390](390-17-thread-parent.webp) |  |
| 18 | More, then Activity. | "11 entries", each one sentence: "Sarah logged the meeting “Meeting on Dec 3”.", "Drafts from “Meeting on Dec 3” are ready for review.", "Sarah approved a new task: …", then for the parent update and for the recap: "Sarah approved … to …", "Sarah cancelled … to …", "Sarah approved … to …" again, and "Platinum sent … to …". | [1440](1440-18-activity.webp) · [390](390-18-activity.webp) | The "sent" lines end "(Preview: nothing left this page.)" in the preview only. On a phone the sentence has a narrow column. |

## The switch

| Step | Pressed | The screen said | Pictures | A stranger would not understand |
| --- | --- | --- | --- | --- |
| 19 | Settings, Reminders. | "Send reminders automatically", off. "Reminders are drafted for you. Nothing is sent until you approve it." Five rules, each an on/off with its days. | [1440](1440-19-reminders-off.webp) · [390](390-19-reminders-off.webp) |  |
| 20 | The switch. | "Send reminders automatically? Reminders will be sent without your approval. You can undo each one for 10 seconds, and turn this off at any time." `Cancel`, `Turn on`. | [1440](1440-20-reminders-confirm.webp) · [390](390-20-reminders-confirm.webp) |  |
| 21 | `Turn on`. | The switch is on. "Reminders from the rules below are sent without asking, while you or a teammate has Platinum open. Messages written after a meeting always wait for you." Nothing is sent at this moment. | [1440](1440-21-reminders-on.webp) · [390](390-21-reminders-on.webp) | "While you or a teammate has Platinum open" is the whole schedule: a reminder goes when someone loads the app, and once an hour while it stays open. Nothing goes overnight with every tab closed. |
| 22 | Nora's page, Tasks, `Add`, `Add task`: "Send the activities list", owner Nora, due tomorrow. Then the load run (a reload, on the live site). | The task is on her list. | [1440](1440-22-task-due-tomorrow.webp) · [390](390-22-task-due-tomorrow.webp) |  |
| 23 | Nothing: the reminder goes by itself. | "Sending in 10s" with `Undo`. | [1440](1440-23-reminder-going.webp) · [390](390-23-reminder-going.webp) | The notification does not say what is being sent or to whom until it has gone. |
| 24 | Waited ten seconds. | "Reminder sent to Nora Vale automatically" with `View`. | [1440](1440-24-reminder-sent.webp) · [390](390-24-reminder-sent.webp) |  |
| 25 | Messages, Queue. | Under Reminders: "Reminders from your rules are sent without asking while Platinum is open." and "To Nora Vale. Reminder: due soon · Send the activities list. Sent automatically today". No "Send now" and no "scheduled" strip. | [1440](1440-25-queue-on.webp) · [390](390-25-queue-on.webp) |  |
| 26 | Settings, Reminders, the switch again. | It turns off without asking. "Reminders are drafted for you. Nothing is sent until you approve it." | [1440](1440-26-reminders-off-again.webp) · [390](390-26-reminders-off-again.webp) |  |
| 27 | A second task for Nora due tomorrow, then Inbox. | Nothing is sent. "All 1": "Reminder, To Nora Vale · Email. Hi Nora, a reminder that “Ask Ms. Ortega for a recommendation” is due tomorrow (Dec 4). Reply here if you are stuck." with `Approve and send` and `Skip`. | [1440](1440-27-reminder-draft.webp) · [390](390-27-reminder-draft.webp) | There is no `Edit` on a reminder (see "What is left"). |
| 28 | Today. | The Getting started list shown once more with its four required rows ticked and "You are set up.", with `Hide`. "0 Meetings, 1 To review, 1 Follow-ups, 0 Behind". The meeting logged today is not under Schedule. | [1440](1440-28-today-after.webp) · [390](390-28-today-after.webp) |  |

At both widths no notification sat over a button, there was no sideways scroll, and the browser logged no error.

## Found and fixed on the way

- **With the switch on, a reminder to someone with no number or address was queued anyway.** A student added with no phone has "Text" as their channel; their reminder was queued by the load run and could only have failed on the live site. A reminder is now sent without asking only when its recipient has a number or address for their channel. Otherwise it stays a draft in the Inbox, as a WeChat or LINE reminder does. (`src/lib/reminders.ts`, `src/lib/delivery.ts`, one new offline check.)

- **A reminder draft had no `Edit`.** It now has `Edit` beside `Approve and send` and `Skip`, with both languages for a parent who reads Chinese. The reworded text is kept on this device until the reminder goes, and the switch never sends a reminder that is being reworded.
- **A rule reminder was headed "Drafted by the assistant".** The card now says "From your reminder rules".
- **The meeting's record said "Sent to Helen Vale" during the ten seconds.** It reads "Approved. Sending to Helen Vale." until the message has gone, and says so when it was not sent. Picture 11 was taken before this.
- **The recap said where it goes twice.** It now reads "On Nora's page once you approve", then "What Nora is sent" with the channel, or that nothing is sent when there is no address.

## What is left

- **The countdown for an automatic reminder does not name it.** "Sending in 10s" could be anything; the name comes only with "Reminder sent to … automatically".
- **Messages shows the student's weekly-text line on their row** after a recap was sent to them.
- **Two teammates' browsers loading in the same second** with the switch on could each queue the same reminder. The browser asks the database first; closing the gap fully is a change to how the server queues, which this branch did not touch.

Not seen here: a real model, a real send, the hourly run (only the load run), a counselor who is not the owner pressing the switch, and `Undo` pressed on an automatic reminder.

## Part D

The assistant now keeps a picture of how the signed-in counselor works, counted by code from the firm's own records, and uses it to bring up one thing at a time with the next step ready. Most of the time it says nothing. None of this exists until the migration `20261214000001_counselor_profile` is pushed: without it there is no "How I work" section, nothing is counted and Today has no line.

What the preview shows, on the sample firm with an invented history (`/preview.html?path=/app/today`; add `&profile=empty` for a new firm, `&profile=sample` for a day with five meetings):

| Picture | What it shows |
| --- | --- |
| [Today's line](d-1440-01-today-line.webp) · [phone](d-390-01-today-line.webp) · [dark](d-1440-02-today-line-dark.webp) | "3 students have a deadline on Dec 8, and Emily has nothing due before it." with `Add a task`, `Later` and "…" |
| [Add a task](d-1440-03-add-a-task.webp) | After the button: that student's page with the task form open |
| [No parent update](d-1440-04-no-parent-update.webp) | "Sophia's meeting on Nov 30 has no parent update; you send one after most meetings." with `Draft an update` |
| [Propose times](d-1440-06-propose-times.webp) | The assistant open on the student's thread with the request in the box, not sent |
| [The menu](d-1440-07-line-menu.webp) | `Not useful` and `Stop these` |
| [Stop these](d-1440-08-stop-these.webp) | The line gone, and "Stopped. Turn it back on in Settings, How I work." with `Undo` |
| [How I work](d-1440-09-how-i-work-stopped.webp) | A kind that stopped by itself after three dismissals, with `Turn back on` |
| [A new firm](d-1440-10-new-firm-no-line.webp) | Today with no line at all |
| [A full day](d-1440-11-full-day.webp) · [as a notification](d-1440-13-full-day-notification.webp) | "Tomorrow has 5 meetings, and 1 has a brief." with `Prepare briefs` |

Never seen, because the model was not called: whether drafts take on the counselor's pasted voice, what the model answers when asked for something the counselor said they would do, and the assistant's "Also…" line. Also not seen: a real database for the three new tables (their rules are proved in the offline Postgres), and the assistant receiving what was noticed in a browser.

Known gaps: Today may repeat something the assistant already brought up, because nothing records that it did. `Draft an update` opens the Parent reports tab, where `Draft a report` is one more press.
