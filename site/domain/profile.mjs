import { clamp, clean } from "./number.mjs";

export const MAX_SECTIONS = 12;
export const MIN_DIMENSION = 0.1;
export const MAX_DIMENSION = 200;
export const MAX_LENGTH = 300;

export class ProfileConstraintError extends Error {}

function cornerMetrics(points, index) {
  const previous = points[index - 1];
  const current = points[index];
  const next = points[index + 1];
  const toPrevious = [previous[1] - current[1], previous[0] - current[0]];
  const toNext = [next[1] - current[1], next[0] - current[0]];
  const previousLength = Math.hypot(...toPrevious);
  const nextLength = Math.hypot(...toNext);
  const previousUnit = toPrevious.map((value) => value / previousLength);
  const nextUnit = toNext.map((value) => value / nextLength);
  const angle = Math.acos(clamp(previousUnit[0] * nextUnit[0] + previousUnit[1] * nextUnit[1], -1, 1));
  if (Math.PI - angle < 1e-8 || angle < 1e-8) return undefined;
  return { previousUnit, nextUnit, angle, filletFactor: 1 / Math.tan(angle / 2) };
}

function cornerTreatment(points, index, corner) {
  const metrics = cornerMetrics(points, index);
  if (!metrics) {
    throw new ProfileConstraintError(`${corner.label} needs a change in direction.`);
  }
  const { previousUnit, nextUnit, angle } = metrics;
  const trimFactor = corner.type === "fillet" ? metrics.filletFactor : 1;
  const trim = corner.size * trimFactor;
  const current = points[index];
  const tangentIn = [
    current[0] + previousUnit[1] * trim,
    current[1] + previousUnit[0] * trim,
  ];
  const tangentOut = [
    current[0] + nextUnit[1] * trim,
    current[1] + nextUnit[0] * trim,
  ];
  if (corner.type === "chamfer") {
    return { ...corner, trim, trimFactor, tangentIn, tangentOut };
  }
  const bisector = [previousUnit[0] + nextUnit[0], previousUnit[1] + nextUnit[1]];
  const bisectorLength = Math.hypot(...bisector);
  const centreDistance = corner.size / Math.sin(angle / 2);
  const centre = [
    current[1] + bisector[0] / bisectorLength * centreDistance,
    current[0] + bisector[1] / bisectorLength * centreDistance,
  ];
  const startVector = [tangentIn[1] - centre[0], tangentIn[0] - centre[1]];
  const endVector = [tangentOut[1] - centre[0], tangentOut[0] - centre[1]];
  const sweep = Math.atan2(
    startVector[0] * endVector[1] - startVector[1] * endVector[0],
    startVector[0] * endVector[0] + startVector[1] * endVector[1],
  );
  return {
    ...corner,
    trim,
    trimFactor,
    centre,
    tangentIn,
    tangentOut,
    startAngle: Math.atan2(startVector[1], startVector[0]),
    sweep,
  };
}

function cornerLimits(points, corners, keys) {
  const prepared = new Map([...corners].filter(([, corner]) => corner.size > 0)
    .map(([index, corner]) => [index, cornerTreatment(points, index, corner)]));
  for (let index = 0; index < points.length - 1; index++) {
    const before = prepared.get(index);
    const after = prepared.get(index + 1);
    const length = Math.hypot(points[index][0] - points[index + 1][0], points[index][1] - points[index + 1][1]);
    if ((before?.trim ?? 0) + (after?.trim ?? 0) > length + 1e-9) {
      const corner = before ?? after;
      throw new ProfileConstraintError(`${corner.label} is too large.`);
    }
  }

  const limits = {};
  for (const [key, index] of keys) {
    const metrics = cornerMetrics(points, index);
    if (!metrics) {
      limits[key] = { fillet: 0, chamfer: 0 };
      continue;
    }
    let fillet = Infinity;
    let chamfer = Infinity;
    for (const segment of [index - 1, index]) {
      const length = Math.hypot(
        points[segment][0] - points[segment + 1][0],
        points[segment][1] - points[segment + 1][1],
      );
      const other = prepared.get(segment === index - 1 ? index - 1 : index + 1);
      const available = Math.max(0, length - (other?.trim ?? 0));
      fillet = Math.min(fillet, available / metrics.filletFactor);
      chamfer = Math.min(chamfer, available);
    }
    limits[key] = {
      fillet: clean(Math.min(MAX_DIMENSION, fillet)),
      chamfer: clean(Math.min(MAX_DIMENSION, chamfer)),
    };
  }
  return limits;
}

