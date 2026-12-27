import { deepEqual, throws } from "node:assert/strict";
import { test } from "node:test";
import {
  areaEdgeReferences, chamferableCornerIndices, chamferArea, chamferCornerIndex, moveAreaLimit, nearestChamferCorner,
} from "../site/domain/machining-area.mjs";
import { createProfile } from "../site/domain/profile.mjs";
import {
  addSection, dragDiameter, dragFront, dragInternalDiameter, dragLength, dragPart, dragStockDiameter, dragStockLength,
  flipSections, sectionTaperAngle, snapToBoundary,
} from "../site/domain/section.mjs";

const sections = [
  { length: "18", start: "20", end: "" },
  { length: "12", start: "26", end: "32" },
  { length: "24", start: "32", end: "" },
];

test("length and diameter rows form an ordered stepped and tapered radius profile", () => {
  const { points, stockLength, length } = createProfile(sections, "40", "80");
  deepEqual(points, [[0, 0], [10, 0], [10, -18], [13, -18], [16, -30], [16, -54], [0, -54]]);
  deepEqual([length, stockLength], [54, 80]);
  throws(() => createProfile(sections, "30", "80"), /Section 2 is wider than the stock/);
  throws(() => createProfile(sections, "40", "50"), /part is longer than the stock/);
});

test("chamfer corner choices include only sharp external axial/radial vertices", () => {
  const { points } = createProfile(sections, "40", "80");
  deepEqual(chamferableCornerIndices(points), [1, 5]);
  deepEqual(chamferableCornerIndices(createProfile(
    [{ length: "20", start: "20", end: "" }], "40", "80",
  ).points), [1, 2]);
  const front = { chamferSide: "Front", chamferSize: 1, area: { back: 0, front: 0, inner: 10, outer: 10 } };
  const back = { chamferSide: "Back", chamferSize: 2, area: { back: -54, front: -54, inner: 16, outer: 16 } };
  deepEqual(chamferArea(front), { back: -1, front: 0, inner: 9, outer: 10 });
  deepEqual(chamferArea(back), { back: -54, front: -52, inner: 14, outer: 16 });
  deepEqual([chamferCornerIndex(points, front), chamferCornerIndex(points, back)], [1, 5]);
  throws(() => chamferCornerIndex(points, { ...back, chamferSide: "Front" }), /front corner/);
});

test("chamfer containment snaps to the nearest corner on the chosen side", () => {
  const { points } = createProfile([
    { length: "18", start: "20", end: "" },
    { length: "12", start: "26", end: "" },
  ], "40", "80");
  const front = chamferableCornerIndices(points, "Front");
  deepEqual(nearestChamferCorner(points, front, [10, 0]), 1);
  deepEqual(nearestChamferCorner(points, front, [12, -29]), 3);
  deepEqual(nearestChamferCorner(points, chamferableCornerIndices(points, "Back"), [12, -29]), 4);
});

test("a chamfer operation can target a section chamfer with its own size", () => {
  const { points, sectionChamfers } = createProfile([
    { length: "20", start: "20", end: "", startCorner: { type: "chamfer", size: "1" } },
  ], "40", "80");
  deepEqual(points.slice(0, 3), [[0, 0], [9, 0], [10, -1]]);
  const front = chamferableCornerIndices(points, "Front", sectionChamfers);
  deepEqual(front, [1]);
  deepEqual(nearestChamferCorner(points, front, [10, 0], sectionChamfers), 1);
  deepEqual(chamferCornerIndex(points, {
    chamferSide: "Front", chamferSize: 2, area: { back: 0, front: 0, inner: 10, outer: 10 },
  }, sectionChamfers), 1);
});

test("internal section diameters form stepped, tapered and blind voids without changing the outside toolpath", () => {
  const withBore = [
    { ...sections[0], innerStart: "12", innerEnd: "" },
    { ...sections[1], innerStart: "8", innerEnd: "0" },
    sections[2],
  ];
  const profile = createProfile(withBore, "40", "80");
  deepEqual(profile.points, createProfile(sections, "40", "80").points);
  deepEqual(profile.internalContours, [[[6, 0], [6, -18], [4, -18], [0, -30]]]);
  throws(() => createProfile([{ length: "20", start: "20", end: "", innerStart: "20" }], "40", "80"),
    /internal diameter.*smaller/i);
  throws(() => createProfile([{
    length: "20", start: "20", end: "", innerStart: "18", startCorner: { type: "chamfer", size: "2" },
  }], "40", "80"), /internal diameter.*smaller/i);
});

