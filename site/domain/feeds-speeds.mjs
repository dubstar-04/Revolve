import { MATERIALS } from "./material.mjs";

// Starting ranges come from the material library (seeded from data/materials.json).
const feedPerRev = (value) => Math.max(0.01, Math.round(value * 100) / 100);

// Returns cutting settings for a load from 0 (light) to 1 (heavy), or an explanation when none can be calculated.
export function calculateCutting(tool, material, load) {
  if (tool.kind === "thread") return { reason: "Threading speed depends on the thread diameter. Set the RPM by hand." };
  const data = MATERIALS.find(({ name }) => name === material)?.[tool.kind];
  if (!data) return { reason: "Choose a material to calculate feeds and speeds." };
  const [speed, feed] = [data.surfaceSpeed, data.feed].map(([light, heavy]) => light + (heavy - light) * load);
  if (tool.kind !== "drill") return { settings: { feed: feedPerRev(feed), surfaceSpeed: Math.round(speed) } };
  if (!(tool.diameter >= 0.1)) return { reason: "Enter a drill diameter to calculate feeds and speeds." };
  const rpm = (1000 * speed) / (Math.PI * tool.diameter);
  return { settings: { feed: feedPerRev(feed * tool.diameter), spindleSpeed: Math.max(10, Math.round(rpm / 10) * 10) } };
}
