import { snapHalfMillimetre, snapToBoundary } from "./section.mjs";

export const MIN_AREA_SPAN = 0.1;

const isAxialEdge = (edge) => edge === "back" || edge === "front";

// A dragged containment limit snaps to an edge near the pointer, so off-grid edges stay reachable;
// otherwise it steps 0.5 mm in Z or diameter.
export function moveAreaLimit(edge, before, delta, [min, max], targets, tolerance) {
  const clampLimit = (value) => Math.min(max, Math.max(min, value));
  const inRange = targets.filter((target) => target >= min && target <= max);
  const snapped = snapToBoundary(clampLimit(before + delta), inRange, tolerance);
  if (inRange.includes(snapped)) return snapped;
  return clampLimit(isAxialEdge(edge)
    ? snapHalfMillimetre(before, delta)
    : snapHalfMillimetre(2 * before, 2 * delta) / 2);
}

// Part, bore and stock edges that a containment limit snaps to: Z faces for axial limits, radii otherwise.
export function areaSnapTargets({ spans, internalSpans = [], stockRadius, stockLength }, edge) {
  return isAxialEdge(edge)
    ? [-stockLength, 0, ...spans.flatMap(({ start, end }) => [start[1], end[1]])]
    : [0, stockRadius, ...[...spans, ...internalSpans].flatMap(({ start, end }) => [start[0], end[0]])];
}

// The part, bore or stock edge a containment limit sits on, otherwise the nearest edges on each side,
// with the outline segments lying along each.
export function areaEdgeReferences(profile, edge, value) {
  const axis = isAxialEdge(edge) ? 1 : 0;
  const { points, internalContours = [], stockRadius: radius, stockLength: length } = profile;
  const outline = [
    ...points.slice(1).map((point, index) => [points[index], point]),
    ...internalContours.flatMap((contour) => [
      [[0, contour[0][1]], contour[0]],
      ...contour.slice(1).map((point, index) => [contour[index], point]),
      [contour.at(-1), [0, contour.at(-1)[1]]],
    ]),
    [[0, 0], [radius, 0]], [[0, -length], [radius, -length]], [[radius, -length], [radius, 0]], [[0, -length], [0, 0]],
  ];
  const targets = areaSnapTargets(profile, edge);
  const on = targets.find((target) => Math.abs(target - value) <= 1e-6);
  const nearest = on === undefined ? [
    Math.max(...targets.filter((target) => target < value)),
    Math.min(...targets.filter((target) => target > value)),
  ].filter(Number.isFinite) : [on];
  return nearest.map((target) => ({
    target,
    distance: Math.abs(value - target),
    segments: outline.filter((segment) => segment.every((point) => Math.abs(point[axis] - target) <= 1e-6)),
  }));
}

export function chamferCornerPoint(points, index, sectionChamfers) {
  return sectionChamfers?.[index] ?? points?.[index];
}

function nextCornerNeighbour(points, index, sectionChamfers) {
  return points[index + (sectionChamfers?.[index] ? 2 : 1)];
}

export function chamferableCornerIndices(points, side, sectionChamfers) {
  if (!Array.isArray(points) || points.length < 3) return [];
  const indices = [];
  for (let index = 1; index < points.length - 1; index++) {
    const [x, z] = chamferCornerPoint(points, index, sectionChamfers);
    if (x <= 1e-6) continue;
    const [previousX, previousZ] = points[index - 1];
    const [nextX, nextZ] = nextCornerNeighbour(points, index, sectionChamfers);
    const incoming = [x - previousX, z - previousZ];
    const outgoing = [nextX - x, nextZ - z];
    const axialOrRadial = ([dx, dz]) =>
      (Math.abs(dx) <= 1e-6 && Math.abs(dz) > 1e-6)
      || (Math.abs(dz) <= 1e-6 && Math.abs(dx) > 1e-6);
    const turn = incoming[0] * outgoing[1] - incoming[1] * outgoing[0];
    const perpendicular = Math.abs(incoming[0] * outgoing[0] + incoming[1] * outgoing[1])
      <= 1e-6 * Math.hypot(...incoming) * Math.hypot(...outgoing);
    if (axialOrRadial(incoming) && axialOrRadial(outgoing)
        && perpendicular && turn < -1e-6
        && (side === undefined || chamferCornerSide(points, index, sectionChamfers) === side)) {
      indices.push(index);
    }
  }
  return indices;
}