function applyCornerTreatments(points, corners, sectionChamfers) {
  const prepared = new Map([...corners].filter(([, corner]) => corner.size > 0)
    .map(([index, corner]) => [index, cornerTreatment(points, index, corner)]));
  const rounded = [points[0]];
  for (let index = 1; index < points.length - 1; index++) {
    const treatment = prepared.get(index);
    if (!treatment) {
      rounded.push(points[index]);
      continue;
    }
    if (treatment.type === "chamfer") {
      // The first endpoint's contour index identifies the original corner.
      if (sectionChamfers) sectionChamfers[rounded.length] = points[index];
      rounded.push(treatment.tangentIn, treatment.tangentOut);
      continue;
    }
    rounded.push(treatment.tangentIn);
    const maxSweep = 2 * Math.acos(clamp(1 - 0.01 / treatment.size, -1, 1));
    const count = Math.max(1, Math.ceil(Math.abs(treatment.sweep) / maxSweep));
    for (let step = 1; step <= count; step++) {
      if (step === count) {
        rounded.push(treatment.tangentOut);
        continue;
      }
      const angle = treatment.startAngle + treatment.sweep * step / count;
      rounded.push([
        treatment.centre[1] + treatment.size * Math.sin(angle),
        treatment.centre[0] + treatment.size * Math.cos(angle),
      ]);
    }
  }
  rounded.push(points.at(-1));
  return rounded;
}

export function overlapSamples([a, b], back, front) {
  const low = Math.max(back, Math.min(a[1], b[1]));
  const high = Math.min(front, Math.max(a[1], b[1]));
  if (low > high) return [];
  if (a[1] === b[1]) return [a, b];
  return [low, high].map((z) => [a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]), z]);
}

function boreFits(contour, surface) {
  return contour.slice(1).every((end, index) => {
    const start = contour[index];
    const boreAt = (z) => start[1] === end[1] ? Math.max(start[0], end[0])
      : start[0] + (end[0] - start[0]) * (z - start[1]) / (end[1] - start[1]);
    return surface.every((segment) => overlapSamples(segment, end[1], start[1])
      .every(([radius, z]) => boreAt(z) <= 0 || boreAt(z) < radius - 1e-9));
  });
}

