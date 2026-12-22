import { readLibLatheWheel } from "../services/liblathe-wheel.mjs";

const runtime = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/";
const packageRoot = "/engine";
const turningModules = [
  "__init__.py",
  "units.py",
  "tools.py",
  "planning.py",
  "post.py",
  "stock.py",
  "sequence.py",
];
let engine;

async function loadEngine() {
  const { wheel } = await readLibLatheWheel();
  const { loadPyodide } = await import(`${runtime}pyodide.mjs`);
  const python = await loadPyodide({ indexURL: runtime });
  await python.loadPackage("micropip");
  const micropip = python.pyimport("micropip");
  try {
    await micropip.install(new URL(`../${wheel}`, import.meta.url).href);
  } finally {
    micropip.destroy();
  }
  const sources = await Promise.all(turningModules.map(async (name) => {
    const code = await fetch(new URL(`./turning/${name}`, import.meta.url));
    if (!code.ok) throw new Error(`Could not load the turning adapter (${code.status}).`);
    return [name, await code.text()];
  }));
  python.FS.mkdirTree(`${packageRoot}/turning`);
  for (const [name, source] of sources) {
    python.FS.writeFile(`${packageRoot}/turning/${name}`, source);
  }
  python.runPython(`import sys\nsys.path.insert(0, ${JSON.stringify(packageRoot)})\nfrom turning import turning_preview`);
  return python.runPython("(lambda cache: lambda payload, progress: turning_preview(payload, progress, cache))({})");
}

self.onmessage = async ({ data }) => {
  const { outlineId, requestId } = data;
  try {
    engine ??= loadEngine().catch((error) => {
      engine = undefined;
      throw error;
    });
    const preview = await engine;
    const onProgress = requestId === undefined ? undefined : (progress) => {
      self.postMessage({ requestId, progress: JSON.parse(progress) });
    };
    self.postMessage({ outlineId, requestId, result: JSON.parse(preview(JSON.stringify(data), onProgress)) });
  } catch (error) {
    console.error(error);
    const details = typeof error?.message === "string" ? error.message : String(error);
    const lastLine = details.split("\n").filter((line) => line.trim()).at(-1) ?? "";
    const summary = lastLine.replace(/^[\w.]+:\s*/, "");
    self.postMessage({
      outlineId,
      requestId,
      error: { message: summary || "LibLathe preview failed.", details },
    });
  }
};
