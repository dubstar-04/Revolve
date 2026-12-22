import presets from "../data/postprocessor-presets.json" with { type: "json" };

export const POST_FORMAT_DEFAULTS = Object.freeze({
  operationLabels: true,
  blankLines: false,
  lineNumbers: false,
  lineNumberStart: 100,
  lineNumberIncrement: 10,
  axisPrecision: null,
  feedPrecision: null,
  spindlePrecision: null,
});

export const POSTPROCESSOR_LIBRARY_KEY = "revolve-postprocessors";

const PROFILE_ID = /^[a-zA-Z0-9-]{1,80}$/;
const PROFILE_NAME_LIMIT = 60;
function readCommandBlock(label, value) {
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  return value.replace(/\r\n?/g, "\n").trim();
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function endsProgram(block, comment, aliases) {
  if (!aliases.length) return false;
  const [before, after] = comment.match(/^(.*?)\{text\}(.*)$/)?.slice(1) ?? [comment, ""];
  const customComment = before && new RegExp(
    escapeRegex(before) + (after ? `.*?${escapeRegex(after)}` : ".*"), "g",
  );
  const last = block.split("\n").map((line) => (customComment ? line.replace(customComment, "") : line)
    .replace(/\([^()]*\)|;.*|<[^<>]*>|\s+/g, "").toUpperCase()).filter(Boolean).at(-1) ?? "";
  const words = aliases.map((code) => `${code[0]}\\+?0*${code.slice(1).replace(/^0+(?=\d)/, "")}(?:\\.0+)?`);
  return new RegExp(`^(?:N\\d+)?(?:${words.join("|")})$`).test(last);
}

export function endGcodeForProfile({ endGcode, postambleGcode, dialect }) {
  if (endGcode !== undefined) return endGcode;
  if (endsProgram(postambleGcode, dialect.comment, dialect.endAliases)) return postambleGcode;
  return [postambleGcode, dialect.programEnd].filter(Boolean).join("\n");
}

export function hasProgramEnd(profile) {
  return endsProgram(endGcodeForProfile(profile), profile.dialect.comment,
    [...presets.dialect.endAliases, ...profile.dialect.endAliases]);
}

const TEMPLATE_FIELDS = {
  setup: [["units", "feedMode", "xMode"], ["units", "feedMode", "xMode"]],
  toolChange: [["tool", "tool2", "offset", "offset2"], []],
  rpm: [["rpm"], ["rpm"]],
  rpmComment: [["rpm"], []],
  css: [["maxRpm", "surfaceSpeed"], ["maxRpm", "surfaceSpeed"]],
  rapid: [["x", "z"], ["x", "z"]],
  linear: [["x", "z", "feed"], ["x", "z", "feed"]],
  thread: [["x", "z", "lead"], ["z", "lead"]],
  comment: [["text"], ["text"]],
  lineNumber: [["number", "block"], ["number", "block"]],
};

function readDialect(value, explicitEnd) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Postprocessor commands must be a JSON object.");
  }
  const dialect = {};
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(presets.dialect, key)) throw new Error(`Unknown postprocessor option: ${key}.`);
  }
  for (const key of Object.keys(presets.dialect)) {
    if (explicitEnd && key === "programEnd") continue;
    const option = value[key];
    if (key === "maxToolNumber" || key === "lineNumberLimit") {
      if (!(key === "maxToolNumber" && option === null) && (!Number.isSafeInteger(option) || option < 1)) {
        throw new Error(`${key} must be a positive whole number.`);
      }
      dialect[key] = option;
    } else if (key === "toolOffsets") {
      if (!option || typeof option !== "object" || Array.isArray(option)
          || Object.entries(option).some(([tool, offset]) => !/^[1-9]\d*$/.test(tool) || !Number.isSafeInteger(offset) || offset < 0)) {
        throw new Error("toolOffsets must map tool numbers to non-negative integer offsets.");
      }
      dialect[key] = Object.freeze({ ...option });
    } else if (key === "endAliases") {
      if (!Array.isArray(option) || option.some((code) => typeof code !== "string" || !/^[A-Z]\d+$/i.test(code))) {
        throw new Error("endAliases must list single letter-number words, such as M2.");
      }
      dialect[key] = Object.freeze(option.map((code) => code.toUpperCase()));
    } else if (key === "annotations") {
      if (!option || typeof option !== "object" || Array.isArray(option)
          || Object.values(option).some((text) => typeof text !== "string" || /[\r\n]/.test(text))) {
        throw new Error("annotations must map command lines to single-line text.");
      }
      dialect[key] = Object.freeze({ ...option });
    } else if (key === "surfaceSpeedUnits") {
      if (!["program", "m/min", "ft/min"].includes(option)) throw new Error("Invalid surfaceSpeedUnits.");
      dialect[key] = option;
    } else if (option === null && ["metricCode", "inchCode", "feedPerRevCode", "feedPerMinuteCode",
      "diameterCode", "radiusCode", "css", "thread", "mist", "flood"].includes(key)) {
      dialect[key] = null;
    } else {
      const text = readCommandBlock(key, option);
      const [allowed, required] = TEMPLATE_FIELDS[key] ?? [[], []];
      const tokens = [...text.matchAll(/\{([A-Za-z0-9]+)\}/g)].map(([, token]) => token);
      if (/[{}]/.test(text.replace(/\{[A-Za-z0-9]+\}/g, ""))
          || tokens.some((token) => !allowed.includes(token))
          || required.some((token) => !tokens.includes(token))) {
        throw new Error(`${key} has invalid placeholders. Required: ${required.join(", ") || "none"}. Allowed: ${allowed.join(", ") || "none"}.`);
      }
      if (["comment", "rpmComment", "lineNumber", "rapid", "linear", "thread"].includes(key) && text.includes("\n")) {
        throw new Error(`${key} must be a single line.`);
      }
      if (["comment", "lineNumber"].includes(key) && text === (key === "comment" ? "{text}" : "{number}{block}")) {
        throw new Error(`${key} needs a delimiter.`);
      }
      dialect[key] = text;
    }
  }
  return Object.freeze(dialect);
}

