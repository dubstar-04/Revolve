import { deepEqual, doesNotMatch, match, ok, strictEqual } from "node:assert/strict";
import { test } from "node:test";
import { createProfile } from "../site/domain/profile.mjs";
import { renderLatheCanvas } from "../site/ui/lathe-canvas.mjs";

test("canvas highlights the whole part and scopes Z dimensions to the selection", () => {
  const sections = [
    { length: "20", start: "30", end: "20", innerStart: "8", innerEnd: "12" },
    { length: "20", start: "20", end: "24", innerStart: "12" },
  ];
  const drawingLayer = { innerHTML: "" };
  let profile = createProfile(sections, "40", "60", -5);
  function draw(selection, drag) {
    renderLatheCanvas(drawingLayer, { width: 600, height: 400 }, {
      profile,
      sections,
      selection,
      showContainment: false,
      drag,
      viewOverride: { scale: 10, centreZ: -10 },
      currentCorner: () => undefined,
      previewMoves: [],
    });
    const dimensions = /<g class="svg-dimensions"[^>]*>([\s\S]*?)<\/g>/.exec(drawingLayer.innerHTML)[1];
    return [...dimensions.matchAll(/<title>([^<]+)<\/title>/g)].map(([, label]) => label);
  }

  deepEqual(draw({ node: "section", index: 1 }), ["Section 2 length: 20 mm"]);
  match(drawingLayer.innerHTML, /<rect class="drag-marker" x="-10" y="-6" width="20" height="12" rx="6"\/>/);
  match(drawingLayer.innerHTML, /class="svg-drag-guide svg-dimension-witness"/);
  deepEqual(draw({ node: "none" }), []);
  deepEqual(draw({ node: "stock" }), [
    "Stock length: 60 mm", "Part length: 40 mm", "Part rear to chuck face: 15 mm", "Part front to stock front: 5 mm",
  ]);
  match(drawingLayer.innerHTML, /aria-label="Stock diameter: 40 mm"/);
  const part = { node: "part" };
  deepEqual(draw(part), [
    "Part length: 40 mm", "Part rear to chuck face: 15 mm", "Part front to stock front: 5 mm",
  ]);
  strictEqual((drawingLayer.innerHTML.match(/class="section-face selected"/g) ?? []).length, 0);
  match(drawingLayer.innerHTML, /class="svg-part-edge selected"/);
  profile = createProfile(sections, "40", "60", 0);
  deepEqual(draw(part, { field: "part" }), ["Part length: 40 mm", "Part rear to chuck face: 20 mm"]);
});

test("canvas distinguishes machined and original edges", () => {
  const sections = [{ length: "20", start: "10", end: "10" }];
  const drawingLayer = { innerHTML: "" };
  const profile = createProfile(sections, "20", "40");
  const frame = {
    polygons: [
      [[0, -20], [3, -20], [3, 0]],
      [[0, -20], [0, 0], [3, 0]],
    ],
  };
  renderLatheCanvas(drawingLayer, { width: 600, height: 400 }, {
    profile,
    sections,
    selection: { node: "none" },
    frame,
    showContainment: false,
    viewOverride: { scale: 10, centreZ: -10 },
    currentCorner: () => undefined,
    previewMoves: [],
  });

  match(drawingLayer.innerHTML, /class="svg-part-cut"[^>]+mask="url\(#part-cut-mask\)"/);
  match(drawingLayer.innerHTML, /<mask id="part-cut-mask"[^>]+mask-type:luminance/);
  const mask = /<mask id="part-cut-mask"[^>]*>([\s\S]*?)<\/mask>/.exec(drawingLayer.innerHTML)[1];
  match(mask, /<path d="(?:M[^M"]+ Z ?){4}" fill="black" fill-rule="nonzero" filter="url\(#stock-mask-coverage\)"\/>/);
  match(drawingLayer.innerHTML, /class="svg-original-edge"[^>]+mask="url\(#part-cut-mask\)"/);
  match(drawingLayer.innerHTML, /filter="url\(#machined-outline\)"/);

  renderLatheCanvas(drawingLayer, { width: 600, height: 400 }, {
    profile,
    sections,
    selection: { node: "none" },
    showContainment: false,
    viewOverride: { scale: 10, centreZ: -10 },
    currentCorner: () => undefined,
    previewMoves: [],
  });
  doesNotMatch(drawingLayer.innerHTML, /svg-part-cut|part-cut-mask/);
  match(drawingLayer.innerHTML, /class="svg-part-edge"/);
});

