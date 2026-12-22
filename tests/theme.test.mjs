import assert from "node:assert/strict";
import test from "node:test";
import { ThemeToggle } from "../site/ui/theme/theme-toggle.mjs";

test("theme toggle changes the theme and persists each choice", () => {
  const handlers = new Map();
  const button = {
    addEventListener: (type, handler) => handlers.set(type, handler),
    title: "",
  };
  const root = { dataset: { theme: "light" } };
  const saved = [];
  const storage = { setItem: (key, value) => saved.push([key, value]) };

  new ThemeToggle(button, root, storage);
  assert.equal(button.title, "Switch to dark theme");

  handlers.get("click")();
  assert.equal(root.dataset.theme, "dark");
  assert.equal(button.title, "Switch to light theme");

  handlers.get("click")();
  assert.equal(root.dataset.theme, "light");
  assert.deepEqual(saved, [["revolve-theme", "dark"], ["revolve-theme", "light"]]);
});
