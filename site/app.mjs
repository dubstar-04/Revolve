import { chamferArea, chamferAreaEdges, MIN_AREA_SPAN } from "./domain/machining-area.mjs";
import { MATERIAL_LIBRARY_KEY, STOCK_MATERIALS } from "./domain/material.mjs";
import { COOLANT_MODES, OPERATION_TYPES, standardThread } from "./domain/operation-types.mjs";
import {
  changesOperationLayout, createOperation, operationArea, operationAreaError, operationFieldChanges,
} from "./domain/operation.mjs";
import { ORIGIN_REFERENCE_LABELS, resolveOriginZ } from "./domain/origin.mjs";
import { createProfile, MAX_SECTIONS } from "./domain/profile.mjs";
import { createProject, readProject } from "./domain/project.mjs";
import { addSection, deleteSection, flipSections } from "./domain/section.mjs";
import { POSTPROCESSOR_LIBRARY_KEY } from "./domain/postprocessor.mjs";
import { TOOL_LIBRARY_KEY } from "./domain/tool.mjs";
import { LatheEngine } from "./services/lathe-engine.mjs";
import { ProjectAutosave } from "./services/project-autosave.mjs";
import { CURRENT_PROJECT_KEY, downloadProjectFile, projectFilename, readProjectFile } from "./services/project-files.mjs";
import { APP_VERSION, readStartupRelease, RELEASES, SEEN_VERSION_KEY } from "./services/release-history.mjs";
import { MaterialLibrary } from "./state/material-library.mjs";
import { PostprocessorLibrary } from "./state/postprocessor-library.mjs";
import { ProjectStore } from "./state/project-store.mjs";
import { ToolLibrary } from "./state/tool-library.mjs";
import { ToolpathProcessor } from "./state/toolpath-processor.mjs";
import { setupAboutDialog } from "./ui/about-dialog.mjs";
import { CanvasDrag } from "./ui/canvas-drag.mjs";
import { CanvasInput } from "./ui/canvas-input.mjs";
import { CornerMenu } from "./ui/corner-menu.mjs";
import { DrawingViewport } from "./ui/drawing-viewport.mjs";
import { InspectorPanel } from "./ui/inspector-panel.mjs";
import { renderLatheCanvas } from "./ui/lathe-canvas.mjs";
import { LibraryDialog } from "./ui/library-dialog.mjs";
import { LibraryTransfer } from "./ui/library-transfer.mjs";
import { MaterialLibraryPanel } from "./ui/material-library-panel.mjs";
import { PanelToggles } from "./ui/panel-toggles.mjs";
import { PostprocessorLibraryPanel } from "./ui/postprocessor-library-panel.mjs";
import { ProjectTree } from "./ui/project-tree.mjs";
import { THEME_STORAGE_KEY, ThemeToggle } from "./ui/theme/theme-toggle.mjs";
import { ToolLibraryPanel } from "./ui/tool-library-panel.mjs";
import { ToolpathView } from "./ui/toolpath-view.mjs";
import { setupHelpDialog } from "./ui/help-dialog.mjs";
import { setupWelcomeDialog } from "./ui/welcome-dialog.mjs";
import { setupWhatsNewDialog, showWhatsNewDialog } from "./ui/whats-new-dialog.mjs";

