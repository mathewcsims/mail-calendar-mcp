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

function iso(d) {
  if (!d) return null;
  try {
    return d.toISOString();
  } catch (e) {
    return null;
  }
}

function findAccount(Notes, accountName) {
  const acc = Notes.accounts.byName(accountName);
  try {
    acc.name();
  } catch (e) {
    throw { code: "NOT_FOUND", message: `No such Notes account: ${accountName}` };
  }
  return acc;
}

// Names repeat across accounts, so the account is always part of the lookup. byName also
// resolves nested folders (acc.folders() is already the flattened tree).
function findFolder(Notes, accountName, folderName) {
  const acc = findAccount(Notes, accountName);
  const folder = acc.folders.byName(folderName);
  try {
    folder.name();
  } catch (e) {
    throw { code: "NOT_FOUND", message: `No such folder: ${accountName} > ${folderName}` };
  }
  return folder;
}

// Walks containers up to the account. pcls is exact, so a folder that happens to share an
// account's name cannot be mistaken for the account (container().container() is the parent
// folder for nested notes).
function accountNameOf(note) {
  let container = tryProp(() => note.container());
  while (container) {
    const props = tryProp(() => container.properties());
    if (props && props.pcls === "account") return props.name;
    container = tryProp(() => container.container());
  }
  return null;
}

function findNote(Notes, id) {
  const note = Notes.notes.byId(id);
  try {
    note.name();
  } catch (e) {
    throw { code: "NOT_FOUND", message: `No such note: ${id}` };
  }
  return note;
}

function serializeNote(note) {
  return {
    id: tryProp(() => note.id()),
    name: tryProp(() => note.name()),
    account: accountNameOf(note),
    folder: tryProp(() => note.container().name()),
    createdDate: iso(tryProp(() => note.creationDate())),
    modifiedDate: iso(tryProp(() => note.modificationDate())),
    isPasswordProtected: tryProp(() => note.passwordProtected()),
    bodyHtml: tryProp(() => note.body()),
    plaintext: tryProp(() => note.plaintext()),
  };
}

function run(argv) {
  const params = JSON.parse(argv[0] || "{}");
  const Notes = Application("Notes");

  return runWithEnvelope(() => {
    switch (params.op) {
      case "listFolders": {
        // Folder counts only; listing every note here would be far slower for no gain.
        return Notes.accounts().map((acc) => ({
          account: tryProp(() => acc.name()),
          folders: tryProp(
            () =>
              acc
                .folders()
                .map((f) => ({
                  name: tryProp(() => f.name()),
                  noteCount: tryProp(() => f.notes().length, 0),
                })),
            []
          ),
        }));
      }
      case "listNotes": {
        // Bulk property fetches: reading each note's fields one by one costs an Apple event
        // per field per note and pushed a 3-account scan past the 15s read timeout
        // (13.8s measured). One aligned array per field per folder is ~50x cheaper.
        const collected = [];
        const needle = params.titleContains ? String(params.titleContains).toLowerCase() : null;
        const accounts = params.accountName !== undefined ? [findAccount(Notes, params.accountName)] : Notes.accounts();
        for (const acc of accounts) {
          const accName = tryProp(() => acc.name());
          const folders =
            params.folderName !== undefined
              ? [findFolder(Notes, accName, params.folderName)]
              : acc.folders();
          for (const f of folders) {
            const folderName = tryProp(() => f.name());
            const ids = tryProp(() => f.notes.id());
            const names = tryProp(() => f.notes.name(), []);
            const mods = tryProp(() => f.notes.modificationDate(), []);
            const locked = tryProp(() => f.notes.passwordProtected(), []);
            // A partial array would produce rows that cannot be opened, mis-sorted or wrongly
            // shown as unlocked, so fail loudly instead. plaintext stays lenient: a locked
            // note can break that bulk read without invalidating the rest.
            if (
              !ids ||
              ids.length !== names.length ||
              mods.length !== names.length ||
              locked.length !== names.length
            ) {
              throw { code: "UNEXPECTED_OSA_ERROR", message: `Could not read notes: ${accName} > ${folderName}` };
            }
            const plains = tryProp(() => f.notes.plaintext(), []);
            for (let i = 0; i < names.length; i++) {
              const snippet = plains[i] ? String(plains[i]).slice(0, 200) : null;
              if (needle && `${names[i] || ""} ${snippet || ""}`.toLowerCase().indexOf(needle) === -1) continue;
              collected.push({
                id: ids[i],
                name: names[i],
                account: accName,
                folder: folderName,
                modifiedDate: iso(mods[i]),
                isPasswordProtected: locked[i] === true,
                snippet,
              });
            }
          }
        }
        collected.sort((a, b) => String(b.modifiedDate || "").localeCompare(String(a.modifiedDate || "")));
        const offset = params.offset || 0;
        const limit = params.limit || 50;
        return {
          total: collected.length,
          offset,
          limit,
          hasMore: offset + limit < collected.length,
          notes: collected.slice(offset, offset + limit),
        };
      }
      case "getNote": {
        return serializeNote(findNote(Notes, params.id));
      }
      case "createNote": {
        const folder = findFolder(Notes, params.accountName, params.folderName);
        const props = { body: params.bodyHtml };
        if (params.title) props.name = params.title;
        const note = Notes.make({ new: "note", at: folder, withProperties: props });
        return { created: true, note: serializeNote(note) };
      }
      case "updateNote": {
        const note = findNote(Notes, params.id);
        // bodyHtml is the whole note: assigning it replaces the previous content entirely,
        // first line included (that is what the app shows as the title).
        note.body = params.bodyHtml;
        return { updated: true, note: serializeNote(note) };
      }
      case "deleteNote": {
        const note = findNote(Notes, params.id);
        note.delete();
        // A note already in Recently Deleted is purged; a moved note still resolves by id.
        const moved = tryProp(() => Notes.notes.byId(params.id).name()) !== null;
        return { deleted: true, permanently: !moved };
      }
      default:
        throw { code: "INVALID_INPUT", message: `Unknown op: ${params.op}` };
    }
  });
}
