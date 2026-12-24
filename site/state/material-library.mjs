import {
  loadMaterialLibrary, MATERIALS, mergeMaterials, persistMaterialLibrary, saveMaterial, setMaterials,
  uniqueMaterialName,
} from "../domain/material.mjs";

// Owns the material library and keeps the domain's live MATERIALS list in step with it.
// Subscribers receive `renamed`, which maps old names to new names, or to null when deleted.
export class MaterialLibrary {
  #storage;
  #materials = [...MATERIALS];
  #listeners = new Set();

  constructor(storage = localStorage) {
    this.#storage = storage;
  }

  get materials() {
    return this.#materials;
  }

  load() {
    const materials = loadMaterialLibrary(this.#storage);
    this.#materials = materials;
    setMaterials(materials);
    this.#notify({});
  }

  // Throws if saving `value` in place of `previousName` would be invalid.
  validate(previousName, value) {
    saveMaterial(this.#materials, previousName, value);
  }

  // Replaces the material called `previousName`, or adds it when undefined. Returns the saved name.
  save(previousName, value) {
    const materials = saveMaterial(this.#materials, previousName, value);
    const name = value.name.trim();
    this.#persist(materials, previousName !== undefined && previousName !== name ? { [previousName]: name } : {});
    return name;
  }

  // Feeds and speeds are calculated from a material, so the library always keeps one.
  delete(name) {
    if (this.#materials.length <= 1) throw new Error("Keep at least one material.");
    this.#persist(this.#materials.filter((material) => material.name !== name), { [name]: null });
  }

  uniqueName(base) {
    return uniqueMaterialName(this.#materials, base);
  }

  exportList() {
    return this.#materials;
  }

  // Validates `list` now; apply() saves the merged library.
  prepareMerge(list) {
    const merged = mergeMaterials(this.#materials, list);
    const added = merged.length - this.#materials.length;
    return {
      added,
      apply: () => {
        if (added) this.#persist(merged);
      },
    };
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #persist(materials, renamed = {}) {
    persistMaterialLibrary(this.#storage, materials);
    this.#materials = materials;
    setMaterials(materials);
    this.#notify(renamed);
  }

  #notify(renamed) {
    for (const listener of this.#listeners) listener(renamed);
  }
}