const byId = (id) => document.getElementById(id);
const previousUseKeys = [
  CURRENT_PROJECT_KEY, TOOL_LIBRARY_KEY, MATERIAL_LIBRARY_KEY, POSTPROCESSOR_LIBRARY_KEY, THEME_STORAGE_KEY,
];
const startup = readStartup();
new ThemeToggle(byId("toggle-theme"));
const openWelcome = setupWelcomeDialog(byId("welcome-dialog"), byId("open-welcome"));
setupAboutDialog(byId("about-dialog"), byId("open-about"));
setupWhatsNewDialog(byId("whats-new-dialog"), byId("open-whats-new"), RELEASES);
setupHelpDialog(byId("help-dialog"), byId("open-help"), () => byId("project-menu").querySelector("summary").focus());
const jobName = byId("job-name");
const jobMaxSpindleSpeed = byId("job-max-spindle-speed");
const jobCoolantMode = byId("job-coolant-mode");
const jobClearance = byId("job-clearance");
const stock = byId("stock");
const stockLength = byId("stock-length");
const stockMaterial = byId("stock-material");
const originInput = byId("origin-z");
const originReference = byId("origin-reference");
const originOffsetCaption = byId("origin-offset-caption");
const operationKind = byId("operation-kind");
const operationCoolant = byId("operation-coolant");
const operationProperties = byId("operation-properties");
const areaPanel = byId("containment-area");
const simulateSequence = byId("simulate-sequence");
const editor = byId("section-editor");
const fields = [...editor.querySelectorAll("input")];
const projectStatus = byId("project-status");
const projectStorageStatus = byId("project-storage-status");
const newProjectButton = byId("new-project");
const newProjectDialog = byId("new-project-dialog");
const openProjectFile = byId("open-project-file");
const drawing = byId("drawing");
const drawingLayer = byId("drawing-layer");
const zoomBar = document.querySelector(".drawing-zoom");
const partAdd = byId("part-add");
const partRemove = byId("part-remove");
const partFlip = byId("part-flip");
const store = new ProjectStore();
function renderStockMaterials() {
  stockMaterial.replaceChildren(
    ...STOCK_MATERIALS.map((material) => new Option(material, material)),
  );
  stockMaterial.value = currentStock().material;
}
jobCoolantMode.replaceChildren(...COOLANT_MODES.map(([value, label]) => new Option(label, value)));
const selectedItem = () => store.getState().selection;
const currentStock = () => store.getState().stock;
const currentOrigin = () => store.getState().origin;
const currentPart = () => store.getState().part;
const setStock = (value) => store.setStock(value);
const setOrigin = (value) => store.setOrigin(value);
const setPart = (value) => store.setPart(value);
const setSections = (sections) => setPart({ ...currentPart(), sections });
const getTools = () => tools.tools;
const getTool = (id) => getTools().find((tool) => tool.id === id);
const getOperations = () => store.getState().operations;
const setJob = (job) => store.setJob(job);
const updateOperation = (index, changes) => store.updateOperation(index, changes);

let profile;
let lastValidDrawing;
let activeOperation = null;
let sectionTool;
const engine = new LatheEngine();
const materials = new MaterialLibrary();
const postprocessors = new PostprocessorLibrary();
const tools = new ToolLibrary();
const autosave = new ProjectAutosave(currentProject, showProjectStorageStatus);
const viewport = new DrawingViewport(drawing, {
  zoomOut: byId("zoom-out"), zoomReset: byId("zoom-reset"), zoomIn: byId("zoom-in"),
}, {
  beforeChange: () => clearDrag(),
  onChange: () => { if (profile) draw(profile); },
});
const panels = new PanelToggles(byId, () => {
  clearDrag();
  resizeDrawing();
  updateActions();
});
const libraries = new LibraryDialog();
new MaterialLibraryPanel({ dialog: libraries, materials, getStockMaterial: () => currentStock().material });
new PostprocessorLibraryPanel({ dialog: libraries, postprocessors });

const inspector = new InspectorPanel({
  getSections: () => currentPart().sections,
  getTool,
  getProfile: () => profile,
  areaError,
  onOperationTabChange() {
    if (canvasDrag.drawingState?.areaEdge) {
      clearDrag();
      updateActions();
    }
    if (profile) draw(profile);
  },
});

const toolLibraryPanel = new ToolLibraryPanel({
  dialog: libraries, tools, materials, engine,
  isToolInUse: (id) => getOperations().some(({ toolId }) => toolId === id),
});
new LibraryTransfer({ materials, tools, postprocessors });

const projectTree = new ProjectTree({
  onSelect(node, index) {
    clearDrag();
    selectNode(node, index);
  },
  onRemoveOperation: removeOperation,
  onMoveOperation: moveOperation,
  onAddOperation: addOperation,
  onProcessAll: () => toolpaths.isBusy() ? toolpaths.cancel() : toolpaths.processAll(),
});

const cornerMenuUi = new CornerMenu({
  drawing,
  getProfile: () => profile,
  getSections: () => currentPart().sections,
  setSections,
  getSelection: selectedItem,
  selectSection: (index) => selectNode("section", index),
  refresh,
  clearDrag: () => clearDrag(),
  updateActions,
});

const toolpaths = new ToolpathProcessor({
  engine,
  getProfile: () => profile,
  getOperations, getTool,
  getJobDetails: () => store.getState().jobDetails,
  getStockMaterial: () => currentStock().material,
  getPostprocessor: () => postprocessors.active,
  areaError,
});
const toolpathView = new ToolpathView({
  processor: toolpaths,
  simulateSequence,
  getOperations,
  getSelection: selectedItem,
  getPostprocessor: () => postprocessors.active,
  getPostprocessors: () => postprocessors.profiles,
  usePostprocessor: (id) => postprocessors.use(id),
  getJobDetails: () => store.getState().jobDetails,
  setActiveOperation: (index) => { activeOperation = index; },
  redraw: () => { if (profile) draw(profile); },
});
toolpaths.subscribe((event) => { if (event.type === "busy") updateActions(); });

