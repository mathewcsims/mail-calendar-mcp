import { describe, it, expect } from "vitest";
import { notesTools } from "../src/tools/notes/notes.js";
import { remindersTools } from "../src/tools/reminders/reminders.js";

const all = [...notesTools, ...remindersTools];

describe("notes and reminders tool definitions", () => {
  it("exposes unique tool names", () => {
    const names = all.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(12);
  });

  it("documents every tool and declares the hint set the repo uses", () => {
    for (const tool of all) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.annotations?.readOnlyHint).toBeTypeOf("boolean");
      expect(tool.annotations?.openWorldHint).toBe(false);
      if (!tool.annotations?.readOnlyHint) expect(tool.annotations?.destructiveHint).toBeTypeOf("boolean");
    }
  });

  it("marks reads read-only and deletes destructive", () => {
    const readOnly = all.filter((t) => /_(list|get)_/.test(t.name));
    expect(readOnly).toHaveLength(6);
    for (const tool of readOnly) expect(tool.annotations?.readOnlyHint).toBe(true);

    for (const name of ["notes_delete_note", "reminders_delete_reminder"]) {
      const tool = all.find((t) => t.name === name)!;
      expect(tool.annotations?.readOnlyHint).toBe(false);
      expect(tool.annotations?.destructiveHint).toBe(true);
    }
  });

  it("rejects a null date on reminder updates instead of writing the 1904 epoch", () => {
    const update = remindersTools.find((t) => t.name === "reminders_update_reminder")!;
    const schema = update.inputSchema.dueDate;
    expect(schema.safeParse(null).success).toBe(false);
    expect(schema.safeParse("2026-12-02T18:00:00").success).toBe(true);
    expect(schema.safeParse("next tuesday").success).toBe(false);
  });

  it("bounds limit and priority to what the apps accept", () => {
    for (const name of ["notes_list_notes", "reminders_list_reminders"]) {
      const tool = all.find((t) => t.name === name)!;
      expect(tool.inputSchema.limit.safeParse(501).success).toBe(false);
      expect(tool.inputSchema.limit.safeParse(50).success).toBe(true);
    }
    const priority = remindersTools.find((t) => t.name === "reminders_create_reminder")!.inputSchema.priority;
    expect(priority.safeParse(10).success).toBe(false);
    expect(priority.safeParse(5).success).toBe(true);
  });

  it("refuses folderName without accountName instead of masking the folder as missing", async () => {
    const list = notesTools.find((t) => t.name === "notes_list_notes")!;
    await expect(list.handler({ folderName: "Trabajo" })).rejects.toThrow(/accountName/i);
    await expect(list.handler({ folderName: "" })).rejects.toThrow(/accountName/i);
  });

  it("keeps the documented filter keys for notes_list_notes", () => {
    const list = notesTools.find((t) => t.name === "notes_list_notes")!;
    expect(Object.keys(list.inputSchema).sort()).toEqual(["accountName", "folderName", "limit", "offset", "titleContains"]);
    expect(list.inputSchema.folderName.safeParse(undefined).success).toBe(true);
  });

  it("validates the due-date window as ISO 8601", () => {
    const list = remindersTools.find((t) => t.name === "reminders_list_reminders")!;
    expect(list.inputSchema.dueFrom.safeParse("2026-12-02T18:00:00").success).toBe(true);
    expect(list.inputSchema.dueFrom.safeParse("mañana").success).toBe(false);
  });

  it("accepts no title on note updates, only the full body", () => {
    const update = notesTools.find((t) => t.name === "notes_update_note")!;
    expect(Object.keys(update.inputSchema).sort()).toEqual(["bodyHtml", "id"]);
    expect(update.inputSchema.bodyHtml.safeParse(undefined).success).toBe(false);
  });

  it("gates reminder deletion behind confirm:true", async () => {
    const del = remindersTools.find((t) => t.name === "reminders_delete_reminder")!;
    await expect(del.handler({ id: "probe" })).rejects.toThrow(/confirm/i);
  });

  it("requires both account and folder to create a note", () => {
    const create = notesTools.find((t) => t.name === "notes_create_note")!;
    expect(Object.keys(create.inputSchema).sort()).toEqual(["accountName", "bodyHtml", "folderName", "title"]);
  });
});