function readFormat(value) {
  const settings = { ...POST_FORMAT_DEFAULTS, ...value };
  const format = {};
  for (const key of ["operationLabels", "blankLines", "lineNumbers"]) {
    if (typeof settings[key] !== "boolean") throw new Error("Postprocessor formatting switches must be on or off.");
    format[key] = settings[key];
  }
  for (const [key, label, min, max] of [
    ["lineNumberStart", "Line number start", 0, Number.MAX_SAFE_INTEGER],
    ["lineNumberIncrement", "Line number increment", 1, Number.MAX_SAFE_INTEGER],
    ["axisPrecision", "Axis precision", 0, 8],
    ["feedPrecision", "Feed precision", 2, 8],
    ["spindlePrecision", "Spindle precision", 0, 8],
  ]) {
    const number = settings[key];
    if (!(number === null && POST_FORMAT_DEFAULTS[key] === null)
        && (!Number.isInteger(number) || number < min || number > max)) {
      throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    }
    format[key] = number;
  }
  return format;
}

export function readPostprocessor(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Postprocessor profile must be an object.");
  }
  if (typeof value.id !== "string" || !PROFILE_ID.test(value.id)) {
    throw new Error("Postprocessor profile ID is invalid.");
  }
  if (typeof value.controller !== "string" || !value.controller.trim() || value.controller.trim().length > PROFILE_NAME_LIMIT) {
    throw new Error(`Enter a controller label of 1 to ${PROFILE_NAME_LIMIT} characters.`);
  }
  if (typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > PROFILE_NAME_LIMIT) {
    throw new Error(`Enter a profile name of 1 to ${PROFILE_NAME_LIMIT} characters.`);
  }
  if (typeof value.extension !== "string" || !/^[a-zA-Z0-9]{1,8}$/.test(value.extension.trim())) {
    throw new Error("File extension must be 1 to 8 letters or numbers, without a period.");
  }
  if (!["diameter", "radius"].includes(value.xMode)) {
    throw new Error("Choose diameter or radius X coordinates.");
  }
  const { units = "mm", feedMode = "per-revolution" } = value;
  if (!["mm", "inch"].includes(units)) throw new Error("Choose millimetres or inches.");
  if (!["per-revolution", "per-minute"].includes(feedMode)) throw new Error("Choose feed per revolution or per minute.");
  const explicitEnd = value.endGcode !== undefined;
  const preset = value.dialect === undefined && presets.profiles.find(({ controller }) => controller === value.controller);
  const dialect = readDialect(preset ? presetDialect(preset) : value.dialect, explicitEnd);
  if (dialect[value.xMode + "Code"] === null) throw new Error(`${value.name} does not support ${value.xMode} X coordinates.`);
  if (dialect[units === "mm" ? "metricCode" : "inchCode"] === null) throw new Error(`${value.name} does not support ${units} output.`);
  if (dialect[feedMode === "per-minute" ? "feedPerMinuteCode" : "feedPerRevCode"] === null) {
    throw new Error(`${value.name} does not support the selected feed mode.`);
  }
  const { annotateGcode = true } = value;
  if (typeof annotateGcode !== "boolean") {
    throw new Error("G-code annotations must be on or off.");
  }
  const format = readFormat(value);
  if (format.lineNumbers && format.lineNumberStart > dialect.lineNumberLimit) {
    throw new Error("The first line number exceeds the configured limit.");
  }
  return {
    id: value.id,
    controller: value.controller.trim(),
    name: value.name.trim(),
    extension: value.extension.trim().toLowerCase(),
    xMode: value.xMode,
    units,
    feedMode,
    annotateGcode,
    preambleGcode: readCommandBlock("Start G-code", value.preambleGcode),
    ...(explicitEnd
      ? { endGcode: readCommandBlock("End G-code", value.endGcode) }
      : { postambleGcode: readCommandBlock("End G-code", value.postambleGcode) }),
    ...format,
    dialect,
  };
}

