const $ = (id) => document.getElementById(id);
const dbName = "pdf-studio-recovery";
const slot = "workspace";

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDatabase() {
  const request = indexedDB.open(dbName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("draft");
    request.result.createObjectStore("sources");
  };
  return requestResult(request);
}

async function transaction(db, mode, action) {
  const tx = db.transaction(["draft", "sources"], mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("Saving was interrupted."));
  });
  try {
    const result = await action(
      tx.objectStore("draft"),
      tx.objectStore("sources"),
    );
    await done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {}
    await done.catch(() => {});
    throw error;
  }
}

export function attachDraftRecovery({ editing, busy, snapshot, restore }) {
  const toggle = $("draft-enabled"),
    status = $("draft-status");
  const resume = $("draft-restore"),
    remove = $("draft-delete");
  let db,
    record,
    ownsDraft = false,
    active = false,
    restoring = false,
    generation = 0,
    savedGeneration = 0,
    timer;
  let queue = Promise.resolve();
  function controls(message) {
    toggle.checked = active;
    toggle.disabled = !db || restoring || (!!record && !ownsDraft);
    resume.hidden = !record || active || ownsDraft;
    remove.hidden = !record;
    resume.disabled = remove.disabled = restoring;
    if (message) status.textContent = message;
  }
  const saved = () =>
    record &&
    "Saved on this device at " + new Date(record.time).toLocaleTimeString();
  async function reload() {
    record = await transaction(db, "readonly", (draft) =>
      requestResult(draft.get(slot)),
    );
    controls(record ? saved() : "Includes original files and annotations.");
  }
  function errorMessage(error) {
    return error?.name === "QuotaExceededError"
      ? "Device storage is full. Download your workspace to keep a copy."
      : "Local draft unavailable. " +
          (error?.message || "Download your workspace to keep a copy.");
  }
  function enqueue(work) {
    queue = queue.then(work).catch((error) => controls(errorMessage(error)));
  }
  function save(ticket) {
    if (!active || busy() || !editing() || ticket !== generation) return;
    enqueue(async () => {
      if (
        !active ||
        ticket === savedGeneration ||
        ticket !== generation ||
        busy() ||
        !editing()
      )
        return;
      const { manifest, files, view } = snapshot();
      const next = {
        manifest,
        view,
        time: Date.now(),
        revision: crypto.randomUUID(),
      };
      const previousRevision = record?.revision;
      const written = await transaction(
        db,
        "readwrite",
        async (draft, sources) => {
          const prior = await requestResult(draft.get(slot));
          if (previousRevision !== prior?.revision) return false;
          const previous = new Set(prior?.manifest.sources.map((s) => s.id));
          const current = new Set();
          for (const descriptor of manifest.sources) {
            current.add(descriptor.id);
            // Imported IDs may be reused by another workspace file. A source object
            // is immutable for the lifetime of this workspace, but an ID alone is not.
            if (sourceRefs.get(descriptor.id) !== files[descriptor.path])
              sources.put(files[descriptor.path], descriptor.id);
          }
          for (const id of previous) if (!current.has(id)) sources.delete(id);
          draft.put(next, slot);
          return true;
        },
      );
      if (!written) {
        active = ownsDraft = false;
        await reload();
        controls(
          "The draft changed in another tab. Resume its latest version to continue saving.",
        );
        return;
      }
      ownsDraft = true;
      savedGeneration = ticket;
      record = next;
      sourceRefs = new Map(manifest.sources.map((s) => [s.id, files[s.path]]));
      if (ticket === generation) controls(saved());
      else controls();
    });
  }
  let sourceRefs = new Map();
  function changed() {
    if (!active && ownsDraft && !editing() && !busy()) {
      ownsDraft = false;
      controls();
    }
    if (!active || restoring || busy()) return;
    const ticket = ++generation;
    clearTimeout(timer);
    if (!editing()) {
      if (record) {
        active = ownsDraft = false;
        sourceRefs.clear();
        controls("Your saved draft is available to resume.");
      } else controls("Waiting for a document.");
      return;
    }
    controls("Saving changes…");
    timer = setTimeout(() => save(ticket), 600);
  }
  toggle.onchange = () => {
    active = toggle.checked;
    if (active) changed();
    else {
      generation++;
      clearTimeout(timer);
      sourceRefs.clear();
      controls(
        record
          ? "Saving paused. Enable recovery to continue saving."
          : "Draft saving is off.",
      );
    }
  };
  remove.onclick = () => {
    if (busy() || restoring) return;
    active = false;
    generation++;
    clearTimeout(timer);
    restoring = true;
    controls("Deleting draft…");
    enqueue(async () => {
      try {
        await transaction(db, "readwrite", async (draft, sources) => {
          const actual = await requestResult(draft.get(slot));
          if (actual?.revision !== record?.revision)
            throw new Error(
              "The draft changed in another tab. Reload to review it.",
            );
          draft.delete(slot);
          sources.clear();
        });
        record = null;
        ownsDraft = false;
        sourceRefs.clear();
        controls("Draft deleted from this device.");
      } finally {
        restoring = false;
        controls();
      }
    });
  };
  resume.onclick = () => {
    if (busy() || restoring) return;
    if (
      editing() &&
      !window.confirm("Replace the current workspace with the saved draft?")
    )
      return;
    restoring = true;
    controls("Opening saved draft…");
    enqueue(async () => {
      try {
        const project = await transaction(
          db,
          "readonly",
          async (draft, sources) => {
            const current = await requestResult(draft.get(slot));
            if (!current)
              throw new Error("The draft was removed in another tab.");
            const files = {};
            await Promise.all(
              current.manifest.sources.map(async (s) => {
                files[s.path] = await requestResult(sources.get(s.id));
              }),
            );
            return { ...current, files };
          },
        );
        if (await restore(project)) {
          sourceRefs = new Map(
            project.manifest.sources.map((s) => [s.id, project.files[s.path]]),
          );
          record = project;
          // Keep only the metadata in memory between writes.
          delete record.files;
          active = ownsDraft = true;
          savedGeneration = generation;
          controls(saved());
        } else controls("The draft could not be restored.");
      } finally {
        restoring = false;
        controls();
      }
    });
  };
  const flush = () => {
    clearTimeout(timer);
    save(generation);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });
  window.addEventListener("pagehide", flush);
  (async () => {
    db = await openDatabase();
    db.onversionchange = () => {
      db.close();
      db = null;
      active = false;
      controls("Reload to use draft recovery.");
    };
    await reload();
  })().catch((error) => {
    db = null;
    controls(errorMessage(error));
  });
  return { changed };
}
