import { Tabs } from "./tabs.mjs";

const byId = (id) => document.getElementById(id);

// The Libraries dialog: a tabbed browser plus one editor or confirmation pane shown at a time.
export class LibraryDialog {
  #dialog = byId("library-dialog");
  #browser = byId("library-browser");
  #title = byId("library-title");
  #tabList = byId("library-tabs");
  #panes = [...this.#dialog.querySelectorAll(":scope > .library-pane")];
  #tabHandlers = new Map();
  #cancelHandlers = new Map();
  #current = this.#browser;
  #tabs = new Tabs(this.#tabList, (id) => this.#tabHandlers.get(id)?.());

  constructor() {
    this.#dialog.addEventListener("cancel", (event) => {
      if (this.#current === this.#browser) return;
      event.preventDefault();
      this.#cancelHandlers.get(this.#current)?.();
    });
  }

  // True while the dialog is open on its tabbed browser rather than an editor pane.
  get isBrowsing() {
    return this.#dialog.open && this.#current === this.#browser;
  }

  open(tabId, { picking = false } = {}) {
    this.#title.textContent = picking ? "Select tool" : "Libraries";
    this.#tabList.hidden = picking;
    for (const button of this.#dialog.querySelectorAll(".library-transfer")) button.hidden = picking;
    byId("libraries-status").textContent = "";
    this.showBrowser();
    this.#tabs.activate(tabId);
    this.#dialog.showModal();
  }

  close() {
    this.#dialog.close();
  }

  showPane(pane, headingId) {
    this.#current = pane;
    for (const each of this.#panes) each.hidden = each !== pane;
    this.#dialog.setAttribute("aria-labelledby", headingId);
    this.#dialog.removeAttribute("aria-describedby");
  }

  showBrowser() {
    this.showPane(this.#browser, "library-title");
  }

  describeBy(id) {
    this.#dialog.setAttribute("aria-describedby", id);
  }

  onShowTab(tabId, handler) {
    this.#tabHandlers.set(tabId, handler);
  }

  // Runs `handler` instead of closing the dialog when Escape is pressed on `pane`.
  onCancel(pane, handler) {
    this.#cancelHandlers.set(pane, handler);
  }

  onClose(handler) {
    this.#dialog.addEventListener("close", handler);
  }
}
