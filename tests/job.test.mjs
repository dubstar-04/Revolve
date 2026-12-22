import assert from "node:assert/strict";
import test from "node:test";
import { calculateCutting } from "../site/domain/feeds-speeds.mjs";
import { applyJobSetup } from "../site/domain/job.mjs";

test("job setup applies one clearance and caps generated spindle speed", () => {
  const operation = { kind: "roughing", clearance: 8 };
  const tool = { spindleSpeed: 1200 };
  const result = applyJobSetup(operation, tool, {
    clearance: "2.5", maxSpindleSpeed: "900",
  });

  assert.equal(result.operation.clearance, 2.5);
  assert.equal(result.tool.spindleSpeed, 900);
  assert.equal(operation.clearance, 8);
  assert.equal(tool.spindleSpeed, 1200);
  assert.equal(applyJobSetup(operation, tool, {
    clearance: "3", maxSpindleSpeed: "",
  }).tool.spindleSpeed, 1200);
});

test("job setup rejects missing clearance and invalid spindle limits", () => {
  const operation = { kind: "roughing", clearance: 3 };
  const tool = { spindleSpeed: 1200 };

  assert.throws(() => applyJobSetup(operation, tool, {
    clearance: "", maxSpindleSpeed: "",
  }), /Job clearance/);
  assert.throws(() => applyJobSetup(operation, tool, {
    clearance: "3", maxSpindleSpeed: "900.5",
  }), /positive whole number/);
  assert.throws(() => applyJobSetup({ ...operation, kind: "drilling" }, tool, {
    clearance: "0", maxSpindleSpeed: "",
  }), /at least 0.1 mm/);
});

test("stock material selects its cutting preset without mixing speed modes", () => {
  const operation = { kind: "roughing" };
  const job = { clearance: "3", maxSpindleSpeed: "1800" };
  const tool = {
    kind: "insert", feed: 100, spindleSpeed: 1200,
    materialSettings: { Aluminium: { feed: 180, surfaceSpeed: 200 }, Steel: { feed: 80, spindleSpeed: 2000 } },
  };
  assert.deepEqual(applyJobSetup(operation, tool, job, "Aluminium").tool,
    { kind: "insert", feed: 180, surfaceSpeed: 200, maxSpindleSpeed: 1800 });
  assert.deepEqual(applyJobSetup(operation, tool, job, "Steel").tool,
    { kind: "insert", feed: 80, spindleSpeed: 1800 });
  assert.deepEqual(applyJobSetup(operation, tool, job, "PTFE").tool,
    { kind: "insert", feed: 100, spindleSpeed: 1200 });
});

test("feeds and speeds scale with load and use drill diameter for RPM", () => {
  assert.deepEqual(calculateCutting({ kind: "insert" }, "Steel", 0).settings, { feed: 0.1, surfaceSpeed: 120 });
  assert.deepEqual(calculateCutting({ kind: "insert" }, "Steel", 1).settings, { feed: 0.3, surfaceSpeed: 250 });
  assert.deepEqual(calculateCutting({ kind: "drill", diameter: 10 }, "Steel", 0).settings, { feed: 0.1, spindleSpeed: 640 });
  assert.ok(calculateCutting({ kind: "thread" }, "Steel", 0.5).reason);
  assert.ok(calculateCutting({ kind: "insert" }, "", 0.5).reason);
});
