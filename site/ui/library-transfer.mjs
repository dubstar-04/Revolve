import { createLibraryFile, readLibraryFile } from "../domain/library-file.mjs";
import { downloadProjectFile, readJsonFile } from "../services/project-files.mjs";

const byId = (id) => document.getElementById(id);
const count = (number, noun) => `${number} ${number === 1 ? noun : `${noun}s`}`;

// Exports all libraries to one file and imports them back through each model's merge.
export class LibraryTransfer {
  #fileInput = byId("import-libraries-file");
  #importButton = byId("import-libraries");
  #status = byId("libraries-status");
  #sources;

  constructor({ materials, tools, postprocessors }) {
    // Materials come first so imported tool presets can refer to imported materials.
    this.#sources = {
      materials: { library: materials, summary: ({ added }) => count(added, "material") },
      tools: {
        library: tools,
        summary: ({ added, renumbered }) => `${count(added, "tool")}${renumbered ? ` (${renumbered} renumbered)` : ""}`,
      },
      postprocessors: { library: postprocessors, summary: ({ added }) => count(added, "postprocessor") },
    };
    byId("export-libraries").addEventListener("click", () => this.#export());
    this.#importButton.addEventListener("click", () => this.#fileInput.click());
    this.#fileInput.addEventListener("change", () => this.#import());
  }

  #export() {
    try {
      const file = createLibraryFile(Object.fromEntries(
        Object.entries(this.#sources).map(([key, { library }]) => [key, library.exportList()]),
      ));
      downloadProjectFile(file, "revolve-libraries.json");
      this.#status.textContent = "";
    } catch (error) {
      this.#status.textContent = `Could not export libraries: ${error.message}`;
    }
  }

  async #import() {
    const [file] = this.#fileInput.files;
    this.#fileInput.value = "";
    if (!file) return;
    try {
      const lists = readLibraryFile(await readJsonFile(file, "Library file"));
      // Validate every library before saving any, so a bad file changes nothing.
      const merges = Object.entries(this.#sources)
        .filter(([key]) => lists[key] !== undefined)
        .map(([key, { library, summary }]) => {
          const merge = library.prepareMerge(lists[key]);
          return { apply: merge.apply, summary: summary(merge) };
        });
      if (!merges.length) throw new Error("The file contains no libraries.");
      for (const { apply } of merges) apply();
      this.#status.textContent = `Imported ${merges.map(({ summary }) => summary).join(", ")}.`;
    } catch (error) {
      this.#status.textContent = `Could not import libraries: ${error.message}`;
    }
    this.#importButton.focus();
  }
}
