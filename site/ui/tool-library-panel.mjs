import { calculateCutting, calculatedSpeedField } from "../domain/feeds-speeds.mjs";
import {
  DEFAULT_TOOLS, FIXED_RPM_TOOLS, GROOVE_NOSE_POSITIONS, INSERT_COMPENSATIONS, INSERT_SIZES, NOSE_RADII, TOOL_TYPES,
} from "../domain/tool-types.mjs";
import { createTool, readTool, validateTool } from "../domain/tool.mjs";
import { renderSelectableRows } from "./selectable-rows.mjs";
import { Tabs } from "./tabs.mjs";

const SVG = "http://www.w3.org/2000/svg";
const ROTATION_STEP = 45;
const byId = (id) => document.getElementById(id);
const insertOptions = (values) => values.map(([code, mm]) => new Option(`${code} - ${mm} mm`, code));

function drawShape(svg, shape) {
  const polygon = svg.querySelector("polygon");
  svg.toggleAttribute("aria-busy", !shape.outline && !shape.error);
  if (!shape.outline) {
    polygon.removeAttribute("points");
    return;
  }
  const xs = shape.outline.map(([x]) => x);
  const zs = shape.outline.map(([, z]) => z);
  const [left, right, top, bottom] = [Math.min(...zs), Math.max(...zs), Math.min(...xs), Math.max(...xs)];
  const size = Math.max(right - left, bottom - top, 1e-6);
  svg.setAttribute("viewBox", `${(left + right - size) / 2} ${(top + bottom - size) / 2} ${size} ${size}`);
  polygon.setAttribute("points", shape.outline.map(([x, z]) => `${z},${x}`).join(" "));
}

// The Tools tab of the Libraries dialog: the tool table, the tool editor, and the tool picker for operations.
export class ToolLibraryPanel {
  #dialog;
  #library;
  #materials;
  #engine;
  #isToolInUse;
  #tabs;
  #toolNumber = byId("tool-number");
  // Elements from the tool editor template are looked up once the constructor has added it.
  #toolName;
  #newToolKind;
  #toolMaterial;
  #speedMode;
  #feed;
  #speed;
  #load;
  #toolStatus;
  #toolOutline;
  #outlinePolygon;
  #outlineStatus;
  #toolRotation;
  #toolCode;
  #insertShape;
  #insertSize;
  #insertRadius;
  #toolEditor;
  #libraryStatus = byId("library-status");
  #libraryConfig = byId("library-tool-config");
  #libraryAction = byId("library-tool-action");
  #actionStatus = byId("library-action-status");
  #table = byId("saved-tools");
  #addButton = byId("new-library-tool");
  #editButton = byId("edit-library-tool");
  #renumberButton = byId("renumber-library-tool");
  #deleteButton = byId("delete-library-tool");
  #useButton = byId("use-library-tool");
  #rows = [];
  #selected;
  #picker;
  #edit;
  #action;
  #outlineTimer;
  #outlineRevision = 0;
  // Outline previews for the table, keyed by tool geometry, so identical tools share one engine request.
  #shapes = new Map();

