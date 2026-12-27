import {
  chamferableCornerIndices, chamferArea, chamferCornerIndex, chamferCornerPoint, chamferCornerSide,
  internalTurningArea, MIN_AREA_SPAN, nearestChamferCorner,
  turningArea,
} from "./machining-area.mjs";

const cornerArea = ([radius, z]) => ({ back: z, front: z, inner: radius, outer: radius });
import { OPERATION_TYPES } from "./operation-types.mjs";
import { selectThread } from "./thread.mjs";
import { DEFAULT_TOOLS } from "./tool-types.mjs";

export function operationNames(operations) {
  const counts = {};
  return operations.map(({ kind }) => {
    const count = (counts[kind] ?? 0) + 1;
    counts[kind] = count;
    return `${OPERATION_TYPES[kind].label}${count > 1 ? ` ${count}` : ""}`;
  });
}

export function operationArea({ kind, area }, tool) {
  if (kind !== "parting") return area;
  if (tool?.kind !== "groove" || !Number.isFinite(tool.width) || tool.width < 0.1) return undefined;
  return { ...area, back: area.front - tool.width };
}

function defaultOperationArea(kind, profile, tool, clearance) {
  if (kind === "roughing" || kind === "profiling") return turningArea(profile);
  if (kind === "drilling") {
    return { back: Math.max(profile.frontZ - 10, profile.spans.at(-1).end[1]), front: 0 };
  }
  const points = profile.points;
  const zValues = points.map(([, z]) => z);
  if (kind === "threading") {
    const axialSegments = points.slice(1).flatMap((point, index) => {
      const previous = points[index];
      return previous[0] > 0 && Math.abs(previous[0] - point[0]) <= 1e-6
        ? [{ radius: point[0], back: Math.min(previous[1], point[1]), front: Math.max(previous[1], point[1]) }]
        : [];
    }).sort((a, b) => (b.front - b.back) - (a.front - a.back));
    const segment = axialSegments[0];
    if (!segment) throw new Error("Threading needs a straight cylindrical part section.");
    const depth = Math.min(OPERATION_TYPES.threading.defaults.pitch * 0.6134, segment.radius - 0.1);
    const safeClearance = Math.max(Number(clearance) || 0, 0.1);
    return {
      back: Math.max(segment.back - safeClearance, -profile.stockLength),
      front: segment.front + safeClearance,
      inner: segment.radius - depth,
      outer: segment.radius,
    };
  }
  const face = Math.min(...zValues);
  const width = tool?.kind === "groove" ? tool.width : DEFAULT_TOOLS.groove.width;
  return {
    back: face - width,
    front: face,
    inner: 0,
    outer: profile.stockRadius,
  };
}

export function createOperation({ kind, tools, preferredToolId, coolantMode, profile, clearance }) {
  const definition = OPERATION_TYPES[kind];
  if (!definition) throw new Error(`Unknown operation type: ${kind}.`);
  if (!profile) throw new Error("Set valid part and stock dimensions first.");

  const { toolKinds, defaults } = definition;
  const preferredTool = tools.find(({ id }) => id === preferredToolId);
  const tool = toolKinds.includes(preferredTool?.kind)
    ? preferredTool : tools.find(({ kind: toolKind }) => toolKinds.includes(toolKind));
  const operation = { kind, toolId: tool?.id ?? null, coolantMode, ...defaults };

  if (kind === "chamfer") {
    const { points, sectionChamfers } = profile;
    const [cornerIndex] = chamferableCornerIndices(points, undefined, sectionChamfers);
    if (cornerIndex === undefined) throw new Error("The part has no eligible axial/radial corners to chamfer.");
    operation.chamferSide = chamferCornerSide(points, cornerIndex, sectionChamfers);
    operation.area = cornerArea(chamferCornerPoint(points, cornerIndex, sectionChamfers));
  } else {
    operation.area = defaultOperationArea(kind, profile, tool, clearance);
  }
  return operation;
}

const THREAD_FIELDS = ["threadStandard", "threadSize", "thread", "threadFit"];

// Explains why an operation's machining area can't be used, or returns "" when it can.
export function operationAreaError(operation, tool, profile) {
  const { kind } = operation;
  if (kind === "chamfer") {
    try {
      chamferCornerIndex(profile?.points, operation, profile?.sectionChamfers);
      return "";
    } catch (error) {
      return error.message;
    }
  }
  const area = operationArea(operation, tool);
  if (kind === "parting" && !area) return "Select a grooving tool with a valid width.";
  const invalidAxialLimits = !Number.isFinite(area?.back) || !Number.isFinite(area?.front)
    || area.front - area.back < MIN_AREA_SPAN - 1e-9;
  if (kind === "drilling" && invalidAxialLimits) return "Keep Front Z at least 0.1 mm ahead of Back Z.";
  if (kind !== "drilling" && (invalidAxialLimits || !Number.isFinite(area.inner) || !Number.isFinite(area.outer)
      || area.inner < 0 || area.outer - area.inner < MIN_AREA_SPAN - 1e-9)) {
    return "Keep radial limits nonnegative and both spans at least 0.1 mm.";
  }
  if (profile && area.back < -profile.stockLength - 1e-9) return "Keep the containment in front of the chuck face.";
  return "";
}

// The changes made by setting one operation property, including the fields that depend on it.
export function operationFieldChanges(operation, field, value, profile) {
  let changes = { [field]: value };
  if (field === "chamferSide") {
    const { points, sectionChamfers } = profile ?? {};
    const { outer, back, front } = chamferArea(operation);
    const corner = nearestChamferCorner(points, chamferableCornerIndices(points, value, sectionChamfers),
      [outer, operation.chamferSide === "Back" ? back : front], sectionChamfers);
    if (corner !== undefined) changes.area = cornerArea(chamferCornerPoint(points, corner, sectionChamfers));
  }
  if (field === "machiningMode") {
    if (!profile) throw new Error("Set valid part and stock dimensions first.");
    changes.area = value === "internal" ? internalTurningArea(profile) : turningArea(profile);
  }
  if (THREAD_FIELDS.includes(field)) changes = selectThread(operation, changes);
  return changes;
}

// Whether changing `field` alters which operation properties are shown.
export const changesOperationLayout = (field) =>
  field === "retractMode" || field === "machiningMode" || THREAD_FIELDS.includes(field);
