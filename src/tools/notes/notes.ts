import { z } from "zod";
import { McpToolError } from "../../errors.js";
import { runJxa } from "../../jxa/runner.js";
import type { ToolDef } from "../register.js";

const folderLocator = {
  accountName: z.string().describe('Notes account, e.g. "iCloud" or "On My Mac" (see notes_list_folders).'),
  folderName: z.string().describe("Folder name within that account — names are not unique across accounts."),
};

const noteIdSchema = { id: z.string().describe("Stable note id from notes_list_notes / notes_get_note.") };

export const notesTools: ToolDef<z.ZodRawShape>[] = [
  {
    name: "notes_list_folders",
    description:
      "List Notes.app accounts and their folders (including nested ones) with note counts. Folder names repeat across accounts and folders nest, so folder lookups need both accountName and folderName; notes themselves are addressed by id.",
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async () => runJxa("notes", { op: "listFolders" }, { appName: "Notes" }),
  },
  {
    name: "notes_list_notes",
    description:
      "List/search notes (title, folder, modified date, plaintext snippet, isPasswordProtected), newest first. Scans nested folders too. Filters: accountName, optionally narrowed by folderName (omit both to scan every account); titleContains matches title or snippet. Recently Deleted is listed as any other folder, so deleted notes appear there. Paginated: default limit 50, max 500.",
    inputSchema: {
      accountName: z.string().optional(),
      folderName: z.string().optional().describe("Requires accountName."),
      titleContains: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args) => {
      // Without an account the script would scan every account and abort with NOT_FOUND on
      // the first one missing that folder, hiding folders that live in a later account.
      if (args.folderName !== undefined && !args.accountName) {
        throw new McpToolError(
          "INVALID_INPUT",
          "folderName requires accountName — folder names are not unique across accounts."
        );
      }
      return runJxa("notes", { op: "listNotes", ...args }, { appName: "Notes" });
    },
  },
  {
    name: "notes_get_note",
    description: "Get one note by id: full HTML body, plaintext, account, folder, dates and isPasswordProtected.",
    inputSchema: noteIdSchema,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args) => runJxa("notes", { op: "getNote", ...args }, { appName: "Notes" }),
  },
  {
    name: "notes_create_note",
    description:
      "Create a note in an existing folder. bodyHtml is Notes' native rich-text HTML (a plain <div> per paragraph is fine). Notes.app shows the first line as the note title, so pass title and it is used as the first line.",
    inputSchema: {
      ...folderLocator,
      title: z.string().optional(),
      bodyHtml: z.string().describe("HTML body, e.g. \"<div>comprar pan</div>\"."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    handler: async (args) => runJxa("notes", { op: "createNote", ...args }, { appName: "Notes", retryable: false }),
  },
  {
    name: "notes_update_note",
    description:
      "Update a note by id. bodyHtml replaces the WHOLE note body (read it first with notes_get_note if you only want to append). The first line is the title, so renaming means resending the body with a new first line — the name property alone would leave the app showing the old title.",
    inputSchema: {
      ...noteIdSchema,
      bodyHtml: z.string(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args) => runJxa("notes", { op: "updateNote", ...args }, { appName: "Notes", retryable: false }),
  },
  {
    name: "notes_delete_note",
    description:
      "Move a note to Notes.app's Recently Deleted (recoverable there for 30 days; the API cannot restore it). Deleting a note that is already in Recently Deleted purges it permanently. The response's permanently flag says which happened.",
    inputSchema: noteIdSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    handler: async (args) => runJxa("notes", { op: "deleteNote", ...args }, { appName: "Notes", retryable: false }),
  },
];