export function createProfile(sections, stockDiameter, stockLengthInput, frontZ = 0) {
  if (!sections.length || sections.length > MAX_SECTIONS) {
    throw new Error(`Use between 1 and ${MAX_SECTIONS} sections.`);
  }

  function dimension(value, label, max = MAX_DIMENSION, min = MIN_DIMENSION) {
    const text = typeof value === "string" ? value.trim() : "";
    const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN;
    if (!Number.isFinite(number) || number < min || number > max) {
      throw new Error(`${label} must be between ${min} and ${max} mm.`);
    }
    return number;
  }

  const stockRadius = dimension(stockDiameter, "Stock diameter") / 2;
  const stockLength = dimension(stockLengthInput, "Stock length", MAX_LENGTH);
  if (!Number.isFinite(frontZ) || frontZ > 0) {
    throw new Error("The part front cannot extend beyond the stock front.");
  }
  const contour = [];
  const corners = new Map();
  const cornerKeys = new Map();
  const spans = [];
  const internalSpans = [];
  let length = 0;
  function point(radius, z) {
    const last = contour.at(-1);
    if (last && radius === last[0] && z === last[1]) return contour.length - 1;
    contour.push([radius, z]);
    return contour.length - 1;
  }

  function readCorner(value, label) {
    if (value === undefined || value === null) return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${label} must be a fillet or chamfer.`);
    }
    if (value.type !== "fillet" && value.type !== "chamfer") {
      throw new Error(`${label} must be a fillet or chamfer.`);
    }
    const size = dimension(value.size, `${label} size`, MAX_DIMENSION, 0);
    return size ? { type: value.type, size, label } : undefined;
  }

  function addCorner(keys, treatments, key, index, treatment) {
    keys.set(key, index);
    if (!treatment) return;
    const existing = treatments.get(index);
    if (existing && (existing.type !== treatment.type || existing.size !== treatment.size)) {
      throw new ProfileConstraintError(`${treatment.label} conflicts with another corner treatment.`);
    }
    treatments.set(index, treatment);
  }

  sections.forEach(({ length: input, start, end }, index) => {
    const label = `Section ${index + 1}`;
    const span = dimension(input, `${label} length`);
    const first = dimension(start, `${label} start diameter`) / 2;
    const hasEndDiameter = end.trim() !== "";
    const last = hasEndDiameter ? dimension(end, `${label} end diameter`) / 2 : first;
    if (Math.max(first, last) > stockRadius) {
      throw new Error(`${label} is wider than the stock.`);
    }
    const startZ = clean(frontZ - length);
    const startIndex = point(first, startZ);
    length += span;
    const endZ = clean(frontZ - length);
    const endIndex = point(last, endZ);
    const startCorner = readCorner(sections[index].startCorner,
      `Section ${index + 1} start corner`);
    const endCorner = readCorner(sections[index].endCorner,
      `Section ${index + 1} end corner`);
    addCorner(cornerKeys, corners, `${index}:start`, startIndex + 1, startCorner);
    addCorner(cornerKeys, corners, `${index}:end`, endIndex + 1, endCorner);
    spans.push({
      start: [first, startZ],
      end: [last, endZ],
      hasEndDiameter,
    });
    const innerStart = sections[index].innerStart?.trim()
      ? dimension(sections[index].innerStart, `${label} internal start diameter`, MAX_DIMENSION, 0) / 2 : 0;
    const innerEnd = sections[index].innerEnd?.trim()
      ? dimension(sections[index].innerEnd, `${label} internal end diameter`, MAX_DIMENSION, 0) / 2 : innerStart;
    internalSpans.push({ start: [innerStart, startZ], end: [innerEnd, endZ] });
  });
  const backZ = spans.at(-1).end[1];
  if (backZ < -stockLength) {
    throw new Error(frontZ ? "The part extends beyond the back of the stock." : "The part is longer than the stock.");
  }
  const outline = [[0, frontZ], ...contour, [0, backZ]];
  const limits = cornerLimits(outline, corners, cornerKeys);
  const sectionChamfers = {};
  const points = applyCornerTreatments(outline, corners, sectionChamfers);
  const exterior = points.slice(1, -1);
  const surface = exterior.slice(1).map((end, index) => [exterior[index], end]);
  const bores = [];
  for (const [index, { start, end }] of internalSpans.entries()) {
    const startCorner = readCorner(sections[index].innerStartCorner, `Section ${index + 1} internal start corner`);
    const endCorner = readCorner(sections[index].innerEndCorner, `Section ${index + 1} internal end corner`);
    if ((!start[0] && startCorner) || (!end[0] && endCorner)) {
      throw new Error(`Section ${index + 1} internal corner needs a positive bore diameter.`);
    }
    if (!start[0] && !end[0]) continue;
    if (!boreFits([start, end], surface)) {
      throw new ProfileConstraintError(`Section ${index + 1} internal diameter must be smaller than the finished outside diameter.`);
    }
    let bore = bores.at(-1);
    const previous = bore?.contour;
    if (previous && previous.at(-1)[1] === start[1] && previous.at(-1)[0] > 0 && start[0] > 0) {
      if (previous.at(-1)[0] !== start[0]) previous.push(start);
    } else {
      bore = { contour: [start], keys: new Map(), treatments: new Map() };
      bores.push(bore);
    }
    if (start[0]) addCorner(bore.keys, bore.treatments, `${index}:innerStart`, bore.contour.length, startCorner);
    bore.contour.push(end);
    if (end[0]) addCorner(bore.keys, bore.treatments, `${index}:innerEnd`, bore.contour.length, endCorner);
  }
  const internalContours = bores.map(({ contour, keys, treatments }) => {
    // Supply radial neighbours at the mouth or blind cap, then omit them from the drawn cavity.
    const first = contour[0], last = contour.at(-1);
    const padded = [
      [first[1] === frontZ ? exterior[0][0] : 0, first[1]],
      ...contour,
      [last[1] === backZ ? exterior.at(-1)[0] : 0, last[1]],
    ];
    const render = (values) => applyCornerTreatments(padded, values).slice(1, -1);
    const treated = render(treatments);
    if (treatments.size && !boreFits(treated, surface)) {
      throw new ProfileConstraintError("An internal corner treatment reaches the finished outside diameter.");
    }
    const bounds = cornerLimits(padded, treatments, keys);
    const checked = new Map();
    for (const [key, index] of keys) {
      if (!checked.has(index)) {
        const sizes = bounds[key];
        for (const type of ["fillet", "chamfer"]) {
          const fits = (size) => boreFits(render(new Map(treatments).set(index, { type, size })), surface);
          if (!sizes[type] || fits(sizes[type])) continue;
          let low = 0, high = sizes[type];
          for (let step = 0; step < 32; step++) {
            const mid = (low + high) / 2;
            if (fits(mid)) low = mid;
            else high = mid;
          }
          sizes[type] = Math.floor(low * 1e6) / 1e6;
        }
        checked.set(index, sizes);
      }
      limits[key] = checked.get(index);
    }
    return treated;
  });
  return {
    points, sectionChamfers, internalContours, internalSpans, stockRadius, stockLength, length, spans, frontZ,
    cornerLimits: limits,
  };
}
