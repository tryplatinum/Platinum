# Everything a counselor makes: can it be changed and removed?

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

## What goes with what

- **Deleting a student** removes their parents, tasks, meetings, colleges, files (from storage first, then the rows), notes, drafts, links, and the record of messages already sent to their family. It is refused while a message about them is still inside its 10-second undo window: the counselor is told to undo it or let it go first, so a delete never decides whether something is sent.
- **Removing a parent** leaves messages already sent to them in Messages, and moves their open tasks to the counselor.
- **Deleting a meeting** keeps the tasks and the things to remember that were approved from it. A parent update from it that was already approved is not changed.
- **Deleting a task** leaves any file that was attached to it in the student's Documents.
- **A failed delete** leaves the record where it was and says so in a sentence, with the reason.

## Gaps that need a migration

None is written. One sentence each on what it would be.

- **Undo for a deleted student.** A `deleted_at` column on `students`, hidden from every read, with the rows and stored files removed for good after a set number of days.
- **Undo for a deleted file.** The same idea for `documents`: a `deleted_at` column and a delayed removal of the object, in place of removing it at once.
- **Deleting a template.** A delete policy on `templates`, with `tasks.template_id` and `message_drafts.template_id` set to null on delete; today a template can only be archived.
- **Deleting a folder.** A delete policy on `document_types` that refuses while any file is in the folder; today a folder can only be archived.
- **A counselor deleting a student they added by mistake.** A rule that lets the member who created a student delete it while it has nothing of its own, which needs a `created_by` column on `students`; today only an owner deletes, and a counselor archives.
- **Editing the notes of a held meeting with a record of the change.** A `transcript_edited_at` column on `meetings`, so a recap approved from the earlier notes can be told from one written after the edit.
