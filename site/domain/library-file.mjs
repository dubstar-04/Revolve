export const LIBRARY_FILE_FORMAT = "revolve-libraries";

export function createLibraryFile({ materials, tools, postprocessors }) {
  return { format: LIBRARY_FILE_FORMAT, version: 1, materials, tools, postprocessors };
}

// Also accepts the older single-library exports, which were plain lists.
export function readLibraryFile(data) {
  if (Array.isArray(data)) {
    if (data.every((item) => item && typeof item === "object" && "kind" in item)) return { tools: data };
    if (data.every((item) => item && typeof item === "object" && "controller" in item)) return { postprocessors: data };
    throw new Error("Unrecognised library list.");
  }
  if (data?.format !== LIBRARY_FILE_FORMAT) throw new Error("Not a Revolve library file.");
  if (data.version !== 1) throw new Error(`Unsupported library file version ${data.version}.`);
  return { materials: data.materials, tools: data.tools, postprocessors: data.postprocessors };
}