const canvasDrag = new CanvasDrag({
  drawing, minAreaSpan: MIN_AREA_SPAN,
  getProfile: () => profile,
  getView: () => viewport.view,
  holdView: (view) => viewport.hold(view),
  getSelection: selectedItem,
  getPart: currentPart,
  getOperations, setPart, setSections, updateOperation,
  getCornerDragOptions: (index, edge) => cornerMenuUi.getDragOptions(index, edge),
  setCornerSize: (size, limit) => cornerMenuUi.setSize(size, limit),
  setStockDimension(key, value) {
    const text = String(value);
    if (currentStock()[key] === text) return false;
    setStock({ ...currentStock(), [key]: text });
    (key === "length" ? stockLength : stock).value = text;
    return true;
  },
  onDimensionsChanged(index) {
    inspector.showDimensions(index);
    refresh();
  },
  redraw: () => { if (profile) draw(profile); },
  refresh, updateActions,
});
function clearDrag() { canvasDrag.clear(); }
function resizeDrawing() { canvasDrag.resize(); }

function updateActions() {
  updatePartTools();
  const disabled = !profile || !getOperations().length || toolpaths.isBusy() || canvasDrag.isDragging();
  simulateSequence.disabled = disabled;
  byId("download-gcode").disabled = disabled;
  projectTree.showProcessing((i) => toolpaths.isOutdated(i), toolpaths.processingIndex, toolpaths.isBusy(), !!profile);
  showOperationProcessing();
}

const processOperation = byId("process-operation");
processOperation.addEventListener("click", () => {
  const { node, index } = selectedItem() ?? {};
  if (toolpaths.isBusy()) toolpaths.cancel();
  else if (node === "operation") toolpaths.processOperation(index);
});

function showOperationProcessing() {
  const { node, index } = selectedItem() ?? {};
  processOperation.hidden = node !== "operation";
  if (processOperation.hidden) return;
  const busy = toolpaths.isBusy();
  const outdated = toolpaths.isOutdated(index);
  processOperation.disabled = !busy && (!profile || !outdated || canvasDrag.isDragging());
  processOperation.classList.toggle("is-busy", busy);
  const label = busy ? "Cancel processing" : outdated ? "Process operation" : "Operation is up to date";
  processOperation.setAttribute("aria-label", label);
  processOperation.title = label;
}

function areaError(operation) {
  return operationAreaError(operation, getTool(operation.toolId), profile);
}

