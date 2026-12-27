import { clamp, clean } from "./number.mjs";
import {
  createProfile, MAX_DIMENSION, MAX_LENGTH, MIN_DIMENSION, overlapSamples, ProfileConstraintError,
} from "./profile.mjs";

export const snapHalfMillimetre = (before, delta) => delta ? Math.round((before + delta) * 2) / 2 : before;

export function snapToBoundary(value, boundaries, tolerance) {
  let nearest;
  let distance = tolerance;
  for (const boundary of boundaries) {
    const candidateDistance = Math.abs(value - boundary);
    if (candidateDistance <= distance) {
      nearest = boundary;
      distance = candidateDistance;
    }
  }
  return nearest ?? value;
}

export function sectionTaperAngle(length, startDiameter, endDiameter) {
  if (![length, startDiameter, endDiameter].every(Number.isFinite)
      || length <= 0 || startDiameter <= 0 || endDiameter <= 0
      || startDiameter === endDiameter) return undefined;
  return Math.atan2(Math.abs(endDiameter - startDiameter), 2 * length) * 180 / Math.PI;
}

const ADDED_SECTION_LENGTH = "5";

// A neighbour's diameters at the end facing the added section and at its other end.
function facingDiameters(section, facesStart, inner) {
  const [start, end] = inner ? [section.innerStart, section.innerEnd] : [section.start, section.end];
  const first = Number(start?.trim() || 0);
  const last = end?.trim() ? Number(end) : first;
  return facesStart ? [first, last] : [last, first];
}

// Adds a plain section at one end of a section, continuing its diameters there.
// That end's corner treatments move to the far side of the new section, unless the joint there is
// straight; then they stay where they are. Sections behind it move toward the chuck.
export function addSection(sections, index, side) {
  const section = sections[index];
  if (!section) throw new RangeError("Choose a section to add beside.");
  const atStart = side === "start";
  const outer = atStart || !section.end.trim() ? section.start : section.end;
  const innerStart = section.innerStart?.trim() ?? "";
  const inner = atStart || !section.innerEnd?.trim() ? innerStart : section.innerEnd;
  const added = { length: ADDED_SECTION_LENGTH, start: outer, end: "" };
  if (Number(inner) > 0) added.innerStart = inner;
  const edge = atStart ? "Start" : "End";
  const facing = atStart ? "End" : "Start";
  const neighbourIndex = atStart ? index - 1 : index + 1;
  const neighbour = sections[neighbourIndex] && { ...sections[neighbourIndex] };
  const remaining = { ...section };
  for (const [key, alias, diameter, isInner] of [
    [`${edge.toLowerCase()}Corner`, `${facing.toLowerCase()}Corner`, outer, false],
    [`inner${edge}Corner`, `inner${facing}Corner`, inner, true],
  ]) {
    const straight = neighbour
      && facingDiameters(neighbour, !atStart, isInner).every((value) => value === Number(diameter || 0));
    if (straight) {
      // The neighbour's matching corner shares this point; keep one copy where it is.
      const treatment = section[key] ?? neighbour[alias];
      if (treatment) remaining[key] = treatment;
      delete neighbour[alias];
    } else if (section[key]) {
      added[key] = section[key];
      delete remaining[key];
    }
  }
  const result = sections.toSpliced(index, 1, ...(atStart ? [added, remaining] : [remaining, added]));
  if (neighbour) result[atStart ? neighbourIndex : neighbourIndex + 1] = neighbour;
  return result;
}

export function dragFront(sections, delta, { frontZ, spans }) {
  const rear = spans[0].end[1];
  const moved = clamp(snapHalfMillimetre(frontZ, delta), clean(rear + MIN_DIMENSION), Math.min(0, clean(rear + MAX_DIMENSION)));
  if (moved === frontZ) return { sections, frontZ };
  return {
    sections: sections.with(0, { ...sections[0], length: String(clean(moved - rear)) }),
    frontZ: moved,
  };
}

