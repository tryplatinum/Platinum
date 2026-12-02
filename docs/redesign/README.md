# The Page and the Line: before and after

Branch `page-and-line`. Every picture is `preview.html` with the invented sample firm. Each route is also in the two folders at 375×812 and in the dark theme (`<route>.<theme>-<width>.webp`).

## Measurements (1440×900, light, sample firm)

Text sizes in use across all routes, in px with the number of text runs: 13 (992), 14 (880), 15 (286), 17 (52), 18 (65), 20 (1), 28 (33), 40 (2). All are roles from section 3.2; nothing is under 13px. Portrait initials are not counted: they are 40% of the portrait, held at 13px for the two smallest.

| Route | Words before | Words after | Off-role sizes | Uppercase | Bordered boxes | Filled primaries | Helper sentences |
| --- | --- | --- | --- | --- | --- | --- | --- |
| today | 488 | 150 | 0 | 0 | 0 | 1 | 0 |
| inbox | 802 | 792 | 0 | 0 | 0 | 1 | 1 |
| students | 419 | 257 | 0 | 0 | 0 | 1 | 0 |
| students-peek | 419 | 358 | 0 | 0 | 0 | 2 | 0 |
| student | 707 | 425 | 0 | 0 | 5 | 1 | 2 |
| student-meetings | 273 | 155 | 0 | 0 | 0 | 1 | 1 |
| student-documents | 269 | 196 | 0 | 0 | 0 | 1 | 2 |
| student-essays | 176 | 125 | 0 | 0 | 0 | 1 | 0 |
| student-reports | 360 | 222 | 0 | 0 | 0 | 1 | 2 |
| student-profile | 228 | 164 | 0 | 0 | 0 | 1 | 3 |
| meetings | 389 | 1023 | 0 | 0 | 0 | 1 | 7 |
| meetings-log | 479 | 1050 | 0 | 0 | 0 | 2 | 7 |
| messages | 591 | 320 | 0 | 0 | 0 | 1 | 1 |
| messages-queue | 261 | 194 | 0 | 0 | 0 | 1 | 2 |
| documents | 146 | 108 | 0 | 0 | 0 | 0 | 1 |
| templates | 222 | 155 | 0 | 0 | 0 | 0 | 0 |
| activity | 166 | 146 | 0 | 0 | 0 | 0 | 0 |
| firm | 118 | 192 | 0 | 0 | 0 | 1 | 0 |
| settings-you | 675 | 42 | 0 | 0 | 0 | 1 | 1 |
| settings-folders | 675 | 102 | 0 | 0 | 0 | 0 | 1 |
| settings-google | 675 | 68 | 0 | 0 | 0 | 0 | 3 |
| settings-phone | 675 | 45 | 0 | 0 | 0 | 0 | 1 |
| settings-reminders | 675 | 127 | 0 | 0 | 0 | 0 | 1 |
| settings-appearance | 675 | 42 | 0 | 0 | 0 | 0 | 1 |
| settings-data | 675 | 55 | 0 | 0 | 0 | 0 | 2 |
| signin | 51 | 25 | 0 | 0 | 0 | 1 | 2 |
| student-preview | 217 | 170 | 0 | 0 | 3 | 0 | 1 |
| me | 300 | 231 | 0 | 0 | 7 | 1 | 1 |

- **Bordered boxes** counts elements with a border on all four sides, other than inputs and Paper. The ones counted on the student page and the student's own page are the round check circles of tasks.
- **Filled primaries** leaves out the sidebar's New. Two on `students-peek` are the page's "Add student" and the peek's "Open page", as sections 4.4 and 7.3 specify; two on `meetings-log` are the page's "Schedule" behind the window and the window's own button.
- **Helper sentences** counts short sentences on the page outside Paper, windows and buttons. On Meetings they are the notes inside the review being read (task notes, "Send by hand in WeChat."), not explanations of the page.
- **`<Card` on pages:** 0 (`grep -rn "<Card" src` finds only its definition in `ui.tsx`).
- **Words went up on two routes.** Meetings shows the first student's whole review as one document, all six parts open (389 to 1023; a student with no review is 241). Firm's three tabs became one page (118 to 192).

## Side by side

