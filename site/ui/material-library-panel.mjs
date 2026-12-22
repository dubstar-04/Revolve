import { MATERIAL_KINDS } from "../domain/material.mjs";
import { renderSelectableRows } from "./selectable-rows.mjs";

const FEED_UNITS = { insert: "mm/rev", groove: "mm/rev", drill: "mm/rev/mm" };
const RANGES = [
  ["surfaceSpeed", "Surface speed", () => "m/min", 0.1],
  ["feed", "Feed", (kind) => FEED_UNITS[kind], 0.001],
];
const range = ([light, heavy], unit) => `${light}–${heavy} ${unit}`;
const byId = (id) => document.getElementById(id);
const gridText = (text, className) => Object.assign(document.createElement("span"), { textContent: text, className });

// The Materials tab of the Libraries dialog.
export class MaterialLibraryPanel {
  #dialog;
  #library;
  #getStockMaterial;
  #body = byId("material-rows");
  #listStatus = byId("material-list-status");
  #addButton = byId("new-material");
  #editButton = byId("edit-material");
  #deleteButton = byId("delete-material");
  #configPane = byId("material-config");
  #actionPane = byId("material-action");
  #form = byId("material-form");
  #nameInput = byId("material-name");
  #editorStatus = byId("material-status");
  #saveButton = byId("save-material");
  #selected;
  #draft;
  #pendingAction;