export function dragPart(delta, { frontZ, length, stockLength }) {
  return clamp(snapHalfMillimetre(frontZ, delta), clean(length - stockLength), 0);
}

// The stock front face moves while the part stays put relative to the chuck,
// until shortening pushes the part back toward the chuck.
export function dragStockLength(delta, { frontZ, length, stockLength }) {
  const next = clamp(snapHalfMillimetre(stockLength, delta), length, MAX_LENGTH);
  return { stockLength: next, frontZ: Math.min(0, clean(frontZ - (next - stockLength))) };
}

export function dragStockDiameter(delta, { stockRadius, spans }) {
  const widest = 2 * Math.max(...spans.flatMap(({ start, end }) => [start[0], end[0]]));
  return clamp(snapHalfMillimetre(2 * stockRadius, delta), widest, MAX_DIMENSION);
}

// Finds the nearest other span diameter within tolerance, preferring the closest along Z.
function nearestAlignment(spans, index, end, diameter, tolerance) {
  const active = spans[index];
  const sourceZs = end ? [active[end][1]] : [active.start[1], active.end[1]];
  let alignment;
  let closest = tolerance;
  let shortest = Infinity;
  for (const [row, span] of spans.entries()) {
    const targets = row !== index ? [span.start, span.end]
      : end ? [end === "start" ? span.end : span.start] : [];
    for (const [radius, toZ] of targets) {
      if (!radius) continue;
      const distance = Math.abs(radius * 2 - diameter);
      if (distance > closest) continue;
      for (const fromZ of sourceZs) {
        const gap = Math.abs(toZ - fromZ);
        if (distance === closest && gap >= shortest) continue;
        alignment = { radius, fromZ, toZ };
        closest = distance;
        shortest = gap;
      }
    }
  }
  return alignment;
}

export function dragDiameter(sections, index, field, delta, { spans, stockRadius }, tolerance) {
  const section = sections[index];
  const active = spans[index];
  const both = field === "both";
  const before = 2 * (field === "end" ? active.end[0] : active.start[0]);
  const alignment = delta
    ? nearestAlignment(spans, index, both ? undefined : field, before + delta, tolerance) : undefined;

  const diameter = alignment ? 2 * alignment.radius : clamp(snapHalfMillimetre(before, delta), MIN_DIMENSION, 2 * stockRadius);
  if (diameter === before) return { sections, alignment };
  const value = String(diameter);
  const updated = {
    ...section,
    start: field === "end" ? section.start : value,
    end: field === "end" || (both && active.hasEndDiameter) ? value
      : field === "start" && !active.hasEndDiameter ? section.start : section.end,
  };
  return {
    sections: sections.with(index, updated),
    alignment,
  };
}

