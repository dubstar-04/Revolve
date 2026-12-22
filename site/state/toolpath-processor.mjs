import { applyJobSetup } from "../domain/job.mjs";
import { chamferCornerIndex, frontBoreContour } from "../domain/machining-area.mjs";
import { OPERATION_TYPES } from "../domain/operation-types.mjs";
import { operationArea, operationNames } from "../domain/operation.mjs";

const CANCELLED = "Processing was cancelled.";

// Plans, simulates and posts operations through the CAM engine and caches each operation's planned toolpath.
// Listeners receive one of these events:
//   { type: "status", message }  engine status text to show
//   { type: "busy" }             busy state, outdated operations or processing index changed
//   { type: "start", mode }      a request started; mode is "remaining-stock", "sequence" or "post"
//   { type: "progress" }         remaining stock changed while processing
//   { type: "finish", mode, current, error, result }  a request ended; stale replies have current false
//   { type: "cancel" }           the running request was cancelled
//   { type: "invalidate" }       planned toolpaths and the simulation were discarded
export class ToolpathProcessor {
  #engine;
  #getProfile;
  #getOperations;
  #getTool;
  #getJobDetails;
  #getStockMaterial;
  #getPostprocessor;
  #areaError;
  #listeners = new Set();
  // The store replaces an operation object when it is edited, so planned moves are cached per object.
  #planned = new WeakMap();
  #revision = 0;
  #run;
  #request;
  #mode;
  #indexes = [];
  #unplanned = [];
  #postKey;
  #processingIndex;
  #stockFrames = [];
  #stockProgress = [];
  #simulation;

  constructor({
    engine, getProfile, getOperations, getTool, getJobDetails, getStockMaterial, getPostprocessor, areaError,
  }) {
    this.#engine = engine;
    this.#getProfile = getProfile;
    this.#getOperations = getOperations;
    this.#getTool = getTool;
    this.#getJobDetails = getJobDetails;
    this.#getStockMaterial = getStockMaterial;
    this.#getPostprocessor = getPostprocessor;
    this.#areaError = areaError;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get processingIndex() {
    return this.#processingIndex;
  }

  get simulation() {
    return this.#simulation;
  }

  isBusy() {
    return this.#request !== undefined;
  }

  // True while a request for the current revision is running, so its status message still applies.
  hasCurrentRequest() {
    return this.#request !== undefined && this.#request === this.#revision;
  }

  // True when the whole job can be simulated or posted now.
  canSimulate() {
    return this.#getOperations().length > 0 && this.#request === undefined && !!this.#getProfile();
  }

  isOutdated(index) {
    const operation = this.#getOperations()[index];
    return !!operation && !this.#planned.has(operation);
  }

  countOutdated() {
    return this.#outdatedIndexes().length;
  }

  hasOutdated() {
    return this.countOutdated() > 0;
  }

  plannedPath(index) {
    const operation = this.#getOperations()[index];
    return (operation && this.#planned.get(operation)?.path) ?? [];
  }

  // Show the requested operation's stock, or the latest completed stock before it.
  stockFrame(operationIndex) {
    const progress = this.#stockProgress;
    const frame = progress[operationIndex]?.after
      ?? progress[operationIndex]?.before
      ?? this.#stockFrames[operationIndex];
    if (frame) return frame;
    for (let index = operationIndex - 1; index >= 0; index--) {
      const previous = progress[index]?.after ?? this.#stockFrames[index];
      if (previous) return previous;
    }
  }

  // Simulated stock at a timeline position.
  simulationFrame(position) {
    return this.#simulation?.frames.findLast((frame) => frame.position <= position);
  }

  // Without an index, the change affects every operation's toolpath.
  invalidate(index) {
    this.#revision++;
    if (index === undefined) this.#planned = new WeakMap();
    this.#processingIndex = undefined;
    this.#stockFrames.length = Math.min(this.#stockFrames.length, index ?? 0);
    this.#clearSimulation();
    this.#emit({ type: "invalidate" });
    this.#setStatus("", { severity: "info" });
    this.#emit({ type: "busy" });
  }

  // A postprocessor change makes a running post request stale.
  invalidatePost() {
    if (this.#mode === "post") this.#revision++;
  }

  processOperation(index) {
    if (this.isOutdated(index)) this.#processOperations([index], index);
  }

  processAll() {
    const indexes = this.#outdatedIndexes();
    this.#processOperations(
      indexes,
      this.#getOperations().length - 1,
      `Processing ${indexes.length} operation${indexes.length === 1 ? "" : "s"}…`,
    );
  }

  simulate() {
    this.#requestSequence("sequence");
  }

  post() {
    this.#requestSequence("post");
  }

  cancel() {
    if (this.#request === undefined) return;
    this.#run = undefined;
    this.#engine.cancel(CANCELLED);
    this.#request = undefined;
    this.#mode = undefined;
    this.#processingIndex = undefined;
    this.#revision++;
    this.#stockProgress = [];
    this.#emit({ type: "cancel" });
    this.#setStatus(CANCELLED, { severity: "info" });
    this.#emit({ type: "busy" });
  }

  #emit(event) {
    for (const listener of this.#listeners) listener(event);
  }

  #setStatus(message, { severity, details, operationIndex } = {}) {
    this.#emit({ type: "status", message, severity, details, operationIndex });
  }

  #outdatedIndexes() {
    return this.#getOperations().flatMap((operation, index) => this.#planned.has(operation) ? [] : [index]);
  }