  // `engine.outline(geometry)` resolves with a tool outline; `materials` provides the material names.
  constructor({ dialog, tools, materials, engine, isToolInUse }) {
    this.#dialog = dialog;
    this.#library = tools;
    this.#materials = materials;
    this.#engine = engine;
    this.#isToolInUse = isToolInUse;
    byId("library-tool-editor").append(byId("tool-editor-template").content);
    this.#toolName = byId("tool-name");
    this.#newToolKind = byId("new-tool-kind");
    this.#toolMaterial = byId("tool-material");
    this.#speedMode = byId("tool-speed-mode");
    this.#feed = byId("tool-feed");
    this.#speed = byId("tool-speed");
    this.#load = byId("tool-load");
    this.#toolStatus = byId("tool-status");
    this.#toolOutline = byId("tool-outline");
    this.#outlineStatus = byId("tool-outline-status");
    this.#toolRotation = byId("tool-rotation");
    this.#toolCode = byId("tool-code");
    this.#insertShape = byId("insert-shape");
    this.#insertSize = byId("insert-size");
    this.#insertRadius = byId("insert-radius");
    this.#toolEditor = byId("tool-editor");
    this.#outlinePolygon = this.#toolOutline.querySelector("polygon");
    this.#tabs = new Tabs(byId("tool-editor-tabs"));
    this.#insertRadius.replaceChildren(...insertOptions(NOSE_RADII));
    byId("insert-compensation").replaceChildren(...Object.entries(INSERT_COMPENSATIONS)
      .map(([value, label]) => new Option(label, value)));
    byId("tool-nose-position").replaceChildren(...Object.entries(GROOVE_NOSE_POSITIONS)
      .map(([value, label]) => new Option(label, value)));
    this.#renderMaterialOptions();
    materials.subscribe(() => this.#renderMaterialOptions());
    tools.subscribe(() => {
      if (dialog.isBrowsing) this.#showLibraryTable(this.#selected?.id);
    });
    this.#listen();
  }

  // Opens the Libraries dialog on the Tools tab. With `picker` ({ kinds, toolId, onChoose }), it picks a tool instead.
  open(picker) {
    this.#picker = picker;
    if (picker) this.#selected = this.#library.find(picker.toolId);
    byId("tool-table-actions").hidden = !!picker;
    this.#useButton.hidden = !picker;
    this.#dialog.open("library-tools-tab", { picking: !!picker });
    (this.#table.querySelector(":checked") ?? this.#addButton).focus({ preventScroll: true });
  }

  #renderMaterialOptions() {
    const material = this.#toolMaterial.value;
    this.#toolMaterial.replaceChildren(...this.#materials.materials.map(({ name }) => new Option(name, name)));
    this.#toolMaterial.value = material;
    if (this.#toolMaterial.selectedIndex < 0) this.#toolMaterial.selectedIndex = 0;
    if (this.#edit) this.#showCuttingSettings();
  }

  #showInsertFields(code) {
    code = code.trim().toUpperCase();
    this.#insertShape.value = code[0] ?? "";
    this.#insertSize.replaceChildren(...insertOptions(INSERT_SIZES[code[0]] ?? []));
    this.#insertSize.value = code.slice(4, 6);
    this.#insertRadius.value = code.slice(8, 10);
  }

  #toolShape(tool) {
    const { name, number, load, feed, spindleSpeed, surfaceSpeed, materialSettings, ...geometry } = tool;
    const key = JSON.stringify({ ...geometry, code: geometry.code?.trim().toUpperCase() });
    const svg = document.createElementNS(SVG, "svg");
    svg.classList.add("tool-shape");
    svg.setAttribute("aria-hidden", "true");
    svg.append(document.createElementNS(SVG, "polygon"));
    let shape = this.#shapes.get(key);
    if (!shape) {
      shape = { svgs: new Set() };
      this.#shapes.set(key, shape);
      this.#requestShape(key, shape);
    }
    shape.svgs.add(svg);
    drawShape(svg, shape);
    return svg;
  }

  async #requestShape(key, shape) {
    try {
      shape.outline = (await this.#engine.outline(JSON.parse(key))).outline;
    } catch (error) {
      shape.error = error.message;
      // Forget the failure so the next render asks again, for example after the engine was cancelled.
      if (this.#shapes.get(key) === shape) this.#shapes.delete(key);
    }
    for (const svg of shape.svgs) drawShape(svg, shape);
    shape.svgs.clear();
  }

  #queueToolOutline(tool) {
    const revision = ++this.#outlineRevision;
    clearTimeout(this.#outlineTimer);
    this.#toolOutline.setAttribute("aria-busy", "true");
    if (!this.#outlinePolygon.hasAttribute("points")) this.#outlineStatus.textContent = "Loading tool outline…";
    this.#outlineTimer = setTimeout(async () => {
      try {
        const result = await this.#engine.outline({ ...tool, code: tool.code?.trim().toUpperCase() });
        this.#finishOutline(revision, undefined, result);
      } catch (error) {
        this.#finishOutline(revision, error.message);
      }
    }, 180);
  }

  #finishOutline(revision, error, result) {
    // Ignore replies for a draft that has since changed or closed.
    if (revision !== this.#outlineRevision || !this.#edit) return;
    this.#toolOutline.removeAttribute("aria-busy");
    this.#outlineStatus.textContent = error || "";
    if (error) {
      this.#outlinePolygon.removeAttribute("points");
      return;
    }
    const { outline } = result;
    const scale = this.#edit.tool.kind === "insert"
      ? 60 / result.previewRadius
      : Math.min(93 / Math.max(...outline.map(([, z]) => Math.abs(z))),
        60 / Math.max(...outline.map(([x]) => Math.abs(x))));
    this.#outlinePolygon.setAttribute("points",
      outline.map(([x, z]) => `${110 + z * scale},${70 + x * scale}`).join(" "));
  }

