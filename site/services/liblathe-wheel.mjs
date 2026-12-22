export async function readLibLatheWheel() {
  const manifest = await fetch(new URL("../wheel.json", import.meta.url));
  if (manifest.status === 404) {
    throw new Error("LibLathe wheel not installed. Use the site artifact from the Build browser demo workflow.");
  }
  if (!manifest.ok) throw new Error(`Could not read the wheel manifest (${manifest.status}).`);
  const { wheel } = await manifest.json();
  const match = typeof wheel === "string" && /^liblathe-([\w.]+)-[\w.-]+\.whl$/.exec(wheel);
  if (!match) throw new Error("Invalid LibLathe wheel filename.");
  return { wheel, version: match[1] };
}
