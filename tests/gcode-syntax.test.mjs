import assert from "node:assert/strict";
import test from "node:test";
import { gcodeLineHtml } from "../site/ui/gcode-syntax.mjs";

test("marks G-code words and escapes comment text", () => {
  assert.equal(
    gcodeLineHtml("N10 G1 X2.5 Z-1 F0.1 (A<B)"),
    'N10 <span class="gcode-g">G1</span> <span class="gcode-x">X2.5</span> <span class="gcode-z">Z-1</span> F0.1 <span class="gcode-comment">(A&lt;B)</span>',
  );
});
