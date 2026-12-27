import assert from "node:assert/strict";
import test from "node:test";
import { createOperation, operationArea, operationAreaError, operationNames } from "../site/domain/operation.mjs";
import { createProfile } from "../site/domain/profile.mjs";
import { DEFAULT_TOOLS } from "../site/domain/tool-types.mjs";

const profile = createProfile([{ length: "40", start: "26", end: "" }], "40", "80", 0);
const tools = [
  { ...DEFAULT_TOOLS.insert, id: "insert", number: 1, name: "Insert" },
  { ...DEFAULT_TOOLS.groove, id: "groove", number: 2, name: "Groove" },
  { ...DEFAULT_TOOLS.drill, id: "drill", number: 3, name: "Drill" },
];

test("operation names number repeated types in job order", () => {
  const operations = ["roughing", "drilling", "roughing"].map((kind) => ({ kind }));
  assert.deepEqual(operationNames(operations), ["Roughing", "Drilling", "Roughing 2"]);
});

test("containment cannot reach behind the chuck face", () => {
  const groove = tools[1];
  const roughing = { kind: "roughing", area: { back: -80, front: 2, inner: 0, outer: 20 } };
  assert.equal(operationAreaError(roughing, tools[0], profile), "");
  assert.match(operationAreaError({ ...roughing, area: { ...roughing.area, back: -80.1 } }, tools[0], profile), /chuck face/);
  const parting = { kind: "parting", area: { back: -80, front: -80 + groove.width - 0.1, inner: 0, outer: 20 } };
  assert.match(operationAreaError(parting, groove, profile), /chuck face/);
});

test("operation type changes choose a suitable tool and reset type-specific settings", () => {
  const operation = createOperation({
    kind: "drilling", tools, preferredToolId: "insert", coolantMode: "mist", profile, clearance: "3",
  });

  assert.equal(operation.kind, "drilling");
  assert.equal(operation.toolId, "drill");
  assert.equal(operation.coolantMode, "mist");
  assert.deepEqual(operation.area, { back: -10, front: 0 });
  assert.equal("direction" in operation, false);
});

test("operation defaults can be created even when no compatible tool exists", () => {
  for (const available of [[], tools.slice(0, 1)]) {
    const operation = createOperation({
      kind: "drilling", tools: available,
      coolantMode: "off", profile, clearance: "3",
    });
    assert.equal(operation.toolId, null);
    assert.deepEqual(operation.area, { back: -10, front: 0 });
  }
});

test("part-off containment follows tool width without moving the cut or radial limits", () => {
  const operation = { kind: "parting", area: { back: -60, front: -40, inner: 2, outer: 20 } };
  const tool = { ...tools[1], width: 3.5 };
  assert.deepEqual(operationArea(operation, tool), { back: -43.5, front: -40, inner: 2, outer: 20 });
  assert.deepEqual(operationArea({ ...operation, area: { ...operation.area, front: -65 } }, tool),
    { back: -68.5, front: -65, inner: 2, outer: 20 });
  assert.equal(operationArea(operation, tools[0]), undefined);
});
