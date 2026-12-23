import { randomUuid } from "../core/random-uuid.mjs";
import {
  DEFAULT_POSTPROCESSOR, DEFAULT_POSTPROCESSORS, deletePostprocessor, loadPostprocessorLibrary, mergePostprocessors,
  persistPostprocessorLibrary, savePostprocessor, uniquePostprocessorName,
} from "../domain/postprocessor.mjs";

// Owns the postprocessor profiles and the current job's profile ID.
// Subscribers receive `{ edited }`: true when the user changed the library or the job's profile,
// false when the library loaded or the app restored or reset the job's profile.
export class PostprocessorLibrary {
  #storage;
  #profiles = DEFAULT_POSTPROCESSORS.map((profile) => ({ ...profile }));
  #activeId = DEFAULT_POSTPROCESSOR.id;
  #listeners = new Set();

  constructor(storage = localStorage) {
    this.#storage = storage;
  }

  get profiles() {
    return this.#profiles;
  }

  get activeId() {
    return this.#activeId;
  }

  // The job's profile, or undefined when its ID is missing from the library.
  get active() {
    return this.#profiles.find(({ id }) => id === this.#activeId);
  }

  isBuiltIn(id) {
    return DEFAULT_POSTPROCESSORS.some((profile) => profile.id === id);
  }

  load() {
    this.#profiles = loadPostprocessorLibrary(this.#storage);
    this.#activeId = DEFAULT_POSTPROCESSOR.id;
    this.#notify(false);
  }

  // Restores a project's profile ID, even if that profile is missing.
  select(id) {
    this.#activeId = id;
    this.#notify(false);
  }

  reset() {
    this.select(DEFAULT_POSTPROCESSOR.id);
  }

  use(id) {
    if (!this.#profiles.some((profile) => profile.id === id)) {
      throw new Error("Select an available postprocessor.");
    }
    this.#activeId = id;
    this.#notify(true);
  }

  // Saves the profile and makes it the job's profile.
  save(value) {
    const { profiles, active } = savePostprocessor(this.#profiles, value);
    this.#persist(profiles, active.id, true);
  }

  delete(id) {
    this.#persist(deletePostprocessor(this.#profiles, id), this.#activeId, id === this.#activeId);
  }

  uniqueName(base) {
    return uniquePostprocessorName(this.#profiles, base);
  }

  exportList() {
    return this.#profiles;
  }

  // Validates `list` now; apply() saves the merged library.
  prepareMerge(list) {
    const merged = mergePostprocessors(this.#profiles, list, randomUuid);
    const added = merged.length - this.#profiles.length;
    return {
      added,
      apply: () => {
        if (added) this.#persist(merged, this.#activeId, true);
      },
    };
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #persist(profiles, activeId, edited) {
    persistPostprocessorLibrary(this.#storage, profiles);
    this.#profiles = profiles;
    this.#activeId = activeId;
    this.#notify(edited);
  }

  #notify(edited) {
    for (const listener of this.#listeners) listener({ edited });
  }
}
