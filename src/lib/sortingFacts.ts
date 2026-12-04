// What is sent to the AI to sort a file, in the words Settings and /privacy
// both show. It restates server/documentSorting.ts (classifyDocument,
// contentFor) and server/fileText.ts (PDF_PAGES, TEXT_CHARS): a check in
// scripts/test-screens.ts fails if those numbers or fields change and this
// sentence does not.

export const SORTING_SENT =
  'To sort a file, the AI is sent the file’s name, whether a student or a counselor added it, the first two pages of a PDF (all of a small PDF that cannot be cut), a photo as a picture (made smaller when it is large), the first 4,000 characters of a Word or Excel file, your folders’ names and descriptions, the titles of files you recently moved to another folder and, for a file from Google Drive, the name of the Drive subfolder it was in.'

export const SORTING_OFF = 'With this off, nothing is sent.'

/** The second line beside the switch; the full list is one press away under "What is sent". */
export const SORTING_SHORT = `The AI is sent what it needs to choose a folder. ${SORTING_OFF}`

/** Google Calendar: Platinum's events never carry a guest and Google is told to notify nobody. */
export const CALENDAR_NO_GUESTS = 'Never invites anyone.'