test("taper angle is measured from the centreline and omitted for invalid or straight sections", () => {
  deepEqual(Number(sectionTaperAngle(18, 20, 30).toFixed(2)), 15.52);
  deepEqual(sectionTaperAngle(18, 30, 20), sectionTaperAngle(18, 20, 30));
  deepEqual(sectionTaperAngle(18, 20, 20), undefined);
  deepEqual(sectionTaperAngle(0, 20, 30), undefined);
});

test("bore treatments shape the mouth and shoulder without changing the outside toolpath", () => {
  const bored = [
    { length: "10", start: "20", end: "", innerStart: "12",
      innerStartCorner: { type: "chamfer", size: "1" } },
    { length: "10", start: "20", end: "", innerStart: "8",
      innerStartCorner: { type: "fillet", size: "1" } },
  ];
  const profile = createProfile(bored, "40", "60");
  deepEqual(profile.points, createProfile(bored.map(({ innerStartCorner, ...section }) => section), "40", "60").points);
  const [contour] = profile.internalContours;
  deepEqual(contour.slice(0, 3), [[7, 0], [6, -1], [6, -10]]);
  deepEqual(contour.at(-2), [4, -11]);
  deepEqual(contour.some(([r, z]) => r > 4 && r < 5 && z < -10 && z > -11), true);
  deepEqual(profile.cornerLimits["0:innerStart"].chamfer < 4, true);
  throws(() => createProfile(bored.with(0, {
    ...bored[0], innerStartCorner: { type: "chamfer", size: "4" },
  }), "40", "60"), /finished outside diameter/);
});

test("dragging an interior boundary preserves the next endpoint and keeps sections valid", () => {
  const profile = createProfile(sections, "40", "80");
  const moved = dragLength(sections, 0, 40, profile);
  deepEqual(moved.map(({ length }) => Number(length)), [29.9, 0.1, 24]);
  deepEqual(createProfile(moved, "40", "80").points.slice(4), profile.points.slice(4));
});

test("handle drags snap to half millimetres and stay inside stock", () => {
  const profile = createProfile(sections, "40", "60");
  const { sections: wide } = dragDiameter(sections, 0, "both", 50, profile, 1);
  deepEqual(wide[0], { length: "18", start: "40", end: "" });
  deepEqual(dragDiameter(sections, 0, "start", 2.26, profile, 1).sections[0],
    { length: "18", start: "22.5", end: "20" });
  const longer = dragLength(sections, 2, 5.26, profile);
  deepEqual(createProfile(longer, "40", "60").length, 59.5);
  deepEqual(dragLength(sections, 2, 10, profile)[2].length, "30");
});

test("internal diameter handles preserve the opposite end and leave a minimum wall", () => {
  const bored = [{ length: "20", start: "20", end: "", innerStart: "8" }];
  const profile = createProfile(bored, "40", "60");
  const movedStart = dragInternalDiameter(bored, 0, "innerStart", 3.26, profile).sections;
  deepEqual(movedStart[0], {
    length: "20", start: "20", end: "", innerStart: "11.5", innerEnd: "8",
  });
  deepEqual(createProfile(movedStart, "40", "60").internalContours[0][0], [5.75, 0]);

  const movedEnd = dragInternalDiameter(bored, 0, "innerEnd", 20, profile).sections;
  deepEqual(movedEnd[0].innerEnd, "19.9");
  deepEqual(createProfile(movedEnd, "40", "60").internalContours[0][1], [9.95, -20]);
  const closedEnd = dragInternalDiameter(bored, 0, "innerEnd", -10, profile).sections;
  deepEqual(createProfile(closedEnd, "40", "60").internalContours[0], [[4, 0], [0, -20]]);
});

