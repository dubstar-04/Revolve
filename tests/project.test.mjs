import assert from "node:assert/strict";
import test from "node:test";
import { STOCK_MATERIALS } from "../site/domain/material.mjs";
import { OPERATION_TYPES } from "../site/domain/operation-types.mjs";
import { DEFAULT_GRBLHAL_POSTPROCESSOR } from "../site/domain/postprocessor.mjs";
import { createProject, DEFAULT_JOB_DETAILS, PROJECT_FORMAT, readProject } from "../site/domain/project.mjs";
import { DEFAULT_TOOLS } from "../site/domain/tool-types.mjs";
import { loadToolLibrary, mergeTools, persistToolLibrary } from "../site/domain/tool.mjs";
import { readAutosavedProject, writeAutosavedProject } from "../site/services/project-files.mjs";

test("tool table import preserves existing tools and reserves free incoming numbers", () => {
  const saved = { ...DEFAULT_TOOLS.insert, id: "insert", number: 2, name: "Library insert" };
  const groove = { ...DEFAULT_TOOLS.groove, name: "Imported groove" };
  const incoming = [
    { ...groove, id: "groove", number: 2 },
    { ...groove, id: "other-groove", number: 3 },
    { ...saved, number: 5 },
  ];
  assert.deepEqual(mergeTools([saved], incoming), {
    tools: [saved, { ...groove, id: "groove", number: 1 }, incoming[1]],
    added: 2,
    renumbered: 1,
  });
  assert.throws(() => mergeTools([saved], [...incoming.slice(0, 2), { ...saved, number: 3 }]), /numbers must be unique/);
  assert.throws(() => mergeTools([saved], [{ ...groove, number: 5, width: 0 }]), /Imported tool 1: Insert width/);
  assert.throws(() => mergeTools([saved], [{ ...saved, name: "Different insert" }]), /same ID/);
});

test("default tools are persisted once and are not recreated after deletion", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const defaults = loadToolLibrary(storage);
  assert.equal(defaults.length, 5);
  assert.ok(defaults.every(({ id }) => id));
  persistToolLibrary(storage, [defaults[0]]);
  assert.deepEqual(loadToolLibrary(storage), [defaults[0]]);
  persistToolLibrary(storage, []);
  assert.deepEqual(loadToolLibrary(storage), []);
});

