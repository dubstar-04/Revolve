export const CURRENT_PROJECT_KEY = "revolve-current-project";

export function readAutosavedProject(storage) {
  const saved = storage.getItem(CURRENT_PROJECT_KEY);
  return saved === null ? undefined : JSON.parse(saved);
}

export function writeAutosavedProject(storage, snapshot) {
  storage.setItem(CURRENT_PROJECT_KEY, snapshot);
}

export async function readJsonFile(file, label) {
  if (file.size > 2_000_000) throw new Error(`${label} exceeds the 2 MB limit.`);
  return JSON.parse(await file.text());
}

export function readProjectFile(file) {
  return readJsonFile(file, "Project file");
}

function jobFilename(jobName, extension, fallbackName) {
  const name = jobName.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "");
  if (!name) return `${fallbackName}.${extension}`;
  const reserved = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9\u00b9\u00b2\u00b3])(?: *\.|$)/i.test(name);
  return `${reserved ? "_" : ""}${name}.${extension}`;
}

export function projectFilename(jobName) {
  return jobFilename(jobName, "json", "revolve-project");
}

export function gcodeFilename(jobName, extension) {
  return jobFilename(jobName, extension, "revolve-program");
}

export function downloadFile(blob, filename, {
  documentRef = document,
  urlApi = URL,
  schedule = setTimeout,
} = {}) {
  const url = urlApi.createObjectURL(blob);
  const link = documentRef.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  schedule(() => urlApi.revokeObjectURL(url), 1000);
}

export function downloadProjectFile(project, filename, options) {
  const blob = new Blob([`${JSON.stringify(project, null, 2)}\n`], { type: "application/json" });
  downloadFile(blob, filename, options);
}
