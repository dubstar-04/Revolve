import { MATERIALS } from "./material.mjs";
import { NOSE_RADII } from "./tool-types.mjs";

// Cutting speed (m/min) at 100% machinability, and the most each tool type should run at.
const SPEED = {
  insert: { reference: 260, maximum: 300 },
  groove: { reference: 180, maximum: 210 },
  drill: { reference: 35, maximum: 80 },
};
// Feed (mm/rev) per mm of insert nose radius, grooving insert width or drill diameter.
const FEED_PER_MM = { insert: 0.6, groove: 0.03, drill: 0.022 };
const GROUP_FEED = { steel: 0.8, stainless: 0.65, castIron: 0.9, nonFerrous: 1, hardened: 0.5, plastic: 1 };
// Light to heavy load spreads speed by ±35% and feed by ±50% around the medium value.
const SPEED_SPREAD = 0.35;
const FEED_SPREAD = 0.5;

const feedPerRev = (value) => Math.max(0.01, Math.round(value * 100) / 100);

// The tool dimension that sets the feed, or an explanation when it is missing.
function feedSize(tool) {
  if (tool.kind === "insert") {
    const radius = NOSE_RADII.find(([code]) => code === tool.code?.slice(8, 10))?.[1];
    if (radius === undefined) return { reason: "Enter a valid insert code to calculate feeds and speeds." };
    // Sharp and very large nose radii would give unusable feeds.
    return { size: Math.min(Math.max(radius, 0.2), 0.8) };
  }
  const [field, label] = tool.kind === "groove" ? ["width", "an insert width"] : ["diameter", "a drill diameter"];
  return tool[field] >= 0.1 ? { size: tool[field] } : { reason: `Enter ${label} to calculate feeds and speeds.` };
}

// Returns cutting settings for a load from 0 (light) to 1 (heavy), or an explanation when none can be calculated.
export function calculateCutting(tool, material, load) {
  if (tool.kind === "thread") return { reason: "Threading speed depends on the thread diameter. Set the RPM by hand." };
  const data = MATERIALS.find(({ name }) => name === material);
  if (!data) return { reason: "Choose a material to calculate feeds and speeds." };
  const { size, reason } = feedSize(tool);
  if (reason) return { reason };
  const { reference, maximum } = SPEED[tool.kind];
  const spread = 2 * load - 1;
  const speed = Math.min(reference * data.machinability / 100, maximum) * (1 + SPEED_SPREAD * spread);
  const feed = feedPerRev(FEED_PER_MM[tool.kind] * size * GROUP_FEED[data.group] * (1 + FEED_SPREAD * spread));
  if (tool.kind !== "drill") return { settings: { feed, surfaceSpeed: Math.round(speed) } };
  const rpm = (1000 * speed) / (Math.PI * tool.diameter);
  return { settings: { feed, spindleSpeed: Math.max(10, Math.round(rpm / 10) * 10) } };
}