  constructor({ dialog, materials, getStockMaterial }) {
    this.#dialog = dialog;
    this.#library = materials;
    this.#getStockMaterial = getStockMaterial;
    this.#renderRangeInputs();
    materials.subscribe(() => {
      if (dialog.isBrowsing) this.#showTable();
    });
    this.#addButton.addEventListener("click", () => {
      const source = this.#selected ?? materials.materials[0];
      if (source) this.#configure({ ...source, name: materials.uniqueName(`${source.name} copy`) }, true);
    });
    this.#editButton.addEventListener("click", () => this.#selected && this.#configure(this.#selected, false));
    this.#deleteButton.addEventListener("click", () => this.#confirmDelete());
    this.#form.addEventListener("input", () => this.#updateEditor());
    this.#form.addEventListener("submit", (event) => event.preventDefault());
    this.#saveButton.addEventListener("click", () => this.#save());
    byId("cancel-material").addEventListener("click", () => this.#cancelEdit());
    byId("back-material").addEventListener("click", () => this.#cancelEdit());
    byId("confirm-material-action").addEventListener("click", () => this.#pendingAction?.());
    byId("cancel-material-action").addEventListener("click", () => {
      if (this.#pendingAction?.back) this.#pendingAction.back();
      else this.#returnToTable(this.#selected?.name);
    });
    dialog.onCancel(this.#configPane, () => this.#cancelEdit());
    dialog.onCancel(this.#actionPane, () => byId("cancel-material-action").click());
    dialog.onShowTab("library-materials-tab", () => this.#showTable());
  }

  #renderRangeInputs() {
    byId("material-ranges").replaceChildren(
      gridText(""), gridText("Surface speed (m/min)", "material-grid-group"),
      gridText("Feed (mm/rev)", "material-grid-group"),
      gridText(""), ...["Light", "Heavy", "Light", "Heavy"].map((text) => gridText(text)),
      ...Object.entries(MATERIAL_KINDS).flatMap(([kind, title]) => [
        Object.assign(
          gridText(title, "material-grid-kind"),
          kind === "drill" ? { title: "Drill feed is per mm of drill diameter" } : {},
        ),
        ...RANGES.flatMap(([field, label, unit, minimum]) => ["light", "heavy"].map((load, index) => {
          const input = document.createElement("input");
          Object.assign(input, {
            type: "number", name: `${kind}-${field}-${index}`, min: minimum, step: "any", required: true,
          });
          input.setAttribute("aria-label", `${title} ${label.toLowerCase()}, ${load} (${unit(kind)})`);
          return input;
        })),
      ]),
    );
  }

  #rangeInput(kind, field, index) {
    return this.#form.elements.namedItem(`${kind}-${field}-${index}`);
  }

  #updateSelection(material) {
    this.#selected = material;
    this.#editButton.disabled = this.#deleteButton.disabled = !material;
  }

  #showTable(selectName = this.#selected?.name, message = "") {
    const { materials } = this.#library;
    const inUse = (material) => material.name === this.#getStockMaterial();
    this.#updateSelection(materials.find(({ name }) => name === selectName));
    renderSelectableRows(this.#body, materials, {
      group: "material-selection",
      columns: [
        { render: (material) => material.name, detail: (material) => inUse(material) ? "In use" : "", primary: true },
        ...Object.keys(MATERIAL_KINDS).map((kind) => ({
          render: (material) => range(material[kind].surfaceSpeed, "m/min"), className: "library-meta",
        })),
      ],
      label: (material) => `${material.name}${inUse(material) ? " (in use)" : ""}`,
      isSelected: (material) => material === this.#selected,
      onSelect: (material) => this.#updateSelection(material),
      onOpen: (material) => this.#configure(material, false),
    });
    this.#listStatus.textContent = message;
  }

  #returnToTable(selectName, message) {
    this.#draft = undefined;
    this.#pendingAction = undefined;
    this.#dialog.showBrowser();
    this.#showTable(selectName, message);
    (this.#body.querySelector(":checked") ?? this.#addButton).focus();
  }

  #configure(material, isNew) {
    this.#draft = { material, isNew };
    byId("material-heading").textContent = isNew ? "New material" : `Edit ${material.name}`;
    this.#nameInput.value = material.name;
    for (const kind of Object.keys(MATERIAL_KINDS)) {
      for (const [field] of RANGES) {
        material[kind][field].forEach((value, index) => { this.#rangeInput(kind, field, index).value = value; });
      }
    }
    this.#dialog.showPane(this.#configPane, "material-heading");
    this.#form.scrollTop = 0;
    this.#updateEditor();
    this.#nameInput.focus();
  }

  #readForm() {
    return {
      name: this.#nameInput.value.trim(),
      ...Object.fromEntries(Object.keys(MATERIAL_KINDS).map((kind) => [kind, Object.fromEntries(
        RANGES.map(([field]) => [field, [0, 1].map((index) => this.#rangeInput(kind, field, index).valueAsNumber)]),
      )])),
    };
  }

  #previousName() {
    return this.#draft.isNew ? undefined : this.#draft.material.name;
  }

  #updateEditor() {
    try {
      this.#library.validate(this.#previousName(), this.#readForm());
      this.#saveButton.disabled = false;
      this.#editorStatus.textContent = "";
    } catch (error) {
      this.#saveButton.disabled = true;
      this.#editorStatus.textContent = error.message;
    }
  }

  #save() {
    try {
      this.#returnToTable(this.#library.save(this.#previousName(), this.#readForm()));
    } catch (error) {
      this.#editorStatus.textContent = error.message;
    }
  }

  #showAction(title, message, action) {
    this.#pendingAction = action;
    byId("material-action-title").textContent = title;
    byId("material-action-message").textContent = message;
    this.#dialog.showPane(this.#actionPane, "material-action-title");
    this.#dialog.describeBy("material-action-message");
    byId("cancel-material-action").focus();
  }

  #confirmDelete() {
    if (!this.#selected) return;
    const { name } = this.#selected;
    const stock = name === this.#getStockMaterial() ? " The current project's stock material will be cleared." : "";
    this.#showAction(`Delete ${name}?`, `Tool presets for ${name} will also be removed.${stock}`, () => {
      try {
        this.#library.delete(name);
        this.#returnToTable();
      } catch (error) {
        this.#returnToTable(name, `Could not save materials: ${error.message}`);
      }
    });
  }

  #cancelEdit() {
    if (JSON.stringify(this.#readForm()) === JSON.stringify(this.#draft.material)) {
      return this.#returnToTable(this.#selected?.name);
    }
    const restore = this.#draft;
    const discard = () => this.#returnToTable(this.#selected?.name);
    this.#showAction("Discard changes?", "Unsaved changes will be lost.", discard);
    this.#pendingAction.back = () => {
      this.#draft = restore;
      this.#dialog.showPane(this.#configPane, "material-heading");
      this.#nameInput.focus();
    };
  }
}
