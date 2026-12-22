import { downloadFile, gcodeFilename } from "../services/project-files.mjs";
import { gcodeLineHtml } from "./gcode-syntax.mjs";

const byId = (id) => document.getElementById(id);
const SYNTAX_STORAGE_KEY = "revolve-gcode-syntax";

// Shows posted G-code for review, lets the user search it, switch postprocessor, and download it.
export class GcodePreviewDialog {
  #dialog = byId("gcode-preview-dialog");
  #name = byId("gcode-preview-filename");
  #postprocessor = byId("gcode-preview-postprocessor");
  #content = byId("gcode-preview-content");
  #status = byId("gcode-preview-status");
  #confirmDownload = byId("confirm-gcode-download");
  #syntaxToggle = byId("gcode-syntax-toggle");
  #search = byId("gcode-search");
  #searchCount = byId("gcode-search-count");
  #previousMatch = byId("gcode-search-previous");
  #nextMatch = byId("gcode-search-next");
  #extension;
  #code = "";
  #lines = [];
  #matches = [];
  #currentMatch = -1;

  // `onPostprocessorChange(id)` may throw to report an error in the dialog.
  // `onStatus(message)` reports the download outcome after the dialog closes.
  constructor({ onPostprocessorChange, onStatus }) {
    this.#postprocessor.addEventListener("change", () => {
      this.#confirmDownload.disabled = true;
      this.#setCode("");
      try {
        onPostprocessorChange(this.#postprocessor.value);
      } catch (error) {
        this.#status.textContent = error.message;
      }
    });
    this.#confirmDownload.addEventListener("click", () => {
      if (!this.#name.reportValidity()) return;
      const filename = gcodeFilename(this.#name.value, this.#extension);
      this.#dialog.close();
      try {
        downloadFile(new Blob([this.#code], { type: "text/plain" }), filename);
        onStatus(`Started downloading ${filename}.`);
      } catch (error) {
        onStatus(`Could not download G-code: ${error.message}`);
      }
    });
    this.#syntaxToggle.addEventListener("click", () => {
      this.#setSyntaxColours(this.#syntaxToggle.getAttribute("aria-pressed") !== "true", true);
    });
    this.#setSyntaxColours(this.#readSyntaxPreference(), false);
    this.#search.addEventListener("input", () => this.#find());
    this.#search.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.#step(event.shiftKey ? -1 : 1);
    });
    this.#previousMatch.addEventListener("click", () => this.#step(-1));
    this.#nextMatch.addEventListener("click", () => this.#step(1));
    this.#dialog.addEventListener("keydown", (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      this.#search.focus();
      this.#search.select();
    });
  }

  get isOpen() {
    return this.#dialog.open;
  }

  setStatus(message) {
    this.#status.textContent = message;
  }

  // Disables switching postprocessor while new G-code is generated.
  setBusy(busy) {
    this.#postprocessor.disabled = busy;
  }

  show(code, { postprocessor: { id, extension }, postprocessors, jobName }) {
    this.#extension = extension;
    if (!this.isOpen) {
      this.#name.value = gcodeFilename(jobName, extension).slice(0, -(extension.length + 1));
      this.#postprocessor.replaceChildren(...postprocessors.map(({ name, id }) => new Option(name, id)));
      this.#search.value = "";
    }
    this.#postprocessor.value = id;
    this.#status.textContent = "";
    this.#confirmDownload.disabled = false;
    this.#setCode(`${code}\n`);
    if (!this.isOpen) this.#dialog.showModal();
    this.#content.scrollTo(0, 0);
  }

  #setCode(code) {
    this.#code = code;
    this.#lines = code ? code.replace(/\n$/, "").split("\n") : [];
    this.#content.innerHTML = this.#lines.map((line) => `<span class="gcode-line">${gcodeLineHtml(line)}</span>`).join("");
    this.#find(false);
  }

  #find(reveal = true) {
    const query = this.#search.value.toLowerCase();
    this.#matches = [];
    if (query) {
      this.#lines.forEach((line, lineIndex) => {
        const text = line.toLowerCase();
        for (let start = text.indexOf(query); start >= 0; start = text.indexOf(query, start + query.length)) {
          this.#matches.push({ lineIndex, start, end: start + query.length });
        }
      });
    }
    this.#currentMatch = this.#matches.length ? 0 : -1;
    CSS.highlights?.set("gcode-match", new Highlight(...this.#matches.map((match) => this.#range(match))));
    this.#showMatch(reveal);
  }

  #step(direction) {
    if (!this.#matches.length) return;
    this.#currentMatch = (this.#currentMatch + direction + this.#matches.length) % this.#matches.length;
    this.#showMatch(true);
  }

  #showMatch(reveal) {
    const total = this.#matches.length;
    const match = this.#matches[this.#currentMatch];
    this.#searchCount.textContent = !this.#search.value ? "" : total ? `${this.#currentMatch + 1} of ${total}` : "No matches";
    this.#previousMatch.disabled = this.#nextMatch.disabled = total < 2;
    const range = match && this.#range(match);
    CSS.highlights?.set("gcode-current-match", new Highlight(...(range ? [range] : [])));
    if (!reveal || !range) return;
    const line = this.#content.children[match.lineIndex];
    this.#content.scrollTop = line.offsetTop - (this.#content.clientHeight - line.offsetHeight) / 2;
    const box = range.getBoundingClientRect();
    const view = this.#content.getBoundingClientRect();
    if (box.left < view.left + 48 || box.right > view.right - 16) {
      this.#content.scrollLeft += box.left - view.left - view.width / 2;
    }
  }

  // Maps a match in the plain line text onto the highlighted text nodes.
  #range({ lineIndex, start, end }) {
    const range = document.createRange();
    const walker = document.createTreeWalker(this.#content.children[lineIndex], NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const next = offset + node.length;
      if (start >= offset && start <= next) range.setStart(node, start - offset);
      if (end >= offset && end <= next) {
        range.setEnd(node, end - offset);
        break;
      }
      offset = next;
    }
    return range;
  }

  #readSyntaxPreference() {
    try {
      return localStorage.getItem(SYNTAX_STORAGE_KEY) !== "off";
    } catch {
      return true;
    }
  }

  #setSyntaxColours(enabled, save) {
    this.#content.classList.toggle("gcode-plain", !enabled);
    this.#syntaxToggle.setAttribute("aria-pressed", String(enabled));
    this.#syntaxToggle.title = `Turn syntax colours ${enabled ? "off" : "on"}`;
    if (!save) return;
    try {
      localStorage.setItem(SYNTAX_STORAGE_KEY, enabled ? "on" : "off");
    } catch (error) {
      console.warn("Unable to save the G-code colour preference.", error);
    }
  }
}