// Settings that load and post, but contradict each other. The editor blocks saving them.
export function postprocessorConflict({ dialect, units, lineNumbers, preambleGcode, endGcode, postambleGcode }) {
  if (/\bG20\b/i.test(dialect.metricCode ?? "")) return "The millimetre command contains G20, the inch command.";
  if (/\bG21\b/i.test(dialect.inchCode ?? "")) return "The inch command contains G21, the millimetre command.";
  for (const [key, label] of [["mist", "Mist"], ["flood", "Flood"]]) {
    if (dialect[key] !== null && !dialect[key].trim()) return `${label} coolant is supported but has no command. Enter one or turn support off.`;
  }
  if (lineNumbers) {
    const prefix = escapeRegex(dialect.lineNumber.split("{number}")[0].trim().toUpperCase());
    const manual = new RegExp(`^/?\\s*(?:${prefix ? `${prefix}\\d+|` : ""}O\\d+)`, "i");
    const ending = endGcode ?? postambleGcode ?? "";
    if (`${preambleGcode}\n${ending}`.split("\n").some((line) => manual.test(line.trim()))) {
      return "Start or End G-code has its own line or program numbers. Remove them or turn numbering off.";
    }
  }
  const [wrong, wrongName, rightName] = units === "inch" ? ["G21", "millimetres", "inches"] : ["G20", "inches", "millimetres"];
  if (new RegExp(`\\b${wrong}\\b`, "i").test(`${dialect.setup}\n${preambleGcode}`)) {
    return `Setup or Start G-code selects ${wrongName} (${wrong}) but output is in ${rightName}.`;
  }
  return "";
}

function presetDialect(profile) {
  return {
    ...presets.dialect, ...profile.dialect,
    annotations: { ...presets.dialect.annotations, ...profile.dialect.annotations },
  };
}

export const DEFAULT_POSTPROCESSORS = Object.freeze(presets.profiles.map((profile) => Object.freeze(readPostprocessor({
  xMode: "diameter",
  units: "mm",
  feedMode: "per-revolution",
  preambleGcode: "",
  endGcode: presets.dialect.programEnd,
  ...profile,
  dialect: presetDialect(profile),
}))));
export const [DEFAULT_POSTPROCESSOR, DEFAULT_GRBLHAL_POSTPROCESSOR] = DEFAULT_POSTPROCESSORS;