function selectNode(node, index) {
  const operations = getOperations();
  store.setSelection({ node, index });
  toolpathView.select(node, index);
  if (node === "job-properties") {
    const { name, maxSpindleSpeed, coolantMode, clearance } = store.getState().jobDetails;
    jobName.value = name;
    jobMaxSpindleSpeed.value = maxSpindleSpeed;
    jobCoolantMode.value = coolantMode;
    jobClearance.value = clearance;
  }
  if (node === "section") inspector.showDimensions(index);
  if (node === "operation") inspector.showOperation(operations[index]);
  for (const panel of document.querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== node;
  showPropertiesHint();
  byId("properties-title").textContent = projectTree.showSelection(node, index);
  if (node === "operation" && index !== activeOperation) {
    activeOperation = index;
  }
  updateActions();
  if (profile) draw(profile);
}

const PART_HINTS = {
  add: "Adding sections. Hover near a section end and click the +. Esc to stop.",
  remove: "Deleting sections. Hover over a section and click the −. Esc to stop.",
  none: "Use Add or Delete, then hover over a section. Use Flip to turn the part end for end. Select a section in the tree to edit its dimensions.",
};

function showPropertiesHint() {
  const { node } = selectedItem();
  const propertiesHint = byId("properties-hint");
  propertiesHint.textContent = node === "part" ? PART_HINTS[sectionTool ?? "none"] : "Select an item to see its properties.";
  propertiesHint.hidden = !!node && node !== "none" && node !== "part";
}

// Add and Delete stay on until pressed again or Esc; Flip acts at once.
function setSectionTool(tool) {
  sectionTool = tool;
  partAdd.setAttribute("aria-pressed", String(tool === "add"));
  partRemove.setAttribute("aria-pressed", String(tool === "remove"));
  showPropertiesHint();
  if (profile) draw(profile);
}

const PART_TOOL_TITLES = new Map([
  [partAdd, "Add sections"], [partRemove, "Delete sections"], [partFlip, "Flip part end for end"],
]);

// A disabled tool's tooltip says how to make it available.
function showPartTool(button, reason) {
  button.disabled = !!reason;
  button.title = reason ? `${PART_TOOL_TITLES.get(button)}\n${reason}` : PART_TOOL_TITLES.get(button);
}

function updatePartTools() {
  const count = currentPart().sections.length;
  const blocked = !profile ? "Fix the part to use this."
    : selectedItem().node !== "part" ? "Double-click the part to activate part mode." : undefined;
  showPartTool(partAdd, blocked ?? (count >= MAX_SECTIONS ? `A part can have up to ${MAX_SECTIONS} sections.` : undefined));
  showPartTool(partRemove, blocked ?? (count === 1 ? "A part needs at least one section." : undefined));
  showPartTool(partFlip, blocked);
  if (sectionTool && byId(`part-${sectionTool}`).disabled) setSectionTool();
}

function changePartSections(edit, action) {
  const { sections, frontZ } = currentPart();
  const stock = currentStock();
  let updated;
  try {
    updated = edit(sections);
    createProfile(updated, stock.diameter, stock.length, frontZ);
  } catch (error) {
    byId("geometry-status").textContent = `Cannot ${action} section: ${error.message}`;
    return false;
  }
  cornerMenuUi.close();
  clearDrag();
  setSections(updated);
  projectTree.showSections(updated.length);
  projectTree.showSelection("part");
  refresh();
  return true;
}

function activateSectionAction(control) {
  if (selectedItem().node !== "part") return;
  const keyboard = control.matches(":focus-visible");
  const index = Number(control.dataset.index);
  const { side } = control.dataset;
  const adding = control.dataset.sectionAction === "add";
  const changed = adding
    ? changePartSections((sections) => addSection(sections, index, side), "add")
    : changePartSections((sections) => deleteSection(sections, index), "delete");
  if (!changed || !keyboard) return;
  // Keep focus on the same edge of the original section so the key can be pressed again.
  const next = adding ? `[data-index="${side === "start" ? index + 1 : index}"][data-side="${side}"]`
    : `[data-index="${Math.min(index, currentPart().sections.length - 1)}"]`;
  (drawingLayer.querySelector(`[data-section-action]${next}`) ?? drawing).focus({ preventScroll: true });
}

for (const [button, tool] of [[partAdd, "add"], [partRemove, "remove"]]) {
  button.addEventListener("click", () => setSectionTool(sectionTool === tool ? undefined : tool));
}
partFlip.addEventListener("click", () => changePartSections(flipSections, "flip"));

function refreshLibraryTools() {
  const { node, index: selected } = selectedItem();
  if (node === "operation") {
    const operation = getOperations()[selected];
    inspector.showOperation(operation);
    if (operation.toolId && !getTool(operation.toolId)) inspector.activateOperationTab("tool");
  }
  refresh();
}

function currentProject() {
  return createProject({
    jobDetails: store.getState().jobDetails,
    stock: currentStock(),
    originMode: currentOrigin().reference,
    originOffset: currentOrigin().offset,
    part: currentPart(),
    operations: getOperations(),
    postprocessorId: postprocessors.activeId,
    activeOperation,
    branches: projectTree.getBranches(),
    selected: selectedItem(),
  });
}

function queueProjectAutosave() {
  autosave.queue();
}

function showProjectStorageStatus(message) {
  projectStorageStatus.textContent = message;
  projectStorageStatus.hidden = !message;
}

function saveProject() {
  projectStatus.textContent = "";
  projectStatus.hidden = true;
  try {
    const project = currentProject();
    downloadProjectFile(project, projectFilename(project.jobDetails.name));
  } catch (error) {
    projectStatus.textContent = `Could not save project: ${error.message}`;
    projectStatus.hidden = false;
  }
}

function restoreProject(value) {
  const project = readProject(value);
  postprocessors.select(project.postprocessorId);
  clearDrag();
  store.setJobDetails(project.jobDetails);
  setStock(project.stock);
  setOrigin({ reference: project.originMode, offset: project.originOffset });
  setPart(project.part);
  setJob({ operations: project.operations });
  activeOperation = project.activeOperation;
  showProject(project.selected.node, project.selected.index);
  projectTree.restoreBranches(project.branches);
  return project.missingMaterial
    ? ` Material "${project.missingMaterial}" isn't available; using ${currentStock().material || "no material"}.`
    : "";
}

function showProject(node, index) {
  const { stock: projectStock, origin, part, operations } = store.getState();
  stock.value = projectStock.diameter;
  stockLength.value = projectStock.length;
  stockMaterial.value = projectStock.material;
  originReference.value = origin.reference;
  originInput.value = origin.offset;
  updateOriginControls();
  projectTree.showSections(part.sections.length);
  projectTree.showOperations(operations);
  toolpaths.invalidate();
  profile = undefined;
  lastValidDrawing = undefined;
  selectNode(node, index);
  refresh();
}

function newProject() {
  postprocessors.reset();
  cornerMenuUi.close();
  viewport.fit();
  store.reset();
  projectStatus.textContent = "";
  projectStatus.hidden = true;
  activeOperation = null;
  projectTree.restoreBranches({ job: true, part: true, operations: true });
  showProject("section", 0);
  autosave.forget();
}

function removeOperation(index) {
  clearDrag();
  const removedActive = activeOperation === index;
  const operations = getOperations().toSpliced(index, 1);
  setJob({ operations });
  if (!operations.length) activeOperation = null;
  else if (removedActive) activeOperation = Math.min(index, operations.length - 1);
  else if (activeOperation > index) activeOperation--;
  refresh(index);
  projectTree.showOperations(operations);
  const selection = selectedItem();
  if (selection.node === "operation" && !operations.length) selectNode("none");
  else selectNode(selection.node, selection.node === "operation" ? activeOperation : selection.index);
  if (operations.length) projectTree.focusNode("operation", Math.min(index, operations.length - 1));
  else byId("add-operation").focus();
}

function moveOperation(from, to) {
  const operations = getOperations();
  if (!Number.isInteger(from) || !Number.isInteger(to)
      || from < 0 || from >= operations.length || to < 0 || to >= operations.length || from === to) return;
  const selection = selectedItem();
  const selectedOperation = selection.node === "operation" ? operations[selection.index] : undefined;
  const active = operations[activeOperation];
  const reordered = operations.toSpliced(from, 1);
  reordered.splice(to, 0, operations[from]);

  clearDrag();
  setJob({ operations: reordered });
  activeOperation = reordered.indexOf(active);
  projectTree.showOperations(reordered);
  if (selectedOperation) {
    selectNode("operation", reordered.indexOf(selectedOperation));
  } else {
    projectTree.showSelection(selection.node, selection.index);
  }
  refresh(Math.min(from, to));
  projectTree.focusNode("operation", to);
}

// Height of the drawing covered by the zoom buttons; the X axis is inset by this at both ends.
function zoomBarInset() {
  return Math.max(0, drawing.getBoundingClientRect().bottom - zoomBar.getBoundingClientRect().top);
}

function draw(profile, sections = currentPart().sections, selection = selectedItem()) {
  const operation = selection.node === "operation" ? getOperations()[selection.index] : undefined;
  const area = operation?.kind === "chamfer" ? chamferArea(operation)
    : operation && !areaError(operation) ? operationArea(operation, getTool(operation.toolId)) : undefined;
  viewport.view = renderLatheCanvas(drawingLayer, drawing.viewBox.baseVal, {
    profile, sections, selection, drag: canvasDrag.drawingState,
    zoom: viewport.zoom, overlayInset: zoomBarInset(), sectionTool,
    currentCorner: (index, edge) => cornerMenuUi.getCorner(index, edge),
    ...toolpathView.getDrawingState(),
    area, showContainment: inspector.isContainmentActive,
    fixedAreaWidth: operation?.kind === "parting", fixedAreaDiameters: !!operation && standardThread(operation),
    areaEdges: operation?.kind === "chamfer" ? chamferAreaEdges(operation.chamferSide) : undefined,
    viewOverride: viewport.override,
  });
  canvasInput.refreshHover();
}

function showGeometryError(message) {
  const notice = byId("canvas-geometry-error");
  notice.textContent = message && lastValidDrawing ? `${message} Showing the last valid part.` : message;
  notice.hidden = !message;
  if (message && lastValidDrawing) drawing.dataset.invalid = "";
  else delete drawing.dataset.invalid;
}

// While edits are invalid, keep the last valid part visible but read-only.
function drawLastValid() {
  try {
    if (!lastValidDrawing) throw new Error("No valid part to show.");
    draw(lastValidDrawing.profile, lastValidDrawing.sections, { node: "none" });
    drawingLayer.querySelectorAll("[tabindex]").forEach((element) => element.setAttribute("tabindex", "-1"));
  } catch {
    drawingLayer.replaceChildren();
  }
}

function refresh(operationIndex) {
  toolpaths.invalidate(operationIndex);
  profile = undefined;
  const selection = selectedItem();
  const operation = selection.node === "operation" ? getOperations()[selection.index] : undefined;
  try {
    const origin = currentOrigin();
    const stock = currentStock();
    if (!originInput.validity.valid) {
      const reference = ORIGIN_REFERENCE_LABELS[origin.reference];
      throw new Error(`Z0 offset from the ${reference} must be between ${originInput.min} and ${originInput.max} mm.`);
    }
    const { sections, frontZ } = currentPart();
    const geometry = createProfile(sections, stock.diameter, stock.length, frontZ);
    const originZ = currentOriginZ();
    if (!Number.isFinite(originZ) || originZ < -300 || originZ > 300) {
      throw new Error("The selected Z0 reference and offset must place Z0 between -300 and 300 mm.");
    }
    profile = { ...geometry, originZ };
    const internalNoticeVisible = canvasDrag.drawingState?.internalNoticeVisible
      ?? geometry.internalContours.length > 0;
    const internalMachined = getOperations().some(({ machiningMode }) => machiningMode === "internal");
    byId("internal-geometry-notice").hidden = !internalNoticeVisible || internalMachined;
    byId("geometry-status").textContent = "";
    showGeometryError("");
    draw(profile);
    lastValidDrawing = { profile, sections };
  } catch (error) {
    byId("geometry-status").textContent = error.message;
    showGeometryError(error.message);
    drawLastValid();
    byId("internal-geometry-notice").hidden = true;
  }
  if (operation) inspector.showArea(operation);
  cornerMenuUi.update();
  updateActions();
}

const canvasInput = new CanvasInput(drawing, {
  getProfile: () => profile,
  getSelection: selectedItem,
  getDragPointerId: () => canvasDrag.pointerId,
  onPointerStart: (event, handle, origin) => canvasDrag.start(event, handle, origin),
  onPointerMove: (point) => canvasDrag.move(point),
  onPointerEnd: () => canvasDrag.end(),
  onPanStart: (point) => viewport.startPan(point),
  onPanMove: (point) => viewport.movePan(point),
  onPanEnd: () => viewport.endPan(),
  onZoom: (point, factor) => viewport.zoomBy(factor, point),
  onFit: () => viewport.fit(),
  onSectionAction: activateSectionAction,
  onSectionSelect: (index) => selectNode("section", index),
  onPartSelect: () => selectNode("part"),
  onStockSelect: () => selectNode("stock"),
  onDeselectSection() {
    if (["part", "section", "stock"].includes(selectedItem()?.node)) selectNode("none");
  },
  onOpenCornerMenu: (event, handle) => cornerMenuUi.open(event, handle),
});

// Suppress the browser context menu everywhere; app handlers such as the corner menu still run first.
document.addEventListener("contextmenu", (event) => event.preventDefault());

// Menus, dialogs and form fields handle Escape themselves; otherwise it clears the selection.
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (event.target.closest?.("input, select, textarea, [contenteditable], dialog, #project-menu[open]")) return;
  if (document.querySelector("dialog[open]") || selectedItem()?.node === "none") return;
  if (sectionTool) setSectionTool();
  else selectNode("none");
});

