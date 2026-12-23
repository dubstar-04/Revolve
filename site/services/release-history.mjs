import releases from "../changes.json" with { type: "json" };

export const RELEASES = releases;
export const APP_VERSION = releases[0].version;
export const SEEN_VERSION_KEY = "revolve-seen-version";

export function readStartupRelease(storage, previousUseKeys) {
  const seenVersion = storage.getItem(SEEN_VERSION_KEY);
  if (seenVersion === APP_VERSION) return { dialog: null };
  if (seenVersion === null && !previousUseKeys.some((key) => storage.getItem(key) !== null)) {
    return { dialog: "welcome" };
  }
  const seenIndex = releases.findIndex(({ version }) => version === seenVersion);
  return { dialog: "whats-new", releases: releases.slice(0, seenIndex > 0 ? seenIndex : 1) };
}
