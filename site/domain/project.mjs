import { STOCK_MATERIALS } from "./material.mjs";
import { COOLANT_MODES, OPERATION_TYPES } from "./operation-types.mjs";
import { ORIGIN_REFERENCE_LABELS } from "./origin.mjs";
import { MAX_SECTIONS } from "./profile.mjs";

export const PROJECT_FORMAT = "revolve-project";
const PROJECT_VERSION = 6;
export const DEFAULT_JOB_DETAILS = Object.freeze({
  name: "", maxSpindleSpeed: "", coolantMode: "off", clearance: "3",
});

export function createProject({
  jobDetails, stock, originMode, originOffset, part, operations, postprocessorId, activeOperation, branches, selected,
}) {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    jobDetails,
    stock,
    originMode,
    originOffset,
    part,
    operations,
    postprocessorId,
    activeOperation,
    branches,
    selected,
  };
}

function projectRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function projectNumber(value, label) {
  if (value === null) return NaN;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number or null.`);
  }
  return value;
}

export function readProject(value) {
  const project = projectRecord(value, "Project");
  if (project.format !== PROJECT_FORMAT || project.version !== PROJECT_VERSION) {
    throw new Error("Unsupported project file format or version.");
  }
  const jobDetails = projectRecord(project.jobDetails, "Job details");
  if (typeof jobDetails.name !== "string") {
    throw new Error("Job name must be text.");
  }
  if (typeof jobDetails.maxSpindleSpeed !== "string" || typeof jobDetails.clearance !== "string") {
    throw new Error("Job spindle speed and clearance must be saved as text values.");
  }
  if (!COOLANT_MODES.some(([mode]) => mode === jobDetails.coolantMode)) {
    throw new Error("Job coolant mode must be Off, Mist, or Flood.");
  }
  const stockData = projectRecord(project.stock, "Stock");
  const part = projectRecord(project.part, "Part");
  const { originMode, originOffset } = project;
  if (typeof stockData.diameter !== "string" || typeof stockData.length !== "string") {
    throw new Error("Stock dimensions must be saved as text values.");
  }
  if (typeof stockData.material !== "string") throw new Error("Stock material is not supported.");
  const missingMaterial = STOCK_MATERIALS.includes(stockData.material) ? undefined : stockData.material;
  const stockMaterial = missingMaterial === undefined ? stockData.material : STOCK_MATERIALS[0] ?? "";
  if (!Object.hasOwn(ORIGIN_REFERENCE_LABELS, originMode)) {
    throw new Error("Z0 reference must be Part front, Stock front, or Chuck face.");
  }
  if (typeof originOffset !== "string") {
    throw new Error("Z0 offset must be saved as a text value.");
  }
  if (!Number.isFinite(part.frontZ) || part.frontZ > 0) {
    throw new Error("Part front must be a finite Z position at or behind the stock front.");
  }
  if (!Array.isArray(part.sections) || !part.sections.length || part.sections.length > MAX_SECTIONS) {
    throw new Error(`Part must contain between 1 and ${MAX_SECTIONS} sections.`);
  }
  const loadedSections = part.sections.map((value, index) => {
    const section = projectRecord(value, `Section ${index + 1}`);
    for (const field of ["length", "start", "end"]) {
      if (typeof section[field] !== "string") throw new Error(`Section ${index + 1} ${field} must be text.`);
    }
    for (const field of ["innerStart", "innerEnd"]) {
      if (section[field] !== undefined && typeof section[field] !== "string") {
        throw new Error(`Section ${index + 1} ${field} must be text.`);
      }
    }
    const corners = {};
    for (const [edge, label] of [
      ["start", "start"], ["end", "end"], ["innerStart", "internal start"], ["innerEnd", "internal end"],
    ]) {
      const field = `${edge}Corner`;
      if (section[field] === undefined) continue;
      const corner = projectRecord(section[field], `Section ${index + 1} ${label} corner`);
      if (!["fillet", "chamfer"].includes(corner.type) || typeof corner.size !== "string") {
        throw new Error(`Section ${index + 1} ${label} corner must have a treatment and text size.`);
      }
      corners[field] = { type: corner.type, size: corner.size };
    }
    return {
      length: section.length,
      start: section.start,
      end: section.end,
      ...(section.innerStart !== undefined ? { innerStart: section.innerStart } : {}),
      ...(section.innerEnd !== undefined ? { innerEnd: section.innerEnd } : {}),
      ...corners,
    };
  });
  if (!Array.isArray(project.operations)) {
    throw new Error("Project operations must be a list.");
  }
  const loadedOperations = project.operations.map((value, index) => {
    const operation = projectRecord(value, `Operation ${index + 1}`);
    if (!Object.hasOwn(OPERATION_TYPES, operation.kind)) throw new Error(`Operation ${index + 1} has an unknown type.`);
    const definition = OPERATION_TYPES[operation.kind];
    const { coolantMode, toolId } = operation;
    if (!COOLANT_MODES.some(([mode]) => mode === coolantMode)) {
      throw new Error(`Operation ${index + 1} coolant mode must be Off, Mist, or Flood.`);
    }
    if (toolId !== null && (typeof toolId !== "string" || !toolId.trim())) {
      throw new Error(`Operation ${index + 1} must reference a tool ID or leave it unassigned.`);
    }
    const loaded = { kind: operation.kind, toolId, coolantMode };
    for (const property of definition.properties) {
      const field = operation[property.key];
      if (property.type === "checkbox" || property.type === "boolean-choice") {
        if (typeof field !== "boolean") throw new Error(`Operation ${index + 1} ${property.key} must be boolean.`);
        loaded[property.key] = field;
      } else if (property.type === "select") {
        const choices = typeof property.choices === "function" ? property.choices(loaded) : property.choices;
        if (choices.length ? !choices.some(([choice]) => choice === field) : field !== "") {
          throw new Error(`Operation ${index + 1} ${property.key} has an invalid value.`);
        }
        loaded[property.key] = field;
      } else {
        loaded[property.key] = projectNumber(field, `Operation ${index + 1} ${property.key}`);
      }
    }
    if (operation.kind === "chamfer" && operation.area === undefined) {
      // Older projects stored a corner index; the user drags the containment back onto a corner.
      loaded.area = { back: 0, front: 0, inner: 0, outer: 0 };
    } else {
      const area = projectRecord(operation.area, `Operation ${index + 1} area`);
      const fields = operation.kind === "drilling" ? ["back", "front"] : ["back", "front", "inner", "outer"];
      loaded.area = Object.fromEntries(fields.map((field) => [
        field, projectNumber(area[field], `Operation ${index + 1} area ${field}`),
      ]));
    }
    return loaded;
  });
  const active = project.activeOperation;
  if (loadedOperations.length
      ? !Number.isInteger(active) || active < 0 || active >= loadedOperations.length
      : active !== null) {
    throw new Error("Active operation is out of range.");
  }
  const branchData = projectRecord(project.branches, "Branches");
  const branches = {};
  for (const name of ["job", "part", "operations"]) {
    if (typeof branchData[name] !== "boolean") {
      throw new Error(`The ${name} branch state must be boolean.`);
    }
    branches[name] = branchData[name];
  }
  const { postprocessorId } = project;
  if (typeof postprocessorId !== "string" || !postprocessorId.trim()) {
    throw new Error("Project must reference a postprocessor ID.");
  }
  const { node, index } = projectRecord(project.selected, "Selection");
  const selectionSizes = { section: loadedSections.length, operation: loadedOperations.length };
  const indexed = Object.hasOwn(selectionSizes, node);
  if (indexed && (!Number.isInteger(index) || index < 0 || index >= selectionSizes[node])) {
    throw new Error("Selected tree item is out of range.");
  }
  if (!indexed && !["none", "part", "job-properties", "stock", "origin"].includes(node)) {
    throw new Error("Selected tree item is invalid.");
  }
  return {
    jobDetails: {
      name: jobDetails.name,
      maxSpindleSpeed: jobDetails.maxSpindleSpeed,
      coolantMode: jobDetails.coolantMode,
      clearance: jobDetails.clearance,
    },
    stock: { diameter: stockData.diameter, length: stockData.length, material: stockMaterial },
    originMode,
    originOffset,
    part: { frontZ: part.frontZ, sections: loadedSections },
    operations: loadedOperations,
    postprocessorId,
    activeOperation: active,
    branches,
    selected: indexed ? { node, index } : { node },
    ...(missingMaterial ? { missingMaterial } : {}),
  };
}
