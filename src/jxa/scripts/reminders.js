function ok(data) {
  return JSON.stringify({ ok: true, data });
}
function fail(code, message, detail) {
  return JSON.stringify({ ok: false, error: { code, message, detail } });
}
function tryProp(fn, fallback) {
  try {
    return fn();
  } catch (e) {
    return fallback === undefined ? null : fallback;
  }
}
function runWithEnvelope(fn) {
  try {
    return ok(fn());
  } catch (e) {
    if (e && e.code) return fail(e.code, e.message, e.detail);
    return fail("UNEXPECTED_OSA_ERROR", String(e));
  }
}

// Reminders hands back a Date object for dueDate/remindMeDate. A reminder with no date
// reads as null, and there is no way to assign null back through JXA (writeProps).
function iso(d) {
  if (!d) return null;
  try {
    return d.toISOString();
  } catch (e) {
    return null;
  }
}

function findList(Reminders, listName) {
  const list = Reminders.lists.byName(listName);
  try {
    list.name();
  } catch (e) {
    throw { code: "NOT_FOUND", message: `No such Reminders list: ${listName}` };
  }
  return list;
}

function findReminder(Reminders, id) {
  const rem = Reminders.reminders.byId(id);
  try {
    rem.name();
  } catch (e) {
    throw { code: "NOT_FOUND", message: `No such reminder: ${id}` };
  }
  return rem;
}

// Reading properties one reminder at a time costs one Apple event per property per
// reminder (~0.4s each here): 22 reminders x 11 fields blew past the 15s read timeout.
// Bulk property fetches return one aligned array per field in a single event, so listing
// goes through these arrays and zips them by index.
function bulkRows(list, listName) {
  const names = tryProp(() => list.reminders.name(), []);
  const ids = tryProp(() => list.reminders.id(), []);
  const completed = tryProp(() => list.reminders.completed(), []);
  const due = tryProp(() => list.reminders.dueDate(), []);
  const remind = tryProp(() => list.reminders.remindMeDate(), []);
  const priorities = tryProp(() => list.reminders.priority(), []);
  const flagged = tryProp(() => list.reminders.flagged(), []);
  const bodies = tryProp(() => list.reminders.body(), []);
  // A partial or failed bulk fetch would misalign rows and silently report items as
  // undated or incomplete, so every array must match the list length.
  const expected = tryProp(() => list.reminders.length, -1);
  const fetched = { names, ids, completed, due, remind, priorities, flagged, bodies };
  for (const [field, rows] of Object.entries(fetched)) {
    if (rows.length !== expected) {
      throw { code: "UNEXPECTED_OSA_ERROR", message: `Could not read reminder ${field}: ${listName}` };
    }
  }

  const rows = [];
  for (let i = 0; i < names.length; i++) {
    rows.push({
      id: ids[i],
      name: names[i],
      list: listName,
      body: bodies[i] === undefined ? null : bodies[i],
      completed: completed[i] === true,
      dueDate: iso(due[i]),
      remindMeDate: iso(remind[i]),
      priority: priorities[i] === undefined ? null : priorities[i],
      flagged: flagged[i] === undefined ? null : flagged[i],
    });
  }
  return rows;
}

function serializeReminder(rem) {
  return {
    id: tryProp(() => rem.id()),
    name: tryProp(() => rem.name()),
    list: tryProp(() => rem.container().name()),
    body: tryProp(() => rem.body()),
    completed: tryProp(() => rem.completed()),
    completionDate: iso(tryProp(() => rem.completionDate())),
    dueDate: iso(tryProp(() => rem.dueDate())),
    remindMeDate: iso(tryProp(() => rem.remindMeDate())),
    priority: tryProp(() => rem.priority()),
    flagged: tryProp(() => rem.flagged()),
    createdDate: iso(tryProp(() => rem.creationDate())),
    modifiedDate: iso(tryProp(() => rem.modificationDate())),
  };
}

// One rule set for create and update: undefined means "leave unchanged", and dates are parsed
// because Reminders expects Date objects. The schema rejects null dates: assigning null back
// lands on the 1904 epoch (see README).
function writeProps(params) {
  const props = {};
  for (const key of ["name", "body", "flagged", "priority", "completed"]) {
    if (params[key] !== undefined) props[key] = params[key];
  }
  if (params.dueDate !== undefined) props.dueDate = new Date(params.dueDate);
  if (params.remindMeDate !== undefined) props.remindMeDate = new Date(params.remindMeDate);
  return props;
}

function run(argv) {
  const params = JSON.parse(argv[0] || "{}");
  const Reminders = Application("Reminders");

  return runWithEnvelope(() => {
    switch (params.op) {
      case "listLists": {
        return Reminders.lists().map((l) => {
          const completed = tryProp(() => l.reminders.completed(), []);
          // A partial completed array would report the list as empty, so compare it with the
          // list length instead of trusting it exists.
          const total = tryProp(() => l.reminders.length, -1);
          if (completed.length !== total) {
            throw {
              code: "UNEXPECTED_OSA_ERROR",
              message: `Could not read reminders in list: ${tryProp(() => l.name())}`,
            };
          }
          return {
            id: tryProp(() => l.id()),
            name: tryProp(() => l.name()),
            reminderCount: total,
            incompleteCount: completed.filter((c) => c === false).length,
          };
        });
      }
      case "listReminders": {
        const list = findList(Reminders, params.listName);
        // Compare instants, not strings: bulk rows carry UTC ISO strings while user input is
        // local time without a Z, so string comparison shifted the window by the UTC offset.
        const from = params.dueFrom ? Date.parse(params.dueFrom) : null;
        const to = params.dueTo ? Date.parse(params.dueTo) : null;
        const needle = params.nameContains ? String(params.nameContains).toLowerCase() : null;
        const rows = [];
        for (const row of bulkRows(list, params.listName)) {
          if (params.completed !== undefined && row.completed !== params.completed) continue;
          const due = row.dueDate ? Date.parse(row.dueDate) : null;
          if (from !== null && (due === null || due < from)) continue;
          if (to !== null && (due === null || due > to)) continue;
          if (needle) {
            const hay = `${row.name || ""} ${row.body || ""}`.toLowerCase();
            if (hay.indexOf(needle) === -1) continue;
          }
          rows.push(row);
        }
        // Undated rows sort last via a sentinel that compares after any real ISO date.
        rows.sort((a, b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")));
        const offset = params.offset || 0;
        const limit = params.limit || 100;
        return {
          total: rows.length,
          offset,
          limit,
          hasMore: offset + limit < rows.length,
          reminders: rows.slice(offset, offset + limit),
        };
      }
      case "getReminder": {
        return serializeReminder(findReminder(Reminders, params.id));
      }
      case "createReminder": {
        const list = findList(Reminders, params.listName);
        const rem = Reminders.make({ new: "reminder", at: list, withProperties: writeProps(params) });
        return { created: true, reminder: serializeReminder(rem) };
      }
      case "updateReminder": {
        const rem = findReminder(Reminders, params.id);
        const props = writeProps(params);
        for (const key of Object.keys(props)) rem[key] = props[key];
        return { updated: true, reminder: serializeReminder(rem) };
      }
      case "deleteReminder": {
        const rem = findReminder(Reminders, params.id);
        rem.delete();
        return { deleted: true };
      }
      default:
        throw { code: "INVALID_INPUT", message: `Unknown op: ${params.op}` };
    }
  });
}
