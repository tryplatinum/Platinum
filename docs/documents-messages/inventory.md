# Inventory: Messages and Documents before the rebuild

Written before any screen changed, from the components on `main` at `51b5324`. One row for every control, state, message and piece of information a counselor can reach. The rule for the run is that nothing is lost: every row must have a place afterwards.

**Where it lives now** was filled in at the end of each stage. **Seen** is ticked (✓) only after the row was seen working in `preview.html`, by a script that clicks through the screen in a headless browser at 1440 and 390 wide. A row the preview cannot produce (it needs the phone gateway, a failure, or data the sample does not have) says “Read in the code” and why: the control is there and its handler is the old one, but nobody watched it work in this run. Every row has a place. None was left out.

Sources read: `src/screens/counselor/Messages.tsx`, `WeeklyTexts.tsx`, `Documents.tsx`, `student/DocumentsTab.tsx`, `src/components/WeeklyTextSend.tsx`, `OpenInMessages.tsx`, `ApprovalCard.tsx`, `files/FileRow.tsx`, `files/FilingRow.tsx`, `files/UploadWindow.tsx`, `google/DrivePicker.tsx`, `google/DriveFolders.tsx`.

## Messages: the page

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| M1 | "How sending works": a disclosure beside the title. Says approved messages wait 10 seconds, Undo is on the toast, they go through the allowlist, they can be copied by hand, and a "Next daily send" rule sends nothing by itself | Page header | Unchanged, beside the title. It now also says Undo is on the message in its conversation | ✓ |
| M2 | Three tabs: Sent, Weekly texts (count), Scheduled reminders (count). `?tab=weekly` and `?tab=queue` open them | Under the header | Five chips over the conversation list: All, To approve, Scheduled, Weekly texts, Needs attention, each with its count. `?tab=weekly` chooses Weekly texts and `?tab=queue` Scheduled | ✓ |
| M3 | `?tab=rules` goes to Settings, Reminder rules | Redirect | Unchanged | ✓ |

