export const TOOL_TYPES = {
  insert: "Turning insert",
  groove: "Grooving / parting",
  drill: "Drill",
  thread: "Threading",
};

// Tools that cannot use constant surface speed.
export const FIXED_RPM_TOOLS = ["drill", "thread"];

export const GROOVE_NOSE_POSITIONS = { left: "Left", neutral: "Neutral", right: "Right" };

export const INSERT_COMPENSATIONS = {
  tipTangent: "Tip Tangent",
  tip: "Tip",
  tipCentre: "Tip centre",
  insertCentre: "Insert centre",
};

export const DEFAULT_TOOLS = {
  insert: { kind: "insert", code: "DCMT070204R", rotation: 0, compensation: "tipTangent", load: 50 },
  groove: { kind: "groove", width: 2, reach: 12, nosePosition: "left", load: 50 },
  drill: { kind: "drill", diameter: 5, length: 50, pointAngle: 118, load: 50 },
  thread: { kind: "thread", profileAngle: 60, width: 8, tipRadius: 0.05, feed: 0.1, spindleSpeed: 500 },
};

// Cutting dimensions match the pinned LibLathe tool catalog.
const commonInsertSizes = [
  ["03", 3.97], ["04", 4.76], ["05", 5.56], ["06", 6.35], ["08", 7.94], ["09", 9.525],
  ["12", 12.7], ["16", 15.875], ["19", 19.05], ["22", 22.225], ["25", 25.4],
];
const triangleSizes = [
  ["08", 4.76], ["09", 5.56], ["11", 6.35], ["13", 7.94], ["16", 9.525], ["22", 12.7],
];
export const INSERT_SIZES = {
  C: commonInsertSizes,
  D: [["04", 3.97], ["05", 4.76], ["06", 5.56], ["07", 6.35], ["09", 7.94],
    ["11", 9.525], ["15", 12.7], ["19", 15.875], ["23", 19.05]],
  R: [["06", 6], ["08", 8], ["09", 9.525], ["10", 10], ["12", 12], ["16", 16], ["20", 20], ["25", 25]],
  S: commonInsertSizes,
  T: [...triangleSizes, ["27", 15.875], ["33", 19.05], ["38", 22.225], ["44", 25.4]],
  V: triangleSizes,
};

export const NOSE_RADII = [
  ["00", 0], ["V3", 0.03], ["V5", 0.05],
  ..."01 02 04 08 12 16 20 24 28 32".split(" ").map((code) => [code, Number(code) / 10]),
];

// The nose radius (mm) set by an ISO insert code, or undefined when the code does not give one.
export const insertNoseRadius = (code) => {
  const radius = code?.trim().toUpperCase().slice(8, 10);
  return NOSE_RADII.find(([value]) => value === radius)?.[1];
};