export function dragInternalDiameter(sections, index, field, delta, profile, lastValidSections = sections, tolerance = 0) {
  const both = field === "innerBoth";
  if (!both && field !== "innerStart" && field !== "innerEnd") {
    throw new TypeError(`Unsupported internal diameter handle: ${field}`);
  }
  const section = sections[index];
  const active = profile.spans[index];
  const start = section.innerStart?.trim() ? Number(section.innerStart) : 0;
  const end = section.innerEnd?.trim() ? Number(section.innerEnd) : start;
  const before = field === "innerEnd" ? end : start;
  const back = both || field === "innerEnd" ? active.end[1] : active.start[1];
  const front = both || field === "innerStart" ? active.start[1] : active.end[1];
  const surface = profile.points.slice(1, -1);
  const radii = [];
  for (let point = 0; point < surface.length - 1; point++) {
    radii.push(...overlapSamples([surface[point], surface[point + 1]], back, front).map(([radius]) => radius));
  }
  if (!radii.length) throw new RangeError("Could not find the outside profile at the internal diameter handle.");
  const maximum = Math.max(before, clean(2 * Math.min(...radii) - MIN_DIMENSION));
  const ownEnd = both ? undefined : field === "innerStart" ? "start" : "end";
  const found = delta && tolerance
    ? nearestAlignment(profile.internalSpans, index, ownEnd, before + delta, tolerance) : undefined;
  const alignment = found && 2 * found.radius <= maximum ? found : undefined;
  const diameter = alignment ? 2 * alignment.radius : clamp(snapHalfMillimetre(before, delta), 0, maximum);
  if (diameter === before) return { sections, alignment };
  const value = diameter ? String(diameter) : "";
  const updated = { ...section };
  if (both) {
    updated.innerStart = value;
    if (section.innerEnd?.trim()) updated.innerEnd = value;
    if (!diameter) {
      delete updated.innerStartCorner;
      delete updated.innerEndCorner;
    }
  } else {
    // A blank end inherits the start diameter instead of closing at the centreline.
    updated[field] = field === "innerEnd" && start && !diameter ? "0" : value;
    if (field === "innerStart" && !section.innerEnd?.trim()) updated.innerEnd = String(start);
    if (!diameter) delete updated[`${field}Corner`];
  }
  const next = sections.with(index, updated);
  if (next.some(({ innerStartCorner, innerEndCorner }) => innerStartCorner || innerEndCorner)) {
    const last = lastValidSections[index];
    if (last.innerStart === updated.innerStart && last.innerEnd === updated.innerEnd) {
      return { sections: lastValidSections };
    }
    try {
      createProfile(next, String(2 * profile.stockRadius), String(profile.stockLength), profile.frontZ);
    } catch (error) {
      if (!(error instanceof ProfileConstraintError)) throw error;
      return { sections: lastValidSections };
    }
  }
  return { sections: next, alignment };
}

export function dragLength(sections, index, delta, { length, stockLength, frontZ }) {
  const section = sections[index];
  const before = Number(section.length);
  const next = sections[index + 1];
  // Moving an internal boundary must leave the far end of the next section in place.
  const combined = before + (next ? Number(next.length) : 0);
  const min = next ? Math.max(MIN_DIMENSION, combined - MAX_DIMENSION) : MIN_DIMENSION;
  const max = Math.min(MAX_DIMENSION, next ? combined - MIN_DIMENSION : clean(before + stockLength + frontZ - length));
  const span = clamp(snapHalfMillimetre(before, delta), min, max);
  if (span === before) return sections;
  const updated = sections.with(index, { ...section, length: String(span) });
  if (next) {
    const remaining = clamp(clean(combined - span), MIN_DIMENSION, MAX_DIMENSION);
    updated[index + 1] = { ...next, length: String(remaining) };
  }
  return updated;
}

// Removes a section and the corner treatments that joined it to its neighbours.
export function deleteSection(sections, index) {
  const updated = sections.toSpliced(index, 1);
  if (index > 0) {
    const { endCorner, innerEndCorner, cornerRadius, ...previous } = updated[index - 1];
    updated[index - 1] = previous;
  }
  if (index < updated.length) {
    const { startCorner, innerStartCorner, ...next } = updated[index];
    updated[index] = next;
  }
  return updated;
}

// Turns the part end for end: the back section becomes the front and each section's start and end swap.
export function flipSections(sections) {
  return sections.toReversed().map((section) => {
    const { length, start, end, innerStart, innerEnd } = section;
    const flipped = end.trim() ? { length, start: end, end: start } : { length, start, end };
    if (innerEnd?.trim()) {
      // A blank internal start is a closed end, so it stays closed as the new internal end.
      flipped.innerStart = innerEnd;
      flipped.innerEnd = innerStart?.trim() || "0";
    } else {
      if (innerStart !== undefined) flipped.innerStart = innerStart;
      if (innerEnd !== undefined) flipped.innerEnd = innerEnd;
    }
    for (const [from, to] of [["start", "end"], ["end", "start"], ["innerStart", "innerEnd"], ["innerEnd", "innerStart"]]) {
      if (section[`${from}Corner`]) flipped[`${to}Corner`] = section[`${from}Corner`];
    }
    return flipped;
  });
}
