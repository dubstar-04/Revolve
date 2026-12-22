import assert from "node:assert/strict";
import test from "node:test";
import { ToolpathProcessor } from "../site/state/toolpath-processor.mjs";

test("toolpath processor ignores stale replies and retains stock from earlier operations after an edit", async () => {
  const runs = [];
  const engine = {
    run: () => new Promise((resolve) => runs.push(resolve)),
    cancel() {},
  };
  const first = { kind: "roughing", toolId: "t1", area: { back: -10, front: 0, inner: 0, outer: 10 } };
  const operations = [first, { ...first }, { ...first }];
  const processor = new ToolpathProcessor({
    engine,
    getProfile: () => ({ points: [], stockRadius: 10, stockLength: 20, originZ: 0, frontZ: 0 }),
    getOperations: () => operations,
    getTool: () => ({ id: "t1", kind: "groove", feed: 0.1, spindleSpeed: 1000 }),
    getJobDetails: () => ({ clearance: "2", maxSpindleSpeed: "" }),
    getStockMaterial: () => "",
    getPostprocessor: () => ({ id: "fanuc" }),
    areaError: () => "",
  });
  const finished = [];
  processor.subscribe((event) => { if (event.type === "finish") finished.push(event.current); });
  const plan = { reference: [1, -1], moves: [{ start: [0, 0], end: [2, 0], rapid: false }] };
  const stockFrames = [
    { operationIndex: 0, position: 1, moveIndex: 0, operationComplete: true, remainingArea: 150 },
    { operationIndex: 1, position: 2, moveIndex: 1, operationComplete: true, remainingArea: 120 },
    { operationIndex: 2, position: 3, moveIndex: 2, operationComplete: true, remainingArea: 100 },
  ];
  const result = { operationPlans: [plan, plan, plan], stockFrames };

  processor.processAll();
  assert.equal(processor.isBusy(), true);
  processor.invalidate();
  runs[0](result);
  await Promise.resolve();
  assert.deepEqual(finished, [false]);
  assert.equal(processor.isBusy(), false);
  assert.equal(processor.isOutdated(0), true);

  processor.processAll();
  runs[1](result);
  await Promise.resolve();
  assert.deepEqual(finished, [false, true]);
  assert.equal(processor.isOutdated(0), false);
  assert.deepEqual(processor.plannedPath(0), [{ start: [1, -1], end: [3, -1], rapid: false }]);

  const initial = { position: 0, moveIndex: -1, remainingArea: 180 };
  const midCut = { position: 0.5, moveIndex: 0, remainingArea: 160 };
  processor.simulate();
  runs[2]({ ...result, frames: [initial, midCut, ...stockFrames] });
  await Promise.resolve();
  assert.equal(processor.simulationFrame(0.25), initial);
  assert.equal(processor.simulationFrame(0.5), midCut);
  assert.equal(processor.simulationFrame(1), stockFrames[0]);

  operations[1] = { ...operations[1], area: { ...first.area, back: -8 } };
  processor.invalidate(1);
  assert.equal(processor.isOutdated(1), true);
  assert.equal(processor.stockFrame(1), stockFrames[0]);
  assert.equal(processor.stockFrame(2), stockFrames[0]);

  processor.invalidate();
  assert.equal(processor.isOutdated(0), true);
  assert.equal(processor.stockFrame(1), undefined);
});

test("toolpath processor reports the active operation and engine details on failure", async () => {
  let reportProgress;
  let rejectRun;
  const engine = {
    run: (_payload, onProgress) => {
      reportProgress = onProgress;
      return new Promise((_resolve, reject) => { rejectRun = reject; });
    },
    cancel() {},
  };
  const operation = { kind: "roughing", toolId: "t1", area: { back: -10, front: 0, inner: 0, outer: 10 } };
  const processor = new ToolpathProcessor({
    engine,
    getProfile: () => ({ points: [], stockRadius: 10, stockLength: 20, originZ: 0, frontZ: 0 }),
    getOperations: () => [operation],
    getTool: () => ({ id: "t1", kind: "groove", feed: 0.1, spindleSpeed: 1000 }),
    getJobDetails: () => ({ clearance: "2", maxSpindleSpeed: "" }),
    getStockMaterial: () => "",
    getPostprocessor: () => ({ id: "fanuc" }),
    areaError: () => "",
  });
  const statuses = [];
  processor.subscribe((event) => { if (event.type === "status") statuses.push(event); });

  processor.processAll();
  reportProgress({ phase: "planning", operationIndex: 0 });
  const failure = new Error("Cannot certify tool sweep.");
  failure.details = "RuntimeError: full engine detail";
  rejectRun(failure);
  await Promise.resolve();

  assert.deepEqual(statuses.at(-1), {
    type: "status",
    message: "Cannot certify tool sweep.",
    severity: "error",
    details: "RuntimeError: full engine detail",
    operationIndex: 0,
  });
});
