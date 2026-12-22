import { loadToolLibrary, mergeTools, persistToolLibrary } from "../domain/tool.mjs";

const NOT_LOADED = "The tool library could not be loaded.";

// Owns the saved tool library. Each change is persisted, then subscribers are notified.
export class ToolLibrary {
  #storage;
  #tools;
  #listeners = new Set();

  constructor(storage = localStorage) {
    this.#storage = storage;
  }

  // False until load() succeeds; the library cannot be changed before then.
  get loaded() {
    return this.#tools !== undefined;
  }

  get tools() {
    return this.#tools ?? [];
  }

  find(id) {
    return this.tools.find((tool) => tool.id === id);
  }

  load() {
    this.#tools = loadToolLibrary(this.#storage);
    this.#notify();
  }

  // Replaces the tool with the same ID, or adds it.
  save(tool) {
    this.#persist([...this.#tools.filter(({ id }) => id !== tool.id), tool]);
  }

  delete(id) {
    this.#persist(this.#tools.filter((tool) => tool.id !== id));
  }

  renumber(id, number) {
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("Enter a positive whole tool number.");
    const tool = this.find(id);
    if (number === tool.number) return;
    if (this.#tools.some((each) => each.number === number)) throw new Error(`T${number} is already used.`);
    this.save({ ...tool, number });
  }

  // Moves or drops material presets after materials are renamed (old → new) or deleted (old → null).
  remapMaterials(renamed) {
    if (!this.#tools || !Object.keys(renamed).length) return;
    const remap = ([name, settings]) => {
      const target = Object.hasOwn(renamed, name) ? renamed[name] : name;
      return target ? [[target, settings]] : [];
    };
    const tools = this.#tools.map(({ materialSettings, ...tool }) => {
      const entries = Object.entries(materialSettings ?? {}).flatMap(remap);
      return entries.length ? { ...tool, materialSettings: Object.fromEntries(entries) } : tool;
    });
    if (JSON.stringify(tools) !== JSON.stringify(this.#tools)) this.#persist(tools);
  }

  exportList() {
    if (!this.#tools) throw new Error(NOT_LOADED);
    return this.#tools.toSorted((a, b) => a.number - b.number);
  }

  // Validates `list` now; apply() saves the merged library so several imports can be checked before any is saved.
  prepareMerge(list) {
    if (!this.#tools) throw new Error(NOT_LOADED);
    const { tools, added, renumbered } = mergeTools(this.#tools, list);
    return {
      added,
      renumbered,
      apply: () => {
        if (added) this.#persist(tools);
      },
    };
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #persist(tools) {
    persistToolLibrary(this.#storage, tools);
    this.#tools = tools;
    this.#notify();
  }

  #notify() {
    for (const listener of this.#listeners) listener();
  }
}
