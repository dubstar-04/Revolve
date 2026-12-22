import assert from "node:assert/strict";
import test from "node:test";
import { resolveOriginZ } from "../site/domain/origin.mjs";

test("origin references resolve to the requested face plus offset", () => {
  assert.equal(resolveOriginZ("part", 2, -18, 80), -16);
  assert.equal(resolveOriginZ("stock", 2, -18, 80), 2);
  assert.equal(resolveOriginZ("chuck", 2, -18, 80), -78);
  assert.ok(Number.isNaN(resolveOriginZ("unknown", 2, -18, 80)));
});
