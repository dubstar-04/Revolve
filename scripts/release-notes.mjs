import { pathToFileURL } from "node:url";
import releases from "../site/changes.json" with { type: "json" };

// Release notes for a tag, which must name the newest version in changes.json.
export function releaseNotes(tag, history = releases) {
  const version = tag.replace(/^v/, "");
  const latest = history[0]?.version;
  if (version !== latest) {
    throw new Error(`Tag ${tag} does not match the newest version in site/changes.json (${latest}).`);
  }
  return history[0].notes.map((note) => `- ${note}`).join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(releaseNotes(process.argv[2] ?? ""));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
