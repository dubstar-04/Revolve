import assert from "node:assert/strict";
import test from "node:test";
import { calculateCutting } from "../site/domain/feeds-speeds.mjs";
import { applyJobSetup } from "../site/domain/job.mjs";

test("job setup applies one clearance and caps generated spindle speed", () => {
  const operation = { kind: "roughing", clearance: 8 };
  const tool = { kind: "thread", feed: 0.1, spindleSpeed: 1200 };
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
  const tool = { kind: "thread", feed: 0.1, spindleSpeed: 1200 };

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

test("typed feeds and speeds replace calculated values for their material", () => {
  const operation = { kind: "roughing" };
  const job = { clearance: "3", maxSpindleSpeed: "1800" };
  const tool = {
    kind: "insert", code: "DCMT070204R", load: 50,
    materialSettings: { Aluminium: { surfaceSpeed: 200 }, Steel: { feed: 0.1, spindleSpeed: 2000 }, Brass: { spindleSpeed: Number.NaN } },
  };
  assert.deepEqual(applyJobSetup(operation, tool, job, "Aluminium").tool,
    { kind: "insert", code: "DCMT070204R", feed: 0.16, surfaceSpeed: 200, maxSpindleSpeed: 1800 });
  assert.deepEqual(applyJobSetup(operation, tool, job, "Steel").tool,
    { kind: "insert", code: "DCMT070204R", feed: 0.1, spindleSpeed: 1800 });
  assert.deepEqual(applyJobSetup(operation, tool, job, "Stainless steel").tool,
    { kind: "insert", code: "DCMT070204R", ...calculateCutting(tool, "Stainless steel", 0.5).settings, maxSpindleSpeed: 1800 });
  assert.throws(() => applyJobSetup(operation, tool, job, "Brass"), /Enter a spindle speed/);
  assert.throws(() => applyJobSetup(operation, tool, job, ""), /Choose a material/);
});

test("feeds and speeds come from machinability, load and tool size", () => {
  const insert = { kind: "insert", code: "DCMT070204R" };
  assert.deepEqual(calculateCutting(insert, "Steel", 0).settings, { feed: 0.08, surfaceSpeed: 105 });
  assert.deepEqual(calculateCutting(insert, "Steel", 0.5).settings, { feed: 0.13, surfaceSpeed: 140 });
  assert.deepEqual(calculateCutting(insert, "Steel", 1).settings, { feed: 0.18, surfaceSpeed: 175 });
  assert.equal(calculateCutting({ ...insert, code: "DCMT070216R" }, "Aluminium", 1).settings.feed, 0.4);
  assert.deepEqual([0, 1].map((load) => calculateCutting(insert, "Aluminium", load).settings.surfaceSpeed), [180, 300]);
  assert.deepEqual(calculateCutting({ kind: "groove", width: 3 }, "Stainless steel", 0.5).settings,
    { feed: 0.03, surfaceSpeed: 63 });
  assert.deepEqual(calculateCutting({ kind: "drill", diameter: 10 }, "Steel", 0.5).settings, { feed: 0.1, spindleSpeed: 670 });
  assert.ok(calculateCutting({ kind: "thread" }, "Steel", 0.5).reason);
  assert.ok(calculateCutting(insert, "", 0.5).reason);
  assert.deepEqual(calculateCutting({ ...insert, code: " dcmt070204r " }, "Steel", 0.5).settings,
    calculateCutting(insert, "Steel", 0.5).settings);
  assert.equal(calculateCutting({ ...insert, code: "DCMT0702V3R" }, "Steel", 1).settings.feed, 0.01);
  assert.match(calculateCutting({ ...insert, code: "DCMT070200R" }, "Steel", 0.5).reason, /too sharp/);
  assert.match(calculateCutting({ kind: "insert", code: "DCMT" }, "Steel", 0.5).reason, /insert code/);
});