test("the internal diameter bar keeps both ends equal within the finished exterior", () => {
  const bored = [{
    length: "20", start: "20", end: "", innerStart: "8", innerEnd: "8",
    endCorner: { type: "chamfer", size: "2" },
  }];
  const profile = createProfile(bored, "40", "60");
  const resized = dragInternalDiameter(bored, 0, "innerBoth", 50, profile).sections;
  deepEqual(createProfile(resized, "40", "60").internalContours, [[[7.95, 0], [7.95, -20]]]);

  const inherited = bored.with(0, { ...bored[0], innerEnd: "" });
  const adjusted = dragInternalDiameter(inherited, 0, "innerBoth", 2.26, profile).sections;
  deepEqual([adjusted[0].innerStart, adjusted[0].innerEnd], ["10.5", ""]);

  const solid = [{ length: "20", start: "20", end: "" }];
  const solidProfile = createProfile(solid, "40", "60");
  const created = dragInternalDiameter(solid, 0, "innerBoth", 6, solidProfile).sections;
  deepEqual([created[0].innerStart, created[0].innerEnd], ["6", undefined]);
  deepEqual(createProfile(created, "40", "60").internalContours, [[[3, 0], [3, -20]]]);
});

test("dragging the internal bar onto the outside removes the bore and its corner treatments", () => {
  const bored = [{
    length: "20", start: "20", end: "", innerStart: "8", innerEnd: "8",
    innerStartCorner: { type: "chamfer", size: "1" },
    innerEndCorner: { type: "fillet", size: "1" },
  }];
  const profile = createProfile(bored, "40", "60");
  const resized = dragInternalDiameter(bored, 0, "innerBoth", 8, profile).sections;
  deepEqual(resized[0].innerStart, "16");
  deepEqual(dragInternalDiameter(bored, 0, "innerBoth", 12, profile, resized).sections, resized);
  const removed = dragInternalDiameter(bored, 0, "innerBoth", -8, profile).sections;
  deepEqual(removed[0].innerStart, "");
  deepEqual(removed[0].innerEnd, "");
  deepEqual("innerStartCorner" in removed[0] || "innerEndCorner" in removed[0], false);
  deepEqual(createProfile(removed, "40", "60").internalContours, []);
});

test("diameter drags snap exactly across a gap and leave the target unchanged", () => {
  const part = sections.with(2, { ...sections[2], start: "32.3" });
  const profile = createProfile(part, "40", "60");
  const snapped = dragDiameter(part, 0, "both", 12.2, profile, 0.5);
  deepEqual(snapped.sections, part.with(0, { ...part[0], start: "32.3" }));
  deepEqual(snapped.alignment, { radius: 16.15, fromZ: -18, toZ: -30 });

  const outside = dragDiameter(part, 0, "start", 13, profile, 0.5);
  deepEqual(outside.sections[0].start, "33");
  deepEqual(outside.alignment, undefined);
  const matched = dragDiameter(part, 1, "end", -5.8, profile, 0.5);
  deepEqual(matched.sections[1], { length: "12", start: "26", end: "26" });
  deepEqual(matched.alignment, { radius: 13, fromZ: -30, toZ: -18 });
  const straight = createProfile(matched.sections, "40", "60");
  deepEqual(dragDiameter(matched.sections, 1, "both", 2, straight, 0.5).sections[1],
    { length: "12", start: "28", end: "28" });

  const bored = [
    { length: "10", start: "30", end: "", innerStart: "10" },
    { length: "10", start: "30", end: "", innerStart: "12.3" },
  ];
  const boredProfile = createProfile(bored, "40", "60");
  const bore = dragInternalDiameter(bored, 0, "innerBoth", 2.2, boredProfile, bored, 0.5);
  deepEqual(bore.sections[0].innerStart, "12.3");
  deepEqual(bore.alignment, { radius: 6.15, fromZ: -10, toZ: -10 });
  deepEqual(dragInternalDiameter(bored, 0, "innerBoth", 2.2, boredProfile).alignment, undefined);
});

test("containment limits snap to the nearest boundary only within tolerance", () => {
  deepEqual(snapToBoundary(14.7, [10, 15, 20], 0.4), 15);
  deepEqual(snapToBoundary(14.5, [10, 15, 20], 0.4), 14.5);
});

