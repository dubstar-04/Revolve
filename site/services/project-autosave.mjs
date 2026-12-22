import { readAutosavedProject, writeAutosavedProject } from "./project-files.mjs";

// Saves the project to browser storage once per interaction, skipping unchanged snapshots.
export class ProjectAutosave {
  #storage;
  #getProject;
  #onStatus;
  #queued = false;
  #lastSnapshot;

  constructor(getProject, onStatus, storage = localStorage) {
    this.#getProject = getProject;
    this.#onStatus = onStatus;
    this.#storage = storage;
  }

  read() {
    return readAutosavedProject(this.#storage);
  }

  // Treat the current project as saved, so only later changes are written.
  markSaved() {
    this.#lastSnapshot = JSON.stringify(this.#getProject());
  }

  // Forget the saved snapshot, so the next change is always written.
  forget() {
    this.#lastSnapshot = undefined;
  }

  queue() {
    if (this.#queued) return;
    this.#queued = true;
    // Snapshot after all the state and selection changes in this interaction.
    queueMicrotask(() => {
      this.#queued = false;
      try {
        const snapshot = JSON.stringify(this.#getProject());
        if (snapshot === this.#lastSnapshot) return;
        writeAutosavedProject(this.#storage, snapshot);
        this.#lastSnapshot = snapshot;
        this.#onStatus("");
      } catch (error) {
        this.#onStatus(`Could not autosave project: ${error.message}. Use Save to export a copy.`);
      }
    });
  }
}
