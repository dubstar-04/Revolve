import assert from "node:assert/strict";
import test from "node:test";
import { TOOL_LIBRARY_KEY } from "../site/domain/tool.mjs";
import { ToolLibrary } from "../site/state/tool-library.mjs";

function fakeStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("the tool library reseeds after clearing storage without crypto.randomUUID", (t) => {
  const storage = fakeStorage();
  new ToolLibrary(storage).load();
  storage.values.delete(TOOL_LIBRARY_KEY);

  const getRandomValues = crypto.getRandomValues.bind(crypto);
  t.mock.method(globalThis, "crypto", () => ({ getRandomValues }), { getter: true });
  const reloaded = new ToolLibrary(storage);
  reloaded.load();
  const ids = reloaded.tools.map(({ id }) => id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  }
  assert.deepEqual(JSON.parse(storage.values.get(TOOL_LIBRARY_KEY)), reloaded.tools);
});

test("tool library loads default presets, then persists and reports saves and merges", () => {
  const storage = fakeStorage();
  const library = new ToolLibrary(storage);
  let changes = 0;
  library.subscribe(() => changes++);

  library.load();
  const [external, internal, groove, thread, drill] = library.tools;
  assert.deepEqual(library.tools.map(({ number, name }) => [number, name]), [
    [1, "External Turning"],
    [2, "Internal Turning"],
    [3, "Grooving/Parting"],
    [4, "External Threading"],
    [5, "5mm Drill"],
  ]);
  assert.equal(external.code, "CCMT040202R");
  assert.equal(external.rotation, 45);
  assert.equal(internal.code, "CCMT040202R");
  assert.equal(internal.rotation, 135);
  assert.equal(groove.width, 2);
  assert.equal(groove.nosePosition, "right");
  assert.equal(thread.width, 2);
  assert.equal(drill.diameter, 5);
  assert.ok(library.tools.every(({ id }) => id));

  library.save({ ...external, name: "Finisher" });
  assert.equal(JSON.parse(storage.values.get(TOOL_LIBRARY_KEY)).find(({ number }) => number === 1).name, "Finisher");

  const merge = library.prepareMerge([{ ...external, id: undefined, name: "Copy" }]);
  assert.deepEqual([merge.added, merge.renumbered, library.tools.length], [1, 1, 5]);
  merge.apply();
  assert.deepEqual(library.tools.map(({ number }) => number), [2, 3, 4, 5, 1, 6]);
  assert.equal(changes, 3);
});
