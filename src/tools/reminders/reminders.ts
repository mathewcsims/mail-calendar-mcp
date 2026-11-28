import { z } from "zod";
import { runJxa } from "../../jxa/runner.js";
import { requireConfirm } from "../register.js";
import type { ToolDef } from "../register.js";

const reminderIdSchema = { id: z.string().describe("Stable reminder id from reminders_list_reminders.") };

const isoDate = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: "Not a valid ISO 8601 date/time." })
  .describe(
    "ISO 8601 date/time. No offset means local time (e.g. 2026-12-02T18:00:00), Z means UTC, and a bare date (2026-12-02) is UTC midnight, not local."
  );

const prioritySchema = z
  .number()
  .int()
  .min(0)
  .max(9)
  .describe("Reminders priority: 0 none, 1 high, 5 medium, 9 low.");

export const remindersTools: ToolDef<z.ZodRawShape>[] = [
  {
    name: "reminders_list_lists",
    description:
      "List Reminders.app lists with total and incomplete counts (totals include completed reminders). List names are not unique across accounts and list lookups resolve the first match.",
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async () => runJxa("reminders", { op: "listLists" }, { appName: "Reminders" }),
  },
  {
    name: "reminders_list_reminders",
    description:
      "List reminders in one list, sorted by due date (undated last). Filters: completed, a due-date window (both ends inclusive, undated reminders excluded), or nameContains (matches name or notes body). Paginated: default limit 100, max 500. Completion/created/modified dates are only on reminders_get_reminder.",
    inputSchema: {
      listName: z.string(),
      completed: z.boolean().optional(),
      dueFrom: isoDate.optional(),
      dueTo: isoDate.optional(),
      nameContains: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args) => runJxa("reminders", { op: "listReminders", ...args }, { appName: "Reminders" }),
  },
  {
    name: "reminders_get_reminder",
    description:
      "Get one reminder by id: all fields, including list, notes body, completion date and created/modified dates.",
    inputSchema: reminderIdSchema,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args) => runJxa("reminders", { op: "getReminder", ...args }, { appName: "Reminders" }),
  },
  {
    name: "reminders_create_reminder",
    description:
      "Create a reminder in an existing list. dueDate is the 'due' field, remindMeDate the notification trigger; either may be omitted. When only dueDate is given, the app reports remindMeDate equal to it.",
    inputSchema: {
      listName: z.string(),
      name: z.string(),
      body: z.string().optional().describe("Free-text notes attached to the reminder."),
      dueDate: isoDate.optional(),
      remindMeDate: isoDate.optional(),
      priority: prioritySchema.optional(),
      flagged: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    handler: async (args) =>
      runJxa("reminders", { op: "createReminder", ...args }, { appName: "Reminders", retryable: false }),
  },
  {
    name: "reminders_update_reminder",
    description:
      "Update a reminder by id: name, body, dueDate, remindMeDate, priority, flagged, completed. Clearing a date is not possible through JXA (PLATFORM_LIMITATION) — set a new one or clear it in Reminders.app.",
    inputSchema: {
      ...reminderIdSchema,
      name: z.string().optional(),
      body: z.string().optional(),
      dueDate: isoDate.optional(),
      remindMeDate: isoDate.optional(),
      priority: prioritySchema.optional(),
      flagged: z.boolean().optional(),
      completed: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args) =>
      runJxa("reminders", { op: "updateReminder", ...args }, { appName: "Reminders", retryable: false }),
  },
  {
    name: "reminders_delete_reminder",
    description:
      "[IRREVERSIBLE] Delete a reminder. Reminders.app has no Recently Deleted list, so this cannot be undone from the UI. Requires confirm:true.",
    inputSchema: { ...reminderIdSchema, confirm: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    handler: async (args: { confirm?: boolean } & Record<string, unknown>) => {
      requireConfirm(args.confirm, "delete this reminder");
      const { confirm: _confirm, ...rest } = args;
      return runJxa("reminders", { op: "deleteReminder", ...rest }, { appName: "Reminders", retryable: false });
    },
  },
];