  #showToolEditor(tool) {
    this.#toolName.value = tool.name;
    this.#toolStatus.textContent = "";
    for (const panel of this.#toolEditor.querySelectorAll("[data-tool-kind]")) {
      panel.hidden = panel.dataset.toolKind !== tool.kind;
      if (!panel.hidden) {
        for (const input of panel.querySelectorAll("[data-tool-field]")) {
          const value = tool[input.dataset.toolField];
          input.value = value === undefined || Number.isNaN(value) ? "" : value;
        }
      }
    }
    if (tool.kind === "insert") this.#showInsertFields(tool.code);
    this.#showCuttingSettings();
    this.#outlinePolygon.removeAttribute("points");
    this.#queueToolOutline(tool);
  }

  // Thread tools have one feed and RPM. Other tools have values typed for each material.
  #cuttingKey() {
    return this.#edit.tool.kind === "thread" ? "" : this.#toolMaterial.value;
  }

  // Shows typed values, with the calculated values as placeholders.
  #showCuttingSettings() {
    const { tool, load, cutting } = this.#edit;
    const speedMode = this.#speedMode;
    const typed = cutting[this.#cuttingKey()] ?? {};
    const { settings: calculated = {}, reason } = calculateCutting(tool, this.#toolMaterial.value, load / 100);
    const fixedRpm = FIXED_RPM_TOOLS.includes(tool.kind);
    speedMode.querySelector('[value="surfaceSpeed"]').disabled = fixedRpm;
    speedMode.disabled = fixedRpm;
    speedMode.value = ["spindleSpeed", "surfaceSpeed"].find((field) => Object.hasOwn(typed, field))
      ?? calculatedSpeedField(tool.kind);
    byId("tool-speed-label").textContent = speedMode.value === "surfaceSpeed"
      ? "Surface speed (m/min)"
      : "Spindle speed (RPM)";
    this.#speed.min = speedMode.value === "surfaceSpeed" ? "0.1" : "1";
    for (const [input, field] of [[this.#feed, "feed"], [this.#speed, speedMode.value]]) {
      input.value = Number.isFinite(typed[field]) ? typed[field] : "";
      input.placeholder = calculated[field] ?? "";
    }
    this.#toolMaterial.disabled = tool.kind === "thread";
    this.#load.disabled = !!reason;
    this.#load.value = load;
    byId("tool-load-hint").textContent = reason ?? "";
  }

  // Stores a typed value. An empty field goes back to the calculated value, where there is one.
  #setTyped(field, value) {
    const key = this.#cuttingKey();
    const typed = this.#edit.cutting[key] ??= {};
    const { kind } = this.#edit.tool;
    const calculated = kind !== "thread" && (field === "feed" || field === calculatedSpeedField(kind));
    if (Number.isFinite(value) || !calculated) typed[field] = value;
    else delete typed[field];
    this.#dropEmpty(key);
  }

  #dropEmpty(key) {
    if (!Object.keys(this.#edit.cutting[key] ?? {}).length) delete this.#edit.cutting[key];
  }

  #setDraft({ load = 50, feed, spindleSpeed, materialSettings, ...geometry }) {
    this.#edit.tool = geometry;
    this.#edit.load = load;
    this.#edit.cutting = structuredClone(geometry.kind === "thread" ? { "": { feed, spindleSpeed } } : materialSettings ?? {});
    this.#showToolEditor(geometry);
  }

  #configure(entry) {
    this.#edit = { entry };
    const tool = entry ?? createTool("insert", this.#library.tools);
    this.#newToolKind.value = tool.kind;
    byId("new-tool-type").hidden = !!entry;
    byId("library-tool-heading").textContent = entry ? `Edit T${tool.number}` : `New tool \u00b7 T${tool.number}`;
    this.#dialog.showPane(this.#libraryConfig, "library-tool-heading");
    this.#tabs.activate("tool-geometry-tab");
    this.#setDraft(tool);
    byId("tool-geometry-fields").scrollTop = 0;
    byId("tool-cutting-settings").scrollTop = 0;
    (entry ? this.#toolName : this.#newToolKind).focus();
  }

  #clearDraft() {
    this.#edit = undefined;
    this.#action = undefined;
    ++this.#outlineRevision;
    clearTimeout(this.#outlineTimer);
    this.#toolOutline.removeAttribute("aria-busy");
  }

  #returnToLibrary(id = this.#selected?.id) {
    this.#clearDraft();
    this.#dialog.showBrowser();
    this.#showLibraryTable(id);
    (this.#table.querySelector(":checked") ?? this.#addButton).focus();
  }

  #updateSelection(entry) {
    const { loaded } = this.#library;
    this.#selected = entry;
    this.#addButton.disabled = !loaded;
    this.#editButton.disabled = this.#renumberButton.disabled = this.#deleteButton.disabled = !loaded || !entry;
    this.#useButton.disabled = !entry;
  }

  #showLibraryTable(id) {
    const picker = this.#picker;
    this.#rows = this.#library.tools.toSorted((a, b) => a.number - b.number);
    const compatible = (tool) => !picker || picker.kinds.includes(tool.kind);
    this.#table.closest("table").hidden = !this.#rows.length;
    this.#updateSelection(this.#rows.find((tool) => tool.id === id && compatible(tool)));
    renderSelectableRows(this.#table, this.#rows, {
      group: "tool-table-selection",
      columns: [
        { render: (tool) => `T${tool.number}` },
        { render: (tool) => this.#toolShape(tool), className: "tool-shape-cell" },
        { render: (tool) => tool.name, primary: true },
        { render: (tool) => TOOL_TYPES[tool.kind], className: "library-meta" },
      ],
      label: (tool) => `T${tool.number} ${tool.name} (${TOOL_TYPES[tool.kind]})`,
      isSelected: (tool) => tool === this.#selected,
      isDisabled: (tool) => !compatible(tool),
      disabledTitle: "Not compatible with this operation",
      onSelect: (tool) => this.#updateSelection(tool),
      onOpen: (tool) => this.#picker ? this.#choose(tool) : this.#configure(tool),
    });
    this.#libraryStatus.textContent = !this.#rows.length ? "No tools yet."
      : picker && !this.#rows.some(compatible) ? "No compatible tools. Add one from the tool table." : "";
  }

  #showToolsTab() {
    this.#showLibraryTable(this.#selected?.id);
    if (!this.#library.loaded) this.#libraryStatus.textContent = "The tool library could not be loaded.";
  }

  #choose(tool) {
    this.#picker.onChoose(tool);
    this.#dialog.close();
  }

  #save() {
    const { tool: draft, load, cutting } = this.#edit;
    const settings = draft.kind === "thread" ? cutting[""] : { load, materialSettings: cutting };
    let tool;
    try {
      const name = this.#toolName.value.trim();
      if (!name || name.length > 60) throw new Error("Enter a tool name of 1 to 60 characters.");
      tool = validateTool({ ...draft, ...settings, name });
      if (tool.kind === "insert") tool.code = tool.code.trim().toUpperCase();
      tool = readTool(tool, `T${tool.number}`);
      this.#library.save(tool);
    } catch (error) {
      this.#toolStatus.textContent = error.message;
      this.#toolStatus.scrollIntoView({ block: "nearest" });
      return;
    }
    this.#returnToLibrary(tool.id);
  }

  #showAction(kind) {
    const selected = this.#selected;
    this.#action = kind;
    const renumber = kind === "renumber";
    const tool = `T${selected.number}`;
    byId("library-action-title").textContent = renumber ? `Renumber ${tool}` : `Delete ${tool}?`;
    byId("renumber-field").hidden = !renumber;
    const deleteMessage = byId("library-delete-message");
    deleteMessage.hidden = renumber;
    deleteMessage.textContent = renumber ? "" : `Are you sure you want to delete T${selected.number}?`;
    this.#toolNumber.disabled = !renumber;
    this.#toolNumber.value = selected.number;
    this.#actionStatus.textContent = !renumber && this.#isToolInUse(selected.id)
      ? "Operations using this tool will need a replacement."
      : "";
    this.#dialog.showPane(this.#libraryAction, "library-action-title");
    if (!renumber) this.#dialog.describeBy("library-delete-message");
    if (renumber) {
      this.#toolNumber.focus();
      this.#toolNumber.select();
    } else {
      byId("cancel-library-action").focus();
    }
  }

  #submitAction() {
    try {
      if (this.#action === "delete") this.#library.delete(this.#selected.id);
      else this.#library.renumber(this.#selected.id, this.#toolNumber.valueAsNumber);
      this.#returnToLibrary();
    } catch (error) {
      this.#actionStatus.textContent = error.message;
    }
  }

  #stepToolRotation(direction) {
    const angle = this.#toolRotation.valueAsNumber;
    const current = Number.isFinite(angle) ? angle : 0;
    const next = (((current % 360) + direction * ROTATION_STEP) % 360 + 360) % 360;
    this.#toolRotation.value = Number(next.toFixed(10));
    this.#toolRotation.dispatchEvent(new Event("input", { bubbles: true }));
  }

  #pickInsertCode() {
    const code = this.#toolCode.value.trim().toUpperCase();
    const shape = this.#insertShape.value;
    if (!shape) {
      this.#toolStatus.textContent = "Choose a supported insert shape first.";
      return;
    }
    const sizes = INSERT_SIZES[shape].map(([value]) => value);
    const size = sizes.includes(this.#insertSize.value) ? this.#insertSize.value : sizes[0];
    const style = /^[A-Z]{3}$/.test(code.slice(1, 4)) ? code.slice(1, 4) : "CMT";
    const savedThickness = code.slice(6, 8);
    const validThickness = /^[A-Z0-9]{2}$/.test(savedThickness);
    const thickness = validThickness ? savedThickness : DEFAULT_TOOLS.insert.code.slice(6, 8);
    const radius = this.#insertRadius.value || "04";
    const hand = code.slice(10, 11) || DEFAULT_TOOLS.insert.code.slice(10);
    this.#toolCode.value = `${shape}${style}${size}${thickness}${radius}${hand}`;
    this.#toolCode.dispatchEvent(new Event("input", { bubbles: true }));
    if (!validThickness) {
      this.#toolStatus.textContent = "The saved thickness code was invalid and has been reset to the default.";
    }
  }

  #listen() {
    const clearStatus = () => { this.#toolStatus.textContent = ""; };
    this.#newToolKind.addEventListener("change", () => {
      const { id, kind, number } = this.#edit.tool;
      const kindName = TOOL_TYPES[this.#newToolKind.value];
      const name = this.#toolName.value === TOOL_TYPES[kind] ? kindName : this.#toolName.value;
      this.#setDraft({ ...DEFAULT_TOOLS[this.#newToolKind.value], id, number, name });
    });
    this.#toolMaterial.addEventListener("change", () => this.#showCuttingSettings());
    this.#load.addEventListener("input", () => {
      this.#edit.load = this.#load.valueAsNumber;
      this.#showCuttingSettings();
      clearStatus();
    });
    this.#speedMode.addEventListener("change", () => {
      // Only the speed that is not calculated needs a typed value.
      const key = this.#cuttingKey();
      const typed = this.#edit.cutting[key] ??= {};
      delete typed.spindleSpeed;
      delete typed.surfaceSpeed;
      const field = this.#speedMode.value;
      if (field !== calculatedSpeedField(this.#edit.tool.kind)) typed[field] = Number.NaN;
      this.#dropEmpty(key);
      this.#showCuttingSettings();
      clearStatus();
    });
    for (const input of [this.#feed, this.#speed]) {
      input.addEventListener("input", () => {
        this.#setTyped(input === this.#feed ? "feed" : this.#speedMode.value, input.valueAsNumber);
        clearStatus();
      });
    }
    this.#toolEditor.addEventListener("input", ({ target }) => {
      const { toolField } = target.dataset;
      if (!toolField || !this.#edit) return;
      const tool = this.#edit.tool;
      tool[toolField] = target.type === "number" ? target.valueAsNumber : target.value;
      if (toolField === "code") this.#showInsertFields(tool.code);
      if (["code", "width", "diameter"].includes(toolField)) this.#showCuttingSettings();
      this.#queueToolOutline(tool);
      clearStatus();
    });
    this.#toolRotation.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      this.#stepToolRotation(event.key === "ArrowUp" ? 1 : -1);
    });
    byId("rotate-less").addEventListener("click", () => this.#stepToolRotation(-1));
    byId("rotate-more").addEventListener("click", () => this.#stepToolRotation(1));
    for (const input of [this.#insertShape, this.#insertSize, this.#insertRadius]) {
      input.addEventListener("change", () => this.#pickInsertCode());
    }
    this.#toolName.addEventListener("input", clearStatus);
    this.#addButton.addEventListener("click", () => this.#configure());
    this.#editButton.addEventListener("click", () => this.#configure(this.#selected));
    this.#renumberButton.addEventListener("click", () => this.#showAction("renumber"));
    this.#deleteButton.addEventListener("click", () => this.#showAction("delete"));
    this.#useButton.addEventListener("click", () => this.#choose(this.#selected));
    byId("library-action-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.#submitAction();
    });
    byId("save-library-tool").addEventListener("click", () => this.#save());
    for (const id of ["cancel-library-tool", "back-library-tool", "cancel-library-action"]) {
      byId(id).addEventListener("click", () => this.#returnToLibrary());
    }
    this.#dialog.onCancel(this.#libraryConfig, () => this.#returnToLibrary());
    this.#dialog.onCancel(this.#libraryAction, () => this.#returnToLibrary());
    this.#dialog.onShowTab("library-tools-tab", () => this.#showToolsTab());
    this.#dialog.onClose(() => {
      this.#clearDraft();
      this.#picker = undefined;
      byId("tool-table-actions").hidden = false;
      this.#useButton.hidden = true;
    });
  }
}
