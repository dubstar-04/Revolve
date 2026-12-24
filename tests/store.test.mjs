import assert from "node:assert/strict";
import test from "node:test";
import { STOCK_MATERIALS } from "../site/domain/material.mjs";
import { Store } from "../site/state/store.mjs";
import { ProjectStore } from "../site/state/project-store.mjs";

test("store dispatches state changes and notifies subscribers", () => {
  const store = new Store({ count: 0 }, (state, action) => (
    action.type === "increment" ? { count: state.count + 1 } : state
  ));
  const observed = [];
  const unsubscribe = store.subscribe((state) => observed.push(state.count));

  store.dispatch({ type: "increment" });
  store.dispatch({ type: "unknown" });
  unsubscribe();
  store.dispatch({ type: "increment" });

  assert.equal(store.getState().count, 2);
  assert.deepEqual(observed, [1]);
});

test("project store applies edits immutably and resets to a fresh project", () => {
  const store = new ProjectStore();
  store.reset();
  const original = store.getState();

  assert.deepEqual(original.stock, { diameter: "25", length: "50", material: STOCK_MATERIALS[0] });
  assert.deepEqual(original.part, { sections: [{ length: "40", start: "20", end: "" }], frontZ: -10 });
  assert.deepEqual(original.operations, []);

  store.setStock({ ...original.stock, diameter: "50" });
  store.setOrigin({ ...original.origin, offset: "2" });
  store.setPart({ ...original.part, frontZ: -3 });
  store.setJob({ operations: [{ kind: "roughing", passOffset: 1.5, toolId: "starter-insert" }] });
  const editedOperation = store.updateOperation(0, { passOffset: 2, toolId: "finishing-insert" });
  store.setJobDetails({ ...original.jobDetails, name: "Edited job" });
  store.setSelection({ node: "section", index: 0 });

  assert.equal(original.stock.diameter, "25");
  assert.equal(store.getState().stock.diameter, "50");
  assert.equal(store.getState().origin.offset, "2");
  assert.equal(store.getState().part.frontZ, -3);
  assert.equal(store.getState().operations[0].passOffset, 2);
  assert.equal(editedOperation.passOffset, 2);
  assert.equal(store.getState().operations[0].toolId, "finishing-insert");

  store.reset();
  assert.deepEqual(store.getState(), original);
  assert.notEqual(store.getState().part.sections, original.part.sections);
});
