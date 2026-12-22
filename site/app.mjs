import { createProfile, MAX_SECTIONS, ProfileConstraintError } from "./domain/profile.mjs";
import { deleteSection, insertPrimitive } from "./domain/section.mjs";
import { renderLatheCanvas } from "./ui/lathe-canvas.mjs";

const byId = (id) => document.getElementById(id);
const stockDiameter = byId("stock-diameter");
const stockLength = byId("stock-length");
const frontZ = byId("front-z");
const sectionSelect = byId("section");
const addSection = byId("add-section");
const removeSection = byId("remove-section");
const errorMessage = byId("geometry-error");
const drawing = byId("drawing");
const drawingLayer = byId("drawing-layer");
const fields = {
  length: byId("section-length"),
  start: byId("section-start"),
  end: byId("section-end"),
  innerStart: byId("section-inner-start"),
  innerEnd: byId("section-inner-end"),
};

let sections = [{ length: "40", start: "20", end: "" }];
let selectedIndex = 0;
let profile;

function showSection() {
  sectionSelect.replaceChildren(...sections.map((_, index) => new Option(`Section ${index + 1}`, String(index))));
  sectionSelect.value = String(selectedIndex);
  for (const [name, input] of Object.entries(fields)) input.value = sections[selectedIndex][name] ?? "";
  addSection.disabled = sections.length >= MAX_SECTIONS || !profile;
  removeSection.disabled = sections.length === 1;
}

function refresh() {
  try {
    if (!frontZ.value.trim()) throw new Error("Enter the part front position.");
    profile = createProfile(sections, stockDiameter.value, stockLength.value, Number(frontZ.value));
  } catch (error) {
    if (error?.constructor !== Error && !(error instanceof ProfileConstraintError)) throw error;
    profile = undefined;
    drawing.setAttribute("data-invalid", "");
    errorMessage.textContent = `${error.message} The drawing shows the last valid geometry.`;
    errorMessage.hidden = false;
    addSection.disabled = true;
    return;
  }
  profile.originZ = 0;
  renderLatheCanvas(drawingLayer, { width: 760, height: 460 }, {
    profile,
    sections,
    selection: { node: "none" },
    showContainment: false,
    currentCorner: () => undefined,
    previewMoves: [],
  });
  drawing.removeAttribute("data-invalid");
  errorMessage.hidden = true;
  addSection.disabled = sections.length >= MAX_SECTIONS || !profile;
}

for (const input of [stockDiameter, stockLength, frontZ]) input.addEventListener("input", refresh);
for (const [name, input] of Object.entries(fields)) {
  input.addEventListener("input", () => {
    sections = sections.with(selectedIndex, { ...sections[selectedIndex], [name]: input.value });
    refresh();
  });
}
sectionSelect.addEventListener("change", () => {
  selectedIndex = Number(sectionSelect.value);
  showSection();
});
addSection.addEventListener("click", () => {
  try {
    sections = insertPrimitive(sections, sections.length, "cylinder", stockDiameter.value, stockLength.value, Number(frontZ.value));
    selectedIndex = sections.length - 1;
    refresh();
    showSection();
  } catch (error) {
    if (error?.constructor !== Error && !(error instanceof RangeError)
        && !(error instanceof ProfileConstraintError)) throw error;
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  }
});
removeSection.addEventListener("click", () => {
  sections = deleteSection(sections, selectedIndex);
  selectedIndex = Math.min(selectedIndex, sections.length - 1);
  refresh();
  showSection();
});

refresh();
showSection();
