import assert from "node:assert/strict";
import test from "node:test";
import { CanvasInput } from "../site/ui/canvas-input.mjs";

test("double-clicking a section enters part mode and further clicks leave the part unchanged", () => {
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
  });
  for (const detail of [1, 2, 1]) {
    const section = { dataset: { index: "1" } };
    listeners.get("click")({
      detail,
      target: { closest: selector => selector === ".section-face" ? section : null },
    });
  }
  assert.deepEqual(selections, [1, "part"]);
});

test("a tapped section target stays visible while the finger moves and lifts", () => {
  const listeners = new Map();
  const circle = { getBoundingClientRect: () => ({ left: 0, right: 10, top: 0, bottom: 10 }) };
  const control = {
    active: false,
    querySelector: () => circle,
    toggleAttribute(name, on) { this.active = on; },
  };
  const drawing = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    querySelectorAll: () => [control],
  };
  new CanvasInput(drawing, {
    getSelection: () => ({ node: "part" }), getProfile: () => undefined, getDragPointerId: () => undefined,
  });
  const face = { dataset: { index: "0" } };
  listeners.get("pointerdown")({
    pointerType: "touch", pointerId: 1, button: 0, clientX: 5, clientY: 5,
    target: { closest: (selector) => selector.includes(".section-face") ? face : null },
  });
  listeners.get("pointermove")({ pointerType: "touch", pointerId: 1, buttons: 1, clientX: 6, clientY: 6, target: {} });
  assert.equal(control.active, true);
  listeners.get("pointerleave")({ pointerType: "touch" });
  assert.equal(control.active, true);
  listeners.get("pointerleave")({ pointerType: "mouse" });
  assert.equal(control.active, false);
});

test("hovering over a section's bore still shows its target", () => {
  const listeners = new Map();
  const circle = { getBoundingClientRect: () => ({ left: 0, right: 10, top: 0, bottom: 10 }) };
  const control = { active: false, querySelector: () => circle, toggleAttribute(name, on) { this.active = on; } };
  const drawing = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    querySelectorAll: () => [control],
  };
  new CanvasInput(drawing, { getSelection: () => ({ node: "part" }), getDragPointerId: () => undefined });
  const zone = { dataset: { index: "0" } };
  listeners.get("pointermove")({
    pointerId: 1, buttons: 0, clientX: 5, clientY: 5,
    target: { closest: (selector) => selector.includes(".section-zone") ? zone : null },
  });
  assert.equal(control.active, true);
});
