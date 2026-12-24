import { MATERIALS } from "./material.mjs";

// Medium load gives a safe starting point; heavy load reaches the middle of typical catalogue ranges.
// Cutting speed (m/min) at 100% machinability, and the most each tool type should run at under heavy load.
const SPEED = {
  insert: { reference: 200, maximum: 300 },
  groove: { reference: 140, maximum: 210 },
  drill: { reference: 30, maximum: 60 },
};
// Feed (mm/rev) per mm of insert nose radius, grooving insert width or drill diameter, for light, medium and heavy load.
const FEED_PER_MM = { insert: [0.25, 0.4, 0.55], groove: [0.012, 0.017, 0.022], drill: [0.008, 0.012, 0.016] };
const GROUP_FEED = { steel: 0.8, stainless: 0.65, castIron: 0.9, nonFerrous: 1, hardened: 0.5, plastic: 1 };
const SPEED_LOAD = [0.75, 1, 1.25];
// Larger feeds leave a poor finish and risk breaking the insert nose.
const MAX_FEED_PER_NOSE_RADIUS = 0.5;

const feedPerRev = (value) => Math.max(0.01, Math.round(value * 100) / 100);
const atLoad = ([light, medium, heavy], load) => (load < 0.5
  ? light + (medium - light) * load * 2
  : medium + (heavy - medium) * (load - 0.5) * 2);

// The tool dimension that sets the feed, or an explanation when it is missing.
function feedSize(tool) {
  if (tool.kind === "insert") {
    // A round insert cuts with its whole edge, so its radius is half its size.
    const radius = tool.shape === "R" ? tool.edgeLength / 2 : tool.noseRadius;
    if (!Number.isFinite(radius)) return { reason: "Choose an insert size and nose radius to calculate feeds and speeds." };
    // Small and very large nose radii would give unusable feeds.
    const size = Math.min(Math.max(radius, 0.2), 0.8);
    // Rounded down so the rounded feed stays within the limit.
    const maximumFeed = Math.floor(MAX_FEED_PER_NOSE_RADIUS * Math.min(radius, size) * 100 + 1e-9) / 100;
    if (maximumFeed < 0.01) return { reason: "This insert is too sharp to calculate a feed. Enter feed and speed." };
    return { size, maximumFeed };
  }
  const [field, label] = tool.kind === "groove" ? ["width", "an insert width"] : ["diameter", "a drill diameter"];
  return tool[field] >= 0.1 ? { size: tool[field] } : { reason: `Enter ${label} to calculate feeds and speeds.` };
}

// The speed field calculated for a tool: drills always run at a fixed RPM.
export const calculatedSpeedField = (kind) => (kind === "drill" ? "spindleSpeed" : "surfaceSpeed");

// Returns cutting settings for a load from 0 (light) to 1 (heavy), or an explanation when none can be calculated.
export function calculateCutting(tool, material, load) {
  if (tool.kind === "thread") return { reason: "Threading speed depends on the thread diameter. Set the RPM by hand." };
  const data = MATERIALS.find(({ name }) => name === material);
  if (!data) return { reason: "Choose a material to calculate feeds and speeds." };
  const { size, maximumFeed = Infinity, reason } = feedSize(tool);
  if (reason) return { reason };
  const { reference, maximum } = SPEED[tool.kind];
  // The cap applies at heavy load so lighter loads still run slower.
  const speed = Math.min(reference * data.machinability / 100, maximum / SPEED_LOAD[2]) * atLoad(SPEED_LOAD, load);
  const feed = Math.min(feedPerRev(atLoad(FEED_PER_MM[tool.kind], load) * size * GROUP_FEED[data.group]), maximumFeed);
  if (tool.kind !== "drill") return { settings: { feed, surfaceSpeed: Math.round(speed) } };
  const rpm = (1000 * speed) / (Math.PI * tool.diameter);
  return { settings: { feed, spindleSpeed: Math.max(10, Math.round(rpm / 10) * 10) } };
}

// The feed and speed a tool runs at for a material. Typed values replace the calculated ones.
export function cuttingSettings(tool, material) {
  if (tool.kind === "thread") return { feed: tool.feed, spindleSpeed: tool.spindleSpeed };
  const typed = tool.materialSettings?.[material] ?? {};
  const { settings: calculated = {}, reason } = calculateCutting(tool, material, tool.load / 100);
  const speed = ["spindleSpeed", "surfaceSpeed"].find((field) => Object.hasOwn(typed, field))
    ?? calculatedSpeedField(tool.kind);
  const settings = { feed: typed.feed ?? calculated.feed, [speed]: typed[speed] ?? calculated[speed] };
  if (!Number.isFinite(settings.feed) || !Number.isFinite(settings[speed])) {
    throw new Error(reason ?? `Enter a spindle speed for ${material}.`);
  }
  return settings;
}
