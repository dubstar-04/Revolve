import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_MATERIALS, MATERIAL_LIBRARY_KEY, MATERIALS } from "../site/domain/material.mjs";
import { MaterialLibrary } from "../site/state/material-library.mjs";

function fakeStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("material library persists renames, updates the live list and reports the rename", () => {
  const storage = fakeStorage();
  const library = new MaterialLibrary(storage);
  const renames = [];
  library.subscribe((renamed) => renames.push(renamed));

  library.load();
  assert.equal(library.materials.length, DEFAULT_MATERIALS.length);

  const [first] = library.materials;
  assert.equal(library.save(first.name, { ...first, name: "Renamed" }), "Renamed");
  assert.equal(JSON.parse(storage.values.get(MATERIAL_LIBRARY_KEY))[0].name, "Renamed");
  assert.equal(MATERIALS[0].name, "Renamed");

  const merge = library.prepareMerge([first]);
  assert.equal(merge.added, 1);
  merge.apply();
  assert.equal(library.materials.at(-1).name, first.name);
  assert.deepEqual(renames, [{}, { [first.name]: "Renamed" }, {}]);

  for (const { name } of library.materials.slice(1)) library.delete(name);
  assert.throws(() => library.delete("Renamed"), /at least one material/);
  assert.deepEqual(library.materials.map(({ name }) => name), ["Renamed"]);
});
