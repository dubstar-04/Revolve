import assert from "node:assert/strict";
import test from "node:test";
import { CanvasInput } from "../site/ui/canvas-input.mjs";

test("double-clicking a section enters part mode without splitting it", () => {
  const listeners = new Map();
  const drawing = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    querySelector: () => null,
  };
  const selections = [];
  let node = "none";
  new CanvasInput(drawing, {
    getSelection: () => ({ node }),
    onSectionSelect(index) { node = "section"; selections.push(index); },
    onPartSelect() { node = "part"; selections.push(node); },
    onSectionSplit: (index) => selections.push(`split ${index}`),
  });
  for (const detail of [1, 2]) {
    const section = { dataset: { index: "1" } };
    listeners.get("click")({
      detail,
      target: { closest: selector => selector === ".section-face" ? section : null },
    });
  }
  assert.deepEqual(selections, [1, "part"]);
  listeners.get("keydown")({
    key: "Enter",
    preventDefault() {},
    target: { closest: (selector) => selector === ".section-face[data-split]" ? { dataset: { index: "1" } } : null },
  });
  assert.deepEqual(selections, [1, "part", "split 1"]);
});
