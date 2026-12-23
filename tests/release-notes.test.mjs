import assert from "node:assert/strict";
import test from "node:test";
import { releaseNotes } from "../scripts/release-notes.mjs";

const history = [
  { version: "0.3.0", notes: ["Faster processing.", "Clearer errors."] },
  { version: "0.2.0", notes: ["Older note."] },
];

test("release notes list the notes for the newest version", () => {
  assert.equal(releaseNotes("v0.3.0", history), "- Faster processing.\n- Clearer errors.");
});

test("a tag that is not the newest version is rejected", () => {
  for (const tag of ["v0.2.0", "v0.4.0", "0.3", ""]) {
    assert.throws(() => releaseNotes(tag, history), /does not match the newest version/);
  }
});
