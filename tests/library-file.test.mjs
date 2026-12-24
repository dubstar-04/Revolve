import assert from "node:assert/strict";
import test from "node:test";
import { createLibraryFile, readLibraryFile } from "../site/domain/library-file.mjs";
import { DEFAULT_MATERIALS, mergeMaterials, saveMaterial } from "../site/domain/material.mjs";

test("library files round-trip and still accept older single-library lists", () => {
  const materials = DEFAULT_MATERIALS.slice(0, 1);
  const tools = [{ id: "t", kind: "insert" }];
  const postprocessors = [{ id: "p", dialect: {} }];
  assert.deepEqual(readLibraryFile(createLibraryFile({ materials, tools, postprocessors })), { materials, tools, postprocessors });
  assert.deepEqual(readLibraryFile(tools), { tools });
  assert.deepEqual(readLibraryFile(postprocessors), { postprocessors });
  assert.throws(() => readLibraryFile({ tools }), /Not a Revolve library file/);
});

test("materials keep unique names when saved or imported", () => {
  const [aluminium, brass] = DEFAULT_MATERIALS;
  assert.throws(() => saveMaterial([aluminium, brass], "Brass", { ...brass, name: "aluminium" }), /already exists/);
  const faster = { ...aluminium, machinability: 400 };
  assert.equal(mergeMaterials([aluminium], [aluminium]).length, 1);
  assert.deepEqual(mergeMaterials([aluminium], [faster]).map(({ name }) => name), ["Aluminium", "Aluminium (2)"]);
  assert.throws(() => saveMaterial([], undefined, { ...brass, group: "wood" }), /Choose a material group/);
  assert.throws(() => saveMaterial([], undefined, { ...brass, machinability: 0 }), /Machinability must be/);
});