  #clearSimulation() {
    this.#simulation = undefined;
    this.#stockProgress = [];
  }

  #operationInput(index, name) {
    const operation = { ...this.#getOperations()[index] };
    const tool = this.#getTool(operation.toolId);
    if (!tool && operation.toolId) {
      this.#setStatus(
        `Tool "${operation.toolId}" is missing. Import its library or select another tool.`,
        { severity: "error", operationIndex: index },
      );
      return undefined;
    }
    if (!OPERATION_TYPES[operation.kind].toolKinds.includes(tool?.kind)) {
      this.#setStatus("Select a compatible tool before simulating or posting.", { severity: "error", operationIndex: index });
      return undefined;
    }
    const error = this.#areaError(operation);
    if (error) {
      this.#setStatus(error, { severity: "error", operationIndex: index });
      return undefined;
    }
    if (operation.kind === "chamfer") {
      const { points, sectionChamfers } = this.#getProfile();
      operation.cornerIndex = chamferCornerIndex(points, operation, sectionChamfers);
    } else {
      operation.containmentArea = operationArea(operation, tool);
    }
    let configured;
    try {
      configured = applyJobSetup(operation, tool, this.#getJobDetails(), this.#getStockMaterial());
    } catch (error) {
      this.#setStatus(error.message, { severity: "error", operationIndex: index });
      return undefined;
    }
    if (configured.tool.kind === "insert") {
      configured.tool.code = configured.tool.code.trim().toUpperCase();
    }
    return { name, operation: configured.operation, tool: configured.tool };
  }

  #processOperations(indexes, last, message) {
    const operations = this.#getOperations();
    if (this.#request !== undefined || !this.#getProfile() || !indexes.length) return;
    const names = operationNames(operations);
    const items = [];
    for (let index = 0; index <= last; index++) {
      const planned = this.#planned.get(operations[index]);
      if (!indexes.includes(index) && !planned) continue;
      const item = this.#operationInput(index, names[index]);
      if (!item) return;
      items.push({ ...item, index, plan: planned?.plan });
    }
    this.#start({ operations: items }, "remaining-stock", message ?? `Processing ${names[last]}…`);
  }

  #requestSequence(mode) {
    if (!this.canSimulate()) return;
    const operations = this.#getOperations();
    const postKey = mode === "post" ? JSON.stringify(this.#getPostprocessor()) : undefined;
    const items = operationNames(operations).map((name, index) => {
      const item = this.#operationInput(index, name);
      const cached = this.#planned.get(operations[index]);
      return item && {
        ...item, index, plan: cached?.plan,
        motionLines: cached?.post?.key === postKey ? cached?.post?.lines : undefined,
      };
    });
    if (items.some((item) => !item)) return;
    this.#start(
      { operations: items },
      mode,
      mode === "post" ? "Generating G-code…" : `Simulating ${operations.length} operations in order…`,
      postKey,
    );
  }

  #start(payload, mode, message, postKey) {
    const postprocessor = this.#getPostprocessor();
    if (!postprocessor) {
      this.#setStatus(
        "The selected postprocessor is missing. Import its library or choose another in Job properties.",
        { severity: "error" },
      );
      return;
    }
    if (mode !== "post") this.#clearSimulation();
    this.#request = this.#revision;
    this.#mode = mode;
    this.#indexes = payload.operations.map((item, position) => item.index ?? position);
    this.#unplanned = payload.operations.flatMap((item, position) => item.plan ? [] : [this.#indexes[position]]);
    this.#postKey = postKey;
    this.#processingIndex = this.#unplanned[0];
    const run = {};
    this.#run = run;
    this.#emit({ type: "start", mode });
    this.#emit({ type: "busy" });
    this.#setStatus(message, { severity: "progress" });
    let reply;
    try {
      const profile = this.#getProfile();
      const { points, sectionChamfers, stockRadius, stockLength, originZ } = profile;
      reply = this.#engine.run({
        profile: { points, sectionChamfers, bore: frontBoreContour(profile), stockRadius, stockLength, originZ },
        postprocessor,
        previewOnly: mode !== "post",
        stockOnly: mode === "remaining-stock",
        postOnly: mode === "post",
        ...payload,
      }, (progress) => {
        if (this.#run === run) this.#updateProgress(progress);
      });
    } catch (error) {
      this.#finish(error);
      return;
    }
    reply.then(
      (result) => { if (this.#run === run) this.#finish(undefined, result); },
      (error) => { if (this.#run === run) this.#finish(error); },
    );
  }

  #updateProgress(progress) {
    if (this.#request !== this.#revision) return;
    if (progress.phase === "planning" && Number.isInteger(progress.operationIndex)) {
      this.#processingIndex = progress.operationIndex;
      this.#emit({ type: "busy" });
      this.#emit({
        type: "progress",
        phase: "planning",
        mode: this.#mode,
        operationIndex: progress.operationIndex,
      });
      return;
    }
    if (progress.phase === "working") {
      this.#processingIndex = undefined;
      this.#emit({ type: "busy" });
      this.#emit({ type: "progress", phase: "working", mode: this.#mode });
      return;
    }
    if (this.#mode !== "remaining-stock" || !Number.isInteger(progress.operationIndex)
        || !["before", "after"].includes(progress.phase)) return;
    const { operationIndex, phase } = progress;
    this.#stockProgress[operationIndex] = { ...this.#stockProgress[operationIndex], [phase]: progress };
    this.#processingIndex = this.#unplanned.find(
      (index) => phase === "before" ? index >= operationIndex : index > operationIndex,
    );
    this.#emit({ type: "busy" });
    this.#emit({ type: "progress" });
  }

  // A reply for an older revision only ends the request; its results are discarded.
  #finish(error, result) {
    const current = this.#request === this.#revision;
    const mode = this.#mode;
    const operationIndex = this.#processingIndex;
    const message = error?.message ?? error;
    const details = error?.details;
    this.#run = undefined;
    this.#request = undefined;
    this.#mode = undefined;
    this.#processingIndex = undefined;
    this.#stockProgress = [];
    if (current && !error) this.#applyResult(mode, result);
    if (current) {
      this.#setStatus(message || (mode === "post" ? "G-code ready." : "Toolpath ready."), {
        severity: message ? "error" : "success",
        details,
        operationIndex: message ? operationIndex : undefined,
      });
    }
    this.#emit({ type: "finish", mode, current, error: message, result });
    this.#emit({ type: "busy" });
  }

  #applyResult(mode, result) {
    const operations = this.#getOperations();
    this.#indexes.forEach((index, position) => {
      const operation = operations[index];
      const plan = result.operationPlans[position];
      let cached = this.#planned.get(operation);
      if (!cached) {
        const [dx, dz] = plan.reference;
        const atReference = ([x, z]) => [x + dx, z + dz];
        cached = {
          plan,
          path: plan.moves.map(({ start, end, rapid }) => ({
            start: atReference(start), end: atReference(end), rapid,
          })),
        };
        this.#planned.set(operation, cached);
      }
      if (mode === "post") {
        cached.post = { key: this.#postKey, lines: result.motionLines[position] };
      }
    });
    if (mode === "sequence") {
      this.#simulation = result;
      this.#stockFrames = result.frames.filter((frame) => frame.operationComplete);
    } else if (mode === "remaining-stock") {
      this.#stockFrames = [];
      for (const frame of result.stockFrames) this.#stockFrames[frame.operationIndex] = frame;
    }
  }
}
