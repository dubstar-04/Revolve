import { renderSelectableRows } from "./selectable-rows.mjs";

function labeledInput(label, input) {
  const field = document.createElement("label");
  field.append(`${label} `, input);
  return field;
}

export function renderBooleanChoice(legendText, name) {
  const fieldset = document.createElement("fieldset");
  fieldset.className = "boolean-choice";
  const legend = document.createElement("legend");
  legend.textContent = legendText;
  const options = document.createElement("div");
  options.className = "boolean-choice-options";
  const inputs = ["false", "true"].map((value) => {
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    const label = document.createElement("label");
    label.append(input, value === "true" ? " On" : " Off");
    options.append(label);
    return input;
  });
  fieldset.append(legend, options);
  return {
    element: fieldset,
    inputs,
    get checked() { return inputs[1].checked; },
    set checked(value) { inputs[value ? 1 : 0].checked = true; },
  };
}

function commandField(input) {
  let support;
  if (input.dataset.support) {
    support = renderBooleanChoice(input.dataset.support, `post-support-${input.name}`);
    input.id = `post-command-${input.name}`;
    for (const option of support.inputs) option.setAttribute("aria-controls", input.id);
    const label = input.closest("label");
    const field = document.createElement("div");
    label.replaceWith(field);
    field.append(support.element, label);
    support.element.addEventListener("change", () => { input.disabled = !support.checked; });
  }
  return {
    key: input.name,
    set(value) {
      input.value = value ?? "";
      if (support) {
        support.checked = value !== null;
        input.disabled = !support.checked;
      }
    },
    get() {
      if (support && !support.checked) return null;
      if (input.type === "number") {
        return !input.required && !input.validity.badInput && input.value === "" ? null : input.valueAsNumber;
      }
      return input.value;
    },
  };
}

function iconButton(icon, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-button";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = `<svg aria-hidden="true"><use href="#icon-${icon}"/></svg>`;
  return button;
}

function commandMap(group, onChange) {
  const key = group.dataset.commandMap;
  const isOffset = key === "toolOffsets";
  const noun = isOffset ? "tool offset" : "annotation";
  const [nameHeading, valueHeading] = isOffset ? ["Tool", "Offset"] : ["Command", "Annotation"];
  let entries = [];
  let selected = -1;
  let editing = null;

  const actions = document.createElement("div");
  actions.className = "library-actions";
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-label", `${group.querySelector("legend").textContent} actions`);
  const add = iconButton("add", `Add ${noun}`);
  const edit = iconButton("edit", `Edit ${noun}`);
  const remove = iconButton("delete", `Delete ${noun}`);
  actions.append(add, edit, remove);

  const editor = document.createElement("div");
  editor.className = "postprocessor-map-row";
  editor.hidden = true;
  const nameInput = document.createElement("input");
  nameInput.type = isOffset ? "number" : "text";
  nameInput.min = "1";
  nameInput.spellcheck = false;
  const valueInput = document.createElement("input");
  valueInput.type = isOffset ? "number" : "text";
  valueInput.min = "0";
  const apply = iconButton("check", `Apply ${noun}`);
  apply.classList.add("primary");
  const cancel = iconButton("close", "Cancel");
  editor.append(
    labeledInput(isOffset ? "Tool number" : "Command line", nameInput),
    labeledInput(isOffset ? "Offset number" : "Annotation text", valueInput),
    apply,
    cancel,
  );
  const status = document.createElement("p");
  status.className = "hint";
  status.setAttribute("role", "status");

  const table = document.createElement("table");
  table.createTHead().innerHTML = `<tr><th scope="col">${nameHeading}</th><th scope="col">${valueHeading}</th></tr>`;
  const body = table.createTBody();
  group.append(actions, editor, status, table);

  function render() {
    renderSelectableRows(body, entries.map(([name, value], index) => ({ name, value, index })), {
      group: `${key}-selection`,
      columns: [
        { render: ({ name }) => name },
        { render: ({ value }) => String(value), primary: true },
      ],
      label: ({ name, value }) => `${name}: ${value}`,
      isSelected: ({ index }) => index === selected,
      onSelect: ({ index }) => select(index),
      onOpen: ({ index }) => open(index),
    });
    updateActions();
  }

  function updateActions() {
    const busy = editing !== null;
    add.disabled = busy;
    edit.disabled = busy || selected < 0;
    remove.disabled = busy || selected < 0;
  }

  function select(index) {
    selected = index;
    updateActions();
  }

  function open(index) {
    editing = index;
    const [name, value] = entries[index] ?? ["", ""];
    nameInput.value = name;
    valueInput.value = value;
    status.textContent = "";
    editor.hidden = false;
    updateActions();
    nameInput.focus();
  }

  function close() {
    editing = null;
    editor.hidden = true;
    status.textContent = "";
    render();
    (body.querySelector(":checked") ?? add).focus();
  }

  function commit() {
    const name = isOffset ? String(nameInput.valueAsNumber) : nameInput.value;
    if (!nameInput.value.trim() || (isOffset && !(nameInput.valueAsNumber >= 1))) {
      status.textContent = isOffset ? "Enter a tool number of 1 or more." : "Enter the command line.";
      return;
    }
    if (isOffset && !(valueInput.valueAsNumber >= 0)) {
      status.textContent = "Enter an offset number of 0 or more.";
      return;
    }
    if (entries.some(([existing], index) => existing === name && index !== editing)) {
      status.textContent = `There is already ${isOffset ? "a tool offset" : "an annotation"} for ${name}.`;
      return;
    }
    const entry = [name, isOffset ? valueInput.valueAsNumber : valueInput.value];
    if (editing < entries.length) entries[editing] = entry;
    else entries.push(entry);
    selected = editing;
    close();
    onChange();
  }

  add.addEventListener("click", () => open(entries.length));
  edit.addEventListener("click", () => open(selected));
  remove.addEventListener("click", () => {
    entries.splice(selected, 1);
    selected = Math.min(selected, entries.length - 1);
    render();
    (body.querySelector(":checked") ?? add).focus();
    onChange();
  });
  apply.addEventListener("click", commit);
  cancel.addEventListener("click", close);
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
  // Keep in-progress row edits out of the form's live validation.
  for (const input of [nameInput, valueInput]) {
    for (const type of ["input", "change"]) input.addEventListener(type, (event) => event.stopPropagation());
  }

  return {
    key,
    set(value) {
      entries = Object.entries(value);
      selected = entries.length ? 0 : -1;
      editing = null;
      editor.hidden = true;
      status.textContent = "";
      render();
    },
    get() {
      return Object.fromEntries(entries);
    },
  };
}

// The command and command-map fields of the postprocessor form, read and written as one dialect object.
export class PostprocessorCommandFields {
  #fields;

  constructor(form, onChange) {
    this.#fields = [
      ...Array.from(form.querySelectorAll("[data-command]"), commandField),
      ...Array.from(form.querySelectorAll("[data-command-map]"), (group) => commandMap(group, onChange)),
    ];
  }

  set(dialect) {
    for (const field of this.#fields) field.set(dialect[field.key]);
  }

  get() {
    return Object.fromEntries(this.#fields.map((field) => [field.key, field.get()]));
  }
}
