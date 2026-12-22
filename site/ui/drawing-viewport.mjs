const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;

// Zoom and pan of the drawing, and the zoom buttons that control it.
export class DrawingViewport {
  #drawing;
  #buttons;
  #onChange;
  #beforeChange;
  #zoom = 1;
  #override;
  #pan;

  // The view last drawn, used to convert between screen and model coordinates.
  view;

  constructor(drawing, { zoomOut, zoomReset, zoomIn }, { beforeChange, onChange }) {
    this.#drawing = drawing;
    this.#buttons = { zoomOut, zoomReset, zoomIn };
    this.#onChange = onChange;
    this.#beforeChange = beforeChange;
    zoomOut.addEventListener("click", () => this.zoomTo(this.#zoom / ZOOM_STEP));
    zoomReset.addEventListener("click", () => this.fit());
    zoomIn.addEventListener("click", () => this.zoomTo(this.#zoom * ZOOM_STEP));
  }

  get zoom() {
    return this.#zoom;
  }

  get override() {
    return this.#override;
  }

  zoomBy(factor, point) {
    this.zoomTo(this.#zoom * factor, point);
  }

  zoomTo(value, point = this.#centre()) {
    this.#beforeChange();
    const zoom = Number(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value)).toFixed(3));
    if (zoom === this.#zoom) return;
    if (this.view) {
      const { width, height } = this.#drawing.viewBox.baseVal;
      const oldScale = this.view.scale;
      const scale = oldScale * zoom / this.#zoom;
      const centreRadius = this.view.centreRadius ?? 0;
      const anchorZ = this.view.centreZ + (point.x - width / 2) / oldScale;
      const anchorRadius = centreRadius + (point.y - height / 2) / oldScale;
      this.#override = {
        scale,
        centreZ: anchorZ - (point.x - width / 2) / scale,
        centreRadius: anchorRadius - (point.y - height / 2) / scale,
      };
    }
    this.#zoom = zoom;
    this.#updateButtons();
    this.#onChange();
  }

  // Keeps the drawing where it is instead of refitting, for example after the stock length changes.
  hold({ scale, centreZ, centreRadius = 0 }) {
    this.#override = { scale, centreZ, centreRadius };
    this.#updateButtons();
  }

  fit() {
    this.#beforeChange();
    this.#pan = undefined;
    this.#override = undefined;
    this.#zoom = 1;
    this.#updateButtons();
    this.#onChange();
  }

  startPan(point) {
    this.#pan = { point, view: { ...this.view, centreRadius: this.view.centreRadius ?? 0 } };
  }

  movePan(point) {
    if (!this.#pan) return;
    const dx = point.x - this.#pan.point.x, dy = point.y - this.#pan.point.y;
    const { scale, centreZ, centreRadius } = this.#pan.view;
    this.#override = { scale, centreZ: centreZ - dx / scale, centreRadius: centreRadius - dy / scale };
    this.#onChange();
  }

  endPan() {
    this.#pan = undefined;
  }

  #centre() {
    const { width, height } = this.#drawing.viewBox.baseVal;
    return { x: width / 2, y: height / 2 };
  }

  #updateButtons() {
    const { zoomOut, zoomReset, zoomIn } = this.#buttons;
    zoomOut.disabled = this.#zoom <= MIN_ZOOM;
    zoomReset.disabled = this.#zoom === 1 && !this.#override;
    zoomIn.disabled = this.#zoom >= MAX_ZOOM;
  }
}