export function chamferCornerSide(points, index, sectionChamfers) {
  const [, z] = chamferCornerPoint(points, index, sectionChamfers);
  return points[index - 1][1] > z ? "Back" : "Front";
}

export function nearestChamferCorner(points, indices, [radius, z], sectionChamfers) {
  let nearest;
  let distance = Infinity;
  for (const index of indices) {
    const [cornerRadius, cornerZ] = chamferCornerPoint(points, index, sectionChamfers);
    const candidate = Math.hypot(cornerRadius - radius, cornerZ - z);
    if (candidate < distance) {
      nearest = index;
      distance = candidate;
    }
  }
  return nearest;
}

export function turningArea({ points, stockRadius }) {
  return {
    back: points.at(-1)[1],
    front: 2,
    inner: Math.max(0, Math.min(stockRadius - MIN_AREA_SPAN, ...points.slice(1, -1).map(([radius]) => radius))),
    outer: Math.max(stockRadius, MIN_AREA_SPAN),
  };
}

// The bore open at the part front, closed to the axis at its far end for internal planning.
export function frontBoreContour({ internalContours = [], frontZ }) {
  const contour = internalContours.find(([[, z]]) => z === frontZ);
  if (!contour) return null;
  const [radius, z] = contour.at(-1);
  return radius > 0 ? [...contour, [0, z]] : contour;
}

export function internalTurningArea(profile) {
  const bore = frontBoreContour(profile);
  if (!bore) throw new Error("Internal machining needs a bore open at the part front.");
  return {
    back: bore.at(-1)[1],
    front: 2,
    inner: 0,
    outer: Math.max(MIN_AREA_SPAN, ...bore.map(([radius]) => radius)),
  };
}

// Only the maximum diameter and the chosen side's Z limit are set; the other limits follow the chamfer size.
export const chamferAreaEdges = (chamferSide) => ["outer", chamferSide === "Back" ? "back" : "front"];

export function chamferArea({ area, chamferSide, chamferSize }) {
  const size = Number.isFinite(chamferSize) ? chamferSize : 0;
  const { outer } = area;
  return chamferSide === "Back"
    ? { back: area.back, front: area.back + size, inner: outer - size, outer }
    : { back: area.front - size, front: area.front, inner: outer - size, outer };
}

// The profile corner where the chamfer's two set limits meet.
export function chamferCornerIndex(points, operation, sectionChamfers) {
  const { chamferSide, chamferSize } = operation;
  if (!Number.isFinite(chamferSize) || chamferSize < 0.1) {
    throw new Error("Chamfer size must be at least 0.1 mm.");
  }
  const { outer, ...area } = chamferArea(operation);
  const z = chamferSide === "Back" ? area.back : area.front;
  const index = chamferableCornerIndices(points, chamferSide, sectionChamfers).find((candidate) => {
    const [radius, cornerZ] = chamferCornerPoint(points, candidate, sectionChamfers);
    return Math.abs(radius - outer) <= 1e-6 && Math.abs(cornerZ - z) <= 1e-6;
  });
  if (index === undefined) {
    throw new Error(`Drag the containment handles to a ${chamferSide.toLowerCase()} corner of the part.`);
  }
  if ([points[index - 1], nextCornerNeighbour(points, index, sectionChamfers)].some(([x, adjacentZ]) =>
    Math.hypot(x - outer, adjacentZ - z) <= chamferSize + 1e-6)) {
    throw new Error("Chamfer size must be smaller than both adjacent faces.");
  }
  return index;
}