test("containment limits measure to the nearest edges either side unless on an edge", () => {
  const profile = createProfile(sections, "40", "80");
  deepEqual(areaEdgeReferences(profile, "front", 2), [
    { target: 0, distance: 2, segments: [[[0, 0], [10, 0]], [[0, 0], [20, 0]]] },
  ]);
  deepEqual(areaEdgeReferences(profile, "back", -20), [
    { target: -30, distance: 10, segments: [] },
    { target: -18, distance: 2, segments: [[[10, -18], [13, -18]]] },
  ]);
  deepEqual(areaEdgeReferences(profile, "outer", 20), [
    { target: 20, distance: 0, segments: [[[20, -80], [20, 0]]] },
  ]);
});

test("containment limits snap to off-grid edges before stepping 0.5 mm", () => {
  const limits = [-80, 0];
  deepEqual(moveAreaLimit("back", -20, 1.75, limits, [-18.2], 0.1), -18.2);
  deepEqual(moveAreaLimit("back", -20, 1.6, limits, [-18.2], 0.1), -18.5);
  deepEqual(moveAreaLimit("outer", 10, 0.3, [0, 40], [], 0.1), 10.25);
});

test("containment limits measure to bore edges", () => {
  const profile = createProfile([{ length: "20", start: "20", end: "", innerStart: "8" }], "30", "40");
  deepEqual(areaEdgeReferences(profile, "outer", 4), [
    { target: 4, distance: 0, segments: [[[4, 0], [4, -20]]] },
  ]);
  deepEqual(areaEdgeReferences(profile, "outer", 6).map(({ target }) => target), [4, 10]);
});

test("rounds both corners at a section joint without moving the section endpoints", () => {
  const stepped = [
    { length: "20", start: "40", end: "", endCorner: { type: "fillet", size: "2" } },
    { length: "20", start: "20", end: "", startCorner: { type: "fillet", size: "2" } },
  ];
  const profile = createProfile(stepped, "50", "50");
  const hasPoint = (radius, z) => profile.points.some((point) =>
    Math.abs(point[0] - radius) < 1e-9 && Math.abs(point[1] - z) < 1e-9);

  deepEqual(profile.spans[0].end, [20, -20]);
  deepEqual(profile.spans[1].start, [10, -20]);
  deepEqual(hasPoint(20, -18), true);
  deepEqual(hasPoint(18, -20), true);
  deepEqual(hasPoint(12, -20), true);
  deepEqual(hasPoint(10, -22), true);
  deepEqual(hasPoint(20, -20), false);
  deepEqual(hasPoint(10, -20), false);
});

test("rejects a corner radius that cannot fit on the shoulder", () => {
  const stepped = [
    { length: "20", start: "40", end: "", endCorner: { type: "fillet", size: "11" } },
    { length: "20", start: "20", end: "" },
  ];
  throws(() => createProfile(stepped, "50", "50"), /Section 1 end corner is too large/);
});

test("fillets round external and internal end-dot corners while chamfers cut straight setbacks", () => {
  const sectionsWithEdges = [
    { length: "20", start: "20", end: "", startCorner: { type: "fillet", size: "2" } },
    { length: "20", start: "30", end: "", startCorner: { type: "chamfer", size: "2" } },
  ];
  const profile = createProfile(sectionsWithEdges, "40", "50");
  const hasPoint = (radius, z) => profile.points.some((point) =>
    Math.abs(point[0] - radius) < 1e-9 && Math.abs(point[1] - z) < 1e-9);

  deepEqual(hasPoint(8, 0), true);
  deepEqual(hasPoint(10, -2), true);
  deepEqual(hasPoint(13, -20), true);
  deepEqual(hasPoint(15, -22), true);
  deepEqual(hasPoint(10, 0), false);
  deepEqual(profile.cornerLimits["0:start"], { fillet: 10, chamfer: 10 });
  deepEqual(profile.cornerLimits["1:start"].fillet > 0, true);
  throws(() => createProfile([
    { length: "20", start: "20", end: "", startCorner: { type: "fillet", size: "11" } },
    { length: "20", start: "30", end: "" },
  ], "40", "50"), /Section 1 start corner is too large/);
});

