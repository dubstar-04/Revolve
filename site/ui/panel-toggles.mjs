// The collapsible project, properties and timeline panels, and the project menu.
export class PanelToggles {
  #byId;

  constructor(byId, onResize) {
    this.#byId = byId;
    const projectPanel = byId("project-panel");
    const inspectorPanel = byId("inspector-panel");
    byId("toggle-project").addEventListener("click", () => {
      this.setProjectVisible(projectPanel.classList.contains("panel-collapsed"));
      onResize();
    });
    byId("toggle-inspector").addEventListener("click", () => {
      this.setInspectorVisible(inspectorPanel.classList.contains("panel-collapsed"));
      onResize();
    });
    byId("toggle-simulation").addEventListener("click", () => this.#toggleSimulation());
    this.#attachProjectMenu(byId("project-menu"));
  }

  setProjectVisible(visible) {
    this.#setPanelVisible({
      panel: "project-panel", content: "project-content", toggle: "toggle-project",
      collapsedClass: "project-collapsed", name: "project",
    }, visible);
  }

  setInspectorVisible(visible) {
    this.#setPanelVisible({
      panel: "inspector-panel", content: "properties-content", toggle: "toggle-inspector",
      collapsedClass: "inspector-collapsed", name: "properties",
    }, visible);
  }

  #setPanelVisible({ panel, content, toggle, collapsedClass, name }, visible) {
    const panelElement = this.#byId(panel);
    const toggleButton = this.#byId(toggle);
    panelElement.classList.toggle("panel-collapsed", !visible);
    this.#byId(content).inert = !visible;
    panelElement.parentElement.classList.toggle(collapsedClass, !visible);
    const label = visible ? `Collapse ${name} panel` : `Show ${name} panel`;
    toggleButton.setAttribute("aria-expanded", String(visible));
    toggleButton.setAttribute("aria-label", label);
    toggleButton.title = label;
  }

  #toggleSimulation() {
    const dock = this.#byId("simulation-dock");
    const toggle = this.#byId("toggle-simulation");
    const visible = dock.classList.contains("panel-collapsed");
    dock.classList.toggle("panel-collapsed", !visible);
    this.#byId("simulation-toolbar").inert = !visible;
    const label = visible ? "Collapse timeline panel" : "Show timeline panel";
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  #attachProjectMenu(menu) {
    const summary = menu.querySelector("summary");
    menu.addEventListener("click", (event) => {
      const action = event.target.closest("button");
      if (!action) return;
      menu.open = false;
      if (["save-project", "toggle-theme"].includes(action.id)) summary.focus();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      menu.open = false;
      summary.focus();
    });
    document.addEventListener("click", (event) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  }
}
