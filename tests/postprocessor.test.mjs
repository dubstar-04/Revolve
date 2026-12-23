import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GRBLHAL_POSTPROCESSOR, DEFAULT_POSTPROCESSOR, DEFAULT_POSTPROCESSORS, deletePostprocessor, endGcodeForProfile, hasProgramEnd, loadPostprocessorLibrary, mergePostprocessors, persistPostprocessorLibrary, postprocessorConflict, readPostprocessor, savePostprocessor,
} from "../site/domain/postprocessor.mjs";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("normalizes the profile name and extension without changing X mode", () => {
  const profile = readPostprocessor({
    ...DEFAULT_POSTPROCESSOR,
    name: "  Shop Lathe  ",
    extension: "NGC",
    xMode: "radius",
  });
  assert.deepEqual(profile, { ...DEFAULT_POSTPROCESSOR, name: "Shop Lathe", extension: "ngc", xMode: "radius" });
});

test("validates custom command templates", () => {
  const custom = readPostprocessor({
    ...DEFAULT_POSTPROCESSOR, id: "shop-custom",
    units: "inch", feedMode: "per-minute",
    dialect: { ...DEFAULT_POSTPROCESSOR.dialect, toolChange: "M06 T{tool2}", css: "" },
  });
  assert.equal(custom.dialect.toolChange, "M06 T{tool2}");
  assert.throws(() => readPostprocessor({ ...custom, dialect: { ...custom.dialect, css: null } }), /css must be text/);
  assert.throws(
    () => readPostprocessor({ ...custom, dialect: { ...custom.dialect, linear: "G1 X{x} Z{z}" } }),
    /linear has invalid placeholders/,
  );
  assert.deepEqual(readPostprocessor(DEFAULT_GRBLHAL_POSTPROCESSOR), DEFAULT_GRBLHAL_POSTPROCESSOR);
  assert.throws(
    () => readPostprocessor({ ...DEFAULT_POSTPROCESSOR, xMode: "unknown" }),
    /diameter or radius/,
  );
  assert.throws(
    () => readPostprocessor({ ...DEFAULT_POSTPROCESSOR, extension: ".ngc" }),
    /without a period/,
  );
  assert.throws(
    () => readPostprocessor({ ...DEFAULT_POSTPROCESSOR, endGcode: ["M2"] }),
    /End G-code must be text/,
  );
});

test("loads defaults and round-trips the saved postprocessor library", () => {
  const storage = memoryStorage();
  const initial = loadPostprocessorLibrary(storage);
  assert.deepEqual(initial, DEFAULT_POSTPROCESSORS);

  const saved = savePostprocessor(initial, {
    ...DEFAULT_GRBLHAL_POSTPROCESSOR,
    id: "shop-lathe",
    name: "Shop Lathe",
    xMode: "radius",
    comments: "operations",
    lineNumbers: true,
    lineNumberStart: 50,
    preambleGcode: "G40\r\nG80",
    endGcode: "(End of machining)\nM2",
  });
  persistPostprocessorLibrary(storage, saved.profiles);
  assert.equal(saved.active.preambleGcode, "G40\nG80");
  assert.equal(DEFAULT_POSTPROCESSOR.endGcode, "G97\nM30");
  assert.equal(DEFAULT_GRBLHAL_POSTPROCESSOR.endGcode, "M30");
  assert.equal(DEFAULT_POSTPROCESSOR.preambleGcode, "{units}\nG18\nG90\n{feedMode}\nG54\n{xMode}");
  assert.equal(readPostprocessor({ ...saved.active, preambleGcode: "{xMode}\nG40" }).preambleGcode, "{xMode}\nG40");
  assert.throws(() => readPostprocessor({ ...saved.active, preambleGcode: "S{rpm}" }), /Start G-code has invalid placeholders/);
  assert.equal(saved.active.comments, "operations");
  assert.equal(DEFAULT_POSTPROCESSOR.comments, "all");
  assert.throws(() => readPostprocessor({ ...saved.active, comments: true }), /Choose Off, Operations or All comments/);
  assert.equal(saved.active.endGcode, "(End of machining)\nM2");
  assert.deepEqual(loadPostprocessorLibrary(storage), saved.profiles);
  persistPostprocessorLibrary(storage, [DEFAULT_POSTPROCESSOR, { ...saved.active, name: "Generic Lathe" }, DEFAULT_GRBLHAL_POSTPROCESSOR]);
  const updated = loadPostprocessorLibrary(storage);
  assert.equal(updated.find(({ id }) => id === "shop-lathe").name, "Generic Lathe");
  assert.equal(updated.find(({ id }) => id === "generic-lathe-default").name, "Generic Lathe 2");
  const pathpilot = updated.find(({ id }) => id === "pathpilot-lathe-default");
  assert.equal(pathpilot.dialect.radiusCode, "");
  assert.equal(readPostprocessor({ ...pathpilot, xMode: "radius" }).xMode, "radius");
  assert.throws(() => readPostprocessor({ ...pathpilot, lineNumberIncrement: 0 }), /Line number increment/);
  persistPostprocessorLibrary(storage, [DEFAULT_POSTPROCESSOR]);
  assert.throws(() => loadPostprocessorLibrary(storage), /Saved postprocessor profiles must include LinuxCNC and grblHAL/);
});

