// Runs the LibLathe CAM engine in a web worker and matches each reply to its request.
export class LatheEngine {
  #WorkerConstructor;
  #worker;
  #nextId = 0;
  #pending = new Map();

  constructor(WorkerConstructor = Worker) {
    this.#WorkerConstructor = WorkerConstructor;
  }

  // Resolves with the tool outline the engine draws for `toolGeometry`.
  outline(toolGeometry) {
    return this.#request((id) => ({ outlineId: id, toolGeometry }));
  }

  // Plans, simulates or posts a job. `onProgress` receives stock progress while it runs.
  run(payload, onProgress) {
    return this.#request((id) => ({ ...payload, requestId: id }), onProgress);
  }

  // Stops all work in progress; pending requests reject with `message`.
  cancel(message = "Processing was cancelled.") {
    this.#stop(message);
  }

  #request(message, onProgress) {
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, onProgress });
      try {
        this.#start().postMessage(message(id));
      } catch (error) {
        this.#pending.delete(id);
        reject(error);
      }
    });
  }

  #start() {
    if (this.#worker) return this.#worker;
    const worker = new this.#WorkerConstructor(new URL("../engine/worker.mjs", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => this.#receive(data);
    worker.onerror = (event) => this.#stop(event.message || "Could not start the LibLathe worker.");
    this.#worker = worker;
    return worker;
  }

  #receive({ outlineId, requestId, progress, error, result }) {
    const id = outlineId ?? requestId;
    const pending = this.#pending.get(id);
    if (!pending) return;
    if (progress) {
      pending.onProgress?.(progress);
      return;
    }
    this.#pending.delete(id);
    if (error) {
      const failure = new Error(error.message);
      failure.details = error.details;
      pending.reject(failure);
    } else pending.resolve(result);
  }

  #stop(message) {
    this.#worker?.terminate();
    this.#worker = undefined;
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const { reject } of pending) reject(new Error(message));
  }
}
