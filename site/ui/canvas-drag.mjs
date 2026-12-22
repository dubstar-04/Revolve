import { chamferableCornerIndices, chamferCornerPoint } from "../domain/machining-area.mjs";
import {
  dragDiameter, dragFront, dragInternalDiameter, dragLength, dragPart, dragStockDiameter, dragStockLength,
  snapHalfMillimetre, snapToBoundary,
} from "../domain/section.mjs";

// Turns pointer drags on drawing handles into section, corner and containment-area edits.
export class CanvasDrag {
  #drawing;
  #minAreaSpan;
  #app;
  #drag;

  constructor({ drawing, minAreaSpan, ...app }) {
    this.#drawing = drawing;
    this.#minAreaSpan = minAreaSpan;
    this.#app = app;
  }

  get pointerId() {
    return this.#drag?.id;
  }

  get drawingState() {
    return this.#drag;
  }

  isDragging() {
    return this.#drag !== undefined;
  }

  clear() {
    if (!this.#drag) return;
    const { id } = this.#drag;
    this.#drag = undefined;
    delete this.#drawing.dataset.dragging;
    if (this.#drawing.hasPointerCapture(id)) this.#drawing.releasePointerCapture(id);
  }

  start(event, handle, origin) {
    const { getProfile, getView, getSelection, getOperations, getPart, getCornerDragOptions } = this.#app;
    const profile = getProfile();
    const view = getView();
    const areaEdge = handle.dataset.areaEdge;
    if (areaEdge) {
      const operationIndex = getSelection().index;
      const operation = getOperations()[operationIndex];
      const drag = {
        id: event.pointerId, areaEdge, operationIndex, initialArea: operation.area,
        fixedAreaWidth: operation.kind === "parting",
        view, profile, origin,
      };
      if (operation.kind === "chamfer") {
        const { points, sectionChamfers } = profile;
        drag.chamferCorners = chamferableCornerIndices(points, operation.chamferSide, sectionChamfers)
          .map((index) => chamferCornerPoint(points, index, sectionChamfers));
      }
      this.#drag = drag;
      this.#drawing.dataset.dragging = areaEdge;
      this.#app.updateActions();
      return;
    }
    const { index, field, boreDockRadius } = handle.dataset;
    if (field === "part" || field === "stockLength" || field === "stockDiameter") {
      this.#drag = { id: event.pointerId, field, view, initialView: view, profile, origin };
      this.#drawing.dataset.dragging = field;
      this.#app.redraw();
      this.#app.updateActions();
      return;
    }
    const cornerOptions = getCornerDragOptions(Number(index), handle.dataset.cornerEdge);
    this.#drag = {
      id: event.pointerId, index: Number(index), field, view, profile,
      origin, initialSections: getPart().sections,
      ...(field.startsWith("inner") ? { internalNoticeVisible: profile.internalContours.length > 0 } : {}),
      ...(boreDockRadius !== undefined ? { boreDockRadius: Number(boreDockRadius) } : {}),
      ...(cornerOptions ? { cornerMode: true, ...cornerOptions } : {}),
    };
    this.#drawing.dataset.dragging = field;
    this.#app.updateActions();
  }

  move({ x, y }) {
    const drag = this.#drag;
    const { getOperations, getPart, setPart, setSections, updateOperation, refresh, redraw } = this.#app;
    if (drag.areaEdge) {
      const { areaEdge, initialArea, fixedAreaWidth, chamferCorners, operationIndex, origin, view: { scale } } = drag;
      const { stockLength, stockRadius, spans } = drag.profile;
      const minAreaSpan = this.#minAreaSpan;
      // A chamfer's other limits follow its size, so its set limits move freely.
      const limits = chamferCorners ? {
        back: [-Infinity, Infinity], front: [-Infinity, Infinity], outer: [minAreaSpan, Infinity],
      } : {
        back: [-Infinity, initialArea.front - minAreaSpan],
        front: [fixedAreaWidth ? -Infinity : initialArea.back + minAreaSpan, Infinity],
        inner: [0, initialArea.outer - minAreaSpan],
        outer: [initialArea.inner + minAreaSpan, Infinity],
      };
      const axial = areaEdge === "back" || areaEdge === "front";
      const delta = axial ? x - origin.x : y - origin.y;
      const [min, max] = limits[areaEdge];
      const candidate = Math.min(max, Math.max(
        min, initialArea[areaEdge] + Math.round(delta / scale * 10) / 10,
      ));
      const targets = axial
        ? [-stockLength, 0, ...spans.flatMap(({ start, end }) => [start[1], end[1]])]
        : [0, stockRadius, ...spans.flatMap(({ start, end }) => [start[0], end[0]])];
      for (const [radius, z] of chamferCorners ?? []) targets.push(axial ? z : radius);
      const value = snapToBoundary(
        candidate, targets.filter((target) => target >= min && target <= max), 8 / scale,
      );
      if (getOperations()[operationIndex].area[areaEdge] !== value) {
        updateOperation(operationIndex, { area: { ...initialArea, [areaEdge]: value } });
        refresh(operationIndex);
      }
      return;
    }
    if (drag.cornerMode) {
      const dx = x - drag.origin.x;
      const dy = y - drag.origin.y;
      if (!drag.axis && Math.hypot(dx, dy) > 3) {
        drag.axis = Math.abs(dx) > Math.abs(dy) ? "corner" : "diameter";
      }
      if (drag.axis === "corner") {
        const { scale } = drag.view;
        const size = snapHalfMillimetre(drag.initialCornerSize, dx / scale);
        this.#app.setCornerSize(size, drag.cornerLimit);
        return;
      }
    }
    const { index, field, origin, initialSections, view: { scale } } = drag;
    const { sections, frontZ } = getPart();
    if (field === "stockLength") {
      const updated = dragStockLength((x - origin.x) / scale, drag.profile);
      // Keep the chuck still on screen by shifting the view with the stock front.
      drag.view = { ...drag.initialView, centreZ: drag.initialView.centreZ - (updated.stockLength - drag.profile.stockLength) };
      const lengthChanged = this.#app.setStockDimension("length", updated.stockLength);
      if (updated.frontZ !== frontZ) setPart({ sections, frontZ: updated.frontZ });
      if (lengthChanged || updated.frontZ !== frontZ) refresh();
      return;
    }
    if (field === "stockDiameter") {
      const value = dragStockDiameter((y - origin.y) * 2 / scale, drag.profile);
      if (this.#app.setStockDimension("diameter", value)) refresh();
      return;
    }
    if (field === "part") {
      const moved = dragPart((x - origin.x) / scale, drag.profile);
      if (moved === frontZ) return;
      setPart({ sections, frontZ: moved });
      refresh();
      return;
    }
    if (field === "front") {
      const updated = dragFront(initialSections, (x - origin.x) / scale, drag.profile);
      if (updated.frontZ === frontZ) return;
      setPart(updated);
    } else if (field === "length") {
      const updated = dragLength(initialSections, index, (origin.x - x) / scale, drag.profile);
      if (updated[index].length === sections[index].length) return;
      setSections(updated);
    } else if (field === "innerStart" || field === "innerEnd" || field === "innerBoth") {
      const dy = y - origin.y;
      let delta = dy * 2 / scale;
      let dropOnOutside = false;
      const previousRemoval = drag.removeBore ?? false;
      const wasStarted = drag.boreStarted;
      if (field === "innerBoth") {
        const { boreDockRadius } = drag;
        if (boreDockRadius !== undefined && !wasStarted) {
          if (Math.abs(dy) <= 3) return;
          drag.boreStarted = true;
        }
        const { start: [innerRadius] } = drag.profile.internalSpans[index];
        const { start: [outerStart], end: [outerEnd] } = drag.profile.spans[index];
        const target = (boreDockRadius ?? innerRadius) + dy / scale;
        dropOnOutside = dy > 0 && target >= (outerStart + outerEnd) / 2 - 1 / scale;
        delta = dropOnOutside ? -2 * innerRadius : 2 * (target - innerRadius);
      }
      const tolerance = dropOnOutside ? 0 : 16 / scale;
      const { sections: updated, alignment } = dragInternalDiameter(
        initialSections, index, field, delta, drag.profile, sections, tolerance);
      const previousAlignment = drag.alignment;
      drag.alignment = alignment;
      drag.removeBore = dropOnOutside && Number(updated[index].innerStart ?? 0) === 0;
      if (updated[index].innerStart === sections[index].innerStart
          && updated[index].innerEnd === sections[index].innerEnd) {
        if (previousRemoval !== drag.removeBore || wasStarted !== drag.boreStarted
            || alignment || previousAlignment) redraw();
        return;
      }
      setSections(updated);
    } else {
      const diameterPerPixel = 2 / scale;
      const updated = dragDiameter(initialSections, index, field, (y - origin.y) * diameterPerPixel,
        drag.profile, 8 * diameterPerPixel);
      const previousAlignment = drag.alignment;
      drag.alignment = updated.alignment;
      if (updated.sections[index].start === sections[index].start
          && updated.sections[index].end === sections[index].end) {
        if (drag.alignment || previousAlignment) redraw();
        return;
      }
      setSections(updated.sections);
    }
    drag.dimensionsChanged = true;
    this.#app.onDimensionsChanged(this.#app.getSelection().index);
  }

  end() {
    const updateGeometryNotice = this.#drag?.internalNoticeVisible !== undefined;
    const stockView = this.#drag?.field === "stockLength" && this.#drag.view !== this.#drag.initialView
      && this.#frontVisible(this.#drag.view) ? this.#drag.view : undefined;
    this.clear();
    if (stockView) this.#app.holdView(stockView);
    if (updateGeometryNotice) this.#app.refresh();
    else this.#app.redraw();
    this.#app.updateActions();
  }

  // Whether the stock front face, and so its length handle, stays inside the drawing.
  #frontVisible({ scale, centreZ }) {
    const { width } = this.#drawing.viewBox.baseVal;
    return width / 2 - centreZ * scale <= width - 24;
  }

  // Matches the SVG viewBox to the drawing's size; a resize ends any drag.
  resize() {
    const drawing = this.#drawing;
    const { clientWidth: width, clientHeight: height } = drawing;
    const box = drawing.viewBox.baseVal;
    if (!width || !height || (box.width === width && box.height === height)) return;
    let updateGeometryNotice = false;
    if (this.#drag) {
      updateGeometryNotice = this.#drag.internalNoticeVisible !== undefined;
      this.clear();
      this.#app.updateActions();
    }
    drawing.setAttribute("viewBox", `0 0 ${width} ${height}`);
    if (updateGeometryNotice) {
      this.#app.refresh();
      return;
    }
    this.#app.redraw();
  }
}
