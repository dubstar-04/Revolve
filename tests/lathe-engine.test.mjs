import assert from "node:assert/strict";
import test from "node:test";
import { LatheEngine } from "../site/services/lathe-engine.mjs";

class FakeWorker {
  constructor(url, options) {
    Object.assign(this, { url, options, messages: [] });
    FakeWorker.instance = this;
  }

  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
}

test("lathe engine matches replies and progress to their requests", async () => {
  const engine = new LatheEngine(FakeWorker);
  const progress = [];
  const run = engine.run({ operations: [] }, (update) => progress.push(update));
  const outline = engine.outline({ kind: "drill" });
  const worker = FakeWorker.instance;
  const [runMessage, outlineMessage] = worker.messages;

  worker.onmessage({ data: { outlineId: outlineMessage.outlineId, result: "shape" } });
  worker.onmessage({ data: { requestId: runMessage.requestId, progress: { phase: "before" } } });
  worker.onmessage({
    data: {
      requestId: runMessage.requestId,
      error: { message: "Plan failed.", details: "RuntimeError: Plan failed.\ntraceback detail" },
    },
  });

  assert.equal(worker.url.href.endsWith("/site/engine/worker.mjs"), true);
  assert.deepEqual(worker.options, { type: "module" });
  assert.deepEqual(outlineMessage.toolGeometry, { kind: "drill" });
  assert.equal(await outline, "shape");
  await assert.rejects(run, (error) => {
    assert.match(error.message, /Plan failed/);
    assert.equal(error.details, "RuntimeError: Plan failed.\ntraceback detail");
    return true;
  });
  assert.deepEqual(progress, [{ phase: "before" }]);
});

test("lathe engine rejects pending work and restarts after a worker error", async () => {
  const engine = new LatheEngine(FakeWorker);
  const pending = engine.run({});
  const failed = FakeWorker.instance;
  failed.onerror({ message: "worker failed" });

  await assert.rejects(pending, /worker failed/);
  assert.equal(failed.terminated, true);
  engine.outline({});
  assert.notEqual(FakeWorker.instance, failed);
});