test("current projects round-trip through the pure project boundary", () => {
  const jobDetails = {
    name: "Spacer",
    maxSpindleSpeed: "1800",
    coolantMode: "mist",
    clearance: "4",
  };
  const postprocessor = {
    ...DEFAULT_GRBLHAL_POSTPROCESSOR,
    preambleGcode: "G40",
    endGcode: "G80\nM2",
  };
  const area = { back: -40, front: 2, inner: 13, outer: 20 };
  const part = { frontZ: 0, sections: [{
    length: "40", start: "26", end: "", innerStart: "10", innerEnd: "8",
    innerStartCorner: { type: "chamfer", size: "1" },
    innerEndCorner: { type: "fillet", size: "1" },
  }] };
  const project = createProject({
    jobDetails,
    stock: { diameter: "40", length: "80", material: "PTFE" },
    originMode: "chuck",
    originOffset: "2",
    part,
    operations: [{
      kind: "roughing", toolId: "finishing", machiningMode: "external", direction: "-Z", passOffset: 1.5, stockToLeave: 0.2,
      allowGrooving: false, area, coolantMode: "flood",
    }],
    postprocessorId: postprocessor.id,
    activeOperation: 0,
    branches: { job: false, part: true, operations: true },
    selected: { node: "job-properties" },
  });

  assert.equal(project.format, PROJECT_FORMAT);
  assert.equal(Object.hasOwn(project, "tools"), false);
  assert.equal(Object.hasOwn(project, "postprocessor"), false);
  const empty = readProject(createProject({
    ...project, operations: [], activeOperation: null, selected: { node: "none" },
  }));
  assert.deepEqual(empty.operations, []);
  assert.equal(empty.activeOperation, null);
  assert.deepEqual(empty.selected, { node: "none" });
  const unassignedOperations = [{ ...project.operations[0], toolId: null }];
  const unassigned = readProject(JSON.parse(JSON.stringify(createProject({
    ...project, operations: unassignedOperations,
  }))));
  assert.deepEqual(unassigned.operations, unassignedOperations);
  assert.throws(() => readProject({
    ...createProject({ ...project, operations: [], activeOperation: null, selected: { node: "none" } }),
    activeOperation: 0,
  }), /Active operation is out of range/);
  assert.throws(() => readProject({ ...project, version: project.version - 1 }), /Unsupported project/);
  const values = new Map([["revolve-tool-library", "saved tools"], ["revolve-postprocessors", "saved profiles"]]);
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(readAutosavedProject(storage), undefined);
  writeAutosavedProject(storage, JSON.stringify(project));
  assert.equal(values.get("revolve-tool-library"), "saved tools");
  assert.equal(values.get("revolve-postprocessors"), "saved profiles");
  assert.deepEqual(readProject(readAutosavedProject(storage)), {
    jobDetails,
    stock: { diameter: "40", length: "80", material: "PTFE" },
    originMode: "chuck",
    originOffset: "2",
    part,
    operations: [{
      kind: "roughing", toolId: "finishing", machiningMode: "external", direction: "-Z", passOffset: 1.5, stockToLeave: 0.2,
      allowGrooving: false, area, coolantMode: "flood",
    }],
    postprocessorId: postprocessor.id,
    activeOperation: 0,
    branches: { job: false, part: true, operations: true },
    selected: { node: "job-properties" },
  });
  assert.throws(() => readProject({ ...project, selected: { node: "tool", index: 0 } }),
    /Selected tree item is invalid/);
  assert.deepEqual(readProject({ ...project, selected: { node: "part" } }).selected, { node: "part" });
  assert.throws(() => readProject({ ...project, postprocessorId: postprocessor }), /postprocessor ID/);
  assert.throws(() => readProject({ ...project, jobDetails: { ...jobDetails, name: [] } }),
    /Job name must be text/);
  const missing = readProject({ ...project, stock: { ...project.stock, material: "Cast iron" } });
  assert.equal(missing.stock.material, STOCK_MATERIALS[0]);
  assert.equal(missing.missingMaterial, "Cast iron");
  assert.throws(() => readProject({
    ...project, stock: { ...project.stock, material: null },
  }), /Stock material is not supported/);
  assert.throws(() => readProject({
    ...project, part: { ...project.part, sections: [{ ...project.part.sections[0], innerStart: 10 }] },
  }), /innerStart must be text/);
  assert.throws(() => readProject({
    ...project, operations: [{ ...project.operations[0], coolantMode: "unknown" }],
  }), /coolant mode must be Off, Mist, or Flood/);
  assert.throws(() => readProject({
    ...project, operations: [{ ...project.operations[0], area: undefined }],
  }), /Operation 1 area must be an object/);
  assert.deepEqual(readProject({ ...project, selected: { node: "none" } }).selected, { node: "none" });
  const projectWithDrill = readProject({
    ...project,
    part: { ...project.part, frontZ: -2 },
    operations: [{
      ...OPERATION_TYPES.drilling.defaults,
      kind: "drilling", toolId: "drill", coolantMode: "off", peckDepth: 3,
      area: { back: -12, front: 0 },
    }],
  });
  assert.deepEqual(projectWithDrill.operations[0], {
    kind: "drilling", toolId: "drill", coolantMode: "off", peckDepth: 3,
    tipCompensation: false, retractMode: "full",
    reentryGapDiameters: 1, chipBreakRetractDiameters: 1,
    area: { back: -12, front: 0 },
  });
  projectWithDrill.operations[0].area.front = 2;
  assert.deepEqual(readProject(createProject(projectWithDrill)).operations[0].area, { back: -12, front: 2 });
});

test("projects validate and preserve Chamfer, Thread, and Part-off settings", () => {
  const source = createProject({
    jobDetails: DEFAULT_JOB_DETAILS,
    postprocessorId: DEFAULT_GRBLHAL_POSTPROCESSOR.id,
    branches: { job: true, part: true, operations: true },
    selected: { node: "operation", index: 0 },
    stock: { diameter: "40", length: "80", material: "Steel" },
    originMode: "stock",
    originOffset: "0",
    part: { frontZ: 0, sections: [{ length: "40", start: "26", end: "" }] },
    operations: [
      {
        kind: "chamfer", toolId: "insert", chamferSize: 1, chamferSide: "Front",
        passOffset: 0.25, coolantMode: "off", area: { back: 0, front: 0, inner: 13, outer: 13 },
      },
      {
        kind: "threading", toolId: "thread", threadStandard: "Metric", threadSize: "M10", thread: "M10 x 1.5",
        threadFit: "6g", pitch: 1.5, passOffset: 0.1, springPasses: 1, coolantMode: "off",
        area: { back: -40, front: 0, inner: 4.2, outer: 4.95 },
      },
      {
        ...OPERATION_TYPES.parting.defaults,
        kind: "parting", toolId: "blade", peckDepth: 0.5, retractMode: "partial", coolantMode: "off",
        chipBreakRetractWidths: 1.5,
        area: { back: -42, front: -40, inner: 0, outer: 20 },
      },
    ],
    activeOperation: 0,
  });
  const project = readProject(source);

  assert.deepEqual(project.operations, source.operations);
  assert.equal(project.operations[0].chamferSide, "Front");
  assert.deepEqual(readProject({
    ...source,
    operations: [{ ...source.operations[0], area: undefined, cornerIndex: 1 }],
  }).operations[0].area, { back: 0, front: 0, inner: 0, outer: 0 });
  assert.equal(project.operations[1].springPasses, 1);
  assert.equal(project.operations[2].chipBreakRetractWidths, 1.5);
  assert.throws(() => readProject({
    ...source,
    operations: [{ ...source.operations[2], toolId: 0 }],
  }), /tool ID/);
});
