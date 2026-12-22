const edgeLabels = {
  start: "start", end: "end", innerStart: "internal start", innerEnd: "internal end",
};

const byId = (id) => document.getElementById(id);

// Edits the fillet or chamfer on a section corner. Escape restores the corner as it was when the menu opened.
export class CornerMenu {
  #drawing;
  #app;
  #menu = byId("corner-menu");
  #sizeInput = byId("corner-size");
  #status = byId("corner-menu-status");
  #state;

  constructor({ drawing, ...app }) {
    this.#drawing = drawing;
    this.#app = app;
    const menu = this.#menu;
    const sizeInput = this.#sizeInput;
    menu.addEventListener("click", (event) => {
      const type = event.target.closest("[data-corner-type]")?.dataset.cornerType;
      if (type) this.#setType(type);
    });
    sizeInput.addEventListener("input", () => {
      if (!sizeInput.value) {
        this.#status.textContent = "Enter a corner size in millimetres.";
        return;
      }
      this.setSize(Number(sizeInput.value));
    });
    sizeInput.addEventListener("change", () => {
      const treatment = this.#state ? this.getCorner(this.#state.index, this.#state.edge) : undefined;
      if (treatment) sizeInput.value = treatment.size;
    });
    byId("close-corner-menu").addEventListener("click", () => this.close(false, true));
    document.addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !menu.contains(event.target)
          && !event.target.closest(".drag-handle[data-corner-edge]")) this.close();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || menu.hidden) return;
      event.preventDefault();
      app.clearDrag();
      this.close(true, true);
      app.updateActions();
    });
  }

  getCorner(index, edge) {
    const sections = this.#app.getSections();
    for (const alias of this.#aliases(index, edge)) {
      const treatment = sections[alias.index]?.[`${alias.edge}Corner`];
      if (treatment) return treatment;
    }
    return undefined;
  }

  getDragOptions(index, edge) {
    const state = this.#state;
    if (state?.index !== index || state.edge !== edge || state.type === "off") return undefined;
    return {
      initialCornerSize: Number(this.getCorner(index, edge)?.size ?? 1),
      cornerLimit: this.#app.getProfile()?.cornerLimits[`${index}:${edge}`]?.[state.type] ?? 0,
    };
  }

  update() {
    const state = this.#state;
    if (!state) return;
    const { index, edge } = state;
    const key = `${index}:${edge}`;
    const treatment = this.getCorner(index, edge);
    const type = treatment?.type ?? "off";
    state.type = type;
    const limits = this.#app.getProfile()?.cornerLimits[key] ?? {};
    const sizeInput = this.#sizeInput;
    byId("corner-menu-title").textContent = `Section ${index + 1} ${edgeLabels[edge]} corner`;
    for (const button of this.#menu.querySelectorAll("[data-corner-type]")) {
      const selected = button.dataset.cornerType === (treatment?.type ?? "off");
      button.setAttribute("aria-pressed", String(selected));
      if (button.dataset.cornerType === "off") continue;
      button.disabled = !Number.isFinite(limits[button.dataset.cornerType])
        || limits[button.dataset.cornerType] < 0.1;
    }
    sizeInput.disabled = type === "off" || !Number.isFinite(limits[type]) || limits[type] < 0.1;
    sizeInput.max = String(limits[type] ?? 0);
    if (document.activeElement !== sizeInput) sizeInput.value = treatment?.size ?? "";
    byId("corner-size-label").firstChild.textContent = `${type === "chamfer" ? "Setback" : "Radius"} (mm)`;
  }

  setSize(value, limit = this.#app.getProfile()?.cornerLimits[
    `${this.#state?.index}:${this.#state?.edge}`
  ]?.[this.#state?.type]) {
    const state = this.#state;
    if (!state || !Number.isFinite(value) || !Number.isFinite(limit) || limit < 0.1) return;
    const size = Math.min(limit, Math.max(0.1, value));
    this.#setTreatment(state.index, state.edge, state.type, size);
    if (size !== value) this.#sizeInput.value = String(size);
    this.#status.textContent = "";
  }

  open(event, handle) {
    const index = Number(handle.dataset.index);
    const edge = handle.dataset.cornerEdge;
    const selection = this.#app.getSelection();
    if (selection?.node !== "section" || selection.index !== index) this.#app.selectSection(index);
    const treatment = this.getCorner(index, edge);
    const sections = this.#app.getSections();
    this.#state = {
      index,
      edge,
      type: treatment?.type ?? "off",
      originals: this.#aliases(index, edge).map((alias) => ({
        ...alias,
        treatment: sections[alias.index]?.[`${alias.edge}Corner`]
          ? { ...sections[alias.index][`${alias.edge}Corner`] } : undefined,
      })),
    };
    const menu = this.#menu;
    menu.hidden = false;
    menu.style.left = `${Math.max(8, Math.min(event.clientX + 10, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY + 10, innerHeight - menu.offsetHeight - 8))}px`;
    this.update();
    menu.querySelector(`[data-corner-type="${treatment?.type ?? "off"}"]`).focus();
  }

  close(cancel = false, restoreFocus = false) {
    if (!this.#state) return;
    const { index, edge, originals } = this.#state;
    if (cancel) {
      const sections = this.#app.getSections().slice();
      for (const alias of originals) {
        if (!sections[alias.index]) continue;
        const field = `${alias.edge}Corner`;
        const updated = { ...sections[alias.index] };
        if (alias.treatment) updated[field] = alias.treatment;
        else delete updated[field];
        sections[alias.index] = updated;
      }
      this.#app.setSections(sections);
      this.#app.refresh();
    }
    this.#state = undefined;
    this.#menu.hidden = true;
    if (restoreFocus) {
      this.#drawing.querySelector(`.drag-handle[data-index="${index}"][data-corner-edge="${edge}"]`)?.focus();
    }
  }

  // A corner shared by neighbouring sections is stored on both, so edits apply to every alias.
  #aliases(index, edge) {
    const aliases = [{ index, edge }];
    const internal = edge === "innerStart" || edge === "innerEnd";
    const profile = this.#app.getProfile();
    const spans = internal ? profile?.internalSpans : profile?.spans;
    const span = spans?.[index];
    if (!span) return aliases;
    const start = edge === "start" || edge === "innerStart";
    if (start && index > 0 && spans[index - 1].end[0] === span.start[0]) {
      aliases.push({ index: index - 1, edge: internal ? "innerEnd" : "end" });
    }
    if (!start && index < spans.length - 1 && span.end[0] === spans[index + 1].start[0]) {
      aliases.push({ index: index + 1, edge: internal ? "innerStart" : "start" });
    }
    return aliases;
  }

  #setTreatment(index, edge, type, size) {
    const treatment = type === "off" ? undefined : { type, size: String(size) };
    const sections = this.#app.getSections().slice();
    for (const alias of this.#aliases(index, edge)) {
      const field = `${alias.edge}Corner`;
      const updated = { ...sections[alias.index] };
      if (treatment) updated[field] = treatment;
      else delete updated[field];
      sections[alias.index] = updated;
    }
    this.#app.setSections(sections);
    this.#app.refresh();
  }

  #setType(type) {
    const state = this.#state;
    if (!state) return;
    const { index, edge } = state;
    state.type = type;
    this.#status.textContent = "";
    if (type === "off") {
      this.#setTreatment(index, edge, type);
      this.update();
      return;
    }
    const limit = this.#app.getProfile()?.cornerLimits[`${index}:${edge}`]?.[type] ?? 0;
    if (limit < 0.1) {
      this.#status.textContent = "There is not enough room for this treatment.";
      this.update();
      return;
    }
    const current = this.getCorner(index, edge);
    const size = current?.type === type ? Number(current.size) : type === "chamfer" ? 0.5 : 1;
    this.#setTreatment(index, edge, type, Math.min(size, limit));
    this.update();
  }
}
