import assert from "node:assert/strict";
import test from "node:test";
import { SimulationTimeline } from "../site/ui/simulation-timeline.mjs";

function fakeElement() {
  const listeners = {};
  const attributes = new Map();
  return {
    hidden: false,
    value: "0",
    max: "0",
    textContent: "",
    valueAsNumber: 0,
    children: [],
    style: {},
    classList: { toggle() {} },
    ownerDocument: { createElement: fakeElement },
    replaceChildren(...children) { this.children = children; },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: (name) => attributes.get(name),
    removeAttribute: (name) => attributes.delete(name),
    addEventListener: (type, listener) => { listeners[type] = listener; },
    dispatch: (type, event) => listeners[type]?.(event),
  };
}

test("the cutting-time scrubber seeks across rapid moves and follows the active operation during playback", () => {
  const playButton = fakeElement();
  const range = fakeElement();
  range.disabled = true;
  const output = fakeElement();
  const segments = fakeElement();
  const previousButton = fakeElement();
  const nextButton = fakeElement();
  const speed = fakeElement();
  speed.value = "1";
  let nextFrame;
  const renderFrame = (time) => {
    const callback = nextFrame;
    nextFrame = undefined;
    callback(time);
  };
  let toolPosition;
  const timeline = new SimulationTimeline({
    playButton, range, output, segments, previousButton, nextButton, speed,
    onRequestSimulation: () => assert.fail("A ready timeline should not request a new simulation"),
    onPositionChange: (position) => { toolPosition = position; },
    requestFrame: (callback) => {
      nextFrame = callback;
      return 1;
    },
    cancelFrame: () => { nextFrame = undefined; },
  });

  timeline.setSequence([
    { operationIndex: 0, cuttingSeconds: 0 },
    { operationIndex: 0, cuttingSeconds: 30 },
    { operationIndex: 0, cuttingSeconds: 0 },
    { operationIndex: 1, cuttingSeconds: 0 },
    { operationIndex: 1, cuttingSeconds: 90 },
    { operationIndex: 1, cuttingSeconds: 0 },
  ], ["Roughing", "Profiling"]);
  const [rough, profile] = segments.children;

  assert.equal(range.disabled, false);
  assert.equal(toolPosition, undefined);
  assert.equal(playButton.getAttribute("aria-label"), "Play simulation");
  assert.equal(output.textContent, "0:00 / 2:00");
  assert.equal(rough.getAttribute("aria-current"), "true");
  assert.equal(previousButton.disabled, true);
  assert.equal(nextButton.disabled, false);

  nextButton.dispatch("click");
  assert.equal(toolPosition, 3);
  assert.equal(profile.getAttribute("aria-current"), "true");
  previousButton.dispatch("click");
  assert.equal(toolPosition, 0);

  range.valueAsNumber = 30;
  range.dispatch("input");
  assert.equal(nextFrame, undefined);
  assert.equal(toolPosition, 4);
  assert.equal(rough.getAttribute("aria-current"), undefined);
  assert.equal(profile.getAttribute("aria-current"), "true");
  assert.equal(output.textContent, "0:30 / 2:00");
  assert.equal(range.getAttribute("aria-valuetext"), "0:30 of 2:00 estimated cutting time, Profiling");

  range.valueAsNumber = 75;
  range.dispatch("input");
  assert.equal(toolPosition, 4.5);
  range.dispatch("click");
  assert.equal(playButton.getAttribute("aria-label"), "Pause simulation");
  renderFrame(100);
  renderFrame(10100);
  assert.equal(toolPosition, 4 + 55 / 90);
  assert.equal(output.textContent, "1:25 / 2:00");
  range.dispatch("pointerdown", { button: 0 });
  assert.equal(nextFrame, undefined);
  range.dispatch("click");
  renderFrame(10100);
  speed.value = "2";
  speed.dispatch("change");
  renderFrame(10200);
  renderFrame(20200);
  assert.equal(output.textContent, "1:45 / 2:00");
  renderFrame(27700);
  assert.equal(output.textContent, "2:00 / 2:00");
  assert.equal(toolPosition, 6);
  assert.equal(playButton.getAttribute("aria-label"), "Play simulation");
  range.dispatch("click");
  assert.equal(toolPosition, 6);
  assert.equal(nextFrame, undefined);
  assert.equal(previousButton.disabled, false);
  previousButton.dispatch("click");
  assert.equal(toolPosition, 3);

  playButton.dispatch("click");
  renderFrame(30000);
  previousButton.dispatch("click");
  assert.equal(toolPosition, 0);
  renderFrame(31000);
  assert.equal(toolPosition, 1 + 2 / 30);
  assert.equal(rough.getAttribute("aria-current"), "true");

  timeline.resetPosition();
  assert.equal(range.disabled, false);
  assert.equal(output.textContent, "0:00 / 2:00");
  assert.equal(toolPosition, 1 + 2 / 30);

  timeline.clear();
  assert.equal(range.disabled, true);
  assert.equal(previousButton.disabled, true);
  assert.equal(nextButton.disabled, true);
  assert.equal(segments.children.length, 0);
});
