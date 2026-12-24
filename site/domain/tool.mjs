import { randomUuid } from "../core/random-uuid.mjs";
import {
  DEFAULT_TOOLS, FIXED_RPM_TOOLS, GROOVE_NOSE_POSITIONS, INSERT_COMPENSATIONS, INSERT_SIZES, NOSE_RADII, TOOL_TYPES,
} from "./tool-types.mjs";

export const TOOL_LIBRARY_KEY = "revolve-tool-library";

const DEFAULT_TOOL_LIBRARY = [
  { ...DEFAULT_TOOLS.insert, shape: "C", edgeLength: 4.76, noseRadius: 0.2, rotation: 45, number: 1, name: "External Turning" },
  { ...DEFAULT_TOOLS.insert, shape: "C", edgeLength: 4.76, noseRadius: 0.2, rotation: 135, number: 2, name: "Internal Turning" },
  { ...DEFAULT_TOOLS.groove, nosePosition: "right", width: 2, number: 3, name: "Grooving/Parting" },
  { ...DEFAULT_TOOLS.thread, width: 2, number: 4, name: "External Threading" },
  { ...DEFAULT_TOOLS.drill, diameter: 5, number: 5, name: "5mm Drill" },
];

function sameFields(a, b) {
  return Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([key, value]) => Object.is(value, b[key]));
}

function sameTool({ id: _a, materialSettings: a = {}, ...incoming }, { id: _b, materialSettings: b = {}, ...saved }) {
  return sameFields(incoming, saved) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every((material) => sameFields(a[material], b[material] ?? {}));
}

function nextToolNumber(tools) {
  const used = new Set(tools.map(({ number }) => number));
  let number = 1;
  while (used.has(number)) number++;
  return number;
}

