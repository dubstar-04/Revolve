import { randomUuid } from "../core/random-uuid.mjs";
import {
  DEFAULT_POSTPROCESSOR, endGcodeForProfile, hasProgramEnd, postprocessorConflict, readPostprocessor,
} from "../domain/postprocessor.mjs";
import { PostprocessorCommandFields, renderBooleanChoice } from "./postprocessor-command-fields.mjs";
import { renderSelectableRows } from "./selectable-rows.mjs";
import { Tabs } from "./tabs.mjs";

const byId = (id) => document.getElementById(id);

// The Postprocessors tab of the Libraries dialog, plus the job's postprocessor picker.
export class PostprocessorLibraryPanel {
  #dialog;
  #library;
  #configPane = byId("postprocessor-config");
  #actionPane = byId("postprocessor-action");
  #rowsBody = byId("postprocessor-rows");
  #listStatus = byId("postprocessor-list-status");
  #addButton = byId("new-postprocessor");
  #editButton = byId("edit-postprocessor");
  #deleteButton = byId("delete-postprocessor");
  #jobSelect = byId("job-postprocessor");
  #jobStatus = byId("job-postprocessor-status");
  #editorStatus = byId("postprocessor-status");
  #form = byId("postprocessor-form");
  #endGcode = byId("postprocessor-end-gcode");
  #controller = byId("postprocessor-controller");
  #xMode = byId("postprocessor-x-mode");
  #units = byId("postprocessor-units");
  #feedMode = byId("postprocessor-feed-mode");
  #saveButton = byId("save-postprocessor");
  #tabs = new Tabs(byId("postprocessor-tabs"), () => { this.#form.scrollTop = 0; });
  #commands = new PostprocessorCommandFields(this.#form, () => this.#updateEditor());
  #formatToggles = [...this.#form.querySelectorAll("[data-format-toggle]")].map((slot) => {
    const choice = renderBooleanChoice(slot.dataset.label, slot.dataset.formatToggle);
    slot.replaceWith(choice.element);
    return { name: slot.dataset.formatToggle, choice };
  });
  #operationLabelsChoice = this.#formatToggles.find(({ name }) => name === "operationLabels").choice;
  #lineNumbersChoice = this.#formatToggles.find(({ name }) => name === "lineNumbers").choice;
  #formatNumbers = ["lineNumberStart", "lineNumberIncrement", "axisPrecision", "feedPrecision", "spindlePrecision"]
    .map((name) => this.#form.elements.namedItem(name));
  #selected;
  #draft;
  #pendingAction;

  constructor({ dialog, postprocessors }) {
    this.#dialog = dialog;
    this.#library = postprocessors;
    this.#renderJobSelect();
    postprocessors.subscribe(() => {
      this.#renderJobSelect();
      if (dialog.isBrowsing) this.#showTable(this.#selected?.id);
    });
    this.#jobSelect.addEventListener("change", () => {
      try {
        postprocessors.use(this.#jobSelect.value);
      } catch (error) {
        this.#renderJobSelect();
        this.#jobStatus.textContent = error.message;
      }
    });
    this.#addButton.addEventListener("click", () => {
      const source = this.#selected ?? postprocessors.active ?? DEFAULT_POSTPROCESSOR;
      this.#configure({
        ...source,
        id: randomUuid(),
        name: postprocessors.uniqueName(`${source.name} copy`),
      }, true);
    });
    this.#editButton.addEventListener("click", () => this.#selected && this.#configure(this.#selected, false));
    this.#deleteButton.addEventListener("click", () => {
      if (!this.#selected || postprocessors.isBuiltIn(this.#selected.id)) return;
      const { id, name } = this.#selected;
      const message = id === postprocessors.activeId
        ? "The current project will need a replacement postprocessor."
        : `Are you sure you want to delete ${name}?`;
      this.#showAction(`Delete ${name}?`, message, () => this.#remove(id));
    });
    this.#form.addEventListener("input", () => this.#updateEditor());
    this.#form.addEventListener("change", () => this.#updateEditor());
    this.#form.addEventListener("submit", (event) => event.preventDefault());
    this.#saveButton.addEventListener("click", () => this.#save());
    byId("cancel-postprocessor").addEventListener("click", () => this.#cancelEdit());
    byId("back-postprocessor").addEventListener("click", () => this.#cancelEdit());
    byId("confirm-postprocessor-action").addEventListener("click", () => this.#pendingAction?.());
    byId("cancel-postprocessor-action").addEventListener("click", () => {
      if (this.#pendingAction?.back) this.#pendingAction.back();
      else this.#returnToTable(this.#selected?.id);
    });
    dialog.onCancel(this.#configPane, () => this.#cancelEdit());
    dialog.onCancel(this.#actionPane, () => byId("cancel-postprocessor-action").click());
    dialog.onShowTab("library-postprocessors-tab", () => this.#showTable());
  }

  #renderJobSelect() {
    const { active, activeId, profiles } = this.#library;
    this.#jobSelect.replaceChildren(...profiles.map(({ id, name }) => new Option(name, id)));
    if (!active) {
      const missing = new Option("Missing postprocessor", "");
      missing.disabled = true;
      this.#jobSelect.prepend(missing);
    }
    this.#jobSelect.value = active?.id ?? "";
    this.#jobStatus.textContent = active
      ? ""
      : `Postprocessor "${activeId}" is missing. Import its library or select another profile.`;
  }

  #updateSelection(profile) {
    this.#selected = profile;
    this.#editButton.disabled = !profile;
    this.#deleteButton.disabled = !profile || this.#library.isBuiltIn(profile.id);
  }

  #showTable(selectId = this.#selected?.id, message = "") {
    const { profiles } = this.#library;
    this.#updateSelection(profiles.find(({ id }) => id === selectId));
    renderSelectableRows(this.#rowsBody, profiles, {
      group: "postprocessor-selection",
      columns: [
        { render: (profile) => profile.name, primary: true },
        { render: (profile) => profile.controller, className: "library-meta" },
      ],
      label: (profile) => profile.name,
      isSelected: (profile) => profile === this.#selected,
      onSelect: (profile) => this.#updateSelection(profile),
      onOpen: (profile) => this.#configure(profile, false),
    });
    this.#listStatus.textContent = message;
  }

  #returnToTable(selectId, message) {
    this.#draft = undefined;
    this.#pendingAction = undefined;
    this.#dialog.showBrowser();
    this.#showTable(selectId, message);
    (this.#rowsBody.querySelector(":checked") ?? this.#addButton).focus();
  }

  #configure(profile, isNew) {
    this.#draft = { ...profile };
    byId("postprocessor-heading").textContent = isNew ? "New postprocessor" : `Edit ${profile.name}`;
    byId("postprocessor-name").value = profile.name;
    byId("postprocessor-extension").value = profile.extension;
    this.#controller.value = profile.controller;
    this.#xMode.value = profile.xMode;
    this.#units.value = profile.units;
    this.#feedMode.value = profile.feedMode;
    this.#commands.set(profile.dialect);
    this.#form.querySelector(`[name="postprocessor-annotate"][value="${profile.annotateGcode}"]`).checked = true;
    for (const { name, choice } of this.#formatToggles) choice.checked = profile[name];
    for (const input of this.#formatNumbers) input.value = profile[input.name] ?? "";
    byId("postprocessor-preamble").value = profile.preambleGcode;
    this.#endGcode.value = endGcodeForProfile(profile);
    this.#editorStatus.textContent = "";
    this.#dialog.showPane(this.#configPane, "postprocessor-heading");
    this.#tabs.activate("postprocessor-general-tab");
    this.#updateEditor();
    byId("postprocessor-name").focus();
  }

  #annotates() {
    return this.#form.querySelector('[name="postprocessor-annotate"]:checked').value === "true";
  }

  #readDraft() {
    const endGcode = this.#endGcode.value;
    // Keep an untouched legacy ending byte-for-byte, including custom terminators.
    const changedEnd = endGcode !== endGcodeForProfile(this.#draft);
    return readPostprocessor({
      ...this.#draft,
      name: byId("postprocessor-name").value,
      extension: byId("postprocessor-extension").value,
      controller: this.#controller.value,
      xMode: this.#xMode.value,
      units: this.#units.value,
      feedMode: this.#feedMode.value,
      dialect: { ...this.#draft.dialect, ...this.#commands.get() },
      annotateGcode: this.#annotates(),
      preambleGcode: byId("postprocessor-preamble").value,
      ...(changedEnd ? { endGcode } : {}),
      ...Object.fromEntries(this.#formatToggles.map(({ name, choice }) => [name, choice.checked])),
      ...Object.fromEntries(this.#formatNumbers.map((input) => [
        input.name, !input.required && !input.validity.badInput && input.value === "" ? null : input.valueAsNumber,
      ])),
    });
  }

  // Grey out settings that have no effect, and the output modes the commands don't support.
  #updateDependents() {
    const field = (name) => this.#form.elements.namedItem(name);
    const commands = this.#commands.get();
    const annotates = this.#annotates();
    const numbers = this.#lineNumbersChoice.checked;
    this.#operationLabelsChoice.element.disabled = !annotates;
    field("rpmComment").disabled = !annotates;
    this.#form.querySelector('[data-command-map="annotations"]').disabled = !annotates;
    for (const name of ["surfaceSpeedUnits", "cssCancel"]) field(name).disabled = commands.css === null;
    for (const name of ["lineNumberStart", "lineNumberIncrement", "lineNumber", "lineNumberLimit"]) {
      field(name).disabled = !numbers;
    }
    for (const [select, codes] of [
      [this.#units, { mm: "metricCode", inch: "inchCode" }],
      [this.#feedMode, { "per-revolution": "feedPerRevCode", "per-minute": "feedPerMinuteCode" }],
      [this.#xMode, { diameter: "diameterCode", radius: "radiusCode" }],
    ]) {
      for (const option of select.options) option.disabled = commands[codes[option.value]] === null;
    }
  }

  #updateEditor() {
    this.#updateDependents();
    try {
      const profile = this.#readDraft();
      const conflict = postprocessorConflict(profile);
      this.#saveButton.disabled = Boolean(conflict);
      this.#editorStatus.textContent = conflict || (hasProgramEnd(profile)
        ? ""
        : "No recognised program end in End G-code. Check what your controller expects.");
    } catch (error) {
      this.#saveButton.disabled = true;
      this.#editorStatus.textContent = error.message;
    }
  }

  #save() {
    try {
      const profile = this.#readDraft();
      this.#library.save(profile);
      this.#returnToTable(profile.id);
    } catch (error) {
      this.#editorStatus.textContent = error.message;
    }
  }

  #showAction(title, message, action) {
    this.#pendingAction = action;
    byId("postprocessor-action-title").textContent = title;
    byId("postprocessor-action-message").textContent = message;
    this.#dialog.showPane(this.#actionPane, "postprocessor-action-title");
    this.#dialog.describeBy("postprocessor-action-message");
    byId("cancel-postprocessor-action").focus();
  }

  #remove(id) {
    try {
      this.#library.delete(id);
      this.#returnToTable();
    } catch (error) {
      this.#returnToTable(id, `Could not save postprocessors: ${error.message}`);
    }
  }

  #cancelEdit() {
    let dirty;
    try {
      dirty = JSON.stringify(this.#readDraft()) !== JSON.stringify(this.#draft);
    } catch {
      dirty = true;
    }
    const restore = { ...this.#draft };
    if (!dirty) return this.#returnToTable(this.#selected?.id);
    const discard = () => this.#returnToTable(this.#selected?.id);
    this.#showAction("Discard changes?", "Unsaved changes will be lost.", discard);
    this.#pendingAction.back = () => {
      this.#dialog.showPane(this.#configPane, "postprocessor-heading");
      this.#draft = restore;
      byId("postprocessor-name").focus();
    };
  }
}
