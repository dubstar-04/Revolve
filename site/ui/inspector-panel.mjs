import { chamferArea, chamferAreaEdges } from "../domain/machining-area.mjs";
import { COOLANT_MODES, DIMENSION_STEP_MM, OPERATION_TYPES, propertyVisible, standardThread } from "../domain/operation-types.mjs";
import { operationArea } from "../domain/operation.mjs";
import { sectionTaperAngle } from "../domain/section.mjs";
import { Tabs } from "./tabs.mjs";

const byId = (id) => document.getElementById(id);

function bindDimensionStep(input) {
  const minimum = input.min === "" ? undefined : Number(input.min);
  input.step = DIMENSION_STEP_MM;

  function alignStep() {
    if (minimum === undefined) {
      input.defaultValue = input.value;
      return;
    }

    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || value <= minimum) {
      input.min = minimum;
      return;
    }

    // Native controls use min as the step base. Keep the lowest reachable step at or above the real minimum.
    const steps = Math.floor((value - minimum + 1e-10) / DIMENSION_STEP_MM);
    input.min = Math.max(minimum, Number((value - steps * DIMENSION_STEP_MM).toFixed(10)));
  }

  input.addEventListener("input", alignStep);
  alignStep();
  return alignStep;
}

function renderProperty(property, operation) {
  if (property.type === "boolean-choice") {
    const fieldset = document.createElement("fieldset");
    fieldset.className = "boolean-choice";
    const legend = document.createElement("legend");
    legend.textContent = property.label;
    const choices = document.createElement("div");
    choices.className = "boolean-choice-options";
    for (const [value, text] of [[false, "Off"], [true, "On"]]) {
      const choiceLabel = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `operation-${property.key}`;
      input.value = String(value);
      input.dataset.operationField = property.key;
      input.checked = operation[property.key] === value;
      choiceLabel.append(input, document.createTextNode(text));
      choices.append(choiceLabel);
    }
    fieldset.append(legend, choices);
    return fieldset;
  }
  const labelElement = document.createElement("label");
  labelElement.append(document.createTextNode(`${property.label} `));
  const input = property.type === "select" ? document.createElement("select") : document.createElement("input");
  input.dataset.operationField = property.key;
  if (property.type === "select") {
    const choices = typeof property.choices === "function" ? property.choices(operation) : property.choices;
    input.replaceChildren(...choices.map(([value, name]) => new Option(name, value)));
    input.value = operation[property.key];
  } else if (property.type === "checkbox") {
    input.type = "checkbox";
    input.checked = operation[property.key];
  } else {
    input.type = "number";
    input.step = property.step ?? "any";
    input.min = String(property.min);
    input.required = true;
    input.value = Number.isFinite(operation[property.key]) ? operation[property.key] : "";
    if (property.step === DIMENSION_STEP_MM) bindDimensionStep(input);
  }
  labelElement.append(input);
  return labelElement;
}

// Shows the selected section's dimensions or the selected operation's properties and containment area.
export class InspectorPanel {
  #getSections;
  #getTool;
  #getProfile;
  #areaError;
  #fields = [...byId("section-editor").querySelectorAll("input")];
  #taperAngle = byId("section-taper-angle");
  #operationTool = byId("operation-tool");
  #operationKind = byId("operation-kind");
  #operationCoolant = byId("operation-coolant");
  #operationProperties = byId("operation-properties");
  #tabs;
  #containmentPanel = byId("containment-tabpanel");
  #areaInputs = [...byId("containment-area").querySelectorAll("input")]
    .map((input) => ({ input, alignStep: bindDimensionStep(input) }));
  #diameterLimits = byId("containment-diameters");

  constructor({ getSections, getTool, getProfile, areaError, onOperationTabChange }) {
    this.#getSections = getSections;
    this.#getTool = getTool;
    this.#getProfile = getProfile;
    this.#areaError = areaError;
    this.#tabs = new Tabs(byId("operation-tabs"), onOperationTabChange);
    this.#operationKind.replaceChildren(
      ...Object.entries(OPERATION_TYPES).map(([kind, { label }]) => new Option(label, kind)),
    );
    this.#operationCoolant.replaceChildren(...COOLANT_MODES.map(([value, name]) => new Option(name, value)));
  }

  activateOperationTab(name, focus) {
    this.#tabs.activate(`${name}-tab`, focus);
  }

  get isContainmentActive() {
    return !this.#containmentPanel.hidden;
  }

  showDimensions(index) {
    const sections = this.#getSections();
    for (const input of this.#fields) {
      input.value = sections[index][input.dataset.field] ?? "";
    }
    this.updateTaperAngle(index);
  }

  updateTaperAngle(index) {
    const { length, start, end } = this.#getSections()[index];
    const endDiameter = end.trim() ? Number(end) : Number(start);
    const angle = sectionTaperAngle(Number(length), Number(start), endDiameter);
    this.#taperAngle.hidden = angle === undefined;
    this.#taperAngle.value = angle === undefined
      ? "" : `Taper angle to centreline: ${angle.toFixed(2)}°`;
  }

  showArea(operation) {
    const profile = this.#getProfile();
    const derived = operation.kind === "chamfer";
    const fixedWidth = operation.kind === "parting";
    const fixedDiameters = standardThread(operation);
    const error = profile ? this.#areaError(operation) : "Set valid part and stock dimensions first.";
    const area = derived ? chamferArea(operation) : operationArea(operation, this.#getTool(operation.toolId));
    const editable = derived ? chamferAreaEdges(operation.chamferSide) : undefined;
    byId("containment-drag-hint").hidden = derived || fixedWidth;
    byId("chamfer-containment-hint").hidden = !derived;
    byId("partoff-containment-hint").hidden = !fixedWidth;
    this.#diameterLimits.hidden = operation.kind === "drilling";
    for (const { input, alignStep } of this.#areaInputs) {
      const field = input.dataset.areaField;
      const value = area?.[field];
      input.value = Number.isFinite(value) && profile
        ? Number((field === "back" || field === "front" ? value - profile.originZ : value * 2).toFixed(10))
        : "";
      alignStep();
      input.disabled = !profile || !area;
      input.readOnly = (derived && !editable.includes(field)) || (fixedWidth && field === "back")
        || (fixedDiameters && (field === "inner" || field === "outer"));
    }
    byId("containment-status").textContent = error;
  }

  showOperation(operation) {
    const { toolKinds } = OPERATION_TYPES[operation.kind];
    this.#operationKind.value = operation.kind;
    const tool = this.#getTool(operation.toolId);
    this.#operationTool.textContent = tool
      ? `T${tool.number} — ${tool.name}` : operation.toolId ? "Missing tool" : "No tool assigned";
    byId("operation-tool-status").textContent = !tool && operation.toolId
      ? `Tool "${operation.toolId}" is missing. Import its library or select another tool.`
      : toolKinds.includes(tool?.kind) ? "" : "Select a compatible tool.";
    this.#operationCoolant.value = operation.coolantMode;
    byId("operation-status").textContent = "";
    this.showArea(operation);
    this.#operationProperties.replaceChildren(...OPERATION_TYPES[operation.kind].properties
      .filter((property) => propertyVisible(property, operation))
      .map((property) => renderProperty(property, operation)));
  }
}