test("editing a part or section hides simulated cuts and toolpaths", () => {
  const sections = [{ length: "20", start: "10", end: "10" }];
  const drawingLayer = { innerHTML: "" };
  const profile = createProfile(sections, "20", "40");
  const frame = {
    polygons: [[[0, -40], [20, -40], [20, 0], [0, 0]]],
  };
  const simulation = {
    moves: [{ start: [10, 0], end: [10, -20], rapid: false, toolIndex: 0, operationIndex: 0 }],
    tools: [[[-1, -1], [1, -1], [0, 0]]],
  };
  for (const selection of [{ node: "part" }, { node: "section", index: 0 }]) {
    renderLatheCanvas(drawingLayer, { width: 600, height: 400 }, {
      profile,
      sections,
      selection,
      frame,
      simulation,
      toolPosition: 0,
      previewMoves: simulation.moves,
      showContainment: false,
      viewOverride: { scale: 10, centreZ: -10 },
      currentCorner: () => undefined,
    });

    doesNotMatch(drawingLayer.innerHTML, /svg-part-cut|part-cut-mask|svg-stock-remaining/);
    doesNotMatch(drawingLayer.innerHTML, /class="svg-feed"|class="svg-rapid"|class="svg-tool"/);
    match(drawingLayer.innerHTML, /class="svg-part[ "]/);
    match(drawingLayer.innerHTML, /class="drag-handle/);
  }
});

test("canvas taper angles appear only while resizing their length or an end diameter", () => {
  const sections = [
    { length: "20", start: "30", end: "20", innerStart: "8", innerEnd: "12" },
    { length: "20", start: "20", end: "24", innerStart: "12" },
  ];
  const drawingLayer = { innerHTML: "" };
  const profile = createProfile(sections, "40", "60");
  function draw(drag) {
    renderLatheCanvas(drawingLayer, { width: 600, height: 400 }, {
      profile,
      sections,
      selection: { node: "section", index: 0 },
      showContainment: false,
      drag,
      viewOverride: { scale: 10, centreZ: -10 },
      currentCorner: () => undefined,
      previewMoves: [],
    });
    return [...drawingLayer.innerHTML.matchAll(/aria-label="([^"]*taper angle to centreline: [^"]+)"/gi)]
      .map(([, label]) => label);
  }

  const outer = "Taper angle to centreline: 14.04°";
  const bore = "Internal taper angle to centreline: 5.71°";
  const moved = { index: 0, dimensionsChanged: true };
  deepEqual(draw(), []);
  deepEqual(draw({ index: 0, field: "start" }), []);
  deepEqual(draw({ ...moved, field: "start" }), [outer]);
  deepEqual(draw({ ...moved, field: "front" }), [outer, bore]);
  deepEqual(draw({ ...moved, field: "length" }), [outer, bore, "Taper angle to centreline: 5.71°"]);
  deepEqual(draw({ ...moved, field: "innerEnd" }), [bore]);
  const internal = /translate\(([^ ]+) ([^)]+)\) rotate\(([^)]+)\)"\s+role="img" aria-label="Internal taper angle to centreline: 5\.71°"/
    .exec(drawingLayer.innerHTML);
  ok(internal);
  const [x, y, angle] = internal.slice(1).map(Number);
  const lowerWallY = 250 - (x - 300) / 10;
  ok(y >= 200 && y < lowerWallY);
  ok(angle < 0);
});

test("section tools put a − mid-section or a + at each section end on the centreline", () => {
  const sections = [
    { length: "20", start: "30", end: "20", innerStart: "2" },
    { length: "10", start: "20", end: "" },
  ];
  const drawingLayer = { innerHTML: "" };
  const profile = { ...createProfile(sections, "40", "60"), originZ: 0 };
  const size = { width: 600, height: 400 };
  const view = { scale: 10, centreZ: -10, centreRadius: 3 };
  function draw(selection, drag, sectionTool) {
    renderLatheCanvas(drawingLayer, size, {
      profile,
      sections,
      selection,
      showContainment: false,
      drag,
      viewOverride: view,
      currentCorner: () => undefined,
      previewMoves: [],
      sectionTool,
    });
    return drawingLayer.innerHTML;
  }

  doesNotMatch(draw({ node: "part" }), /data-section-action/);
  const partMode = draw({ node: "part" }, undefined, "delete");
  const targets = (html, action) => [...html.matchAll(new RegExp(`data-section-action="${action}"[\\s\\S]*?translate\\(([^ ]+) ([^)]+)\\)`, "g"))]
    .map(([, x, y]) => [Number(x), Number(y)]);
  deepEqual(targets(partMode, "delete"), [[300, 170], [150, 170]]);
  deepEqual(targets(draw({ node: "part" }, undefined, "add"), "add"), [[400, 170], [200, 170], [200, 170], [100, 170]]);
  doesNotMatch(partMode, /data-field="innerBoth"/);
  const sectionMode = draw({ node: "section", index: 0 }, undefined, "delete");
  doesNotMatch(sectionMode, /data-section-action/);
  match(sectionMode, /data-field="innerBoth"/);
  doesNotMatch(draw({ node: "part" }, { field: "part" }, "delete"), /data-section-action/);
});
