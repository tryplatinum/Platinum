# Inventory: Messages and Documents before the rebuild

Written before any screen changed, from the components on `main` at `51b5324`. One row for every control, state, message and piece of information a counselor can reach. The rule for the run is that nothing is lost: every row must have a place afterwards.

**Where it lives now** is filled in at the end of each stage. **Seen** is ticked only after the row was seen working in `preview.html`. A row that could only be read in the code, because the preview cannot produce it, says so.

Sources read: `src/screens/counselor/Messages.tsx`, `WeeklyTexts.tsx`, `Documents.tsx`, `student/DocumentsTab.tsx`, `src/components/WeeklyTextSend.tsx`, `OpenInMessages.tsx`, `ApprovalCard.tsx`, `files/FileRow.tsx`, `files/FilingRow.tsx`, `files/UploadWindow.tsx`, `google/DrivePicker.tsx`, `google/DriveFolders.tsx`.

## Messages: the page

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| M1 | "How sending works": a disclosure beside the title. Says approved messages wait 10 seconds, Undo is on the toast, they go through the allowlist, they can be copied by hand, and a "Next daily send" rule sends nothing by itself | Page header |  |  |
| M2 | Three tabs: Sent, Weekly texts (count), Scheduled reminders (count). `?tab=weekly` and `?tab=queue` open them | Under the header |  |  |
| M3 | `?tab=rules` goes to Settings, Reminder rules | Redirect |  |  |

## Messages: Sent

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| S1 | How many messages match | Card header count |  |  |
| S2 | Filter by student; `?student=` | Select in the card header |  |  |
| S3 | Filter by kind (parent report, reminder due soon, reminder late, meeting recap, essay feedback, weekly text); `?kind=` | Select in the card header |  |  |
| S4 | `?message=<id>` shows that one message, already open | Address |  |  |
| S5 | Empty: "Nothing has been sent yet…" | Card body |  |  |
| S6 | Empty with filters: "No messages match these filters." and "Clear filters" | Card body |  |  |
| S7 | Who it went to: name, "Student" or "Parent of <first name>" with a link to the student | Row |  |  |
| S8 | Channel, and the language when it is not English | Pills on the row |  |  |
| S9 | Kind (a late reminder is red) | Pill on the row |  |  |
| S10 | "You approved" or "Sent by a reminder rule" | Pill on the row |  |  |
| S11 | The note, when there is one ("Sent from your own phone", "Sample message, not sent.", "Parent copy of a reminder") | Pill on the row |  |  |
| S12 | Status in words, counting down during the 10 seconds ("Sending in 8s", "Sent", "Cancelled", "Failed", by-hand wording on a channel that is not connected) | Row |  |  |
| S13 | When: the full date and time | Row |  |  |
| S14 | One line of the message when closed | Row |  |  |
| S15 | View / Hide: the whole message, with the student link shown as its placeholder | Row |  |  |
| S16 | The English version beside a message in another language ("English, for you") | Open row |  |  |
| S17 | Copy for <channel>: copies the text with the student's real link, toast "Copied. Paste it into … yourself." | Open row |  |  |
| S18 | A failed message on a channel Platinum can send on: "Error: …" | Open row |  |  |
| S19 | Retry on a failed message (deliverable channel, not already sent by hand). Queues it again; toast "Queued again. Undo is on the toast." | Row |  |  |
| S20 | A text waiting for the counselor's phone: "Cancel" | Row |  |  |
| S21 | While any text waits for the phone, the screen asks the server every 10 seconds, so the row moves on by itself | Sent tab |  |  |
| S22 | "Not confirmed" warning (`role="alert"`): "Your phone didn't confirm this text…", with "It was sent" and "Send again" | Row |  |  |
| S23 | A text that did not go out through the phone: "…You can send it yourself from this device." with "Open in Messages", which queues a by-hand record and toasts | Row |  |  |
| S24 | The same, with no phone number on file: "<name> has no phone number on file, so there is nowhere to send this." | Row |  |  |
| S25 | A row already answered by a later by-hand send shows no Retry and no by-hand line | Row |  |  |
| S26 | What went wrong when copying or opening Messages (`role="alert"`) | Row |  |  |
| S27 | Undo during the 10 seconds | The toast only (and the approval card it was approved on) |  |  |

