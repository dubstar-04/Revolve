import { areaEdgeReferences } from "../domain/machining-area.mjs";
import { sectionTaperAngle } from "../domain/section.mjs";

const BORE_HANDLE_GAP_PX = 28;
const FIT_SCALE_FACTOR = 0.92;
// Top of the Z dimension row, clear of the zoom buttons.
const DIMENSION_TOP_PX = 80;
const DIMENSION_GAP_PX = 24;
// Spacing between stacked dimension rows.
const DIMENSION_ROW_PX = 40;
const TARGET_MARKS = { add: "M-4 0H4M0 -4V4", delete: "M-4 0H4" };

function fitView({ stockRadius, stockLength, originZ }, width, height, area, zoom) {
  const margin = 47;
  const minZ = Math.min(originZ, -stockLength - stockRadius * 0.6, area?.back ?? Infinity);
  const maxZ = Math.max(originZ, 0, area?.front ?? -Infinity);
  const maxRadius = Math.max(stockRadius * 1.35, area?.outer ?? 0);
  const dimensionRoom = Math.max(height / 4, height / 2 - DIMENSION_TOP_PX - DIMENSION_GAP_PX - DIMENSION_ROW_PX) / stockRadius;
  const scale = zoom * FIT_SCALE_FACTOR
    * Math.min((width - 2 * margin) / (maxZ - minZ), (height / 2 - margin) / maxRadius, dimensionRoom);
  return { scale, centreZ: (minZ + maxZ) / 2 };
}

// Picks a 1-2-5 millimetre spacing that keeps minor grid lines at least 12 px apart.
function gridStep(scale) {
  const target = 12 / scale;
  const power = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= target);
}

function gridLines(from, to, origin, step, toScreen, line) {
  const lines = { minor: "", major: "" };
  for (let index = Math.ceil((from - origin) / step); origin + index * step <= to; index++) {
    lines[index % 5 ? "minor" : "major"] += line(toScreen(origin + index * step));
  }
  return lines;
}

