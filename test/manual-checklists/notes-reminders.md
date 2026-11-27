# Notes & Reminders (read & write)

Run mutations against scratch fixtures only, and check the result in the app UI, not just in the JSON response. Recorded observations come from the live run that shipped this module; re-check them after any macOS upgrade.

## Notes

| # | Precondition | Tool call | Expected result | Pass/Fail |
|---|---|---|---|---|
| 1 | — | `notes_list_folders` | Every account with its folders and counts; counts match Notes.app sidebar | [ ] |
| 2 | — | `notes_list_notes` with no filters | Notes from all accounts, newest first; with no filters `total` matches the sum of folder counts; finishes in ~1s (13.8s before the bulk-fetch rewrite) | [ ] |
| 3 | Folder with >10 notes | `notes_list_notes` with `accountName` + `folderName` + `limit:5`, then `offset:5` | Second page continues without overlap | [ ] |
| 4 | — | `notes_list_notes` with `titleContains` | Only notes whose title or 200-character snippet matches; case-insensitive | [ ] |
| 5 | iCloud account | `notes_create_note` with `title` and `bodyHtml` | Note appears in the folder; first line shows as title; accents/emoji intact. Verified live: Notes.app prepends the title itself (`body` came back as `<div>title</div><div>body</div>`), so the returned `name` and the first line agree | [ ] |
| 6 | Note from #5 | `notes_get_note` | `bodyHtml` contains the text sent; `plaintext` matches the app body | [ ] |
| 7 | Note from #5 | `notes_update_note` with `bodyHtml` whose first line differs from the old title | Body is fully replaced and the note is retitled by the new first line: there is no separate title field, so renaming means resending the body. Verified live: assigning `bodyHtml` re-derives `name` | [ ] |
| 8 | — | `notes_create_note` with a nonexistent `folderName` | Fails with a lookup error naming the folder; nothing created | [ ] |
| 9 | Note from #5 | `notes_delete_note` | Note leaves the folder and shows in Recently Deleted (recoverable by hand); the response reports `permanently:false` | [ ] |
| 10 | Any note | Attempt `n.move(folder)` manually via JXA | Rejected with "Operation not permitted" — moving notes is not exposed | [ ] |
| 11 | Folder containing a password-protected note (lock one by hand in the app; JXA cannot) | `notes_list_notes` with that `accountName` + `folderName` | Every other note is still listed; the locked note yields `isPasswordProtected: true` and a null or empty snippet (the plaintext bulk read is deliberately lenient). If `ids`, `modificationDate` or `passwordProtected` come back partial, the call fails loudly naming `account > folder` — it never silently empties the folder | [ ] |
| 12 | Note deleted in #9 | `notes_list_notes` across all accounts | The note still appears, with `folder: "Recently Deleted"` — that folder is a normal folder of the account, so it is scanned like any other. Deleting it again is permanent and returns `permanently:true` | [ ] |

## Reminders

| # | Precondition | Tool call | Expected result | Pass/Fail |
|---|---|---|---|---|
| 1 | — | `reminders_list_lists` | All lists with total/incomplete counts matching the app badges | [ ] |
| 2 | List with incomplete items | `reminders_list_reminders` with `completed:false` | Only incomplete items, sorted by due date, undated last | [ ] |
| 3 | Any list | `reminders_list_reminders` with `dueFrom`/`dueTo` | Only items inside the window; undated items excluded | [ ] |
| 4 | Empty list | `reminders_create_reminder` with `dueDate`, `priority:5`, `flagged:true` | Reminder appears with the date and flags in the app UI | [ ] |
| 5 | Reminder from #4 | `reminders_get_reminder` | Same fields; `dueDate`/`remindMeDate` returned as UTC ISO (`Z`) matching the local time sent, and `remindMeDate` equals `dueDate` because only `dueDate` was sent | [ ] |
| 6 | Reminder from #4 | `reminders_update_reminder` with `completed:true` | Item checked in the app; disappears from `completed:false` listings | [ ] |
| 7 | Reminder from #4 | `reminders_update_reminder` with `dueDate:null` | Rejected by input validation (`-32602`); the stored date is unchanged | [ ] |
| 8 | Reminder from #4 | `reminders_delete_reminder` without `confirm` | Rejected with INVALID_INPUT; the reminder is untouched | [ ] |
| 8b | Reminder from #4 | `reminders_delete_reminder` with `confirm:true` | Item gone from the list, not recoverable in the app | [ ] |
| 9 | — | `reminders_list_reminders` with a nonexistent `listName` | Fails with a lookup error naming the list | [ ] |
| 10 | List with ~25 items | `reminders_list_reminders` with `limit:100` | Completes well under the 15s read timeout (~3.5s observed) | [ ] |
