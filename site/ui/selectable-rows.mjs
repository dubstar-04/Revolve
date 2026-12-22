// Renders library-style rows: one radio per row, carried by the label in the column marked `primary`.
export function renderSelectableRows(body, items, {
  group, columns, label, isSelected = () => false, isDisabled = () => false, disabledTitle, onSelect, onOpen,
}) {
  body.replaceChildren();
  for (const item of items) {
    const row = body.insertRow();
    const option = document.createElement("input");
    option.type = "radio";
    option.name = group;
    option.checked = isSelected(item);
    option.disabled = isDisabled(item);
    option.setAttribute("aria-label", label(item));
    option.addEventListener("change", () => onSelect(item));
    if (option.disabled && disabledTitle) row.title = disabledTitle;
    for (const column of columns) {
      const cell = row.insertCell();
      if (column.className) cell.className = column.className;
      if (!column.primary) {
        cell.append(column.render(item));
        continue;
      }
      cell.classList.add("selectable-primary");
      const name = document.createElement("label");
      name.append(option, column.render(item));
      const detail = column.detail?.(item);
      if (detail) {
        const small = document.createElement("small");
        small.textContent = detail;
        name.append(small);
      }
      cell.append(name);
    }
    row.addEventListener("click", (event) => {
      if (option.disabled || event.target.closest("label")) return;
      option.click();
      option.focus();
    });
    if (onOpen) row.addEventListener("dblclick", () => !option.disabled && onOpen(item));
  }
}