export function renderLatheCanvas(drawingLayer, { width, height }, {
  profile: { points, internalContours, internalSpans, stockRadius, stockLength, length, spans, originZ, frontZ },
  sections, selection, area, editContainment, fixedAreaWidth, fixedAreaDiameters,
  areaEdges, drag, viewOverride, currentCorner,
  previewMoves, frame, simulation, toolPosition, zoom = 1, overlayInset = 0, sectionTool,
}) {
  const view = drag?.view ?? viewOverride ?? fitView({ stockRadius, stockLength, originZ }, width, height, area, zoom);
  const { scale, centreZ } = view;
  const x = (z) => width / 2 + (z - centreZ) * scale;
  const y = (radius) => height / 2 + (radius - (view.centreRadius ?? 0)) * scale;
  const xAxisInset = overlayInset + 18;
  const xAxisBottom = height - xAxisInset;
  const dockedBoreY = (outsideRadius) => Math.max(y(0), y(outsideRadius) - BORE_HANDLE_GAP_PX);
  const pair = ([radius, z]) => `${x(z)},${y(radius)}`;
  const step = gridStep(scale);
  const zLines = gridLines(centreZ - width / 2 / scale, centreZ + width / 2 / scale, originZ, step, x,
    (px) => `M${px} 0V${height}`);
  const xLines = gridLines((view.centreRadius ?? 0) - height / 2 / scale, (view.centreRadius ?? 0) + height / 2 / scale,
    0, step, y, (px) => `M0 ${px}H${width}`);
  const grid = `<g class="svg-grid" aria-hidden="true">
      <path class="svg-grid-minor" d="${zLines.minor}${xLines.minor}"/>
      <path class="svg-grid-major" d="${zLines.major}${xLines.major}"/>
    </g>`;
  let containment = "";
  if (area) {
    const axialOnly = area.inner === undefined;
    const left = x(area.back), right = x(area.front);
    const top = y(area.inner ?? 0), bottom = y(area.outer ?? 0);
    let midX = (left + right) / 2, midY = (top + bottom) / 2;
    if (areaEdges) {
      // Keep the chamfer's two handles apart on its edge lines, away from the corner they meet at.
      const apart = (from, to) => from + Math.sign(to - from) * Math.max(Math.abs(to - from), 20);
      midY = apart(bottom, midY);
      midX = apart(areaEdges.includes("back") ? left : right, midX);
    }
    const edge = (field, cx, cy, axial, label) => !editContainment || (areaEdges && !areaEdges.includes(field)) ? "" : `
      <g class="area-handle ${axial ? "drag-length" : "drag-diameter"}" data-area-edge="${field}"
          transform="translate(${cx} ${cy})">
        <title>${label}</title>
        <circle class="drag-hit" r="8"/>
        <path class="containment-marker" d="M0 -7L7 0 0 7 -7 0Z"/>
      </g>`;
    let reference = "";
    const draggedEdge = drag?.areaEdge;
    if (draggedEdge) {
      const value = area[draggedEdge];
      const references = areaEdgeReferences(
        { points, spans, internalSpans, internalContours, stockRadius, stockLength }, draggedEdge, value,
      );
      const axial = draggedEdge === "back" || draggedEdge === "front";
      // Keep the measurement row and column, with their text, inside the visible drawing.
      const edgeY = Math.max(top, bottom);
      const rowY = Math.min(edgeY + 20, xAxisBottom - 28), columnX = Math.min(right + 32, width - 70);
      const witness = (x1, y1, x2, y2) =>
        `<line class="svg-drag-guide svg-dimension-witness" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      const measure = ({ target, distance, segments }) => {
        if (distance <= 1e-6) return "";
        const text = String(Number(distance.toFixed(3)));
        const label = `<title>Distance to edge: ${text} mm</title>${text}`;
        const ends = segments.flat();
        if (axial) {
          const from = x(target), to = x(value);
          const faceY = ends.length ? Math.max(...ends.map(([radius]) => y(radius))) : edgeY;
          return `${witness(from, faceY, from, rowY)}
            <line x1="${from}" x2="${to}" y1="${rowY}" y2="${rowY}"/><circle cx="${from}" cy="${rowY}" r="3"/>
            <text x="${(from + to) / 2}" y="${rowY + 14}" text-anchor="middle" dominant-baseline="hanging">${label}</text>`;
        }
        const from = y(target), to = y(value);
        const faceX = ends.length ? Math.max(...ends.map(([, z]) => x(z))) : right;
        return `${witness(faceX, from, columnX, from)}
          <line x1="${columnX}" x2="${columnX}" y1="${from}" y2="${to}"/><circle cx="${columnX}" cy="${from}" r="3"/>
          <text x="${columnX + 10}" y="${(from + to) / 2}" dominant-baseline="central">${label}</text>`;
      };
      const measures = references.map(measure).join("");
      const handleEnd = axial
        ? `${witness(x(value), edgeY, x(value), rowY)}<circle cx="${x(value)}" cy="${rowY}" r="3"/>`
        : `${witness(right, y(value), columnX, y(value))}<circle cx="${columnX}" cy="${y(value)}" r="3"/>`;
      const segments = references.flatMap((item) => item.segments);
      reference = `<g>
          <path class="containment-reference-edge" d="${segments.map(([a, b]) => `M${pair(a)}L${pair(b)}`).join("")}"/>
          ${measures ? `<g class="svg-dimensions">${handleEnd}${measures}</g>` : ""}
        </g>`;
    }
    const boxClass = editContainment ? "containment-box" : "containment-box containment-outline";
    // Fill the corner a chamfer removes so small chamfers stay visible.
    const cornerX = areaEdges?.includes("back") ? left : right;
    const removed = areaEdges
      ? `<path class="containment-removed" d="M${cornerX} ${bottom}H${left + right - cornerX}L${cornerX} ${top}Z"/>`
      : "";
    containment = `
      <g aria-hidden="true">
        ${axialOnly
          ? `<line class="${boxClass}" x1="${left}" y1="${top}" x2="${right}" y2="${top}"/>`
          : `<rect class="${boxClass}" x="${left}" y="${top}" width="${right - left}" height="${bottom - top}"/>`}
        ${removed}
        ${reference}
        ${fixedAreaWidth ? "" : edge("back", left, midY, true, "Move back Z limit")}
        ${edge("front", right, midY, true, fixedAreaWidth ? "Move part-off containment" : "Move front Z limit")}
        ${axialOnly || fixedAreaDiameters ? "" : edge("inner", midX, top, false, "Move minimum diameter")
          + edge("outer", midX, bottom, false, "Move maximum diameter")}
      </g>`;
  }
  const mirrored = points.slice(1, -1).reverse().map(([radius, z]) => [-radius, z]);
  const outer = points.slice(1, -1);
  const path = (vertices, close = false) => `M${vertices.map(pair).join(" L")}${close ? " Z" : ""}`;
  const outline = path([...outer, ...mirrored], true);
  const cavities = internalContours.map((contour) => path([
    ...contour, ...contour.toReversed().map(([radius, z]) => [-radius, z]),
  ], true)).join(" ");
  const partShape = `${outline} ${cavities}`;
  const frontInner = internalContours.find((contour) => contour[0][1] === frontZ)?.[0][0] ?? 0;
  const backZ = spans.at(-1).end[1];
  const backInner = internalContours.find((contour) => contour.at(-1)[1] === backZ)?.at(-1)[0] ?? 0;
  const partEdges = [
    path(outer),
    path(mirrored),
    path([[outer[0][0], frontZ], [frontInner, frontZ]]),
    path([[-outer[0][0], frontZ], [-frontInner, frontZ]]),
    path([[outer.at(-1)[0], backZ], [backInner, backZ]]),
    path([[-outer.at(-1)[0], backZ], [-backInner, backZ]]),
    ...internalContours.flatMap((contour) => [
      path(contour),
      path(contour.map(([radius, z]) => [-radius, z])),
      path([contour[0], [-contour[0][0], contour[0][1]]]),
      path([contour.at(-1), [-contour.at(-1)[0], contour.at(-1)[1]]]),
    ]),
  ].join(" ");
  const uncertain = frame?.uncertainRetentions;
  const stockLabel = uncertain
    ? `Remaining stock (${uncertain} uncertain ${uncertain === 1 ? "region" : "regions"} retained)`
    : "Remaining stock";
  const remainingPolygons = (frame?.polygons ?? []).flatMap((polygon) => {
    const winding = polygon.reduce((sum, [radius, z], index) => {
      const [previousRadius, previousZ] = polygon.at(index - 1);
      return sum + previousRadius * z - radius * previousZ;
    }, 0);
    const oriented = winding < 0 ? polygon.toReversed() : polygon;
    const reflected = oriented.map(([radius, z]) => [-radius, z]).reverse();
    return [oriented, reflected];
  });
  const remaining = remainingPolygons.map((polygon) => `
    <polygon class="svg-stock-remaining" points="${polygon.map(pair).join(" ")}"/>`).join("");
  const editingPart = selection.node === "part" || selection.node === "section";
  const machining = Boolean(simulation || frame) && !editingPart;
  // The part fades to a faint outline while the stock or a single section is edited.
  const partInactive = selection.node === "stock" || selection.node === "section" ? " svg-inactive" : "";
  const stockClass = `${machining ? "svg-stock-outline" : "svg-stock"}${selection.node === "stock" ? " selected" : ""}`;
  const showMachinedProfile = machining && Array.isArray(frame?.polygons);
  // Combine the stock polygons and boost their coverage to hide subpixel seams.
  const maskStock = remainingPolygons.map((polygon) => path(polygon, true)).join(" ");
  const cutMask = showMachinedProfile
    ? `<mask id="part-cut-mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"
        x="0" y="0" width="${width}" height="${height}" style="mask-type:luminance">
        <path d="${partShape}" fill="white" fill-rule="evenodd"/>
        ${maskStock ? `<path d="${maskStock}" fill="black" fill-rule="nonzero" filter="url(#stock-mask-coverage)"/>` : ""}
      </mask>`
    : "";
  const partCut = cutMask
    ? `<path class="svg-part-cut" d="${partShape}" fill-rule="evenodd" mask="url(#part-cut-mask)">
        <title>Material removed from part</title>
      </path>`
    : "";
  const machinedProfile = showMachinedProfile ? `
    <filter id="stock-mask-coverage" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
      <feComponentTransfer><feFuncA type="linear" slope="1.5"/></feComponentTransfer>
    </filter>
    <filter id="machined-outline" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
      <feMorphology in="SourceAlpha" operator="erode" radius="1" result="inside"/>
      <feComposite in="SourceGraphic" in2="inside" operator="out"/>
    </filter>` : "";
  let toolGraphic = "", activePath = "";
  if (!editingPart && simulation?.moves.length && toolPosition !== undefined) {
    const position = toolPosition;
    const index = Math.min(Math.floor(position), simulation.moves.length - 1);
    const move = simulation.moves[index];
    if (position < simulation.moves.length) {
      activePath = `<path class="${move.rapid ? "svg-rapid" : "svg-feed"} svg-active-move" d="M${pair(move.start)} L${pair(move.end)}"/>`;
    }
    const amount = Math.min(1, position - index);
    const location = position >= simulation.moves.length ? move.end : [
      move.start[0] + (move.end[0] - move.start[0]) * amount,
      move.start[1] + (move.end[1] - move.start[1]) * amount,
    ];
    const outline = simulation.tools[move.toolIndex]
      .map(([radius, z]) => [radius + location[0], z + location[1]]);
    toolGraphic = `<polygon class="svg-tool" points="${outline.map(pair).join(" ")}">
      <title>Tool for operation ${move.operationIndex + 1}</title>
    </polygon>`;
  }
  const sectionFaces = spans.map(({ start, end }, index) => {
    const startX = x(start[1]), endX = x(end[1]);
    const selected = selection.node === "section" && selection.index === index;
    const tip = selection.node === "part" ? "" : "<title>Click to select this section.&#10;Double-click to activate part mode.</title>";
    return `<rect class="section-face${selected ? " selected" : ""}" data-index="${index}"
      x="${endX}" y="0" width="${startX - endX}" height="${height}" aria-label="Section ${index + 1}">${tip}</rect>`;
  }).join("");
  const motion = (rapid) => previewMoves.filter((move) => move.rapid === rapid)
    .map(({ start, end }) => `M${pair(start)} L${pair(end)}`).join(" ");

  const joints = spans.slice(0, -1).map(({ end }, index) => {
    const cx = x(end[1]);
    const radius = Math.min(end[0], spans[index + 1].start[0]);
    return `<line class="section-joint" x1="${cx}" x2="${cx}" y1="${y(-radius)}" y2="${y(radius)}"/>`;
  }).join("");
  // Edges on the bore's far wall where one section's bore meets the next.
  const boreJoints = internalSpans.slice(0, -1).map(({ end }, index) => {
    if (!(Math.min(end[0], internalSpans[index + 1].start[0]) > 0)) return "";
    // Reach the bore's widest point at the joint, including any chamfer or step.
    const radius = Math.max(end[0], internalSpans[index + 1].start[0], ...internalContours
      .flatMap((contour) => contour.filter(([, z]) => Math.abs(z - end[1]) < 1e-6).map(([r]) => r)));
    const cx = x(end[1]);
    return `<line x1="${cx}" x2="${cx}" y1="${y(-radius)}" y2="${y(radius)}"/>`;
  }).join("");
  // The bore shows the part's far inner wall rather than the stock behind it.
  const interior = cavities ? `<path class="svg-part-interior${partInactive}" d="${cavities}"/>
    <g class="svg-bore-edge">${boreJoints}</g>` : "";

  const alignment = drag?.alignment;
  const guides = alignment ? [-alignment.radius, alignment.radius].map((radius) => {
    const from = x(alignment.fromZ), to = x(alignment.toZ), cy = y(radius);
    return `<line x1="${from}" x2="${to}" y1="${cy}" y2="${cy}"/>
      <circle cx="${from}" cy="${cy}" r="3"/>
      ${from === to ? "" : `<circle cx="${to}" cy="${cy}" r="3"/>`}`;
  }).join("") : "";

  const stockTop = y(-stockRadius);
  const chuckTop = y(-stockRadius * 1.35);
  // Stock editing stacks the stock length above the part dimensions.
  const rows = selection.node === "stock" ? 2 : 1;
  // Follow the stock when zooming, but stay in view and clear of the zoom buttons.
  const dimensionY = Math.max(DIMENSION_TOP_PX,
    Math.min(height - DIMENSION_GAP_PX, stockTop - DIMENSION_GAP_PX) - (rows - 1) * DIMENSION_ROW_PX);
  // Upper edge of the part's outer surface at Z, or the stock top where there is no part.
  const surfaceY = (z) => {
    const radii = spans.filter(({ start, end }) => end[1] - 1e-9 <= z && z <= start[1] + 1e-9)
      .map(({ start, end }) => start[1] === end[1] ? Math.max(start[0], end[0])
        : start[0] + (end[0] - start[0]) * (start[1] - z) / (start[1] - end[1]));
    return radii.length ? y(-Math.max(...radii)) : stockTop;
  };
  const witness = (cx, toY, rowY = dimensionY) =>
    `<line class="svg-drag-guide svg-dimension-witness" x1="${cx}" x2="${cx}" y1="${rowY}" y2="${toY}"/>`;
  const zHandle = (z, index, field, label, toY = surfaceY(z)) => {
    const cx = x(z);
    return `
      ${witness(cx, toY)}
      <g class="drag-handle drag-length" transform="translate(${cx} ${dimensionY})"
          ${index === undefined ? "" : `data-index="${index}"`} data-field="${field}">
        <title>${label}</title>
        <circle class="drag-hit" r="8"/>
        <rect class="drag-marker" x="-10" y="-6" width="20" height="12" rx="6"/>
      </g>`;
  };
  const dimensionRow = (rowY) => {
    const axialDimension = (from, to, value, label, labelX = (from + to) / 2) => `
      <line x1="${from}" x2="${to}" y1="${rowY}" y2="${rowY}"/>
      <text x="${labelX}" y="${rowY - 14}" text-anchor="middle">
        <title>${label}: ${value} mm</title>${value}
      </text>`;
    const dimensionPoint = (z, toY = surfaceY(z)) => `${witness(x(z), toY, rowY)}<circle cx="${x(z)}" cy="${rowY}" r="3"/>`;
    const endClearance = (faceZ, partZ, faceY, direction, label) => {
      const gap = Math.abs(faceZ - partZ);
      if (!gap) return "";
      const subDisplayGap = gap > 0 && gap < 0.001;
      const value = subDisplayGap ? "&lt;0.001" : String(Number(gap.toFixed(3)));
      const face = x(faceZ), edge = x(partZ);
      const halfLabelWidth = (subDisplayGap ? 6 : value.length) * 5 + 4;
      // Let short gap labels extend outward rather than moving to another row.
      const labelX = edge + direction * Math.max(gap * scale / 2, halfLabelWidth);
      return `${axialDimension(face, edge, value, label, Math.max(halfLabelWidth, Math.min(width - halfLabelWidth, labelX)))}
        ${dimensionPoint(partZ)}${dimensionPoint(faceZ, faceY)}`;
    };
    const lengthDimension = (back, front, value, label, toY) =>
      axialDimension(x(back), x(front), value, label) + dimensionPoint(back, toY) + dimensionPoint(front, toY);
    const partChain = () => lengthDimension(backZ, frontZ, Number(length.toFixed(12)), "Part length")
      + endClearance(-stockLength, backZ, chuckTop, -1, "Part rear to chuck face")
      + endClearance(0, frontZ, stockTop, 1, "Part front to stock front");
    return { lengthDimension, partChain };
  };
  const { lengthDimension, partChain } = dimensionRow(dimensionY);
  const sectionIndex = selection.node === "section" ? selection.index : undefined;
  const selectedSpan = spans[sectionIndex];
  let dimensions = "", primaryZHandle = "";
  if (selection.node === "stock") {
    const diameter = Number((2 * stockRadius).toFixed(12));
    const stockBottom = y(stockRadius), stockMiddle = x(-stockLength / 2);
    const halfBadge = Math.max(22, (String(diameter).length + 1) * 5 + 6);
    dimensions = lengthDimension(-stockLength, 0, Number(stockLength.toFixed(12)), "Stock length", stockTop)
      + dimensionRow(dimensionY + DIMENSION_ROW_PX).partChain();
    primaryZHandle = zHandle(0, undefined, "stockLength", "Move stock front face", stockTop)
      + `<g class="drag-handle drag-diameter stock-diameter-handle${drag?.field === "stockDiameter" ? " active" : ""}"
          transform="translate(${stockMiddle} ${stockBottom})" data-field="stockDiameter" aria-label="Resize stock diameter">
        <title>Resize stock diameter</title>
        <circle class="drag-hit" r="14"/>
        <circle class="drag-marker outer-diameter-marker" r="10" pathLength="100"/>
        <g class="diameter-readout" role="img" aria-label="Stock diameter: ${diameter} mm">
          <path d="M0 8 L0 15"/>
          <rect x="${-halfBadge}" y="15" width="${2 * halfBadge}" height="24" rx="5"/>
          <text y="32" text-anchor="middle">&#216;${diameter}</text>
        </g>
      </g>`;
  } else if (selection.node === "part") {
    dimensions = partChain();
    if (length < stockLength) {
      primaryZHandle = zHandle(frontZ, undefined, "part", "Move part within stock");
    }
  } else if (selectedSpan) {
    dimensions = lengthDimension(selectedSpan.end[1], selectedSpan.start[1],
      Number(sections[sectionIndex].length), `Section ${sectionIndex + 1} length`);
    if (sectionIndex === 0) {
      primaryZHandle = zHandle(frontZ, 0, "front", "Move front face of section 1 along Z");
    }
  }
  const handles = spans.map(({ start, end }, index) => {
    const startX = x(start[1]);
    const endX = x(end[1]);
    const lengthHandle = index === sectionIndex || index + 1 === sectionIndex
      ? zHandle(end[1], index, "length", `Move end of section ${index + 1}`) : "";
    const middle = (startX + endX) / 2;
    const { start: [internalStart], end: [internalEnd] } = internalSpans[index];
    const taperBadge = (startRadius, endRadius, internal = false) => {
      const angle = sectionTaperAngle(Number(sections[index].length), 2 * startRadius, 2 * endRadius);
      if (angle === undefined) return "";
      const rotation = Math.sign(startRadius - endRadius) * angle;
      const radians = rotation * Math.PI / 180;
      const radius = (startRadius + endRadius) / 2;
      const cos = Math.cos(radians);
      // On a narrow bore, stop the inward offset at the centreline.
      const offset = internal ? -Math.min(20, radius * scale / cos) : 20;
      const badgeX = middle - offset * Math.sin(radians);
      const badgeY = y(radius) + offset * cos;
      const text = `${Number(angle.toFixed(2))}°`;
      const halfWidth = text.length * 4 + 5;
      const label = internal ? "Internal taper angle to centreline" : "Taper angle to centreline";
      return `<g class="taper-readout" transform="translate(${badgeX} ${badgeY}) rotate(${rotation})"
          role="img" aria-label="${label}: ${text}">
        <rect x="${-halfWidth}" y="-11" width="${2 * halfWidth}" height="22" rx="4"/>
        <text text-anchor="middle" dominant-baseline="central">${text}</text>
      </g>`;
    };
    const activeField = drag?.dimensionsChanged && drag.index === index ? drag.field : undefined;
    const resizingLength = activeField === "front" || activeField === "length"
      || (drag?.dimensionsChanged && drag.field === "length" && drag.index + 1 === index);
    const outerTaper = resizingLength || activeField === "start" || activeField === "end"
      ? taperBadge(start[0], end[0]) : "";
    const innerTaper = resizingLength || activeField === "innerStart" || activeField === "innerEnd"
      ? taperBadge(internalStart, internalEnd, true) : "";
    const readouts = lengthHandle + outerTaper + innerTaper;
    if (selection.node !== "section" || selection.index !== index) return readouts;
    const dockedInner = !internalStart && !internalEnd;
    const outsideRadius = (start[0] + end[0]) / 2;
    const outerEdgeY = y(outsideRadius);
    const diameterHandle = (field, cx, edgeX, radius) => {
      const edgeY = y(radius);
      const internal = field === "innerStart" || field === "innerEnd" || field === "innerBoth";
      const both = field === "both" || field === "innerBoth";
      const diameter = String(2 * radius);
      const active = drag?.index === index && drag.field === field;
      const hasCorner = !both && (!internal || radius !== 0);
      const halfBadge = Math.max(22, (diameter.length + 1) * 5 + 6) + (hasCorner ? 12 : 0);
      const badgeX = Math.max(halfBadge + 4, Math.min(width - halfBadge - 4, cx)) - cx;
      const internalEnd = field === "innerStart" ? "start" : "end";
      const edgeLabel = internal ? `internal ${internalEnd}` : field;
      const removingBore = field === "innerBoth" && active && drag?.removeBore;
      const removingThisBore = drag?.index === index && drag?.removeBore;
      const isDockedInner = field === "innerBoth" && dockedInner;
      const boreState = removingThisBore ? "removing" : dockedInner ? "docked" : "present";
      const showReadout = !removingBore && !isDockedInner;
      const cy = removingBore ? outerEdgeY : isDockedInner ? dockedBoreY(outsideRadius) : edgeY;
      const resizeTitle = removingBore ? "Release to remove the bore"
        : isDockedInner ? "Drag the inner circle to place a bore"
        : field === "innerBoth" ? "Resize both internal diameters; drag to the outside bar to remove the bore"
        : both ? `Resize both ${internal ? "internal " : ""}diameters`
        : `Move ${edgeLabel} diameter`;
      const handleAttribute = hasCorner
        ? `data-corner-edge="${field}" tabindex="0" role="button" aria-label="Edit section ${index + 1} ${edgeLabel} corner"`
        : `aria-label="${resizeTitle}"`;
      const title = hasCorner ? `Edit ${currentCorner(index, field)?.type ?? "sharp"} ${edgeLabel} corner` : resizeTitle;
      const marker = hasCorner
        ? `<rect class="drag-hit" x="-10" y="-10" width="20" height="20" rx="1"/>
           <rect class="drag-marker corner-marker" x="-5" y="-5" width="10" height="10" rx="1"/>`
        : `<circle class="drag-hit" r="14"/>
           <circle class="drag-marker ${field === "both" ? "outer-diameter-marker" : "inner-bore-marker"}" r="${field === "both" ? 10 : 6}" pathLength="100"/>
           ${field === "both" ? `<circle class="bore-state-marker bore-state-${boreState}" r="4.3" pathLength="100"/>` : ""}`;
      const cornerSettings = hasCorner ? `
          <g class="corner-settings" transform="translate(${badgeX + halfBadge - 14} ${internal ? -27 : 27})" aria-hidden="true">
            <title>Edit corner fillet or chamfer</title>
            <rect class="corner-settings-hit" x="-12" y="-12" width="24" height="24" rx="4"/>
            <path transform="scale(.6) translate(-12 -12)" d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM19.4 15l.1.1a1.7 1.7 0 1 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 1 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 1 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 1 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9z"/>
          </g>` : "";
      const badgeTop = internal ? -39 : 15;
      const badgeTextY = internal ? -22 : 32;
      const dockedLinkEnd = outerEdgeY - cy - (start[0] === end[0] ? 11.25 : 0);
      const guide = isDockedInner && !removingBore && dockedLinkEnd > 7.25
        ? `<path class="docked-bore-link" d="M0 7.25V${dockedLinkEnd}"/>`
        : edgeX === cx ? "" : `<path class="${internal ? "inner-handle-link" : "svg-drag-guide"}" d="M${edgeX - cx} 0H0"/>`;
      const boreDockedAttribute = isDockedInner ? `data-bore-dock-radius="${(cy - y(0)) / scale}"` : "";
      const dockedClass = isDockedInner && !removingBore ? " bore-docked" : "";
      return `<g class="drag-handle drag-diameter${internal ? " inner-diameter-handle" : ""}${hasCorner ? " corner-handle" : ""}${dockedClass}${removingBore ? " removing-bore" : ""}${active ? " active" : ""}" transform="translate(${cx} ${cy})"
          data-index="${index}" data-field="${field}" ${boreDockedAttribute} ${handleAttribute}>
        ${showReadout ? `<title>${title}</title>` : ""}
        ${guide}
        ${marker}
        ${showReadout ? `<g class="diameter-readout">
          ${hasCorner ? `<path class="corner-settings-bridge" d="M0 ${internal ? -8 : 8} L${badgeX} ${internal ? -20 : 20}"/>` : ""}
          <path d="M0 ${internal ? -8 : 8} L${badgeX} ${internal ? -15 : 15}"/>
          <rect x="${badgeX - halfBadge}" y="${badgeTop}" width="${2 * halfBadge}" height="24" rx="5"/>
          <text x="${badgeX - (hasCorner ? 12 : 0)}" y="${badgeTextY}" text-anchor="middle">&#216;${diameter}</text>
          ${cornerSettings}
        </g>` : ""}
      </g>`;
    };
    const internalHandles = dockedInner
      ? diameterHandle("innerBoth", middle, middle, 0)
      : diameterHandle("innerStart", Math.max(startX, middle + 40), startX, internalStart) +
        diameterHandle("innerEnd", Math.min(endX, middle - 40), endX, internalEnd) +
        (internalStart === internalEnd ? diameterHandle("innerBoth", middle, middle, internalStart) : "");
    return readouts +
      diameterHandle("start", Math.max(startX, middle + 40), startX, start[0]) +
      diameterHandle("end", Math.min(endX, middle - 40), endX, end[0]) +
      (start[0] === end[0] ? diameterHandle("both", middle, middle, start[0]) : "") +
      internalHandles;
  }).join("");
  // Targets stay hidden until the pointer or keyboard focus reaches their section.
  const showSectionTools = selection.node === "part" && !drag && sectionTool;
  // The faces leave out the bore, so these zones keep a section hovered while reaching its centreline target.
  const sectionZones = showSectionTools ? spans.map(({ start, end }, index) => `<rect class="section-zone"
    data-index="${index}" x="${x(end[1])}" y="0" width="${x(start[1]) - x(end[1])}" height="${height}"/>`).join("") : "";
  const sectionControls = showSectionTools ? spans.map(({ start, end }, index) => {
    const startX = x(start[1]), endX = x(end[1]);
    const target = (label, cx, side) => `<g class="section-control" data-section-action="${sectionTool}"
        data-index="${index}"${side ? ` data-side="${side}"` : ""} tabindex="0" role="button" aria-label="${label}">
      <title>${label}</title>
      <rect class="section-control-preview" clip-path="url(#section-profile-clip)"
        x="${endX}" y="0" width="${startX - endX}" height="${height}"/>
      <g transform="translate(${cx} ${y(0)})">
        <circle class="section-control-circle" r="9"/>
        <path class="section-control-mark" d="${TARGET_MARKS[sectionTool]}"/>
      </g>
    </g>`;
    if (sectionTool === "delete") return target(`Delete section ${index + 1}`, (startX + endX) / 2);
    return target(`Add a section in front of section ${index + 1}`, startX, "start")
      + target(`Add a section behind section ${index + 1}`, endX, "end");
  }).join("") : "";

  drawingLayer.innerHTML = `
    <defs>
      <clipPath id="section-profile-clip"><path d="${partShape}" clip-rule="evenodd"/></clipPath>
      ${sectionZones ? `<clipPath id="section-outline-clip"><path d="${outline}"/></clipPath>` : ""}
      ${selectedSpan ? `<clipPath id="selected-section-clip"><rect x="${x(selectedSpan.end[1])}" y="0"
        width="${x(selectedSpan.start[1]) - x(selectedSpan.end[1])}" height="${height}"/></clipPath>` : ""}
      ${machinedProfile}
      ${cutMask}
    </defs>
    ${grid}
    ${machining ? interior : ""}
    ${machining && remaining ? `<g role="img" aria-label="${stockLabel}">${remaining}</g>` : ""}
    <rect class="${stockClass}" x="${x(-stockLength)}" y="${stockTop}"
      width="${stockLength * scale}" height="${2 * stockRadius * scale}">${selection.node === "stock" ? ""
        : "<title>Double-click to edit the stock.</title>"}</rect>
    ${machining ? "" : interior}
    <rect class="svg-chuck" x="${x(-stockLength - stockRadius * 0.6)}" y="${chuckTop}"
      width="${stockRadius * 0.6 * scale}" height="${2.7 * stockRadius * scale}" rx="2"><title>Chuck (schematic)</title></rect>
    <path class="svg-part${partInactive}" d="${partShape}" fill-rule="evenodd"/>
    ${partCut}
    ${showMachinedProfile ? `
      <path class="svg-original-edge" d="${partEdges}" mask="url(#part-cut-mask)"/>
      ${maskStock ? `<g filter="url(#machined-outline)">
        <g clip-path="url(#section-profile-clip)">
          <path class="svg-machined-surface" d="${maskStock}" filter="url(#stock-mask-coverage)"/>
        </g>
      </g>` : ""}` : `<path class="svg-part-edge${selection.node === "part" ? " selected" : partInactive}" d="${partEdges}"/>`}
    ${sectionZones ? `<g clip-path="url(#section-outline-clip)">${sectionZones}</g>` : ""}
    <g clip-path="url(#section-profile-clip)">${sectionFaces}</g>
    ${selectedSpan ? `<path class="svg-part-edge selected" d="${partEdges}" clip-path="url(#selected-section-clip)"/>` : ""}
    <line class="svg-axis-line svg-axis-z" x1="20" y1="${y(0)}" x2="${width - 20}" y2="${y(0)}"/>
    <line class="svg-axis-line svg-axis-x" x1="${x(originZ)}" y1="${xAxisInset}" x2="${x(originZ)}" y2="${xAxisBottom}"/>
    ${editingPart ? "" : `<path class="svg-rapid" d="${motion(true)}"/>
    <path class="svg-feed" d="${motion(false)}"/>${activePath}`}
    ${toolGraphic}
    <g class="svg-datum" transform="translate(${x(originZ)} ${y(0)})" aria-label="Origin datum">
      <circle r="10" fill="var(--canvas)" stroke="var(--text)" stroke-width="2.5"/>
      <path d="M0 0V-6A6 6 0 0 1 6 0ZM0 0V6A6 6 0 0 1-6 0Z"/>
    </g>
    <g class="svg-axis-labels" aria-hidden="true">
      <text class="svg-axis-label svg-axis-z-label" x="22" y="${y(0) - 6}">−Z</text>
      <text class="svg-axis-label svg-axis-z-label" x="${width - 22}" y="${y(0) - 6}" text-anchor="end">+Z</text>
      <text class="svg-axis-label svg-axis-x-label" x="${x(originZ) + 6}" y="${xAxisInset + 4}" dominant-baseline="hanging">−X</text>
      <text class="svg-axis-label svg-axis-x-label" x="${x(originZ) + 6}" y="${xAxisBottom - 4}">+X</text>
    </g>
    <g class="diameter-alignment" aria-hidden="true">${guides}</g>
    <g class="svg-dimensions" aria-hidden="true">${dimensions}</g>
    <g>${handles}${primaryZHandle}</g>
    <g class="section-controls">${sectionControls}</g>
    <g clip-path="url(#section-profile-clip)">${joints}</g>
    ${containment}`;
  return view;
}
