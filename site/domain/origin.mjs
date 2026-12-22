export const ORIGIN_REFERENCE_LABELS = Object.freeze({
  part: "part front face",
  stock: "stock front face",
  chuck: "chuck face",
});

export function resolveOriginZ(reference, offset, partFrontZ, stockLength) {
  const referenceZ = reference === "part" ? partFrontZ
    : reference === "chuck" ? -stockLength
      : reference === "stock" ? 0 : NaN;
  return referenceZ + offset;
}