## Messages: Sent

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| S1 | How many messages match | Card header count | The thread's header (“9 sent, 5 not sent yet”) and the counts on the chips | ✓ |
| S2 | Filter by student; `?student=` | Select in the card header | `?student=` narrows the list to that student and their parents, with a chip that clears it. The student page has a “Messages” link that does this. Searching a student's name finds them and their parents. The select is gone | ✓ |
| S3 | Filter by kind (parent report, reminder due soon, reminder late, meeting recap, essay feedback, weekly text); `?kind=` | Select in the card header | “Filter by kind”, a disclosure under the chips holding the same select. It opens by itself when `?kind=` is set and then reads “Kind: Parent report” | ✓ |
| S4 | `?message=<id>` shows that one message, already open | Address | Opens that person's conversation, scrolls to the message and rings it for a moment | ✓ |
| S5 | Empty: "Nothing has been sent yet…" | Card body | The list's empty state, same sentence | Read in the code: the preview's sample always has messages |
| S6 | Empty with filters: "No messages match these filters." and "Clear filters" | Card body | The list's empty state, with “Clear filters”, which clears the search, the chip, the kind and the student | ✓ |
| S7 | Who it went to: name, "Student" or "Parent of <first name>" with a link to the student | Row | The row in the list (“Student”, “Parent of Kevin”) and the thread's header, where the student's name is the link | ✓ |
| S8 | Channel, and the language when it is not English | Pills on the row | The quiet line under each bubble (channel, and language when not English); the header says what the person prefers | ✓ |
| S9 | Kind (a late reminder is red) | Pill on the row | The quiet line under each bubble, in words. A scheduled reminder keeps the coloured pill | ✓ |
| S10 | "You approved" or "Sent by a reminder rule" | Pill on the row | “Sent by a reminder rule” in the quiet line. “You approved” is left out, as the brief asks | ✓ |
| S11 | The note, when there is one ("Sent from your own phone", "Sample message, not sent.", "Parent copy of a reminder") | Pill on the row | The quiet line under the bubble | ✓ |
| S12 | Status in words, counting down during the 10 seconds ("Sending in 8s", "Sent", "Cancelled", "Failed", by-hand wording on a channel that is not connected) | Row | The quiet line under the bubble, in bold; during the hold a countdown line with a bar under the bubble, and “Sending in 8s” on the row in the list | ✓ |
| S13 | When: the full date and time | Row | The time under each bubble and a line per day; the full date and time on hover and on focus of the bubble (its title and its accessible name) | ✓ |
| S14 | One line of the message when closed | Row | The row in the list | ✓ |
| S15 | View / Hide: the whole message, with the student link shown as its placeholder | Row | A bubble always shows the whole message. There is nothing to open | ✓ |
| S16 | The English version beside a message in another language ("English, for you") | Open row | “Show English” in the line under the bubble; `lang` is on the bubble's text | ✓ |
| S17 | Copy for <channel>: copies the text with the student's real link, toast "Copied. Paste it into … yourself." | Open row | The copy button beside each bubble (its name is “Copy the message for Email”) | ✓ with the clipboard stood in for; the headless browser refuses a real copy, which showed S26 |
| S18 | A failed message on a channel Platinum can send on: "Error: …" | Open row | In the status under the bubble: “Failed: <reason>”, in red, and the bubble is outlined in red | ✓ |
| S19 | Retry on a failed message (deliverable channel, not already sent by hand). Queues it again; toast "Queued again. Undo is on the toast." | Row | “Retry” under the failed bubble. Same handler | ✓ |
| S20 | A text waiting for the counselor's phone: "Cancel" | Row | “Cancel” under the bubble | ✓ shown by putting such a row in the store; pressing it needs the phone gateway |
| S21 | While any text waits for the phone, the screen asks the server every 10 seconds, so the row moves on by itself | Sent tab | Unchanged, now on the Messages screen whichever conversation is open | Read in the code: needs the phone gateway |
| S22 | "Not confirmed" warning (`role="alert"`): "Your phone didn't confirm this text…", with "It was sent" and "Send again" | Row | Under the bubble it belongs to, same wording and buttons | ✓ shown; pressing either needs the phone gateway |
| S23 | A text that did not go out through the phone: "…You can send it yourself from this device." with "Open in Messages", which queues a by-hand record and toasts | Row | Under the bubble it belongs to | ✓ |
| S24 | The same, with no phone number on file: "<name> has no phone number on file, so there is nowhere to send this." | Row | Under the bubble it belongs to | ✓ shown by removing the number in the store |
| S25 | A row already answered by a later by-hand send shows no Retry and no by-hand line | Row | Unchanged rule, now `answeredByHand` in `src/lib/conversations.ts`, with a check | ✓ |
| S26 | What went wrong when copying or opening Messages (`role="alert"`) | Row | Under the bubble, right-aligned | ✓ |
| S27 | Undo during the 10 seconds | The toast only (and the approval card it was approved on) | On the bubble during its 10 seconds, calling the same `cancelQueued`. The toast still has it too | ✓ |