## Messages: Weekly texts

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| W1 | How many texts are still to send this week | Tab count and card header |  |  |
| W2 | "One short text per student: next meeting, late tasks, what is due, and their task link. You send each one from your own phone." | Card header |  |  |
| W3 | "Draft all (n)", one at a time; while running "Drafting 3 of 10…", a progress bar and a status line that counts failures; "All drafted" when none is left; a toast at the end | Card header |  |  |
| W4 | "Each week starts on <day> (change the day). Nothing is texted automatically." | Under the header |  |  |
| W5 | "How this works": who appears, the parent copy, the student link placeholder | Disclosure |  |  |
| W6 | Empty: "All of this week's texts are sent or skipped." or "No student needs a text this week…" | Card body |  |  |
| W7 | A student with no draft yet: name (link), phone number or "no phone number", "Draft", "Skip this week" | Row |  |  |
| W8 | "Facts used, computed by Platinum" (count): the lines the text is built from, before and after drafting | Disclosure on the row |  |  |
| W9 | "Also tell parent": offered when the student has a parent to copy and a task to tell them about; ticked from the student's setting; names the parent and their channel; disabled while drafting and once the copy is sent | Row |  |  |
| W10 | A drafting failure on that row | Row |  |  |
| W11 | A drafted text: the AI tag, an edit box (the student link shown as its placeholder), saved when focus leaves | Row |  |  |
| W12 | "n of 320 characters", and "Too long for one text: shorten it." in red, which also disables sending | Row |  |  |
| W13 | "Leads with: <task>", whose choice it was, whether it is ahead of a more overdue one, and the AI's reason | Row |  |  |
| W14 | "Used: <thing to remember>" with "Redraft without it" | Row |  |  |
| W15 | "Fixed template, not AI wording." with the reason, when the draft is a placeholder | Row |  |  |
| W16 | "Copy": copies with the real link, marks the text sent, toast with the 10-second undo | Row |  |  |
| W17 | "Open in Messages": opens the device's messaging app with number and text, marks it sent | Row |  |  |
| W18 | "Draft again" | Row |  |  |
| W19 | "Add a phone number" (a link to the student's profile) in place of Copy and Open in Messages when there is no number | Row |  |  |
| W20 | The line under the buttons: what the two buttons do, or "<name> has no phone number on file…" | Row |  |  |
| W21 | "Nothing was copied… This text is not marked sent." (`role="alert"`) | Row |  |  |
| W22 | The parent copy: "Parent copy · <channel> to <parent>", language, AI tag, "About: <task>" | Under the student's text |  |  |
| W23 | The parent copy's warnings: "Fixed template, not AI wording." and "Check before sending: …" (`role="alert"`) | Parent copy |  |  |
| W24 | The parent copy's edit box, and a second box for the English version | Parent copy |  |  |
| W25 | "Copy for <channel>": copies, logs the copy as sent on its own, toast. "Copying is your approval of this message on its own. Untick 'Also tell parent' to drop it." | Parent copy |  |  |
| W26 | A sent parent copy: "Logged as sent", who approved it and when, the text and its English | Parent copy |  |  |
| W27 | "Done this week" (count): each text sent ("Sent from your phone", approved by, when) or skipped ("Skipped", "Undo") | Second card |  |  |
| W28 | A parent copy still waiting after the student's text is done stays within reach | Done this week |  |  |

## Messages: Scheduled reminders

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| Q1 | How many reminders are due | Tab count |  |  |
| Q2 | Empty: "No reminders are due…" with "See the rules" (Settings) | Card |  |  |
| Q3 | "To review" (count): "n reminders are in the Inbox for you to approve, from rules set to 'Ask me first'", or that none is waiting; "Review in the Inbox" | First card |  |  |
| Q4 | "Next daily send" (count): "Rules set to 'Next daily send'. These wait here until you press the button. Nothing goes out on a timer." | Second card |  |  |
| Q5 | "Run the daily send now" (with "· 3 of 5" when some must go by hand): queues every reminder Platinum can send; toast with how many are queued and how many are left to copy | Second card |  |  |
| Q6 | "Nothing is scheduled." | Second card |  |  |
| Q7 | A scheduled reminder: who it goes to, channel, language, kind, the whole text and its English | Row |  |  |
| Q8 | "Next daily send" on a row Platinum can send | Pill on the row |  |  |
| Q9 | On a channel that is not connected: "<channel> is not connected. Copy it and send it yourself." and "Copy for <channel>", which copies, records the approval and toasts; a failed copy says the reminder is not marked approved | Row |  |  |

## Drafts that are also sends (the approval card, as the Inbox shows it)

These are not on the Messages screen today. They are listed because the new thread shows them, and nothing about them may change.

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| A1 | "Approve and send", or "Copy for <channel>" on a channel that is not connected (never "Approve and send" there), with the "not connected" line | Inbox card |  |  |
| A2 | "Edit", "Discard" (with its confirmation), "Skip" on a reminder ("Skip this time", "Skip until I turn it back on") | Inbox card |  |  |
| A3 | Why it cannot be approved (a blank still in the text, a draft that is too long), and cautions | Inbox card |  |  |
| A4 | Source line, "Why:", "Sources:", "Show in English" for an assistant draft in another language | Inbox card |  |  |
| A5 | After approving: "Approved. Sending in n seconds." with Undo, on the card | Inbox card |  |  |

## Documents: the firm-wide screen

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| D1 | "Upload files" | Page header, filled button |  |  |
| D2 | "Add from Google Drive", only when Drive is connected and ready | Page header |  |  |
| D3 | "Reconnect Google in Settings to add from Drive. Files already imported are not affected." (`role="status"`) | Under the header |  |  |
| D4 | Drop files anywhere on the screen to upload them | Whole screen |  |  |
| D5 | Filter by student and by folder (an archived folder says so); "Clear filters"; `?student=`, `?folder=` | Two selects |  |  |
| D6 | "Waiting for you" (count): uploads nobody has filed, each with its filing row; "…on no student's page until someone does."; empty sentences with and without filters | First card |  |  |
| D7 | "Check these" (count): filed without a person choosing; "Nothing to check." | Second card |  |  |
| D8 | "New" (count): filed and not opened; "Opening a file takes it off this list."; empty sentences | Third card |  |  |
| D9 | While a student's upload is being sorted, the screen looks again every 4 seconds | Whole screen |  |  |

## Documents: a student's tab

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| T1 | "Drop files anywhere on this tab, or use the button." and the drop itself, for this student | Top of the tab |  |  |
| T2 | "Add a link": name, link, folder, Cancel, Add; "A link is recorded as it is; nothing is copied from it…" | Button and form |  |  |
| T3 | "Link a Drive folder" (Drive ready) | Button |  |  |
| T4 | "Add from Google Drive" (Drive ready) | Button |  |  |
| T5 | "Upload files", for this student | Button |  |  |
| T6 | "Reconnect Google in Settings to add from Drive and to sync linked folders…" | Under the buttons |  |  |
| T7 | "n documents requested and not received": each task, who owes it, how late or when due, "Remind <name>" opening the reminder composer | Card |  |  |
| T8 | "n uploaded files are waiting to be filed for <name>…" with a link to "Waiting for you" | Banner |  |  |
| T9 | "Check these" for this student, with the folder shown | Card |  |  |
| T10 | "Just added by <name>": the student's uploads still being sorted ("Sorting…") | Card |  |  |
| T11 | Empty: "No documents for <name> yet…" with "Upload files" | Card |  |  |
| T12 | One card per folder that holds something, in the firm's order, with its count | Cards |  |  |
| T13 | "Archived folder: it takes no new files." | Folder card |  |  |
| T14 | "Only the firm's owner can open files in this folder." | Folder card |  |  |
| T15 | "Essay drafts live in the Essays tab. A link a student attaches to a task is listed here too." | Foot of the tab |  |  |
| T16 | A document whose folder cannot be found is not shown at all when the firm has no folders (the blank tab) | Bug |  |  |

## A file's row (both screens, and the Inbox)

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| F1 | Kind: PDF, Photo, Word, Excel, Link, Note | Row |  |  |
| F2 | The title. A stored file opens (a preview for a PDF or an image, a download for anything else); a link opens in a new tab; a name-only row is plain text | Row |  |  |
| F3 | "New" (never opened), "Check this", "No longer in Drive" | Pills |  |  |
| F4 | The student (a link to their Documents tab) and the folder, where the list is across students or folders | Row |  |  |
| F5 | Who added it and when: "You", "A colleague", the student's first name, "Parent", or "Added through the student link" | Row |  |  |
| F6 | "Sorted automatically", with the AI's reason on hover | Row |  |  |
| F7 | "name only, no file stored" | Row |  |  |
| F8 | "From Google Drive", a link that opens the file there | Row |  |  |
| F9 | "It is in the right place" on a file to check | Row |  |  |
| F10 | "Change…": move to a folder, with "The AI's other suggestions" first, then all open folders, owner-only ones marked | Select on the row |  |  |
| F11 | Moving into an owner-only folder as someone else: "Filed under X. Only the firm's owner can open files in that folder, so it has left your lists." A link cannot be put there by anyone but the owner, and says so | Toast |  |  |
| F12 | Rename in place (Save, Cancel, Escape) | Row |  |  |
| F13 | Delete: "Delete file" confirmation for a stored file, "Remove from the list" for a link or a name | Row |  |  |
| F14 | What went wrong (`role="alert"`) | Row |  |  |
| F15 | Preview: the PDF or image, "Opening…", an error, the original filename, "Download" | Window |  |  |
| F16 | Opening a file marks it opened, which removes "New" | Behaviour |  |  |

## Filing a waiting upload (the filing row)

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| R1 | Kind, original filename, size, "From Google Drive" | Row |  |  |
| R2 | "Suggested: put this under <student>, <folder>, as '<title>'", the AI's reason, "The AI was not sure about this one.", "Choose a student below first: the AI never picks one." | Row |  |  |
| R3 | "Yes, put it there" | Row |  |  |
| R4 | "The AI is reading it. You do not have to wait…", or "No suggestion for this file…", or "'Sort files automatically' is off…" | Row |  |  |
| R5 | Student (type a name; locked when the student is known), Folder (owner-only marked), Title, "Save", "Delete" with its confirmation | Row |  |  |
| R6 | "This student already has the same file: '<title>'. Save to keep both, or Delete to skip this one." | Row |  |  |
| R7 | "Filed under <student>, <folder>." or the owner-only sentence | Toast |  |  |
| R8 | What went wrong (`role="alert"`) | Row |  |  |

## The upload window

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| U1 | "Upload files" or "Upload files for <student>" | Window title |  |  |
| U2 | A drop area, "Choose files", "PDF, JPEG, PNG, HEIC, Word (.docx) or Excel (.xlsx). Up to 25 MB each." | Window |  |  |
| U3 | Per file: "Checking…", "Uploading… 40%" with a bar, "Checking the file…" | Window |  |  |
| U4 | Per file: "<student> already has this exact file: '<title>'." with "Keep both" and "Skip" | Window |  |  |
| U5 | Per file: "Not uploaded. <reason>" (`role="alert"`) with "Retry" and "Remove" | Window |  |  |
| U6 | Per file, once uploaded: the filing row (R1 to R8), the student locked when opened from a student | Window |  |  |
| U7 | Per file, once filed: "Filed under …" (`role="status"`) | Window |  |  |
| U8 | "n files have a suggestion you can accept as it stands." with "Yes to all suggestions", when two or more | Window |  |  |
| U9 | The foot: uploads carry on if the window closes; "n files are not filed yet. If you close now, they wait under 'Waiting for you'…"; "Everything here is filed."; "Nothing is shown on a student's page until you file it." | Window |  |  |

## Google Drive

| Id | What a counselor can see or do | Where it was | Where it lives now | Seen |
| --- | --- | --- | --- | --- |
| G1 | Every Drive control is hidden when the server has no Google settings | Both screens |  |  |
| G2 | "Add from Google Drive" is hidden until this person has connected Google | Both screens |  |  |
| G3 | The files window's explanation: "Choose the files… Platinum can open only those files. PDF, JPEG, PNG, HEIC, Word and Excel up to 25 MB. Google Docs, Sheets and Slides are saved as PDFs. Nothing in Drive is changed." | Window |  |  |
| G4 | "Choose files": opens Google's Picker, several files at once | Window |  |  |
| G5 | "Google Picker is not set up on this server." and "Google Picker could not be loaded." | Window |  |  |
| G6 | Per file: "Waiting…", "Copying from Drive…", "Added.", "Added. <student> already has a file with the same contents: '<title>'.", "Already imported.", "Not added. <reason>" | Window |  |  |
| G7 | "Imported 2 of 3…", "Imported 3 of 3.", "Keep this window open until every file is copied.", "Nothing in Drive was changed.", "Choose more", "Done" | Window |  |  |
| G8 | An imported file is then filed on the Documents screen, under "Waiting for you" (or straight to a student's "Check these" when sorting is automatic) | Another screen |  |  |
| G9 | "Link a Drive folder": its explanation, "Choose a folder", the Picker for one folder; the folder appears at once and its first sync starts | Window |  |  |
| G10 | "Linked Drive folders" (count): "Every file in a linked folder is imported for <name> and kept in sync. Nothing in Drive is changed." | Card on the student's tab |  |  |
| G11 | Per folder: name, "Reconnect Google to sync", "Sync stopped", the status sentence (reading, "Imported 12 of 87…", last synced, not synced yet, the two reconnect sentences, the last error), "linked by a colleague" | Card |  |  |
| G12 | Per folder: "Open in Drive", "Sync now" / "Syncing…", "Unlink" with its confirmation and toast, a progress bar | Card |  |  |
| G13 | Per folder: "n files were not imported" with the list (names for the person who linked it and the owner, reasons only for others), "n files are no longer in Drive. The stored copies are kept.", "n deleted here are not imported again." with "Import them again" | Card |  |  |
| G14 | "Link another Drive folder" | Card |  |  |
| G15 | A sync starts when the tab opens with a folder last synced over 15 minutes ago, and carries on one that was cut off | Behaviour |  |  |