export function createTool(kind, tools) {
  return { ...DEFAULT_TOOLS[kind], id: randomUuid(), number: nextToolNumber(tools), name: TOOL_TYPES[kind] };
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

// Values typed for one material; any that are left out are calculated.
function readTypedSettings(value, label) {
  if (Object.hasOwn(value, "spindleSpeed") && Object.hasOwn(value, "surfaceSpeed")) {
    throw new Error(`${label} must specify either spindle speed or surface speed, not both.`);
  }
  return Object.fromEntries(["feed", "spindleSpeed", "surfaceSpeed"].filter((field) => Object.hasOwn(value, field))
    .map((field) => [field, projectNumber(value[field], `${label} ${field}`)]));
}

function readCuttingSettings(value, label) {
  const speed = Object.hasOwn(value, "surfaceSpeed") ? "surfaceSpeed" : "spindleSpeed";
  if (speed === "surfaceSpeed" && Object.hasOwn(value, "spindleSpeed")) {
    throw new Error(`${label} must specify either spindle speed or surface speed, not both.`);
  }
  return {
    feed: projectNumber(value.feed, `${label} feed`),
    [speed]: projectNumber(value[speed], `${label} ${speed === "surfaceSpeed" ? "surface speed" : "spindle speed"}`),
  };
}

const CUTTING_LIMITS = [
  ["feed", 0.01, "Feed (mm/rev)"], ["surfaceSpeed", 0.1, "Surface speed (m/min)"], ["spindleSpeed", 1, "Spindle speed (RPM)"],
];

// Checks the values present in `settings`.
function validateCuttingSettings(settings, kind, prefix = "") {
  if (Object.hasOwn(settings, "surfaceSpeed") && FIXED_RPM_TOOLS.includes(kind)) {
    throw new Error(`${prefix}${TOOL_TYPES[kind]} tools require fixed RPM.`);
  }
  for (const [field, minimum, label] of CUTTING_LIMITS) {
    const value = settings[field];
    if (Object.hasOwn(settings, field) && !(value >= minimum)) {
      throw new Error(`${prefix}${label} must be at least ${minimum}.`);
    }
  }
}

export function readTool(value, label) {
  const tool = projectRecord(value, label);
  if (!Object.hasOwn(DEFAULT_TOOLS, tool.kind)) throw new Error(`${label} has an unknown type.`);
  const { id, number, name, nosePosition, compensation } = tool;
  if (id !== undefined && (typeof id !== "string" || !id.trim())) throw new Error(`${label} has an invalid ID.`);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${label} needs a positive whole tool number.`);
  if (typeof name !== "string" || !name.trim() || name.length > 60) {
    throw new Error(`${label} needs a name of 1 to 60 characters.`);
  }
  if (tool.kind === "groove" && (typeof nosePosition !== "string" || !Object.hasOwn(GROOVE_NOSE_POSITIONS, nosePosition))) {
    throw new Error(`${label} nose position must be Left, Neutral, or Right.`);
  }
  const fields = { insert: ["edgeLength", "noseRadius", "rotation"], groove: ["width", "reach"], drill: ["diameter", "length", "pointAngle"],
    thread: ["profileAngle", "width", "tipRadius"] }[tool.kind];
  if (tool.kind === "insert" && typeof tool.shape !== "string") throw new Error(`${label} shape must be text.`);
  if (tool.kind === "insert" && (typeof compensation !== "string" || !Object.hasOwn(INSERT_COMPENSATIONS, compensation))) {
    throw new Error(`${label} compensation must be Tip Tangent, Tip, Tip centre, or Insert centre.`);
  }
  const thread = tool.kind === "thread";
  const settings = thread ? readCuttingSettings(tool, label) : {};
  if (Object.hasOwn(settings, "surfaceSpeed")) validateCuttingSettings(settings, tool.kind, `${label}: `);
  const materialSettings = thread || tool.materialSettings === undefined ? [] : Object.entries(
    projectRecord(tool.materialSettings, `${label} material settings`),
  ).flatMap(([material, value]) => {
    const typed = readTypedSettings(projectRecord(value, material), `${label} for ${material}`);
    validateCuttingSettings(typed, tool.kind, `${material}: `);
    return Object.keys(typed).length ? [[material, typed]] : [];
  });
  return {
    ...(id === undefined ? {} : { id }),
    kind: tool.kind,
    number,
    name: name.trim(),
    ...(tool.kind === "insert" ? { shape: tool.shape, compensation } : {}),
    ...(tool.kind === "groove" ? { nosePosition } : {}),
    ...Object.fromEntries(fields.map((field) => [
      field, projectNumber(tool[field], `${label} ${field}`),
    ])),
    ...(thread ? settings : { load: tool.load === undefined ? 50 : projectNumber(tool.load, `${label} machine load`) }),
    ...(materialSettings.length ? { materialSettings: Object.fromEntries(materialSettings) } : {}),
  };
}

export function validateTool(tool) {
  if (tool.kind === "thread") {
    validateCuttingSettings({ feed: tool.feed, spindleSpeed: tool.spindleSpeed }, tool.kind);
  } else if (!Number.isInteger(tool.load) || tool.load < 0 || tool.load > 100) {
    throw new Error("Machine load must be a whole number from 0 to 100.");
  }
  for (const [material, settings] of Object.entries(tool.materialSettings ?? {})) {
    validateCuttingSettings(settings, tool.kind, `${material}: `);
  }
  for (const [field, minimum] of Object.entries({
    ...(tool.kind === "groove" ? { width: 0.1, reach: 0.1 } : {}),
    ...(tool.kind === "drill" ? { diameter: 0.1, length: 0.1 } : {}),
    ...(tool.kind === "thread" ? { width: 0.1, tipRadius: 0 } : {}),
  })) {
    if (!Number.isFinite(tool[field]) || tool[field] < minimum) {
      const label = { width: "Insert width", reach: "Insert reach",
        diameter: "Drill diameter", length: "Usable drill length", tipRadius: "Tip radius" }[field];
      throw new Error(`${label} must be at least ${minimum}.`);
    }
  }
  if (tool.kind === "insert") {
    if (!Object.hasOwn(INSERT_SIZES, tool.shape)
        || !INSERT_SIZES[tool.shape].some(([, size]) => size === tool.edgeLength)) {
      throw new Error("Choose a supported insert shape and size.");
    }
    if (!NOSE_RADII.some(([, radius]) => radius === tool.noseRadius)) throw new Error("Choose a supported nose radius.");
    if (!(tool.rotation >= 0 && tool.rotation <= 360)) throw new Error("Rotation must be between 0 and 360°.");
  } else if (tool.kind === "drill" && (!(tool.pointAngle > 0 && tool.pointAngle < 180)
      || tool.diameter / (2 * Math.tan(tool.pointAngle * Math.PI / 360)) >= tool.length)) {
    throw new Error("Use a point angle between 0 and 180° and a drill longer than its point.");
  } else if (tool.kind === "thread" && !(tool.profileAngle > 0 && tool.profileAngle < 180)) {
    throw new Error("Profile angle must be between 0 and 180°.");
  }
  return tool;
}

export function persistToolLibrary(storage, tools) {
  storage.setItem(TOOL_LIBRARY_KEY, JSON.stringify(tools));
}

export function loadToolLibrary(storage) {
  const raw = storage.getItem(TOOL_LIBRARY_KEY);
  const tools = raw === null ? readToolTable(
    DEFAULT_TOOL_LIBRARY.map((tool) => ({ ...tool, id: randomUuid() })),
    "Default tool library",
    "Default tool",
  )
    : readToolTable(JSON.parse(raw), "Saved tool library", "Saved tool");
  if (raw !== null && tools.every(({ id }) => id !== undefined)) return tools;
  const identified = tools.map((tool) => tool.id === undefined ? { ...tool, id: randomUuid() } : tool);
  persistToolLibrary(storage, identified);
  return identified;
}

function readToolTable(list, tableLabel, rowLabel) {
  if (!Array.isArray(list)) throw new Error(`${tableLabel} is not a list.`);
  const tools = list.map((value, index) => {
    const label = `${rowLabel} ${index + 1}`;
    const tool = readTool(value, label);
    try {
      return validateTool(tool);
    } catch (error) {
      throw new Error(`${label}: ${error.message}`);
    }
  });
  if (new Set(tools.map(({ number }) => number)).size !== tools.length) throw new Error("Tool numbers must be unique.");
  const ids = tools.flatMap(({ id }) => id === undefined ? [] : [id]);
  if (new Set(ids).size !== ids.length) throw new Error("Tool IDs must be unique.");
  return tools;
}

export function mergeTools(savedTools, list) {
  const incoming = readToolTable(list, "Tool table file", "Imported tool");
  const savedById = new Map(savedTools.map((tool) => [tool.id, tool]));
  const savedByNumber = new Map(savedTools.map((tool) => [tool.number, tool]));
  const occupied = new Set([...savedByNumber.keys(), ...incoming.map(({ number }) => number)]);
  const tools = [...savedTools];
  let next = 1;
  let renumbered = 0;
  for (const tool of incoming) {
    const existing = tool.id === undefined ? undefined : savedById.get(tool.id);
    if (existing) {
      if (sameTool(existing, { ...tool, number: existing.number })) continue;
      throw new Error(`Imported T${tool.number} (${tool.name}) conflicts with library tool T${existing.number} with the same ID.`);
    }
    const saved = savedByNumber.get(tool.number);
    if (tool.id === undefined && saved && sameTool(saved, tool)) continue;
    const identified = { ...tool, id: tool.id ?? randomUuid() };
    if (saved) {
      while (occupied.has(next)) next++;
      tools.push({ ...identified, number: next++ });
      renumbered++;
    } else {
      tools.push(identified);
    }
  }
  return { tools, added: tools.length - savedTools.length, renumbered };
}
