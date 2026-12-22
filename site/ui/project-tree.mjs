import { operationNames } from "../domain/operation.mjs";

function nodeButton(node, index, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.node = node;
  button.dataset.index = index;
  button.textContent = label;
  return button;
}

// Icons come from the shared sprite in index.html so they match the rest of the app.
function treeIcon(id) {
  return `<svg aria-hidden="true"><use href="#icon-${id}"/></svg>`;
}

function deleteButton(node, index, label, removable) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tree-delete";
  button.dataset.removeNode = node;
  button.dataset.index = index;
  button.innerHTML = treeIcon("close");
  button.setAttribute("aria-label", `Remove ${label.toLowerCase()}`);
  button.disabled = !removable;
  return button;
}

// Lists the job, part sections and operations; selects nodes and reorders, removes or processes operations.
export class ProjectTree {
  #tree = document.getElementById("project-tree");
  #sections = this.#tree.querySelector("#sections");
  #operations = this.#tree.querySelector("#operations");
  #branches = {
    job: this.#tree.querySelector("#job-branch"),
    part: this.#tree.querySelector("#part-branch"),
    operations: this.#tree.querySelector("#operations-branch"),
  };
  #processAll = this.#tree.querySelector("#process-operations");
  #draggedOperationIndex;

  constructor({ onSelect, onRemoveOperation, onMoveOperation, onAddOperation, onProcessAll }) {
    const tree = this.#tree;
    const operations = this.#operations;
    tree.querySelector("#add-operation").addEventListener("click", onAddOperation);
    this.#processAll.addEventListener("click", onProcessAll);
    tree.addEventListener("click", (event) => {
      const remove = event.target.closest(".tree-delete");
      if (remove) {
        onRemoveOperation(Number(remove.dataset.index));
        return;
      }
      const button = event.target.closest("[data-node]");
      if (button) onSelect(button.dataset.node, Number(button.dataset.index));
    });

    tree.addEventListener("keydown", (event) => {
      const button = event.target.closest('[data-node="operation"]');
      if (!button || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const index = Number(button.dataset.index);
      const nextIndex = index + (event.key === "ArrowUp" ? -1 : 1);
      if (nextIndex >= 0 && nextIndex < operations.children.length) onMoveOperation(index, nextIndex);
    });

    tree.addEventListener("dragstart", (event) => {
      const button = event.target.closest('#operations [data-node="operation"][draggable="true"]');
      if (!button) {
        event.preventDefault();
        return;
      }
      const item = button.closest(".tree-node");
      this.#draggedOperationIndex = Number(item.dataset.operationIndex);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(this.#draggedOperationIndex));
      item.classList.add("operation-dragging");
    });

    tree.addEventListener("dragover", (event) => {
      const item = event.target.closest("#operations > .tree-node");
      if (this.#draggedOperationIndex === undefined || !item) return;
      event.preventDefault();
      this.#clearDropTargets();
      item.classList.add(event.clientY < item.getBoundingClientRect().top + item.offsetHeight / 2
        ? "operation-drop-before" : "operation-drop-after");
      event.dataTransfer.dropEffect = "move";
    });

    tree.addEventListener("drop", (event) => {
      const item = event.target.closest("#operations > .tree-node");
      const sourceIndex = this.#draggedOperationIndex;
      if (sourceIndex === undefined || !item) return;
      event.preventDefault();
      const targetIndex = Number(item.dataset.operationIndex);
      const below = event.clientY >= item.getBoundingClientRect().top + item.offsetHeight / 2;
      const insertionIndex = targetIndex + Number(below);
      const destinationIndex = insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;
      this.#clearOperationDrag();
      onMoveOperation(sourceIndex, destinationIndex);
    });

    tree.addEventListener("dragend", () => this.#clearOperationDrag());
  }

  showSections(count) {
    this.#sections.replaceChildren(...Array.from({ length: count }, (_, index) => {
      const item = document.createElement("li");
      item.className = "tree-node";
      item.append(nodeButton("section", index, `Section ${index + 1}`));
      return item;
    }));
  }

  showOperations(jobOperations) {
    this.#operations.replaceChildren(...operationNames(jobOperations).map((label, index) => {
      const item = document.createElement("li");
      item.className = "tree-node";
      item.dataset.operationIndex = String(index);
      const button = nodeButton("operation", index, label);
      button.draggable = true;
      button.title = "Drag to reorder. Press Alt+Up or Alt+Down to move.";
      button.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
      button.setAttribute("aria-description", "Drag to reorder, or press Alt+Up and Alt+Down.");
      const state = document.createElement("span");
      state.className = "tree-state";
      const actions = document.createElement("span");
      actions.className = "tree-actions";
      actions.append(state, deleteButton("operation", index, label, true));
      item.append(button, actions);
      return item;
    }));
  }

  showProcessing(isOutdated, processingIndex, busy, canProcess) {
    let anyOutdated = false;
    for (const [index, item] of [...this.#operations.children].entries()) {
      const state = item.querySelector(".tree-state");
      const outdated = isOutdated(index);
      anyOutdated ||= outdated;
      const icon = index === processingIndex ? "process" : outdated ? "dot" : "";
      state.innerHTML = icon ? treeIcon(icon) : "";
      state.title = index === processingIndex ? "Processing" : outdated ? "Outdated" : "";
      if (state.title) {
        state.setAttribute("role", "img");
        state.setAttribute("aria-label", state.title);
      } else {
        state.removeAttribute("role");
        state.removeAttribute("aria-label");
      }
    }
    const processAll = this.#processAll;
    const hideProcess = !busy && !anyOutdated;
    if (hideProcess && document.activeElement === processAll) {
      this.#branches.operations.querySelector("summary").focus();
    }
    processAll.hidden = hideProcess;
    processAll.disabled = !busy && !canProcess;
    const label = busy ? "Cancel processing" : "Process all operations";
    processAll.innerHTML = treeIcon(busy ? "stop" : "process");
    processAll.setAttribute("aria-label", label);
    processAll.title = label;
  }

  // Marks the selected node and returns its label for the properties title.
  showSelection(node, index) {
    if (node === "section" || node === "part") this.openBranch("part");
    if (node === "stock") this.openBranch("job");
    let title = "Properties";
    for (const button of this.#tree.querySelectorAll("[data-node]")) {
      const selected = node === "part" ? button.dataset.node === "section"
        : button.dataset.node === node
          && (button.dataset.index === undefined || Number(button.dataset.index) === index);
      button.closest("li").classList.toggle("selected-node", selected);
      if (selected) {
        button.setAttribute("aria-current", "true");
        if (node !== "part") title = button.textContent;
      } else {
        button.removeAttribute("aria-current");
      }
    }
    return node === "part" ? "Part" : title;
  }

  openBranch(name) {
    this.#branches[name].open = true;
  }

  getBranches() {
    return Object.fromEntries(Object.entries(this.#branches).map(([name, branch]) => [name, branch.open]));
  }

  restoreBranches(state) {
    for (const [name, branch] of Object.entries(this.#branches)) branch.open = state[name];
  }

  focusNode(node, index) {
    this.#tree.querySelector(`[data-node="${node}"][data-index="${index}"]`).focus();
  }

  #clearDropTargets() {
    for (const item of this.#operations.querySelectorAll(".operation-drop-before, .operation-drop-after")) {
      item.classList.remove("operation-drop-before", "operation-drop-after");
    }
  }

  #clearOperationDrag() {
    this.#draggedOperationIndex = undefined;
    this.#operations.querySelector(".operation-dragging")?.classList.remove("operation-dragging");
    this.#clearDropTargets();
  }
}
