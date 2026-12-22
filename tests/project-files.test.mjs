import assert from "node:assert/strict";
import test from "node:test";
import { downloadProjectFile, gcodeFilename, projectFilename, readProjectFile } from "../site/services/project-files.mjs";

test("project file service reads bounded JSON and downloads formatted project data", async () => {
  const project = { jobDetails: { name: " Test Job " } };
  assert.deepEqual(await readProjectFile({
    size: 20,
    text: async () => JSON.stringify(project),
  }), project);
  await assert.rejects(
    readProjectFile({ size: 2_000_001, text: async () => "{}" }),
    /exceeds the 2 MB limit/,
  );

  let blob;
  let revoke;
  let scheduledDelay;
  const link = { click() { this.clicked = true; } };
  downloadProjectFile(project, projectFilename(project.jobDetails.name), {
    documentRef: { createElement: () => link },
    urlApi: {
      createObjectURL: (value) => { blob = value; return "blob:project"; },
      revokeObjectURL: (url) => { revoke = url; },
    },
    schedule: (callback, delay) => { scheduledDelay = delay; callback(); },
  });

  assert.equal(link.href, "blob:project");
  assert.equal(link.download, "Test Job.json");
  assert.equal(link.clicked, true);
  assert.equal(blob.type, "application/json");
  assert.equal(await blob.text(), `${JSON.stringify(project, null, 2)}\n`);
  assert.equal(revoke, "blob:project");
  assert.equal(scheduledDelay, 1000);
  assert.equal(projectFilename("  "), "revolve-project.json");
  assert.equal(projectFilename("Part A/B: LH."), "Part A_B_ LH.json");
  assert.equal(projectFilename("CON"), "_CON.json");
});

test("G-code filenames use the safe job name and selected postprocessor extension", () => {
  assert.equal(gcodeFilename("  Part A/B: LH.  ", "ngc"), "Part A_B_ LH.ngc");
  assert.equal(gcodeFilename("CON", "nc"), "_CON.nc");
  assert.equal(gcodeFilename("  ", "nc"), "revolve-program.nc");
});