## Messages: Weekly texts

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| W1 | How many texts are still to send this week | Tab count and card header | The Weekly texts chip, and the strip above the rows: “8 weekly texts for this week” | ✓ |
| W2 | "One short text per student: next meeting, late tasks, what is due, and their task link. You send each one from your own phone." | Card header | “How weekly texts work”, a disclosure in the strip | ✓ |
| W3 | "Draft all (n)", one at a time; while running "Drafting 3 of 10…", a progress bar and a status line that counts failures; "All drafted" when none is left; a toast at the end | Card header | “Draft all (n)” in the strip, with the same progress line, bar and closing toast. The toast now says “Those conversations say why” | ✓ |
| W4 | "Each week starts on <day> (change the day). Nothing is texted automatically." | Under the header | “How weekly texts work” in the strip | ✓ |
| W5 | "How this works": who appears, the parent copy, the student link placeholder | Disclosure | “How weekly texts work” in the strip | ✓ |
| W6 | Empty: "All of this week's texts are sent or skipped." or "No student needs a text this week…" | Card body | The list's empty state under the Weekly texts chip, same two sentences | Read in the code: the sample always has texts to send |
| W7 | A student with no draft yet: name (link), phone number or "no phone number", "Draft", "Skip this week" | Row | The student's thread, under “Not sent yet”, in a dashed bubble “This week's text”: “Not drafted yet.”, Draft, Skip this week, and “Text to <name> · <number>” | ✓ |
| W8 | "Facts used, computed by Platinum" (count): the lines the text is built from, before and after drafting | Disclosure on the row | Behind “Details” in that bubble | ✓ |
| W9 | "Also tell parent": offered when the student has a parent to copy and a task to tell them about; ticked from the student's setting; names the parent and their channel; disabled while drafting and once the copy is sent | Row | Behind “Details” in that bubble | ✓ |
| W10 | A drafting failure on that row | Row | In the bubble, above “Details” | Read in the code: a draft does not fail in the preview |
| W11 | A drafted text: the AI tag, an edit box (the student link shown as its placeholder), saved when focus leaves | Row | In the bubble | ✓ |
| W12 | "n of 320 characters", and "Too long for one text: shorten it." in red, which also disables sending | Row | In the bubble, under the edit box | ✓ |
| W13 | "Leads with: <task>", whose choice it was, whether it is ahead of a more overdue one, and the AI's reason | Row | Behind “Details” | ✓ |
| W14 | "Used: <thing to remember>" with "Redraft without it" | Row | Behind “Details” | ✓ |
| W15 | "Fixed template, not AI wording." with the reason, when the draft is a placeholder | Row | In the bubble, above the buttons | ✓ |
| W16 | "Copy": copies with the real link, marks the text sent, toast with the 10-second undo | Row | In the bubble | ✓ |
| W17 | "Open in Messages": opens the device's messaging app with number and text, marks it sent | Row | In the bubble | ✓ |
| W18 | "Draft again" | Row | In the bubble | ✓ |
| W19 | "Add a phone number" (a link to the student's profile) in place of Copy and Open in Messages when there is no number | Row | In the bubble, in place of the two buttons | ✓ shown by removing the number in the store |
| W20 | The line under the buttons: what the two buttons do, or "<name> has no phone number on file…" | Row | Behind “Details” | ✓ |
| W21 | "Nothing was copied… This text is not marked sent." (`role="alert"`) | Row | In the bubble | ✓ |
| W22 | The parent copy: "Parent copy · <channel> to <parent>", language, AI tag, "About: <task>" | Under the student's text | Behind “Details and the parent copy” in the student's bubble, and as its own dashed bubble, “Goes with this week's text”, in the parent's thread | ✓ |
| W23 | The parent copy's warnings: "Fixed template, not AI wording." and "Check before sending: …" (`role="alert"`) | Parent copy | With the parent copy, in both places | ✓ |
| W24 | The parent copy's edit box, and a second box for the English version | Parent copy | With the parent copy, in both places | ✓ |
| W25 | "Copy for <channel>": copies, logs the copy as sent on its own, toast. "Copying is your approval of this message on its own. Untick 'Also tell parent' to drop it." | Parent copy | With the parent copy, in both places | ✓ |
| W26 | A sent parent copy: "Logged as sent", who approved it and when, the text and its English | Parent copy | With the parent copy behind “Details”, and under “Done this week” | Read in the code: the copied parent copy was not looked at again afterwards |
| W27 | "Done this week" (count): each text sent ("Sent from your phone", approved by, when) or skipped ("Skipped", "Undo") | Second card | “Done this week”, at the end of the conversation list when the Weekly texts chip is chosen | ✓ |
| W28 | A parent copy still waiting after the student's text is done stays within reach | Done this week | Under “Done this week”, and in the parent's thread until it is decided | ✓ |

## Messages: Scheduled reminders

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| Q1 | How many reminders are due | Tab count | The Scheduled chip, and the strip: “10 reminders scheduled” | ✓ |
| Q2 | Empty: "No reminders are due…" with "See the rules" (Settings) | Card | The list's empty state under the Scheduled chip, with “See the rules” | ✓ shown by switching the rules off in the store |
| Q3 | "To review" (count): "n reminders are in the Inbox for you to approve, from rules set to 'Ask me first'", or that none is waiting; "Review in the Inbox" | First card | A line in the strip: “6 reminders from rules set to ‘Ask me first’ are waiting for your approval.” with “Show what is to approve”, which chooses the To approve chip. Each is then approved in its thread, or in the Inbox as before. The line is not shown when none is waiting | ✓ |
| Q4 | "Next daily send" (count): "Rules set to 'Next daily send'. These wait here until you press the button. Nothing goes out on a timer." | Second card | The strip, same sentence | ✓ |
| Q5 | "Run the daily send now" (with "· 3 of 5" when some must go by hand): queues every reminder Platinum can send; toast with how many are queued and how many are left to copy | Second card | In the strip, same handler and toast | ✓ |
| Q6 | "Nothing is scheduled." | Second card | Not shown: with nothing scheduled the strip has no reminders part, and the Scheduled chip's empty state says no reminders are due | ✓ |
| Q7 | A scheduled reminder: who it goes to, channel, language, kind, the whole text and its English | Row | A dashed bubble in that person's thread, “Scheduled for the next daily send”, with “Show English” | ✓ |
| Q8 | "Next daily send" on a row Platinum can send | Pill on the row | The bubble's label, and “Scheduled” on the row in the list. New on the bubble: “Send now”, which queues that one reminder as the daily send would, and “Skip” (this time, or until turned back on), the Inbox's own skip | ✓ |
| Q9 | On a channel that is not connected: "<channel> is not connected. Copy it and send it yourself." and "Copy for <channel>", which copies, records the approval and toasts; a failed copy says the reminder is not marked approved | Row | In the bubble, in place of “Send now” | ✓ shown by setting a parent rule to “Next daily send” in the store |

## Drafts that are also sends (the approval card, as the Inbox shows it)

These are not on the Messages screen today. They are listed because the new thread shows them, and nothing about them may change.

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| A1 | "Approve and send", or "Copy for <channel>" on a channel that is not connected (never "Approve and send" there), with the "not connected" line | Inbox card | The same card, drawn inside a dashed bubble “Draft to approve” in that person's thread. It is still in the Inbox too, from the same list | ✓ |
| A2 | "Edit", "Discard" (with its confirmation), "Skip" on a reminder ("Skip this time", "Skip until I turn it back on") | Inbox card | The same card | ✓ |
| A3 | Why it cannot be approved (a blank still in the text, a draft that is too long), and cautions | Inbox card | The same card | Read in the code: the sample has no draft with a blank |
| A4 | Source line, "Why:", "Sources:", "Show in English" for an assistant draft in another language | Inbox card | The same card | Read in the code: the sample has no assistant draft |
| A5 | After approving: "Approved. Sending in n seconds." with Undo, on the card | Inbox card | Once approved, the draft leaves “Not sent yet” and is a bubble counting down with Undo; the Inbox's count drops in the same moment | ✓ |

## Documents: the firm-wide screen

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| D1 | "Upload files" | Page header, filled button | “New” in the rail, then “Upload files” | ✓ |
| D2 | "Add from Google Drive", only when Drive is connected and ready | Page header | “New”, then “Add from Google Drive” | ✓ |
| D3 | "Reconnect Google in Settings to add from Drive. Files already imported are not affected." (`role="status"`) | Under the header | Under the places in the rail, same sentence. The Drive entry of “New” is also shown with it, and goes to Settings | ✓ with `google=reconnect` |
| D4 | Drop files anywhere on the screen to upload them | Whole screen | Unchanged: drop anywhere on the browser. Dropped inside a student they are for that student; dropped inside or onto a folder, that folder starts chosen in the filing row | ✓ |
| D5 | Filter by student and by folder (an archived folder says so); "Clear filters"; `?student=`, `?folder=` | Two selects | The places themselves: `?student=` opens that student, `?student=&folder=` that folder, and `?folder=` alone lists that folder across every student. The two selects are gone; the breadcrumb goes back up, and search finds a student or a folder by name | ✓ |
| D6 | "Waiting for you" (count): uploads nobody has filed, each with its filing row; "…on no student's page until someone does."; empty sentences with and without filters | First card | “To file” in the rail (with its count), the card “Waiting for you”, same sentence and the same filing rows | ✓ |
| D7 | "Check these" (count): filed without a person choosing; "Nothing to check." | Second card | “To file”, the card “Check these”. Each file has “It is in the right place” and “Move to” on it | ✓ |
| D8 | "New" (count): filed and not opened; "Opening a file takes it off this list."; empty sentences | Third card | “Recent” in the rail: filed files, newest first, with “New” on one nobody has opened. Its count in the rail is the number that are new | ✓ |
| D9 | While a student's upload is being sorted, the screen looks again every 4 seconds | Whole screen | Unchanged, in the browser | ✓ with `sorting=1` |

## Documents: a student's tab

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| T1 | "Drop files anywhere on this tab, or use the button." and the drop itself, for this student | Top of the tab | A line in the rail: “Drop files anywhere here to upload them.” The drop is unchanged | ✓ |
| T2 | "Add a link": name, link, folder, Cancel, Add; "A link is recorded as it is; nothing is copied from it…" | Button and form | “New”, then “Add a link”: the same fields and sentence, in a window. On the firm-wide screen it also asks which student | ✓ |
| T3 | "Link a Drive folder" (Drive ready) | Button | “New”, then “Link a Drive folder” (inside a student) | ✓ |
| T4 | "Add from Google Drive" (Drive ready) | Button | “New”, then “Add from Google Drive” | ✓ |
| T5 | "Upload files", for this student | Button | “New”, then “Upload files” | ✓ |
| T6 | "Reconnect Google in Settings to add from Drive and to sync linked folders…" | Under the buttons | Under the places in the rail, with “and to sync linked folders” on a student's tab | ✓ with `google=reconnect` |
| T7 | "n documents requested and not received": each task, who owes it, how late or when due, "Remind <name>" opening the reminder composer | Card | Unchanged, above the browser | ✓ |
| T8 | "n uploaded files are waiting to be filed for <name>…" with a link to "Waiting for you" | Banner | In place of the banner: a “To file” card at the top of the student's place, holding the waiting files themselves with the student locked | ✓ |
| T9 | "Check these" for this student, with the folder shown | Card | The same “To file” card inside the student, and “To file” in the rail narrowed to this student | ✓ |
| T10 | "Just added by <name>": the student's uploads still being sorted ("Sorting…") | Card | A card “Just added by <name>” inside the student, same “Sorting…” | ✓ with `sorting=1` |
| T11 | Empty: "No documents for <name> yet…" with "Upload files" | Card | The empty state of the student's place, same sentence. Uploading is “New” | Read in the code: the sample's students all have documents |
| T12 | One card per folder that holds something, in the firm's order, with its count | Cards | The student's place: each folder that holds something is a row (or a card in grid view) with its count, in the firm's order. “Show empty folders” lists the rest | ✓ |
| T13 | "Archived folder: it takes no new files." | Folder card | On the folder's row, and at the top of the folder when it is open | Read in the code: the sample has no archived folder |
| T14 | "Only the firm's owner can open files in this folder." | Folder card | On the folder's row with a lock, and at the top of the folder when it is open | ✓ |
| T15 | "Essay drafts live in the Essays tab. A link a student attaches to a task is listed here too." | Foot of the tab | Unchanged, below the browser | ✓ |
| T16 | A document whose folder cannot be found is not shown at all when the firm has no folders (the blank tab) | Bug | Fixed in Stage 1: such a document shows under the catch-all, or in one plain list when there are no folders. In the browser those are the files listed under the folders | ✓ offline (`test:screens`); the preview always has folders |

## A file's row (both screens, and the Inbox)

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| F1 | Kind: PDF, Photo, Word, Excel, Link, Note | Row | An icon for the kind on each row and card; the kind in words in the grid card and in Details | ✓ |
| F2 | The title. A stored file opens (a preview for a PDF or an image, a download for anything else); a link opens in a new tab; a name-only row is plain text | Row | Double-click or Enter opens a file; so do “Open” in its More menu and “Open” in the toolbar when one file is selected. A link still opens in a new tab. A name-only row opens to its details | ✓ |
| F3 | "New" (never opened), "Check this", "No longer in Drive" | Pills | Tags beside the title, same words | ✓ New and Check this; “No longer in Drive” read in the code |
| F4 | The student (a link to their Documents tab) and the folder, where the list is across students or folders | Row | Columns Student and Folder in flat places (Recent, From Google Drive, search, To file); folded into the line under the name when the list is narrow. The student's name is still the link | ✓ |
| F5 | Who added it and when: "You", "A colleague", the student's first name, "Parent", or "Added through the student link" | Row | Column “Added by” (“Student link” for a file from the link), folded under the name when narrow; in full in Details | ✓ |
| F6 | "Sorted automatically", with the AI's reason on hover | Row | Details panel: “Sorted automatically”, with the AI's reason written out | ✓ |
| F7 | "name only, no file stored" | Row | Under the title: “Name only, no file stored”, or “A link: nothing is stored” | ✓ |
| F8 | "From Google Drive", a link that opens the file there | Row | Details panel (“From Google Drive”, “Open it in Drive”), and “Open in Drive” in the More menu | ✓ |
| F9 | "It is in the right place" on a file to check | Row | On the file wherever it is listed, beside “Move to” | ✓ |
| F10 | "Change…": move to a folder, with "The AI's other suggestions" first, then all open folders, owner-only ones marked | Select on the row | “Move to”: in the More menu, in the toolbar for several files, and by dragging onto a folder. The window lists “The AI's other suggestions” first, then all open folders, owner-only ones marked | ✓ |
| F11 | Moving into an owner-only folder as someone else: "Filed under X. Only the firm's owner can open files in that folder, so it has left your lists." A link cannot be put there by anyone but the owner, and says so | Toast | Same sentences, as the toast after a move (ops.ts keeps the row's own rule) | Read in the code: the preview's owner sees every folder |
| F12 | Rename in place (Save, Cancel, Escape) | Row | “Rename” in the More menu, in a small window | ✓ |
| F13 | Delete: "Delete file" confirmation for a stored file, "Remove from the list" for a link or a name | Row | “Delete” in the More menu and the toolbar, same two confirmations. Several at once: one confirmation naming the count | ✓ |
| F14 | What went wrong (`role="alert"`) | Row | A line above the list (`role="alert"`), naming each file that failed | Read in the code: nothing fails in the preview |
| F15 | Preview: the PDF or image, "Opening…", an error, the original filename, "Download" | Window | The preview window: larger, with Previous, Next and “3 of 12”, the details beside it, and Download. A file that cannot be shown says so and offers Download | ✓ |
| F16 | Opening a file marks it opened, which removes "New" | Behaviour | Unchanged | ✓ |

## Filing a waiting upload (the filing row)

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| R1 | Kind, original filename, size, "From Google Drive" | Row | Unchanged (the filing row is the same component), with an “Open” link added | ✓ |
| R2 | "Suggested: put this under <student>, <folder>, as '<title>'", the AI's reason, "The AI was not sure about this one.", "Choose a student below first: the AI never picks one." | Row | Unchanged | ✓ |
| R3 | "Yes, put it there" | Row | Unchanged | ✓ |
| R4 | "The AI is reading it. You do not have to wait…", or "No suggestion for this file…", or "'Sort files automatically' is off…" | Row | Unchanged | ✓ “No suggestion for this file”; the other two sentences read in the code |
| R5 | Student (type a name; locked when the student is known), Folder (owner-only marked), Title, "Save", "Delete" with its confirmation | Row | Unchanged. The folder a file was dropped into starts chosen | ✓ |
| R6 | "This student already has the same file: '<title>'. Save to keep both, or Delete to skip this one." | Row | Unchanged | Read in the code: none of the sample’s waiting files has the same contents as another |
| R7 | "Filed under <student>, <folder>." or the owner-only sentence | Toast | Unchanged | ✓ |
| R8 | What went wrong (`role="alert"`) | Row | Unchanged | Read in the code: nothing fails in the preview |

## The upload window

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| U1 | "Upload files" or "Upload files for <student>" | Window title | The tray's heading says what is happening (“Adding 3 files…”, “2 to file”, “Everything here is filed”); each filing row says “For <student>.” when the student is fixed | ✓ |
| U2 | A drop area, "Choose files", "PDF, JPEG, PNG, HEIC, Word (.docx) or Excel (.xlsx). Up to 25 MB each." | Window | “New”, then “Upload files”, opens the device's file chooser; its menu entry says which types and “Up to 25 MB each.” Files can still be dropped anywhere on the browser | ✓ |
| U3 | Per file: "Checking…", "Uploading… 40%" with a bar, "Checking the file…" | Window | The tray, per file, same words and the same bar | ✓ |
| U4 | Per file: "<student> already has this exact file: '<title>'." with "Keep both" and "Skip" | Window | The tray, per file, same words and buttons | ✓ |
| U5 | Per file: "Not uploaded. <reason>" (`role="alert"`) with "Retry" and "Remove" | Window | The tray, per file, same words and buttons | ✓ with a file named “broken” |
| U6 | Per file, once uploaded: the filing row (R1 to R8), the student locked when opened from a student | Window | The tray, per file: the same filing row, the student locked when added inside a student, the folder already chosen when added inside a folder | ✓ |
| U7 | Per file, once filed: "Filed under …" (`role="status"`) | Window | The tray, per file, now followed by “Show it in <folder>”, a link to the file's folder | ✓ |
| U8 | "n files have a suggestion you can accept as it stands." with "Yes to all suggestions", when two or more | Window | The tray, same sentence and button. It counts uploads and Drive files together | ✓ |
| U9 | The foot: uploads carry on if the window closes; "n files are not filed yet. If you close now, they wait under 'Waiting for you'…"; "Everything here is filed."; "Nothing is shown on a student's page until you file it." | Window | The tray's foot, same sentences, saying “To file” for “Waiting for you”. Closing with unfiled files also says so in a toast. Uploads carry on while the tray is closed or collapsed, and from screen to screen | ✓ |

## Google Drive

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| G1 | Every Drive control is hidden when the server has no Google settings | Both screens | Unchanged: with no Google on the server, “New” has no Drive entry and the browser no Drive card | ✓ with `google=none` |
| G2 | "Add from Google Drive" is hidden until this person has connected Google | Both screens | Changed as the brief asks: the entry is shown as “Connect Google Drive…” and goes to Settings | ✓ with `google=off` |
| G3 | The files window's explanation: "Choose the files… Platinum can open only those files. PDF, JPEG, PNG, HEIC, Word and Excel up to 25 MB. Google Docs, Sheets and Slides are saved as PDFs. Nothing in Drive is changed." | Window | One line, “You choose the files. Platinum can open only those. Google Docs, Sheets and Slides are saved as PDFs. Nothing in Drive is changed.”, under the Drive entry of “New” until its first use and always at the top of the tray when it holds Drive files. Which types and “25 MB” are said under “Upload files” and in the tray's foot | ✓ |
| G4 | "Choose files": opens Google's Picker, several files at once | Window | “New”, then “Add from Google Drive” opens the Picker at once, with no window before it | ✓ with the preview's stand-in Picker |
| G5 | "Google Picker is not set up on this server." and "Google Picker could not be loaded." | Window | The same two messages, at the top of the tray (`role="alert"`) | ✓ “could not be loaded” with `picker=fail`; “not set up” read in the code |
| G6 | Per file: "Waiting…", "Copying from Drive…", "Added.", "Added. <student> already has a file with the same contents: '<title>'.", "Already imported.", "Not added. <reason>" | Window | The tray, per file: “Waiting…”, “Copying from Drive…”, then the filing row (with the same-contents sentence under it), “Already imported.”, or “Not added. <reason>” with Retry | ✓ except “Not added”, read in the code |
| G7 | "Imported 2 of 3…", "Imported 3 of 3.", "Keep this window open until every file is copied.", "Nothing in Drive was changed.", "Choose more", "Done" | Window | The tray's heading counts what is still being added; “Done” closes it; more files are chosen with “New” again. “Keep this window open” no longer applies: the tray can be collapsed or closed and the copies carry on | ✓ |
| G8 | An imported file is then filed on the Documents screen, under "Waiting for you" (or straight to a student's "Check these" when sorting is automatic) | Another screen | The same tray as an upload: each Drive file gets its filing row there, and is under “To file” if the tray is closed first | ✓ |
| G9 | "Link a Drive folder": its explanation, "Choose a folder", the Picker for one folder; the folder appears at once and its first sync starts | Window | “New”, then “Link a Drive folder” (inside a student): the same window, with one sentence that the card now shares | ✓ with the stand-in Picker |
| G10 | "Linked Drive folders" (count): "Every file in a linked folder is imported for <name> and kept in sync. Nothing in Drive is changed." | Card on the student's tab | Unchanged card. Its sentence now says what the folder picker says: “Files Platinum can see in a linked folder are imported… Platinum can only see files in a linked folder that you also picked, or that Platinum created…” | ✓ |
| G11 | Per folder: name, "Reconnect Google to sync", "Sync stopped", the status sentence (reading, "Imported 12 of 87…", last synced, not synced yet, the two reconnect sentences, the last error), "linked by a colleague" | Card | Unchanged | ✓ name and “Last synced”; the other states read in the code |
| G12 | Per folder: "Open in Drive", "Sync now" / "Syncing…", "Unlink" with its confirmation and toast, a progress bar | Card | Unchanged | ✓ Sync now pressed; Unlink shown |
| G13 | Per folder: "n files were not imported" with the list (names for the person who linked it and the owner, reasons only for others), "n files are no longer in Drive. The stored copies are kept.", "n deleted here are not imported again." with "Import them again" | Card | Unchanged | ✓ shown |
| G14 | "Link another Drive folder" | Card | Unchanged; it opens the same picker as “New”, “Link a Drive folder” | ✓ shown |
| G15 | A sync starts when the tab opens with a folder last synced over 15 minutes ago, and carries on one that was cut off | Behaviour | Unchanged | Read in the code: the stand-in folder was synced five minutes ago, so nothing starts |
