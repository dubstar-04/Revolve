import { operationNames } from "../domain/operation.mjs";
import { GcodePreviewDialog } from "./gcode-preview-dialog.mjs";
import { NotificationToast } from "./notification-toast.mjs";
import { SimulationTimeline } from "./simulation-timeline.mjs";

const byId = (id) => document.getElementById(id);

// Presents ToolpathProcessor results: notifications, the simulation timeline, the selected operation's
// toolpath and remaining stock, and the G-code preview.
export class ToolpathView {
  #processor;
  #getOperations;
  #getSelection;
  #getPostprocessor;
  #getPostprocessors;
  #getJobDetails;
  #setActiveOperation;
  #redraw;
  #notification;
  #timeline;
  #gcodeDialog;
  #previewMoves = [];
  #stockViewOperation;
  // Set while a post request was started from the open G-code preview.
  #refreshingDialog = false;

  constructor({
    processor, simulateSequence, getOperations, getSelection,
    getPostprocessor, getPostprocessors, usePostprocessor, getJobDetails, setActiveOperation, redraw,
  }) {
    this.#processor = processor;
    this.#getOperations = getOperations;
    this.#getSelection = getSelection;
    this.#getPostprocessor = getPostprocessor;
    this.#getPostprocessors = getPostprocessors;
    this.#getJobDetails = getJobDetails;
    this.#setActiveOperation = setActiveOperation;
    this.#redraw = redraw;
    this.#notification = new NotificationToast({ onCancel: () => this.#processor.cancel() });
    this.#timeline = new SimulationTimeline({
      playButton: simulateSequence,
      range: byId("simulation-timeline"),
      output: byId("simulation-position"),
      segments: byId("simulation-segments"),
      previousButton: byId("simulation-previous"),
      nextButton: byId("simulation-next"),
      speed: byId("simulation-speed"),
      onRequestSimulation: () => this.#requestSimulation("sequence"),
      onPositionChange: (position) => this.#renderTimelinePosition(position),
    });
    this.#gcodeDialog = new GcodePreviewDialog({
      onPostprocessorChange: (id) => {
        usePostprocessor(id);
        this.#requestSimulation("post");
        this.#gcodeDialog.setBusy(processor.isBusy());
        this.#gcodeDialog.setStatus(this.#notification.text);
      },
      onStatus: (message) => { this.#notification.show({ message, severity: "info" }); },
    });
    byId("download-gcode").addEventListener("click", () => this.#requestSimulation("post"));
    processor.subscribe((event) => this.#handle(event));
  }

  select(node, index) {
    const operations = this.#getOperations();
    const selected = node === "operation" && !!operations[index];
    if (this.#processor.simulation) this.#timeline.resetPosition();
    this.#stockViewOperation = selected ? index : operations.length - 1;
    this.#previewMoves = selected ? this.#processor.plannedPath(index) : [];
  }

  getDrawingState() {
    const position = this.#timeline.position;
    const simulation = this.#processor.simulation;
    const stockOperation = this.#stockViewOperation;
    return {
      previewMoves: this.#previewMoves,
      simulation,
      frame: Number.isInteger(stockOperation)
        ? this.#processor.stockFrame(stockOperation)
        : this.#processor.simulationFrame(position),
      toolPosition: simulation && stockOperation === undefined ? position : undefined,
    };
  }

  #handle(event) {
    switch (event.type) {
      case "status":
        this.#notification.show({ ...event, operationName: this.#operationName(event.operationIndex) });
        break;
      case "invalidate":
        this.#timeline.clear();
        this.#restoreSelection();
        break;
      case "start":
        this.#start(event.mode);
        break;
      case "progress":
        if (event.phase === "planning") {
          const name = this.#operationName(event.operationIndex);
          this.#notification.show({
            message: name ? `Planning ${name}…` : "Planning toolpaths…",
            severity: "progress",
          });
        } else if (event.phase === "working") {
          const message = event.mode === "post" ? "Generating G-code…" : "Simulating toolpaths…";
          this.#notification.show({ message, severity: "progress" });
        }
        this.#redraw();
        break;
      case "finish":
        this.#finish(event);
        break;
      case "cancel":
        this.#cancel();
        break;
    }
  }

  #operationName(index) {
    return Number.isInteger(index) ? operationNames(this.#getOperations())[index] : undefined;
  }

  #restoreSelection() {
    const { node, index } = this.#getSelection() ?? {};
    this.select(node, index);
  }

  #requestSimulation(mode) {
    if (!this.#processor.canSimulate()) return;
    const outdated = this.#processor.countOutdated();
    if (outdated) {
      this.#notification.show({
        message: `${outdated} operation${outdated === 1 ? " is" : "s are"} outdated.`,
        severity: "warning",
        action: {
          label: mode === "post" ? "Process and post" : "Process and simulate",
          run: () => this.#runSimulation(mode),
        },
      });
      return;
    }
    this.#runSimulation(mode);
  }

  #runSimulation(mode) {
    if (!this.#processor.canSimulate()) return;
    if (mode === "post") this.#processor.post();
    else this.#processor.simulate();
  }

  #start(mode) {
    const selection = this.#getSelection();
    if (mode === "post") this.#timeline.resetPosition();
    else this.#timeline.clear();
    if (mode !== "sequence") {
      this.#stockViewOperation = selection.node === "operation" ? selection.index : this.#getOperations().length - 1;
    }
    this.#refreshingDialog = mode === "post" && this.#gcodeDialog.isOpen;
    this.#redraw();
    this.#timeline.setBusy(true);
  }

  #finish({ mode, current, error, result }) {
    const refreshOnly = this.#refreshingDialog;
    this.#refreshingDialog = false;
    if (refreshOnly) this.#gcodeDialog.setBusy(false);
    this.#timeline.setBusy(false);
    if (!current || error) this.#redraw();
    if (!current) return;
    if (refreshOnly && this.#gcodeDialog.isOpen) this.#gcodeDialog.setStatus(this.#notification.text);
    if (error) return;
    if (mode === "sequence") {
      this.#timeline.setSequence(this.#processor.simulation.moves, operationNames(this.#getOperations()));
      this.#timeline.play();
      return;
    }
    this.#restoreSelection();
    this.#redraw();
    if (mode === "post" && (!refreshOnly || this.#gcodeDialog.isOpen)) this.#showGcode(result.gcode);
  }

  #cancel() {
    this.#refreshingDialog = false;
    this.#restoreSelection();
    this.#timeline.setBusy(false);
    this.#gcodeDialog.setBusy(false);
    if (this.#gcodeDialog.isOpen) this.#gcodeDialog.setStatus("Processing was cancelled.");
    this.#redraw();
  }

  #showGcode(code) {
    if (!code) {
      this.#notification.show({ message: "No G-code was generated.", severity: "info" });
      if (this.#gcodeDialog.isOpen) this.#gcodeDialog.setStatus(this.#notification.text);
      return;
    }
    this.#gcodeDialog.show(code, {
      postprocessor: this.#getPostprocessor(),
      postprocessors: this.#getPostprocessors(),
      jobName: this.#getJobDetails().name,
    });
  }

  #renderTimelinePosition(position) {
    const simulation = this.#processor.simulation;
    if (!simulation) return;
    this.#stockViewOperation = undefined;
    const moveIndex = Math.min(Math.floor(position), simulation.moves.length - 1);
    const move = simulation.moves[moveIndex];
    if (move) {
      this.#setActiveOperation(move.operationIndex);
      this.#previewMoves = simulation.moves.filter((entry) => entry.operationIndex === move.operationIndex);
    }
    this.#redraw();
  }
}