| Before (main) | After |
| --- | --- |
| **activity**<br><img src="before/activity.light-1440.webp" width="420"> | <br><img src="after/activity.light-1440.webp" width="420"> |
| **activity-empty**<br><img src="before/activity-empty.light-1440.webp" width="420"> | <br><img src="after/activity-empty.light-1440.webp" width="420"> |
| **documents**<br><img src="before/documents.light-1440.webp" width="420"> | <br><img src="after/documents.light-1440.webp" width="420"> |
| **documents-empty**<br><img src="before/documents-empty.light-1440.webp" width="420"> | <br><img src="after/documents-empty.light-1440.webp" width="420"> |
| **firm**<br><img src="before/firm.light-1440.webp" width="420"> | <br><img src="after/firm.light-1440.webp" width="420"> |
| **inbox**<br><img src="before/inbox.light-1440.webp" width="420"> | <br><img src="after/inbox.light-1440.webp" width="420"> |
| **inbox-empty**<br><img src="before/inbox-empty.light-1440.webp" width="420"> | <br><img src="after/inbox-empty.light-1440.webp" width="420"> |
| **inbox-proposals**<br><img src="before/inbox-proposals.light-1440.webp" width="420"> | <br><img src="after/inbox-proposals.light-1440.webp" width="420"> |
| **me**<br><img src="before/me.light-1440.webp" width="420"> | <br><img src="after/me.light-1440.webp" width="420"> |
| **meetings**<br><img src="before/meetings.light-1440.webp" width="420"> | <br><img src="after/meetings.light-1440.webp" width="420"> |
| **meetings-empty**<br><img src="before/meetings-empty.light-1440.webp" width="420"> | <br><img src="after/meetings-empty.light-1440.webp" width="420"> |
| **meetings-log**<br><img src="before/meetings-log.light-1440.webp" width="420"> | <br><img src="after/meetings-log.light-1440.webp" width="420"> |
| **messages**<br><img src="before/messages.light-1440.webp" width="420"> | <br><img src="after/messages.light-1440.webp" width="420"> |
| **messages-empty**<br><img src="before/messages-empty.light-1440.webp" width="420"> | <br><img src="after/messages-empty.light-1440.webp" width="420"> |
| **messages-queue**<br><img src="before/messages-queue.light-1440.webp" width="420"> | <br><img src="after/messages-queue.light-1440.webp" width="420"> |
| **settings**<br><img src="before/settings.light-1440.webp" width="420"> | <br><img src="after/settings.light-1440.webp" width="420"> |
| **settings-appearance**<br><img src="before/settings-appearance.light-1440.webp" width="420"> | <br><img src="after/settings-appearance.light-1440.webp" width="420"> |
| **settings-data**<br><img src="before/settings-data.light-1440.webp" width="420"> | <br><img src="after/settings-data.light-1440.webp" width="420"> |
| **settings-folders**<br><img src="before/settings-folders.light-1440.webp" width="420"> | <br><img src="after/settings-folders.light-1440.webp" width="420"> |
| **settings-google**<br><img src="before/settings-google.light-1440.webp" width="420"> | <br><img src="after/settings-google.light-1440.webp" width="420"> |
| **settings-google-off**<br><img src="before/settings-google-off.light-1440.webp" width="420"> | <br><img src="after/settings-google-off.light-1440.webp" width="420"> |
| **settings-google-reconnect**<br><img src="before/settings-google-reconnect.light-1440.webp" width="420"> | <br><img src="after/settings-google-reconnect.light-1440.webp" width="420"> |
| **settings-phone**<br><img src="before/settings-phone.light-1440.webp" width="420"> | <br><img src="after/settings-phone.light-1440.webp" width="420"> |
| **settings-reminders**<br><img src="before/settings-reminders.light-1440.webp" width="420"> | <br><img src="after/settings-reminders.light-1440.webp" width="420"> |
| **settings-you**<br><img src="before/settings-you.light-1440.webp" width="420"> | <br><img src="after/settings-you.light-1440.webp" width="420"> |
| **signin**<br><img src="before/signin.light-1440.webp" width="420"> | <br><img src="after/signin.light-1440.webp" width="420"> |
| **student**<br><img src="before/student.light-1440.webp" width="420"> | <br><img src="after/student.light-1440.webp" width="420"> |
| **student-documents**<br><img src="before/student-documents.light-1440.webp" width="420"> | <br><img src="after/student-documents.light-1440.webp" width="420"> |
| **student-essays**<br><img src="before/student-essays.light-1440.webp" width="420"> | <br><img src="after/student-essays.light-1440.webp" width="420"> |
| **student-meetings**<br><img src="before/student-meetings.light-1440.webp" width="420"> | <br><img src="after/student-meetings.light-1440.webp" width="420"> |
| **student-preview**<br><img src="before/student-preview.light-1440.webp" width="420"> | <br><img src="after/student-preview.light-1440.webp" width="420"> |
| **student-profile**<br><img src="before/student-profile.light-1440.webp" width="420"> | <br><img src="after/student-profile.light-1440.webp" width="420"> |
| **student-reports**<br><img src="before/student-reports.light-1440.webp" width="420"> | <br><img src="after/student-reports.light-1440.webp" width="420"> |
| **students**<br><img src="before/students.light-1440.webp" width="420"> | <br><img src="after/students.light-1440.webp" width="420"> |
| **students-empty**<br><img src="before/students-empty.light-1440.webp" width="420"> | <br><img src="after/students-empty.light-1440.webp" width="420"> |
| **students-peek**<br><img src="before/students-peek.light-1440.webp" width="420"> | <br><img src="after/students-peek.light-1440.webp" width="420"> |
| **styleguide**<br><img src="before/styleguide.light-1440.webp" width="420"> | <br><img src="after/styleguide.light-1440.webp" width="420"> |
| **templates**<br><img src="before/templates.light-1440.webp" width="420"> | <br><img src="after/templates.light-1440.webp" width="420"> |
| **templates-empty**<br><img src="before/templates-empty.light-1440.webp" width="420"> | <br><img src="after/templates-empty.light-1440.webp" width="420"> |
| **today**<br><img src="before/today.light-1440.webp" width="420"> | <br><img src="after/today.light-1440.webp" width="420"> |
| **today-empty**<br><img src="before/today-empty.light-1440.webp" width="420"> | <br><img src="after/today-empty.light-1440.webp" width="420"> |