function refreshFromInputs(operationIndex) {
  clearDrag();
  const selection = selectedItem();
  if (selection.node === "section") inspector.updateTaperAngle(selection.index);
  refresh(operationIndex);
}

function currentOriginZ() {
  const origin = currentOrigin();
  const stock = currentStock();
  const offset = origin.offset === "" ? Number.NaN : Number(origin.offset);
  const length = stock.length === "" ? Number.NaN : Number(stock.length);
  return resolveOriginZ(
    origin.reference, offset, currentPart().frontZ, length,
  );
}

function updateOriginControls() {
  originOffsetCaption.textContent =
    `Z0 offset from ${ORIGIN_REFERENCE_LABELS[currentOrigin().reference]} (mm)`;
}

function updateJobDetails(updateToolpath = false) {
  store.setJobDetails({
    name: jobName.value,
    maxSpindleSpeed: jobMaxSpindleSpeed.value,
    coolantMode: jobCoolantMode.value,
    clearance: jobClearance.value,
  });
  if (updateToolpath) refreshFromInputs();
}

jobName.addEventListener("input", updateJobDetails);
jobMaxSpindleSpeed.addEventListener("input", () => updateJobDetails(true));
jobCoolantMode.addEventListener("change", () => updateJobDetails());
jobClearance.addEventListener("input", () => updateJobDetails(true));
stock.addEventListener("input", () => {
  setStock({ ...currentStock(), diameter: stock.value });
  refreshFromInputs();
});
stockLength.addEventListener("input", () => {
  setStock({ ...currentStock(), length: stockLength.value });
  refreshFromInputs();
});
stockMaterial.addEventListener("change", () => {
  setStock({ ...currentStock(), material: stockMaterial.value });
  refreshFromInputs();
});
originInput.addEventListener("input", () => {
  setOrigin({ ...currentOrigin(), offset: originInput.value });
  refreshFromInputs();
});
originReference.addEventListener("change", () => {
  setOrigin({ ...currentOrigin(), reference: originReference.value });
  updateOriginControls();
  refreshFromInputs();
});
byId("save-project").addEventListener("click", saveProject);
newProjectButton.addEventListener("click", () => {
  newProjectDialog.returnValue = "";
  newProjectDialog.showModal();
});
newProjectDialog.addEventListener("close", () => {
  if (newProjectDialog.returnValue === "confirm") newProject();
});
byId("open-project").addEventListener("click", () => openProjectFile.click());
openProjectFile.addEventListener("change", async () => {
  const [file] = openProjectFile.files;
  if (!file) return;
  newProjectButton.disabled = true;
  try {
    const project = await readProjectFile(file);
    const warning = restoreProject(project);
    autosave.forget();
    projectStatus.textContent = `Opened ${file.name}.${warning}`;
  } catch (error) {
    projectStatus.textContent = `Could not open project: ${error.message}`;
  }
  projectStatus.hidden = false;
  openProjectFile.value = "";
  newProjectButton.disabled = false;
});
byId("open-libraries").addEventListener("click", () => {
  clearDrag();
  toolLibraryPanel.open();
});
byId("clear-local-data").addEventListener("click", () => {
  const confirmed = window.confirm(
    "Clear all Revolve data stored in this browser? This removes the current project, all libraries, and saved preferences. This cannot be undone.",
  );
  if (!confirmed) return;
  try {
    for (const key of [...previousUseKeys, SEEN_VERSION_KEY]) localStorage.removeItem(key);
    window.location.reload();
  } catch (error) {
    byId("libraries-status").textContent = `Could not clear local app data: ${error.message}`;
  }
});
byId("choose-operation-tool").addEventListener("click", () => {
  const { index } = selectedItem();
  const operation = getOperations()[index];
  clearDrag();
  toolLibraryPanel.open({
    kinds: OPERATION_TYPES[operation.kind].toolKinds,
    toolId: operation.toolId,
    onChoose(tool) {
      if (tool.id === operation.toolId) return;
      inspector.showOperation(updateOperation(index, { toolId: tool.id }));
      refresh(index);
    },
  });
});
operationCoolant.addEventListener("change", () => {
  updateOperation(selectedItem().index, { coolantMode: operationCoolant.value });
  refreshFromInputs(selectedItem().index);
});
operationKind.addEventListener("change", () => {
  const { index } = selectedItem();
  const currentOperation = getOperations()[index];
  try {
    const operation = createOperation({
      kind: operationKind.value,
      tools: getTools(),
      preferredToolId: currentOperation.toolId,
      coolantMode: currentOperation.coolantMode,
      profile,
      clearance: store.getState().jobDetails.clearance,
    });
    setJob({ operations: getOperations().with(index, operation) });
    projectTree.showOperations(getOperations());
    selectNode("operation", index);
    inspector.activateOperationTab("operation");
    refresh(index);
  } catch (error) {
    operationKind.value = currentOperation.kind;
    byId("operation-status").textContent = error.message;
  }
});
areaPanel.addEventListener("change", ({ target }) => {
  if (target.readOnly) return;
  const field = target.dataset.areaField;
  const { index } = selectedItem();
  const operation = getOperations()[index];
  const value = target.valueAsNumber;
  updateOperation(index, { area: {
    ...operation.area,
    [field]: Number((field === "back" || field === "front" ? value + profile.originZ : value / 2).toFixed(10)),
  } });
  refreshFromInputs(index);
});
operationProperties.addEventListener("input", ({ target }) => {
  const { operationField } = target.dataset;
  if (!operationField) return;
  const { index } = selectedItem();
  const value = target.type === "radio"
    ? target.value === "true" : target.type === "checkbox"
      ? target.checked : target.type === "number" ? target.valueAsNumber : target.value;
  let changes;
  try {
    changes = operationFieldChanges(getOperations()[index], operationField, value, profile);
  } catch (error) {
    target.value = getOperations()[index].machiningMode;
    byId("operation-status").textContent = error.message;
    return;
  }
  const operation = updateOperation(index, changes);
  if (changesOperationLayout(operationField)) {
    inspector.showOperation(operation);
  }
  refreshFromInputs(index);
});
editor.addEventListener("input", (event) => {
  const { index } = selectedItem();
  const { dataset: { field }, value } = event.target;
  const { sections } = currentPart();
  setSections(sections.with(index, { ...sections[index], [field]: value }));
  refreshFromInputs();
});
function addOperation() {
  clearDrag();
  try {
    const operation = createOperation({
      kind: "roughing",
      tools: getTools(),
      coolantMode: store.getState().jobDetails.coolantMode,
      profile,
      clearance: store.getState().jobDetails.clearance,
    });
    const operations = [...getOperations(), operation];
    setJob({ operations });
    const index = operations.length - 1;
    activeOperation = index;
    refresh(index);
    projectTree.showOperations(operations);
    projectTree.openBranch("operations");
    selectNode("operation", index);
    inspector.activateOperationTab("operation");
    operationKind.focus();
  } catch (error) {
    byId("geometry-status").textContent = error.message;
  }
}
try {
  materials.load();
} catch (error) {
  projectStatus.textContent = `Could not load saved materials: ${error.message}. Using the built-in materials.`;
  projectStatus.hidden = false;
}
renderStockMaterials();
try {
  postprocessors.load();
} catch (error) {
  projectStatus.textContent =
    `Could not load saved postprocessors: ${error.message}. Using the default LinuxCNC profile.`;
  projectStatus.hidden = false;
}
if (window.matchMedia("(max-width: 48rem)").matches) panels.setProjectVisible(false);
try {
  tools.load();
} catch (error) {
  projectStatus.textContent = `Could not load the tool library: ${error.message}.`;
  projectStatus.hidden = false;
}
let restored = false;
try {
  const savedProject = autosave.read();
  if (savedProject !== undefined) {
    const warning = restoreProject(savedProject);
    restored = true;
    if (warning) {
      projectStatus.textContent = warning.trim();
      projectStatus.hidden = false;
    }
  }
} catch (error) {
  showProjectStorageStatus(`Could not reopen the autosaved project: ${error.message}.`);
}
if (!restored) {
  store.reset();
  activeOperation = null;
  showProject("section", 0);
}
autosave.markSaved();
materials.subscribe((renamed) => {
  tools.remapMaterials(renamed);
  const { material } = currentStock();
  if (Object.hasOwn(renamed, material)) setStock({ ...currentStock(), material: renamed[material] ?? STOCK_MATERIALS[0] ?? "" });
  renderStockMaterials();
  refresh();
  queueProjectAutosave();
});
tools.subscribe(refreshLibraryTools);
postprocessors.subscribe(({ edited }) => {
  if (!edited) return;
  toolpaths.invalidatePost();
  queueProjectAutosave();
});
store.subscribe(queueProjectAutosave);
byId("project-tree").addEventListener("toggle", (event) => {
  if (event.target.matches("details")) queueProjectAutosave();
}, true);
resizeDrawing();
new ResizeObserver(resizeDrawing).observe(drawing);

// Read before the app starts, because startup can save projects and libraries.
function readStartup() {
  try {
    return readStartupRelease(localStorage, previousUseKeys);
  } catch (error) {
    console.warn("Could not read the Revolve version from browser storage.", error);
    return { dialog: null };
  }
}

function showStartupDialog() {
  if (startup.dialog === "welcome") openWelcome();
  else if (startup.dialog === "whats-new") showWhatsNewDialog(byId("whats-new-dialog"), startup.releases);
  else return;

  try {
    localStorage.setItem(SEEN_VERSION_KEY, APP_VERSION);
  } catch (error) {
    console.warn("Could not save the Revolve version to browser storage.", error);
  }
}

showStartupDialog();
