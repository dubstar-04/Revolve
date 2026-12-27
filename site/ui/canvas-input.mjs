const MIDDLE_DOUBLE_CLICK_MS = 500;
const CLICK_SLOP_PX = 5;

function isNear(a, b) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) <= CLICK_SLOP_PX;
}

function pointerPosition(drawing, event) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(drawing.getScreenCTM().inverse());
}

function distanceTo(element, { clientX, clientY }) {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return Math.hypot((left + right) / 2 - clientX, (top + bottom) / 2 - clientY);
}

function clickedOutsideStock(drawing, event) {
  const stock = drawing.querySelector(".svg-stock, .svg-stock-outline");
  if (!stock) return false;
  const bounds = stock.getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX > bounds.right
    || event.clientY < bounds.top || event.clientY > bounds.bottom;
}

// Translates pointer, wheel and keyboard input on the drawing into drag, pan, zoom and selection callbacks.
export class CanvasInput {
  #drawing;
  #app;
  #panPointerId;
  #middlePress;
  #lastMiddleClick;
  #hoverPoint;

  constructor(drawing, app) {
    this.#drawing = drawing;
    this.#app = app;
    drawing.addEventListener("pointerdown", (event) => this.#pointerDown(event));
    drawing.addEventListener("pointermove", (event) => this.#pointerMove(event));
    drawing.addEventListener("pointerleave", () => {
      this.#clearSplitPreview();
      this.#hoverPoint = undefined;
      this.#showTarget();
    });
    drawing.addEventListener("focusin", (event) => {
      if (event.target.matches?.(".section-control:focus-visible")) this.#showTarget(event.target);
    });
    drawing.addEventListener("focusout", () => {
      this.#showTarget();
      this.refreshHover();
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      drawing.addEventListener(type, (event) => this.#pointerEnd(type, event));
    }
    drawing.addEventListener("wheel", (event) => this.#wheel(event), { passive: false });
    drawing.addEventListener("click", (event) => this.#click(event));
    drawing.addEventListener("contextmenu", (event) => this.#contextMenu(event));
    drawing.addEventListener("keydown", (event) => this.#keyDown(event));
  }

  #pointerDown(event) {
    const drawing = this.#drawing;
    const { getProfile, getDragPointerId } = this.#app;
    if (event.button === 1 && getProfile() && this.#panPointerId === undefined
        && getDragPointerId() === undefined) {
      event.preventDefault();
      this.#clearSplitPreview();
      this.#panPointerId = event.pointerId;
      this.#middlePress = event;
      drawing.dataset.panning = "";
      drawing.setPointerCapture(event.pointerId);
      this.#app.onPanStart(pointerPosition(drawing, event));
      return;
    }
    // A tap shows the section target; a second tap on it acts.
    if (event.pointerType === "touch" && this.#app.getSelection().node === "part") {
      this.#hover({ target: event.target, clientX: event.clientX, clientY: event.clientY, buttons: 0 });
    }
    if (event.target.closest(".diameter-readout")) return;
    const handle = event.target.closest(".drag-handle, .area-handle");
    if (!handle || !getProfile() || getDragPointerId() !== undefined || event.button !== 0) return;
    event.preventDefault();
    this.#clearSplitPreview();
    drawing.setPointerCapture(event.pointerId);
    this.#app.onPointerStart(event, handle, pointerPosition(drawing, event));
  }

  #pointerMove(event) {
    if (event.pointerId === this.#panPointerId) {
      if (this.#middlePress && !isNear(this.#middlePress, event)) this.#middlePress = undefined;
      this.#app.onPanMove(pointerPosition(this.#drawing, event));
    } else if (event.pointerId === this.#app.getDragPointerId()) {
      this.#app.onPointerMove(pointerPosition(this.#drawing, event));
    } else if (this.#app.getSelection().node === "part") {
      this.#hover(event);
      const section = event.target.closest(".section-face[data-split]");
      if (section && event.pointerType !== "touch" && !event.buttons) {
        this.#app.onSectionSplitPreview(Number(section.dataset.index), pointerPosition(this.#drawing, event));
      } else {
        this.#clearSplitPreview();
      }
    }
  }

  // Shows the section target nearest the pointer, such as the closer end of a section.
  #hover(event) {
    this.#hoverPoint = event.buttons ? undefined : { clientX: event.clientX, clientY: event.clientY };
    const owner = this.#hoverPoint && event.target?.closest(".section-face, .section-control");
    const targets = owner ? this.#drawing.querySelectorAll(`.section-control[data-index="${owner.dataset.index}"]`) : [];
    let nearest;
    for (const target of targets) {
      if (!nearest || distanceTo(target.querySelector("circle"), event) < distanceTo(nearest.querySelector("circle"), event)) {
        nearest = target;
      }
    }
    this.#showTarget(nearest);
  }

  #showTarget(active) {
    for (const target of this.#drawing.querySelectorAll(".section-control")) {
      target.toggleAttribute("data-active", target === active);
    }
  }

  // Restores the hovered target after the drawing is redrawn.
  refreshHover() {
    if (!this.#hoverPoint || this.#app.getSelection().node !== "part") return;
    const { clientX, clientY } = this.#hoverPoint;
    const target = this.#drawing.ownerDocument.elementFromPoint(clientX, clientY);
    if (target) this.#hover({ target, clientX, clientY, buttons: 0 });
  }

  #clearSplitPreview() {
    if (this.#app.getSelection().node === "part") this.#app.onSectionSplitPreview();
  }

  #pointerEnd(type, event) {
    if (event.pointerId === this.#panPointerId) {
      this.#panPointerId = undefined;
      delete this.#drawing.dataset.panning;
      this.#app.onPanEnd();
      const clicked = type === "pointerup" && event.button === 1 && this.#app.getProfile()
        && this.#middlePress && isNear(this.#middlePress, event);
      const fit = clicked && this.#lastMiddleClick
        && event.timeStamp - this.#lastMiddleClick.timeStamp <= MIDDLE_DOUBLE_CLICK_MS
        && isNear(this.#lastMiddleClick, event);
      this.#middlePress = undefined;
      this.#lastMiddleClick = clicked && !fit ? event : undefined;
      if (fit) this.#app.onFit();
      return;
    }
    if (event.pointerId !== this.#app.getDragPointerId()) return;
    if (type === "pointerup") this.#app.onPointerMove(pointerPosition(this.#drawing, event));
    this.#app.onPointerEnd();
  }

  #wheel(event) {
    if (!this.#app.getProfile() || event.deltaY === 0) return;
    event.preventDefault();
    this.#app.onZoom(pointerPosition(this.#drawing, event), Math.exp(-event.deltaY * 0.001));
  }

  #click(event) {
    const sectionAction = event.target.closest("[data-section-action]");
    if (sectionAction) {
      if (event.detail <= 1) this.#app.onSectionAction(sectionAction);
      return;
    }
    const settings = event.target.closest(".corner-settings");
    if (settings && this.#app.getProfile()) {
      this.#app.onOpenCornerMenu(event, settings.closest(".drag-handle[data-corner-edge]"));
      return;
    }
    if (clickedOutsideStock(this.#drawing, event)
        && !event.target.closest(".drag-handle, .area-handle, .section-control, .corner-settings")) {
      this.#app.onDeselectSection();
      return;
    }
    const section = event.target.closest(".section-face");
    if (!section) {
      if (!event.target.closest(".svg-stock, .svg-stock-outline")) return;
      if (event.detail === 2) this.#app.onStockSelect();
      else this.#app.onDeselectSection();
      return;
    }
    // The first click redraws the face, so the browser may not dispatch a dblclick on it.
    if (this.#app.getSelection().node === "part") {
      if (event.detail === 1 && section.hasAttribute("data-split")) {
        this.#app.onSectionSplit(Number(section.dataset.index), pointerPosition(this.#drawing, event));
      }
    } else if (event.detail === 2) this.#app.onPartSelect();
    else this.#app.onSectionSelect(Number(section.dataset.index));
  }

  #contextMenu(event) {
    const handle = event.target.closest(".drag-handle[data-corner-edge]");
    if (!handle || !this.#app.getProfile()) return;
    event.preventDefault();
    this.#app.onOpenCornerMenu(event, handle);
  }

  #keyDown(event) {
    const sectionAction = event.target.closest("[data-section-action]");
    if (sectionAction && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) this.#app.onSectionAction(sectionAction);
      return;
    }
    const splitTarget = event.target.closest(".section-face[data-split]");
    if (splitTarget && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) this.#app.onSectionSplit(Number(splitTarget.dataset.index));
      return;
    }
    const handle = event.target.closest(".drag-handle[data-corner-edge]");
    const opensMenu = ["Enter", " ", "ContextMenu"].includes(event.key)
      || (event.shiftKey && event.key === "F10");
    if (!handle || !opensMenu) return;
    event.preventDefault();
    const bounds = handle.getBoundingClientRect();
    this.#app.onOpenCornerMenu({ clientX: bounds.right, clientY: bounds.top }, handle);
  }
}