test("the front handle resizes only the first section and respects stock clearance", () => {
  const profile = createProfile(sections, "40", "60");
  const moved = dragFront(sections, -4.26, profile);
  const updated = createProfile(moved.sections, "40", "60", moved.frontZ);
  deepEqual(updated.spans[0], { ...profile.spans[0], start: [10, -4.5] });
  deepEqual(updated.spans.slice(1), profile.spans.slice(1));
  deepEqual(dragFront(moved.sections, 10, updated), { sections, frontZ: 0 });
  deepEqual(dragFront(sections, -40, profile).sections[0].length, "0.1");
  deepEqual(dragLength(moved.sections, 2, 10, updated)[2].length, "30");
});

test("moving the part along Z preserves its section lengths and stops at both stock faces", () => {
  const profile = createProfile(sections, "40", "60", -2);
  deepEqual(dragPart(10, profile), 0);
  deepEqual(dragPart(-10, profile), -6);
  const moved = createProfile(sections, "40", "60", dragPart(-1.26, profile));
  deepEqual(moved.spans.map(({ start, end }) => [start[1], end[1]]),
    profile.spans.map(({ start, end }) => [start[1] - 1.5, end[1] - 1.5]));
  deepEqual([dragStockLength(3, profile), dragStockLength(-3, profile), dragStockLength(-100, profile)],
    [{ stockLength: 63, frontZ: -5 }, { stockLength: 57, frontZ: 0 }, { stockLength: 54, frontZ: 0 }]);
  deepEqual(dragStockLength(500, profile), { stockLength: 300, frontZ: -242 });
  deepEqual([dragStockDiameter(-100, profile), dragStockDiameter(5.3, profile)], [32, 45.5]);
});

test("added sections continue the diameters and corners at the chosen end of a section", () => {
  const chamfer = { type: "chamfer", size: "1" };
  const parts = [
    { length: "10", start: "30", end: "", startCorner: chamfer },
    { length: "12", start: "26", end: "32", innerStart: "", innerEnd: "8", endCorner: chamfer, innerEndCorner: chamfer },
  ];
  deepEqual(addSection(parts, 0, "start"), [
    { length: "5", start: "30", end: "", startCorner: chamfer },
    { length: "10", start: "30", end: "" },
    parts[1],
  ]);
  deepEqual(addSection(parts, 1, "start")[1], { length: "5", start: "26", end: "" });
  deepEqual(addSection(parts, 1, "end").slice(1), [
    { length: "12", start: "26", end: "32", innerStart: "", innerEnd: "8" },
    { length: "5", start: "32", end: "", innerStart: "8", endCorner: chamfer, innerEndCorner: chamfer },
  ]);
  const before = createProfile(parts, "40", "40");
  const after = createProfile(addSection(parts, 0, "end"), "40", "40");
  deepEqual([after.frontZ, after.length], [before.frontZ, before.length + 5]);
  // Behind a taper, the new section meets an equal cylinder in a straight line, so the corner stays put.
  const tapered = [
    { length: "10", start: "30", end: "20", endCorner: chamfer },
    { length: "10", start: "20", end: "", startCorner: chamfer },
  ];
  const added = addSection(tapered, 0, "end");
  deepEqual(added, [tapered[0], { length: "5", start: "20", end: "" }, { length: "10", start: "20", end: "" }]);
  createProfile(added, "40", "40");
});

test("flipping the part mirrors its outline, bore and corners about its middle", () => {
  const chamfer = { type: "chamfer", size: "1" };
  const parts = [
    { length: "10", start: "30", end: "", startCorner: chamfer, innerStart: "", innerEnd: "8" },
    { length: "15", start: "20", end: "26", innerStart: "8", innerEndCorner: chamfer },
    { length: "5", start: "36", end: "" },
  ];
  const mirror = (points) => points.map(([radius, z]) => [radius, -30 - z]).reverse();
  const before = createProfile(parts, "40", "50");
  const after = createProfile(flipSections(parts), "40", "50");
  deepEqual(after.points, mirror(before.points));
  deepEqual(after.internalContours, before.internalContours.map(mirror));
});
