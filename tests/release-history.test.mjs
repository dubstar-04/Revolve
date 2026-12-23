import assert from "node:assert/strict";
import test from "node:test";
import { APP_VERSION, readStartupRelease, SEEN_VERSION_KEY } from "../site/services/release-history.mjs";

const projectKey = "revolve-current-project";
const readStartup = (entries = {}) => readStartupRelease({
  getItem: (key) => entries[key] ?? null,
}, [projectKey]);

test("a fresh browser gets the welcome guide", () => {
  assert.deepEqual(readStartup(), { dialog: "welcome" });
});

test("a browser that has already seen the current version gets neither dialog", () => {
  assert.deepEqual(readStartup({ [SEEN_VERSION_KEY]: APP_VERSION }), { dialog: null });
});

test("returning visitors get release notes, including legacy users with saved data", () => {
  for (const entries of [{ [SEEN_VERSION_KEY]: "0.1.0" }, { [projectKey]: "{}" }]) {
    const startup = readStartup(entries);
    assert.equal(startup.dialog, "whats-new");
    assert.equal(startup.releases[0].version, APP_VERSION);
    assert.ok(startup.releases[0].notes.length > 0);
    assert.ok(startup.releases.every(({ version }) => version !== "0.1.0"));
  }
});

test("change notes are listed newest version first", async () => {
  const { default: releases } = await import("../site/changes.json", { with: { type: "json" } });
  const versions = releases.map(({ version }) => version);
  assert.ok(versions.every((version) => /^\d+\.\d+\.\d+$/.test(version)));
  const sorted = [...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  assert.deepEqual(versions, sorted);
  assert.equal(new Set(versions).size, versions.length);
  assert.ok(releases.every(({ notes }) => notes.length > 0 && notes.every((note) => note.trim())));
});