export function loadPostprocessorLibrary(storage) {
  const stored = storage.getItem(POSTPROCESSOR_LIBRARY_KEY);
  if (stored === null) {
    return DEFAULT_POSTPROCESSORS.map((profile) => ({ ...profile }));
  }
  const state = JSON.parse(stored);
  if (!state || !Array.isArray(state.profiles)) {
    throw new Error("Saved postprocessor profiles are invalid.");
  }
  const profiles = state.profiles.map(readPostprocessor);
  if (new Set(profiles.map(({ id }) => id)).size !== profiles.length) {
    throw new Error("Saved postprocessor profile IDs must be unique.");
  }
  if ([DEFAULT_POSTPROCESSOR, DEFAULT_GRBLHAL_POSTPROCESSOR].some(({ id }) => !profiles.some((profile) => profile.id === id))) {
    throw new Error("Saved postprocessor profiles must include LinuxCNC and grblHAL.");
  }
  for (const profile of DEFAULT_POSTPROCESSORS) {
    if (!profiles.some(({ id }) => id === profile.id)) {
      profiles.push({ ...profile, name: uniquePostprocessorName(profiles, profile.name) });
    }
  }
  return profiles;
}

export function persistPostprocessorLibrary(storage, profiles) {
  storage.setItem(POSTPROCESSOR_LIBRARY_KEY, JSON.stringify({ profiles }));
}

export function uniquePostprocessorName(profiles, base, exceptId) {
  const existing = new Set(profiles
    .filter(({ id }) => id !== exceptId)
    .map(({ name }) => name.toLowerCase()));
  let name = base.slice(0, PROFILE_NAME_LIMIT);
  let suffix = 2;
  while (existing.has(name.toLowerCase())) {
    const ending = ` ${suffix++}`;
    name = `${base.slice(0, PROFILE_NAME_LIMIT - ending.length)}${ending}`;
  }
  return name;
}

export function savePostprocessor(profiles, value) {
  const profile = readPostprocessor(value);
  const duplicate = profiles.find(({ id, name }) =>
    id !== profile.id && name.toLowerCase() === profile.name.toLowerCase());
  if (duplicate) throw new Error(`A profile named "${duplicate.name}" already exists.`);
  const next = [...profiles];
  const index = next.findIndex(({ id }) => id === profile.id);
  if (index === -1) next.push(profile);
  else next[index] = profile;
  return { profiles: next, active: profile };
}

export function deletePostprocessor(profiles, id) {
  if (DEFAULT_POSTPROCESSORS.some((profile) => profile.id === id)) {
    throw new Error("A built-in postprocessor profile cannot be deleted.");
  }
  return profiles.filter((profile) => profile.id !== id);
}

export function mergePostprocessors(profiles, list, createId) {
  if (!Array.isArray(list)) throw new Error("Postprocessor table file must contain a list of profiles.");
  const incoming = list.map(readPostprocessor);
  if (new Set(incoming.map(({ id }) => id)).size !== incoming.length) {
    throw new Error("Imported postprocessor profile IDs must be unique.");
  }
  const merged = [...profiles];
  const reserved = new Set([...profiles, ...incoming].map(({ id }) => id));
  for (const profile of incoming) {
    const idInUse = merged.some((saved) => saved.id === profile.id);
    if (idInUse && merged.some((saved) => {
      const suffix = saved.name.match(/ [1-9]\d*$/)?.[0];
      const copyName = suffix && `${profile.name.slice(0, PROFILE_NAME_LIMIT - suffix.length)}${suffix}`;
      const name = saved.name.toLowerCase();
      return (name === profile.name.toLowerCase() || name === copyName?.toLowerCase())
        && JSON.stringify(saved) === JSON.stringify({ ...profile, id: saved.id, name: saved.name });
    })) continue;
    let id = profile.id;
    if (idInUse) {
      do { id = createId(); } while (reserved.has(id));
      reserved.add(id);
    }
    const name = uniquePostprocessorName(merged, profile.name);
    merged.push({ ...profile, id, name });
  }
  return merged;
}