test("the End G-code field preserves legacy endings and replaces them when edited", () => {
  const legacy = {
    ...DEFAULT_POSTPROCESSOR, endGcode: undefined,
    dialect: { ...DEFAULT_POSTPROCESSOR.dialect, programEnd: "M30", endAliases: ["M99"], comment: "[{text}]" },
  };
  const customEnd = "N50 M099 [Return]\n[Done]";
  const withOverride = readPostprocessor({ ...legacy, postambleGcode: customEnd });
  assert.equal(endGcodeForProfile(withOverride), customEnd);
  assert.equal(hasProgramEnd(withOverride), true);

  const withoutOverride = readPostprocessor({ ...legacy, postambleGcode: "G80 [M99]" });
  assert.equal(endGcodeForProfile(withoutOverride), "G80 [M99]\nM30");
  const edited = readPostprocessor({ ...withoutOverride, endGcode: "G80\nM2" });
  assert.equal(endGcodeForProfile(edited), "G80\nM2");
  assert.equal(Object.hasOwn(edited.dialect, "programEnd"), false);
  assert.equal(Object.hasOwn(edited, "postambleGcode"), false);
  assert.equal(hasProgramEnd(edited), true);
  assert.equal(hasProgramEnd(readPostprocessor({ ...edited, endGcode: "G80 [M2]" })), false);
});

test("flags settings that contradict each other", () => {
  const profile = DEFAULT_POSTPROCESSOR;
  assert.equal(postprocessorConflict(profile), "");
  const conflict = (changes, dialect = {}) => postprocessorConflict({ ...profile, ...changes, dialect: { ...profile.dialect, ...dialect } });
  assert.match(conflict({ units: "inch", preambleGcode: "G21" }), /G21/);
  assert.match(conflict({ lineNumbers: true, endGcode: "N9 M30" }), /line or program numbers/);
  assert.equal(conflict({ lineNumbers: false, endGcode: "N9 M30" }), "");
});

test("annotation text can only use placeholders from its command line", () => {
  const withAnnotations = (annotations) => readPostprocessor({
    ...DEFAULT_POSTPROCESSOR, dialect: { ...DEFAULT_POSTPROCESSOR.dialect, annotations },
  });
  assert.equal(withAnnotations({ "T{tool}": "Tool {tool}" }).dialect.annotations["T{tool}"], "Tool {tool}");
  assert.throws(() => withAnnotations({ "T{tool}": "Tool {rpm}" }), /Annotation T\{tool\} has invalid placeholders/);
  assert.throws(() => withAnnotations({ "T{tool": "Tool" }), /invalid placeholders/);
  assert.throws(() => withAnnotations({ "T{tool2}{offset2}": "Tool {tool2}" }), /must separate its placeholders/);
});

test("prevents duplicate profile names and allows deletion of custom profiles only", () => {
  const saved = savePostprocessor([{ ...DEFAULT_POSTPROCESSOR }], {
    ...DEFAULT_POSTPROCESSOR,
    id: "shop-lathe",
    name: "Shop Lathe",
  });
  assert.throws(
    () => savePostprocessor(saved.profiles, {
      ...DEFAULT_POSTPROCESSOR,
      id: "other-lathe",
      name: "shop lathe",
    }),
    /already exists/,
  );
  assert.deepEqual(deletePostprocessor(saved.profiles, "shop-lathe"), [DEFAULT_POSTPROCESSOR]);
  assert.throws(
    () => deletePostprocessor(saved.profiles, DEFAULT_POSTPROCESSOR.id),
    /cannot be deleted/,
  );
  assert.throws(
    () => deletePostprocessor(saved.profiles, DEFAULT_GRBLHAL_POSTPROCESSOR.id),
    /cannot be deleted/,
  );
});

test("library import preserves available IDs without overwriting existing profiles", () => {
  const existing = [DEFAULT_POSTPROCESSOR, DEFAULT_GRBLHAL_POSTPROCESSOR];
  const edited = { ...DEFAULT_POSTPROCESSOR, comments: "off" };
  const matchingDefinition = { ...DEFAULT_POSTPROCESSOR, id: "shop-linuxcnc" };
  const incoming = [edited, DEFAULT_GRBLHAL_POSTPROCESSOR, matchingDefinition];
  const merged = mergePostprocessors(existing, incoming, () => "imported-linuxcnc");
  assert.deepEqual(merged, [
    ...existing,
    { ...edited, id: "imported-linuxcnc", name: "LinuxCNC 2" },
    { ...matchingDefinition, name: "LinuxCNC 3" },
  ]);
  assert.deepEqual(mergePostprocessors(merged, incoming, () => "unexpected-copy"), merged);
  assert.throws(() => mergePostprocessors(existing, [edited, {}], () => "unused"), /profile ID/);
});
