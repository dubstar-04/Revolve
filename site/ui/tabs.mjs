// Accessible tab list: click or arrow keys switch tabs and show the panel each tab controls.
export class Tabs {
  #tabs;
  #onActivate;

  constructor(tabList, onActivate) {
    this.#tabs = [...tabList.querySelectorAll('[role="tab"]')];
    this.#onActivate = onActivate;
    tabList.addEventListener("click", (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (tab) this.activate(tab.id);
    });
    tabList.addEventListener("keydown", (event) => this.#onKeydown(event));
  }

  activate(id, focus = false) {
    for (const tab of this.#tabs) {
      const selected = tab.id === id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
      if (selected && focus) tab.focus();
    }
    this.#onActivate?.(id);
  }

  #onKeydown(event) {
    const tabs = this.#tabs;
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const index = tabs.indexOf(tab);
    let next;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    this.activate(tabs[next].id, true);
  }
}
