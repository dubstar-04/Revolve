import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_POSTPROCESSOR, POSTPROCESSOR_LIBRARY_KEY } from "../site/domain/postprocessor.mjs";
import { PostprocessorLibrary } from "../site/state/postprocessor-library.mjs";

function fakeStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("postprocessor library saves a copy as the job's profile and reports user edits", () => {
  const storage = fakeStorage();
  const library = new PostprocessorLibrary(storage);
  const events = [];
  library.subscribe((event) => events.push(event));

  library.load();
  assert.equal(library.active.id, DEFAULT_POSTPROCESSOR.id);

  const copy = { ...DEFAULT_POSTPROCESSOR, id: "copy", name: library.uniqueName(`${DEFAULT_POSTPROCESSOR.name} copy`) };
  library.save(copy);
  assert.equal(library.activeId, "copy");
  assert.ok(JSON.parse(storage.values.get(POSTPROCESSOR_LIBRARY_KEY)).profiles.some(({ id }) => id === "copy"));

  library.reset();
  assert.equal(library.prepareMerge([copy]).added, 0);
  assert.deepEqual(events, [{ edited: false }, { edited: true }, { edited: false }]);
});
