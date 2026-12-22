export function applyJobSetup(operation, tool, jobDetails, material = "") {
  const clearanceText = jobDetails.clearance.trim();
  const clearance = clearanceText === "" ? Number.NaN : Number(clearanceText);
  const minimumClearance = operation.kind === "drilling" ? 0.1 : 0;
  if (!Number.isFinite(clearance) || clearance < minimumClearance) {
    throw new Error(`Job clearance must be at least ${minimumClearance} mm for ${operation.kind}.`);
  }

  const { materialSettings, feed, spindleSpeed, surfaceSpeed, ...geometry } = tool;
  const settings = materialSettings?.[material] ?? { feed, spindleSpeed, surfaceSpeed };
  const maximumText = jobDetails.maxSpindleSpeed.trim();
  const maximum = maximumText === "" ? undefined : Number(maximumText);
  if (maximum !== undefined && (!Number.isSafeInteger(maximum) || maximum < 1)) {
    throw new Error("Maximum spindle speed must be a positive whole number of RPM.");
  }

  return {
    operation: { ...operation, clearance },
    tool: {
      ...geometry, feed: settings.feed,
      ...(settings.surfaceSpeed !== undefined
        ? { surfaceSpeed: settings.surfaceSpeed, maxSpindleSpeed: maximum }
        : { spindleSpeed: maximum === undefined ? settings.spindleSpeed : Math.min(settings.spindleSpeed, maximum) }),
    },
  };
}
