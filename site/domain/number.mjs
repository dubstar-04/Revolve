export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const clean = (value) => Number(value.toFixed(12));
